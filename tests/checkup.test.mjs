// v2.09: her check-up (robot-doctor, which robot-send sends) says which offline brain he picked under ⋯, the one
// running, and the last time a picked brain wouldn't run. Run with a stand-in for her server's answer.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const doctor = fs.readFileSync(path.join(ROOT, "scripts/robot-doctor.sh"), "utf8");
const part = doctor.slice(doctor.indexOf("# --- offline brain choice"), doctor.indexOf("# --- end offline brain choice ---"));
const LLAMA = "Llama-3.2-3B-Instruct-abliterated.Q4_0.gguf", QWEN = "Huihui-Qwen3.5-4B-abliterated.Q4_K_S.gguf";
const list = [{ name: LLAMA, label: "Llama 3B" }, { name: QWEN, label: "Qwen 4B" }];

function checkup(answer, note) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-checkup-")), bin = path.join(home, "bin");
  fs.mkdirSync(path.join(home, "robot/data"), { recursive: true }); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "curl"), `#!/bin/sh\ncat <<'J'\n${answer ? JSON.stringify(answer) : ""}\nJ\n`, { mode: 0o755 });
  if (note) fs.writeFileSync(path.join(home, "robot/data/.brain-choice-note"), note + "\n");
  const script = `warn() { echo "! $1"; [ -n "$2" ] && echo "   → $2"; }\nDIR="$HOME/robot"\n${part}`;
  const r = spawnSync("bash", ["-c", script], { env: { ...process.env, HOME: home, PATH: bin + ":" + process.env.PATH }, encoding: "utf8" });
  fs.rmSync(home, { recursive: true, force: true });
  return r.stdout + r.stderr;
}

test("the check-up names the brain he picked and the others on the phone", () => {
  const out = checkup({ picked: QWEN, running: QWEN, list });
  assert.match(out, /offline brain: Qwen 4B, picked under ⋯ \(Llama 3B also on this phone\)/);
  assert.doesNotMatch(out, /still running|switch back/);
});
test("picked one brain while the other still runs: it says so, unless her app is still copying the new one", () => {
  assert.match(checkup({ picked: QWEN, running: LLAMA, list }), /! You picked Qwen 4B, but her brain is still running Llama 3B/);
  const copying = checkup({ picked: QWEN, running: LLAMA, list, copying: { name: QWEN, got: 512, of: 2048 } });
  assert.match(copying, /her app is still getting Qwen 4B ready: 25% copied/);
  assert.doesNotMatch(copying, /You picked/);
});
test("only one brain on the phone, and the last time a pick went back by itself", () => {
  const out = checkup({ picked: LLAMA, running: LLAMA, list: list.slice(0, 1) }, "Qwen 4B wouldn't run on this phone (failed to allocate buffer), so she's back on Llama 3B");
  assert.match(out, /offline brain: Llama 3B \(the only one on this phone\)/);
  assert.match(out, /last switch back \([^)]*\): Qwen 4B wouldn't run on this phone \(failed to allocate buffer\), so she's back on Llama 3B/);
});
test("her server not answering: the check-up carries on without a line about it", () => {
  assert.equal(checkup(null).trim(), "");
});
