// Her server for tests: run for real on a spare port with its own empty data folder, a pretend offline brain and a
// pretend hearing program. Nothing needs the phone, the internet or a key. Used by routes.test.mjs and buttons.test.mjs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { ROOT } from "./inventory.mjs";

const listen = handler => new Promise(r => { const s = http.createServer(handler); s.listen(0, "127.0.0.1", () => r(s)); });
const readAll = req => new Promise(r => { const b = []; req.on("data", c => b.push(c)); req.on("end", () => r(Buffer.concat(b))); });

export async function startRobot({ config = {}, files = {}, env: extraEnv = {}, host = "127.0.0.1" } = {}) {
  const brain = { asked: [] }, hearing = { say: "", forms: 0 };
  const brainServer = await listen(async (req, res) => {
    const body = (await readAll(req)).toString();
    res.setHeader("content-type", "application/json");
    if (req.url === "/health") return res.end('{"status":"ok"}');
    if (req.url.startsWith("/v1/chat/completions")) {
      brain.asked.push(body);
      const TEXT = "Bees pollinate flowers and make honey in their hives.";
      if (/"stream"\s*:\s*true/.test(body)) {         // (her page asks for the answer a few words at a time, the way llama.cpp sends it)
        res.setHeader("content-type", "text/event-stream");
        for (const w of TEXT.split(/(?<= )/)) res.write("data: " + JSON.stringify({ choices: [{ delta: { content: w } }] }) + "\n\n");
        res.write("data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], timings: { prompt_n: 10, prompt_ms: 100, predicted_n: 11, predicted_ms: 100 } }) + "\n\n");
        return res.end("data: [DONE]\n\n");
      }
      return res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "Bees pollinate flowers and make honey in their hives." } }], timings: { prompt_n: 10, prompt_ms: 100, predicted_n: 3, predicted_ms: 100 } }));
    }
    res.end("{}");
  });
  const hearingServer = await listen(async (req, res) => {
    await readAll(req); res.setHeader("content-type", "application/json");
    if (req.url === "/health") return res.end('{"status":"ok"}');
    hearing.forms++; res.end(JSON.stringify({ text: hearing.say }));
  });
  const HOME = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-test-")), DATA = path.join(HOME, "data");
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, "config.json"), JSON.stringify({ localUrl: `http://127.0.0.1:${brainServer.address().port}`, whisperUrl: `http://127.0.0.1:${hearingServer.address().port}`, ...config }));
  for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(DATA, name)), { recursive: true }); fs.writeFileSync(path.join(DATA, name), typeof text === "string" ? text : JSON.stringify(text)); }
  const PORT = 30000 + Math.floor(Math.random() * 20000), BASE = `http://${host}:${PORT}`;
  const env = { ...process.env, HOME, ROBOT_DATA: DATA, PORT: String(PORT), ROBOT_CLAUDE_URL: "http://127.0.0.1:9/none", ROBOT_GEMINI_URL: "http://127.0.0.1:9/none",
    ROBOT_WEATHER_URL: "http://127.0.0.1:9/none", ROBOT_NEWS_URL: "http://127.0.0.1:9/none", ROBOT_WIKI_URL: "http://127.0.0.1:9/none", ROBOT_GEO_URL: "http://127.0.0.1:9/none", ...extraEnv };
  delete env.ANTHROPIC_API_KEY; delete env.GEMINI_API_KEY;
  const server = spawn(process.execPath, [path.join(ROOT, "server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
  let output = ""; server.stdout.on("data", d => { output += d; }); server.stderr.on("data", d => { output += d; });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + "/api/status")).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }
  return {
    BASE, LOCAL: `http://127.0.0.1:${PORT}`, PORT, DATA, HOME, brain, hearing, output: () => output,
    get: (p, init) => fetch(BASE + p, init),
    json: async (p, init) => { const r = await fetch(BASE + p, init); return { status: r.status, body: await r.json().catch(() => null) }; },
    post: async (p, body, headers = {}) => { const r = await fetch(BASE + p, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body ?? {}) }); return { status: r.status, body: await r.json().catch(() => null) }; },
    stop: async () => { server.kill(); brainServer.close(); hearingServer.close(); fs.rmSync(HOME, { recursive: true, force: true }); },
  };
}

// Playwright is not one of her dependencies. Where it is installed the browser tests run; where it isn't they say so and skip.
export async function loadPlaywright() {
  try { const { createRequire } = await import("node:module"); return createRequire(import.meta.url)("playwright"); } catch { return null; }
}
