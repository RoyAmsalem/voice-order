// Live data. Inside Claude: the artifact's `db` capability (shared, realtime).
// Anywhere else (the public link): a local store in this browser that still
// updates live between tabs (site in one tab, kitchen in another).
// In production both are replaced by the server's database.
//  orders/<id>       – orders sent to the kitchen
//  restaurants/<id>  – restaurants connected to the platform (console)
//  learned/<id>      – rules the bot learned from call transcripts
//  menu_state/<id>   – items marked as sold out
let dbp = null;
const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);
export const getDb = () => (dbp ??= window.claude?.use ? withTimeout(window.claude.use("db").catch(() => null), 4000) : Promise.resolve(null));

// ---- local fallback ----
const KEY = "sayorder:db";
const subs = new Set();
let bc = null;
try { bc = new BroadcastChannel("sayorder"); bc.onmessage = () => notify(); } catch (e) { /* old browser */ }
const SEED = () => {
  const t = Date.now() - 40 * 864e5;
  const r = (name, city, platform, status, mrr, orders, voiceShare, aov, saved, i) => ({ name, city, platform, status, mrr, sample: true, createdAt: t + i * 864e5, stats: { orders, voiceShare, aov, saved }, menuItems: 40 + i * 7 });
  return { restaurants: {
    r1: r("שווארמה הכרמל", "חיפה", "script", "active", 790, 1240, 38, 112, 37500, 1),
    r2: r("בורגר סאלון", "תל אביב", "tabit", "active", 790, 2110, 44, 131, 74800, 2),
    r3: r("פיצה נונה", "ראשון לציון", "wix", "active", 390, 860, 29, 96, 22300, 3),
    r4: r("סושי בר יאמה", "הרצליה", "shopify", "setup", 0, 0, 0, 0, 0, 4),
  } };
};
let mem = null; // when the browser blocks storage
const readAll = () => { try { const raw = localStorage.getItem(KEY); if (!raw) { const s = SEED(); localStorage.setItem(KEY, JSON.stringify(s)); return s; } return JSON.parse(raw); } catch (e) { return (mem ??= SEED()); } };
const writeAll = (d) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { mem = d; } };
function notify() { subs.forEach((f) => f()); }
addEventListener("storage", (e) => { if (e.key === KEY) notify(); });
function localPut(col, id, data, merge) {
  const all = readAll();
  all[col] ??= {};
  all[col][id] = merge && all[col][id] ? { ...all[col][id], ...data } : data;
  writeAll(all);
  notify();
  bc?.postMessage(1);
  return true;
}
function localWatch(col, cb, { order, dir, limit }) {
  const run = () => {
    const docs = Object.entries(readAll()[col] || {}).map(([id, d]) => ({ id, ...d }));
    docs.sort((a, b) => ((a[order] ?? 0) - (b[order] ?? 0)) * (dir === "desc" ? -1 : 1));
    cb(docs.slice(0, limit));
  };
  subs.add(run);
  run();
  return () => subs.delete(run);
}
export const isLocal = async () => !(await getDb());

export async function put(col, id, data, { merge } = {}) {
  const db = await getDb();
  if (!db) return localPut(col, id, data, merge);
  try {
    const ref = db.doc(`${col}/${id}`);
    if (merge) {
      const s = await ref.get();
      if (s.exists) { await ref.update(data); return true; }
    }
    await ref.set(data);
    return true;
  } catch (e) { return false; }
}
export async function watch(col, cb, onErr, { order = "t", dir = "desc", limit = 80 } = {}) {
  const db = await getDb();
  if (!db) return localWatch(col, cb, { order, dir, limit });
  return db.collection(col).orderBy(order, dir).limit(limit).onSnapshot((s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => onErr?.(e.code));
}
export async function watchDoc(path, cb) {
  const db = await getDb();
  if (!db) {
    const [col, id] = path.split("/");
    const run = () => cb(readAll()[col]?.[id] ?? null);
    subs.add(run); run();
    return () => subs.delete(run);
  }
  return db.doc(path).onSnapshot((s) => cb(s.exists ? s.data() : null), () => {});
}
export const newId = (p) => p + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 5);
export const ago = (t) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? `לפני ${s} שנ'` : s < 3600 ? `לפני ${Math.round(s / 60)} דק'` : s < 86400 ? `לפני ${Math.round(s / 3600)} שע'` : `לפני ${Math.round(s / 86400)} ימים`; };
