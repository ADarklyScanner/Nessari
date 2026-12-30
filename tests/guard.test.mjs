// Who may ask her anything (guard.js), checked against her real server.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { refused, keyFile } from "../guard.js";
import { handle } from "../scripts/termux-helper.js";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-guard-")), DATA = path.join(HOME, "data");
fs.mkdirSync(DATA, { recursive: true });
const PORT = 30000 + Math.floor(Math.random() * 20000), OWN = `127.0.0.1:${PORT}`;
const env = { ...process.env, HOME, ROBOT_DATA: DATA, PORT: String(PORT) };
delete env.ANTHROPIC_API_KEY; delete env.GEMINI_API_KEY;
const server = spawn(process.execPath, [path.join(ROOT, "server.js")], { env, stdio: "ignore" });
// (node's own request, not fetch: fetch won't let a test choose Host)
const ask = (p, { method = "GET", headers = {}, body } = {}, port = PORT) => new Promise((done, fail) => {
  const r = http.request({ host: "127.0.0.1", port, path: p, method, headers }, res => { let s = ""; res.on("data", c => s += c); res.on("end", () => done({ status: res.statusCode, text: s })); });
  r.on("error", fail); r.end(body);
});
for (let i = 0; i < 100; i++) { try { await ask("/api/status"); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
test.after(() => { server.kill(); fs.rmSync(HOME, { recursive: true, force: true }); });

const key = () => fs.readFileSync(keyFile(HOME), "utf8").trim();
const run = headers => ask("/api/run-code", { method: "POST", headers, body: '{"code":"console.log(6*7)"}' });

test("her own page and her scripts still get through", async () => {
  assert.equal((await ask("/api/status")).status, 200);
  assert.equal((await ask("/api/status", { headers: { origin: "http://" + OWN, "sec-fetch-site": "same-origin" } })).status, 200);
  assert.equal((await ask("/api/status", { headers: { host: "localhost:" + PORT } })).status, 200);
  assert.equal((await ask("/", { headers: { "sec-fetch-site": "cross-site" } })).status, 200, "a link to her page still opens");
});
test("another web page is refused, even with the key", async () => {
  for (const headers of [{ origin: "http://evil.example" }, { origin: "null" }, { "sec-fetch-site": "cross-site" }, { host: "rebind.example" }, { origin: "http://127.0.0.1:1" }]) {
    assert.equal((await run({ ...headers, "x-nessari-key": key() })).status, 403, JSON.stringify(headers));
    assert.equal((await ask("/api/files?path=", { headers })).status, 403, JSON.stringify(headers));
  }
});
test("running code needs the key, which the Files routes can't read", async () => {
  assert.equal((await run({})).status, 403);
  assert.equal((await run({ "x-nessari-key": "0".repeat(24) })).status, 403);
  const ok = await run({ "x-nessari-key": key() });
  assert.equal(ok.status, 200); assert.match(ok.text, /42/);
  assert.equal(fs.statSync(keyFile(HOME)).mode & 0o777, 0o600);
  assert.notEqual((await ask("/api/files?path=" + encodeURIComponent("../.nessari-run-key"))).status, 200);
});
test("Termux's helper (it runs adb) refuses a web page too", async () => {
  const s = http.createServer(handle); await new Promise(r => s.listen(0, "127.0.0.1", r));
  const port = s.address().port;
  assert.equal((await ask("/status", { headers: { origin: "http://evil.example" } }, port)).status, 403);
  assert.equal((await ask("/status", {}, port)).status, 200);
  s.close();
});
test("a request with no Host at all is refused", () => assert.ok(refused({ headers: {} }, 3000)));
