// Speech in and out.
// Inside Claude: the artifact's `dictation` and `tts` capabilities.
// Anywhere else (the public link on a phone): the browser's own engine in
// Hebrew – Safari on iPhone, Chrome on Android and desktop.
// One utterance at a time, like a phone call: Fogi asks, then listens for
// one answer, then stops until the next question has been spoken.
const withTimeout = (p, ms) => Promise.race([p.catch(() => null), new Promise((r) => setTimeout(() => r(null), ms))]);
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const synth = window.speechSynthesis;

export const SP = { canListen: !!SR, canSpeak: !!synth, listening: false, speaking: false, kind: SR ? "browser" : null, ready: false };
let dict = null, tts = null, rec = null, heVoice = null, voicesKnown = false, cur = null;

function pickVoice() {
  if (!synth) return;
  const vs = synth.getVoices();
  if (!vs.length) return;
  voicesKnown = true;
  heVoice = vs.find((v) => /^he|^iw/i.test(v.lang) && /carmit|google|natural|online/i.test(v.name)) || vs.find((v) => /^he|^iw/i.test(v.lang)) || null;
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
  SP.ready = true;
  return SP;
}

// ---------- listening ----------
// h: { onPartial(text), onFinal(text), onState(state, reason) }
export function listen(h) {
  abort();
  const me = (cur = { h, done: false });
  const state = (s, reason) => { if (cur !== me && s !== "idle") return; SP.listening = s === "listening"; h.onState?.(s, reason); };
  if (dict) {
    const offs = [
      dict.onPartial(({ text }) => cur === me && h.onPartial?.(text)),
      dict.onFinal(({ text }) => { if (cur !== me || me.done) return; me.done = true; h.onFinal?.(text); dict.stop().catch(() => {}); }),
      dict.onState(({ state: s, reason }) => { if (s === "idle") offs.forEach((f) => f?.()); state(s === "starting" ? "listening" : s, reason); }),
    ];
    me.stop = () => dict.stop().catch(() => {});
    me.abort = () => { me.done = true; dict.stop().catch(() => {}); };
    state("listening");
    dict.start({ language: "he" }).catch((e) => { offs.forEach((f) => f?.()); state("idle", e?.code === "not_granted" ? "not-allowed" : e?.code || "error"); if (e?.code === "not_granted") { dict = null; SP.canListen = !!SR; SP.kind = SR ? "browser" : null; } });
    return me;
  }
  if (!SR) { state("idle", "unsupported"); return me; }
  const r = (rec = new SR());
  r.lang = "he-IL"; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
  let finalText = "", lastPartial = "", err = null;
  r.onstart = () => state("listening");
  r.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) { const x = e.results[i]; if (x.isFinal) finalText += x[0].transcript + " "; else interim += x[0].transcript; }
    lastPartial = (finalText + interim).trim();
    if (cur === me && !me.done) h.onPartial?.(lastPartial);
  };
  r.onerror = (e) => { err = e.error; };
  r.onend = () => {
    if (rec === r) rec = null;
    const text = (finalText.trim() || lastPartial).trim();
    const aborted = me.done;
    me.done = true;
    state("idle", err || (aborted ? "aborted" : "stopped"));
    if (!aborted && text && cur === me) h.onFinal?.(text);
  };
  me.stop = () => { try { r.stop(); } catch (e) {} };
  me.abort = () => { me.done = true; try { r.abort(); } catch (e) {} };
  try { r.start(); } catch (e) { me.done = true; state("idle", "busy"); }
  return me;
}
export const stop = () => cur?.stop?.();
export function abort() { const c = cur; cur = null; c?.abort?.(); SP.listening = false; }

// ---------- speaking ----------
const clean = (t) => t.replace(/₪\s?(\d+)/g, "$1 שקלים").replace(/(\d+)\s?₪/g, "$1 שקלים").replace(/\(.*?\)/g, "").replace(/[\u{1F300}-\u{1FAFF}☀-➿✓←→·×]/gu, "").replace(/\s+/g, " ").trim();
export function say(text) {
  const t = clean(text);
  if (!t) return Promise.resolve();
  if (tts) { SP.speaking = true; return tts.speak(t, { language: "he" }).catch(() => {}).finally(() => (SP.speaking = false)); }
  if (!synth || (voicesKnown && !heVoice)) return Promise.resolve();
  return new Promise((res) => {
    let done = false;
    const fin = () => { if (done) return; done = true; SP.speaking = false; res(); };
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(t);
      u.lang = "he-IL";
      if (heVoice) u.voice = heVoice;
      u.rate = 1.08; u.pitch = 1.1;
      u.onend = fin; u.onerror = fin;
      SP.speaking = true;
      synth.speak(u);
      setTimeout(fin, 1800 + t.length * 95); // some browsers never fire onend
    } catch (e) { fin(); }
  });
}
export function hush() { try { tts?.stop?.(); synth?.cancel(); } catch (e) {} SP.speaking = false; }
