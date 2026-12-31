// Her server run the way her phone is set up right now (Nov 21): no Gemini key, two Claude keys that both fail
// (the first is rejected, the second is out of credit), and only the offline brain left, measured at 43 tokens a
// second. Pretend Claude and a pretend offline brain stand in for the real ones; nothing here needs the phone,
// the internet or a real key.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const listen = handler => new Promise(r => { const s = http.createServer(handler); s.listen(0, "127.0.0.1", () => r(s)); });
const portOf = s => s.address().port;
const readAll = req => new Promise(r => { const b = []; req.on("data", c => b.push(c)); req.on("end", () => r(Buffer.concat(b).toString())); });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const MODEL = "Llama-3.2-3B-Instruct-abliterated.Q4_0.gguf";
const REJECTED = "sk-ant-api03-" + "a".repeat(40), BROKE = "sk-ant-api03-" + "b".repeat(40), GOOD = "sk-ant-api03-" + "c".repeat(40);

// pretend Claude: the first key is rejected, the second has no credit, a third (added later) works
const claude = { calls: [] };
const claudeServer = await listen(async (req, res) => {
  await readAll(req);
  const key = req.headers["x-api-key"]; claude.calls.push(key);
  res.setHeader("content-type", "application/json");
  if (key === REJECTED) { res.statusCode = 401; return res.end('{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}'); }
  if (key === BROKE) { res.statusCode = 400; return res.end('{"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}'); }
  res.end('{"content":[{"type":"text","text":"Hey."}],"stop_reason":"end_turn"}');
});
// pretend offline brain: keeps what it was handed, reads at 43 tokens a second like her phone did
const brain = { asked: [] };
const brainServer = await listen(async (req, res) => {
  const body = await readAll(req);
  if (req.url === "/health") return res.end('{"status":"ok"}');
  res.setHeader("content-type", "application/json");
  if (req.url.startsWith("/v1/chat/completions")) {
    brain.asked.push(JSON.parse(body));
    return res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "Hey you." } }], timings: { prompt_n: 400, prompt_per_second: 43, predicted_n: 8, predicted_per_second: 10.3 } }));
  }
  if (req.url.startsWith("/props")) return res.end(JSON.stringify({ default_generation_settings: { n_ctx: 4096 }, n_ctx: 4096 }));
  res.end("{}");
});

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-phone-")), DATA = path.join(HOME, "data");
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, "config.json"), JSON.stringify({ localUrl: `http://127.0.0.1:${portOf(brainServer)}`, whisperUrl: "http://127.0.0.1:9" }));
fs.writeFileSync(path.join(DATA, ".brain-model"), MODEL + "\n");
fs.writeFileSync(path.join(DATA, ".brain-speed.json"), JSON.stringify({ read: 43, write: 10.3, basis: 43, model: MODEL }));
fs.writeFileSync(path.join(HOME, ".robot-key"), REJECTED + "\n" + BROKE + "\n");            // (and no ~/.robot-gemini-key)

let server, BASE, output = "";
async function start() {
  const PORT = 30000 + Math.floor(Math.random() * 20000); BASE = `http://127.0.0.1:${PORT}`;
  const env = { ...process.env, HOME, ROBOT_DATA: DATA, PORT: String(PORT), ROBOT_CLAUDE_URL: `http://127.0.0.1:${portOf(claudeServer)}/v1/messages`, ROBOT_GEMINI_URL: "http://127.0.0.1:9/none" };
  delete env.ANTHROPIC_API_KEY; delete env.GEMINI_API_KEY;
  server = spawn(process.execPath, [path.join(ROOT, "server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.on("data", d => { output += d; }); server.stderr.on("data", d => { output += d; });
  for (let i = 0; i < 100; i++) { try { await fetch(BASE + "/api/status"); return; } catch { await sleep(100); } }
}
const stop = () => new Promise(r => { server.once("exit", r); server.kill(); });
const status = async () => (await fetch(BASE + "/api/status")).json();
const askClaude = () => fetch(BASE + "/api/claude", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content: "Hello" }] }) });
await start();
test.after(async () => { await stop(); claudeServer.close(); brainServer.close(); fs.rmSync(HOME, { recursive: true, force: true }); });

test("a rejected key and an out-of-credit key are each tried once, then left to rest", async () => {
  assert.equal((await status()).hasKey, true, output);
  claude.calls.length = 0;
  assert.equal((await askClaude()).status, 400);
  assert.deepEqual(claude.calls, [REJECTED, BROKE], "the first hello tries both, as before");
  const log = fs.readFileSync(path.join(DATA, "logs", "robot-log.jsonl"), "utf8");
  assert.match(log, /Claude key #1 was rejected: not trying it again for 24 hours/);
  assert.match(log, /Claude key #2 was out of credit: not trying it again for 6 hours/);
  assert.doesNotMatch(fs.readFileSync(path.join(DATA, ".claude-rest.json"), "utf8"), /sk-ant/, "only a fingerprint of a key is kept, never the key");
});

test("after that, hello doesn't wait on Claude: her page is told there's no working key", async () => {
  claude.calls.length = 0;
  const t0 = Date.now(), r = await askClaude();
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /rejected or is out of credit/);
  assert.equal(claude.calls.length, 0, "no call went out");
  assert.ok(Date.now() - t0 < 1000);
  const s = await status();
  assert.equal(s.hasKey, false, "so her page skips Claude and goes straight to the offline brain");
  assert.equal(s.claudeKeysResting, 2);
});

test("the rest is remembered when her server is restarted (Android restarts it often)", async () => {
  await stop(); await start();
  const s = await status();
  assert.equal(s.hasKey, false, output);
  claude.calls.length = 0; await askClaude();
  assert.equal(claude.calls.length, 0);
});

test("a new key put in ~/.robot-key is tried at once", async () => {
  fs.writeFileSync(path.join(HOME, ".robot-key"), REJECTED + "\n" + BROKE + "\n" + GOOD + "\n");
  assert.equal((await status()).hasKey, true);
  claude.calls.length = 0;
  const r = await askClaude();
  assert.equal(r.status, 200);
  assert.deepEqual(claude.calls, [GOOD], "the resting keys are skipped");
  fs.writeFileSync(path.join(HOME, ".robot-key"), REJECTED + "\n" + BROKE + "\n");
});

test("the offline brain is handed little enough to read in time, even with Android slowing it to a third", async () => {
  // A long memory and a long conversation, as she has after v1.71's bigger memory.
  const notes = ("She remembers that he likes bass-heavy music and builds things in the garage. ").repeat(400);
  const history = [];
  for (let i = 0; i < 80; i++) history.push({ role: i % 2 ? "assistant" : "user", content: "Here is a fairly long line of conversation that goes on for a while, number " + i + ". ".repeat(20) });
  brain.asked.length = 0;
  const r = await fetch(BASE + "/api/local", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "system", content: notes }, ...history, { role: "user", content: "Hello" }], max_tokens: 220 }) });
  assert.equal(r.status, 200, output);
  const sent = brain.asked.at(-1).messages, chars = sent.reduce((a, m) => a + String(m.content).length, 0);
  const tokens = chars / 3.2;                                     // (the server's own estimate: about 3.2 letters a token)
  assert.ok(tokens <= 2300, `handed about ${Math.round(tokens)} tokens (v1.72 handed about 3,700)`);
  assert.ok(tokens / (43 / 3) < 170, `at a third of 43 tokens a second that's ${Math.round(tokens / (43 / 3))} s, past the 3-minute limit`);
  assert.equal(sent.at(-1).content.includes("Hello"), true, "his hello is always in it");
});
