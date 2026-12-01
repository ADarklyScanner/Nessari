// What she's doing and what she needs from him (busy.js), for her app's pop-up over other apps (Pip.java, app 2.2).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.ROBOT_CLAUDE_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nessari-busy-")), ".robot-claude");
const busy = await import("../busy.js");
const link = await import("../claude-link.js");

test("work shows while it runs, newest on top, and is gone when it ends", async () => {
  const g0 = busy.now().gen;
  const end1 = busy.begin("Thinking", "think");
  const seen = busy.wait(busy.now().gen, 2000);                  // her app's long look, answered when something changes
  const end2 = busy.begin("Claude is tapping", "claude");
  assert.equal((await seen).work.words, "Claude is tapping");
  assert.equal(busy.now().work.more, 1);
  end2(); assert.equal(busy.now().work.words, "Thinking");
  end1(); end1(); assert.equal(busy.now().work, null, "ending twice is harmless");
  assert.ok(busy.now().gen > g0);
  await assert.rejects(busy.during("Using the phone", "phone", async () => { assert.equal(busy.now().work.words, "Using the phone"); throw new Error("x"); }));
  assert.equal(busy.now().work, null, "a job that fails still clears");
});

test("a need stays until it's cleared, by its own id or by him", async () => {
  const id = busy.needs("Take a screenshot and send it to Claude", "Claude");
  assert.equal(busy.now().need.words, "Take a screenshot and send it to Claude");
  assert.equal(busy.done(id + 99), false, "someone else's id clears nothing");
  assert.equal(busy.done(id), true); assert.equal(busy.now().need, null);
  assert.throws(() => busy.needs("  "), /Nothing/);
  const t0 = Date.now(), r = await busy.wait(busy.now().gen, 150);
  assert.ok(Date.now() - t0 >= 100 && r.need === null, "nothing changed: answered when the wait runs out");
});

test("Claude's link: what he's doing in a few words, and a needs-you notice he can raise and clear", async () => {
  assert.equal(link.doing("phone_open_app", { app: "YouTube" }), "Claude is opening YouTube");
  assert.match(link.doing("phone_type", { text: "a".repeat(80) }), /^Claude is typing "a+…"$/);
  assert.equal(link.doing("mystery"), "Claude is using the phone");
  const r = await link.run("phone_needs_you", { text: "Type robot-update in Termux" });
  assert.equal(busy.now().need.from, "Claude"); assert.equal(busy.now().need.id, r.id);
  assert.match(r.shown, /isn't showing pop-ups/, "her app hasn't looked yet, so Claude is told he may not see it");
  busy.shownBy("overlay");
  assert.match((await link.run("phone_needs_you", { text: "Send the screenshot" })).shown, /over whatever app/);
  assert.match(await link.run("phone_needs_you", { done: true }), /Cleared/);
  assert.equal(busy.now().need, null);
  await assert.rejects(link.run("phone_needs_you", {}), /Nothing to ask/);
});

test("waiting for his yes shows as a need, and goes when he answers", async () => {
  let during = null;
  link._setAsk(async () => { during = busy.now().need; return false; });
  assert.match(await link.run("phone_task", { goal: "send mom a text" }), /said no/);
  assert.match(during.words, /yes/); assert.equal(busy.now().need, null);
});

test("his done box: ticking it tells whoever asked, and the ✕ says he didn't", async () => {
  busy.shownBy("overlay", true);
  const r = await link.run("phone_needs_you", { text: "Send Claude a screenshot" });
  assert.equal(busy.now().need.tick, true, "a needs-you pop-up has the box");
  assert.match(r.then, /ticks its box/);
  assert.equal((await link.run("phone_needs_you", { id: r.id, check: true })).state, "up");
  const waiting = link.run("phone_needs_you", { id: r.id, check: true, wait: 5 });
  setTimeout(() => busy.done(r.id, "done"), 50);                 // (he ticks it on the phone)
  const w = await waiting;
  assert.equal(w.state, "done"); assert.equal(w.said, "He ticked it: done.");
  const r2 = await link.run("phone_needs_you", { text: "Type robot-update in Termux" });
  busy.done(r2.id, "dismissed");
  assert.match((await link.run("phone_needs_you", { id: r2.id, check: true })).said, /without ticking done/);
  const a = busy.needs("one"), b = busy.needs("two");
  assert.equal(busy.outcome(a), "replaced"); busy.done(b);
  assert.equal(busy.outcome(b), "cleared");
  assert.equal(busy.outcome(99999), "unknown");
  link._setAsk(async () => { assert.equal(busy.now().need.tick, false, "his yes is asked on the screen: no box"); return false; });
  await link.run("phone_task", { goal: "send mom a text" });
});

test("her notification's one short line says what's going on (v2.17)", async () => {
  const b = await import("../busy.js");
  assert.equal(b.line({ work: { words: "Claude is looking at the screen" } }), "Looking at the screen");
  assert.equal(b.line({ work: { words: "Using the phone: open Organic Maps and find coffee" } }), "Opening Organic Maps");
  assert.equal(b.line({ work: { words: "Using the phone: maps please" } }), "Using the phone");
  assert.equal(b.line({ work: { words: "Thinking" } }), "Thinking");
  assert.match(b.line({ need: { words: "tick when you have opened Termux and typed robot-dedicate please" } }), /^Waiting on you: tick when .*…$/);
  assert.ok(b.line({ need: { words: "x".repeat(200) } }).length <= 44);
  assert.equal(b.line({}, "Listening"), "Listening");
  b.setIdle(() => "Listening");
  assert.equal(b.now().line, b.now().need ? b.now().line : b.now().work ? b.now().line : "Listening");
});

test("her app says its own version with each look, and only a version is kept (v2.17, app 2.6)", () => {
  busy.shownBy("overlay", true, "2.6");
  assert.equal(busy.appVersion(), "2.6");
  busy.shownBy("overlay", true, "<b>nope</b>");
  assert.equal(busy.appVersion(), null);
  busy.shownBy("overlay", true);                  // (an app older than 2.6 says nothing)
  assert.equal(busy.appVersion(), null);
});
