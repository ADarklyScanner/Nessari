// She knows what she said and did herself (v1.33): lines said outside a chat turn reach her chat, and what she did on
// her screen by herself (pastimes, face effects, hands, looks, the camera, the car) goes to her brain.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read = f => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => "" : any), apply: () => any, construct: () => any });
const base = { console, setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, Math, Date, JSON, RegExp, String, Number, Object, Array, Set, Map, Promise, Symbol, Boolean, Error, parseInt, parseFloat, isNaN, Infinity };

// keepOwnLine, cut out of app.js and run with a stand-in chat
function ownLines() {
  const src = read("public/app.js"), start = src.indexOf("let turnAside"), end = src.indexOf("window.keepOwnLine = keepOwnLine;");
  assert.ok(start > 0 && end > start, "keepOwnLine is in app.js");
  const env = { ...base, HISTORY_MAX: 240, HISTORY_KEEP: 200, history: [], busy: false, busyIsAuto: false, turnSaid: "", saved: 0, saveConversation() { env.saved++; } };
  vm.runInNewContext(src.slice(start, end) + "\nthis.keep = keepOwnLine; this.aside = () => turnAside;", env);
  return env;
}

test("a line she says by herself goes into her chat, with why", () => {
  const e = ownLines();
  e.history.push({ role: "user", content: "Made $38 an hour" }, { role: "assistant", content: "It does sound good." });
  e.keep("Bye, then.", "you reacted on your own, at once, to this: he walked away");
  assert.deepEqual(e.history.slice(-2).map(m => [m.role, m.content]), [["user", "(you reacted on your own, at once, to this: he walked away)"], ["assistant", "Bye, then."]]);
  assert.equal(e.history[2].auto, true);
  assert.ok(e.saved);
});

test("a line ask() already kept is not kept twice", () => {
  const e = ownLines();
  e.history.push({ role: "user", content: "hi" }, { role: "assistant", content: "Hello there." });
  e.keep("Hello there.");
  assert.equal(e.history.length, 2);
});

test("lines close together with no reason share one entry", () => {
  const e = ownLines();
  e.keep("Ding."); e.keep("Your timer is done.");
  assert.equal(e.history.length, 2);
  assert.equal(e.history[1].content, "Ding. Your timer is done.");
});

test("said in the middle of answering him: kept with that answer, not before his question", () => {
  const e = ownLines();
  e.busy = true; e.turnSaid = "what's the weather";
  e.keep("Let me look.");
  assert.equal(e.history.length, 0);
  assert.equal(e.aside(), "Let me look.");
});

test("every bot line in Chat goes through keepOwnLine, except the saved chat shown again on load", () => {
  const src = read("public/app.js");
  assert.match(src, /function transcriptLine\(who, text, \{ keep = true, why = "" \} = \{\}\) \{\n  if \(who === "bot" && keep\) keepOwnLine\(text, why\);/);
  assert.match(src, /transcriptLine\(m\.auto \? "act" : m\.role === "user" \? "me" : "bot", m\.content, \{ keep: false \}\)/);
  assert.match(src, /content: \(turnAside \? turnAside \+ " " : ""\) \+ reply/);
});

// mind.js with a stand-in Behaviors log
function mind(log) {
  const raw = { Behaviors: { log } }, win = new Proxy(raw, { get: (t, k) => (k in t ? t[k] : any) }); raw.window = win;
  const ctx = new Proxy({ ...base, performance: { now: () => Date.now() }, localStorage: { getItem: () => null, setItem() {} } },
    { has: () => true, get: (t, k) => (k in t ? t[k] : k in win ? win[k] : any) });
  vm.runInNewContext(read("public/mind.js"), ctx);
  return win.Mind;
}

test("what she did on her screen reaches her brain in plain words", () => {
  const now = Date.now();
  const M = mind([
    { t: now - 120000, name: "figure:jump_rope", detail: "" },
    { t: now - 60000, name: "listen:nod", detail: "" },               // (noise: not told)
    { t: now - 50000, name: "effect:disco", detail: "" },
    { t: now - 20000, name: "pastime:tarot", detail: "The Moon" }
  ]);
  const full = M.context();
  assert.match(full, /What you did yourself lately/);
  assert.match(full, /your figure did: jump rope/);
  assert.match(full, /a face effect: disco/);
  assert.match(full, /pastime: tarot \(The Moon\)/);
  assert.doesNotMatch(full, /nod/);
});

test("the offline brain hears about it only when it's fresh or he asks", () => {
  const now = Date.now();
  const M = mind([{ t: now - 5 * 60000, name: "figure:juggle", detail: "" }]);
  assert.doesNotMatch(M.context(true, 900), /juggle/, "five minutes old and he didn't ask: left out");
  M.onUserSaid("what was that animation you did");
  assert.match(M.context(true, 900), /You did this yourself: .*your figure did: juggle/);
});

test("every Azazel pastime of her figure says what it looks like", () => {
  const src = read("public/stick.js"), acts = [...new Set([...src.matchAll(/^    (azazel_[a-z]+): \{/gm)].map(m => m[1]))];
  const words = src.slice(src.indexOf("const AZ_WORDS"), src.indexOf("};", src.indexOf("const AZ_WORDS")));
  assert.ok(acts.length >= 10);
  for (const a of acts) assert.match(words, new RegExp(`\\b${a}: "`), a);
});
