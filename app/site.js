// The demo restaurant site: home with the voice-ordering hero, menu, a dish
// builder whose drawing updates with every choice, cart drawer, checkout and
// live order tracking. Holds the shared cart that the voice mode edits.
import { RESTAURANT, ITEMS, OPTIONS, DEALS, CATEGORIES, itemById } from "./menu.js";
import * as E from "./engine.js";
import { dishSVG, mascot } from "./art.js";
import * as Live from "./live.js";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const money = (n) => `₪${Math.round(n).toLocaleString("he-IL")}`;
const ls = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem("fog:" + k) || "null"); localStorage.setItem("fog:" + k, JSON.stringify(v)); } catch (e) { return null; } };

// ---------------- shared state ----------------
export const S = { cart: ls("cart") || E.emptyCart(), soldOut: new Set(), listeners: new Set(), voiceUsed: false };
export function setCart(cart, { source = "site" } = {}) {
  S.cart = cart;
  ls("cart", { ...cart, asked: cart.asked });
  if (source === "voice") S.voiceUsed = true;
  S.listeners.forEach((f) => f(source));
  renderCartBadge();
}
export const onCart = (f) => S.listeners.add(f);
export function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  $("#toasts").appendChild(t);
  setTimeout(() => t.classList.add("out"), 2600);
  setTimeout(() => t.remove(), 3000);
}

// ---------------- routing ----------------
const EXTRA = {};
let leave = null;
export function registerView(name, render, onLeave) { EXTRA[name] = { render, onLeave }; }
export function go(h) { if (location.hash.slice(1) === h) route(); else location.hash = h; }
function route() {
  const h = location.hash.slice(1);
  const [v, ...rest] = h.split("-");
  const param = rest.join("-");
  leave?.(); leave = null;
  const main = $("#main");
  document.body.classList.toggle("app-mode", !!EXTRA[v]);
  document.querySelectorAll(".mode-sw a").forEach((a) => a.classList.toggle("on", a.dataset.mode === (EXTRA[v] ? v : "site")));
  closeDrawer();
  if (EXTRA[v]) { EXTRA[v].render(main, param); leave = EXTRA[v].onLeave || null; }
  else if (v === "checkout") main.innerHTML = viewCheckout();
  else if (v === "done") viewDone(main, param);
  else main.innerHTML = viewHome();
  if (v !== "menu") window.scrollTo(0, 0); else $("#menu")?.scrollIntoView();
}

// ---------------- home ----------------
function dealCard(d) {
  return `<article class="deal"><div class="deal-p">${money(d.price)}</div><b>${esc(d.name)}</b><span>${esc(d.desc)}</span>${d.lunchOnly ? `<i class="tag">${E.lunchNow() ? "פעיל עכשיו" : "בצהריים"}</i>` : ""}</article>`;
}
function dishCard(it) {
  const sold = S.soldOut.has(it.id);
  return `<article class="card ${sold ? "sold" : ""}" data-item="${it.id}">
    <button class="card-art" data-act="open" data-id="${it.id}" aria-label="${esc(it.name)}">${dishSVG({ itemId: it.id, lid: "menu-" + it.id, opts: it.defaults || {} }, { size: 200 })}${it.popular ? `<i class="tag hot">הכי מוזמן</i>` : ""}${sold ? `<i class="tag soldtag">אזל להיום</i>` : ""}</button>
    <div class="card-b"><b>${esc(it.name)}</b><span>${esc(it.desc)}</span><div class="card-f"><em>${money(it.price)}</em><button class="add" data-act="${it.groups ? "open" : "quick"}" data-id="${it.id}" ${sold ? "disabled" : ""} aria-label="הוספת ${esc(it.name)}">+</button></div></div></article>`;
}
function viewHome() {
  return `<section class="hero">
    <div class="hero-txt">
      <span class="kicker">חדש · הזמנה קולית</span>
      <h1>מדברים.<br><span class="hl">ההזמנה נבנית</span><br>מול העיניים.</h1>
      <p>תגידו מה בא לכם, כמו לחבר בדלפק. פוגי בונה לכם את המנות, בוחר את המבצע הכי משתלם, ושולח למטבח.</p>
      <div class="hero-cta"><button class="mic-cta" data-act="voice"><span class="mic-dot">🎙️</span><span><b>הזמינו בקול</b><small>לחיצה אחת ומדברים</small></span></button><button class="ghost" data-act="demo">▶ צפו בהדגמה</button></div>
      <ul class="facts"><li>⏱️ איסוף ${RESTAURANT.prepMinutes} דק' · משלוח ${RESTAURANT.deliveryMinutes} דק'</li><li>✡️ ${esc(RESTAURANT.kosher)}</li><li>📍 ${esc(RESTAURANT.address)}</li></ul>
    </div>
    <div class="hero-art"><div class="hero-mascot">${mascot("idle")}</div><div class="bubble">"שתי טורטיות, אחת עוף בלי בצל ואחת אנטריקוט חריף"</div>${dishSVG({ itemId: "tortilla", lid: "hero", opts: { protein: ["entrecote"], rice: ["mex-rice"], beans: ["black-beans"], toppings: ["lettuce", "tomato", "corn", "jalapeno"], premium: ["guac"], sauces: ["chipotle", "garlic"], spice: ["hot"], size: ["regular"] } }, { size: 320 })}</div>
  </section>
  <section><div class="sec-h"><h2>מבצעים</h2><small>פוגי בוחר לכם אוטומטית את השילוב הכי זול</small></div><div class="deals">${DEALS.filter((d) => d.id !== "dessert").map(dealCard).join("")}</div></section>
  <section id="menu" class="menu">${CATEGORIES.map((c) => `<div class="cat" id="cat-${c.kind}"><h2>${c.icon} ${esc(c.name)}</h2><div class="cards">${ITEMS.filter((i) => i.kind === c.kind).map(dishCard).join("")}</div></div>`).join("")}</section>`;
}

// ---------------- builder modal ----------------
let draft = null;
function openBuilder(id, lid) {
  const it = itemById(id);
  const existing = lid && S.cart.lines.find((l) => l.lid === lid);
  draft = existing ? JSON.parse(JSON.stringify(existing)) : E.makeLine(id);
  const m = $("#modal");
  m.hidden = false;
  m.innerHTML = `<div class="sheet" role="dialog" aria-label="${esc(it.name)}"><button class="x" data-act="close-modal" aria-label="סגירה">×</button>
    <div class="b-art" id="b-art"></div>
    <div class="b-body"><h2>${esc(it.name)}</h2><p class="muted">${esc(it.desc)}</p><div id="b-groups"></div></div>
    <div class="b-foot"><div class="qty"><button data-act="dq" data-d="-1">−</button><span id="b-qty">${draft.qty}</span><button data-act="dq" data-d="1">+</button></div><button class="primary big" data-act="b-save" data-edit="${existing ? 1 : ""}">${existing ? "עדכון" : "הוספה"} · <span id="b-price"></span></button></div></div>`;
  drawBuilder();
}
function drawBuilder() {
  const it = itemById(draft.itemId);
  $("#b-art").innerHTML = dishSVG(draft, { size: 260 });
  $("#b-groups").innerHTML = (it.groups || []).map((g) => {
    const def = OPTIONS[g];
    return `<fieldset><legend>${esc(def.label)}${def.max > 1 ? ` <small>עד ${def.max}</small>` : ""}</legend><div class="opts">${def.items.map((o) => `<button class="opt ${draft.opts[g]?.includes(o.id) ? "on" : ""}" data-act="opt" data-g="${g}" data-o="${o.id}" style="--c:${o.color || "#888"}"><i></i>${esc(o.name)}${o.price ? ` <small>+${o.price}</small>` : ""}</button>`).join("")}</div></fieldset>`;
  }).join("");
  $("#b-price").textContent = money(E.linePrice(draft) * draft.qty);
  $("#b-qty").textContent = draft.qty;
}
// For the voice agent: show the builder of a line that's already in the order,
// and keep it in sync while the agent (or the customer) changes it.
export function showBuilder(lid) { const l = S.cart.lines.find((x) => x.lid === lid); if (l) openBuilder(l.itemId, lid); }
export function syncDraft() { if (!draft) return; const l = S.cart.lines.find((x) => x.lid === draft.lid); if (l) { draft = JSON.parse(JSON.stringify(l)); drawBuilder(); } }
export const builderLid = () => draft?.lid || null;
export { openDrawer, closeDrawer, closeModal };
function toggleOpt(g, o) {
  const def = OPTIONS[g];
  const sel = draft.opts[g] || (draft.opts[g] = []);
  if (def.max === 1) draft.opts[g] = [o];
  else if (sel.includes(o)) { if (sel.length > (def.min || 0)) draft.opts[g] = sel.filter((x) => x !== o); }
  else if (sel.length < def.max) sel.push(o);
  else toast(`אפשר עד ${def.max} ב${def.label}`);
  drawBuilder();
  // while Fogi is on the call, a tap on the site changes the order right away
  if (document.body.classList.contains("agent-site")) { const c = E.cloneCart(S.cart); Object.assign(c, { names: S.cart.names, noNames: S.cart.noNames, upsold: S.cart.upsold, dealAsked: S.cart.dealAsked, contact: S.cart.contact }); const i = c.lines.findIndex((l) => l.lid === draft.lid); if (i >= 0) { c.lines[i] = JSON.parse(JSON.stringify(draft)); setCart(c, { source: "site" }); } }
}

// ---------------- cart drawer ----------------
export function renderCartBadge() {
  const p = E.priceCart(S.cart);
  const b = $("#cart-n");
  if (b) { b.textContent = p.count; b.hidden = !p.count; }
  const t = $("#cart-t");
  if (t) t.textContent = p.count ? money(p.total) : "";
  const m = $("#m-sum");
  if (m) m.textContent = p.count ? money(p.total) : "";
}
function openDrawer() { renderDrawer(); $("#drawer").hidden = false; $("#scrim").hidden = false; }
function closeDrawer() { const d = $("#drawer"); if (d) d.hidden = true; const s = $("#scrim"); if (s) s.hidden = true; }
export function receiptHTML(cart, { editable = true, highlight = new Set() } = {}) {
  const p = E.priceCart(cart);
  if (!cart.lines.length) return `<div class="empty"><p>עוד אין כלום בהזמנה.</p></div>`;
  return `<ul class="rc">${cart.lines.map((l) => `<li class="${highlight.has(l.lid) ? "flash" : ""}" data-lid="${l.lid}"><span class="rc-art">${dishSVG(l, { size: 46 })}</span><span class="rc-n"><b>${l.qty > 1 ? l.qty + "× " : ""}${esc(itemById(l.itemId).name)}</b><small>${esc(E.lineSummary(l))}</small></span><span class="rc-p">${money(E.linePrice(l) * l.qty)}</span>${editable ? `<span class="rc-a">${itemById(l.itemId).groups ? `<button data-act="edit" data-lid="${l.lid}" aria-label="עריכה">✎</button>` : ""}<button data-act="minus" data-lid="${l.lid}" aria-label="פחות">−</button><button data-act="plus" data-lid="${l.lid}" aria-label="עוד">+</button></span>` : ""}</li>`).join("")}</ul>
  ${p.deals.map((d) => `<div class="rc-deal">🎉 ${esc(d.name)} <b>−${money(d.gain)}</b></div>`).join("")}
  <div class="rc-sum">${p.saving ? `<span>לפני מבצעים <s>${money(p.full)}</s></span>` : ""}${p.delivery ? `<span>משלוח ${money(p.delivery)}</span>` : ""}<span class="rc-total">סה"כ <b data-total="${p.total}">${money(p.total)}</b></span></div>`;
}
function renderDrawer() {
  $("#drawer-b").innerHTML = receiptHTML(S.cart) + (S.cart.lines.length ? `<a class="primary big block" href="#checkout">לתשלום</a><button class="ghost block" data-act="voice">🎙️ להמשיך בקול</button>` : `<button class="primary big block" data-act="voice">🎙️ הזמינו בקול</button>`);
}

// ---------------- checkout & tracking ----------------
function viewCheckout() {
  const p = E.priceCart(S.cart);
  if (!S.cart.lines.length) return `<div class="empty big"><h1>ההזמנה ריקה</h1><button class="primary big" data-act="voice">🎙️ הזמינו בקול</button></div>`;
  const mode = S.cart.mode || "pickup";
  return `<div class="co"><form id="co" novalidate><h1>כמעט סיימנו</h1>
    <div class="seg" role="radiogroup"><button type="button" role="radio" aria-checked="${mode === "pickup"}" data-act="mode" data-m="pickup">🛍️ איסוף · ${RESTAURANT.prepMinutes} דק'</button><button type="button" role="radio" aria-checked="${mode === "delivery"}" data-act="mode" data-m="delivery">🛵 משלוח · ${RESTAURANT.deliveryMinutes} דק'</button></div>
    <label>שם<input id="co-name" required value="${esc(ls("name") || S.cart.names?.[0] || "")}" autocomplete="name" placeholder="איך לקרוא לך?"></label>
    <label>טלפון<input id="co-phone" required inputmode="tel" value="${esc(ls("phone") || "")}" autocomplete="tel" placeholder="050-0000000"></label>
    ${mode === "delivery" ? `<label>כתובת<input id="co-addr" required autocomplete="street-address" placeholder="רחוב, מספר, קומה"></label>` : ""}
    <label>הערה למטבח<input id="co-note" placeholder="למשל: לחתוך לשניים את טורטיית הילדים"></label>
    <fieldset><legend>תשלום</legend><div class="pays">${["💳 אשראי", "📱 Bit", " Apple Pay", "💵 במקום"].map((t, i) => `<label class="pay"><input type="radio" name="pay" ${i === 0 ? "checked" : ""}><span>${t}</span></label>`).join("")}</div><small class="muted">דמו: לא מתבצע חיוב. בגרסה המלאה התשלום עובר דרך ספק סליקה מאובטח.</small></fieldset>
    <button class="primary big block" type="submit">שליחת ההזמנה · ${money(p.total)}</button></form>
    <aside class="co-sum"><h2>ההזמנה שלך</h2>${receiptHTML(S.cart, { editable: false })}</aside></div>`;
}
async function placeOrder(e) {
  e.preventDefault();
  const name = $("#co-name").value.trim(), phone = $("#co-phone").value.trim();
  if (!name || !phone || ($("#co-addr") && !$("#co-addr").value.trim())) { toast("נא למלא שם, טלפון" + ($("#co-addr") ? " וכתובת" : "")); return; }
  const p = E.priceCart(S.cart);
  if (S.cart.mode === "delivery" && RESTAURANT.minDelivery && p.total - (p.delivery || 0) < RESTAURANT.minDelivery) { toast(`מינימום הזמנה למשלוח ₪${RESTAURANT.minDelivery}`); return; }
  ls("name", name); ls("phone", phone);
  const id = Live.newId("o");
  const num = String(100 + Math.floor(Math.random() * 900));
  const order = {
    num, t: Date.now(), status: "new", name, phone: phone.replace(/\d(?=\d{3})/g, "•"), mode: S.cart.mode || "pickup", address: $("#co-addr")?.value || "", note: $("#co-note").value || "",
    party: S.cart.party || null, voice: S.voiceUsed, total: p.total, full: p.full, saving: p.saving, deals: p.deals.map((d) => d.name),
    lines: S.cart.lines.map((l) => ({ name: itemById(l.itemId).name, person: l.person || null, itemId: l.itemId, qty: l.qty, summary: E.lineSummary(l), price: E.linePrice(l) * l.qty, opts: l.opts })),
    upsold: S.cart.upsold || 0,
  };
  ls("last", { lines: S.cart.lines, party: S.cart.party });
  const ok = await Live.put("orders", id, order);
  const local = ls("orders") || {}; local[id] = order; ls("orders", local);
  setCart(E.emptyCart());
  S.voiceUsed = false;
  go("done-" + id);
}
const STAGES = [["new", "התקבלה"], ["prep", "בהכנה"], ["ready", "מוכנה"], ["out", "יצאה / נאספה"]];
let unwatch = null;
function viewDone(main, id) {
  const local = (ls("orders") || {})[id];
  const draw = (o) => {
    if (!o) { main.innerHTML = `<div class="empty big"><h1>ההזמנה לא נמצאה</h1><a class="primary" href="#">לתפריט</a></div>`; return; }
    const si = Math.max(0, STAGES.findIndex(([k]) => k === o.status));
    main.innerHTML = `<div class="done"><div class="done-m">${mascot("happy")}</div><h1>ההזמנה #${esc(o.num)} התקבלה!</h1><p>${o.mode === "delivery" ? `משלוח בעוד כ-${RESTAURANT.deliveryMinutes} דק'` : `מוכנה לאיסוף בעוד כ-${RESTAURANT.prepMinutes} דק'`} · ${money(o.total)}${o.saving ? ` · חסכת ${money(o.saving)} 🎉` : ""}</p>
      <ol class="track">${STAGES.map(([k, n], i) => `<li class="${i < si ? "done" : i === si ? "now" : ""}">${n}</li>`).join("")}</ol>
      <p class="muted">הסטטוס מתעדכן בזמן אמת מהמטבח. נסו לפתוח את "מטבח" במסך אחר ולהזיז את ההזמנה.</p><a class="ghost" href="#">חזרה לתפריט</a></div>`;
  };
  draw(local);
  Live.watchDoc("orders/" + id, (o) => o && draw(o)).then((u) => (unwatch = u));
  leave = () => unwatch?.();
}

// ---------------- events ----------------
function onClick(e) {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const a = b.dataset.act, id = b.dataset.id, lid = b.dataset.lid;
  if ((a === "open" || a === "quick") && !b.closest("#modal") && window.Voice?.siteTap?.(a, id)) return;
  if (a === "open") { if (!S.soldOut.has(id)) openBuilder(id); }
  else if (a === "quick") { if (S.soldOut.has(id)) return; const c = E.cloneCart(S.cart); const ex = c.lines.find((l) => l.itemId === id); if (ex) ex.qty++; else c.lines.push(E.makeLine(id)); setCart(c); toast(`נוסף: ${itemById(id).name}`); bump(); }
  else if (a === "opt") toggleOpt(b.dataset.g, b.dataset.o);
  else if (a === "dq") { draft.qty = Math.max(1, draft.qty + Number(b.dataset.d)); drawBuilder(); }
  else if (a === "b-save") { const c = Object.assign(E.cloneCart(S.cart), { names: S.cart.names, noNames: S.cart.noNames, upsold: S.cart.upsold, dealAsked: S.cart.dealAsked, contact: S.cart.contact }); const i = c.lines.findIndex((l) => l.lid === draft.lid); if (i >= 0) c.lines[i] = draft; else c.lines.push(draft); setCart(c); closeModal(); toast("נוסף להזמנה"); bump(); }
  else if (a === "close-modal") closeModal();
  else if (a === "cart") openDrawer();
  else if (a === "close-drawer") closeDrawer();
  else if (a === "edit") { closeDrawer(); openBuilder(S.cart.lines.find((l) => l.lid === lid).itemId, lid); }
  else if (a === "minus" || a === "plus") { const c = E.cloneCart(S.cart); const l = c.lines.find((x) => x.lid === lid); l.qty += a === "plus" ? 1 : -1; if (l.qty <= 0) c.lines = c.lines.filter((x) => x !== l); setCart(c); }
  else if (a === "mode") { const c = E.cloneCart(S.cart); c.mode = b.dataset.m; setCart(c); $("#main").innerHTML = viewCheckout(); }
  else if (a === "voice") { closeDrawer(); hideTip(); window.Voice?.open({ listen: true }); }
  else if (a === "tip-x") hideTip(true);
  else if (a === "demo") window.Voice?.open({ demo: true });
}
function hideTip(forever) { const t = $("#fab-tip"); if (t) t.hidden = true; if (forever) ls("tip", 1); }
function bump() { const c = $(".cart-btn"); c?.classList.remove("bump"); void c?.offsetWidth; c?.classList.add("bump"); }
function closeModal() { $("#modal").hidden = true; $("#modal").innerHTML = ""; draft = null; }

window.__homeHTML = () => viewHome();
export function boot() {
  document.addEventListener("click", onClick);
  document.addEventListener("submit", (e) => { if (e.target.id === "co") placeOrder(e); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeModal(); closeDrawer(); } });
  $("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeModal(); });
  window.addEventListener("hashchange", route);
  onCart((src) => { if (!$("#drawer").hidden) renderDrawer(); if (src !== "voice" && location.hash === "#checkout") $("#main").innerHTML = viewCheckout(); });
  const sw = document.createElement("nav");
  sw.className = "mode-sw";
  sw.setAttribute("aria-label", "מסכי הדמו");
  sw.innerHTML = `<a href="#" data-mode="site">🌮 אתר</a><a href="#kitchen" data-mode="kitchen">👨‍🍳 מטבח<span class="cnt" id="kitchen-n" hidden></span></a><a href="#admin" data-mode="admin">📊 מסעדה</a><a href="#console" data-mode="console">🧭 פלטפורמה</a>`;
  document.body.appendChild(sw);
  Live.watchDoc("settings/business", (d) => { if (d) { const { t: _t, ...rest } = d; Object.assign(RESTAURANT, rest); } });
  Live.watch("menu_state", (docs) => { S.soldOut = new Set(docs.filter((d) => d.soldOut).map((d) => d.id)); if (!document.body.classList.contains("app-mode") && !location.hash.startsWith("#checkout") && !location.hash.startsWith("#done")) { const y = scrollY; $("#main").innerHTML = viewHome(); scrollTo(0, y); } }, null, { order: "t" });
  route();
  renderCartBadge();
  const av = $(".fab-av");
  if (av) av.innerHTML = mascot();
  if (!ls("tip")) setTimeout(() => { const t = $("#fab-tip"); if (t && !document.body.classList.contains("voice-open")) { t.hidden = false; setTimeout(() => (t.hidden = true), 9000); } }, 1400);
}
