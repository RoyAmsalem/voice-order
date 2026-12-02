// SayOrder agent – Fogi on ANY restaurant website.
// Loaded into a page (an install line on every page, or a userscript for a
// private test), it:
//  1. reads the page like a person (dishes, prices, buttons, forms),
//  2. talks with the customer (voice in/out, hands-free, like a phone call),
//  3. operates the site's own interface with a visible cursor.
// The conversation survives page changes (cart → checkout) in sessionStorage,
// and continues by itself on the next page.
// Demo safety: never presses the final "place order / pay" button, never types card details.
(() => {
  if (window.__sayorder) { window.__sayorder.open(); return; }
  const API = (window.SAYORDER_API || (document.currentScript?.src ? new URL(document.currentScript.src).origin + "/api" : "https://voice-order-seven.vercel.app/api")).replace(/\/$/, "");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const KEY = "sayorder:session";
  const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch (e) { return null; } };
  const save = (st) => { try { sessionStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
  let S = load() || { open: false, history: [], pending: null, menu: [] };

  // ---------------- UI (shadow root, the site's styles can't touch it) ----------------
  const host = document.createElement("div");
  host.id = "sayorder-agent";
  host.style.cssText = "position:fixed;inset:auto 0 0 0;z-index:2147483646;pointer-events:none";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>
    *{box-sizing:border-box;font-family:Assistant,Rubik,Arial,sans-serif}
    .wrap{display:flex;flex-direction:column;align-items:center;gap:10px;padding:0 12px calc(24px + env(safe-area-inset-bottom,0px));direction:rtl}
    .bubble{pointer-events:auto;max-width:min(92vw,420px);background:#2a1c17;color:#fbeedd;border:1px solid #6b4a2a;border-radius:20px;padding:10px 16px;font-size:16px;line-height:1.4;font-weight:700;text-align:center;box-shadow:0 14px 40px rgba(0,0,0,.35);position:relative;animation:in .3s cubic-bezier(.2,.9,.3,1.3)}
    .bubble:after{content:"";position:absolute;bottom:-8px;left:50%;width:16px;height:16px;background:#2a1c17;border-right:1px solid #6b4a2a;border-bottom:1px solid #6b4a2a;transform:translateX(-50%) rotate(45deg)}
    .me{max-width:90vw;background:#1f7a4c;color:#fff;border-radius:18px;padding:7px 14px;font-size:15px;box-shadow:0 8px 24px rgba(0,0,0,.3)}
    .me:empty,.bubble:empty,.closed .bubble,.closed .me,.closed form,.closed .x,.closed .kb,.closed .status{display:none}
    .row{position:relative;display:flex;align-items:center;justify-content:center;pointer-events:auto}
    .orb{--amp:0;position:relative;width:74px;height:74px;border:0;border-radius:50%;background:none;cursor:pointer;display:grid;place-items:center;-webkit-tap-highlight-color:transparent}
    .orb i{position:absolute;inset:0;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffe08a,#f6b73c 35%,#ff5a36 75%,#b92f1a);transform:scale(calc(1 + var(--amp)*.55));transition:transform .08s linear}
    .orb i.g{inset:-10px;filter:blur(12px);opacity:calc(.2 + var(--amp)*.6);transform:scale(calc(1 + var(--amp)*.9))}
    .listening .orb i{background:radial-gradient(circle at 35% 30%,#d8ffe0,#7fe0a0 35%,#2bb673 70%,#12705a)}
    .orb b{position:relative;font-size:32px;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}
    .thinking .orb b{animation:bob .8s ease-in-out infinite}
    .x,.kb{position:absolute;top:50%;transform:translateY(-50%);width:32px;height:32px;border-radius:50%;border:1px solid #4a3127;background:#2a1c17;color:#c9ad97;font-size:13px;cursor:pointer}
    .x{left:calc(50% + 52px)} .kb{right:calc(50% + 52px)}
    form{display:none;gap:6px;pointer-events:auto;width:min(92vw,420px)} form.on{display:flex}
    input{flex:1;height:42px;border-radius:14px;border:1px solid #4a3127;background:#2a1c17;color:#fbeedd;padding:0 12px;font-size:16px}
    form button{border:0;border-radius:14px;background:#ff5a36;color:#fff;font-weight:800;padding:0 14px}
    .status{font-size:12px;color:#fff;font-weight:700;background:rgba(0,0,0,.45);border-radius:999px;padding:2px 10px}
    @keyframes in{from{transform:translateY(10px) scale(.96);opacity:0}}
    @keyframes bob{50%{transform:translateY(-4px)}}
  </style>
  <div class="wrap closed"><div class="bubble" id="b"></div><div class="me" id="me"></div><form id="f"><input id="in" placeholder="אפשר גם להקליד…" enterkeyhint="send"><button>שליחה</button></form>
  <div class="row"><button class="kb" id="kb" title="הקלדה">⌨️</button><button class="orb" id="orb" aria-label="פוגי"><i class="g"></i><i></i><b>🌮</b></button><button class="x" id="x" aria-label="סיום">✕</button></div><div class="status" id="st"></div></div>`;
  const $ = (id) => root.getElementById(id);
  const ui = { wrap: root.querySelector(".wrap"), b: $("b"), me: $("me"), orb: $("orb"), st: $("st"), f: $("f"), in: $("in") };
  const pageStyle = document.createElement("style");
  pageStyle.textContent = `#sayorder-cursor{position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transition:transform .45s cubic-bezier(.3,.8,.3,1),opacity .3s;opacity:0;filter:drop-shadow(0 4px 8px rgba(0,0,0,.45))}#sayorder-cursor.on{opacity:1}#sayorder-cursor i{position:absolute;left:-10px;top:-10px;width:28px;height:28px;border-radius:50%;border:3px solid #f6b73c;opacity:0}#sayorder-cursor.tap i{animation:sotap .5s ease-out}@keyframes sotap{0%{transform:scale(.3);opacity:1}100%{transform:scale(2);opacity:0}}.sayorder-glow{outline:3px solid #f6b73c!important;outline-offset:3px!important;border-radius:10px}`;
  const cursor = document.createElement("div");
  cursor.id = "sayorder-cursor";
  cursor.innerHTML = `<svg viewBox="0 0 32 32" width="40" height="40"><path d="M7 3l18 11-8 2 5 9-4 2-5-9-6 6z" fill="#fff" stroke="#1b0f0a" stroke-width="2" stroke-linejoin="round"/></svg><i></i>`;

  // ---------------- reading the page ----------------
  const PRICE = /(₪\s?\d+(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s?(?:₪|ש"ח|שח|ils|nis))/i;
  const visible = (el) => { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; const s = getComputedStyle(el); return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05; };
  const inView = (el) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };
  const labelOf = (el) => norm(el.getAttribute("aria-label") || el.innerText || el.value || el.getAttribute("title") || el.getAttribute("placeholder") || el.getAttribute("alt") || "").slice(0, 70);
  function menuScan() {
    const items = [], seen = new Set();
    for (const el of document.querySelectorAll("body *")) {
      if (host.contains(el) || el.children.length > 12 || !visible(el)) continue;
      const t = norm(el.innerText);
      if (!t || t.length > 200 || !PRICE.test(t)) continue;
      if ([...el.children].some((c) => PRICE.test(c.innerText || "") && norm(c.innerText).length > 6 && norm(c.innerText).length < t.length * 0.9)) continue;
      const key = t.slice(0, 50);
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(t.replace(/\n/g, " · ").slice(0, 140));
      if (items.length >= 100) break;
    }
    return items;
  }
  // A real popup = visible, on screen, covering a good part of it (not a hidden menu or cookie bar).
  function openDialogs() {
    return [...document.querySelectorAll("[role=dialog],[aria-modal=true],dialog[open]")].filter((d) => {
      if (host.contains(d) || !visible(d)) return false;
      const r = d.getBoundingClientRect();
      return r.width * r.height > innerWidth * innerHeight * 0.2 && r.bottom > 0 && r.top < innerHeight;
    });
  }
  let nextId = 1;
  function snapshot() {
    const dialogs = openDialogs();
    const lines = [];
    const add = (el, where) => {
      if (host.contains(el) || !visible(el)) return;
      if (el.tagName === "LABEL" && el.querySelector("input,button")) return;
      let id = el.dataset.sayo;
      if (!id) { id = String(nextId++); el.dataset.sayo = id; }
      const tag = el.tagName.toLowerCase();
      const type = el.type && tag === "input" ? el.type : "";
      let label = labelOf(el);
      if (!label && (tag === "input" || tag === "textarea")) label = norm(el.labels?.[0]?.innerText || el.name || "");
      const card = el.closest("article,li,[class*=card],[class*=item],[class*=product],[class*=dish]");
      const ctx = card && card !== el ? norm(card.innerText).slice(0, 80) : "";
      const checked = el.checked || el.getAttribute("aria-checked") === "true" || el.getAttribute("aria-pressed") === "true";
      const state = /checkbox|radio/.test(type + (el.getAttribute("role") || "")) ? (checked ? " ✓נבחר" : " ☐") : "";
      const val = (tag === "input" && !["checkbox", "radio", "submit", "button"].includes(type)) || tag === "textarea" ? ` ערך="${norm(el.value).slice(0, 40)}"` : "";
      lines.push(`[${id}]${where} ${tag}${type ? ":" + type : ""} "${label}"${state}${val}${ctx && ctx !== label ? ` (ב: ${ctx})` : ""}${inView(el) ? "" : " ↓"}`);
    };
    const SEL = "a[href],button,[role=button],[role=checkbox],[role=radio],[role=option],[role=tab],[role=menuitem],input,select,textarea,label,[onclick]";
    for (const d of dialogs) for (const el of d.querySelectorAll(SEL)) { if (lines.length < 80) add(el, " 🪟"); }
    for (const el of document.querySelectorAll(SEL)) { if (lines.length >= 150) break; if (dialogs.some((d) => d.contains(el))) continue; if (dialogs.length && !inView(el)) continue; add(el, ""); }
    const text = norm((dialogs[0] || document.body).innerText).slice(0, 1200);
    const out = `כתובת: ${location.href}\nכותרת: ${document.title}\n${dialogs.length ? "יש חלון קופץ פתוח (רכיבים שלו מסומנים 🪟)" : ""}\nטקסט בעמוד: ${text}\n\nרכיבים (↓ = מחוץ למסך):\n${lines.join("\n")}`;
    return out.length > 8000 ? out.slice(0, 8000) + "\n…" : out;
  }
  const find = (id) => document.querySelector(`[data-sayo="${CSS.escape(String(id))}"]`);

  // ---------------- the hands ----------------
  // Only the very last step is blocked (send the order / pay). Going TO the checkout or payment page is fine.
  const FINAL = /בצע(?:י)? (?:את )?הזמנה|שלח(?:י)? (?:את )?הזמנה|שליחת (?:ה)?הזמנה|אישור (?:ה)?הזמנה|אשר(?:י)? (?:ו)?(?:שלם|הזמנה|תשלום)|שלם עכשיו|לשלם עכשיו|ביצוע (?:ה)?תשלום|אישור (?:ה)?תשלום|^שלם$|^לתשלום ₪|place order|pay now|confirm (?:and pay|order|payment)|submit order|complete (?:order|purchase)/i;
  const cardFields = () => [...document.querySelectorAll("input")].some((i) => visible(i) && /card|cc-|cvv|cvc|אשראי|כרטיס|תוקף/i.test([i.name, i.id, i.autocomplete, i.placeholder].join(" ")));
  async function point(el, { click } = {}) {
    if (!cursor.isConnected) document.body.appendChild(cursor);
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    await wait(380);
    const r = el.getBoundingClientRect();
    cursor.classList.add("on");
    cursor.style.transform = `translate(${r.left + r.width / 2 - 6}px, ${r.top + r.height / 2 - 4}px)`;
    el.classList.add("sayorder-glow");
    await wait(420);
    cursor.classList.remove("tap"); void cursor.offsetWidth; cursor.classList.add("tap");
    setTimeout(() => el.classList.remove("sayorder-glow"), 900);
    if (click) { el.click(); await wait(800); }
  }
  const setValue = (el, v) => { const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
  const TOOLS = [
    { name: "click", description: "לוחץ על רכיב בעמוד לפי המספר שלו.", input_schema: { type: "object", properties: { id: { type: "integer" } }, required: ["id"], additionalProperties: false } },
    { name: "type", description: "מקליד טקסט בשדה (שם, טלפון, כתובת, הערה, חיפוש).", input_schema: { type: "object", properties: { id: { type: "integer" }, text: { type: "string" } }, required: ["id", "text"], additionalProperties: false } },
    { name: "choose", description: "בוחר ערך ברשימה נפתחת (select).", input_schema: { type: "object", properties: { id: { type: "integer" }, option: { type: "string" } }, required: ["id", "option"], additionalProperties: false } },
    { name: "scroll", description: "גולל את העמוד למטה/למעלה, או אל רכיב.", input_schema: { type: "object", properties: { id: { type: "integer" }, direction: { type: "string", enum: ["down", "up"] } }, additionalProperties: false } },
  ];
  async function act(name, inp, task) {
    const el = inp.id != null ? find(inp.id) : null;
    if (inp.id != null && !el) return `אין רכיב ${inp.id}. מצב עדכני:\n${snapshot()}`;
    if (name === "click") {
      const txt = labelOf(el);
      const isSubmit = el.type === "submit" || el.closest("form")?.querySelector("[type=submit]") === el;
      if (FINAL.test(txt) || (isSubmit && cardFields())) { await point(el); return "עצור: זה הכפתור האחרון (שליחה/תשלום). בדמו לא לוחצים עליו. תגיד ללקוח במשפט אחד שהכל מוכן ושבדמו עוצרים כאן."; }
      // the click may load a new page: remember the task so we can continue there
      S.pending = task; save(S);
      await point(el, { click: true });
    } else if (name === "type") {
      if (/card|cc-|cvv|cvc|אשראי|כרטיס|תוקף/i.test([el.name, el.id, el.autocomplete, el.placeholder].join(" "))) return "נחסם: לא מקלידים פרטי אשראי.";
      await point(el); el.focus({ preventScroll: true }); setValue(el, ""); for (const ch of inp.text) { setValue(el, el.value + ch); await wait(25); } el.blur();
    } else if (name === "choose") {
      await point(el); const o = [...el.options].find((x) => norm(x.text).includes(norm(inp.option)) || x.value === inp.option); if (!o) return `אין "${inp.option}". יש: ${[...el.options].map((x) => norm(x.text)).join(", ")}`; setValue(el, o.value);
    } else if (name === "scroll") {
      if (el) await point(el); else { scrollBy({ top: (inp.direction === "up" ? -1 : 1) * innerHeight * 0.7, behavior: "smooth" }); await wait(500); }
    }
    await wait(300);
    return `בוצע. מצב עדכני:\n${snapshot()}`;
  }

  // ---------------- the brain ----------------
  const system = () => `אתה פוגי, נציג הזמנות קולי באתר של העסק "${document.title}" (${location.hostname}). הלקוח מדבר איתך, ואתה מפעיל בשבילו את האתר: לוחץ, בוחר, מוסיף לסל וממלא טפסים – עם הכלים, לפי מספרי הרכיבים.
חוקי דיבור (חובה):
- תמיד עברית בלבד. גם אם האתר באנגלית או בספרדית, וגם אם שמות המנות זרים – אתה מדבר עברית.
- קצר מאוד: עד 15 מילים, משפט אחד, ואז שאלה קצרה אחת. בלי הסברים, בלי רשימות, בלי אימוג'י. זה מוקרא בקול.
- לא לספר מה אתה עושה תוך כדי. פשוט לעשות, ובסוף להגיד את התוצאה ("הוספתי טורטיה עוף. עוד משהו?").
התנהגות:
- להבין כל ניסוח ושגיאות זיהוי דיבור. לא להגיד "לא הבנתי" – לנחש את הסביר.
- שום דבר לא חובה. אם יש באתר בחירות חובה במנה – לשאול רק עליהן ולהציע את הנפוץ.
- לפני שאומרים "הוספתי" – לוודא במצב העדכני שזה באמת נוסף. אם לא עבד – לנסות דרך אחרת (לגלול, לפתוח את המנה, למצוא כפתור הוספה).
- כשהלקוח מסיים: ללכת לסל ולקופה, למלא שם/טלפון/כתובת שהוא אומר, להתקדם בכל השלבים עד עמוד התשלום, ולעצור רק בכפתור האחרון.
- דמו: לא שולחים הזמנה ולא משלמים, לא מקלידים אשראי.
- אם יש "(המשך אחרי מעבר עמוד)" – להמשיך את המשימה מהנקודה שבה עצרת, בלי לשאול שוב.
מה נסרק בעמוד הראשון (מנות ומחירים):
${(S.menu || []).slice(0, 80).join("\n") || "לא נמצאו מחירים – תסתכל ברכיבים ותגלול לפי הצורך."}`;
  // Spoken answers stay short, whatever the model wrote.
  const shorten = (t) => { const parts = norm(t).split(/(?<=[.!?])\s+/); let out = ""; for (const p of parts) { if ((out + " " + p).length > 170 && out) break; out = norm(out + " " + p); if (out.split(/[.!?]/).filter(Boolean).length >= 2) break; } return out; };
  async function think(text) {
    setMood("thinking");
    const messages = [...S.history.slice(-8), { role: "user", content: `[מצב העמוד]\n${snapshot()}\n\n[הלקוח אמר]: ${text}` }];
    let reply = "";
    for (let i = 0; i < 12; i++) {
      let r;
      try {
        const res = await fetch(`${API}/brain`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ system: system(), tools: TOOLS, messages }) });
        if (!res.ok) { try { console.warn("SayOrder", res.status, await res.text()); } catch (e) {} reply = res.status === 429 ? "רגע, עומס. אפשר שוב?" : "תקלה רגעית. אפשר להגיד שוב?"; break; }
        r = await res.json();
      } catch (e) { reply = "אין חיבור כרגע. נסו שוב."; break; }
      messages.push({ role: "assistant", content: r.content });
      const uses = r.content.filter((c) => c.type === "tool_use");
      const said = r.content.filter((c) => c.type === "text").map((c) => c.text).join(" ").trim();
      if (r.stop_reason !== "tool_use" || !uses.length) { reply = said; break; }
      ui.st.textContent = "פוגי עובד על זה…";
      const results = [];
      for (const u of uses) { let out; try { out = await act(u.name, u.input || {}, text); } catch (e) { out = "שגיאה: " + e.message; } results.push({ type: "tool_result", tool_use_id: u.id, content: out }); }
      messages.push({ role: "user", content: results });
    }
    S.pending = null;
    S.history.push({ role: "user", content: text }, { role: "assistant", content: reply || "בוצע." });
    S.history = S.history.slice(-12);
    save(S);
    setMood(null);
    cursor.classList.remove("on");
    return shorten(reply);
  }

  // ---------------- voice ----------------
  const SR = window.webkitSpeechRecognition || window.SpeechRecognition;
  const synth = window.speechSynthesis;
  let rec = null, busy = false, talkId = 0, amp = 0, bump = 0, voice = null, voicesReady = false;
  const pickVoice = () => { const all = synth?.getVoices() || []; if (all.length) voicesReady = true; const he = all.filter((v) => /^he|^iw/i.test(v.lang)); voice = he.find((v) => /asaf|avri|david|male/i.test(v.name)) || he[0] || null; };
  synth?.addEventListener?.("voiceschanged", pickVoice); pickVoice();
  function setMood(m) { ui.wrap.classList.remove("thinking", "talking", "listening"); if (m) ui.wrap.classList.add(m); ui.st.textContent = m === "listening" ? "● מקשיב… דברו בחופשיות" : m === "thinking" ? "פוגי עובד על זה…" : m === "talking" ? "" : SR ? "לחצו על העיגול כדי לדבר" : "אפשר להקליד ⌨️"; }
  async function say(text) {
    ui.b.textContent = text;
    const id = ++talkId;
    stopListening();
    const done = () => { if (id !== talkId) return; if (!busy) setMood(null); if (S.open && !busy) setTimeout(listen, 300); };
    if (!synth) return done();
    if (!voicesReady) { for (let i = 0; i < 10 && !voicesReady; i++) { await wait(100); pickVoice(); } }
    // Only a Hebrew voice may read Hebrew. Without one we stay silent (text only) instead of an English/Spanish accent.
    if (!voice) return done();
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text.replace(/₪\s?(\d+)/g, "$1 שקלים").replace(/(\d+)\s?₪/g, "$1 שקלים"));
      u.lang = voice.lang; u.voice = voice; u.rate = 1.12; u.pitch = /asaf|avri|david|male/i.test(voice.name) ? 1 : 0.88;
      let started = false;
      u.onstart = () => { started = true; setMood("talking"); };
      u.onboundary = () => { bump = 0.6; };
      u.onend = done; u.onerror = done;
      synth.speak(u);
      setTimeout(() => { if (!started) done(); }, 1500);
    } catch (e) { done(); }
  }
  function stopListening() { const r = rec; rec = null; try { r?.abort(); } catch (e) {} }
  let flush = null;
  // Continuous listening: pauses don't end your turn; ~2.6s of silence after the last word does.
  function listen() {
    if (!SR || !S.open || busy || rec) return;
    let said = "", live = "", quiet = null, me = null;
    const deliver = () => { clearTimeout(quiet); const t = norm(said + " " + live); if (!t || me !== rec) return; rec = null; flush = null; try { me.abort(); } catch (e) {} answer(t); };
    flush = deliver;
    const start = () => {
      const r = (me = rec = new SR());
      r.lang = "he-IL"; r.continuous = true; r.interimResults = true;
      r.onresult = (e) => { let fin = "", inter = ""; for (let i = 0; i < e.results.length; i++) { const x = e.results[i]; if (x.isFinal) fin += x[0].transcript + " "; else inter += x[0].transcript; } live = norm(fin + inter); bump = 0.7; ui.me.textContent = norm(said + " " + live); clearTimeout(quiet); quiet = setTimeout(deliver, 2600); };
      r.onerror = (e) => { if (e.error === "not-allowed" || e.error === "service-not-allowed") { rec = null; setMood(null); ui.st.textContent = "צריך לאשר מיקרופון (סמל המנעול ליד הכתובת), או להקליד ⌨️"; } };
      r.onend = () => { if (rec !== r) return; if (live) { said = norm(said + " " + live); live = ""; } setTimeout(() => { if (rec === r && S.open) { try { start(); } catch (e) { rec = null; } } }, 100); };
      r.start();
    };
    try { start(); setMood("listening"); } catch (e) { rec = null; }
  }
  async function answer(text) {
    ui.me.textContent = text;
    busy = true; stopListening();
    const reply = await think(text);
    busy = false;
    setTimeout(() => { if (!rec) ui.me.textContent = ""; }, 1200);
    say(reply || "בוצע. עוד משהו?");
  }
  (function loop() { const t = performance.now() / 1000; const talking = ui.wrap.classList.contains("talking"), listening = ui.wrap.classList.contains("listening"); const target = talking ? Math.max(0.25 + 0.3 * Math.abs(Math.sin(t * 6.7) * Math.sin(t * 2.3 + 1)), bump) : listening ? Math.max(0.1, bump) : 0.03 + 0.02 * Math.sin(t * 1.5); bump *= 0.9; amp += (target - amp) * 0.3; ui.orb.style.setProperty("--amp", amp.toFixed(3)); requestAnimationFrame(loop); })();

  // ---------------- start / continue ----------------
  // Tapping the orb never cancels you: while listening it means "I'm done, go".
  ui.orb.addEventListener("click", () => {
    if (!S.open) return openAgent(true);
    talkId++; try { synth?.cancel(); } catch (e) {}
    if (rec) { if (norm(ui.me.textContent)) flush?.(); return; }
    if (!busy) listen();
  });
  $("x").addEventListener("click", () => { S = { open: false, history: [], pending: null, menu: [] }; save(S); stopListening(); try { synth?.cancel(); } catch (e) {} ui.wrap.classList.add("closed"); ui.b.textContent = ""; cursor.classList.remove("on"); setMood(null); ui.st.textContent = ""; });
  $("kb").addEventListener("click", () => { ui.f.classList.toggle("on"); if (ui.f.classList.contains("on")) ui.in.focus(); });
  ui.f.addEventListener("submit", (e) => { e.preventDefault(); const t = norm(ui.in.value); ui.in.value = ""; if (t && !busy) { talkId++; try { synth?.cancel(); } catch (e2) {} stopListening(); answer(t); } });
  function mount() { if (!host.isConnected) { document.body.appendChild(host); document.head.appendChild(pageStyle); } }
  function openAgent(fresh) {
    mount();
    ui.wrap.classList.remove("closed");
    if (fresh || !S.open) { S = { open: true, history: [], pending: null, menu: menuScan() }; save(S); const n = S.menu.length; say(n ? `היי, אני פוגי. מה בא לך להזמין?` : "היי, אני פוגי. מה בא לך?"); return; }
    // a new page in the middle of the conversation
    if (S.pending) { const task = S.pending; S.pending = null; save(S); ui.b.textContent = "ממשיך…"; setTimeout(async () => { busy = true; const reply = await think(`(המשך אחרי מעבר עמוד) ${task}`); busy = false; say(reply || "עוד משהו?"); }, 900); }
    else say("ממשיכים. מה עוד?");
  }
  window.__sayorder = { open: () => openAgent(false), scan: menuScan, snapshot };
  mount();
  // Started by an install line / userscript: show only the orb until tapped, unless a conversation is running.
  if (S.open) openAgent(false);
  else if (window.SAYORDER_AUTOSTART !== false && !window.SAYORDER_USERSCRIPT && typeof GM_info === "undefined") openAgent(true);
  else setMood(null);
})();
