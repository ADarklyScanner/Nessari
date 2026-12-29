// Her offline brain, run inside her own app.
//
// Android gives the processor's fast cores to whatever is on the screen and keeps everything in the background
// on the slow ones. Her face is her app. Her brain ran in Termux, which is in the background whenever she is on
// the screen, so she thought at a third of her speed exactly when she was in use (and Android could kill Termux,
// brain and all). Her app now runs the brain program as its own child (app/…/BrainHost.java).
//
// This file is her server's half of that. Her app asks every couple of seconds what should be running and says
// what is. Here the plan is worked out, the same way scripts/brain-loop.sh does it for Termux (the model, the
// threads robot-tune chose, the options this brain program knows), and the files the brain needs are handed over,
// because one app can't read another's files. The brain listens where it always did (127.0.0.1:8080), so nothing
// else changes. When her app isn't there, or the brain won't run in it, Termux runs the brain as before.
//
// The two talk in plain lines of text ("key value"), so her app needs nothing but plain Java.
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { execFileSync } from "child_process";
import { IN_APP, packed as packedProgram, here, there, termuxModels, helper, termuxState, stopInTermux } from "./inapp.js";

const SOLO = process.env.NESSARI_SOLO === "1";                      // the app that needs no Termux (app/solo): nothing to fall back on, and a port of its own
const BRAIN_PORT = SOLO ? process.env.NESSARI_BRAIN_PORT || "8180" : "8080";
let deps = null, DATA = "";
export function init(d) { deps = d; DATA = d.dataDir; lastTry(); }

// Which brains have worked on this phone and which crashed it, so he doesn't have to remember (the names all look
// alike). A brain is noted as being tried when it is started, as worked once it has stayed up for a minute, and as
// crashed when it keeps dying, or when everything went down while it was still loading.
const TRIES = () => path.join(DATA, ".brain-tries.json");
const tries = () => { try { return JSON.parse(fs.readFileSync(TRIES(), "utf8")); } catch { return {}; } };
function noteTry(name, state) {
  const t = tries();
  if (state === "trying") { if (t.trying?.name === name) return; t.trying = { name }; }
  else { if (t[name] === state && t.trying?.name !== name) return; t[name] = state; if (t.trying?.name === name) delete t.trying; }
  try { fs.writeFileSync(TRIES(), JSON.stringify(t) + "\n"); } catch {}
}
// How long a real answer takes with each brain, from the answers themselves (loading is not answering).
const TIMES = () => path.join(DATA, ".brain-answers.json");
const times = () => { try { return JSON.parse(fs.readFileSync(TIMES(), "utf8")); } catch { return {}; } };
export function noteAnswer(name, secs) {
  if (!name || !(secs > 0)) return;
  const t = times(); t[name] = Math.max(1, Math.round(t[name] ? (t[name] + secs) / 2 : secs));
  try { fs.writeFileSync(TIMES(), JSON.stringify(t) + "\n"); } catch {}
}
// She starts again with a brain still marked as loading: it took everything down. Back to the one before, once.
function lastTry() {
  const name = tries().trying?.name; if (!name) return;
  noteTry(name, "crashed");
  try { pickedFailed({ name }, "the app closed while loading it"); } catch {}
}

const HOME = () => process.env.HOME || os.homedir();
const MARK = () => path.join(DATA, ".brain-host");                 // touched on every report: "her app is running the brain"
const now = () => Date.now();
let app = null;                 // her app's last report
let bad = null;                 // { key, why, until }: this plan wouldn't run in her app; Termux has it for a while
let noLora = "";                // the plan key (without adapter) for which the adapter was dropped
let upSince = { key: "", at: 0 };
let tuneT = null;               // threads being tried by tune()
let lastSaid = "", lastMark = "", apart = 0, restartAskedAt = 0, took = "", attempt = 0, coresSaid = { at: 0, group: null };
const drops = new Set();        // saved readings her app should delete

// ---------------- the plan: what the brain should be started with ----------------
const cfg = k => { try { return here(String(deps.config()[k] || "").replace(/^~/, HOME())); } catch { return ""; } };
const readSmall = f => { try { return fs.readFileSync(path.join(DATA, f), "utf8").trim(); } catch { return ""; } };
// The brain program her app carries is a copy of this one (robot-app packs it): its --help says which options it knows.
function program() {
  if (IN_APP) return packedProgram("libllama-server.so");        // (inside her app: the one packed into it)
  let packed = {}; try { packed = JSON.parse(readSmall(".app-brain.json") || "{}"); } catch {}
  const own = readSmall(".brain-program");
  for (const p of [packed.program, own, path.join(HOME(), "llama.cpp/build/bin/llama-server")]) { try { if (p && fs.statSync(p).isFile()) return p; } catch {} }
  for (const dir of String(process.env.PATH || "").split(":")) { try { const p = path.join(dir, "llama-server"); if (fs.statSync(p).isFile()) return p; } catch {} }
  return "";
}
let helpOf = { key: "", text: "" };
function help(prog) {
  let key = prog; try { const st = fs.statSync(prog); key += ":" + st.size + ":" + st.mtimeMs; } catch {}
  if (helpOf.key !== key) { let text = ""; try { text = execFileSync(prog, ["--help"], { timeout: 15000, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { text = String(e.stdout || "") + String(e.stderr || ""); } helpOf = { key, text }; }
  return helpOf.text;
}
const isBrainFile = f => /\.gguf$/i.test(f) && !/mmproj|adapter|(^|[-_.])lora([-_.]|$)/i.test(path.basename(f));
function models() {
  const out = [], named = cfg("localModel");
  // (inside her app a model Termux has and her app hasn't copied yet still counts: its copy is taken through Termux's helper)
  const away = IN_APP ? termuxModels("brain") : [];
  const add = p => { p = here(p); if (out.some(m => m.path === p)) return;
    try { const st = fs.statSync(p); if (st.isFile()) out.push({ path: p, name: path.basename(p), size: st.size, mtime: Math.round(st.mtimeMs) }); return; } catch {}
    const t = away.find(m => m.name === path.basename(p)); if (t) out.push({ path: p, name: t.name, size: t.size, mtime: t.mtime, away: true }); };
  if (named) add(named);
  const last = readSmall(".brain-model"); if (last && isBrainFile(last)) add(last);      // the one that ran last (Termux picks by what fits in memory; that choice is kept)
  const found = [];
  for (const dir of [path.join(HOME(), "models"), path.join(HOME(), "llama.cpp/models")]) {
    let names = []; try { names = fs.readdirSync(dir); } catch {}
    for (const n of names) if (isBrainFile(n)) { try { const st = fs.statSync(path.join(dir, n)); if (st.isFile() && st.size > 50 * 1024 * 1024) found.push([st.size, path.join(dir, n)]); } catch {} }
  }
  for (const m of away) if (isBrainFile(m.name) && m.size > 50 * 1024 * 1024 && !found.some(f => path.basename(f[1]) === m.name)) found.push([m.size, path.join(HOME(), "models", m.name)]);
  for (const [, p] of found.sort((a, b) => b[0] - a[0])) add(p);
  return out;
}
// Less memory for the same brain. Android has been ending Termux (her server) for memory, most often just as her
// camera comes on, while her brain held about 2 GB of the phone. It reads 256 tokens at a step instead of 512,
// which halves the scratch space a step needs (about 250 MB to 125). (v1.10 also kept what it had read at 8 bits,
// with flash attention: on her phone that halved how fast she writes, 11 to 6 tokens a second, so it was taken out.)
// scripts/brain-loop.sh does the same when Termux runs the brain. Older brain programs that lack the option skip it.
export function leanOpts(h) {
  return h.includes("--ubatch-size") ? ["-ub", "256"] : [];
}
// The room a brain gets to hold the conversation costs memory on top of its file. A file over 5 GB is at the edge of
// what a phone can carry, so it gets less of it, with half of it kept at 8 bits, which is several hundred MB saved.
const BIG = 5e9;
function room(model, has) {
  if (!model || model.size <= BIG) return ["-c", "4096"];
  return ["-c", "3072", ...(has("--cache-type-k") ? ["--cache-type-k", "q8_0"] : [])];
}
function plan() {
  const prog = program(), h = prog ? help(prog) : "", has = flag => h.includes(flag);
  const model = models()[0] || null;
  let T = 4, TB = 0;
  const th = readSmall(".brain-threads").split(/\s+/); if (/^(?:[1-9]|1[0-6])$/.test(th[0] || "")) T = +th[0]; if (/^(?:[1-9]|1[0-6])$/.test(th[1] || "")) TB = +th[1];
  if (tuneT) { T = tuneT; TB = 0; }
  const opts = ["--host", "127.0.0.1", "--port", BRAIN_PORT, "-t", String(T), ...room(model, has), ...leanOpts(h)];
  if (TB && TB !== T && has("--threads-batch")) opts.push("--threads-batch", String(TB));
  if (has("--parallel")) opts.push("--parallel", "1");
  if (has("--cache-reuse")) opts.push("--cache-reuse", "256");
  const plain = fs.existsSync(path.join(DATA, ".brain-plain"));
  if (!plain && has("--slot-save-path")) opts.push("--slot-save-path", "{saves}");
  if (!plain && has("--cache-ram")) opts.push("--cache-ram", "0");
  if (has("--poll <")) opts.push("--poll", "0");
  // Qwen (v2.07): its own chat format, read from the model file, and its thinking out loud switched off, so she
  // answers straight away (thinking would use up her room for an answer before a word of it was said).
  if (model && thinks(model.name) && has("--jinja")) { opts.push("--jinja"); if (has("--reasoning-budget")) opts.push("--reasoning-budget", "0"); }
  const files = model ? [model] : [];
  const args = model ? ["-m", `{file:${model.name}}`] : [];
  const base = crypto.createHash("sha1").update(JSON.stringify([args, opts, files.map(f => [f.name, f.size, f.mtime])])).digest("hex").slice(0, 16);
  let lora = null; const lp = cfg("localLora");
  if (lp && noLora !== base) { try { const st = fs.statSync(lp); if (st.isFile()) lora = { path: lp, name: path.basename(lp), size: st.size, mtime: Math.round(st.mtimeMs) }; } catch {} }
  if (lora) { files.push(lora); args.push("--lora", `{file:${lora.name}}`); }
  args.push(...opts);
  const key = crypto.createHash("sha1").update(JSON.stringify([base, lora && [lora.name, lora.size, lora.mtime], app?.program || 0, attempt])).digest("hex").slice(0, 16);
  return { prog, model, lora, files, args, key, base, threads: T };
}

// ---------------- which brain he picked (v2.07) ----------------
// He picks one of the brain models on the phone in ⋯ (her server writes it into config.json as localModel, which
// Termux's brain loop reads too). The one before is kept, so that if the new one won't run on this phone she goes
// back to it by herself and says why, instead of being left without a brain.
export const thinks = name => /qwen/i.test(String(name || ""));
// Words as the brain writes them, with anything between <think> and </think> left out (a Qwen brain that thinks out
// loud anyway, on a brain program too old to be told not to). Call with null at the end for what's left.
export function thinkStripper() {
  let inside = false, pend = "";
  return w => {
    const end = w === null; if (!end) pend += w;
    let out = "";
    for (;;) {
      if (inside) {
        const j = pend.indexOf("</think>");
        if (j < 0) { pend = end ? "" : pend.slice(-7); return out; }
        pend = pend.slice(j + 8).replace(/^\s+/, ""); inside = false; continue;
      }
      const i = pend.indexOf("<think>");
      if (i >= 0) { out += pend.slice(0, i); pend = pend.slice(i + 7); inside = true; continue; }
      let keep = 0; if (!end) for (let k = Math.min(6, pend.length); k > 0; k--) if ("<think>".startsWith(pend.slice(-k))) { keep = k; break; }
      out += pend.slice(0, pend.length - keep); pend = pend.slice(pend.length - keep);
      return out;
    }
  };
}

/** "Llama-3.2-3B-Instruct-abliterated.Q4_0.gguf" -> "Llama 3B"; "Huihui-Qwen3.5-4B-abliterated.Q4_K_S.gguf" -> "Qwen 4B". */
export function label(name) {
  name = path.basename(String(name || "")).replace(/\.gguf$/i, "");
  const fam = (name.match(/qwen|llama|gemma|phi|mistral|aion/i) || [name.split(/[-_.]/)[0]])[0];
  const size = (name.match(/(?:^|[-_.])(\d+(?:\.\d+)?)B(?=[-_.]|$)/i) || [])[1];
  return (fam.charAt(0).toUpperCase() + fam.slice(1).toLowerCase()) + (size ? " " + size + "B" : "");
}
// (kept in a file: Termux's brain loop writes the same note when it is the one that had to go back)
const NOTE = () => path.join(DATA, ".brain-choice-note");
const choiceNote = () => { try { const st = fs.statSync(NOTE()); return now() - st.mtimeMs < 10 * 60000 ? fs.readFileSync(NOTE(), "utf8").trim() : ""; } catch { return ""; } };
// Which folder a brain file is in, said the way he'd type it. Inside her app the file is Termux's (she holds a copy),
// unless Termux doesn't list it, and then it is only in her app.
function folderOf(m, kept) {
  if (SOLO) return "in this app";
  if (IN_APP) { const t = kept.find(x => x.name === m.name); return t ? "Termux " + (t.dir || "~/models") : "only in her app"; }
  const dir = path.dirname(m.path), home = HOME();
  return dir === home || dir.startsWith(home + "/") ? "~" + dir.slice(home.length) : dir;
}
/** The brain models on the phone (in her app, or in Termux for her app to copy), and which one is picked. */
export function brains() {
  const all = models(), named = cfg("localModel"), last = readSmall(".brain-model");
  const picked = (named && all.find(m => m.path === named)) || all[0] || null;
  const kept = IN_APP ? termuxModels("brain") : [];
  return { picked: picked?.name || "", pickedId: picked ? there(picked.path) : "", running: last ? path.basename(last) : "", note: choiceNote(),
    list: all.map(m => ({ tried: tries()[m.name] || "", secs: times()[m.name] || 0, id: there(m.path), name: m.name, label: label(m.name), mb: Math.round(m.size / 1048576), folder: folderOf(m, kept), away: !!m.away })) };
}
/** He picked another one. Returns the error, or "" when it's set (her app or Termux moves to it by itself). */
export function pick(want) {
  const all = models(), m = all.find(x => there(x.path) === want) || all.find(x => x.name === want);       // (by its full path, so the same file name in two folders stays two choices)
  if (!m) return "that brain isn't on this phone";
  const was = brains().pickedId, name = m.name;
  if (was === there(m.path)) return "";
  const before = all.find(x => there(x.path) === was);
  try { fs.writeFileSync(path.join(DATA, ".brain-choice-prev"), (before ? there(before.path) : "") + "\n"); } catch {}
  deps.choose(there(m.path));
  try { fs.rmSync(NOTE(), { force: true }); } catch {} bad = null;
  say(`he picked ${label(name)} for her offline brain${before ? ` (it was ${label(before.name)})` : ""}`, false);
  return "";
}
/** Stays on the brain she has while more arrive: with none picked she'd take the biggest, which a phone may not carry. */
export function keepPick() { if (cfg("localModel")) return; const id = brains().pickedId; if (id) deps.choose(id); }
// The one he picked keeps dying: back to the one before, said once.
function pickedFailed(model, why) {
  const named = cfg("localModel"), prev = readSmall(".brain-choice-prev");
  if (!named || path.basename(named) !== model.name || !prev || path.basename(prev) === model.name) return false;
  deps.choose(prev);
  try { fs.rmSync(path.join(DATA, ".brain-choice-prev"), { force: true }); } catch {}
  const text = `${label(model.name)} wouldn't run on this phone${why ? ` (${why})` : ""}, so she's back on ${label(prev)}`;
  try { fs.writeFileSync(NOTE(), text + "\n"); } catch {}
  say(text, false);
  return true;
}
export const stopTermux = () => stopTermuxBrain();
/** Her trained voice (a LoRA that sits on top of a brain): which one is set, and whether the brain refused it. */
export function layer() { const p = cfg("localLora"); return p ? { name: path.basename(p), refused: !!noLora } : null; }
export function newLayer() { noLora = ""; bad = null; }

// ---------------- what her app says, and what it is told ----------------
export function parse(text) {
  const r = { have: [], saves: [], at: now() };
  for (const line of String(text).split("\n")) {
    const i = line.indexOf(" "), k = i < 0 ? line : line.slice(0, i), v = i < 0 ? "" : line.slice(i + 1);
    if (k === "v") r.v = v; else if (k === "program") r.program = +v || 0; else if (k === "state") r.state = v; else if (k === "key") r.key = v;
    else if (k === "pid") r.pid = +v || 0; else if (k === "started") r.started = +v || 0; else if (k === "room") r.room = +v || 0;
    else if (k === "exits") { const [e, q, c, ran] = v.split(" ").map(Number); Object.assign(r, { exits: e || 0, quick: q || 0, lastExit: c, lastRan: ran || 0 }); }
    else if (k === "fetch") { const m = v.match(/^(\d+) (\d+) (.*)$/); if (m) r.fetch = { got: +m[1], of: +m[2], name: m[3] }; }
    else if (k === "fetch-error") r.fetchError = v;
    else if (k === "have") { const m = v.match(/^(\d+) (.*)$/); if (m) r.have.push({ size: +m[1], name: m[2] }); }
    else if (k === "save") { const m = v.match(/^(\d+) (\d+) (.*)$/); if (m) r.saves.push({ bytes: +m[1], at: +m[2], f: m[3] }); }
    else if (k === "group-app") r.groupApp = v; else if (k === "group-brain") r.groupBrain = v; else if (k === "cores-brain") r.cores = v;
    else if (k === "log") { try { r.log = decodeURIComponent(v.replace(/\+/g, "%20")); } catch {} }
  }
  return r;
}
const say = (detail, once = true) => { if (SOLO) detail = detail.replace(/, so her brain runs in Termux.*| so it's back in Termux for the next half hour| goes back to Termux until it returns/, m => /half hour/.test(m) ? " trying again in two minutes" : /goes back/.test(m) ? " waits for it" : ""); if (once && lastSaid === detail) return; lastSaid = detail; deps.log({ kind: "brain", detail }); };
const termuxBrainPids = () => [".brain-loop-pid", ".brain-pid"].map(f => parseInt(readSmall(f))).filter(p => p > 1 && (() => { try { return /llama|brain-loop/.test(fs.readFileSync(`/proc/${p}/cmdline`, "utf8")); } catch { return false; } })());
// (inside her app, Termux's programs can't be seen from here: its helper says whether it runs one, and stops it)
const termuxBrainUp = () => IN_APP ? termuxState().brain : termuxBrainPids().length > 0;
function stopTermuxBrain() {
  if (IN_APP) { stopInTermux("brain"); return; }
  for (const p of termuxBrainPids()) { try { process.kill(p, "SIGTERM"); } catch {} }
  for (const f of [".brain-loop-pid", ".brain-pid"]) { try { fs.rmSync(path.join(DATA, f), { force: true }); } catch {} }
}
// Where the brain last ran, kept across restarts of her server: its speed inside her app is not its speed in Termux,
// so it is measured afresh when it moves, and only then (a fresh measurement changes how much she sends it to read,
// and with that which saved readings fit).
function moved(to) { if (readSmall(".brain-where") === to) return; try { fs.writeFileSync(path.join(DATA, ".brain-where"), to + "\n"); } catch {} deps.fresh?.(); }
function off(why) {                                      // her app is not (or no longer) the one running the brain
  if (fs.existsSync(MARK())) { try { fs.rmSync(MARK(), { force: true }); } catch {} }
  if (readSmall(".brain-where") === "app") moved("termux");
  if (why) say(why);
  return "run 0\n";
}
// How many of the phone's fast cores are among the ones in a list like "0-4,6".
export function fastOf(list) {
  const freq = [];
  for (let i = 0; i < 32; i++) { try { freq.push(parseInt(fs.readFileSync(`/sys/devices/system/cpu/cpu${i}/cpufreq/cpuinfo_max_freq`, "utf8")) || 0); } catch { break; } }
  const slowest = Math.min(...freq.filter(Boolean), Infinity), fast = freq.map((f, i) => (f > slowest * 1.2 ? i : -1)).filter(i => i >= 0), set = new Set();
  for (const part of String(list || "").split(",")) { const [a, b] = part.split("-").map(Number); if (Number.isFinite(a)) for (let i = a; i <= (Number.isFinite(b) ? b : a); i++) set.add(i); }
  return fast.length ? `${fast.filter(i => set.has(i)).length} of this phone's ${fast.length} fast cores` : "";
}

function answer(r) {
  const prev = app; app = r;
  if (r.log) { try { fs.writeFileSync(path.join(DATA, "logs", "brain-app.log"), r.log); } catch {} }
  if (fs.existsSync(path.join(DATA, ".stopping"))) return off("");
  if (deps.tuning()) return "run 0\n";                                  // robot-tune / robot-speed are timing the brain themselves, in Termux
  if (!r.program) return off("her app has no brain program in it yet, so her brain runs in Termux: run robot-app once to put it in");
  let p = plan();
  if (!p.prog) return off("no brain program found to copy the settings from, so her brain runs in Termux");
  if (!p.model) return off("no brain model found in ~/models");
  if (bad && bad.base === p.base && now() < bad.until) return off("");

  // It keeps dying inside her app: first without the voice adapter, then it is left to Termux for half an hour.
  // (her app counts the deaths per plan, and starts counting afresh when the plan's key changes)
  if (r.quick >= 2 && r.state !== "running") {
    const all = (r.log || "").trim().split("\n").filter(Boolean), errs = all.filter(l => /\bE\b|error|fail|cannot|can't|unable/i.test(l));
    const last = (errs.length ? errs : all).slice(-2).map(l => l.replace(/^[\d.]+\s+[A-Z]\s+/, "")).join(" / ").slice(0, 220);     // (the reason it gave, without its timestamps)
    if (!p.lora) noteTry(p.model.name, "crashed");
    failing = { at: now(), name: p.model.name, why: last || (r.lastExit > 128 ? `Android stopped it (code ${r.lastExit}), most likely for memory` : `it stopped with code ${r.lastExit}`) };
    if (p.lora) { noLora = p.base; say(`her brain won't start with her trained voice inside her app (${last || "no reason given"}); trying without it`, false); p = plan(); }
    else if (pickedFailed(p.model, last)) { attempt++; return "run 0\n"; }
    else {
      bad = { base: p.base, until: now() + (SOLO ? 2 : 30) * 60000, why: last || "exit " + r.lastExit }; attempt++;
      return off(`her brain keeps dying inside her app (exit ${r.lastExit}${last ? ": " + last : ""}), so it's back in Termux for the next half hour`);
    }
  }

  const lines = [`key ${p.key}`];
  for (const f of p.files) lines.push(`file ${f.size} ${f.name}`);
  for (const d of [...drops]) { if (r.saves.some(s => s.f === d)) lines.push(`drop ${d}`); else drops.delete(d); }
  const missing = p.files.filter(f => !r.have.some(h => h.name === f.name && h.size === f.size));
  if (missing.length) {                                 // her app takes its own copy first; Termux keeps the brain meanwhile
    const f = missing[0];
    if (r.fetchError) say(`her app can't take its copy of ${f.name}: ${r.fetchError}`);
    else say(`her app is taking its own copy of ${f.name} (${Math.round(f.size / 1048576)} MB), so it can run her brain itself`);
    lines.push("run 0");
    return lines.join("\n") + "\n";
  }

  // Everything is in place: her app runs it. The one in Termux (if any) lets go of the port first, but not in the
  // middle of an answer: stopped then, the question being answered just broke off (UND_ERR_SOCKET). It moves
  // as soon as that answer is done.
  if (r.state === "running" && r.key === p.key) { if (upSince.key !== p.key + r.started) upSince = { key: p.key + r.started, at: now() }; else if (now() - upSince.at > 60000) noteTry(p.model.name, "worked"); }
  else if (tries()[p.model.name] !== "worked") noteTry(p.model.name, "trying");
  if (termuxBrainUp()) {
    if (deps.busy()) { say("her app is back and ready for her brain; it moves there from Termux once the answer it is giving is done"); lines.push("run 0"); return lines.join("\n") + "\n"; }
    stopTermuxBrain(); say("her brain is moving from Termux into her own app", false);
  }
  { const mark = JSON.stringify({ key: p.key, model: p.model.name, lora: p.lora?.name || "", threads: p.threads, args: p.args, state: r.state, pid: r.pid, cores: r.cores || "", group: r.groupBrain || "", appGroup: r.groupApp || "", appVersion: r.v || "", exits: r.exits || 0 });
    if (mark !== lastMark || !fs.existsSync(MARK())) { lastMark = mark; try { fs.writeFileSync(MARK(), mark + "\n"); } catch {} } }      // (rewritten only when it changes; its time is touched on every report)
  try { fs.writeFileSync(path.join(DATA, ".brain-model"), there(p.model.path) + "\n"); } catch {}      // (written as Termux would: robot-tune and robot-voice read it there)
  moved("app");
  if (r.state === "running" && r.key === p.key && took !== p.key + r.started) {
    took = p.key + r.started;
    say(`her brain is running inside her own app (${p.model.name}, ${p.threads} threads${p.lora ? ", with her trained voice" : ""})`, false);
  }
  // Which cores it may use, written down when Android moves it to another group, and otherwise at most every ten
  // minutes: a warm phone takes single cores away and gives them back every few seconds, and each change used
  // to be a line in her log.
  if (r.state === "running" && r.cores && (r.groupBrain !== coresSaid.group || (r.cores !== prev?.cores && now() - coresSaid.at > 10 * 60000)) && (coresSaid = { at: now(), group: r.groupBrain }))
    say(`inside her app, Android lets her brain use cores ${r.cores}${fastOf(r.cores) ? ": " + fastOf(r.cores) : ""}${r.groupBrain ? `; its group is "${r.groupBrain.replace(/^\//, "") || "none"}"` : ""}`, false);

  // Started while her app was in the background, the brain can be left in the background's group after she
  // comes to the front. When that lasts, and the brain is doing nothing, it is started again where she is now.
  apart = r.state === "running" && r.groupApp && r.groupBrain && r.groupApp !== r.groupBrain ? apart + 1 : 0;
  if (apart >= 6 && /top-app/.test(r.groupApp) && !deps.busy() && now() - restartAskedAt > 10 * 60000) {
    restartAskedAt = now(); apart = 0; lines.push("restart 1");
    say(`her brain was left in Android's "${r.groupBrain.replace(/^\//, "")}" group while her app is in "${r.groupApp.replace(/^\//, "")}"; starting it again so it gets her app's cores`, false);
  }
  // Resting while the toy car is driven (Oct 22: Android ended Termux four times in 20 minutes of driving, for memory):
  // her app lets the brain go (about 1.2 GB back) and keeps the mark, so Termux doesn't start one either.
  if (resting() && !deps.busy()) { lines.push("run 0"); return lines.join("\n") + "\n"; }
  lines.push("run 1");
  for (const a of p.args) lines.push(`arg ${a}`);
  return lines.join("\n") + "\n";
}

// ---------------- resting while she drives the car ----------------
// rest(true) while the car's picture is live; a question for the brain wakes it for 3 minutes (wake()).
let rest = false, wokeUntil = 0;
export const resting = () => rest && now() > wokeUntil;
export function setRest(on) { const was = resting(); rest = !!on; if (!rest) wokeUntil = 0; return was !== resting(); }
export function wake() { if (!resting()) return false; wokeUntil = now() + 3 * 60000; return true; }

// ---------------- for the rest of her server ----------------
const fresh = () => !!app && now() - app.at < 20000;
/** Her app is the one running the brain (or about to: files in place, told to run). */
export const active = () => fresh() && fs.existsSync(MARK());
/** Her app has stopped reporting (closed, or killed): the brain it ran went with it. True the first time that is noticed. */
export function sweep() {
  if (fresh() || !fs.existsSync(MARK())) return false;
  off("her app has stopped answering, so her brain goes back to Termux until it returns");
  return true;
}
/** Changes whenever the brain inside her app is a new one (what it had read is gone). */
export const token = () => `app-${app?.pid || 0}-${app?.started || 0}`;
/** The brain program is alive inside her app. */
export const running = () => active() && app.state === "running";
/** The saved readings her app holds (null when her app isn't running the brain). */
export const saves = () => active() ? app.saves.filter(s => /^notes-[0-9a-f]+\.bin$/.test(s.f) && !drops.has(s.f)).sort((a, b) => b.at - a.at) : null;
export const dropSave = name => { drops.add(name); };
/** Nessari Solo: why her offline brain isn't answering, in words for him ("" when nothing is wrong, or anywhere else). */
export function why() {
  if (!SOLO) return "";
  if (app?.fetch) return "";
  const m = models()[0];
  if (!m) return "I don't have a brain yet. In my settings, under Brain, tap \"Find files for her\".";
  if (!app) return now() - bornAt < 15000 ? "My offline brain is still waking up. Give me a few seconds." : "My offline brain can't start: the part of this app that runs it isn't answering. Close the app fully and open it again.";
  if (!app.program) return "My offline brain can't start: this copy of the app is missing the program that runs it. Install the app again.";
  if (failing && now() - failing.at < 10 * 60000 && failing.name === m.name && !(app.state === "running" && now() - app.started > 120000)) return `My offline brain, ${m.name}, won't run on this phone: ${failing.why}.`;
  if (app.state !== "running") return app.exits ? `My offline brain stopped (code ${app.lastExit}). I'm starting it again.` : "My offline brain is starting. Give me a minute.";
  return "My offline brain is still loading. A big file can take a minute or two.";
}
const bornAt = Date.now();
let failing = null;                                      // { at, name, why }: the last time it gave up on a brain file

export function info() {
  if (!app) return null;
  const p = fresh() ? plan() : null;
  return { seen: app.at, fresh: fresh(), active: active(), state: app.state, version: app.v, program: !!app.program, cores: app.cores || "", group: app.groupBrain || "", appGroup: app.groupApp || "",
    saves: app.saves.length, savesMB: Math.round(app.saves.reduce((n, x) => n + x.bytes, 0) / 1048576), keeps: !!p?.args.includes("--slot-save-path"), lora: p?.lora?.name || "", roomMB: Math.round((app.room || 0) / 1048576),
    exits: app.exits || 0, fetch: app.fetch || null, fetchError: app.fetchError || "", fallback: bad && now() < bad.until ? bad.why || "kept dying" : "", model: p?.model?.name || "", threads: p?.threads || 0 };
}

// Finding the fastest number of threads, with the brain where it really runs. Her app restarts the brain for each
// number; `bench` (her server's own speed test) times it. Returns the rows and what was chosen.
let tuning = false;
export async function tune(bench, health, list = [2, 3, 4, 5, 6]) {
  if (tuning) return { error: "already tuning" };
  if (!active()) return { error: "her app isn't running her brain" };
  tuning = true;
  const rows = [], wait = ms => new Promise(r => setTimeout(r, ms));
  try {
    for (const t of list) {
      tuneT = t;
      const want = () => plan().key;
      let up = false;
      for (let i = 0; i < 100 && !up; i++) { await wait(1500); up = fresh() && app.state === "running" && app.key === want() && await health(); }
      if (!up) { rows.push({ threads: t, read: 0, write: 0 }); continue; }
      const s = await bench(); rows.push({ threads: t, read: +(s?.read || 0).toFixed(1), write: +(s?.write || 0).toFixed(1), cores: app.cores || "", group: app.groupBrain || "" });
      await wait(3000);                                 // a breather, so heat from one run doesn't hurt the next
    }
    const ok = rows.filter(r => r.read > 0 && r.write > 0);
    if (!ok.length) return { rows, error: "no run finished" };
    // the fewest threads within 10% of the best, for reading and for writing (her face and eyes need cores too)
    const bestR = Math.max(...ok.map(r => r.read)), bestW = Math.max(...ok.map(r => r.write));
    const tb = ok.find(r => r.read >= bestR * 0.9), tw = ok.find(r => r.write >= bestW * 0.9);
    fs.writeFileSync(path.join(DATA, ".brain-threads"), `${tw.threads} ${tb.threads} ${plan().model?.name || ""}\n`);
    deps.log({ kind: "brain", detail: `tuned inside her app: ${tb.threads} threads to read (${tb.read}/s), ${tw.threads} to write (${tw.write}/s); tried ${ok.map(r => `${r.threads}:${r.read}/${r.write}`).join(" ")}` });
    return { rows, read: tb, write: tw };
  } finally { tuneT = null; tuning = false; deps.fresh?.(); }
}

// A model only Termux has, handed through from Termux's helper to her app as it comes (no second copy is kept here).
export async function relay(f, res, send) {
  let r; try { r = await helper("/model?name=" + encodeURIComponent(f.name), undefined, 30000); } catch (e) { send(res, 503, { error: "Termux has this model, and Termux isn't running" }); return; }
  if (!r.ok || !r.body) { send(res, 502, { error: "Termux's helper couldn't hand over " + f.name }); return; }
  res.writeHead(200, { "content-type": "application/octet-stream", "content-length": f.size });
  const rd = r.body.getReader();
  try { for (;;) { const { value, done } = await rd.read(); if (done) break; if (!res.write(Buffer.from(value))) await new Promise(ok => res.once("drain", ok)); } res.end(); }
  catch { res.destroy(); }
}

export async function handle(req, res, url, send) {
  const p = url.pathname;
  if (p === "/api/brain/host" && req.method === "POST") {
    let body = ""; for await (const c of req) { body += c; if (body.length > 200000) break; }
    const out = answer(parse(body));
    if (fs.existsSync(MARK())) { try { const t = new Date(); fs.utimesSync(MARK(), t, t); } catch {} }
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }); res.end(out);
    return true;
  }
  if (p === "/api/brain/file" && req.method === "GET") {       // a brain file, for her app's own copy (only the ones in the plan)
    const f = plan().files.find(x => x.name === url.searchParams.get("name"));
    if (!f) { send(res, 404, { error: "not one of her brain's files" }); return true; }
    if (f.away) { await relay(f, res, send); return true; }
    res.writeHead(200, { "content-type": "application/octet-stream", "content-length": f.size });
    fs.createReadStream(f.path).on("error", () => res.destroy()).pipe(res);
    return true;
  }
  if (p === "/api/brain/where") { send(res, 200, info() || { seen: 0 }); return true; }
  return false;
}
