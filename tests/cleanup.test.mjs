// Builder leftovers cleaned up (v2.17): her memory as plain words, facts he can put right, nothing hidden showing.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { makeMemory, readSummary } from "../core-memory.js";
const read = f => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");

test("a summary the brain wrote in **bold** headings reads as summary and facts", () => {
  const r = readSummary("**SUMMARY** We talked about the robot's batteries. It went well.\n**FACTS**\n- He has a robot whose batteries need putting back in.\n- He likes trains.");
  assert.equal(r.summary, "We talked about the robot's batteries. It went well.");
  assert.deepEqual(r.facts, ["He has a robot whose batteries need putting back in.", "He likes trains."]);
  assert.equal(readSummary("### Summary: A short chat.\n### Facts:\nnone").summary, "A short chat.");
});

test("a fact can be put right, and stays the same fact", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mem-"));
  const M = makeMemory({ dir, writeAtomic: (f, s) => fs.writeFileSync(f, s) });
  const f = M.learn("He has a computer named Claude");
  const fixed = M.fix(f.id, "He talks to me through Claude, an AI");
  assert.equal(fixed.id, f.id); assert.equal(fixed.text, "He talks to me through Claude, an AI");
  assert.equal(M.fix(99999, "nope"), null); assert.equal(M.fix(f.id, " "), null);
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, "facts.json"), "utf8")).some(x => x.text.startsWith("He talks to me")));
});

test("the ⋯ panel: hidden means hidden, no stale robot-go advice, plain words for the private chat", () => {
  assert.match(read("public/core/core.css"), /\[hidden\]\{display:none!important\}/);
  assert.doesNotMatch(read("public/core/core.js"), /robot-go brings/);
  assert.doesNotMatch(read("public/core/index.html"), /Side chat|Keep it</);
  assert.match(read("public/core/core.js"), /\/api\/core\/fix/);
  assert.doesNotMatch(read("scripts/robot-go.sh"), /robot-brains.sh" get qwen/);
});
