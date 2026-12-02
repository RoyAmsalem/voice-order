// Real food photos (generated for the demo, one per dish and ingredient; a
// restaurant's own photos replace them in production). The build embeds each
// photo once as a CSS class (.ph-<key>), so markup stays light.
import { itemById } from "./menu.js";

const KEYS = new Set(globalThis.__PHOTO_KEYS || []);
const PREFIX = { protein: "p", rice: "r", beans: "b", toppings: "t", premium: "x", sauces: "s", spice: "h", dough: "d" };
export const optKey = (g, id) => (PREFIX[g] ? `${PREFIX[g]}-${id}` : null);
export const itemKey = (id) => `i-${id}`;
export const has = (key) => !!key && KEYS.has(key);
// A round photo; falls back to a soft colored disc with an emoji.
export function ph(key, { cls = "", fallback = "🍽️", color = "" } = {}) {
  return has(key) ? `<i class="ph ph-${key} ${cls}"></i>` : `<i class="ph ph-none ${cls}" style="${color ? `--c:${color}` : ""}">${fallback}</i>`;
}
export const itemPh = (id, o) => ph(itemKey(id), { fallback: { main: "🌯", side: "🍟", drink: "🥤", dessert: "🍫", kids: "🧒" }[itemById(id)?.kind] || "🍽️", ...o });
// The base a dish is built on, before it becomes the finished photo.
export const baseKey = (itemId) => ({ tortilla: "base-tortilla", bowl: "base-bowl", quesadilla: "d-flour", tacos: "i-tacos", kids: "i-kids" })[itemId] || itemKey(itemId);
