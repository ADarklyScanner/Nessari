// v2.07: picking her offline brain (Llama 3B or Qwen 4B) in ⋯, going back by herself when the new one won't run,
// and Qwen told not to think out loud.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-brains-"));
const data = path.join(home, "data"), models = path.join(home, "models");
fs.mkdirSync(path.join(data, "logs"), { recursive: true }); fs.mkdirSync(models);
process.env.HOME = home;
const LLAMA = "Llama-3.2-3B-Instruct-abliterated.Q4_0.gguf", QWEN = "Huihui-Qwen3.5-4B-abliterated.Q4_K_S.gguf";
const sparse = (name, mb) => { const f = path.join(models, name); fs.writeFileSync(f, ""); fs.truncateSync(f, mb * 1024 * 1024); return f; };
sparse(LLAMA, 60); sparse(QWEN, 80);
fs.writeFileSync(path.join(data, ".brain-model"), path.join(models, LLAMA) + "\n");
const prog = path.join(home, "llama-server");                          // a stand-in brain program: only its --help is read
fs.writeFileSync(prog, "#!/bin/sh\necho '--jinja  --reasoning-budget N  --ubatch-size'\n", { mode: 0o755 });
fs.writeFileSync(path.join(data, ".brain-program"), prog + "\n");

const host = await import("../brainhost.js");
let config = { localModel: path.join(models, LLAMA) };
const said = [];
host.init({ dataDir: data, log: e => said.push(e.detail), config: () => config, tuning: () => false, busy: () => false,
  choose: f => { config = { ...config, localModel: f }; } });

async function report(extra = "") {
  const have = fs.readdirSync(models).map(n => `have ${fs.statSync(path.join(models, n)).size} ${n}`).join("\n");
  const body = `v 2.0\nprogram 1\nstate idle\n${have}\n${extra}`;
  const req = { method: "POST", async *[Symbol.asyncIterator]() { yield body; } };
  let out = ""; const res = { writeHead() {}, end(t) { out = t; } };
  await host.handle(req, res, new URL("http://x/api/brain/host"), () => {});
  return out;
}

test("each brain gets a plain name", () => {
  assert.equal(host.label(LLAMA), "Llama 3B");
  assert.equal(host.label(QWEN), "Qwen 4B");
  assert.equal(host.label("Meta-Llama-3.1-8B-Instruct-abliterated.Q4_0.gguf"), "Llama 8B");
  assert.equal(host.label("/x/models/gemma-3-1b-it.Q4_K_M.gguf"), "Gemma 1B");
});

test("Qwen's thinking out loud never reaches her words, however it is split up", () => {
  const run = parts => { const f = host.thinkStripper(); let s = ""; for (const p of parts) s += f(p); return s + f(null); };
  assert.equal(run(["<think>\nhm, he", " sounds tired</think>\n\nRough", " day?"]), "Rough day?");
  assert.equal(run(["<thi", "nk>x</th", "ink>Hi."]), "Hi.");
  assert.equal(run(["No thinking here, ", "just words < and > signs."]), "No thinking here, just words < and > signs.");
  assert.equal(run(["Ends on a <"]), "Ends on a <", "a lone < at the end is still said");
});

test("both brains are listed, and Llama stays picked until he picks Qwen", async () => {
  const b = host.brains();
  assert.deepEqual(b.list.map(m => m.label).sort(), ["Llama 3B", "Qwen 4B"]);
  assert.equal(b.picked, LLAMA);
  const out = await report();
  assert.match(out, /^arg -m$/m); assert.match(out, new RegExp(`^arg \\{file:${LLAMA.replace(/\./g, "\\.")}\\}$`, "m"));
  assert.doesNotMatch(out, /^arg --jinja$/m, "Llama is started exactly as before");
});

test("picking Qwen: her app is told to start Qwen, with its own chat format and no thinking out loud", async () => {
  assert.equal(host.pick("not-a-brain.gguf"), "that brain isn't on this phone");
  assert.equal(host.pick(QWEN), "");
  assert.equal(path.basename(config.localModel), QWEN);
  assert.equal(path.basename(fs.readFileSync(path.join(data, ".brain-choice-prev"), "utf8").trim()), LLAMA, "the one before is kept, to go back to");
  const out = await report();
  assert.match(out, new RegExp(`^arg \\{file:${QWEN.replace(/\./g, "\\.")}\\}$`, "m"));
  assert.match(out, /^arg --jinja$/m);
  assert.match(out, /^arg --reasoning-budget\narg 0$/m);
  assert.ok(said.some(s => /he picked Qwen 4B .*it was Llama 3B/.test(s)));
});

test("Qwen keeps dying on this phone: she goes back to Llama by herself, and says why", async () => {
  const out = await report("exits 2 2 137 3\nlog 0.1 E failed to allocate buffer\n");
  assert.match(out, /^run 0$/m);
  assert.equal(path.basename(config.localModel), LLAMA);
  assert.equal(fs.existsSync(path.join(data, ".brain-choice-prev")), false);
  const b = host.brains();
  assert.equal(b.picked, LLAMA);
  assert.match(b.note, /^Qwen 4B wouldn't run on this phone \(failed to allocate buffer\), so she's back on Llama 3B$/);
  assert.match(await report(), /^run 1$/m, "and Llama runs again in her app, not handed to Termux for half an hour");
});

test("her server: the list for ⋯, and a pick written where Termux reads it too", async () => {
  const H = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-brains-srv-")), D = path.join(H, "data"), M = path.join(H, "models");
  fs.mkdirSync(D, { recursive: true }); fs.mkdirSync(M);
  for (const [n, mb] of [[LLAMA, 60], [QWEN, 80]]) { const f = path.join(M, n); fs.writeFileSync(f, ""); fs.truncateSync(f, mb * 1024 * 1024); }
  const brain = http.createServer((q, s) => s.end(q.url === "/health" ? '{"status":"ok"}' : "{}"));
  await new Promise(r => brain.listen(0, "127.0.0.1", r));
  fs.writeFileSync(path.join(D, "config.json"), JSON.stringify({ localUrl: `http://127.0.0.1:${brain.address().port}`, whisperUrl: "http://127.0.0.1:9", localModel: path.join(M, LLAMA) }));
  fs.writeFileSync(path.join(D, ".brain-model"), path.join(M, LLAMA) + "\n");
  const PORT = 30000 + Math.floor(Math.random() * 20000), BASE = `http://127.0.0.1:${PORT}`;
  const env = { ...process.env, HOME: H, ROBOT_DATA: D, PORT: String(PORT) }; delete env.ANTHROPIC_API_KEY; delete env.GEMINI_API_KEY; delete env.NESSARI_HOST;
  const srv = spawn(process.execPath, [path.join(ROOT, "server.js")], { env, stdio: "ignore" });
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(BASE + "/api/status"); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
    let b = await (await fetch(BASE + "/api/brain/models")).json();
    assert.deepEqual(b.list.map(m => m.label), ["Llama 3B", "Qwen 4B"]);
    assert.equal(b.picked, LLAMA); assert.equal(b.ready, true);
    const bad = await fetch(BASE + "/api/brain/model", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "../.robot-key" }) });
    assert.equal(bad.status, 400);
    const ok = await (await fetch(BASE + "/api/brain/model", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: QWEN }) })).json();
    assert.equal(ok.picked, QWEN);
    const cfg = JSON.parse(fs.readFileSync(path.join(D, "config.json"), "utf8"));
    assert.equal(cfg.localModel, path.join(M, QWEN), "config.json, where Termux's brain loop reads it");
    assert.ok(cfg.localUrl, "nothing else in config.json was lost");
    b = await (await fetch(BASE + "/api/brain/models")).json();
    assert.equal(b.ready, false, "not ready until Qwen is the one running");
  } finally { srv.kill(); brain.close(); fs.rmSync(H, { recursive: true, force: true }); }
});

test("the new screen has the Offline brain choice, tucked in ⋯", () => {
  const html = fs.readFileSync(path.join(ROOT, "public/core/index.html"), "utf8");
  const panel = html.slice(html.indexOf('<aside id="panel"'), html.indexOf("</aside>"));
  assert.match(panel, /id="modelRow" hidden><span>Offline brain<\/span><select id="brainModel">/);
});

test("brains: lorablated is a brain, a lora add-on is not, and each shows its full name and folder", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "names-")), models = path.join(home, "models"), old = process.env.HOME;
  fs.mkdirSync(path.join(home, "data"), { recursive: true }); fs.mkdirSync(models);
  for (const n of ["Darkest-muse-v1-lorablated-v2.i1-Q6_K.gguf", "nessari-lora.gguf"]) { fs.writeFileSync(path.join(models, n), ""); fs.truncateSync(path.join(models, n), 60 * 1024 * 1024); }
  process.env.HOME = home;
  try {
    const host = await import("../brainhost.js");
    host.init({ dataDir: path.join(home, "data"), config: () => ({}), log: () => {} });
    assert.deepEqual(host.brains().list.map(m => [m.name, m.folder, m.mb]), [["Darkest-muse-v1-lorablated-v2.i1-Q6_K.gguf", "~/models", 60]]);
  } finally { process.env.HOME = old; fs.rmSync(home, { recursive: true, force: true }); }
});
