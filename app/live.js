// Live data through the artifact's `db` capability (in production: the
// server's database with realtime updates).
//  orders/<id>       – orders sent to the kitchen
//  restaurants/<id>  – restaurants connected to the platform (console)
//  learned/<id>      – rules the bot learned from call transcripts
//  menu_state/<id>   – items marked as sold out
let dbp = null;
export const getDb = () => (dbp ??= window.claude?.use ? window.claude.use("db").catch(() => null) : Promise.resolve(null));

export async function put(col, id, data, { merge } = {}) {
  const db = await getDb();
  if (!db) return false;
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
  if (!db) { onErr?.("no-db"); return () => {}; }
  return db.collection(col).orderBy(order, dir).limit(limit).onSnapshot((s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => onErr?.(e.code));
}
export async function watchDoc(path, cb) {
  const db = await getDb();
  if (!db) return () => {};
  return db.doc(path).onSnapshot((s) => cb(s.exists ? s.data() : null), () => {});
}
export const newId = (p) => p + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 5);
export const ago = (t) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? `לפני ${s} שנ'` : s < 3600 ? `לפני ${Math.round(s / 60)} דק'` : s < 86400 ? `לפני ${Math.round(s / 3600)} שע'` : `לפני ${Math.round(s / 86400)} ימים`; };
