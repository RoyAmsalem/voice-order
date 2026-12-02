// POST /api/brain – the only place that holds the Anthropic API key.
// The page sends the conversation (and the tools it can run); we call Claude
// and return its answer. The page executes the tool calls and loops.
// Env: ANTHROPIC_API_KEY (required), SAYORDER_MODEL, SAYORDER_EFFORT,
//      SAYORDER_ORIGINS (comma-separated sites allowed to embed the agent).
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic();
const MODEL = process.env.SAYORDER_MODEL || "claude-haiku-5-5";
const EFFORT = process.env.SAYORDER_EFFORT || "low"; // voice needs fast answers
const ORIGINS = (process.env.SAYORDER_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);

function cors(req, res) {
  const o = req.headers.origin;
  if (o && (!ORIGINS.length || ORIGINS.includes(o))) res.setHeader("Access-Control-Allow-Origin", o);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

export default async function handler(req, res) {
  cors(req, res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method === "GET") return res.status(200).json({ ok: !!process.env.ANTHROPIC_API_KEY, tts: !!process.env.AZURE_TTS_KEY });
  if (req.method !== "POST") return res.status(405).end();
  // When an allow-list is set, refuse calls from any other site (or from no site at all),
  // so nobody else can spend the Claude key through this endpoint.
  if (ORIGINS.length && !ORIGINS.includes(req.headers.origin)) return res.status(403).json({ error: "origin_not_allowed" });
  const { system, tools, messages } = req.body || {};
  // Keep the proxy narrow: a short conversation, our tool shapes, bounded sizes.
  if (typeof system !== "string" || system.length > 40000 || !Array.isArray(messages) || !messages.length || messages.length > 60 || JSON.stringify(messages).length > 200000 || !Array.isArray(tools) || tools.length > 20) {
    return res.status(400).json({ error: "bad_request" });
  }
  try {
    const r = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 2048,
      output_config: { effort: EFFORT },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      tools: tools.map((t) => ({ name: String(t.name), description: String(t.description || ""), input_schema: t.input_schema })),
      messages,
    });
    if (r.stop_reason === "refusal") return res.status(200).json({ content: [{ type: "text", text: "בוא נחזור להזמנה. מה עוד תרצו?" }], stop_reason: "end_turn" });
    return res.status(200).json({ content: r.content, stop_reason: r.stop_reason });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return res.status(429).json({ error: "rate_limited" });
    if (e instanceof Anthropic.AuthenticationError) return res.status(500).json({ error: "bad_api_key" });
    if (e instanceof Anthropic.BadRequestError) return res.status(400).json({ error: "bad_request", detail: e.message });
    if (e instanceof Anthropic.APIError) return res.status(502).json({ error: "upstream", status: e.status });
    return res.status(500).json({ error: "server" });
  }
}
