// The phone as her (v2.19, app 2.7): morning hello, her tones, recent apps, voice typing's fixes, and the pieces of her
// app that make the phone hers. Her cameras (Samsung Camera, Expert RAW) stay as they are.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as look from "../look.js";

const read = f => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const at = (h, d = 1) => new Date(2026, 11, d, h, 5).getTime();

test("the morning hello: first pickup between 5 and noon, once a day", () => {
  assert.equal(look.due(at(7), ""), true);
  assert.equal(look.due(at(4), ""), false);
  assert.equal(look.due(at(13), ""), false);
  assert.equal(look.due(at(9), "2026-12-1"), false);
  assert.equal(look.due(at(9, 2), "2026-12-1"), true);
});
test("her hello says the day, and the weather when she has it", () => {
  assert.equal(look.helloLine(at(7), null), "Good morning. It's Tuesday, December 1.");
  const w = { place: "Reno", unit: "°F", now: { temp: 34, sky: "Clear" }, days: [{ hi: 48, rain: 60 }] };
  assert.equal(look.helloLine(at(7), w), "Good morning. It's Tuesday, December 1. Reno: 34°F and clear, up to 48 today, with a 60% chance of rain.");
});
test("pickup says it once, and not when he turned it off", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hello-"));
  let settings = {};
  look.setup({ dataDir: dir, settings: () => settings, weather: async () => null, shell: async () => ({}), busy: {} });
  assert.match((await look.pickup(at(8))).line, /^Good morning/);
  assert.equal((await look.pickup(at(9))).line, "");
  settings = { hello: false };
  assert.equal((await look.pickup(at(8, 2))).line, "");
});
test("her tones are real WAVs", () => {
  for (const b of [look.NOTE(), look.RING()]) {
    assert.equal(b.toString("ascii", 0, 4), "RIFF"); assert.equal(b.toString("ascii", 8, 15), "WAVEfmt");
    assert.equal(b.readUInt16LE(34), 16); assert.equal(b.readUInt32LE(40), b.length - 44);
  }
  assert.ok(look.RING().length > look.NOTE().length);
});
test("tones are set only after his tick", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tones-")), cmds = [];
  look.setup({ dataDir: dir, settings: () => ({}), weather: async () => null,
    shell: async c => { cmds.push(c); return { out: c.startsWith("content query") ? "Row: 0 _id=42" : "" }; },
    busy: { needs: () => 1, until: async () => "dismissed" } });
  assert.match(await look.askTones(), /left your sounds/);
  assert.ok(!cmds.some(c => c.startsWith("settings put")));
  cmds.length = 0;
  look.setup({ dataDir: dir, settings: () => ({}), weather: async () => null,
    shell: async c => { cmds.push(c); return { out: c.startsWith("content query") ? "Row: 0 _id=42" : "" }; },
    busy: { needs: () => 1, until: async () => "done" } });
  assert.match(await look.askTones(), /^Done/);
  assert.ok(cmds.includes("settings put system ringtone 'content://media/external/audio/media/42'"));
  assert.ok(cmds.includes("settings put system notification_sound 'content://media/external/audio/media/42'"));
});
test("the lock screen is changed only after his tick, and never unlocked", async () => {
  const cmds = [];
  look.setup({ dataDir: os.tmpdir(), settings: () => ({}), shell: async c => { cmds.push(c); return {}; }, busy: { needs: () => 1, until: async () => "closed" } });
  assert.match(await look.askLock(), /left the lock screen/); assert.equal(cmds.length, 0);
  look.setup({ dataDir: os.tmpdir(), settings: () => ({}), shell: async c => { cmds.push(c); return {}; }, busy: { needs: () => 1, until: async () => "done" } });
  await look.askLock();
  assert.ok(cmds.includes("settings put secure lock_screen_allow_private_notifications 0"));
  assert.ok(!cmds.some(c => /keyguard|dismiss|lockscreen\.disabled|locksettings/i.test(c)));
});
test("recent apps: newest first, once each, without her or the launcher", () => {
  const out = "  realActivity={com.whatsapp/com.whatsapp.Main}\n  realActivity={com.darkly.nessari/.MainActivity}\n  realActivity={org.mozilla.fennec_fdroid/x.Y}\n  realActivity={com.whatsapp/z}";
  assert.deepEqual(look.recentsFrom(out, ["com.darkly.nessari"]), ["com.whatsapp", "org.mozilla.fennec_fdroid"]);
});
test("voice typing: her name and the known mishearings put right", () => {
  assert.equal(look.fix("necessary, what time is it", { name: "Nessari" }), "Nessari, what time is it");
  assert.equal(look.fix("is that necessary", { name: "Nessari" }), "is that necessary");
});

test("her app 2.7 declares each piece, and each waits for him in Settings", () => {
  const m = read("app/AndroidManifest.xml");
  for (const [cls, needle] of [["Notes", "BIND_NOTIFICATION_LISTENER_SERVICE"], ["Voice", "android.intent.action.TTS_SERVICE"], ["Keys", "BIND_INPUT_METHOD"],
                               ["Ask", "android.intent.action.PROCESS_TEXT"], ["Share", "android.intent.action.SEND"], ["Widget", "APPWIDGET_UPDATE"]]) {
    assert.ok(m.includes(`android:name=".${cls}"`), cls); assert.ok(m.includes(needle), needle);
    assert.ok(fs.existsSync(new URL(`../app/src/com/darkly/nessari/${cls}.java`, import.meta.url)), cls + ".java");
  }
  assert.match(m, /SET_WALLPAPER/);
  for (const x of ["xml/tts_engine.xml", "xml/method.xml", "xml/widget.xml", "layout/widget.xml"]) assert.ok(fs.existsSync(new URL("../app/res/" + x, import.meta.url)), x);
});
test("nothing of his messages leaves the phone, and the lock stays", () => {
  const notes = read("app/src/com/darkly/nessari/Notes.java"), her = read("app/src/com/darkly/nessari/Her.java"), all = fs.readdirSync(new URL("../app/src/com/darkly/nessari/", import.meta.url)).map(f => read("app/src/com/darkly/nessari/" + f)).join("\n");
  assert.ok(!/http|URL\(/.test(notes), "Notes.java talks to nothing");
  assert.match(her, /KEY_FEATURE_NETWORK_SYNTHESIS, "false"/);
  assert.match(her, /127\.0\.0\.1/); assert.ok(!/https?:\/\/(?!127\.0\.0\.1)[a-z]/i.test(her.replace(/xmlns[^>]*/g, "")));
  assert.ok(!/requestDismissKeyguard|disableKeyguard|newKeyguardLock/.test(all), "she never dismisses the lock screen");
  assert.match(notes, /readLocked/);
});
test("her drawer: her apps up top, the apps behind them hidden, Samsung's cameras left as they are", () => {
  const h = read("public/home.js");
  for (const [name, pkg] of [["Maps", "app.organicmaps"], ["Files", "me.zhanghai.android.files"], ["Browser", "org.mozilla.fennec_fdroid"], ["Macro", "net.sourceforge.opencamera"]])
    assert.match(h, new RegExp(`name: "${name}", pkg: "${pkg.replace(/\./g, "\\.")}", hide: true`));
  assert.match(h, /name: "Camera", pkg: "com\.sec\.android\.app\.camera", also/);
  assert.ok(!/name: "Camera", pkg: "com\.sec\.android\.app\.camera", hide/.test(h));
  assert.ok(!/name: "Expert RAW", pkg: "[^"]+", hide/.test(h));
  assert.match(h, /Show the apps behind hers/);
  for (const f of ["public/index.html", "public/core/index.html"]) assert.match(read(f), /hers\.js/);
});
test("hers.js: the wallpaper is asked first; tones and the lock screen go through her pop-up", () => {
  const s = read("public/hers.js");
  assert.match(s, /await ask\(`Put my wallpaper/);
  assert.match(s, /\/api\/look\/tones/); assert.match(s, /\/api\/look\/lock/);
  assert.match(s, /geo:0,0\?q=/);
});

test("v2.20: her tones are found in the phone's media list however it writes the path", async () => {
  assert.equal(look.idFrom("Row: 0 _id=12\nRow: 1 _id=40"), 40);
  assert.equal(look.idFrom("No result found."), 0);
  const cmds = [];
  look.setup({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "t2-")), settings: () => ({}), shell: async c => { cmds.push(c); return { out: c.startsWith("content query") ? "Row: 0 _id=7" : "" }; },
    busy: { needs: () => 1, until: async () => "done" }, scan: async () => {} });
  assert.match(await look.askTones(), /^Done/);
  assert.ok(cmds.some(c => c.includes("_data LIKE '%/Ringtones/Nessari.wav'")));
  assert.ok(cmds.some(c => c.includes("/storage/emulated/0/Notifications/Nessari.wav")));
});
test("v2.20: which phone steps are done, with Samsung's ?title= on a ringtone", async () => {
  const vals = { "settings get secure tts_default_synth": "com.darkly.nessari", "settings get system ringtone": "content://media/external/audio/media/9?title=Nessari&canonical=1",
    "settings get system notification_sound": "content://media/internal/audio/media/3", "settings get secure lock_screen_allow_private_notifications": "1" };
  look.setup({ dataDir: os.tmpdir(), settings: () => ({}), busy: {}, shell: async c => ({ out: vals[c] ?? (c.startsWith("content query") ? "Row: 0 _id=9" : "") }) });
  assert.deepEqual(await look.state(), { tts: true, ringtone: true, notification: false, lock: false });
});
test("v2.25: her tones count as set when the phone lists her file again under a newer number, or writes external_primary", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "t25-"));
  let rows = "Row: 0 _id=7";
  const vals = () => ({ "settings get secure tts_default_synth": "x", "settings get system ringtone": "content://media/external/audio/media/7",
    "settings get system notification_sound": "content://media/external_primary/audio/media/8?title=Nessari&canonical=1", "settings get secure lock_screen_allow_private_notifications": "1" });
  look.setup({ dataDir: dir, settings: () => ({}), busy: { needs: () => 1, until: async () => "done" }, scan: async () => {},
    shell: async c => ({ out: vals()[c] ?? (/_id=8"/.test(c) ? "Row: 0 _data=/storage/emulated/0/Notifications/Nessari.wav" : c.startsWith("content query") ? rows : "") }) });
  assert.match(await look.askTones(), /^Done/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "tones", "set.json"), "utf8")), { ringtone: "content://media/external/audio/media/7", notification: "content://media/external/audio/media/7" });
  rows = "Row: 0 _id=7\nRow: 1 _id=12";                            // (listed again, newer number: the old check said "not set")
  const st = await look.state();
  assert.equal(st.ringtone, true); assert.equal(st.notification, true, "Samsung's external_primary address, found by its path");
  fs.rmSync(path.join(dir, "tones", "set.json")); rows = "No result found.";
  assert.equal((await look.state()).ringtone, false, "someone else's sound is not hers");
});
test("v2.20: her voice is set as the phone's only after his tick, and only if her engine is on the phone", async () => {
  const cmds = [];
  let engines = "ServiceInfo:\n  packageName=com.samsung.SMT\n";
  const set = until => look.setup({ dataDir: os.tmpdir(), settings: () => ({}), busy: { needs: () => 1, until: async () => until },
    shell: async c => { cmds.push(c); return { out: c.startsWith("cmd package") ? engines : c === "settings get secure tts_default_synth" ? "com.darkly.nessari" : "" }; } });
  set("done"); assert.match(await look.askVoice(), /no voice engine yet/); assert.ok(!cmds.some(c => c.startsWith("settings put")));
  engines += "  packageName=com.darkly.nessari\n";
  set("dismissed"); assert.match(await look.askVoice(), /left the phone's voice/); assert.ok(!cmds.some(c => c.startsWith("settings put")));
  set("done"); assert.match(await look.askVoice(), /^Done/); assert.ok(cmds.includes("settings put secure tts_default_synth com.darkly.nessari"));
});
test("v2.20: every step can be skipped; Most used leaves out her apps; same-named apps say whose", () => {
  const h = read("public/home.js");
  assert.match(h, /store\.set\("skip\." \+ id, true\)/);
  assert.match(h, /counts\[a\.pkg\] && !herPkgs\.has\(a\.pkg\)/);
  assert.match(h, /fossify: "Fossify"/); assert.match(h, /sec: "Samsung"/);
  assert.match(h, /\/api\/look\/state/);
});
test("v2.21: her display font is Darkly Exchange, on her name, titles and wake screen only", () => {
  for (const f of ["public/fonts/DarklyExchange-Regular.ttf", "public/fonts/DarklyExchange-Bold.ttf", "app/res/font/darkly_exchange.ttf", "app/res/font/darkly_exchange_bold.ttf"]) {
    const b = fs.readFileSync(new URL("../" + f, import.meta.url));
    assert.equal(b.readUInt32BE(0), 0x00010000, f + " is TrueType");
  }
  const h = read("public/home.js"), s = read("public/hers.js");
  assert.match(h, /@font-face\{font-family:"Darkly Exchange";src:url\(\/fonts\/DarklyExchange-Regular\.ttf\)[^}]*font-weight:400/);
  assert.match(h, /@font-face\{font-family:"Darkly Exchange";src:url\(\/fonts\/DarklyExchange-Bold\.ttf\)[^}]*font-weight:700/);
  assert.match(h, /#herName\{[^}]*"Darkly Exchange"/); assert.match(h, /#drawer h3\{[^}]*"Darkly Exchange"/);
  assert.match(h, /#drawer \.setup summary\{[^}]*"Darkly Exchange"/);
  assert.match(s, /\.hersPane h2\{[^}]*"Darkly Exchange"/); assert.match(s, /\.hersWake \.clock\{[^}]*"Darkly Exchange"/);
  assert.match(s, /class="name">NESSARI<\/div>/); assert.match(s, /\.greet"\)\.textContent/);
  // reading text stays plain
  assert.doesNotMatch(s, /\.hersPane\{[^}]*Darkly/); assert.doesNotMatch(s, /\.note[^{]*\{[^}]*Darkly/); assert.doesNotMatch(read("public/core/core.css"), /\.hers\{[^}]*Darkly/);
  assert.match(read("server.js"), /"\.ttf": "font\/ttf"/);
  const her = read("app/src/com/darkly/nessari/Her.java");
  assert.match(her, /getIdentifier\(bold \? "darkly_exchange_bold" : "darkly_exchange", "font"/);
  assert.match(her, /wallpaper\(w, h, line, font\(c, false\), font\(c, true\)\)/);
  assert.match(read("app/src/com/darkly/nessari/Sheet.java"), /setTypeface\(Her\.font\(a, true\)\)/);
});
