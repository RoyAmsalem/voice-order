// POST /api/tts {text} → audio/mpeg. A natural Hebrew voice (Azure neural TTS),
// so Fogi says "בָּשָׂר" and not "בִּיסָר" like the phone's built-in voice.
// Env: AZURE_TTS_KEY, AZURE_TTS_REGION (e.g. westeurope), AZURE_TTS_VOICE (he-IL-AvriNeural / he-IL-HilaNeural).
const esc = (s) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]);
export default async function handler(req, res) {
  const o = req.headers.origin;
  if (o) res.setHeader("Access-Control-Allow-Origin", o);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(204).end();
  const key = process.env.AZURE_TTS_KEY;
  if (!key) return res.status(404).json({ error: "tts_not_configured" });
  if (req.method !== "POST") return res.status(405).end();
  const text = String(req.body?.text || "").slice(0, 700);
  if (!text.trim()) return res.status(400).end();
  const region = process.env.AZURE_TTS_REGION || "westeurope";
  const voice = process.env.AZURE_TTS_VOICE || "he-IL-AvriNeural";
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="he-IL"><voice name="${voice}"><prosody rate="+14%">${esc(text)}</prosody></voice></speak>`;
  try {
    const r = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, { method: "POST", headers: { "Ocp-Apim-Subscription-Key": key, "Content-Type": "application/ssml+xml", "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3", "User-Agent": "sayorder" }, body: ssml });
    if (!r.ok) return res.status(502).json({ error: "tts_upstream", status: r.status });
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.status(200).send(Buffer.from(await r.arrayBuffer()));
  } catch (e) { return res.status(502).json({ error: "tts_failed" }); }
}
