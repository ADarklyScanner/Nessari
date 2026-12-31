// How much the offline brain is handed to read (server.js budgets), and the size it's started with.
// v1.71 handed it at least 2,900 tokens whatever the phone's speed, on a brain started twice as big: a slow or
// freshly restarted brain couldn't read that before the 3-minute limit, and every answer came back "I couldn't
// answer that one". These keep what she's handed within what the phone can read.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");

function budgetsAt(readSpeed) {
  const src = read("server.js").match(/function budgets\(nctx, maxTok\) \{[\s\S]*?\n\}/)[0];
  const ctx = { speed: { model: "m", basis: readSpeed }, brainModel: () => "m" };
  vm.runInNewContext(src + "\nthis.budgets = budgets;", ctx);
  return ctx.budgets;
}

test("a slow phone is handed only what it can read well inside the 3-minute limit", () => {
  for (const speed of [12, 20, 40]) {
    const { sys, chat } = budgetsAt(speed)(4096, 320);
    const seconds = (sys + chat) / speed;
    assert.ok(seconds <= 80, `at ${speed} tokens a second she'd read for ${Math.round(seconds)} s`);
  }
});

// v1.73: her speed is measured with the fast cores; with the camera, hearing and vision running, her phone was
// seen reading at a third of it (15 tokens a second against 43 measured). A cold read must still fit the limit.
test("even at a third of her measured speed, a full read fits inside the 3-minute limit", () => {
  for (const speed of [20, 43, 100, 200]) {
    const { sys, chat } = budgetsAt(speed)(4096, 220);
    const seconds = (sys + chat) / (speed / 3);
    assert.ok(seconds < 170, `measured at ${speed}, slowed to ${Math.round(speed / 3)}: ${Math.round(seconds)} s`);
  }
});

test("whatever the speed, notes, conversation and answer fit in the brain", () => {
  for (const speed of [6, 12, 40, 200]) {
    const { sys, chat } = budgetsAt(speed)(4096, 320);
    assert.ok(sys + chat + 320 + 64 <= 4096, `at ${speed}: ${sys} + ${chat}`);
  }
});

test("the offline brain is started at 4,096 everywhere", () => {
  assert.match(read("scripts/brain-loop.sh"), /-c 4096\)/);
  assert.match(read("brainhost.js"), /"-c", "4096"/);
  assert.match(read("scripts/robot-speed.sh"), /SAME=\(-c 4096\)/);
});

test("a used-up Gemini allowance tries the next model instead of giving up", () => {
  assert.match(read("server.js"), /!geminiBusy\(r\.status\) && r\.status !== 429/);
});
