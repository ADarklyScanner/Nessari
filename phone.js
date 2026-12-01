// Phone driving: Nessari operates the phone she lives on (open apps, read the screen, tap, swipe, type)
// through Android's own Wireless debugging (ADB), paired once with `robot-dedicate`. No root needed.
//
// It runs here on the server, not in the browser, so it keeps working while her face is in the background.
// Each step: read the screen (UI element list + screenshot) → ask the online brain for ONE action → do it → repeat.
//
// Guardrails: only when he asks (never on her own), a hard step/time limit, STOP cancels, and anything that
// spends money, sends messages, deletes things or changes accounts must be in his request or she stops and asks.
import { execFile } from "./inapp.js";            // (inside her app, Termux runs these for her: inapp.js)
import fs from "node:fs";
import path from "node:path";
import { connectAdb } from "./adb-find.js";
import * as busy from "./busy.js";

let deps = null;                 // { apiKeys, geminiKeys, geminiModels, timedFetch, log, config, GEMINI_BASE, CLAUDE_URL }
export function init(d) { deps = d; }

// ---------------- adb ----------------
const sh = (cmd, args, ms = 15000, binary = false) => new Promise(res => {
  execFile(cmd, args, { timeout: ms, maxBuffer: 32 * 1024 * 1024, encoding: binary ? "buffer" : "utf8" },
    (err, out, errOut) => res({ ok: !err, out: out || (binary ? Buffer.alloc(0) : ""), err: String(errOut || err?.message || "") }));
});
let serial = null;
// Getting control of her own phone (see adb-find.js, which does the work for the scripts as well): a connection
// that's already up, then her fixed local port, then Wireless debugging (switched on by herself if robot-dedicate
// allowed it; its port found by Android's announcement or by looking for it), then onto the fixed port from there.
export async function ensureAdb() {
  const r = await connectAdb({ waitMs: serial ? 12000 : 0, log: (m, fine) => { if (!fine) deps?.log?.({ kind: "auto", where: "phone", detail: "phone controls: " + m }); } });
  if (r.serial) { serial = r.serial; return serial; }
  serial = null;
  throw new Error(whyNoAdb(r));
}
/** What to tell him when her phone controls can't be reached, from what connectAdb found. */
export function whyNoAdb(r) {
  if (r.termux === false) return "My phone controls run through Termux, and Termux is closed right now. My app starts it again by itself within a few minutes; opening Termux brings them back at once. Nothing needs pairing.";
  if (r.seen && /authenticat|unauthori[sz]ed|not paired|pairing/i.test(r.refused || ""))
    return "Wireless debugging is on, but it doesn't know me any more (it was unpaired). Run robot-dedicate once to pair again.";
  if (r.seen) return "Wireless debugging is on and still paired, but it turned me away just now" + (r.refused ? ` ("${r.refused.replace(/\s+/g, " ").slice(0, 100)}")` : "") + ". I keep trying by myself every few minutes; switching Wireless debugging off and on again usually settles it.";
  return "I can't reach my own phone controls. I need Wi-Fi or the hotspot for a moment after a restart to get them back; if that's on, run robot-dedicate once.";
}
// Are her phone controls up right now? For the chip on her face and "are your phone controls on": a connection
// already held is checked with one quick command; without one, she tries to get them back at most every 5 minutes.
let controlsSeen = { at: 0, up: false, how: "", why: "" }, controlsTry = 0;
export async function controls(fresh = false) {
  if (!fresh && Date.now() - controlsSeen.at < 60000) return controlsSeen;
  let up = false, how = "", why = "";
  if (serial && (await sh("adb", ["-s", serial, "shell", "echo", "ok"], 5000)).out.trim() === "ok") { up = true; how = serial; }
  else if (fresh || Date.now() - controlsTry > 5 * 60000) {
    controlsTry = Date.now();
    try { how = await ensureAdb(); up = true; } catch (e) { why = e.message; }
  } else why = controlsSeen.why || "I can't reach my own phone controls right now.";
  controlsSeen = { at: Date.now(), up, how: up ? (how === "127.0.0.1:5555" ? "her fixed port" : "Wireless debugging") : "", why: up ? "" : why };
  return controlsSeen;
}
const adb = (args, ms, binary) => sh("adb", ["-s", serial, ...args], ms, binary);
const shell = (cmd, ms = 15000) => adb(["shell", cmd], ms);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const q = s => "'" + String(s).replace(/'/g, "'\\''") + "'";

let screen = { w: 1080, h: 2340 };
// The screen as taps see it. "wm size" always says portrait (1080x2340), but turned sideways the phone's taps,
// swipes and on-screen elements go by 2340x1080: taps past x=1080 were refused as off-screen and swipes went
// the wrong way. So the turn is read too (90 or 270 degrees swaps them), and an override size wins.
export function screenFrom(out) {
  const t = String(out || "");
  const sizes = [...t.matchAll(/(\d{3,5})x(\d{3,5})/g)], m = (t.match(/Override size:\s*(\d+)x(\d+)/) || sizes[sizes.length - 1]);
  if (!m) return null;
  let w = +m[1], h = +m[2];
  const r = t.match(/mCurrentRotation=(?:ROTATION_)?(\d+)/) || t.match(/SurfaceOrientation:\s*(\d)/) || t.match(/\brotation="(\d)"/);
  const turn = r ? +r[1] : 0;                                     // (0-3, or 0/90/180/270)
  if (turn === 1 || turn === 3 || turn === 90 || turn === 270) [w, h] = [Math.max(w, h), Math.min(w, h)];
  else if (r) [w, h] = [Math.min(w, h), Math.max(w, h)];
  return { w, h };
}
async function screenSize() {
  const r = await shell("wm size; dumpsys window displays | grep -m1 -oE 'mCurrentRotation=[A-Z_0-9]+'; dumpsys input | grep -m1 -oE 'SurfaceOrientation: [0-9]'");
  const s = screenFrom(r.out); if (s) screen = s;
}

// A box you type into. Search boxes are often AutoCompleteTextView (Samsung's My Files, Settings search), which
// isn't an EditText by name, so Claude was told it wasn't a text field.
export const isField = cls => /EditText|AutoCompleteTextView|SearchAutoComplete|TextInput/.test(String(cls || ""));
// Read what's on screen: every visible element with text/description, as a numbered list.
async function readScreen() {
  await shell("uiautomator dump /sdcard/.nessari-ui.xml >/dev/null 2>&1", 20000);
  const x = (await shell("cat /sdcard/.nessari-ui.xml", 10000)).out;
  const pkg = (x.match(/package="([^"]+)"/) || [])[1] || "?";
  const turned = x.match(/<hierarchy[^>]*\brotation="(\d)"/);           // (the look itself says which way up it was)
  if (turned) screen = screenFrom(`${screen.w}x${screen.h} rotation="${turned[1]}"`) || screen;
  const els = [];
  for (const m of x.matchAll(/<node ([^>]+?)\/?>/g)) {
    const a = {}; for (const kv of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) a[kv[1]] = kv[2];
    const b = (a.bounds || "").match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/); if (!b) continue;
    const [x1, y1, x2, y2] = b.slice(1).map(Number); if (x2 - x1 < 4 || y2 - y1 < 4) continue;
    const label = (a.text || a["content-desc"] || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#10;/g, " ").trim();
    const id = (a["resource-id"] || "").split("/").pop();
    const clickable = a.clickable === "true" || a["long-clickable"] === "true";
    const editable = isField(a.class);
    if (!label && !clickable && !editable) continue;
    els.push({ label: label.slice(0, 80), id, clickable, editable, checked: a.checked === "true" ? true : undefined,
      cx: Math.round((x1 + x2) / 2), cy: Math.round((y1 + y2) / 2), box: [x1, y1, x2, y2] });
  }
  return { pkg, els: els.slice(0, 90) };
}
async function screenshotB64() {
  const r = await adb(["exec-out", "screencap", "-p"], 20000, true);
  return r.ok && r.out.length > 1000 ? r.out.toString("base64") : null;
}

/** One shell command on the phone through her phone controls (macro.js files the camera's shots with it). */
export async function adbShell(cmd, ms = 15000) { await ensureAdb(); return await shell(cmd, ms); }

// ---------------- apps ----------------
const KNOWN = { youtube: "com.google.android.youtube", chrome: "com.android.chrome", camera: "com.sec.android.app.camera", "expert raw": "com.samsung.android.app.galaxyraw", "raw camera": "com.samsung.android.app.galaxyraw",
  settings: "com.android.settings", gallery: "com.sec.android.gallery3d", photos: "com.google.android.apps.photos",
  maps: "com.google.android.apps.maps", "play store": "com.android.vending", spotify: "com.spotify.music", clock: "com.sec.android.app.clockpackage",
  calculator: "com.sec.android.app.popupcalculator", messages: "com.samsung.android.messaging", phone: "com.samsung.android.dialer",
  contacts: "com.samsung.android.app.contacts", termux: "com.termux", files: "com.sec.android.app.myfiles", "my files": "com.sec.android.app.myfiles",
  gmail: "com.google.android.gm", calendar: "com.samsung.android.calendar", notes: "com.samsung.android.app.notes", "f-droid": "org.fdroid.fdroid",
  "samsung internet": "com.sec.android.app.sbrowser", google: "com.google.android.googlequicksearchbox", "galaxy store": "com.sec.android.app.samsungapps",
  bixby: "com.samsung.android.bixby.agent", weather: "com.sec.android.daemonapp", "voice recorder": "com.sec.android.app.voicenote",
  "samsung members": "com.samsung.android.voc", smartthings: "com.samsung.android.oneconnect", "youtube music": "com.google.android.apps.youtube.music",
  nessari: "com.darkly.nessari" };
async function findPackage(name) {
  const n = String(name).toLowerCase().trim();
  if (KNOWN[n]) return KNOWN[n];
  if (/^[a-z0-9_]+(\.[a-z0-9_]+)+$/i.test(n)) return n;
  const list = (await shell("pm list packages")).out.split("\n").map(l => l.replace("package:", "").trim()).filter(Boolean);
  const word = n.replace(/[^a-z0-9]/g, "");
  return list.find(p => p.split(".").pop() === word) || list.find(p => p.includes(word)) || null;
}
async function openApp(name) {
  const pkg = await findPackage(name);
  if (!pkg) return `FAILED: couldn't find an app called "${name}".`;
  const r = await shell(`monkey -p ${pkg} -c android.intent.category.LAUNCHER 1`);
  if (/Events injected: 1/.test(r.out + " " + r.err)) return `Opened ${name} (${pkg}).`;
  // Why not: an app that isn't there, or was switched off when the phone was slimmed down, is said plainly
  // (Clock and Calculator on the S22 were), instead of "couldn't open". Otherwise its launcher screen is started directly.
  if (!/package:/.test((await shell(`pm path ${pkg}`, 8000)).out)) return `FAILED: ${name} (${pkg}) isn't installed on this phone.`;
  if ((await shell(`pm list packages -d ${pkg}`, 8000)).out.split("\n").some(l => l.trim() === "package:" + pkg))
    return `FAILED: ${name} (${pkg}) is switched off on this phone (disabled). Turning it back on is his call.`;
  const comp = (await shell(`cmd package resolve-activity --brief -c android.intent.category.LAUNCHER ${pkg}`, 8000)).out.trim().split("\n").pop().trim();
  if (/^[\w.]+\/[\w.$]+$/.test(comp)) {
    const s = await shell(`am start -n ${comp}`, 10000);
    if (!/\b(?:Error|Exception)\b|does not exist/i.test(s.out + " " + s.err)) return `Opened ${name} (${pkg}).`;
    return `FAILED: couldn't open ${pkg}: ${(s.err || s.out).trim().split("\n").pop().slice(0, 160)}`;
  }
  return `FAILED: couldn't open ${pkg}: it has no screen to open from the home screen.`;
}
// Her own app, when she has one (robot-app). Asked of Android, and remembered for a minute.
const APP = "com.darkly.nessari";
let appSeen = { at: 0, yes: false };
async function hasApp() {
  if (Date.now() - appSeen.at > 60000) appSeen = { at: Date.now(), yes: /package:/.test((await shell(`pm path ${APP}`, 8000)).out) };
  return appSeen.yes;
}
// Back to her face when she's finished with the phone: in her own app. This used to open her address with
// whatever Android picks for web addresses, which is Chrome: so after any phone task she came back in a Chrome tab
// with her app left behind it. Chrome is only where she lives on a phone that doesn't have her app.
export async function backToFace() { try { await ensureAdb(); await showFace(); } catch {} }
async function showFace() {
  const bad = r => /\b(?:Error|Exception)\b|does not exist/i.test(r.out + " " + r.err);
  if (await hasApp() && !bad(await shell(`am start -n ${APP}/.MainActivity`, 10000))) return;
  // No app: Chrome, in the tab she already has there (the same "who's asking" each time makes Chrome reuse it).
  const view = `-a android.intent.action.VIEW -d http://127.0.0.1:${deps.config().port || 3000} --es com.android.browser.application_id com.termux`;
  if (bad(await shell(`am start -n com.android.chrome/com.google.android.apps.chrome.Main ${view}`, 10000))) await shell(`am start ${view}`, 10000);
}

// ---------------- done at once: no screen reading, no tapping, no brain ----------------
// Closing what's in the background, switching the bloat back off and flipping a setting are one command each to
// Android. She used to open Recents or Settings and work through them a tap at a time, each tap a question to a
// brain: minutes of crawling for something that takes a second. These are the things she just does.
const HERE = path.dirname(new URL(import.meta.url).pathname);
// Never closed, because she stops working without them: her own app, Termux (her brain, and Termux:API and
// Termux:Boot), what draws her page, what she speaks and hears with, the keyboard, the home screen, Android's own
// screen and plumbing (Bluetooth, Wi-Fi, the shell these commands arrive through), and the phone part of the phone.
// Everything else on the phone can go: it's her phone.
const KEEP = /^(?:android$|com\.termux|com\.darkly\.nessari|com\.google\.android\.(?:gms|gsf|tts|as|webview|trichromelibrary|inputmethod|ext\.|networkstack|permissioncontroller|packageinstaller|providers)|com\.android\.(?:systemui|shell|phone|providers|server|bluetooth|nfc|networkstack|wifi|permissioncontroller|packageinstaller|settings\.intelligence|se$|keychain)|com\.sec\.android\.app\.launcher|com\.samsung\.android\.(?:honeyboard|incallui|providers|SMT)|com\.samsung\.SMT|com\.sec\.(?:imsservice|epdg|phone))/;
// Chrome and the Google app are hers only on a phone without her own app (there Chrome is her face, and its
// hearing goes through the Google app). With her app they're two more apps.
const keeps = (p, app) => KEEP.test(p) || (!app && /^com\.(?:android\.chrome|google\.android\.googlequicksearchbox)$/.test(p));
const freeMb = async () => { const m = (await shell("cat /proc/meminfo")).out.match(/MemAvailable:\s+(\d+)/); return m ? Math.round(+m[1] / 1024) : 0; };
const gb = mb => (mb / 1024).toFixed(1) + " GB";
const appName = p => {                                // "com.netflix.mediaclient" -> "Netflix"
  const k = Object.keys(KNOWN).find(n => KNOWN[n] === p), seg = p.split(".");
  const w = k || (seg.length > 1 && !/^(?:google|samsung|sec|android|microsoft|amazon)$/.test(seg[1]) ? seg[1] : seg[seg.length - 1]);
  return w.replace(/^./, c => c.toUpperCase());
};
// Every app but her: the ones that came with the phone as well as the ones added later, whatever is in front as
// well as what's in the background. Really stopped ("force stop": gone from memory, and Android doesn't start it
// again until it's opened), and off the Recents screen. Then her own app is brought to the front.
// What counts as an app: anything with an icon you could tap, anything installed later, anything in Recents.
// Android's parts with no icon (the things in KEEP, and services nobody opens) are not touched here; the ones
// that are only bloat are switched off for good by robot-dedicate.
export async function closeApps() {
  await ensureAdb();
  const app = await hasApp(), before = await freeMb();
  const names = async cmd => (await shell(cmd, 20000)).out.split("\n").map(l => l.trim());
  const added = new Set((await names("pm list packages -3")).map(l => l.replace("package:", "")).filter(Boolean));
  const icons = new Set((await names("cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER"))
    .map(l => l.match(/^([\w.]+)\/[\w.$]+$/)?.[1]).filter(Boolean));
  const isApp = p => (added.has(p) || icons.has(p)) && !keeps(p, app);
  const running = async () => new Set((await names("ps -A -o NAME")).map(l => l.split(":")[0]).filter(isApp));
  const was = await running();
  const rec = (await shell("dumpsys activity recents", 20000)).out;
  const tasks = [...rec.matchAll(/Recent #\d+: Task\{\S+ #(\d+)[^\n]*?\b[AI]=(?:\d+:)?([\w.]+)/g)].map(m => ({ id: m[1], pkg: m[2] })).filter(t => !keeps(t.pkg, app));
  for (const t of tasks) await shell(`am stack remove ${t.id}`, 6000);          // (off the Recents screen, where this Android allows it)
  const stop = [...new Set([...was, ...tasks.map(t => t.pkg).filter(p => added.has(p) || icons.has(p))])];
  for (const p of stop) await shell(`am force-stop ${p}`, 6000);
  await shell("am kill-all", 15000);                                             // (and whatever Android was only keeping around)
  await showFace();                                                              // she is what's on the screen when it's done
  await new Promise(r => setTimeout(r, 1200));
  const now = await running(), after = await freeMb();
  const closed = stop.filter(p => !now.has(p));
  deps.log({ kind: "phone", detail: `closed apps: ${closed.join(", ") || "none"}; free memory ${before} -> ${after} MB` });
  const list = closed.slice(0, 5).map(appName).join(", ") + (closed.length > 5 ? ` and ${closed.length - 5} more` : "");
  const left = now.size ? ` Back already, because Android restarts ${now.size === 1 ? "it" : "them"} by itself: ${[...now].slice(0, 3).map(appName).join(", ")}.` : "";
  return closed.length ? `Closed ${closed.length === 1 ? "one app" : closed.length + " apps"}: ${list}. Free memory went from ${gb(before)} to ${gb(after)}.${left}`
    : `Nothing else was open. Free memory is ${gb(after)}.${left}`;
}
// The apps robot-dedicate switches off, switched off again (an update turns some back on), and its settings put back.
// It is that same script, so there is one list. Undone the same way: robot-undedicate.
export async function trimPhone() {
  await ensureAdb();
  const script = [path.join(HERE, "robot-dedicate.sh"), path.join(HERE, "scripts", "robot-dedicate.sh")].find(f => fs.existsSync(f));
  if (!script) return "FAILED: robot-dedicate isn't installed here.";
  const r = await sh("bash", ["-c", 'bash "$0" </dev/null', script], 240000);
  serial = null;                                                      // (the script may have moved the connection to the fixed port)
  const off = [...r.out.matchAll(/^\s*off: (\S+)/gm)].map(m => m[1]), done = r.out.match(/Turned off (\d+) apps(?: \((\d+) were already off)?/);
  if (!done) return "FAILED: robot-dedicate didn't finish. " + (r.out.trim().split("\n").pop() || r.err).slice(0, 200);
  deps.log({ kind: "phone", detail: "trimmed the phone: " + (off.join(", ") || "nothing had come back on") });
  return (off.length ? `Switched ${off.length === 1 ? "one app" : off.length + " apps"} back off: ${off.slice(0, 6).map(appName).join(", ")}${off.length > 6 ? ` and ${off.length - 6} more` : ""}.`
    : `Nothing had come back on${done[2] ? `: all ${done[2]} are still off` : ""}.`) + " The rest is back the way robot-dedicate sets it.";
}
const SWITCHES = {
  "wifi": v => `svc wifi ${v ? "enable" : "disable"}`, "bluetooth": v => `svc bluetooth ${v ? "enable" : "disable"}`,
  "mobile data": v => `svc data ${v ? "enable" : "disable"}`, "airplane mode": v => `cmd connectivity airplane-mode ${v ? "enable" : "disable"}`,
  "location": v => `cmd location set-location-enabled ${v ? "true" : "false"}`, "dark mode": v => `cmd uimode night ${v ? "yes" : "no"}`,
  "do not disturb": v => `cmd notification set_dnd ${v ? "priority" : "off"}`, "battery saver": v => `cmd power set-mode ${v ? 1 : 0}`,
  "auto rotate": v => `settings put system accelerometer_rotation ${v ? 1 : 0}`
};
const SWITCH_NAMES = { "wi-fi": "wifi", "wi fi": "wifi", "data": "mobile data", "cellular data": "mobile data", "flight mode": "airplane mode", "airplane": "airplane mode",
  "gps": "location", "location services": "location", "night mode": "dark mode", "dark theme": "dark mode", "dnd": "do not disturb", "power saving": "battery saver",
  "power saving mode": "battery saver", "battery saver mode": "battery saver", "rotation": "auto rotate", "auto rotation": "auto rotate", "screen rotation": "auto rotate", "auto-rotate": "auto rotate" };
export const switchName = w => { const n = String(w || "").toLowerCase().replace(/^(?:the|my) /, "").trim(); return SWITCHES[n] ? n : SWITCH_NAMES[n] || null; };
// ---- a switch is only "on" or "off" when the phone says so ----
// He said "turn off battery saver", she answered "Battery saver is off", and it was still on: the command she uses
// for it is quietly ignored by Android while the phone is on the charger, which is where she lives, and she never
// looked afterwards. Now every switch is read back from the phone after it's set, and what she says is what it read.
const settingIs = (ns, key, on) => async () => { const v = (await shell(`settings get ${ns} ${key}`, 8000)).out.trim(); return /^\d+$/.test(v) ? on(+v) : null; };
const READ = {
  "wifi": settingIs("global", "wifi_on", v => v !== 0), "bluetooth": settingIs("global", "bluetooth_on", v => v !== 0),
  "mobile data": settingIs("global", "mobile_data", v => v !== 0), "airplane mode": settingIs("global", "airplane_mode_on", v => v !== 0),
  "location": settingIs("secure", "location_mode", v => v !== 0), "do not disturb": settingIs("global", "zen_mode", v => v !== 0),
  "battery saver": settingIs("global", "low_power", v => v !== 0), "auto rotate": settingIs("system", "accelerometer_rotation", v => v !== 0),
  "dark mode": async () => { const o = (await shell("cmd uimode night", 8000)).out; return /night mode:\s*yes/i.test(o) ? true : /night mode:\s*no/i.test(o) ? false : null; }
};
// How fast the phone lets its processor run right now, as the lowest percent of top speed over its groups of cores
// (null if it can't be read), Android's own heat warning level, and the battery's temperature. A power-saving mode
// shows up here whatever its switch claims: about 70% on every group, with no heat warning, on a phone that is cool.
// (Cool matters: a Samsung starts holding the processor back for heat before Android raises its warning. On his
// phone, power saving off by hand: 76/80/76% and later 83/85/80% with the warning at "none". Figures that move
// like that are heat; power saving holds one figure.)
export async function processorCap() {
  const o = (await shell('for p in /sys/devices/system/cpu/cpufreq/policy*; do echo "$(cat $p/scaling_max_freq) $(cat $p/cpuinfo_max_freq)"; done 2>/dev/null', 8000)).out;
  const pcts = [...o.matchAll(/^(\d+) (\d+)\s*$/gm)].filter(m => +m[2] > 0).map(m => Math.round(+m[1] * 100 / +m[2]));
  const heat = ((await shell("dumpsys thermalservice", 8000)).out.match(/Thermal Status:\s*(\d+)/i) || [])[1];
  const tenths = ((await shell("dumpsys battery", 8000)).out.match(/^\s*temperature:\s*(\d+)/m) || [])[1];
  return { lowest: pcts.length ? Math.min(...pcts) : null, all: pcts, heat: heat == null ? null : +heat, temp: tenths == null ? null : +tenths / 10 };
}
const cappedCool = c => c.lowest != null && c.all.every(p => p < 90) && (c.heat == null || c.heat === 0) && (c.temp == null || c.temp < 34);   // every group held back, and not by heat
// Power saving, off. Three ways, each checked before the next is tried: Android's command (ignored on the charger),
// the setting itself (which Android watches), and the switch on the phone's own power-saving screen.
async function powerSavingOff() {
  const still = async () => { await sleep(1500); const on = await READ["battery saver"](); const cap = await processorCap(); return { on, cap, bad: on === true || cappedCool(cap) }; };
  await shell("cmd power set-mode 0", 12000);
  await shell("settings put global low_power 0", 8000); await shell("settings put global low_power_sticky 0", 8000);
  let st = await still(), how = "the setting";
  if (st.bad) {                                              // the phone's own screen for it: the switch that is on, at the top
    await shell("am start -a android.settings.BATTERY_SAVER_SETTINGS", 12000); await sleep(1800);
    const scr = await readScreen();
    const rows = scr.els.filter(e => e.checked).sort((x, y) => x.cy - y.cy);
    const near = e => scr.els.some(o => Math.abs(o.cy - e.cy) < 90 && /power[- ]?saving|battery saver|^on$/i.test(o.label));
    const sw = rows.find(near);
    if (sw) { await shell(`input tap ${sw.cx} ${sw.cy}`); how = "its switch in Settings"; st = await still(); }
    await showFace().catch(() => {});
  }
  deps.log({ kind: "phone", detail: `battery saver off (by ${how}): the phone now says ${st.on === true ? "ON" : st.on === false ? "off" : "nothing readable"}; processor allowed ${st.cap.all.join("/") || "?"}% of top speed, heat warning ${st.cap.heat ?? "?"}, battery ${st.cap.temp ?? "?"}°C` });
  if (st.on === true) return "FAILED: I told the phone to turn power saving off, three ways, and it is still on. It has to be done by hand: Settings, Battery, Power saving.";
  if (cappedCool(st.cap)) return `FAILED: The battery saver reads off, but the phone is still holding its processor to ${st.cap.lowest} percent with no heat warning, so a power-saving setting of Samsung's is still on. By hand: Settings, Battery, Power saving, off. And search Settings for Performance profile: Standard.`;
  return st.cap.lowest != null && st.cap.lowest < 90 ? `Battery saver is off. The processor is still held to ${st.cap.lowest} percent, and that part is heat.` : `Battery saver is off${st.cap.lowest != null ? ", and the processor is back to full speed" : ""}.`;
}
// ---- what is using the processor, on the whole phone ----
// Asked by her page at telling moments (her eyes open for a while; her eyes resting for a while), so her log holds a
// before and an after for the camera's driver, which was the busiest thing on his phone. Percent of one core.
// Only when her phone controls are already connected: this is never worth reconnecting for.
const NAMES = [[/libllama-server\.so/, "her brain"], [/libwhisper-server\.so/, "her hearing"], [/llama-server/, "her brain (in Termux)"], [/whisper-server/, "her hearing (in Termux)"], [/camera\.provider/, "the camera's driver"], [/^cameraserver/, "Android's camera service"], [/^com\.darkly\.nessari$/, "her app"],
  [/^com\.google\.android\.webview/, "her page (drawing and eyes)"], [/audio\.service|^audioserver/, "sound"], [/^com\.termux$|^node$/, "Termux (her server)"], [/^system_server/, "Android itself"], [/surfaceflinger/, "the screen's compositor"]];
export async function busiest() {
  if (!serial || task?.state === "running") return null;
  // Every process, in both readings: top's first reading is each one's average since it started, and only the second
  // is "now". With the list cut to the busiest ten, a process that had gone quiet was missing from the second reading
  // and kept its average since it started: the camera's driver showed 45% "resting, camera off" after a day of
  // being busy with her eyes open, when it was doing nothing.
  const o = (await shell("top -b -q -n 2 -d 2 -m 5000 -o %CPU,ARGS -s 1", 20000)).out || "";
  const seen = new Map();
  for (const line of o.split("\n")) {
    const m = line.trim().match(/^(\d+(?:\.\d+)?)\s+(\S+)/); if (!m) continue;
    const raw = m[2].replace(/:.*/, ""), name = (NAMES.find(n => n[0].test(raw)) || [0, raw.slice(0, 40)])[1];
    seen.set(name, Math.round(+m[1]));                    // (the second reading of each replaces the first, which top fills with averages since boot)
  }
  const top = [...seen].filter(x => x[1] >= 5 && !/^top$/.test(x[0])).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const cap = await processorCap().catch(() => null);
  // Her app was at 94% of a core with her eyes resting and the camera off, and nobody could say what inside it.
  // So when it is busy, the same two readings again for its threads, named where the name says what it is.
  const app = (seen.get("her app") || 0) >= 25 ? await appThreads().catch(() => []) : [];
  return { top, app, camera: seen.get("the camera's driver") || 0, temp: cap?.temp ?? null, heat: cap?.heat ?? null, caps: cap?.all || [] };
}
const THREADS = [[/^Chrome_InProcGp|^CrGpuMain|^GpuMain|^VizCompositor|^Viz/, "drawing (the page's pictures)"], [/^RenderThread|^hwuiTask/, "putting the picture on the screen"],
  [/^AudioOutputDevi|^AudioTrack|^AudioRecord|^AudioInputDevi|^Audio/, "sound in and out"], [/^Chrome_InProcRe|^CrRendererMain/, "her page's own code"],
  [/^Chrome_IOThread|^ThreadPool|^CrBrowserMain/, "the browser part of her app"], [/^Camera|^CameraBg/, "the camera"], [/^main$|^com\.darkly/, "her app's own code"]];
async function appThreads() {
  const pid = ((await shell("pidof com.darkly.nessari", 5000)).out || "").trim().split(/\s+/)[0];
  if (!/^\d+$/.test(pid)) return [];
  const o = (await shell(`top -H -b -q -n 2 -d 2 -p ${pid} -o TID,%CPU,CMD -s 2`, 20000)).out || "";
  const seen = new Map(), last = new Map();
  for (const line of o.split("\n")) {                     // (two readings again: only the second is "now", so each thread's replaces its first)
    const m = line.trim().match(/^(\d+)\s+(\d+(?:\.\d+)?)\s+(.+)$/); if (!m) continue;
    const raw = m[3].trim(), name = (THREADS.find(n => n[0].test(raw)) || [0, raw.slice(0, 24)])[1];
    last.set(m[1], [name, +m[2]]);
  }
  for (const [name, v] of last.values()) seen.set(name, (seen.get(name) || 0) + v);
  return [...seen].map(([n, v]) => [n, Math.round(v)]).filter(x => x[1] >= 3).sort((a, b) => b[1] - a[1]).slice(0, 6);
}
// What is holding the phone's memory: Android has been ending Termux (her server) for lack of it. Biggest first, in MB.
export async function memoryHolders() {
  if (!serial || task?.state === "running") return null;
  const o = ((await shell("dumpsys meminfo -s 2>/dev/null || dumpsys meminfo", 25000)).out || "").split("\n");
  const at = o.findIndex(l => /Total (?:PSS|RSS) by process/i.test(l)); if (at < 0) return null;
  const out = [];
  for (const l of o.slice(at + 1)) {
    const m = l.match(/^\s*([\d,]+)K:\s+(\S+)/); if (!m) { if (out.length) break; continue; }
    const raw = m[2], name = (NAMES.find(n => n[0].test(raw)) || [0, raw.slice(0, 40)])[1];
    out.push([name, Math.round(+m[1].replace(/,/g, "") / 1024)]); if (out.length >= 8) break;
  }
  return out;
}

// ---- power saving that comes on by itself ----
// The phone's power saving had been switched on for a long time without anyone noticing: it doesn't bite while the
// phone is charging, which is nearly always, so her brain was fast on the charger and at half speed off it, and it
// took a morning to find out why. So on a phone that is hers (robot-dedicate has been run; her server asks) she
// looks every ten minutes. If it has come on and he didn't ask for it, she notes
// when and switches it off. If that doesn't work she leaves it for six hours rather than open Settings all day.
let saverWanted = false, watchQuietUntil = 0, lastReach = 0;
export async function powerWatch() {
  if (saverWanted || task?.state === "running" || Date.now() < watchQuietUntil) return null;
  if (!serial && Date.now() - lastReach < 3600000) return null;                 // (not connected: one try an hour at getting her controls back)
  lastReach = Date.now();
  try { await ensureAdb(); } catch { return null; }
  const on = await READ["battery saver"]().catch(() => null), cap = await processorCap();
  if (on !== true) {
    if (cappedCool(cap)) { watchQuietUntil = Date.now() + 6 * 3600000; deps.log({ kind: "phone", detail: `the phone is holding its processor to ${cap.all.join("/")}% of top speed with no heat warning, the battery saver off and the battery at ${cap.temp ?? "?"}°C: a power-saving setting of Samsung's is on (Settings, Battery, Power saving; or Performance profile)` }); }
    return null;
  }
  deps.log({ kind: "phone", detail: `power saving had come on without being asked for (processor allowed ${cap.all.join("/") || "?"}% of top speed); switching it off` });
  const result = await powerSavingOff();
  if (/^FAILED/.test(result)) watchQuietUntil = Date.now() + 6 * 3600000;
  return { result };
}
export async function setSwitch(what, to) {
  const name = switchName(what); if (!name) return `FAILED: I can switch these directly: ${Object.keys(SWITCHES).join(", ")}.`;
  const on = to === true || /^(?:on|true|1|yes|enable|enabled)$/i.test(String(to));
  await ensureAdb();
  if (name === "battery saver") { saverWanted = on; watchQuietUntil = 0; }     // (asked for by name: the watch above leaves it alone until he asks for it off)
  if (name === "battery saver" && !on) return await powerSavingOff();
  const r = await shell(SWITCHES[name](on), 12000), said = (r.out + " " + r.err).trim();
  if (!r.ok || /\b(?:error|exception|denied|not allowed|unknown command|usage:)/i.test(said)) return `FAILED: Android wouldn't switch ${name} ${on ? "on" : "off"}${said ? ": " + said.split("\n")[0].slice(0, 160) : ""}.`;
  if (name === "battery saver") await shell("settings put global low_power 1", 8000);          // (the command alone is ignored on the charger)
  // read it back: a couple of tries, since some of them take a moment to take
  let now = null;
  for (let i = 0; i < 3 && READ[name]; i++) { await sleep(i ? 1500 : 900); now = await READ[name]().catch(() => null); if (now === on || now === null) break; }
  const nice = name.replace(/^./, c => c.toUpperCase()).replace("Wifi", "Wi-Fi");
  deps.log({ kind: "phone", detail: `${name} ${on ? "on" : "off"}: the phone now says ${now === null ? "nothing readable" : now ? "on" : "off"}` });
  if (now !== null && now !== on) return `FAILED: I told the phone to switch ${name} ${on ? "on" : "off"} and it is still ${now ? "on" : "off"}. That one has to be done by hand in Settings.`;
  return `${nice} is ${on ? "on" : "off"}${now === null ? ", as far as I can tell: the phone wouldn't let me check" : ""}.`;
}
export async function direct(what, a = {}) {
  try {
    if (what === "close_apps") return await closeApps();
    if (what === "trim") return await trimPhone();
    if (what === "set") return await setSwitch(a.what, a.to);
    return 'FAILED: direct actions are close_apps, trim, and set (with "what" and "to").';
  } catch (e) { return "FAILED: " + e.message; }
}
// Which parts of what he asked are one of those. -> { steps: [{ do, what, to }], rest: "what's left for tapping" }
export function plan(goal) {
  const steps = [], rest = [];
  const parts = String(goal).replace(/\([^)]*\)/g, " ").split(/\s*(?:[.;]|,?\s+and then\b|,?\s+then\b|,\s*and\b|,|\s+and\s+(?=(?:please |also )?(?:open|close|turn|switch|go|search|play|send|check|take|set|put|start|launch|find|show|read|type|tap|enable|disable|kill|clear|free|trim|look|scroll|call|text)\b))\s*/i).map(x => x.trim()).filter(Boolean);
  for (const part of parts) {
    const g = part.toLowerCase().replace(/^(?:please|and|also|can you|could you)\s+/g, "");
    let m;
    if (/\b(?:close|kill|clear|shut(?: down)?|stop|quit)(?: out| down)? (?:all|every|background|unused|other|running|open)(?: (?:of|the|my|other|unused|open|running|background))* apps?\b/.test(g) || /\b(?:close|kill|clear) (?:the |my |all |all the )?apps (?:(?:that are|running|open|left) )*in the background\b/.test(g) || /\bfree (?:up )?(?:some |more )?(?:ram|memory)\b/.test(g) || /^(?:close|clear) (?:the )?(?:apps|recents|recent apps)$/.test(g)) steps.push({ do: "close_apps" });
    else if (/\b(?:bloat(?:ware)?|debloat)\b/.test(g) || /\b(?:pointless|junk|useless|unneeded|unnecessary) (?:stuff|apps?|things|services|features|crap)\b/.test(g) || /\b(?:samsung|the) update (?:turned|switched|put)\b/.test(g) || /^trim (?:the |my )?phone$/.test(g)) steps.push({ do: "trim" });
    else if ((m = g.match(/^(?:turn|switch|put) (on|off) (.+)$/) || g.match(/^(enable|disable) (.+)$/)) && switchName(m[2])) steps.push({ do: "set", what: switchName(m[2]), to: /^(?:on|enable)$/.test(m[1]) });
    else if ((m = g.match(/^(?:turn|switch|put) (.+) (on|off)$/)) && switchName(m[1])) steps.push({ do: "set", what: switchName(m[1]), to: m[2] === "on" });
    else rest.push(part);
  }
  const left = steps.length ? rest.filter(p => !/^(?:(?:go (?:in)?to|open)(?: the)? settings(?: app)?|and)$/i.test(p.trim())) : rest;   // ("open settings and …" was only the way there)
  return { steps, rest: left.join(", then ") };
}

// ---------------- guardrails ----------------
const RISKY = /\b(buy|purchase|pay|place order|checkout|subscribe|send money|transfer|confirm payment|delete|erase|factory reset|uninstall|remove account|sign out|log out|post|publish|send)\b/i;
function allowedByGoal(label, goal) {
  const m = String(label).match(RISKY); if (!m) return true;
  return new RegExp("\\b" + m[1].split(" ")[0], "i").test(goal);              // he asked for that kind of thing
}

// The phone's power-saving settings cap how fast its processor may run (about 70% on this Samsung), and her
// offline brain runs on that processor: with one on it read and wrote at half its speed or less. Asked to "clean
// up the phone", turning one on looks helpful. So they are only switched on, by a direct switch or by a tap in
// Settings, when what he asked for names battery or power saving. Switching one off is always allowed.
const slowsHer = label => /\b(?:battery saver|power[- ]?saving|limit cpu|performance profile|light (?:mode|profile)|optimi[sz]e now)\b/i.test(String(label || ""));
const askedToSave = goal => /\b(?:battery sav|power[- ]?sav|save (?:battery|power)|performance profile|limit (?:the )?cpu)/i.test(String(goal || ""));
const SLOWS = 'BLOCKED: that is a power-saving setting. It slows the processor your own brain runs on, and he did not ask for it. Leave it off and carry on with the rest.';

// ---------------- one action ----------------
async function act(a, s, goal) {
  const el = Number.isInteger(a.index) ? s.els[a.index] : null;
  switch (a.action) {
    case "direct":
      if (a.do === "set" && slowsHer(a.what) && /^(?:on|true|1|yes|enable|enabled)$/i.test(String(a.to)) && !askedToSave(goal)) return SLOWS;
      return await direct(a.do, a);
    case "open_app": return await openApp(a.app);
    case "tap": {
      const x = el ? el.cx : Math.round(a.x), y = el ? el.cy : Math.round(a.y);
      if (el && /^(?:close all|clear all)$/i.test(el.label) && /launcher|systemui/i.test(s.pkg || "")) return 'BLOCKED: that closes you as well. Use {"action":"direct","do":"close_apps"}: it closes everything else at once.';
      if (el && slowsHer(el.label) && !askedToSave(goal)) return SLOWS;
      if (el && !allowedByGoal(el.label, goal)) return `BLOCKED: "${el.label}" looks like it spends money, sends something or deletes something, and he didn't ask for that. Ask him first.`;
      if (!(x >= 0 && y >= 0 && x <= screen.w && y <= screen.h)) return "FAILED: tap is off-screen.";
      await shell(`input tap ${x} ${y}`); return `Tapped ${el ? `"${el.label || el.id}"` : `${x},${y}`}.`;
    }
    case "long_press": { const x = el ? el.cx : a.x, y = el ? el.cy : a.y; await shell(`input swipe ${x} ${y} ${x} ${y} 700`); return "Long-pressed."; }
    case "type": {
      if (el) await shell(`input tap ${el.cx} ${el.cy}`);
      const text = String(a.text || "").slice(0, 500);
      for (const chunk of text.match(/.{1,40}/gs) || []) await shell(`input text ${q(chunk.replace(/ /g, "%s"))}`);
      if (a.enter) await shell("input keyevent 66");
      return `Typed "${text}"${a.enter ? " and pressed enter" : ""}.`;
    }
    case "swipe": {
      const d = { up: [0.5, 0.75, 0.5, 0.3], down: [0.5, 0.3, 0.5, 0.75], left: [0.85, 0.5, 0.15, 0.5], right: [0.15, 0.5, 0.85, 0.5] }[a.direction] || [0.5, 0.75, 0.5, 0.3];
      await shell(`input swipe ${Math.round(d[0] * screen.w)} ${Math.round(d[1] * screen.h)} ${Math.round(d[2] * screen.w)} ${Math.round(d[3] * screen.h)} 350`);
      return `Swiped ${a.direction || "up"}.`;
    }
    case "key": {
      const k = { home: 3, back: 4, recents: 187, enter: 66, volume_up: 24, volume_down: 25, mute: 164, play_pause: 85, power: 26 }[a.key];
      if (!k) return "FAILED: keys are home, back, recents, enter, volume_up, volume_down, mute, play_pause.";
      await shell(`input keyevent ${k}`); return `Pressed ${a.key}.`;
    }
    case "wait": await new Promise(r => setTimeout(r, Math.min(8, +a.seconds || 2) * 1000)); return "Waited.";
    default: return `FAILED: unknown action "${a.action}".`;
  }
}

// ---------------- one step at a time, for a driver from outside (claude-link.js) ----------------
// Claude drives the phone the way she does: look at the screen, then one tap or swipe or bit of typing. Its numbers
// point into the last look, and any step that changes the screen throws that look away, so a stale number is never
// tapped. The guardrails are hers: act() blocks a risky tap unless it was allowed, and claude-link.js only allows it
// after he said yes on the phone.
let lastLook = null;
const lookShape = s => ({ app: s.pkg, screen: { ...screen }, elements: s.els.map((e, i) => ({ i, label: e.label || undefined, id: e.id || undefined,
  tap: e.clickable || undefined, field: e.editable || undefined, on: e.checked, x: e.cx, y: e.cy })) });
export async function look() {
  await ensureAdb(); await screenSize();
  const s = await readScreen(); lastLook = s; if (s.pkg && s.pkg !== "?") seenPkg = s.pkg;
  return lookShape(s);
}
export const risky = label => RISKY.test(String(label || ""));
// The app in front: lastApp() is the last one seen (cheap, for the link's check-in); frontApp() asks Android now,
// for the "Enter may send it" check, which mustn't go by a look that a tap since then has thrown away.
let seenPkg = "";
export const lastApp = () => lastLook?.pkg || seenPkg;
export const focusedPkg = out => (String(out || "").match(/mCurrentFocus=Window\{[^}]*?\bu\d+ ([\w.]+)\//) || String(out || "").match(/mFocusedApp=\S*\{[^}]*?\bu\d+ ([\w.]+)\//) || [])[1] || "";
export async function frontApp() {
  try { await ensureAdb(); const p = focusedPkg((await shell("dumpsys window | grep -E 'mCurrentFocus|mFocusedApp'", 8000)).out); if (p) seenPkg = p; return p || lastApp(); }
  catch { return lastApp(); }
}
/** What a step would touch: the element by its number in the last look, or the smallest one under x,y (read fresh
 *  when there is no look to go by). { el, app } or { error }. */
export async function target(a) {
  if (Number.isInteger(a.index)) {
    if (!lastLook) return { error: "FAILED: look at the screen first, then use a number from that look (the screen changed since the last one)." };
    const el = lastLook.els[a.index];
    return el ? { el, app: lastLook.pkg } : { error: `FAILED: there's no element ${a.index} in the last look.` };
  }
  if (Number.isFinite(a.x) && Number.isFinite(a.y)) {
    await ensureAdb(); await screenSize();
    const s = lastLook || await readScreen();
    const under = s.els.filter(e => a.x >= e.box[0] && a.x <= e.box[2] && a.y >= e.box[1] && a.y <= e.box[3])
      .sort((p, q) => (p.box[2] - p.box[0]) * (p.box[3] - p.box[1]) - (q.box[2] - q.box[0]) * (q.box[3] - q.box[1]));
    return { el: under.find(e => e.label) || under[0] || null, app: s.pkg };
  }
  return { el: null, app: lastLook?.pkg || "" };
}
/** One action, as act() does it for her own phone tasks. allowed: he said yes to this risky element on the phone. */
export async function step(a, { allowed = false } = {}) {
  await ensureAdb(); await screenSize();
  const t = await target(a);
  if (t.error) return t.error;
  const s = { els: lastLook?.els || [], pkg: t.app || lastLook?.pkg || "" };
  const goal = allowed && t.el ? t.el.label : "";
  let r;
  if ((a.action === "tap" || a.action === "long_press") && t.el && !allowedByGoal(t.el.label, goal))       // (a point on a risky button counts as that button)
    r = `BLOCKED: "${t.el.label}" looks like it spends money, sends something or deletes something. It needs his yes on the phone.`;
  else r = await act(a, s, goal);
  if (!/^(?:BLOCKED|FAILED)/.test(r) && a.action !== "wait") lastLook = null;
  deps?.log?.({ kind: "phone", detail: "Claude: " + r.slice(0, 160) });
  return r;
}

// ---------------- the brain call (Claude or Gemini, whichever works) ----------------
const SYSTEM = `You are Nessari, operating the Android phone you live on, step by step, to do what he asked.
Each turn you get the current app, a numbered list of on-screen elements (with text, whether clickable/editable, and center coordinates) and usually a screenshot.
Reply with ONLY one JSON object, no other text:
{"action":"open_app","app":"youtube"} | {"action":"tap","index":12} | {"action":"tap","x":540,"y":1200} | {"action":"long_press","index":3}
{"action":"type","index":4,"text":"cats","enter":true} | {"action":"swipe","direction":"up|down|left|right"} | {"action":"key","key":"back|home|recents|enter|volume_up|volume_down|play_pause"}
{"action":"wait","seconds":2} | {"action":"done","summary":"what you did, one or two sentences in your own voice"} | {"action":"ask","question":"what you need him to decide"}
{"action":"hand","text":"what only he can do, in a few words: sign in to Amazon, solve the check on the screen"} (a step that needs his own hands: signing in, a password or code, a check that he's human, a box only he may tick. It pops up on his phone and waits; when he ticks done you get the screen again and carry on. Never type a password or code yourself.)
Done at once, with no tapping: {"action":"direct","do":"close_apps"} (closes every app but you, the ones that came with the phone too, and puts you back on the screen) | {"action":"direct","do":"trim"} (switches the bloat apps back off) | {"action":"direct","do":"set","what":"wifi|bluetooth|mobile data|airplane mode|location|dark mode|do not disturb|battery saver|auto rotate","to":"on|off"}
Battery saver, power saving, a lighter performance profile and "optimize" buttons slow the processor your own brain runs on: never turn one on, by a switch or by tapping, unless he asked for exactly that.
When one of those covers a step, use it. Never tap through Recents or Settings for something they do, and never tap "Close all" in Recents or swipe your own app (Nessari) or Termux away there: that closes you.
Rules: prefer tapping by index. One action per reply. If something didn't work, try a different way, not the same thing again.
Never spend money, send messages or emails, post anything, delete anything, or change accounts, passwords or security settings unless his request clearly says to; if a step needs that, use "ask".
If the note says the screen did not change, your last action did nothing: scroll, go back, or pick another element instead of repeating it.
If you're stuck after a few tries, use "done" and say honestly what went wrong.`;

async function think(messages) {
  const imgOf = m => m.image;
  // Gemini first (OpenAI-style), then Claude.
  for (const key of deps.geminiKeys()) {
    const models = await deps.geminiModels(key);
    const msgs = [{ role: "system", content: SYSTEM }, ...messages.map(m => ({ role: m.role,
      content: m.image ? [{ type: "text", text: m.text }, { type: "image_url", image_url: { url: "data:image/png;base64," + m.image } }] : m.text }))];
    const ask = { messages: msgs, max_tokens: 600, reasoning_effort: "low" };
    for (const model of models.slice(0, 2)) {                                        // (v2.31: a busy Flash, then a Flash-Lite)
      const r = await (deps.askGemini ? deps.askGemini(key, model, ask, 45000)       // (v2.30: "AQ." keys go Google's own way)
        : deps.timedFetch(`${deps.GEMINI_BASE}/openai/chat/completions`, { method: "POST", headers: { authorization: "Bearer " + key, "content-type": "application/json" },
          body: JSON.stringify({ model, ...ask }) }, 45000)).catch(() => null);
      if (r?.ok) { const j = JSON.parse(await r.text()); return j.choices?.[0]?.message?.content || ""; }
      if (r && ![429, 500, 503, 504].includes(r.status)) break;
    }
  }
  for (const key of deps.apiKeys()) {
    const msgs = messages.map(m => ({ role: m.role, content: m.image
      ? [{ type: "image", source: { type: "base64", media_type: "image/png", data: m.image } }, { type: "text", text: m.text }] : m.text }));
    const r = await deps.timedFetch(deps.CLAUDE_URL, { method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: deps.config().claudeModel, max_tokens: 600, system: SYSTEM, messages: msgs }) }, 60000).catch(() => null);
    if (r?.ok) { const j = await r.json(); return (j.content || []).filter(b => b.type === "text").map(b => b.text).join(""); }
  }
  throw new Error("no online brain answered. Working out a new phone task needs Gemini or Claude; without internet I can only repeat phone tasks I've done before, or just open an app");
}
const parseAction = t => { const m = String(t).match(/\{[\s\S]*\}/); try { return m ? JSON.parse(m[0]) : null; } catch { return null; } };

// ---------------- routines: things she's done before, replayed without any AI ----------------
// When a task finishes successfully, the taps and typing that got there are saved by what was tapped (its text or id,
// not where it was on screen). Asked for the same thing again, she replays them directly: quick, free, and it works
// with no internet. If the screen doesn't match any more, she drops the routine and works it out afresh.
const routinesFile = () => path.join(deps.dataDir || ".", "phone-routines.json");
let routines = null;
function loadRoutines() { if (!routines) { try { routines = JSON.parse(fs.readFileSync(routinesFile(), "utf8")); } catch { routines = []; } } return routines; }
const saveRoutines = () => { try { (deps.writeAtomic || fs.writeFileSync)(routinesFile(), JSON.stringify(routines, null, 1)); } catch {} };   // (whole or not at all)
const goalKey = g => [...new Set(String(g).toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(w => w.length > 1 && !/^(the|an|and|to|for|me|my|please|can|you|on|in|it|up|phone)$/.test(w)))].sort();
function findRoutine(goal) {
  const k = goalKey(goal); let best = null, bs = 0;
  for (const r of loadRoutines()) { const inter = r.key.filter(w => k.includes(w)).length, sc = inter / Math.max(1, new Set([...r.key, ...k]).size); if (sc > bs) { bs = sc; best = r; } }
  return bs >= 0.85 ? best : null;                                    // only when it's really the same request
}
export function listRoutines() { return loadRoutines().map(r => ({ goal: r.goal, steps: r.steps.length, runs: r.runs || 0 })); }
export function forgetRoutine(goal) { const n = loadRoutines().length, r = findRoutine(goal) || routines.find(x => x.goal.toLowerCase().includes(String(goal).toLowerCase())); if (r) { routines = routines.filter(x => x !== r); saveRoutines(); } return n !== routines.length; }
const findEl = (s, st) => s.els.find(e => st.label && e.label === st.label) || s.els.find(e => st.id && e.id === st.id && (!st.label || !e.label)) || (st.label ? s.els.find(e => e.label && e.label.toLowerCase() === st.label.toLowerCase()) : null);
async function replay(r, goal) {
  const done = [];
  for (const st of r.steps) {
    if (task.cancel) throw new Error("stopped");
    let res;
    if (st.label || st.id) {                                           // a step on a particular button or field: find it on the screen as it is now
      let s, el;
      for (let tries = 0; tries < 4 && !el; tries++) { s = await readScreen(); el = findEl(s, st); if (!el) await new Promise(z => setTimeout(z, 900)); }
      if (!el) return { ok: false, done, why: `couldn't find "${st.label || st.id}" on the screen this time` };
      res = await act({ ...st, index: s.els.indexOf(el) }, s, goal);
    } else res = await act(st, { els: [] }, goal);
    if (/^(FAILED|BLOCKED)/.test(res)) return { ok: false, done, why: res };
    done.push({ action: st.action + (st.app ? " " + st.app : "") + (st.label ? ` "${st.label}"` : ""), result: res });
    notify(`(from memory) ${st.action}${st.app ? " " + st.app : ""}${st.label ? ` "${st.label}"` : ""}`);
    await new Promise(z => setTimeout(z, st.action === "open_app" ? 2200 : 1000));
  }
  return { ok: true, done };
}
const screenSig = s => s.pkg + "|" + s.els.map(e => e.label || e.id).join("|").slice(0, 600);

// ---------------- the task loop ----------------
let task = null;                 // { goal, steps:[], state, result, cancel, waiting }
export function status() { return task ? { goal: task.goal, state: task.state, steps: task.steps.slice(-30), result: task.result, waitingOnHim: task.waiting || undefined } : { state: "idle" }; }
/** How far a running job has got, in a few words, for the link's check-in (Claude's link_result and link_status). */
export function progress() {
  if (!task || task.state !== "running") return null;
  const l = task.steps[task.steps.length - 1];
  return { goal: task.goal.slice(0, 120), steps: task.steps.length, last: l ? `${l.action} → ${String(l.result).slice(0, 100)}` : "starting",
    waitingOnHim: task.waiting || undefined };
}
// A step only he can do (v2.18): her pop-up asks him with a box to tick, and the job waits (up to HAND_MIN minutes,
// not counted in its own time) and carries on when he ticks it. Closing it, or no answer, ends the job there.
export const HAND_MIN = 10;
async function handOver(text) {
  const words = String(text || "").replace(/\s+/g, " ").trim().slice(0, 120) || "Something on the screen only you can do";
  task.waiting = words; notify("waiting on you: " + words);
  const id = busy.needs(words, "Nessari"), t = Date.now();
  let how = "up";
  try {
    while (!task.cancel && Date.now() - t < HAND_MIN * 60000) { how = await busy.until(id, 4000); if (how !== "up") break; }
  } finally { if (busy.outcome(id) === "up") busy.done(id); task.waiting = null; }
  if (task.cancel) throw new Error("stopped");
  const waited = Date.now() - t;
  if (how === "done") return { ok: true, waited, said: `He did it (${words}).` };
  return { ok: false, waited, said: how === "up" || how === "expired"
    ? `I asked him to ${words} and waited ${HAND_MIN} minutes, but he didn't tick it, so I stopped there.`
    : `I asked him to ${words}, and he closed the pop-up without ticking it, so I stopped there.` };
}
export function stop() { if (task && task.state === "running") { task.cancel = true; return true; } return false; }

function notify(text) {
  execFile("termux-notification", ["--id", "nessari-phone", "--title", "Nessari is using the phone", "--content", text.slice(0, 200), "--ongoing",
    "--button1", "STOP", "--button1-action", `curl -s -X POST http://127.0.0.1:${deps.config().port || 3000}/api/phone/stop`], () => {});
}
const unnotify = () => execFile("termux-notification-remove", ["nessari-phone"], () => {});

// A phone job shows in her app's pop-up while it runs (busy.js).
export async function runTask(goal, opts = {}) {
  if (task?.state === "running") return { ok: false, text: "FAILED: I'm already in the middle of using the phone." };
  return busy.during("Using the phone: " + String(goal).replace(/\s+/g, " ").trim().slice(0, 60), "phone", () => runTaskNow(goal, opts));
}
async function runTaskNow(goal, { maxSteps = 25, returnToFace = true } = {}) {
  if (task?.state === "running") return { ok: false, text: "FAILED: I'm already in the middle of using the phone." };
  task = { goal: String(goal).slice(0, 500), steps: [], state: "running", result: null, cancel: false };
  let t0 = Date.now();
  try {
    await ensureAdb(); await screenSize();
    // The parts that are one command to Android are done first, at once. If that was all of it, no brain is asked.
    const pl = plan(task.goal), did = [];
    for (const st of pl.steps) {
      if (task.cancel) throw new Error("stopped");
      notify(st.do === "set" ? `${st.what} ${st.to ? "on" : "off"}` : st.do === "trim" ? "switching the bloat back off" : "closing the other apps");
      const r = await direct(st.do, st); did.push(r);
      task.steps.push({ action: st.do + (st.what ? " " + st.what : ""), result: r });
    }
    if (pl.steps.length && !pl.rest) {
      task.state = did.every(r => /^FAILED/.test(r)) ? "failed" : "done"; task.result = did.join(" ");
      return { ok: task.state === "done", text: `${task.state}: ${task.result} (done directly, no tapping)` };
    }
    if (pl.steps.length) task.goal = pl.rest + ` (already done, directly: ${did.join(" ")})`.slice(0, 400);
    // done this before? do it from memory (no AI needed)
    const known = findRoutine(task.goal);
    if (known) {
      const rp = await replay(known, task.goal);
      task.steps.push(...rp.done);
      if (rp.ok) {
        known.runs = (known.runs || 0) + 1; known.lastOk = Date.now(); saveRoutines();
        task.state = "done"; task.result = `Done from memory, the way it worked last time (${known.steps.length} steps, no AI needed). ${known.summary || ""}`.trim();
        deps.log({ kind: "phone", detail: "replayed routine: " + known.goal });
        return { ok: true, text: `${task.state}: ${task.result} (${task.steps.length} steps)` };
      }
      known.fails = (known.fails || 0) + 1; if (known.fails >= 2) { routines = routines.filter(x => x !== known); } saveRoutines();
      deps.log({ kind: "phone", detail: `routine didn't fit (${rp.why}); working it out again` });
      task.steps.push({ action: "memory", result: `my remembered way didn't fit (${rp.why}); working it out again` });
    }
    const history = [], trace = [];
    let lastSig = null;
    for (let i = 0; i < maxSteps; i++) {
      if (task.cancel) throw new Error("stopped");
      if (Date.now() - t0 > 4 * 60000) throw new Error("took too long (4 minutes)");
      const s = await readScreen();
      const shot = await screenshotB64();
      const list = s.els.map((e, k) => `${k}: ${e.label ? `"${e.label}"` : "(no text)"}${e.id ? ` #${e.id}` : ""}${e.clickable ? " [tap]" : ""}${e.editable ? " [text field]" : ""}${e.checked ? " [on]" : ""} @${e.cx},${e.cy}`).join("\n");
      // reflect: did the last action actually change anything?
      const sig = screenSig(s), stuck = lastSig !== null && sig === lastSig && task.steps.length && !/^Waited/.test(task.steps[task.steps.length - 1].result);
      lastSig = sig;
      const text = `Goal: ${task.goal}\nStep ${i + 1}. Current app: ${s.pkg}. Screen ${screen.w}x${screen.h}.\n${stuck ? "NOTE: the screen did NOT change after your last action. It had no effect: do something different.\n" : ""}On-screen elements:\n${list || "(none readable; use the screenshot)"}\n` +
        (task.steps.length ? `Your previous actions: ${task.steps.slice(-6).map(x => `${x.action} → ${x.result}`).join(" | ")}` : "");
      history.push({ role: "user", text, image: shot });
      const recent = history.slice(-3).map((m, k, arr) => k < arr.length - 1 ? { role: m.role, text: m.text.split("\nOn-screen")[0] } : m);  // only the latest screen in full
      const reply = await think(recent);
      if (task.cancel) throw new Error("stopped");                    // (he said stop while she was working out the next tap: it isn't made)
      history.push({ role: "assistant", text: reply });
      const a = parseAction(reply);
      if (!a) { task.steps.push({ action: "?", result: "couldn't read the plan" }); continue; }
      if (a.action === "done") {
        task.state = "done"; task.result = a.summary || "Done.";
        // remember how, if it went cleanly and wasn't a failure report
        if (trace.length && trace.length <= 15 && !/couldn't|could not|failed|unable|stuck|didn't work|went wrong/i.test(task.result)) {
          loadRoutines(); routines = routines.filter(r => r.key.join(" ") !== goalKey(task.goal).join(" "));
          routines.push({ goal: task.goal, key: goalKey(task.goal), steps: trace, summary: String(task.result).slice(0, 200), learned: Date.now(), runs: 0 });
          routines = routines.slice(-40); saveRoutines();
        }
        break;
      }
      if (a.action === "ask") { task.state = "needs_you"; task.result = a.question || "I need you to decide something."; break; }
      if (a.action === "hand") {
        const h = await handOver(a.text);
        task.steps.push({ action: "hand", result: h.said }); deps.log({ kind: "phone", detail: "handed him a step: " + h.said });
        if (!h.ok) { task.state = "needs_you"; task.result = h.said; break; }
        t0 += h.waited; lastSig = null; i--; continue;                  // (his step doesn't use up one of hers)
      }
      notify(`${a.action}${a.app ? " " + a.app : ""}${a.text ? ` "${a.text}"` : ""}${Number.isInteger(a.index) && s.els[a.index] ? ` "${s.els[a.index].label}"` : ""}`);
      const r = await act(a, s, task.goal);
      if (!/^(FAILED|BLOCKED)/.test(r) && a.action !== "wait") {             // keep the working steps, described by WHAT was tapped
        const el = Number.isInteger(a.index) ? s.els[a.index] : null;
        if (a.action === "tap" && !el) trace.length = 99;                 // tapped bare coordinates: not replayable, so don't save this one
        else trace.push({ action: a.action, app: a.app, text: a.text, enter: a.enter, direction: a.direction, key: a.key, label: el?.label || undefined, id: el && !el.label ? el.id : undefined });
      }
      task.steps.push({ action: a.action + (a.app ? ` ${a.app}` : "") + (Number.isInteger(a.index) && s.els[a.index] ? ` "${s.els[a.index].label}"` : ""), result: r });
      deps.log({ kind: "phone", detail: `${a.action}: ${r}` });
      for (let w = a.action === "open_app" ? 2200 : 1000; w > 0 && !task.cancel; w -= 200) await new Promise(r => setTimeout(r, 200));   // let the screen settle
    }
    if (task.state === "running") { task.state = "done"; task.result = `Stopped after ${maxSteps} steps without finishing.`; }
  } catch (e) {
    task.state = e.message === "stopped" ? "stopped" : "failed";
    task.result = e.message === "stopped" ? "He told you to stop, and you stopped at once. Nothing is wrong with the phone controls. Tell him only that you've stopped." : e.message;
  } finally {
    unnotify();
    if (returnToFace) await backToFace();
  }
  return { ok: task.state === "done", text: `${task.state}: ${task.result} (${task.steps.length} steps)` };
}

// Quick single actions (no thinking loop).
export async function quick(cmd, arg) {
  await ensureAdb(); await screenSize();
  if (cmd === "open_app") return await openApp(arg);
  if (cmd === "key") return await act({ action: "key", key: arg }, { els: [] }, "");
  if (cmd === "read_screen") {
    const s = await readScreen();
    return `App: ${s.pkg}\n` + s.els.filter(e => e.label).slice(0, 60).map(e => `- ${e.label}${e.clickable ? " (button)" : ""}`).join("\n");
  }
  if (cmd === "screenshot") return await screenshotB64();
  if (cmd === "check") return `Connected to my own phone controls (${serial}).`;
  return "FAILED: unknown";
}
