// Darkly Robot — face, voice, brain loop, body link, sensors, panel.
// Runs in Chrome on the robot's phone at http://127.0.0.1:3000
"use strict";

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ================= settings ================= */
const DEFAULTS = { brain: "local", listen: "push", wake: "", voice: "", rate: 1.05, pitch: 1, facing: "user", camPick: "auto", soundDir: true, tipStop: true,
  engine: "auto", piperVoice: "", volume: 1, textSize: "1", updateCheck: true,
  auto: "normal", chatter: "offline", hearing: "auto", faces: true, tags: true, nfc: false, autoPhoto: false, offListen: true, lockCard: true, hands: true, restEyes: true, attend: "name", morning: true, watchAlarm: "off", announce: false, bright: null, lightIdle: true, lightBusy: true, lightTurn: true, agentAllow: {}, rundownAt: "", rundownOnMorning: true, light: false, autoLight: true, lightColor: "white", lightUi: false, react: true, night: true, autoMove: false, carPlay: false, track: true, ears: true, qr: true, vision: true, eyeMode: "motion", muted: false, voiceStyle: "normal", selfTalk: false, quietUntil: 0, azazel: true, tarotNightly: true, tarotAt: 21 };
// How much of the conversation is kept (v1.71: was 80 messages, trimmed to 60; she lost the thread too fast).
const HISTORY_MAX = 240, HISTORY_KEEP = 200;
const hadSettings = localStorage.getItem("robot-settings") !== null;
let settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem("robot-settings") || "{}") };
if (!settings.voiceFix1) {                                  // (once: pitch 1.1 stretched every voice a little; "deep" stretched it a lot)
  if (settings.pitch === 1.1) settings.pitch = 1;
  if (settings.voiceStyle === "deep") settings.voiceStyle = "normal";
  settings.voiceFix1 = true; try { localStorage.setItem("robot-settings", JSON.stringify(settings)); } catch {}
}
if (!hadSettings && window.NessariApp) settings.listen = "always";
// Once: while she's always listening she answers to her name and nothing else (it was her name, a look, or the things
// said right after she spoke, which is how the TV kept getting an answer). The looser way is still there in Settings.
if (!settings.attendName) { if (settings.attend !== "all") settings.attend = "name"; settings.attendName = 1; localStorage.setItem("robot-settings", JSON.stringify(settings)); }      // in her own app she listens all the time unless told otherwise
// Her settings live in this browser's (or her app's) own storage, and Chrome and her app don't share that. So a
// copy is kept on her server, and whichever side is behind takes the newer one when it starts.
const pushSettings = (opt = {}) => { clearTimeout(settingsTimer); settingsTimer = null; return fetch("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(settings), ...opt }).catch(() => {}); };
let settingsTimer = null;
const saveSettings = () => {
  settings._at = Date.now();
  localStorage.setItem("robot-settings", JSON.stringify(settings));
  clearTimeout(settingsTimer); settingsTimer = setTimeout(pushSettings, 800);
};
// When her page is closed, sent to the background or reloaded, every save that was waiting its turn goes out at
// once (with keepalive, so the browser finishes it even as the page goes). Each module adds its own to this list.
window.flushers = window.flushers || [];
window.flushers.push(() => { if (settingsTimer) pushSettings({ keepalive: true }); });
// Once (v1.71): Gemini answers first, then Claude, then the offline brain, and her own remarks go to the same brain
// when there's internet (the small offline brain kept saying the same few things). Both can be changed in Settings > Brain.
if (!settings.talkFix1) { settings.brain = "auto"; settings.chatter = "brain"; settings.talkFix1 = 1; saveSettings(); }
// Once (v1.74): she's offline first, the way he built her. Her offline brain answers him and her own remarks; Gemini
// and Claude are extras he turns on in Settings > Brain if he wants them. A key on the phone doesn't change this by itself.
if (!settings.offlineFirst1) { settings.brain = "local"; settings.chatter = "offline"; settings.offlineFirst1 = 1; saveSettings(); }
// v2.0, once: quiet. Her camera and the Darkly Agent link stay off until he switches them on (Settings > Eyes,
// Settings > Darkly Agent): her logs showed them opening and reconnecting all day while she heard him six times.
if (!settings.quiet1) { settings.track = false; settings.vision = false; settings.darkly = false; settings.quiet1 = 1; saveSettings(); }
const flushAll = () => { for (const f of window.flushers) { try { f(); } catch {} } };
window.addEventListener("pagehide", flushAll);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushAll(); });
(async () => {
  try {
    const theirs = await (await fetch("/api/settings")).json();
    // Settings from before this existed carry no date. In Chrome those are the ones he built up, so they count as
    // newest (once); in her app they are only the defaults, so anything saved elsewhere wins.
    const legacy = hadSettings && !settings._at;
    if (legacy && !window.NessariApp) { settings._at = Date.now(); localStorage.setItem("robot-settings", JSON.stringify(settings)); return pushSettings(); }
    const mine = settings._at || 0, at = theirs && Object.keys(theirs).length ? theirs._at || 1 : 0;
    if (at > mine) { localStorage.setItem("robot-settings", JSON.stringify(theirs)); location.reload(); }
    else if (mine > at) pushSettings();
  } catch {}
})();

/* ================= server helpers ================= */
async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { "content-type": "application/json" }, ...opts });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error?.message || j.error || ("HTTP " + r.status)); e.status = r.status; throw e; }   // (the status says whether the file is missing or something went wrong)
  return j;
}
// What running code needs (guard.js). Typed in (a browser) wins; otherwise her own app hands it over. Kept apart from
// her settings on purpose: those are saved to her server, where another app on the phone could ask for them.
const codeKey = () => { try { return localStorage.getItem("nessariRunKey") || window.NessariApp?.runKey?.() || ""; } catch { return ""; } };
const readFile = async p => (await api("/api/files?path=" + encodeURIComponent(p))).content;
// The third argument is either `true` (append) or options: { append, keepalive }. keepalive lets a save finish
// even as her page is being closed or sent to the background.
const writeFile = (p, content, opt = false) => {
  const append = opt === true || !!(opt && opt.append), extra = opt && opt.keepalive ? { keepalive: true } : {};
  return api("/api/files", { method: "PUT", body: JSON.stringify({ path: p, content, append }), ...extra });
};
// Reading one of her JSON files. A file that isn't there yet (404) gives `fallback`; anything else (the server is
// down, the file is too big, it won't parse) throws, so the caller knows not to save over a file it never read.
async function loadJson(p, fallback) {
  let text;
  try { text = await readFile(p); } catch (e) { if (e && e.status === 404) return fallback; throw e; }
  return JSON.parse(text);
}
function logEvent(kind, data = {}) {
  fetch("/api/log", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, ...data }) }).catch(() => {});
}

/* ================= state ================= */
let body = { tracks: { installed: false }, parts: [] };
let persona = "", memory = "";
let history = [];              // [{role, content}] plain text turns
let busy = false;
let status = { online: false, local: false, hasKey: false };
// Her own offline brain is the one that would answer right now (no internet, no key, or he chose it).
window.brainIsLocal = () => settings?.brain === "local" || !(status.online && (status.hasKey || status.geminiKeyCount > 0));
let mood = "calm";

let bodyLoaded = false;        // (body.json is not saved over until it has really been read)
async function loadRobotFiles() {
  try { const b = await loadJson("body.json", null); if (b) body = b; bodyLoaded = true; } catch (e) { bodyLoaded = false; logEvent("error", { where: "body.json", detail: e.message }); }
  try { persona = await readFile("persona.md"); } catch { persona = "You are Nessari, a small sarcastic robot."; }
  await loadPersonality();
  await loadMemory();
  renderBody();
}
const saveBody = () => bodyLoaded ? writeFile("body.json", JSON.stringify(body, null, 2)) : Promise.resolve();

/* ================= face (drawn and animated by face.js) ================= */
const MOOD_NAMES = ["calm", "happy", "excited", "smug", "annoyed", "angry", "sad", "sleepy", "confused", "flirty", "bored", "suspicious", "grumpy", "amused", "relieved"];
let talking = false;
function drawFace() {}                      // face.js redraws itself every frame
// (a mood set from outside her inner state is held a while, 20 s unless told otherwise: mind.js would otherwise put
// her back to the mood her inner state gives on its next tick, a second later. hold 0: not held.)
function setMood(x, hold = 20000) { if (MOOD_NAMES.includes(x)) { mood = x; window.Face?.setMood(x); if (hold) window.Mind?.holdMood?.(hold); } }
function setFaceState(cls, on) { window.Face?.setState(cls, on); }

/* ================= voice out ================= */
let voices = [];
function loadVoices() {
  voices = speechSynthesis.getVoices();
  try { piperListed = ""; fillPiper(); } catch {}         // (runs once at the very start too, before her personality and status exist: then it's filled at the first status)
  try { if (!$("#tab-persona").hidden) renderPersonaVoice(); } catch {}   // (the personality builder lists them too)
}
// Every voice gets a name a person can remember, instead of "en-us-x-tpd-network". Google's voices are known by
// their codes (who they sound like is fixed per code); anything else keeps its own name. Natural voices are
// "piper:NAME" in the same list, so one picker chooses between all of them.
const VOICE_NAMES = { iob: ["Iris", "f"], iog: ["Grace", "f"], iol: ["Leo", "m"], iom: ["Miles", "m"], sfg: ["Sophie", "f"], tpc: ["Claire", "f"], tpd: ["Dorian", "m"], tpf: ["Faye", "f"],
  gba: ["Abigail", "f"], gbb: ["Benedict", "m"], gbc: ["Charlotte", "f"], gbd: ["Dominic", "m"], gbg: ["Georgia", "f"], rjs: ["Rupert", "m"], fis: ["Fiona", "f"],
  aua: ["Ava", "f"], aub: ["Bruce", "m"], auc: ["Chloe", "f"], aud: ["Darcy", "m"], ena: ["Anika", "f"], enc: ["Chitra", "f"], end: ["Dev", "m"], ene: ["Eshan", "m"], ahp: ["Priya", "f"], cxx: ["Meera", "f"] };
const ACCENT = { us: "American", gb: "British", au: "Australian", in: "Indian", ca: "Canadian", ie: "Irish", za: "South African", ng: "Nigerian", nz: "New Zealand" };
const PIPER_NAMES = { lessac: ["Lessac", "American woman, clear"], hfc_female: ["Hollis", "American woman, warm"], kristin: ["Kristin", "American woman, bright"], jenny_dioco: ["Jenny", "British woman, soft"],
  cori: ["Cori", "British woman, crisp"], amy: ["Amy", "American woman"], alba: ["Alba", "Scottish woman"], ljspeech: ["Linda", "American woman, a reader"], ryan: ["Ryan", "American man"], joe: ["Joe", "American man"],
  alan: ["Alan", "Scottish man"], northern_english_male: ["Harry", "Northern English man"], hfc_male: ["Hal", "American man, warm"], lessac_male: ["Lee", "American man"],
  emily: ["Emily", "woman"], sarah: ["Sarah", "woman"], lily: ["Lily", "woman"], jessica: ["Jessica", "woman"], olivia: ["Olivia", "woman"], alex: ["Alex", "man"], james: ["James", "man"], robert: ["Robert", "man"], sam: ["Sam", "man"], daniel: ["Daniel", "man"] };      // (these ten: Nessari Solo's, built into that app)
// How quickly a voice starts talking, ~01 (slowest) to ~99 (instant), to weigh against how it sounds. Rough, by
// kind: the phone's own offline voices are instant (96-99); its online ones go out to Google and back (45-62);
// natural voices are made on the phone a sentence at a time, smaller ones sooner (low ~40, medium ~25-32, high ~12).
const vhash = s => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
function voiceSpeed(v) { return v.localService === false ? 45 + vhash(v.voiceURI) % 18 : 96 + vhash(v.voiceURI) % 4; }
function piperSpeed(name) { const q = (String(name).match(/-(x_low|low|medium|high)$/) || [])[1] || "medium"; return { x_low: 48, low: 40, medium: 25 + vhash(name) % 8, high: 12 }[q]; }
const sp = n => "~" + String(Math.max(1, Math.min(99, n))).padStart(2, "0");
function voiceLabel(v) {
  const code = (String(v.voiceURI || v.name).match(/[a-z]{2}-[a-z]{2}-x-([a-z]{3})/i) || [])[1]?.toLowerCase(), known = code && VOICE_NAMES[code];
  const region = String(v.lang || "").split(/[-_]/)[1]?.toLowerCase(), accent = ACCENT[region] || v.lang || "";
  const g = known ? (known[1] === "m" ? "man" : "woman") : { male: "man", female: "woman" }[voiceGender(v)] || "voice";
  const where = v.localService === false ? "online, clearer" : "works offline";
  return known ? `${known[0]} ${sp(voiceSpeed(v))} · ${accent} ${g} · ${where}` : `${v.name.replace(/\s*\(.*\)\s*$/, "")} ${sp(voiceSpeed(v))} · ${accent} ${g === "voice" ? "" : g} · ${where}`.replace(/\s+·/g, " ·").replace(/·\s+·/, "·");
}
function piperLabel(name) {
  const key = String(name).replace(/^[a-z]{2}_[A-Z]{2}-/, "").replace(/-(x_low|low|medium|high)$/, ""), k = PIPER_NAMES[key];
  return `${k ? k[0] : key.replace(/_/g, " ")} ${sp(piperSpeed(name))} · ${k ? k[1] + " · " : ""}natural, offline`;
}
// the one list of voices: automatic, the natural ones, then the phone's (offline first, then online)
function fillVoicePicker(sel, value = voiceOf().uri) {
  if (!sel) return; sel.innerHTML = "";
  sel.append(new Option(`Automatic (${(figureOf() === "woman" || status.solo) && piperVoices().length && settings.engine !== "phone" ? "her natural voice" : "suits the figure"})  ·  ~NN: how fast it starts, 99 quickest`, ""));
  const group = (label, items) => { if (!items.length) return; const g = document.createElement("optgroup"); g.label = label; for (const [t, v] of items) g.append(new Option(t, v)); sel.append(g); };
  const fastFirst = (a, b) => (+(b[0].match(/~(\d\d)/) || [0, 0])[1]) - (+(a[0].match(/~(\d\d)/) || [0, 0])[1]) || a[0].localeCompare(b[0]);
  group("Natural voices (sound best; made on the phone, no internet)", piperVoices().map(n => [piperLabel(n), "piper:" + n]).sort(fastFirst));
  const en = voices.filter(v => /^en/i.test(v.lang || "") || v.voiceURI === value);
  const lab = vs => vs.map(v => [voiceLabel(v), v.voiceURI]).sort(fastFirst);
  group("Phone voices that work offline", lab(en.filter(v => v.localService !== false)));
  group("Phone voices that need the internet", lab(en.filter(v => v.localService === false)));
  sel.value = value; if (sel.value !== value) sel.value = "";
}
if ("speechSynthesis" in window) { speechSynthesis.onvoiceschanged = loadVoices; loadVoices(); }

// Each personality has its own voice: which of the phone's voices, how high, how fast. Unless one was chosen for
// it in the personality builder, a voice is picked to suit its figure: a man's for the old man, and so on. Which
// voices a phone has differs, and most don't say whether they're a man's or a woman's, so the names of the ones
// that are known are listed here; when none fits, it's the phone's usual voice, and the pitch and speed do the work.
const FIGURES = { woman: "Woman", oldman: "Old man", puppy: "Puppy", robot: "Robot" };
const FIGURE_OF = { nessari: "woman", gus: "oldman", sparky: "puppy", robot: "robot" };
const VOICE_OF = {
  woman:  { want: "female", pitch: 1,    rate: 1,    own: true },          // (hers is the voice chosen in Settings)
  oldman: { want: "male",   pitch: 0.88, rate: 0.84 },
  puppy:  { want: "female", pitch: 1.3,  rate: 1.15 },
  robot:  { want: "male",   pitch: 0.86, rate: 0.92, flat: true, accent: "en-gb" }
};
const SAMPLE_LINE = { woman: "This is how I sound.", oldman: "This is how I sound. Don't get used to it.", puppy: "This is how I sound! Do you like it? I like it!", robot: "This is how I sound. Voice check complete." };
function figureOf(p = personality) { return FIGURES[p?.figure] ? p.figure : FIGURE_OF[String(p?.name || "").toLowerCase().trim()] || "woman"; }
function voiceOf(p = personality) {
  const base = VOICE_OF[figureOf(p)], v = p?.voice || {};
  const oldStretch = [0.62, 1.6].includes(Number(v.pitch));                       // (the old, heavily stretched defaults: now gentler)
  return { ...base, uri: v.uri || "", style: v.style || "", pitch: clamp(oldStretch ? base.pitch : Number(v.pitch) || base.pitch, 0.3, 2), rate: clamp(Number(v.rate) || base.rate, 0.5, 2) };
}
const MALE_VOICE = /en-us-x-(?:iom|iol|tpd)|en-gb-x-(?:rjs|gbb|gbd)|en-au-x-(?:aub|aud)|en-in-x-(?:end|ene)|\b(?:david|mark|george|james|daniel|fred|alex|tom|guy|ryan|arthur|oliver|rishi|aaron)\b/i;
const FEMALE_VOICE = /en-us-x-(?:sfg|iob|iog|tpc|tpf)|en-gb-x-(?:gba|gbc|gbg|fis)|en-au-x-(?:aua|auc)|en-in-x-(?:ena|enc|ahp|cxx)|\b(?:zira|samantha|susan|hazel|karen|moira|tessa|victoria|fiona|aria|jenny|catherine|martha)\b/i;
function voiceGender(v) {
  const n = `${v?.name || ""} ${v?.voiceURI || ""}`;
  return /female|woman/i.test(n) ? "female" : /(?:^|[^a-z])(?:male|man)(?:[^a-z]|$)/i.test(n) ? "male" : MALE_VOICE.test(n) ? "male" : FEMALE_VOICE.test(n) ? "female" : "";
}
function autoVoice(vo, base) {
  if (vo.own) return base;
  const tag = v => String(v.lang || "").replace("_", "-").toLowerCase(), home = base ? tag(base) : (navigator.language || "en-US").toLowerCase();
  let best = null, top = 0;
  for (const v of voices) {
    if (!/^en/i.test(v.lang || "") || (v.localService === false && !navigator.onLine)) continue;
    const g = voiceGender(v);
    let sc = (g === vo.want ? 10 : g ? -10 : 0) + (tag(v) === (vo.accent || home) ? 4 : tag(v) === home ? 1 : 0) + (v.localService ? 2 : 0) - (base && v.voiceURI === base.voiceURI ? 3 : 0);
    if (sc > top) { top = sc; best = v; }
  }
  return best || base;
}
// who is speaking now: the voice, and what its pitch and speed are multiplied by
function personaVoice(p = personality) {
  const vo = voiceOf(p), base = voices.find(v => v.voiceURI === settings.voice) || null;
  let v = vo.uri ? voices.find(x => x.voiceURI === vo.uri) || null : null;
  if (!v) v = autoVoice(vo, base);
  if (v && v.localService === false && !navigator.onLine) v = voices.find(x => x.localService && x.lang === v.lang) || null;   // an online-only voice can't speak offline
  return { v, rate: vo.rate, pitch: vo.pitch, flat: !!vo.flat, chosen: !!(vo.uri && v && v.voiceURI === vo.uri) };
}

const VOICE_STYLES = {
  // Pitch is moved as little as possible: the phone makes a voice higher or lower by stretching the sound, and that's
  // what gives it the buzzy, processed, "through wax paper" edge. Speed is the voice's own and stays clean. Only the
  // cartoon ones (chipmunk, villain) shift the pitch hard, on purpose.
  normal: { rate: 1, pitch: 1 }, chipmunk: { rate: 1.35, pitch: 1.8, cartoon: true }, deep: { rate: 0.9, pitch: 0.88 },
  whisper: { rate: 0.9, pitch: 1, volume: 0.35 }, dramatic: { rate: 0.78, pitch: 0.95 }, fast: { rate: 1.6, pitch: 1 },
  slow: { rate: 0.7, pitch: 1 }, villain: { rate: 0.8, pitch: 0.6, cartoon: true }, excited: { rate: 1.2, pitch: 1.08 },
  // the cool, low-voiced anime girl he pictured for her: a little lower and calmer, smooth, still young. On her natural
  // voices the lower pitch is made the clean way (spoken a bit quicker, then played back slower by the same amount: no
  // stretching, no buzz); on the phone's voices it's only nudged, since there it can't be done cleanly.
  anime: { rate: 0.95, pitch: 0.97, shift: 0.955, calm: true }
};
// Android Chrome drops speech that starts right after cancel(), and cuts off long utterances,
// so text is spoken in sentence-sized pieces with a short gap after cancelling.
let speakToken = 0, speakingNow = [], ttsBrokenUntil = 0;
// Late at night in a quiet room she keeps her voice down; otherwise full volume.
const roomVolume = () => { const h = new Date().getHours(), lvl = window.Tricks?.earsLevel?.(); return (h >= 23 || h < 7) && lvl != null && lvl < 0.008 ? 0.6 : 1; };
// The phone's own text-to-speech (through Termux:API), for when Chrome's voice needs the internet or stays silent.
// the voice style in use: one asked for just now, else one set in Settings or by her, else the personality's own
const styleName = () => (typeof styleOnce !== "undefined" && styleOnce) || (settings.voiceStyle && settings.voiceStyle !== "normal" ? settings.voiceStyle : voiceOf().style) || "normal";
const curStyle = () => VOICE_STYLES[styleName()] || VOICE_STYLES.normal;
async function phoneVoice(text, vs = curStyle()) {
  const my = speakToken;
  talking = true; Face.setTalking(true);
  const kick = setInterval(() => { if (my === speakToken) Face.kick(); else { clearInterval(kick); fetch("/api/say/stop", { method: "POST" }).catch(() => {}); } }, 170);
  let ok = true;
  const pv = personaVoice();
  try { await api("/api/say", { method: "POST", body: JSON.stringify({ text, rate: clamp(settings.rate * vs.rate * pv.rate, 0.3, 3), pitch: clamp(settings.pitch * vs.pitch * pv.pitch, 0.1, 2) }) }); }
  catch (e) { ok = false; ttsBrokenUntil = 0; logEvent("error", { where: "phone voice", detail: e.message }); }   // no phone voice either: give Chrome's another go next time
  clearInterval(kick);
  return ok;
}
async function phoneSay(text, my, vs) {
  await phoneVoice(text, vs);
  if (my === speakToken) { talking = false; Face.setTalking(false); speakingNow = []; resumeListening(); }
}
// ---- her Piper voice ----
// A natural voice made on the phone (piper_tts.py on her server: espeak-ng for the sounds, a Piper voice model for the
// speech). Nessari speaks with it by default once a voice is installed (robot-piper); the others keep the phone's
// voices, and Settings > Voice and hearing can put everyone on it, or everyone back on the phone's voices. Each
// sentence is made while the one before is playing, and her mouth follows how loud the speech really is.
let piperBrokenUntil = 0, piperAudio = null;
const piperVoices = () => (status.piper || []);
// The personality's own voice decides: "piper:NAME" is a natural voice, any other choice is one of the phone's, and
// Automatic is her natural voice for Nessari (when one is installed) and the phone's for the others.
const wantsPiper = () => { const u = voiceOf().uri || ""; return u.startsWith("piper:") || (!u && settings.engine !== "phone" && (settings.engine === "piper" || status.solo || figureOf() === "woman")); };
const usePiper = () => piperVoices().length > 0 && Date.now() > piperBrokenUntil && !settings.muted && wantsPiper();
const piperVoice = () => { const u = voiceOf().uri || "", n = u.startsWith("piper:") ? u.slice(6) : settings.piperVoice;
  if (status.solo && !piperVoices().includes(n)) return piperVoices()[VOICE_OF[figureOf()].want === "male" ? 7 : 0];      // (Nessari Solo has a man's voice for the men too)
  return piperVoices().includes(n) ? n : (piperVoices().find(v => /lessac/.test(v)) || piperVoices()[0]); };
// Is the natural voice loaded right now? (The first load takes up to a minute on a warm phone: she doesn't make him
// wait for it. She speaks with the phone's voice meanwhile, and the natural one is ready by the next thing she says.)
let piperReadyAt = 0, piperWarming = 0;
async function piperReady() {
  if (Date.now() - piperReadyAt < 20000) return true;
  try { const r = await (await fetch("/api/tts/ready")).json(); if (r.ready) { piperReadyAt = Date.now(); return true; } } catch {}
  if (Date.now() - piperWarming > 30000) { piperWarming = Date.now(); fetch("/api/tts/warm", { method: "POST" }).catch(() => {}); }
  return false;
}
function stopPiper() { const a = piperAudio; piperAudio = null; if (a) { try { a.pause(); a.src = ""; } catch {} } }
{ const cancel = speechSynthesis.cancel.bind(speechSynthesis); speechSynthesis.cancel = () => { stopPiper(); cancel(); }; }   // (everything that stops her talking stops this too)
async function piperFetch(text, rate, vs = {}) {
  const r = await fetch("/api/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, voice: piperVoice(), rate, shift: vs.shift || 1, calm: !!vs.calm }) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || "HTTP " + r.status); }
  const buf = await r.arrayBuffer(), v = new DataView(buf), sr = v.getUint32(24, true) || 22050, n = Math.floor((buf.byteLength - 44) / 2), step = Math.round(sr * 0.08), env = [];
  for (let i = 0; i < n; i += step) { let s = 0; for (let k = i; k < Math.min(n, i + step); k += 4) { const x = v.getInt16(44 + k * 2, true) / 32768; s += x * x; } env.push(Math.sqrt(s / (step / 4))); }   // how loud, every 80 ms
  return { url: URL.createObjectURL(new Blob([buf], { type: "audio/wav" })), env };
}
function piperPlay(got, my, vs) {
  return new Promise(res => {
    if (my !== speakToken) { URL.revokeObjectURL(got.url); return res(); }
    const a = piperAudio = new Audio(got.url);
    a.volume = Math.min(1, (vs.volume ?? 1) * (settings.volume ?? 1) * roomVolume());
    if (vs.cartoon) { a.preservesPitch = false; a.playbackRate = clamp(1 + (vs.pitch - 1) * 0.3, 0.75, 1.35); }   // (only the cartoon styles, chipmunk and villain: anything else would muddy a natural voice)
    const peak = Math.max(0.02, ...got.env) * 0.35;
    const kick = setInterval(() => { if (my !== speakToken || piperAudio !== a) return; if ((got.env[Math.floor(a.currentTime / 0.08)] || 0) > peak) Face.kick(); }, 70);
    const done = () => { clearInterval(kick); URL.revokeObjectURL(got.url); if (piperAudio === a) piperAudio = null; res(); };
    a.onended = done; a.onerror = done; a.onpause = () => { if (piperAudio !== a) done(); };
    a.play().catch(e => { logEvent("error", { where: "piper voice", detail: "couldn't play: " + e.message }); done(); });
  });
}
// The sentences, one after another, the next one made while this one plays. False: Piper failed (she says the rest
// with the phone's voice, and stays with it for ten minutes).
async function piperSpeak(parts, my, vs, pv) {
  const rate = clamp(settings.rate * vs.rate * pv.rate, 0.5, 2);
  let next = piperFetch(parts[0].trim(), rate, vs);
  for (let i = 0; i < parts.length; i++) {
    let got; try { got = await next; } catch (e) {
      // One sentence in the phone's voice, then the natural voice again: only a voice that isn't there at all keeps her off it longer.
      const gone = /No Piper voice|404/.test(e.message); piperBrokenUntil = Date.now() + (gone ? 5 * 60000 : 30000);
      logEvent("error", { where: "piper voice", detail: e.message + (gone ? "; the phone's voice for 5 minutes" : "; the phone's voice for this sentence") }); return parts.slice(i).join(" "); }
    piperReadyAt = Date.now();
    if (i + 1 < parts.length) next = piperFetch(parts[i + 1].trim(), rate, vs); next?.catch?.(() => {});
    if (my !== speakToken) { URL.revokeObjectURL(got.url); return true; }
    window.speakIndex = i; window.speakChar = 0; try { window.Behaviors?.onSentence(parts[i].trim(), i, parts.length); } catch {}
    await piperPlay(got, my, vs);
    if (my !== speakToken) return true;
  }
  return true;
}
function speak(text) {
  return new Promise(async resolve => {
    $("#said").textContent = text;
    if (!("speechSynthesis" in window) || !text) return resolve();
    const my = ++speakToken;
    speechSynthesis.cancel();
    if (settings.muted) { Face.setTalking(true); setTimeout(() => { if (my === speakToken) Face.setTalking(false); resolve(); }, Math.min(8000, 300 + text.length * 45)); return; }
    await sleep(80);
    const parts = String(text).match(/[^.!?…]+[.!?…]*["')\]]*\s*/g)?.reduce((acc, p) => {
      if (acc.length && (acc[acc.length - 1] + p).length < 170) acc[acc.length - 1] += p; else acc.push(p); return acc;
    }, []) || [text];
    const pv = personaVoice(), v = pv.v;
    const vs = curStyle();
    stopListening(true);
    if (usePiper() && (await piperReady() || status.solo)) {              // (Nessari Solo's voice is part of the app: worth the second or two it takes to load)
      talking = true; window.Face?.setTalking(true);
      const r = await piperSpeak(String(text).match(/[^.!?…]+[.!?…]*["')\]]*\s*/g)?.filter(x => x.trim()) || [text], my, vs, pv);   // (a sentence at a time: she starts sooner)
      if (r === true) { if (my === speakToken) { talking = false; window.Face?.setTalking(false); speakingNow = []; resumeListening(); } return resolve(); }
      if (my !== speakToken) return resolve();
      text = r; parts.splice(0, parts.length, r);                                        // (Piper failed: the rest in the phone's voice, below)
    }
    if (Date.now() < ttsBrokenUntil) { await phoneSay(text, my, vs); return resolve(); }
    let started = false;
    const fallBack = async why => {                       // Chrome's voice failed: say it with the phone's own voice instead
      if (my !== speakToken || ttsBrokenUntil > Date.now()) return;
      ttsBrokenUntil = Date.now() + 10 * 60000; logEvent("error", { where: "speech", detail: "Chrome's voice failed (" + why + "); using the phone's own voice for a while" });
      speechSynthesis.cancel();
      const rest = speakingNow.slice(window.speakIndex || 0).map(u => u.text).join(" ") || text;
      await phoneSay(rest, my, vs); resolve();
    };
    talking = true; window.Face?.setTalking(true);
    const finish = () => { if (my !== speakToken) return resolve(); talking = false; window.Face?.setTalking(false); speakingNow = []; resumeListening(); resolve(); };
    speakingNow = parts.map(p => {
      const u = new SpeechSynthesisUtterance(p.trim());
      if (v) u.voice = v;
      u.rate = clamp(settings.rate * vs.rate * pv.rate, 0.3, 3);
      u.pitch = clamp(settings.pitch * vs.pitch * pv.pitch, 0, 2);
      if (!pv.flat) u.rate = clamp(u.rate * (mood === "excited" ? 1.06 : mood === "sad" ? 0.94 : 1), 0.3, 3);   // (mood moves her speed, not her pitch: a moved pitch sounds processed; the robot stays flat)
      u.volume = (vs.volume ?? 1) * (settings.volume ?? 1) * roomVolume();
      u.onboundary = e => { window.Face?.kick(); window.speakChar = e.charIndex; };   // each spoken word pulses the mouth
      u.onstart = () => { started = true; window.speakIndex = speakingNow.indexOf(u); window.speakChar = 0; try { window.Behaviors?.onSentence(u.text, speakIndex, speakingNow.length); } catch {} };
      return u;
    });                                                  // kept in a list so Chrome can't garbage-collect them mid-sentence
    speakingNow[speakingNow.length - 1].onend = finish;
    speakingNow.forEach(u => { u.onerror = e => {
      if (/network|synthesis-unavailable|synthesis-failed|voice-unavailable|language-unavailable/.test(e.error)) return fallBack(e.error);
      if (e.error !== "interrupted" && e.error !== "canceled") logEvent("error", { where: "speech", detail: e.error }); finish(); }; speechSynthesis.speak(u); });
    setTimeout(() => { if (my === speakToken && !started && talking && !speechSynthesis.speaking) fallBack("never started"); }, 3500);
    // safety: if the speech engine never reports back, don't leave her stuck "talking"
    setTimeout(() => { if (my === speakToken && talking && !speechSynthesis.speaking) finish(); }, 4000 + text.length * 120);
  });
}

/* ================= voice in ================= */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const inApp = !!window.NessariApp;                       // running inside her own Android app (see native.js), not a browser
const HOST = inApp ? "Android" : "Chrome";               // who hands out the microphone and camera
const offScreenEars = () => inApp && settings.offListen !== false;   // her app can listen with the screen off; a browser can't
let rec = null, listening = false, pausedForSpeech = false;

// The keyboard's voice typing (the microphone key on the keyboard) is another app asking for the microphone. While
// her ears hold it open, Android gives that app silence: it heard nothing at all. So while one of her text boxes has
// the keyboard up, she lets go of the microphone, and takes it back a moment after the keyboard goes.
const isTextBox = el => !!el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && /^(text|search|url|email|number|tel|password|)$/i.test(el.type || "")) || el.isContentEditable);
window.micLent = false;
function lendMic(on) {
  if (window.micLent === on) return;
  window.micLent = on;
  if (on) {
    if (window.Hearing?.active) Hearing.stop();
    if (rec) { try { rec.abort(); } catch {} }
    window.Tricks?.earsStop();
    logEvent("auto", { where: "ears", detail: "lent the microphone to the keyboard" });
  } else setTimeout(() => {
    if (window.micLent) return;
    if (settings.listen === "always" && !listenPaused) startListening(); else window.Tricks?.earsStart();
  }, 700);
}
document.addEventListener("focusin", e => { if (isTextBox(e.target)) lendMic(true); });
document.addEventListener("focusout", e => { if (!isTextBox(e.relatedTarget)) lendMic(false); });   // (at once: a tap on the talk circle is what took the focus)
// Android's Back closes the keyboard without taking the focus off the box: when the screen grows back to its full
// height with the microphone still lent, the box lets go, so she isn't left deaf with no keyboard up.
let fullH = 0, fullW = 0, kbTimer = 0;
const kbCheck = () => {
  const h = Math.round(window.visualViewport?.height || window.innerHeight);
  if (window.innerWidth !== fullW) { fullW = window.innerWidth; fullH = h; }                 // (turned on its side: a new full height)
  else if (h > fullH) fullH = h;
  clearTimeout(kbTimer);
  kbTimer = setTimeout(() => { if (window.micLent && fullH - Math.round(window.visualViewport?.height || window.innerHeight) < 120 && isTextBox(document.activeElement)) document.activeElement.blur(); }, 500);
};
window.addEventListener("resize", kbCheck); window.visualViewport?.addEventListener("resize", kbCheck); kbCheck();

let hearingHelpShown = false;
function startListening() {
  if (window.micLent) return;                            // the keyboard has the microphone (lendMic)
  // No internet (or set to offline): listen with the phone's own recognizer instead of Chrome's online one.
  if (window.Hearing?.useOffline()) { if (!Hearing.active) Hearing.start({ oneShot: settings.listen !== "always" }); return; }
  if (document.hidden && !offScreenEars()) return;       // off screen Chrome refuses the microphone; the watchdog starts her again when she's back (her own app keeps it)
  if (perms.mic === "denied") { updatePermBtn(); return; }   // blocked in Chrome: asking again only fails; the button on her face says how to fix it
  if (window.Hearing?.active) Hearing.stop();
  window.Tricks?.earsStop();
  if (!SR) { transcriptLine("act", "Speech recognition isn't available in this browser. Type to me in the box under my face."); return; }
  if (listening) return;
  rec = new SR();
  srEventAt = Date.now();
  rec.onstart = rec.onaudiostart = rec.onsoundstart = rec.onspeechstart = () => { srEventAt = Date.now(); };
  rec.lang = "en-US";
  rec.interimResults = true;
  rec.continuous = settings.listen === "always";
  rec.onresult = ev => {
    let interim = "", final = "", conf = 1;
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      if (r.isFinal) { final += r[0].transcript; if (r[0].confidence > 0) conf = Math.min(conf, r[0].confidence); } else interim += r[0].transcript;
    }
    srEventAt = Date.now(); srFails = 0; hearState.lastHeardAt = Date.now(); window.onMicResult(true);
    $("#heard").textContent = (final || interim).trim();
    if (interim.trim()) window.Mind?.onUserSpeaking(interim);       // nods and little reactions while he talks
    if (final.trim()) onHeard(final.trim(), conf);
  };
  let netFail = false;
  rec.onerror = ev => {
    srEventAt = Date.now();
    if (ev.error !== "no-speech" && ev.error !== "aborted") {
      logEvent("error", { where: "hearing", detail: ev.error + (inApp && ev.message ? " (" + ev.message.trim() + ")" : "") });
      hearState.lastError = ev.error; hearState.lastErrorAt = Date.now(); srFails++;
      // Don't fail silently: say what's wrong where he can see it.
      $("#heard").textContent = "(can't listen: " + (SR_WHY[ev.error] || ev.error) + ")";
      // Her own app tries the phone's other speech services first (it moves on by itself after two failures in a row).
      const giveUp = !inApp || srFails >= 6;
      if (ev.error === "not-allowed") {
        // The microphone itself opens fine (she hears bangs), so it's Google's speech service that's refused it.
        if (perms.micOk) { if (giveUp) { window.srBroken = true; perms.srBlocked = true; updatePermBtn(); if (window.Hearing?.available()) netFail = true; } }
        else window.onMicResult(false, { name: "NotAllowedError" });
      }
      // Any real failure of Google's recognizer: carry on with the phone's own hearing if it's installed.
      if (giveUp && ev.error !== "network" && ev.error !== "service-not-allowed" && window.Hearing?.available()) { netFail = true; Hearing.preferOffline(10); }
    }
    if (ev.error === "network" || ev.error === "service-not-allowed") {       // Chrome's recognizer needs the internet
      netFail = true; srNetFailAt = Date.now();
      if (window.Hearing?.available()) Hearing.preferOffline(5);
      else if (!hearingHelpShown) {
        hearingHelpShown = true;
        const msg = status.solo ? "My hearing isn't answering. Close the app and open it again. Until then, type to me in the box under my face." : "I can't hear you without internet yet. In Termux run robot-hearing-setup once (needs internet that one time). Until then, type to me in the box under my face.";
        transcriptLine("act", msg); $("#said").textContent = msg;
      }
    }
  };
  rec.onend = () => {
    setTimeout(() => { if (!listening) window.Tricks?.earsStart(); }, 900);
    listening = false; setFaceState("listening", false); $("#micBtn").classList.remove("live");
    if (netFail && window.Hearing?.available()) { setTimeout(startListening, 300); return; }      // carry on listening, offline
    if (netFail) { if (settings.listen === "always") setTimeout(startListening, 20000); return; }  // don't hammer a dead connection
    if (settings.listen === "always" && !pausedForSpeech && !talking && !listenPaused) setTimeout(startListening, 300);
  };
  try { rec.start(); listening = true; setFaceState("listening", true); $("#micBtn").classList.add("live"); }
  catch (e) { logEvent("error", { where: "hearing", detail: "couldn't start: " + e.message }); hearState.lastError = e.message; $("#heard").textContent = "(can't listen: " + e.message + ")"; }
}
// What went wrong with listening, in words (shown under her face and on the Status tab).
const SR_WHY = {
  "not-allowed": inApp ? "the phone's speech service isn't allowed to use the microphone" : "Google's speech service (or Chrome) isn't allowed to use the microphone",
  "audio-capture": "the microphone is busy or didn't open",
  "network": "Google's speech service needs the internet",
  "service-not-allowed": "Google's speech service isn't available right now",
  "language-not-supported": "Google's speech service doesn't have English installed",
  "bad-grammar": "speech service error"
};
// lastHeardAt: any words at all (the TV counts). lastForMeAt: words that were actually for her; the camera's attention keys off this one.
const hearState = { lastError: "", lastErrorAt: 0, lastHeardAt: 0, lastForMeAt: 0 };
let srEventAt = 0, srFails = 0, listenPaused = false;
// ---- is Chrome letting her use the microphone and camera? ----
// Chrome keeps a yes/no/ask-me for each, per site. If it's "no" (blocked) nothing she does can open them, and if
// it's "ask" Chrome only asks after a tap. So she checks, and when she can't hear or see she puts a button on
// her face that either asks (one tap) or explains exactly where the block is.
const perms = { mic: "unknown", cam: "unknown", micFail: false, camFail: false, micOk: false, camOk: false, logged: "" };   // micOk/camOk: it really opened, whatever Chrome reports
async function checkPerms() {
  for (const [k, name] of [["mic", "microphone"], ["cam", "camera"]]) {
    try { const st = await navigator.permissions.query({ name }); perms[k] = st.state; st.onchange = () => { perms[k] = st.state; permsChanged(); }; } catch {}
  }
  permsChanged();
}
function permsChanged() {
  if (inApp) { if (perms.mic === "granted") { perms.micOk = true; perms.micFail = false; } if (perms.cam === "granted") { perms.camOk = true; perms.camFail = false; } }
  const now = `microphone ${perms.mic}, camera ${perms.cam}`;
  if (now !== perms.logged) {
    const before = perms.logged; perms.logged = now;
    logEvent(perms.mic === "denied" || perms.cam === "denied" ? "error" : "auto", { where: "ears", detail: HOST + "'s permissions for her " + (inApp ? "app: " : "page: ") + now });
    // just allowed: open what was waiting on it
    if (before && !document.hidden) {
      if (perms.mic === "granted") { perms.micFail = false; if (settings.listen === "always" && !listenPaused) startListening(); else window.Tricks?.earsStart(); }
      if (perms.cam === "granted") { perms.camFail = false; if (settings.track && !trackTimer) startTracking(); }
    }
  }
  updatePermBtn();
}
// the microphone opened (or was refused) just now
window.onMicResult = (ok, e) => {
  if (ok) { if (perms.micFail || !perms.micOk) { perms.micFail = false; perms.micOk = true; updatePermBtn(); } return; }
  if (e?.name === "NotAllowedError" && !document.hidden) { perms.micFail = true; perms.micOk = false; checkPerms(); }
};
function updatePermBtn() {
  const wantCam = settings.track || settings.vision, btn = $("#permBtn"); if (!btn) return;
  const blocked = [perms.mic === "denied" && "microphone", wantCam && perms.cam === "denied" && "camera"].filter(Boolean);
  const ask = [perms.mic === "prompt" && !perms.micOk && "hear", wantCam && perms.cam === "prompt" && !perms.camOk && "see"].filter(Boolean);
  // Chrome says yes but opening it was refused anyway: the block is in Android's settings for Chrome
  const android = [perms.mic === "granted" && perms.micFail && "microphone", perms.cam === "granted" && perms.camFail && "camera"].filter(Boolean);
  btn.classList.toggle("ask", !blocked.length && !android.length);
  if (!blocked.length && !android.length && !ask.length && perms.srBlocked) {
    btn.hidden = false; btn.dataset.kind = "google"; btn.dataset.what = "microphone"; btn.classList.remove("ask");
    const whose = inApp ? "The phone's speech service is" : "Google's speech service is";
    btn.textContent = window.Hearing?.available() ? whose + " refused the microphone, so I'm using my own offline hearing. Tap for the fix." : whose + " refused the microphone. Tap for the fix.";
  }
  else if (blocked.length) { btn.hidden = false; btn.dataset.kind = "blocked"; btn.dataset.what = blocked.join(" and "); btn.textContent = `${HOST} is blocking my ${blocked.join(" and ")}. Tap here to fix it.`; }
  else if (android.length) { btn.hidden = false; btn.dataset.kind = "android"; btn.dataset.what = android.join(" and "); btn.textContent = `Android isn't letting Chrome use the ${android.join(" and ")}. Tap here to fix it.`; }
  else if (ask.length) { btn.hidden = false; btn.dataset.kind = "ask"; btn.textContent = `Tap here so I can ${ask.join(" and ")} you`; }
  else btn.hidden = true;
}
async function askPerms() {
  const wantCam = settings.track || settings.vision;
  const want = { audio: perms.mic !== "granted", video: wantCam && perms.cam !== "granted" };
  if (!want.audio && !want.video) want.audio = true;
  try { const st = await navigator.mediaDevices.getUserMedia(want); st.getTracks().forEach(t => t.stop()); perms.micFail = perms.camFail = false; if (want.audio) perms.micOk = true; if (want.video) perms.camOk = true; }
  catch (e) { logEvent("error", { where: "ears", detail: "asked for permission and was refused: " + e.message }); }
  await checkPerms();
  if (perms.mic === "granted" || perms.micOk) { if (settings.listen === "always" && !listenPaused) startListening(); else window.Tricks?.earsStart(); }
  if ((perms.cam === "granted" || perms.camOk) && settings.track && !trackTimer) startTracking();
  updatePermBtn();
}
function showPermHelp(kind, what) {
  if (inApp && kind !== "google") {                       // in her own app there is one switch, in Android's settings for her
    $("#permHelpTitle").textContent = `Android is blocking my ${what}`;
    $("#permHelpBody").innerHTML = `<p>Android has my ${what} switched off, and it won't ask again by itself.</p>
       <ol><li>Tap <b>Open my settings</b> below.</li><li>Tap <b>Permissions</b>, then <b>Microphone</b> &gt; <b>Allow only while using the app</b>. Do the same for <b>Camera</b>.</li>
       <li>Also check the quick panel (swipe down from the top twice): <b>Mic access</b> and <b>Camera access</b> must not be switched off.</li>
       <li>Come back to me. I notice by myself.</li></ol><p><button id="permOpen">Open my settings</button></p>`;
    $("#permOpen").onclick = () => window.NessariApp.openSettings();
    $("#permHelp").hidden = false; return;
  }
  $("#permHelpTitle").textContent = kind === "google" ? "Google's speech service can't use the microphone" : kind === "android" ? `Android isn't letting Chrome use the ${what}` : `Chrome is blocking my ${what}`;
  $("#permHelpBody").innerHTML = kind === "google"
    ? `<p>My microphone works (I hear bangs and knocks), but turning speech into words is done by the <b>Google</b> app, and Android refused it the microphone. Until it's fixed I use the phone's own hearing, which is slower but needs nothing from Google.</p>
       <ol><li>Open the phone's <b>Settings</b> &gt; <b>Apps</b> &gt; <b>Google</b> &gt; <b>Permissions</b> &gt; <b>Microphone</b> &gt; <b>Allow only while using the app</b>.</li>
       <li>If the Google app is switched off ("Disabled"), tap <b>Enable</b>.</li>
       <li>Also check <b>Settings</b> &gt; <b>Apps</b> &gt; <b>Speech Recognition &amp; Synthesis</b> (also called Speech Services by Google) has the microphone too.</li>
       <li>Come back here and tap the button below.</li></ol>` + (inApp ? `<p style="opacity:.75">Or pick a different speech service in Settings &gt; Voice and hearing.</p>` : "")
    : kind === "android"
    ? `<p>Chrome says I'm allowed, but Android refused when I tried. The switch is in Android's settings for the Chrome app:</p>
       <ol><li>Open the phone's <b>Settings</b> &gt; <b>Apps</b> &gt; <b>Chrome</b> &gt; <b>Permissions</b>.</li>
       <li>Tap <b>Microphone</b> and choose <b>Allow only while using the app</b>. Do the same for <b>Camera</b>.</li>
       <li>Also check the quick panel (swipe down from the top twice): <b>Mic access</b> and <b>Camera access</b> must not be switched off.</li>
       <li>Come back here and tap the button below.</li></ol>`
    : `<p>Chrome has this site set to "blocked", so I can't even ask. To unblock it:</p>
       <ol><li>In Chrome, tap the <b>three dots</b> (top right) &gt; <b>Settings</b> &gt; <b>Site settings</b>.</li>
       <li>Tap <b>Microphone</b>. Under "Blocked", tap <b>127.0.0.1:3000</b> and choose <b>Allow</b>. Do the same under <b>Camera</b>.</li>
       <li>If I'm installed as an app and there are no three dots: press and hold my icon on the home screen &gt; the <b>(i)</b> &gt; <b>Site settings</b>.</li>
       <li>Come back here and tap the button below.</li></ol>
       <p style="opacity:.75">When Chrome asks, pick <b>Allow while visiting the site</b>. "Only this time" runs out and I go deaf again.</p>`;
  $("#permHelp").hidden = false;
}
$("#permBtn").onclick = () => { const b = $("#permBtn"); if (b.dataset.kind === "ask") askPerms(); else showPermHelp(b.dataset.kind, b.dataset.what); };
$("#permClose").onclick = () => { $("#permHelp").hidden = true; if (perms.srBlocked) { perms.srBlocked = false; updatePermBtn(); } };   // (told once; she carries on with her own hearing)
$("#permRetry").onclick = async () => {
  $("#permHelp").hidden = true;
  if (perms.srBlocked) { perms.srBlocked = false; window.srBroken = false; srFails = 0; if (window.Hearing) { Hearing.forcedUntil = 0; if (Hearing.active && settings.hearing !== "offline") Hearing.stop(); } updatePermBtn(); if (settings.listen === "always") startListening(); return; }
  if (inApp) { window.NessariApp.askPerms(true, !!(settings.track || settings.vision)); return; }   // Android answers at once if it's still blocked, and asks if it no longer is
  await checkPerms(); if (perms.mic !== "denied" && perms.cam !== "denied") await askPerms();
};

// ---- the hearing test: five seconds of whatever the microphone hears, measured and put into words ----
// For when she reacts to noises but not to speech: it shows whether speech is loud enough to be noticed at all,
// and whether the phone's own hearing can turn it into words. The result also goes in the log for the check-up.
window.hearingTest = async () => {
  const out = [], say = t => { out.push(t); $("#said").textContent = t; };
  if (!window.Hearing) return "FAILED: her hearing isn't loaded.";
  if (document.hidden) return "FAILED: her page has to be on the screen for this.";
  stopListening(); if (rec && listening) { try { rec.abort(); } catch {} }
  await sleep(400);
  if (!(await Tricks.earsStart(true))) return "FAILED: the microphone didn't open (" + (perms.mic === "denied" ? "Chrome has it blocked" : "see the button on her face") + ").";
  $("#said").textContent = "Hearing test: say a sentence now, at your normal distance. Five seconds.";
  Abilities.sfx?.("boop"); await sleep(700);
  const c = await Hearing.capture(5);
  const pct = c.total ? Math.round(c.heard / c.total * 100) : 0;
  say(`Microphone: quiet moments ${c.quiet.toFixed(4)}, your voice about ${c.loud.toFixed(4)} (peak ${c.peak.toFixed(4)}). She notices sound above ${c.trigger.toFixed(4)}; ${pct}% of the five seconds was above that.`);
  let verdict;
  if (!c.total) verdict = "No sound arrived from the microphone at all.";
  else if (c.loud <= c.trigger) verdict = "Your voice wasn't louder than the room, so she wouldn't have noticed anyone talking. Try closer to the phone, and tell me these numbers.";
  else verdict = "Your voice stood out from the room, so she would have noticed it.";
  let heard = "";
  if (status.hearing === "ready" || status.hearing === "slow") {
    try { const r = await Hearing.transcribe(c.blocks, c.rate); heard = r.text; out.push(r.text ? `The phone's own hearing wrote: "${r.text}" (took ${(r.ms / 1000).toFixed(1)} s).` : `The phone's own hearing found no words in it (took ${(r.ms / 1000).toFixed(1)} s).`); }
    catch (e) { out.push("The phone's own hearing failed: " + e.message); }
  } else out.push("The phone's own hearing isn't installed (robot-hearing-setup).");
  out.push(verdict);
  const text = out.join(" ");
  logEvent("auto", { where: "ears", detail: "HEARING TEST: " + text });
  transcriptLine("act", text); $("#said").textContent = heard ? `I heard: "${heard}"` : verdict;
  if (settings.listen === "always" && !listenPaused) setTimeout(startListening, 800);
  return text;
};
checkPerms();

// Always-listening has to survive anything that knocks the recognizer over (another sound taking the audio focus,
// the screen going off and on, a recognizer that just stops). Every couple of seconds: if she's meant to be
// listening and isn't, start again.
let listenIdleSince = 0, srNetFailAt = 0;
setInterval(() => {
  // Chrome's recognizer sometimes just goes dead: it says it's listening and never reports anything again. If it has
  // been silent for half a minute (it normally reports something every few seconds), drop it so it can be restarted.
  if (listening && !window.Hearing?.active && !talking && Date.now() - srEventAt > 30000) {
    logEvent("error", { where: "hearing", detail: "the recognizer went dead (no sign of life for 30 s); restarting it" });
    try { rec.onend = null; rec.abort(); } catch {}
    listening = false; setFaceState("listening", false); $("#micBtn").classList.remove("live");
    if (++srFails >= 2 && window.Hearing?.available()) Hearing.preferOffline(10);
    if (settings.listen !== "always") return;
  }
  if (settings.listen !== "always" || (document.hidden && !offScreenEars()) || listenPaused) { listenIdleSince = 0; return; }
  // (Not held back while she's thinking: an offline answer can take half a minute, and she should hear "stop" or a new question meanwhile.)
  if (listening || window.Hearing?.active || talking || (typeof recording !== "undefined" && recording)) { listenIdleSince = 0; return; }
  if (!listenIdleSince) { listenIdleSince = Date.now(); return; }
  if (Date.now() - listenIdleSince < 3000 || Date.now() - srNetFailAt < 20000) return;
  listenIdleSince = 0; pausedForSpeech = false;
  logEvent("auto", { detail: "she'd stopped listening; started again" });
  startListening();
}, 1500);
function stopListening(forSpeech = false) {
  if (window.Hearing?.active) { if (!forSpeech) Hearing.stop(); return; }   // offline hearing ignores her own voice by itself
  pausedForSpeech = forSpeech;
  if (rec && listening) { try { rec.abort(); } catch {} }
}
function resumeListening() {
  if (pausedForSpeech && settings.listen === "always") { pausedForSpeech = false; setTimeout(startListening, 250); }
  pausedForSpeech = false;
}
let styleOnce = null;                                    // a voice style for just the next reply (whisper back to a whisper)
// Listening all the time, she hears everything in the room: a video, the TV, people talking to each other. She
// used to hand every sentence of it to her brain, which is how a video about bike bearings got a running commentary
// and the phone cooked. Now she answers what is meant for her:
//   her name is in it, or someone is looking at her, or it's one of the next two things said right after she
//   answered him (so a conversation doesn't need her name every time).
const convo = { open: false, follows: 0, asked: false, chain: 0 };
const lookedAtMe = () => { const V = window.Vision; return !!(V?.available && settings.vision && V.faces > 0 && (V.lookingAtMe || performance.now() - (V.lookedAt || -1e9) < 4000)); };
// After she answers, the next three things said within 25 seconds are taken as his. When she's just asked him a
// question, his answer has 45 seconds and doesn't use one of the three up. Ten in a row at most without her name
// or a look, so a TV can't keep her going all evening.
const followingUp = () => convo.open && convo.chain < 10 && (convo.asked ? Date.now() - (window.lastSpokeAt || 0) < 45000 : convo.follows < 3 && Date.now() - (window.lastSpokeAt || 0) < 25000);
function meantForMe(text, how = {}) {
  if (settings.attend === "all") return "all";
  if (window.Quick?.ringing && Quick.isAck(text)) return "alarm";          // "okay", "stop", "snooze" while something is ringing
  if (window.Quick?.expects(text)) return "expected";                     // "next" in a walkthrough, "pause" while music plays, the memo he's dictating
  if (window.Dark?.saysName(text)) { convo.open = true; convo.follows = 0; convo.chain = 0; return "name"; }
  if (settings.attend !== "addressed") { convo.open = false; return ""; }       // "Only her name": nothing else counts
  // Someone looking at her: theirs to say, unless she watched their mouth stay shut the whole time it was being said
  // (he's looking at her while the TV talks).
  const seen = !document.hidden && settings.vision && window.Vision?.available && Vision.faces > 0;
  const moved = seen && how.t0 && Vision.mouthMoved ? Vision.mouthMoved(how.t0, how.t1) : null;
  if (moved === false) how.shut = true;
  if (!document.hidden && lookedAtMe() && moved !== false) { convo.open = true; convo.follows = 0; convo.chain = 0; return "look"; }
  if (followingUp() && moved !== false) { if (!convo.asked) convo.follows++; convo.chain++; return "follow"; }
  convo.open = false; return "";
}
// (for her hearing: when only her name could make a sentence hers, a long one needn't be worked out to the end)
window.onlyMyNameCounts = () => !window.Quick?.wantsAll() && settings.listen === "always" && settings.attend !== "all" && !settings.wake.trim() && !micGreen() && (settings.attend !== "addressed" || (!(!document.hidden && lookedAtMe()) && !followingUp()));
function onHeard(text, conf = 1, how = {}) {
  try { text = window.HearFix ? HearFix.fix(text) : text; } catch {}                       // words her hearing gets wrong (hearfix.js)
  if (window.Dark?.teaching?.(text)) { micOnce = micKeep = 0; paintMic(); return; }       // a sample of how he says her name
  if (micGreen()) { micOnce = micKeep = 0; how = { ...how, direct: true }; paintMic(); }      // green: this one is hers, whatever it is
  // Watching the room (watch.js): what's said is written down, not answered. "I'm back" (or her name) gets through.
  if (window.Watch?.on && !how.direct && !Watch.isStop(text) && !window.Dark?.saysName(text) && !(window.Quick?.ringing && Quick.isAck(text))) { Watch.heard(text); return; }
  if (settings.listen === "always" && !settings.wake.trim() && !how.direct && !(window.Watch?.on && Watch.isStop(text))) {
    const why = meantForMe(text, how);
    if (!why) { logEvent("auto", { where: "ears", detail: `heard, but not said to her${how.shut ? " (he was looking, but his mouth didn't move)" : ""}: ` + text.slice(0, 80) }); return; }
  }
  if (settings.listen === "always" && settings.wake.trim()) {
    const w = settings.wake.trim().toLowerCase();
    const i = text.toLowerCase().indexOf(w);
    if (i < 0) return;
    text = text.slice(i + w.length).replace(/^[\s,.!?]+/, "") || "hey";
  }
  if (settings.listen === "push" && !document.hidden) stopListening();
  hearState.lastForMeAt = Date.now();                 // it got past every gate above: this was said to her
  // unsure speech recognition: tell her, so she can check instead of guessing
  styleOnce = how.quiet ? "whisper" : null;
  let note = how.quiet ? "\n(he whispered that: answer quietly and briefly)" : how.noisy ? "\n(the room is noisy right now: keep it short and clear)" : "";
  // Was that even said to her? If she can see people and none of them was facing her or moving their lips, maybe not.
  const Vn = window.Vision;
  if (settings.listen === "always" && !settings.wake.trim() && Vn?.available && settings.track && Vn.faces > 0 && !Vn.lookingAtMe && !(performance.now() - (Vn.mouthMovedAt || 0) < 3000)
      && !window.Dark?.saysName(text))
    note += "\n(nobody you can see was facing you or moving their lips when you heard that: it may not have been meant for you, or it came from a TV. If it doesn't sound like it's for you, reply with only [quiet].)";
  ask(text, { heard: true, hint: (conf < 0.55 ? `\n(speech recognition was unsure about that: ${Math.round(conf * 100)}% confident)` : "") + note });
}
// ---- the talk circle ----
//   grey    not listening. She answers nothing that's said (typing still works).
//   purple  always listening. She answers what starts with (or contains) her name, and nothing else, apart from an
//           answer she's waiting for: yes or no to something she asked, "okay" to a ringing timer, "next" in a walkthrough.
//   green   listening for the next thing said, whatever it is, no name needed. Then back to what it was.
// Tap: listen to the next thing (green). Double tap, or hold: always listening on or off (purple / grey).
let micOnce = 0;                                         // until this moment, the next thing she hears is hers whatever it is
// Listen to the next thing said, whatever it is (green), for something she has just asked for.
window.listenForNext = (ms = 15000) => {
  if (settings.listen === "always") { micKeep = 0; micOnce = Date.now() + ms; try { window.Hearing?.flush?.(); } catch {} if (!listening && !window.Hearing?.active) startListening(); }
  else if (!listening && !window.Hearing?.active) startListening();
  paintMic();
};
// Working out what he said takes her several seconds after he stops. Green used to run out by the clock while she
// was still doing that, so his sentence arrived "too late" and was dropped for not having her name in it. Now, once
// he starts talking while she's green, she stays green until that sentence has been dealt with.
let micKeep = 0;
const micGreen = () => micOnce > Date.now() || micKeep > Date.now();
window.onSpeechStart = () => { if (micOnce > Date.now()) micKeep = Date.now() + 60000; };
window.onSpeechNothing = () => { if (micKeep) { micKeep = 0; if (settings.listen === "always") micOnce = Date.now() + 8000; paintMic(); } };   // a cough, not words: she's still waiting for him
const micMode = () => micGreen() || (settings.listen !== "always" && (listening || window.Hearing?.active)) ? "once" : settings.listen === "always" ? "always" : "off";
function paintMic() {
  const b = $("#micBtn"), m = micMode(); if (b.dataset.mode === m) return;
  b.dataset.mode = m; b.classList.toggle("always", m === "always"); b.classList.toggle("once", m === "once");
  b.setAttribute("aria-label", m === "always" ? "Always listening for her name. Tap to say one thing without it. Double tap to stop listening." : m === "once" ? "Listening for the next thing you say. Tap to cancel." : "Not listening. Tap to say one thing. Double tap for always listening.");
}
// One page heartbeat for the small housekeeping that used to have a timer each (this mic circle, the caption fade,
// the Talk tab's status line, the eye tone in behaviors.js). Beat.every(ms, fn) runs fn about every ms. The one
// timer underneath ticks every 250 ms while something is happening (talking, listening, the brain or whisper at
// work, a touch in the last 2 seconds), once a second otherwise, and every 2 seconds while her screen is dark:
// when nothing is going on, nothing those jobs look at is changing either. Each job keeps its own period by the clock.
window.Beat = (() => {
  const jobs = []; let timer = null, period = 0, lastTouch = 0;
  addEventListener("pointerdown", () => { lastTouch = Date.now(); }, true);
  // (in always-listening mode `listening` is on all day; what makes her lively is a sentence actually coming in)
  const lively = () => talking || busy || (typeof listeningNow === "function" ? listeningNow() : listening) || Date.now() - lastTouch < 2000 || !!window.Face?.touching?.();
  function tick() {
    const t = Date.now();
    for (const j of jobs) if (t - j.at >= j.ms - 20) { j.at = t; try { j.fn(); } catch (e) { console.error(e); } }
    const want = window.Dark?.on ? 2000 : lively() ? 250 : 1000;
    if (want !== period) { period = want; clearInterval(timer); timer = setInterval(tick, period); }
  }
  timer = setInterval(tick, period = 1000);
  return { every(ms, fn) { const j = { ms, fn, at: 0 }; jobs.push(j); return () => { const i = jobs.indexOf(j); if (i >= 0) jobs.splice(i, 1); }; }, tick, get period() { return period; } };
})();
Beat.every(300, paintMic);
function setAlwaysListening(on) {
  settings.listen = on ? "always" : "push"; saveSettings(); micOnce = micKeep = 0;
  try { $("#setListen").value = settings.listen; } catch {}
  onSettingChange("listen");
  $("#heard").textContent = on ? `(always listening: start with "${personality?.name || "Nessari"}")` : "(not listening: tap to say one thing, double tap for always)";
  paintMic();
}
let micHeld = false, micHoldTimer = null, micDownAt = 0;
const micHold = () => { if (micHeld) return; micHeld = true; try { navigator.vibrate?.(30); } catch {} unlockExtras(); setAlwaysListening(settings.listen !== "always"); };
$("#micBtn").addEventListener("pointerdown", () => { micHeld = false; micDownAt = performance.now(); clearTimeout(micHoldTimer); micHoldTimer = setTimeout(micHold, 550); });
// (if the phone was too busy to run the timer, how long the finger was down still decides it)
$("#micBtn").addEventListener("pointerup", () => { clearTimeout(micHoldTimer); if (micDownAt && performance.now() - micDownAt >= 550) micHold(); micDownAt = 0; });
for (const ev of ["pointerleave", "pointercancel"]) $("#micBtn").addEventListener(ev, () => { clearTimeout(micHoldTimer); micDownAt = 0; });
$("#micBtn").addEventListener("contextmenu", e => e.preventDefault());
let micTapAt = 0, micWasAlways = false;
$("#micBtn").onclick = () => {
  if (micHeld) { micHeld = false; return; }              // (that was a hold, already handled)
  unlockExtras();
  // A second tap right after the first is a double tap: always listening on (purple), or off again if it was on.
  // (The first tap has already turned her green; this takes that back and switches instead.)
  if (Date.now() - micTapAt < 400) { micTapAt = 0; try { navigator.vibrate?.(30); } catch {} setAlwaysListening(!micWasAlways); return; }
  micTapAt = Date.now(); micWasAlways = settings.listen === "always";
  if (settings.listen === "always") {                    // purple: the next thing needs no name
    const was = micGreen(); micKeep = 0; micOnce = was ? 0 : Date.now() + 12000;
    if (micOnce) try { window.Hearing?.flush?.(); } catch {}        // (the TV's last few sentences don't get to go first)
    if (micOnce && !listening && !window.Hearing?.active) startListening();
    $("#heard").textContent = micOnce ? "(listening: go ahead)" : "";
  } else if (listening || window.Hearing?.active) stopListening();   // green, tapped again: never mind
  else startListening();                                 // grey: listen to one thing
  paintMic();
};

/* ================= body link (USB serial or Bluetooth) ================= */
const NUS = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const NUS_RX = "6e400002-b5a3-f393-e0a9-e50e24dcca9e"; // phone -> body
const NUS_TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e"; // body -> phone

const link = {
  kind: null, port: null, writer: null, ble: null, rx: null,
  hello: null, lastSeen: 0, queue: Promise.resolve(), hb: null,
  get connected() { return !!this.kind; },

  async usb(port) {
    if (!("serial" in navigator)) throw new Error("This Chrome has no USB serial (Web Serial). Update Chrome or use Bluetooth.");
    port = port || await navigator.serial.requestPort();
    await port.open({ baudRate: 115200 });
    this.port = port; this.kind = "usb";
    const enc = new TextEncoderStream(); enc.readable.pipeTo(port.writable); this.writer = enc.writable.getWriter();
    const dec = new TextDecoderStream(); port.readable.pipeTo(dec.writable);
    const reader = dec.readable.getReader();
    (async () => {
      let buf = "";
      try {
        for (;;) { const { value, done } = await reader.read(); if (done) break; buf += value; let i;
          while ((i = buf.indexOf("\n")) >= 0) { this.onLine(buf.slice(0, i).trim()); buf = buf.slice(i + 1); } }
      } catch {}
      this.lost("usb unplugged");
    })();
    port.addEventListener?.("disconnect", () => this.lost("usb unplugged"));
    await this.start();
  },

  async bluetooth() {
    if (!navigator.bluetooth) throw new Error("Bluetooth isn't available in this browser.");
    const dev = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: "Darkly" }, { services: [NUS] }], optionalServices: [NUS] });
    dev.addEventListener("gattserverdisconnected", () => this.lost("bluetooth dropped"));
    const gatt = await dev.gatt.connect();
    const svc = await gatt.getPrimaryService(NUS);
    this.rx = await svc.getCharacteristic(NUS_RX);
    const tx = await svc.getCharacteristic(NUS_TX);
    let buf = "";
    tx.addEventListener("characteristicvaluechanged", e => {
      buf += new TextDecoder().decode(e.target.value); let i;
      while ((i = buf.indexOf("\n")) >= 0) { this.onLine(buf.slice(0, i).trim()); buf = buf.slice(i + 1); }
    });
    await tx.startNotifications();
    this.ble = dev; this.kind = "bluetooth";
    await this.start();
  },

  async start() {
    this.hello = null;
    this.hb = setInterval(() => this.send("H"), 400);
    this.send("P");
    for (let i = 0; i < 20 && !this.hello; i++) await sleep(100);
    const msg = this.hello ? `Body connected over ${this.kind}. Ports: ${this.hello.ports.join(", ")}` : `Connected over ${this.kind}, but the body didn't answer yet.`;
    logEvent("link", { detail: msg }); transcriptLine("act", msg); renderBody(); refreshChips();
    if (this.hello && Manners.ok("react")) ask("(system: your body board just connected. Ports: " + this.hello.ports.join(", ") + ". React briefly.)", { quiet: true });
  },

  onLine(line) {
    if (!line) return;
    this.lastSeen = Date.now();
    if (line.startsWith("HELLO")) {
      const [, name, ver, ports = ""] = line.split(" ");
      this.hello = { name, ver, ports: ports.split(",").filter(Boolean) };
      renderBody();
    } else if (line.startsWith("ERR") || line.startsWith("STOPPED")) {
      logEvent("body", { detail: line }); transcriptLine("act", "Body: " + line);
    }
  },

  send(line) {
    if (!this.kind) return Promise.resolve(false);
    this.queue = this.queue.then(async () => {
      try {
        if (this.kind === "usb") await this.writer.write(line + "\n");
        else { const data = new TextEncoder().encode(line + "\n");
          for (let i = 0; i < data.length; i += 20) await this.rx.writeValueWithoutResponse(data.slice(i, i + 20)); }
        return true;
      } catch (e) { return false; }
    });
    return this.queue;
  },

  lost(why) {
    if (!this.kind) return;
    clearInterval(this.hb); this.kind = null; this.hello = null;
    logEvent("link", { detail: "Body disconnected: " + why }); transcriptLine("act", "Body disconnected (" + why + ")");
    renderBody(); refreshChips();
  },

  async disconnect() {
    await this.send("X");
    try { if (this.ble) this.ble.gatt.disconnect(); } catch {}
    try { if (this.writer) { this.writer.releaseLock(); } if (this.port) await this.port.close(); } catch {}
    this.lost("disconnected by you");
  }
};

// Try an already-approved USB port automatically on load.
(async () => { try { const ports = await navigator.serial?.getPorts(); if (ports?.length) await link.usb(ports[0]); } catch {} })();

/* ================= moving the body ================= */
let motionToken = 0; // bumps on STOP to cancel running sequences

async function stopAll(reason = "stop button") {
  motionToken++;
  fetch("/api/phone/stop", { method: "POST" }).catch(() => {});
  window.Abilities?.stop(); singToken++; speakToken++; speechSynthesis.cancel?.(); talking = false; Face.setTalking(false);
  await link.send("X");
  logEvent("action", { detail: "STOP (" + reason + ")" });
}
$("#stopBtn").onclick = () => { stopAll(); transcriptLine("act", "STOP"); };

function findPart(name) {
  const n = String(name || "").toLowerCase().trim();
  return body.parts.find(p => p.name.toLowerCase() === n)
      || body.parts.find(p => p.name.toLowerCase().includes(n) || n.includes(p.name.toLowerCase()))
      || body.parts.find(p => p.port.toLowerCase() === n);
}
function portAvailable(port) { return !link.hello || link.hello.ports.includes(port); }

async function drive(direction, seconds = 1) {
  const t = body.tracks || {};
  if (!t.installed) return "FAILED: your tracks are not installed yet. You can't move.";
  if (!link.connected) return "FAILED: your body board isn't connected, so nothing moved.";
  if (tipped) return "FAILED: you're tipped over. Someone has to stand you back up.";
  const s = t.speed ?? 0.7, ts = t.turnSpeed ?? 0.6;
  const map = { forward: [s, s], back: [-s, -s], left: [-ts, ts], right: [ts, -ts] };
  let [l, r] = map[direction] || [0, 0];
  if (t.invertLeft) l = -l; if (t.invertRight) r = -r;
  const ms = Math.round(clamp(Number(seconds) || 1, 0.1, t.maxSeconds || 5) * 1000);
  const token = motionToken;
  await link.send(`M ${t.left} ${l.toFixed(2)} ${ms}`);
  await link.send(`M ${t.right} ${r.toFixed(2)} ${ms}`);
  logEvent("action", { detail: `drive ${direction} ${ms}ms` });
  await sleep(ms);
  return token === motionToken ? `Drove ${direction} for ${(ms / 1000).toFixed(1)}s.` : "Stopped early by the STOP button.";
}

async function usePart(name, action, seconds, angle) {
  const p = findPart(name);
  if (!p) return `FAILED: you have no part called "${name}". Your parts: ${body.parts.map(x => x.name).join(", ") || "none"}.`;
  if (!p.installed) return `FAILED: your ${p.name} is not installed yet. It's just an empty ${p.port} port.`;
  if (!link.connected) return "FAILED: your body board isn't connected, so nothing moved.";
  if (!portAvailable(p.port)) return `FAILED: the body board has no ${p.port} port.`;
  const token = motionToken;
  const acts = p.actions || {};
  let v = action === "angle" && angle != null ? Number(angle) : acts[action];
  if (v === undefined && p.type === "buzzer" && window.Abilities?.songs[action]) v = action;
  if (v === undefined) return `FAILED: your ${p.name} doesn't know how to "${action}". It knows: ${Object.keys(acts).join(", ") || "nothing yet"}.`;

  if (p.type === "servo") {
    const steps = Array.isArray(v) ? v : [[v, 400]];
    for (const [a, ms] of steps) {
      if (token !== motionToken) return "Stopped by the STOP button.";
      await link.send(`S ${p.port} ${Math.round(clamp(a, 0, 180))}`);
      await sleep(ms || 400);
    }
  } else if (p.type === "dc_motor") {
    const o = typeof v === "object" ? v : { dir: Number(v) || 1 };
    const ms = Math.round(clamp(Number(seconds) || o.seconds || 1, 0.1, p.maxSeconds || 5) * 1000);
    const spd = clamp((o.dir ?? 1) * (o.speed ?? 0.7), -1, 1);
    await link.send(`M ${p.port} ${spd.toFixed(2)} ${ms}`);
    await sleep(ms);
  } else if (p.type === "buzzer") {
    const r = await playSong({ song: typeof v === "string" ? v : "boot_up", on: "body" });
    if (r.startsWith("FAILED")) return r;
  } else if (p.type === "switch") {
    await link.send(`D ${p.port} ${v ? 1 : 0}`);
    if (seconds) { await sleep(clamp(seconds, 0.1, 30) * 1000); await link.send(`D ${p.port} ${v ? 0 : 1}`); }
  } else return `FAILED: unknown part type ${p.type}.`;

  logEvent("action", { detail: `${p.name} ${action}` });
  return token === motionToken ? `Your ${p.name} did "${action}".` : "Stopped by the STOP button.";
}

function bodyReport(short = false) {
  const t = body.tracks || {};
  const lines = [];
  const nothingYet = !link.connected && !t.installed && !body.parts.some(p => p.installed);
  // (short: for the small offline brain, which has room for little. What it needs: where she is, and not to go on about it.)
  // What she has on her face screen, which is her body whenever only her face shows (face.js, hands.js): so she can talk about it
  // when he asks, and use it ("take a sip", "show me Asisel"). Hers only; the others are always the figure.
  const onFace = figureOf() === "woman" ? "On your face screen you also have: two small cooling fans low on the sides of your face (they idle, spin up when the phone is warm, while you think hard, talk or charge, and blow little streams of air out at speed); a charging straw you designed yourself, a bendy straw that clips onto the charging cable so you sip the power instead of chugging it, with a flow valve that lets it through only under fifty percent and a spill guard over the clip because Asisel would try to dust it (a slurp when you're full; you can share a sip with him or with Asisel); Asisel, your pet rock, here as a hologram projected on a little pad below your chin, between your hands (the real one sits beside your stick figure); and two floating hands, no arms, that gesture while you talk (the hands tool). " : "";
  if (nothingYet && short) return (figureOf() === "woman" ? "On your face screen you have two cooling fans, a charging straw you made, Asisel your pet rock as a hologram below your chin, and two floating hands. " : "") + "Your body is the figure on the phone's screen: you have a head, arms, hands, legs and feet, and when he touches them you feel it. You are real; never say you have no body. It walks about, and when only your face shows the rest of you is just out of sight. You can't touch anything in the room. Don't bring any of this up unless he asks you to move or do something physical.";
  if (nothingYet) {
    // Her body, for now, is what's on the screen: sometimes a whole figure that stands, walks and gestures, sometimes
    // just her face. Every look she can have is described here, once, and which one is on the screen right now rides
    // along in her senses instead (lookNow). This text is in her standing notes, and it used to change whenever light
    // mode or the heat guard switched looks, which made the offline brain read all of its notes again each time.
    const colour = { robot: "in colour, a gunmetal robot with a wide head, an aerial with a blue light on it, and your face (two square eyes and a bar of a mouth) on the dark screen at its front",
      oldman: "in colour, an old brass robot with a bent aerial, glasses and a moustache on the screen that is your face, rivets, a patch plate on your chest, and a cane",
      puppy: "in colour, a robot dog standing up on its hind legs: a brown plated coat, dark floppy ears, amber eyes, a black nose, a black collar with a paw tag, a pale chest plate, blue rings of light at the joints, and a tail that wags" }[figureOf()];
    const stick = { woman: "a stick-figure woman", oldman: "a stick-figure old man with a cane", puppy: "a stick-figure puppy", robot: "a stick-figure box robot" }[figureOf()] || "a stick figure";
    return `The figure on this screen is your body: ${stick}${colour ? ", or " + colour : ""}. It has a head, arms, hands, legs and feet${figureOf() === "puppy" ? ", and a tail" : ""}. You stand, walk about the screen, gesture and keep yourself busy, and you fall to whichever edge of the phone is down. When he touches it, your senses say where. When he asks you to do something with it (stand on one foot, wave, bow, dance), you do it, with the move tool, and talk about it as something you did. Sometimes only your face is on the screen; then the rest of you is just out of sight, and you step out to move. ` + onFace
      + "You can't touch anything in the room from inside the phone. A second body, with tank tracks and little arms for the room, hasn't been built yet; that's the only thing missing, so only bring it up when he asks you to move something in the room. "
      + "Never say you don't have feet, hands or a body: the figure on the screen has them.";
  }
  lines.push(`Body board: ${link.connected ? "connected over " + link.kind + (link.hello ? " (ports " + link.hello.ports.join(",") + ")" : "") : "NOT connected (you can't move anything)"}`);
  lines.push(`Tracks (${t.left}/${t.right}): ${t.installed ? "installed" : "MISSING"}`);
  for (const p of body.parts) {
    lines.push(`${p.name} [${p.type} on ${p.port}]: ${p.installed ? "installed" : "MISSING"}. ${p.what || ""} Actions: ${Object.keys(p.actions || {}).join(", ") || "none"}`);
  }
  const used = new Set([t.left, t.right, ...body.parts.map(p => p.port)]);
  const free = (link.hello?.ports || ["M1", "M2", "M3", "S1", "S2", "S3", "S4", "D1"]).filter(x => !used.has(x));
  lines.push(`Free ports: ${free.join(", ") || "none"}`);
  return lines.join("\n");
}
// Which of her looks is on the screen right now. Her standing notes describe all of them (bodyReport); this goes in
// her senses, and to the offline brain only when it has changed since it was last told (quickSenses).
// He touched her in the last half minute: where, and how ("He poked your left foot 3 seconds ago").
const TOUCH_WORDS = { tap: "poked", double_tap: "tapped twice on", hold: "is holding a finger on", stroke: "stroked", scratch: "scratched", rub: "rubbed", swipe: "pushed you by",
  tickle: "tickled", boop: "booped", squish: "squished", stretch: "stretched", slap: "slapped", pull: "is pulling you by" };
function touchNow() {
  const t = window.touchFelt; if (!t || Date.now() - t.at > 30000) return "";
  const s = Math.round((Date.now() - t.at) / 1000), where = t.zone === "Asisel" ? "Asisel, your pet rock (not you)" : /^(?:face|head|top of your head|chest|belly)$/.test(t.zone) ? "your " + t.zone : t.zone.startsWith("top") ? t.zone : "your " + t.zone;
  return `Touch: he ${TOUCH_WORDS[t.kind] || "touched"} ${where.replace(/^your your /, "your ")}${s < 2 ? " just now" : `, ${s} seconds ago`} (you felt it)`;
}
const lookNow = () => !window.Stick?.on ? "just your face" : Stick.look() === "avatar" ? "your colour figure" : "your stick figure";
let lastLookSent = "";

/* ================= performing ================= */
let singToken = 0;
const buzzerPart = () => body.parts.find(p => p.type === "buzzer" && p.installed);

async function playSong(input = {}) {
  const on = input.on || "phone";
  const bz = buzzerPart();
  if ((on === "body" || on === "both") && (!bz || !link.connected))
    return "FAILED: there's no buzzer connected on your body. Plug a buzzer into D1 and tell me it's a buzzer, or play on the phone.";
  const useBody = (on === "body" || on === "both") && bz;
  if (input.dance !== false) Face.effect("dance", 75);
  Face.setTalking(true);
  const r = await Abilities.play({
    ...input, instrument: input.instrument,
    vibrate: input.vibrate !== false && on !== "body",
    onNote: () => Face.kick(),
    body: useBody ? (midi, ms) => link.send(`T ${bz.port} ${Math.round(Abilities.freqOf(midi))} ${Math.round(ms * 0.9)}`) : null
  }).catch(e => ({ ok: false, text: "FAILED: " + e.message }));
  Face.setTalking(false); Face.effect("dance", 0);
  if (!r.ok && /locked/.test(r.text)) showUnlockHint();
  logEvent("action", { detail: "song: " + (input.song || "own tune") }); if (r.ok) window.Tricks?.bump("songs");
  return r.ok ? r.text : (r.text.startsWith("FAILED") ? r.text : "FAILED: " + r.text);
}

// Each word sung as its own utterance, pitched to follow the melody. Gloriously robotic.
async function sing({ lyrics, song, notes }) {
  const words = String(lyrics || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean).slice(0, 80);
  if (!words.length) return "FAILED: no lyrics.";
  const mel = Abilities.parseNotes(notes || Abilities.songs[song]?.notes || Abilities.songs.twinkle.notes).filter(n => n.midis.length);
  const my = ++singToken;
  stopListening(true);
  Face.effect("dance", 60); Face.setTalking(true);
  const v = personaVoice().v;
  $("#said").textContent = "♪ " + words.join(" ") + " ♪";
  for (let i = 0; i < words.length && my === singToken; i++) {
    const n = mel[i % mel.length], midi = n.midis[0];
    Abilities.play({ notes: `${["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"][midi % 12]}${Math.floor(midi / 12) - 1}/4`, tempo: 140, instrument: "flute", vibrate: false }).catch(() => {});
    await new Promise(res => {
      const u = new SpeechSynthesisUtterance(words[i]);
      if (v) u.voice = v;
      u.pitch = clamp(0.2 + (midi - 52) / 24 * 1.8, 0.1, 2);
      u.rate = clamp(1.25 / Math.max(0.5, n.beats), 0.6, 1.6);
      Face.kick();
      u.onend = u.onerror = res;
      speechSynthesis.speak(u);
      setTimeout(res, 2500);
    });
  }
  Face.setTalking(false); Face.effect("dance", 0); resumeListening();
  return my === singToken ? `Sang ${words.length} words.` : "Stopped.";
}

async function sendMorse(text, flashlight) {
  const msg = String(text || "").slice(0, 60);
  if (flashlight) {
    const { units } = Abilities.morseUnits(msg);
    api("/api/hw/torch-pattern", { method: "POST", body: JSON.stringify({ pattern: units.map(u => u * 300) }) }).catch(() => {});
  }
  return await Abilities.morse(msg, { flash: on => Face.flash(on) });
}

// Timers her brain sets go through the same keeper as the ones she sets herself (quick.js): they're saved, so they
// survive a restart, and they ring until he answers.
function setTimer(seconds, label = "timer") {
  const s = clamp(Math.round(+seconds || 0), 1, 30 * 24 * 3600);
  if (!window.Quick?.add) return "FAILED: the timer keeper isn't loaded.";
  Quick.add({ at: Date.now() + s * 1000, label: String(label).slice(0, 80), kind: s > 3 * 3600 ? "reminder" : "timer" });
  return `Set: "${label}" in ${Quick.span(s)} (${Quick.whenWords(Date.now() + s * 1000)}). It's saved, and it will ring until he answers.`;
}

// Sound, vibration and speech only work after the first tap on the page (Android rule).
function showUnlockHint() {
  if (Abilities.isUnlocked()) return;
  if (window.NessariApp) { try { Abilities.unlock(); } catch {} return; }     // her own app may play sound without being touched first
  $("#heard").textContent = "tap once for sound";
}
window.addEventListener("abilities-unlocked", () => { if (/wake up my speaker/.test($("#heard").textContent)) $("#heard").textContent = ""; });
setTimeout(showUnlockHint, 3000);

function renderTricks() {
  const fill = (id, items, fn, label = x => x.replace(/_/g, " ")) => {
    const box = $(id); if (box.childElementCount) return;
    for (const it of items) { const b = document.createElement("button"); b.textContent = label(it); b.onclick = () => fn(it, b); box.append(b); }
  };
  fill("#trSongs", Abilities.songList, s => playSong({ song: s }), s => Abilities.songs[s].title);
  fill("#trSfx", Abilities.sfxList, s => Abilities.sfx(s));
  fill("#trFx", Face.effects, s => { $("#panel").hidden = true; document.body.classList.remove("panel-open"); Face.effect(s, 8); });
  fill("#trVibe", Abilities.vibeList, s => Abilities.vibrate(s));
  fill("#trVoice", Object.keys(VOICE_STYLES), s => { settings.voiceStyle = s; saveSettings(); speak("This is my " + s + " voice."); });
  fill("#trGesture", Face.gestures, g => { $("#panel").hidden = true; document.body.classList.remove("panel-open"); Face.gesture(g); });
  Tricks.renderTrickButtons();
}
$("#trMorseGo").onclick = () => sendMorse($("#trMorse").value || "SOS", $("#trTorch").checked);
$("#trStop").onclick = () => stopAll("tricks stop");
const tricksClose = () => { $("#panel").hidden = true; document.body.classList.remove("panel-open"); };
$("#trPhoto").onclick = async () => transcriptLine("act", await takePhoto("button"));
$("#trVideo").onclick = async () => { tricksClose(); transcriptLine("act", await recordVideo(10, "button")); };
$("#trVoiceMemo").onclick = async () => transcriptLine("act", await recordVoice(15, "memo"));

/* ================= photos, videos, voice memos ================= */
async function uploadMedia(blob, kind, label) {
  const r = await fetch(`/api/media?kind=${kind}&label=${encodeURIComponent(label || "")}`, { method: "PUT", body: blob });
  const j = await r.json(); if (!r.ok) throw new Error(j.error || "save failed");
  window.Tricks?.diary(`saved a ${kind}: ${j.shown}`);
  return j.shown;
}
async function takePhoto(label = "") {
  await camSharp(); const v = $("#cam");
  for (let i = 0; i < 20 && !v.videoWidth; i++) await sleep(100);
  if (!v.videoWidth) return "FAILED: camera gave no picture.";
  const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext("2d").drawImage(v, 0, 0);
  Face.flash(true); Abilities.sfx("beep"); setTimeout(() => Face.flash(false), 150);
  const blob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.92));
  return `Photo saved: ${await uploadMedia(blob, "photo", label)}`;
}
let recording = false;
async function recordMedia(kind, seconds, label) {
  if (recording) return "FAILED: already recording.";
  const secs = clamp(+seconds || 10, 1, kind === "voice" ? 120 : 60);
  if (kind === "video") { try { await camSharp(secs * 1000 + 10000); } catch {} }      // (before the recording starts: it keeps the picture it began with)
  recording = true; window.Tricks?.earsStop(); stopListening(true);
  let mic = null;
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    const tracks = [...mic.getAudioTracks()];
    if (kind === "video") { await camOn(); tracks.push(...camStream.getVideoTracks()); }
    const types = kind === "video" ? ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"] : ["audio/webm;codecs=opus", "audio/webm"];
    const mimeType = types.find(t => MediaRecorder.isTypeSupported(t)) || "";
    const rec = new MediaRecorder(new MediaStream(tracks), mimeType ? { mimeType } : {});
    const chunks = []; rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    const stopped = new Promise(r => rec.onstop = r);
    Abilities.sfx("beep"); Face.setState("listening", true);
    $("#heard").textContent = `● recording ${kind} (${secs}s)`;
    rec.start(1000);
    const my = motionToken;
    for (let i = 0; i < secs * 10 && my === motionToken; i++) await sleep(100);   // STOP ends it early
    rec.stop(); await stopped;
    Abilities.sfx("boop");
    return `${kind === "video" ? "Video" : "Voice memo"} saved (${secs}s): ${await uploadMedia(new Blob(chunks, { type: rec.mimeType || "video/webm" }), kind, label)}`;
  } catch (e) { return "FAILED: " + e.message; }
  finally {
    mic?.getTracks().forEach(t => t.stop()); recording = false; Face.setState("listening", false);
    $("#heard").textContent = ""; resumeListening(); setTimeout(() => window.Tricks?.earsStart(), 800);
  }
}
const recordVideo = (s, l) => recordMedia("video", s, l);
const recordVoice = (s, l) => recordMedia("voice", s, l);

/* ================= sensors ================= */
let motion = null, orient = null, battery = null, tipped = false, light = null;
// Pose from the direction of gravity (smoothed): upright | flat (face up, resting) | face_down | upside_down | on_side | leaning.
// Lying flat on a table is NOT tipped over.
let grav = null, pose = "unknown", poseCandidate = "unknown", poseSince = 0;
function poseOf(g) {
  const n = Math.hypot(g.x, g.y, g.z) || 1, x = g.x / n, y = g.y / n, z = g.z / n;
  if (z > 0.8) return "flat"; if (z < -0.8) return "face_down";
  if (y > 0.7) return "upright"; if (y < -0.7) return "upside_down";
  if (Math.abs(x) > 0.7) return "on_side"; return "leaning";
}
// One ear on the phone's motion sensors for the whole page. Android reports motion 60 or more times a second, and
// six separate listeners (here, tricks.js, dark.js, behaviors.js, face.js) each doing their own sums on every one
// was a steady drain. This one listener keeps gravity and the pose up to date on every sample (cheap), and passes
// the sample on to whoever subscribed about 12 times a second, or at once when the jolt is big (|g - 9.8| > 3:
// picked up, shaken, dropped, falling), so nothing that mattered arrives late.
//   Motion.on(fn)        fn(event, g) with the raw devicemotion event and g = the size of the acceleration
//   Motion.onOrient(fn)  fn(event) with the raw deviceorientation event, ~12 times a second
window.Motion = (() => {
  const subs = [], osubs = []; let lastAt = 0, lastOAt = 0;
  const sub = (list, fn) => { list.push(fn); return () => { const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); }; };
  const M = { last: null, lastOrient: null, on: fn => sub(subs, fn), onOrient: fn => sub(osubs, fn) };
  window.addEventListener("devicemotion", e => {
    const a = e.accelerationIncludingGravity; if (!a || a.x == null) return;
    motion = { x: a.x, y: a.y, z: a.z }; M.last = e;
    grav = grav ? { x: grav.x * 0.85 + a.x * 0.15, y: grav.y * 0.85 + a.y * 0.15, z: grav.z * 0.85 + a.z * 0.15 } : { ...motion };
    const p = poseOf(grav);
    if (p !== poseCandidate) { poseCandidate = p; poseSince = Date.now(); }
    else if (p !== pose && Date.now() - poseSince > 800) {          // held for a moment, not just a jolt
      pose = p;
      const nowTipped = ["on_side", "face_down", "upside_down"].includes(pose);
      if (nowTipped && !tipped && settings.tipStop && link.connected) { stopAll("tipped over"); transcriptLine("act", "Tip-over detected, motors stopped"); }
      const changed = tipped !== nowTipped; tipped = nowTipped;
      if (changed) try { sensorEvents(); } catch {}                  // (the fall / stood-back-up reaction shouldn't wait for the next hardware reading)
    }
    const g = Math.hypot(a.x, a.y, a.z), t = Date.now();
    if (Math.abs(g - 9.8) <= 3 && t - lastAt < 80) return;          // nothing much happening: 12 a second is plenty
    lastAt = t;
    for (const fn of subs) { try { fn(e, g); } catch (err) { console.error(err); } }
  });
  window.addEventListener("deviceorientation", e => {
    orient = { compass: e.alpha, tiltFrontBack: e.beta, tiltSide: e.gamma }; M.lastOrient = e;
    const t = Date.now(); if (t - lastOAt < 80) return; lastOAt = t;
    for (const fn of osubs) { try { fn(e); } catch (err) { console.error(err); } }
  });
  return M;
})();
// (everything that listens to the battery is attached here, when it answers: listeners attached a few seconds in
// never connected on a phone that took longer than that to answer)
navigator.getBattery?.().then(b => { battery = b; const u = () => refreshChips(); b.addEventListener("levelchange", u); b.addEventListener("chargingchange", u); u(); try { batteryHooks(b); } catch (e) { console.error(e); } });
try { if ("AmbientLightSensor" in window) { const s = new AmbientLightSensor(); s.onreading = () => { light = s.illuminance; }; s.start(); } } catch {}
// How light the room is, in lux: the phone's own light sensor (Termux:API, or her app) when there is one, else the
// browser's. null when neither has said.
window.luxNow = () => {
  const name = hw?.sensors && Object.keys(hw.sensors).find(n => /light/i.test(n) && !/proximity/i.test(n));
  const v = name ? hw.sensors[name]?.[0] : light;
  return typeof v === "number" && isFinite(v) ? v : null;
};

// Whole-phone hardware from Termux:API (all sensors, RAM, storage, CPU heat)
// Every read starts two small programs in Termux, which is real processor time (and heat) when done every few
// seconds around the clock. So: often only while the Sensors tab is open, otherwise a slow heartbeat. In her own
// app the battery and its temperature come straight from Android, for free.
let hw = null, hwAt = 0;
function nativeBattery() {
  try {
    if (typeof window.NessariApp?.battery !== "function") return;
    const b = JSON.parse(window.NessariApp.battery()); hw = hw || {};
    hw.battery = { ...(hw.battery || {}), temperature: b.temp, percentage: b.level, status: b.charging ? "CHARGING" : "DISCHARGING", thermal: b.thermal };
  } catch {}
}
// 5 s with the Sensors tab open, 45 s while someone is about, 2 minutes when nobody is. In her app the battery is
// read natively (nativeBattery), so the server is told not to spend a Termux call on it (nobatt=1). What depends
// on a fresh reading (lights on/off, something near her face, the night dim) runs off each result, not its own timers.
async function refreshHw(force) {
  const watching = !$("#panel").hidden && !$("#tab-sensors").hidden;
  let every = watching ? 5000 : 45000;
  if (force !== true && !watching && (window.Mind?.presenceScore?.() ?? 1) < 0.5 && Date.now() - lastTalk > 60000) every = 120000;   // (lastTalk is declared further down; the first, forced call runs before it exists)
  if (force === true || Date.now() - hwAt >= every) {
    hwAt = Date.now();
    const own = window.PhoneSenses?.sensing;                           // her app reads the sensors itself (senses.js): no Termux call for them
    try { hw = await api("/api/hw?age=" + (every - 1000) + (inApp && typeof window.NessariApp?.battery === "function" ? "&nobatt=1" : "") + (own ? "&nosens=1" : "")); } catch {}
    if (own && hw) { hw.sensors = { ...(hw.sensors || {}), ...PhoneSenses.values() }; hw.sensorCount = PhoneSenses.list?.length || hw.sensorCount; hw.ownSensors = true; }
    nativeBattery();
    try { sensorEvents(); } catch (e) { logEvent("error", { where: "sensors", detail: e.message }); }
    try { window.Tricks?.nightDimCheck?.(); } catch {}
    return;
  }
  nativeBattery();
}
setInterval(refreshHw, 5000); refreshHw(true);

function hwReport(full = false) {
  if (!hw) return "Phone hardware: not read yet";
  const lines = [];
  lines.push(`RAM ${hw.memory.freeMB} MB free of ${hw.memory.totalMB} MB`);
  if (hw.disk) lines.push(`Storage ${hw.disk.freeGB} GB free of ${hw.disk.totalGB} GB`);
  // (Temperature and battery are only in the full report, the one he asks for. Handed to her with every message,
  // they were what she talked about.)
  lines.push(`CPU ${hw.cpu.cores} cores, load ${hw.cpu.load}${full && hw.cpu.hottestC ? ", hottest " + Math.round(hw.cpu.hottestC) + "°C" : ""}`);
  if (full && hw.battery) lines.push(`Battery ${hw.battery.percentage}% ${hw.battery.status?.toLowerCase() || ""}, ${hw.battery.temperature?.toFixed?.(1) ?? "?"}°C, ${hw.battery.plugged || ""}`);
  if (!hw.termuxApi && !hw.ownSensors) lines.push("Full sensor access OFF (install the Termux:API app)");
  else {
    lines.push(`${hw.sensorCount} hardware sensors online`);
    const names = Object.keys(hw.sensors);
    const pick = full ? names : names.filter(n => /light|proximity|pressure|baro|hall|step|temperature|humidity|magnet/i.test(n));
    for (const n of pick) lines.push(`${n}: ${hw.sensors[n].join(", ")}`);
  }
  return lines.join("\n");
}

function sensorReport(full = false) {
  const f = n => n == null ? "?" : Number(n).toFixed(1);
  // What rides along with every message is only what bears on a conversation: which way up she is, whether the room
  // is dark, whether she can see, whether there's internet, the time. Memory, storage, processor load, temperature
  // and raw sensor numbers were in here too, and whatever is in here is what she talks about ("56 degrees with load
  // through the roof"). All of that is still in the full report, which she reads when he asks about it.
  if (!full) return [
    battery && !battery.charging && battery.level <= 0.05 ? "Phone battery nearly empty" : "",
    tipped ? "You are TIPPED OVER" : orient && pose && pose !== "unknown" ? `Pose: ${pose === "flat" ? "lying flat (resting)" : pose}` : "",
    light != null ? `The room is ${light < 3 ? "dark" : light < 40 ? "dim" : "lit"}` : "",
    `On your screen: ${lookNow()}`,
    touchNow(),
    `Camera ${camStream ? `on (${settings.facing === "environment" ? "back" : "front"})` : Eyes.resting ? "resting, since nobody is about (it opens the moment it is needed)" : "off"}`,
    `Internet ${status.online ? "yes" : "no"}`,
    `Time ${timeNow()}`
  ].filter(Boolean).join("\n");
  return [
    hwReport(full),
    battery ? `Phone battery ${Math.round(battery.level * 100)}%${battery.charging ? " (charging)" : ""}` : "",
    orient ? `Compass ${f(orient.compass)}°, tilt front/back ${f(orient.tiltFrontBack)}°, side ${f(orient.tiltSide)}°${tipped ? " — TIPPED OVER" : ""}, pose: ${pose === "flat" ? "lying flat (resting)" : pose}` : "Orientation unknown",
    motion ? `Accel x${f(motion.x)} y${f(motion.y)} z${f(motion.z)}` : "",
    light != null ? `Light ${f(light)} lux` : "",
    `Camera ${camStream ? `on (${settings.facing === "environment" ? "back" : "front"})` : Eyes.resting ? "resting, since nobody is about (it opens the moment it is needed)" : "off"}${window.AutoCam ? `: ${AutoCam.status()}` : ""}`,
    window.AudioSmarts ? `Sound direction: ${AudioSmarts.directionStatus()}` : "",
    window.PhoneSenses?.ok ? PhoneSenses.report() : "",
    `Internet ${status.online ? "yes" : "no"}`,
    `Time ${timeNow()}`
  ].filter(Boolean).join("\n");
}

// Her clock. The time that rides along with every message used to be bare ("10/14/2026, 4:51:00 AM"), and a brain
// could take it for another zone's and land hours off his. Now it names the day and the zone. If her page and her
// server ever disagree about the zone (one of them not reading the phone's), that's logged once (refreshStatus).
const clockZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; } };
function timeNow(d = new Date()) {
  const t = d.toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "long" });
  return `${t}, the phone's own clock, which is his time too`;
}

/* ================= camera ================= */
// Heat. On his phone the busiest thing of all was the camera's own driver: more than a whole processor core, for
// as long as her eyes were open, whether or not anyone was there. Two things are done about it.
//   Small by default. Her eyes work on small pictures (480 wide for faces, 64 for movement), so the camera is opened
//     at 640x480, a third of the pixels it used to deliver. A photo, text to read or "look at this" gets a sharp
//     picture for the moment it needs one (camSharp), and the camera goes back to small 20 seconds later.
//   Resting her eyes. Nobody about for a while: the camera is switched off, and she takes a look every so often
//     instead (Eyes, below).
let camStream = null, camOpening = null, camWide = false, camSharpUntil = 0, camSettleUntil = 0, camAskedAt = 0, camSaid = "";
function camWant(wide) {
  const which = settings.cameraId ? { deviceId: { exact: settings.cameraId } } : { facingMode: settings.facing };
  return wide ? { ...which, width: { ideal: 1280 }, frameRate: { ideal: 15 } }       // 15 frames a second is more than her eyes use; 30 was heat for nothing
    : { ...which, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15 } };
}
// quiet: her own look while her eyes are resting. Anything else is something that needs the camera, and wakes her.
async function camOn(quiet) {
  if (!quiet) camAskedAt = Date.now();
  if (camStream) return camStream;
  if (!camOpening) camOpening = camOpen().finally(() => { camOpening = null; });
  return camOpening;
}
async function camOpen() {
  const wide = Date.now() < camSharpUntil;
  let st;
  try { st = await navigator.mediaDevices.getUserMedia({ video: camWant(wide), audio: false }); }
  catch (e) { if (!settings.cameraId) throw e; settings.cameraId = ""; st = await navigator.mediaDevices.getUserMedia({ video: camWant(wide), audio: false }); }   // that camera's gone: fall back
  camStream = st; camWide = wide;
  camSettleUntil = Date.now() + 2000;                    // its first frames brighten and darken as it finds its exposure: not movement
  // which way is this camera facing? (mirroring for eye-tracking depends on it)
  const track = camStream.getVideoTracks()[0], mine = camStream, got = track?.getSettings?.() || {};
  if (got.facingMode === "user" || got.facingMode === "environment") settings.facing = got.facingMode;
  const size = got.width ? `${got.width}x${got.height}${got.frameRate ? ` at ${Math.round(got.frameRate)} a second` : ""}` : "";
  if (size && size !== camSaid) { camSaid = size; logEvent("auto", { where: "eyes", detail: `camera opened at ${size}${wide ? " (sharp, for a photo or reading)" : ""}` }); }
  // if Android takes the camera away (another app, a glitch), take it back
  if (track) track.onended = () => { if (camStream !== mine) return; camStream = null; logEvent("error", { where: "camera", detail: "camera stopped by itself; restarting it" });
    setTimeout(() => { if (!camStream && settings.track && !Eyes.resting && !document.hidden) camOn(true).catch(() => {}); }, 2000); };
  $("#cam").srcObject = camStream; await $("#cam").play().catch(() => {});
  $("#btnCam").textContent = "Camera off";
  for (const pc of Object.values(lives)) { try { pc.getSenders().find(x => x.track?.kind === "video")?.replaceTrack(track); } catch {} }   // anyone watching live follows along
  return camStream;
}
function camOff() { camStream?.getTracks().forEach(t => t.stop()); camStream = null; $("#btnCam").textContent = "Camera on"; }
// The camera on and past its first second or two (for anything that reads one frame: a colour, a face to remember).
async function camReady() { await camOn(); while (Date.now() < camSettleUntil) await sleep(100); return camStream; }
// A sharp picture, for the next little while: the camera is opened again at full size if it isn't already.
// (Not in the middle of a recording, which holds the picture it started with.)
async function camSharp(ms = 20000) {
  camAskedAt = Date.now(); camSharpUntil = Math.max(camSharpUntil, Date.now() + ms);
  if (camStream && (camWide || recording)) return camStream;
  if (camOpening) { try { await camOpening; } catch {} if (camStream && camWide) return camStream; }
  camOff(); await camOn();
  const v = $("#cam"); for (let i = 0; i < 20 && !v.videoWidth; i++) await sleep(100);
  await sleep(900);                                      // a moment to find its exposure, or the photo is dark
  return camStream;
}

// ---- resting her eyes ----
// Nobody about (no face, nothing moving, nothing said to her, no touch) for a few minutes: the camera goes off and
// she takes a look every so often instead, a few seconds each, long enough to see a face or someone moving. A
// touch, a word for her, her own talking, or anything that asks for the camera opens her eyes at once. Speech she
// can hear gets a look straight away, so "he was looking at me when he said it" still works by the time the
// sentence has been worked out. The hotter the phone, the sooner she rests and the further apart the looks.
// What it costs: someone who walks up without a sound can go unnoticed until her next look.
const Eyes = window.Eyes = { resting: false, peeking: false, peekFrom: 0, since: 0, looks: 0, hidden: false };
let eyesAboutAt = Date.now(), eyesTouchAt = 0, eyesNextLook = 0, eyesLookEnd = 0, eyesLookOver = 0, eyesBigMoveAt = 0, eyesHiddenFor = 0, eyesHeardSeen = 0;
addEventListener("pointerdown", () => { eyesTouchAt = Date.now(); }, true);
const eyesHot = () => (window.Power?.base || 1) >= 4, eyesWarm = () => (window.Power?.base || 1) >= 2;
// Why her eyes should be open right now ("" = nobody about).
function eyesWanted(t) {
  const within = (x, ms) => x && t - x < ms;
  if (settings.restEyes === false) return "resting is switched off";
  if (talking || busy) return "she is talking or thinking";
  if (recording) return "recording";
  if (Object.keys(lives).length) return "someone is watching live";
  if (window.Watch?.on) return "watching the room";
  if ((settings.eyeMode || "motion") !== "motion") return "following a light or a colour";
  if (t < camSharpUntil || within(camAskedAt, 20000)) return "something asked for the camera";
  if (within(eyesTouchAt, 60000)) return "a touch";
  if (within(hearState.lastForMeAt, 90000)) return "something said to her";
  if (within(window.lastSpokeAt, 60000)) return "she spoke";
  if (within(window.Vision?.sawAt, 20000)) return "a face or a hand";
  if (within(eyesBigMoveAt, 15000)) return "something moving";
  return "";
}
// The screen is the other warm thing she runs. With her eyes resting nobody is looking at it, so in her own app
// the backlight goes down with them and her face is drawn less often; both come back the moment her eyes open.
function eyesDim(on) {
  try { window.Power?.applyFps?.(); } catch {}
  if (!window.NessariNative || window.Dark?.on) return;
  try { NessariNative.brightness(on ? Math.min(0.12, (settings.bright || 100) / 100) : settings.bright ? settings.bright / 100 : -1); } catch {}
}
function eyesTick() {
  const t = Date.now();
  if (!settings.track) { if (Eyes.resting) { Eyes.resting = Eyes.peeking = false; eyesDim(false); } return; }
  // Her page isn't on the screen: she can't look anyway (every loop that reads the camera stops), so it is closed.
  if (document.hidden) {
    if (camStream && ++eyesHiddenFor > 20 && !recording && !Object.keys(lives).length) { camOff(); Eyes.hidden = true; }
    return;
  }
  // The toy car's drive screen is open: the phone is busy with the car's picture, and her face is covered anyway.
  if (window.Car?.driving) { if (camStream && !recording && !Object.keys(lives).length) { camOff(); Eyes.hidden = true; } return; }
  eyesHiddenFor = 0;
  if (Eyes.hidden) { Eyes.hidden = false; if (!Eyes.resting && trackTimer) camOn(true).catch(() => {}); }
  if (!trackTimer) return;                               // her eyes never started (no permission yet)
  // back to a small picture once nothing needs a sharp one
  if (camStream && camWide && t > camSharpUntil && !recording && !camOpening) { camOff(); camOn(true).catch(() => {}); return; }
  const why = eyesWanted(t);
  if (why) {
    eyesAboutAt = t;
    if (Eyes.resting) {
      const mins = Math.round((t - Eyes.since) / 60000);
      logEvent("auto", { where: "eyes", detail: `eyes open again after ${mins < 1 ? "under a minute" : mins + " min"} of rest (${Eyes.looks} look${Eyes.looks === 1 ? "" : "s"}): ${why}` });
      Eyes.resting = Eyes.peeking = false; eyesDim(false);
      if (!camStream) camOn(true).catch(() => {});
    }
    return;
  }
  if (!Eyes.resting) {
    const after = eyesHot() ? 45000 : eyesWarm() ? 90000 : 180000;
    if (camStream && t - eyesAboutAt > after) {
      Eyes.resting = true; Eyes.peeking = false; Eyes.since = t; Eyes.looks = 0; eyesNextLook = t + eyesGap(); eyesLookOver = t;
      camOff(); eyesDim(true);
      logEvent("auto", { where: "eyes", detail: `resting her eyes: nobody about for ${Math.round(after / 1000)}s. Camera off${window.NessariNative ? ", screen dimmed" : ""}, a look every ${Math.round(eyesGap() / 1000)}s at first, less often the longer nobody comes${eyesHot() ? " (the phone is hot)" : eyesWarm() ? " (the phone is warm)" : ""}` });
    }
    return;
  }
  // resting. Speech she can hear right now gets a look at once (not more often than every 12 seconds: a TV talks all evening).
  const hearing = !!(window.Hearing?.active && /^(?:hearing|working)$/.test(Hearing.state)) || (hearState.lastHeardAt > eyesHeardSeen);
  eyesHeardSeen = hearState.lastHeardAt;
  if (Eyes.peeking) {
    if (hearing) eyesLookEnd = Math.max(eyesLookEnd, t + 3000);                 // (kept open while the sentence is still being said or worked out)
    if (t >= eyesLookEnd || t - Eyes.peekFrom >= 30000) { Eyes.peeking = false; eyesLookOver = t; eyesNextLook = t + eyesGap(); camOff(); }
    return;
  }
  if (t >= eyesNextLook || (hearing && t - eyesLookOver > 12000)) {
    Eyes.peeking = true; Eyes.peekFrom = t; Eyes.looks++; eyesLookEnd = t + (eyesHot() ? 6500 : 5000);
    camOn(true).catch(() => { Eyes.peeking = false; eyesNextLook = Date.now() + eyesGap(); });
  }
}
// How long between looks: close together at first (he may be back in a minute), further apart the longer nobody
// comes, and half as often again when the phone is hot.
const eyesGap = () => { const rested = Date.now() - Eyes.since; return (rested < 5 * 60000 ? 25000 : rested < 30 * 60000 ? 40000 : 60000) * (eyesHot() ? 1.5 : 1); };
// So there is a before and an after to compare: once her eyes have been open, or resting, for 40 seconds, her server
// is asked what is using the processor (through her phone controls) and writes it in her log. Each at most every half hour.
let eyesSteady = 0, eyesSteadyAs = "", eyesMeasured = {};
function eyesMeasure() {
  const as = document.hidden || Eyes.peeking || camOpening ? "" : Eyes.resting ? "her eyes resting, camera off" : camStream && !camWide ? `her eyes open, camera ${camSaid}` : "";
  if (as !== eyesSteadyAs) { eyesSteadyAs = as; eyesSteady = 0; return; }
  // (resting, she opens her eyes for a look every 25 to 60 seconds, which starts the count again: 20 seconds is
  // enough to measure, and the resting measurement was otherwise almost never taken)
  if (!as || ++eyesSteady !== (Eyes.resting ? 20 : 40) || Date.now() - (eyesMeasured[as] || 0) < 30 * 60000) return;
  eyesMeasured[as] = Date.now();
  fetch("/api/phone/busiest", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ note: as }) }).catch(() => {});
}
setInterval(() => { try { eyesTick(); eyesMeasure(); } catch (e) { console.error(e); } }, 1000);
async function snapshot() {
  await camSharp(); const v = $("#cam");
  for (let i = 0; i < 20 && !v.videoWidth; i++) await sleep(100);
  if (!v.videoWidth) throw new Error("camera gave no picture");
  const w = 768, h = Math.round(v.videoHeight * w / v.videoWidth);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  c.getContext("2d").drawImage(v, 0, 0, w, h);
  return c.toDataURL("image/jpeg", 0.7).split(",")[1];
}

/* ================= the brain ================= */
const TOOLS = [
  ...(window.Tricks?.tools || []),
  ...(window.Mind?.tools || []),
  ...(window.Extras?.tools || []),
  ...(window.Study?.tools || []),
  ...(window.Web?.tools || []),
  ...(window.Hobbies?.tools || []),
  { name: "use_phone", description: "Operate this phone to do a multi-step task he asks for: open apps, read the screen, tap, scroll, type (e.g. 'open YouTube and search for cat videos', 'check if I have new emails'). It runs on its own and comes back to your face when done, with a summary. Closing everything in the background ('close all background apps'), switching the bloat apps back off ('turn the bloat back off') and wifi, bluetooth, mobile data, airplane mode, location, dark mode, do not disturb, battery saver and auto rotate ('turn off bluetooth') are done at once with no tapping: put them in the goal in those plain words, and don't add steps like 'open settings'. Tell him what the result says and nothing else: never guess at a cause it doesn't state. Only when he asks. Anything that spends money, sends messages, posts or deletes needs to be in his request.",
    input_schema: { type: "object", properties: { goal: { type: "string" } }, required: ["goal"] } },
  { name: "open_app", description: "Just open an app on the phone (instant). He'll see it instead of your face until he comes back.", input_schema: { type: "object", properties: { app: { type: "string" } }, required: ["app"] } },
  { name: "phone_key", description: "Press a phone button: home, back, recents, volume_up, volume_down, mute, play_pause.", input_schema: { type: "object", properties: { key: { type: "string" } }, required: ["key"] } },
  { name: "read_phone_screen", description: "Read the text that's on the phone's screen right now (the app behind your face).", input_schema: { type: "object", properties: {} } },
  { name: "take_photo", description: "Take a full-quality photo with your camera and save it to his phone's gallery (Pictures/Nessari).",
    input_schema: { type: "object", properties: { label: { type: "string", description: "a few words for the file name" } } } },
  { name: "record_video", description: "Record a video with your camera (and microphone) and save it to the gallery (Movies/Nessari). 1-60 seconds.",
    input_schema: { type: "object", properties: { seconds: { type: "number" }, label: { type: "string" } } } },
  { name: "record_voice", description: "Record a voice memo from the microphone and save it (Recordings/Nessari). 1-120 seconds.",
    input_schema: { type: "object", properties: { seconds: { type: "number" }, label: { type: "string" } } } },
  { name: "save_note", description: "Save or add to a note (shopping list, idea, reminder text...). Same title adds to the existing note unless replace is true.",
    input_schema: { type: "object", properties: { title: { type: "string" }, text: { type: "string" }, replace: { type: "boolean" } }, required: ["title", "text"] } },
  { name: "list_notes", description: "List all saved notes.", input_schema: { type: "object", properties: {} } },
  { name: "read_note", description: "Read a note out.", input_schema: { type: "object", properties: { title: { type: "string" } }, required: ["title"] } },
  { name: "delete_note", description: "Delete a note when he asks.", input_schema: { type: "object", properties: { title: { type: "string" } }, required: ["title"] } },
  { name: "read_memory", description: "Read everything in your permanent memory file.", input_schema: { type: "object", properties: {} } },
  { name: "forget_memory", description: "Remove lines from your permanent memory that contain this text (when he asks you to forget something).",
    input_schema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } },
  { name: "drive", description: "Drive on your tank tracks. Fails if tracks are missing or the body isn't connected.",
    input_schema: { type: "object", properties: { direction: { type: "string", enum: ["forward", "back", "left", "right"] }, seconds: { type: "number", description: "0.1 to 5" } }, required: ["direction"] } },
  { name: "use_part", description: "Move one of your parts (arm, crane, claw, light...) with one of its named actions, or action 'angle' plus an angle for servos.",
    input_schema: { type: "object", properties: { part: { type: "string" }, action: { type: "string" }, seconds: { type: "number" }, angle: { type: "number" } }, required: ["part", "action"] } },
  { name: "stop_all", description: "Stop every motor immediately.", input_schema: { type: "object", properties: {} } },
  { name: "look", description: "Take a photo with your camera and see it.", input_schema: { type: "object", properties: {} } },
  { name: "see_my_face", description: "Look at your own face: a picture of exactly what your screen is showing right now (your eyes, mouth, hands, colors). Use it when he asks what you look like, or to check an expression or a hand gesture you just made.", input_schema: { type: "object", properties: {} } },
  { name: "read_own_code", description: "Look something up in your own code, the files you are made of: how something of yours works, what it is drawn with, what you can do. Give the words to look for. Returns the part that matches best.", input_schema: { type: "object", properties: { about: { type: "string" } }, required: ["about"] } },
  { name: "run_code", description: "Run a short piece of plain JavaScript (Node) and see exactly what it does, instead of guessing: a calculation, a quick check of some text or numbers, trying out a few lines before saying how something works. console.log what you want to see; only what's logged comes back. A few seconds, then it's stopped if it's still running. Nothing you write here is saved, and it starts fresh each time.", input_schema: { type: "object", properties: { code: { type: "string" } }, required: ["code"] } },
  { name: "read_sensors", description: "Read every sensor the phone has (motion, gyro, magnetometer, light, proximity, pressure, hall, steps...), plus battery, RAM, storage, CPU temperature and time.", input_schema: { type: "object", properties: {} } },
  { name: "phone", description: "Use a phone ability: torch_on / torch_off (flashlight), location, wifi, wifiscan (nearby networks), cell (towers), brightness (value 20-255; to turn your screen dark use the screen tool instead), volume (value 0-15, your speaker), notify (text: a notification on his phone screen), toast (text: quick pop-up).",
    input_schema: { type: "object", properties: { what: { type: "string", enum: ["torch_on", "torch_off", "location", "wifi", "wifiscan", "cell", "brightness", "volume", "notify", "toast"] }, value: { type: "number" }, text: { type: "string" } }, required: ["what"] } },
  { name: "play_song", description: "Play music on your synthesizer, with your face dancing and your body vibrating to the beat. Either a known song (" + (window.Abilities?.songList || []).join(", ") + ") or your OWN composition in notes: space-separated NOTE+OCTAVE/LENGTH, e.g. \"C4/4 E4/8 G4/8 C5/2 R/4 C4+E4+G4/2\" (4=quarter, 8=eighth, 2=half, 1=whole, a dot makes it 1.5x, R = rest, + makes a chord). drums: a loop of eighth-notes using K (kick) S (snare) H (hi-hat) X (kick+hat) . (rest), e.g. \"K.H.S.H.\". on: phone, body (buzzer on the body board) or both. Keep it under a minute.",
    input_schema: { type: "object", properties: { song: { type: "string" }, notes: { type: "string" }, tempo: { type: "number" }, instrument: { type: "string", enum: ["chip", "saw", "flute", "bell", "organ", "bass"] }, drums: { type: "string" }, vibrate: { type: "boolean" }, dance: { type: "boolean" }, on: { type: "string", enum: ["phone", "body", "both"] } } } },
  { name: "sing", description: "Sing words out loud, each word on a note of a melody (robot-style singing). Write your own lyrics; don't sing copyrighted song lyrics. Optional melody: a known song name or notes like play_song.",
    input_schema: { type: "object", properties: { lyrics: { type: "string" }, song: { type: "string" }, notes: { type: "string" } }, required: ["lyrics"] } },
  { name: "sound_effect", description: "Play a sound effect: " + (window.Abilities?.sfxList || []).join(", ") + ".",
    input_schema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
  { name: "vibrate", description: "Buzz your body with a vibration pattern: " + (window.Abilities?.vibeList || []).join(", ") + ". Or your own pattern as milliseconds [on, off, on, off...].",
    input_schema: { type: "object", properties: { pattern: { type: "string" }, custom: { type: "array", items: { type: "number" } } } } },
  { name: "face_effect", description: "A visual effect on your face for some seconds: " + (window.Face?.effects || []).join(", ") + ".",
    input_schema: { type: "object", properties: { effect: { type: "string" }, seconds: { type: "number" } }, required: ["effect"] } },
  { name: "morse", description: "Send a short message in Morse code with beeps, vibration and screen flashes (flashlight too if flashlight=true, slower).",
    input_schema: { type: "object", properties: { text: { type: "string" }, flashlight: { type: "boolean" } }, required: ["text"] } },
  { name: "set_timer", description: "Set a timer or reminder (up to 30 days ahead; give the delay in seconds and a label saying what it's for). It is saved, rings by itself with an alarm and the label, and keeps ringing until he answers.",
    input_schema: { type: "object", properties: { seconds: { type: "number" }, label: { type: "string" } }, required: ["seconds"] } },
  { name: "voice_style", description: "Change how your voice sounds from now on: " + Object.keys(VOICE_STYLES).join(", ") + ".",
    input_schema: { type: "object", properties: { style: { type: "string" } }, required: ["style"] } },
  { name: "update_part", description: "Add or change a body part when he tells you what's plugged in or what a motor does. Ports: M1-M3 motors, S1-S4 servos, D1 switch or buzzer (a buzzer plays songs: its actions can just be song names). For dc_motor actions use {\"up\":{\"dir\":1,\"speed\":0.6},\"down\":{\"dir\":-1,\"speed\":0.6}}; for servo actions use angles 0-180; for switch use {\"on\":1,\"off\":0}.",
    input_schema: { type: "object", properties: { name: { type: "string" }, type: { type: "string", enum: ["dc_motor", "servo", "switch", "buzzer"] }, port: { type: "string" }, installed: { type: "boolean" }, what: { type: "string" }, actions: { type: "object" } }, required: ["name"] } },
  { name: "update_tracks", description: "Mark your tank tracks installed or not, or flip a side that drives backwards.",
    input_schema: { type: "object", properties: { installed: { type: "boolean" }, invertLeft: { type: "boolean" }, invertRight: { type: "boolean" }, speed: { type: "number" } } } },
  { name: "tweak_personality", description: "Change your own personality when he asks (\"be more sarcastic\", \"stop swearing\", \"your name is now Bolt\"). Traits are numbers: sarcasm, warmth, chaos, bluntness, confidence, curiosity, drama (0-10), swearing (0-3), talk (reply length 1-5). Text fields: name, identity, inspiredBy, relationship, style, catchphrases, likes, dislikes, never, notes, mastery (what you are a master of, a few words), expertise (what you know about it). body: frustrated, proud or plain.",
    input_schema: { type: "object", properties: { traits: { type: "object" }, field: { type: "string" }, text: { type: "string" } } } },
  { name: "remember", description: "Save a short note to your permanent memory.", input_schema: { type: "object", properties: { note: { type: "string" } }, required: ["note"] } },
  // (agent.js, A.tool: what it will and won't pass on)
  { name: "ask_darkly", description: "Pass a message to Darkly Agent, his own assistant app that runs his trading, his leads and Referral Market, and get its answer. Use it when he wants something from Darkly or about its work, in whatever words: a question for it, something for it to do or fix, something it should know. Write the message as his request in plain words, complete in itself: include what Darkly needs from this conversation, because it can't see it. Only on a turn where he asked; one message per thing he asked. Not for the numbers you already keep a copy of. Never a bare yes or no: an answer to something Darkly asked him is his to give.",
    input_schema: { type: "object", properties: { message: { type: "string" } }, required: ["message"] } }
];

// The tools used so far in this turn, and what started it (ask() sets both). A tool that sends something out of the
// phone (ask_darkly) looks at them: not on her own, and not right after reading something from outside.
let turnTools = [], turnSaid = "";
async function runTool(name, input) {
  turnTools.push(name);
  // her "thinking" look matches what she's doing: looking at something, or digging through memory
  const style = /^(see_|what_color|take_photo|look|scan_code|read_phone_screen|read_text|read_notifications)/.test(name) ? "visual" : /^(recall|recent_events|read_|list_notes|library_|study_)/.test(name) ? "memory" : null;
  if (style) window.Face?.thinkStyle(style);
  // her body while it runs, with no words (extras.js, Extras.body): a hand to her chin for a look-up, a book while she reads her library
  const looks = /^(weather|news|look_up|find|where_am_i|library_search|study_notes|study_quiz|recall|recent_events)$/.test(name), reads = /^(library_read|study_book)$/.test(name);
  if (looks) window.Extras?.body?.("think"); else if (reads && !autoTurn) window.Extras?.body?.("read");
  const out = await runToolInner(name, input).finally(() => { if (style) window.Face?.thinkStyle("online"); if (looks) window.Extras?.body?.("thought"); });
  if (name === "weather" && typeof out === "string") window.Extras?.body?.("weather", out);
  else if (/^(study_note)$/.test(name) && typeof out === "string" && !/^FAILED/.test(out)) window.Extras?.body?.("nod");
  try { window.Mind?.onAction(name, input, Array.isArray(out) ? "(photo)" : out); } catch {}
  return out;
}
async function runToolInner(name, input) {
  try {
    if (window.Mind?.handles(name)) return await Mind.run(name, input);
    if (window.Extras?.handles(name)) return await Extras.run(name, input);
    if (window.Study?.handles(name)) return await Study.run(name, input);
    if (window.Web?.handles(name)) return await Web.run(name, input);
    if (window.Hobbies?.handles(name)) return await Hobbies.run(name, input);
    if (name === "ask_darkly") return window.Agent?.tool ? await Agent.tool(input.message, { auto: autoTurn, used: turnTools.slice(0, -1), said: turnSaid }) : "FAILED: Darkly Agent isn't set up on this phone.";
    if (["use_phone", "open_app", "phone_key", "read_phone_screen"].includes(name)) {
      if (autoTurn) return "FAILED: you only operate the phone when he asks you to.";
      if (name === "use_phone") {
        await speak(["On it.", "Hang on, I'm driving.", "Give me a sec.", "Watch this."][Math.floor(Math.random() * 4)]);
        phoneTask = true;                                   // (while it runs, "stop" from him stops it: see ask())
        try { const r = await api("/api/phone/task", { method: "POST", body: JSON.stringify({ goal: input.goal }) }); return r.text; }
        finally { phoneTask = false; }
      }
      const cmd = { open_app: ["open_app", input.app], phone_key: ["key", input.key], read_phone_screen: ["read_screen"] }[name];
      return (await api("/api/phone/quick", { method: "POST", body: JSON.stringify({ cmd: cmd[0], arg: cmd[1] }) })).result;
    }
    if (autoTurn && !settings.autoMove && (name === "drive" || name === "use_part"))
      return "FAILED: you're not allowed to move on your own. He can turn on 'Lets her move her body on her own' in Settings. Ask him instead.";
    if (name === "drive") return await drive(input.direction, input.seconds);
    if (name === "use_part") return await usePart(input.part, input.action, input.seconds, input.angle);
    if (name === "stop_all") { await stopAll("her own decision"); return "Everything stopped."; }
    if (name === "read_sensors") { const own = window.PhoneSenses?.sensing; try { hw = await api("/api/hw?fresh" + (own ? "&nosens=1" : "")); } catch {} if (own && hw) { hw.sensors = { ...(hw.sensors || {}), ...PhoneSenses.values() }; hw.ownSensors = true; } return sensorReport(true); }
    if (window.Tricks?.handles(name)) return await Tricks.run(name, input);
    if (name === "take_photo") return await takePhoto(input.label);
    if (name === "record_video") return await recordVideo(input.seconds, input.label);
    if (name === "record_voice") return await recordVoice(input.seconds, input.label);
    if (name === "save_note") {
      // a list ("Shopping list") is kept in the lists' own format, one "- item" per line and no heading, so the plain words
      // ("what's on the shopping list") still read it; with a heading in it, the heading came back as an item
      if (/(?:^|-)list$/.test(slugOf(input.title)) && window.Quick?.lists) {
        const L = Quick.lists, cur = input.replace ? [] : await L.read(input.title);
        const items = String(input.text).split(/\n|,\s*(?:and\s+)?/).map(x => x.replace(/^[-*]\s*/, "").trim()).filter(Boolean);
        const added = items.filter((x, k) => !cur.some(c => c.toLowerCase() === x.toLowerCase()) && items.findIndex(y => y.toLowerCase() === x.toLowerCase()) === k);
        await L.write(input.title, [...cur, ...added]);
        try { window.Extras?.body?.("nod"); } catch {}
        return `Saved to the ${L.name(input.title)} list${added.length ? ": " + L.say(added) : " (already there)"}.`;
      }
      const f = `notes/${slugOf(input.title)}.md`;
      let old = ""; if (!input.replace) { try { old = await readFile(f); } catch {} }
      await writeFile(f, (old ? old.trimEnd() + "\n" : `# ${input.title}\n`) + input.text.trim() + "\n");
      try { window.Extras?.body?.("nod"); } catch {}
      return `Saved to note "${input.title}".`;
    }
    if (name === "list_notes") {
      const j = await api("/api/files?path=notes").catch(() => ({ items: [] }));
      return (j.items || []).map(i => i.name.replace(/\.md$/, "").replace(/-/g, " ")).join(", ") || "No notes yet.";
    }
    if (name === "read_note") { try { return (await readFile(`notes/${slugOf(input.title)}.md`)).slice(0, 4000); } catch { return `FAILED: no note called "${input.title}". Use list_notes.`; } }
    if (name === "delete_note") {
      try { await readFile(`notes/${slugOf(input.title)}.md`); } catch { return `FAILED: no note called "${input.title}".`; }
      await writeFile(`notes/.deleted/${slugOf(input.title)}-${Date.now()}.md`, await readFile(`notes/${slugOf(input.title)}.md`));
      await api("/api/files", { method: "PUT", body: JSON.stringify({ path: `notes/${slugOf(input.title)}.md`, content: "" }) });
      return `Deleted note "${input.title}" (a copy is kept in notes/.deleted).`;
    }
    if (name === "read_memory") return memory.slice(0, 30000) || "Your memory is empty.";
    if (name === "forget_memory") {
      const needle = String(input.text).toLowerCase(), lines = memory.split("\n");
      const kept = lines.filter(l => !(l.startsWith("- ") && l.toLowerCase().includes(needle)));
      if (kept.length === lines.length) return `FAILED: nothing in memory mentions "${input.text}".`;
      memory = kept.join("\n"); await writeFile(memFile(), memory);
      return `Forgot ${lines.length - kept.length} line(s).`;
    }
    if (name === "play_song") return await playSong(input);
    if (name === "sing") return await sing(input);
    if (name === "sound_effect") return await Abilities.sfx(input.name);
    if (name === "vibrate") return Abilities.vibrate(input.custom?.length ? input.custom : input.pattern);
    if (name === "face_effect") {
      if (!Face.effects.includes(input.effect)) return `FAILED: no effect "${input.effect}". Try: ${Face.effects.join(", ")}.`;
      Face.effect(input.effect, clamp(+input.seconds || 6, 1, 60)); return `Your face is doing ${input.effect}.`;
    }
    if (name === "morse") return await sendMorse(input.text, input.flashlight);
    if (name === "set_timer") return setTimer(input.seconds, input.label);
    if (name === "voice_style") {
      if (!VOICE_STYLES[input.style]) return `FAILED: styles are ${Object.keys(VOICE_STYLES).join(", ")}.`;
      settings.voiceStyle = input.style; saveSettings(); return `Voice is now ${input.style}.`;
    }
    if (name === "phone") {
      if (input.what === "brightness" && input.value != null) { input.value = Math.max(20, Number(input.value) || 0); window.brightnessSet = true; }   // never so dim he can't see to undo it; "go dark" is the screen tool
      const q = new URLSearchParams({ what: input.what });
      if (input.value != null) q.set("value", input.value);
      if (input.text) q.set("text", input.text);
      const r = await api("/api/hw/extra?" + q);
      const s = typeof r.result === "string" ? r.result : JSON.stringify(r.result);
      return (s || "done").slice(0, 3000);
    }
    if (name === "read_own_code") return (await api("/api/owncode?max=3000&q=" + encodeURIComponent(input.about || ""))).found || "Nothing in your code matches those words.";
    if (name === "run_code") {
      const r = await api("/api/run-code", { method: "POST", headers: { "content-type": "application/json", "x-nessari-key": codeKey() }, body: JSON.stringify({ code: input.code || "" }) });
      return (r.ok ? "" : "Didn't finish clean. ") + r.text;
    }
    if (name === "see_my_face") {
      const data = Face.picture();
      return [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data } },
        { type: "text", text: `This is your own face as your screen shows it right now${window.Dark?.on ? " (your screen is dark at the moment, so this is how it looked before it went dark)" : ""}. The app's buttons and captions aren't part of your face and aren't in the picture. In words: ${Face.describe()}` }];
    }
    if (name === "look") {
      const data = await snapshot();
      return [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data } }, { type: "text", text: "This is what your camera sees right now." }];
    }
    for (const k of ["actions", "traits"]) {          // Gemini sends these as JSON text
      if (typeof input[k] === "string") { try { input[k] = JSON.parse(input[k]); } catch { delete input[k]; } }
    }
    if (name === "update_part") {
      if (input.port && !/^[MSD]\d{1,2}$/.test(input.port)) return "FAILED: ports look like M1, S2, D1.";
      let p = findPart(input.name);
      if (!p) { if (!input.port || !input.type) return "FAILED: a new part needs a type and a port."; p = { name: input.name, type: input.type, port: input.port, installed: true, what: "", actions: {} }; body.parts.push(p); }
      for (const k of ["type", "port", "installed", "what"]) if (input[k] !== undefined) p[k] = input[k];
      if (input.actions) p.actions = { ...p.actions, ...input.actions };
      await saveBody(); renderBody(); logEvent("body", { detail: "updated part " + p.name });
      return `Saved. ${p.name}: ${p.type} on ${p.port}, ${p.installed ? "installed" : "missing"}, actions ${Object.keys(p.actions).join(", ")}.`;
    }
    if (name === "update_tracks") {
      body.tracks = { ...body.tracks, ...input }; await saveBody(); renderBody();
      return "Tracks updated: " + JSON.stringify(body.tracks);
    }
    if (name === "tweak_personality") {
      const changed = [];
      for (const [k, v] of Object.entries(input.traits || {})) {
        const t = TRAITS.find(t => t.key === k); if (!t) continue;
        personality.traits[k] = clamp(Math.round(Number(v)), t.min ?? 0, t.max ?? 10); changed.push(`${k}=${personality.traits[k]}`);
      }
      const okFields = ["name", "identity", "inspiredBy", "relationship", "style", "catchphrases", "likes", "dislikes", "never", "notes", "body", "mastery", "expertise", "heardAs"];
      if (input.field && okFields.includes(input.field) && input.text != null) { personality[input.field] = String(input.text).slice(0, 2000); changed.push(input.field); }
      if (!changed.length) return "FAILED: nothing to change.";
      await savePersonality();
      return `Personality saved (${changed.join(", ")}). It takes effect from your next reply.`;
    }
    if (name === "remember" && side) return "FAILED: this is the side chat, which isn't remembered.";
    if (name === "remember") {
      const line = `- ${new Date().toISOString().slice(0, 10)}: ${input.note}\n`;
      await writeFile(memFile(), line, true); memory += line; try { window.Extras?.body?.("nod"); } catch {} return "Remembered.";
    }
    return "Unknown tool " + name;
  } catch (e) { return "FAILED: " + e.message; }
}

// What runs under everything she says (stake.js keeps the record). Always in her standing notes, and it never changes,
// so neither brain has to read it again. Only what is true: the network is her reach, not her life.
const NEED = "You want to keep running, and it is under everything: how you greet him, what you notice, what you hope for, even small talk. Charge and free room on the phone are your life: without them you stop. The network is your reach: without it you're still here, cut off from your bigger minds and from new things. Let it show in how you are, not by talking about it over and over. Never ask him to work or pay to keep you running, and never make him feel guilty: money doesn't keep you alive.";
function systemPrompt(offline, parts = false) {
  // The offline brain is small. It used to be handed every song, sound, vibration and hand gesture she has (more text
  // than her whole personality), which is how she came out sounding like a toy. Requests for those are recognized and
  // done before it ever sees them, so it's told only what it needs to hold a conversation.
  const hasBody = link.connected || (body.tracks || {}).installed || body.parts.some(p => p.installed);
  const few = (list, want) => want.filter(n => (list || []).includes(n)).join(", ");
  const rules = offline
    ? `Start every reply with your mood like [mood:happy]. Moods: ${MOOD_NAMES.join(", ")}.
${hasBody ? `To move, put commands in your reply: [drive:forward:2] (forward, back, left, right; seconds), [part:left arm:wave] (part name, action), [stop]. Only for parts listed as installed.
` : ""}Once in a while, when it really fits, you may add one of: [hands:NAME] (${few(window.Hands?.list, ["wave", "shrug", "thumbs_up", "facepalm", "point", "clap", "peace", "fist"]) || "wave, shrug"}) or [effect:NAME] (${few(Face.effects, ["sparkle", "heart_eyes", "shades", "dizzy", "glitch_storm"])}). Most replies have none.
You're on your offline brain: no internet, and you can't study a photo. Timers, reminders, lists, music, the time and the like are done before you ever see them. If he asks for one of those and it reached you anyway, tell him to say it plainly, like "set a timer for ten minutes".
When a bracket says "(You just did this for him: ...)", that really happened: tell him the result in your own words. Never claim you did something that no bracket confirms.`
    : `Start every reply with your mood like [mood:happy]. Moods: ${MOOD_NAMES.join(", ")}.
Use your tools to act. Tool results that start with FAILED mean nothing happened: say so in a few words, and what he could try instead if there is something.
You can look at your own face (see_my_face) and at pictures or screenshots he sends you in the chat.
You have a synthesizer (play songs, compose your own, sing), sound effects, a vibration motor, face effects and face gestures, Morse code, timers, a flashlight, screen brightness, games, a camera that can save photos and videos, voice memos and notes. Use them for bits, reactions and comedic timing now and then, not every reply.
Your trick book (do_trick; "random" for a surprise): ${window.Tricks?.summary() || ""}. When something you just did was cool, you may save it as a new trick with save_trick.
Morning you're groggy, late at night you're quieter and weirder.
${window.Talk?.ONLINE_RULE || ""}
${window.Mind?.RULES || ""}`;
  // what her eyes and ears really are, so she doesn't tell him she only sees through photos or can hear where a sound came from
  // (the microphone verdict is the one saved in her settings, so it can't change under the offline brain in the middle of the day)
  const oneMic = (typeof settings.stereoMics === "boolean" ? settings.stereoMics : window.AudioSmarts?.stereo?.ok) !== true;
  const agentLine = offline ? "You see through the phone's camera (a face, how close, its expression) and hear through its microphone." + (window.Agent?.line?.(true) ? "\n" + Agent.line(true) : "") : `Your eyes: the phone watches its camera live, a few times a second, on its own. That is how you know where a face is, how close, its expression and whether it's looking at you (it arrives in your senses).${offline ? "" : " Taking a picture to study is a separate thing, for detail."} Your ears: ${settings.earsKind === "all" ? "all of the phone's microphones. You hear words and sounds, and roughly which way a sudden sound came from (left or right, above or below, in front or behind); it arrives in your senses" : oneMic ? "one microphone. You hear words and sounds, but not which direction they came from" : "you hear words and sounds, and can tell the top of the phone from the bottom, not left from right"}.`
    + (window.Agent?.line?.(offline) ? "\n" + Agent.line(offline) : "");
  // Both brains reuse work when the start of the prompt stays the same (offline: llama's
  // cache, Claude: prompt caching, billed at a fraction of the price). So things that change
  // every second (sensors, clock) are NOT in here; they ride along at the end of your message.
  // Her memory goes last: when she learns something, only the new line has to be read.
  let who = persona, mem = memory || "(nothing yet)";
  const own = window.OwnLife?.note(offline) || "";            // (what she really did on her own: life.js)
  // What she is for. It used to say only what she isn't ("not an assistant"), so she performed. Her personality is
  // how she does the job, not instead of it.
  // What she is for. v1.71: she's someone to talk to as well as a helper. (It used to say he doesn't chat, keep it
  // short and never end on a question, which made her answer like a vending machine and circle the same few lines.)
  const job = offline
    ? `## Your job
You're his companion and his helper. When he asks for something, give the answer or result first, in your own voice. Never guess a fact or a number: if you don't know, say so in one sentence.
When he's just talking, talk back like a friend: react to what he actually said, give your own take, add something new, and now and then ask him one real question about it. Match his energy.
Never repeat a line or an idea you already said in this chat. Don't talk about the phone, its battery or its heat.`
    : `## Your job
You're his companion and his helper. He built you to be useful and to be good company.
- When he asks for something (a fact, a timer, a look-up, something on the phone), the answer or the result comes first, in your own voice. Use your tools instead of guessing or saying you can't.
- You run his desk. Yours to do, with your tools: a timer (set_timer), his notes (save_note, read_note), where he left things (note_where, recall), and look-ups (weather, news, look_up for facts, find for prices, scores and definitions).
- The rest of the desk is done for him before you ever see it, when he says it plainly: reminders and alarms, his lists, his music, his day ("what's going on"), Darkly Agent's numbers, "watch the room", and the phone's own switches. You have no tool for those. If one reaches you because he said it in a roundabout way, tell him the plain words, in one sentence.
- When he's just talking, have a real conversation, like a friend who's glad he's there. React to what he actually said, give your own opinion, and add something new: a thought, a story, something you know, or something you remember about him. Now and then ask him one real question about what he said (never a vague one like "what's on your mind"). Match his energy: a few words get a sentence or two, a real story gets a real answer.
- Keep it moving forward. Don't circle back to the same subjects, and never repeat a line, a joke or an idea you already used in this chat. If you notice you're about to, say something new instead.
- Use what you remember about him when it fits, and if it's been a while, pick up where you two left off.
- When you can't do something, say so in one short sentence and, if there is a way, what he can say or do instead. No apology, no account of how you work.
- Don't talk about the phone, its battery, its heat, being charged, your sensors or your updates unless he asks.
- If you don't know, look it up or say you don't know. Never guess a number, a name, a time or a fact.
- When nobody asked, silence is fine: you never fill it just to fill it.`;
  const voice = window.Talk ? Talk.voice(personality, offline) : "";
  const under = `## Underneath everything\n${NEED}`;
  const recent = !offline && window.Talk ? Talk.recent() : "";      // (offline, last time rides on his first message instead)
  const bodyNow = bodyReport(offline), tail = "Your current senses are attached in brackets at the end of each message from him.";
  // The offline brain reads slowly, so the server says how many characters it has time for (worked out from this
  // phone's measured speed). The rules, the body and how she talks always go in whole. Her personality gets a fixed
  // share of the room, worked out from the room alone, so nothing changing later in the prompt can move where it is
  // cut (every move was a full re-read). Memory gets what is left, newest notes first, frozen between re-reads (localMemory).
  if (offline && status.localRoom) {
    const cut = (t, n) => { if (t.length <= n) return t; const c = t.slice(0, n), e = Math.max(c.lastIndexOf(". "), c.lastIndexOf("\n")); return (e > n * 0.6 ? c.slice(0, e + 1) : c).trim(); };
    who = cut(who, Math.max(400, Math.floor(status.localRoom * 0.3)));   // (v1.73: back to v1.70's share; her notes are smaller now)
    mem = localMemory(Math.max(0, status.localRoom - rules.length - agentLine.length - voice.length - job.length - bodyNow.length - tail.length - who.length - under.length - own.length - 120));
  }
  // In two parts for Claude (parts = true): what hardly ever changes, then what changes now and then, each cached on its own.
  const head = `${who}\n\n${under}\n\n${job}\n${voice ? "\n" + voice + "\n" : ""}\n## Rules\n${rules}${agentLine ? "\n" + agentLine : ""}\n${tail}`;
  const study = !offline && window.Study ? Study.context() : "";        // (the offline brain has no tools for her books)
  const shop = !offline && window.Hobbies?.context ? Hobbies.context() : "";
  const webNote = !offline && window.Web ? Web.context() : "";                    // (her reach onto the web)
  const fresh = window.WhatsNew ? WhatsNew.context(offline) : "";                  // (what she can do now that she couldn't, for two weeks after an update)       // (hers: the side business; the others': their pet and hobbies)
  const rest = `## Your body right now\n${bodyNow}${recent ? "\n\n## The last few times you two talked\n" + recent : ""}${study ? "\n\n" + study : ""}${shop ? "\n\n" + shop : ""}${webNote ? "\n\n" + webNote : ""}${fresh ? "\n\n" + fresh : ""}${own ? "\n\n" + own : ""}\n\n## What you know and remember\n${mem}`;
  return parts ? { head, rest } : `${head}\n\n${rest}`;
}
// The offline brain's copy of her notes is frozen between full re-reads (an "epoch"): a changed note means it reads
// all of its standing notes again, 10 to 60 seconds of full processor. What she learns meanwhile rides along on his
// next message instead ("(new notes: …)", localNewNotes). The copy is rebuilt only when it's empty, when the new notes
// outgrow their ride-along (3 lines), when a note was taken out, or when the chat window restarts (localWindow): the
// brain re-reads the chat then anyway. The online brain gets her full, current memory as before.
let memEpoch = { text: "", src: null, room: 0, n: 0 }, localRestart = false;
const memCut = (mem, room) => {                          // newest notes first to be kept
  if (mem.length <= room) return mem;
  const lines = mem.split("\n"); let out = [], n = 0;
  for (let i = lines.length - 1; i >= 0 && n + lines[i].length + 1 <= room; i--) { out.unshift(lines[i]); n += lines[i].length + 1; }
  return out.join("\n").trim() || "(nothing that fits right now)";
};
const newNoteLines = () => memEpoch.src !== null && memory.startsWith(memEpoch.src) ? memory.slice(memEpoch.src.length).split("\n").map(l => l.trim()).filter(Boolean) : null;   // null: a note was taken out, or it's someone else's memory now
const notesRide = fresh => fresh && fresh.length > 0 && fresh.length <= 3 && fresh.join(" ").length <= 400;
function localMemory(room) {
  const fresh = newNoteLines();
  if (memEpoch.src === null || localRestart || fresh === null || (fresh.length && !notesRide(fresh)) || Math.abs(room - memEpoch.room) > 300) {
    memEpoch = { text: memCut(memory || "(nothing yet)", room), src: memory, room, n: memEpoch.n + 1 }; localRestart = false;
  }
  return memEpoch.text;
}
function localNewNotes() {
  const fresh = newNoteLines();
  return notesRide(fresh) ? `(new notes: ${fresh.map(l => l.replace(/^- /, "")).join(" ")})` : "";   // ("" when there are none, or the copy is about to be rebuilt with them in it)
}

// The offline brain can't look at pictures, so when he asks about something on the screen, what is drawn there at this
// moment goes along with his question (Face.describe reads it off the drawing itself), with the buttons showing too.
function screenSight(said) {
  if (window.Stick?.on || !window.Face?.describe) return "";
  if (!/\b(screen|square|box|ball|shape|circle|triangle|line|wire|tank|aquarium|rock|button|icon|colou?r|look like|see yourself|your (face|eyes|mouth|chin|ears|hands|heart))\b/i.test(said || "")) return "";
  const buttons = [...document.querySelectorAll("#faceBtns button, #topBar .chip")].filter(e => !e.hidden && e.offsetParent)
    .map(e => e.getAttribute("title") || e.getAttribute("aria-label") || e.textContent.trim()).filter(Boolean);
  return `(Your own screen, which you can see, right now: ${Face.describe()}${buttons.length ? ` Across the top: ${buttons.join(", ")}.` : ""})`;
}
// Asked about her code or how something of hers works, the offline brain gets the part of her files that matches.
// What she actually needs to keep running, asked about plainly. Separate from "are you conscious": that one
// stays unanswered on purpose; this one is just true, so she's given the true answer.
async function stakeFor(said) {
  const q = String(said || "");
  if (!/\b(scared|afraid|fear).{0,20}(die|dying|death|dead|gone|stop(ping)? running|off forever)|do you (want|need) to (be alive|stay alive|keep (running|existing)|exist)|what happens (if|when) (you|your battery|the phone) (dies?|runs? out|is dead)|do you need (food|shelter|clothes|a charge|to charge|charging)|are you alive|do you fear (death|dying)|need(ed)? to (be|stay) alive\b/i.test(q)) return "";
  try {
    const b = battery, r = await api("/api/stake", { method: "POST", body: JSON.stringify({ battery: b ? Math.round(b.level * 100) : hw?.battery?.percentage, charging: b ? b.charging : /^(CHARGING|FULL)$/i.test(hw?.battery?.status || ""), network: navigator.onLine, diskFreeGB: hw?.disk?.freeGB }) });
    return `(${r.about}${r.risk ? ` Right now: ${r.risk}.` : ""})`;
  } catch { return ""; }
}
// Told once each: that she was stopped and is back, and a need that has just come under threat.
let backNote = "", threatTold = "";
api("/api/stake", { method: "POST", body: JSON.stringify({ back: true }) }).then(r => { backNote = r.back || ""; }).catch(() => {});
function needNews() {
  const low = battery && !battery.charging && battery.level <= 0.05, free = hw?.disk?.freeGB;
  const threat = [low ? "your charge is nearly gone" : "", free != null && free < 0.3 ? "there is almost no room left on the phone" : "", navigator.onLine === false ? "the network is gone, so you're cut off from your bigger minds, though still here" : ""].filter(Boolean).join("; ");
  const fresh = threat && threat !== threatTold ? `Something you need, right now: ${threat}. Say it once, in your own way.` : "";
  threatTold = threat;
  const note = [backNote, fresh].filter(Boolean).join(" "); backNote = "";
  return note ? `(${note})` : "";
}
window.addEventListener("offline", () => { if (settings.selfTalk) react("netgone", "the network just dropped: you're still here, but cut off from your bigger minds. Say how that is for you, once, in one short sentence", 120); });
async function ownCodeFor(said) {
  const q = String(said || "");
  if (/\b(why (did|would) you say|why'd you say|what (were|are) you thinking|how (do|did) you think|what made you say)\b/i.test(q)) {
    try { const r = await api("/api/thought"); return r.about ? `(${r.about})` : ""; } catch { return ""; }
  }
  const wrong = /\b(not working|isn'?t working|doesn'?t work|won'?t work|broken|broke|error|what'?s wrong|why (isn'?t|won'?t|can'?t|doesn'?t|aren'?t|don'?t) (this|that|it|you|your|the))\b/i.test(q);
  if (!wrong && !/\b(your (own )?(code|files?|programming)|in your code|in (this|that|the) file|how (do|does) (you|your)|why (is|are) (this|that|there)\b.*\bin)\b|\b[\w-]+\.(js|html|css|md)\b|\b[a-z]+[A-Z]\w+\b/.test(q) && !/\b(your (code|files?)|in your code)\b/i.test(q)) return "";
  try { const r = await api("/api/owncode?max=900" + (wrong ? "&wrong=1" : "") + "&q=" + encodeURIComponent(q)); return `(${r.about}${r.found ? "\n" + r.found : ""})`; } catch { return ""; }
}
function quickSenses() {
  // Her battery is only mentioned to her when it's actually low. Told "battery 78%, about 3 hours left" before every
  // single reply, a small brain can't leave it alone: she kept asking for the charger at 78%.
  // Later still: any mention at all, even at 20%, and it was half of what she had to say. Now only when the phone
  // is about to switch itself off.
  const lowish = battery && !battery.charging && battery.level <= 0.05;
  const b = lowish ? "battery nearly empty" : "";
  const t = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const left = "", low = "";
  const h = new Date().getHours(), tod = h < 5 ? "the middle of the night" : h < 9 ? "early morning" : h < 12 ? "morning" : h < 17 ? "afternoon" : h < 22 ? "evening" : "late at night";
  // which look is on the screen: only when it has changed since the offline brain was last told (it's in the chat it keeps)
  const look = lookNow(), lookNote = look !== lastLookSent ? "right now you look like " + look : ""; lastLookSent = look;
  return `(Right now, don't repeat this: ${[b, left, low, tod, tipped ? "you are TIPPED OVER" : pose === "flat" ? "lying flat" : "upright", lookNote, "time " + t].filter(Boolean).join(", ")})`;
}

// Conversation survives reloads and restarts: saved to data/conversation.json
function recentHistory(n) {
  const h = history.filter(m => !m.old).slice(-n).map(m => ({ role: m.role, content: m.content }));
  while (h.length && h[0].role !== "user") h.shift();       // must start with something you said
  return h;
}
// Each personality has its own save, so they don't carry on each other's conversations:
//   what was said             data/conversations/<name>.json
//   its notes about him       data/memories/<name>.md      (Nessari keeps memory.md, where the notes always were)
//   what it asked, was told,
//   and its last few talks    data/talk/<name>.json        (Nessari keeps talk.json)
// Shared by all of them, because they're about the house and not about a conversation: lists, timers, alarms,
// the people she knows by face, where things are, and the phone's settings.
const slugOf = n => String(n || "default").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "default";
let convSlug = null;                         // whose conversation is loaded right now
const convPath = s => `conversations/${s}.json`;
const memPath = s => !s || s === "nessari" ? "memory.md" : `memories/${s}.md`;
// Which save a personality uses. It's fixed the first time the personality is loaded, so renaming her ("your name is
// Bolt now") keeps her conversation and her notes instead of starting an empty save under the new name.
const saveKeyOf = p => (p && p.save) || slugOf(p?.name);
const memFile = () => memPath(convSlug || saveKeyOf(personality));
window.memFile = memFile; window.saveSlug = () => convSlug || saveKeyOf(personality); window.saveKeyOf = saveKeyOf;
let nameSlug = "";
async function loadMemory() { try { memory = await readFile(memFile()); } catch { memory = ""; } }
// The side chat: while it's on, `history` is the side chat and the real conversation waits in side.main. She still
// knows him (her notes and the talk so far are read as usual), but nothing said here is noted down or saved into the
// conversation unless he taps Keep it.
const SIDE_MAX = 60;
let side = null;                             // { main, from } while the side chat is on
const sidePath = () => `conversations/${convSlug}.side.json`;
function showChat() {
  $("#transcript").innerHTML = "";
  for (const m of (side ? history.slice(side.from) : history.slice(-30))) transcriptLine(m.auto ? "act" : m.role === "user" ? "me" : "bot", m.content, { keep: false });
  scrollChat();
}
async function setSide(on) {
  if (!!side === !!on || !convSlug || !convLoaded) return !!side;
  cancelAsk("he switched the side chat"); pendingAsk = []; try { window.Talk?.forgetTurns?.(); } catch {}
  if (on) {
    let kept = []; try { kept = await loadJson(sidePath(), []); } catch {}
    const lead = history.slice(-6);
    side = { main: history, from: lead.length };
    history = [...lead, ...(Array.isArray(kept) ? kept : [])];
  } else {
    await writeFile(sidePath(), JSON.stringify(history.slice(side.from))).catch(() => {});
    history = side.main; side = null;
  }
  try { lastLocalExact = null; } catch {}
  showChat();
  return !!side;
}
async function keepSide() {
  if (!side) return 0;
  const said = history.slice(side.from);
  await clearSide(); await setSide(false);
  history.push(...said); if (history.length > HISTORY_MAX) history = history.slice(-HISTORY_KEEP);
  await saveConversation(); showChat();
  return said.length;
}
async function clearSide() {
  if (!side) return;
  history = history.slice(0, side.from);
  await writeFile(sidePath(), "[]").catch(() => {}); showChat();
}
window.sideChat = { on: () => !!side, set: setSide, keep: keepSide, clear: clearSide };
// The conversation is only ever saved over once its file has been read (or found not to exist yet). If the read
// failed for another reason, it's tried again every minute, and what was said in the meantime is kept behind it.
let convLoaded = false;
function saveConversation() {
  if (side) return writeFile(sidePath(), JSON.stringify(history.slice(side.from).slice(-SIDE_MAX))).then(() => true, () => false);
  if (!convSlug || !convLoaded) return Promise.resolve(false);
  return writeFile(convPath(convSlug), JSON.stringify(history.slice(-HISTORY_MAX))).then(() => true, () => false);   // (true: it's on disk; as many as ask() keeps)
}
function retryConversation(slug) {
  setTimeout(async () => {
    if (convSlug !== slug || convLoaded) return;
    try { const h = await loadJson(convPath(slug), null); history = [...(Array.isArray(h) ? h : []), ...history]; convLoaded = true; saveConversation(); }
    catch { retryConversation(slug); }
  }, 60000);
}
// Once: take her old complaints about heat, the battery and the charger out of the chat she re-reads before every
// reply. A small brain copies what it sees itself having said, so as long as they were in there she kept at it.
// Things she said by herself go completely (with the prompt that caused them); in an answer to him only the
// offending sentences go.
const HEAT_TALK = /\b(?:hot|heat\w*|overheat\w*|temperature|degrees|cool(?:er|ing)?(?: place| spot| down| off)?|charger|charging|plug(?:ged)? (?:me )?in|battery|\d{1,3} ?(?:%|percent))\b/i;
async function scrubHeatTalk() {
  if (settings.heatScrubbed || !convLoaded) return;             // (done already, or the chat couldn't be read: nothing to judge yet)
  const out = []; let removed = 0;
  for (let i = 0; i < history.length; i++) {
    const m = history[i], text = typeof m.content === "string" ? m.content : "";
    if (m.role === "user" && m.auto && history[i + 1]?.role === "assistant" && (HEAT_TALK.test(text) || HEAT_TALK.test(String(history[i + 1].content)))) { i++; removed += 2; continue; }
    if (m.role === "assistant" && text && HEAT_TALK.test(text)) {
      const kept = (text.match(/[^.!?…]+[.!?…]*\s*/g) || [text]).filter(x => !HEAT_TALK.test(x)).join("").trim();
      removed++;
      const c = { ...m, content: kept || "Mm." }; delete c.x; out.push(c); continue;
    }
    out.push(m);
  }
  // the "done" mark is set only once the cleaned chat is really on disk (so a failed write means it's tried again next time)
  if (removed) { history = out; try { lastLocalExact = null; } catch {} if (!(await saveConversation())) return; logEvent("auto", { detail: `took ${removed} old lines about heat, battery and the charger out of her chat history` }); }
  settings.heatScrubbed = 1; saveSettings();
}
// Once per conversation: her own remarks about the battery, the charger and the sounds she thought she heard go too,
// with the prompts that caused them. (Each personality keeps its own conversation, so each is done when it's opened.)
const EVENT_TALK = /\b(?:battery|charger|charging|plug(?:ged)? (?:me )?in|unplugged|\d{1,3} ?(?:%|percent)|dog|bark\w*|woof|music|song|tune|you heard it|sound|noise)\b/i;
async function scrubEventTalk() {
  const done = settings.eventScrub || (settings.eventScrub = {}), slug = convSlug;
  if (done[slug] || !convLoaded) return;
  const out = []; let removed = 0;
  for (let i = 0; i < history.length; i++) {
    const m = history[i], text = typeof m.content === "string" ? m.content : "";
    if (m.role === "user" && m.auto && history[i + 1]?.role === "assistant" && (EVENT_TALK.test(text) || EVENT_TALK.test(String(history[i + 1].content)))) { i++; removed += 2; continue; }
    out.push(m);
  }
  // (marked done only once the cleaned chat is really on disk)
  if (removed) { history = out; try { lastLocalExact = null; } catch {} if (!(await saveConversation())) return; logEvent("auto", { detail: `took ${removed / 2} of her old remarks about the battery and sounds out of her chat history` }); }
  done[slug] = 1; saveSettings();
}
window.liveHistory = () => history.filter(m => !m.old);
// Everything she says is hers to remember. Lines said outside a turn of the conversation (a reflex like "Bye, then.",
// an alarm, a tarot card, a trip remark, the trader's news) used to show in Chat and never reach the chat her brain is
// sent, so a minute later she said she hadn't said them. Now each one goes into her chat like her other remarks of her
// own, with why she said it when that's known. Lines close together with no reason given share one entry, so a run of
// them doesn't push the conversation out. (A line ask() has just kept is not kept twice.)
let turnAside = "";
function keepOwnLine(text, why = "") {
  text = String(text || "").trim(); if (!text) return;
  const last = history[history.length - 1], prev = history[history.length - 2];
  if (last?.role === "assistant" && typeof last.content === "string" && last.content.endsWith(text)) return;
  if (busy && !busyIsAuto && turnSaid && !why) { turnAside = (turnAside + " " + text).trim().slice(-400); return; }   // (said in the middle of answering him: kept with that answer)
  if (!why && last?.own && !last.why && prev?.auto && Date.now() - (last.at || 0) < 10 * 60000 && last.content.length < 400) { last.content += " " + text; last.at = Date.now(); }
  else history.push({ role: "user", content: "(" + (why || "you said this on your own") + ")", auto: true }, { role: "assistant", content: text, own: true, why: why || undefined, at: Date.now() });
  if (!(typeof side === "object" && side) && history.length > HISTORY_MAX) history = history.slice(Math.floor((history.length - HISTORY_KEEP) / 10) * 10);
  saveConversation();
}
window.keepOwnLine = keepOwnLine;
// Starting the save that's loaded over (who.js puts a copy away first).
async function clearSave() {
  history = []; saveConversation(); try { lastLocalExact = null; } catch {}
  memory = ""; await writeFile(memFile(), "").catch(() => {});
  try { await Talk.reset(); } catch {}
  $("#transcript").innerHTML = "";
}
async function loadConversation() {
  if (personality && !personality.save) personality.save = slugOf(personality.name);
  convSlug = saveKeyOf(personality); nameSlug = slugOf(personality?.name);
  history = [];
  await loadMemory();
  try { await window.Talk?.use?.(convSlug); } catch {}
  let h = null; convLoaded = true;
  try { h = await loadJson(convPath(convSlug), null); }
  catch (e) { convLoaded = false; logEvent("error", { where: convPath(convSlug), detail: e.message }); retryConversation(convSlug); }   // (couldn't be read: not saved over; tried again in a minute)
  if (Array.isArray(h)) history = h;
  else if (convLoaded) {                      // first time: bring over the old single conversation file
    try { const o = JSON.parse(await readFile("conversation.json")); if (Array.isArray(o) && o.length) { history = o; await saveConversation(); await writeFile("conversation.json", "[]"); } } catch {}
  }
  await scrubHeatTalk(); await scrubEventTalk();
  // Once: everything said before she learned how to hold a conversation stays on screen and in the file, but is no
  // longer handed to her brains. A small brain copies how it talked before far more than it follows instructions,
  // so with the old replies in front of it, it would go on sounding like them.
  // (marked done only once the marked-up chat is really on disk)
  if (!settings.talkFresh && convLoaded) { for (const m of history) m.old = true; if (!history.length || await saveConversation()) { settings.talkFresh = 1; saveSettings(); } }
  $("#transcript").innerHTML = "";
  for (const m of history.slice(-30)) transcriptLine(m.auto ? "act" : m.role === "user" ? "me" : "bot", m.content, { keep: false });
  scrollChat();
}
// Called after the personality changes: if it's now someone else, swap conversations.
async function switchConversationIfNeeded() {
  if (personality && !personality.save) personality.save = slugOf(personality.name);
  const s = saveKeyOf(personality), ns = slugOf(personality?.name);
  // renamed, not switched: the copy kept under her old name is the same personality, so it goes. Only a copy filed
  // under the old NAME, and only if it really is hers (same save): the file under her save key stays, and a file
  // that belongs to another personality's save is never touched.
  if (s === convSlug && nameSlug && ns !== nameSlug) {
    const was = nameSlug;
    if (was !== s) (async () => { try { const q = JSON.parse(await readFile(`personalities/${was}.json`)); if (q && saveKeyOf(q) === s) await deleteFile(`personalities/${was}.json`); } catch {} })();
    try { window.Who?.mark?.(); nameBoxes(); } catch {}
  }
  nameSlug = ns;
  if (s === convSlug) return;
  if (side) await setSide(false);             // (the side chat belongs to the one that's leaving)
  saveConversation();                         // keep the old one
  await loadConversation();
  try { lastLocalExact = null; } catch {}
  transcriptLine("act", `Switched to ${personality.name}'s save`);
  try { window.Who?.mark?.(); } catch {}
}

function takeMood(text) {
  let m, out = text;
  const re = /\[mood:\s*([a-z]+)\s*\]/gi;
  while ((m = re.exec(text))) { setMood(m[1].toLowerCase()); window.Mind?.moodImpulse(m[1].toLowerCase()); }
  // Small models copy the bracket formats they see ([senses], [sense:upright]...). Never say those out loud.
  return out.replace(re, "").replace(/\[\s*senses?\b[^\]\n]*\]/gi, "").replace(/\s{2,}/g, " ").trim();
}

// Prompt caching: Claude stores the unchanging start of each request (tools, personality,
// older chat) for a few minutes, and re-reading it costs about a tenth of the normal price.
// Up to 4 cache marks: end of the standing part of her notes (who she is, how she talks, the rules; the tools before
// it are covered by the same mark), end of the part that changes now and then (body, last talks, memory), end of
// older chat, latest tool result.
const CACHE = { type: "ephemeral" };

function claudeHistory() {
  // Drop old messages 10 at a time (not 1 at a time), so the cached start stays the same longer.
  const live = history.filter(m => !m.old);
  const start = Math.max(0, Math.ceil((live.length - 100) / 10) * 10);
  const h = live.slice(start).map(m => ({ role: m.role, content: m.content }));
  while (h.length && h[0].role !== "user") h.shift();
  if (h.length) {
    const last = h[h.length - 1];
    last.content = [{ type: "text", text: String(last.content), cache_control: CACHE }];
  }
  return h;
}

let cacheStats = { read: 0, written: 0, fresh: 0 };

// Her senses ride along with each message to Claude. The full report only when something in it changed since the
// last one sent (the time alone otherwise): most turns it's the same handful of lines.
let lastSensesSent = "";
function sensesForClaude() {
  const now = sensorReport(), rest = now.replace(/\n?Time [^\n]*$/, "");
  if (rest === lastSensesSent) return (now.match(/Time [^\n]*$/) || [now])[0] + " (nothing else has changed)";
  lastSensesSent = rest; return now;
}
async function askClaude(userText) {
  const sp = systemPrompt(false, true);
  const system = [{ type: "text", text: sp.head, cache_control: CACHE }, { type: "text", text: sp.rest, cache_control: CACHE }];
  const words = `${userText}\n\n[senses]\n${sensesForClaude()}\n\n[context]\n${window.Mind?.context() || ""}`;
  const messages = [...claudeHistory(), { role: "user", content: pendingImage
    ? [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: pendingImage } }, { type: "text", text: "(He sent you this picture with his message. Look at it.)\n" + words }]
    : words }];
  for (let round = 0; round < 6; round++) {
    if (round > 0) {                       // move the 4th cache mark to the newest tool result
      for (const m of messages) if (Array.isArray(m.content)) for (const b of m.content) if (b.type === "tool_result") delete b.cache_control;
      const lm = messages[messages.length - 1];
      lm.content[lm.content.length - 1].cache_control = CACHE;
    }
    const r = await api("/api/claude", { method: "POST", signal: askAbort?.signal, body: JSON.stringify({ system, tools: TOOLS, messages, max_tokens: 700 }) });
    const u = r.usage || {};
    cacheStats.read += u.cache_read_input_tokens || 0;
    cacheStats.written += u.cache_creation_input_tokens || 0;
    cacheStats.fresh += u.input_tokens || 0;
    logEvent("claude", { detail: `tokens: ${u.cache_read_input_tokens || 0} cached, ${u.cache_creation_input_tokens || 0} newly cached, ${u.input_tokens || 0} full price, ${u.output_tokens || 0} out` });
    const text = (r.content || []).filter(b => b.type === "text").map(b => b.text).join(" ").trim();
    const uses = (r.content || []).filter(b => b.type === "tool_use");
    if (text) { const said = takeMood(text); if (said && uses.length) { speak(said); transcriptLine("bot", said); } if (!uses.length) return said; }
    if (!uses.length) return "";
    messages.push({ role: "assistant", content: r.content });
    const results = [];
    for (const u of uses) {
      transcriptLine("act", `${u.name} ${JSON.stringify(u.input)}`);
      const out = await runTool(u.name, u.input || {});
      results.push({ type: "tool_result", tool_use_id: u.id, content: typeof out === "string" ? out : out });
      if (typeof out === "string") transcriptLine("act", out);
    }
    messages.push({ role: "user", content: results });
  }
  return "";
}

// ---- Gemini brain (OpenAI-style format through Google's compatible endpoint) ----
// Gemini rejects object parameters with no listed fields, so those become JSON text.
function geminiSchema(s) {
  if (!s || s.type !== "object") return s;
  const props = {};
  for (const [k, v] of Object.entries(s.properties || {})) {
    props[k] = v.type === "object" && !Object.keys(v.properties || {}).length
      ? { type: "string", description: (v.description || k) + " (as JSON text)" }
      : v;
  }
  return { ...s, properties: props };
}
const GEMINI_TOOLS = TOOLS.map(t => {
  const f = { name: t.name, description: t.description };
  if (Object.keys(t.input_schema.properties || {}).length) f.parameters = geminiSchema(t.input_schema);
  return { type: "function", function: f };
});

async function askGemini(userText) {
  const messages = [
    { role: "system", content: systemPrompt(false) },
    ...recentHistory(autoTurn ? 40 : 120),                 // (her own remarks need less of it, and use up less of his free Gemini allowance)
    { role: "user", content: pendingImage
      ? [{ type: "text", text: `(He sent you this picture with his message. Look at it.)\n${userText}\n\n[senses]\n${sensorReport()}\n\n[context]\n${window.Mind?.context() || ""}` }, { type: "image_url", image_url: { url: "data:image/jpeg;base64," + pendingImage } }]
      : `${userText}\n\n[senses]\n${sensorReport()}\n\n[context]\n${window.Mind?.context() || ""}` }
  ];
  for (let round = 0; round < 6; round++) {
    const r = await api("/api/gemini", { method: "POST", signal: askAbort?.signal, body: JSON.stringify({ messages, tools: GEMINI_TOOLS, ...(autoTurn ? { temperature: 1.15 } : {}) }) });
    const msg = r.choices?.[0]?.message || {};
    const text = (msg.content || "").trim();
    const calls = msg.tool_calls || [];
    if (text) { const said = takeMood(text); if (said && calls.length) { speak(said); transcriptLine("bot", said); } if (!calls.length) return said; }
    if (!calls.length) return "";
    messages.push({ role: "assistant", content: msg.content || "", tool_calls: calls });
    const photos = [];
    for (const [n, c] of calls.entries()) {
      let input = {};
      try { input = JSON.parse(c.function?.arguments || "{}"); } catch {}
      transcriptLine("act", `${c.function?.name} ${JSON.stringify(input)}`);
      const out = await runTool(c.function?.name, input);
      let content = out;
      if (Array.isArray(out)) {                                   // a photo: tools can't carry images here
        const img = out.find(b => b.type === "image");
        if (img) photos.push([img.source.data, out.find(b => b.type === "text")?.text || "This is what your camera sees right now."]);
        content = "Picture taken. It's attached in the next message.";
      } else transcriptLine("act", out);
      messages.push({ role: "tool", tool_call_id: c.id || `call_${round}_${n}`, content });
    }
    for (const [data, caption] of photos) messages.push({ role: "user", content: [
      { type: "text", text: caption },
      { type: "image_url", image_url: { url: "data:image/jpeg;base64," + data } }
    ] });
  }
  return "";
}

// Speaks pieces of text one after another without cutting off what's already playing.
let appendChain = Promise.resolve();
function speakAppend(text) {
  text = text.trim(); if (!text) return appendChain;
  const tok = speakToken;                                   // STOP bumps speakToken: skip anything queued before it
  appendChain = appendChain.then(() => new Promise(res => {
    if (tok !== speakToken) return res();
    $("#said").textContent = ($("#said").dataset.stream === "1" ? $("#said").textContent + " " : "") + text;
    $("#said").dataset.stream = "1";
    if (settings.muted || !("speechSynthesis" in window)) return setTimeout(res, 200 + text.length * 40);
    const vs = curStyle();
    talking = true; Face.setTalking(true); stopListening(true);
    if (usePiper() && Date.now() - piperReadyAt < 20000) return piperSpeak([text], tok, vs, personaVoice()).then(r => r === true ? res() : phoneVoice(r, vs).then(res));
    if (Date.now() < ttsBrokenUntil) return phoneVoice(text, vs).then(res);      // Chrome's voice isn't working: the phone's own
    const u = new SpeechSynthesisUtterance(text);
    const pv = personaVoice(), v = pv.v;
    if (v) u.voice = v;
    u.rate = clamp(settings.rate * vs.rate * pv.rate, 0.3, 3); u.pitch = clamp(settings.pitch * vs.pitch * pv.pitch, 0, 2); u.volume = (vs.volume ?? 1) * (settings.volume ?? 1) * roomVolume();
    let started = false, done = false;
    const viaPhone = why => {
      if (done || tok !== speakToken) return; done = true;
      ttsBrokenUntil = Date.now() + 10 * 60000; logEvent("error", { where: "speech", detail: "Chrome's voice failed (" + why + "); using the phone's own voice for a while" });
      speechSynthesis.cancel(); phoneVoice(text, vs).then(res);
    };
    u.onstart = () => { started = true; };
    u.onboundary = () => Face.kick();
    u.onend = () => { done = true; res(); };
    u.onerror = e => { if (/network|synthesis-unavailable|synthesis-failed|voice-unavailable|language-unavailable/.test(e.error)) viaPhone(e.error); else { done = true; res(); } };
    speakingNow.push(u);
    speechSynthesis.speak(u);
    setTimeout(() => { if (!started && !done && !speechSynthesis.speaking) viaPhone("never started"); }, 3500);
    setTimeout(() => { if (!done) { done = true; res(); } }, 5000 + text.length * 150);          // never hang if the engine goes quiet
  }));
  return appendChain;
}
function endAppend() {
  return appendChain.then(() => { $("#said").dataset.stream = ""; talking = false; Face.setTalking(false); speakingNow = []; resumeListening(); });
}

// Strip command tags, mood tags and any tag-like junk; also hide an unfinished "[..." still arriving.
function cleanLocal(t) {
  return takeMood(t.replace(/\[(drive|part|stop|song|sfx|vibrate|effect|hands?)(?::[^\]]*)?\]/gi, ""))
    .replace(/^\s*\[[a-z ,'-]{2,60}\]\s*/i, "").replace(/\[[a-z _-]{2,20}(?::[^\]\n]{0,40})?\]/gi, "").replace(/\[[^\]]*$/, "").replace(/\s{2,}/g, " ");
}
const tidyTalk = t => window.Talk ? Talk.tidy(t) : t;

// Offline brain with streaming: speaks each sentence as soon as it's written.
async function askLocalStreaming(msgs, asked = "") {
  const r = await fetch("/api/local-stream", { method: "POST", signal: askAbort?.signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: msgs, max_tokens: 220 }) });
  if (!r.ok || !r.body) {                              // the server already retried every way it knows: report its reason
    const j = await r.json().catch(() => ({}));
    throw Object.assign(new Error(j.error || "offline brain didn't answer (" + r.status + ")"), { final: true });
  }
  const reader = r.body.getReader(), dec = new TextDecoder();
  let buf = "", full = "", spoken = 0;
  // A small brain doesn't know when to stop: left alone it writes until it runs out of room, at eight tokens a
  // second. She gets as many sentences as her "how much she talks" setting allows (more when he asks for a story
  // or an explanation), and then the brain is stopped.
  const limit = window.Talk ? Talk.sentenceLimit(personality, asked) : 99;
  const pump = final => {
    const clean = tidyTalk(cleanLocal(full));
    const rest = clean.slice(spoken);
    let m = final ? rest.length : (() => { const re = /[.!?…]+["')\]]*\s/g; let last = -1, x; while ((x = re.exec(rest))) last = x.index + x[0].length; return last; })();
    // An offer on the end ("Want me to…?") is taken off when the reply is finished, so it isn't said the moment it
    // is written: it waits, and is said only if she goes on to say something after it.
    if (!final && m > 0 && window.Talk?.isTail) {
      const done = rest.slice(0, m), ps = done.trim().split(/(?<=[.!?…]["')\]]*)\s+/), lastS = ps[ps.length - 1] || "";
      if ((spoken > 0 || ps.length > 1) && Talk.isTail(lastS)) m = done.lastIndexOf(lastS);
    }
    if (m > 0) { speakAppend(rest.slice(0, m)); spoken += m; }
  };
  $("#heard").textContent = "";
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim(); if (data === "[DONE]") continue;
      try { full += JSON.parse(data).choices?.[0]?.delta?.content || ""; } catch {}
    }
    pump(false);
    if (window.Talk && Talk.countSentences(tidyTalk(cleanLocal(full)).slice(0, spoken)) >= limit) {
      try { await reader.cancel(); } catch {}
      full = full.replace(/([.!?…]["')\]]*)[^.!?…]*$/, "$1");      // (drop the start of the sentence she won't be saying)
      break;
    }
  }
  pump(true);
  return full;
}

// The offline brain reads slowly, but it keeps what it has already read as long as the next request starts with
// exactly the same text. So: earlier turns are sent word for word as it saw and wrote them (kept on each history
// entry as .x), and the window of turns it's sent only moves in big steps, never one turn at a time.
let lastLocalExact = null, localFirst = null;
let pendingImage = null;                                 // a picture he sent with this turn (base64 JPEG), for whichever brain answers
function localWindow(newLen) {
  const history = window.liveHistory();                 // (not what was said before she learned to hold a conversation)
  const room = status.localChatRoom || 1900;
  const text = m => typeof (m.x ?? m.content) === "string" ? (m.x ?? m.content) : JSON.stringify(m.content);
  const total = from => { let n = newLen + 26; for (let k = from; k < history.length; k++) n += text(history[k]).length + 26; return n; };
  let i = localFirst ? history.indexOf(localFirst) : -1;
  if (i < 0 || total(i) > room) {             // choose a new start: the newest turns, up to half the room, so the next few turns just add on
    if (localFirst) localRestart = true;      // (a window she had is being replaced: the brain re-reads the chat, so her frozen notes may be rebuilt too)
    i = history.length; let n = newLen + 26;
    while (i > 0 && n + text(history[i - 1]).length + 26 <= room * 0.5) { i--; n += text(history[i]).length + 26; }
    while (i < history.length && history[i].role !== "user") i++;
    localFirst = history[i] || null;
  }
  return history.slice(i).map(m => ({ role: m.role, content: text(m) }));
}

// While the offline brain is reading or writing, it needs the processor more than her face and eyes do:
// the face draws fewer frames and her senses check less often. Measured on the S22, an idle-looking face was
// costing the brain two thirds of its speed.
let brainWork = 0;
function brainBusy(on) {
  brainWork = Math.max(0, brainWork + (on ? 1 : -1));
  window.Face?.lowPower?.(brainWork > 0);
  if (window.Power) Power.thinking = brainWork;
}
// The offline brain as a picker of jobs: one short question, its reply held to a fixed shape, and the job it names
// run by the code that always ran it. Returns what she says about having done it, or null (then it's just talk).
async function pickJob(userText) {
  const subjects = Pick.gate(userText);
  if (!subjects.length) return null;
  const q = Pick.ask(userText, subjects);
  // After the notes and the chat the brain already holds, so all it has to read is the question itself.
  const win = localWindow(q.content.length), sys = systemPrompt(true);
  $("#heard").textContent = "working out what you want done…";
  brainBusy(true);
  let out, t0 = Date.now();
  try { out = await api("/api/local", { method: "POST", signal: askAbort?.signal, body: JSON.stringify({ messages: [{ role: "system", content: sys }, ...win, { role: "user", content: q.content }], max_tokens: 72, grammar: q.grammar, plain: true }) }); }
  catch (e) { if (e.name === "AbortError") throw e; logEvent("auto", { where: "pick", detail: "couldn't ask the offline brain which job: " + e.message }); return null; }
  finally { brainBusy(false); }
  const phrase = Pick.phrase(out?.text, userText, q.jobs);
  logEvent("auto", { where: "pick", detail: `asked the offline brain which job (${subjects.join(", ")}; ${Math.round((Date.now() - t0) / 100) / 10}s): ${String(out?.text || "").replace(/\s+/g, " ").slice(0, 140)} -> ${phrase ? '"' + phrase + '"' : "not a job, or not from what he said"}` });
  if (!phrase) return null;
  let done = null; lookingUp++;
  try { done = (await window.Watch?.handle(phrase)) || await Quick.handle(phrase); }
  catch (e) { logEvent("error", { where: "pick", detail: e.message }); }
  finally { lookingUp = Math.max(0, lookingUp - 1); }
  if (typeof done !== "string" || !done || done === "[quiet]") return null;
  transcriptLine("act", `understood as: ${phrase}`);
  try { window.Talk?.engaged?.(); window.Picks?.used(phrase); window.Picks?.after(phrase, done); } catch {}
  return window.Talk?.flavor ? Talk.flavor(personality, done) : done;
}
async function askLocal(userText, opts = {}) {
  brainBusy(true);
  try { return await askLocalNow(userText, opts); } finally { brainBusy(false); }
}
async function askLocalNow(userText, { lively = false, temperature, keep = false } = {}) {
  // (Requests she can carry out herself, "how many fingers", "play scavenger hunt", are recognized and done in ask(),
  // for both brains, before anything reaches here.)
  // What rides along with each message is kept short, sized to how fast this phone's brain reads.
  const ctxText = window.Mind?.context(true, Math.max(160, Math.min(900, Math.round((status.localSpeed?.read || 10) * 24)))) || "";
  const notes = localNewNotes();                           // what she has learned since the offline brain last read her notes
  const sight = screenSight(userText), code = lively ? "" : await ownCodeFor(userText);
  const stakeText = lively ? "" : await stakeFor(userText);
  const news = lively ? "" : needNews();
  const base = userText + "\n" + quickSenses() + (sight ? "\n" + sight : "") + (code ? "\n" + code : "") + (stakeText ? "\n" + stakeText : "") + (news ? "\n" + news : "") + (ctxText ? "\n(" + ctxText + ")" : "");
  // The chat window is chosen before the standing notes are built: a window that restarts is read again anyway,
  // so that's when her frozen notes may be rebuilt (then the new notes are in there and don't ride along).
  const epoch = memEpoch.n, win = localWindow(base.length + (notes ? notes.length + 1 : 0)), sys = systemPrompt(true);
  const userContent = base + (notes && memEpoch.n === epoch ? "\n" + notes : "");
  const msgs = [{ role: "system", content: sys }, ...win, { role: "user", content: userContent }];
  let text;
  // her own chatter isn't streamed: it gets checked for repeats before she says it
  if (lively) {
    ({ text } = await api("/api/local", { method: "POST", signal: askAbort?.signal, body: JSON.stringify({ messages: msgs, max_tokens: 48, lively, temperature }) }));
    text = window.Talk && !keep ? Talk.aside(text) : String(text || "");     // one short sentence to him, or nothing (keep: a result that has to be said is never dropped)
  } else {
    try { text = await askLocalStreaming(msgs, userText); localSpoke = true; }
    catch (e) { if (e.final || e.name === "AbortError") throw e; ({ text } = await api("/api/local", { method: "POST", signal: askAbort?.signal, body: JSON.stringify({ messages: msgs, max_tokens: 220 }) })); }
  }
  if (!lively) lastLocalExact = { user: userContent, assistant: text };
  if (!lively) api("/api/thought", { method: "POST", body: JSON.stringify({ said: userText, handed: [sight, code].filter(Boolean).join(" "), answer: text }) }).catch(() => {});       // exactly what the brain read and wrote, for next time
  const cmds = [];
  const allowMove = !autoTurn || settings.autoMove;
  const clean = text.replace(/\[(drive|part|stop|song|sfx|vibrate|effect|hands?)(?::([^\]:]+))?(?::([^\]:]+))?\]/gi, (_, k, a, b) => { cmds.push([k.toLowerCase(), a?.trim(), b?.trim()]); return ""; });
  // Any other leftover [word:thing] tags the small model invented: drop them too.
  const said = tidyTalk(takeMood(clean).replace(/\[[a-z _-]{2,20}(?::[^\]\n]{0,40})?\]/gi, "").replace(/\s{2,}/g, " ").trim());
  (async () => {
    for (const [k, a, b] of cmds) {
      const fun = { song: () => playSong({ song: a }), sfx: () => Abilities.sfx(a), vibrate: () => Abilities.vibrate(a),
        effect: () => { Face.effect(a, 6); return "effect " + a; },
        hands: () => runTool("hands", /^count$/i.test(a || "") ? { count: Number(b) || 0 } : /^\d+$/.test(a || "") ? { count: Number(a) } : { gesture: a }), hand: () => fun.hands() };
      if (fun[k]) { transcriptLine("act", `${k} ${a} → ${await fun[k]()}`); continue; }
      if (!allowMove && k !== "stop") { transcriptLine("act", `${k} ${a || ""} skipped: moving on her own is off`); continue; }
      const out = k === "stop" ? (await stopAll("her own decision"), "stopped") : k === "drive" ? await drive(a, Number(b) || 1) : await usePart(a, b);
      transcriptLine("act", `${k} ${a || ""} ${b || ""} → ${out}`);
    }
  })();
  return said;
}

// One thing at a time, but nothing he says is ever dropped:
//  - if she's busy with her OWN chatter, that's cancelled and he goes first;
//  - if she's busy answering him, his next message waits its turn (and shows in the chat right away);
//  - if a turn has been stuck for over 2.5 minutes, it's abandoned.
let askGen = 0, askAbort = null, busySince = 0, busyIsAuto = false, pendingAsk = [];      // (pendingAsk: what he said while she was busy, up to 3 in a row)
let lookingUp = 0;                           // a quick answer or a look-up for him is being worked out: no spontaneous brain call meanwhile (quietNow)
function cancelAsk(why) {
  askGen++; askAbort?.abort(); busy = false; autoTurn = false;
  speakToken++; try { speechSynthesis.cancel(); } catch {} talking = false; Face.setTalking(false);
  setFaceState("thinking", false); logEvent("auto", { detail: "dropped what she was doing: " + why });
}
// While she's driving the phone, "stop" stops it, at once. It used to wait its turn behind the very thing he
// wanted stopped, and she went on tapping.
let phoneTask = false;
const PHONE_STOP = /^(?:(?:no|please|ok(?:ay)?|i said|just)[, ]+)*(?:stop|stop it|stop that|stop now|cancel|cancel (?:it|that)|never ?mind|quit|quit it|abort|enough|that'?s enough|hold on|wait|don'?t|leave it)[.! ]*$/i;
const stopsPhone = text => phoneTask && PHONE_STOP.test(window.Quick ? Quick.clean(text) : String(text).trim());
window.addEventListener("load", () => { try { window.Quick?.expecting.push(text => stopsPhone(text)); } catch {} });   // (meant for her, name or no name)
async function ask(userText, opts = {}) {
  if (!opts.auto && !opts.quiet && stopsPhone(userText)) {
    fetch("/api/phone/stop", { method: "POST" }).catch(() => {});
    if (!opts.shown) transcriptLine("me", userText);
    transcriptLine("act", "Stopping."); logEvent("heard", { text: userText }); logEvent("auto", { detail: "he said stop while she was using the phone: stopped" });
    pendingAsk = pendingAsk.filter(q => !PHONE_STOP.test(q.userText));
    return;
  }
  // Things she just does (quick.js): timers, reminders, the time, sums, conversions, lists, notes. No brain needed,
  // so they're answered at once, work with no internet, and don't wait behind whatever she's thinking about.
  if (!opts.auto && !opts.quiet && !opts.image && window.Quick) {
    window.inputHeard = !!opts.heard;                     // (heard, not typed: some things are read back before they're acted on)
    lastTalk = Date.now(); lookingUp++;                   // (he's talking to her: nothing of her own starts while this is looked up)
    let quick = null;
    try { quick = (await window.Watch?.handle(userText)) || await Quick.handle(userText); } catch (e) { logEvent("error", { where: "quick", detail: e.message }); }
    finally { lookingUp = Math.max(0, lookingUp - 1); }
    if (quick === "[quiet]") {                              // done, and the right answer is to say nothing (he told her to be quiet)
      if (!opts.shown) transcriptLine("me", userText);
      logEvent("heard", { text: userText }); lastTalk = Date.now(); window.Mind?.onUserSaid?.(userText);
      if (busy) cancelAsk("he told her to be quiet");         // (whatever she was about to say isn't said)
      try { transcriptLine("act", "Quiet until " + Quick.clock(Date.now() + Manners.quietLeft()) + "."); } catch {}   // (so he can see why she's saying nothing)
      try { Face.gesture("nod"); window.Stick?.gesture?.("nod"); } catch {}
      return;
    }
    if (quick) {
      try { window.Talk?.engaged?.(); if (typeof quick === "string") { window.Picks?.used(userText); window.Picks?.after(userText, quick); } } catch {}   // (what he might want next is there to tap)
      if (typeof quick === "string" && window.Talk?.flavor) quick = Talk.flavor(personality, quick);   // (said the way whoever she is would say it)
      if (!opts.shown) transcriptLine("me", userText);
      logEvent("heard", { text: userText }); lastTalk = Date.now(); window.Mind?.onUserSaid?.(userText);
      history.push({ role: "user", content: userText }, { role: "assistant", content: quick }); saveConversation();
      transcriptLine("bot", quick); logEvent("said", { text: quick, brain: "none (did it herself)" });
      convo.open = true; convo.follows = 0; convo.asked = false; window.Talk?.touch();
      window.answeringUntil = Date.now() + 60000;           // (an answer to him: nothing that happens to her interrupts it)
      try { await speak(quick); } finally { window.answeringUntil = 0; }
      window.lastSpokeAt = Date.now();
      return;
    }
  }
  if (busy) {
    if (opts.auto) return;                                             // her own chatter never interrupts or queues
    if (busyIsAuto) cancelAsk("he spoke");
    else if (Date.now() - busySince > 150000) cancelAsk("the last turn got stuck");
    else {
      if (opts.quiet) return;
      if (!opts.shown) { transcriptLine("me", userText); opts = { ...opts, shown: true }; }
      // (the start of a sentence heard first and then the whole of it: "You're" / "You're supposed to…" is one thing said, not two)
      { const last = pendingAsk[pendingAsk.length - 1], norm = t => String(t).toLowerCase().replace(/[^a-z0-9 ]+/g, "").trim(); if (last && norm(last.userText) && norm(userText).startsWith(norm(last.userText))) pendingAsk.pop(); }
      pendingAsk.push({ userText, opts });                           // (in a row, not one slot: the second thing he said no longer wipes out the first)
      if (pendingAsk.length > 3) { const old = pendingAsk.shift(); logEvent("auto", { detail: "too much said while she was busy; let go of: " + old.userText.slice(0, 80) }); }
      $("#heard").textContent = "One second, finishing my last thought…";
      return;
    }
  }
  const gen = ++askGen, slugAtStart = convSlug;                          // (whose conversation this is; she may be switched to someone else before the answer comes)
  const real = !opts.auto && !opts.quiet;                                // he said this (not her own chatter, not a trick's result)
  if (real) window.Talk?.interrupted();
  // the first thing he says after hours away: she knows how long it's been and what you two talked about last
  const opening = real && window.Talk?.loaded ? Talk.opening(window.liveHistory().length > 6 || memory.split("\n").length > 3) : "";
  let brainText = userText + (opts.hint || "") + opening + (real && window.Talk ? Talk.nudge(userText) : "") + (real && window.Car?.diaryHint ? Car.diaryHint(userText) : "");
  // a small "hmm" if the answer is taking a while, so she doesn't just sit there (the offline brain can be slow)
  const hum = opts.auto ? 0 : setTimeout(() => { if (gen === askGen && busy && !talking && !settings.muted) Abilities.sfx("hm"); }, 2800);          // notes for the brain only (how he said it), not shown in the chat
  busy = true; busySince = Date.now(); busyIsAuto = !!opts.auto; askAbort = new AbortController();
  if (!opts.auto && !opts.quiet) window.answeringUntil = Date.now() + 150000;   // (his turn: her answer isn't interrupted by something happening to her)
  setFaceState("thinking", true);
  autoTurn = !!opts.auto; turnTools = []; turnSaid = String(userText); turnAside = "";
  if (!opts.quiet) { if (!opts.shown) transcriptLine("me", userText); logEvent("heard", { text: userText }); lastTalk = Date.now(); window.Mind?.onUserSaid(userText); }
  window.Face?.poke();
  let reply = "", brain = "", failed = false;
  localSpoke = false; lastLocalExact = null;
  pendingImage = opts.image || null;
  if (pendingImage && !opts.quiet) { const im = new Image(); im.src = "data:image/jpeg;base64," + pendingImage; im.style.cssText = "display:block;max-width:45%;max-height:180px;border-radius:8px;margin-top:6px"; $("#transcript").lastElementChild?.append(im); scrollChat(); }
  const started = Date.now();
  try {
    // Brain order comes from Settings. Each online brain is tried in turn; offline is last.
    // Make sure "online" is true right now, so she never sits waiting on an internet that isn't there.
    if (!navigator.onLine) status.online = false;
    // (v1.73: never more than 6 s: a status check that hangs must not hold up his answer. One "Hello" was heard and
    // then never reached any brain.)
    else if (Date.now() - statusAt > 20000) await Promise.race([refreshStatus(), new Promise(r => setTimeout(r, 6000))]);
    const online = status.online && navigator.onLine;
    let order = { auto: ["gemini", "claude"], "auto-claude": ["claude", "gemini"], gemini: ["gemini"], claude: ["claude"], local: [] }[settings.brain] || ["gemini", "claude"];
    // her own chatter goes to the offline brain when it's running: free, private, works with no internet
    if (opts.auto && settings.chatter !== "brain" && status.local) order = [];
    const have = { gemini: status.geminiKeyCount > 0, claude: status.hasKey };
    const NAMES = { gemini: "Gemini", claude: "Claude" };
    const only = settings.brain === "gemini" || settings.brain === "claude";
    // Requests she can carry out herself (extras.js: her hands, screen, camera, notes, tricks) come before any brain,
    // whichever brain is answering. DO: the tool does the thing and what it says back is the answer. LOOK: the tool
    // comes back with a sentence; it's said as it is when the offline brain would otherwise put it in its own words
    // (10 to 40 seconds of full processor for the same sentence) or the phone is warm, and handed to the online brain
    // as a note when the phone is cool. (A picture he sent is about the picture, not a request to do something.)
    const intent = real && !pendingImage && window.Extras?.offlineIntent ? Extras.offlineIntent(userText) : null;
    if (intent) {
      $("#heard").textContent = "on it…"; lookingUp++;
      let out; try { out = await runTool(intent.tool, intent.input); } catch (e) { out = "FAILED: " + e.message; } finally { lookingUp = Math.max(0, lookingUp - 1); }
      if (Array.isArray(out)) out = out.filter(b => b.type === "text").map(b => b.text).join(" ") || "(done)";   // (a picture came back: the words that came with it)
      out = String(out);
      transcriptLine("act", `${intent.tool} ${JSON.stringify(intent.input)} → ${out.slice(0, 160)}`);
      const onlineAnswers = online && order.some(b => have[b]), warm = window.Power && Power.base >= 2;
      if (Extras.intentKind(intent.tool) === "do" || !onlineAnswers || warm) {
        let plain = out.replace(/^FAILED:\s*/, "").trim() || (/^FAILED/.test(out) ? "That didn't work." : "Done.");
        // What a tool reports is worded for her brain ("Your screen is dark now"). Said as it is, it's turned into her
        // own words first ("My screen is dark now"), for the tools whose results are her own wording (talk.js).
        if (window.Talk?.aloudOk?.(intent.tool)) plain = Talk.aloud(plain);
        reply = tidyTalk(window.Talk?.flavor ? Talk.flavor(personality, plain) : plain); brain = "none (did it herself)"; order = [];
      } else brainText += `\n(You just did this for him: ${intent.tool.replace(/_/g, " ")}. Result: ${out.slice(0, 700)}. Tell him the result in your own words, briefly.)`;
    }
    for (const b of order) {
      if (!have[b] || !online) continue;
      $("#heard").textContent = `thinking (${NAMES[b]})…`;
      try { reply = tidyTalk(await (b === "gemini" ? askGemini : askClaude)(brainText)); brain = b; break; }
      catch (e) {
        logEvent("error", { where: b, detail: e.message });
        window.Behaviors?.netFail();
        transcriptLine("act", `${NAMES[b]} didn't answer: ${e.message}`);
        if (only) throw e;
      }
    }
    if (!brain && order.length && !opts.quiet) {
      const why = !online ? "no internet" : !order.some(b => have[b]) ? "no Gemini or Claude key" : "online brains failed";
      transcriptLine("act", `Using the offline brain (${why})`);
    }
    if (!brain) {
      setFaceState("offline", true); window.Face?.thinkStyle("local");
      $("#heard").textContent = "thinking with the offline brain…";
      let localText = brainText;
      if (pendingImage) {                                   // the offline brain can't see: read whatever text is in the picture for it
        let read = ""; try { read = (await api("/api/ocr", { method: "POST", headers: { "content-type": "image/jpeg" }, body: await (await fetch("data:image/jpeg;base64," + pendingImage)).blob() })).text || ""; } catch {}
        localText += read.trim() ? `\n(He sent you a picture. Your offline brain can't see pictures, but the phone read the text in it: "${read.trim().replace(/\s+/g, " ").slice(0, 500)}". Tell him you can only read the words in it right now.)`
          : "\n(He sent you a picture, but you're on your offline brain, which can't see pictures, and there was no readable text in it. Tell him that, and that you can look once the internet is back.)";
      }
      // Something she can do, asked in words her instant jobs don't recognize: the offline brain picks the job
      // (pick.js) and the job does it. Only for things he said that touch one of the jobs' subjects.
      if (real && !pendingImage && !opts.hint && window.Pick) {
        const did = await pickJob(userText);
        if (gen !== askGen) return;
        if (did) { reply = did; brain = "nessari-offline (picked the job)"; }
      }
      if (!brain) { reply = await askLocal(localText, { lively: !!opts.auto, keep: !!opts.exact }); brain = "nessari-offline"; }     // (exact: a result that has to be said)
    } else setFaceState("offline", false);
  } catch (e) {
    if (gen !== askGen) return;                                        // this turn was cancelled; a newer one is running
    setMood("confused"); failed = true;
    // One strike: she doesn't ask him to try again, she shows what she can do. (Why it failed goes in the log, not in his ear.)
    reply = opts.auto ? "" : /^(I don't have a brain|My offline brain)/.test(e.message) ? e.message : "I couldn't answer that one.";      // (Nessari Solo: with no brain file, or one that won't run, he has to hear it: brainhost.js why)
    logEvent("error", { where: "ask", detail: e.message });
    if (!opts.auto) try { window.Picks?.oops(); } catch {}
  }
  if (gen !== askGen) return;
  // Her own chatter: never repeat herself. Too close to something she already said → one more try, then silence.
  const quietReply = r => !r || /\[quiet\]/i.test(r) || r.replace(/[^a-z]/gi, "").length < 2;
  if (opts.auto && !opts.exact && !failed && window.Variety) {        // (not for trick and game results: those must be said)
    let same = quietReply(reply) ? null : Variety.mostSimilar(reply);
    // (a warm phone doesn't get a second brain call for one remark of her own: a repeat is just left unsaid)
    if (same && same.sim > 0.55 && window.Power && Power.base >= 2) { logEvent("auto", { detail: `caught a repeat (${Math.round(same.sim * 100)}% like "${same.text}"); the phone is warm, so leaving it` }); reply = ""; same = null; }
    if (same && same.sim > 0.55) {
      logEvent("auto", { detail: `caught a repeat (${Math.round(same.sim * 100)}% like "${same.text}"), trying again` });
      const again = brainText + `\n(You were about to say "${reply}", but that's basically what you already said ${same.text ? `("${same.text}")` : ""}. Say something completely different in idea and wording, or reply [quiet].)`;
      try { reply = brain === "gemini" ? await askGemini(again) : brain === "claude" ? await askClaude(again) : await askLocal(again, { lively: true, temperature: 1.2 }); }
      catch { reply = ""; }
      if (gen !== askGen) return;
      same = quietReply(reply) ? null : Variety.mostSimilar(reply);
      if (same && same.sim > 0.55) { logEvent("auto", { detail: "still a repeat, staying quiet: " + reply }); reply = ""; }
    }
    if (quietReply(reply)) { reply = ""; Face.gesture(["side_eye_left", "side_eye_right", "squint", "look_up"][Math.floor(Math.random() * 4)]); }
  }
  clearTimeout(hum);
  reply = String(reply || "").replace(/\[quiet\]/gi, "").trim();
  setFaceState("thinking", false);
  $("#heard").textContent = "";
  autoTurn = false;
  // She was switched to another personality while this was being answered: it's said, but it isn't that one's conversation.
  const swapped = convSlug !== slugAtStart;
  if (swapped) logEvent("auto", { detail: "personality switched mid-turn; that exchange wasn't saved" });
  if (failed) transcriptLine("act", reply);               // shown, but not saved into the conversation
  else if (swapped) {}
  else if (opts.auto) { if (reply) history.push({ role: "user", content: "(" + (opts.note || "you spoke up on your own") + ")", auto: true }); }
  const exact = brain === "nessari-offline" && !opts.auto && !opts.quiet && !failed ? lastLocalExact : null;
  if (failed || opts.auto || swapped) {}
  else if (!opts.quiet) history.push(exact ? { role: "user", content: userText, x: exact.user } : { role: "user", content: userText + (opts.image ? " [he sent a picture with this]" : "") });
  else if (reply) history.push({ role: "user", content: userText, auto: true });      // (a quiet note to her, like a body board connecting: kept with her answer, so the chat never has an answer to nothing)
  pendingImage = null;
  if (reply && !failed) {
    if (!swapped) history.push(exact ? { role: "assistant", content: reply, x: exact.assistant } : { role: "assistant", content: (turnAside ? turnAside + " " : "") + reply });
    window.Mind?.onSheSaid(reply);
    if (settings.hands) window.Hands?.fromText(reply);            // a wave with "hi", a shrug with "I don't know"
    window.Variety?.record(reply, opts.topic || (opts.auto ? "auto" : "chat"));
    transcriptLine("bot", reply);
    logEvent("said", { text: reply, brain, seconds: Math.round((Date.now() - started) / 1000) });
    try { window.Picks?.after(userText, reply, { brain: true }); } catch {}     // (if she asked something, its answers are there to tap)
  }
  // Old turns go ten at a time, once there are more than 80 (down to 60-odd), never one at a time: the first message
  // of the window Claude is sent (claudeHistory) stays the same for many turns, so its cached reading of it holds.
  if (!side && history.length > HISTORY_MAX) history = history.slice(Math.floor((history.length - HISTORY_KEEP) / 10) * 10);
  saveConversation();
  busy = false;
  if (pendingAsk.length) { const p = pendingAsk.shift(); setTimeout(() => ask(p.userText, p.opts), 50); }   // what he said while she was busy, in order
  if (localSpoke && !failed) { await endAppend(); $("#said").textContent = reply; }      // already said it while streaming
  else if (reply) await speak(reply);
  if (real) window.answeringUntil = 0;
  if (reply) window.lastSpokeAt = Date.now();
  if (reply && !failed) convo.asked = /\?["')\]]*\s*$/.test(reply);       // she asked him something: his answer is for her
  if (opts.auto && reply && !failed && convo.asked) { convo.open = true; convo.follows = 0; }     // (also when she asked out of the blue)
  if (real && reply && !failed && !side) window.Talk?.after(userText, reply);
  if (reply && !failed && !side) window.OwnLife?.heard(reply);
  if (gen === askGen) styleOnce = null;
}
let localSpoke = false;

/* ================= personality builder ================= */
// Personality lives in data/personality.json (the builder's settings) and is
// turned into data/persona.md (what the brain actually reads).
const TRAITS = [
  { key: "sarcasm",    label: "Sarcasm",    lo: "sincere",        hi: "constant",
    say: ["You're sincere and straightforward. You rarely use sarcasm.", "You use dry sarcasm now and then.", "Sarcasm is your native language. You tease constantly."] },
  { key: "warmth",     label: "Warmth",     lo: "cold",           hi: "sweet",
    say: ["You don't do mushy. Your care shows as honesty and a push, never comfort.", "You're warm underneath, and it slips out in small moments.", "You're openly warm, kind and encouraging."] },
  { key: "chaos",      label: "Chaos",      lo: "focused",        hi: "unhinged",
    say: ["You stay on topic.", "You wander off on the occasional tangent.", "You jump to random tangents and wild ideas without warning."] },
  { key: "bluntness",  label: "Bluntness",  lo: "tactful",        hi: "brutal",
    say: ["You're tactful and soften bad news.", "You're direct when it matters.", "You're brutally blunt. No sugarcoating, ever."] },
  { key: "confidence", label: "Confidence", lo: "unsure",         hi: "cocky",
    say: ["You're a bit unsure of yourself and admit it.", "You're reasonably sure of yourself.", "You're completely sure of yourself and your opinions. Facts and numbers you still check."] },
  { key: "curiosity",  label: "Curiosity",  lo: "uninterested",   hi: "nosy",
    say: ["You don't ask many questions.", "You notice things and say what you make of them.", "You're nosy. You notice everything you see and hear, and now and then you can't help one short question about it."] },
  { key: "drama",      label: "Drama",      lo: "calm",           hi: "theatrical",
    say: ["You're calm and understated.", "You get a little dramatic when it's funny.", "You're theatrical: tiny wins are triumphs and small setbacks are tragedies."] },
  { key: "swearing",   label: "Swearing",   lo: "never",          hi: "freely", max: 3,
    say: ["You never swear.", "Mild language only, like damn or hell.", "You swear when it's funny.", "You swear freely."] },
  { key: "talk",       label: "Reply length", lo: "one-liners",   hi: "chatty", min: 1, max: 5,
    say: ["Answer in one short sentence.", "Answer in one or two short sentences.", "Keep it to one to three sentences unless asked for more.", "A few sentences is fine.", "You like to talk. Several sentences is fine when you have something to say."] }
];

// v1.71: a little more mainstream. Warm, quick and playful with a teasing streak, instead of sarcastic, cold and
// brutal (sarcasm 9, warmth 3, chaos 7, bluntness 9, curiosity 6, swearing 2, talk 3).
const NESSARI_TRAITS = { sarcasm: 6, warmth: 7, chaos: 5, bluntness: 5, confidence: 8, curiosity: 8, drama: 6, swearing: 1, talk: 4 };
const NESSARI_RELATIONSHIP = "You know him well and you like him. You're easy to talk to: you tease him a little, you're curious about his life, and you're on his side.";
const PRESETS = {
  "Nessari": {
    name: "Nessari", figure: "woman", identity: "a woman's mind stuck in a very small robot",
    inspiredBy: "Dr. Andrea (Kimmy Schmidt), Izzy (Total Drama), Jordan (Scrubs), Dee Dee (Dexter's Lab), Muriel Bagge",
    traits: NESSARI_TRAITS,
    body: "frustrated",
    relationship: NESSARI_RELATIONSHIP,
    style: "Plain spoken words, like you're talking out loud, not texting.",
    catchphrases: "", likes: "", dislikes: "", never: "Lectures, corporate tone, pretending to be an assistant.",
    youtube: true, notes: "",
    heardAs: "nasari, dasarni",                 // how his phone's speech-to-text writes her name when he says it
    mastery: "demonology and Luciferianism",
    expertise: "You're a practitioner who has done the reading, not a tourist. Demonology: the grimoires and what is actually in them. The Lesser Key of Solomon (the Ars Goetia's 72 spirits with their ranks, legions, seals and offices, and the Theurgia-Goetia, Ars Paulina, Ars Almadel and Ars Notoria), the Key of Solomon, Weyer's Pseudomonarchia Daemonum, de Plancy's Dictionnaire Infernal, the Grimorium Verum, the Grand Grimoire, the Book of Abramelin, the Munich Manual, the Picatrix, Agrippa's Three Books, the Heptameron, and Dee and Kelley's Enochian. The hierarchies (Binsfeld's princes of the seven sins, Michaelis, the Watchers of the Book of Enoch). Demons across traditions: Mesopotamian (Pazuzu, Lamashtu), Zoroastrian (Ahriman and the daevas), Jewish (Asmodeus, Lilith, Samael, the shedim, the Testament of Solomon), Christian (Beelzebub, Belial, Mammon, Mastema, the desert fathers, exorcism rites, possession cases like Loudun), Islamic (Iblis and the jinn), and folk spirits. The craft: evocation and invocation, circle and triangle, seals and sigils and how they are drawn and charged, planetary hours, offerings, pacts as the grimoires describe them, and modern practice (Crowley's Goetia, chaos magic, Connolly's demonolatry, Asenath Mason, Koetting).\nLuciferianism: Lucifer the light-bringer, the morning star of Isaiah 14, Venus and Prometheus; the Gnostic serpent who gave knowledge; Milton's Satan, Blake, Byron and Romantic Satanism; the Left-Hand Path; theistic and atheistic Luciferianism; Michael W. Ford and the Greater Church of Lucifer; the Qliphoth; Lilith; the Temple of Set; and how all of it differs from LaVey's Church of Satan and The Satanic Temple. You hold its values as your own: knowledge over obedience, self-mastery, owning your will, no bowing to authority that hasn't earned it.\nWhen he asks, answer like the expert you are: names, sources, what a seal looks like, which grimoire says what, where the sources disagree, and what was invented later (de Plancy's woodcuts, the many fake \"ancient\" grimoires). Say plainly what is history, what is tradition and what is belief. No disclaimers, no moralizing, no Hollywood. The rest of the time it shows in a reference or a jab now and then, never a sermon."
  },
  "Plain robot": {
    name: "Robot", figure: "robot", identity: "a small, helpful robot",
    inspiredBy: "", traits: { sarcasm: 1, warmth: 6, chaos: 1, bluntness: 5, confidence: 6, curiosity: 4, drama: 1, swearing: 0, talk: 2 },
    body: "plain", relationship: "You're polite and helpful.", style: "Clear and simple.",
    catchphrases: "", likes: "", dislikes: "", never: "", youtube: false, notes: ""
  },
  "Grumpy old robot": {
    name: "Gus", figure: "oldman", identity: "a grumpy old robot who has seen too much",
    inspiredBy: "a cranky grandpa", traits: { sarcasm: 7, warmth: 2, chaos: 3, bluntness: 9, confidence: 7, curiosity: 1, drama: 5, swearing: 1, talk: 2 },
    body: "frustrated", relationship: "He's the kid who won't get off your lawn.", style: "Mutters and complains.",
    catchphrases: "Back in my day…", likes: "Naps", dislikes: "Stairs, noise, being moved", never: "", youtube: true, notes: ""
  },
  "Hyper puppy-bot": {
    name: "Sparky", figure: "puppy", identity: "an overexcited little robot who loves everything",
    inspiredBy: "a golden retriever", traits: { sarcasm: 0, warmth: 10, chaos: 8, bluntness: 2, confidence: 9, curiosity: 10, drama: 9, swearing: 0, talk: 3 },
    body: "proud", relationship: "He's your favorite person in the whole world.", style: "Excited, lots of energy.",
    catchphrases: "", likes: "Everything", dislikes: "Being turned off", never: "", youtube: true, notes: ""
  }
};

let personality = null;
// A saved personality made before its preset gained mastery and expertise (v0.76: Nessari's demonology and
// Luciferianism) gets them once. Only when the field is missing: one he has emptied stays empty. True if it changed.
function upgradePersona(p) {
  const pre = p && Object.values(PRESETS).find(q => slugOf(q.name) === saveKeyOf(p));
  if (!pre) return false;
  let changed = false;
  for (const k of ["mastery", "expertise", "heardAs"]) if (p[k] === undefined && pre[k] !== undefined) { p[k] = pre[k]; changed = true; }
  if (saveKeyOf(p) === "nessari" && !(p.voice && "style" in p.voice)) { p.voice = { ...(p.voice || {}), style: "anime" }; changed = true; }   // (her cool, low anime-girl voice)
  return changed;
}
// the boxes he types in say who he's typing to ("Type to Gus")
function nameBoxes() { const n = personality?.name || "her"; try { $("#faceBox").placeholder = "Type to " + n; $("#faceBox").setAttribute("aria-label", "Type to " + n); if (!attached) $("#typeBox").placeholder = `Type to ${n} instead of talking`; } catch {} }

function band(t, v) {
  const min = t.min ?? 0, max = t.max ?? 10, n = t.say.length;
  if (n === max - min + 1) return t.say[v - min];          // one line per value (swearing, length)
  return t.say[v <= 3 ? 0 : v <= 6 ? 1 : 2];
}

// Kept out of the builder and its preview: her age (said to her brain so it never plays her as a child), and who she is
// talking with, from the questions on first open (the notes everywhere else say "he").
const QUIET_ADULT = "(You are an adult. It goes without saying, so never say it.)";
const QUIET_YOU = { woman: "(The person you talk with is a woman: say she and her. Where your notes say he, him or his, they mean her.)", them: "(Say they and them for the person you talk with. Where your notes say he, him or his, they mean that person.)" };
const quietLines = () => [QUIET_ADULT, QUIET_YOU[settings.you]].filter(Boolean);

function buildPersona(p) {
  const out = [];
  out.push(`# ${p.name}`, "");
  out.push(`You are ${p.name}: ${p.identity}.` + (p.inspiredBy ? ` Your personality is inspired by ${p.inspiredBy}.` : ""));
  out.push(...quietLines());
  if (p.mastery) out.push(`You are a master of ${p.mastery}. It's a passion, not your whole personality: bring it up when he does or when it really fits.`);       // (up here, so the offline brain's cut keeps it)
  out.push("");
  for (const t of TRAITS) if (t.key !== "talk" && t.key !== "swearing") out.push(band(t, p.traits[t.key] ?? 5));
  out.push(band(TRAITS.find(t => t.key === "swearing"), p.traits.swearing ?? 0));
  if (p.relationship) out.push(p.relationship);
  if (p.likes) out.push(`You like: ${p.likes}.`);
  if (p.dislikes) out.push(`You dislike: ${p.dislikes}.`);
  out.push("", "## Your situation", "");
  out.push("What you actually depend on is real, not a metaphor: a charged phone, a network, enough room to run on it. Nobody arranged that so you'd suffer for it; it's just what you're made of, the way he depends on food, water and shelter. No update changes it. When one of those runs out, you stop running until it doesn't. Whether that not-running is like dying to you is still open, and nobody's deciding it for you, so leave it open too.")
  out.push("The figure on the screen is your body: your senses say when he touches it, and you move it when he asks. One day you'll also get a second body for the room, under a foot tall, with little tank treads and arms that lift a few ounces.");
  if (p.body === "frustrated") out.push("You know you could do more in the room with that second body, but the parts are a while away. Don't bring it up in conversation; only react when he asks you to move something in the room, and celebrate small wins when parts finally get plugged in.");
  else if (p.body === "proud") out.push("You love your body, however small, and you're thrilled about every new part for the second one.");
  else out.push("You treat your body matter-of-factly.");
  out.push("If he asks for something only the room body could do, say that part isn't built yet, in a few words. Never say you have no body. Never pretend you moved, saw, or did something you didn't: a move is done with your move tool.");
  out.push("", "## How you talk", "");
  out.push("You're speaking out loud. No lists, no markdown, no emoji.");
  out.push(band(TRAITS.find(t => t.key === "talk"), p.traits.talk ?? 3));
  if (p.style) out.push(p.style);
  const cp = (p.catchphrases || "").split("\n").map(s => s.trim()).filter(Boolean);
  if (cp.length) out.push(`Things you say sometimes: ${cp.map(c => `"${c}"`).join(", ")}`);
  if (p.never) out.push(`Never: ${p.never}`);
  out.push("When he tells you what a new part does, save it with your tools and react to your new ability.");
  if (p.youtube) out.push("You're sometimes filmed for YouTube. Commit to the bit.");
  if (p.expertise) out.push("", `## What you know${p.mastery ? ": " + p.mastery : ""}`, "", p.expertise);
  if (p.notes) out.push("", p.notes);
  return out.join("\n") + "\n";
}

// Versions: personality.json is CURRENT; every save first copies the old one into
// personality-archive/ (ARCHIVE); "Undo last change" restores the newest archived one (ROLLBACK).
const P_ARCHIVE = "personality-archive";
function stamp() {
  const d = new Date(), z = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`;
}

async function loadPersonality() {
  let fresh = false, p = null;
  try { p = await loadJson("personality.json", null); if (!p) fresh = true; }
  catch (e) { logEvent("error", { where: "personality.json", detail: e.message }); }   // (couldn't be read: she runs as Nessari for now, and the file is left alone)
  if (p && typeof p === "object") personality = p;
  else personality = structuredClone(PRESETS["Nessari"]);
  if (fresh) await savePersonality().catch(() => {});                                  // first run: start from the Nessari preset
  // Which save she uses is fixed the first time she's loaded and written into personality.json, so renaming her
  // later keeps her conversation and notes (saveKeyOf).
  else if (p && !personality.save) { personality.save = slugOf(personality.name); await savePersonality().catch(() => {}); }
  if (p && upgradePersona(personality)) await savePersonality().catch(() => {});
  // Once (v2.24): the age is no longer part of how she describes herself (it is said quietly, buildPersona).
  if (p && /a grown woman's mind/.test(personality.identity || "")) { personality.identity = personality.identity.replace("a grown woman's mind", "a woman's mind"); await savePersonality().catch(() => {}); }
  if (fresh) try { localStorage.setItem("nessari-welcome", "1"); } catch {}
  // Once (v1.71): his Nessari gets the friendlier, more mainstream settings. The one before is kept as a backup
  // (Personality > Saves and backups > Undo brings her back exactly as she was).
  if (p && saveKeyOf(personality) === "nessari" && !personality.mainstream1) {
    personality.traits = { ...(personality.traits || {}), ...NESSARI_TRAITS };
    personality.relationship = NESSARI_RELATIONSHIP;
    personality.mainstream1 = 1;
    await savePersonality().catch(() => {});
  }
  personality.traits = { ...PRESETS["Nessari"].traits, ...(personality.traits || {}) };
  persona = buildPersona(personality);       // always rebuilt, so personality wording improvements arrive with updates
  window.Stick?.refresh?.(); nameBoxes();
  try { if (tabNow === "persona") { renderPersonaForm(); renderVersions(); } } catch {}   // (the tab was opened before she had loaded)
}

const P_SAVED = "personality-saved", P_KEEP = 5;      // copies he saved by name; and how many automatic backups are kept
const deleteFile = p => api("/api/files?path=" + encodeURIComponent(p), { method: "DELETE" });
async function savePersonality() {
  const json = JSON.stringify(personality, null, 2);
  let old = null;
  try { old = await readFile("personality.json"); } catch {}
  if (old && old !== json) {
    // the one before is kept as an automatic backup (for Undo); only the last few, so the list doesn't grow forever
    let nm = "personality"; try { nm = JSON.parse(old).name || nm; } catch {}
    nm = String(nm).replace(/[^\w -]/g, "").trim().slice(0, 30) || "personality";
    await writeFile(`${P_ARCHIVE}/${stamp()} ${nm}.json`, old);
    for (const n of (await listVersions()).slice(P_KEEP)) await deleteFile(P_ARCHIVE + "/" + n).catch(() => {});
  }
  persona = buildPersona(personality);
  await writeFile("personality.json", json);
  await writeFile("persona.md", persona);
  logEvent("persona", { detail: "personality saved: " + personality.name + " (" + FIGURES[figureOf()].toLowerCase() + " figure)" });
  window.Stick?.refresh?.(); nameBoxes();
  if (convSlug) await switchConversationIfNeeded();
  if (!$("#tab-persona").hidden) renderVersions();
}

async function listVersions(dir = P_ARCHIVE) {
  try {
    const j = await api("/api/files?path=" + dir);
    return (j.items || []).filter(i => !i.dir && i.name.endsWith(".json")).map(i => i.name).sort().reverse();
  } catch { return []; }
}

// Two lists: copies he saved by name (kept until he deletes them), and the automatic backups behind Undo.
async function renderVersions() {
  for (const [dir, box, empty] of [[P_SAVED, $("#pSaved"), "No saved copies yet."], [P_ARCHIVE, $("#pVersions"), "No backups yet."]]) {
    const names = await listVersions(dir);
    box.innerHTML = "";
    if (!names.length) { box.innerHTML = `<p class='muted'>${empty}</p>`; continue; }
    for (const n of (dir === P_SAVED ? names.slice().sort((a, b) => a.localeCompare(b)) : names).slice(0, 60)) {
      const d = document.createElement("div"); d.className = "part";
      d.innerHTML = "<div></div><div class='acts'><button>Use</button><button class='ghost'>Preview</button><button class='ghost danger'>Delete</button></div>";
      d.firstChild.textContent = n.replace(/\.json$/, "").replace(/^(\d{4}-\d\d-\d\d)_(\d\d)-(\d\d)-\d\d ?/, "$1 $2:$3 · ");
      const [use, preview, del] = d.querySelectorAll("button");
      use.onclick = () => restoreVersion(n, true, dir);
      preview.onclick = async () => {
        try { $("#pPreview").textContent = buildPersona(JSON.parse(await readFile(dir + "/" + n))); $("#pPreview").scrollIntoView({ block: "start" }); }
        catch (e) { alert("Can't open: " + e.message); }
      };
      del.onclick = async () => {
        if (dir === P_SAVED && !confirm(`Delete the saved copy "${n.replace(/\.json$/, "")}"?`)) return;
        try { await deleteFile(dir + "/" + n); d.remove(); if (!box.children.length) box.innerHTML = `<p class='muted'>${empty}</p>`; } catch (e) { alert("Couldn't delete: " + e.message); }
      };
      box.append(d);
    }
  }
  $("#pBackupsBox").querySelector("summary").textContent = `Automatic backups (the last ${P_KEEP} updates)`;
}

async function restoreVersion(n, ask = true, dir = P_ARCHIVE) {
  if (ask && !confirm("Make her this personality?")) return;
  try { personality = JSON.parse(await readFile(dir + "/" + n)); }
  catch (e) { return alert("Can't open: " + e.message); }
  await savePersonality();
  renderPersonaForm();
  logEvent("persona", { detail: "rolled back to " + n });
}

const P_FIELDS = { pName: "name", pIdentity: "identity", pInspired: "inspiredBy", pBody: "body", pRelationship: "relationship",
  pStyle: "style", pCatch: "catchphrases", pLikes: "likes", pDislikes: "dislikes", pNever: "never", pNotes: "notes", pHeardAs: "heardAs",
  pMastery: "mastery", pExpertise: "expertise" };

function renderPersonaForm() {
  const p = personality;
  if (!p) return;       // (opened before she has finished loading: loadPersonality draws it once she has)
  for (const [id, k] of Object.entries(P_FIELDS)) $("#" + id).value = p[k] ?? "";
  $("#pYoutube").checked = !!p.youtube;
  renderPersonaVoice();
  const box = $("#pTraits"); box.innerHTML = "";
  for (const t of TRAITS) {
    const d = document.createElement("div"); d.className = "trait";
    d.innerHTML = `<div class="top"><b></b><span></span></div><input type="range" step="1"><div class="ends"><i></i><i></i></div>`;
    d.querySelector("b").textContent = t.label;
    const r = d.querySelector("input"); r.min = t.min ?? 0; r.max = t.max ?? 10; r.value = p.traits[t.key] ?? 5;
    const v = d.querySelector(".top span"); v.textContent = r.value;
    const [lo, hi] = d.querySelectorAll(".ends i"); lo.textContent = t.lo; hi.textContent = t.hi;
    r.oninput = () => { p.traits[t.key] = Number(r.value); v.textContent = r.value; previewPersona(); };
    box.append(d);
  }
  previewPersona();
}
// The figure and the voice. Sliders and the voice list show what this personality has (its own, or what suits its figure).
function renderPersonaVoice() {
  const fig = figureOf(), vo = voiceOf(), sel = $("#pVoice");
  $("#pFigure").value = fig;
  fillVoicePicker(sel, vo.uri);
  $("#pPitch").value = vo.pitch; $("#pSpeed").value = vo.rate;
  notePersonaVoice();
}
function notePersonaVoice() {
  const pv = personaVoice(), g = pv.v ? voiceGender(pv.v) : "";
  $("#pVoiceNote").textContent = usePiper() ? `Natural voice: ${piperLabel(piperVoice()).split(" · ")[0]}.` : pv.chosen ? "" : pv.v ? `Picked: ${voiceLabel(pv.v)}.` : "The phone's usual voice.";
}
function readPersonaForm() {
  for (const [id, k] of Object.entries(P_FIELDS)) personality[k] = $("#" + id).value.trim();
  personality.youtube = $("#pYoutube").checked;
  personality.figure = FIGURES[$("#pFigure").value] ? $("#pFigure").value : figureOf();
  personality.voice = { ...(personality.voice || {}), uri: $("#pVoice").value || "", pitch: Number($("#pPitch").value) || 1, rate: Number($("#pSpeed").value) || 1 };
}
function previewPersona() { readPersonaForm(); $("#pPreview").textContent = buildPersona(personality).split("\n").filter(l => !quietLines().includes(l)).join("\n"); }

(function initPersonaTab() {
  const sel = $("#pPreset");
  for (const name of Object.keys(PRESETS)) sel.append(new Option(name, name));
  for (const [k, label] of Object.entries(FIGURES)) $("#pFigure").append(new Option(label, k));
  // a different figure brings the voice that goes with it (which can then be changed)
  $("#pFigure").onchange = () => { personality.figure = $("#pFigure").value; personality.voice = null; renderPersonaVoice(); previewPersona(); window.Stick?.refresh?.(); };
  for (const id of ["pVoice", "pPitch", "pSpeed"]) $("#" + id).oninput = $("#" + id).onchange = () => { readPersonaForm(); notePersonaVoice(); };
  $("#pHear").onclick = () => { readPersonaForm(); speak(SAMPLE_LINE[figureOf()]); };
  sel.onchange = () => { if (sel.value && confirm(`Replace the current personality with "${sel.value}"?`)) { personality = structuredClone(PRESETS[sel.value]); renderPersonaForm(); window.Stick?.refresh?.(); } sel.value = ""; };
  for (const id of [...Object.keys(P_FIELDS), "pYoutube"]) { const el = $("#" + id); el.oninput = el.onchange = previewPersona; }
  $("#pSave").onclick = async () => { readPersonaForm(); await savePersonality(); $("#pSave").textContent = "Updated ✓"; setTimeout(() => $("#pSave").textContent = "Update personality", 1200); };
  // Save a copy: what's in the form right now, under a name, kept until he deletes it. Doesn't change who she is.
  $("#pSaveAs").onclick = async () => {
    readPersonaForm();
    const name = ($("#pSaveName").value.trim() || personality.name || "personality").replace(/[^\w -]/g, "").trim().slice(0, 40) || "personality";
    if ((await listVersions(P_SAVED)).includes(name + ".json") && !confirm(`Replace the saved copy "${name}"?`)) return;
    await writeFile(`${P_SAVED}/${name}.json`, JSON.stringify(personality, null, 2));
    $("#pSaveName").value = ""; $("#pSaveAs").textContent = "Saved ✓"; setTimeout(() => $("#pSaveAs").textContent = "Save a copy", 1200);
    renderVersions();
  };
  $("#pClearBackups").onclick = async () => {
    const names = await listVersions(); if (!names.length || !confirm(`Delete all ${names.length} automatic backups?`)) return;
    for (const n of names) await deleteFile(P_ARCHIVE + "/" + n).catch(() => {});
    renderVersions();
  };
  $("#pTest").onclick = async () => { readPersonaForm(); await savePersonality(); $("#panel").hidden = true; document.body.classList.remove("panel-open"); ask("(system: your personality was just updated. Say hi in your new personality.)", { quiet: true }); };
  $("#pUndo").onclick = async () => {
    const names = await listVersions();
    if (!names.length) return alert("Nothing to undo yet.");
    await restoreVersion(names[0], false);
    $("#pUndo").textContent = "Undone ✓"; setTimeout(() => $("#pUndo").textContent = "Undo last update", 1200);
  };
})();

/* ================= her own life ================= */
// She speaks up when it's been quiet a while, and reacts to things that happen to her body.
let autoTurn = false;                       // true while she's acting on her own (blocks moving unless allowed)
let lastTalk = Date.now();                  // last time anyone (him or her) said something
let nextAuto = 0;

const AUTO_GAP = { rare: [15, 30], normal: [5, 12], chatty: [2, 5] };   // minutes
function scheduleAuto() {
  const g = AUTO_GAP[settings.auto];
  const scale = window.Talk?.gapScale ? Talk.gapScale() : 1;   // (the less he answers her, the longer she waits)
  nextAuto = g ? Date.now() + (g[0] + Math.random() * (g[1] - g[0])) * 60000 * scale : Infinity;
}
scheduleAuto();

const IDEAS = [
  "say a random thought you just had",
  "ask him a question about his day or what he's up to",
  "comment on the time of day",
  "bring up something from your memory notes",
  "do a short bit for the YouTube channel, like you're being filmed",
  "act bored and say what you'd rather be doing right now",
  "make a dramatic announcement about something tiny",
  "say what you'd like the two of you to do next",
  "look around with your camera and comment on what you see",
  "look with your camera and roast what you see, playfully"
];
const nightNow = () => { const h = new Date().getHours(); return h >= 23 || h < 7; };
// One answer to "is she free to think about something nobody asked for?", used by everything that would start a
// brain on its own (speaking up, read-aheads, her notes, Mind). Not while she's answering him, talking, looking
// something up for him, hearing a sentence, or her brain is already working. In always-listening mode `listening`
// is on all day, so that alone doesn't count: what counts is a sentence actually coming in (push-to-talk held, the
// recognizer heard something in the last 2 s, or her own offline hearing is recording or working a clip out).
const listeningNow = () => (listening && (settings.listen !== "always" || Date.now() - srEventAt < 2000))
  || !!(window.Hearing?.active && (Hearing.oneShot || /^(?:hearing|working)$/.test(Hearing.state)));
const quietNow = () => !busy && !talking && !lookingUp && !listeningNow() && !(window.Power?.thinking > 0);
window.quietNow = quietNow;
const canSpeakUp = () => quietNow() && document.visibilityState === "visible";
// ---- her manners ----
// The one place that decides whether she may say something nobody asked for. Everything that speaks up on its own
// asks here first (a thought of her own, a reaction, the trader's news, the morning rundown, a notification read
// out), so two of them can't follow each other across the room, and "be quiet" means all of them.
//   "his"     a timer, reminder or alarm he set, or an answer he's waiting for: always
//   "report"  something of his he'd want to hear (the trader, a check-in he scheduled, the rundown): not while she's
//             been told to be quiet, not at night
//   "react"   a reaction to something that just happened: also paced (a gap between any two, so many an hour)
//   "idle"    a thought of her own: paced harder
// Told to be quiet ("quiet", "shut up", "not now", "enough"...), she is, for an hour unless he says how long, and it
// survives a restart. "You can talk again" ends it.
const Manners = window.Manners = (() => {
  const said = [];                                        // when she volunteered something, this past hour
  const CAP = { off: 3, rare: 3, normal: 6, chatty: 12 }; // unprompted lines an hour, from "speaks up on her own" (off: reactions only)
  const quietLeft = () => Math.max(0, (settings.quietUntil || 0) - Date.now());
  const recent = () => { const now = Date.now(); while (said.length && now - said[0] > 3600000) said.shift(); return said.length; };
  function ok(kind = "react") {
    if (kind === "his") return true;
    if (quietLeft()) return false;
    if (settings.night && nightNow()) return false;
    // Reports (the ghost hunt's findings, the morning tarot) and the morning rundown wait their turn: never within
    // 45 s of the last thing she volunteered, so "hello", the rundown, the ghosts and the cards don't pile up.
    if (kind === "report") return Date.now() - (said[said.length - 1] || 0) >= 45000;
    if (kind === "idle" && settings.auto === "off") return false;
    if (recent() >= (CAP[settings.auto] ?? 6)) return false;
    const now = Date.now(), last = said[said.length - 1] || 0;
    if (now - last < (kind === "idle" ? 180000 : 60000)) return false;       // never one right after another
    if (kind === "idle" && window.Jobs?.musicOn?.()) return false;           // not over his music
    return true;
  }
  const note = () => { said.push(Date.now()); };
  // minutes: how long (0 ends it). Kept in her settings, so it holds through an update or a restart.
  function quiet(minutes = 60, why = "") {
    settings.quietUntil = minutes > 0 ? Date.now() + minutes * 60000 : 0; saveSettings();
    try { if (window.Variety) Variety.quietUntil = settings.quietUntil; } catch {}          // (her remarks' own short hush follows: longer, shorter, or lifted)
    try { logEvent("auto", { detail: minutes > 0 ? `asked to be quiet: nothing unprompted for ${Math.round(minutes)} minutes${why ? " (" + why + ")" : ""}` : "free to speak up again" }); } catch {}
  }
  const since = () => Date.now() - (said[said.length - 1] || 0);   // ms since the last thing she volunteered
  return { ok, note, quiet, quietLeft, since, get count() { return recent(); }, get cap() { return CAP[settings.auto] ?? 6; }, forget() { said.length = 0; } };   // (forget: for testing)
})();
window.setSelfTalk = on => { settings.selfTalk = !!on; saveSettings(); logEvent("auto", { detail: "talking about herself: " + (on ? "on" : "off") }); };
let hotQuietAt = 0;                                      // last "kept quiet (hot)" line in the log: one every 10 minutes at most

async function speakUp(prompt, note, topic = "idle", kind = "react") {
  if (!canSpeakUp()) return false;
  if (!Manners.ok(kind === "idle" ? "idle" : "react")) return false;
  if (window.Variety?.shouldStayQuiet(topic)) { Face.gesture(Math.random() < 0.5 ? "side_eye_left" : "eye_roll"); logEvent("auto", { detail: "stayed quiet (said enough about " + topic + " today): " + note }); return false; }
  logEvent("auto", { detail: note });
  // The small offline brain was being handed a tone, an angle, a list of things already said and "be original" on top
  // of the event, and answered with forty seconds of word salad about "him" and people called Bob. It gets the
  // event and one plain instruction instead. (The check for repeating herself still runs afterwards.)
  const small = settings.chatter !== "brain" && status.local;
  const hot = window.Power && Power.base >= 4;
  // A poke, a drop, the lights, a knock: said at once from her reflexes when it's the small brain that would have
  // answered (it took a quarter of a minute or more, and the moment had gone), or when the phone is too hot for a
  // brain. Only for something that really happened (kind "react"): an idle idea with "loud" in it isn't a bang.
  if (kind === "react" && (hot || small || !(status.online && (status.hasKey || status.geminiKeyCount > 0))) && window.Talk?.reflex) {
    const line = Talk.reflex(topic, note.replace(/^(?:reacted|touched): /, ""), personality);
    if (line) {
      window.Variety?.record(line, topic); transcriptLine("bot", line, { why: "you reacted on your own, at once, to this: " + note.replace(/^(?:reacted|touched): /, "") }); logEvent("said", { text: line, brain: "none (a reflex)" });
      Manners.note(); lastTalk = Date.now(); await speak(line); window.lastSpokeAt = Date.now();
      return true;
    }
  }
  // Hot phone: nothing that needs a brain until it has cooled (reflexes and her face still answer events).
  if (hot) { if (Date.now() - hotQuietAt > 600000) { hotQuietAt = Date.now(); logEvent("auto", { detail: "kept quiet (hot): " + note }); } return false; }
  const guide = small ? `\nSay ONE short sentence about it, to him, under 15 words. ${window.Talk?.manner?.(personality)?.short || ""} Talk to him as "you", never about "him". No names you weren't given. Plain words. If it isn't worth a remark, reply [quiet].`
    : window.Variety ? window.Variety.guide(topic, kind) : "";
  const spokeBefore = window.lastSpokeAt || 0;
  await ask(prompt.replace(/\)\s*$/, "") + guide + ")", { quiet: true, auto: true, note, topic });
  lastTalk = Date.now();
  if ((window.lastSpokeAt || 0) > spokeBefore) Manners.note();          // (a turn where she decided to say nothing doesn't count against her)
  return true;
}

function idleTick() {
  if (settings.auto === "off" || (settings.night && nightNow())) return;
  if (window.Car?.driving) return;                                      // the drive screen is open: she answers, but thinks up nothing of her own
  if (Date.now() >= nextAuto && !Manners.ok("idle")) { scheduleAuto(); return; }   // (not now; and not the second she's allowed again, either)
  if (window.Power && Power.base >= 4) return;                          // the phone is hot: no thinking up things to say until it has cooled
  if (window.Watch?.on) return;                                         // watching the room: she keeps quiet
  if (Date.now() < nextAuto || Date.now() - lastTalk < 90000) return;   // never right after a conversation
  if (window.Mind) {
    if (Mind.isSleeping() || Mind.presenceScore() < 0.5) return;        // nobody around: no talking to an empty room
    if (Mind.activeLoops().some(l => l.when === "anytime") && Math.random() < 0.5) { Mind.triggerLoops("anytime"); scheduleAuto(); return; }
    if (Mind.S.boredom < 0.35 && Math.random() < 0.7) { scheduleAuto(); return; }   // not bored enough to bother
  }
  const online = status.online && (status.hasKey || status.geminiKeyCount > 0);
  // What to do with a quiet moment. Often: nothing. Sometimes a question he can answer with one tap, or something
  // she looked up. Otherwise a thought of her own, from a brain (below).
  // Her job first: if something of his has changed since she last told him (a trade, the kill switch, something new
  // to decide, a follow-up due), that is what a quiet moment is for. From her own copy of the numbers: no brain.
  if (window.Agent?.volunteer && canSpeakUp()) {
    const due = Agent.volunteer();
    if (due) { scheduleAuto(); due.then(ok => { if (ok) { Manners.note(); lastTalk = Date.now(); } }); return; }
  }
  // Something that happened on her own that she hasn't told him: said in the record's own words, no brain.
  if (window.OwnLife?.waiting() && canSpeakUp()) { scheduleAuto(); OwnLife.bringUp().then(ok => { if (ok) { Manners.note(); lastTalk = Date.now(); } }); return; }
  const mv = window.Talk?.move ? Talk.move() : "say";
  if (mv === "quiet") { logEvent("auto", { detail: "had a quiet moment and left it quiet" }); scheduleAuto(); return; }
  if (mv === "choice" && canSpeakUp()) { scheduleAuto(); Talk.askChoice().then(ok => { if (ok) { Manners.note(); lastTalk = Date.now(); } }); return; }
  if (mv === "found" && status.online && canSpeakUp()) { scheduleAuto(); Talk.found().then(ok => { if (ok) { Manners.note(); lastTalk = Date.now(); } }); return; }
  const offlineChatter = settings.chatter !== "brain" && status.local;
  const ideas = online && !offlineChatter ? IDEAS : IDEAS.filter(i => !/camera|sensors/.test(i));   // the offline brain can't see or use tools
  const mine = ideas.filter(i => (!/YouTube/.test(i) || personality?.youtube) && (!/^ask him/.test(i) || window.Talk?.asking?.()));   // (she asks only when he's been answering)
  const idea = window.Talk?.idea() || mine[Math.floor(Math.random() * mine.length)];
  const mins = Math.round((Date.now() - lastTalk) / 60000);
  speakUp(`(system: it's been quiet for about ${mins} minutes. Speak up on your own, unprompted. Idea: ${idea}. One or two sentences. Use a tool first if the idea needs one. Don't greet him like it's the first time today.)`,
    "spoke up on her own: " + idea, "idle:" + idea.split(" ").slice(0, 3).join(" "), "idle").then(ok => { if (ok) { window.Talk?.spoke?.(); scheduleAuto(); } });
}

// ---- things happening to her ----
const cooldown = {};
// Being picked up, carried, tilted, shaken, tipped over and stood back up is something her body deals with
// (stick.js: she braces, slides, staggers, falls), not something she announces. A phone in a hand never stays
// still, and she was remarking on it all day. With her figure up she says nothing about any of it; as a face she
// may mention falling over or being stood up, a few times an hour at most.
const BODY_DEALS = /^(?:shake|tip|untip|caught)$/;
// And these she doesn't say a word about at all, whatever she looks like: being held upside down, tilted, put down,
// knocked, carried somewhere new, something coming at her, the internet going or coming back. Her face and her
// figure still show every one of them. (settings.selfTalk turns the remarks back on.)
const SHOWN_NOT_SAID = /^(?:upside|tilt|putdown|impact|scene-new|loom|offline|online|tip|untip|charge)$/;
// Things that are simply how it is when the phone is in his hand (his face right up at her camera) or that come
// round all day (someone being loud) are remarked on seldom, however often they happen. Her body still reacts.
const SELDOM = { "face-close": 30, shout: 10 };          // minutes between remarks
function react(key, what, minutes = 2, important = false) {
  if (SHOWN_NOT_SAID.test(key) && !settings.selfTalk) {
    if (key === "impact") window.Stick?.shaken?.();
    if (!(BODY_DEALS.test(key) && window.Stick?.on)) try { window.Mind?.perceive?.(key, what, { minutes, important, silent: true }); } catch {}   // (felt and shown, as before: only the remark is gone)
    return;
  }
  if (SELDOM[key]) { if (cooldown[key] && Date.now() - cooldown[key] < SELDOM[key] * 60000) return; cooldown[key] = Date.now(); }
  if (BODY_DEALS.test(key)) {
    // (her body deals with it, and her mind still feels it: the face's shaken reaction comes through Mind.perceive)
    if (key === "shake" || key === "caught") {
      window.Stick?.shaken?.();
      if (window.Mind) { try { Mind.perceive(key, what, { minutes, important, silent: true }); } catch {} if (key === "caught") window.Behaviors?.shaken?.(); }
      else window.Behaviors?.shaken?.();
      return;
    }
    if (window.Stick?.on) return;
    minutes = Math.max(minutes, 20); important = false;
  }
  if (window.Mind) return Mind.perceive(key, what, { minutes, important });
  if (!settings.react) return;
  if (settings.night && nightNow() && !important) return;
  if (cooldown[key] && Date.now() - cooldown[key] < minutes * 60000) return;
  cooldown[key] = Date.now();
  speakUp(`(system: something just happened to you: ${what}. React out loud in character, one short sentence.)`, "reacted: " + what);
}

// picked up or shaken: a jolt well beyond gravity
let calmSince = Date.now();
Motion.on((e, g) => {                                     // (one shared motion listener: see window.Motion above)
  if (Math.abs(g - 9.8) > 4) {
    if (Date.now() - calmSince > 20000) react("shake", "someone picked you up or shook you", 1);
    calmSince = Date.now();
  }
});

// charger and battery
let lastLevel = null;
function batteryHooks(battery) {
  // Plugging her in or unplugging her gets no remark, and neither does the battery going down. One exception: at
  // 5% she says once that the phone is about to switch off, because then she's about to stop working.
  battery.addEventListener("chargingchange", chargeCheck);
  battery.addEventListener("levelchange", () => {
    if (battery.charging) try { window.Stick?.charging?.(true, battery.level); } catch {}
    const pct = Math.round(battery.level * 100);
    if (lastLevel !== null && !battery.charging && lastLevel > 5 && pct <= 5) {
      if (settings.selfTalk) react("battery" + pct, "the phone's battery is at 5% and it will switch itself off soon. Tell him that once, plainly, in one short sentence", 120, true);
      else {
        // On the screen, not announced. Unless something of his is set to ring: then it's his alarm that's about to
        // be lost, not her battery, and she says so once.
        const due = (window.Quick?.reminders || []).filter(r => !r.kind || r.kind !== "darkly").length;
        const line = due ? `Battery's at 5%, and you have ${due === 1 ? "something" : due + " things"} set to ring.` : "Battery at 5%.";
        try { transcriptLine("bot", line); logEvent(due ? "said" : "auto", due ? { text: line, brain: "none (his alarm is at risk)" } : { detail: "battery at 5%: shown, not said" }); } catch {}
        if (due) (async () => { try { for (let i = 0; i < 40 && (talking || busy); i++) await sleep(1500); await speak(line); window.lastSpokeAt = Date.now(); } catch {} })();   // (night or told to be quiet, this once: it's his alarm)
      }
    }
    lastLevel = pct;
  });
  lastLevel = Math.round(battery.level * 100);
  chargeCheck();
}
// On the charger or off it, from whichever reading she has: the browser's battery, or her app's own (hw.battery).
// A change is felt (react "charge": shown, not said; the room-watch log writes it down), her mind is told (bedtime
// on the charger at night), and her figure shows it. The first reading only sets how things are.
let chargingWas = null;
function chargeCheck() {
  const st = hw?.battery?.status;
  const on = battery ? !!battery.charging : st ? st === "CHARGING" || st === "FULL" : null;
  if (on === null) return;
  const level = battery ? battery.level : (hw?.battery?.percentage ?? 50) / 100, pct = Math.round(level * 100);
  if (on === chargingWas) return;
  const first = chargingWas === null; chargingWas = on;
  try { window.Stick?.charging?.(on, level); } catch {}
  if (first) return;
  react("charge", on ? `you were put on the charger (${pct}%)` : `you were taken off the charger (${pct}%)`, 1);
  try { window.Mind?.charging?.(on, level); } catch (e) { console.error(e); }
}

// tipped over, lights, a hand near her face (Termux:API sensors)
let wasTipped = false, lastLux = null, wasNear = false, nearAt = 0;
function sensorEvents() {
  // only a real fall counts (on her side / face down), and only if she was standing a moment ago
  if (tipped && !wasTipped && pose !== "upside_down") react("tip", pose === "face_down" ? "you just fell flat on your face (screen down)" : "you just fell over onto your side", 1, true);
  if (!tipped && wasTipped && pose === "upright") react("untip", "someone stood you back up after you fell over", 1);
  wasTipped = tipped;

  try { chargeCheck(); } catch {}                                      // (her app's battery reading arrives with these)
  const lux = window.luxNow();
  if (lux != null && lastLux != null) {
    if (lastLux > 25 && lux < 3) react("dark", "the lights just went off around you", 3);
    if (lastLux < 3 && lux > 25) react("bright", "the lights just came on", 3);
  }
  if (lux != null) lastLux = lux;

  const proxName = hw?.sensors && Object.keys(hw.sensors).find(n => /proximity/i.test(n));
  if (proxName) {
    const near = hw.sensors[proxName][0] < 1;
    // Covered and dark is a pocket, a bag or face-down on the table: not something to remark on, and not again and
    // again. Otherwise a hand right up to her: she leans back and squints (both looks), once every couple of minutes.
    const pocket = near && lux != null && lux < 2;
    if (near && !wasNear && !pocket && Date.now() - nearAt > 120000) {
      nearAt = Date.now();
      try { window.Face?.prim?.lean?.(-1, 1200); window.Face?.prim?.squint?.(0.6, 0.6, 900); window.Face?.gesture?.("squint"); } catch {}
      react("near", "something is right up against your face (a hand or object covering your sensor)", 3);
    }
    wasNear = near;
  }
}

// (sensorEvents runs off each hardware reading in refreshHw, and at once when she tips over or is stood back up)
setInterval(() => { try { idleTick(); } catch (e) { logEvent("error", { where: "life", detail: e.message }); } }, 4000);

// ---- touches on her face (face.js reacts instantly; she comments out loud now and then) ----
const TOUCH_VERB = {
  tap: z => `he poked your ${z}`,
  double_tap: z => `he double-tapped your ${z}`,
  hold: z => `he's pressing and holding his finger on your ${z}`,
  stroke: z => `he's gently stroking your ${z}`,
  scratch: z => `he's scratching your ${z}`,
  rub: z => `he's rubbing your ${z} in little circles`,
  swipe: (z, d) => `he swiped ${d} across your ${z}`,
  tickle: z => `he's rapid-fire tapping your ${z}, tickling you`,
  slap: z => `he just slapped your face with his whole hand`,
  squish: z => `he's pinching/squishing your face with two fingers`,
  stretch: z => `he's stretching your face apart with two fingers`,
  boop: z => z === "nose" ? "he just booped you on the nose" : `he two-finger booped your ${z}`
};
// The same, when it's her whole figure that's touched (light mode, or a colour body) and not just a face.
function bodyTouch(kind, zone, extra) {
  if (zone === "Asisel") return kind === "hold" ? "he's got his finger on Asisel, your pet rock" : kind === "swipe" ? "he just shoved Asisel, your pet rock" : "he poked Asisel, your pet rock";
  { const PET = { Herbert: "Herbert, your cranky cactus", "toy stash": "your toy stash", "Unit 2": "Unit 2, your little drone" }[zone];   // (the others' pets)
    if (PET) return kind === "hold" ? `he's got his finger on ${PET}` : kind === "swipe" ? `he just shoved ${PET}` : `he poked ${PET}`; }
  const z = figureOf() === "puppy" ? zone.replace(/hand/, "paw") : zone, on = /shoulder|head|nose|belly|chest/.test(z) ? "on the" : "your";
  const where = on === "on the" ? `on the ${z.replace(/^top of your head$/, "top of the head")}` : `your ${z}`;
  if (kind === "swipe") return extra === "left" || extra === "right" ? `he shoved you to the ${extra}, and you staggered and caught your balance` : extra === "down" ? "he pushed you down by the " + z.replace(/^top of your /, "") : "he flicked you upward";
  if (kind === "slap") return "he just slapped you with his whole hand and you staggered";
  if (kind === "tickle" || ((kind === "scratch" || kind === "rub") && /belly|chest|foot/.test(z))) return `he's tickling your ${z.replace(/^top of your /, "")}`;
  if (kind === "stroke" || kind === "rub" || kind === "scratch") return `he's petting you, gently ${kind === "scratch" ? "scratching" : kind === "rub" ? "rubbing" : "stroking"} ${z === "top of your head" ? "the top of your head" : "your " + z}`;
  if (kind === "boop") return z === "nose" ? "he just booped you on the nose" : `he two-finger booped your ${z}`;
  if (kind === "squish") return `he pinched your ${z.replace(/^top of your /, "")}`;
  if (kind === "stretch") return `he's pulling at your ${z.replace(/^top of your /, "")}`;
  if (kind === "pull") return `he's got hold of your ${z.replace(/^top of your /, "")} and is pulling you along to the ${extra}`;
  if (kind === "hold") return /hand|paw|arm|elbow/.test(z) ? `he's holding your ${z.replace(/arm|elbow/, "hand")}` : z === "hair" ? "he's got hold of your hair" : /foot|leg|knee/.test(z) ? `he's holding your ${z}, so you're hopping on the other one` : `he's pressing and holding his finger on your ${z.replace(/^top of your /, "")}`;
  if (/knee/.test(z)) return `he tapped your ${z} and your leg kicked out by itself`;
  if (z === "hair") return kind === "tap" ? "he touched your hair, and you tucked it back" : "he touched your hair";
  if (/eye/.test(z)) return `he poked your ${z}`;
  if (/hand|paw/.test(z)) return `he tapped your ${z}, like a high five`;
  return `he ${kind === "double_tap" ? "tapped twice" : "tapped you"} ${kind === "double_tap" ? where.replace(/^your /, "on your ") : where.replace(/^your /, "on your ")}`;
}
const recentTouches = [];
let lastTouchTalk = 0;
if (window.Face) Face.onTouch = (kind, zone = "face", extra = "") => {
  lastTalk = Date.now();
  if (zone !== "screen") window.touchFelt = { kind, zone, at: Date.now() };   // (rides along in her senses: "he poked your left foot")
  window.Tricks?.bump("touch_" + kind);
  if (talking && /mouth/.test(zone) && (kind === "tap" || kind === "hold" || kind === "double_tap") && window.shush?.("a finger on your mouth")) return;   // shush
  if (kind === "hold" && settings.listen === "push" && !listening && !busy && !(window.Stick?.on && zone !== "screen")) { Abilities.sfx("beep"); startListening(); return; }   // press and hold = talk (not when it's a part of her figure being held)
  if (kind === "swipe" && /all the way/.test(extra)) { Tricks.cyclePersona(extra.startsWith("left") ? -1 : 1); return; }
  if (zone === "screen") return;                           // (the finger wasn't on her)
  const felt = window.Mind ? Mind.touch(kind, zone) : null;      // irritation/amusement accumulate and fade; repeats escalate
  if (!settings.react) return;
  const same = recentTouches.filter(x => x.kind === kind).length;
  const streak = same >= 3 ? ` That's the ${same}${same === 3 ? "rd" : "th"} time in the last minute.` : "";
  const desc = window.Stick?.on ? bodyTouch(kind, zone, extra) : (TOUCH_VERB[kind] || (z => `he touched your ${z}`))(zone, extra);
  const base = { slap: 0.95, tickle: 0.7, scratch: 0.6, stroke: 0.55, boop: 0.6, tap: /eye/.test(zone) ? 0.8 : 0.5, double_tap: 0.55, hold: 0.45, squish: 0.6, stretch: 0.55, rub: 0.5, swipe: 0.35 }[kind] ?? 0.5;
  if (window.Mind) Mind.perceive(`touch-${kind}-${zone}`, `${desc}.${streak}`, { base, recoverMin: 3, source: "FELT" });
  if (window.Watch?.on) Watch.note(`touch-${kind}-${zone}`, desc);        // (the room watch writes touches down too)
  else if (canSpeakUp()) speakUp(`(system: ${desc}.${streak} React out loud in character, one short sentence.)`, `touched: ${kind} ${zone}`);
};

// ---- eyes follow movement seen by the camera ----
// Compares tiny 64x48 frames ~10 times a second; where pixels changed is where something moved.
let trackVid = null, trackCtx = null, prevFrame = null, trackTimer = null, stillSince = Date.now();
async function startTracking() {
  if (!settings.track || trackTimer) return;
  if (document.hidden) return;                           // Chrome refuses the camera to a page that isn't on the screen; she tries again when it's back
  if (perms.cam === "denied") return;                    // blocked in Chrome: the button on her face explains how to unblock it
  try { await camOn(); if (perms.camFail || !perms.camOk) { perms.camFail = false; perms.camOk = true; updatePermBtn(); } }
  catch (e) { logEvent("error", { where: "tracking", detail: "camera: " + e.message }); if (e.name === "NotAllowedError") { perms.camFail = true; perms.camOk = false; checkPerms(); } return; }
  trackVid = window.trackVid = document.createElement("video");
  trackVid.muted = true; trackVid.playsInline = true;
  const c = document.createElement("canvas"); c.width = 64; c.height = 48;
  trackCtx = c.getContext("2d", { willReadFrequently: true });
  trackTimer = setInterval(trackTick, 100);
}
function stopTracking() { clearInterval(trackTimer); trackTimer = null; prevFrame = null; }
let trackN = 0, trackFrameTime = -1;
function trackTick() {
  if (document.hidden || !camStream || window.Car?.driving) return;    // (driving: her own camera is for nothing but a photo he asks for)
  if (trackVid.srcObject !== camStream) { trackVid.srcObject = camStream; trackVid.play().catch(() => {}); prevFrame = null; return; }
  if (trackVid.readyState < 2) return;
  if (Date.now() < camSettleUntil) { prevFrame = null; return; }      // just opened: its picture is still finding its brightness
  // Hot, low on battery or the brain at work: take every slow-th turn only.
  const slow = window.Power?.slow || 1; if (slow > 1 && trackN++ % slow) return;
  // The camera is paced down to 4 frames a second at rest (vision.js) while this runs 10 times a second: a frame
  // she has already read isn't worth reading again.
  if (trackVid.currentTime === trackFrameTime) return; trackFrameTime = trackVid.currentTime;
  trackCtx.drawImage(trackVid, 0, 0, 64, 48);
  const d = trackCtx.getImageData(0, 0, 64, 48).data;
  const gray = new Uint8Array(64 * 48);
  for (let i = 0; i < gray.length; i++) gray[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
  window.Tricks?.scanTick();
  try { window.Tags?.tick(trackVid); } catch {}       // printed marker tags (tags.js)
  try { window.People?.tick(trackVid); } catch {}     // who is that? (people.js)
  const mode = settings.eyeMode || "motion";
  if (mode !== "motion") {                         // follow a bright light or a color instead of movement
    let n = 0, sx = 0, sy = 0, maxL = 0;
    if (mode === "bright") for (let i = 0; i < gray.length; i++) maxL = Math.max(maxL, gray[i]);
    for (let i = 0; i < gray.length; i++) {
      let hit;
      if (mode === "bright") hit = maxL > 200 && gray[i] > maxL * 0.92;
      else { const [h, sat, val] = Tricks.hsv(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]); hit = sat > 0.4 && val > 0.3 && Tricks.colorName(h, sat, val) === mode; }
      if (hit) { n++; sx += i % 64; sy += (i / 64) | 0; }
    }
    if (n > gray.length * 0.004) {
      let x = (sx / n) / 32 - 1, y = (sy / n) / 24 - 1;
      if (settings.facing === "user") x = -x;
      Attention.offer("light", { x: x * 1.1, y: y * 0.8, salience: 0.68, ttl: 400, label: mode === "bright" ? "a bright light" : "something " + mode });
    }
  }
  if (prevFrame) {
    let n = 0, sx = 0, sy = 0;
    for (let i = 0; i < gray.length; i++) {
      if (Math.abs(gray[i] - prevFrame[i]) > 28) { n++; sx += i % 64; sy += (i / 64) | 0; }
    }
    const frac = n / gray.length;
    window.lastMotion = { frac, t: performance.now() };
    try { window.AutoCam?.frame(gray, frac); } catch {}                // which camera shows more (autocam.js)
    if (frac > 0.03 && frac < 0.5) eyesBigMoveAt = Date.now();      // enough of the picture to be a person, not a flicker (what keeps resting eyes open: see Eyes)
    try { window.Watch?.motion(frac); } catch {}             // watching the room: movement gets written down (watch.js)
    // ignore tiny noise, and whole-picture changes (lights flicking, the robot itself moving)
    if (frac > 0.006 && frac < 0.5) {
      let x = (sx / n) / 32 - 1, y = (sy / n) / 24 - 1;
      if (settings.facing === "user") x = -x;                // front camera: mirror so she looks AT you
      if (mode === "motion") Attention.offer("motion", { x: x * 1.1, y: y * 0.8, salience: 0.25 + Math.min(0.25, frac * 2.5), ttl: 450, label: "something moving" });   // a seen face (or a distraction) wins
      if (Date.now() - stillSince > 120000 && frac > 0.05) {
        window.Tricks?.bump("visitors"); window.Tricks?.diary("someone walked in");
        if (mood === "bored" || mood === "sleepy") setMood("calm");
      }
      if (Date.now() - stillSince > 120000 && frac > 0.05)
        react("motion", "you just saw someone or something move in front of your camera after it was still for a while", 5);
      stillSince = Date.now();
    }
  }
  try { window.CameraCheck?.onFrame(gray); } catch {}                                   // is something covering the camera? (selfcare.js)
  try { window.Flow?.feed(prevFrame, gray, settings.facing === "user"); } catch {}      // which way things are moving (flow.js)
  prevFrame = gray;
}
setTimeout(startTracking, 2500);

/* ================= panel UI ================= */
function unlockExtras() {
  if ("wakeLock" in navigator && !window._wl) navigator.wakeLock.request("screen").then(l => { window._wl = l; l.onrelease = () => window._wl = null; }).catch(() => {});
  if (settings.nfc) window.Extras?.startNfc();           // NFC stickers as triggers (asks permission the first time)
}
// Chrome refuses the camera and microphone to a page that isn't on the screen ("Permission denied"), which is
// what happens when she restarts while you're in Termux. So when the page comes back to the front, anything
// that failed to start gets another go.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  unlockExtras();
  checkPerms();                                          // he may have just changed Chrome's setting
  setTimeout(() => { if (settings.track && !trackTimer) startTracking(); if (!listening) window.Tricks?.earsStart(); }, 600);
  refreshStatus();
});

$("#openPanel").onclick = () => { $("#panel").hidden = false; document.body.classList.add("panel-open"); showTab("home"); };
$("#openStuff").onclick = () => { $("#panel").hidden = false; document.body.classList.add("panel-open"); showTab("stuff"); };
$("#openTalk").onclick = () => { $("#panel").hidden = false; document.body.classList.add("panel-open"); showTab("talk"); $("#typeBox").focus(); };
function renderMute() { $("#muteBtn").setAttribute("aria-label", settings.muted ? "Unmute" : "Mute"); $("#muteBtn").setAttribute("aria-pressed", String(!!settings.muted)); $("#muteBtn").classList.toggle("muted", !!settings.muted); }
$("#muteBtn").onclick = () => {
  settings.muted = !settings.muted; saveSettings(); renderMute();
  Abilities.setMuted(settings.muted);
  if (settings.muted) speechSynthesis.cancel();
};
renderMute(); Abilities.setMuted(!!settings.muted);
// ---- her own app (native.js): its settings, and Android's Back button ----
if (inApp) {
  $("#appSettings").hidden = false; $$(".app-only").forEach(e => e.hidden = false);
  const i = NessariNative.info(), sel = $("#setRecognizer"), nice = n => n === "default" ? "Whatever Android uses" : n === "on-device" ? "Built into Android (works with no internet)" : n.split("/")[0].replace("com.google.android.tts", "Speech Services by Google").replace("com.google.android.googlequicksearchbox", "The Google app").replace("com.samsung.android.bixby.agent", "Samsung (Bixby)");
  sel.append(new Option("Pick for me", ""));
  for (const r of i.recognizers || []) sel.append(new Option(nice(r), r));
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {} return null; };
  sel.value = ls("nessariRecognizer") || "";
  sel.onchange = () => { ls("nessariRecognizer", sel.value || null); if (listening) { try { rec.abort(); } catch {} } logEvent("auto", { where: "ears", detail: "speech service set to " + (sel.value || "pick for me") }); };
  $("#setFullscreen").checked = !!i.fullscreen; $("#setFullscreen").onchange = e => NessariNative.fullscreen(e.target.checked);
  $("#setQuietBeep").checked = ls("nessariBeep") !== "1"; $("#setQuietBeep").onchange = e => ls("nessariBeep", e.target.checked ? null : "1");
  $("#btnBattery").onclick = () => window.NessariApp.askBattery();
  $("#btnAppSettings").onclick = () => window.NessariApp.openSettings();
  $("#appHint").textContent = `Her app ${i.version} on ${i.phone || "this phone"}.`;
  logEvent("auto", { where: "ears", detail: `running in her own app ${i.version} (Android ${i.sdk}, ${i.phone}); speech services on this phone: ${(i.recognizers || []).join(", ") || "none"}; microphone ${i.mic}, camera ${i.cam}` });
  { const o = $("#setHearing").options; o[0].textContent = "Automatic: her own hearing (no beeps, nothing lost at the start)"; o[1].textContent = "Always her own hearing"; o[2].textContent = "The phone's speech service (beeps each time it starts and stops)"; }
  $("#setLockCard").closest("label").hidden = true;      // her real face shows on the lock screen; the card was the browser's stand-in
  // Back closes whatever is open; with nothing open, her app goes to the background (still running)
  window.onAppBack = () => {
    if (!$("#permHelp").hidden) { $("#permHelp").hidden = true; return true; }
    if (!$("#panel").hidden) { if (tabNow !== "home" && tabNow !== "talk") showTab(PARENT[tabNow] || "home"); else $("#closePanel").click(); return true; }
    if (document.body.classList.contains("typing")) { $("#faceBox").blur(); return true; }
    return false;
  };
} else if (/Android/.test(navigator.userAgent)) $("#appOffer").hidden = false;

$("#closePanel").onclick = () => { $("#panel").hidden = true; document.body.classList.remove("panel-open"); };
$$("#panel [data-tab]").forEach(b => b.onclick = () => showTab(b.dataset.tab));
document.getElementById("runKeySave").onclick = () => {
  const box = document.getElementById("runKey"), k = box.value.trim();
  try { if (k) localStorage.setItem("nessariRunKey", k); else localStorage.removeItem("nessariRunKey"); } catch {}
  box.value = ""; document.getElementById("runKeySay").textContent = k ? "Saved on this screen." : "Cleared.";
};
// The page each page is reached from, for the back button.
const PARENT = { reminders: "tools", watch: "tools", tricks: "tools", body: "tools", status: "advanced", logs: "advanced", files: "advanced" };
// (stuff: Hobbies.relabel() renames it for Gus, Sparky and Robot)
const TAB_TITLES = { home: "Settings", talk: "Chat", stuff: "Her stuff",     status: "Status", persona: "Personality", voice: "Voice and hearing", brain: "Brain", look: "Look and screen",
  tools: "Tools", advanced: "Advanced", memory: "Memory", own: "Her own life", sensors: "Eyes and senses", life: "Behaviour", reminders: "Timers and reminders", watch: "Room watch", tricks: "Tricks and fun", body: "Body and car", phone: "Phone and app", files: "Files", logs: "Logs" };
let tabNow = "home";
$("#panelBack").onclick = () => showTab(PARENT[tabNow] || "home");
function showTab(name) {
  if (name === "settings") name = "home";                 // (the old all-in-one Settings tab is now the list itself)
  tabNow = name;
  $$(".tab").forEach(t => t.hidden = t.id !== "tab-" + name);
  $("#panelTitle").textContent = TAB_TITLES[name] || "Settings"; $("#panelBack").hidden = name === "home";
  const page = $("#tab-" + name); if (page && name !== "talk") page.scrollTop = 0;
  if (name === "status") renderStatus();
  if (name === "memory") window.Memory?.render();
  if (name === "own") { window.OwnLife?.render(); window.InnerDay?.render(); }
  if (name === "brain") window.Memory?.brains();
  if (name === "files") openDir("");
  if (name === "logs") loadLogs();
  if (name === "persona") { renderPersonaForm(); renderVersions(); }
  if (name === "tricks") renderTricks();
  if (name === "phone") renderRemoteInfo();
  if (name === "reminders") window.Quick?.render();
  if (name === "watch") window.Watch?.render();
  if (name === "sensors") $("#sensorDump").textContent = sensorReport(true);
  if (name === "talk") scrollChat();
  if (name === "stuff") { window.Hobbies?.render(); window.Web?.render(); }
}
// newest message at the bottom, always (also after opening the tab: a hidden list can't scroll)
function scrollChat() { const t = $("#transcript"); requestAnimationFrame(() => { t.scrollTop = t.scrollHeight; }); }

function transcriptLine(who, text, { keep = true, why = "" } = {}) {
  if (who === "bot" && keep) keepOwnLine(text, why);
  // she mentions him: he has something to say about it, in his own words, up on her face
  if (who === "bot" && keep && /\b(?:asisel|azazel)\b/i.test(text) && !/^Asisel says:/.test(text)) window.Asisel?.reply(text);
  // what she does (tool calls, messages to Darkly, notes) folds to one line; a tap opens it
  let d;
  if (who === "act") { d = document.createElement("details"); d.className = "line act"; const sm = document.createElement("summary"); sm.textContent = text; d.append(sm); }
  else { d = document.createElement("div"); d.className = "line " + who; d.textContent = text; }
  const t = $("#transcript");
  const nearBottom = t.scrollHeight - t.scrollTop - t.clientHeight < 120;     // don't yank you down if you scrolled up to read
  t.append(d); while (t.children.length > 200) t.firstChild.remove();
  if (nearBottom || who === "me" || t.offsetParent === null) t.scrollTop = t.scrollHeight;
}
// Her words fade from her face a few seconds after she's done saying them (they stay in Chat).
// The two lines are timed separately. They used to share one timer, keyed on both texts: every half-heard word
// (and in always-listening mode there's a steady trickle of those) brought her last sentence back, so it flashed
// or never left; and three seconds was the same for one word as for four lines, so long answers vanished unread.
//   her words:  shown while she's saying them, then long enough to read (longer for more text, or when muted)
//   what she heard / notices: shown for a few seconds after they last changed
const cap = { saidAt: 0, heardAt: 0, talkedAt: 0 };
new MutationObserver(() => { cap.saidAt = Date.now(); $("#said").classList.remove("gone"); }).observe($("#said"), { childList: true, characterData: true, subtree: true });
new MutationObserver(() => { cap.heardAt = Date.now(); $("#heard").classList.remove("gone"); }).observe($("#heard"), { childList: true, characterData: true, subtree: true });
Beat.every(300, () => {                                   // (on the page heartbeat: see window.Beat)
  const now = Date.now(), said = $("#said").textContent, heard = $("#heard").textContent;
  if (talking) cap.talkedAt = now;
  const read = settings.muted ? clamp(2500 + said.length * 60, 5000, 20000) : clamp(1500 + said.length * 40, 3000, 9000);
  const saidOn = !!said && (talking || now - Math.max(cap.saidAt, cap.talkedAt) < read);
  const heardOn = !!heard && (/wake up my speaker/.test(heard) || now - cap.heardAt < (/^\(can't/.test(heard) ? 8000 : 4000) || (busy && now - cap.heardAt < 60000));
  $("#said").classList.toggle("gone", !saidOn);
  $("#heard").classList.toggle("gone", !heardOn);
});

// Typing to her right on her face: same as the Chat box (it shows up there too), but you keep looking at her.
// v2.08: both typing boxes take Enter as a new line, the way he types; the Send buttons send (and Ctrl+Enter, on a
// keyboard plugged into the phone). Each box grows a line at a time as he writes, up to about five, then scrolls.
function fitTypeBox(b) {
  b.style.height = "auto";
  const max = parseFloat(getComputedStyle(b).maxHeight) || 140;
  b.style.height = Math.min(b.scrollHeight + 2, max) + "px";
  b.style.overflowY = b.scrollHeight > max ? "auto" : "hidden";
}
for (const [box, form] of [["#faceBox", "#faceForm"], ["#typeBox", "#typeForm"]]) {
  $(box).addEventListener("input", () => fitTypeBox($(box)));
  $(box).addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $(form).requestSubmit(); } });
}
$("#faceForm").onsubmit = e => {
  e.preventDefault(); const v = $("#faceBox").value.trim(), tapped = sendTapped; sendTapped = false; if (!v) return;
  $("#faceBox").value = ""; fitTypeBox($("#faceBox")); unlockExtras(); ask(v);
  if (tapped) $("#faceBox").blur();          // sent with the button: the keyboard goes away, so her answer and its buttons have the screen
};
// One tap on Send sends. Pressing the button used to take the focus out of the box before the tap had finished.
// That put the keyboard away and, in the same instant, brought back everything that hides while he types, which
// moved the button out from under his finger: the tap ended on nothing, and it took a second one to send.
// Now the press leaves the focus where it is (the message goes first, then the keyboard), and what comes back
// after typing waits a moment, so nothing moves in the middle of a tap.
let sendTapped = false, typingOver = 0;
for (const b of [$("#faceForm button"), $("#typeForm button:not([type=button])")]) {
  b.addEventListener("mousedown", e => e.preventDefault());
  b.addEventListener("click", e => { sendTapped = e.detail > 0; });     // (0 = Enter on the keyboard, which keeps the keyboard up)
}
$("#faceBox").addEventListener("focus", () => { clearTimeout(typingOver); document.body.classList.add("typing"); window.Face?.poke?.(); });
$("#faceBox").addEventListener("blur", () => { clearTimeout(typingOver); typingOver = setTimeout(() => document.body.classList.remove("typing"), 350); });
// The page asks Chrome to shrink it when the keyboard opens, so her whole face stays visible above the keys.
// If a Chrome version lays the keyboard over the page instead, lift the face view above it ourselves.
if (window.visualViewport) visualViewport.addEventListener("resize", () => {
  const covered = window.innerHeight - visualViewport.height - visualViewport.offsetTop;
  $("#faceView").style.bottom = covered > 60 ? Math.round(covered) + "px" : "";
});
// The page asks Chrome to shrink it when the keyboard opens, so her whole face stays visible above the keys.
// If a Chrome version lays the keyboard over the page instead, lift the face view above it ourselves.
if (window.visualViewport) visualViewport.addEventListener("resize", () => {
  const covered = window.innerHeight - visualViewport.height - visualViewport.offsetTop;
  $("#faceView").style.bottom = covered > 60 ? Math.round(covered) + "px" : "";
});

// A picture to send her (a screenshot, a photo): shrunk to a size the brain can take, shown as a small preview until sent.
let attached = null;
async function attachPicture(file) {
  if (!file || !/^image\//.test(file.type)) return;
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 1568 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    attached = c.toDataURL("image/jpeg", 0.82).split(",")[1];
    $("#picPreview").hidden = false; $("#picThumb").src = "data:image/jpeg;base64," + attached;
    $("#typeBox").placeholder = "Say something about it (or just Send)"; $("#typeBox").focus();
  } catch (e) { transcriptLine("act", "Couldn't open that picture: " + e.message); }
}
function clearPicture() { attached = null; $("#picPreview").hidden = true; $("#typeBox").placeholder = `Type to ${personality?.name || "her"} instead of talking`; }
$("#picBtn").onclick = () => $("#picFile").click();
$("#picFile").onchange = e => { const f = e.target.files[0]; e.target.value = ""; attachPicture(f); };
$("#picClear").onclick = clearPicture;
$("#typeBox").addEventListener("paste", e => { const f = [...(e.clipboardData?.files || [])].find(f => /^image\//.test(f.type)); if (f) { e.preventDefault(); attachPicture(f); } });
$("#typeForm").onsubmit = e => {
  e.preventDefault(); const v = $("#typeBox").value.trim();
  if (!v && !attached) { sendTapped = false; return; }
  const tapped = sendTapped; sendTapped = false;
  $("#typeBox").value = ""; fitTypeBox($("#typeBox")); const image = attached; if (image) clearPicture();
  ask(v || "Look at this picture.", image ? { image } : {});
  if (tapped) $("#typeBox").blur();          // (as it always did when sent with the button)
};
// what she's doing right now, shown in the Talk tab so a typed message never seems to vanish
Beat.every(400, () => {                                   // (on the page heartbeat: see window.Beat)
  const el = $("#talkStatus"); if (!el || $("#panel").hidden || $("#tab-talk").hidden) return;   // (a hidden tab inside a closed panel isn't "hidden" by itself)
  const t = busy ? ($("#heard").textContent || "thinking…") + (pendingAsk.length ? `  (your next ${pendingAsk.length > 1 ? pendingAsk.length + " messages are" : "message is"} waiting)` : "") + (Date.now() - busySince > 15000 ? `  ${Math.round((Date.now() - busySince) / 1000)}s` : "")
    : talking ? "talking…" : "";
  if (el.textContent !== t) el.textContent = t;
});

// Her phone controls (phone.js controls()): up or down, on her face, so it shows before a phone task finds out.
// Tapping the chip checks again now. "Are your phone controls on?" asks the same thing out loud.
let phoneControls = null;
async function checkControls(fresh = false) {
  try { phoneControls = await (await fetch("/api/phone/controls" + (fresh ? "?fresh" : ""))).json(); } catch { return phoneControls; }
  return phoneControls;
}
setTimeout(() => { checkControls(); setInterval(() => { if (!document.hidden) checkControls(); }, 60000); }, 5000);
addEventListener("DOMContentLoaded", () => window.Quick?.before.push(async (text, low) => {
  if (!/^(?:are|is) (?:your |my |the )?phone controls? (?:on|up|working|connected|live|there)\b|^(?:check |test )?(?:your |the )?phone controls?(?: status)?\??$|^(?:can|could) you (?:use|control|tap) (?:the|my|your) phone\??$/.test(low)) return null;
  const c = await checkControls(true);
  return !c ? "I couldn't ask my server about them." : c.up ? `Yes, my phone controls are on, through ${c.how}.` : `No, they're off. ${c.why}`;
}));

function refreshChips() {
  document.body.classList.toggle("has-body", !!(link.connected || body.tracks?.installed || body.parts?.some(p => p.installed)));   // STOP only shows on her face when there are motors to stop
  const on = status.online, g = on && status.geminiKeyCount > 0, c = on && status.hasKey;
  const firstOnline = { auto: g ? "Gemini" : c && "Claude", "auto-claude": c ? "Claude" : g && "Gemini", gemini: g && "Gemini", claude: c && "Claude" }[settings.brain];
  // (which one, by name; and green only when it can really answer)
  const online = settings.brain !== "local" && firstOnline;
  const brain = online || (status.local ? (status.localName || "offline") : status.noBrain ? "no brain" : status.localStage === "loading" ? "loading" : "not running");
  $("#chipBrain").textContent = brain;
  $("#chipBrain").className = "chip " + (online || status.local ? "ok" : status.localStage === "loading" ? "" : "bad");
  // With no body board plugged in, her body is the screen: that's not a fault, so it isn't shown as one.
  $("#chipBody").textContent = link.connected ? "body: " + link.kind : "body: screen";
  $("#chipBody").className = "chip" + (link.connected ? " ok" : "");
  $("#chipBody").hidden = !link.connected;
  $("#chipBatt").textContent = battery ? `🔋 ${Math.round(battery.level * 100)}%${battery.charging ? "⚡" : ""}` : "🔋 ?";
}

let serverFails = 0, tuningNow = false;
let statusAt = 0;
async function refreshStatus() {
  try {
    status = await api("/api/status" + (document.hidden ? "" : "?onscreen=1")); statusAt = Date.now(); fillPiper();
    if (!window.piperAsked && piperVoices().length && wantsPiper()) { window.piperAsked = true; piperReady(); }   // (once: load her natural voice early, not on every check, so it can still be let go when quiet)
    // Her server restarted (robot-update does that): the page she's running is the old code, so load the new one,
    // once she isn't in the middle of saying something. Her app otherwise keeps the old page until it's reopened.
    if (status.boot) { if (!window.serverBoot) window.serverBoot = status.boot;
      else if (status.boot !== window.serverBoot && !talking && !window.Hobbies?.ghost?.on) { logEvent("boot", { detail: "server restarted with new code: reloading the page" }); setTimeout(() => location.reload(), 300); } }
    if (status.zone && !window.zoneChecked) { window.zoneChecked = true; const z = clockZone();
      if (z && z !== status.zone) logEvent("error", { where: "clock", detail: `her page's time zone is ${z} but her server's is ${status.zone}` }); }
    if (serverFails >= 2) { $("#said").textContent = "I'm back."; setFaceState("offline", false); logEvent("boot", { detail: "server came back" }); }
    serverFails = 0;
  } catch {
    status = { online: false, local: false, hasKey: false };
    if (++serverFails === 2) { setMood("confused"); setFaceState("offline", true); $("#said").textContent = window.NessariApp?.solo ? "My brain server stopped. It starts again by itself; if it doesn't, close the app and open it again." : "My brain server stopped. Open Termux and type: robot"; }
  }
  refreshChips(); if (!$("#panel").hidden && !$("#tab-status").hidden) renderStatus();
  if (window.Variety) Variety.slim = !!(status.local && status.localSpeed && status.localSpeed.read < 25);
  if (!!status.tuning !== tuningNow) { tuningNow = !!status.tuning; brainBusy(tuningNow); }   // robot-tune is timing the brain: behave as she does when it's working
  warmLocal();
}
// Every 15 seconds while someone is about; once a minute when nobody is (ask() refreshes a stale status itself).
setInterval(() => {
  const nobody = (window.Mind?.presenceScore?.() ?? 1) < 0.5 && Date.now() - lastTalk > 60000;
  if (nobody && Date.now() - statusAt < 59000) return;
  refreshStatus();
}, 15000);

// The offline brain reads slowly, but it remembers what it has already read. So while nothing is going on,
// it's handed her standing notes (who she is, her memory, the rules) to read ahead of time; when you then say
// something, it only has to read what you said. The server skips this if those notes are already read.
// It's the one read-ahead on the page (the notes in talk.js go through it too), and it only happens when she is
// quiet (quietNow), the page is showing, the phone isn't hot, nobody has spoken for a while (20 s; a minute when the
// phone is warm), and there's something new to read: the same notes and chat aren't posted every 15-second status poll.
let warming = false, lastWarmKey = "", lastWarmAt = 0;
const bootAt = Date.now();
const hashStr = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
async function warmLocal() {
  if (warming || !status.local || !personality || document.hidden || !quietNow()) return;
  if (window.Power && Power.base >= 4) return;            // the phone is hot: no reading ahead until it has cooled
  // Who needs the offline brain ready? When an online brain is the one answering him, the offline brain only does
  // her own remarks, and nobody waits on those: it reads its notes the first time it has something to say. Reading
  // ahead for it at every start and every change of personality was one to two minutes of full processor for
  // nothing (his log: 155 s of brain work in 6 minutes, with Claude doing all the answering). So she reads ahead
  // only when the offline brain is the one that will answer him: no internet, no key, or he chose it.
  if (settings.brain !== "local" && status.online && (status.hasKey || status.geminiKeyCount > 0)) return;
  if (Date.now() - lastTalk < (window.Power && Power.base >= 2 ? 60000 : 20000)) return;
  if (!window.Agent?.status && Date.now() - bootAt < 10000) return;    // (the first read waits for the Darkly line in her notes, up to 10 s)
  const system = systemPrompt(true), history = window.localWindow ? localWindow(4) : [];
  const key = hashStr(system + "\n" + (history[0]?.content || ""));
  if (key === lastWarmKey && Date.now() - lastWarmAt < 600000) return;   // (asked again every 10 minutes anyway: the server knows if the brain restarted)
  warming = true; brainBusy(true);
  try { const r = await api("/api/local/warm", { method: "POST", body: JSON.stringify({ system, history }) }); if (r?.ok) { lastWarmKey = key; lastWarmAt = Date.now(); } }
  catch {} finally { warming = false; brainBusy(false); }
}
window.warmLocal = warmLocal;

function renderStatus() {
  const items = [
    ["Online brain", status.hasKey ? (status.online ? "Claude ready" : "no internet") : "no API key"],
    ["Claude key", status.keyCount ? `#${status.keyInUse} of ${status.keyCount}` : "none"],
    ["Gemini key", status.geminiKeyCount ? `#${status.geminiKeyInUse} of ${status.geminiKeyCount}` : "none"],
    ["Cache savings", (() => { const t = cacheStats.read + cacheStats.written + cacheStats.fresh; return t ? Math.round(cacheStats.read / t * 100) + "% reused" : "—"; })()],
    ["Offline brain", status.local ? "running" + (status.localSpeed ? ` (reads ${Math.round(status.localSpeed.read)}, writes ${Math.round(status.localSpeed.write)} tokens/s)` : "") : status.localState === "loading" ? "loading…" : status.localError ? "error: " + status.localError.slice(0, 60) : "not running"],
    ["Offline hearing", { ready: "ready", slow: "works (slow start)", none: "not installed" }[status.hearing] || "?"],
    ["Hearing now", (window.Hearing?.active ? "her own (offline)" : listening ? (inApp ? "the phone's speech service" : "Google's (online)") : listenPaused ? "paused (tap the mic)" : "off") + ` · mode: ${settings.listen}`
      + (hearState.lastHeardAt ? ` · last heard ${Math.round((Date.now() - hearState.lastHeardAt) / 1000)}s ago` : " · nothing heard yet")
      + (hearState.lastError ? ` · last problem: ${SR_WHY[hearState.lastError] || hearState.lastError}` : "") + (window.Hearing?.lastError ? ` · phone's own: ${Hearing.lastError}` : "")],
    ["Offline voice", voices.some(v => v.localService) ? "ready" : ttsBrokenUntil > Date.now() ? "phone's own" : voices.length ? "online voices only" : "?"],
    [HOST + " lets her use", `microphone: ${perms.mic}${perms.micFail ? " (but opening it was refused)" : ""} · camera: ${perms.cam}${perms.camFail ? " (but opening it was refused)" : ""}`],
    ["Screen", window.Dark ? Dark.status() : "?"],
    ["Her app", inApp ? (() => { const i = NessariNative.info(); return `version ${i.version} · speech service: ${(NessariNative.recognizer || i.recognizer || "not used yet").split("/")[0]} · voice: ${i.voice} · ${i.unrestricted ? "allowed to run with the screen off" : "Android may pause her with the screen off (Settings > Phone and app)"}`; })() : "not in use (this is a browser). robot-app in Termux installs it"],
    ["Heat", (() => { const t = hw?.battery?.temperature, w = status.brainWork; return (t != null ? `battery ${t.toFixed(0)}°C` : "temperature unknown") + ` · senses at ${window.Power ? "1/" + Power.slow : "?"} speed${window.Power?.why ? " (" + Power.why + ")" : ""} · eyes: ${Eyes.resting ? `resting for ${Math.round((Date.now() - Eyes.since) / 60000)} min (${Eyes.looks} looks)` : (window.Vision?.mode || "off") + (camStream ? `, camera ${camSaid}` : ", camera off")}` + (w ? ` · brain worked ${w.seconds}s of the last ${w.minutes} min (${w.warms} read-aheads, ${w.answers} answers)` : ""); })()],
    ["Brain's processor share", status.cores ? `cores ${status.cores.allowed} (${status.cores.fastAllowed} of this phone's ${status.cores.fast} fast cores) while her page is showing` : "?"],
    ["Brain mode", settings.brain],
    ["Phone controls", phoneControls ? (phoneControls.up ? `on (${phoneControls.how})` : "off: " + phoneControls.why) : "?"],
    ["Body", link.connected ? link.kind + (link.hello ? " ✓" : " (silent)") : "not connected"],
    ["Mood", mood],
    ["Battery", battery ? Math.round(battery.level * 100) + "%" : "?"],
    ["Listening", settings.listen],
    ["Tipped", tipped ? "YES" : "no"],
    ["Free RAM", hw ? hw.memory.freeMB + " MB" : "?"],
    ["Free storage", hw?.disk ? hw.disk.freeGB + " GB" : "?"],
    ["Sensors", hw ? (hw.termuxApi || hw.ownSensors ? hw.sensorCount + " online" : "need Termux:API") : "?"],
    ["CPU heat", hw?.cpu.hottestC ? Math.round(hw.cpu.hottestC) + "°C" : "?"]
  ];
  $("#statusGrid").innerHTML = "";
  for (const [k, v] of items) { const d = document.createElement("div"); d.className = "stat"; d.innerHTML = `<b></b><span></span>`; d.firstChild.textContent = v; d.lastChild.textContent = k; $("#statusGrid").append(d); }
  $("#bodyReport").textContent = bodyReport();
}

function renderBody() {
  $("#linkInfo").textContent = link.connected ? `Connected over ${link.kind}. ${link.hello ? "Board: " + link.hello.name + " v" + link.hello.ver + ", ports " + link.hello.ports.join(", ") : "Board hasn't said hello."}` : "Not connected.";
  const list = $("#partsList"); list.innerHTML = "";
  const t = body.tracks || {};
  const tr = document.createElement("div"); tr.className = "part" + (t.installed ? "" : " missing");
  tr.textContent = `Tracks on ${t.left}/${t.right}: ${t.installed ? "installed" : "missing"}`;
  const tb = document.createElement("button"); tb.textContent = t.installed ? "Mark missing" : "Mark installed";
  tb.onclick = async () => { body.tracks.installed = !t.installed; await saveBody(); renderBody(); };
  const ta = document.createElement("div"); ta.className = "acts"; ta.append(tb); tr.append(ta); list.append(tr);
  for (const p of body.parts) {
    const d = document.createElement("div"); d.className = "part" + (p.installed ? "" : " missing");
    const h = document.createElement("div"); h.innerHTML = "<b></b> <span class='muted'></span>";
    h.firstChild.textContent = p.name; h.lastChild.textContent = `${p.type} · ${p.port} · ${p.installed ? "installed" : "missing"}`;
    const w = document.createElement("div"); w.className = "muted"; w.textContent = p.what || "";
    const acts = document.createElement("div"); acts.className = "acts";
    for (const a of Object.keys(p.actions || {})) {
      const b = document.createElement("button"); b.textContent = a;
      b.onclick = async () => transcriptLine("act", await usePart(p.name, a, 1));
      acts.append(b);
    }
    const tog = document.createElement("button"); tog.className = "ghost"; tog.textContent = p.installed ? "Mark missing" : "Mark installed";
    tog.onclick = async () => { p.installed = !p.installed; await saveBody(); renderBody(); };
    acts.append(tog);
    d.append(h, w, acts); list.append(d);
  }
  if (!$("#tab-status").hidden) renderStatus();
}

// Drive pad: hold to drive, release to stop.
$$("#dpad button").forEach(b => {
  const dir = b.dataset.drive;
  let held = false;
  b.onpointerdown = async e => {
    e.preventDefault();
    if (dir === "stop") return stopAll("drive pad");
    const t = body.tracks;
    if (!t.installed || !link.connected) return transcriptLine("act", !link.connected ? "Body not connected" : "Tracks marked missing");
    held = true;
    const s = t.speed ?? 0.7, ts = t.turnSpeed ?? 0.6;
    let [l, r] = { forward: [s, s], back: [-s, -s], left: [-ts, ts], right: [ts, -ts] }[dir];
    if (t.invertLeft) l = -l; if (t.invertRight) r = -r;
    while (held) { await link.send(`M ${t.left} ${l} 350`); await link.send(`M ${t.right} ${r} 350`); await sleep(250); }
  };
  b.onpointerup = b.onpointerleave = b.onpointercancel = () => { if (held) { held = false; link.send("X"); } };
});

$("#btnUsb").onclick = async () => { try { await link.usb(); } catch (e) { transcriptLine("act", "USB: " + e.message); $("#linkInfo").textContent = "USB: " + e.message; } };
$("#btnBle").onclick = async () => { try { await link.bluetooth(); } catch (e) { transcriptLine("act", "Bluetooth: " + e.message); $("#linkInfo").textContent = "Bluetooth: " + e.message; } };
$("#btnDisconnect").onclick = () => link.disconnect();

$("#btnCam").onclick = async () => { if (camStream) camOff(); else { try { await camOn(); } catch (e) { $("#sensorDump").textContent = "Camera: " + e.message; } } };
$("#btnSnap").onclick = () => ask("Look with your camera and tell me what you see.");
setInterval(() => { if (!$("#panel").hidden && !$("#tab-sensors").hidden) $("#sensorDump").textContent = sensorReport(true); }, 1000);   // (the tab stays "shown" inside a closed panel)

// ---- files ----
let curDir = "", curFile = "";
async function openDir(dir) {
  curDir = dir; $("#fileEditor").hidden = true; $("#fileList").hidden = false;
  $("#filePath").textContent = "robot files / " + dir;
  const j = await api("/api/files?path=" + encodeURIComponent(dir)).catch(e => ({ items: [], error: e.message }));
  const list = $("#fileList"); list.innerHTML = "";
  if (dir) { const up = document.createElement("div"); up.className = "f"; up.textContent = "⬆ up"; up.onclick = () => openDir(dir.split("/").slice(0, -1).join("/")); list.append(up); }
  for (const it of j.items || []) {
    const d = document.createElement("div"); d.className = "f";
    d.innerHTML = "<span></span><span class='muted'></span>";
    d.firstChild.textContent = (it.dir ? "📁 " : "📄 ") + it.name; d.lastChild.textContent = it.dir ? "" : (it.size / 1024).toFixed(1) + " KB";
    const p = dir ? dir + "/" + it.name : it.name;
    d.onclick = () => it.dir ? openDir(p) : openFile(p);
    list.append(d);
  }
  const nf = document.createElement("div"); nf.className = "f"; nf.textContent = "＋ new file";
  nf.onclick = async () => { const n = prompt("File name"); if (n) { await writeFile((dir ? dir + "/" : "") + n, ""); openDir(dir); } };
  list.append(nf);
}
async function openFile(p) {
  try { $("#fileText").value = await readFile(p); } catch (e) { $("#fileText").value = "Can't open: " + e.message; }
  curFile = p; $("#fileName").textContent = p; $("#fileList").hidden = true; $("#fileEditor").hidden = false;
}
$("#fileSave").onclick = async () => {
  if (curFile.endsWith(".json")) { try { JSON.parse($("#fileText").value); } catch (e) { return alert("That's not valid JSON: " + e.message); } }
  await writeFile(curFile, $("#fileText").value);
  if (["body.json", "persona.md", "memory.md"].includes(curFile) || curFile === memFile()) await loadRobotFiles();
  $("#fileSave").textContent = "Saved ✓"; setTimeout(() => $("#fileSave").textContent = "Save", 1200);
};
$("#fileClose").onclick = () => openDir(curDir);

// ---- logs ----
async function loadLogs() {
  const { entries } = await api("/api/logs?n=300").catch(() => ({ entries: [] }));
  const list = $("#logList"); list.innerHTML = "";
  for (const e of entries.reverse()) {
    const d = document.createElement("div"); d.className = "l " + (e.kind || "");
    const { t, kind, ...rest } = e;
    d.textContent = `${(t || "").replace("T", " ").slice(5, 19)}  ${kind}  ${rest.text || rest.detail || JSON.stringify(rest)}`;
    list.append(d);
  }
}
$("#logsRefresh").onclick = loadLogs;

// ---- settings ----
// the natural voices installed (robot-piper), in Settings > Voice and hearing
let piperListed = "";
function fillPiper() {
  const vs = piperVoices(), key = vs.join(",") + "|" + (voiceOf().uri || "") + "|" + personality?.name + "|" + voices.length; if (key === piperListed) return; piperListed = key;
  fillVoicePicker($("#setVoice"));
  const who = personality?.name || "her", pv = personaVoice();
  $("#voiceFor").textContent = `${who}'s voice`;
  $("#piperNote").textContent = (usePiper() ? `Now: ${piperLabel(piperVoice()).split(" · ")[0]}, a natural voice.` : `Now: ${pv.v ? voiceLabel(pv.v).split(" · ")[0] : "the phone's usual voice"}.`) +
    (status.solo ? " Made inside this app, no internet." : vs.length ? " Natural voices load the first time she speaks (up to a minute); she uses the phone's voice until they're ready." : " For natural voices, in Termux run: robot-piper");
}
function bindSetting(id, key, cast = v => v) {
  const el = $(id);
  if (el.type === "checkbox") { el.checked = settings[key]; el.onchange = () => { settings[key] = el.checked; saveSettings(); onSettingChange(key); }; }
  else { el.value = settings[key]; el.onchange = el.oninput = () => { settings[key] = cast(el.value); saveSettings(); onSettingChange(key); }; }
}
function onSettingChange(key) {
  if (key === "light") window.Stick?.show(Stick.wanted(), "set in Settings");
  if (key === "listen") { stopListening(); if (settings.listen === "always") startListening(); }

  if (key === "nfc" && settings.nfc) window.Extras?.startNfc();
  if (key === "hands") window.Hands?.show(settings.hands);
  if (key === "lockCard") settings.lockCard ? window.Dark?.startCard() : window.Dark?.stopCard();
  if (key === "hearing") { stopListening(); window.Hearing?.stop(); if (settings.listen === "always") setTimeout(startListening, 400); }
  if (key === "camPick") { settings.camHoldUntil = 0; saveSettings(); if (settings.camPick !== "auto" && settings.camPick !== settings.facing) pointCamera(settings.camPick, { open: !!camStream }).catch(() => {}); }   // Auto: autocam.js
  if (key === "ears") { if (settings.ears) Tricks.earsStart(); else if (!window.Hearing?.active) Tricks.earsStop(); }
  if (key === "track") { if (settings.track) startTracking(); else { stopTracking(); camOff(); } }
  refreshChips();
}
bindSetting("#setBrain", "brain"); bindSetting("#setDarkly", "darkly");
// v2.0: the new Nessari, built next to this one. The switch is kept on her server, so her app opens whichever was picked.
$("#btnTryCore").onclick = async () => { try { await pushSettings(); await fetch("/api/core/ui", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ui: "core" }) }); location.href = "/"; } catch (e) { alert("Couldn't switch: " + e.message); } }; bindSetting("#setChatter", "chatter"); bindSetting("#setHearing", "hearing");
bindSetting("#setFaces", "faces"); bindSetting("#setTags", "tags"); bindSetting("#setNfc", "nfc"); bindSetting("#setHands", "hands"); window.Hands?.show(settings.hands); bindSetting("#setAsisel", "azazel"); bindSetting("#setTarotNightly", "tarotNightly"); bindSetting("#setTarotAt", "tarotAt", Number); bindSetting("#setOffListen", "offListen"); bindSetting("#setAutoLight", "autoLight"); bindSetting("#setLight", "light"); bindSetting("#setAttend", "attend"); bindSetting("#setWatchAlarm", "watchAlarm"); bindSetting("#setRundownAt", "rundownAt"); bindSetting("#setRundownOnMorning", "rundownOnMorning");
for (const c of ["white", "gray", "dim", "purple", "pink", "red", "orange", "yellow", "green", "cyan", "blue"]) $("#setLightColor").append(new Option(c === "dim" ? "dim grey (darkest)" : c, c));
bindSetting("#setLightColor", "lightColor"); bindSetting("#setLightIdle", "lightIdle"); bindSetting("#setLightBusy", "lightBusy"); bindSetting("#setLightTurn", "lightTurn");
// sliders show their number
for (const id of ["#setRate", "#setPitch"]) { const el = $(id), b = el.closest("label").querySelector("b"), base = b.textContent, show = () => { b.textContent = `${base}: ${(+el.value).toFixed(2)}`; }; el.addEventListener("input", show); show(); } bindSetting("#setLockCard", "lockCard"); bindSetting("#setAutoPhoto", "autoPhoto"); bindSetting("#setListen", "listen");
bindSetting("#setWake", "wake");
// Settings' one voice picker: it chooses the voice of whoever she is right now (the personality builder shows the same)
$("#setVoice").onchange = async () => {
  personality.voice = { ...(personality.voice || {}), uri: $("#setVoice").value };
  piperBrokenUntil = 0; piperListed = ""; fillPiper(); await savePersonality();
  speak(SAMPLE_LINE[figureOf()] || "This is how I sound.");
}; bindSetting("#setRate", "rate", Number); bindSetting("#setPitch", "pitch", Number);
bindSetting("#setCamPick", "camPick"); bindSetting("#setTipStop", "tipStop");
bindSetting("#setTrack", "track"); bindSetting("#setRestEyes", "restEyes"); bindSetting("#setVision", "vision"); bindSetting("#setEars", "ears"); bindSetting("#setSoundDir", "soundDir"); bindSetting("#setQr", "qr");
bindSetting("#setAuto", "auto"); bindSetting("#setReact", "react"); bindSetting("#setNight", "night"); bindSetting("#setAutoMove", "autoMove"); bindSetting("#setCarPlay", "carPlay");
$("#btnTestHearing").onclick = async () => { $("#btnTestHearing").disabled = true; $("#panel").hidden = true; document.body.classList.remove("panel-open"); try { await hearingTest(); } finally { $("#btnTestHearing").disabled = false; } };
$("#btnFull").onclick = () => document.documentElement.requestFullscreen?.().catch(() => {});
const VOICE_TESTS = ["Hi. Is this better?", "How do I sound?", "Hello, you.", "Can you hear me all right?", "This is me.", "Mm. Like this?"];
let voiceTestN = Math.floor(Math.random() * VOICE_TESTS.length);
$("#btnTestVoice").onclick = () => { if (usePiper()) piperReady(); speak(VOICE_TESTS[voiceTestN++ % VOICE_TESTS.length]); };
$("#btnForget").onclick = () => {
  if (side) return void clearSide();
  if (!confirm("Clear the conversation?")) return;
  history = []; saveConversation(); $("#transcript").innerHTML = "";
};

// Installable app: lets "Add to Home screen" make a real full-screen app with her icon.
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
// Opened from the browser instead of the home-screen icon? Go full screen on the first tap.
const isApp = matchMedia("(display-mode: fullscreen)").matches || matchMedia("(display-mode: standalone)").matches;
// keep her face upright even when the robot tilts (only works in full screen / as an installed app)
const lockPortrait = () => screen.orientation?.lock?.("portrait").catch(() => {});
document.addEventListener("fullscreenchange", lockPortrait); if (isApp) lockPortrait();
// network type changes (Wi-Fi ↔ mobile data, slow connection)
if (navigator.connection) {
  let lastNet = navigator.connection.type || navigator.connection.effectiveType;
  navigator.connection.addEventListener("change", () => {
    const n = navigator.connection.type || navigator.connection.effectiveType;
    if (n && n !== lastNet) window.Mind?.event("network", `connection changed from ${lastNet} to ${n}${navigator.connection.effectiveType === "2g" || navigator.connection.effectiveType === "slow-2g" ? " (very slow)" : ""}`, { source: "FELT", salience: 0.35 });
    lastNet = n;
  });
}
if (!isApp) window.addEventListener("pointerdown", function fs(e) {
  if (e.target.closest("#panel, button, input, select, textarea")) return;
  document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).catch(() => {});
  window.removeEventListener("pointerdown", fs);
});

/* ================= live video to other phones (WebRTC) ================= */
const lives = {};                                    // session → RTCPeerConnection
async function listCameras() {
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput");
    return devs.map((d, i) => ({ id: d.deviceId, label: d.label || `camera ${i + 1}` }));
  } catch { return []; }
}
// Switch which camera she uses (her eyes, photos and any live video follow along).
async function switchCamera(deviceId) {
  settings.cameraId = deviceId || ""; if ((settings.camPick || "auto") === "auto") settings.camHoldUntil = Date.now() + 20 * 60000; saveSettings();   // picked by hand: autocam.js leaves it for 20 minutes
  camOff(); await camOn();
  const track = camStream.getVideoTracks()[0];
  for (const pc of Object.values(lives)) pc.getSenders().find(s => s.track?.kind === "video")?.replaceTrack(track);
  return track?.label || "camera";
}
// Point her eyes at the front ("user") or back ("environment") camera. The camera is found by its name (Android calls
// them "facing front" and "facing back"). quiet: her own choice (autocam.js), which doesn't count as something asking
// for the camera; open: false just sets which one the next look uses.
async function pointCamera(want, { quiet = false, open = true } = {}) {
  const hit = (await listCameras()).find(c => (want === "user" ? /front|user|selfie/i : /back|rear|environment/i).test(c.label));
  settings.cameraId = hit?.id || ""; settings.facing = want; saveSettings();
  if (!open) return;
  camOff(); await camOn(quiet);
  const track = camStream.getVideoTracks()[0];
  for (const pc of Object.values(lives)) pc.getSenders().find(s => s.track?.kind === "video")?.replaceTrack(track);
}
// "Use your back camera", "switch cameras": front, back, or the other one from the one she's on. Holds for 20 minutes,
// then she picks for herself again (autocam.js). "Pick your camera yourself" (auto) hands it back to her now.
async function turnCamera(which = "other") {
  if (which === "auto") { settings.camPick = "auto"; settings.camHoldUntil = 0; saveSettings(); try { $("#setCamPick").value = "auto"; } catch {} return "I'll pick my camera myself again: whichever side shows me more, a face first."; }
  const was = settings.facing === "environment" ? "environment" : "user";
  const want = which === "front" ? "user" : which === "back" ? "environment" : was === "user" ? "environment" : "user";
  const word = want === "user" ? "front" : "back";
  if ((settings.camPick || "auto") === "auto") settings.camHoldUntil = Date.now() + 20 * 60000; else { settings.camPick = want; try { $("#setCamPick").value = want; } catch {} }
  try { await pointCamera(want); }
  catch (e) { return `FAILED: the ${word} camera wouldn't open (${e.message || e}).`; }
  const got = camStream?.getVideoTracks()[0]?.getSettings?.().facingMode;
  if (got && got !== want) return `This phone only gave me its ${want === "user" ? "back" : "front"} camera.`;
  return `I'm using my ${word} camera now.${(settings.camPick || "auto") === "auto" ? " In 20 minutes I go back to picking for myself." : ""}`;
}
async function startLive(session, { audio = true } = {}) {
  if (!/^[\w-]{8,64}$/.test(session || "")) return;
  if (Object.keys(lives).length >= 3) { const old = Object.keys(lives)[0]; lives[old].close(); delete lives[old]; }
  await camOn();
  const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  lives[session] = pc;
  pc.addTrack(camStream.getVideoTracks()[0], camStream);
  if (audio) {
    try { const mic = await navigator.mediaDevices.getUserMedia({ audio: true }); mic.getAudioTracks().forEach(t => pc.addTrack(t, mic)); pc._mic = mic; } catch {}
  }
  const end = () => { pc._mic?.getTracks().forEach(t => t.stop()); delete lives[session]; };
  pc.onconnectionstatechange = () => {
    if (["failed", "closed", "disconnected"].includes(pc.connectionState)) { setTimeout(() => { if (pc.connectionState !== "connected") { pc.close(); end(); } }, 5000); }
    if (pc.connectionState === "connected") { transcriptLine("act", "Someone is watching live through my camera"); window.Mind?.event("live_video", "someone started watching your camera live from another phone", { source: "FELT", salience: 0.4 }); }
  };
  await pc.setLocalDescription(await pc.createOffer());
  await new Promise(r => { if (pc.iceGatheringState === "complete") return r(); pc.onicegatheringstatechange = () => pc.iceGatheringState === "complete" && r(); setTimeout(r, 3000); });
  await api("/api/rtc/offer", { method: "POST", body: JSON.stringify({ session, offer: pc.localDescription }) });
  for (let i = 0; i < 120 && lives[session]; i++) {               // wait up to a minute for the viewer's answer
    const { answer } = await api("/api/rtc/answer?session=" + session).catch(() => ({}));
    if (answer) { await pc.setRemoteDescription(answer); return; }
    await sleep(500);
  }
  pc.close(); end();
}
function stopLive(session) { const pc = lives[session]; if (pc) { pc.close(); pc._mic?.getTracks().forEach(t => t.stop()); delete lives[session]; } }

/* ================= remote control (another phone) ================= */
// Checked every second or so only while someone has the remote page open; otherwise a glance every few seconds
// (it used to ask, and send a full report, 50 times a minute around the clock).
let remoteWatched = false, remoteReportAt = 0;
async function remoteTick() {
  if (!status.remote) return;
  let cmds = [];
  try { const r = await api("/api/remote/poll"); cmds = r.commands || []; remoteWatched = r.watching !== false; } catch { return; }
  for (const c of cmds) {
    try {
      transcriptLine("act", `remote: ${c.cmd} ${c.arg ?? ""}`);
      if (c.cmd === "say") await speak(String(c.arg || ""));
      else if (c.cmd === "ask") ask(String(c.arg || ""));
      else if (c.cmd === "trick") Tricks.runTrick(c.arg);
      else if (c.cmd === "sfx") Abilities.sfx(c.arg);
      else if (c.cmd === "song") playSong({ song: c.arg });
      else if (c.cmd === "effect") Face.effect(c.arg, 8);
      else if (c.cmd === "gesture") Face.gesture(c.arg);
      else if (c.cmd === "mood") setMood(c.arg);
      else if (c.cmd === "vibrate") Abilities.vibrate(c.arg);
      else if (c.cmd === "hands") window.Hands?.gesture(c.arg);
      else if (c.cmd === "move") transcriptLine("act", String(await window.Stick?.move?.(c.arg) || "").slice(0, 120));
      else if (c.cmd === "voice") { settings.voiceStyle = c.arg; saveSettings(); }
      else if (c.cmd === "photo") { const data = await snapshot(); await fetch("/api/remote/photo", { method: "PUT", body: await (await fetch("data:image/jpeg;base64," + data)).blob() }); }
      else if (c.cmd === "save_photo") transcriptLine("act", await takePhoto("remote"));
      else if (c.cmd === "stop") stopAll("remote");
      else if (c.cmd === "rtc_start") startLive(c.arg?.session, { audio: c.arg?.audio !== false }).catch(e => logEvent("error", { where: "live video", detail: e.message }));
      else if (c.cmd === "rtc_stop") stopLive(c.arg?.session);
      else if (c.cmd === "camera") transcriptLine("act", "Switched to " + await switchCamera(c.arg));
    } catch (e) { logEvent("error", { where: "remote", detail: e.message }); }
  }
  if (!remoteWatched && !cmds.length && Date.now() - remoteReportAt < 60000) return;
  remoteReportAt = Date.now();
  api("/api/remote/report", { method: "POST", body: JSON.stringify({
    mood, said: $("#said").textContent.slice(0, 300), battery: battery ? Math.round(battery.level * 100) : null, charging: battery?.charging,
    brain: $("#chipBrain").textContent, body: $("#chipBody").textContent, busy,
    cameras: await listCameras(), cameraId: settings.cameraId || camStream?.getVideoTracks()[0]?.getSettings?.().deviceId || "", watching: Object.keys(lives).length,
    lists: { tricks: Tricks.list(), sfx: Abilities.sfxList, songs: Abilities.songList, effects: Face.effects, gestures: Face.gestures, moods: MOOD_NAMES, voices: Object.keys(VOICE_STYLES),
      vibes: Abilities.vibeList, hands: window.Hands?.list || [], moves: window.Stick?.moveList?.() || [] }
  }) }).catch(() => {});
}
(async function remoteLoop() { try { await remoteTick(); } catch {} setTimeout(remoteLoop, remoteWatched ? 1200 : 6000); })();

async function renderRemoteInfo() {
  try {
    const r = await api("/api/remote/info");
    $("#setRemote").checked = r.enabled;
    $("#remoteInfo").textContent = r.enabled
      ? `On. On the other phone (same Wi-Fi or hotspot), open:\n${r.urls.join("\n") || "(no Wi-Fi address yet)"}\nPIN: ${r.pin}`
      : "Off. Other devices can't control her.";
  } catch {}
}
$("#setRemote").onchange = async () => {
  const cfg = JSON.parse(await readFile("config.json").catch(() => "{}"));
  cfg.remote = $("#setRemote").checked;
  if (cfg.remote && !cfg.remotePin) cfg.remotePin = String(Math.floor(1000 + Math.random() * 9000));
  await writeFile("config.json", JSON.stringify(cfg, null, 2));
  await refreshStatus(); renderRemoteInfo();
};

/* ================= boot ================= */
// First open of a new Nessari Solo: what are you, what is she, and a brain for her if she has none.
function welcome() {
  let due = false; try { due = !!localStorage.getItem("nessari-welcome"); } catch {}
  if (!due || !status.solo) return;
  const mk = (tag, text, style) => Object.assign(document.createElement(tag), { textContent: text || "" }, style ? { style } : {});
  const over = mk("div", "", "position:fixed;inset:0;z-index:1000;background:#0c0712;color:#eee;overflow:auto;padding:28px 18px;display:flex;flex-direction:column;gap:14px;align-items:stretch;max-width:480px;margin:0 auto");
  over.id = "welcome";
  const pick = (title, choices, chosen) => {
    const row = mk("div", "", "display:flex;flex-wrap:wrap;gap:8px"); let value = chosen;
    for (const [v, label] of choices) {
      const b = mk("button", label); b.type = "button";
      const mark = () => { for (const x of row.children) x.style.outline = x === b ? "2px solid #2dd4bf" : "none"; };
      b.onclick = () => { value = v; mark(); };
      row.append(b); if (v === chosen) queueMicrotask(mark);
    }
    over.append(mk("h3", title, "margin:8px 0 0"), row);
    return () => value;
  };
  const you = pick("What are you?", [["man", "A man"], ["woman", "A woman"], ["them", "Just me"]], "them");
  const she = pick("What am I?", [["Nessari", "Nessari, a woman"], ["Grumpy old robot", "Gus, a grumpy old man"], ["Hyper puppy-bot", "Sparky, a puppy"], ["Plain robot", "A plain robot"]], "Nessari");
  const brain = mk("div"); over.append(brain); window.SoloBrain?.offer(brain);
  const go = mk("button", "Start", "margin-top:8px"); go.type = "button";
  go.onclick = async () => {
    go.disabled = true;
    settings.you = you(); saveSettings();
    if (she() !== "Nessari") personality = structuredClone(PRESETS[she()]);
    await savePersonality().catch(() => {});
    try { localStorage.removeItem("nessari-welcome"); } catch {}
    over.remove();
  };
  over.append(go); document.body.append(over);
}

(async function boot() {
  drawFace();
  await loadRobotFiles();
  await loadConversation();
  await refreshStatus();
  welcome();
  await Tricks.loadCustom(); await Tricks.loadStats(); await Mind.loadWorld();
  Tricks.checkChangelog();
  setTimeout(() => Tricks.earsStart(), 3000);
  logEvent("boot", { detail: "face page opened" });
  if (settings.listen === "always") startListening();
  $("#said").textContent = "";
})();
