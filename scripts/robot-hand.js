// Termux's side of her server inside her app (v2.06): hands her over to her app, and takes a copy back.
//
//   node robot-hand.js info       does her app have her server in it, and is she running there? (exit 2: no answer)
//   node robot-hand.js push       Termux's newer code and files to her app (robot-go after an update, robot-tune…)
//   node robot-hand.js push --live   the same, and from now on her app runs her (robot, robot-go)
//   node robot-hand.js snapshot   her newer files from her app back to Termux (robot-doctor, robot-send, robot-stop)
//   node robot-hand.js stop       her app stops running her (robot-stop); the door stays open for the next robot
//
// Who has the newer copy of a file wins (apphost.js says which files go, and why).
import fs from "node:fs";
import path from "node:path";
// (in Termux it sits beside apphost.js in ~/robot; in the source it is one folder down)
const here = new URL("./apphost.js", import.meta.url);
const { isCode, isShared, HOME_FILES, codeList, dataList, sha } = await import(fs.existsSync(here) ? here.href : new URL("../apphost.js", import.meta.url).href);

const HOME = process.env.HOME || "/data/data/com.termux/files/home";
const ROOT = process.env.ROBOT_ROOT || path.join(HOME, "robot");
const DATA = process.env.ROBOT_DATA || path.join(ROOT, "data");
const DOOR = "http://127.0.0.1:" + (Number(process.env.NESSARI_HOST_PORT) || 3001);
const CHUNK = 24 * 1024 * 1024;

async function call(p, body, ms = 120000) {
  // (her server in her app starts again after a handover or a stop, and its door with it: a second or two)
  for (let i = 0; ; i++) {
    try { return await once(p, body, ms); }
    catch (e) { if (i >= 12 || !/ECONNREFUSED|ECONNRESET|socket hang up/.test(String(e.cause?.code || e.cause?.message || e.message))) throw e; await new Promise(r => setTimeout(r, 700)); }
  }
}
async function once(p, body, ms) {
  const r = await fetch(DOOR + p, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "her app said " + r.status);
  return j;
}
const mtimeOf = f => { try { return Math.round(fs.statSync(f).mtimeMs); } catch { return 0; } };

// The models Termux keeps, so her app can take its own copy of one it doesn't have yet (through Termux's helper).
export function modelList(home = HOME) {
  const out = [], seen = new Set();
  const add = (dir, re, kind) => { let names = []; try { names = fs.readdirSync(dir); } catch {}
    for (const n of names) { if (!re.test(n) || seen.has(kind + n)) continue; try { const st = fs.statSync(path.join(dir, n)); if (st.isFile()) { seen.add(kind + n); out.push({ name: n, size: st.size, mtime: Math.round(st.mtimeMs), kind, dir: "~" + dir.slice(home.length) }); } } catch {} } };
  add(path.join(home, "models"), /\.gguf$/i, "brain");
  add(path.join(home, "models"), /^(ggml-.*|silero.*)\.bin$/i, "hearing");
  add(path.join(home, "whisper.cpp", "models"), /silero.*ggml.*\.bin$/i, "hearing");
  add(path.join(home, "models", "piper"), /\.onnx$/i, "voice");
  return out;
}

/** What Termux should send: code that differs, files that are newer here, and which code files are gone here. */
export function plan(m, root = ROOT, data = DATA, home = HOME) {
  const code = [], remove = [], files = [], homes = [];
  const mine = new Set();
  for (const f of codeList(root)) {
    mine.add(f.rel);
    const buf = fs.readFileSync(path.join(root, f.rel));
    if (m.code?.[f.rel] !== sha(buf)) code.push({ rel: f.rel, size: buf.length });
  }
  for (const rel of Object.keys(m.code || {})) if (!mine.has(rel) && isCode(rel)) remove.push(rel);
  for (const f of dataList(data)) {
    if (/^logs\//.test(f.rel)) continue;                         // (her logs are written where she runs; Termux's own stay here)
    if ((m.data?.[f.rel] || 0) < f.mtime) files.push(f);
  }
  for (const n of HOME_FILES) { const t = mtimeOf(path.join(home, n)); if (t && (m.home?.[n] || 0) < t) homes.push({ rel: n, mtime: t }); }
  return { code, remove, files, homes };
}

async function push(live) {
  const m = await call("/api/host/manifest", undefined, 15000);
  const p = plan(m);
  const batches = [{ code: [], data: [], home: [] }]; let size = 0;
  const room = n => { if (size + n > CHUNK && size > 0) { batches.push({ code: [], data: [], home: [] }); size = 0; } size += n; return batches[batches.length - 1]; };
  for (const f of p.code) room(f.size).code.push({ rel: f.rel, b64: fs.readFileSync(path.join(ROOT, f.rel)).toString("base64") });
  for (const f of p.files) room(f.size).data.push({ rel: f.rel, mtime: f.mtime, b64: fs.readFileSync(path.join(DATA, f.rel)).toString("base64") });
  for (const f of p.homes) room(100).home.push({ rel: f.rel, mtime: f.mtime, b64: fs.readFileSync(path.join(HOME, f.rel)).toString("base64") });
  const last = batches[batches.length - 1];
  last.remove = p.remove; last.models = modelList();
  if (live) last.live = true;
  let got = { code: 0, data: 0, home: 0 };
  for (let i = 0; i < batches.length; i++) {
    const r = await call("/api/host/push", { ...batches[i], more: i < batches.length - 1 });
    got = { code: got.code + r.code, data: got.data + r.data, home: got.home + r.home, live: r.live, restart: r.restart };
  }
  console.log(`handed to her app: ${got.code} code file(s), ${got.data} of her files${got.home ? `, ${got.home} key/link file(s)` : ""}${got.live ? "; she runs in her app" : ""}${got.restart ? " (her server there starts again with them)" : ""}`);
}

async function snapshot() {
  let total = 0;
  for (let round = 0; round < 20; round++) {                     // (one answer is at most about 96 MB; the rest comes in the next)
    const have = {}; for (const f of dataList(DATA)) have[f.rel] = f.mtime;
    const r = await call("/api/host/snapshot", { have });
    if (!r.files?.length) break;
    for (const f of r.files) {
      if (!isShared(f.rel)) continue;
      const full = path.resolve(DATA, f.rel);
      if (!full.startsWith(DATA + path.sep)) continue;
      fs.mkdirSync(path.dirname(full), { recursive: true });
      const tmp = path.join(path.dirname(full), "." + path.basename(full) + ".tmp");
      fs.writeFileSync(tmp, Buffer.from(f.b64, "base64")); fs.renameSync(tmp, full);
      const t = new Date(f.mtime); try { fs.utimesSync(full, t, t); } catch {}
      total++;
    }
  }
  console.log(`copied back from her app: ${total} of her files`);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname)) {
  const [what, flag] = process.argv.slice(2);
  try {
    if (what === "info") { const m = await once("/api/host/manifest", undefined, 4000); console.log(JSON.stringify({ live: m.live, version: m.version, pid: m.pid })); }
    else if (what === "push") await push(flag === "--live");
    else if (what === "snapshot") await snapshot();
    else if (what === "stop") { const r = await call("/api/host/stop", {}, 10000); console.log(r.was ? "her app stopped running her" : "her app wasn't running her"); }
    else { console.log("robot-hand.js info | push [--live] | snapshot | stop"); process.exit(1); }
  } catch (e) {
    console.log("her app didn't answer: " + (e.cause?.code || e.message));
    process.exit(2);
  }
}
