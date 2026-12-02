// Where our server lives. On the deployed site (e.g. Vercel) it's /api on the
// same origin; any page can point elsewhere with ?api=https://host/api.
// Inside Claude or on a static mirror (githack) there is no server, and the
// page uses Claude's own capabilities or works offline.
export const API = (() => {
  try {
    const q = new URLSearchParams(location.search).get("api");
    if (q) return q.replace(/\/$/, "");
    const sc = document.currentScript?.dataset?.api || document.querySelector("script[data-api]")?.dataset.api;
    if (sc) return sc.replace(/\/$/, "");
    if (/^https?:$/.test(location.protocol) && !/githack|jsdelivr|claude|anthropic|^localhost$|^127\./.test(location.hostname)) return "/api";
  } catch (e) {}
  return null;
})();
let hp = null;
// { ok, tts } when the server is up.
export const health = () => (hp ??= API ? Promise.race([fetch(`${API}/brain`).then((r) => (r.ok ? r.json() : null)).catch(() => null), new Promise((r) => setTimeout(() => r(null), 5000))]) : Promise.resolve(null));
