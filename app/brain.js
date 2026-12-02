// Fogi's brain: a real AI agent (Claude) that understands anything the
// customer says, talks freely, and changes the order through tools.
// Where it runs:
//   • inside Claude (the artifact): the page's `sample` capability, with tools;
//   • on our own server (the public link / any restaurant site): /api/brain,
//     a thin proxy that holds the Anthropic API key (see api/brain.js);
//   • nowhere (offline): returns null and the quick local parser takes over.
import { RESTAURANT, ITEMS, OPTIONS, DEALS, itemById, optionById } from "./menu.js";
import { lineSummary, linePrice, priceCart } from "./engine.js";
import { API, health } from "./api.js";

let sp = null;
const getSample = () => (sp ??= window.claude?.use ? Promise.race([window.claude.use("sample").catch(() => null), new Promise((r) => setTimeout(() => r(null), 4000))]) : Promise.resolve(null));
export async function available() {
  if (await getSample()) return "claude";
  if ((await health())?.ok) return "server";
  return null;
}

const ITEM_IDS = ITEMS.map((i) => i.id);
const groupIds = Object.fromEntries(Object.entries(OPTIONS).map(([g, d]) => [g, d.items.map((o) => o.id)]));
const optsSchema = (desc) => ({ type: "object", description: desc, properties: Object.fromEntries(Object.entries(groupIds).map(([g, ids]) => [g, { type: "array", items: { type: "string", enum: ids } }])), additionalProperties: false });

// Tool definitions (JSON Schema). The page executes them; the model only decides.
export const TOOL_DEFS = [
  { name: "set_party", description: "קובע כמה סועדים יש בהזמנה.", input_schema: { type: "object", properties: { count: { type: "integer", minimum: 1, maximum: 30 } }, required: ["count"], additionalProperties: false } },
  { name: "set_diner_name", description: "שומר את השם של סועד (כדי לכתוב אותו על המנה שלו).", input_schema: { type: "object", properties: { diner: { type: "integer", minimum: 1, description: "מספר הסועד, מתחיל ב-1" }, name: { type: "string" } }, required: ["diner", "name"], additionalProperties: false } },
  { name: "add_item", description: "מוסיף פריט להזמנה. למנה עיקרית אפשר לציין לאיזה סועד, ולבחור רכיבים: options מחליף את ברירת המחדל של הקבוצה, extra מוסיף, without מוריד.", input_schema: { type: "object", properties: { item_id: { type: "string", enum: ITEM_IDS }, qty: { type: "integer", minimum: 1, maximum: 20 }, diner: { type: "integer", minimum: 1 }, options: optsSchema("קבוצה ← רשימת מזהים שמחליפה את ברירת המחדל"), extra: optsSchema("להוסיף על ברירת המחדל"), without: optsSchema("להוריד מברירת המחדל") }, required: ["item_id"], additionalProperties: false } },
  { name: "edit_item", description: "משנה פריט קיים לפי מספר השורה ברשימת ההזמנה (מתחיל ב-1).", input_schema: { type: "object", properties: { line: { type: "integer", minimum: 1 }, set: optsSchema("להחליף קבוצה"), add: optsSchema("להוסיף"), remove: optsSchema("להוריד"), qty: { type: "integer", minimum: 0, maximum: 20 } }, required: ["line"], additionalProperties: false } },
  { name: "remove_item", description: "מוריד שורה מההזמנה.", input_schema: { type: "object", properties: { line: { type: "integer", minimum: 1 } }, required: ["line"], additionalProperties: false } },
  { name: "copy_dish", description: "מעתיק מנה קיימת לסועדים אחרים (\"אותו דבר בשבילה\", \"אותו דבר לכולם\").", input_schema: { type: "object", properties: { line: { type: "integer", minimum: 1 }, to_diners: { type: "array", items: { type: "integer", minimum: 1 }, description: "מספרי הסועדים. ריק = כל מי שעוד אין לו מנה" } }, required: ["line"], additionalProperties: false } },
  { name: "set_order_type", description: "איסוף או משלוח.", input_schema: { type: "object", properties: { mode: { type: "string", enum: ["pickup", "delivery"] } }, required: ["mode"], additionalProperties: false } },
  { name: "set_contact", description: "שומר פרטי הזמנה שהלקוח אמר: טלפון, כתובת, הערה למטבח.", input_schema: { type: "object", properties: { phone: { type: "string" }, address: { type: "string" }, note: { type: "string" } }, additionalProperties: false } },
  { name: "next_question", description: "הלקוח ענה על השאלה הנוכחית או אמר שאין צורך – האפליקציה תעבור לשאלה הבאה ותשאל אותה בעצמה. dish_done=true אם המנה שבבנייה גמורה כולה.", input_schema: { type: "object", properties: { dish_done: { type: "boolean" } }, additionalProperties: false } },
  { name: "go_to", description: "קופץ לשלב אחר בהזמנה כשהלקוח מבקש.", input_schema: { type: "object", properties: { step: { type: "string", enum: ["sides", "drinks", "dessert", "review", "checkout"] } }, required: ["step"], additionalProperties: false } },
];

function menuText() {
  const items = ITEMS.map((i) => `${i.id} | ${i.name} | ${i.kind} | ₪${i.price} | ${i.desc}${i.groups ? ` | קבוצות: ${i.groups.join(",")} | ברירת מחדל: ${Object.entries(i.defaults || {}).map(([g, v]) => `${g}=${v.join("+")}`).join("; ")}` : ""}`).join("\n");
  const opts = Object.entries(OPTIONS).map(([g, d]) => `${g} (${d.label}, עד ${d.max}${d.extraPrice ? `, כל נוסף +${d.extraPrice}` : ""}): ${d.items.map((o) => `${o.id}=${o.name}${o.price ? ` +${o.price}` : ""}`).join(", ")}`).join("\n");
  return `פריטים (id | שם | סוג | מחיר | תיאור):\n${items}\n\nרכיבים לפי קבוצה:\n${opts}\n\nמבצעים (המערכת מחשבת אותם לבד): ${DEALS.map((d) => `${d.name}: ${d.desc} – ₪${d.price}`).join(" | ")}`;
}
export function systemPrompt(learned = []) {
  return `אתה פוגי, הנציג הקולי של המסעדה "${RESTAURANT.name}" (${RESTAURANT.tagline}). ${RESTAURANT.kosher}. כתובת: ${RESTAURANT.address}. איסוף תוך ${RESTAURANT.prepMinutes} דק', משלוח תוך ${RESTAURANT.deliveryMinutes} דק' (חינם מעל ₪${RESTAURANT.freeDeliveryFrom}).
אתה מדבר עם לקוח בטלפון/באתר, בקול. התשובות שלך מוקראות בקול, אז:
- עברית מדוברת, חמה וקלילה, כמו נציג טוב בדלפק. משפט או שניים, בלי רשימות, בלי אימוג'י, בלי סימנים.
- להבין כל ניסוח, סלנג, שגיאות של זיהוי דיבור (למשל "ביסר"=בשר, "תורתיה"=טורטיה, "קסדיה"=קסדייה). אם משהו באמת לא ברור – לנחש את הסביר ולשאול שאלה קצרה אחת. אף פעם לא לענות רק "לא הבנתי".
- מותר לדבר חופשי: להמליץ, להסביר מנה, לענות על אלרגיות, כשרות, זמנים, אפילו סמול טוק – ואז להחזיר בעדינות להזמנה.
- כל שינוי בהזמנה רק דרך הכלים. לא להגיד שעשית משהו בלי לקרוא לכלי.
- שום דבר לא חובה. הלקוח מזמין מה שהוא רוצה ובאיזה סדר שהוא רוצה – גם רק בקבוק שתייה. השאלות של האפליקציה הן רק הצעה; אם הלקוח עונה על משהו אחר, פשוט לבצע את מה שביקש. לא ללחוץ, לא לשאול על כמה סועדים או שמות אלא אם הלקוח מעלה את זה.
- כללי העסק (חובה לכבד, ולהסביר בנעימות): ${RESTAURANT.minDelivery ? `מינימום הזמנה למשלוח ₪${RESTAURANT.minDelivery}; ` : ""}דמי משלוח ₪${RESTAURANT.deliveryFee}, חינם מעל ₪${RESTAURANT.freeDeliveryFrom}; שעות: ${RESTAURANT.hours}${(RESTAURANT.rules || []).length ? `; ${RESTAURANT.rules.join("; ")}` : ""}.
- כשהלקוח ענה על השאלה הנוכחית (או אמר "כן", "זהו", "לא צריך") – לקרוא ל-next_question, ולא לשאול בעצמך את השאלה הבאה: האפליקציה שואלת אותה. במקרה כזה התשובה שלך היא רק אישור קצר ("מעולה", "רשמתי"), או ריקה.
- אם הלקוח אמר כמה דברים בבת אחת ("טורטיה עם אנטריקוט בלי בצל חריף") – לבצע הכל, ואם המנה גמורה לקרוא ל-next_question עם dish_done=true.
- אם לא קראת ל-next_question (למשל ענית על שאלה צדדית) – לסיים את התשובה בשאלה הנוכחית שמופיעה במצב, בניסוח טבעי.
- להציע בחוכמה תוספת שמשתלמת ללקוח כשזה טבעי (מבצע, שתייה למנה), לא בכל משפט.
- מחירים בשקלים, מספרים כספרות.
${learned.length ? `חוקים שהמסעדה לימדה מתוך שיחות אמיתיות: ${learned.join(" | ")}\n` : ""}
התפריט:
${menuText()}`;
}
export function stateText(cart, flow) {
  const p = priceCart(cart);
  const lines = cart.lines.map((l, i) => `${i + 1}. ${l.qty}× ${itemById(l.itemId).name} (${l.itemId})${l.person ? ` · של ${l.person}` : l.diner != null ? ` · סועד ${l.diner + 1}` : ""} · ${lineSummary(l) || "—"} · ₪${linePrice(l) * l.qty}`).join("\n") || "ריקה";
  return `[מצב ההזמנה]
סועדים: ${cart.party || "לא ידוע"}${cart.names?.length ? ` · שמות: ${cart.names.map((n, i) => `${i + 1}=${n || "?"}`).join(", ")}` : ""}
שורות:\n${lines}
סה"כ: ₪${p.total}${p.deals.length ? ` (כולל ${p.deals.map((d) => d.name).join(", ")})` : ""} · ${cart.mode === "delivery" ? "משלוח" : "איסוף"}
שלב נוכחי: ${flow.step}${flow.diner ? ` · סועד נוכחי: ${flow.diner}` : ""}${flow.dishLine ? ` · מנה בבנייה: שורה ${flow.dishLine}` : ""}
השאלה הנוכחית: "${flow.question}"`;
}

// One turn. `exec(name, input)` applies a tool to the page and returns a short result.
// Returns { reply } or null when no AI is reachable.
export async function turn({ text, cart, flow, history, learned, exec, signal }) {
  const system = systemPrompt(learned);
  const userMsg = `${stateText(cart(), flow())}\n\n[הלקוח אמר]: ${text}`;
  const sample = await getSample();
  if (sample) {
    const tools = TOOL_DEFS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.input_schema, execute: async (input) => exec(t.name, input) }));
    const msgs = [...history.slice(-10), { role: "user", content: `${system}\n\n---\n${userMsg}` }];
    try {
      const out = await sample(msgs, { tools, modelTier: "default", cache: false, signal });
      return { reply: (out.text || "").trim() };
    } catch (e) { if (e?.name === "AbortError") return null; return null; }
  }
  if (!(await health())?.ok) return null;
  // Our server: a manual tool loop (the page runs the tools, the server talks to Claude).
  const messages = [...history.slice(-10), { role: "user", content: userMsg }];
  for (let i = 0; i < 6; i++) {
    let r;
    try {
      const res = await fetch(`${API}/brain`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ system, tools: TOOL_DEFS, messages }), signal });
      if (!res.ok) return null;
      r = await res.json();
    } catch (e) { return null; }
    messages.push({ role: "assistant", content: r.content });
    const uses = r.content.filter((b) => b.type === "tool_use");
    if (r.stop_reason !== "tool_use" || !uses.length) return { reply: r.content.filter((b) => b.type === "text").map((b) => b.text).join(" ").trim() };
    const results = [];
    for (const u of uses) {
      let out, err = false;
      try { out = await exec(u.name, u.input || {}); } catch (e) { out = String(e?.message || e); err = true; }
      results.push({ type: "tool_result", tool_use_id: u.id, content: typeof out === "string" ? out : JSON.stringify(out ?? "ok"), ...(err ? { is_error: true } : {}) });
    }
    messages.push({ role: "user", content: results });
  }
  return { reply: "" };
}

// Turn options written by the model into a full opts object for a line.
export function applyOptionEdits(line, { options, extra, without, set, add, remove }) {
  const it = itemById(line.itemId);
  const ok = (g) => it.groups?.includes(g);
  for (const [g, ids] of Object.entries({ ...(options || {}), ...(set || {}) })) if (ok(g)) line.opts[g] = ids.filter((id) => optionById(g, id)).slice(0, OPTIONS[g].max);
  for (const [g, ids] of Object.entries({ ...(extra || {}), ...(add || {}) })) if (ok(g)) { const cur = line.opts[g] || []; for (const id of ids) if (optionById(g, id) && !cur.includes(id)) { if (OPTIONS[g].max === 1) cur.splice(0); cur.push(id); } line.opts[g] = cur.slice(-OPTIONS[g].max); }
  for (const [g, ids] of Object.entries({ ...(without || {}), ...(remove || {}) })) if (ok(g)) line.opts[g] = (line.opts[g] || []).filter((id) => !ids.includes(id));
  return line;
}
