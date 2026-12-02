// The agent's hands on the page.
// 1. A visible cursor that moves to real elements of the restaurant's own site
//    and taps them, so the customer sees Fogi doing the order for them.
// 2. A generic scanner that reads ANY ordering page the way a person would –
//    by visible text, prices and buttons – plus the platform it runs on, so the
//    same script adapts to a new site without special markup.
const $ = (s, el = document) => el.querySelector(s);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s || "").replace(/[֑-ׇ]/g, "").replace(/["'״׳`]/g, "").replace(/\s+/g, " ").trim();

let cur = null;
function cursor() {
  if (cur?.isConnected) return cur;
  cur = document.createElement("div");
  cur.id = "ag-cursor";
  cur.innerHTML = `<svg viewBox="0 0 32 32" width="34" height="34" aria-hidden="true"><path d="M7 3l18 11-8 2 5 9-4 2-5-9-6 6z" fill="#fff" stroke="#1b0f0a" stroke-width="2" stroke-linejoin="round"/></svg><i class="ag-ring"></i>`;
  cur.style.transform = `translate(${innerWidth / 2}px, ${innerHeight * 0.4}px)`;
  document.body.appendChild(cur);
  return cur;
}
export function hideCursor() { cur?.classList.remove("on"); }

let glowing = [];
export function glow(els) {
  clearGlow();
  glowing = [...els].filter(Boolean);
  glowing.forEach((e) => e.classList.add("ag-glow"));
}
export function clearGlow() { glowing.forEach((e) => e.classList.remove("ag-glow")); glowing = []; }

// Scroll an element into the visible part of the screen (above the agent sheet).
export async function reveal(el, { block = "center" } = {}) {
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block, inline: "nearest" });
  await wait(380);
}
// Move the cursor to an element; optionally tap (animation) and/or really click it.
let queue = Promise.resolve();
export function point(el, { tap = true, click = false, scroll = true } = {}) {
  queue = queue.then(async () => {
    if (!el || !el.isConnected) return;
    if (scroll) await reveal(el);
    const c = cursor();
    c.classList.add("on");
    const r = el.getBoundingClientRect();
    c.style.transform = `translate(${r.left + r.width / 2 - 6}px, ${r.top + r.height / 2 - 4}px)`;
    await wait(460);
    if (tap) { c.classList.remove("tap"); void c.offsetWidth; c.classList.add("tap"); el.classList.add("ag-press"); setTimeout(() => el.classList.remove("ag-press"), 380); await wait(200); }
    if (click) el.click();
    await wait(120);
  }).catch(() => {});
  return queue;
}
export const idle = () => queue;

// ---------- reading a page like a person ----------
// Find the smallest element whose visible text matches.
export function byText(text, { root = document, sel = "button, a, [role=button], label, legend, h1, h2, h3, h4, b, strong" } = {}) {
  const t = norm(text);
  let best = null;
  for (const el of root.querySelectorAll(sel)) {
    const s = norm(el.textContent);
    if (!s || !s.includes(t)) continue;
    if (!best || s.length < norm(best.textContent).length) best = el;
  }
  return best;
}
const PRICE = /(₪\s?\d+(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s?(?:₪|ש"ח|שח|ils|nis))/i;
// A product card: an element with a name, a price and a button, not much more.
export function cardFor(name, root = document) {
  const head = byText(name, { root, sel: "h2, h3, h4, b, strong, [class*=title], [class*=name]" });
  let el = head;
  for (let i = 0; el && i < 6; i++, el = el.parentElement) if (PRICE.test(el.textContent) && el.querySelector("button, a")) return el;
  return head;
}
export function addButton(card) {
  if (!card) return null;
  const btns = [...card.querySelectorAll("button, a, [role=button]")];
  return btns.find((b) => /^\+$|הוספ|הוסף|לסל|לעגלה|add/i.test(norm(b.textContent) + " " + (b.getAttribute("aria-label") || ""))) || btns[btns.length - 1] || null;
}
// Everything the agent needs to work a site it has never seen.
export function scan(root = document) {
  const platform = window.Shopify ? "shopify" : document.body.classList.contains("woocommerce") || $("link[href*='woocommerce']") ? "woocommerce" : $("meta[name=generator][content*=Wix]") ? "wix" : $("meta[name=generator][content*=WordPress]") ? "wordpress" : "custom";
  const items = [];
  const seen = new Set();
  // 1) structured data (schema.org Menu / Product) when the site has it
  for (const s of root.querySelectorAll("script[type='application/ld+json']")) {
    try {
      const walk = (o) => { if (!o || typeof o !== "object") return; if (Array.isArray(o)) return o.forEach(walk); if (/MenuItem|Product/.test(o["@type"]) && o.name) items.push({ name: o.name, price: Number(o.offers?.price) || null, source: "schema.org" }); Object.values(o).forEach(walk); };
      walk(JSON.parse(s.textContent));
    } catch (e) {}
  }
  // 2) the visible page: cards with a name, a price and a button
  for (const btn of root.querySelectorAll("button, a, [role=button]")) {
    let el = btn;
    for (let i = 0; el && i < 5; i++, el = el.parentElement) {
      const txt = el.innerText || el.textContent || "";
      const m = txt.match(PRICE);
      if (!m || txt.length > 400) continue;
      const nameEl = el.querySelector("h2, h3, h4, b, strong, [class*=title], [class*=name]");
      const name = (nameEl?.textContent || "").trim();
      if (!name || seen.has(norm(name)) || /סה"כ|total|משלוח/.test(name)) break;
      seen.add(norm(name));
      items.push({ name, price: Number(m[0].replace(/[^\d.]/g, "")) || null, source: "page", el, add: addButton(el) });
      break;
    }
  }
  const cart = [...root.querySelectorAll("button, a")].find((b) => /עגלה|סל|ההזמנה שלי|cart|basket|🛒/i.test(norm(b.textContent) + " " + (b.getAttribute("aria-label") || "")));
  const field = (re) => [...root.querySelectorAll("input, textarea")].find((i) => re.test([i.name, i.id, i.autocomplete, i.placeholder, i.labels?.[0]?.textContent].join(" ")));
  return {
    platform, items, cart,
    checkout: byText("לתשלום", { root, sel: "a, button" }) || byText("checkout", { root, sel: "a, button" }),
    fields: { name: field(/name|שם/i), phone: field(/tel|phone|טלפון|נייד/i), address: field(/address|street|כתובת/i), note: field(/note|הערה/i) },
    // how the order reaches the restaurant's own cart on this platform
    cartApi: { shopify: "ה-API של העגלה של Shopify (cart/add.js)", woocommerce: "ה-API של העגלה של WooCommerce (Store API)", wix: "ה-API של Wix להזמנות", wordpress: "WooCommerce אם מותקן, אחרת הכפתורים של הדף", custom: "הכפתורים והטפסים של האתר עצמו (לוחץ כמו אדם)" }[platform],
  };
}
// Type into a field like a person (so it's visible), firing the events sites listen to.
export async function typeInto(input, text) {
  if (!input) return;
  await point(input, { tap: true });
  input.focus({ preventScroll: true });
  input.value = "";
  for (const ch of String(text)) { input.value += ch; input.dispatchEvent(new Event("input", { bubbles: true })); await wait(45); }
  input.dispatchEvent(new Event("change", { bubbles: true }));
  input.blur();
}
