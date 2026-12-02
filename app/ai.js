// Claude, through the artifact's `sample` capability (in production: the
// server calls the Claude API). Used where the fast local parser is not
// enough: free-form questions, odd phrasings, learning a restaurant from its
// phone-order transcripts, and reading a menu from a photo.
import { ITEMS, OPTIONS, DEALS, RESTAURANT, itemById } from "./menu.js";
import { lineSummary, linePrice } from "./engine.js";

let sp = null;
export let aiOn = null; // null unknown, true ok, false unavailable
export const getSample = () => (sp ??= window.claude?.use ? window.claude.use("sample").catch(() => null) : Promise.resolve(null));

const MENU_BRIEF = () => ({
  items: ITEMS.map((i) => ({ id: i.id, name: i.name, kind: i.kind, price: i.price, groups: i.groups || [] })),
  options: Object.fromEntries(Object.entries(OPTIONS).map(([g, d]) => [g, d.items.map((o) => `${o.id}=${o.name}${o.price ? " +" + o.price : ""}`)])),
  deals: DEALS.map((d) => `${d.name}: ${d.desc} – ${d.price}₪`),
});

// Interpret an utterance the local parser could not handle (or a question).
export async function interpret(text, cart, { learned = [] } = {}) {
  const sample = await getSample();
  if (!sample) { aiOn = false; return null; }
  const prompt = `את מארחת הזמנות קולית של המסעדה "${RESTAURANT.name}" (${RESTAURANT.tagline}, ${RESTAURANT.kosher}).
הלקוח אמר: """${text}"""
ההזמנה כרגע (index, פריט, הרכב): ${JSON.stringify(cart.lines.map((l, i) => [i, l.qty + "×" + itemById(l.itemId).name, lineSummary(l)]))}
סועדים: ${cart.party ?? "לא ידוע"}.
התפריט (ids בלבד מותר להשתמש): ${JSON.stringify(MENU_BRIEF())}
${learned.length ? "חוקים שהמסעדה לימדה מתוך שיחות אמיתיות: " + learned.join(" | ") : ""}

החזירי JSON בלבד בצורה:
{"reply": "תשובה קצרה בעברית, משפט או שניים, חמה, בלי להמציא מחירים או מנות", "ops": [ ... ]}
ops אפשריים:
{"op":"add","item":"<item id>","qty":1,"opts":{"protein":["chicken"],"toppings":[...],"premium":[...],"sauces":[...],"spice":["hot"],"size":["xl"],"rice":[...],"beans":[...]},"without":{"toppings":["onion"]}}
{"op":"modify","index":0,"add":{"premium":["guac"]},"remove":{"toppings":["onion"]}}
{"op":"remove","index":0}
{"op":"party","n":4}
{"op":"done"}
אם זו שאלה (מה מומלץ, מה חריף, מה טבעוני, כמה זמן) – ענו ב-reply בלי ops. אם לא ברור – שאלי שאלה אחת קצרה.`;
  try {
    const out = await sample.json(prompt, { modelTier: "quick", cache: false });
    aiOn = true;
    return out && typeof out === "object" ? out : null;
  } catch (e) {
    if (["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed"].includes(e?.code)) aiOn = false;
    return null;
  }
}

// Learn the restaurant from phone-order transcripts.
export async function learn(transcripts) {
  const sample = await getSample();
  if (!sample) return null;
  const prompt = `לפנייך תמלולים של הזמנות טלפוניות במסעדה "${RESTAURANT.name}". נתחי אותם כדי ללמד עוזרת הזמנות קולית את העסק.
התפריט: ${JSON.stringify(MENU_BRIEF().items.map((i) => i.id + "=" + i.name))}
התמלולים:
${transcripts.map((t, i) => `--- שיחה ${i + 1} ---\n${t}`).join("\n")}

החזירי JSON בלבד:
{"aliases":[{"phrase":"ביטוי של לקוחות","means":"מה זה במנות/תוספות מהתפריט"}],
 "combos":[{"desc":"שילוב נפוץ","share":"כמה שיחות בערך"}],
 "groups":"תיאור קצר של גודלי קבוצות נפוצים",
 "mods":["שינוי שחוזר, למשל בלי בצל"],
 "questions":["שאלות שחוזרות ואין עליהן מענה באתר"],
 "upsell":["הזדמנות להגדלת סל שעלתה מהשיחות"],
 "rules":["חוק קצר שהעוזרת צריכה לדעת, בעברית"]}`;
  try { return await sample.json(prompt, { modelTier: "default", cache: false }); } catch (e) { return null; }
}

// Read a menu from a photo: returns items with prices.
export async function readMenuPhoto(blob) {
  const sample = await getSample();
  if (!sample) return { error: "no-ai" };
  try {
    const lim = await sample.limits?.();
    if (!lim?.images) return { error: "no-images" };
    const out = await sample.json(`זו תמונה של תפריט מסעדה. חלצי את כל המנות. החזירי JSON בלבד: {"restaurant":"שם אם מופיע","categories":[{"name":"שם קטגוריה","items":[{"name":"שם","price":מספר או null,"desc":"תיאור קצר אם יש","options":["תוספות/בחירות אם מופיעות"]}]}]}`, { images: [blob], modelTier: "default", cache: false });
    return out;
  } catch (e) {
    return { error: e?.code || "failed" };
  }
}

// Apply ops returned by Claude to a cart (validated against the menu).
export function applyOps(cart, ops, makeLine) {
  const changed = [];
  for (const op of Array.isArray(ops) ? ops : []) {
    if (op.op === "add" && itemById(op.item)) {
      const it = itemById(op.item);
      const line = makeLine(op.item, { qty: Math.max(1, Math.min(20, Number(op.qty) || 1)) });
      for (const [g, ids] of Object.entries(op.opts || {})) if (it.groups?.includes(g) && Array.isArray(ids)) line.opts[g] = ids.filter((id) => OPTIONS[g].items.some((o) => o.id === id)).slice(0, OPTIONS[g].max);
      for (const [g, ids] of Object.entries(op.without || {})) if (line.opts[g]) line.opts[g] = line.opts[g].filter((x) => !ids.includes(x));
      cart.lines.push(line);
      changed.push(line.lid);
    } else if (op.op === "modify" && cart.lines[op.index]) {
      const line = cart.lines[op.index];
      const it = itemById(line.itemId);
      for (const [g, ids] of Object.entries(op.add || {})) if (it.groups?.includes(g)) for (const id of ids) if (OPTIONS[g].items.some((o) => o.id === id) && !line.opts[g].includes(id)) { if (OPTIONS[g].max === 1) line.opts[g] = [id]; else line.opts[g].push(id); }
      for (const [g, ids] of Object.entries(op.remove || {})) if (line.opts[g]) line.opts[g] = line.opts[g].filter((x) => !ids.includes(x));
      changed.push(line.lid);
    } else if (op.op === "remove" && cart.lines[op.index]) cart.lines.splice(op.index, 1);
    else if (op.op === "party" && Number(op.n) > 0) cart.party = Math.min(30, Number(op.n));
    else if (op.op === "done") cart.asked.review = true;
  }
  return changed;
}

export { linePrice };
