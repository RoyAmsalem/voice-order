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
  const save = (st) => { try { st.last = Date.now(); sessionStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
  let S = load() || { open: false, history: [], pending: null, menu: [] };
  // Resume only a live conversation: a task in the middle of a page change, or activity in the last 10 minutes.
  const STALE = 10 * 60 * 1000;
  if (S.open && !S.pending && !(S.last && Date.now() - S.last < STALE)) S = { open: false, history: [], pending: null, menu: [] };
  // ✕ closes Fogi for this browser tab: no auto-start on the next pages until the orb is tapped again.
  const CLOSED = "sayorder:closed";
  const isClosed = () => { try { return sessionStorage.getItem(CLOSED) === "1"; } catch (e) { return false; } };
  const setClosed = (v) => { try { v ? sessionStorage.setItem(CLOSED, "1") : sessionStorage.removeItem(CLOSED); } catch (e) {} };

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
    .x{left:calc(50% + 52px)} .kb{right:calc(50% + 52px)} .brain{right:calc(50% + 90px)}
    .brain{position:absolute;top:50%;transform:translateY(-50%);width:32px;height:32px;border-radius:50%;border:1px solid #4a3127;background:#2a1c17;color:#c9ad97;font-size:14px;cursor:pointer}
    .brain i{position:absolute;top:-4px;left:-4px;min-width:16px;height:16px;border-radius:9px;background:#f6b73c;color:#2a1610;font-size:10px;font-style:normal;font-weight:900;display:grid;place-items:center;padding:0 3px}
    .lessons{display:none;pointer-events:auto;width:min(92vw,420px);max-height:40vh;overflow:auto;background:#2a1c17;color:#fbeedd;border:1px solid #6b4a2a;border-radius:16px;padding:10px 12px;font-size:14px}
    .lessons.on{display:block} .lessons h4{margin:0 0 6px;font-size:14px;color:#f6b73c} .lessons li{margin:4px 0;display:flex;gap:6px;align-items:flex-start} .lessons li span{flex:1} .lessons button{border:0;background:none;color:#c9ad97;cursor:pointer} .lessons .acts{display:flex;gap:8px;margin-top:8px} .lessons .acts button{background:#4a3127;color:#fbeedd;border-radius:10px;padding:5px 10px}
    .learned{background:#f6b73c;color:#2a1610;border-radius:999px;padding:5px 12px;font-size:13px;font-weight:800;box-shadow:0 6px 18px rgba(0,0,0,.3);animation:in .3s} .learned:empty{display:none}
    .closed .brain,.closed .lessons,.closed .learned{display:none}
    form{display:none;gap:6px;pointer-events:auto;width:min(92vw,420px)} form.on{display:flex}
    input{flex:1;height:42px;border-radius:14px;border:1px solid #4a3127;background:#2a1c17;color:#fbeedd;padding:0 12px;font-size:16px}
    form button{border:0;border-radius:14px;background:#ff5a36;color:#fff;font-weight:800;padding:0 14px}
    .status{font-size:12px;color:#fff;font-weight:700;background:rgba(0,0,0,.45);border-radius:999px;padding:2px 10px}
    @keyframes in{from{transform:translateY(10px) scale(.96);opacity:0}}
    @keyframes bob{50%{transform:translateY(-4px)}}
  </style>
  <div class="wrap closed"><div class="lessons" id="ls"></div><div class="learned" id="lrn"></div><div class="bubble" id="b"></div><div class="me" id="me"></div><form id="f"><input id="in" placeholder="אפשר גם להקליד…" enterkeyhint="send"><button>שליחה</button></form>
  <div class="row"><button class="brain" id="br" title="מה פוגי למד">🧠<i id="brn"></i></button><button class="kb" id="kb" title="הקלדה">⌨️</button><button class="orb" id="orb" aria-label="פוגי"><i class="g"></i><i></i><b>🌮</b></button><button class="x" id="x" aria-label="סיום">✕</button></div><div class="status" id="st"></div></div>`;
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
  // HARD STOP (code, not prompt): on a checkout / payment screen, any confirm / send / pay / order button
  // and any form submit is refused. A site may default to "cash", so one "אישור" there is a real order.
  const CONFIRM = /(?:^|[\s,.:!?\-–(])(אישור|אשר|אשרי|לאשר|שלח|שלחי|לשלוח|שליחה|בצע|בצעי|ביצוע|הזמן|הזמיני|להזמין|הזמנה|לתשלום|תשלום|שלם|שלמי|לשלם|סיום|סיים|סיימי|לסיום|submit|confirm|send|order|pay|payment|checkout|purchase|finish|complete|done)(?=[\s,.:!?\-–)₪]|$)/i;
  const PAY_WORDS = /מזומן|אשראי|ביט|bit\b|paybox|פייבוקס|אמצעי תשלום|אופן תשלום|צורת תשלום|סיכום הזמנה|סה["״]?כ לתשלום|לתשלום|cash|credit card|payment method|order summary/i;
  const contactFields = (scope) => [...scope.querySelectorAll("input,textarea")].filter((i) => visible(i) && /name|phone|tel|address|street|city|שם|טלפון|נייד|כתובת|רחוב|עיר/i.test([i.name, i.id, i.type, i.autocomplete, i.placeholder, i.getAttribute("aria-label"), i.labels?.[0]?.textContent].join(" "))).length;
  function checkoutScope(el) {
    const scope = el.closest("form,[role=dialog],[aria-modal=true],dialog") || document.body;
    const text = (scope.innerText || "") + " " + [...scope.querySelectorAll("input[type=radio],input[type=checkbox],option")].map((x) => x.value + " " + (x.labels?.[0]?.textContent || x.textContent || "")).join(" ");
    const pay = PAY_WORDS.test(text) || PAY_WORDS.test(document.body.innerText.slice(0, 20000));
    return pay || contactFields(scope) >= 2 || cardFields();
  }
  const isFinalButton = (el) => {
    const txt = labelOf(el) + " " + (el.value || "") + " " + (el.getAttribute("title") || "");
    if (FINAL.test(txt)) return true;
    // plain navigation links ("לקופה", "לסל") just move to the next page; they never send an order
    const href = el.tagName === "A" ? el.getAttribute("href") || "" : "";
    if (href && !/^(#|javascript:)/i.test(href)) return false;
    if (/^(מעבר|המשך|עבור|לך)? ?(ל)?(קופה|סל|עגלה)$/.test(norm(labelOf(el)))) return false;
    const form = el.closest("form");
    const submit = el.type === "submit" || (el.tagName === "BUTTON" && form && !el.getAttribute("type"));
    if (!checkoutScope(el)) return false;
    return CONFIRM.test(" " + txt) || (submit && form && (contactFields(form) >= 1 || PAY_WORDS.test(form.innerText || "")));
  };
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
  // What Fogi learned from corrections on this site (kept in this browser; in production: per restaurant on the server).
  const LKEY = "sayorder:lessons:" + location.hostname;
  let lessons = (() => { try { return JSON.parse(localStorage.getItem(LKEY) || "[]"); } catch (e) { return []; } })();
  const saveLessons = () => { try { localStorage.setItem(LKEY, JSON.stringify(lessons)); } catch (e) {} drawLessons(); };
  function drawLessons() {
    $("brn").textContent = lessons.length || "";
    $("ls").innerHTML = `<h4>🧠 מה פוגי למד באתר הזה (${lessons.length})</h4>${lessons.length ? `<ol>${lessons.map((l, i) => `<li><span></span><button data-del="${i}" title="למחוק">✕</button></li>`).join("")}</ol>` : `<p>עוד כלום. כשאתם מתקנים אותו ("לא, התכוונתי ל…", "תמיד תשאל לפני…") הוא שומר כאן לקח.</p>`}<div class="acts"><button id="lcopy">העתקה</button><button id="lclear">מחיקת הכל</button></div>`;
    [...$("ls").querySelectorAll("li span")].forEach((sp, i) => (sp.textContent = lessons[i]));
  }
  const TOOLS = [
    { name: "click", description: "לוחץ על רכיב בעמוד לפי המספר שלו.", input_schema: { type: "object", properties: { id: { type: "integer" } }, required: ["id"], additionalProperties: false } },
    { name: "type", description: "מקליד טקסט בשדה (שם, טלפון, כתובת, הערה, חיפוש).", input_schema: { type: "object", properties: { id: { type: "integer" }, text: { type: "string" } }, required: ["id", "text"], additionalProperties: false } },
    { name: "choose", description: "בוחר ערך ברשימה נפתחת (select).", input_schema: { type: "object", properties: { id: { type: "integer" }, option: { type: "string" } }, required: ["id", "option"], additionalProperties: false } },
    { name: "scroll", description: "גולל את העמוד למטה/למעלה, או אל רכיב.", input_schema: { type: "object", properties: { id: { type: "integer" }, direction: { type: "string", enum: ["down", "up"] } }, additionalProperties: false } },
    { name: "remember", description: "שומר לקח קבוע לאתר הזה, כשהלקוח מתקן אותך או מלמד אותך איך להתנהג. לנסח כחוק קצר וכללי שיעזור בפעם הבאה, למשל: 'כשאומרים \"לולה\" לבד – לשאול: לולה בורגר או לולה צ׳יפס'.", input_schema: { type: "object", properties: { lesson: { type: "string" } }, required: ["lesson"], additionalProperties: false } },
  ];
  async function act(name, inp, task) {
    if (name === "remember") {
      const l = norm(inp.lesson).slice(0, 200);
      if (l && !lessons.includes(l)) { lessons.push(l); lessons = lessons.slice(-40); saveLessons(); $("lrn").textContent = "🧠 למדתי: " + l; setTimeout(() => ($("lrn").textContent = ""), 5000); }
      return "נשמר.";
    }
    const el = inp.id != null ? find(inp.id) : null;
    if (inp.id != null && !el) return `אין רכיב ${inp.id}. מצב עדכני:\n${snapshot()}`;
    if (name === "click") {
      const target = el.closest("button,a,[role=button],input[type=submit],input[type=button]") || el;
      if (isFinalButton(target) || isFinalButton(el)) { await point(target); return "נחסם בקוד: זה כפתור האישור/השליחה/התשלום האחרון. אסור ללחוץ עליו בשום מקרה (גם אם התשלום במזומן). תגיד ללקוח במשפט אחד בעברית שהכל מוכן, ושאת הלחיצה האחרונה הוא עושה בעצמו."; }
      S.pending = task; save(S);
      await point(el, { click: true });
    } else if (name === "type") {
      if (/card|cc-|cvv|cvc|אשראי|כרטיס|תוקף/i.test([el.name, el.id, el.autocomplete, el.placeholder].join(" "))) return "נחסם: לא מקלידים פרטי אשראי.";
      const text = String(inp.text).replace(/[\r\n]+/g, " "); // never "press Enter" (that could submit an order form)
      await point(el); el.focus({ preventScroll: true }); setValue(el, ""); for (const ch of text) { setValue(el, el.value + ch); await wait(25); } el.blur();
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
- תמיד עברית בלבד, גם אם האתר או ההודעות הפנימיות באנגלית. לעולם לא לכתוב ללקוח באנגלית.
- קצר מאוד: עד 15 מילים, משפט אחד ואז שאלה קצרה אחת. בלי הסברים, בלי רשימות, בלי אימוג'י.
- לא לספר מה אתה עושה תוך כדי. לעשות, ובסוף להגיד את התוצאה.
לא להסיק לבד (חשוב מאוד):
- להוסיף לסל רק מה שהלקוח ביקש במפורש במילים שלו בהודעה הזו. לא לבחור בשבילו מנות, גדלים או תוספות שלא אמר.
- הצעה שלך (למשל "רוצה גם שתייה?") היא לא בקשה. מוסיפים אותה רק אם הלקוח ענה עליה בבירור ("כן, קולה").
- אם ההודעה של הלקוח נשמעת כמו חזרה על המשפט שלך, או שהיא קטועה ולא ברורה – לא לבצע שום דבר, ורק לשאול "סליחה, מה אמרת?".
- אם הלקוח אמר רק חלק משם (למשל "לולה" כשיש "לולה בורגר"), או שיש כמה התאמות אפשריות, או שזה לא חד-משמעי – לשאול שאלה קצרה לאישור ("לולה בורגר?") ולא לבצע עדיין.
- אם במנה יש בחירת חובה (גודל, מנת בשר, רוטב חובה וכו') – לשאול עליה, ולהציע את הנפוץ.
- בחירות שאינן חובה (ממרחים, סלטים, תוספות, הערות) – אם הלקוח לא ביקש, לא לבחור ולא לשאול: ללחוץ "המשך"/"הבא"/"הוספה לסל" ולהתקדם.
- אם לחצת ושום דבר לא השתנה פעמיים – לא לנסות שוב אותו דבר: לנסות כפתור אחר ("המשך", "הבא", "דלג", "הוספה לסל"), או לשאול את הלקוח שאלה קצרה.
- אחרי הוספה – לוודא במצב העדכני שזה באמת נוסף. אם לא עבד – לנסות דרך אחרת.
תיקונים ולמידה:
- אם הלקוח מתקן אותך ("לא", "לא התכוונתי", "טעית", "תוריד", "זה לא מה שאמרתי") – קודם לתקן באתר (להוריד מהסל את מה שנוסף בטעות, לבחור נכון), להגיד "סליחה, תיקנתי", ואז לקרוא ל-remember עם לקח כללי וקצר כדי שזה לא יחזור.
- גם כשהלקוח מלמד אותך במפורש ("תזכור ש…", "תמיד…", "אף פעם אל…") – לקרוא ל-remember.
- הלקוח יכול להתערב באמצע הפעולה. אם מופיע "[הלקוח אמר תוך כדי]" – זה הכי חשוב: להתאים את מה שאתה עושה מיד.
סיום:
- כשהלקוח מסיים: לסל ולקופה, למלא שם/טלפון/כתובת שהוא אומר, להתקדם עד עמוד התשלום, ולעצור רק בכפתור האחרון. דמו: לא שולחים, לא משלמים, לא מקלידים אשראי, לא לוחצים "אישור" בקופה (גם כשהתשלום במזומן).
- כששואלים "על שם מי?" – לבקש שם פרטי ושם משפחה ביחד. אם בטופס יש שדה שם משפחה, הוא חובה – לא להמשיך בלעדיו.
- אם יש "(המשך אחרי מעבר עמוד)" – להמשיך את המשימה מהנקודה שבה עצרת.
${lessons.length ? `לקחים שלמדת באתר הזה מתיקונים קודמים (חובה לכבד):\n${lessons.map((l) => "- " + l).join("\n")}\n` : ""}מה נסרק בעמוד הראשון (מנות ומחירים):
${(S.menu || []).slice(0, 80).join("\n") || "לא נמצאו מחירים – תסתכל ברכיבים ותגלול לפי הצורך."}`;
  const isHebrew = (t) => { const he = (t.match(/[\u0590-\u05FF]/g) || []).length, la = (t.match(/[A-Za-z]/g) || []).length; return he > 0 && he >= la; };
  const shorten = (t) => { const parts = norm(t).split(/(?<=[.!?])\s+/); let out = ""; for (const p of parts) { if ((out + " " + p).length > 170 && out) break; out = norm(out + " " + p); if (out.split(/[.!?]/).filter(Boolean).length >= 2) break; } return out; };
  // While Fogi works, the customer can still talk: "stop" halts him, anything else is fed in as a correction.
  const STOP = /^(עצור|תעצור|תעצרי|רגע|חכה|תחכה|די|מספיק|תפסיק|לא לא|stop)(?=[\s,.!]|$)/i;
  let interjections = [], halted = false, ctl = null;
  const halt = () => { halted = true; ui.st.textContent = "עוצר…"; try { ctl?.abort(); } catch (e) {} };
  async function think(text) {
    setMood("thinking");
    halted = false; interjections = [];
    const messages = [...S.history.slice(-8), { role: "user", content: `[מצב העמוד]\n${snapshot()}\n\n[הלקוח אמר]: ${text}` }];
    const sys = system(); // fixed for the whole turn (a lesson learned now applies from the next turn)
    let reply = "", lastSnap = "", same = 0, hebrewAsk = false;
    const t0 = Date.now(), BUDGET = 40000; // a turn never runs away: after ~40s Fogi stops and asks
    if (!norm(ui.b.textContent)) ui.b.textContent = "רגע, אני על זה…";
    for (let i = 0; i < 12; i++) {
      if (halted) { reply = "עצרתי. מה לתקן?"; break; }
      if (Date.now() - t0 > BUDGET) { reply = "זה לוקח לי יותר מדי. תגיד לי מה לבחור כאן, או שאדלג?"; break; }
      let r;
      try {
        ctl = new AbortController();
        const ac = ctl; setTimeout(() => { if (!halted) try { ac.abort(); } catch (e) {} }, 30000);
        const res = await fetch(`${API}/brain`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ system: sys, tools: TOOLS, messages }), signal: ctl.signal });
        if (!res.ok) { try { console.warn("SayOrder", res.status, await res.text()); } catch (e) {} reply = res.status === 429 ? "רגע, עומס. אפשר שוב?" : "תקלה רגעית. אפשר להגיד שוב?"; break; }
        r = await res.json();
      } catch (e) { reply = halted ? "עצרתי. מה לתקן?" : "אין חיבור כרגע. נסו שוב."; break; }
      if (halted) { reply = "עצרתי. מה לתקן?"; break; }
      messages.push({ role: "assistant", content: r.content });
      const uses = r.content.filter((c) => c.type === "tool_use");
      const said = r.content.filter((c) => c.type === "text").map((c) => c.text).join(" ").trim();
      if (r.stop_reason !== "tool_use" || !uses.length) {
        // only customer-facing Hebrew ever reaches the bubble / the voice
        if (said && !isHebrew(said)) {
          if (!hebrewAsk) { hebrewAsk = true; messages.push({ role: "user", content: "[מערכת]: התשובה ללקוח חייבת להיות בעברית בלבד, משפט קצר אחד. כתוב אותה שוב בעברית." }); continue; }
          reply = "סליחה, משהו השתבש. מה לעשות עכשיו?"; break;
        }
        reply = said;
        // the customer spoke while we were finishing: answer that too
        if (interjections.length && !halted) { messages.push({ role: "user", content: `[הלקוח אמר תוך כדי]: ${interjections.splice(0).join(" · ")}` }); continue; }
        break;
      }
      ui.st.textContent = "פוגי עובד על זה… (אפשר להגיד \"עצור\")";
      const results = [];
      for (const u of uses) { let out; if (halted) out = "בוטל: הלקוח ביקש לעצור."; else { try { out = await act(u.name, u.input || {}, text); } catch (e) { out = "שגיאה: " + e.message; } } results.push({ type: "tool_result", tool_use_id: u.id, content: out }); }
      const content = [...results];
      // no progress (the page didn't change) → tell the model to move on instead of looping
      const snap = snapshot(); if (snap === lastSnap) same++; else same = 0; lastSnap = snap;
      if (same >= 2) content.push({ type: "text", text: "[מערכת]: שום דבר בעמוד לא השתנה כבר כמה פעולות. אל תחזור על אותה פעולה. אם זו בחירה שאינה חובה – לחץ המשך/הבא/הוספה לסל. אחרת עצור ושאל את הלקוח שאלה קצרה בעברית." });
      if (interjections.length) content.push({ type: "text", text: `[הלקוח אמר תוך כדי]: ${interjections.splice(0).join(" · ")}` });
      messages.push({ role: "user", content });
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
  // iPhone can't listen while it speaks, so there you interrupt with a tap on the orb.
  const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  let typing = false; // the keyboard field has focus: the mic waits
  let rec = null, busy = false, talkId = 0, amp = 0, bump = 0, voice = null, voicesReady = false, speaking = "", flush = null;
  const pickVoice = () => { const all = synth?.getVoices() || []; if (all.length) voicesReady = true; const he = all.filter((v) => /^he|^iw/i.test(v.lang)); voice = he.find((v) => /asaf|avri|david|male/i.test(v.name)) || he[0] || null; };
  synth?.addEventListener?.("voiceschanged", pickVoice); pickVoice();
  function setMood(m) { ui.wrap.classList.remove("thinking", "talking", "listening"); if (m) ui.wrap.classList.add(m); ui.st.textContent = m === "listening" ? "● מקשיב… דברו בחופשיות" : m === "thinking" ? "פוגי עובד על זה… (אפשר להגיד \"עצור\")" : m === "talking" ? (IOS ? "לחצו על העיגול כדי לעצור אותו" : "אפשר להיכנס לו לדברים") : SR ? "לחצו על העיגול כדי לדבר" : "אפשר להקליד ⌨️"; }
  const words = (t) => norm(t).replace(/['"׳״`]/g, "").replace(/[^֐-׿a-z0-9 ]/gi, " ").split(" ").filter((w) => w.length > 1);
  // Is what the mic heard just Fogi's own voice from the speaker?
  // Echo guard: what the mic hears while Fogi talks – and for ~2s after (recognition lags) –
  // may be his own voice from the speaker. Those words are never taken as your order.
  let lastSaid = "", lastEnd = 0;
  const echoWindow = () => !!speaking || Date.now() - lastEnd < 1500;
  // compare words loosely: without vowel letters (י ו א), and with or without a one-letter prefix (ו ה ש ב ל מ כ)
  const vk = (w) => w.replace(/[יואה](?=.)/g, "").replace(/ה$/, "") || w;
  const forms = (w) => { const f = [vk(w)]; if (/^[והשבלמכ]\S{3}/.test(w)) f.push(vk(w.slice(1))); return f; };
  const near = (a, b) => { if (a === b) return true; if (Math.min(a.length, b.length) < 3 || Math.abs(a.length - b.length) > 1) return false; let i = 0, j = 0, d = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; } else { if (++d > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } } } return d + (a.length - i) + (b.length - j) <= 1; };
  const fogiWords = () => new Set(words(speaking + " " + lastSaid));
  const isFogiWord = (w, sp) => { const a = forms(w); for (const f of sp) { if (f === w) return true; for (const x of a) for (const y of forms(f)) if (near(x, y)) return true; } return false; };
  const stripFogi = (t, said) => { const sp = new Set(words(said)); return words(t).filter((w) => !isFogiWord(w, sp)).join(" "); };
  // Echo = a run of 3+ of Fogi's words in his order, or most of his sentence. Picking an option
  // he offered ("לולה בורגר" after "לולה בורגר או לולה צ'יפס?") is you, not an echo.
  const longestRun = (h, f) => { let best = 0; for (let i = 0; i < h.length; i++) for (let j = 0; j < f.length; j++) { let k = 0; while (h[i + k] && f[j + k] && isFogiWord(h[i + k], [f[j + k]])) k++; best = Math.max(best, k); } return best; };
  const isEcho = (heard) => {
    if (!echoWindow()) return false;
    const h = words(heard); if (!h.length) return true;
    return [speaking, lastSaid].filter(Boolean).some((t) => { const f = words(t); const fk = new Set(f); const cover = new Set(h.filter((w) => isFogiWord(w, fk))).size / Math.max(1, new Set(f).size); return longestRun(h, f) >= 3 || (cover >= 0.6 && h.length >= 3); });
  };
  // keep only the words that are not Fogi's (when you talk over him)
  const ownWords = (heard) => { if (!echoWindow()) return heard; const sp = fogiWords(); return words(heard).filter((w) => !isFogiWord(w, sp)).join(" "); };
  function interrupt(keepEar) { talkId++; const was = speaking; if (speaking) { lastSaid = speaking; lastEnd = Date.now(); } speaking = ""; try { synth?.cancel(); } catch (e) {} setMood("listening"); if (was && !keepEar) freshEar(); }
  // A new, empty ear: the recognition session that was open while Fogi talked heard his voice,
  // and Chrome keeps finalizing that audio for a while after he stops. Throw the whole session
  // away (nothing it heard is ever used as your words) and start a clean one.
  function freshEar() { if (IOS) return; stopListening(); setTimeout(() => { if (S.open && !speaking) listen(); }, 300); }
  async function say(text) {
    if (!S.open) return; // closed with ✕ while working: stay quiet
    ui.b.textContent = text;
    const id = ++talkId;
    const done = () => { if (id !== talkId) return; if (speaking) { lastSaid = speaking; lastEnd = Date.now(); } speaking = ""; if (!busy) setMood(rec ? "listening" : null); if (S.open && !busy) freshEar(); };
    if (!synth) return done();
    if (!voicesReady) { for (let i = 0; i < 10 && !voicesReady; i++) { await wait(100); pickVoice(); } }
    if (!voice) return done(); // only a Hebrew voice may read Hebrew; otherwise text only
    if (IOS) stopListening();
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text.replace(/₪\s?(\d+)/g, "$1 שקלים").replace(/(\d+)\s?₪/g, "$1 שקלים"));
      u.lang = voice.lang; u.voice = voice; u.rate = 1.12; u.pitch = /asaf|avri|david|male/i.test(voice.name) ? 1 : 0.88;
      let started = false;
      u.onstart = () => { started = true; speaking = text; if (id === talkId) setMood("talking"); if (!IOS) { stopListening(); listen(); } }; // while he talks the ear only listens for you cutting in
      u.onboundary = () => { bump = 0.6; };
      u.onend = done; u.onerror = done;
      synth.speak(u);
      setTimeout(() => { if (!started) done(); }, 1500);
    } catch (e) { done(); }
  }
  function stopListening() { const r = rec; rec = null; flush = null; try { r?.abort(); } catch (e) {} }
  // Always-on listening (also while Fogi talks or works): pauses don't end your turn;
  // ~2.6s of silence after the last word does. Your voice cuts Fogi off; his own echo doesn't.
  function listen() {
    if (!SR || !S.open || rec || typing) return;
    let said = "", live = "", quiet = null, me = null, mixedTo = -1, mixedWith = "";
    const deliver = () => {
      clearTimeout(quiet);
      const t = norm(said + " " + live);
      said = ""; live = "";
      if (!t) return;
      ui.me.textContent = t;
      if (busy) { if (STOP.test(t)) halt(); else interjections.push(t); setTimeout(() => (ui.me.textContent = ""), 1500); return; }
      stopListening();
      answer(t);
    };
    flush = deliver;
    const start = () => {
      const r = (me = rec = new SR());
      r.lang = "he-IL"; r.continuous = true; r.interimResults = true;
      let base = 0; // results before this index were already used
      r.onresult = (e) => {
        if (rec !== r) return; // an old session (it may have heard Fogi): ignore it
        let fin = "", inter = "";
        if (e.resultIndex < base) base = e.resultIndex; // a fresh result list (some browsers restart the count)
        if (speaking) { mixedTo = e.results.length - 1; mixedWith = speaking; }
        for (let i = base; i < e.results.length; i++) { const x = e.results[i]; const t = i <= mixedTo ? stripFogi(x[0].transcript, mixedWith) : x[0].transcript; if (x.isFinal) fin += t + " "; else inter += t + " "; }
        const heard = norm(fin + inter);
        // While Fogi talks nothing heard is ever kept as your words (it's mixed with his voice).
        // It only decides whether you cut in: "עצור" or at least 2 new words that aren't his.
        if (speaking) {
          const mine = words(heard); // already without his words
          if (STOP.test(heard) || (mine.length >= 2 && mine.join("").length >= 6)) {
            // you cut in: he stops, and the same ear keeps listening to the rest of your sentence
            interrupt(true);
            live = heard.replace(/^((עצור|תעצור|רגע|חכה|תחכה|די|מספיק|תפסיק)\s*)+/, "").trim();
            ui.me.textContent = live || "כן? אני מקשיב…";
            clearTimeout(quiet); quiet = setTimeout(deliver, 2600);
          }
          return;
        }
        if (isEcho(heard)) { live = ""; clearTimeout(quiet); ui.me.textContent = norm(said); if (e.results[e.results.length - 1].isFinal) base = e.results.length; return; } // a late echo of Fogi
        // right after he stops: a fragment made only of his words waits until it's final (an echo grows into his sentence)
        if (echoWindow() && !e.results[e.results.length - 1].isFinal && words(heard).length && !words(ownWords(heard)).length) return;
        live = heard; bump = 0.7;
        ui.me.textContent = norm(said + " " + live);
        if (!busy) setMood("listening");
        clearTimeout(quiet); quiet = setTimeout(deliver, 2600);
      };
      r.onerror = (e) => { if (e.error === "not-allowed" || e.error === "service-not-allowed") { rec = null; setMood(null); ui.st.textContent = "צריך לאשר מיקרופון (סמל המנעול ליד הכתובת), או להקליד ⌨️"; } };
      r.onend = () => { if (rec !== r) return; if (live) { said = norm(said + " " + live); live = ""; } mixedTo = -1; setTimeout(() => { if (rec === r && S.open) { try { start(); } catch (e) { rec = null; } } }, 100); };
      r.start();
    };
    try { start(); if (!speaking && !busy) setMood("listening"); } catch (e) { rec = null; }
  }
  async function answer(text) {
    ui.me.textContent = text;
    busy = true;
    if (!IOS) listen(); // keep listening while working, so you can say "עצור" or correct him
    const reply = await think(text);
    busy = false;
    setTimeout(() => { if (!norm(ui.me.textContent) || ui.me.textContent === text) ui.me.textContent = ""; }, 1200);
    say(reply || "בוצע. עוד משהו?");
  }
  (function loop() { const t = performance.now() / 1000; const talking = ui.wrap.classList.contains("talking"), listening = ui.wrap.classList.contains("listening"); const target = talking ? Math.max(0.25 + 0.3 * Math.abs(Math.sin(t * 6.7) * Math.sin(t * 2.3 + 1)), bump) : listening ? Math.max(0.1, bump) : 0.03 + 0.02 * Math.sin(t * 1.5); bump *= 0.9; amp += (target - amp) * 0.3; ui.orb.style.setProperty("--amp", amp.toFixed(3)); requestAnimationFrame(loop); })();

  // ---------------- start / continue ----------------
  // The orb: while Fogi talks → stop him and listen. While you talk → "I'm done, go". While he works → stop him.
  ui.orb.addEventListener("click", () => {
    if (!S.open) return openAgent(true);
    if (speaking || ui.wrap.classList.contains("talking")) { interrupt(); listen(); return; }
    if (busy) { halt(); return; }
    if (rec) { if (norm(ui.me.textContent)) flush?.(); return; }
    listen();
  });
  $("x").addEventListener("click", () => { halt(); setClosed(true); S = { open: false, history: [], pending: null, menu: [] }; save(S); stopListening(); interrupt(); ui.f.classList.remove("on"); ui.wrap.classList.add("closed"); ui.b.textContent = ""; ui.me.textContent = ""; cursor.classList.remove("on"); setMood(null); ui.st.textContent = ""; });
  $("kb").addEventListener("click", () => { ui.f.classList.toggle("on"); if (ui.f.classList.contains("on")) ui.in.focus(); });
  $("br").addEventListener("click", () => { drawLessons(); $("ls").classList.toggle("on"); });
  $("ls").addEventListener("click", (e) => {
    const del = e.target.closest("[data-del]");
    if (del) { lessons.splice(Number(del.dataset.del), 1); saveLessons(); }
    if (e.target.id === "lclear" && confirm("למחוק את כל מה שפוגי למד באתר הזה?")) { lessons = []; saveLessons(); }
    if (e.target.id === "lcopy") navigator.clipboard?.writeText(lessons.map((l, i) => `${i + 1}. ${l}`).join("\n")).then(() => { e.target.textContent = "הועתק ✓"; });
  });
  // Typing: the mic pauses while the field has focus (so speech doesn't mix into it), and the host page
  // never sees our keys (some sites hijack Space / Enter for their own shortcuts).
  ui.in.addEventListener("focus", () => { typing = true; stopListening(); ui.me.textContent = ""; });
  ui.in.addEventListener("blur", () => { typing = false; setTimeout(() => { if (!typing && S.open && !speaking && !rec && !IOS) listen(); }, 400); });
  for (const t of ["keydown", "keyup", "keypress"]) ui.in.addEventListener(t, (e) => {
    e.stopPropagation();
    if (t !== "keydown") return;
    if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); ui.f.requestSubmit ? ui.f.requestSubmit() : ui.f.dispatchEvent(new Event("submit", { cancelable: true })); }
    else if (e.key === " " && e.defaultPrevented) { const a = ui.in.selectionStart, b = ui.in.selectionEnd; ui.in.setRangeText(" ", a, b, "end"); }
  });
  ui.f.addEventListener("submit", (e) => { e.preventDefault(); const t = norm(ui.in.value); ui.in.value = ""; if (!t) return; if (busy) { if (STOP.test(t)) halt(); else interjections.push(t); return; } interrupt(); stopListening(); answer(t); });
  function mount() { if (!host.isConnected) { document.body.appendChild(host); document.head.appendChild(pageStyle); } drawLessons(); }
  // Sites that re-render the page (React/Vue) may throw Fogi out of the DOM: put him back.
  setInterval(() => { if (!host.isConnected && document.body) { document.body.appendChild(host); if (!pageStyle.isConnected) document.head.appendChild(pageStyle); } }, 1000);
  function openAgent(fresh) {
    setClosed(false);
    mount();
    ui.wrap.classList.remove("closed");
    if (fresh || !S.open) { S = { open: true, history: [], pending: null, menu: menuScan() }; save(S); say("היי, אני פוגי. מה בא לך להזמין?"); return; }
    if (S.pending) { const task = S.pending; S.pending = null; save(S); ui.b.textContent = "ממשיך…"; setTimeout(async () => { busy = true; if (!IOS) listen(); const reply = await think(`(המשך אחרי מעבר עמוד) ${task}`); busy = false; say(reply || "עוד משהו?"); }, 900); }
    else say("ממשיכים. מה עוד?");
  }
  window.__sayorder = { open: () => openAgent(false), scan: menuScan, snapshot, lessons: () => lessons };
  mount();
  if (S.open) openAgent(false);
  else if (window.SAYORDER_AUTOSTART !== false && !window.SAYORDER_USERSCRIPT && typeof GM_info === "undefined" && !isClosed()) openAgent(true);
  else setMood(null);
})();
