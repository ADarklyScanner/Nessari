// What she does by herself, with no brain, for a sentence (extras.js offlineIntent): questions are answered, not acted out.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => "" : any), apply: () => any, construct: () => any });
const win = { Tricks: { list: () => ["reboot", "whats_missing", "possessed"], registerGame() {} }, Abilities: { songList: ["boot_up", "entertainer"] } };
win.window = win;
const base = { console, setTimeout: () => 0, setInterval: () => 0, Math, Date, JSON, RegExp, String, Number, Object, Array, Set, Map, Promise, Symbol, Boolean, Error, parseInt, parseFloat, isNaN };
const ctx = new Proxy(base, { has: () => true, get: (t, k) => (k in t ? t[k] : k in win ? win[k] : any) });
vm.runInNewContext(fs.readFileSync(new URL("../public/extras.js", import.meta.url), "utf8"), ctx);
const intent = s => win.Extras.offlineIntent(s)?.tool || null;

test("a question about her doesn't play a song or do a trick", () => {
  for (const s of ["What's missing from you", "Nessari, what's missing from you?", "What are you missing", "Why did you play that", "How do you do a trick"])
    assert.equal(intent(s), null, s);
  assert.equal(intent("I'm missing my keys"), null);         // ("missing" has "sing" in it)
});

test("plain requests still work", () => {
  assert.equal(intent("play a song"), "play_song");
  assert.equal(intent("sing me something"), "play_song");
  assert.equal(intent("do a trick"), "do_trick");
  assert.equal(intent("go dark"), "screen");
  assert.equal(intent("can you play rock paper scissors"), "play_game");
  assert.equal(intent("set a timer for 5 minutes"), "set_timer");
  assert.equal(intent("who am i"), "who_is_here");
});

test("switching cameras", () => {
  const which = s => win.Extras.offlineIntent(s)?.input?.which;
  for (const s of ["switch cameras", "flip the camera", "switch your camera"]) { assert.equal(intent(s), "switch_camera", s); assert.equal(which(s), "other", s); }
  assert.equal(which("use your back camera"), "back");
  assert.equal(which("switch to the rear camera"), "back");
  assert.equal(which("use the front camera"), "front");
  assert.notEqual(intent("turn the camera off"), "switch_camera");
});
