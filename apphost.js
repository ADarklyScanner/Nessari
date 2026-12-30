// Her server's way in when it runs inside her own app (v2.06): the program her app starts (ServerHost.java).
//
// It always listens on 127.0.0.1:3001, for Termux (scripts/robot-hand.js) only: what her app has, Termux's newer
// code and files, a copy of her files back for robot-doctor and robot-send, and "stop". Her server itself (server.js,
// on :3000) runs only once Termux has handed her over (data/.live): before that her app has no memory of him, and
// a fresh one must never answer in her place. After that she starts by herself whenever her app does, Termux or not.
//
// Who has the newer copy of a file wins, both ways (the phone has one clock): what she learns is saved here and
// copied back to Termux; what robot-tune or the Files tab in Termux changed comes here. Things that only mean
// something where they were made (which programs are running, her saved readings, photos) stay where they are.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { refused } from "./guard.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.ROBOT_DATA || path.join(ROOT, "data");
const HOME = process.env.HOME || path.dirname(ROOT);
const HOST_PORT = Number(process.env.NESSARI_HOST_PORT) || 3001;
fs.mkdirSync(path.join(DATA, "logs"), { recursive: true });

// ---------------- which files go where ----------------
// Her code: what install.sh puts in ~/robot that her server needs.
// (not the scripts that only Termux runs: robot-hand, its helper, and the ones that build her app)
const TERMUX_ONLY = /^(robot-hand|termux-helper|apk-brain|apk-sign)\.js$|^package-lock\.json$/;
export const isCode = rel => /^[^/]+\.(js|mjs|json)$/.test(rel) && !TERMUX_ONLY.test(rel) || /^(public|library)\//.test(rel);
const CODE_SKIP = /(^|\/)(node_modules|\.git)(\/|$)/;
// Her files: everything in data/, except what only means something where it was made.
const STAY = new Set([".stopping", ".live", ".tuning", ".brain-pid", ".brain-loop-pid", ".brain-host", ".hearing-host", ".termux-models.json",
  "Nessari.apk", ".Nessari-with-brain.apk", ".app-brain.json.new", ".robot-hand.json", ".adb-find.lock"]);
export const isShared = (rel, size = 0) => {
  const top = rel.split("/")[0];
  if (STAY.has(top) || /^(brain-saves|media|\.trash|apk|tmp)$/.test(top)) return false;
  if (/(^|\/)\.[^/]*\.tmp$|\.tmp$|\.part$/.test(rel)) return false;
  return size <= 16 * 1024 * 1024;
};
// In her home: the keys for the online brains he may have set up (each only if he did), and the Darkly link.
export const HOME_FILES = [".robot-key", ".robot-gemini-key", ".robot-darkly"];

export function walk(dir, base = dir, out = []) {
  let items = []; try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const d of items) {
    const full = path.join(dir, d.name), rel = path.relative(base, full).split(path.sep).join("/");
    if (d.isDirectory()) walk(full, base, out);
    else if (d.isFile()) { try { const st = fs.statSync(full); out.push({ rel, size: st.size, mtime: Math.round(st.mtimeMs) }); } catch {} }
  }
  return out;
}
export const sha = buf => crypto.createHash("sha1").update(buf).digest("hex");
export function codeList(root) { return walk(root).filter(f => isCode(f.rel) && !CODE_SKIP.test(f.rel)); }
export function dataList(data) { return walk(data).filter(f => isShared(f.rel, f.size)); }

// A path from Termux, kept inside its folder (no "..", nothing absolute).
function inside(base, rel) {
  const full = path.resolve(base, String(rel || ""));
  if (!rel || path.isAbsolute(rel) || (full !== base && !full.startsWith(base + path.sep))) throw new Error("not a path inside her folder: " + rel);
  return full;
}
function put(full, buf, mtime) {
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const tmp = path.join(path.dirname(full), "." + path.basename(full) + ".tmp");
  const fd = fs.openSync(tmp, "w");
  try { fs.writeFileSync(fd, buf); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, full);
  if (mtime) { const t = new Date(mtime); try { fs.utimesSync(full, t, t); } catch {} }
}
const mtimeOf = f => { try { return Math.round(fs.statSync(f).mtimeMs); } catch { return 0; } };
export const live = () => fs.existsSync(path.join(DATA, ".live"));

export function manifest() {
  const code = {}; for (const f of codeList(ROOT)) { try { code[f.rel] = sha(fs.readFileSync(path.join(ROOT, f.rel))); } catch {} }
  const data = {}; for (const f of dataList(DATA)) data[f.rel] = f.mtime;
  const home = {}; for (const n of HOME_FILES) { const m = mtimeOf(path.join(HOME, n)); if (m) home[n] = m; }
  let version = ""; try { version = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version; } catch {}
  return { host: "app", live: live(), version, pid: process.pid, code, data, home };
}

/** Termux's push: { code: [{rel, b64}], remove: [rel], data: [{rel, b64, mtime}], home: [{rel, b64, mtime}], models: [...], live, more }
 *  A big handover comes in several pushes: all but the last say more: true, and her server starts again only after the last. */
let pending = false;
export function receive(push) {
  let code = 0, data = 0, home = 0;
  for (const f of push.code || []) { if (!isCode(f.rel) || CODE_SKIP.test(f.rel)) continue; put(inside(ROOT, f.rel), Buffer.from(f.b64, "base64")); code++; }
  for (const rel of push.remove || []) { if (!isCode(rel)) continue; try { fs.rmSync(inside(ROOT, rel), { force: true }); code++; } catch {} }
  for (const f of push.data || []) {
    if (!isShared(f.rel)) continue;
    const full = inside(DATA, f.rel);
    if (f.mtime && f.mtime <= mtimeOf(full)) continue;             // her own copy is as new or newer: it stays
    put(full, Buffer.from(f.b64, "base64"), f.mtime); data++;
  }
  for (const f of push.home || []) {
    if (!HOME_FILES.includes(f.rel)) continue;
    const full = path.join(HOME, f.rel);
    if (f.mtime && f.mtime <= mtimeOf(full)) continue;
    put(full, Buffer.from(f.b64, "base64"), f.mtime); fs.chmodSync(full, 0o600); home++;
  }
  if (Array.isArray(push.models)) put(path.join(DATA, ".termux-models.json"), Buffer.from(JSON.stringify({ at: Date.now(), models: push.models }) + "\n"));
  const was = live();
  if (push.live === true && !was) fs.writeFileSync(path.join(DATA, ".live"), new Date().toISOString() + "\n");
  if (push.live === false && was) fs.rmSync(path.join(DATA, ".live"), { force: true });
  pending = pending || !!(code || (data && was) || home || live() !== was);
  const restart = pending && push.more !== true;
  if (restart) pending = false;
  return { code, data, home, live: live(), restart };
}

/** Her files for Termux: those newer than Termux's copy (Termux says which it has, with their times). */
export function snapshot(have = {}) {
  const files = [];
  let bytes = 0;
  for (const f of dataList(DATA)) {
    if (have[f.rel] && have[f.rel] >= f.mtime) continue;
    if (bytes + f.size > 96 * 1024 * 1024) break;                 // (one answer at most this big; the rest comes next time)
    try { files.push({ rel: f.rel, mtime: f.mtime, b64: fs.readFileSync(path.join(DATA, f.rel)).toString("base64") }); bytes += f.size; } catch {}
  }
  return { host: "app", files };
}

// ---------------- the door for Termux ----------------
const isLocal = req => /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || "");
async function body(req, limit = 400 * 1024 * 1024) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw new Error("too big"); chunks.push(c); }
  return Buffer.concat(chunks).toString("utf8");
}
const json = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
let leaving = false;
function restartSoon(why) {
  if (leaving) return; leaving = true;
  try { fs.appendFileSync(path.join(DATA, "logs", "robot-log.jsonl"), JSON.stringify({ t: new Date().toISOString(), kind: "boot", where: "app", detail: "her server inside her app starts again: " + why }) + "\n"); } catch {}
  setTimeout(() => process.exit(3), 300);                         // (3: her app starts it again at once)
}
export async function handleHost(req, res) {
  const p = new URL(req.url, "http://x").pathname;
  if (!p.startsWith("/api/host/")) return false;
  if (!isLocal(req)) { json(res, 403, { error: "only from this phone" }); return true; }
  if (refused(req, req.socket.localPort || HOST_PORT)) { json(res, 403, { error: "only for her own scripts" }); return true; }      // (a web page could otherwise hand her new code)
  try {
    if (p === "/api/host/manifest") { json(res, 200, manifest()); return true; }
    if (p === "/api/host/push" && req.method === "POST") {
      const got = receive(JSON.parse(await body(req)));
      json(res, 200, { ok: true, ...got });
      if (got.restart) restartSoon(got.live ? `Termux handed over ${got.code} code file(s) and ${got.data + got.home} of her files` : "Termux stopped her");
      return true;
    }
    if (p === "/api/host/snapshot" && req.method === "POST") { json(res, 200, snapshot(JSON.parse(await body(req) || "{}").have || {})); return true; }
    if (p === "/api/host/stop" && req.method === "POST") {
      const was = live(); fs.rmSync(path.join(DATA, ".live"), { force: true });
      json(res, 200, { ok: true, was });
      if (was) restartSoon("Termux stopped her (robot-stop)");
      return true;
    }
    json(res, 404, { error: "no such thing" }); return true;
  } catch (e) { json(res, 400, { error: e.message }); return true; }
}

// ---------------- run ----------------
// Started by her app: the door for Termux first, then her server if she has been handed over.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.env.NESSARI_HOST = process.env.NESSARI_HOST || "app";
  // Nessari Solo (app/solo) has no Termux to be handed over from: no door, and she starts at once.
  if (process.env.NESSARI_SOLO === "1") {
    const { seed, putInPlace } = await import("./solo.js");
    try { const n = putInPlace(DATA); if (n) console.log(`${n} of her files brought over from the other Nessari are in place`); } catch (e) { console.log("couldn't put her files in place: " + e.message); }
    seed(ROOT, DATA);
    if (!live()) fs.writeFileSync(path.join(DATA, ".live"), new Date().toISOString() + "\n");
    await import("./server.js");
  } else {
  const door = http.createServer((req, res) => { handleHost(req, res).then(done => { if (!done) json(res, 404, { error: "this is the door for Termux; she is on :3000" }); }).catch(() => { try { res.destroy(); } catch {} }); });
  door.on("error", e => { console.log("door for Termux: " + e.message); if (e.code === "EADDRINUSE") setTimeout(() => door.listen(HOST_PORT, "127.0.0.1"), 2000); });
  door.listen(HOST_PORT, "127.0.0.1", () => console.log(`door for Termux on 127.0.0.1:${HOST_PORT}${live() ? "" : " (waiting to be handed over)"}`));
  if (live()) await import("./server.js");
  else setInterval(() => { if (live()) restartSoon("handed over"); }, 2000);
  }
}
