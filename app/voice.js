// The voice call: Fogi leads the order like a great phone agent.
// He asks one short question at a time, shows the answers as round photos,
// and opens the mic by himself after every question, so the customer mostly
// just talks ("four of us", "Danny", "tortilla with steak, no onion").
// Every answer is also one tap, and the recommended choice is preselected,
// so "yes" / "next" moves on.
//   how many → name → what for <name> → meat → rice & beans → toppings →
//   sauce & heat → next diner (or "same for everyone") → sides → drinks →
//   dessert → a deal worth taking → pickup/delivery → pay
import { RESTAURANT, OPTIONS, itemById, optionById } from "./menu.js";
import * as E from "./engine.js";
import { mascot } from "./art.js";
import * as P from "./photos.js";
import { S, setCart, onCart, money, toast, go, showBuilder, syncDraft, builderLid, openDrawer, closeModal } from "./site.js";
import * as Brain from "./brain.js";
import * as D from "./driver.js";
import * as AI from "./ai.js";
import * as Live from "./live.js";
import * as Speech from "./speech.js";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ls = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem("fog:" + k) || "null"); localStorage.setItem("fog:" + k, JSON.stringify(v)); } catch (e) { return null; } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const norm2 = (t) => String(t || "").replace(/\s+/g, " ").trim();

const V = { site: ls("view") !== "full", hist: [], open: false, demo: false, handsFree: false, needTap: false, retries: 0, talkId: 0, speakOn: ls("speak") ?? true, learned: [], busy: false, preview: null, seen: new Set(), kb: false, t0: 0, clock: 0, clock2: 0 };
// phase: party | name | what | build | between | sides | drinks | dessert | deal | review
const G = { phase: "party", focus: null, si: 0, di: 0, touched: new Set(), q: null, deal: null };
const el = {};

const MAINS = ["tortilla", "bowl", "tacos", "quesadilla", "kids"];
const SIDES = ["onion-rings", "potato-balls", "empanadas", "poppers", "nachos-grande", "nachos", "fries", "sweet-fries", "corn"];
const DRINKS = ["cola", "cola-zero", "sprite", "water", "lemonade", "oj", "icetea", "horchata", "corona"];
const DESSERTS = ["churros", "tres"];

// A dish is at most 4 short questions. Dough and XL ride along with the meat.
// Nothing is mandatory: a dish has at most two short questions, and "ככה טוב" finishes it.
const STEPS = [
  { key: "protein", groups: ["protein"], extras: ["dough", "size"], q: (n, it) => `${n ? n + ", " : ""}איזה בשר ב${it.name}? הכי מוזמן זה עוף.` },
  { key: "tweak", groups: ["rice", "beans", "toppings", "premium", "sauces", "spice"], q: () => "רוצים לשנות משהו בפנים, ברוטב או בחריפות, או ככה טוב?" },
];
const stepsOf = (line) => { const it = itemById(line.itemId); return STEPS.filter((s) => s.groups.some((g) => it.groups?.includes(g))); };
const GROUP_LABEL = { protein: "בשר", dough: "טורטיה", size: "גודל", rice: "אורז", beans: "שעועית", toppings: "ירקות", premium: "תוספות מיוחדות", sauces: "רוטב (2 בלי תוספת)", spice: "חריפות" };

const focusLine = (c = S.cart) => c.lines.find((l) => l.lid === G.focus);
const isMain = (l) => ["main", "kids"].includes(itemById(l.itemId).kind);
const mains = (c = S.cart) => c.lines.filter(isMain);
const eaters = (c = S.cart) => mains(c).reduce((s, l) => s + l.qty, 0);
const party = () => S.cart.party || 1;
const dinerName = (i) => S.cart.names?.[i] || (party() === 1 ? "" : `סועד ${i + 1}`);
const qtyOf = (id) => S.cart.lines.filter((l) => l.itemId === id).reduce((s, l) => s + l.qty, 0);
const keepMeta = (c) => { c.names = [...(S.cart.names || [])]; c.noNames = S.cart.noNames; c.upsold = S.cart.upsold; c.dealAsked = S.cart.dealAsked; c.contact = S.cart.contact; return c; };

// ---------------- cart helpers ----------------
function update(mut) {
  const c = keepMeta(E.cloneCart(S.cart));
  mut(c);
  setCart(c, { source: "voice" });
  render();
  if (V.site) syncDraft();
}
function setName(i, name) { update((c) => { c.names[i] = name; c.lines.filter((l) => l.diner === i).forEach((l) => (l.person = name)); }); }

// ---------------- rendering ----------------
function orbit(line, ghost) {
  const it = itemById(line.itemId);
  const picks = [];
  for (const g of ["protein", "rice", "beans", "toppings", "premium", "sauces", "spice"]) {
    if (!it.groups?.includes(g)) continue;
    for (const id of line.opts[g] || []) { const k = P.optKey(g, id); if (P.has(k)) picks.push({ k, name: optionById(g, id)?.name }); }
  }
  const n = picks.length;
  return picks.map((p, i) => {
    const a = (-90 + (360 / Math.max(n, 8)) * i) * (Math.PI / 180);
    const id = line.lid + "|" + p.k;
    const fresh = !V.seen.has(id);
    if (!ghost) V.seen.add(id);
    return `<span class="orb ${fresh ? "fresh" : ""}" style="--x:${Math.cos(a).toFixed(3)};--y:${Math.sin(a).toFixed(3)};--i:${i}" title="${esc(p.name)}">${P.ph(p.k)}</span>`;
  }).join("");
}
function stageHTML() {
  const cart = V.preview || S.cart;
  const line = G.focus ? focusLine(cart) : null;
  const ghostLine = V.preview && !line ? V.preview.lines.find((l) => isMain(l) && !S.cart.lines.some((x) => x.lid === l.lid)) : null;
  const l = line || ghostLine;
  if (["party", "name", "what", "build", "between"].includes(G.phase) || l) {
    if (!l) {
      const nm = G.phase === "party" ? "" : dinerName(G.di);
      return `<div class="dish-stage empty"><div class="plate-c"><span>${G.phase === "party" ? "🍽️" : "?"}</span></div><p class="ds-cap">${nm ? `המנה של <b>${esc(nm)}</b>` : "השולחן שלכם מתחיל כאן"}</p></div>`;
    }
    const it = itemById(l.itemId);
    const done = G.phase !== "build" || !line;
    const key = done ? P.itemKey(l.itemId) : P.baseKey(l.itemId);
    return `<div class="dish-stage ${done ? "done" : "building"}"><div class="ds-ring">${orbit(l, !line)}<div class="ds-center">${P.ph(key, { cls: "ds-ph" })}${done ? `<span class="ds-ok">✓</span>` : ""}</div></div>
      <p class="ds-cap">${l.person ? `<b>${esc(l.person)}</b> · ` : ""}${esc(it.name)} · <em>${money(E.linePrice(l))}</em></p><p class="ds-sum">${esc(E.lineSummary(l))}</p></div>`;
  }
  // the table: everything ordered so far
  return `<div class="table-stage">${cart.lines.map((x) => `<span class="tb-item ${V.preview && !S.cart.lines.some((y) => y.lid === x.lid) ? "ghost" : ""}">${P.itemPh(x.itemId)}${x.qty > 1 ? `<i class="tb-q">×${x.qty}</i>` : ""}<small>${esc(x.person || itemById(x.itemId).name)}</small></span>`).join("") || `<p class="muted">השולחן ריק</p>`}</div>`;
}
function dinersHTML() {
  const n = S.cart.party;
  if (!n || n < 2) return "";
  const done = new Set(mains().map((l) => l.diner));
  return Array.from({ length: Math.min(n, 12) }, (_, i) => `<button class="dn ${i === G.di && ["name", "what", "build"].includes(G.phase) ? "now" : done.has(i) ? "ok" : ""}" data-v="diner" data-val="${i}"><i>${S.cart.names?.[i] ? esc(S.cart.names[i].slice(0, 2)) : i + 1}</i><span>${S.cart.names?.[i] ? esc(S.cart.names[i]) : "סועד"}</span></button>`).join("");
}
function render() {
  el.stage.innerHTML = stageHTML();
  el.diners.innerHTML = dinersHTML();
  el.diners.hidden = !el.diners.innerHTML;
  const now = el.diners.querySelector(".now");
  if (now) el.diners.scrollLeft = now.offsetLeft - el.diners.clientWidth / 2;
  const p = E.priceCart(S.cart);
  el.total.textContent = money(p.total);
  el.total.hidden = !S.cart.lines.length;
  el.save.textContent = p.saving ? `🎉 חסכתם ${money(p.saving)} במבצעים` : "";
  el.next.textContent = nextLabel();
  el.next.classList.toggle("pay", G.phase === "review");
}
const nextLabel = () => ({ open: "הלאה ←", more: "זהו, לסיכום ←", party: "רק אני ←", name: "בלי שמות ←", what: "דלג ←", build: G.si >= (focusLine() ? stepsOf(focusLine()).length - 1 : 0) ? "המנה מוכנה ✓" : "כן, הלאה ←", sides: "הלאה ←", drinks: "הלאה ←", dessert: "הלאה ←", deal: "לא תודה ←", review: "לתשלום ✓" })[G.phase] || "הלאה ←";

// ---------------- Fogi speaks ----------------
function ask(text, optsFn, { say } = {}) {
  G.q = { text, optsFn };
  el.root.dataset.phase = G.phase;
  el.qtext.textContent = text;
  el.qtext.classList.remove("in"); void el.qtext.offsetWidth; el.qtext.classList.add("in");
  drawOpts();
  render();
  talk(say || text);
  siteShow();
}
function drawOpts() { const y = el.opts.scrollTop; el.opts.innerHTML = G.q?.optsFn ? G.q.optsFn() : ""; el.opts.scrollTop = y; }
function heard(text) { el.heard.textContent = text; el.heard.hidden = !text; }

function talk(text) {
  clearTimeout(V.clock2);
  const id = ++V.talkId;
  Speech.abort();
  el.root.classList.add("talking");
  const after = () => { if (id !== V.talkId) return; el.root.classList.remove("talking"); listenSoon(); };
  if (V.speakOn && Speech.SP.canSpeak && !V.demo) Speech.say(text).then(after);
  else { V.clock2 = setTimeout(() => id === V.talkId && el.root.classList.remove("talking"), Math.min(2400, 400 + text.length * 35)); setTimeout(listenSoon, 300); }
}
function listenSoon() {
  if (!V.handsFree || !V.open || V.demo || V.busy || V.needTap) return;
  setTimeout(() => { if (V.handsFree && V.open && !V.demo && !V.busy && !Speech.SP.listening && !Speech.SP.speaking) startListening(false); }, 200);
}
function micUI(on) {
  el.mic.classList.toggle("on", on);
  el.mic.classList.toggle("tap", !on && V.needTap);
  el.mic.setAttribute("aria-pressed", String(on));
  el.root.classList.toggle("listening", on);
  el.status.textContent = on ? "מקשיב… דברו חופשי" : V.needTap ? "לחצו על המיקרופון כדי לענות" : Speech.SP.canListen ? "לחצו על המיקרופון ודברו" : "לחצו על תשובה או הקלידו";
}
function startListening(fromTap) {
  if (!Speech.SP.canListen) return noMic();
  Speech.startMeter();
  Speech.hush();
  V.needTap = false;
  Speech.listen({
    onPartial: (t) => partial(t),
    onFinal: (t) => { V.retries = 0; partial(""); commit(t); },
    onState: (st, reason) => {
      if (st === "listening") return micUI(true);
      micUI(false);
      if (!V.open || st !== "idle") return;
      // when the mic opened by itself (not from a tap), the browser may refuse: just ask for one tap
      if (!fromTap && ["not-allowed", "audio-capture", "busy"].includes(reason)) { V.needTap = true; micUI(false); return; }
      if (["not-allowed", "service-not-allowed", "audio-capture", "language-not-supported", "network"].includes(reason)) {
        V.handsFree = false;
        micProblem(reason);
      } else if (reason === "no-speech" && V.handsFree) {
        if (V.retries++ < 1) listenSoon(); else { V.needTap = true; V.retries = 0; micUI(false); }
      }
    },
  });
}
// When the browser can't listen, fall back to the phone keyboard's own dictation
// (the 🎙️ on the iPhone/Android keyboard works in every app and browser).
const MIC_HELP = {
  "not-allowed": "צריך לאשר גישה למיקרופון: לחצו על סמל המנעול/aA ליד הכתובת ← מיקרופון ← לאפשר.",
  "service-not-allowed": "באייפון צריך להפעיל הכתבה: הגדרות ← כללי ← מקלדת ← הפעלת הכתבה. או לפתוח את הקישור בספארי.",
  "audio-capture": "לא נמצא מיקרופון, או שאפליקציה אחרת משתמשת בו.",
  "network": "זיהוי הדיבור צריך חיבור לאינטרנט.",
  "language-not-supported": "הדפדפן הזה לא מזהה עברית. נסו בכרום או בספארי.",
  "no-start": "הדפדפן הזה לא מאפשר לדף להקשיב. נסו לפתוח את הקישור בכרום או בספארי.",
  "busy": "המיקרופון תפוס רגע. נסו ללחוץ שוב.",
  "unsupported": "בדפדפן הזה אין זיהוי דיבור. פתחו את הקישור בכרום או בספארי.",
};
function micProblem(reason) {
  micUI(false);
  V.kb = true; el.kbRow.hidden = false;
  el.input.placeholder = "לחצו על 🎙️ שבמקלדת ודברו…";
  try { el.input.focus(); } catch (e) {}
  toast(`${MIC_HELP[reason] || MIC_HELP.unsupported} בינתיים: 🎙️ שבמקלדת של הטלפון עובד מצוין.`);
  el.status.textContent = "מדברים דרך 🎙️ שבמקלדת, או לוחצים על תשובה";
}
function noMic() { micProblem("unsupported"); }

// ---------------- option widgets ----------------
const circle = ({ key, label, sub = "", on = false, v, val = "", g = "", badge = "", fallback, cls = "" }) =>
  `<button class="oc ${on ? "on" : ""} ${cls}" data-v="${v}" data-val="${esc(val)}" ${g ? `data-g="${g}"` : ""}><span class="oc-ph">${key ? P.ph(key, { fallback }) : `<i class="ph ph-none">${fallback || ""}</i>`}${badge ? `<i class="oc-b">${badge}</i>` : ""}</span><b>${esc(label)}</b>${sub ? `<small>${sub}</small>` : ""}</button>`;
const chips = (list) => `<div class="qchips">${list.map(([label, v, val = ""]) => `<button data-v="${v}" data-val="${esc(val)}">${esc(label)}</button>`).join("")}</div>`;
const itemCircles = (ids, { counter } = {}) => `<div class="ocs">${ids.filter((id) => !S.soldOut.has(id)).map((id) => {
  const it = itemById(id);
  const q = counter ? qtyOf(id) : 0;
  return `<div class="oc-w">${circle({ key: P.itemKey(id), label: it.name, sub: money(it.price), on: q > 0, v: counter ? "inc" : "main", val: id, badge: q ? (q > 1 ? "×" + q : "✓") : "" })}${q && counter ? `<button class="oc-minus" data-v="dec" data-val="${id}" aria-label="פחות ${esc(it.name)}">−</button>` : ""}</div>`;
}).join("")}</div>`;
function groupBlock(g, line, { small } = {}) {
  const def = OPTIONS[g];
  const sel = line.opts[g] || [];
  const none = def.min === 0 && def.max === 1 ? circle({ label: "בלי", v: "opt", g, val: "__none", on: !sel.length, fallback: "✕", cls: "none" }) : "";
  const items = g === "size" ? def.items.filter((o) => o.price) : def.items;
  return `<section class="og ${small ? "small" : ""}"><h4>${GROUP_LABEL[g]}</h4><div class="ocs">${items.map((o) => circle({ key: P.optKey(g, o.id), label: g === "size" ? "XL ענקית" : o.name, sub: o.price ? `+${o.price}₪` : "", on: sel.includes(o.id), v: "opt", g, val: o.id, fallback: g === "size" ? "XL" : "•" })).join("")}${none}</div></section>`;
}

// ---------------- the conversation ----------------
function askParty(lead = "") {
  G.phase = "party";
  ask(`${lead}כמה אתם היום?`, () => `<div class="nums">${[1, 2, 3, 4, 5, 6].map((n) => `<button data-v="party" data-val="${n}">${n === 1 ? "רק אני" : n}</button>`).join("")}<form class="num-other" data-form="party"><input type="number" min="1" max="30" inputmode="numeric" placeholder="אחר" aria-label="מספר סועדים"><button>✓</button></form></div><p class="hint">🎙️ פשוט תגידו, למשל "אנחנו ארבעה"</p>`);
}
function askName(lead = "") {
  G.phase = "name"; G.focus = null;
  const q = party() === 1 ? "על איזה שם ההזמנה?" : G.di === 0 ? "על שם מי המנה הראשונה?" : "ועל שם מי המנה הבאה?";
  ask(lead + q, () => `<form class="name-f" data-form="name"><input placeholder="שם" aria-label="שם" autocomplete="given-name" enterkeyhint="done"><button>✓</button></form><p class="hint">🎙️ פשוט תגידו את השם. השמות יופיעו על המנות, כדי שבמטבח ובשולחן לא יתבלבלו.</p>`);
}
function askWhat(lead = "") {
  G.phase = "what"; G.focus = null;
  const nm = dinerName(G.di);
  const prev = mains().filter((l) => l.diner !== G.di).pop();
  const left = party() - eaters();
  ask(`${lead}${nm ? `מה מזמינים ל${nm}?` : "מה תרצו להזמין?"}`, () => `${prev ? chips([[`🔁 אותו דבר כמו ${prev.person || "הקודם"}`, "same"], ...(left > 1 ? [[`🔁 אותו דבר לכל ה-${left} הנותרים`, "sameAll"]] : [])]) : ""}${itemCircles(MAINS)}`);
}
function startDish(lid, lead = "") {
  G.focus = lid; G.si = 0; G.touched = new Set(); G.skip = null;
  G.phase = "build";
  askStep(lead);
}
function askStep(lead = "") {
  const line = focusLine();
  if (!line) return afterDish(lead);
  const steps = stepsOf(line);
  while (G.skip?.has(G.si)) G.si++;
  if (G.si >= steps.length) { G.skip = null; return finishDish(lead); }
  G.phase = "build"; G.touched = new Set();
  const st = steps[G.si];
  const it = itemById(line.itemId);
  const q = st.q(G.si === 0 ? line.person : "", it);
  ask(lead + q, () => {
    const l = focusLine();
    if (!l) return "";
    const extras = (st.extras || []).filter((g) => it.groups.includes(g));
    return st.groups.filter((g) => it.groups.includes(g)).map((g) => groupBlock(g, l)).join("") + extras.map((g) => groupBlock(g, l, { small: true })).join("") + `<p class="hint">🎙️ אפשר להגיד הכל במשפט אחד, למשל "אנטריקוט, בלי בצל, חריף"</p>`;
  }, { say: (lead + q).replace(/ סימנתי את הקלאסיות\. מה להוריד או להוסיף\?/, " להוריד או להוסיף משהו?") });
}
function nextStep() { G.si++; askStep(); }
function finishDish(lead = "") {
  const line = focusLine();
  const nm = line?.person;
  G.phase = "between";
  render();
  const msg = `${lead}${line ? `${itemById(line.itemId).name}${nm ? ` של ${nm}` : ""} מוכנה ✓ ` : ""}`;
  G.focus = null;
  if (V.site && line && builderLid() === line.lid) { syncDraft(); D.point($("#modal [data-act=b-save]"), { click: true }).then(() => afterDish(msg)); return; }
  setTimeout(() => afterDish(msg), 450);
}
function afterDish(lead = "") { return askMore(lead); }
function afterDishOld(lead = "") {
  const n = party();
  const used = new Set(mains().map((l) => l.diner));
  let nxt = -1;
  for (let i = 0; i < n; i++) if (!used.has(i)) { nxt = i; break; }
  if (nxt >= 0 && eaters() < n) { G.di = nxt; return S.cart.names?.[nxt] || S.cart.noNames ? askWhat(lead) : askName(lead); }
  askSides(lead);
}
// The open conversation: the customer orders whatever they like, in any order.
function askOpen(lead = "") {
  G.phase = "open"; G.focus = null;
  ask(`${lead}מה בא לכם להזמין?`, () => `${itemCircles(MAINS)}<div class="ocs" style="margin-top:10px">${["cola", "water", "lemonade", "fries", "onion-rings"].filter((id) => !S.soldOut.has(id)).map((id) => { const it = itemById(id); return `<div class="oc-w">${circle({ key: P.itemKey(id), label: it.name, sub: money(it.price), v: "inc", val: id })}</div>`; }).join("")}</div>`, { say: `${lead}מה בא לכם להזמין? אפשר להגיד הכל, אפילו רק משהו לשתות.` });
}
function suggestion() {
  const c = E.counts(S.cart);
  if (!c.drink && (c.main || c.kids)) return "אולי משהו לשתות?";
  if (!c.side && c.main + c.kids >= 2) return "משהו בצד לשולחן?";
  return "";
}
function askMore(lead = "") {
  G.phase = "more"; G.focus = null;
  const sug = suggestion();
  ask(`${lead}עוד משהו?${sug ? " " + sug : ""}`, () => itemCircles(!E.counts(S.cart).drink ? [...DRINKS, ...SIDES] : [...SIDES, ...DRINKS, ...DESSERTS], { counter: true }) + chips([["זהו, לסיכום ←", "done"]]));
}
// Business rules the restaurant taught Fogi (e.g. minimum order for delivery).
function minProblem() {
  if (S.cart.mode !== "delivery" || !RESTAURANT.minDelivery) return "";
  const p = E.priceCart(S.cart);
  const sub = p.total - (p.delivery || 0);
  return sub < RESTAURANT.minDelivery ? `למשלוח יש אצלנו מינימום של ${RESTAURANT.minDelivery} ₪, וכרגע יש ${sub}. חסרים ${RESTAURANT.minDelivery - sub} ₪. רוצים להוסיף משהו, או לעבור לאיסוף?` : "";
}
function askSides(lead = "") {
  G.phase = "sides"; G.focus = null;
  ask(`${lead}משהו בצד לשולחן?`, () => itemCircles(SIDES, { counter: true }), { say: `${lead}משהו בצד לשולחן? טבעות בצל, כדורי פירה, אמפנדס?` });
}
function askDrinks(lead = "") {
  G.phase = "drinks";
  const need = Math.max(0, party() - E.counts(S.cart).kids);
  ask(`${lead}ומה שותים?${need > 1 ? ` (${need} שתיות)` : ""}`, () => itemCircles(DRINKS, { counter: true }));
}
function askDessert(lead = "") {
  G.phase = "dessert";
  const meal = E.priceCart(S.cart).deals.some((d) => d.id !== "dessert");
  ask(`${lead}מקום לקינוח?${meal ? " עם הארוחה רק 15 ₪" : ""}`, () => itemCircles(DESSERTS, { counter: true }));
}
function askDeal(lead = "") {
  const n = E.dealNudges(S.cart).find((x) => !S.soldOut.has(x.itemId));
  if (!n || S.cart.dealAsked) return askReview(lead);
  update((c) => (c.dealAsked = true));
  G.phase = "deal"; G.deal = n;
  const it = itemById(n.itemId);
  const what = `${n.qty > 1 ? n.qty + " " : ""}${it.name}`;
  ask(`${lead}💡 טיפ: עם ${what} ${n.delta <= 0 ? "בלי תוספת תשלום" : `ב-${n.delta} ₪ בלבד`} זה נהיה ${n.deal.split(" + ")[0]}. להוסיף?`, () => `<div class="dl-card">${P.itemPh(n.itemId, { cls: "dl-ph" })}<div><b>${esc(what)}</b><small>${esc(n.deal)}</small><em>${n.delta <= 0 ? "בלי תוספת" : "+" + money(n.delta)} <s>${money(n.listPrice)}</s></em></div></div>${chips([["✓ כן, להוסיף", "dealYes"], ["לא תודה", "dealNo"]])}`);
}
function askReview(lead = "") {
  G.phase = "review"; G.focus = null;
  const p = E.priceCart(S.cart);
  ask(`${lead}זו ההזמנה: ${p.count} פריטים, ${money(p.total)}${p.saving ? `, כולל ${money(p.saving)} הנחה` : ""}. איסוף או משלוח?`, () => {
    const q = E.priceCart(S.cart);
    return `<div class="sum">${S.cart.lines.map((l) => `<div class="sum-l">${P.itemPh(l.itemId)}<span><b>${l.qty > 1 ? l.qty + "× " : ""}${esc(itemById(l.itemId).name)}${l.person ? ` · ${esc(l.person)}` : ""}</b><small>${esc(E.lineSummary(l))}</small></span><em>${money(E.linePrice(l) * l.qty)}</em><button class="rmx" data-v="rm" data-val="${l.lid}" aria-label="הסרה">×</button></div>`).join("")}
    ${q.deals.map((d) => `<div class="sum-d">🎉 ${esc(d.name)}<b>−${money(d.gain)}</b></div>`).join("")}<div class="sum-t"><span>סה"כ</span><b>${money(q.total)}</b></div></div>
    <div class="seg2"><button data-v="mode" data-val="pickup" class="${S.cart.mode !== "delivery" ? "on" : ""}">🛍️ איסוף · ${RESTAURANT.prepMinutes} דק'</button><button data-v="mode" data-val="delivery" class="${S.cart.mode === "delivery" ? "on" : ""}">🛵 משלוח · ${RESTAURANT.deliveryMinutes} דק'</button></div>${chips([["+ עוד מנה", "more"], ["+ עוד שתייה", "moreDrinks"]])}`;
  }, { say: `${lead}זו ההזמנה: ${p.count} פריטים, ${p.total} שקלים. איסוף או משלוח?` });
}
function next() {
  switch (G.phase) {
    case "open": return S.cart.lines.length ? askDeal() : reask("מה בא לכם? אפשר גם רק שתייה.");
    case "more": return askDeal();
    case "party": return setParty(1);
    case "name": return noNames();
    case "what": return afterDishSkip();
    case "build": return nextStep();
    case "sides": return askDrinks();
    case "drinks": return askDessert();
    case "dessert": return askDeal();
    case "deal": return askReview();
    case "review": return pay();
    case "cname": return reask("על איזה שם לרשום את ההזמנה? מספיק שם פרטי.");
    case "phone": return askConfirm();
    case "confirm": return submitOrder();
  }
}
function afterDishSkip() { update((c) => (c.party = Math.max(1, eaters(c) || 1))); afterDish(); }
function setParty(n) {
  n = Math.max(1, Math.min(30, n));
  update((c) => { c.party = n; });
  G.di = 0;
  askName(n === 1 ? "מעולה. " : `${n} סועדים, מעולה. `);
}
function noNames() { update((c) => { c.noNames = true; }); askWhat(); }
// Checkout: Fogi fills the restaurant's own form, asks what's missing, and sends.
async function pay() {
  if (!S.cart.lines.length) return askOpen("ההזמנה עוד ריקה. ");
  const mp = minProblem();
  if (mp) { G.phase = "more"; return reask(mp); }
  if (!V.site) setView(true);
  closeModal();
  const cartBtn = $(".cart-btn");
  if (cartBtn) await D.point(cartBtn, { tap: true });
  go("checkout");
  await wait(350);
  const f = D.scan().fields;
  const name = S.cart.names?.find(Boolean);
  if (f.name && !f.name.value && name) await D.typeInto(f.name, name);
  if (f.name && !f.name.value) return askCheckoutName();
  askPhone();
}
function askCheckoutName(lead = "") {
  G.phase = "cname";
  ask(`${lead}על איזה שם לרשום את ההזמנה?`, () => `<form class="name-f" data-form="cname"><input placeholder="שם" aria-label="שם" autocomplete="name"><button>✓</button></form>`);
}
async function askPhone(lead = "") {
  const f = D.scan().fields;
  const known = S.cart.contact?.phone || (f.phone?.value || "").trim();
  if (known && f.phone) { if (!f.phone.value) await D.typeInto(f.phone, known); return askConfirm(lead); }
  G.phase = "phone";
  ask(`${lead}מה מספר הטלפון? נשלח אליו עדכון כשההזמנה מוכנה.`, () => `<form class="name-f" data-form="phone"><input type="tel" inputmode="tel" placeholder="050-0000000" aria-label="טלפון" autocomplete="tel"><button>✓</button></form><p class="hint">🎙️ פשוט תגידו את המספר</p>`);
}
const DIGIT = { "אפס": 0, "אחת": 1, "אחד": 1, "שתיים": 2, "שתים": 2, "שניים": 2, "שלוש": 3, "שלושה": 3, "ארבע": 4, "ארבעה": 4, "חמש": 5, "חמישה": 5, "שש": 6, "שישה": 6, "שבע": 7, "שבעה": 7, "שמונה": 8, "תשע": 9, "תשעה": 9 };
async function setPhone(raw) {
  const digits = String(raw).replace(/ו?(אפס|אחת|אחד|שתיים|שתים|שניים|שלושה|שלוש|ארבעה|ארבע|חמישה|חמש|שישה|שש|שבעה|שבע|שמונה|תשעה|תשע)/g, (m, w) => DIGIT[w]).replace(/\D/g, "");
  if (digits.length < 9 || digits.length > 12) return reask("לא קלטתי את כל המספר. אפשר להגיד אותו שוב, ספרה אחרי ספרה?");
  update((c) => (c.contact = { ...(c.contact || {}), phone: digits }));
  const f = D.scan().fields;
  if (f.phone) await D.typeInto(f.phone, digits.replace(/^(\d{3})(\d+)/, "$1-$2"));
  if (S.cart.mode === "delivery" && f.address && !f.address.value) return askAddress();
  askConfirm("רשמתי. ");
}
function askAddress(lead = "") {
  G.phase = "address";
  ask(`${lead}לאיזו כתובת לשלוח?`, () => `<form class="name-f" data-form="address"><input placeholder="רחוב, מספר, עיר" aria-label="כתובת" autocomplete="street-address"><button>✓</button></form>`);
}
async function setAddress(a) { const f = D.scan().fields; if (f.address) await D.typeInto(f.address, a); update((c) => (c.contact = { ...(c.contact || {}), address: a })); askConfirm("מעולה. "); }
function askConfirm(lead = "") {
  const nf = D.scan().fields.name;
  if (nf && !nf.value.trim()) return askCheckoutName(lead);
  G.phase = "confirm";
  const p = E.priceCart(S.cart);
  const when = S.cart.mode === "delivery" ? `משלוח בעוד כ-${RESTAURANT.deliveryMinutes} דקות` : `איסוף בעוד כ-${RESTAURANT.prepMinutes} דקות`;
  ask(`${lead}לשלוח את ההזמנה? ${money(p.total)}, ${when}.`, () => `${chips([["✓ כן, לשלוח", "send"], ["רגע, עוד משהו", "more"]])}<p class="hint">💳 בדמו לא מתבצע חיוב. בגרסה האמיתית התשלום עובר בספק סליקה מאובטח (אשראי, Bit, Apple Pay).</p>`);
  const submit = $("#co button[type=submit]");
  if (submit) D.glow([submit]);
}
async function submitOrder() {
  const submit = $("#co button[type=submit]");
  if (!submit) return pay();
  G.phase = "sent";
  D.clearGlow();
  await D.point(submit, { click: true });
  await wait(400);
  el.qtext.textContent = "ההזמנה נשלחה למטבח! 🎉";
  talk(`ההזמנה נשלחה למטבח! ${S.cart.mode === "delivery" ? "נתראה בקרוב" : `מחכה לכם בעוד ${RESTAURANT.prepMinutes} דקות`}. בתיאבון!`);
  setTimeout(() => close(), 3200);
}
function addMain(id) {
  let lid;
  update((c) => { const l = E.makeLine(id); l.diner = G.di; l.person = c.names[G.di] || null; c.lines.push(l); lid = l.lid; if (!c.party) c.party = 1; });
  if (!itemById(id).groups) { G.focus = lid; return finishDish(); }
  startDish(lid);
}
function sameAs(all) {
  const prev = mains().filter((l) => l.diner !== G.di).pop();
  if (!prev) return askWhat();
  const targets = all ? Array.from({ length: party() }, (_, i) => i).filter((i) => !mains().some((l) => l.diner === i)) : [G.di];
  update((c) => { for (const i of targets) c.lines.push({ ...prev, lid: E.newLid(), qty: 1, diner: i, person: c.names[i] || null, opts: JSON.parse(JSON.stringify(prev.opts)) }); });
  afterDish(`${targets.length > 1 ? `${targets.length} מנות זהות` : "אותו דבר"} ✓ `);
}

// ---------------- answers (voice or typing) ----------------
const YES = /^(כן|יאללה|סבבה|מעולה|בטח|אוקיי|אוקי|ok|נכון|הלאה|המשך|זהו|זה הכל|זה מספיק|ככה טוב|כמו שמציעים|רגיל|כרגיל|תמשיך|תמשיכי|לא צריך|לא תודה|לא|אין|בלי|דלג)[\s!.]*$/;
const NO = /^(לא|לא תודה|לא צריך|אין צורך|בלי|לא רוצה)[\s!.]*$/;
function parseName(t) {
  t = t.replace(/[.,!?]/g, " ").replace(/^\s*(היי|שלום|אוקיי|כן|אז)\s+/, "").replace(/^\s*(קוראים לי|קוראים לו|קוראים לה|שמי|השם שלי|השם|אני|זה|זאת|זו)\s+/, "").trim();
  const w = t.split(/\s+/).filter(Boolean);
  return w.slice(0, w.length > 1 && w[1].length > 1 && w.join(" ").length <= 14 ? 2 : 1).join(" ");
}
async function commit(text) {
  text = (text || "").trim();
  if (!text || V.busy) return;
  V.preview = null;
  heard("🗣️ " + text);
  const ph = G.phase;
  if (/לתשלום|לשלם|סיימנו/.test(text) && S.cart.lines.length && !["party", "name"].includes(ph)) return pay();
  if (ph === "deal") { if (/^(כן|בטח|סבבה|יאללה|אוקיי|למה לא)|תוסיף|תוסיפי|להוסיף/.test(text)) return dealYes(); dealNo(); if (NO.test(text) || YES.test(text)) return; return commit(text); }
  if (ph === "what" && /אותו (ה)?דבר|כמו (ה)?קודם|אותה (ה)?מנה|גם (לו|לה|להם|לכולם)/.test(text)) return sameAs(/כולם|לכל|כולן|להם/.test(text));
  if (/מההתחלה|מהתחלה|להתחיל מחדש|נתחיל מחדש|תתחיל מחדש|לחזור לתפריט|חזרה לתפריט|לבטל הכל|לבטל את הכל|לאפס/.test(text)) return restart();
  if (/^(רגע )?(אחורה|חזרה|תחזור|תחזרי)(?=[\s,.!?]|$)|^חזור(?=[\s,.!?]|$)|שלב אחורה/.test(text)) return goBack();
  if (/מה הזמנתי|מה הזמנו|תסכם|תסכמי|מה יש בהזמנה|מה בסל|מה יש לי/.test(text)) { const p = E.priceCart(S.cart); return reask(S.cart.lines.length ? `עד עכשיו: ${S.cart.lines.map((l) => `${l.qty > 1 ? l.qty + " " : ""}${itemById(l.itemId).name}${l.person ? ` ל${l.person}` : ""}`).join(", ")}. סה"כ ${p.total} שקלים. ${G.q?.text || ""}` : `עוד לא הזמנו כלום. ${G.q?.text || ""}`); }
  if (/כמה (זה )?(עולה|יוצא)|מה המחיר|כמה כסף|כמה יצא/.test(text) && S.cart.lines.length) return reask(`כרגע ${E.priceCart(S.cart).total} שקלים. ${G.q?.text || ""}`);
  if (/מה יש לכם|מה יש בתפריט|מה אתם מוכרים|מה מומלץ|מה אתה ממליץ|מה את ממליצה|מה הכי טעים/.test(text) && !(await Brain.available())) return reask(`יש טורטיה, קערת בוריטו, שלישיית טאקו, קסדייה ומנת ילדים. הכי מוזמנת: טורטיה עם עוף ואורז מקסיקני. ${G.q?.text || ""}`);
  if (ph === "name" && /בלי שמות|לא משנה|דלג|תדלג/.test(text)) return noNames();
  if (ph === "name" && YES.test(text)) return askWhat();
  if (ph === "phone" && (/\d{3}/.test(text.replace(/[\s-]/g, "")) || /אפס|חמש/.test(text))) return setPhone(text);
  if (ph === "address" && text.length > 4 && !YES.test(text)) return setAddress(text);
  if (ph === "cname") {
    const digits = text.replace(/[\s-]/g, "").match(/\d{9,12}/)?.[0];
    const rest = text.replace(/[\d\s-]{7,}/g, " ").replace(/טלפון|מספר|הטלפון|שלי|על שם|השם/g, " ").trim();
    if (digits) { update((c) => (c.contact = { ...(c.contact || {}), phone: digits })); const f = D.scan().fields; if (f.phone) await D.typeInto(f.phone, digits.replace(/^(\d{3})(\d+)/, "$1-$2")); }
    const nm = rest && !YES.test(rest) ? parseName(rest) : "";
    if (nm) { update((c) => { c.names = c.names || []; c.names[0] = c.names[0] || nm; }); const f = D.scan().fields; if (f.name) await D.typeInto(f.name, nm); return askPhone(`תודה ${nm}. `); }
    if (digits) return reask("רשמתי את הטלפון ✓ ועל איזה שם?");
  }
  if (ph === "cname" && false) { const nm = parseName(text); if (nm) { update((c) => { c.names = c.names || []; c.names[0] = c.names[0] || nm; }); const f = D.scan().fields; if (f.name) await D.typeInto(f.name, nm); return askPhone(`תודה ${nm}. `); } }
  if (ph === "confirm") { if (/^(כן|יאללה|סבבה|בטח|תשלח|שלח|לשלוח|אוקיי|מאשר|מאשרת)/.test(text)) return submitOrder(); }

  const r = E.parse(text, S.cart, { focus: ph === "build" ? G.focus : null });
  // Simple, clear answers are handled instantly on the phone; anything else goes to the AI brain.
  const words = text.split(/\s+/).length;
  const simple = YES.test(text) || (ph === "party" && words <= 3 && /\d|אחד|אחת|שניים|שתיים|שלוש|ארבע|חמש|שש|שבע|שמונה|תשע|עשר|רק אני|לבד|זוג/.test(text)) || (ph === "name" && words <= 2 && !r.ops.length) || (r.understood && r.ops.length && words <= 4 && !/\?|מה |איזה |כמה |יש |למה |אפשר |ממליץ/.test(text));
  if (!simple && !V.demo && await brainTurn(text)) return;
  const cart = keepMeta(r.cart);
  const oldIds = new Set(S.cart.lines.map((l) => l.lid));
  const newMains = cart.lines.filter((l) => !oldIds.has(l.lid) && isMain(l));

  if (ph === "party") {
    const WORDS = [[/עשרה|עשר/, 10], [/תשעה|תשע/, 9], [/שמונה/, 8], [/שבעה|שבע/, 7], [/שישה|שש/, 6], [/חמישה|חמש/, 5], [/ארבעה|ארבע/, 4], [/שלושה|שלוש/, 3], [/שניים|שתיים|שנינו|זוג/, 2], [/רק אני|לבד|אחד|אחת/, 1]];
    const n = (cart.party && cart.party !== S.cart.party ? cart.party : 0) || Number((text.match(/\d+/) || [])[0]) || (WORDS.find(([re]) => re.test(text)) || [])[1] || 0;
    if (n) return setParty(n);
  }
  if (ph === "name" && !newMains.length && text.split(/\s+/).length <= 3 && !/\?|^(יש|מה|איזה|כמה|למה|אפשר|תגיד)/.test(text)) {
    const nm = parseName(text);
    if (nm) { setName(G.di, nm); return askWhat(`נעים מאוד ${nm}! `); }
  }
  if (ph === "review" && !r.ops.length && (r.intents.includes("pickup") || r.intents.includes("delivery") || /איסוף|אאסוף|משלוח|תשלחו/.test(text))) {
    const mode = r.intents.includes("delivery") || /משלוח|תשלחו/.test(text) ? "delivery" : "pickup";
    update((c) => (c.mode = mode)); drawOpts();
    return reask(minProblem() || `${mode === "delivery" ? "משלוח" : "איסוף"} ✓ להגיד "לתשלום", או ללחוץ למטה`);
  }
  // the answer changed the order
  if (r.ops.length || newMains.length) {
    newMains.forEach((l, i) => { l.diner = G.di + i; l.person = cart.names[G.di + i] || null; });
    if (!cart.party) cart.party = Math.max(1, eaters(cart));
    const fl = focusLine();
    const before = fl ? JSON.stringify(fl.opts) : null;
    setCart(cart, { source: "voice" });
    if (newMains.length && ["name", "what", "party", "open", "more"].includes(ph)) {
      const said = r.ops.filter((o) => !/סועד/.test(o));
      if (newMains.length === 1) {
        // skip the questions the sentence already answered ("bowl with chicken, no onion")
        const line = newMains[0];
        const txt = said.join(" ");
        G.skip = new Set();
        stepsOf(line).forEach((st, i) => { if (st.groups.some((g) => OPTIONS[g].items.some((o) => txt.includes(o.name)))) G.skip.add(i); });
        G.focus = line.lid; G.si = 0; G.touched = new Set(); G.phase = "build";
        return askStep();
      }
      return afterDish(`רשמתי: ${said.slice(0, 4).join(", ")} ✓ `);
    }
    if (ph === "build") {
      const line = focusLine();
      if (line && before !== JSON.stringify(line.opts)) {
        const steps = stepsOf(line);
        const old = JSON.parse(before);
        let changed = -1;
        steps.forEach((st, i) => { if ([...st.groups, ...(st.extras || [])].some((g) => JSON.stringify(old[g] || []) !== JSON.stringify(line.opts[g] || []))) changed = Math.max(changed, i); });
        if (steps[G.si]?.key === "tweak" && changed === G.si) { drawOpts(); render(); return reask(`${r.ops.slice(0, 3).join(", ")} ✓ עוד משהו במנה, או ככה טוב?`); }
        if (changed >= G.si) { G.si = changed; return nextStep(); }
        drawOpts(); render(); return reask(`${r.ops.slice(0, 3).join(", ")} ✓`);
      }
      // something else added mid-dish ("וקולה"): confirm it and stay on the dish
      if (cart.lines.some((l) => !oldIds.has(l.lid))) { drawOpts(); render(); return reask(`${r.ops.slice(0, 3).join(", ")} ✓ ${G.q?.text || ""}`); }
      // answered with the choice that was already selected ("עוף" when chicken is the default)
      const st = line && stepsOf(line)[G.si];
      if (st && [...st.groups, ...(st.extras || [])].some((g) => OPTIONS[g].items.some((o) => E.norm(text).includes(E.norm(o.name).split(" ")[0])))) return nextStep();
    }
    if (["open", "more"].includes(ph)) return askMore(`${r.ops.slice(0, 3).join(", ")} ✓ `);
    if (["sides", "drinks", "dessert"].includes(ph)) { drawOpts(); render(); return reask(`${r.ops.slice(0, 3).join(", ")} ✓ עוד משהו?`); }
    if (ph === "review") { drawOpts(); render(); return reask(r.intents.includes("delivery") || r.intents.includes("pickup") ? `${S.cart.mode === "delivery" ? "משלוח" : "איסוף"} ✓ להגיד "לתשלום"?` : `${r.ops.slice(0, 3).join(", ")} ✓`); }
    render(); drawOpts(); return listenSoon();
  }
  if (YES.test(text) || r.intents.includes("done") || r.intents.includes("no")) return next();
  // something the quick parser did not get: ask Claude (when available)
  V.busy = true; el.root.classList.add("thinking");
  const ai = await AI.interpret(text, S.cart, { learned: V.learned });
  V.busy = false; el.root.classList.remove("thinking");
  if (ai) {
    const c = keepMeta(E.cloneCart(S.cart));
    AI.applyOps(c, ai.ops, E.makeLine);
    setCart(c, { source: "voice" }); drawOpts(); render();
    if (ai.reply) return reask(ai.reply);
  }
  reask(`לא תפסתי 🙂 ${HINT[G.phase] || "אפשר להגיד את זה במילים אחרות"}`);
}
// ---------------- the AI brain ----------------
const STEP_NAME = { open: "שיחה פתוחה – מה הלקוח רוצה (שום דבר לא חובה)", more: "עוד משהו? (הצעה, לא חובה)", party: "כמה סועדים", name: "שם הסועד", what: "מה מזמינים לסועד", build: "בניית המנה", between: "בניית המנה", sides: "תוספות לשולחן", drinks: "שתייה", dessert: "קינוח", deal: "הצעת מבצע", review: "סיכום, איסוף או משלוח", cname: "שם להזמנה", phone: "טלפון", address: "כתובת", confirm: "אישור ושליחה" };
const flowInfo = () => {
  const l = focusLine();
  return { step: STEP_NAME[G.phase] + (G.phase === "build" && l ? ` – ${stepsOf(l)[G.si]?.key || ""}` : ""), diner: ["name", "what", "build"].includes(G.phase) ? `${G.di + 1}${dinerName(G.di) ? ` (${dinerName(G.di)})` : ""}` : "", dishLine: l ? S.cart.lines.indexOf(l) + 1 : 0, question: G.q?.text || "" };
};
// Steps the customer already answered in one sentence (they differ from the defaults).
function coveredSteps(line) {
  const def = itemById(line.itemId).defaults || {};
  const out = new Set();
  stepsOf(line).forEach((st, i) => { if ([...st.groups, ...(st.extras || [])].some((g) => JSON.stringify([...(line.opts[g] || [])].sort()) !== JSON.stringify([...(def[g] || (OPTIONS[g].default ? [OPTIONS[g].default] : []))].sort()))) out.add(i); });
  return out;
}
function startDishSkipping(lid, lead = "") { G.focus = lid; G.si = 0; G.touched = new Set(); G.phase = "build"; G.skip = coveredSteps(focusLine()); askStep(lead); }
async function brainTurn(text) {
  if (!(await Brain.available())) return false;
  V.busy = true; el.root.classList.add("thinking"); el.status.textContent = "פוגי חושב…";
  const it = { next: false, dishDone: false, goto: null, newMain: null };
  const lineAt = (n) => S.cart.lines[n - 1];
  const exec = async (name, inp) => {
    switch (name) {
      case "set_party": update((c) => (c.party = inp.count)); return `סועדים: ${inp.count}`;
      case "set_diner_name": setName(inp.diner - 1, String(inp.name).trim()); return "נשמר";
      case "add_item": {
        const item = itemById(inp.item_id); if (!item) throw new Error("פריט לא קיים");
        const main = ["main", "kids"].includes(item.kind);
        let lid;
        update((c) => {
          const l = E.makeLine(inp.item_id, { qty: inp.qty || 1 });
          Brain.applyOptionEdits(l, inp);
          if (main) { const d = inp.diner ? inp.diner - 1 : (["party", "name", "what"].includes(G.phase) ? G.di : (c.lines.filter(isMain).length)); l.diner = d; l.person = c.names?.[d] || null; if (!c.party || c.party < d + 1) c.party = Math.max(c.party || 1, d + 1); }
          c.lines.push(l); lid = l.lid;
        });
        if (main) { it.mains = (it.mains || 0) + 1; if (!it.newMain) { it.newMain = lid; it.said = new Set(Object.keys({ ...(inp.options || {}), ...(inp.extra || {}), ...(inp.without || {}) })); } }
        if (!main && V.site) { const card = D.cardFor(item.name); if (card) D.point(D.addButton(card), { tap: true }); }
        return `נוסף בשורה ${S.cart.lines.length}`;
      }
      case "edit_item": { const l = lineAt(inp.line); if (!l) throw new Error("אין שורה כזו"); update((c) => { const x = c.lines[inp.line - 1]; Brain.applyOptionEdits(x, inp); if (inp.qty != null) x.qty = inp.qty; c.lines = c.lines.filter((y) => y.qty > 0); }); if (V.site) siteTapChanges(inp); return "עודכן"; }
      case "remove_item": { if (!lineAt(inp.line)) throw new Error("אין שורה כזו"); update((c) => c.lines.splice(inp.line - 1, 1)); return "הוסר"; }
      case "copy_dish": {
        const src = lineAt(inp.line); if (!src) throw new Error("אין שורה כזו");
        const have = new Set(mains().map((l) => l.diner));
        const to = inp.to_diners?.length ? inp.to_diners.map((d) => d - 1) : Array.from({ length: party() }, (_, i) => i).filter((i) => !have.has(i));
        update((c) => { for (const d of to) c.lines.push({ ...JSON.parse(JSON.stringify(src)), lid: E.newLid(), qty: 1, diner: d, person: c.names?.[d] || null }); });
        return `הועתק ל-${to.length} סועדים`;
      }
      case "set_order_type": update((c) => (c.mode = inp.mode)); return "עודכן";
      case "set_contact": update((c) => (c.contact = { ...(c.contact || {}), ...inp })); return "נשמר";
      case "next_question": it.next = true; it.dishDone = !!inp.dish_done; return "האפליקציה תשאל את השאלה הבאה";
      case "go_to": it.goto = inp.step; return "עוברים";
    }
    throw new Error("כלי לא מוכר");
  };
  let r = null;
  try { r = await Brain.turn({ text, cart: () => S.cart, flow: flowInfo, history: V.hist, learned: V.learned, exec }); } catch (e) { r = null; }
  V.busy = false; el.root.classList.remove("thinking"); micUI(false);
  if (!r) return false;
  V.hist.push({ role: "user", content: text }, { role: "assistant", content: r.reply || "בוצע." });
  V.hist = V.hist.slice(-16);
  const lead = r.reply ? r.reply.replace(/\s*$/, " ") : "";
  drawOpts(); render();
  routeAfterBrain(r, it, lead);
  return true;
}
const HINT = { open: "תגידו מה בא לכם, למשל \"טורטיה עוף\" או \"רק בקבוק מים\".", more: "אפשר להוסיף עוד, או להגיד \"זהו\".", party: "כמה אתם? למשל: \"אנחנו שלושה\".", name: "על שם מי המנה? פשוט תגידו שם, או \"בלי שמות\".", what: "תגידו מנה, למשל \"טורטיה\" או \"קערה\". אפשר גם \"מה יש לכם?\".", build: "תגידו למשל \"עוף\", \"בלי בצל\", \"חריף\", או \"הלאה\".", sides: "למשל \"טבעות בצל\", או \"לא תודה\".", drinks: "למשל \"שתי קולה\", או \"בלי שתייה\".", dessert: "למשל \"צ'ורוס\", או \"לא תודה\".", deal: "\"כן\" או \"לא\"?", review: "\"איסוף\", \"משלוח\" או \"לתשלום\".", phone: "תגידו את מספר הטלפון.", confirm: "\"כן, לשלוח\" או \"רגע\"." };
function afterDishSkipTo() { const used = new Set(mains().map((l) => l.diner)); let i = 0; while (used.has(i)) i++; G.di = i; if (party() < i + 1) update((c) => (c.party = i + 1)); }
function restart() {
  setCart({ ...E.emptyCart(), names: [] }, { source: "voice" });
  G.di = 0; G.focus = null; G.si = 0; G.skip = null; V.seen.clear(); V.hist = [];
  closeModal(); D.clearGlow();
  if (location.hash && location.hash !== "#") go("");
  askOpen("בכיף, מתחילים מההתחלה. ");
}
function goBack() {
  switch (G.phase) {
    case "build": if (G.si > 0) { G.si--; G.skip = null; return askStep("חוזרים שלב. "); } return askWhat("בסדר. ");
    case "open": case "more": return askOpen("בסדר. ");
    case "what": case "name": return G.di > 0 ? (G.di--, askWhat("חוזרים למנה הקודמת. ")) : askParty();
    case "sides": return afterDishBack();
    case "drinks": return askSides("חוזרים. ");
    case "dessert": return askDrinks("חוזרים. ");
    case "deal": case "review": return askDessert("חוזרים. ");
    case "cname": case "phone": case "address": case "confirm": go(""); return askReview("חוזרים לסיכום. ");
  }
  return askParty();
}
function afterDishBack() { const l = mains().pop(); if (l) { G.di = l.diner ?? 0; return startDish(l.lid, "נחזור למנה האחרונה. "); } return askWhat(); }
// When the app asks the next question itself, drop the AI's own closing question
// so Fogi never asks twice.
const noTrailingQ = (t) => { const parts = t.trim().split(/(?<=[.!?])\s+/); while (parts.length > 1 && /\?\s*$/.test(parts[parts.length - 1])) parts.pop(); return parts.length === 1 && /\?\s*$/.test(parts[0]) ? "" : parts.join(" ") + " "; };
function routeAfterBrain(r, it, lead0) {
  const lead = lead0 ? noTrailingQ(lead0) : "";
  if (it.goto) return ({ sides: askSides, drinks: askDrinks, dessert: askDessert, review: askReview, checkout: () => pay() })[it.goto]?.(lead);
  // the customer described several dishes at once: they're done, move on
  if (it.mains > 1 && ["party", "name", "what", "open", "more"].includes(G.phase)) return askMore(lead);
  if (it.newMain && ["party", "name", "what", "open", "more"].includes(G.phase)) {
    if (!it.dishDone) { G.focus = it.newMain; const line = focusLine(); G.si = 0; G.touched = new Set(); G.phase = "build"; G.skip = coveredSteps(line); stepsOf(line).forEach((st, i) => { if (st.groups.some((g) => it.said?.has(g))) G.skip.add(i); }); return askStep(lead); } if (it.dishDone) { G.focus = it.newMain; return finishDish(lead); } return startDishSkipping(it.newMain, lead); }
  if (G.phase === "open" && S.cart.lines.length && !it.next) return askMore(lead);
  if (G.phase === "party" && S.cart.party && !it.next) return askName(lead);
  if (G.phase === "name" && S.cart.names?.[G.di] && !it.next) return askWhat(lead);
  if (it.next) return advanceFlow(lead, it.dishDone);
  siteShow();
  reask(r.reply || "מה עוד?");
  return true;
}
function advanceFlow(lead, dishDone) {
  switch (G.phase) {
    case "open": return S.cart.lines.length ? askMore(lead) : askOpen(lead);
    case "more": return askDeal(lead);
    case "party": return S.cart.party ? askName(lead) : askParty(lead);
    case "name": return askWhat(lead);
    case "what": { const l = mains().find((x) => x.diner === G.di); if (l) { if (dishDone) { G.focus = l.lid; return finishDish(lead); } return startDishSkipping(l.lid, lead); } return afterDish(lead); }
    case "build": if (dishDone) return finishDish(lead); G.si++; return askStep(lead);
    case "sides": return askDrinks(lead);
    case "drinks": return askDessert(lead);
    case "dessert": return askDeal(lead);
    case "deal": return askReview(lead);
    case "review": return pay();
    case "cname": return askPhone(lead);
    case "phone": return askConfirm(lead);
    case "address": return askConfirm(lead);
    case "confirm": return submitOrder();
  }
  return next();
}

// ---------------- the agent on the site (screen takeover) ----------------
function setView(site) {
  V.site = site; ls("view", site ? "site" : "full");
  document.body.classList.toggle("agent-site", site && V.open);
  document.body.classList.toggle("agent-orb", site && V.open);
  placeOpts();
  el.view && (el.view.textContent = site ? "⛶" : "🗗");
  if (!site) { D.clearGlow(); D.hideCursor(); closeModal(); }
  else siteShow();
}
const CAT = { open: "main", what: "main", sides: "side", drinks: "drink", dessert: "dessert" };
async function siteShow() {
  if (!V.site || !V.open) return;
  const ph = G.phase;
  if (["cname", "phone", "address", "confirm", "sent"].includes(ph)) return;
  if (location.hash && !/^#(menu)?$/.test(location.hash) && !["review"].includes(ph)) { go(""); await wait(80); }
  if (ph === "party" || ph === "name") { closeModal(); D.clearGlow(); await D.reveal($("#menu"), { block: "start" }); return; }
  if (CAT[ph]) {
    closeModal();
    const cat = $(`#cat-${CAT[ph]}`);
    await D.reveal(cat, { block: "start" });
    D.glow(cat ? [...cat.querySelectorAll(".card")] : []);
    return;
  }
  if (ph === "build") {
    const l = focusLine();
    if (!l) return;
    if (builderLid() !== l.lid) {
      const card = D.cardFor(itemById(l.itemId).name, $("#menu") || document);
      if (card) await D.point(card, { tap: true });
      showBuilder(l.lid);
      await wait(120);
    }
    const st = stepsOf(l)[G.si];
    const modal = $("#modal");
    const sets = st ? st.groups.map((g) => D.byText(OPTIONS[g].label, { root: modal, sel: "legend" })?.closest("fieldset")).filter(Boolean) : [];
    if (sets[0]) await D.reveal(sets[0], { block: "start" });
    D.glow(sets);
    return;
  }
  if (ph === "deal" && G.deal) { const card = D.cardFor(itemById(G.deal.itemId).name); if (card) { await D.reveal(card); D.glow([card]); } return; }
  if (ph === "review") { closeModal(); D.clearGlow(); const b = $(".cart-btn"); if (b) await D.point(b, { tap: true }); openDrawer(); }
}
// Show the taps for changes the brain made to a dish (chips in the site's builder).
function siteTapChanges(inp) {
  const modal = $("#modal");
  if (!modal || modal.hidden) return;
  for (const part of [inp.set, inp.add, inp.remove, inp.options, inp.extra, inp.without]) for (const [g, ids] of Object.entries(part || {})) for (const id of ids) { const o = optionById(g, id); const b = o && D.byText(o.name, { root: modal, sel: "button" }); if (b) D.point(b, { tap: true }); }
}

// A short reply on the same question, then listen again.
function reask(text) {
  el.qtext.textContent = text;
  talk(text);
}

function dealYes() { const n = G.deal; if (n) update((c) => { c.lines.push(E.makeLine(n.itemId, { qty: n.qty })); c.upsold = (c.upsold || 0) + 1; }); askReview("הוספתי 🎉 "); }
function dealNo() { askReview(); }

// Live preview while the customer is still talking or typing.
function partial(text) {
  if (text && text !== el.live.textContent) AMP.bump = Math.min(0.9, 0.45 + Math.random() * 0.35);
  el.live.textContent = text;
  el.live.hidden = !text;
  if (!text.trim() || ["party", "name"].includes(G.phase)) { if (V.preview) { V.preview = null; render(); } return; }
  const r = E.parse(text, S.cart, { partial: true, focus: G.phase === "build" ? G.focus : null });
  V.preview = r.ops.length ? r.cart : null;
  render();
}

// ---------------- scripted demo ----------------
const SCRIPT = ["טורטיה", "אנטריקוט", "בלי בצל ועם גוואקמולה", "ככה טוב", "וגם קערה עם עוף", "ככה טוב", "שתי קולה ובקבוק מים", "וטבעות בצל", "זהו", "לא תודה", "איסוף"];
async function runDemo() {
  V.demo = true; el.demoBar.hidden = false;
  for (const line of SCRIPT) {
    if (!V.open || !V.demo) break;
    await wait(1500);
    el.root.classList.add("listening");
    const words = line.split(" ");
    for (let i = 1; i <= words.length; i++) { if (!V.demo) break; partial(words.slice(0, i).join(" ")); await wait(260); }
    await wait(250);
    el.root.classList.remove("listening");
    partial(""); await commit(line);
    await wait(900);
  }
  V.demo = false; el.demoBar.hidden = true;
}

// ---------------- open / close ----------------
export function open({ demo, listen } = {}) {
  if (V.open) return;
  V.open = true;
  el.root.hidden = false;
  document.body.classList.add("voice-open");
  document.body.classList.toggle("agent-site", V.site);
  document.body.classList.toggle("agent-orb", V.site);
  placeOpts();
  Speech.unlock();
  V.hist = [];
  V.handsFree = !!listen && !demo && Speech.SP.canListen;
  V.needTap = false; V.retries = 0;
  requestAnimationFrame(ampLoop);
  V.t0 = Date.now(); clearInterval(V.clock); V.clock = setInterval(tick, 1000); tick();
  micUI(false);
  if (demo) { setCart({ ...E.emptyCart(), names: [] }, { source: "voice" }); V.seen.clear(); }
  const c = S.cart;
  G.focus = null; G.di = 0;
  if (!c.lines.length) askOpen("היי, אני פוגי 🌮 ");
  else askMore("ממשיכים מאיפה שעצרנו. ");
  if (demo) runDemo();
  else if (V.handsFree && !(V.speakOn && Speech.SP.canSpeak)) startListening(true);
}
// The two voice orbs breathe, and the one who's talking moves with the speech.
const AMP = { f: 0, m: 0, bump: 0, word: 0 };
Speech.SP.onWord = () => { AMP.word = 0.55 + Math.random() * 0.35; };
// On the site, Fogi is just a round icon with a speech bubble: the answers live inside the bubble.
function placeOpts() {
  const bubble = el.root.querySelector(".ag-b");
  if (V.site) bubble.appendChild(el.opts);
  else el.root.querySelector(".agent").after(el.opts);
}
function ampLoop() {
  if (!V.open) return;
  const t = performance.now() / 1000;
  const talking = el.root.classList.contains("talking"), listening = el.root.classList.contains("listening");
  // Fogi: his real loudness (server voice), or word beats from the phone's voice
  const out = Speech.outLevel();
  const tf = talking ? (out != null ? 0.12 + out * 0.9 : Math.max(0.25 + 0.3 * Math.abs(Math.sin(t * 6.7) * Math.sin(t * 2.3 + 1.3)), AMP.word)) : 0.03 + 0.02 * Math.sin(t * 1.5);
  AMP.word *= 0.9;
  // You: the real loudness of your voice from the mic (like ChatGPT), or the words as they arrive
  const mic = Speech.micLevel();
  const tm = listening ? (mic != null ? Math.max(0.06, mic * 1.1) : Math.max(0.12 + 0.06 * Math.sin(t * 2.4), AMP.bump)) : 0.02;
  AMP.bump *= 0.93;
  AMP.f += (tf - AMP.f) * 0.3; AMP.m += (tm - AMP.m) * 0.35;
  el.orbF.style.setProperty("--amp", AMP.f.toFixed(3));
  el.orbM.style.setProperty("--amp", (V.site && talking ? AMP.f : AMP.m).toFixed(3));
  el.orbF.classList.toggle("live", talking);
  el.orbM.classList.toggle("live", listening);
  requestAnimationFrame(ampLoop);
}
function tick() { const s = Math.floor((Date.now() - V.t0) / 1000); el.timer.textContent = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; }
export function close() {
  V.open = false; V.demo = false; V.handsFree = false; V.talkId++;
  clearInterval(V.clock);
  Speech.abort(); Speech.hush(); Speech.stopMeter();
  el.root.hidden = true;
  document.body.classList.remove("voice-open", "agent-site", "agent-orb");
  D.clearGlow(); D.hideCursor();
  V.preview = null;
}

function onClick(e) {
  const b = e.target.closest("[data-v]");
  if (!b) return;
  const v = b.dataset.v, val = b.dataset.val;
  if (!["mic", "fogi", "speak", "close", "stop-demo", "demo", "kb", "view"].includes(v)) { Speech.abort(); partial(""); }
  Speech.unlock();
  if (v === "close") return close();
  if (v === "mic") {
    // a tap while listening never cancels you: with words already heard it means "I'm done, go"
    if (Speech.SP.listening) { if (norm2(el.live.textContent)) Speech.stop(); return; }
    if (!Speech.SP.canListen) return noMic();
    V.handsFree = true; V.talkId++; el.root.classList.remove("talking");
    return startListening(true);
  }
  if (v === "fogi") {
    if (!Speech.SP.canListen) return noMic();
    V.handsFree = true; V.talkId++; Speech.hush(); el.root.classList.remove("talking");
    return startListening(true);
  }
  if (v === "kb") { V.kb = !V.kb; el.kbRow.hidden = !V.kb; if (V.kb) el.input.focus(); return; }
  if (v === "next") return next();
  if (v === "party") return setParty(Number(val));
  if (v === "nonames") return noNames();
  if (v === "main") { heard("👆 " + itemById(val).name); return addMain(val); }
  if (v === "same" || v === "sameAll") return sameAs(v === "sameAll");
  if (v === "opt") return pickOpt(b.dataset.g, val);
  if (v === "inc" || v === "dec") {
    update((c) => { const ex = c.lines.find((l) => l.itemId === val); if (v === "inc") { if (ex) ex.qty++; else c.lines.push(E.makeLine(val)); } else if (ex) { ex.qty--; if (!ex.qty) c.lines = c.lines.filter((x) => x !== ex); } });
    if (V.site && v === "inc") { const card = D.cardFor(itemById(val).name); if (card) D.point(D.addButton(card), { tap: true }); }
    return drawOpts();
  }
  if (v === "dealYes") return dealYes();
  if (v === "dealNo") return dealNo();
  if (v === "mode") { update((c) => (c.mode = val)); drawOpts(); return reask(minProblem() || `${val === "delivery" ? "משלוח" : "איסוף"} ✓ אפשר לשלם`); }
  if (v === "done") return askDeal();
  if (v === "more") { G.di = party(); update((c) => { c.party = party() + 1; }); return S.cart.noNames ? askWhat("עוד מנה? ") : askName("עוד מנה? "); }
  if (v === "moreDrinks") return askDrinks();
  if (v === "rm") { update((c) => (c.lines = c.lines.filter((l) => l.lid !== val))); return drawOpts(); }
  if (v === "diner") { const i = Number(val); const l = mains().find((x) => x.diner === i); G.di = i; if (l) return startDish(l.lid, `נעדכן את המנה של ${l.person || dinerName(i)}. `); return S.cart.names?.[i] || S.cart.noNames ? askWhat() : askName(); }
  if (v === "speak") { V.speakOn = !V.speakOn; ls("speak", V.speakOn); b.setAttribute("aria-pressed", String(V.speakOn)); b.textContent = V.speakOn ? "🔊" : "🔇"; if (!V.speakOn) Speech.hush(); return; }
  if (v === "stop-demo") { V.demo = false; el.demoBar.hidden = true; return; }
  if (v === "demo") { if (!V.demo) { close(); open({ demo: true }); } return; }
  if (v === "view") return setView(!V.site);
  if (v === "send") return submitOrder();
}
function pickOpt(g, val) {
  const line = focusLine();
  if (!line) return;
  const def = OPTIONS[g];
  const st = stepsOf(line)[G.si];
  const isSingle = (x) => OPTIONS[x].max === 1 || x === "protein"; // one meat per tap; "half and half" works by voice
  const single = isSingle(g);
  update((c) => {
    const l = c.lines.find((x) => x.lid === G.focus);
    const sel = l.opts[g] || (l.opts[g] = []);
    if (val === "__none") l.opts[g] = [];
    else if (g === "size") l.opts.size = sel.includes(val) ? ["regular"] : [val];
    else if (single) l.opts[g] = [val];
    else if (sel.includes(val)) l.opts[g] = sel.filter((x) => x !== val);
    else if (sel.length < def.max) sel.push(val);
    else toast(`עד ${def.max}`);
  });
  drawOpts();
  if (V.site) { const o = optionById(g, val); const b = o && D.byText(o.name, { root: $("#modal") || document, sel: "button" }); if (b) D.point(b, { tap: true }); }
  if (!st || !st.groups.includes(g) || !single) return;
  G.touched.add(g);
  const own = st.groups.filter((x) => itemById(line.itemId).groups.includes(x));
  if (own.every((x) => isSingle(x) && G.touched.has(x))) setTimeout(nextStep, 280);
}

export async function mount() {
  const root = document.createElement("div");
  root.id = "voice";
  root.hidden = true;
  root.innerHTML = `<div class="call" role="dialog" aria-label="שיחה קולית עם פוגי">
    <header class="call-h"><button class="ci" data-v="close" aria-label="סיום שיחה">✕</button><div class="call-t"><b><i class="rec"></i> שיחה עם פוגי</b><small><span class="timer">00:00</span> · ${esc(RESTAURANT.name)}</small></div><span class="call-total" hidden></span><button class="ci" data-v="view" title="מסך מלא / על האתר" aria-label="החלפת תצוגה">${V.site ? "⛶" : "🗗"}</button><button class="ci" data-v="demo" title="הדגמה" aria-label="הדגמה">▶</button><button class="ci" data-v="speak" aria-pressed="${V.speakOn}" aria-label="קול">${V.speakOn ? "🔊" : "🔇"}</button></header>
    <nav class="diners" hidden aria-label="סועדים"></nav>
    <section class="stage" aria-live="polite"></section>
    <div class="agent"><span class="ag-av">${mascot()}</span><div class="ag-b"><p class="qtext"></p><p class="heard" hidden></p></div></div>
    <div class="opts"></div>
    <div class="v-demo" hidden><span>▶ הדגמה: משפחה של 4 מזמינה בקול</span><button data-v="stop-demo">עצירה</button></div>
    <footer class="call-f">
      <div class="live" hidden></div>
      <form class="kb-row" hidden><input placeholder="הקלידו… למשל: טורטיה עוף בלי בצל" aria-label="הקלדה" enterkeyhint="send"><button>שליחה</button></form>
      <div class="ctrl"><button class="ci kb" data-v="kb" aria-label="מקלדת">⌨️</button><div class="orbs"><button class="orb orb-me mic" data-v="mic" aria-pressed="false" aria-label="אתם – מיקרופון"><i class="blob"></i><i class="blob b2"></i><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1A7 7 0 0 0 19 11h-2z"/></svg><span class="orb-face">${mascot()}</span><span class="orb-lbl">אתם</span></button><button class="endc" data-v="close" aria-label="סיום השיחה">✕</button><button class="orb orb-fogi" data-v="fogi" aria-label="פוגי – לחיצה עוצרת אותו ומקשיבה"><i class="blob"></i><i class="blob b2"></i>${mascot()}<span>פוגי</span></button></div><button class="nextb" data-v="next">הלאה ←</button></div>
      <p class="status"></p><small class="save"></small>
    </footer></div>`;
  document.body.appendChild(root);
  Object.assign(el, { orbF: root.querySelector(".orb-fogi"), orbM: root.querySelector(".orb-me"), view: root.querySelector("[data-v=view]"), root, stage: $(".stage", root), diners: $(".diners", root), qtext: $(".qtext", root), heard: $(".heard", root), opts: $(".opts", root), live: $(".live", root), mic: $(".mic", root), next: $(".nextb", root), status: $(".status", root), total: $(".call-total", root), save: $(".save", root), timer: $(".timer", root), kbRow: $(".kb-row", root), input: $(".kb-row input", root), demoBar: $(".v-demo", root) });
  root.addEventListener("click", onClick);
  root.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  root.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.dataset.form === "party") { const n = Number(f.querySelector("input").value); if (n > 0) setParty(n); return; }
    if (f.dataset.form === "phone") { setPhone(f.querySelector("input").value); return; }
    if (f.dataset.form === "address") { const a = f.querySelector("input").value.trim(); if (a) setAddress(a); return; }
    if (f.dataset.form === "cname") { commit(f.querySelector("input").value); return; }
    if (f.dataset.form === "name") { const nm = parseName(f.querySelector("input").value); if (nm) { setName(G.di, nm); askWhat(`נעים מאוד ${nm}! `); } return; }
    const t = el.input.value; el.input.value = ""; partial(""); commit(t);
  });
  el.input.addEventListener("input", () => partial(el.input.value));
  window.Voice = { open, close };
  window.SayOrder = { scan: D.scan, open, close };
  window.Voice.siteTap = (act, id) => {
    if (!V.open || !V.site) return false;
    const it = itemById(id);
    if (!it) return false;
    Speech.abort(); partial("");
    if (["main", "kids"].includes(it.kind)) { if (!["what", "name", "party", "build"].includes(G.phase)) G.phase = "what"; if (G.phase === "build") afterDishSkipTo(); heard("👆 " + it.name); addMain(id); return true; }
    update((c) => { const ex = c.lines.find((l) => l.itemId === id); if (ex) ex.qty++; else c.lines.push(E.makeLine(id)); });
    drawOpts(); reask(`${it.name} ✓ עוד משהו?`);
    return true;
  };
  // the site above keeps clear of the floating panel
  try { new ResizeObserver(() => document.body.style.setProperty("--sheet-px", `${Math.round(root.getBoundingClientRect().height)}px`)).observe(root); } catch (e) {}
  onCart((src) => { if (src === "site" && V.open) { drawOpts(); render(); } });
  micUI(false);
  await Speech.init();
  micUI(false);
  Live.watch("learned", (docs) => { V.learned = docs.filter((d) => d.on !== false).map((d) => d.rule); }, null, { order: "t" });
}
