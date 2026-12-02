// Food illustrations drawn from the actual order: every topping, sauce and
// protein the customer picks becomes a visible layer, so the dish literally
// assembles on screen. Positions are seeded by the line id, so a dish keeps
// its look while it is edited. In production the restaurant's own photos are
// used for menu cards; these drawings show the customer's own build.
import * as P from "./photos.js";
import { OPTIONS, itemById, optionById } from "./menu.js";

function rng(seedStr) {
  let h = 2166136261;
  for (const c of seedStr) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507), h = Math.imul(h ^ (h >>> 13), 3266489909), (h ^= h >>> 16) >>> 0) / 4294967296);
}
const col = (g, id) => optionById(g, id)?.color || "#ccc";
const L = (name, i, body) => `<g class="ly" data-ly="${name}" style="--i:${i}">${body}</g>`;

function scatter(r, n, cx, cy, rad, draw) {
  let s = "";
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad;
    s += draw(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r() * 360, i);
  }
  return s;
}
const chunk = (color) => (x, y, rot) => `<rect x="${x - 7}" y="${y - 5}" width="14" height="10" rx="3" fill="${color}" transform="rotate(${rot} ${x} ${y})" stroke="rgba(0,0,0,.18)" stroke-width="1"/>`;
const TOP_DRAW = {
  lettuce: (c) => (x, y, r) => `<path d="M${x - 8} ${y} q4 -8 8 0 q4 -8 8 0 q-8 7 -16 0z" fill="${c}" transform="rotate(${r} ${x} ${y})"/>`,
  tomato: (c) => (x, y) => `<rect x="${x - 4}" y="${y - 4}" width="8" height="8" rx="2" fill="${c}"/>`,
  onion: (c) => (x, y, r) => `<path d="M${x - 7} ${y} a7 7 0 0 1 14 0" fill="none" stroke="${c}" stroke-width="2.5" transform="rotate(${r} ${x} ${y})"/>`,
  corn: (c) => (x, y) => `<circle cx="${x}" cy="${y}" r="3.2" fill="${c}"/>`,
  peppers: (c) => (x, y, r) => `<rect x="${x - 9}" y="${y - 2}" width="18" height="4" rx="2" fill="${c}" transform="rotate(${r} ${x} ${y})"/>`,
  cabbage: (c) => (x, y, r) => `<path d="M${x - 8} ${y} q8 -5 16 0" fill="none" stroke="${c}" stroke-width="2.2" transform="rotate(${r} ${x} ${y})"/>`,
  cilantro: (c) => (x, y, r) => `<g transform="rotate(${r} ${x} ${y})"><circle cx="${x - 3}" cy="${y}" r="2.6" fill="${c}"/><circle cx="${x + 2}" cy="${y - 2}" r="2.6" fill="${c}"/><circle cx="${x + 2}" cy="${y + 3}" r="2.2" fill="${c}"/></g>`,
  jalapeno: (c) => (x, y) => `<circle cx="${x}" cy="${y}" r="5" fill="${c}"/><circle cx="${x}" cy="${y}" r="2.2" fill="#d9f0b8"/>`,
};
const TOP_COUNT = { lettuce: 9, tomato: 9, onion: 7, corn: 16, peppers: 7, cabbage: 8, cilantro: 8, jalapeno: 5 };

// The open top-view filling used by wrap / bowl / kids.
function fillings(line, cx, cy, rad, seed) {
  const r = rng(seed);
  const o = line.opts || {};
  let i = 0, s = "";
  for (const id of o.rice || []) s += L("rice", i++, scatter(r, 70, cx, cy, rad, (x, y, rot) => `<ellipse cx="${x}" cy="${y}" rx="2.6" ry="1.3" fill="${col("rice", id)}" transform="rotate(${rot} ${x} ${y})"/>`));
  for (const id of o.beans || []) s += L("beans", i++, scatter(r, 26, cx, cy, rad * 0.9, (x, y, rot) => `<ellipse cx="${x}" cy="${y}" rx="3.6" ry="2.4" fill="${col("beans", id)}" transform="rotate(${rot} ${x} ${y})"/>`));
  for (const id of o.protein || []) s += L("protein", i++, scatter(r, 13, cx, cy, rad * 0.8, chunk(col("protein", id))));
  for (const id of o.toppings || []) s += L("top-" + id, i++, scatter(r, TOP_COUNT[id] || 6, cx, cy, rad * 0.95, TOP_DRAW[id](col("toppings", id))));
  for (const id of o.premium || []) {
    const c = col("premium", id);
    const x = cx + (r() - 0.5) * rad, y = cy + (r() - 0.5) * rad;
    const body = id === "cheddar" ? scatter(r, 22, cx, cy, rad * 0.85, (x2, y2, rot) => `<rect x="${x2 - 6}" y="${y2 - 1}" width="12" height="2.4" rx="1.2" fill="${c}" transform="rotate(${rot} ${x2} ${y2})"/>`)
      : id === "egg" ? `<circle cx="${x}" cy="${y}" r="17" fill="#fffdf6"/><circle cx="${x + 2}" cy="${y - 1}" r="7.5" fill="${c}"/>`
      : id === "sour" ? `<path d="M${x - 12} ${y} q6 -12 12 0 q6 12 12 0" fill="none" stroke="${c}" stroke-width="7" stroke-linecap="round"/>`
      : `<circle cx="${x}" cy="${y}" r="15" fill="${c}"/><circle cx="${x - 4}" cy="${y - 4}" r="4" fill="#9bd06a" opacity=".7"/>`;
    s += L("prem-" + id, i++, body);
  }
  (o.sauces || []).forEach((id, k) => {
    const c = col("sauces", id);
    const y0 = cy - rad * 0.6 + k * 14;
    let d = `M${cx - rad * 0.85} ${y0}`;
    for (let x = cx - rad * 0.85; x < cx + rad * 0.85; x += 14) d += ` q7 ${k % 2 ? -10 : 10} 14 0`;
    s += L("sauce-" + id, i++, `<path d="${d}" fill="none" stroke="${c}" stroke-width="3.5" stroke-linecap="round" opacity=".9" transform="rotate(${-20 + k * 25} ${cx} ${cy})"/>`);
  });
  if (o.spice?.[0] === "hot") s += L("hot", i++, `<text x="${cx + rad * 0.7}" y="${cy - rad * 0.7}" font-size="18">🌶️</text>`);
  return s;
}

function wrap(line, seed) {
  const xl = line.opts?.size?.[0] === "xl";
  const R = xl ? 108 : 96;
  const dough = optionById("dough", line.opts?.dough?.[0])?.color || "#f1d39a";
  return `<circle cx="120" cy="120" r="${R + 6}" fill="#d9a85c" opacity=".7"/><circle cx="120" cy="120" r="${R}" fill="${dough}"/>${spots(seed, R)}${fillings(line, 120, 120, R * 0.62, seed)}`;
}
function spots(seed, R) {
  const r = rng(seed + "s");
  return scatter(r, 18, 120, 120, R * 0.9, (x, y) => `<circle cx="${x}" cy="${y}" r="${2 + r() * 3}" fill="#d9a85c" opacity=".55"/>`);
}
function bowl(line, seed) {
  return `<circle cx="120" cy="120" r="108" fill="#2b2b33"/><circle cx="120" cy="120" r="98" fill="#3a3a44"/><circle cx="120" cy="120" r="90" fill="#efe4cf"/>${fillings(line, 120, 120, 66, seed)}`;
}
function tacos(line, seed) {
  const r = rng(seed);
  const p = (line.opts?.protein || ["ground"])[0];
  let s = "";
  for (let k = 0; k < 3; k++) {
    const x = 45 + k * 75;
    s += `<g><path d="M${x - 34} 150 a34 34 0 0 1 68 0z" fill="#f0c25a" stroke="#c9962c" stroke-width="3"/>`;
    s += L("protein", 0, `<path d="M${x - 28} 147 q28 -26 56 0z" fill="${col("protein", p)}"/>`);
    (line.opts?.toppings || []).forEach((id, j) => { s += L("top-" + id, j + 1, scatter(r, 4, x, 132, 16, TOP_DRAW[id](col("toppings", id)))); });
    (line.opts?.premium || []).forEach((id, j) => { s += L("prem-" + id, 9 + j, `<circle cx="${x + (j - 0.5) * 10}" cy="128" r="6" fill="${col("premium", id)}"/>`); });
    (line.opts?.sauces || []).forEach((id, j) => { s += L("sauce-" + id, 12 + j, `<path d="M${x - 20} ${124 + j * 5} q10 -6 20 0 t20 0" fill="none" stroke="${col("sauces", id)}" stroke-width="3" stroke-linecap="round"/>`); });
    s += `</g>`;
  }
  return `<ellipse cx="120" cy="160" rx="112" ry="16" fill="rgba(0,0,0,.25)"/>${s}`;
}
function quesadilla(line, seed) {
  const p = (line.opts?.protein || ["chicken"])[0];
  const r = rng(seed);
  let s = `<circle cx="120" cy="120" r="100" fill="#3b2b23" opacity=".25"/>`;
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + 0.3;
    const x = 120 + Math.cos(a) * 18, y = 120 + Math.sin(a) * 18;
    s += `<g transform="rotate(${(a * 180) / Math.PI} ${x} ${y})"><path d="M${x} ${y} l80 -32 a86 86 0 0 1 0 64z" fill="#e9b864" stroke="#c48b3a" stroke-width="2"/>`;
    s += L("protein", 0, `<path d="M${x + 70} ${y - 26} a80 80 0 0 1 0 52" fill="none" stroke="${col("protein", p)}" stroke-width="6"/>`);
    s += L("prem-cheddar", 1, `<path d="M${x + 76} ${y - 28} a84 84 0 0 1 0 56" fill="none" stroke="#f7c234" stroke-width="4" stroke-dasharray="6 4"/>`);
    s += scatter(r, 3, x + 40, y, 10, (xx, yy) => `<circle cx="${xx}" cy="${yy}" r="2.4" fill="#b57c33"/>`) + `</g>`;
  }
  return s;
}
function nachos(item, seed) {
  const r = rng(seed);
  const grande = item.id === "nachos-grande";
  let s = `<ellipse cx="120" cy="128" rx="104" ry="86" fill="#3a2a22" opacity=".35"/>`;
  s += L("chips", 0, scatter(r, grande ? 34 : 24, 120, 120, grande ? 82 : 70, (x, y, rot) => `<path d="M${x} ${y - 16} l15 26 h-30z" fill="${r() > 0.5 ? "#f4c04e" : "#e8ad3a"}" stroke="#c98d23" stroke-width="1.5" transform="rotate(${rot} ${x} ${y})"/>`));
  s += L("cheese", 1, `<path d="M40 110 q30 -30 60 0 t60 0 t40 -10" fill="none" stroke="#f7b500" stroke-width="7" stroke-linecap="round" opacity=".9"/>`);
  s += L("guac", 2, `<circle cx="120" cy="118" r="24" fill="#6fae3a"/><circle cx="114" cy="112" r="6" fill="#9bd06a" opacity=".7"/>`);
  if (grande) s += L("extras", 3, `<path d="M88 150 q10 -8 20 0" stroke="#fff6e8" stroke-width="8" fill="none" stroke-linecap="round"/>` + scatter(r, 6, 120, 120, 60, (x, y) => `<circle cx="${x}" cy="${y}" r="5" fill="#4e8f2c"/><circle cx="${x}" cy="${y}" r="2" fill="#d9f0b8"/>`));
  return s;
}
function fries(item, seed) {
  const r = rng(seed);
  const c = item.tint || "#f2c14e";
  let s = `<path d="M70 120 h100 l-14 100 h-72z" fill="#d62d20"/><path d="M70 120 h100 l-4 18 h-92z" fill="#b3241a"/>`;
  s += L("fries", 0, Array.from({ length: 14 }, (_, k) => `<rect x="${76 + k * 6.5}" y="${60 + r() * 30}" width="8" height="${80}" rx="2" fill="${c}" stroke="#c99428" stroke-width="1" transform="rotate(${(r() - 0.5) * 18} ${80 + k * 6.5} 120)"/>`).join(""));
  return s + `<path d="M70 120 h100 l-14 100 h-72z" fill="#d62d20" opacity=".95" transform="translate(0 0)" style="mix-blend-mode:normal"/><text x="120" y="182" text-anchor="middle" font-size="22" fill="#fff" font-weight="700">🔥</text>`;
}
function corn() {
  let s = `<g transform="rotate(-25 120 120)"><rect x="100" y="30" width="40" height="170" rx="20" fill="#f5c518"/>`;
  for (let y = 40; y < 190; y += 11) for (let x = 104; x < 138; x += 10) s += `<rect x="${x}" y="${y}" width="8" height="9" rx="3" fill="#f9d84a" stroke="#d6a40f" stroke-width=".8"/>`;
  s += L("toppings", 0, `<path d="M104 60 q16 30 0 60 q16 30 0 60" stroke="#fff4dd" stroke-width="6" fill="none"/><g fill="#d63a2b">${Array.from({ length: 12 }, (_, k) => `<circle cx="${108 + (k % 3) * 12}" cy="${50 + k * 12}" r="2"/>`).join("")}</g>`);
  return s + `</g>`;
}
function can(item) {
  const c = item.tint;
  return `<ellipse cx="120" cy="210" rx="46" ry="10" fill="rgba(0,0,0,.25)"/><rect x="78" y="40" width="84" height="168" rx="14" fill="${c}"/><rect x="78" y="40" width="84" height="16" rx="8" fill="#c8c8c8"/><rect x="78" y="192" width="84" height="14" rx="7" fill="#bdbdbd"/><path d="M90 110 q30 -20 60 0 q-30 30 -60 0" fill="#fff" opacity=".9"/><rect x="88" y="60" width="10" height="120" rx="5" fill="#fff" opacity=".18"/>`;
}
function bottle(item) {
  const c = item.tint;
  return `<ellipse cx="120" cy="214" rx="36" ry="8" fill="rgba(0,0,0,.25)"/><path d="M106 30 h28 v30 q20 16 20 44 v100 q0 10 -10 10 h-48 q-10 0 -10 -10 v-100 q0 -28 20 -44z" fill="${c}" opacity=".85"/><rect x="104" y="22" width="32" height="12" rx="3" fill="#ddd"/><rect x="92" y="120" width="56" height="44" rx="6" fill="#fff" opacity=".85"/>`;
}
function cup(item) {
  const c = item.tint;
  return `<ellipse cx="120" cy="214" rx="44" ry="8" fill="rgba(0,0,0,.25)"/><path d="M76 60 h88 l-12 150 h-64z" fill="#ffffff" opacity=".25" stroke="#fff" stroke-width="2"/><path d="M80 84 h80 l-10 122 h-60z" fill="${c}"/><rect x="112" y="20" width="8" height="90" rx="4" fill="#ff6fa1" transform="rotate(12 116 60)"/><circle cx="96" cy="100" r="6" fill="#fff" opacity=".6"/><circle cx="140" cy="130" r="4" fill="#fff" opacity=".5"/>${item.id === "lemonade" ? `<path d="M130 70 q10 -16 24 -6 q-10 14 -24 6z" fill="#3f9b4a"/>` : ""}`;
}
function churros() {
  let s = `<rect x="60" y="150" width="120" height="50" rx="10" fill="#4a2c1d"/>`;
  for (let k = 0; k < 5; k++) s += L("churro", k, `<rect x="${70 + k * 20}" y="${50 + (k % 2) * 14}" width="14" height="120" rx="7" fill="#d9963f" transform="rotate(${(k - 2) * 6} ${77 + k * 20} 160)"/><path d="M${72 + k * 20} ${70 + (k % 2) * 14} v90" stroke="#b9772a" stroke-width="2"/>`);
  return s + `<ellipse cx="120" cy="190" rx="44" ry="14" fill="#3b1f12"/>`;
}
function cake() {
  return `<ellipse cx="120" cy="200" rx="90" ry="16" fill="rgba(0,0,0,.25)"/><path d="M40 120 l80 -40 l80 40 v70 h-160z" fill="#f6e2b3"/><path d="M40 120 l80 -40 l80 40z" fill="#fffaf0"/><path d="M40 150 h160" stroke="#e5c27d" stroke-width="6"/><circle cx="120" cy="86" r="10" fill="#d6283b"/>`;
}

export function drawnSVG(line, { size = 240, idPrefix = "" } = {}) {
  const it = itemById(line.itemId || line.id);
  const seed = (line.lid || it.id) + idPrefix;
  if (!it.groups && it.defaults) line = { ...line, opts: it.defaults }; // fixed dishes (kids meal) draw their set build
  const body = it.art === "wrap" ? wrap(line.opts ? line : { opts: it.defaults || {} }, seed)
    : it.art === "bowl" ? bowl(line.opts ? line : { opts: it.defaults }, seed)
    : it.art === "tacos" ? tacos(line.opts ? line : { opts: it.defaults }, seed)
    : it.art === "quesadilla" ? quesadilla(line.opts ? line : { opts: it.defaults }, seed)
    : it.art === "nachos" ? nachos(it, seed)
    : it.art === "fries" ? fries(it, seed)
    : it.art === "corn" ? corn()
    : it.art === "can" ? can(it)
    : it.art === "bottle" ? bottle(it)
    : it.art === "cup" ? cup(it)
    : it.art === "churros" ? churros()
    : cake();
  return `<svg class="dish" viewBox="0 0 240 240" width="${size}" height="${size}" role="img" aria-label="${it.name}">${body}</svg>`;
}
export const dishURL = (line, size) => "data:image/svg+xml," + encodeURIComponent(drawnSVG(line, { size }).replace('class="dish" ', 'xmlns="http://www.w3.org/2000/svg" '));

// The mascot: "פוגי", a standing taco with a face. States come from parent classes:
// .listening (eyes wide, sound rings), .talking (mouth moves), .thinking (eyes look up), .happy.
export function mascot(cls = "") {
  return `<svg class="mascot ${cls}" viewBox="0 0 160 160" aria-hidden="true">
    <defs><linearGradient id="mShell" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffdc7a"/><stop offset=".55" stop-color="#f6b73c"/><stop offset="1" stop-color="#e0901f"/></linearGradient>
      <radialGradient id="mCheek"><stop offset="0" stop-color="#ff7a59" stop-opacity=".75"/><stop offset="1" stop-color="#ff7a59" stop-opacity="0"/></radialGradient></defs>
    <g class="m-rings"><circle cx="80" cy="96" r="60"/><circle cx="80" cy="96" r="72"/></g>
    <ellipse cx="80" cy="150" rx="44" ry="5" fill="#000" opacity=".22"/>
    <g class="m-body">
      <g class="m-fill">
        <path d="M20 80 q4-22 22-16 q6-22 26-12 q10-20 28-6 q14-16 26 0 q16-6 20 20 z" fill="#4f9d2f"/>
        <path d="M26 80 q6-14 18-10 q8-16 24-6 q10-14 24-2 q12-10 22 2 q12-2 14 16 z" fill="#79c24a"/>
        <circle cx="46" cy="66" r="9" fill="#e8442e"/><circle cx="43" cy="63" r="3" fill="#ff8f7a"/>
        <circle cx="110" cy="64" r="8" fill="#e8442e"/><circle cx="107" cy="61" r="2.6" fill="#ff8f7a"/>
        <path d="M66 72 l9-17 l9 17z" fill="#ffd23f" stroke="#e8b52a" stroke-width="2" stroke-linejoin="round"/>
        <rect x="88" y="58" width="12" height="10" rx="3" fill="#8a4a24" transform="rotate(-14 94 63)"/>
        <rect x="56" y="58" width="10" height="9" rx="3" fill="#8a4a24" transform="rotate(12 61 62)"/>
      </g>
      <path d="M14 78 A66 66 0 0 0 146 78 Z" fill="url(#mShell)" stroke="#c47a17" stroke-width="4" stroke-linejoin="round"/>
      <path d="M26 86 A54 54 0 0 0 52 128" fill="none" stroke="#fff" stroke-opacity=".38" stroke-width="5" stroke-linecap="round"/>
      <g fill="#d88a24" opacity=".7"><circle cx="38" cy="112" r="2.4"/><circle cx="124" cy="104" r="2.4"/><circle cx="118" cy="124" r="2"/><circle cx="52" cy="132" r="2"/><circle cx="96" cy="136" r="2.2"/></g>
      <ellipse cx="46" cy="118" rx="12" ry="8" fill="url(#mCheek)"/><ellipse cx="114" cy="118" rx="12" ry="8" fill="url(#mCheek)"/>
      <g class="m-eyes">
        <ellipse class="m-eye" cx="62" cy="100" rx="11" ry="13" fill="#fff" stroke="#c47a17" stroke-width="2"/>
        <ellipse class="m-eye" cx="98" cy="100" rx="11" ry="13" fill="#fff" stroke="#c47a17" stroke-width="2"/>
        <g class="m-pupil"><circle cx="64" cy="103" r="6.5" fill="#2b1a12"/><circle cx="66.5" cy="100" r="2.2" fill="#fff"/></g>
        <g class="m-pupil"><circle cx="100" cy="103" r="6.5" fill="#2b1a12"/><circle cx="102.5" cy="100" r="2.2" fill="#fff"/></g>
      </g>
      <path class="m-mouth" d="M68 120 q12 15 24 0 q-12 5 -24 0z" fill="#7a1f12" stroke="#5a150b" stroke-width="1.5" stroke-linejoin="round"/>
    </g>
  </svg>`;
}

// Real photo of the dish (the drawing is only a fallback). Big views also show
// the chosen ingredients as small round photos.
export function dishSVG(line, { size = 240, idPrefix = "" } = {}) {
  const key = P.itemKey(line.itemId);
  if (!P.has(key)) return drawnSVG(line, { size, idPrefix });
  let minis = "";
  if (size >= 240 && line.opts) {
    const picks = ["protein", "premium", "toppings", "sauces"].flatMap((g) => (line.opts[g] || []).map((id) => P.optKey(g, id))).filter(P.has).slice(0, 6);
    minis = `<span class="dish-minis">${picks.map((k) => P.ph(k)).join("")}</span>`;
  }
  return `<span class="dish ph-dish" style="--sz:${size}px">${P.ph(key)}${minis}</span>`;
}
