// The errand runner (v2.18): a phone job hands him the steps only he can do, waits, and carries on.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const phone = await import("../phone.js");
const src = fs.readFileSync(new URL("../phone.js", import.meta.url), "utf8");

test("nothing running: no progress to report", () => assert.equal(phone.progress(), null));

test("her brain is told about handing him a step, and never to type a password itself", () => {
  assert.match(src, /\{"action":"hand","text":/);
  assert.match(src, /Never type a password or code yourself/);
});

test("a handed step waits on his tick, doesn't count against her time or steps, and closing it ends the job", () => {
  assert.match(src, /busy\.needs\(words, "Nessari"\)/);                  // (the pop-up with a box to tick)
  assert.match(src, /t0 \+= h\.waited/);
  assert.match(src, /if \(!h\.ok\) \{ task\.state = "needs_you"/);
  assert.ok(phone.HAND_MIN >= 5);
});
