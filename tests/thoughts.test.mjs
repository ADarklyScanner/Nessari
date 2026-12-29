import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeThoughts } from "../thoughts.js";

test("she looks back at her answers, then at how she looks back", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "th-")), "t.json"), T = makeThoughts({ file, writeAtomic: fs.writeFileSync, now: (() => { let t = 0; return () => ++t; })() });
  assert.equal(T.about(), "");
  for (let i = 0; i < 6; i++) { T.add({ said: "hi " + i, handed: "nothing", answer: "Cyan is nice." }); assert.ok(T.record(T.next(), "WENT ON: nothing, I guessed\nDIFFERENT: say I don't know")); }
  const h = T.next(); assert.equal(h.kind, "habit");
  assert.ok(T.record(h, "I guess when I should ask."));
  assert.equal(T.next(), undefined);
  assert.match(makeThoughts({ file, writeAtomic: fs.writeFileSync }).about(), /hi 5.*went on: nothing.*habit.*guess/);
});
