// Back office inside the demo:
//  #kitchen – live orders with sound, status flow (new -> prep -> ready -> out)
//  #admin   – the restaurant's dashboard: results, menu availability, deals,
//             learning from phone-order transcripts, install code
//  #console – the platform owner's console: restaurants, connect a new one,
//             import a menu from a photo, plans
//  #guide   – how it works, in short
import { RESTAURANT, ITEMS, DEALS, itemById } from "./menu.js";
import { dishSVG, mascot } from "./art.js";
import { registerView, money, toast, S } from "./site.js";
import * as Live from "./live.js";
import * as AI from "./ai.js";

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ls = (k) => { try { return JSON.parse(localStorage.getItem("fog:" + k) || "null"); } catch (e) { return null; } };

let orders = [], ordersReady = false, dbState = "loading", known = new Set(), primed = false, audio = null;
const subs = new Set();
async function feed() {
  await Live.watch("orders", (list) => {
    orders = list; ordersReady = true; dbState = "ok";
    const fresh = list.filter((o) => o.status === "new");
    if (primed) for (const o of fresh) if (!known.has(o.id)) ding(o);
    known = new Set(list.map((o) => o.id));
    const n = $("#kitchen-n"); if (n) { n.textContent = fresh.length; n.hidden = !fresh.length; }
    subs.forEach((f) => f());
  }, () => { dbState = "none"; const lo = ls("orders") || {}; orders = Object.entries(lo).map(([id, o]) => ({ id, ...o })).sort((a, b) => b.t - a.t); ordersReady = true; subs.forEach((f) => f()); });
  setTimeout(() => (primed = true), 2500);
}
function ding(o) {
  toast(`🔔 הזמנה חדשה #${o.num}${o.voice ? " · 🎙️ קולית" : ""} · ${money(o.total)}`);
  try { audio ??= new AudioContext(); [660, 880].forEach((f, i) => { const os = audio.createOscillator(), g = audio.createGain(); os.frequency.value = f; g.gain.setValueAtTime(0.0001, audio.currentTime + i * 0.18); g.gain.exponentialRampToValueAtTime(0.25, audio.currentTime + i * 0.18 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + i * 0.18 + 0.3); os.connect(g).connect(audio.destination); os.start(audio.currentTime + i * 0.18); os.stop(audio.currentTime + i * 0.18 + 0.32); }); } catch (e) {}
}
const shell = (active, body) => `<div class="ops"><header class="ops-h"><div class="ops-b">${mascot()}<div><b>${active === "console" ? "SayOrder · פלטפורמה" : esc(RESTAURANT.name) + " · ניהול"}</b><small>${{ kitchen: "מסך מטבח", admin: "לוח המסעדה", console: "כל המסעדות שלך", guide: "איך זה עובד" }[active]}</small></div></div>
  <nav class="ops-t">${[["kitchen", "👨‍🍳 מטבח"], ["admin", "📊 מסעדה"], ["console", "🧭 פלטפורמה"], ["guide", "📘 איך זה עובד"]].map(([k, l]) => `<a href="#${k}" class="${k === active ? "on" : ""}">${l}</a>`).join("")}</nav></header>${body}</div>`;
const noDb = `<div class="panel warn">הנתונים החיים זמינים כשפותחים את הדף מתוך Claude. כרגע מוצגות רק הזמנות שנשלחו מהדפדפן הזה.</div>`;
let localNote = "";
Live.isLocal().then((l) => { if (l) localNote = `<div class="panel">🧪 מצב הדגמה בדפדפן: ההזמנות נשמרות במכשיר הזה ומתעדכנות חי בין לשוניות. פתחו את המטבח בלשונית אחת ואת האתר בשנייה. בגרסה האמיתית כל המכשירים מחוברים לשרת.</div>`; });

// ================= KITCHEN =================
const FLOW = { new: ["prep", "להכנה"], prep: ["ready", "מוכנה"], ready: ["out", "נמסרה"] };
function renderKitchen(main) {
  const draw = () => {
    const cols = [["new", "חדשות"], ["prep", "בהכנה"], ["ready", "מוכנות"]];
    main.innerHTML = shell("kitchen", `${dbState === "none" ? noDb : localNote}<div class="kds">${cols.map(([k, n]) => {
      const list = orders.filter((o) => o.status === k).sort((a, b) => a.t - b.t);
      return `<section class="kcol k-${k}"><h2>${n} <span>${list.length}</span></h2>${list.map((o) => `<article class="ticket"><header><b>#${esc(o.num)}</b>${o.voice ? `<i class="pill voice">🎙️ קולית</i>` : ""}<i class="pill">${o.mode === "delivery" ? "🛵 משלוח" : "🛍️ איסוף"}</i><time>${Live.ago(o.t)}</time></header>
        <ul>${(o.lines || []).map((l) => `<li><span class="t-art">${dishSVG({ itemId: l.itemId, lid: o.id + l.itemId, opts: l.opts }, { size: 40 })}</span><span><b>${l.person ? `<i class="who">${esc(l.person)}</i> ` : ""}${l.qty > 1 ? l.qty + "× " : ""}${esc(l.name)}</b><small>${esc(l.summary)}</small></span></li>`).join("")}</ul>
        ${o.note ? `<p class="t-note">📝 ${esc(o.note)}</p>` : ""}<footer><span>${esc(o.name)} · ${money(o.total)}</span>${FLOW[o.status] ? `<button class="primary" data-k="${o.id}" data-to="${FLOW[o.status][0]}">${FLOW[o.status][1]} ←</button>` : ""}</footer></article>`).join("") || `<p class="muted pad">אין הזמנות</p>`}</section>`;
    }).join("")}</div>${ordersReady && !orders.length ? `<div class="panel">עוד אין הזמנות. פתחו את האתר בטאב אחר או בטלפון, הזמינו בקול ושלחו – ההזמנה תקפוץ כאן עם צליל.</div>` : ""}`);
    main.querySelectorAll("[data-k]").forEach((b) => b.addEventListener("click", async () => { b.disabled = true; const o = orders.find((x) => x.id === b.dataset.k); const { id: _id, ...rest } = o; const ok = await Live.put("orders", o.id, { ...rest, status: b.dataset.to }); if (!ok) toast("העדכון לא נשמר, נסו שוב"); }));
  };
  subs.add(draw); draw();
  return () => subs.delete(draw);
}

// ================= RESTAURANT ADMIN =================
let tab = "overview";
const SAMPLE_CALLS = [
  "לקוח: היי אפשר להזמין? אני רוצה טורטיה עוף בלי בצל, ותשים הרבה צ'יפוטלה.\nמוקדנית: בטח, משהו לשתות?\nלקוח: זירו. ותוסיף צ'יפס.\nמוקדנית: יש ארוחה אישית עם צ'יפס ושתייה, יוצא זול יותר.\nלקוח: אה מעולה, אז זה.",
  "לקוחה: אנחנו חמישה, שלושה ילדים. אפשר שלוש מנות ילדים ושתי קערות, אחת טבעונית?\nמוקדן: טופו ופטריות לטבעונית, השנייה?\nלקוחה: פרגית חריפה. ויש לכם משהו בלי גלוטן?\nמוקדן: הקערות בלי טורטיה.\nלקוחה: ונאצ'וס גראנדה לשולחן.",
  "לקוח: תן לי את הרגיל שלי, הטורטיה הענקית עם אנטריקוט וגוואקמולה, חריף אש.\nמוקדנית: והשתייה?\nלקוח: קורונה. אה ואם יש צ'ורוס אז גם.\nמוקדנית: עם ארוחה הקינוח ב-15.",
  "לקוחה: כמה זמן משלוח לפלורנטין?\nמוקדן: בערך 40 דקות.\nלקוחה: ואפשר בלי כוסברה בכל המנות? אני שונאת כוסברה. שלוש טאקו בשר ושתי לימונענע.",
];
function kpis() {
  const real = orders;
  const voice = real.filter((o) => o.voice);
  const avg = (l) => (l.length ? l.reduce((s, o) => s + o.total, 0) / l.length : 0);
  return { n: real.length, voiceN: voice.length, aovV: avg(voice), aovO: avg(real.filter((o) => !o.voice)), saved: real.reduce((s, o) => s + o.total * RESTAURANT.marketCommission, 0), upsold: real.reduce((s, o) => s + (o.upsold || 0), 0) };
}
function renderAdmin(main) {
  let learnedDocs = [], stateDocs = [];
  let unL = null, unS = null;
  const draw = () => {
    const k = kpis();
    const tabs = [["overview", "סקירה"], ["rules", "כללי העסק"], ["learn", "אימון מהשיחות"], ["menu", "תפריט וזמינות"], ["deals", "מבצעים והצעות"], ["install", "התקנה באתר"]];
    const panes = {
      overview: `<div class="kpis"><div class="kpi"><span>הזמנות (חי)</span><b>${k.n}</b><small>${k.voiceN} מהן קוליות</small></div><div class="kpi"><span>סל ממוצע בהזמנה קולית</span><b>${k.aovV ? money(k.aovV) : "—"}</b><small>${k.aovO ? `מול ${money(k.aovO)} בלי קול` : "עוד אין השוואה"}</small></div><div class="kpi"><span>הצעות שהתקבלו</span><b>${k.upsold}</b><small>תוספות שפוגי הציע ונקנו</small></div><div class="kpi"><span>עמלות שנחסכו</span><b>${money(k.saved)}</b><small>לעומת ${Math.round(RESTAURANT.marketCommission * 100)}% עמלת אפליקציית משלוחים</small></div></div>
        <h3>דוגמה: 30 יום במסעדה בינונית <small class="muted">(נתוני המחשה)</small></h3>
        <div class="kpis"><div class="kpi"><span>הזמנות ישירות</span><b>1,240</b><small>38% מהן קוליות</small></div><div class="kpi"><span>סל ממוצע</span><b>₪124</b><small>+14% בהזמנות קוליות</small></div><div class="kpi"><span>נטישת הזמנה</span><b>21%</b><small>מול 49% לפני</small></div><div class="kpi"><span>עמלות שנחסכו</span><b>₪41,300</b><small>הזמנות שעברו מאפליקציות לאתר</small></div></div>
        <div class="panel"><h3>הכי מבקשים בקול</h3><ol><li>טורטיה עוף בלי בצל</li><li>"הרגיל" – טורטיה ענקית אנטריקוט, גוואקמולה, חריף</li><li>ארוחה משפחתית ל-4</li><li>בלי כוסברה בכל המנות</li></ol></div>`,
      learn: `<div class="panel"><h3>פוגי לומד את העסק מהשיחות</h3><p>מעלים תמלולים (או הקלטות, בגרסה המלאה) של הזמנות טלפוניות: מומלץ 30–100 שיחות של סוגי לקוחות שונים (זוגות, משפחות, מנויים קבועים). פוגי מחלץ כינויים, שילובים נפוצים, שינויים חוזרים והזדמנויות למכירה, ואתם מאשרים מה נכנס.</p>
        <textarea id="tr" rows="8" placeholder="הדביקו כאן תמלולים, שיחה בכל פסקה (שורה ריקה בין שיחות)">${esc(SAMPLE_CALLS.join("\n\n"))}</textarea>
        <div class="row"><label class="ghost file">📄 העלאת קובץ טקסט<input type="file" id="tr-file" accept=".txt,text/plain" hidden></label><button class="primary" id="learn-go">🧠 ללמוד מהשיחות</button><span class="muted" id="learn-st"></span></div></div>
        <div id="learn-out"></div>
        <div class="panel"><h3>חוקים פעילים (${learnedDocs.filter((d) => d.on !== false).length})</h3>${learnedDocs.length ? `<ul class="rules">${learnedDocs.map((d) => `<li><label><input type="checkbox" data-rule="${d.id}" ${d.on !== false ? "checked" : ""}> ${esc(d.rule)}</label></li>`).join("")}</ul>` : `<p class="muted">עוד אין חוקים. לחצו "ללמוד מהשיחות".</p>`}</div>`,
      rules: `<div class="panel"><h3>מה פוגי צריך לדעת על העסק</h3><p class="muted">הכללים האלה עוברים לפוגי מיד. הוא מכבד אותם בכל שיחה ומסביר אותם ללקוח בנעימות, למשל "למשלוח יש מינימום של 60 ₪, חסרים 14. להוסיף משהו או לעבור לאיסוף?".</p>
        <form id="biz" class="biz"><label>מינימום הזמנה למשלוח (₪)<input type="number" id="b-min" min="0" value="${RESTAURANT.minDelivery || 0}"></label><label>דמי משלוח (₪)<input type="number" id="b-fee" min="0" value="${RESTAURANT.deliveryFee}"></label><label>משלוח חינם מעל (₪)<input type="number" id="b-free" min="0" value="${RESTAURANT.freeDeliveryFrom}"></label><label>זמן הכנה לאיסוף (דק')<input type="number" id="b-prep" min="0" value="${RESTAURANT.prepMinutes}"></label><label>זמן משלוח (דק')<input type="number" id="b-del" min="0" value="${RESTAURANT.deliveryMinutes}"></label><label>שעות פתיחה<input id="b-hours" value="${esc(RESTAURANT.hours)}"></label>
        <label class="wide">עוד דברים שפוגי צריך לדעת (כלל בכל שורה)<textarea id="b-rules" rows="4" placeholder="למשל: אין משלוחים לרמת השרון">${esc((RESTAURANT.rules || []).join("\n"))}</textarea></label><button class="primary" type="submit">שמירה ✓</button></form></div>`,
      menu: `<div class="panel"><h3>זמינות מנות</h3><p class="muted">מסמנים "אזל" – והמנה נעלמת מהאתר ומההזמנה הקולית מיד.</p><div class="avail">${ITEMS.map((it) => { const so = stateDocs.find((d) => d.id === it.id)?.soldOut; return `<label class="av ${so ? "off" : ""}"><span>${dishSVG({ itemId: it.id, lid: "av" + it.id, opts: it.defaults || {} }, { size: 44 })}</span><b>${esc(it.name)}</b><input type="checkbox" data-av="${it.id}" ${so ? "" : "checked"}><i>${so ? "אזל" : "זמין"}</i></label>`; }).join("")}</div></div>`,
      deals: `<div class="panel"><h3>מבצעים שפוגי מחשב אוטומטית</h3><ul class="rules">${DEALS.map((d) => `<li><b>${esc(d.name)}</b> – ${esc(d.desc)} · ${money(d.price)}</li>`).join("")}</ul><h3>מה פוגי מציע ומתי</h3><ul class="rules"><li>✔ השלמה למבצע: מציע פריט שמוזיל את ההזמנה בזכות מבצע</li><li>✔ נאצ'וס גראנדה לשולחן מ-3 סועדים</li><li>✔ שתייה אחרי העיקריות, קינוח בסוף</li><li>✔ לכל היותר הצעה אחת בכל שלב (לא מטרד)</li></ul></div>`,
      install: `<div class="panel"><h3>להוסיף לאתר שלכם</h3><div class="code" dir="ltr"><code id="emb">&lt;script src="https://sayorder.example/widget.js" data-r="${RESTAURANT.id}" defer&gt;&lt;/script&gt;</code><button class="primary" id="copy-emb">העתקה</button></div><p>הכפתור "🎙️ הזמינו בקול" מופיע באתר, והתפריט נמשך אוטומטית. אין אתר? <b>דף הזמנה מאורח</b>: <span dir="ltr">sayorder.example/${RESTAURANT.id}</span> – לאינסטגרם, לגוגל ול-QR על השולחן.</p></div>`,
    };
    main.innerHTML = shell("admin", `${dbState === "none" ? noDb : ""}<div class="tabs" role="tablist">${tabs.map(([kk, l]) => `<button role="tab" aria-selected="${tab === kk}" data-tab="${kk}">${l}</button>`).join("")}</div><div class="tabp">${panes[tab]}</div>`);
    main.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => { tab = b.dataset.tab; draw(); }));
    main.querySelectorAll("[data-av]").forEach((c) => c.addEventListener("change", async () => { const ok = await Live.put("menu_state", c.dataset.av, { soldOut: !c.checked, t: Date.now() }); toast(ok ? (c.checked ? "זמין שוב" : "סומן כאזל") : "השמירה נכשלה, נסו שוב"); }));
    main.querySelectorAll("[data-rule]").forEach((c) => c.addEventListener("change", () => { const d = learnedDocs.find((x) => x.id === c.dataset.rule); const { id: _i, ...rest } = d; Live.put("learned", d.id, { ...rest, on: c.checked }); }));
    $("#copy-emb")?.addEventListener("click", () => navigator.clipboard?.writeText($("#emb").textContent).then(() => toast("הועתק"), () => toast("סמנו והעתיקו ידנית")));
    $("#tr-file")?.addEventListener("change", async (e) => { const f = e.target.files?.[0]; if (f) $("#tr").value = await f.text(); });
    $("#learn-go")?.addEventListener("click", learnNow);
    $("#biz")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const n = (id) => Math.max(0, Number($(id).value) || 0);
      const doc = { minDelivery: n("#b-min"), deliveryFee: n("#b-fee"), freeDeliveryFrom: n("#b-free"), prepMinutes: n("#b-prep") || 20, deliveryMinutes: n("#b-del") || 40, hours: $("#b-hours").value.trim(), rules: $("#b-rules").value.split("\n").map((x) => x.trim()).filter(Boolean), t: Date.now() };
      Object.assign(RESTAURANT, doc);
      const ok = await Live.put("settings", "business", doc);
      toast(ok ? "נשמר. פוגי כבר יודע ✓" : "השמירה נכשלה, נסו שוב");
    });
  };
  async function learnNow() {
    const txt = $("#tr").value.trim();
    if (!txt) return;
    const calls = txt.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean).slice(0, 60);
    $("#learn-go").disabled = true;
    $("#learn-st").textContent = `מנתח ${calls.length} שיחות…`;
    let res = await AI.learn(calls);
    if (!res) res = offlineLearn(calls);
    $("#learn-go").disabled = false;
    $("#learn-st").textContent = res._offline ? "ניתוח בסיסי (Claude לא זמין כרגע)" : "✓ הניתוח הסתיים";
    const rules = [...(res.rules || []), ...(res.aliases || []).map((a) => `"${a.phrase}" = ${a.means}`)];
    $("#learn-out").innerHTML = `<div class="panel learned"><h3>מה פוגי למד</h3>
      ${res.aliases?.length ? `<h4>כינויים של לקוחות</h4><ul>${res.aliases.map((a) => `<li><b>"${esc(a.phrase)}"</b> ← ${esc(a.means)}</li>`).join("")}</ul>` : ""}
      ${res.combos?.length ? `<h4>שילובים נפוצים</h4><ul>${res.combos.map((c) => `<li>${esc(c.desc)}${c.share ? ` <small class="muted">(${esc(c.share)})</small>` : ""}</li>`).join("")}</ul>` : ""}
      ${res.groups ? `<h4>קבוצות</h4><p>${esc(res.groups)}</p>` : ""}
      ${res.mods?.length ? `<h4>שינויים חוזרים</h4><ul>${res.mods.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : ""}
      ${res.questions?.length ? `<h4>שאלות שחוזרות</h4><ul>${res.questions.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : ""}
      ${res.upsell?.length ? `<h4>הזדמנויות מכירה</h4><ul>${res.upsell.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : ""}
      <h4>חוקים מוצעים</h4><ul class="rules">${rules.map((r, i) => `<li><label><input type="checkbox" data-new="${i}" checked> ${esc(r)}</label></li>`).join("")}</ul><button class="primary" id="save-rules">שמירת החוקים המסומנים</button></div>`;
    $("#save-rules").addEventListener("click", async () => {
      const chosen = [...document.querySelectorAll("[data-new]:checked")].map((c) => rules[Number(c.dataset.new)]);
      let ok = true;
      for (const r of chosen) ok = (await Live.put("learned", Live.newId("r"), { rule: r, on: true, t: Date.now() })) && ok;
      toast(ok ? `נשמרו ${chosen.length} חוקים – פוגי משתמש בהם מעכשיו` : "השמירה נכשלה, נסו שוב");
    });
  }
  unL = null;
  Live.watch("learned", (d) => { learnedDocs = d; if (tab === "learn") draw(); }, null, { order: "t" }).then((u) => (unL = u));
  Live.watch("menu_state", (d) => { stateDocs = d; if (tab === "menu") draw(); }, null, { order: "t" }).then((u) => (unS = u));
  subs.add(draw); draw();
  return () => { subs.delete(draw); unL?.(); unS?.(); };
}
function offlineLearn(calls) {
  const all = calls.join(" ");
  const count = (re) => (all.match(re) || []).length;
  return {
    _offline: true,
    aliases: /הרגיל/.test(all) ? [{ phrase: "הרגיל שלי", means: "לקוח קבוע – להציע את ההזמנה הקודמת" }] : [],
    combos: [{ desc: "עיקרית + שתייה + צ'יפס (ארוחה אישית)", share: `${count(/צ'יפס/g)} אזכורים` }],
    groups: count(/ילדים|חמישה|ארבעה/g) ? "יש משפחות עם ילדים – לשאול כמה ילדים ולהציע מנות ילדים" : "בעיקר יחידים וזוגות",
    mods: [count(/בלי בצל/g) && "בלי בצל", count(/כוסברה/g) && "בלי כוסברה"].filter(Boolean),
    questions: [count(/גלוטן/g) && "האם יש אפשרות ללא גלוטן", count(/כמה זמן|משלוח/g) && "זמני משלוח לשכונות"].filter(Boolean),
    upsell: [count(/צ'ורוס|קינוח/g) && "קינוח ב-15 ₪ עם ארוחה", "נאצ'וס גראנדה למשפחות"].filter(Boolean),
    rules: ["כשלקוח אומר \"הרגיל\" – להציע את ההזמנה הקודמת שלו", "במשפחות עם ילדים – לשאול כמה ילדים לפני העיקריות", "\"בלי גלוטן\" – להציע קערה במקום טורטיה"],
  };
}

// ================= PLATFORM CONSOLE =================
let rests = [], restReady = false, restState = "loading", restUn = null;
const PLATFORMS = { tabit: "Tabit", wix: "Wix Restaurants", shopify: "Shopify", woo: "WordPress / WooCommerce", script: "שורת קוד (כל אתר)", hosted: "דף הזמנה מאורח (בלי אתר)" };
function renderConsole(main) {
  if (!restUn) Live.watch("restaurants", (l) => { rests = l; restReady = true; restState = "ok"; subs.forEach((f) => f()); }, () => { restState = "none"; restReady = true; subs.forEach((f) => f()); }, { order: "createdAt", dir: "asc" }).then((u) => (restUn = u));
  const draw = () => {
    const k = kpis();
    const live = { id: "live", name: RESTAURANT.name + " (דמו חי)", platform: "script", city: "תל אביב", status: "active", stats: { orders: k.n, voiceShare: k.n ? Math.round((k.voiceN / k.n) * 100) : 0, aov: Math.round(k.aovV || 0), saved: Math.round(k.saved) }, live: true };
    const list = [live, ...rests];
    const sum = (f) => list.reduce((s, r) => s + (Number(r.stats?.[f]) || 0), 0);
    main.innerHTML = shell("console", `<div class="con-h"><div><h1>המסעדות שלך</h1><p class="muted">כל מסעדה שמחוברת להזמנה הקולית.</p></div><button class="primary" id="add-r">+ חיבור מסעדה</button></div>
      <div class="kpis"><div class="kpi"><span>מסעדות</span><b>${list.length}</b><small>${list.filter((r) => r.status === "active").length} פעילות</small></div><div class="kpi"><span>הזמנות החודש</span><b>${sum("orders").toLocaleString("he-IL")}</b><small>כולל הדמו החי</small></div><div class="kpi"><span>עמלות שנחסכו ללקוחות שלך</span><b>${money(sum("saved"))}</b><small>הנימוק הכי חזק במכירה</small></div><div class="kpi"><span>הכנסה חודשית שלך</span><b>${money(list.reduce((s, r) => s + (r.mrr || 0), 0))}</b><small>מנויים פעילים</small></div></div>
      ${restState === "none" ? noDb : ""}
      <div class="tscroll"><table class="tbl"><thead><tr><th>מסעדה</th><th>חיבור</th><th>סטטוס</th><th>הזמנות</th><th>% קוליות</th><th>סל ממוצע</th><th>עמלות שנחסכו</th></tr></thead><tbody>
      ${list.map((r) => `<tr><td><b>${esc(r.name)}</b>${r.sample ? ` <i class="pill">דוגמה</i>` : ""}${r.live ? ` <i class="pill voice">חי</i>` : ""}<br><small class="muted">${esc(r.city || "")}</small></td><td>${esc(PLATFORMS[r.platform] || r.platform)}</td><td><i class="pill ${r.status === "active" ? "ok" : "wait"}">${r.status === "active" ? "פעיל" : "בהקמה"}</i></td><td>${(r.stats?.orders ?? 0).toLocaleString("he-IL")}</td><td>${r.stats?.voiceShare ?? 0}%</td><td>${r.stats?.aov ? money(r.stats.aov) : "—"}</td><td>${money(r.stats?.saved || 0)}</td></tr>`).join("")}
      </tbody></table></div>
      <div class="panel"><h3>🔎 פוגי קורא אתר שהוא לא מכיר</h3><p class="muted">כשמדביקים את שורת הקוד באתר של מסעדה, פוגי סורק את הדף כמו אדם: מנות, מחירים, כפתורי הוספה, עגלה וטופס תשלום, ומזהה על איזו פלטפורמה האתר בנוי. כך הוא יודע ללחוץ על הכפתורים של האתר עצמו ולהכניס להזמנה שלו.</p><button class="ghost" id="scan-btn">סריקה חיה של אתר הדמו</button><div id="scan-out"></div></div>
      <div class="panel"><h3>שלוש דרכים לחבר מסעדה</h3><ol><li><b>פלטפורמה</b> (Tabit, Wix Restaurants, Shopify, WooCommerce): התפריט נמשך וההזמנה נכנסת למערכת שלהם.</li><li><b>שורת קוד</b> בכל אתר: התפריט נקרא מהאתר או מתמונה, וההזמנה מנוהלת אצלנו ונשלחת למטבח.</li><li><b>דף מאורח</b> למסעדות בלי אתר: קישור לאינסטגרם, לגוגל ול-QR.</li></ol></div>`);
    $("#add-r").addEventListener("click", addRestaurant);
    $("#scan-btn").addEventListener("click", scanDemo);
  };
  subs.add(draw); draw();
  return () => subs.delete(draw);
}
// Scan the demo site's home page with the same generic scanner used on any site.
function scanDemo() {
  const out = $("#scan-out");



  out.innerHTML = `<p class="muted">סורק…</p>`;
  // the home page markup, rendered without scripts, is what a crawler would see
  const html = window.__homeHTML?.() || "";
  const box = document.createElement("div");
  box.innerHTML = html;
  const r = window.SayOrder.scan(box);
  out.innerHTML = `<ul class="scan"><li>פלטפורמה: <b>${esc(r.platform === "custom" ? "אתר בנוי בהתאמה (בלי פלטפורמה מוכרת)" : r.platform)}</b></li><li>מנות שזוהו: <b>${r.items.length}</b> – ${r.items.slice(0, 8).map((i) => `${esc(i.name)} (${i.price ? "₪" + i.price : "?"})`).join(", ")}${r.items.length > 8 ? "…" : ""}</li><li>כפתורי הוספה: <b>${r.items.filter((i) => i.add).length}</b></li><li>איך ההזמנה נכנסת לעגלה של האתר: <b>${esc(r.cartApi)}</b></li></ul>`;

}
function addRestaurant() {
  const d = document.createElement("div");
  d.className = "modal-bg";
  d.innerHTML = `<form class="mcard" id="ar"><h2>חיבור מסעדה</h2>
    <label>שם המסעדה<input id="ar-n" required placeholder="למשל: שווארמה הכרמל"></label>
    <label>עיר<input id="ar-c" placeholder="חיפה"></label>
    <label>איך מחברים?<select id="ar-p">${Object.entries(PLATFORMS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
    <fieldset><legend>התפריט</legend><label>כתובת האתר (לסריקה)<input id="ar-u" inputmode="url" placeholder="https://"></label><label class="ghost file">📷 או צילום של התפריט – Claude יקרא אותו<input type="file" id="ar-img" accept="image/*" hidden></label><div id="ar-menu"></div></fieldset>
    <div class="row end"><button type="button" class="ghost" data-x>ביטול</button><button class="primary" type="submit">חיבור</button></div></form>`;
  document.body.appendChild(d);
  d.querySelector("[data-x]").onclick = () => d.remove();
  d.addEventListener("click", (e) => { if (e.target === d) d.remove(); });
  let menu = null;
  d.querySelector("#ar-img").addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const box = d.querySelector("#ar-menu");
    box.innerHTML = `<p class="muted">🔎 Claude קורא את התפריט…</p>`;
    const r = await AI.readMenuPhoto(f);
    if (r?.error || !r?.categories) { box.innerHTML = `<p class="muted">${r?.error === "no-images" || r?.error === "no-ai" ? "קריאת תמונות זמינה כשפותחים את הדף מתוך Claude." : "לא הצלחתי לקרוא את התמונה. נסו צילום חד יותר."}</p>`; return; }
    menu = r;
    const n = r.categories.reduce((s, c) => s + (c.items?.length || 0), 0);
    box.innerHTML = `<p>✓ נמצאו <b>${n}</b> מנות ב-${r.categories.length} קטגוריות. בדקו ותקנו:</p><div class="menu-prev">${r.categories.map((c) => `<b>${esc(c.name)}</b><ul>${(c.items || []).map((i) => `<li>${esc(i.name)} ${i.price ? `· ₪${esc(i.price)}` : ""}</li>`).join("")}</ul>`).join("")}</div>`;
    if (r.restaurant && !d.querySelector("#ar-n").value) d.querySelector("#ar-n").value = r.restaurant;
  });
  d.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = d.querySelector("#ar-n").value.trim();
    if (!name) return;
    const ok = await Live.put("restaurants", Live.newId("r"), { name, city: d.querySelector("#ar-c").value.trim(), platform: d.querySelector("#ar-p").value, url: d.querySelector("#ar-u").value.trim(), status: "setup", createdAt: Date.now(), mrr: 0, stats: { orders: 0, voiceShare: 0, aov: 0, saved: 0 }, menuItems: menu ? menu.categories.reduce((s, c) => s + (c.items?.length || 0), 0) : 0 });
    d.remove();
    toast(ok ? "המסעדה נוספה ✓" : "השמירה נכשלה, נסו שוב");
  });
}

// ================= GUIDE =================
function renderGuide(main) {
  main.innerHTML = shell("guide", `<article class="guide"><h1>איך זה עובד</h1><div class="flow">${[["🎙️", "הלקוח מדבר", "או מקליד – בכל מכשיר"], ["⚡", "המנה נבנית חי", "כל מילה מעדכנת את הציור והמחיר"], ["💡", "מבצע והצעה", "השילוב הכי זול + הצעה אחת בזמן הנכון"], ["✅", "אישור ותשלום", "הלקוח רואה הכל לפני ששולח"], ["👨‍🍳", "מטבח", "ההזמנה קופצת עם צליל"], ["📊", "נתונים", "סל ממוצע, הצעות, עמלות שנחסכו"]].map(([i, t, s]) => `<div class="step"><i>${i}</i><b>${t}</b><span>${s}</span></div>`).join("")}</div>
  <h2>לנסות עכשיו</h2><ol><li>פתחו את <a href="#" target="_blank" rel="noopener">האתר</a> בטאב אחר או בטלפון ולחצו "הזמינו בקול" (או "צפו בהדגמה").</li><li>שלחו את ההזמנה.</li><li>חזרו ל<a href="#kitchen">מסך המטבח</a> – ההזמנה קופצת עם צליל. הזיזו אותה ל"בהכנה" ול"מוכנה".</li><li>בטאב של הלקוח, מסך המעקב מתעדכן בזמן אמת.</li></ol></article>`);
}

export function mount() {
  registerView("kitchen", (m) => { cleanup = renderKitchen(m); }, () => cleanup?.());
  registerView("admin", (m) => { cleanup = renderAdmin(m); }, () => cleanup?.());
  registerView("console", (m) => { cleanup = renderConsole(m); }, () => cleanup?.());
  registerView("guide", (m) => renderGuide(m));
  feed();
  document.addEventListener("pointerdown", () => { try { audio ??= new AudioContext(); audio.resume(); } catch (e) {} }, { once: true });
}
let cleanup = null;
