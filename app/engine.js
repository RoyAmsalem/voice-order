// Order engine: cart model, pricing, best-deal optimizer, smart upsell and a
// fast Hebrew order parser that runs on every partial transcript, so the
// order builds on screen while the customer is still talking.
import { ITEMS, OPTIONS, DEALS, RESTAURANT, itemById, optionById } from "./menu.js";

// ---------------- cart ----------------
let lidSeq = 1;
export const newLid = () => "l" + lidSeq++ + Math.random().toString(36).slice(2, 5);

export function makeLine(itemId, { qty = 1, opts, person } = {}) {
  const it = itemById(itemId);
  const base = {};
  for (const g of it.groups || []) base[g] = [...(it.defaults?.[g] || (OPTIONS[g].default ? [OPTIONS[g].default] : []))];
  return { lid: newLid(), itemId, qty, opts: { ...base, ...(opts || {}) }, person: person || null };
}
export const cloneCart = (c) => ({ ...c, party: c.party, lines: c.lines.map((l) => ({ ...l, opts: Object.fromEntries(Object.entries(l.opts).map(([k, v]) => [k, [...v]])) })), asked: { ...c.asked }, notes: c.notes || "", mode: c.mode || "pickup", ...(c.names ? { names: [...c.names] } : {}), ...(c.contact ? { contact: { ...c.contact } } : {}) });
export const emptyCart = () => ({ party: null, lines: [], asked: {}, notes: "", mode: "pickup" });

export function linePrice(l) {
  const it = itemById(l.itemId);
  let p = it.price;
  for (const g of it.groups || []) {
    const def = OPTIONS[g];
    const sel = l.opts[g] || [];
    sel.forEach((id, i) => {
      const o = optionById(g, id);
      if (!o) return;
      p += o.price || 0;
      if (g === "protein" && i > 0) p += def.extraPrice;
    });
    if (g === "sauces" && sel.length > def.freeCount) p += (sel.length - def.freeCount) * def.extraPrice;
  }
  return p;
}
const basePrice = (l) => itemById(l.itemId).price;
const upcharge = (l) => linePrice(l) - basePrice(l);

// ---------------- best-deal optimizer ----------------
// Explodes the cart into units and searches deal combinations for the largest saving.
export function lunchNow(d = new Date()) {
  const h = d.getHours(), day = d.getDay();
  return day >= 0 && day <= 4 && h >= 12 && h < 16;
}
export function priceCart(cart, { lunch = lunchNow() } = {}) {
  const units = [];
  for (const l of cart.lines) for (let i = 0; i < l.qty; i++) units.push({ lid: l.lid, kind: itemById(l.itemId).kind, id: l.itemId, base: basePrice(l), up: upcharge(l) });
  const full = units.reduce((s, u) => s + u.base + u.up, 0);
  const deals = DEALS.filter((d) => !d.lunchOnly || lunch);
  let best = { saving: 0, applied: [] };
  const memo = new Map();
  const key = (used, mealDeals) => used.join("") + "|" + mealDeals;
  function search(used, applied, saving, mealDeals) {
    if (saving > best.saving) best = { saving, applied: [...applied] };
    const k = key(used, mealDeals);
    if (memo.has(k) && memo.get(k) >= saving) return;
    memo.set(k, saving);
    for (const d of deals) {
      if (d.requiresDeal && mealDeals <= applied.filter((a) => a.id === "dessert").length) continue;
      const pick = [];
      const take = (pred, n) => {
        const cands = units.map((u, i) => ({ u, i })).filter(({ u, i }) => !used[i] && !pick.includes(i) && pred(u)).sort((a, b) => b.u.base - a.u.base);
        if (cands.length < n) return false;
        cands.slice(0, n).forEach((c) => pick.push(c.i));
        return true;
      };
      let ok = true;
      for (const [kind, n] of Object.entries(d.need)) if (!take((u) => u.kind === kind, n)) { ok = false; break; }
      if (ok) for (const [id, n] of d.sides || []) if (!take((u) => u.id === id, n)) { ok = false; break; }
      if (!ok) continue;
      const covered = pick.reduce((s, i) => s + units[i].base, 0);
      const gain = covered - d.price;
      if (gain <= 0) continue;
      const nu = [...used];
      pick.forEach((i) => (nu[i] = 1));
      search(nu, [...applied, { id: d.id, name: d.name, price: d.price, gain, units: pick.map((i) => units[i].lid) }], saving + gain, mealDeals + (d.id !== "dessert" ? 1 : 0));
    }
  }
  if (units.length <= 24) search(units.map(() => 0), [], 0, 0);
  const subtotal = full - best.saving;
  const delivery = cart.mode === "delivery" ? (subtotal >= RESTAURANT.freeDeliveryFrom ? 0 : RESTAURANT.deliveryFee) : 0;
  return { full, saving: best.saving, deals: best.applied, subtotal, delivery, total: subtotal + delivery, count: units.length };
}

// ---------------- smart upsell ----------------
// 1) Deal completion: an add-on that costs less than its menu price because it completes a deal.
// 2) Step-aware suggestions (drinks after mains, dessert at the end), sized to the party.
const CANDIDATES = ["nachos", "nachos-grande", "fries", "cola", "cola-zero", "lemonade", "churros", "sweet-fries", "water"];
export function dealNudges(cart) {
  const now = priceCart(cart).total;
  const out = [];
  for (const id of CANDIDATES) {
    for (const n of [1, 2]) {
      const c = cloneCart(cart);
      c.lines.push(makeLine(id, { qty: n }));
      const after = priceCart(c);
      const listPrice = itemById(id).price * n;
      const delta = after.total - now;
      if (delta < listPrice - 4) out.push({ itemId: id, qty: n, delta, listPrice, deal: after.deals.map((d) => d.name).join(" + ") });
    }
  }
  out.sort((a, b) => a.delta - b.delta || a.qty - b.qty);
  return out.slice(0, 2);
}

// ---------------- flow ----------------
export const STEPS = [
  { key: "party", label: "כמה סועדים" },
  { key: "mains", label: "עיקריות" },
  { key: "sides", label: "לנשנש" },
  { key: "drinks", label: "שתייה" },
  { key: "dessert", label: "קינוח" },
  { key: "review", label: "סיכום" },
];
export function counts(cart) {
  const c = { main: 0, side: 0, drink: 0, dessert: 0, kids: 0 };
  for (const l of cart.lines) c[itemById(l.itemId).kind] += l.qty;
  return c;
}
export function currentStep(cart) {
  const c = counts(cart);
  if (cart.asked.review) return "review";
  if (!cart.party && !c.main && !c.kids) return "party";
  const eaters = c.main + c.kids;
  if (!eaters || (cart.party && eaters < cart.party && !cart.asked.mainsDone)) return "mains";
  if (!cart.asked.sides && !c.side) return "sides";
  if (!cart.asked.drinks && !c.drink) return "drinks";
  if (!cart.asked.dessert && !c.dessert) return "dessert";
  return "review";
}

// ---------------- Hebrew parser ----------------
const NUM = { "אחת": 1, "אחד": 1, "שתיים": 2, "שתי": 2, "שני": 2, "שניים": 2, "זוג": 2, "שלוש": 3, "שלושה": 3, "ארבע": 4, "ארבעה": 4, "חמש": 5, "חמישה": 5, "שש": 6, "שישה": 6, "שבע": 7, "שבעה": 7, "שמונה": 8, "תשע": 9, "עשר": 10, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const PREFIX = /^(ו|ה|וה|ב|ל|מ|ש|כ|עם)?/;
export function norm(s) {
  return (s || "").toLowerCase().replace(/[֑-ׇ]/g, "").replace(/[׳']/g, "'").replace(/["״]/g, "").replace(/[.,!?;:()]/g, " ,").replace(/-/g, " ").replace(/\s+/g, " ").trim();
}
const ITEM_ALIASES = ITEMS.flatMap((it) => it.alias.map((a) => ({ a: norm(a), id: it.id }))).sort((x, y) => y.a.length - x.a.length);
const OPT_ALIASES = Object.entries(OPTIONS).flatMap(([g, def]) => def.items.flatMap((o) => (o.alias || [o.name]).map((a) => ({ a: norm(a), g, id: o.id })))).sort((x, y) => y.a.length - x.a.length);

// find alias at word boundary allowing a Hebrew prefix letter
function findAll(text, list) {
  const hits = [];
  for (const { a, ...rest } of list) {
    let from = 0;
    while (true) {
      const i = text.indexOf(a, from);
      if (i < 0) break;
      const before = text.slice(Math.max(0, i - 3), i);
      const okStart = i === 0 || /\s$/.test(before) || /(^|\s)(ו|ה|וה|ב|ל|מ|ש|עם)$/.test(before) || /\s(ו|ה|ב|ל|מ|ש)$/.test(" " + before);
      const after = text[i + a.length];
      const okEnd = !after || /[\s,]/.test(after) || (/[יםות]/.test(after) && !/[א-ת]/.test(text[i + a.length + 1] || " ")) || (after === "ו" && false);
      if (okStart && okEnd && !hits.some((h) => i < h.end && i + a.length > h.start)) hits.push({ start: i, end: i + a.length, ...rest, a });
      from = i + 1;
    }
  }
  return hits.sort((x, y) => x.start - y.start);
}
function numberBefore(text, idx) {
  const w = text.slice(0, idx).trim().split(" ").slice(-2);
  for (let k = w.length - 1; k >= 0; k--) {
    const t = w[k].replace(PREFIX, "");
    if (/^\d+$/.test(w[k])) return Number(w[k]);
    if (NUM[w[k]] != null) return NUM[w[k]];
    if (NUM[t] != null) return NUM[t];
  }
  return null;
}

// Parse one utterance against a cart. Returns { cart, ops: [human-readable changes], understood, intents }
export function parse(text, cartIn, { partial = false, focus = null } = {}) {
  const cart = cloneCart(cartIn);
  const t = " " + norm(text) + " ";
  const ops = [];
  const intents = new Set();

  // party size
  const party = t.match(/(?:אנחנו|נהיה|ל|בשביל|עבור)\s*(\d+|[א-ת]+)\s*(?:אנשים|סועדים|נפשות|חבר'ה|איש)?/) || t.match(/(\d+|[א-ת]+)\s*(?:אנשים|סועדים|נפשות)/);
  if (party) {
    const n = /^\d+$/.test(party[1]) ? Number(party[1]) : NUM[party[1].replace(PREFIX, "")] ?? NUM[party[1]];
    if (n && n <= 30 && /(אנשים|סועדים|נפשות|אנחנו|נהיה|חבר)/.test(party[0])) { cart.party = n; ops.push(`${n} סועדים`); intents.add("party"); }
  }
  if (/(רק אני|לבד|רק בשבילי|אני לבד)/.test(t) && !cart.party) { cart.party = 1; ops.push("סועד אחד"); intents.add("party"); }
  if (/(זוג|אני ו(אשתי|בעלי|חבר|חברה|בת הזוג|בן הזוג))/.test(t) && !cart.party && !/זוג (קולה|זירו|טורטיות)/.test(t)) { cart.party = 2; ops.push("2 סועדים"); intents.add("party"); }

  // done / checkout / skip
  if (/(זהו|זה הכל|זה הכול|סיימתי|לתשלום|לסיים|נסיים|תסגור|תסגרי|that's all|checkout)/.test(t)) intents.add("done");
  if (/(^| )(לא תודה|לא צריך|בלי שתייה|בלי קינוח|לא רוצה|דלג|תדלג|תדלגי|no thanks)( |$)/.test(t)) intents.add("no");
  if (/(^| )(כן|בטח|יאללה|סגור|אוקיי|ok|תוסיף|תוסיפי)( |$)/.test(t) && t.trim().split(" ").length <= 3) intents.add("yes");
  if (/(כמו בפעם הקודמת|הרגיל שלי|כמו תמיד|אותו דבר כמו פעם)/.test(t)) intents.add("repeat");
  if (/(משלוח|שליח|תביאו|לבית)/.test(t)) { cart.mode = "delivery"; intents.add("delivery"); }
  if (/(איסוף|אאסוף|אני אבוא|לקחת|טייק אווי)/.test(t)) { cart.mode = "pickup"; intents.add("pickup"); }

  // removals: "תוריד את הקולה", "בלי הנאצ'וס", "תבטל טורטיה אחת"
  const rem = t.match(/(?:תוריד|תורידי|תבטל|תבטלי|תמחק|תמחקי|להוריד|לבטל|remove)\s+(?:את\s+)?(?:ה)?(.+?)(?:\s*$|,|\s+ו)/);
  if (rem && !partial) {
    const hit = findAll(" " + rem[1] + " ", ITEM_ALIASES)[0];
    if (hit) {
      const line = [...cart.lines].reverse().find((l) => l.itemId === hit.id);
      if (line) { const n = numberBefore(" " + rem[1], 999) || 1; line.qty -= n; if (line.qty <= 0) cart.lines = cart.lines.filter((x) => x !== line); ops.push(`הורדתי ${itemById(hit.id).name}`); intents.add("remove"); }
    }
    return { cart, ops, understood: ops.length > 0, intents: [...intents] };
  }
  // replace: "תחליף את הקולה לזירו"
  const rep = t.match(/(?:תחליף|תחליפי|להחליף|במקום)\s+(?:את\s+)?(?:ה)?(.+?)\s+(?:ל|ב|עם)\s*(.+?)\s*$/);
  if (rep && !partial) {
    const from = findAll(" " + rep[1] + " ", ITEM_ALIASES)[0];
    const to = findAll(" " + rep[2] + " ", ITEM_ALIASES)[0] || findAll(" " + rep[2].replace(/^ה/, "") + " ", ITEM_ALIASES)[0];
    if (from && to) {
      const line = [...cart.lines].reverse().find((l) => l.itemId === from.id);
      if (line) { const nl = makeLine(to.id, { qty: line.qty }); cart.lines[cart.lines.indexOf(line)] = nl; ops.push(`החלפתי ${itemById(from.id).name} ב${itemById(to.id).name}`); intents.add("replace"); return { cart, ops, understood: true, intents: [...intents] }; }
    }
  }

  // "עוד אחת אותו דבר" / "עוד אחד כזה" -> duplicate the last main
  if (/עוד (אחת|אחד|אחת כזאת|אחד כזה)|(אותו דבר|כזאת|כזה) (גם )?(לה|לו|בשבילה|בשבילו|לאשתי|לבעלי)|גם (לה|לו) אותו דבר/.test(t) && !findAll(t, ITEM_ALIASES).length) {
    const lm = [...cart.lines].reverse().find((l) => itemById(l.itemId).groups);
    if (lm) { lm.qty += 1; ops.push(`עוד ${itemById(lm.itemId).name} זהה`); intents.add("add"); return { cart, ops, understood: true, intents: [...intents] }; }
  }

  // segment by commas and "ו" before a number/item/"אחת"
  const segs = t.split(/,|\s(?=ו(?:עוד|אחת|אחד|השני|השנייה|שתי|שני|שלוש|ארבע|חמש|[0-9]|ל?[א-ת]+ (?:עם|בלי)))/).map((s) => " " + s.trim() + " ").filter((s) => s.trim());
  let lastMain = null; // last main line touched
  let splitFrom = null; // multi-qty line being split by "אחת עם... ואחת עם..."
  let splitUsed = 0;

  for (let seg of segs) {
    seg = seg.replace(/^ ו/, " ");
    const itemHits = findAll(seg, ITEM_ALIASES);
    const optHits = findAll(seg, OPT_ALIASES).filter((o) => !itemHits.some((i) => o.start < i.end && o.end > i.start));
    const startsSplit = /^\s*(אחת|אחד|השנייה|השני|השלישית|השלישי|עוד אחת|עוד אחד|הראשונה|הראשון)\b/.test(seg) || /^\s*(אחת|אחד)\s/.test(seg);

    let targets = [];
    if (itemHits.length) {
      for (const hit of itemHits) {
        const it = itemById(hit.id);
        const q = numberBefore(seg, hit.start) || (/(טורטיות|קערות|קולות|פחיות)/.test(hit.a) ? 2 : 1);
        // "עוד טורטיה" or a new mention -> new line; same drink again merges
        const existing = it.kind !== "main" && cart.lines.find((l) => l.itemId === hit.id);
        if (existing && !partial) { existing.qty += q; targets.push(existing); ops.push(`+${q} ${it.name}`); }
        else if (existing && partial) { existing.qty += q; targets.push(existing); }
        else { const nl = makeLine(hit.id, { qty: q }); cart.lines.push(nl); targets.push(nl); ops.push(`${q > 1 ? q + " × " : ""}${it.name}`); }
        if (it.kind === "main" || it.kind === "kids") { lastMain = targets.at(-1); splitFrom = q > 1 ? lastMain : null; splitUsed = 0; }
        intents.add("add");
      }
      // options in this segment apply to the main(s) mentioned in it
      targets = targets.filter((l) => itemById(l.itemId).groups);
    } else if (optHits.length || /בלי|עם הכל|עם הכול/.test(seg)) {
      if (startsSplit && splitFrom && splitFrom.qty > 1) {
        // split one unit off the multi-quantity line
        splitFrom.qty -= 1;
        const nl = makeLine(splitFrom.itemId, { opts: Object.fromEntries(Object.entries(splitFrom.opts).map(([k, v]) => [k, [...v]])) });
        cart.lines.splice(cart.lines.indexOf(splitFrom), 0, nl);
        splitUsed++;
        targets = [nl];
      } else if (startsSplit && splitFrom && splitFrom.qty === 1) {
        targets = [splitFrom];
      } else if (focus && !lastMain && cart.lines.some((l) => l.lid === focus)) targets = [cart.lines.find((l) => l.lid === focus)];
      else if (lastMain) targets = [lastMain];
      else {
        const lm = [...cart.lines].reverse().find((l) => itemById(l.itemId).groups);
        if (lm) targets = [lm];
      }
    }
    if (!targets.length) continue;

    for (const line of targets) {
      const it = itemById(line.itemId);
      const groups = it.groups || [];
      // negations: "בלי בצל ועגבנייה", "בלי אורז", "בלי כלום"
      const negZones = [];
      seg.replace(/בלי\s+([^,]+?)(?=\s+(?:ו?עם|אבל|ו?תוסיף|ו?תוסיפי|ו?שים|וגם|גם|פלוס)\s|$)/g, (m, z, off) => { negZones.push([off, off + m.length]); return m; });
      // "בלי" removes ingredients only; heat, size, dough and protein words are never negated ("בלי אורז חריף" = no rice, spicy)
      const isNeg = (h) => !["spice", "size", "dough", "protein"].includes(h.g) && negZones.some(([a, b]) => h.start >= a && h.start < b);
      if (/בלי כלום|בלי ירקות/.test(seg)) { line.opts.toppings = []; ops.push("בלי ירקות"); }
      if (/(עם הכל|עם הכול|הכל בפנים|הכול בפנים)/.test(seg) && groups.includes("toppings")) line.opts.toppings = OPTIONS.toppings.items.map((o) => o.id).filter((id) => id !== "jalapeno");
      if (/בלי אורז/.test(seg)) line.opts.rice = [];
      if (/בלי שעועית/.test(seg)) line.opts.beans = [];
      if (/בלי רוטב|בלי רטבים/.test(seg)) line.opts.sauces = [];
      const proteinHits = optHits.filter((h) => h.g === "protein" && !isNeg(h));
      let proteinReset = false;
      for (const h of optHits) {
        if (!groups.includes(h.g)) continue;
        const name = optionById(h.g, h.id).name;
        const sel = line.opts[h.g] || (line.opts[h.g] = []);
        if (isNeg(h)) { line.opts[h.g] = sel.filter((x) => x !== h.id); ops.push(`בלי ${name}`); continue; }
        if (h.g === "protein") {
          if (!proteinReset) { line.opts.protein = []; proteinReset = true; }
          if (!line.opts.protein.includes(h.id) && line.opts.protein.length < OPTIONS.protein.max) line.opts.protein.push(h.id);
          if (proteinHits.length === 1 || line.opts.protein.length) ops.push(name);
        } else if (OPTIONS[h.g].max === 1) { line.opts[h.g] = [h.id]; ops.push(name); }
        else if (!sel.includes(h.id)) {
          if (h.g === "sauces" && !line._sauceReset) { line.opts.sauces = []; line._sauceReset = true; }
          line.opts[h.g].push(h.id);
          ops.push(`+${name}`);
        }
      }
      delete line._sauceReset;
    }
  }
  const understood = ops.length > 0 || intents.size > 0;
  return { cart, ops, understood, intents: [...intents] };
}

// A short summary of a line's build, for receipts and the kitchen.
export function lineSummary(l) {
  const it = itemById(l.itemId);
  if (!it.groups) return "";
  const parts = [];
  const name = (g) => (l.opts[g] || []).map((id) => optionById(g, id)?.name).filter(Boolean);
  if (l.opts.size?.[0] === "xl") parts.push("ענק");
  parts.push(...name("protein"));
  const tops = name("toppings");
  const def = it.defaults?.toppings || [];
  const missing = def.filter((id) => !(l.opts.toppings || []).includes(id)).map((id) => optionById("toppings", id).name);
  const extra = (l.opts.toppings || []).filter((id) => !def.includes(id)).map((id) => optionById("toppings", id).name);
  if (!tops.length && it.groups.includes("toppings")) parts.push("בלי ירקות");
  else { if (missing.length) parts.push("בלי " + missing.join(", ")); if (extra.length) parts.push("+" + extra.join(", +")); }
  if (it.groups.includes("rice") && !(l.opts.rice || []).length) parts.push("בלי אורז");
  parts.push(...name("premium").map((x) => "+" + x));
  const sauces = name("sauces");
  if (sauces.length) parts.push("רוטב " + sauces.join(" ו"));
  const sp = l.opts.spice?.[0];
  if (sp && sp !== "medium") parts.push(optionById("spice", sp).name);
  return parts.join(" · ");
}

// What changed between two carts (for highlights): set of lids added or modified.
export function diffCarts(a, b) {
  const sig = (l) => l.itemId + ":" + l.qty + ":" + JSON.stringify(l.opts);
  const old = new Map(a.lines.map((l) => [l.lid, sig(l)]));
  return new Set(b.lines.filter((l) => old.get(l.lid) !== sig(l)).map((l) => l.lid));
}
