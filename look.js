// The phone as her (v2.18): the things her server does for it.
//   - hello: the first time he picks the phone up in the morning, a few words from her: the day and the weather.
//   - tones: her own ringtone and notification sound, made here (no files to download), put in the phone's
//     Ringtones and Notifications folders and, only after his tick on her pop-up, set as the phone's sounds.
//   - lock: her look on Samsung's lock screen, after his tick: message previews hidden there (the lock screen then
//     says only which app). Her wallpaper is set by her app itself; the lock screen's shortcuts are his to change in
//     Settings (Samsung keeps them where nothing outside can reach), so the pop-up says where.
//   - recents: the apps he had open lately, newest first, for her switcher.
//   - fix: what voice typing heard, with her name and the words her hearing gets wrong put right (hearfix.js).
import fs from "node:fs";
import path from "node:path";
import "./public/namehear.js";
const NameHear = globalThis.NameHear;

let d = null;     // { shell, busy, dataDir, settings, weather, name, scan, log }
export function setup(deps) { d = deps; }

// ---------------- hello ----------------
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const dayKey = t => { const x = new Date(t); return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`; };
/** Is this pickup the morning's first? (between 5 and noon, and not said yet today) */
export const due = (now, lastDay) => { const h = new Date(now).getHours(); return h >= 5 && h < 12 && dayKey(now) !== lastDay; };
/** Her few words. w: /api/weather's answer, or null. */
export function helloLine(now, w, who = "") {
  const t = new Date(now);
  let s = `Good morning${who ? ", " + who : ""}. It's ${DAYS[t.getDay()]}, ${MONTHS[t.getMonth()]} ${t.getDate()}.`;
  if (w?.now) {
    const today = w.days?.[0];
    s += ` ${w.place ? w.place + ": " : ""}${w.now.temp}${w.unit || "°"} and ${String(w.now.sky || "").toLowerCase()}`;
    if (today && Number.isFinite(today.hi)) s += `, up to ${today.hi} today`;
    if (today?.rain >= 40) s += `, with a ${today.rain}% chance of rain`;
    s += ".";
  }
  return s;
}
export async function pickup(now = Date.now()) {
  const f = path.join(d.dataDir, ".hello.json");
  let last = ""; try { last = JSON.parse(fs.readFileSync(f, "utf8")).day || ""; } catch {}
  if (d.settings().hello === false || !due(now, last)) return { line: "" };
  fs.writeFileSync(f, JSON.stringify({ day: dayKey(now), at: now }));
  const w = await d.weather().catch(() => null);
  const line = helloLine(now, w);
  d.log?.({ kind: "auto", where: "hello", detail: line });
  d.said?.("hello", line);
  return { line };
}

// ---------------- tones ----------------
/** A WAV (16-bit mono) of soft bell notes: [frequency Hz, start s, length s]. */
export function chime(notes, rate = 22050) {
  const len = Math.ceil(Math.max(...notes.map(n => n[1] + n[2])) * rate) + rate / 10, pcm = new Float32Array(len);
  for (const [f, at, dur] of notes) {
    const s0 = Math.floor(at * rate), n = Math.floor(dur * rate);
    for (let i = 0; i < n && s0 + i < len; i++) {
      const t = i / rate, env = Math.min(1, t / 0.01) * Math.exp(-3.2 * t / dur);
      pcm[s0 + i] += env * (0.6 * Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t) + 0.1 * Math.sin(6 * Math.PI * f * t));
    }
  }
  const peak = Math.max(1e-6, ...pcm.map(Math.abs)), buf = Buffer.alloc(44 + len * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + len * 2, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(len * 2, 40);
  for (let i = 0; i < len; i++) buf.writeInt16LE(Math.round(pcm[i] / peak * 0.8 * 32767), 44 + i * 2);
  return buf;
}
const E5 = 659.3, G5 = 784, A5 = 880, C6 = 1046.5, D6 = 1174.7, E6 = 1318.5;
export const NOTE = () => chime([[E6, 0, 0.5], [C6, 0.14, 0.7]]);                                        // her "hm-hm": two falling notes
export const RING = () => chime([E5, G5, C6, A5, D6, C6, G5, E6].map((f, i) => [f, i * 0.28, 1.1]).concat([[C6, 2.5, 1.6], [E6, 2.5, 1.6]]));   // a short tune, then a rest (Android repeats it)
// (the real path, as the phone's media list writes it: "/sdcard/…" never matched there, so the tones were never set)
const STORE = "/storage/emulated/0";
const TONES = [{ kind: "ringtone", dir: STORE + "/Ringtones", file: "Nessari.wav", make: RING, keys: ["ringtone", "ringtone_2"] },
               { kind: "notification", dir: STORE + "/Notifications", file: "Nessari.wav", make: NOTE, keys: ["notification_sound"] }];
const q = s => "'" + String(s).replace(/'/g, "'\\''") + "'";

/** Asks the phone to add a file to its media list (three ways: Termux:API's scan, the media list's own scan call, the old broadcast). */
async function listIt(file) {
  try { await d.scan?.([file]); } catch {}
  await d.shell(`content call --uri content://media/external/file --method scan_file --arg ${q(file)} >/dev/null 2>&1`);
  await d.shell(`am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d ${q("file://" + file)} >/dev/null 2>&1`);
}
/** The file's address in the phone's media list ("" until it's listed). The newest row, if it's listed twice. */
export function idFrom(out) { const ids = [...String(out || "").matchAll(/_id=(\d+)/g)].map(m => +m[1]); return ids.length ? Math.max(...ids) : 0; }
const tailOf = file => file.split("/").slice(-2).join("/");    // ("Ringtones/Nessari.wav", whichever way the phone writes the start)
async function idsOf(file) {
  const r = (await d.shell(`content query --uri content://media/external/audio/media --projection _id --where "_data LIKE '%/${tailOf(file)}'"`)).out || "";
  return [...String(r).matchAll(/_id=(\d+)/g)].map(m => +m[1]);
}
async function uriOf(file) { const id = Math.max(0, ...(await idsOf(file))); return id ? "content://media/external/audio/media/" + id : ""; }
// (v2.25) What she put in the phone's settings for each tone, so her card knows it's done even when the media list
// has since listed the file again under a newer number, or Samsung wrote the address its own way.
const setFile = () => path.join(d.dataDir, "tones", "set.json");
const readSet = () => { try { return JSON.parse(fs.readFileSync(setFile(), "utf8")) || {}; } catch { return {}; } };
const base = v => String(v || "").split("?")[0].replace("/external_primary/", "/external/");
/** Is the phone's sound setting v her tone? Her own value, any listing of her file, or a row whose path is her file. */
export async function isHers(v, t, saved = readSet()) {
  v = String(v || "").trim(); if (!v || v === "null" || /\/internal\//.test(v)) return false;
  if (saved[t.kind] && base(v) === base(saved[t.kind])) return true;
  const file = `${t.dir}/${t.file}`, id = +(base(v).match(/\/audio\/media\/(\d+)$/) || [])[1] || 0;
  if (!id) return base(v).endsWith(tailOf(file));
  if ((await idsOf(file)).includes(id)) return true;
  const row = (await d.shell(`content query --uri content://media/external/audio/media --projection _data --where "_id=${id}"`)).out || "";
  return row.includes(tailOf(file));
}
/** Which of her phone steps are already done (for her drawer's card): her voice as the phone's voice, her tones, her lock screen. */
export async function state() {
  const get = async k => ((await d.shell(`settings get ${k}`)).out || "").trim();
  const [tts, ring, note, priv] = await Promise.all(["secure tts_default_synth", "system ringtone", "system notification_sound", "secure lock_screen_allow_private_notifications"].map(get));
  const saved = readSet();                                 // (Samsung adds ?title=… to what it sets, and may say external_primary)
  const [ringtone, notification] = await Promise.all([isHers(ring, TONES[0], saved), isHers(note, TONES[1], saved)]);
  return { tts: tts === "com.darkly.nessari", ringtone, notification, lock: priv === "0" };
}
/** Is her voice engine on the phone at all (her app 2.7)? Android lists every text-to-speech engine it can use. */
export async function engines() {
  const out = (await d.shell("cmd package query-services -a android.intent.action.TTS_SERVICE", 15000)).out || "";
  return [...new Set([...out.matchAll(/packageName=([\w.]+)/g)].map(m => m[1]))];
}
/** Her voice as the phone's text-to-speech voice, after his tick (for phones whose Settings list doesn't offer her). */
export async function askVoice() {
  const list = await engines();
  if (list.length && !list.includes("com.darkly.nessari")) return "My app on the phone has no voice engine yet. Put in my newest app with robot-app first.";
  if (!(await okFromHim("Make my voice the phone's text-to-speech voice (other apps then speak in it)? Tick to go ahead."))) return "I left the phone's voice as it is.";
  await d.shell("settings put secure tts_default_synth com.darkly.nessari");
  const now = ((await d.shell("settings get secure tts_default_synth")).out || "").trim();
  return now === "com.darkly.nessari" ? "Done: the phone speaks in my voice now. Switch back any time in Settings > Text-to-speech." : "The phone didn't take it. In Settings > Text-to-speech, pick Nessari under Preferred engine.";
}
/** Puts her tones on the phone; with set (his tick), makes them the phone's sounds. */
export async function tones({ set = false } = {}) {
  const done = [];
  for (const t of TONES) {
    const local = path.join(d.dataDir, "tones", `${t.kind}.wav`);
    fs.mkdirSync(path.dirname(local), { recursive: true }); fs.writeFileSync(local, t.make());
    const dest = `${t.dir}/${t.file}`;
    // (her server may be inside her app, where /sdcard isn't hers to write: so through the phone controls, as base64)
    const b64 = fs.readFileSync(local).toString("base64");
    await d.shell(`mkdir -p ${q(t.dir)} && rm -f ${q(dest)}.b64`);
    for (let i = 0; i < b64.length; i += 60000) await d.shell(`printf %s ${q(b64.slice(i, i + 60000))} >> ${q(dest + ".b64")}`, 20000);
    await d.shell(`base64 -d ${q(dest + ".b64")} > ${q(dest)} && rm -f ${q(dest + ".b64")}`);
    await listIt(dest);
    if (!set) { done.push(`${t.kind} saved`); continue; }
    let uri = "";
    for (let k = 0; k < 12 && !uri; k++) {                    // (the phone's media list takes a moment to take it in)
      uri = await uriOf(dest);
      if (!uri) { if (k === 4) await listIt(dest); await new Promise(z => setTimeout(z, 1500)); }
    }
    if (!uri) { done.push(`my ${t.kind === "ringtone" ? "ringtone" : "notification sound"} is in ${t.dir.split("/").pop()}, but the phone didn't list it in time to set it`); continue; }
    for (const k of t.keys) await d.shell(`settings put system ${k} ${q(uri)}`);
    try { const sv = readSet(); sv[t.kind] = uri; fs.mkdirSync(path.dirname(setFile()), { recursive: true }); fs.writeFileSync(setFile(), JSON.stringify(sv)); } catch {}
    done.push(`my ${t.kind === "ringtone" ? "ringtone" : "notification sound"} is set`);
  }
  return done;
}

// ---------------- asked of him first ----------------
/** Her pop-up with a box to tick; resolves true only when he ticks it (within 5 minutes). */
async function okFromHim(words) {
  const id = d.busy.needs(words, "Nessari");
  return (await d.busy.until(id, 5 * 60000)) === "done";
}
export async function askTones() {
  if (!(await okFromHim("Make my sounds the phone's ringtone and notification sound? Tick to go ahead."))) { await tones({ set: false }).catch(() => {}); return "I left your sounds as they are. Mine are in Ringtones and Notifications if you want to pick them yourself."; }
  const r = await tones({ set: true });
  return r.every(x => / set$/.test(x)) ? "Done: my ringtone and my notification sound are the phone's now." : r.join("; ") + ". Ask me again in a minute, or pick it yourself in Settings > Sounds.";
}
export async function askLock() {
  if (!(await okFromHim("Hide message previews on the lock screen (it'll say only which app)? Tick to go ahead."))) return "I left the lock screen as it is.";
  await d.shell("settings put secure lock_screen_allow_private_notifications 0");
  await d.shell("settings put secure lock_screen_show_notifications 1");
  d.busy.needs("For a clean lock screen, take the shortcuts off: Settings > Lock screen > Shortcuts (Samsung keeps those to you).", "Nessari");
  return "Done: the lock screen shows which app, not what it says. Shortcuts are yours to take off in Settings; my pop-up says where.";
}

// ---------------- recents ----------------
/** "dumpsys activity recents" -> packages, newest first, one each. */
export function recentsFrom(out, skip = []) {
  const seen = new Set(), list = [];
  for (const m of String(out || "").matchAll(/(?:realActivity|affinity|baseIntent=Intent \{[^}]*cmp)=\{?([\w.]+)\//g)) {
    const p = m[1]; if (seen.has(p) || skip.includes(p)) continue; seen.add(p); list.push(p);
  }
  return list;
}
export async function recents() {
  const r = await d.shell("dumpsys activity recents", 15000);
  return recentsFrom(r.out, ["com.darkly.nessari", "com.android.systemui", "com.sec.android.app.launcher", "com.android.settings.intelligence"]).slice(0, 12);
}

// ---------------- voice typing ----------------
let fixes = null;
function loadFixes() {
  if (fixes) return fixes;
  fixes = [];
  try {
    const src = fs.readFileSync(new URL("./public/hearfix.js", import.meta.url), "utf8");
    const block = src.slice(src.indexOf("const FIXES"), src.indexOf("];", src.indexOf("const FIXES")));
    for (const m of block.matchAll(/\["([^"]+)",\s*"([^"]+)"\]/g)) fixes.push([m[1], m[2]]);
  } catch {}
  return fixes;
}
/** What voice typing heard, put right: her name however it came out, and the known mishearings. */
export function fix(text, who = {}) {
  let s = String(text || "");
  for (const [from, to] of loadFixes()) s = s.replace(new RegExp(`\\b${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), w => w[0] === w[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to);
  try {
    const f = NameHear.find(s, who);
    if (f && f.at === 0) {               // (her name at the start, however it was heard: written as her name)
      const w = s.trim().split(/\s+/), tail = (w[f.len - 1].match(/[,.!?:;]+$/) || [""])[0];
      s = [(who.name || "Nessari") + tail, ...w.slice(f.len)].join(" ");
    }
  } catch {}
  return s;
}

export async function handle(p, req, res, { send, readBody }) {
  try {
    if (p === "/api/hello/pickup" && req.method === "POST") return send(res, 200, await pickup());
    if (p === "/api/look/tones" && req.method === "POST") return send(res, 200, { said: await askTones() });
    if (p === "/api/look/voice" && req.method === "POST") return send(res, 200, { said: await askVoice() });
    if (p === "/api/look/state") return send(res, 200, await state());
    if (p === "/api/look/lock" && req.method === "POST") return send(res, 200, { said: await askLock() });
    if (p === "/api/phone/recents") return send(res, 200, { apps: await recents() });
    if (p === "/api/hearfix" && req.method === "POST") { const b = await readBody(req, 8192); return send(res, 200, { text: fix(b.text, d.name()) }); }
  } catch (e) { return send(res, 200, { said: "I couldn't reach my phone controls: " + e.message, error: e.message }); }
  return false;
}
