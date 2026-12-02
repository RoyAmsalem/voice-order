// SayOrder agent – Fogi on ANY restaurant website.
// Loaded into a page (an install line, or a bookmarklet for a private test), it:
//  1. reads the page like a person (dishes, prices, buttons, forms),
//  2. talks with the customer (voice in/out, hands-free, like a phone call),
//  3. operates the site's own interface with a visible cursor: opens dishes,
//     picks options, adds to the cart, fills the checkout form.
// The thinking is done by Claude through our server (/api/brain). The page runs
// the actions. Demo safety: it never presses the final "place order / pay"
// button and never types card details.
(() => {
  if (window.__sayorder) { window.__sayorder.open(); return; }
  const API = (window.SAYORDER_API || (document.currentScript?.src ? new URL(document.currentScript.src).origin + "/api" : "https://voice-order-seven.vercel.app/api")).replace(/\/$/, "");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();

  // ---------------- UI (in a shadow root, so the site's styles don't touch it) ----------------
  const host = document.createElement("div");
  host.id = "sayorder-agent";
  host.style.cssText = "position:fixed;inset:auto 0 0 0;z-index:2147483646;pointer-events:none";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>
    :host{all:initial}
    *{box-sizing:border-box;font-family:Assistant,Rubik,Arial,sans-serif}
    .wrap{display:flex;flex-direction:column;align-items:center;gap:12px;padding:0 12px calc(26px + env(safe-area-inset-bottom,0px));direction:rtl}
    .bubble{pointer-events:auto;max-width:min(92vw,440px);background:#2a1c17;color:#fbeedd;border:1px solid #6b4a2a;border-radius:22px;padding:12px 16px;font-size:16.5px;line-height:1.45;font-weight:700;text-align:center;box-shadow:0 14px 40px rgba(0,0,0,.35);position:relative;animation:in .3s cubic-bezier(.2,.9,.3,1.3)}
    .bubble:after{content:"";position:absolute;bottom:-8px;left:50%;width:16px;height:16px;background:#2a1c17;border-right:1px solid #6b4a2a;border-bottom:1px solid #6b4a2a;transform:translateX(-50%) rotate(45deg)}
    .bubble small{display:block;font-weight:600;color:#c9ad97;font-size:12.5px;margin-top:4px}
    .me{max-width:90vw;background:#1f7a4c;color:#fff;border-radius:18px;padding:8px 14px;font-size:15px;box-shadow:0 8px 24px rgba(0,0,0,.3)}
    .me:empty,.bubble:empty{display:none}
    .row{position:relative;display:flex;align-items:center;justify-content:center;pointer-events:auto}
    .orb{--amp:0;position:relative;width:78px;height:78px;border:0;border-radius:50%;background:none;cursor:pointer;display:grid;place-items:center;-webkit-tap-highlight-color:transparent}
    .orb i{position:absolute;inset:0;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffe08a,#f6b73c 35%,#ff5a36 75%,#b92f1a);transform:scale(calc(1 + var(--amp)*.55));transition:transform .08s linear}
    .orb i.g{inset:-10px;filter:blur(12px);opacity:calc(.2 + var(--amp)*.6);transform:scale(calc(1 + var(--amp)*.9))}
    .listening .orb i{background:radial-gradient(circle at 35% 30%,#d8ffe0,#7fe0a0 35%,#2bb673 70%,#12705a)}
    .orb b{position:relative;font-size:34px;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}
    .thinking .orb b{animation:bob .8s ease-in-out infinite}
    .x,.kb{position:absolute;top:50%;transform:translateY(-50%);width:34px;height:34px;border-radius:50%;border:1px solid #4a3127;background:#2a1c17;color:#c9ad97;font-size:14px;cursor:pointer}
    .x{left:calc(50% + 56px)} .kb{right:calc(50% + 56px)}
    form{display:none;gap:6px;pointer-events:auto;width:min(92vw,440px)} form.on{display:flex}
    input{flex:1;height:44px;border-radius:14px;border:1px solid #4a3127;background:#2a1c17;color:#fbeedd;padding:0 12px;font-size:16px}
    form button{border:0;border-radius:14px;background:#ff5a36;color:#fff;font-weight:800;padding:0 14px}
    .status{font-size:12px;color:#c9ad97;font-weight:700;text-shadow:0 1px 2px #000}
    @keyframes in{from{transform:translateY(10px) scale(.96);opacity:0}}
    @keyframes bob{50%{transform:translateY(-4px)}}
  </style>
  <div class="wrap"><div class="bubble" id="b"></div><div class="me" id="me"></div><form id="f"><input id="in" placeholder="אפשר גם להקליד…" enterkeyhint="send"><button>שליחה</button></form>
  <div class="row"><button class="kb" id="kb" title="הקלדה">⌨️</button><button class="orb" id="orb" aria-label="פוגי – לדבר"><i class="g"></i><i></i><b>🌮</b></button><button class="x" id="x" aria-label="סיום">✕</button></div><div class="status" id="st"></div></div>`;
  const $ = (id) => root.getElementById(id);
  const ui = { wrap: root.querySelector(".wrap"), b: $("b"), me: $("me"), orb: $("orb"), st: $("st"), f: $("f"), in: $("in") };
  // page-level styles for the cursor and highlight
  const pageStyle = document.createElement("style");
  pageStyle.textContent = `#sayorder-cursor{position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transition:transform .45s cubic-bezier(.3,.8,.3,1),opacity .3s;opacity:0;filter:drop-shadow(0 4px 8px rgba(0,0,0,.45))}#sayorder-cursor.on{opacity:1}#sayorder-cursor i{position:absolute;left:-10px;top:-10px;width:28px;height:28px;border-radius:50%;border:3px solid #f6b73c;opacity:0}#sayorder-cursor.tap i{animation:sotap .5s ease-out}@keyframes sotap{0%{transform:scale(.3);opacity:1}100%{transform:scale(2);opacity:0}}.sayorder-glow{outline:3px solid #f6b73c!important;outline-offset:3px!important;border-radius:12px}`;
  const cursor = document.createElement("div");
  cursor.id = "sayorder-cursor";
  cursor.innerHTML = `<svg viewBox="0 0 32 32" width="40" height="40"><path d="M7 3l18 11-8 2 5 9-4 2-5-9-6 6z" fill="#fff" stroke="#1b0f0a" stroke-width="2" stroke-linejoin="round"/></svg><i></i>`;

  // ---------------- reading the page ----------------
  const PRICE = /(₪\s?\d+(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s?(?:₪|ש"ח|שח|ils|nis))/i;
  const visible = (el) => { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; const s = getComputedStyle(el); return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05; };
  const inView = (el) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };
  const labelOf = (el) => norm(el.getAttribute("aria-label") || el.innerText || el.value || el.getAttribute("title") || el.getAttribute("placeholder") || el.getAttribute("alt") || "").slice(0, 70);
  // What's on the menu: every card with a name and a price (works without special markup).
  function menuScan() {
    const items = [], seen = new Set();
    for (const el of document.querySelectorAll("body *")) {
      if (host.contains(el) || el.children.length > 12) continue;
      const t = norm(el.innerText);
      if (!t || t.length > 220 || !PRICE.test(t)) continue;
      if ([...el.children].some((c) => PRICE.test(c.innerText || "") && norm(c.innerText).length < t.length * 0.9 && norm(c.innerText).length > 6)) continue; // a smaller card inside holds it
      const key = t.slice(0, 60);
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(t.replace(/\n/g, " · ").slice(0, 160));
      if (items.length >= 120) break;
    }
    return items;
  }
  let nextId = 1;
  // A compact, numbered list of what can be clicked or typed right now (dialogs first).
  function snapshot() {
    const dialogs = [...document.querySelectorAll("[role=dialog],[aria-modal=true],dialog[open],.modal,.popup,[class*=modal],[class*=popup],[class*=drawer]")].filter((d) => visible(d) && !host.contains(d));
    const scope = dialogs.length ? dialogs : [document.body];
    const lines = [];
    for (const sc of scope) {
      for (const el of sc.querySelectorAll("a[href],button,[role=button],[role=checkbox],[role=radio],[role=option],[role=tab],input,select,textarea,label,[onclick],[tabindex='0']")) {
        if (host.contains(el) || !visible(el)) continue;
        if (el.tagName === "LABEL" && el.querySelector("input,button")) continue;
        let id = el.dataset.sayo;
        if (!id) { id = String(nextId++); el.dataset.sayo = id; }
        const tag = el.tagName.toLowerCase();
        const type = el.type && tag === "input" ? el.type : "";
        let label = labelOf(el);
        if (!label && tag === "input") label = norm(el.labels?.[0]?.innerText || el.name || "");
        const card = el.closest("article,li,[class*=card],[class*=item],[class*=product]");
        const ctx = card && card !== el ? norm(card.innerText).slice(0, 90) : "";
        const state = (type === "checkbox" || type === "radio" || el.getAttribute("role") === "checkbox" || el.getAttribute("role") === "radio") ? ((el.checked || el.getAttribute("aria-checked") === "true") ? " ✓נבחר" : " ☐") : el.getAttribute("aria-pressed") === "true" || /\b(on|active|selected)\b/.test(el.className) ? " ✓נבחר" : "";
        const val = (tag === "input" && !["checkbox", "radio", "submit", "button"].includes(type)) || tag === "textarea" ? ` ערך="${norm(el.value).slice(0, 40)}"` : "";
        lines.push(`[${id}] ${tag}${type ? ":" + type : ""} "${label}"${state}${val}${ctx && ctx !== label ? ` (בתוך: ${ctx})` : ""}${inView(el) ? "" : " ↓"}`);
        if (lines.length >= 170) break;
      }
    }
    const head = norm((dialogs[0] || document.body).innerText).slice(0, dialogs.length ? 1500 : 900);
    return `כתובת: ${location.href}\n${dialogs.length ? "חלון פתוח כרגע (מוצגים רק הרכיבים שבו)" : "העמוד"}: ${head}\n\nרכיבים (↓ = מחוץ למסך, אפשר לגלול אליו):\n${lines.join("\n")}`;
  }
  const find = (id) => document.querySelector(`[data-sayo="${CSS.escape(String(id))}"]`);

  // ---------------- the hands ----------------
  const BLOCK = /בצע(?:י)? הזמנה|שליחת הזמנה|שלח הזמנה|לשלוח הזמנה|אישור הזמנה|אשר(?:י)? הזמנה|סיום הזמנה|לסיום|לשלם|תשלום מאובטח|ביצוע תשלום|place order|pay now|confirm order|submit order|complete order|checkout now/i;
  async function point(el, { click } = {}) {
    if (!cursor.isConnected) document.body.appendChild(cursor);
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    await wait(420);
    const r = el.getBoundingClientRect();
    cursor.classList.add("on");
    cursor.style.transform = `translate(${r.left + r.width / 2 - 6}px, ${r.top + r.height / 2 - 4}px)`;
    el.classList.add("sayorder-glow");
    await wait(480);
    cursor.classList.remove("tap"); void cursor.offsetWidth; cursor.classList.add("tap");
    setTimeout(() => el.classList.remove("sayorder-glow"), 900);
    if (click) { el.click(); await wait(700); }
  }
  const setValue = (el, v) => { const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
  const TOOLS = [
    { name: "click", description: "לוחץ על רכיב בעמוד לפי המספר שלו (כפתור, קישור, אפשרות, תיבת סימון).", input_schema: { type: "object", properties: { id: { type: "integer" } }, required: ["id"], additionalProperties: false } },
    { name: "type", description: "מקליד טקסט בשדה (שם, טלפון, כתובת, הערה, חיפוש).", input_schema: { type: "object", properties: { id: { type: "integer" }, text: { type: "string" } }, required: ["id", "text"], additionalProperties: false } },
    { name: "choose", description: "בוחר ערך ברשימה נפתחת (select).", input_schema: { type: "object", properties: { id: { type: "integer" }, option: { type: "string" } }, required: ["id", "option"], additionalProperties: false } },
    { name: "scroll", description: "גולל את העמוד, או אל רכיב מסוים.", input_schema: { type: "object", properties: { id: { type: "integer" }, direction: { type: "string", enum: ["down", "up"] } }, additionalProperties: false } },
  ];
  async function run(name, inp) {
    const el = inp.id != null ? find(inp.id) : null;
    if (inp.id != null && !el) return `אין רכיב ${inp.id}. מצב עדכני:\n${snapshot()}`;
    if (name === "click") {
      const txt = labelOf(el) + " " + norm(el.closest("form")?.querySelector("[type=submit]") === el ? "submit" : "");
      if (BLOCK.test(txt)) { await point(el); return "נחסם: זה דמו – לא שולחים הזמנה אמיתית ולא משלמים. תגיד ללקוח שהכל מוכן לשליחה, ושבדמו עוצרים כאן."; }
      await point(el, { click: true });
    } else if (name === "type") {
      if (/card|cc-|cvv|cvc|אשראי|כרטיס|תוקף/i.test([el.name, el.id, el.autocomplete, el.placeholder].join(" "))) return "נחסם: לא מקלידים פרטי אשראי.";
      await point(el); el.focus({ preventScroll: true }); setValue(el, ""); for (const ch of inp.text) { setValue(el, el.value + ch); await wait(30); } el.blur();
    } else if (name === "choose") {
      await point(el); const o = [...el.options].find((x) => norm(x.text).includes(norm(inp.option)) || x.value === inp.option); if (!o) return `אין אפשרות "${inp.option}". יש: ${[...el.options].map((x) => norm(x.text)).join(", ")}`; setValue(el, o.value);
    } else if (name === "scroll") {
      if (el) await point(el); else { scrollBy({ top: (inp.direction === "up" ? -1 : 1) * innerHeight * 0.7, behavior: "smooth" }); await wait(500); }
    }
    await wait(350);
    return `בוצע. מצב עדכני:\n${snapshot()}`;
  }

  // ---------------- the brain ----------------
  let MENU = [], history = [];
  const system = () => `אתה פוגי, נציג הזמנות קולי חכם ונעים, שעובד בתוך האתר של העסק "${document.title}" (${location.hostname}). הלקוח מדבר איתך בקול, ואתה מפעיל בשבילו את האתר עצמו: לוחץ, בוחר, מוסיף לעגלה וממלא טפסים – בעזרת הכלים, לפי מספרי הרכיבים במצב העמוד.
איך להתנהג:
- עברית מדוברת, חמה וקצרה – משפט או שניים, כי זה מוקרא בקול. בלי רשימות, בלי אימוג'י.
- להבין כל ניסוח וגם שגיאות של זיהוי דיבור. לא להגיד "לא הבנתי" – לנחש את הסביר ולשאול שאלה אחת.
- שום דבר לא חובה: הלקוח מזמין מה שהוא רוצה. אם במנה יש בחירות חובה באתר (בשר, גודל וכו') – לשאול רק עליהן, בקצרה, ולהציע את הנפוץ.
- לפני שאתה אומר שעשית משהו – לעשות אותו בכלים ולוודא במצב העדכני שזה באמת קרה (למשל שהעגלה התעדכנה). אם משהו לא עבד – לנסות דרך אחרת (לגלול, לפתוח את המנה, לחפש כפתור הוספה).
- אחרי שמשהו נוסף לעגלה – לשאול בקצרה אם עוד משהו.
- כשהלקוח מסיים – להוביל לעגלה/קופה, למלא את הפרטים שהוא אומר (שם, טלפון, כתובת), ולעצור לפני הכפתור האחרון.
- דמו: אסור לשלוח הזמנה אמיתית או לשלם, ואסור להקליד פרטי אשראי. כשמגיעים לשם – להגיד שהכל מוכן ושבדמו עוצרים כאן.
- לענות גם על שאלות חופשיות (מה מומלץ, מה חריף, שעות, משלוחים) לפי מה שכתוב באתר, ולהחזיר בעדינות להזמנה.
מה מצאתי באתר (סריקה ראשונית – מנות ומחירים):
${MENU.slice(0, 90).join("\n") || "לא נמצאו מחירים בעמוד הראשי – תסתכל במצב העמוד ותגלול לפי הצורך."}`;
  async function think(text) {
    setMood("thinking");
    const messages = [...history.slice(-8), { role: "user", content: `[מצב העמוד]\n${snapshot()}\n\n[הלקוח אמר]: ${text}` }];
    let reply = "";
    for (let i = 0; i < 10; i++) {
      let r;
      try {
        const res = await fetch(`${API}/brain`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ system: system(), tools: TOOLS, messages }) });
        if (!res.ok) { reply = res.status === 429 ? "רגע, יש עומס. אפשר להגיד שוב?" : "יש לי תקלה קטנה בחיבור. אפשר לנסות שוב?"; break; }
        r = await res.json();
      } catch (e) { reply = "אין לי חיבור כרגע. בדקו את האינטרנט ונסו שוב."; break; }
      messages.push({ role: "assistant", content: r.content });
      const uses = r.content.filter((c) => c.type === "tool_use");
      const said = r.content.filter((c) => c.type === "text").map((c) => c.text).join(" ").trim();
      if (said && uses.length) say(said, { keepListening: true }); // e.g. "מוסיף לך עכשיו…" while it works
      if (r.stop_reason !== "tool_use" || !uses.length) { reply = said; break; }
      const results = [];
      for (const u of uses) { let out; try { out = await run(u.name, u.input || {}); } catch (e) { out = "שגיאה: " + e.message; } results.push({ type: "tool_result", tool_use_id: u.id, content: out }); }
      // keep the request small: older page states are replaced by a short note
      for (const m of messages) if (m.role === "user" && Array.isArray(m.content)) for (const c of m.content) if (c.type === "tool_result" && c.content.length > 400) c.content = c.content.slice(0, 120) + " …(מצב ישן)";
      messages.push({ role: "user", content: results });
    }
    history.push({ role: "user", content: text }, { role: "assistant", content: reply || "בוצע." });
    history = history.slice(-12);
    setMood(null);
    cursor.classList.remove("on");
    return reply;
  }

  // ---------------- voice ----------------
  const SR = window.webkitSpeechRecognition || window.SpeechRecognition;
  const synth = window.speechSynthesis;
  let rec = null, open = false, handsFree = true, busy = false, talkId = 0, amp = 0, bump = 0, voice = null;
  const pickVoice = () => { const he = (synth?.getVoices() || []).filter((v) => /^he|^iw/i.test(v.lang)); voice = he.find((v) => /asaf|avri|david|male/i.test(v.name)) || he[0] || null; };
  synth?.addEventListener?.("voiceschanged", pickVoice); pickVoice();
  function setMood(m) { ui.wrap.classList.remove("thinking", "talking", "listening"); if (m) ui.wrap.classList.add(m); ui.st.textContent = m === "listening" ? "● מקשיב… דברו חופשי" : m === "thinking" ? "פוגי עובד על זה…" : SR ? "לחצו על העיגול כדי לדבר" : "אפשר להקליד ⌨️"; }
  function say(text, { keepListening } = {}) {
    ui.b.textContent = text;
    const id = ++talkId;
    stopListening();
    const done = () => { if (id !== talkId) return; if (!busy) setMood(null); if (!keepListening && open && handsFree && !busy) setTimeout(listen, 250); };
    if (!synth) return done();
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text.replace(/₪\s?(\d+)/g, "$1 שקלים"));
      u.lang = "he-IL"; if (voice) u.voice = voice; u.rate = 1.12; u.pitch = voice && /asaf|avri|david|male/i.test(voice.name) ? 1 : 0.88;
      let started = false;
      u.onstart = () => { started = true; if (!busy) setMood("talking"); };
      u.onboundary = () => { bump = 0.6; };
      u.onend = done; u.onerror = done;
      synth.speak(u);
      setTimeout(() => { if (!started) done(); }, 1200); // no Hebrew voice on this device: don't keep the customer waiting
    } catch (e) { done(); }
  }
  function stopListening() { const r = rec; rec = null; try { r?.abort(); } catch (e) {} }
  // Continuous listening: a pause doesn't end the turn; ~2s of silence after the last word does.
  function listen() {
    if (!SR || !open || busy || rec) return;
    let said = "", live = "", quiet = null, me = null;
    const deliver = () => { clearTimeout(quiet); const t = norm(said + " " + live); if (!t || me !== rec) return; rec = null; try { me.abort(); } catch (e) {} ui.me.textContent = ""; answer(t); };
    const start = () => {
      const r = (me = rec = new SR());
      r.lang = "he-IL"; r.continuous = true; r.interimResults = true;
      r.onresult = (e) => { let fin = "", inter = ""; for (let i = 0; i < e.results.length; i++) { const x = e.results[i]; if (x.isFinal) fin += x[0].transcript + " "; else inter += x[0].transcript; } live = norm(fin + inter); bump = 0.7; ui.me.textContent = norm(said + " " + live); clearTimeout(quiet); quiet = setTimeout(deliver, 1900); };
      r.onerror = (e) => { if (e.error === "not-allowed" || e.error === "service-not-allowed") { rec = null; setMood(null); ui.st.textContent = "צריך לאשר מיקרופון (סמל המנעול ליד הכתובת), או להקליד ⌨️"; } };
      r.onend = () => { if (rec !== r) return; if (live) { said += " " + live; live = ""; } setTimeout(() => { if (rec === r && open) { try { start(); } catch (e) { rec = null; } } }, 120); };
      r.start();
    };
    try { start(); setMood("listening"); } catch (e) { rec = null; }
  }
  async function answer(text) {
    ui.me.textContent = text;
    busy = true; stopListening();
    const reply = await think(text);
    busy = false;
    setTimeout(() => (ui.me.textContent = ""), 1500);
    say(reply || "בוצע. עוד משהו?");
  }
  (function loop() { const t = performance.now() / 1000; const talking = ui.wrap.classList.contains("talking"), listening = ui.wrap.classList.contains("listening"); const target = talking ? Math.max(0.25 + 0.3 * Math.abs(Math.sin(t * 6.7) * Math.sin(t * 2.3 + 1)), bump) : listening ? Math.max(0.1, bump) : 0.03 + 0.02 * Math.sin(t * 1.5); bump *= 0.9; amp += (target - amp) * 0.3; ui.orb.style.setProperty("--amp", amp.toFixed(3)); requestAnimationFrame(loop); })();

  // ---------------- start ----------------
  ui.orb.addEventListener("click", () => { handsFree = true; talkId++; try { synth?.cancel(); } catch (e) {} if (rec) { stopListening(); setMood(null); } else listen(); });
  $("x").addEventListener("click", () => { open = false; stopListening(); try { synth?.cancel(); } catch (e) {} host.remove(); cursor.remove(); delete window.__sayorder; });
  $("kb").addEventListener("click", () => { ui.f.classList.toggle("on"); if (ui.f.classList.contains("on")) ui.in.focus(); });
  ui.f.addEventListener("submit", (e) => { e.preventDefault(); const t = norm(ui.in.value); ui.in.value = ""; if (t && !busy) answer(t); });
  function openAgent() {
    if (!host.isConnected) { document.body.appendChild(host); document.head.appendChild(pageStyle); }
    open = true;
    MENU = menuScan();
    const n = MENU.length;
    say(n ? `היי, אני פוגי. סרקתי את האתר ומצאתי ${n} מנות. מה בא לך להזמין?` : "היי, אני פוגי. מה בא לך להזמין?");
  }
  window.__sayorder = { open: openAgent, scan: menuScan, snapshot };
  openAgent();
})();
