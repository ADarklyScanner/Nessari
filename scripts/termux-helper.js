// Termux's helper for her server inside her app (v2.06). Runs in Termux, on 127.0.0.1:3002, while Termux is up.
//
// Her app can't run Termux's programs (they belong to Termux), so the few things only Termux has are asked of this
// helper: her Piper voice (Python), the Termux:API extras (torch, battery, clipboard…), the phone controls (adb),
// starting her brain or hearing in Termux when her app can't run them, and handing over a model only Termux has.
// When Android closes Termux this goes with it, and those few things wait until Termux is started again; she keeps
// talking, thinking and listening inside her app all the same.
//
// Only this phone can reach it, and only for those things: nothing else is run.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFile, spawn } from "node:child_process";

const HOME = process.env.HOME || "/data/data/com.termux/files/home";
const DIR = path.join(HOME, "robot"), DATA = path.join(DIR, "data");
const PORT = Number(process.env.NESSARI_HELPER_PORT) || 3002;
const PIPER_PORT = Number(process.env.PIPER_PORT) || 5590;

export const allowed = cmd => /^termux-[a-z-]+$/.test(cmd) || ["adb", "pdftotext", "pdfinfo"].includes(cmd);
const isLocal = req => /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || "");
const json = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
async function body(req) { let s = ""; for await (const c of req) { s += c; if (s.length > 1e6) throw new Error("too big"); } return s ? JSON.parse(s) : {}; }
const cmdline = pid => { try { return fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " "); } catch { return ""; } };
const pidIn = f => { const p = parseInt(fs.readFileSync(path.join(DATA, f), "utf8")); return p > 1 ? p : 0; };

// Termux's own brain and hearing (never her app's: Android doesn't let Termux see her app's programs at all).
export function brainPids() {
  const out = [];
  for (const [f, word] of [[".brain-loop-pid", /brain-loop/], [".brain-pid", /llama/]]) { try { const p = pidIn(f); if (p && word.test(cmdline(p))) out.push(p); } catch {} }
  return out;
}
export function hearingPids() {
  const out = []; let names = []; try { names = fs.readdirSync("/proc"); } catch {}
  for (const n of names) {
    if (!/^\d+$/.test(n) || +n === process.pid) continue;
    const c = cmdline(n);
    if (/whisper-server/.test(c) && /--port 8081\b/.test(c) && !/libwhisper-server\.so/.test(c)) out.push(+n);
  }
  return out;
}
async function piperAnswers() { try { return (await fetch(`http://127.0.0.1:${PIPER_PORT}/voices`, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; } }

let piper = null, piperErr = "";
async function startPiper() {
  if (await piperAnswers()) return { ok: true };
  if (!piper || piper.exitCode != null) {
    piperErr = "";
    piper = spawn(process.env.PIPER_PYTHON || "python", [path.join(DIR, "piper_tts.py")], { env: { ...process.env, PIPER_VOICES: path.join(HOME, "models", "piper") }, stdio: ["ignore", "ignore", "pipe"] });
    piper.stderr.on("data", d => { piperErr = (piperErr + d).slice(-400); });
    piper.on("error", e => { piperErr = e.message; });
  }
  for (let i = 0; i < 120; i++) { await new Promise(r => setTimeout(r, 500)); if (await piperAnswers()) return { ok: true }; if (piper.exitCode != null) break; }
  return { ok: false, error: (piperErr.trim().split("\n").pop() || "it didn't start").slice(0, 200) };
}

// A model file of Termux's, by its name only (no folders), from where her models are kept.
export function modelPath(name) {
  name = String(name || "");
  if (!name || name !== path.basename(name) || name.startsWith(".")) return "";
  for (const d of [path.join(HOME, "models"), path.join(HOME, "models", "piper"), path.join(HOME, "whisper.cpp", "models")]) {
    const p = path.join(d, name); try { if (fs.statSync(p).isFile()) return p; } catch {}
  }
  return "";
}

export async function handle(req, res) {
  if (!isLocal(req)) { json(res, 403, { error: "only from this phone" }); return; }
  const p = new URL(req.url, "http://x").pathname;
  try {
    if (p === "/status") { json(res, 200, { ok: true, pid: process.pid, brain: brainPids().length > 0, hearing: hearingPids().length > 0, piper: await piperAnswers() }); return; }
    if (p === "/run" && req.method === "POST") {
      const { cmd, args = [], ms = 6000 } = await body(req);
      if (!allowed(cmd) || !Array.isArray(args) || args.some(a => typeof a !== "string")) { json(res, 403, { error: "not one of the things Termux runs for her" }); return; }
      execFile(cmd, args, { timeout: Math.min(Number(ms) || 6000, 120000), encoding: "buffer", maxBuffer: 32 * 1024 * 1024 }, (err, out) => {
        const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
        const why = err ? String(err.code === "ENOENT" ? `${cmd} isn't installed in Termux` : err.message).replace(/[^\x20-\x7e]/g, " ").slice(0, 300) : "";
        res.writeHead(200, { "content-type": "application/octet-stream", "x-code": String(code), ...(why ? { "x-error": why } : {}) });
        res.end(out || Buffer.alloc(0));
      });
      return;
    }
    if (p === "/claude-link" && req.method === "POST") {      // the Claude link's check-in, when her app can't get out itself (claude-link.js)
      const { path: rel, body: payload } = await body(req);
      if (!["/api/device/next", "/api/device/result"].includes(rel)) { json(res, 403, { error: "not one of the link's addresses" }); return; }
      let lines = []; try { lines = fs.readFileSync(path.join(HOME, ".robot-claude"), "utf8").split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith("#")); } catch {}
      const url = (lines[0] || "").replace(/\/+$/, ""), pass = lines[1] || "";
      if (!/^https:\/\/[^\s/]+$/.test(url) || pass.length < 12) { json(res, 409, { error: "~/.robot-claude in Termux isn't set up" }); return; }
      try {
        const r = await fetch(url + rel, { method: "POST", headers: { "x-link-passcode": pass, "content-type": "application/json" },
          body: JSON.stringify(payload || {}), signal: AbortSignal.timeout(25000) });
        json(res, 200, { status: r.status, text: await r.text() });
      } catch (e) { json(res, 502, { error: [e.cause?.code, e.cause?.message || e.message].filter(Boolean).join(": ").slice(0, 240) }); }
      return;
    }
    if (p === "/brain" && req.method === "POST") {             // start Termux's brain (and hearing, unless her app runs it)
      const { hearingInApp } = await body(req);
      const env = { ...process.env, ...(hearingInApp ? { NESSARI_HEARING_IN_APP: "1" } : {}) };
      const c = spawn("bash", [path.join(DIR, "brain.sh")], { detached: true, stdio: "ignore", env }); c.on("error", () => {}); c.unref();
      json(res, 200, { ok: true }); return;
    }
    if (p === "/stop" && req.method === "POST") {              // let go of the port: her app runs it now
      const { what } = await body(req);
      const pids = what === "brain" ? brainPids() : what === "hearing" ? hearingPids() : null;
      if (!pids) { json(res, 400, { error: "brain or hearing" }); return; }
      for (const pid of pids) { try { process.kill(pid, "SIGTERM"); } catch {} }
      if (what === "brain") for (const f of [".brain-loop-pid", ".brain-pid"]) { try { fs.rmSync(path.join(DATA, f), { force: true }); } catch {} }
      json(res, 200, { ok: true, stopped: pids.length }); return;
    }
    if (p === "/piper" && req.method === "POST") { const r = await startPiper(); json(res, r.ok ? 200 : 503, r); return; }
    if (p === "/model" && req.method === "GET") {
      const f = modelPath(new URL(req.url, "http://x").searchParams.get("name"));
      if (!f) { json(res, 404, { error: "Termux has no model by that name" }); return; }
      res.writeHead(200, { "content-type": "application/octet-stream", "content-length": fs.statSync(f).size });
      fs.createReadStream(f).on("error", () => res.destroy()).pipe(res); return;
    }
    json(res, 404, { error: "no such thing" });
  } catch (e) { json(res, 400, { error: e.message }); }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname)) {
  const server = http.createServer((req, res) => { handle(req, res).catch(() => { try { res.destroy(); } catch {} }); });
  server.on("error", e => { console.log("Termux's helper: " + e.message); process.exit(e.code === "EADDRINUSE" ? 0 : 1); });     // (one is already running)
  server.listen(PORT, "127.0.0.1", () => console.log(`Termux's helper for her app on 127.0.0.1:${PORT}`));
}
