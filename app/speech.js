// Speech in and out.
// Inside Claude: the artifact's `dictation` and `tts` capabilities.
// Anywhere else (the public link on a phone): the browser's own engine in
// Hebrew – Safari on iPhone, Chrome on Android and desktop.
// One utterance at a time, like a phone call: Fogi asks, then listens for
// one answer, then stops until the next question has been spoken.
import { API, health } from "./api.js";
const withTimeout = (p, ms) => Promise.race([p.catch(() => null), new Promise((r) => setTimeout(() => r(null), ms))]);
// The prefixed engine is the one that works today in Chrome, Android and Safari;
// the newer unprefixed one can be present but fail silently (on-device packs).
const SR = window.webkitSpeechRecognition || window.SpeechRecognition;
const synth = window.speechSynthesis;

export const SP = { canListen: !!SR, canSpeak: !!synth, listening: false, speaking: false, kind: SR ? "browser" : null, ready: false };
let dict = null, tts = null, rec = null, heVoice = null, voicesKnown = false, cur = null;
let serverTTS = false, actx = null, playing = null, outAn = null, micAn = null, micStream = null;
const rms = (an) => { if (!an) return 0; const a = new Uint8Array(an.fftSize); an.getByteTimeDomainData(a); let s = 0; for (const v of a) s += ((v - 128) / 128) ** 2; return Math.sqrt(s / a.length); };
// Loudness 0..1 of Fogi's voice (server voice only) and of the customer's mic.
export const outLevel = () => (playing && outAn ? Math.min(1, rms(outAn) * 4) : null);
export const micLevel = () => (micAn ? Math.min(1, rms(micAn) * 6) : null);
// The mic meter runs next to speech recognition. iPhone can't share the mic between the two, so there we skip it.
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export async function startMeter() {
  if (micAn || IOS || !navigator.mediaDevices?.getUserMedia) return;
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    actx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === "suspended") actx.resume();
    micAn = Object.assign(actx.createAnalyser(), { fftSize: 512 });
    actx.createMediaStreamSource(micStream).connect(micAn);
  } catch (e) { micAn = null; }
}
export function stopMeter() { try { micStream?.getTracks().forEach((t) => t.stop()); } catch (e) {} micStream = null; micAn = null; }

function pickVoice() {
  if (!synth) return;
  const vs = synth.getVoices();
  if (!vs.length) return;
  voicesKnown = true;
  const he = vs.filter((v) => /^he|^iw/i.test(v.lang));
  // Fogi is a man: prefer a male Hebrew voice when the device has one (Asaf on Windows, some Android voices)
  heVoice = he.find((v) => /asaf|avri|david|male|זכר|heb-x-.*b|heb-x-.*d/i.test(v.name)) || he.find((v) => /natural|online|google/i.test(v.name)) || he[0] || null;
  SP.male = !!heVoice && /asaf|avri|david|male|זכר/i.test(heVoice.name);
  if (!tts) SP.canSpeak = !!heVoice;
}

export async function init() {
  pickVoice();
  synth?.addEventListener?.("voiceschanged", pickVoice);
  if (window.claude?.use) {
    [dict, tts] = await Promise.all([withTimeout(window.claude.use("dictation"), 4000), withTimeout(window.claude.use("tts"), 4000)]);
    if (dict) { SP.canListen = true; SP.kind = "claude"; }
    if (tts) SP.canSpeak = true;
  }
  if (!tts && (await health())?.tts) { serverTTS = true; SP.canSpeak = true; SP.voice = "server"; }
  SP.ready = true;
  return SP;
}

// ---------- listening ----------
// h: { onPartial(text), onFinal(text), onState(state, reason) }
// Listening like a person: a pause of a second or two doesn't end your turn.
// We keep the mic open, collect everything you say, and only hand it over after
// a real silence (SILENCE ms after your last word). If the browser stops on its
// own (it likes to after short pauses), we quietly start it again.
const SILENCE = 1900;      // after the last word
const NOTHING_YET = 30000; // nobody spoke at all: stop quietly after this long
export function listen(h) {
  abort();
  const me = (cur = { h, done: false });
  const state = (s, reason) => { if (cur !== me) return; SP.listening = s === "listening"; h.onState?.(s, reason); };
  let said = "", live = "", quiet = null;
  const deliver = () => {
    if (me.done || cur !== me) return;
    const text = (said + " " + live).replace(/\s+/g, " ").trim();
    if (!text) return;
    me.done = true; clearTimeout(quiet);
    try { me.kill?.(); } catch (e) {}
    state("idle", "stopped");
    h.onFinal?.(text);
  };
  const heard = () => { clearTimeout(quiet); quiet = setTimeout(deliver, SILENCE); h.onPartial?.((said + " " + live).replace(/\s+/g, " ").trim()); };
  if (dict) {
    const offs = [
      dict.onPartial(({ text }) => { if (cur !== me || me.done) return; live = text; heard(); }),
      dict.onFinal(({ text }) => { if (cur !== me || me.done) return; said += " " + text; live = ""; heard(); }),
      dict.onState(({ state: s, reason }) => { if (s === "idle") { offs.forEach((f) => f?.()); if (!me.done && (said || live)) return deliver(); } state(s === "starting" ? "listening" : s, reason); }),
    ];
    me.kill = () => dict.stop().catch(() => {});
    me.stop = () => deliver() ?? dict.stop().catch(() => {});
    me.abort = () => { me.done = true; clearTimeout(quiet); dict.stop().catch(() => {}); };
    state("listening");
    dict.start({ language: "he" }).catch((e) => { offs.forEach((f) => f?.()); state("idle", e?.code === "not_granted" ? "not-allowed" : e?.code || "error"); if (e?.code === "not_granted") { dict = null; SP.canListen = !!SR; SP.kind = SR ? "browser" : null; } });
    return me;
  }
  if (!SR) { state("idle", "unsupported"); return me; }
  const t0 = Date.now();
  let r = null, restarts = 0;
  const run = () => {
    const x = (r = rec = new SR());
    x.lang = "he-IL"; x.interimResults = true; x.continuous = true; x.maxAlternatives = 1;
    let fin = "", err = null;
    x.onstart = x.onaudiostart = () => state("listening");
    x.onresult = (e) => {
      if (cur !== me || me.done) return;
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) { const y = e.results[i]; if (y.isFinal) fin += y[0].transcript + " "; else interim += y[0].transcript; }
      live = (fin + interim).trim();
      heard();
    };
    x.onerror = (e) => { err = e.error; };
    x.onend = () => {
      if (rec === x) rec = null;
      if (me.done || cur !== me) return;
      // what this session heard becomes part of the turn
      if (live) { said += " " + live; live = ""; }
      if (err && !["no-speech", "aborted"].includes(err)) { if (said.trim()) return deliver(); me.done = true; return state("idle", err); }
      // the browser stopped by itself: keep listening (unless nobody has spoken for a long time)
      if (!said.trim() && Date.now() - t0 > NOTHING_YET) { me.done = true; return state("idle", "no-speech"); }
      if (restarts++ > 40) { if (said.trim()) return deliver(); me.done = true; return state("idle", "no-speech"); }
      setTimeout(() => { if (!me.done && cur === me) { try { run(); } catch (e) { if (said.trim()) deliver(); else { me.done = true; state("idle", "busy"); } } } }, 120);
    };
    x.start();
  };
  me.kill = () => { try { r?.stop(); } catch (e) {} };
  me.stop = () => { if (said.trim() || live.trim()) deliver(); else { me.done = true; try { r?.stop(); } catch (e) {} state("idle", "stopped"); } };
  me.abort = () => { me.done = true; clearTimeout(quiet); try { r?.abort(); } catch (e) {} };
  try { run(); }
  catch (e) {
    if (e?.name === "NotAllowedError") { me.done = true; state("idle", "not-allowed"); return me; }
    setTimeout(() => { if (cur === me && !me.done) { try { run(); } catch (e2) { me.done = true; state("idle", "busy"); } } }, 350);
    return me;
  }
  // Safari doesn't always fire "start", so we show "listening" right away
  state("listening");
  return me;
}
export const stop = () => cur?.stop?.();
export function abort() { const c = cur; cur = null; c?.abort?.(); SP.listening = false; }

// ---------- speaking ----------
const clean = (t) => t.replace(/₪\s?(\d+)/g, "$1 שקלים").replace(/(\d+)\s?₪/g, "$1 שקלים").replace(/\(.*?\)/g, "").replace(/[\u{1F300}-\u{1FAFF}☀-➿✓←→·×]/gu, "").replace(/\s+/g, " ").trim();
// The phone's built-in Hebrew voice reads unpointed words badly ("ביסר"). We add
// niqqud to the words Fogi says most; a server voice (Azure neural) needs none.
const NIQQUD = { "בשר": "בָּשָׂר", "כמה": "כַּמָּה", "אתם": "אַתֶּם", "היום": "הַיּוֹם", "מזמינים": "מַזְמִינִים", "טורטיה": "טוֹרְטִיָּה", "טורטיות": "טוֹרְטִיּוֹת", "אורז": "אֹרֶז", "שעועית": "שְׁעוּעִית", "בפנים": "בִּפְנִים", "תוספות": "תּוֹסָפוֹת", "תוספת": "תּוֹסֶפֶת", "רוטב": "רֹטֶב", "חריף": "חָרִיף", "חריפה": "חֲרִיפָה", "מוכנה": "מוּכָנָה", "מוכן": "מוּכָן", "הבאה": "הַבָּאָה", "הבא": "הַבָּא", "משהו": "מַשֶּׁהוּ", "בצד": "בַּצַּד", "לשולחן": "לַשֻּׁלְחָן", "שותים": "שׁוֹתִים", "שתייה": "שְׁתִיָּה", "קינוח": "קִנּוּחַ", "מקום": "מָקוֹם", "איסוף": "אִסּוּף", "משלוח": "מִשְׁלוֹחַ", "ההזמנה": "הַהַזְמָנָה", "הזמנה": "הַזְמָנָה", "פריטים": "פְּרִיטִים", "שקלים": "שְׁקָלִים", "סועדים": "סוֹעֲדִים", "סועד": "סוֹעֵד", "מעולה": "מְעֻלֶּה", "נעים": "נָעִים", "מאוד": "מְאוֹד", "קערה": "קְעָרָה", "קערת": "קַעֲרַת", "בוריטו": "בּוּרִיטוֹ", "עוף": "עוֹף", "צלוי": "צָלוּי", "פרגית": "פַּרְגִּית", "טחון": "טָחוּן", "מתובל": "מְתֻבָּל", "בצל": "בָּצָל", "סגול": "סָגֹל", "עגבנייה": "עַגְבָנִיָּה", "חסה": "חַסָּה", "תירס": "תִּירָס", "כרוב": "כְּרוּב", "כוסברה": "כֻּסְבָּרָה", "פלפלים": "פִּלְפְּלִים", "טבעות": "טַבָּעוֹת", "כדורי": "כַּדּוּרֵי", "פירה": "פִּירֶה", "עדין": "עָדִין", "בינוני": "בֵּינוֹנִי", "להוסיף": "לְהוֹסִיף", "ארוחה": "אֲרוּחָה", "אישית": "אִישִׁית", "משפחתית": "מִשְׁפַּחְתִּית", "זוגית": "זוּגִית", "תודה": "תּוֹדָה", "סגרנו": "סָגַרְנוּ", "לתשלום": "לְתַשְׁלוּם", "אותו": "אוֹתוֹ", "דבר": "דָּבָר", "לכולם": "לְכֻלָּם", "שם": "שֵׁם", "מי": "מִי", "המנה": "הַמָּנָה", "מנה": "מָנָה", "הראשונה": "הָרִאשׁוֹנָה", "גבינה": "גְּבִינָה", "שמנת": "שַׁמֶּנֶת", "חמוצה": "חֲמוּצָה", "ביצת": "בֵּיצַת", "שום": "שׁוּם", "לימון": "לִימוֹן", "ירוקה": "יְרֻקָּה", "רגע": "רֶגַע", "טיפ": "טִיפּ", "רק": "רַק", "בלי": "בְּלִי", "עם": "עִם", "גם": "גַּם", "כן": "כֵּן", "לא": "לֹא", "טלפון": "טֶלֶפוֹן", "מספר": "מִסְפָּר", "לאשר": "לְאַשֵּׁר", "נשלחה": "נִשְׁלְחָה", "ממשיכים": "מַמְשִׁיכִים", "לחם": "לֶחֶם", "קמח": "קֶמַח", "מלא": "מָלֵא", "תרד": "תֶּרֶד", "גלוטן": "גְּלוּטֵן", "ילדים": "יְלָדִים" };
const pointed = (t) => t.replace(/[\u05D0-\u05EA]+/g, (w) => NIQQUD[w] || (w.length > 2 && /^[והבלמש]/.test(w) && NIQQUD[w.slice(1)] ? w[0] + "\u05b0" + NIQQUD[w.slice(1)] : w));
// Must run inside a tap (iPhone allows sound only after a user gesture).
export function unlock() {
  try { actx ??= new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === "suspended") actx.resume(); const b = actx.createBuffer(1, 1, 22050); const s = actx.createBufferSource(); s.buffer = b; s.connect(actx.destination); s.start(0); } catch (e) {}
  try { if (synth && !SP.unlocked) { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; synth.speak(u); } } catch (e) {}
  SP.unlocked = true;
}
async function sayServer(t) {
  const r = await fetch(`${API}/tts`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: t }) });
  if (!r.ok) throw new Error("tts");
  const buf = await r.arrayBuffer();
  actx ??= new (window.AudioContext || window.webkitAudioContext)();
  const audio = await actx.decodeAudioData(buf);
  return new Promise((res) => {
    const src = actx.createBufferSource();
    src.buffer = audio;
    outAn ??= Object.assign(actx.createAnalyser(), { fftSize: 512 });
    src.connect(outAn); outAn.connect(actx.destination);
    playing = src;
    src.onended = () => { if (playing === src) playing = null; res(); };
    src.start(0);
  });
}
export function say(text) {
  const t = clean(text);
  if (!t) return Promise.resolve();
  if (tts) { SP.speaking = true; return tts.speak(t, { language: "he" }).catch(() => {}).finally(() => (SP.speaking = false)); }
  if (serverTTS) { SP.speaking = true; return sayServer(t).catch(() => sayBrowser(t)).finally(() => (SP.speaking = false)); }
  return sayBrowser(t);
}
function sayBrowser(t0) {
  const t = pointed(t0);
  if (!synth || (voicesKnown && !heVoice)) return Promise.resolve();
  return new Promise((res) => {
    let done = false;
    const fin = () => { if (done) return; done = true; SP.speaking = false; res(); };
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(t);
      u.lang = "he-IL";
      if (heVoice) u.voice = heVoice;
      u.rate = 1.14; u.pitch = SP.male ? 1 : 0.88; // a little faster; a lower pitch when only a female voice exists
      u.onend = fin; u.onerror = fin;
      let started = false;
      u.onstart = () => { started = true; };
      u.onboundary = () => { SP.onWord?.(); };
      SP.speaking = true;
      synth.speak(u);
      // If nothing starts speaking quickly (no Hebrew voice on this computer), don't make the customer wait.
      setTimeout(() => { if (!started) { try { synth.cancel(); } catch (e) {} fin(); } }, 1200);
      setTimeout(fin, 3000 + t0.length * 80); // some browsers never fire onend
    } catch (e) { fin(); }
  });
}
export function hush() { try { tts?.stop?.(); synth?.cancel(); playing?.stop(); } catch (e) {} playing = null; SP.speaking = false; }
