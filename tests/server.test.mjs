// Her server (server.js), run for real on a spare port with its own empty data folder, a pretend offline brain and a
// pretend hearing program. Nothing here needs the phone, the internet or a key.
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
const readAll = req => new Promise(r => { const b = []; req.on("data", c => b.push(c)); req.on("end", () => r(Buffer.concat(b))); });

// the pretend offline brain: answers everything, except that it drops the first connection that asks "drop me"
const brain = { asked: [], dropped: 0 };
const brainServer = await listen(async (req, res) => {
  const body = (await readAll(req)).toString();
  if (req.url === "/health") return res.end('{"status":"ok"}');
  if (req.url.startsWith("/v1/chat/completions")) {
    brain.asked.push(body);
    if (body.includes("drop me") && !brain.dropped) { brain.dropped = 1; return req.socket.destroy(); }
    res.setHeader("content-type", "application/json");
    return res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "Fine, thanks." } }], timings: { prompt_n: 10, prompt_ms: 100, predicted_n: 3, predicted_ms: 100 } }));
  }
  res.setHeader("content-type", "application/json"); res.end("{}");
});
// the pretend hearing program (whisper-server): says back whatever the test sets
const hearing = { say: "", forms: [] };
const hearingServer = await listen(async (req, res) => {
  const body = (await readAll(req)).toString("latin1");
  if (req.url === "/health") return res.end('{"status":"ok"}');
  hearing.forms.push(body);
  res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ text: hearing.say }));
});

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-test-")), DATA = path.join(HOME, "data");
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, "config.json"), JSON.stringify({ localUrl: `http://127.0.0.1:${portOf(brainServer)}`, whisperUrl: `http://127.0.0.1:${portOf(hearingServer)}` }));
const PORT = 30000 + Math.floor(Math.random() * 20000), BASE = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, HOME, ROBOT_DATA: DATA, PORT: String(PORT), ROBOT_CLAUDE_URL: "http://127.0.0.1:9/none", ROBOT_GEMINI_URL: "http://127.0.0.1:9/none" };
delete env.ANTHROPIC_API_KEY; delete env.GEMINI_API_KEY;
const server = spawn(process.execPath, [path.join(ROOT, "server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
let output = ""; server.stdout.on("data", d => { output += d; }); server.stderr.on("data", d => { output += d; });
for (let i = 0; i < 100; i++) { try { await fetch(BASE + "/api/status"); break; } catch { await new Promise(r => setTimeout(r, 100)); } }

test.after(() => { server.kill(); brainServer.close(); hearingServer.close(); fs.rmSync(HOME, { recursive: true, force: true }); });

test("starts and says how she is", async () => {
  const j = await (await fetch(BASE + "/api/status")).json();
  assert.equal(typeof j.online, "boolean", output);
  assert.equal(j.hasKey, false);
});
test("every script her page loads is there", async () => {
  const html = await (await fetch(BASE + "/")).text();
  const srcs = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map(m => m[1]).filter(s => !/^https?:/.test(s));
  assert.ok(srcs.includes("hearfix.js"));
  for (const s of srcs) assert.equal((await fetch(BASE + "/" + s)).status, 200, s);
});
test("asking whether a file is there (HEAD) works: her vision finds its models this way", async () => {
  const r = await fetch(BASE + "/perception-common.js", { method: "HEAD" });
  assert.equal(r.status, 200, "before, every model looked missing: no hand signs, objects, body or scene memory");
  assert.equal((await r.text()), "");
  assert.equal((await fetch(BASE + "/vendor/mediapipe/not-here.task", { method: "HEAD" })).status, 404);
});
test("the hearing program is told the unusual words she hears", async () => {
  hearing.say = "Use your anime voice."; hearing.forms.length = 0;
  const r = await fetch(BASE + "/api/hear?name=Nessari", { method: "POST", headers: { "content-type": "audio/wav" }, body: Buffer.alloc(2000) });
  assert.equal((await r.json()).text, "Use your anime voice.");
  assert.match(hearing.forms.at(-1), /Nessari, Asisel, anime, Darkly\./);
});
test("silence that comes back as only the words she was told counts as nothing heard", async () => {
  hearing.say = " Asisel, anime, Darkly.";
  const r = await fetch(BASE + "/api/hear?name=Nessari", { method: "POST", headers: { "content-type": "audio/wav" }, body: Buffer.alloc(2000) });
  assert.equal((await r.json()).text, "");
  hearing.say = "Thank you.";
  assert.equal((await (await fetch(BASE + "/api/hear", { method: "POST", body: Buffer.alloc(2000) })).json()).text, "");
});
test("a dropped connection to the offline brain is asked again, whole", async () => {
  const r = await fetch(BASE + "/api/local", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "system", content: "You are Nessari." }, { role: "user", content: "drop me, then answer" }], max_tokens: 20 }) });
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  const mine = brain.asked.filter(b => b.includes("drop me"));
  assert.equal(brain.dropped, 1);
  assert.equal(mine.length, 2);
  assert.equal(JSON.parse(mine[1]).messages.at(-1).content, JSON.parse(mine[0]).messages.at(-1).content);   // (the same question, not cut down)
});

test("she reads a page when asked, and it goes in her record", async () => {
  const before = brain.asked.length;
  const r = await (await fetch(BASE + "/api/life", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ read: true }) })).json();
  assert.ok(brain.asked.length > before, r.error || "the brain was asked");
  assert.match(brain.asked.at(-1), /reading a book by yourself/);
  assert.match(r.error || "", /couldn't make anything/);       // (the pretend brain says "Fine, thanks.", which isn't a reading)
  assert.match((await (await fetch(BASE + "/api/life")).json()).note, /haven't read anything/);
});
