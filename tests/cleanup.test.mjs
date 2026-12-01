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

test("an update doesn't tell him to restart her (it already does), and Qwen isn't offered", () => {
  const inst = read("install.sh");
  assert.doesNotMatch(inst, /qwen/i);
  assert.match(inst, /--quick" \] && export NESSARI_QUICK=1/);
  for (const f of ["scripts/robot-vision-download.sh", "scripts/robot-hearing-setup.sh"]) {
    const s = read(f);
    assert.match(s, /NESSARI_QUICK/, f);
    for (const line of s.split("\n").filter(l => /robot-stop; robot/.test(l))) assert.match(line, /NESSARI_QUICK|else/, f);
  }
});

test("robot-update says when her app is newer than the one on the phone, but not inside robot-go", () => {
  const up = read("scripts/robot-update.sh"), go = read("scripts/robot-go.sh");
  assert.match(up, /app\/version/); assert.match(up, /\.app-version/); assert.match(up, /robot-app/);
  assert.match(up, /NESSARI_GO/); assert.match(go, /export NESSARI_GO=1/);
  assert.ok(go.indexOf("export NESSARI_GO=1") < go.indexOf("robot-update.sh"));
  assert.match(read("app/src/com/darkly/nessari/Pip.java"), /&app=" \+ MainActivity\.VERSION/);
  assert.match(read("claude-link.js"), /app: busy\.appVersion\(\)/);
});

test("robot-dedicate never switches off the Samsung camera, Expert RAW or what they need, and puts back any it did", () => {
  const s = read("scripts/robot-dedicate.sh");
  const keep = s.match(/CAMERA_KEEP="([^"]+)"/)[1].split(/\s+/);
  for (const k of ["com.sec.android.app.camera", "com.samsung.android.app.galaxyraw", "com.samsung.android.singletake.service"]) assert.ok(keep.includes(k), k);
  assert.ok(s.indexOf("CAMERA_KEEP=") < s.indexOf("pm disable-user"), "the guard runs before anything is switched off");
  assert.match(s, /pm enable "\$k"/);
  assert.match(read("phone.js"), /"expert raw": "com\.samsung\.android\.app\.galaxyraw"/);
});
