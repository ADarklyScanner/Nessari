// Her brain moving from Termux back into her app: never in the middle of an answer.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-host-"));
const data = path.join(home, "data");
fs.mkdirSync(path.join(data, "logs"), { recursive: true });
fs.mkdirSync(path.join(home, "models"));
process.env.HOME = home;

const prog = path.join(home, "llama-server");                    // a stand-in brain program (only its --help is read)
fs.writeFileSync(prog, "#!/bin/sh\necho usage\n", { mode: 0o755 });
fs.writeFileSync(path.join(data, ".brain-program"), prog + "\n");
const model = path.join(home, "models", "brain.gguf");
fs.writeFileSync(model, ""); fs.truncateSync(model, 60 * 1024 * 1024);

const host = await import("../brainhost.js");
let busy = false;
const said = [];
host.init({ dataDir: data, log: e => said.push(e.detail), config: () => ({}), tuning: () => false, busy: () => busy });

async function report() {
  const body = `v 1.6\nprogram 1\nstate idle\nhave ${60 * 1024 * 1024} brain.gguf\n`;
  const req = { method: "POST", async *[Symbol.asyncIterator]() { yield body; } };
  let out = "";
  const res = { writeHead() {}, end(t) { out = t; } };
  await host.handle(req, res, new URL("http://x/api/brain/host"), () => {});
  return out;
}

test("the Termux brain is left alone while it answers, and handed over after", async () => {
  // a Termux brain: a process whose command line says llama, with its pid where brain-loop writes it
  const brain = spawn("bash", ["-c", "exec -a llama-server sleep 30"], { stdio: "ignore" });
  await new Promise(r => setTimeout(r, 200));
  fs.writeFileSync(path.join(data, ".brain-pid"), String(brain.pid));
  const gone = new Promise(r => brain.on("exit", r));
  try {
    busy = true;
    const during = await report();
    assert.match(during, /^run 0$/m);
    assert.doesNotMatch(during, /^run 1$/m);
    assert.equal(brain.exitCode, null, "still answering, so still running");
    assert.ok(fs.existsSync(path.join(data, ".brain-pid")));
    assert.ok(said.some(s => /once the answer it is giving is done/.test(s)));

    busy = false;
    const after = await report();
    assert.match(after, /^run 1$/m);
    assert.ok(await Promise.race([gone.then(() => true), new Promise(r => setTimeout(() => r(false), 3000))]), "the Termux brain was stopped");
    assert.ok(said.some(s => /moving from Termux into her own app/.test(s)));
  } finally { try { brain.kill("SIGKILL"); } catch {} }
});

test("while the car is driven her brain rests in her app (and Termux keeps out); a question wakes it", async () => {
  busy = false;
  assert.match(await report(), /^run 1$/m);
  assert.equal(host.setRest(true), true); assert.equal(host.resting(), true);
  const out = await report();
  assert.match(out, /^run 0$/m); assert.doesNotMatch(out, /^run 1$/m);
  assert.equal(host.active(), true, "her app still has it, so Termux doesn't start one");
  busy = true; assert.match(await report(), /^run 1$/m, "not in the middle of an answer"); busy = false;
  assert.equal(host.wake(), true); assert.equal(host.resting(), false);
  assert.match(await report(), /^run 1$/m, "woken for a question");
  assert.equal(host.setRest(true), false, "still woken while the car goes on");
  host.setRest(false); assert.equal(host.wake(), false, "nothing to wake when not resting");
  assert.match(await report(), /^run 1$/m);
});
