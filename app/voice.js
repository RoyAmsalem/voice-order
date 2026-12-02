// Voice ordering mode, led like a phone agent: Fogi asks one question at a
// time and pops the answers on screen as big visual choices. What would you
// like -> how many are you (or type a number) -> for every diner, the dish is
// built step by step (dough, meat, rice, beans, veggies, extras, sauces,
// heat) and drawn live -> sides -> drinks -> dessert -> review -> pay.
// Every question can be answered by voice, by typing, or by tapping, and a
// full sentence ("tortilla, chicken, no onion, spicy") skips what it covers.
import { RESTAURANT, ITEMS, OPTIONS, itemById, optionById } from "./menu.js";
import * as E from "./engine.js";
import { dishSVG, mascot } from "./art.js";
import { S, setCart, money, toast, go } from "./site.js";
import * as AI from "./ai.js";
import * as Live from "./live.js";
import * as Speech from "./speech.js";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ls = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem("fog:" + k) || "null"); localStorage.setItem("fog:" + k, JSON.stringify(v)); } catch (e) { return null; } };

const V = { seen: new Set(), open: false, preview: null, highlight: new Set(), handsFree: false, needTap: false, retries: 0, talkId: 0, listening: false, speakOn: ls("speak") ?? true, demo: false, learned: [], busy: false, talkTimer: 0 };
// The agent's place in the conversation.
const G = { phase: "what", focus: null, gi: 0, panel: null };
const el = {};

// Size and premium extras are offered inside other steps, so a dish is 7 quick questions at most.
const BUILD_ORDER = ["dough", "protein", "rice", "beans", "toppings", "sauces", "spice"];
const Q = {
  size: "איזה גודל?", dough: "איזה בצק?", protein: "איזה בשר?", rice: "אורז בפנים?", beans: "ושעועית?", toppings: "אילו תוספות לשים?", premium: "משהו מיוחד בפנים?", sauces: "איזה רוטב? (עד 2 בלי תוספת)", spice: "כמה חריף?",
};
const MAINS = ["tortilla", "bowl", "tacos", "quesadilla", "kids"];
const SIDES = ["nachos-grande", "nachos", "fries", "sweet-fries", "corn"];
const DRINKS = ["cola", "cola-zero", "sprite", "lemonade", "water", "horchata", "corona"];
const DESSERTS = ["churros", "tres"];

const groupsOf = (line) => BUILD_ORDER.filter((g) => itemById(line.itemId).groups?.includes(g));
const focusLine = () => S.cart.lines.find((l) => l.lid === G.focus);
const eaters = (c = S.cart) => { const n = E.counts(c); return n.main + n.kids; };

// ---------------- rendering ----------------
const PHASE_STEP = { what: "mains", party: "party", build: "mains", next: "mains", sides: "sides", drinks: "drinks", dessert: "dessert", review: "review" };
function stepBar() {
  const order = ["party", "mains", "sides", "drinks", "dessert", "review"];
  const cur = order.indexOf(PHASE_STEP[G.phase]);
  const labels = { party: "סועדים", mains: eaters() && S.cart.party ? `מנות ${Math.min(eaters(), S.cart.party)}/${S.cart.party}` : "מנות", sides: "לנשנש", drinks: "שתייה", dessert: "קינוח", review: "סיכום" };
  return order.map((k, i) => `<li class="${(k === "party" ? S.cart.party : i < cur) ? "ok" : i === cur ? "now" : ""}">${labels[k]}</li>`).join("");
}
function trayHTML(cart, ghostLids = new Set()) {
  if (!cart.lines.length) return `<div class="tray-empty"><div class="plate"></div><p>המגש מחכה לכם.<br><b>תגידו מה בא לכם</b></p></div>`;
  let dish = 0;
  return cart.lines.map((l) => {
    const it = itemById(l.itemId);
    const isMain = it.kind === "main" || it.kind === "kids";
    if (isMain) dish += l.qty;
    const ghost = ghostLids.has(l.lid);
    const building = l.lid === G.focus && G.phase === "build";
    return `<figure class="dish-card ${ghost ? "ghost" : ""} ${building ? "building" : ""} ${V.highlight.has(l.lid) ? "pop" : ""}" data-lid="${l.lid}">
      ${isMain && cart.party > 1 ? `<span class="dc-who">${l.qty > 1 ? `סועדים ${dish - l.qty + 1}–${dish}` : `סועד ${dish}`}</span>` : ""}
      <div class="dc-art">${dishSVG(l, { size: 170 })}${l.qty > 1 ? `<span class="dc-q">×${l.qty}</span>` : ""}</div>
      <figcaption><b>${esc(it.name)}</b><small>${esc(E.lineSummary(l)) || esc(it.desc)}</small><em>${money(E.linePrice(l) * l.qty)}</em></figcaption>
      ${ghost ? `<span class="dc-live">● בונה…</span>` : building ? `<span class="dc-live">✎ בבנייה</span>` : `<button class="dc-x" data-v="rm" data-lid="${l.lid}" aria-label="הסרה">×</button>`}</figure>`;
  }).join("");
}
function receipt(cart, ghostLids) {
  const p = E.priceCart(cart);
  return `<div class="vr-top"><span>${cart.party ? `👥 ${cart.party} סועדים` : "👥 —"}</span><span>${cart.mode === "delivery" ? "🛵 משלוח" : "🛍️ איסוף"}</span></div>
    <ul class="vr-lines">${cart.lines.map((l) => `<li class="${ghostLids.has(l.lid) ? "ghost" : ""}"><span>${l.qty > 1 ? l.qty + "× " : ""}${esc(itemById(l.itemId).name)}</span><b>${money(E.linePrice(l) * l.qty)}</b></li>`).join("") || `<li class="muted">—</li>`}</ul>
    ${p.deals.map((d) => `<div class="vr-deal">🎉 ${esc(d.name)}<b>−${money(d.gain)}</b></div>`).join("")}
    <div class="vr-total"><span>סה"כ</span><b>${money(p.total)}</b></div>${p.saving ? `<small class="vr-save">חסכתם ${money(p.saving)} במבצעים</small>` : ""}`;
}
function render() {
  const cart = V.preview || S.cart;
  const ghosts = V.preview ? E.diffCarts(S.cart, V.preview) : new Set();
  el.steps.innerHTML = stepBar();
  el.tray.innerHTML = trayHTML(cart, ghosts);
  el.tray.querySelectorAll(".dish-card").forEach((card) => {
    const lid = card.dataset.lid;
    if (V.seen.has(lid)) card.classList.add("seen"); else V.seen.add(lid);
    card.querySelectorAll(".ly").forEach((ly) => { const k = lid + "|" + ly.dataset.ly; if (V.seen.has(k)) ly.classList.add("seen"); else V.seen.add(k); });
  });
  el.tray.querySelector(".building, .ghost")?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  el.receipt.innerHTML = receipt(cart, ghosts);
  el.pay.disabled = !S.cart.lines.length;
  drawNudge();
}
function drawNudge() {
  if (V.preview || !S.cart.lines.length || ["what", "party", "build"].includes(G.phase)) { el.nudge.hidden = true; return; }
  const n = E.dealNudges(S.cart).find((x) => !S.soldOut.has(x.itemId));
  if (!n) { el.nudge.hidden = true; return; }
  const it = itemById(n.itemId);
  el.nudge.hidden = false;
  el.nudge.innerHTML = `<span class="nd-art">${dishSVG({ itemId: n.itemId, lid: "nd" }, { size: 44 })}</span><span>💡 ${n.qty > 1 ? n.qty + " " : ""}${esc(it.name)} ${n.delta <= 0 ? `<b>בלי תוספת תשלום</b>` : `ב-<b>${money(n.delta)}</b> בלבד`} <small>במקום ${money(n.listPrice)} · ${esc(n.deal)}</small></span><button data-v="nudge" data-id="${n.itemId}" data-q="${n.qty}">הוספה</button>`;
}

// ---------------- talking ----------------
function bubble(text) {
  const m = document.createElement("div");
  m.className = "vm a";
  m.innerHTML = `<p></p>`;
  m.firstChild.textContent = text;
  el.log.appendChild(m);
  return m;
}
function userLine(text) {
  const m = document.createElement("div");
  m.className = "vm u";
  m.textContent = text;
  el.log.appendChild(m);
  scroll();
}
// Keep the current question in view from its top (on a phone the answers can be taller than the screen).
const scroll = () => requestAnimationFrame(() => {
  const q = [...el.log.querySelectorAll(".vm.q")].pop();
  const tail = el.log.lastElementChild;
  if (q && (tail === q || q.nextElementSibling === tail) && q.offsetHeight > el.log.clientHeight * 0.6) {
    const prev = q.previousElementSibling?.classList.contains("u") ? q.previousElementSibling : null;
    el.log.scrollTop = Math.min(prev ? prev.offsetTop - 8 : q.offsetTop - 6, q.offsetTop - 6);
  }
  else el.log.scrollTop = el.log.scrollHeight;
});
function talk(text) {
  clearTimeout(V.talkTimer);
  const id = ++V.talkId;
  Speech.abort(); // never listen to ourselves
  el.root.classList.add("talking");
  const after = () => { if (id !== V.talkId) return; el.root.classList.remove("talking"); listenSoon(); };
  if (V.speakOn && Speech.SP.canSpeak && !V.demo) Speech.say(text).then(after);
  else { V.talkTimer = setTimeout(() => id === V.talkId && el.root.classList.remove("talking"), Math.min(2600, 400 + text.length * 35)); setTimeout(listenSoon, 350); }
}
// Hands-free like a phone call: after Fogi asks, the mic opens by itself.
function listenSoon() {
  if (!V.handsFree || !V.open || V.demo || V.busy || V.needTap) return;
  setTimeout(() => { if (V.handsFree && V.open && !V.demo && !V.busy && !Speech.SP.listening && !Speech.SP.speaking) startListening(false); }, 220);
}
function micUI(on) {
  V.listening = on;
  el.mic.classList.toggle("on", on);
  el.mic.classList.toggle("tap", !on && V.needTap);
  el.mic.setAttribute("aria-pressed", String(on));
  el.root.classList.toggle("listening", on);
  el.micHint.textContent = on ? "מקשיב… דברו חופשי" : V.needTap ? "לחצו על המיקרופון כדי לענות" : Speech.SP.canListen ? "לחצו על המיקרופון ודברו" : "לחצו על האפשרויות או הקלידו";
}
function startListening(fromTap) {
  if (!Speech.SP.canListen) return noMic();
  Speech.hush();
  V.needTap = false;
  Speech.listen({
    onPartial: (t) => partial(t),
    onFinal: (t) => { V.retries = 0; partial(""); commit(t); },
    onState: (st, reason) => {
      if (st === "listening") return micUI(true);
      micUI(false);
      if (!V.open || st !== "idle") return;
      if (reason === "not-allowed" || reason === "service-not-allowed") {
        if (fromTap) { V.handsFree = false; toast("אין גישה למיקרופון. אפשר לאשר אותה בהגדרות הדפדפן, או פשוט ללחוץ ולהקליד."); }
        else { V.needTap = true; micUI(false); }
      } else if (reason === "no-speech" && V.handsFree) {
        if (V.retries++ < 1) listenSoon(); else { V.needTap = true; V.retries = 0; micUI(false); }
      }
    },
  });
}
let noMicShown = false;
function noMic() {
  if (!noMicShown) toast("הדיבור לא זמין בתצוגה הזו. בטלפון פתחו את הקישור בספארי או בכרום. בינתיים אפשר ללחוץ על האפשרויות או להקליד.");
  noMicShown = true;
  micUI(false);
}
function mood(m) { el.root.classList.remove("thinking", "happy"); if (m && m !== "listening") el.root.classList.add(m); }

// ---------------- the question card ----------------
// Each question is an assistant bubble with a live panel of choices; older panels freeze.
function ask(text, panelFn, { lead = "" } = {}) {
  el.log.querySelectorAll(".q-panel").forEach((p) => p.classList.add("past"));
  el.log.querySelectorAll(".vm-av").forEach((a) => a.remove());
  const m = bubble(lead + text);
  m.classList.add("q");
  el.log.querySelectorAll(".vm.cur").forEach((x) => x.classList.remove("cur"));
  m.classList.add("cur");
  m.insertAdjacentHTML("afterbegin", `<span class="vm-av">${mascot()}</span>`);
  const panel = document.createElement("div");
  panel.className = "q-panel";
  m.appendChild(panel);
  G.panel = { el: panel, fn: panelFn };
  panelFn(panel);
  scroll();
  talk(lead + text);
  render();
}
// Short follow-up on the same question ("nachos ✓ anything else?"): update the
// question in place and move it under the customer's answer.
function reask(text) {
  const q = G.panel && !G.panel.el.classList.contains("past") ? G.panel.el.closest(".vm") : null;
  if (!q) { bubble(text); talk(text); scroll(); return; }
  q.querySelector(":scope > p").textContent = text;
  el.log.appendChild(q);
  refreshPanel();
  talk(text);
  scroll();
}
const refreshPanel = () => G.panel && !G.panel.el.classList.contains("past") && G.panel.fn(G.panel.el);

const itemCard = (id, { qty = 0, counter = false } = {}) => {
  const it = itemById(id);
  if (S.soldOut.has(id)) return "";
  return `<div class="qc ${qty ? "on" : ""}"><button class="qc-b" data-v="${counter ? "inc" : "pick"}" data-id="${id}"><span>${dishSVG({ itemId: id, lid: "q-" + id }, { size: 74 })}</span><b>${esc(it.name)}</b><small>${money(it.price)}</small></button>${counter ? `<div class="qc-c">${qty ? `<button data-v="dec" data-id="${id}" aria-label="פחות">−</button><i>${qty}</i>` : ""}<button data-v="inc" data-id="${id}" aria-label="עוד">+</button></div>` : ""}</div>`;
};
const chips = (list) => `<div class="v-chips">${list.map(([label, act, val]) => `<button data-v="${act}" data-val="${esc(val ?? "")}">${esc(label)}</button>`).join("")}</div>`;
const qtyOf = (id) => S.cart.lines.filter((l) => l.itemId === id).reduce((s, l) => s + l.qty, 0);

// ---------------- the flow ----------------
function askWhat(lead = "") {
  G.phase = "what"; G.focus = null;
  ask("מה תרצו להזמין?", (p) => { p.innerHTML = `<div class="qcards">${MAINS.map((id) => itemCard(id)).join("")}</div>${chips([["רק משהו לנשנש", "goto", "sides"], ["רק שתייה", "goto", "drinks"]])}`; }, { lead });
}
function askParty(lead = "") {
  G.phase = "party";
  ask("כמה אתם היום?", (p) => {
    p.innerHTML = `<div class="nums">${[1, 2, 3, 4, 5, 6].map((n) => `<button data-v="party" data-val="${n}" class="${S.cart.party === n ? "on" : ""}">${n === 1 ? "רק אני" : n}</button>`).join("")}<form class="num-other" data-form="party"><input type="number" min="1" max="40" inputmode="numeric" placeholder="מספר אחר" aria-label="מספר סועדים"><button>אישור</button></form></div>`;
  }, { lead });
}
function askGroup(lead = "") {
  const line = focusLine();
  if (!line) return afterDish(lead);
  const groups = groupsOf(line);
  if (G.gi >= groups.length) return finishDish(lead);
  G.phase = "build";
  const g = groups[G.gi];
  const def = OPTIONS[g];
  const multi = def.max > 1 && g !== "protein";
  const dishN = dishIndex(line);
  const head = G.gi === 0 ? `${S.cart.party > 1 ? `מנה ${dishN} מתוך ${S.cart.party}: ` : ""}${itemById(line.itemId).name}. ` : "";
  ask(head + Q[g], (p) => {
    const sel = focusLine()?.opts[g] || [];
    p.innerHTML = `<div class="opt-grid ${multi ? "multi" : ""}">${def.items.map((o) => `<button data-v="opt" data-g="${g}" data-val="${o.id}" class="${sel.includes(o.id) ? "on" : ""}" style="--c:${o.color || "#888"}"><i></i><span>${esc(o.name)}</span>${o.price ? `<small>+${o.price}</small>` : ""}</button>`).join("")}</div>
      ${g === "toppings" ? `<p class="opt-sub">✨ תוספות מיוחדות</p><div class="opt-grid multi">${OPTIONS.premium.items.map((o) => `<button data-v="opt" data-g="premium" data-val="${o.id}" class="${(focusLine()?.opts.premium || []).includes(o.id) ? "on" : ""}" style="--c:${o.color || "#888"}"><i></i><span>${esc(o.name)}</span>${o.price ? `<small>+${o.price}</small>` : ""}</button>`).join("")}</div>` : ""}
      ${g === "dough" && itemById(line.itemId).groups.includes("size") ? `<div class="opt-grid multi xl">${OPTIONS.size.items.filter((o) => o.price).map((o) => `<button data-v="opt" data-g="size" data-val="${o.id}" class="${(focusLine()?.opts.size || []).includes(o.id) ? "on" : ""}" style="--c:var(--tomato)"><i></i><span>📏 ${esc(o.name)}</span><small>+${o.price}</small></button>`).join("")}</div>` : ""}
      ${chips([
        ...(def.min === 0 && !multi ? [["בלי", "none", g]] : []),
        ...(g === "toppings" ? [["עם הכל", "all", g], ["בלי ירקות", "none", g]] : multi && def.min === 0 ? [["בלי", "none", g]] : []),
        ...(multi ? [["זהו, הלאה ←", "next", g]] : [["כמו שמציעים ←", "next", g]]),
        ...(G.gi > 0 ? [["→ חזרה", "back", g]] : []),
      ])}`;
  }, { lead });
}
function dishIndex(line) {
  let n = 0;
  for (const l of S.cart.lines) { const k = itemById(l.itemId).kind; if (k === "main" || k === "kids") { if (l.lid === line.lid) return n + 1; n += l.qty; } }
  return n;
}
function finishDish(lead = "") {
  const line = focusLine();
  const summary = line ? E.lineSummary(line) : "";
  const done = `${lead}מנה מוכנה ✓ ${line ? itemById(line.itemId).name + (summary ? ` (${summary})` : "") : ""}. `;
  G.focus = null;
  afterDish(done);
}
function afterDish(lead = "") {
  const party = S.cart.party || 1;
  const have = eaters();
  if (have < party) {
    G.phase = "next";
    const last = [...S.cart.lines].reverse().find((l) => itemById(l.itemId).groups);
    ask(`מה למנה ${have + 1} מתוך ${party}?`, (p) => {
      p.innerHTML = `${chips([...(last ? [["🔁 אותו דבר בדיוק", "same", ""]] : []), ...(last && party - have > 1 ? [[`🔁 אותו דבר לכל ה-${party - have} הנותרים`, "sameAll", ""]] : [])])}<div class="qcards">${MAINS.map((id) => itemCard(id)).join("")}</div>${chips([["זה מספיק לעיקריות", "goto", "sides"]])}`;
    }, { lead });
  } else askSides(lead);
}
function askSides(lead = "") {
  G.phase = "sides";
  const party = S.cart.party || 1;
  const rec = party >= 3 ? "נאצ'וס גראנדה מספיק לכל השולחן" : "נאצ'וס עם גוואקמולה הולך מעולה";
  ask(`משהו לנשנש לשולחן? ${rec}.`, (p) => { p.innerHTML = `<div class="qcards">${SIDES.map((id) => itemCard(id, { counter: true, qty: qtyOf(id) })).join("")}</div>${chips([[SIDES.some(qtyOf) ? "זהו, לשתייה ←" : "לא תודה", "goto", "drinks"]])}`; }, { lead });
}
function askDrinks(lead = "") {
  G.phase = "drinks";
  const c = E.counts(S.cart);
  const need = Math.max(0, (S.cart.party || c.main) - c.kids);
  ask(`ומה שותים?${need > 1 ? ` (${need} שתיות${c.kids ? ", למנות הילדים יש שתייה" : ""})` : ""}`, (p) => { p.innerHTML = `<div class="qcards">${DRINKS.map((id) => itemCard(id, { counter: true, qty: qtyOf(id) })).join("")}</div>${chips([[DRINKS.some(qtyOf) ? "זהו, הלאה ←" : "בלי שתייה", "goto", "dessert"]])}`; }, { lead });
}
function askDessert(lead = "") {
  G.phase = "dessert";
  const meal = E.priceCart(S.cart).deals.some((d) => d.id !== "dessert");
  ask(`מקום לקינוח? ${meal ? "עם הארוחה הקינוח רק ב-15 ₪ 🍫" : "צ'ורוס חמים עם שוקולד 🍫"}`, (p) => { p.innerHTML = `<div class="qcards">${DESSERTS.map((id) => itemCard(id, { counter: true, qty: qtyOf(id) })).join("")}</div>${chips([[DESSERTS.some(qtyOf) ? "זהו, לסיכום ←" : "בלי קינוח", "goto", "review"]])}`; }, { lead });
}
function askReview(lead = "") {
  G.phase = "review";
  const p0 = E.priceCart(S.cart);
  ask(`זו ההזמנה: ${p0.count} פריטים, ${money(p0.total)}${p0.saving ? `, כולל ${money(p0.saving)} הנחה` : ""}. איסוף או משלוח?`, (p) => {
    p.innerHTML = `<div class="seg2"><button data-v="mode" data-val="pickup" class="${S.cart.mode !== "delivery" ? "on" : ""}">🛍️ איסוף · ${RESTAURANT.prepMinutes} דק'</button><button data-v="mode" data-val="delivery" class="${S.cart.mode === "delivery" ? "on" : ""}">🛵 משלוח · ${RESTAURANT.deliveryMinutes} דק'</button></div>${chips([["✓ לתשלום", "pay", ""], ["+ עוד משהו", "goto", "what"]])}`;
  }, { lead });
}
const GOTO = { what: askWhat, sides: askSides, drinks: askDrinks, dessert: askDessert, review: askReview };

// ---------------- answers ----------------
function update(mut, { quiet } = {}) {
  const c = E.cloneCart(S.cart);
  const before = E.cloneCart(S.cart);
  mut(c);
  E.diffCarts(before, c).forEach((l) => V.highlight.add(l));
  setCart(c, { source: "voice" });
  render();
  setTimeout(() => V.highlight.clear(), 900);
  if (!quiet) refreshPanel();
}
function chooseMain(id) {
  const it = itemById(id);
  let lid;
  update((c) => { const l = E.makeLine(id); c.lines.push(l); lid = l.lid; }, { quiet: true });
  userLine(it.name);
  startDish(lid);
}
function startDish(lid, lead = "") {
  const line = S.cart.lines.find((l) => l.lid === lid);
  if (!S.cart.party && G.phase === "what") { G.focus = lid; G.gi = 0; return askParty(lead || `${itemById(line.itemId).name}, בחירה מצוינת. `); }
  if (!itemById(line.itemId).groups) { G.focus = null; return afterDish(`${lead}${itemById(line.itemId).name} ✓. `); }
  G.focus = lid; G.gi = 0;
  askGroup(lead);
}

// Typed or spoken answer.
async function commit(text) {
  text = (text || "").trim();
  if (!text || V.busy) return;
  V.preview = null;
  userLine(text);
  if (G.phase === "next" && /אותו (ה)?דבר|כמו (ה)?קודם|אותה (ה)?מנה|גם (לו|לה|להם|לכולם)/.test(text)) return sameDish(/כולם|לכל|כולן|להם/.test(text));
  const before = E.cloneCart(S.cart);
  const fl = focusLine();
  const beforeFocus = fl ? JSON.stringify(fl.opts) : null;
  const r = E.parse(text, S.cart, { focus: G.phase === "build" ? G.focus : null });
  const intents = new Set(r.intents);
  const cart = r.cart;
  // a number alone answers the party question
  if (G.phase === "party" && !cart.party) { const n = Number((text.match(/\d+/) || [])[0]); if (n) cart.party = Math.min(40, n); }
  if (intents.has("repeat")) { const last = ls("last"); if (last?.lines?.length) { cart.lines = last.lines.map((l) => ({ ...E.makeLine(l.itemId, { qty: l.qty }), opts: l.opts })); cart.party = last.party; } }
  let aiReply = null;
  const skipWords = /^(כן|לא|סבבה|זהו|הלאה|המשך|רגיל|כרגיל|כמו שמציעים|תדלג|דלג|לא תודה|בלי|ככה טוב|אין|נו|ok|אוקיי)[\s!.]*$/;
  if (!r.understood && !intents.size && !skipWords.test(text) && !(G.phase === "party" && cart.party)) {
    V.busy = true; mood("thinking");
    const t = document.createElement("div"); t.className = "vm a typing"; t.innerHTML = "<p><i></i><i></i><i></i></p>"; el.log.appendChild(t); scroll();
    const ai = await AI.interpret(text, cart, { learned: V.learned });
    t.remove(); V.busy = false; mood(null);
    if (ai) { AI.applyOps(cart, ai.ops, E.makeLine); aiReply = ai.reply; }
  }
  E.diffCarts(before, cart).forEach((l) => V.highlight.add(l));
  const oldIds = new Set(before.lines.map((l) => l.lid));
  cart.lines.filter((l) => !oldIds.has(l.lid)).forEach((l, j) => { const pv = "pv" + j; if (!V.seen.has(pv)) return; V.seen.add(l.lid); for (const k of [...V.seen]) if (k.startsWith(pv + "|")) V.seen.add(l.lid + k.slice(pv.length)); });
  for (const k of [...V.seen]) if (k.startsWith("pv")) V.seen.delete(k);
  setCart(cart, { source: "voice" });
  render();
  setTimeout(() => V.highlight.clear(), 900);
  if (r.ops.length) { mood("happy"); setTimeout(() => mood(V.listening ? "listening" : null), 1100); }

  if (/לתשלום/.test(text) && S.cart.lines.length) { bubble("סגרנו! מעבירה אתכם לתשלום 🙌"); talk("סגרנו! מעבירה אתכם לתשלום"); setTimeout(() => { close(); go("checkout"); }, 1300); return; }
  if (intents.has("done") && S.cart.lines.length) {
    if (G.phase === "build") { G.gi++; return askGroup(); }
    if (G.phase === "next") return askSides();
    if (["what", "party"].includes(G.phase)) return askReview();
  }
  const lead = aiReply ? aiReply + " " : "";
  const newMains = cart.lines.filter((l) => !oldIds.has(l.lid) && ["main", "kids"].includes(itemById(l.itemId).kind));
  const said = r.ops.filter((o) => !/סועד/.test(o));

  if (G.phase === "party") {
    if (!S.cart.party) return askParty(lead || "לא הבנתי כמה. ");
    const msg = `${S.cart.party === 1 ? "מושלם" : S.cart.party + " סועדים, מעולה"}. `;
    if (G.focus && focusLine()) return askGroup(msg + (S.cart.party > 1 ? "נתחיל מהמנה הראשונה. " : ""));
    return eaters() ? afterDish(msg) : askWhat(msg);
  }
  if (newMains.length) {
    if (!S.cart.party && G.phase === "what" && newMains.length === 1 && newMains[0].qty === 1 && said.length <= 1) return startDish(newMains[0].lid);
    if (!S.cart.party) update((c) => (c.party = eaters(c)), { quiet: true });
    const detailed = newMains.length > 1 || newMains[0].qty > 1 || said.length > 1;
    if (detailed) { G.focus = null; return afterDish(`${lead}רשמתי: ${said.slice(0, 5).join(", ")}. `); }
    return startDish(newMains[0].lid, lead);
  }
  if (G.phase === "build") {
    const line = focusLine();
    const groups = line ? groupsOf(line) : [];
    let changed = -1;
    if (line && beforeFocus !== JSON.stringify(line.opts)) {
      const old = JSON.parse(beforeFocus);
      groups.forEach((g, i) => { if (JSON.stringify(old[g]) !== JSON.stringify(line.opts[g])) changed = Math.max(changed, i); });
    }
    if (changed >= 0) G.gi = Math.max(G.gi + 1, changed + 1);
    else if (skipWords.test(text) || aiReply) G.gi++;
    return askGroup(lead);
  }
  if (["sides", "drinks", "dessert"].includes(G.phase)) {
    const next = { sides: askDrinks, drinks: askDessert, dessert: askReview }[G.phase];
    if (intents.has("done") || intents.has("no") || skipWords.test(text)) return next(lead);
    if (said.length) {
      if (G.phase === "dessert") return askReview(`${lead}${said.join(", ")} ✓. `);
      return reask(`${lead}${said.join(", ")} ✓ עוד משהו?`);
    }
  }
  if (G.phase === "review" && (intents.has("pickup") || intents.has("delivery"))) { return reask(`${S.cart.mode === "delivery" ? "משלוח" : "איסוף"} ✓ אפשר ללחוץ "לתשלום" או להגיד "לתשלום".`); }
  if (aiReply) { bubble(aiReply); talk(aiReply); scroll(); return; }
  if (!r.understood) reask("לא בטוח שהבנתי 🙂 אפשר לבחור מהאפשרויות או להגיד את זה אחרת.");
  else listenSoon();
}

// Partial transcript (voice or typing): preview cart with stable ids.
function partial(text) {
  el.live.textContent = text;
  el.live.hidden = !text;
  if (!text.trim()) { V.preview = null; render(); return; }
  const r = E.parse(text, S.cart, { partial: true, focus: G.phase === "build" ? G.focus : null });
  const known = new Set(S.cart.lines.map((l) => l.lid));
  let j = 0;
  r.cart.lines.forEach((l) => { if (!known.has(l.lid)) l.lid = "pv" + j++; });
  V.preview = r.cart;
  render();
}

// ---------------- mic ----------------
function mic() {
  if (Speech.SP.listening) { V.handsFree = false; Speech.stop(); return; }
  if (!Speech.SP.canListen) return noMic();
  V.handsFree = true;
  clearTimeout(V.talkTimer); V.talkId++;
  el.root.classList.remove("talking");
  startListening(true);
}

// ---------------- scripted demo (works on any device) ----------------
const SCRIPT = ["טורטיה", "אנחנו ארבעה", "קמח מלא", "עוף", "אורז מקסיקני", "שחורה", "בלי בצל", "גוואקמולה", "צ'יפוטלה ושום", "חריף", "קערה עם אנטריקוט בלי אורז חריף", "שתי מנות ילדים", "נאצ'וס גראנדה", "זהו", "שתי קולה זירו", "זהו", "צ'ורוס", "איסוף"];
async function runDemo() {
  V.demo = true;
  el.demoBar.hidden = false;
  for (const line of SCRIPT) {
    if (!V.open || !V.demo) break;
    await wait(1100);
    mood("listening");
    const words = line.split(" ");
    for (let i = 1; i <= words.length; i++) { if (!V.demo) break; partial(words.slice(0, i).join(" ")); await wait(230 + Math.random() * 90); }
    await wait(300);
    partial(""); mood(null);
    await commit(line);
    await wait(700 + Math.min(1200, line.length * 20));
  }
  V.demo = false;
  el.demoBar.hidden = true;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------- open / close ----------------
export function open({ demo, listen } = {}) {
  if (V.open) return;
  V.open = true;
  V.handsFree = !!listen && !demo && Speech.SP.canListen;
  V.needTap = false; V.retries = 0;
  micUI(false);
  el.root.hidden = false;
  document.body.classList.add("voice-open");
  el.log.innerHTML = "";
  if (demo) { setCart(E.emptyCart(), { source: "voice" }); V.seen.clear(); }
  render();
  const c = S.cart;
  const last = ls("last");
  if (demo) bubble("הדגמה: משפחה של 4 מזמינה, תשובה אחרי תשובה 👇");
  if (!c.lines.length && last?.lines?.length && !demo) {
    G.phase = "what";
    ask("היי, טוב לראות אותך שוב! להזמין כמו בפעם הקודמת?", (p) => { p.innerHTML = chips([["✓ כמו בפעם הקודמת", "repeat", ""], ["משהו אחר", "goto", "what"]]); });
  } else if (!c.lines.length) askWhat("היי, אני פוגי 🌮 ");
  else {
    const step = E.currentStep(c);
    ({ party: () => askWhat(), mains: () => afterDish("ממשיכים מאיפה שעצרנו. "), sides: () => askSides("ממשיכים. "), drinks: () => askDrinks("ממשיכים. "), dessert: () => askDessert("ממשיכים. "), review: () => askReview() }[step] || askWhat)();
  }
  if (demo) runDemo();
  // No voice to speak the first question: open the mic right away, inside the tap.
  else if (V.handsFree && !(V.speakOn && Speech.SP.canSpeak)) startListening(true);
}
export function close() {
  V.open = false; V.demo = false; V.handsFree = false; V.talkId++;
  Speech.abort(); Speech.hush();
  el.root.hidden = true;
  document.body.classList.remove("voice-open");
  V.preview = null;
}

function sameDish(all) {
  const last = [...S.cart.lines].reverse().find((l) => itemById(l.itemId).groups);
  if (!last) return askWhat();
  const n = all ? Math.max(1, (S.cart.party || 1) - eaters()) : 1;
  update((c) => { const l = c.lines.find((x) => x.lid === last.lid); l.qty += n; }, { quiet: true });
  afterDish(`${n > 1 ? `${n} מנות זהות` : "עוד אחת זהה"} ✓. `);
}

function onClick(e) {
  const b = e.target.closest("[data-v]");
  if (!b || b.closest(".past")) return;
  const v = b.dataset.v, val = b.dataset.val, id = b.dataset.id;
  if (!["mic", "speak", "close", "stop-demo", "demo"].includes(v)) { Speech.abort(); partial(""); }
  if (v === "close") close();
  else if (v === "mic") mic();
  else if (v === "pick") { if (["what", "next"].includes(G.phase)) chooseMain(id); else commit(itemById(id).name); }
  else if (v === "party") { const n = Number(val); userLine(n === 1 ? "רק אני" : `${n}`); update((c) => (c.party = n), { quiet: true }); if (G.focus && focusLine()) askGroup(`${n === 1 ? "מושלם" : n + " סועדים, מעולה"}. `); else afterDish(); }
  else if (v === "opt") {
    const g = b.dataset.g, def = OPTIONS[g];
    const extra = g !== groupsOf(focusLine() || { itemId: "tortilla" })[G.gi]; // XL / premium shown inside another step
    const multi = (def.max > 1 && g !== "protein") || extra;
    update((c) => {
      const l = c.lines.find((x) => x.lid === G.focus);
      if (!l) return;
      const sel = l.opts[g] || (l.opts[g] = []);
      if (g === "size") l.opts.size = sel.includes(val) ? ["regular"] : [val];
      else if (!multi) l.opts[g] = [val];
      else if (sel.includes(val)) l.opts[g] = sel.filter((x) => x !== val);
      else if (sel.length < def.max) sel.push(val);
      else toast(`עד ${def.max}`);
    }, { quiet: !multi });
    if (!multi) { userLine(optionById(g, val).name); G.gi++; askGroup(); }
  }
  else if (v === "none") { update((c) => { const l = c.lines.find((x) => x.lid === G.focus); if (l) l.opts[val] = []; }, { quiet: true }); userLine("בלי"); G.gi++; askGroup(); }
  else if (v === "all") update((c) => { const l = c.lines.find((x) => x.lid === G.focus); if (l) l.opts.toppings = OPTIONS.toppings.items.map((o) => o.id).filter((x) => x !== "jalapeno"); });
  else if (v === "next") { const l = focusLine(); const g = val; userLine(OPTIONS[g].max > 1 && g !== "protein" ? (l?.opts[g]?.map((x) => optionById(g, x).name).join(", ") || "בלי") : "כמו שמציעים"); G.gi++; askGroup(); }
  else if (v === "back") { G.gi = Math.max(0, G.gi - 1); askGroup(); }
  else if (v === "same" || v === "sameAll") { userLine(v === "sameAll" ? "אותו דבר לכולם" : "אותו דבר"); sameDish(v === "sameAll"); }
  else if (v === "goto") { if (val === "what") G.focus = null; userLine(b.textContent.replace(/[←→]/g, "").trim()); GOTO[val]?.(); }
  else if (v === "inc" || v === "dec") update((c) => { const ex = c.lines.find((l) => l.itemId === id); if (v === "inc") { if (ex) ex.qty++; else c.lines.push(E.makeLine(id)); } else if (ex) { ex.qty--; if (!ex.qty) c.lines = c.lines.filter((x) => x !== ex); } });
  else if (v === "mode") update((c) => (c.mode = val));
  else if (v === "pay") { if (!S.cart.lines.length) return; close(); go("checkout"); }
  else if (v === "repeat") commit("כמו בפעם הקודמת");
  else if (v === "rm") { if (b.dataset.lid === G.focus) G.focus = null; update((c) => (c.lines = c.lines.filter((l) => l.lid !== b.dataset.lid)), { quiet: true }); }
  else if (v === "nudge") { update((c) => { c.lines.push(E.makeLine(id, { qty: Number(b.dataset.q) || 1 })); c.upsold = (c.upsold || 0) + 1; }); toast("נוסף, והמחיר עודכן לפי המבצע 🎉"); }
  else if (v === "speak") { V.speakOn = !V.speakOn; ls("speak", V.speakOn); b.setAttribute("aria-pressed", String(V.speakOn)); b.textContent = V.speakOn ? "🔊" : "🔈"; if (!V.speakOn) Speech.hush(); }
  else if (v === "stop-demo") { V.demo = false; el.demoBar.hidden = true; }
  else if (v === "demo") { if (!V.demo) { setCart(E.emptyCart(), { source: "voice" }); V.seen.clear(); el.log.innerHTML = ""; bubble("הדגמה: משפחה של 4 מזמינה, תשובה אחרי תשובה 👇"); askWhat(); runDemo(); } }
}

export async function mount() {
  const root = document.createElement("div");
  root.id = "voice";
  root.hidden = true;
  root.innerHTML = `<div class="v-wrap" role="dialog" aria-label="הזמנה קולית">
    <header class="v-head"><div class="v-brand"><b>${esc(RESTAURANT.name)}</b><small>הזמנה קולית</small></div><ol class="v-steps" aria-label="שלבי ההזמנה"></ol>
      <div class="v-tools"><button data-v="demo" class="v-ic" title="הדגמה" aria-label="הדגמה">▶</button><button data-v="speak" class="v-ic" aria-pressed="${V.speakOn}" aria-label="קול">${V.speakOn ? "🔊" : "🔈"}</button><button data-v="close" class="v-ic" aria-label="סגירה">×</button></div></header>
    <div class="v-body">
      <section class="v-talk">
        <div class="v-stage">${mascot()}</div>
        <div class="v-log" aria-live="polite"></div>
        <div class="v-live" hidden></div>
        <div class="v-demo" hidden><span>▶ הדגמה רצה…</span><button data-v="stop-demo">עצירה</button></div>
        <form class="v-input"><button type="button" class="v-mic" data-v="mic" aria-pressed="false" aria-label="דיבור"><svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1A7 7 0 0 0 19 11h-2z"/></svg></button><div class="v-in"><small class="v-hint">לחצו ודברו</small><input placeholder="או הקלידו… למשל: טורטיה עוף בלי בצל" aria-label="תשובה"></div></form>
      </section>
      <section class="v-tray" aria-label="המגש שלך"><h2>המגש שלך</h2><div class="tray"></div><div class="v-nudge" hidden></div></section>
      <aside class="v-receipt"><div class="vr"></div><button class="primary big block v-pay" data-v="pay">לסיכום ותשלום</button></aside>
    </div></div>`;
  document.body.appendChild(root);
  Object.assign(el, { root, steps: root.querySelector(".v-steps"), tray: root.querySelector(".tray"), receipt: root.querySelector(".vr"), log: root.querySelector(".v-log"), live: root.querySelector(".v-live"), stage: root.querySelector(".v-stage"), input: root.querySelector(".v-input input"), mic: root.querySelector(".v-mic"), micHint: root.querySelector(".v-hint"), nudge: root.querySelector(".v-nudge"), pay: root.querySelector(".v-pay"), demoBar: root.querySelector(".v-demo") });
  root.addEventListener("click", onClick);
  root.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  root.addEventListener("submit", (e) => {
    e.preventDefault();
    if (e.target.dataset.form === "party") { const n = Number(e.target.querySelector("input").value); if (n > 0) { userLine(String(n)); update((c) => (c.party = Math.min(40, n)), { quiet: true }); if (G.focus && focusLine()) askGroup(`${n} סועדים, מעולה. `); else afterDish(); } return; }
    const t = el.input.value; el.input.value = ""; partial(""); commit(t);
  });
  el.input.addEventListener("input", () => partial(el.input.value));
  window.Voice = { open, close };
  micUI(false);
  await Speech.init();
  micUI(false);
  Live.watch("learned", (docs) => { V.learned = docs.filter((d) => d.on !== false).map((d) => d.rule); }, null, { order: "t" });
}
