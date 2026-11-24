// Her offline hearing, run inside her own app.
//
// The same move as her brain (brainhost.js), for the same reason. Her hearing program (whisper-server) ran in
// Termux, which is in the background whenever she is on the screen, so Android kept it on the slow cores: every
// sentence she heard took twelve seconds and more to turn into words, before she could start on an answer. Her
// app now runs it as its own child, the way it runs her brain, and it listens where it always did
// (127.0.0.1:8081), so nothing else changes. When her app isn't there, or the program won't run in it, Termux
// runs it as before (brain.sh).
//
// Her app's half is the same class that runs her brain (app/…/BrainHost.java), so the two talk the same way:
// plain "key value" lines.
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { spawn, spawnSync } from "child_process";
import { parse, fastOf, relay } from "./brainhost.js";
import { IN_APP, packed, termuxModels, termuxState, stopInTermux, helper } from "./inapp.js";

let deps = null, DATA = "";
const HOME = () => process.env.HOME || os.homedir();
const MARK = () => path.join(DATA, ".hearing-host");            // touched on every report: "her app is running her hearing"
const now = () => Date.now();
const THREADS = 4;
let app = null, bad = null, attempt = 0, lastSaid = "", took = "", termuxAt = 0, said = { at: 0, group: null };

const readSmall = f => { try { return fs.readFileSync(path.join(DATA, f), "utf8").trim(); } catch { return ""; } };
const isFile = p => { try { return !!p && fs.statSync(p).isFile(); } catch { return false; } };
const say = (detail, once = true) => { if (once && lastSaid === detail) return; lastSaid = detail; deps.log({ kind: "hearing", detail }); };

// ---------------- the plan: what her hearing should be started with (the same as scripts/brain.sh) ----------------
// The program her app carries is a copy of this one (robot-app packs it): its --help says which options it knows.
function program() {
  if (IN_APP) return packed("libwhisper-server.so");             // (inside her app: the one packed into it)
  let note = {}; try { note = JSON.parse(readSmall(".app-brain.json") || "{}"); } catch {}
  const found = [note.hearing?.program];
  for (const dir of String(process.env.PATH || "").split(":")) found.push(dir && path.join(dir, "whisper-server"));
  found.push(path.join(HOME(), "whisper.cpp/build/bin/whisper-server"));
  return found.find(isFile) || "";
}
let helpOf = { key: "", text: "" };
function help(prog) {
  let key = prog; try { const st = fs.statSync(prog); key += ":" + st.size + ":" + st.mtimeMs; } catch {}
  if (helpOf.key !== key) { let text = ""; try { const r = spawnSync(prog, ["--help"], { timeout: 15000, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); text = String(r.stdout || "") + String(r.stderr || ""); } catch {} helpOf = { key, text }; }      // (it prints its help as an error message, so both are read)
  return helpOf.text;
}
// The small speech detector that comes with whisper.cpp (it says "that wasn't speech" about a knock or a fan).
function detector() {
  for (const [dir, re] of [[path.join(HOME(), "models"), /^silero.*\.bin$/], [path.join(HOME(), "whisper.cpp/models"), /silero.*ggml.*\.bin$/]]) {
    let names = []; try { names = fs.readdirSync(dir).filter(n => re.test(n)).sort(); } catch {}
    if (names.length) return path.join(dir, names[0]);
  }
  const t = termuxModels("hearing").find(m => /silero/i.test(m.name));      // (inside her app: Termux has it; her app takes its copy)
  return t ? path.join(HOME(), "models", t.name) : "";
}
const fileOf = p => {
  try { const st = fs.statSync(p); return { path: p, name: path.basename(p), size: st.size, mtime: Math.round(st.mtimeMs) }; } catch {}
  const t = termuxModels("hearing").find(m => m.name === path.basename(p));   // only Termux has it: her app fetches it through Termux
  return t ? { path: p, name: t.name, size: t.size, mtime: t.mtime, away: true } : null;
};
const known = p => isFile(p) || (IN_APP && !!p && termuxModels("hearing").some(m => m.name === path.basename(p)));
function plan() {
  const prog = program(), h = prog ? help(prog) : "";
  const mp = deps.whisperModel(), model = known(mp) ? fileOf(mp) : null;
  const files = model ? [model] : [], args = model ? ["-m", `{file:${model.name}}`] : [];
  args.push("--host", "127.0.0.1", "--port", "8081", "-t", String(THREADS), "-l", "en", "-nt");
  const vp = detector();
  if (model && known(vp) && path.basename(vp) !== model.name && h.includes("--vad ")) {
    const vad = fileOf(vp); files.push(vad);
    args.push("--vad", "-vm", `{file:${vad.name}}`, "-sns");
    if (h.includes("--vad-speech-pad-ms")) args.push("-vt", "0.35", "-vp", "400", "-vsd", "1000");      // (kept loose: it is there to throw out noise, not to trim the start of a sentence)
  }
  const base = crypto.createHash("sha1").update(JSON.stringify([args, files.map(f => [f.name, f.size, f.mtime])])).digest("hex").slice(0, 16);
  const key = crypto.createHash("sha1").update(JSON.stringify([base, app?.program || 0, attempt])).digest("hex").slice(0, 16);
  return { prog, model, files, args, key, base };
}

// ---------------- the one Termux runs: found by what it was started with, stopped loop first ----------------
function termuxPids() {
  const out = []; let names = []; try { names = fs.readdirSync("/proc"); } catch {}
  for (const n of names) {
    if (!/^\d+$/.test(n) || +n === process.pid) continue;
    let c = ""; try { c = fs.readFileSync(`/proc/${n}/cmdline`, "utf8").replace(/\0/g, " "); } catch { continue; }
    if (!/whisper-server/.test(c) || !/--port 8081\b/.test(c) || /libwhisper-server\.so/.test(c)) continue;      // (lib….so is the one inside her app)
    out.push({ pid: +n, loop: /^\S*bash -c /.test(c) });
  }
  return out.sort((a, b) => b.loop - a.loop);
}
function startTermux() {
  if (now() - termuxAt < 60000 || fs.existsSync(path.join(DATA, ".stopping"))) return;
  if (IN_APP) { termuxAt = now(); helper("/brain", { hearingInApp: false }).catch(() => {}); return; }      // (inside her app: Termux starts it, if Termux is up)
  if (!fs.existsSync(deps.script)) return;
  termuxAt = now();
  try { const c = spawn("bash", [deps.script], { detached: true, stdio: "ignore" }); c.on("error", () => {}); c.unref(); } catch {}
}
function where(to) { if (readSmall(".hearing-where") !== to) { try { fs.writeFileSync(path.join(DATA, ".hearing-where"), to + "\n"); } catch {} } }
function off(why) {                                       // her app is not (or no longer) the one running her hearing
  const was = fs.existsSync(MARK());
  if (was) { try { fs.rmSync(MARK(), { force: true }); } catch {} }
  if (why) say(why);
  if (was && !fs.existsSync(path.join(DATA, ".stopping"))) { where("termux"); deps.changed?.(); startTermux(); }
  return "run 0\n";
}

function answer(r) {
  app = r;
  if (r.log) { try { fs.writeFileSync(path.join(DATA, "logs", "hearing-app.log"), r.log); } catch {} }
  if (fs.existsSync(path.join(DATA, ".stopping"))) return off("");
  if (!r.program) return off(program() ? "her app has no hearing program in it yet, so her hearing runs in Termux: run robot-app once to put it in" : "");
  const p = plan();
  if (!p.prog || !p.model) return off("");                 // offline hearing isn't installed (robot-hearing-setup)
  if (bad && bad.base === p.base && now() < bad.until) return off("");
  if (r.quick >= 2 && r.state !== "running") {             // it keeps dying inside her app: left to Termux for half an hour
    const all = (r.log || "").trim().split("\n").filter(Boolean), errs = all.filter(l => /error|fail|cannot|can't|unable|couldn't/i.test(l));
    const last = [...new Set(errs.length ? errs : all)].slice(-2).join(" / ").slice(0, 220);
    bad = { base: p.base, until: now() + 30 * 60000, why: last || "exit " + r.lastExit }; attempt++;
    return off(`her hearing keeps dying inside her app (exit ${r.lastExit}${last ? ": " + last : ""}), so it's back in Termux for the next half hour`);
  }
  const lines = [`key ${p.key}`];
  for (const f of p.files) lines.push(`file ${f.size} ${f.name}`);
  const missing = p.files.filter(f => !r.have.some(h => h.name === f.name && h.size === f.size));
  if (missing.length) {                                    // her app takes its own copy first; Termux keeps listening meanwhile
    if (r.fetchError) say(`her app can't take its copy of ${missing[0].name}: ${r.fetchError}`);
    lines.push("run 0");
    return lines.join("\n") + "\n";
  }
  // Everything is in place. The one in Termux lets go of the port first; her app starts its own on the next look.
  if (!(r.state === "running" && r.key === p.key)) {
    const old = IN_APP ? (termuxState().hearing ? [{}] : []) : termuxPids();
    if (old.length) {
      if (IN_APP) stopInTermux("hearing");
      for (const o of old) { if (o.pid) { try { process.kill(o.pid, "SIGTERM"); } catch {} } }
      say("her hearing is moving from Termux into her own app", false);
      lines.push("run 0");
      return lines.join("\n") + "\n";
    }
  }
  const mark = JSON.stringify({ key: p.key, model: p.model.name, threads: THREADS, state: r.state, pid: r.pid, group: r.groupBrain || "", appVersion: r.v || "" });
  try { if (readSmall(".hearing-host") !== mark) fs.writeFileSync(MARK(), mark + "\n"); } catch {}
  where("app");
  if (r.state === "running" && r.key === p.key && took !== p.key + r.started) { took = p.key + r.started; said = { at: 0, group: null }; deps.changed?.(); say(`her hearing is running inside her own app (${p.model.name}, ${THREADS} threads${p.files.length > 1 ? ", with the speech check" : ""})`, false); }
  if (r.state === "running" && r.cores && (r.groupBrain !== said.group || now() - said.at > 30 * 60000) && (said = { at: now(), group: r.groupBrain }))
    say(`inside her app, Android lets her hearing use cores ${r.cores}${fastOf(r.cores) ? ": " + fastOf(r.cores) : ""}${r.groupBrain ? `; its group is "${r.groupBrain.replace(/^\//, "") || "none"}"` : ""}`, false);
  lines.push("run 1");
  for (const a of p.args) lines.push(`arg ${a}`);
  return lines.join("\n") + "\n";
}

// ---------------- for the rest of her server ----------------
const fresh = () => !!app && now() - app.at < 20000;
/** Her app is the one running her hearing (or about to). */
export const active = () => fresh() && fs.existsSync(MARK());
export function info() {
  if (!app) return { seen: 0 };
  const p = fresh() ? plan() : null;
  return { seen: app.at, fresh: fresh(), active: active(), state: app.state, version: app.v, program: !!app.program, cores: app.cores || "", group: app.groupBrain || "", appGroup: app.groupApp || "",
    exits: app.exits || 0, fetch: app.fetch || null, fetchError: app.fetchError || "", fallback: bad && now() < bad.until ? bad.why || "kept dying" : "", model: p?.model?.name || "", installed: !!(p?.prog && p?.model), threads: THREADS };
}
export function init(d) {
  deps = d; DATA = d.dataDir;
  // Her app has stopped reporting (closed, or killed) and its hearing went with it: Termux listens again.
  const t = setInterval(() => { if (!fresh() && fs.existsSync(MARK())) off("her app has stopped answering, so her hearing goes back to Termux until it returns"); }, 10000);
  t.unref?.();
}
export async function handle(req, res, url, send) {
  const p = url.pathname;
  if (p === "/api/hearing/host" && req.method === "POST") {
    let body = ""; for await (const c of req) { body += c; if (body.length > 200000) break; }
    const out = answer(parse(body));
    if (fs.existsSync(MARK())) { try { const t = new Date(); fs.utimesSync(MARK(), t, t); } catch {} }
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }); res.end(out);
    return true;
  }
  if (p === "/api/hearing/file" && req.method === "GET") {     // one of her hearing's files, for her app's own copy
    const f = plan().files.find(x => x.name === url.searchParams.get("name"));
    if (!f) { send(res, 404, { error: "not one of her hearing's files" }); return true; }
    if (f.away) { await relay(f, res, send); return true; }
    res.writeHead(200, { "content-type": "application/octet-stream", "content-length": f.size });
    fs.createReadStream(f.path).on("error", () => res.destroy()).pipe(res);
    return true;
  }
  if (p === "/api/hearing/where") { send(res, 200, info()); return true; }
  return false;
}
