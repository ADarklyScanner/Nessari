// Darkly Robot brain server. Runs in Termux on the robot's phone.
// - Serves the face / control panel page at http://127.0.0.1:3000
// - Holds the Claude API key and forwards requests to Claude (online brain)
// - Forwards to the local llama-server (offline Nessari brain)
// - Reads and writes the robot's own files (personality, memory, body, logs)
// No npm packages needed. Node 22+.

import "./certs.js";                           // (first: who to trust online inside her app, before any secure connection)
import { issuerOf } from "./certs.js";
import { geminiChat } from "./gemini-native.js";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import * as phone from "./phone.js";
import * as host from "./brainhost.js";
import * as ears from "./hearhost.js";
import * as darkly from "./darkly.js";
import * as claudeLink from "./claude-link.js";
import * as busy from "./busy.js";
import * as lookups from "./lookups.js";
import * as library from "./library.js";
import * as web from "./web.js";
import * as car from "./car.js";
import * as trips from "./trips.js";
import * as hands from "./hands.js";
import * as macro from "./macro.js";
import * as look from "./look.js";
import * as heard from "./heard.js";
import * as self from "./self.js";
hands.setup({ name: () => { try { const j = JSON.parse(fs.readFileSync(path.join(DATA, "personality.json"), "utf8")); return { name: j.name || "Nessari", heardAs: j.heardAs || "", extra: ["robot"] }; } catch { return { name: "Nessari" }; } } });
import * as recap from "./recap.js";
import * as friend from "./friend.js";
import { makeMemory, readSummary, TALK_GAP_MS } from "./core-memory.js";
import { IN_APP, execFile as hostExecFile, here, termuxModels, helper, helperUp } from "./inapp.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.ROBOT_DATA || path.join(ROOT, "data");
library.setup(ROOT, DATA);
const PUBLIC = path.join(ROOT, "public");
const LOG_FILE = path.join(DATA, "logs", "robot-log.jsonl");

fs.mkdirSync(path.join(DATA, "logs"), { recursive: true });

// Photos, videos and voice memos go to the phone's gallery (Pictures/Nessari) when Termux has storage access.
const SHARED = path.join(os.homedir(), "storage", "shared");
function mediaDir(kind) {
  const base = fs.existsSync(SHARED) ? path.join(SHARED, kind === "voice" ? "Recordings" : kind === "video" ? "Movies" : "Pictures", "Nessari")
                                     : path.join(DATA, "media", kind);
  fs.mkdirSync(base, { recursive: true });
  return base;
}
trips.at(path.join(DATA, "trips"), fs.existsSync(SHARED) ? path.join(SHARED, "Pictures", "Nessari") : "");
// Macro burst (v2.18): Open Camera for close-ups, its shots filed into the project's own folder when he leaves it.
macro.setup({ shell: (c, ms) => phone.adbShell(c, ms), frontApp: () => phone.frontApp(), busy, trips, dataDir: DATA,
  scan: files => run("termux-media-scan", files, 15000), log: e => log(e) });
// The phone as her (v2.18): morning hello, her tones, her lock-screen look, the recent-apps list, voice typing's fixes (look.js).
look.setup({ shell: (c, ms) => phone.adbShell(c, ms), busy, dataDir: DATA, said: (k, t) => heard.add(k, t), settings: () => savedSettings(), log: e => log(e), scan: files => run("termux-media-scan", files, 15000),
  name: () => { try { const j = JSON.parse(fs.readFileSync(path.join(DATA, "personality.json"), "utf8")); return { name: j.name || "Nessari", heardAs: j.heardAs || "" }; } catch { return { name: "Nessari" }; } },
  weather: async () => { const r = await timedFetch(`http://127.0.0.1:${PORT}/api/weather`, {}, 12000); return r.ok ? r.json() : null; } });
// v2.22: what she says out loud outside a talk (heard.js), and who she is and what changed in her (self.js)
heard.setup({ dataDir: DATA });
self.setup({ root: ROOT });
busy.onSay((kind, text) => heard.add(kind, text));
const herName = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA, "personality.json"), "utf8")).name || "Nessari"; } catch { return "Nessari"; } };
// his day's recap, every evening (recap.js): a notification from her app, or from Termux when her app isn't looking
recap.setup({ dataDir: DATA, media: fs.existsSync(SHARED) ? [path.join(SHARED, "Pictures", "Nessari"), path.join(SHARED, "Recordings", "Nessari")] : [],
  notify: (title, words) => { if (!busy.tell(title, words)) run("termux-notification", ["--title", "Nessari: " + title, "--content", words, "--id", "nessari-recap"], 5000); } });
recap.start();
async function readRaw(req, limit) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw new Error("File too large"); chunks.push(c); }
  return Buffer.concat(chunks);
}

// ---- remote control from another phone on the same Wi-Fi (off unless config.json has "remote": true) ----
const remote = { queue: [], state: {}, photo: null, seenAt: 0 };   // seenAt: when the remote page last asked for anything
// live video: offers from her page and answers from viewers, keyed by session (no trickle ICE; same Wi-Fi)
const rtc = {};
const isLocal = req => { const a = req.socket.remoteAddress || ""; return a === "127.0.0.1" || a === "::1" || a === "::ffff:127.0.0.1"; };
function lanIPs() {
  return Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === "IPv4" && !i.internal).map(i => i.address);
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
// Writing one of her files so it is never half-written: the new copy goes to a hidden .<name>.tmp next to it,
// is pushed all the way to the flash, then takes the file's place in one step. If the phone dies mid-write, the
// old file is still whole (the dot in front keeps the leftover out of the file listings).
export function writeAtomic(file, data) {
  const tmp = path.join(path.dirname(file), "." + path.basename(file) + ".tmp");
  const fd = fs.openSync(tmp, "w");
  try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

// config.json is asked for many times a second in places; it's re-read only when the file has actually changed
// (a stat is far cheaper than reading and parsing it every time). Edits made outside the server still show up.
let configCache = { mtime: -1, value: null };
function config() {
  const file = path.join(DATA, "config.json");
  let mtime = 0; try { mtime = fs.statSync(file).mtimeMs; } catch {}
  if (!configCache.value || mtime !== configCache.mtime) {
    configCache = { mtime, value: {
      port: 3000,
      claudeModel: "claude-sonnet-5-5",
      localUrl: "http://127.0.0.1:8080",
      whisperUrl: "http://127.0.0.1:8081",
      ...readJson(file, {})
    } };
  }
  return { ...configCache.value };
}

// The brain model he picked (v2.07), as localModel in config.json: Termux's brain loop and her app both read it there.
function chooseBrain(file) {
  const f = path.join(DATA, "config.json"), c = readJson(f, {});
  if (file) c.localModel = file; else delete c.localModel;
  writeAtomic(f, JSON.stringify(c, null, 2) + "\n");
}

// Keys live in ~/.robot-key, one per line. Line 1 is the main key; the rest are backups,
// used in order when a key is out of credit, rate-limited, or rejected.
// Lines starting with # are ignored, so you can label them.
function apiKeys() {
  const keys = [];
  if (process.env.ANTHROPIC_API_KEY) keys.push(process.env.ANTHROPIC_API_KEY.trim());
  for (const f of [path.join(os.homedir(), ".robot-key"), path.join(DATA, ".key")]) {
    try {
      for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
        const k = line.trim();
        if (/^sk-ant-\S{20,}$/.test(k) && !keys.includes(k)) keys.push(k);   // only real-looking keys; stray text is ignored
      }
    } catch {}
  }
  return keys;
}
// Gemini keys: ~/.robot-gemini-key, same format (one per line, # for labels).
function geminiKeys() {
  const keys = [];
  if (process.env.GEMINI_API_KEY) keys.push(process.env.GEMINI_API_KEY.trim());
  try {
    for (const line of fs.readFileSync(path.join(os.homedir(), ".robot-gemini-key"), "utf8").split(/\r?\n/)) {
      const k = line.trim();
      if (GEMINI_KEY_RE.test(k) && !keys.includes(k)) keys.push(k);         // only real-looking keys; stray text is ignored
    }
  } catch {}
  return keys;
}
let activeGemini = 0;
const GEMINI_KEY_FILE = () => path.join(os.homedir(), ".robot-gemini-key");
// (v2.27) Old keys start "AIza"; AI Studio's keys since May 2026 are "auth keys" that start "AQ." (with a dot).
const GEMINI_KEY_RE = /^[\w.-]{30,}$/;
// For her chats an "AQ." key goes in Google's own x-goog-api-key header (AI Studio's documented way): as a Bearer token
// Google reads it as a sign-in token and turns it down. "AIza" keys go as before. The model list always uses the header.
export const geminiAuth = key => /^AQ\./.test(key) ? { "x-goog-api-key": key } : { authorization: "Bearer " + key };
const geminiKeyHeader = key => ({ "x-goog-api-key": key });
// (v2.30) One chat with Gemini, OpenAI-style in and out: "AQ." keys go to Google's own address, older keys as before.
const askGemini = (key, model, body, ms = 90000) => geminiChat({ fetch: timedFetch, base: GEMINI_BASE, key, model, body, ms });
// Only her own page may change it: a JSON request from her own address (a web page elsewhere can't send one).
const fromHerPage = req => /^application\/json\b/i.test(req.headers["content-type"] || "") &&
  (!req.headers.origin || /^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(req.headers.origin) && Number(req.headers.origin.split(":").pop()) === PORT);
async function geminiKeyRoute(req, res) {
  const file = GEMINI_KEY_FILE();
  const savedHere = () => { try { return fs.readFileSync(file, "utf8").split(/\r?\n/).some(l => GEMINI_KEY_RE.test(l.trim())); } catch { return false; } };
  const fresh = () => { geminiModelList = null; geminiModelCache = null; activeGemini = 0; };
  if (req.method === "GET") return send(res, 200, { saved: savedHere(), count: geminiKeys().length, fromEnv: !!process.env.GEMINI_API_KEY });
  if (!fromHerPage(req)) return send(res, 403, { error: "Change the Gemini key from her own settings." });
  if (req.method === "DELETE") {
    fs.rmSync(file, { force: true }); fresh();
    log({ kind: "key", detail: "Gemini key removed in her settings" });
    return send(res, 200, { ok: true, said: "Removed. Gemini is off until you paste a key again." });
  }
  if (req.method !== "POST") return send(res, 405, { error: "GET, POST or DELETE" });
  let body = {};
  try { body = await readBody(req, 4096); } catch {}
  const using = (BRAIN_ORDER[savedSettings().brain || "local"] || []).includes("gemini");
  const tail = using ? " Gemini is one of her online brains now." : " To use it, set Brain to \"Gemini, then Claude, then offline\".";
  // (v2.28) "Test the key": the saved key, checked again, with what actually went wrong
  if (body.check) {
    const key = savedHere() ? fs.readFileSync(file, "utf8").split(/\r?\n/).map(l => l.trim()).find(l => GEMINI_KEY_RE.test(l)) : "";
    if (!key) return send(res, 400, { error: "No Gemini key is saved on this phone yet." });
    const c = await probeGemini(key); fresh();
    log({ kind: "key", detail: "Gemini key tested: " + probeWords(c) });
    return send(res, 200, { ok: c.works === true && c.talks !== false, said: probeWords(c) + (c.works && c.talks !== false ? tail : "") });
  }
  const key = String(body.key || "").trim();
  if (!GEMINI_KEY_RE.test(key)) return send(res, 400, { error: "That doesn't look like a Gemini API key. In Google AI Studio, copy the whole key (it starts with AQ. or AIza)." });
  const c = await probeGemini(key);
  if (c.works === false) return send(res, 400, { error: `Google turned that key down (${c.why}). Check you copied all of it, or make a new one in Google AI Studio.` });
  const tmp = path.join(path.dirname(file), ".robot-gemini-key.tmp");          // (written readable by her alone from the start)
  fs.rmSync(tmp, { force: true });
  fs.writeFileSync(tmp, `# Gemini key, set in her settings ${new Date().toISOString().slice(0, 10)}\n${key}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
  fresh();
  log({ kind: "key", detail: "Gemini key saved in her settings: " + probeWords(c) });
  return send(res, 200, { ok: true, checked: c.works === true, talks: c.talks, said: "Saved. " + probeWords(c) + (c.works && c.talks !== false ? tail : "") });
}
// What went wrong, in words, from a failed fetch or Google's own answer (never the key itself).
async function whyNot(r, e, key, ms) {
  let why;
  if (e) {
    const c = e.cause || {};
    why = e.name === "AbortError" || /abort/i.test(e.message) ? `Google didn't answer within ${ms / 1000} seconds`
      : `couldn't reach Google: ${[c.code, c.message || e.message].filter(Boolean).join(", ")}`;
    if (/CERT|ISSUER|SELF_SIGNED/i.test(c.code || "")) {               // (v2.29: who's in the way, by name)
      const who = await issuerOf(new URL(GEMINI_BASE).hostname).catch(() => null);
      if (who && /pcapdroid/i.test(who.issuer + " " + who.root)) why += ". PCAPdroid is decrypting this phone's traffic: turn off its TLS decryption (or leave Nessari out of it) and test again";
      else if (who && who.issuer) why += `. The certificate this phone was shown is signed by ${who.issuer}${who.root && who.root !== who.issuer ? " (root " + who.root + ")" : ""}`;
    }
  } else {
    let j = {}; try { j = JSON.parse(await r.text()); } catch {}
    const g = (Array.isArray(j) ? j[0] : j)?.error || {};
    why = `Google answered ${r.status}${g.status ? " " + g.status : ""}${g.message ? ": " + String(g.message).slice(0, 220) : ""}`;
  }
  return key ? why.split(key).join("[the key]") : why;
}
/** Asks Google about a key: the model list (does Google take it?), then a one-word chat the way her talks go. */
async function probeGemini(key) {
  const out = { works: null, talks: null, why: "", chatWhy: "" };
  try {
    const r = await timedFetch(`${GEMINI_BASE}/models?pageSize=1`, { headers: geminiKeyHeader(key) }, 10000);
    if (r.ok) out.works = true; else { out.works = [400, 401, 403].includes(r.status) ? false : null; out.why = await whyNot(r, null, key); }
  } catch (e) { out.why = await whyNot(null, e, key, 10000); }
  if (!out.works) return out;
  try {
    geminiModelList = null;
    // (v2.31) a short wait for each, and only two: a busy Gemini means the key works, and his test shouldn't take a minute
    for (const model of (await geminiModels(key)).slice(0, 2)) {
      try {
        const r = await askGemini(key, model, { messages: [{ role: "user", content: "Say hi." }], max_tokens: 5 }, 10000);
        if (r.ok) { out.talks = true; out.chatWhy = ""; break; }
        out.talks = [400, 401, 403, 404].includes(r.status) ? false : geminiBusy(r.status) || r.status === 429 ? "busy" : null;
        out.chatWhy = await whyNot(r, null, key);
        if (out.talks !== "busy") break;
      } catch (e) { out.talks = "busy"; out.chatWhy = await whyNot(null, e, key, 10000); }
    }
  } catch (e) { out.chatWhy = await whyNot(null, e, key, 10000); }
  return out;
}
const probeWords = c => c.works === true
  ? (c.talks === true ? "Google took the key, and a test chat with Gemini worked."
    : c.talks === false ? `Google took the key, but turned down a test chat (${c.chatWhy}). Tell Claude this line, and the way she asks Gemini can be changed to suit this key.`
    : c.talks === "busy" ? `Google took the key, and it works. Gemini is just busy right now (${c.chatWhy}); a chat with her then goes to her next brain.`
    : `Google took the key; the test chat didn't finish (${c.chatWhy}).`)
  : c.works === false ? `Google turned the key down (${c.why}).`
  : `I couldn't check it with Google (${c.why}).`;
const GEMINI_BASE = process.env.ROBOT_GEMINI_URL || "https://generativelanguage.googleapis.com/v1beta";

// Gemini models to try, best first: newest stable Flash, older Flash versions, then Flash-Lite.
// When one is overloaded ("high demand"), the next is tried. config.json "geminiModel" forces one.
let geminiModelCache = null;          // first choice, shown on the Status tab
let geminiModelList = null;
async function geminiModels(key) {
  const cfg = config().geminiModel;
  if (cfg && cfg !== "auto") return [cfg];
  if (geminiModelList) return geminiModelList;
  let list = [];
  try {
    const r = await timedFetch(`${GEMINI_BASE}/models?pageSize=200`, { headers: geminiKeyHeader(key) }, 8000);
    const j = await r.json();
    const names = (j.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map(m => String(m.name).replace(/^models\//, ""));
    const byVersion = re => names.map(n => [n, n.match(re)]).filter(([, m]) => m)
      .sort((a, b) => parseFloat(b[1][1]) - parseFloat(a[1][1])).map(([n]) => n);
    // (v2.31) newest Flash, then newest Flash-Lite (lighter, so seldom as busy), then the next of each: a busy Flash
    // is followed by a Flash-Lite at once, not by three older Flash models that are busy too
    const flash = byVersion(/^gemini-(\d+(?:\.\d+)?)-flash$/), lite = byVersion(/^gemini-(\d+(?:\.\d+)?)-flash-lite$/);
    list = [flash[0], lite[0], flash[1], lite[1]].filter(Boolean);
    for (const alias of ["gemini-flash-latest", "gemini-flash-lite-latest"]) if (names.includes(alias) && !list.length) list.push(alias);
  } catch {}
  if (!list.length) list = ["gemini-2.5-flash", "gemini-2.5-flash-lite"];
  geminiModelList = list.slice(0, 4);
  geminiModelCache = geminiModelList[0];
  log({ kind: "brain", detail: "Gemini models: " + geminiModelList.join(", ") });
  return geminiModelList;
}
const geminiBusy = status => status === 500 || status === 503 || status === 504;
const geminiKeyProblem = (status, text) =>
  status === 401 || status === 403 || status === 429 || (status === 400 && /api key|API_KEY/i.test(text));

let activeKey = 0;                 // index of the key currently in use
const apiKey = () => apiKeys()[activeKey] || apiKeys()[0] || "";

// Errors where a different key could work: bad/disabled key, no credit, rate limit.
function keyProblem(status, text) {
  if (status === 401 || status === 403 || status === 429) return true;
  return status === 400 && /credit|billing|balance/i.test(text);
}

// v1.73: a Claude key that's refused for a reason that won't fix itself in a minute (rejected, or out of credit) is
// left to rest instead of being tried before every answer. With every key resting she counts as having no Claude key,
// so her page goes straight to the next brain. Remembered across restarts by a fingerprint of the key (never the key
// itself); a new or changed key in ~/.robot-key is tried at once.
const CLAUDE_REST_FILE = path.join(DATA, ".claude-rest.json");
const CLAUDE_REST_MS = { rejected: 24 * 3600e3, "out of credit": 6 * 3600e3 };
const keyPrint = k => crypto.createHash("sha256").update(k).digest("hex").slice(0, 16);
let claudeRest = (() => { try { return JSON.parse(fs.readFileSync(CLAUDE_REST_FILE, "utf8")) || {}; } catch { return {}; } })();
function claudeDeadWhy(status, text) {
  if (status === 401 || status === 403) return "rejected";
  if (status === 400 && /credit|billing|balance/i.test(text)) return "out of credit";
  return "";
}
function restClaudeKey(k, i, why) {
  claudeRest[keyPrint(k)] = { until: Date.now() + CLAUDE_REST_MS[why], why };
  try { writeAtomic(CLAUDE_REST_FILE, JSON.stringify(claudeRest)); } catch {}
  log({ kind: "key", detail: `Claude key #${i + 1} was ${why}: not trying it again for ${CLAUDE_REST_MS[why] / 3600e3} hours (a new key in ~/.robot-key is tried at once)` });
}
const claudeResting = k => { const r = claudeRest[keyPrint(k)]; return !!r && r.until > Date.now(); };
// [index, key] for each key that isn't resting, in order
const liveClaudeKeys = () => apiKeys().map((k, i) => [i, k]).filter(([, k]) => !claudeResting(k));

function log(entry) {
  try {
    fs.appendFileSync(LOG_FILE, JSON.stringify({ t: new Date().toISOString(), ...entry }) + "\n");
  } catch {}
}

// The last n lines, read from the end of the file (only its last 256 KB), so a big log doesn't get read whole each time.
function tailLog(n) {
  try {
    const size = fs.statSync(LOG_FILE).size, take = Math.min(size, 256 * 1024), buf = Buffer.alloc(take);
    const fd = fs.openSync(LOG_FILE, "r");
    try { fs.readSync(fd, buf, 0, take, size - take); } finally { fs.closeSync(fd); }
    let text = buf.toString("utf8");
    if (take < size) text = text.slice(text.indexOf("\n") + 1);        // (the first line is likely a partial one)
    const lines = text.trim().split("\n");
    return lines.slice(-n).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}
// Nothing in the log is thrown away, but the live file is kept small: when it is over 5 MB, or was last written in
// an earlier month, it is renamed logs/robot-log-YYYY-MM.jsonl (-2, -3... if that name is taken) and a fresh one
// starts under the usual name, so every script that reads robot-log.jsonl keeps working. Checked at start and daily.
function rotateLog(file = LOG_FILE, maxBytes = 5 * 1024 * 1024) {
  try {
    const st = fs.statSync(file, { throwIfNoEntry: false }); if (!st || !st.size) return;
    const month = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const was = month(st.mtime);
    if (st.size <= maxBytes && was === month(new Date())) return;
    const ext = path.extname(file), base = path.join(path.dirname(file), path.basename(file, ext) + "-" + was);
    let to = base + ext; for (let i = 2; fs.existsSync(to); i++) to = `${base}-${i}${ext}`;
    fs.renameSync(file, to);
    log({ kind: "boot", detail: `log put away as ${path.basename(to)} (${(st.size / 1048576).toFixed(1)} MB); starting a fresh one` });
  } catch {}
}
rotateLog();
setInterval(rotateLog, 24 * 3600 * 1000).unref?.();

// The files her page saves on its own all day (conversations, notes about him, what she's seen...): writing one is
// not news, so it gets no log line. Deletes and his own edits in the Files tab still do.
const ROUTINE_FILE = /^\/?(?:conversations\/|talk\/|talk\.json$|memories\/|memory\.md$|events\/|scenes\.json$|people\.json$|said-recently\.json$|world\.json$|stats\.json$|settings\.json$|reminders\.json$|darkly-news\.json$|car-trips\.json$|car-places\.json$)/;

// Keep every file operation inside the data folder.
function safePath(rel) {
  const p = path.resolve(DATA, String(rel || "").replace(/^\/+/, ""));
  if (p !== DATA && !p.startsWith(DATA + path.sep)) throw new Error("Path is outside the robot's files");
  return p;
}

async function readBody(req, limit = 12 * 1024 * 1024) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw new Error("Request too large"); chunks.push(c); }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function send(res, status, body, type = "application/json") {
  // An answer already streaming (her words, sent a few at a time) can't start over with a new status: writing one
  // again threw inside the error handler and took her whole server down mid-answer, and the page showed only
  // "network error" (v2.04). So it gets the reason as its last event, and ends the way a finished answer does.
  if (res.headersSent) {
    if (!res.writableEnded) try { if (res.sse) res.write("data: " + JSON.stringify({ done: true, error: body?.error || "something went wrong" }) + "\n\n"); res.end(); } catch {}
    return;
  }
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(type === "application/json" && !Buffer.isBuffer(body) ? JSON.stringify(body) : body);   // files are sent as they are
}

async function timedFetch(url, opts = {}, ms = 60000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  if (opts.signal) { if (opts.signal.aborted) c.abort(); else opts.signal.addEventListener("abort", () => c.abort(), { once: true }); }   // the caller gave up
  try { return await fetch(url, { ...opts, signal: c.signal }); }
  catch (e) { if (/^https:/.test(String(url))) markOffline(); throw e; }   // the internet just failed: don't make her wait on it again
  finally { clearTimeout(t); }
}

let onlineCache = { at: 0, ok: false };
const markOffline = () => { onlineCache = { at: Date.now(), ok: false }; };
// Believed for a minute while the internet is fine (a failed request marks it offline at once, see timedFetch);
// re-checked every 15 seconds while it's down, so she notices it coming back.
// v2.0: she's offline first, so nothing leaves the phone just to see whether the internet is there. It's checked
// only when he has picked an online brain that has a key, and then only at that brain's own address.
function savedSettings() { try { return JSON.parse(fs.readFileSync(path.join(DATA, "settings.json"), "utf8")) || {}; } catch { return {}; } }
busy.setIdle(() => savedSettings().listen === "always" ? "Listening" : "Idle");     // (her app's notification when nothing is going on)
const BRAIN_ORDER = { auto: ["gemini", "claude"], "auto-claude": ["claude", "gemini"], gemini: ["gemini"], claude: ["claude"], local: [] };
function onlineBrains() {
  const order = BRAIN_ORDER[savedSettings().brain || "local"] ?? [];
  const have = { gemini: geminiKeys().length > 0, claude: liveClaudeKeys().length > 0 };
  return order.filter(b => have[b]);
}
let onlineChecked = false;
async function checkOnline() {
  const want = onlineBrains();
  if (!want.length) { onlineChecked = false; return false; }
  onlineChecked = true;
  if (Date.now() - onlineCache.at < (onlineCache.ok ? 60000 : 15000)) return onlineCache.ok;
  let ok = false;
  const ping = want[0] === "gemini" ? "https://generativelanguage.googleapis.com/" : "https://api.anthropic.com/v1/models";
  try { const r = await timedFetch(ping, { method: "GET" }, 4000); ok = r.status > 0; } catch {}
  onlineCache = { at: Date.now(), ok };
  return ok;
}

// "ok" (ready), "loading" (started, still reading the model into memory) or "down"
// The answer is kept for 5 seconds: /api/status, warm-ups and hearing all ask, often in the same breath.
// (maxAge 0 = ask the brain itself, for the loops that wait on it coming up)
let localStateCache = { at: 0, value: "" };
async function localState(maxAge = 5000) {
  if (localStateCache.value && Date.now() - localStateCache.at < maxAge) return localStateCache.value;
  let value;
  try {
    const r = await timedFetch(config().localUrl + "/health", {}, 2000);
    if (r.ok) setTimeout(benchBrain, 0);
    value = r.ok ? "ok" : r.status === 503 ? "loading" : "down";
  } catch { value = brainBusy() ? "ok" : "down"; }
  localStateCache = { at: Date.now(), value };
  return value;
}
async function checkLocal() { return (await localState()) === "ok"; }

// The whole point is that she works with no internet, so the offline brain is looked after:
// if it isn't running, start it (brain.sh picks a model that fits), at most once every 2 minutes.
const BRAIN_SH = path.join(ROOT, "brain.sh");
// Which processor cores Android lets her brain use right now. Android gives the app on the screen (her face, in
// Chrome) every core and may keep background apps (Termux, where the brain runs) off the fast ones.
function brainCores() {
  let allowed = "";
  try { allowed = (fs.readFileSync("/proc/self/status", "utf8").match(/Cpus_allowed_list:\s*(\S+)/) || [])[1] || ""; } catch {}
  const freq = [];
  for (let i = 0; i < 32; i++) { try { freq.push(parseInt(fs.readFileSync(`/sys/devices/system/cpu/cpu${i}/cpufreq/cpuinfo_max_freq`, "utf8")) || 0); } catch { break; } }
  const slowest = Math.min(...freq.filter(Boolean), Infinity);
  const fast = freq.map((f, i) => (f > slowest * 1.2 ? i : -1)).filter(i => i >= 0);
  const set = new Set();
  for (const part of allowed.split(",")) { const [a, b] = part.split("-").map(Number); if (Number.isFinite(a)) for (let i = a; i <= (Number.isFinite(b) ? b : a); i++) set.add(i); }
  let group = ""; try { group = fs.readFileSync("/proc/self/cpuset", "utf8").trim(); } catch {}       // (Android's name for the set of cores it has her in: /top-app, /foreground, /background ...)
  return { allowed, group, total: freq.length || os.cpus().length, fast: fast.length, fastAllowed: fast.filter(i => set.has(i)).length, fastList: fast.join(",") };
}
let coresOnScreen = null;
function noteCores() {
  const c = brainCores(); if (!c.allowed) return coresOnScreen;
  if (!coresOnScreen || coresOnScreen.allowed !== c.allowed || coresOnScreen.group !== c.group) {
    log({ kind: "brain", detail: `with her page on the screen, Android lets her brain use cores ${c.allowed}: ${c.fastAllowed} of this phone's ${c.fast} fast cores (${c.fastList || "?"})${c.group ? `; Android has it in its "${c.group.replace(/^\//, "")}" group` : ""}` });
    try { writeAtomic(path.join(DATA, ".brain-cores"), `${c.allowed} ${c.fastAllowed} ${c.fast} ${c.fastList} ${c.group}\n`); } catch {}
  }
  return (coresOnScreen = c);
}
// robot-tune is timing the brain and has it stopped on purpose (a leftover marker older than 15 minutes is ignored)
const tuning = () => { try { return Date.now() - fs.statSync(path.join(DATA, ".tuning")).mtimeMs < 15 * 60000; } catch { return false; } };
let brainStartedAt = 0;
const BOOT_ID = Date.now().toString(36);                  // a new one each time the server starts (after robot-update, say): her page reloads to pick up new code
function startBrain(why) {
  if (host.sweep()) { pgrepCache = { at: 0, ok: false }; brainStartedAt = 0; }       // her app has gone, and its brain with it: Termux takes over now, not in two minutes
  if (host.active()) return false;                        // her own app is running the brain (brainhost.js); Termux only when it isn't
  if (Date.now() - brainStartedAt < 120000 || (!IN_APP && !fs.existsSync(BRAIN_SH)) || fs.existsSync(path.join(DATA, ".stopping")) || tuning() || brainRunning()) return false;
  brainStartedAt = Date.now();
  log({ kind: "brain", detail: "offline brain isn't running; starting it (" + why + ")" });
  if (IN_APP) { helper("/brain", { hearingInApp: ears.active() }).catch(() => {}); return true; }        // (inside her app: Termux starts it, if Termux is up)
  try { const c = spawn("bash", [BRAIN_SH], { detached: true, stdio: "ignore" }); c.on("error", () => {}); c.unref(); } catch { return false; }
  return true;
}
// Wait for the offline brain to be ready (it can take a while to load a big model).
async function waitForBrain(maxMs = 120000, signal) {
  const t0 = Date.now();
  if (host.wake()) log({ kind: "brain", detail: "woken from its rest for a question while the car is driven" });
  let st = await localState(0);
  if (st === "down") startBrain("needed now");
  while (st !== "ok" && Date.now() - t0 < maxMs && !signal?.aborted) {
    await new Promise(r => setTimeout(r, 1500)); st = await localState(0);
    if (st === "down" && Date.now() - t0 > 20000 && Date.now() - brainStartedAt > 20000 && !brainRunning(0)) break;   // it isn't coming
  }
  return st === "ok";
}
// Is the brain's program alive (even if it isn't answering yet)? Not by process name alone: on some Termux
// versions programs run under another name, so the brain loop also writes its process number to a file.
// The pid files are cheap to check; the pgrep fallback stops the whole server for up to 3 seconds, so while the brain
// is down it's run at most once every 2 minutes (every status poll used to pay for it). maxAge 0 = run it now.
let pgrepCache = { at: 0, ok: false };
function brainRunning(maxAge = 120000) {
  if (host.running()) return true;
  for (const f of [".brain-pid", ".brain-loop-pid"]) {
    try { const pid = parseInt(fs.readFileSync(path.join(DATA, f), "utf8")); if (pid > 1 && /llama|brain-loop/.test(fs.readFileSync(`/proc/${pid}/cmdline`, "utf8"))) return true; } catch {}
  }
  if (pgrepCache.at && Date.now() - pgrepCache.at < maxAge) return pgrepCache.ok;
  let ok = false;
  try { ok = execFileSync("pgrep", ["-f", "llama-server"], { timeout: 3000 }).length > 0; } catch {}
  pgrepCache = { at: Date.now(), ok };
  return ok;
}

// ---- offline hearing: whisper.cpp on the phone (robot-hearing-setup installs it) ----
const WHISPER_DIRS = [path.join(os.homedir(), "whisper.cpp/build/bin"), "/data/data/com.termux/files/usr/bin"];
// Her Piper voice runs as its own small program (piper_tts.py, Python), started the first time she speaks with it
// and kept: loading a voice takes a few seconds, speaking with a loaded one a fraction of a sentence's length.
const PIPER_DIR = path.join(os.homedir(), "models", "piper"), PIPER_URL = "http://127.0.0.1:" + (process.env.PIPER_PORT || 5590);
const piperVoices = () => {
  let v = []; try { v = fs.readdirSync(PIPER_DIR).filter(f => f.endsWith(".onnx") && fs.existsSync(path.join(PIPER_DIR, f + ".json"))).map(f => f.slice(0, -5)); } catch {}
  if (IN_APP) v.push(...termuxModels("voice").map(m => m.name.replace(/\.onnx$/, "")));      // (inside her app her voice still runs in Termux)
  return [...new Set(v)].sort();
};
let piperProc = null, piperOk = 0, piperErr = "";
async function piperUp() {
  if (Date.now() - piperOk < 30000) return true;
  const ping = async () => { try { return (await timedFetch(PIPER_URL + "/voices", {}, 1500)).ok; } catch { return false; } };
  if (await ping()) { piperOk = Date.now(); return true; }
  if (IN_APP) {                                          // inside her app: Termux's helper starts her voice (Python runs only there)
    try { const r = await helper("/piper", {}, 70000); if (!r.ok) { piperErr = (await r.json().catch(() => ({}))).error || "Termux couldn't start it"; return false; } } catch (e) { piperErr = e.message; return false; }
    for (let i = 0; i < 20; i++) { if (await ping()) { piperOk = Date.now(); return true; } await new Promise(r => setTimeout(r, 500)); }
    return false;
  }
  if (!piperProc || piperProc.exitCode != null) {
    piperErr = "";
    piperProc = spawn(process.env.PIPER_PYTHON || "python", [path.join(ROOT, "piper_tts.py")], { env: { ...process.env, PIPER_VOICES: PIPER_DIR }, stdio: ["ignore", "ignore", "pipe"] });
    piperProc.stderr.on("data", d => { piperErr = (piperErr + d).slice(-400); });
    piperProc.on("exit", code => { if (code) log({ kind: "error", where: "piper voice", detail: `stopped (${code}): ${piperErr.trim().split("\n").pop()}` }); });
    piperProc.on("error", e => { piperErr = e.message; });
  }
  for (let i = 0; i < 120; i++) { await new Promise(r => setTimeout(r, 500)); if (await ping()) { piperOk = Date.now(); return true; } if (piperProc.exitCode != null) break; }   // (a hot phone can take a while to load it)
  return false;
}
// Loaded as she starts, so it's ready before she first speaks (the first start used to be her first sentence, and on
// a hot phone it took longer than the page would wait, so she fell back to the phone's voice).
let piperWarm = null;
const piperWarmUp = () => { if (!piperVoices().length) return; piperWarm = piperWarm || piperUp().then(ok => { log({ kind: "auto", where: "piper voice", detail: ok ? "loaded and ready" : "wouldn't start: " + (piperErr || "unknown") }); piperWarm = null;
  if (ok) piperIdle();
  if (ok) timedFetch(PIPER_URL + "/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Ready." }) }, 60000).catch(() => {}); return ok; }); };   // (and says one word to itself, so the voice model is really in memory)
const findBin = name => { for (const d of WHISPER_DIRS) { const f = path.join(d, name); if (fs.existsSync(f)) return f; } return null; };
function whisperModel() {
  const c = here(String(config().whisperModel || "").replace(/^~/, os.homedir())); if (c && fs.existsSync(c)) return c;
  if (IN_APP && c && termuxModels("hearing").some(m => m.name === path.basename(c))) return c;     // (Termux has it; her app takes its copy)
  const dir = path.join(os.homedir(), "models");
  try { const f = fs.readdirSync(dir).filter(n => /^ggml-.*\.bin$/.test(n)).sort((a, b) => fs.statSync(path.join(dir, b)).size - fs.statSync(path.join(dir, a)).size)[0]; if (f) return path.join(dir, f); } catch {}
  const t = IN_APP ? termuxModels("hearing").filter(m => /^ggml-.*\.bin$/.test(m.name) && !/silero/i.test(m.name)).sort((a, b) => b.size - a.size)[0] : null;
  return t ? path.join(dir, t.name) : null;
}
// (kept for 5 seconds: every sentence heard and every status poll asks)
let whisperUpCache = { at: 0, ok: null };
async function whisperUp() {
  if (whisperUpCache.ok !== null && Date.now() - whisperUpCache.at < 5000) return whisperUpCache.ok;
  let ok = false;
  try { const r = await timedFetch(config().whisperUrl + "/health", {}, 1500); ok = r.status > 0; } catch {}
  whisperUpCache = { at: Date.now(), ok };
  return ok;
}
async function hearingState() {
  if (await whisperUp()) return "ready";
  return findBin("whisper-cli") && whisperModel() ? "slow" : "none";      // "slow": works, but loads the model for every sentence
}
// Whisper invents these when it's handed silence or noise.
const HALLUCINATED = /^\W*(\[.*\]|\(.*\)|thank you\.?|thanks for watching\.?|you\.?|bye\.?|\.+|so\.?|okay\.?)\W*$/i;
async function transcribe(wav, name = "") {
  let text = null;
  if (await whisperUp()) {
    const form = new FormData();
    form.append("file", new Blob([wav], { type: "audio/wav" }), "speech.wav");
    // Unusual words she hears often: told to the recognizer up front, so it spells them her way ("anime", not "amine").
    form.append("prompt", `${name ? name + ", " : ""}Azazel, anime, Darkly. `);
    form.append("temperature", "0.0"); form.append("temperature_inc", "0.2"); form.append("response_format", "json");
    // The speech check inside whisper is only there to say "that wasn't speech" (taps, a fan) without the cost of working
    // it out. Left at its own settings it also trims what it keeps to the syllable, which cut the first word or two off
    // sentences that start softly ("Set a…") and dropped pieces after a pause. Her page has already cut the clip to
    // the sentence, so: keep everything around the speech it finds. (Ignored when whisper runs without the check.)
    form.append("vad_threshold", "0.35"); form.append("vad_speech_pad_ms", "400"); form.append("vad_min_silence_duration_ms", "1000");
    let r;
    try { r = await timedFetch(config().whisperUrl + "/inference", { method: "POST", body: form }, 60000); }
    catch (e) { whisperUpCache.ok = null; throw e; }        // (it just went away: don't believe the cached "up" for the next sentence)
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error("whisper: " + (j.error || r.status));
    text = j.text || "";
  } else {
    const cli = findBin("whisper-cli"), model = whisperModel();
    if (!cli || !model) return null;
    const tmp = path.join(os.tmpdir(), `nessari-${Date.now()}.wav`);
    fs.writeFileSync(tmp, wav);
    try { text = await run(cli, ["-m", model, "-f", tmp, "-nt", "-np", "-l", "en", "-t", "4"], 90000); } finally { fs.rmSync(tmp, { force: true }); }
    if (text === null) throw new Error("whisper-cli failed");
  }
  text = text.replace(/\[[^\]]*\]|\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  // Handed silence, whisper sometimes just says back the words it was told up front ("Azazel, anime, Darkly.").
  const told = ["azazel", "anime", "darkly", String(name).toLowerCase()].filter(Boolean);
  const words = text.toLowerCase().match(/[a-z']+/g) || [];
  if (words.length >= 2 && words.every(w => told.includes(w))) return "";
  return HALLUCINATED.test(text) ? "" : text;
}

// ---- whole-phone hardware via Termux:API (every sensor the phone has) ----
import { execFile, execFileSync, spawn } from "node:child_process";
function run(cmd, args, ms = 6000) {
  return new Promise(resolve => {
    hostExecFile(cmd, args, { timeout: ms, maxBuffer: 4 * 1024 * 1024 }, (err, out) => resolve(err && !out ? null : String(out || "")));
  });
}
const parseJson = s => { try { return JSON.parse(s); } catch { return null; } };

function memInfo() {
  const m = {};
  try { for (const l of fs.readFileSync("/proc/meminfo", "utf8").split("\n")) { const [k, v] = l.split(":"); if (v) m[k.trim()] = parseInt(v) * 1024; } } catch {}
  return { totalMB: Math.round((m.MemTotal || os.totalmem()) / 1048576), freeMB: Math.round((m.MemAvailable || os.freemem()) / 1048576) };
}
function diskInfo() {
  try { const s = fs.statfsSync(DATA); return { totalGB: +(s.blocks * s.bsize / 1e9).toFixed(1), freeGB: +(s.bavail * s.bsize / 1e9).toFixed(1) }; } catch { return null; }
}
function cpuTemps() {
  const out = [];
  try {
    for (const z of fs.readdirSync("/sys/class/thermal")) {
      if (!z.startsWith("thermal_zone")) continue;
      const t = parseInt(fs.readFileSync(`/sys/class/thermal/${z}/temp`, "utf8"));
      if (t > 0) out.push(t > 1000 ? t / 1000 : t);
    }
  } catch {}
  return out.length ? Math.max(...out) : null;
}

// Sampling for the offline brain. Small models fall into loops ("is that a ghost?" x12) at low variety:
// a fresh random seed every time, a penalty on repeating recent words, and DRY (stops repeating whole phrases).
function localSampling(body) {
  // Picking a job (pick.js) wants the likeliest answer, not a lively one: the penalties that keep her talk from
  // looping would push a held-to-shape reply off the very words it has to copy.
  if (body.plain) return { temperature: 0.1, top_k: 40, top_p: 0.9, seed: 1 };
  const lively = body.lively ? 1 : 0;                  // spontaneous lines get more variety than answers to questions
  return {
    temperature: Math.min(1.3, Number(body.temperature) || (lively ? 0.85 : 0.8)),
    top_p: 0.95, min_p: 0.05, top_k: 80,                // (0 would mean "weigh every word in the vocabulary": a sort of 128,000 numbers for each token written)
    repeat_penalty: 1.12, repeat_last_n: 512, presence_penalty: lively ? 0.3 : 0.25, frequency_penalty: lively ? 0.15 : 0.1,   // (pushed harder than this, a 3B model stops repeating itself by ceasing to make sense)
    dry_multiplier: 0.8, dry_base: 1.75, dry_allowed_length: 2, dry_penalty_last_n: 1024,
    seed: Math.floor(Math.random() * 2 ** 31)
  };
}
// ---- talking to the offline brain so that it always gets an answer out ----
// Small on-phone models have a small context window; a request that doesn't fit is refused outright.
// So: measure the window, trim the conversation to fit, and if it's still refused, retry in simpler shapes.
let localProps = { at: 0, n_ctx: 4096 };
async function localCtx() {
  if (Date.now() - localProps.at < 60000) return localProps.n_ctx;
  try {
    const j = await (await timedFetch(config().localUrl + "/props", {}, 3000)).json();
    const n = j.default_generation_settings?.n_ctx || j.n_ctx;
    if (n > 256) localProps = { at: Date.now(), n_ctx: n };
  } catch {}
  return localProps.n_ctx;
}
const estTokens = s => Math.ceil(String(s).length / 3.2) + 8;            // on the safe side

// How fast THIS phone's offline brain reads and writes (tokens a second), measured from its real answers and
// remembered in data/.brain-speed.json. A phone brain reads slowly: hand it more than it can get through in
// about half a minute and it never answers in time. So what she sends is sized to the measured speed.
const SPEED_FILE = path.join(DATA, ".brain-speed.json");
const brainModel = () => { try { return path.basename(fs.readFileSync(path.join(DATA, ".brain-model"), "utf8").trim()); } catch { return ""; } };
let speed = { read: 0, write: 0, basis: 0, model: "" };
try { speed = { ...speed, ...JSON.parse(fs.readFileSync(SPEED_FILE, "utf8")) }; } catch {}
// Saved only when it has really moved (more than 5% from what's in the file, or a new brain, or a new basis):
// every answer nudges the numbers a little, and that isn't worth a write to the flash each time.
let speedSaved = { ...speed };
const moved = (a, b) => (a || b) && Math.abs(a - b) > 0.05 * Math.max(a || 0, b || 0);
const saveSpeed = () => {
  if (speedSaved.model === speed.model && speedSaved.basis === speed.basis && !moved(speedSaved.read, speed.read) && !moved(speedSaved.write, speed.write)) return;
  try { writeAtomic(SPEED_FILE, JSON.stringify(speed)); speedSaved = { ...speed }; } catch {}
};
function noteSpeed(t) {
  if (!t) return;
  const model = brainModel();
  if (speed.model !== model) speed = { read: 0, write: 0, basis: 0, model };          // a different brain: measure again
  const mix = (old, v) => old ? old * 0.6 + v * 0.4 : v;
  if (t.prompt_n >= 40 && t.prompt_per_second > 0) speed.read = +mix(speed.read, t.prompt_per_second).toFixed(1);
  if (t.predicted_n >= 6 && t.predicted_per_second > 0) speed.write = +mix(speed.write, t.predicted_per_second).toFixed(1);
  // "basis" is the speed the prompt sizes are worked out from. It only moves when the real speed has clearly
  // changed: every change reshuffles her notes, and the brain then has to read them all over again.
  if (speed.read && (!speed.basis || speed.read < speed.basis * 0.7 || speed.read > speed.basis * 1.6)) speed.basis = speed.read;
  saveSpeed();
}
// Token budgets: her standing notes (read once, then remembered by the brain's cache) and the live conversation.
// Neither depends on how long the answer may be, so every kind of request shares the same notes.
function budgets(nctx, maxTok) {
  const read = speed.model === brainModel() && speed.basis > 0 ? speed.basis : 12;     // unmeasured: assume a slow phone
  const step = n => Math.floor(n / 150) * 150;
  // (v1.72: back to sized by how fast this phone reads. v1.71 set floors of 900 and 2000 whatever the speed, so a
  // slow or freshly restarted brain was handed more than it could read before the 3-minute limit, and every answer failed.)
  // (v1.73: about 25 s of reading each, not 60. Her speed is measured when Android gives the brain the fast cores;
  // with the camera, hearing and vision running it was seen reading at a third of that. At 60 s each, a cold read
  // (after a restart, or when her notes change) was 3,700 tokens: over 4 minutes at that pace, past the limit, so the
  // answer never came and "hello" looked like a crash. Now a cold read fits the limit even at a third of the speed.)
  const sys = Math.min(Math.max(450, step(read * 25)), step(nctx * 0.3));       // read ahead of time, then remembered
  // The conversation is only read in full after a restart or when old turns are dropped; normally the brain
  // already holds it and reads just the newest message. So it may be as long as the notes.
  const chat = Math.max(300, Math.min(Math.max(450, step(read * 25)), nctx - sys - maxTok - 64));
  return { sys, chat };
}
const squeeze = (c, tokens) => { const keep = Math.floor(tokens * 3.2); return c.length <= keep ? c : c.slice(0, Math.floor(keep * 0.7)) + "\n…\n" + c.slice(-Math.floor(keep * 0.3)); };
const fitSystem = (content, sys) => squeeze(String(content || ""), sys - 8);
// Her notes are cut to their budget the same way every time (so the brain's cache of them stays valid),
// then the newest messages are kept until the conversation budget is used up.
function fitMessages(messages, { sys, chat }) {
  const msgs = (messages || []).map(m => ({ role: m.role, content: typeof m.content === "string" ? m.content : JSON.stringify(m.content) }));
  const out = [];
  if (msgs.length && msgs[0].role === "system") out.push({ role: "system", content: fitSystem(msgs.shift().content, sys) });
  if (!msgs.length) return out;
  const last = msgs.pop();
  last.content = squeeze(last.content, Math.max(150, Math.floor(chat * 0.7)));
  let left = chat - estTokens(last.content);
  const kept = [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    const cost = estTokens(msgs[i].content);
    if (cost > left) break;
    left -= cost; kept.unshift(msgs[i]);
  }
  while (kept.length && kept[0].role !== "user") kept.shift();           // the conversation has to start with him
  return [...out, ...kept, last];
}
// The plainest shape there is, for models whose chat format rejects system messages or uneven turns:
// instructions folded into the first user message, strictly user/assistant/user.
function compatMessages(msgs) {
  const sys = msgs.filter(m => m.role === "system").map(m => m.content).join("\n\n");
  const out = [];
  for (const m of msgs.filter(m => m.role !== "system")) {
    const role = m.role === "assistant" ? "assistant" : "user";
    if (out.length && out[out.length - 1].role === role) out[out.length - 1].content += "\n" + m.content; else out.push({ role, content: m.content });
  }
  while (out.length && out[0].role !== "user") out.shift();
  if (!out.length) out.push({ role: "user", content: "Hello." });
  if (sys) out[0].content = sys + "\n\n---\n\n" + out[0].content;
  return out;
}
const llamaError = t => { let msg = t; try { const j = JSON.parse(t); msg = j.error?.message || (typeof j.error === "string" ? j.error : "") || j.message || t; } catch {} return String(msg).replace(/\s+/g, " ").slice(0, 240); };
// One request to the offline brain. Different llama.cpp versions accept different settings, and a setting one
// version refuses ("Field 'x': ...") must never cost her the answer: it's dropped and the request sent again.
const refusedFields = new Set();
let inFlight = 0;                                                        // requests the brain is working on right now
const brainBusy = () => inFlight > 0;
// Where is "Reno"? (Open-Meteo's place search.) And, failing a place he's named, where the phone thinks it is.
async function geocode(name) {
  try {
    const r = await timedFetch((process.env.ROBOT_GEO_URL || "https://geocoding-api.open-meteo.com/v1/search") + "?count=1&language=en&name=" + encodeURIComponent(name), {}, 9000);
    const g = (await r.json())?.results?.[0];
    return g ? { name: [g.name, g.admin1].filter(Boolean).join(", "), lat: g.latitude, lon: g.longitude, country_code: g.country_code || "" } : null;
  } catch { return undefined; }                            // (undefined: couldn't ask. null: asked, and there's no such place)
}
let phonePlace = { at: 0, place: null };
async function placeFromPhone() {
  if (Date.now() - phonePlace.at < 6 * 3600000) return phonePlace.place;
  const j = parseJson(await run("termux-location", ["-p", "network", "-r", "last"], 12000));
  phonePlace = { at: Date.now(), place: j && j.latitude ? { name: "here", lat: j.latitude, lon: j.longitude, country_code: "" } : null };
  return phonePlace.place;
}
// the weather service's numbered codes, in words
function skyWords(code) {
  const c = Number(code);
  if (c === 0) return "clear"; if (c === 1) return "mostly clear"; if (c === 2) return "partly cloudy"; if (c === 3) return "overcast";
  if (c === 45 || c === 48) return "foggy"; if (c >= 51 && c <= 57) return "drizzle"; if (c >= 61 && c <= 67) return c >= 65 ? "heavy rain" : "rain";
  if (c >= 71 && c <= 77) return c >= 75 ? "heavy snow" : "snow"; if (c >= 80 && c <= 82) return "rain showers"; if (c === 85 || c === 86) return "snow showers";
  if (c >= 95) return "thunderstorms"; return "unsettled";
}

// His music: the first of the usual places that has audio files in it. Looked at again at most once a minute.
const AUDIO_TYPES = { ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".flac": "audio/flac", ".ogg": "audio/ogg", ".opus": "audio/ogg", ".wav": "audio/wav", ".webm": "audio/webm" };
let musicCache = { at: 0, dir: "", files: [] };
function musicList() {
  if (Date.now() - musicCache.at < 60000) return musicCache;
  const places = [process.env.ROBOT_MUSIC, config().musicDir, path.join(os.homedir(), "storage", "music"), path.join(SHARED, "Music"), "/sdcard/Music", "/storage/emulated/0/Music", path.join(DATA, "music")].filter(Boolean);
  let dir = "", files = [];
  const walk = (d, depth) => {
    let items = []; try { items = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const it of items) {
      if (files.length >= 5000 || it.name.startsWith(".")) continue;
      const full = path.join(d, it.name);
      if (it.isDirectory()) { if (depth < 5) walk(full, depth + 1); }
      else if (AUDIO_TYPES[path.extname(it.name).toLowerCase()]) files.push(path.relative(dir, full));
    }
  };
  for (const pl of places) { dir = path.resolve(pl); files = []; walk(dir, 0); if (files.length) break; }
  if (!files.length) dir = "";
  musicCache = { at: Date.now(), dir, files: files.sort(), looked: places };
  return musicCache;
}

// How hard the offline brain has been working lately (it is the biggest source of heat): [when, milliseconds, kind].
const brainWork = [], serverSince = Date.now();
function noteWork(ms, kind) { brainWork.push([Date.now(), ms, kind]); while (brainWork.length && Date.now() - brainWork[0][0] > 30 * 60000) brainWork.shift(); }
function workSummary(minutes = 10) {
  const span = Math.min(minutes * 60000, Date.now() - serverSince), rows = brainWork.filter(w => w[0] >= Date.now() - span);
  return { minutes: Math.max(1, Math.round(span / 60000)), seconds: Math.round(rows.reduce((a, w) => a + w[1], 0) / 1000), warms: rows.filter(w => w[2] === "warm").length, answers: rows.filter(w => w[2] !== "warm").length };
}
async function llamaPost(payload, ms, signal) {
  for (let i = 0; i < 6; i++) {
    for (const f of refusedFields) delete payload[f];
    let r; inFlight++; const t0 = Date.now();
    try { r = await timedFetch(config().localUrl + "/v1/chat/completions", { method: "POST", signal, headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }, ms); }
    finally { inFlight--; noteWork(Date.now() - t0, payload.max_tokens === 1 ? "warm" : "answer"); }
    if (r.status !== 400) return { r };
    const msg = llamaError(await r.text().catch(() => ""));
    const f = (msg.match(/Field '([\w.]+)'/i) || msg.match(/(?:unknown|unsupported|invalid|unrecognized)\s+(?:field|parameter|key|option)\s*:?\s*['"`]?([\w.]+)/i) || [])[1];
    if (!f || !(f in payload) || ["messages", "max_tokens", "stream"].includes(f)) return { status: 400, msg };
    refusedFields.add(f);
    log({ kind: "brain", detail: `this llama version refuses the setting "${f}"; leaving it out from now on (${msg.slice(0, 120)})` });
  }
  return { status: 400, msg: "too many refused settings" };
}
// ---- what the offline brain has already read, kept on disk ----
// Reading her standing notes is the slowest thing the offline brain does: over a thousand tokens, half a minute
// or more of full processor, and it used to happen again after every restart and every change of personality.
// The brain program can write what it holds to a file and read it back in about a second. So the first time a
// set of notes has been read it's kept (data/brain-saves, one file per set of notes), and after that those notes
// are put back instead of read. A file only fits the brain, the notes and the settings it was made with, so all
// of those are in its name; anything that doesn't load is thrown away and the notes are simply read as before.
const SAVES = path.join(DATA, "brain-saves"), HOLDS_FILE = path.join(DATA, ".brain-holds");
const SAVES_MAX_FILES = 6, SAVES_MAX_BYTES = 1400 * 1024 * 1024;
let savesOff = "", keeping = false, streaming = 0;                                      // (savesOff: the brain that said it can't do this)
const loraName = () => { try { return path.basename(String(config().localLora || "")); } catch { return ""; } };
const brainProgram = () => { try { return fs.readFileSync(path.join(DATA, ".brain-program"), "utf8").trim(); } catch { return ""; } };
const notesFile = content => "notes-" + crypto.createHash("sha1").update([brainModel(), loraName(), brainProgram(), localProps.n_ctx, "ub256", content].join("\n")).digest("hex").slice(0, 20) + ".bin";
async function slotAction(action, filename, ms) {
  const r = await timedFetch(config().localUrl + "/slots/0?action=" + action, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ filename }) }, ms);
  const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch {}
  return { ok: r.ok, status: r.status, j, text };
}
const cantSave = (status, text) => status === 501 || status === 404 || /slot.?save.?path|does not support|not supported/i.test(text);
// (When her own app runs the brain the files are in her app's storage, where her server can't look: her app says
// which ones it holds, and is told which to delete.)
const haveSave = name => { const h = host.saves(); return h ? h.some(x => x.f === name) : fs.existsSync(path.join(SAVES, name)); };
async function restoreNotes(content) {
  if (savesOff === brainKey()) return false;
  const name = notesFile(content), file = path.join(SAVES, name);
  if (!haveSave(name)) return false;
  const t0 = Date.now();
  try {
    const { ok, status, j, text } = await slotAction("restore", name, 60000);
    if (ok && (j.n_restored > 0 || j.n_read > 0)) {
      try { const now = new Date(); fs.utimesSync(file, now, now); } catch {}        // (most recently used: the last to be cleared out)
      log({ kind: "brain", detail: `put back what the offline brain had already read (${j.n_restored ?? "?"} tokens) in ${Date.now() - t0} ms instead of reading it again` });
      return true;
    }
    if (cantSave(status, text)) { savesOff = brainKey(); return false; }
    if (host.saves()) host.dropSave(name); else try { fs.rmSync(file, { force: true }); } catch {}                    // made by another version or setting: no use
    log({ kind: "brain", detail: `a saved reading didn't load (${llamaError(text).slice(0, 100)}); it's been thrown away and the notes are read as usual` });
  } catch (e) { log({ kind: "brain", detail: "couldn't put back a saved reading: " + e.message }); }
  return false;
}
// Keep what the brain holds now, under the notes it starts with. Once per set of notes; never while it is busy
// with something else (the caller has just had its answer, so the slot is free or about to be).
async function keepNotes(content) {
  if (!content || keeping || savesOff === brainKey()) return;
  const name = notesFile(content);
  if (haveSave(name)) return;
  // Only when the brain is doing nothing else and still holds exactly these notes: a save asked for while it is
  // answering waits its turn, and would then keep whatever that answer left behind under this name.
  if (inFlight || streaming || warmAbort || cacheSys !== sysHash(content)) return;      // (the file is still missing, so the next answer tries again)
  try { const d = diskInfo(); if (d && d.freeGB < 2.5) return; } catch {}              // (not on a nearly full phone)
  keeping = true;
  try {
    fs.mkdirSync(SAVES, { recursive: true });
    const { ok, status, j, text } = await slotAction("save", name, 120000);
    if (ok) {
      log({ kind: "brain", detail: `kept what the offline brain has read (${j.n_saved ?? "?"} tokens, ${Math.round((j.n_written || 0) / 1048576)} MB), so a restart or a switch doesn't cost that reading again` });
      pruneSaves(name);
    } else if (cantSave(status, text)) { savesOff = brainKey(); if (!fs.existsSync(path.join(DATA, ".brain-plain"))) log({ kind: "brain", detail: "this brain program can't keep what it has read (it wasn't started with a place to save to); run robot-stop; robot once" }); }   // (.brain-plain: switched off on purpose by robot-speed)
    else log({ kind: "brain", detail: "couldn't keep what the brain has read: " + llamaError(text).slice(0, 120) });
  } catch (e) { log({ kind: "brain", detail: "couldn't keep what the brain has read: " + e.message }); }
  finally { keeping = false; }
}
function savedReadings() {
  const h = host.saves(); if (h) return h;
  try { return fs.readdirSync(SAVES).filter(f => /^notes-[0-9a-f]+\.bin$/.test(f)).map(f => { const st = fs.statSync(path.join(SAVES, f)); return { f, bytes: st.size, at: st.mtimeMs }; }).sort((a, b) => b.at - a.at); }
  catch { return []; }
}
function pruneSaves(keep = "") {
  let total = 0, n = 0;
  for (const s of savedReadings()) {
    n++; total += s.bytes;
    if (s.f !== keep && (n > SAVES_MAX_FILES || total > SAVES_MAX_BYTES)) { if (host.saves()) host.dropSave(s.f); else try { fs.rmSync(path.join(SAVES, s.f), { force: true }); } catch {} total -= s.bytes; n--; }
  }
}
// Which notes the brain holds is remembered across a restart of her server (the brain itself may still be running
// with everything in place), so a restart of one doesn't make her put back, or read, what the other still has.
function holdNotes(key) {
  cacheSys = key;
  if (key && key !== heldSaved) { heldSaved = key; try { writeAtomic(HOLDS_FILE, key); } catch {} }
}
let heldSaved = heldSavedInit();
let lastLocalError = "", warmAbort = null;
// Which standing notes the brain's cache currently starts with ("" = something else, e.g. after the check-up's
// test question). Warming up is skipped only while it still holds hers.
let cacheSys = heldSaved;
function heldSavedInit() { try { return fs.readFileSync(path.join(DATA, ".brain-holds"), "utf8").trim(); } catch { return ""; } }
const sysHash = content => crypto.createHash("sha1").update(brainKey() + "\n" + content).digest("hex");
// Darkly's other phone, when its bigger brain is on (friend.js): asked the same way as her own, with what she sends
// fitted to the smaller of the two brains' room. Its speed isn't hers, so it isn't counted as hers, and nothing is
// said about what her own brain holds (it didn't read this). null: it didn't answer, and her own brain does.
async function friendChat(body, stream, signal) {
  const f = await friend.pick();
  if (!f || body.test) return null;
  const nctx = Math.min(await localCtx(), f.nctx || 4096), maxTok = Math.min(body.max_tokens || 300, Math.floor(nctx / 3));
  const shape = typeof body.grammar === "string" && body.grammar.length < 6000 ? { grammar: body.grammar } : {};
  const payload = { messages: fitMessages(body.messages, budgets(nctx, maxTok)), ...localSampling(body), ...shape, max_tokens: maxTok, stream, cache_prompt: true };
  for (const k of refusedFields) delete payload[k];
  try {
    const r = await timedFetch(f.url + "/v1/chat/completions", { method: "POST", signal, headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }, stream ? 240000 : 180000);
    if (r.ok) return { r, friend: true };
    friend.failed(`${r.status} ${llamaError(await r.text()).slice(0, 80)}`);
  } catch (e) { if (!signal?.aborted) friend.failed(e.cause?.code || e.message); }
  return null;
}
async function localChat(body, stream, signal) {
  warmAbort?.abort();                                                    // a real question beats warming up
  const nctx = await localCtx();
  const maxTok = Math.min(body.max_tokens || 300, Math.floor(nctx / 3));
  const b = budgets(nctx, maxTok), small = { sys: Math.min(b.sys, 300), chat: Math.min(b.chat, 250) };
  // (shape: the reply held to a grammar, for picking a job. A llama version that doesn't know the setting has it
  // dropped by llamaPost like any other, and the reply is then read as best it can be.)
  const shape = typeof body.grammar === "string" && body.grammar.length < 6000 ? { grammar: body.grammar } : {};
  const attempts = [
    () => ({ messages: fitMessages(body.messages, b), ...localSampling(body), ...shape }),
    () => ({ messages: compatMessages(fitMessages(body.messages, b)), temperature: body.plain ? 0.1 : 0.8, ...shape }),
    () => ({ messages: compatMessages(fitMessages(body.messages, small)), ...shape })
  ];
  let err = "", dropped = 0;
  // Her notes, if the brain isn't holding them (it restarted, or she was someone else a moment ago) and they were
  // read once before: put back from the file instead of read again.
  { const first = fitMessages(body.messages, b), notes = first[0]?.role === "system" ? first[0].content : "";
    if (notes && cacheSys !== sysHash(notes) && await restoreNotes(notes)) holdNotes(sysHash(notes)); }
  for (let i = 0; i < attempts.length; i++) {
    if (signal?.aborted) return { error: "cancelled" };                  // she moved on (he said something new): stop generating
    let out;
    const payload = attempts[i]();
    const holds = payload.messages[0]?.role === "system" ? sysHash(payload.messages[0].content) : "";
    cacheSys = "";
    try { out = await llamaPost({ ...payload, max_tokens: maxTok, stream, cache_prompt: true }, stream ? 240000 : 180000, signal); }
    catch (e) {
      if (signal?.aborted) return { error: "cancelled" };
      const slow = e.name === "AbortError";
      err = slow ? "it was still reading after 3 minutes (this phone is reading slowly; she'll send it less next time)" : "no answer (" + (e.cause?.code || e.message) + ")";
      log({ kind: "error", where: "local brain", try: i + 1, detail: err });
      // The connection dropped (UND_ERR_SOCKET and the like: usually a kept-open connection the brain had already
      // closed). Nothing was wrong with the question, so it goes again once just as it was, not cut down.
      if (!slow && !dropped++ && /UND_ERR_SOCKET|ECONNRESET|EPIPE|other side closed|socket hang up/i.test(err)) { if (await waitForBrain(120000, signal)) { i--; continue; } break; }
      if (slow) { const r = Math.max(2, (speed.basis || 12) / 2); speed = { ...speed, model: brainModel(), read: r, basis: r }; saveSpeed(); if (i < 2) i = 1; }   // straight to the smallest request
      else if (!(await waitForBrain(60000, signal))) break;              // it went away: give it a chance to come back, once
      continue;
    }
    if (out.r?.ok) { lastLocalError = ""; holdNotes(holds); return { r: out.r, notes: holds && i === 0 ? payload.messages[0].content : "" }; }   // (notes: kept on disk afterwards, if they aren't yet)
    const msg = out.msg ?? llamaError(await out.r.text().catch(e => "its reply broke off (" + (e.cause?.code || e.message) + ")")), status = out.status || out.r.status;
    err = `${status} ${msg}`;
    log({ kind: "error", where: "local brain", try: i + 1, detail: err });
    if (status === 503) await waitForBrain(120000, signal);              // still loading the model: wait, then go again
  }
  lastLocalError = err;
  return { error: err };
}
// Right after the brain starts: a short test so its speed is known before the first real question.
// (A number at the front makes the text new every time; otherwise the brain would remember it and "read" it instantly.)
let benchRunning = false, benchedFor = "";
const brainKey = () => brainModel() + "|" + (host.active() ? host.token() : (() => { try { return fs.readFileSync(path.join(DATA, ".brain-pid"), "utf8").trim(); } catch { return ""; } })());
const speedKnown = () => speed.model === brainModel() && speed.basis > 0;
async function benchBrain() {
  const key = brainKey();
  if (speedKnown()) { benchedFor = key; return; }                        // already measured for this model (kept between restarts)
  if (benchRunning || warmAbort || inFlight || benchedFor === key) return;
  benchRunning = true;
  const c = warmAbort = new AbortController();
  try {
    cacheSys = "";
    const filler = "The quick brown robot rolls across the kitchen floor, looks at the cat, and wonders what to say next. ".repeat(9);
    const { r } = await llamaPost({ messages: [{ role: "user", content: `Note ${Math.floor(Math.random() * 1e9)}. ${filler}\nCount from one to ten in words.` }], max_tokens: 16, temperature: 0.5, stream: false }, 120000, c.signal);
    if (r?.ok) { const j = await r.json().catch(() => ({})); noteSpeed(j.timings); benchedFor = key; log({ kind: "brain", detail: `offline brain speed on this phone: reads ${speed.read || "?"} and writes ${speed.write || "?"} tokens a second` }); }
  } catch {} finally { benchRunning = false; if (warmAbort === c) warmAbort = null; }
}
// One timing of the brain as it is right now (not mixed into her running speed): for tuning it inside her app.
async function benchOnce() {
  const filler = "The quick brown robot rolls across the kitchen floor, looks at the cat, and wonders what to say next. ".repeat(6);
  try {
    cacheSys = "";
    const { r } = await llamaPost({ messages: [{ role: "user", content: `Note ${Math.floor(Math.random() * 1e9)}. ${filler}\nCount from one to twenty in words.` }], max_tokens: 24, temperature: 0.5, stream: false }, 180000);
    const t = r?.ok ? (await r.json().catch(() => ({}))).timings : null;
    return t ? { read: t.prompt_per_second || 0, write: t.predicted_per_second || 0 } : null;
  } catch { return null; }
}
// Have the brain read her standing notes ahead of time (it keeps them in its cache), so the first real
// question only has to read the question. Stopped the moment a real question arrives.
// (history: the conversation so far, when her standing notes have just changed, so that is read ahead as well and
// his next sentence doesn't wait for it)
async function warmBrain(system, history = null) {
  if (!system) return { ok: false };
  if (friend.info()) return { ok: false, busy: "Darkly's other phone is thinking for her" };   // her own brain has nothing to read ahead for
  if (warmAbort || inFlight) return { ok: false, busy: warmAbort ? "warming or measuring already" : "answering" };
  const st = await localState();
  if (st !== "ok") return { ok: false, busy: "brain is " + st };
  if (!speedKnown()) { benchBrain(); return { ok: false, measuring: true }; }           // know the speed first: it decides how much she gets to read
  const nctx = await localCtx(), b = budgets(nctx, 220), content = fitSystem(system, b.sys);
  const key = sysHash(content);
  // Already holding her notes: nothing to read ahead, whatever conversation came along. (A new chat window would
  // cost a re-read of the chat now instead of when he asks: same heat, so it waits for him.)
  if (key === cacheSys) return { ok: true, already: true };
  if (await restoreNotes(content)) { holdNotes(key); return { ok: true, restored: true }; }   // read once before: put back, not read again
  const hist = (history || []).filter(m => m && typeof m.content === "string" && /^(user|assistant)$/.test(m.role)).slice(-40);
  const messages = hist.length ? fitMessages([{ role: "system", content: system }, ...hist, { role: "user", content: "Hi." }], b) : [{ role: "system", content }, { role: "user", content: "Hi." }];
  const c = warmAbort = new AbortController(), t0 = Date.now();
  try {
    const { r } = await llamaPost({ messages, max_tokens: 1, stream: false, cache_prompt: true }, 240000, c.signal);
    if (!r?.ok) return { ok: false };
    const j = await r.json().catch(() => ({})); noteSpeed(j.timings); holdNotes(key);
    setTimeout(() => keepNotes(content), 50);                             // (so the next restart or switch doesn't cost this read again; once this warm-up has let go)
    return { ok: true, ms: Date.now() - t0, tokens: j.timings?.prompt_n };
  } catch { return { ok: false, interrupted: c.signal.aborted }; }
  finally { if (warmAbort === c) warmAbort = null; }
}

let hwCache = { at: 0, data: null }, sensorList = null, hwRunning = null, sensorFails = 0, sensorPauseUntil = 0;
// Reading EVERY sensor at once, or starting a new read while the last is still running, makes Termux:API pop up
// "Error in termuxApiReceiver". So: only the sensors she uses, one read at a time, cleanup after, and back off on errors.
const WANTED_SENSORS = /accelerometer|gyroscope|light|proximity|magnetic|pressure|gravity|step counter|hall/i;
const SKIP_SENSORS = /uncalibrated|wake.?up|secondary|non.?wakeup.*non|tilt detector|pickup|motion detect|significant|stationary|interrupt|sar|grip|auto.?rotat|device.?orient|game.?rotation|geomagnetic.?rotation|\bstep detector/i;
// nobatt: her app reads the battery straight from Android, so the termux-battery-status call can be skipped (the
// last reading, if any, is kept in its place).
// nosens: her app reads the sensors straight from Android (Senses.java), so termux-sensor isn't started at all.
async function hardware(force = false, maxAge = 6000, { nobatt = false, nosens = false } = {}) {
  if (!force && Date.now() - hwCache.at < maxAge && hwCache.data) return hwCache.data;
  if (hwRunning) return hwRunning;                     // one read at a time
  hwRunning = readHardware(nobatt, nosens).finally(() => { hwRunning = null; });
  return hwRunning;
}
async function readHardware(nobatt = false, nosens = false) {
  const startedAt = Date.now();                        // the reading is as old as when it STARTED: a slow read mustn't make the next poll a stale hit
  if (sensorList === null && !nosens) {
    const l = parseJson(await run("termux-sensor", ["-l"], 8000));
    const all = l?.sensors || [];
    // one of each kind, the plain version
    const seen = new Set();
    sensorList = all.filter(n => WANTED_SENSORS.test(n) && !SKIP_SENSORS.test(n)).filter(n => {
      const kind = (n.match(WANTED_SENSORS) || [""])[0].toLowerCase(); if (seen.has(kind)) return false; seen.add(kind); return true;
    });
    if (all.length && !sensorList.length) sensorList = all.slice(0, 4);
    if (l) sensorList.total = all.length;
  }
  const sensorsOk = !nosens && sensorList?.length && Date.now() > sensorPauseUntil;
  const [sens, batt] = await Promise.all([
    sensorsOk ? run("termux-sensor", ["-s", sensorList.join(","), "-n", "1"], 6000) : null,
    nobatt ? null : run("termux-battery-status", [], 5000)
  ]);
  if (sensorsOk) {
    if (!sens || !/\{/.test(sens)) {
      run("termux-sensor", ["-c"], 4000);             // release any listener the failed read left behind
      if (++sensorFails >= 3) { sensorPauseUntil = Date.now() + 5 * 60000; sensorFails = 0; log({ kind: "error", where: "sensors", detail: "sensor reads keep failing; pausing them for 5 minutes" }); }
    } else sensorFails = 0;
  }
  // termux-sensor prints one JSON object per reading
  let readings = {};
  if (sens) { const m = sens.match(/\{[\s\S]*\}/); readings = parseJson(m?.[0]) || {}; }
  const simple = {};
  for (const [name, v] of Object.entries(readings)) simple[name] = (v.values || []).map(x => +Number(x).toFixed(2));
  const load = os.loadavg()[0];
  hwCache = { at: startedAt, data: {
    termuxApi: sensorList?.length > 0 || !!batt || ((nobatt || nosens) && !!hwCache.data?.termuxApi),
    sensorCount: sensorList ? sensorList.total || sensorList.length : 0, sensors: simple, sensorsPaused: Date.now() < sensorPauseUntil,
    battery: nobatt ? (hwCache.data?.battery ?? null) : parseJson(batt),
    memory: memInfo(), disk: diskInfo(),
    cpu: { cores: os.cpus().length, load: +load.toFixed(2), hottestC: cpuTemps() },
    uptimeMin: Math.round(os.uptime() / 60)
  } };
  return hwCache.data;
}

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".mjs": "text/javascript", ".wasm": "application/wasm", ".task": "application/octet-stream", ".tflite": "application/octet-stream", ".ttf": "font/ttf" };

// ---- v2.0: the new core (core-memory.js, public/core/). Built next to the classic Nessari, picked in Settings ----
// Which page "/" opens: "classic" (the old Nessari, still the default) or "core" (the new one). Kept in data/ui.json.
const UI_FILE = path.join(DATA, "ui.json");
const uiNow = () => { try { return JSON.parse(fs.readFileSync(UI_FILE, "utf8")).ui === "core" ? "core" : "classic"; } catch { return "classic"; } };
const mem = makeMemory({ dir: path.join(DATA, "core"), writeAtomic, self: offline => self.selfText(herName(), { short: offline }) + "\n\n" + self.latest({ chars: offline ? 320 : 1600, n: offline ? 2 : 4 }) });
// How long until her first word, every answer, both Nessaris: what robot-measure reads (kind "speed").
function noteFirstWord(where, reqAt, firstAt, endAt, brain) {
  log({ kind: "speed", where, brain, firstMs: firstAt - reqAt, totalMs: endAt - reqAt, detail: `${where}: first word after ${((firstAt - reqAt) / 1000).toFixed(1)} s, whole answer ${((endAt - reqAt) / 1000).toFixed(1)} s (${brain})` });
}
const personaText = () => { try { return fs.readFileSync(path.join(DATA, "persona.md"), "utf8").replace(/^#.*\n/, "").trim(); } catch { return ""; } };
// How many characters of standing notes the offline brain has time to read (the same sizing the classic one gets).
// An answer that ran out of room stops on its last whole sentence, not halfway through one. With no whole sentence
// to stop on, it's kept and trails off. (A full stop only counts when a space or the end follows it, so 3.5 isn't one.)
function lastWholeSentence(text) {
  let end = -1; const re = /[.!?…]+["')\]*]*(?=\s|$)/g; let m;
  while ((m = re.exec(text))) end = m.index + m[0].length;
  return end > 0 ? text.slice(0, end).trim() : text.replace(/[\s,;:–-]+$/, "") + "…";
}
const CORE_TOK = 220;                                        // (room is sized for a 220-token answer, as warmBrain sizes it, so both see the same notes)
async function coreRoom(maxTok) { const b = budgets(await localCtx(), maxTok); return Math.max(1400, Math.floor(b.sys * 3.2) - 60); }
// A finished talk is summed up by the offline brain when it's free: never in front of an answer.
let summing = false;
async function sumUpTalk() {
  if (summing || !mem.closing) return;
  if (inFlight || streaming || warmAbort || tuning() || (await localState()) !== "ok") { setTimeout(sumUpTalk, 60000).unref?.(); return; }
  summing = true;
  try {
    const out = await localChat({ messages: mem.summaryAsk(), max_tokens: 180, plain: true }, false);
    if (out.error || !out.r) throw new Error(out.error || "no answer");
    const j = await out.r.json().catch(() => ({}));
    const got = readSummary(j.choices?.[0]?.message?.content || "");
    const t = mem.recordTalk(got);
    log({ kind: "core", detail: `summed up the last talk (${t?.turns || 0} things he said): ${got.facts.length} new or updated fact${got.facts.length === 1 ? "" : "s"} about him` });
    setTimeout(coreWarm, 1000);
  } catch (e) { log({ kind: "error", where: "core memory", detail: "couldn't sum up the last talk yet: " + e.message }); setTimeout(sumUpTalk, 5 * 60000).unref?.(); }
  finally { summing = false; }
}
// Between talks, the brain reads her standing notes ahead of time, so his next hello only costs reading his words.
// (The notes stay the same until something in them changes, and are kept on disk, so a restart doesn't cost them.)
async function coreWarm() {
  if (uiNow() !== "core" || mem.chat.length || mem.closing || onlineBrains().length) return;
  const sys = mem.prepare({ persona: personaText(), room: await coreRoom(CORE_TOK), offline: true });
  const w = await warmBrain(sys);
  if (w.ok && !w.already) log({ kind: "core", detail: w.restored ? "put back her notes for the next talk" : `read her notes ahead for the next talk (${w.tokens ?? "?"} tokens, ${((w.ms || 0) / 1000).toFixed(1)} s)` });
}
// Every five minutes: a talk that has gone quiet for half an hour is ended and summed up, so it's ready next time.
setInterval(() => { if (mem.chat.length && mem.gapMs() >= TALK_GAP_MS) { mem.endTalk(); sumUpTalk(); } else if (mem.closing) sumUpTalk(); else coreWarm(); }, 5 * 60000).unref?.();
setTimeout(() => { if (mem.closing) sumUpTalk(); else coreWarm(); }, 3 * 60000).unref?.();
// An online brain, only when he picked one in Settings and it has a key and the internet is there. One answer, whole.
async function coreOnline(messages, signal) {
  const want = onlineBrains();
  if (!want.length || !(await checkOnline())) return null;
  const sys = messages[0].content, rest = messages.slice(1);
  for (const b of want) {
    try {
      const r = b === "gemini"
        ? await timedFetch(`http://127.0.0.1:${PORT}/api/gemini`, { method: "POST", signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ messages, max_tokens: 400, fast: true }) }, 95000)
        : await timedFetch(`http://127.0.0.1:${PORT}/api/claude`, { method: "POST", signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ system: sys, messages: rest, max_tokens: 400 }) }, 95000);
      const j = await r.json().catch(() => ({}));
      let text = b === "gemini" ? j.choices?.[0]?.message?.content : (j.content || []).filter(c => c.type === "text").map(c => c.text).join("");
      // (v2.32) an online answer that ran out of room ends on its last whole sentence too, never halfway through one
      if (text && (j.choices?.[0]?.finish_reason === "length" || j.stop_reason === "max_tokens")) { log({ kind: "brain", detail: `${b}'s answer ran out of room; ended on its last whole sentence` }); text = lastWholeSentence(text.trim()); }
      if (r.ok && text) return { text: text.trim(), brain: b };
      log({ kind: "error", where: "core " + b, detail: (j.error?.message || j.error || r.status) + "" });
    } catch (e) { if (signal?.aborted) return null; log({ kind: "error", where: "core " + b, detail: e.message }); }
  }
  return null;
}

const THINKING = new Set(["/api/core/say", "/api/local-stream", "/api/local", "/api/claude", "/api/gemini"]);
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const p = url.pathname;
  // Her brain at work (her own, Claude's or Gemini's): shown in her app's pop-up over other apps until the answer's done (busy.js).
  if (req.method === "POST" && THINKING.has(p)) { const end = busy.begin(p === "/api/core/say" ? "Thinking of an answer" : "Thinking", "think"); res.once("close", end); res.once("finish", end); }
  try {
    // Anything not from this phone may ONLY use the remote page, and only if remote is switched on with a PIN.
    if (!isLocal(req)) {
      const cfg = config();
      if (!cfg.remote || !cfg.remotePin) return send(res, 403, { error: "Remote control is off. Turn it on in her Settings." });
      const okFiles = ["/remote", "/remote.html", "/icon-192.png", "/manifest.webmanifest"];
      if (req.method === "GET" && okFiles.includes(p)) {
        const f = path.join(PUBLIC, p === "/remote" ? "remote.html" : p.slice(1));
        return send(res, 200, fs.readFileSync(f), MIME[path.extname(f)] || "text/html");
      }
      const pin = url.searchParams.get("pin") || req.headers["x-pin"];
      if (String(pin) !== String(cfg.remotePin)) return send(res, 401, { error: "Wrong PIN" });
      if (p === "/api/remote/send" || p === "/api/remote/state") remote.seenAt = Date.now();
      if (p === "/api/remote/send" && req.method === "POST") {
        const body = await readBody(req, 64 * 1024);
        remote.queue.push({ ...body, at: Date.now() }); remote.queue = remote.queue.slice(-50);
        log({ kind: "remote", detail: JSON.stringify(body).slice(0, 200) });
        return send(res, 200, { ok: true });
      }
      if (p === "/api/remote/state") return send(res, 200, { ...remote.state, photoAt: remote.photo?.at || 0 });
      if (p === "/api/remote/rtc" && req.method === "GET") return send(res, 200, { offer: rtc[url.searchParams.get("session")]?.offer || null });
      if (p === "/api/remote/rtc" && req.method === "POST") {
        const body = await readBody(req, 256 * 1024);
        if (!/^[\w-]{8,64}$/.test(body.session || "")) return send(res, 400, { error: "bad session" });
        rtc[body.session] = { ...(rtc[body.session] || {}), answer: body.answer, at: Date.now() };
        return send(res, 200, { ok: true });
      }
      if (p === "/api/remote/photo" && remote.photo) return send(res, 200, remote.photo.buf, "image/jpeg");
      return send(res, 404, { error: "Not found" });
    }

    // ---- remote control: the robot's own page picks up commands and reports its state ----
    if (p === "/api/rtc/offer" && req.method === "POST") {
      const body = await readBody(req, 256 * 1024);
      rtc[body.session] = { offer: body.offer, at: Date.now() };
      for (const [k, v] of Object.entries(rtc)) if (Date.now() - v.at > 10 * 60000) delete rtc[k];
      return send(res, 200, { ok: true });
    }
    if (p === "/api/rtc/answer") return send(res, 200, { answer: rtc[url.searchParams.get("session")]?.answer || null });
    if (p === "/api/remote/poll") { const q = remote.queue; remote.queue = []; return send(res, 200, { commands: q, watching: Date.now() - remote.seenAt < 30000 }); }
    if (p === "/api/remote/report" && req.method === "POST") { remote.state = { ...(await readBody(req, 256 * 1024)), at: Date.now() }; return send(res, 200, { ok: true }); }
    if (p === "/api/remote/photo" && req.method === "PUT") { remote.photo = { buf: await readRaw(req, 8 * 1024 * 1024), at: Date.now() }; return send(res, 200, { ok: true }); }
    if (p === "/api/remote/info") {
      const cfg = config();
      return send(res, 200, { enabled: !!cfg.remote, pin: cfg.remotePin || null, urls: lanIPs().map(ip => `http://${ip}:${PORT}/remote`) });
    }

    // ---- her feature map (MAP.md): everything she can do, by section ----
    if (p === "/api/map") {
      let text = ""; try { text = fs.readFileSync(path.join(ROOT, "MAP.md"), "utf8"); } catch {}
      return send(res, 200, { text });
    }

    // ---- her changelog (ships with the code, so updates bring a new one) ----
    if (p === "/api/changelog") {
      let text = ""; try { text = fs.readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8"); } catch {}
      return send(res, 200, { text });
    }

    // ---- save a photo / video / voice memo to the phone's gallery ----
    if (p === "/api/media" && req.method === "PUT") {
      const kind = ["photo", "video", "voice"].includes(url.searchParams.get("kind")) ? url.searchParams.get("kind") : "photo";
      const ext = { photo: "jpg", video: "webm", voice: "webm" }[kind];
      const label = String(url.searchParams.get("label") || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
      const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
      const file = path.join(mediaDir(kind), `nessari-${stamp}${label ? "-" + label : ""}.${ext}`);
      fs.writeFileSync(file, await readRaw(req, 150 * 1024 * 1024));
      run("termux-media-scan", [file], 5000);                 // so it shows up in the Gallery app
      log({ kind: "media", detail: file });
      return send(res, 200, { ok: true, file, shown: file.replace(os.homedir() + "/storage/shared/", "") });
    }
    // ---- status ----
    if (p === "/api/status") {
      const [online, lstate, hearing] = await Promise.all([checkOnline(), localState(), hearingState()]);
      const local = lstate === "ok";
      if (lstate === "down") startBrain("status check found it down");
      const allKeys = apiKeys(), keys = liveClaudeKeys().map(([, k]) => k);      // (resting keys don't count: v1.73)
      const gkeys = geminiKeys();
      return send(res, 200, { claudeKeysResting: allKeys.length - keys.length, online, onlineChecked, ui: uiNow(), local, localState: lstate, localError: lastLocalError || undefined, localSpeed: speed.read ? { read: speed.read, write: speed.write } : undefined, localModel: brainModel() || undefined, brainWork: workSummary(), friendBrain: friend.info() || undefined, tuning: tuning() || undefined, cores: (url.searchParams.has("onscreen") ? noteCores() : coresOnScreen) || undefined, localRoom: Math.floor((budgets(localProps.n_ctx, 220).sys - 8) * 3.2), localChatRoom: Math.floor(budgets(localProps.n_ctx, 220).chat * 3.2), hearing, remote: !!config().remote, hasKey: keys.length > 0, keyCount: keys.length, keyInUse: keys.length ? Math.min(activeKey, keys.length - 1) + 1 : 0,
        geminiKeyCount: gkeys.length, geminiKeyInUse: gkeys.length ? Math.min(activeGemini, gkeys.length - 1) + 1 : 0, geminiModel: geminiModelCache,
        model: config().claudeModel, piper: piperVoices(), host: IN_APP ? "app" : "termux", boot: BOOT_ID, time: new Date().toISOString(), zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    }

    // ---- (v2.26) his Gemini key, pasted in her settings: kept on this phone only, never sent back to the page ----
    if (p === "/api/gemini-key") return await geminiKeyRoute(req, res);

    // ---- online brain #2: Gemini (OpenAI-style chat format) ----
    if (p === "/api/gemini" && req.method === "POST") {
      const keys = geminiKeys();
      if (!keys.length) return send(res, 400, { error: "No Gemini key. Paste one in her settings, under Gemini key." });
      const body = await readBody(req);
      // (v2.33) a spoken talk wants an answer in seconds: Flash-Lite first (quick, and seldom busy), and less waiting on each
      const fast = body.fast === true; delete body.fast;
      const wait = fast ? 20000 : 45000;
      if (activeGemini >= keys.length) activeGemini = 0;
      let r, text, done = false, busyTries = 0;
      keyLoop:
      for (let tries = 0; tries < keys.length; tries++) {
        const i = (activeGemini + tries) % keys.length;
        const all = await geminiModels(keys[i]), models = fast ? [...all.filter(m => /lite/.test(m)), ...all.filter(m => !/lite/.test(m))] : all;
        for (const [mi, model] of models.entries()) {
          const t0 = Date.now();
          // (v2.31) a model that doesn't answer in 45 s counts as busy, like Google's 503, and the next is tried
          const call = extra => askGemini(keys[i], model, { max_tokens: 1500, ...body, ...extra }, wait)
            .catch(e => { if (e.name !== "AbortError" && !/abort/i.test(e.message)) throw e;
              const t = JSON.stringify({ error: { message: `Gemini ${model} didn't answer within ${wait / 1000} seconds` } }); return { ok: false, status: 504, text: async () => t }; });
          r = await call({ reasoning_effort: "low" });            // keep thinking short: she's talking out loud
          text = await r.text();
          if (r.status === 400 && /reasoning|thinking/i.test(text)) { r = await call({}); text = await r.text(); }
          if (r.ok) {
            const took = Date.now() - t0; if (took > 10000) log({ kind: "brain", detail: `Gemini ${model} took ${Math.round(took / 1000)} s to answer` });
            if (i !== activeGemini) { log({ kind: "key", detail: `Switched to Gemini key #${i + 1}` }); activeGemini = i; }
            if (mi > 0) log({ kind: "brain", detail: `Gemini ${models[0]} was busy; answered with ${model}` });
            done = true; break keyLoop;
          }
          log({ kind: "error", where: "gemini", key: i + 1, model, status: r.status, detail: text.slice(0, 300) });
          if (r.status === 404) { geminiModelList = null; continue; }   // model retired: try the next, re-pick later
          // (429: this model's daily or per-minute allowance is used up. Each model has its own, so the next one may still
          // answer. v1.72: her own remarks go to Gemini now too, which uses the allowance up faster.)
          if (!geminiBusy(r.status) && r.status !== 429) break;         // not "busy" or "used up": another model won't help
          // (v2.31) two busy models in a row: Gemini is busy all over, so she goes to her next brain instead of waiting on more
          if (geminiBusy(r.status) && ++busyTries >= 2) break keyLoop;
        }
        if (!geminiKeyProblem(r.status, text)) break;
      }
      let errMsg = null;
      if (!r.ok) { try { const j = JSON.parse(text); errMsg = (Array.isArray(j) ? j[0] : j)?.error?.message; } catch {} }
      if (errMsg) return send(res, r.status, { error: errMsg });
      res.writeHead(r.status, { "Content-Type": "application/json" });
      return res.end(text);
    }

    // ---- her settings, kept here too so Chrome and her own app share them (each has its own storage) ----
    if (p === "/api/settings") {
      const file = path.join(DATA, "settings.json");
      if (req.method === "POST") {
        const body = await readBody(req, 64 * 1024);
        if (!body || typeof body !== "object" || Array.isArray(body)) return send(res, 400, { error: "settings must be an object" });
        writeAtomic(file, JSON.stringify(body));
        return send(res, 200, { ok: true });
      }
      let saved = {}; try { saved = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
      return send(res, 200, saved);
    }

    // ---- every sensor + RAM/storage/CPU ----
    if (p === "/api/hw") return send(res, 200, await hardware(url.searchParams.has("fresh"), Number(url.searchParams.get("age")) || 6000, { nobatt: url.searchParams.get("nobatt") === "1", nosens: url.searchParams.get("nosens") === "1" }));
    if (p === "/api/hw/extra") {
      // on-demand phone abilities through Termux:API
      const what = url.searchParams.get("what");
      const num = (min, max) => String(Math.round(Math.min(max, Math.max(min, Number(url.searchParams.get("value")) || 0))));
      const text = String(url.searchParams.get("text") || "").slice(0, 300);
      const cmds = {
        brightness: ["termux-brightness", [url.searchParams.get("value") === "auto" ? "auto" : num(0, 255)], 4000],
        volume: ["termux-volume", ["music", num(0, 150)], 4000],   // (most phones go to 15; "volumes" says how far this one goes)
        volumes: ["termux-volume", [], 4000],
        notify: ["termux-notification", ["--title", "Nessari", "--content", text || "Hey.", "--id", "nessari"], 5000],
        toast: ["termux-toast", [text || "Hey."], 4000],
        location: ["termux-location", ["-p", "network", "-r", "once"], 20000],
        wifi: ["termux-wifi-connectioninfo", [], 5000],
        wifiscan: ["termux-wifi-scaninfo", [], 10000],
        cell: ["termux-telephony-cellinfo", [], 8000],
        notifications: ["termux-notification-list", [], 8000],
        torch_on: ["termux-torch", ["on"], 4000],
        torch_off: ["termux-torch", ["off"], 4000],
        vibrate: ["termux-vibrate", ["-d", "300", "-f"], 4000]
      };
      const c = cmds[what];
      if (!c) return send(res, 400, { error: "unknown: " + what });
      const out = await run(c[0], c[1], c[2]);
      const HELP = {
        brightness: "Android Settings > Apps > Termux:API > 'Modify system settings' > Allow",
        location: "Android Settings > Apps > Termux:API > Permissions > Location > Allow",
        wifiscan: "Android Settings > Apps > Termux:API > Permissions > Location > Allow (Wi-Fi scans need it)",
        cell: "Android Settings > Apps > Termux:API > Permissions > Phone and Location > Allow",
        notify: "Android Settings > Apps > Termux:API > Notifications > Allow",
        notifications: "Android Settings > Notifications > Device & app notifications (Notification access) > Termux:API > Allow",
        torch_on: "Android Settings > Apps > Termux:API > Permissions > Camera > Allow"
      };
      if (out === null || /error|permission|denied/i.test(out) && !/^\s*[{[]/.test(out)) {
        log({ kind: "error", where: "termux-api " + what, detail: (out || "no answer").trim().slice(0, 200) });
        return send(res, 503, { error: `Termux:API couldn't do "${what}". ${HELP[what] ? "Fix: " + HELP[what] : "Check that the Termux:API app (from F-Droid) is installed."}` });
      }
      return send(res, 200, { what, result: parseJson(out) ?? out.trim() ?? "ok" });
    }

    // Flashlight blink pattern: [on, off, on, off...] in ms. The torch is slow to switch, so ~250ms is the shortest blink.
    if (p === "/api/hw/torch-pattern" && req.method === "POST") {
      const body = await readBody(req);
      const pat = (Array.isArray(body.pattern) ? body.pattern : []).slice(0, 120).map(n => Math.min(3000, Math.max(0, Number(n) || 0)));
      if (pat.reduce((a, b) => a + b, 0) > 45000) return send(res, 400, { error: "Pattern too long (45s max)" });
      send(res, 200, { ok: true });                          // answer now, blink in the background
      (async () => {
        for (let i = 0; i < pat.length; i++) {
          if (i % 2 === 0 && pat[i] > 0) await run("termux-torch", ["on"], 3000);
          if (i % 2 === 1 || pat[i] > 0) { await new Promise(r => setTimeout(r, Math.max(0, pat[i] - 150))); }
          if (i % 2 === 0 && pat[i] > 0) await run("termux-torch", ["off"], 3000);
        }
        await run("termux-torch", ["off"], 3000);
      })();
      return;
    }

    // ---- driving the phone itself (Wireless debugging / adb; see phone.js) ----
    if (p === "/api/phone/task" && req.method === "POST") {
      const body = await readBody(req);
      return send(res, 200, await phone.runTask(body.goal, { maxSteps: Math.min(40, body.maxSteps || 25) }));
    }
    if (p === "/api/phone/stop" && req.method === "POST") { car.stop(); claudeLink.pause(); return send(res, 200, { stopped: phone.stop() }); }
    if (p === "/api/phone/busiest" && req.method === "POST") {         // what is using the processor right now, written in her log with what she was doing (her page asks: eyes open, eyes resting)
      const body = await readBody(req), b = await phone.busiest().catch(() => null);
      if (b && b.top.length) log({ kind: "heat", detail: `${String(body.note || "now").slice(0, 80)}: ${b.top.map(x => `${x[0]} ${x[1]}%`).join(", ")} of one core${b.app?.length ? ` (inside her app: ${b.app.map(x => `${x[0]} ${x[1]}%`).join(", ")})` : ""}${b.temp != null ? `; battery ${b.temp}°C` : ""}${b.caps.length ? `, processor allowed ${b.caps.join("/")}%` : ""}` });
      return send(res, 200, b || { top: [] });
    }
    if (p.startsWith("/api/hearing/") && await ears.handle(req, res, url, send)) return;      // her own app running her hearing (hearhost.js)
    if (p.startsWith("/api/brain/")) {                      // her own app running her brain (brainhost.js)
      // v2.07: which of the brain models on the phone she thinks with (⋯ > Offline brain)
      if (p === "/api/brain/models" && req.method === "GET") {
        const b = host.brains(), w = host.info();
        const fetch = w?.fetch && b.list.some(m => m.name === w.fetch.name) ? w.fetch : null;
        return send(res, 200, { ...b, ready: b.running === b.picked && (await localState(0)) === "ok", copying: fetch ? { name: fetch.name, got: fetch.got, of: fetch.of } : null, copyError: w?.fetchError || undefined });
      }
      if (p === "/api/brain/model" && req.method === "POST") {
        const body = await readBody(req);
        const err = host.pick(String(body.name || ""));
        if (err) return send(res, 400, { error: err });
        if (!host.active() && brainRunning(0)) { host.stopTermux(); brainStartedAt = 0; setTimeout(() => startBrain("he picked another brain"), 1500); }   // (Termux runs it: started again on the new one)
        return send(res, 200, { ok: true, ...host.brains() });
      }
      if (p === "/api/brain/tune" && req.method === "POST") return send(res, 200, await host.tune(benchOnce, async () => (await localState(0)) === "ok"));
      if (await host.handle(req, res, url, send)) return;
    }
    // "Ask Nessari" from any screen (hands.js): her app hears it, this works out what it is and does the switches
    if (p === "/api/hands" && (await hands.handle(p, req, res, { send, readBody, direct: (what, o) => phone.direct(what, o), macro: o => macro.start(o.project) })) !== false) return;
    if (p.startsWith("/api/macro/") && (await macro.handle(p, req, res, { send, readBody })) !== false) return;
    if ((p === "/api/heard" || p === "/api/self") && (await (p === "/api/heard" ? heard : self).handle(req, res, p, { send, readBody })) !== false) return;
    if (["/api/hello/pickup", "/api/look/tones", "/api/look/lock", "/api/look/voice", "/api/look/state", "/api/phone/recents", "/api/hearfix"].includes(p) && (await look.handle(p, req, res, { send, readBody })) !== false) return;
    if (p === "/api/phone/direct" && req.method === "POST") {           // one command to Android: close what's in the background, the bloat back off, a switch
      const body = await readBody(req);
      return send(res, 200, { result: await phone.direct(String(body.do || ""), { what: body.what, to: body.to }) });
    }
    // (/api/phone/status used to answer here with the phone task's progress; nothing asked it any more, so it's gone.
    //  phone.status() is still in phone.js if a page ever wants it again.)
    if (p === "/api/phone/controls") return send(res, 200, await phone.controls(url.searchParams.has("fresh")));
    if (p === "/api/phone/routines" && req.method === "GET") return send(res, 200, { routines: phone.listRoutines() });
    if (p === "/api/phone/routines" && req.method === "DELETE") return send(res, 200, { forgotten: phone.forgetRoutine(url.searchParams.get("goal") || "") });
    if (p === "/api/phone/quick" && req.method === "POST") {
      const body = await readBody(req);
      try { return send(res, 200, { result: await phone.quick(body.cmd, body.arg) }); }
      catch (e) { return send(res, 200, { result: "FAILED: " + e.message }); }
    }

    // ---- online brain: Claude ----
    if (p === "/api/claude" && req.method === "POST") {
      const keys = apiKeys();
      if (!keys.length) return send(res, 400, { error: "No Claude API key. Put it in ~/.robot-key" });
      const live = liveClaudeKeys();
      if (!live.length) return send(res, 400, { error: "Every Claude key was rejected or is out of credit, so none is being tried for now. A new key in ~/.robot-key is tried at once." });
      const body = await readBody(req);
      const payload = JSON.stringify({ model: config().claudeModel, max_tokens: 1024, ...body });
      // Try the key in use first (if it isn't resting), then each other working key once.
      const start = Math.max(0, live.findIndex(([i]) => i === activeKey));
      let r, text;
      for (let tries = 0; tries < live.length; tries++) {
        const [i, key] = live[(start + tries) % live.length];
        r = await timedFetch(process.env.ROBOT_CLAUDE_URL || "https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
          body: payload
        }, 90000);
        text = await r.text();
        if (r.ok) {
          if (i !== activeKey) { log({ kind: "key", detail: `Switched to Claude key #${i + 1}` }); activeKey = i; }
          break;
        }
        log({ kind: "error", where: "claude", key: i + 1, status: r.status, detail: text.slice(0, 300) });
        const dead = claudeDeadWhy(r.status, text);
        if (dead) restClaudeKey(key, i, dead);
        if (!keyProblem(r.status, text)) break;           // not a key problem; another key won't help
      }
      res.writeHead(r.status, { "Content-Type": "application/json" });
      return res.end(text);
    }

    // ---- offline brain: local llama-server (Nessari) ----
    if (p === "/api/local" && req.method === "POST") {
      const body = await readBody(req);
      const gone = new AbortController(); res.on("close", () => { if (!res.writableEnded) gone.abort(); });
      const fr = await friendChat(body, false, gone.signal);              // Darkly's other phone, when it's on
      if (!fr && tuning()) return send(res, 503, { error: "The offline brain is being tuned right now (robot-tune). It'll be back in a few minutes." });
      if (!fr && !(await waitForBrain(120000, gone.signal))) return send(res, 503, { error: "The offline brain isn't running and wouldn't start. In Termux run: robot-doctor" });
      const { r, error, notes } = fr || await localChat(body, false, gone.signal);
      if (error) return send(res, 502, { error: "The offline brain refused: " + error });
      const j = await r.json().catch(() => ({}));
      if (fr) return send(res, 200, { text: j.choices?.[0]?.message?.content || "", friend: true });
      // (The check-up's test is made with Termux on the screen, where Android gives the brain more cores than it gets
      // with her page there. Counted in, it made her look faster than she is, and what she sends was sized to that.)
      if (!body.test) noteSpeed(j.timings);
      if (notes && !body.test) keepNotes(notes);                // (robot-doctor's speed test isn't worth keeping)
      return send(res, 200, { text: j.choices?.[0]?.message?.content || "", timings: j.timings && { read: j.timings.prompt_n, readPerSec: j.timings.prompt_per_second, cached: j.timings.cache_n, wrote: j.timings.predicted_n, writePerSec: j.timings.predicted_per_second } });
    }
    if (p === "/api/local/warm" && req.method === "POST") {
      const body = await readBody(req);
      return send(res, 200, await warmBrain(body.system, Array.isArray(body.history) ? body.history : null));
    }

    // ---- offline brain, streamed: words arrive as they're generated so she can start talking sooner ----
    if (p === "/api/local-stream" && req.method === "POST") {
      const reqAt = Date.now(), body = await readBody(req);
      const gone = new AbortController(); res.on("close", () => { if (!res.writableEnded) gone.abort(); });
      const fr = await friendChat(body, true, gone.signal);               // Darkly's other phone, when it's on
      if (!fr && tuning()) return send(res, 503, { error: "The offline brain is being tuned right now (robot-tune). It'll be back in a few minutes." });
      if (!fr && !(await waitForBrain(120000, gone.signal))) return send(res, 503, { error: "The offline brain isn't running and wouldn't start. In Termux run: robot-doctor" });
      const { r, error, notes } = fr || await localChat(body, true, gone.signal);
      if (error || !r.body) return send(res, 502, { error: "The offline brain refused: " + (error || "empty answer") });
      res.sse = true; res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
      let tail = "", firstAt = 0;
      streaming++;
      try { for await (const chunk of r.body) { res.write(chunk); tail = (tail + Buffer.from(chunk).toString("utf8")).slice(-3000); if (!firstAt && /"content":"[^"]/.test(tail)) firstAt = Date.now(); } } catch {} finally { streaming--; }
      if (firstAt && !body.test && !fr) noteFirstWord("classic", reqAt, firstAt, Date.now(), "offline");
      const m = !fr && tail.match(/"timings":(\{[^{}]*\})/);             // the last piece says how fast it went (her own brain's only)
      if (m) try { noteSpeed(JSON.parse(m[1])); } catch {}
      if (notes && !gone.signal.aborted) keepNotes(notes);
      return res.end();
    }

    // ---- v2.0, the new core: which page opens, her memory, and talking ----
    if (p === "/api/core/ui") {
      if (req.method === "POST") {
        const b = await readBody(req, 1024), ui = b.ui === "core" ? "core" : "classic";
        writeAtomic(UI_FILE, JSON.stringify({ ui, at: Date.now() }));
        log({ kind: "core", detail: ui === "core" ? "switched to the new Nessari" : "switched back to the classic Nessari" });
        if (ui === "core") setTimeout(coreWarm, 1500);
        return send(res, 200, { ui });
      }
      return send(res, 200, { ui: uiNow() });
    }
    if (p === "/api/core/state") {
      const st = mem.state, last = mem.lastTalk(), gap = mem.gapMs();
      return send(res, 200, { mood: st.mood, moodWhy: st.moodWhy, talks: st.talks, firstSeen: st.firstSeen, lastSeen: st.lastSeen, gap: isFinite(gap) ? gap : null,
        lastTalk: last, waitingSummary: !!mem.closing, facts: mem.facts.sort((a, b) => b.at - a.at), chat: mem.chat.slice(-30), side: mem.side.slice(-30), ui: uiNow(),
        brain: savedSettings().brain || "local", onlineBrains: onlineBrains(), local: (await localState()) === "ok" });
    }
    if (p === "/api/core/fix" && req.method === "POST") { const b = await readBody(req, 4096); const f = mem.fix(b.id, b.text); return send(res, f ? 200 : 400, f || { error: "no such fact" }); }
    if (p === "/api/core/forget" && req.method === "POST") { const b = await readBody(req, 1024); return send(res, 200, { ok: mem.forget(b.id) }); }
    if (p === "/api/core/learn" && req.method === "POST") { const b = await readBody(req, 4096); const f = mem.learn(b.text); return send(res, f ? 200 : 400, f || { error: "too short" }); }
    if (p === "/api/core/side" && req.method === "POST") {
      const b = await readBody(req, 1024);
      if (b.copy) return send(res, 200, { copied: mem.copySide() });
      mem.clearSide(); return send(res, 200, { ok: true });
    }
    if (p === "/api/core/end" && req.method === "POST") { const t = mem.endTalk(); if (t) setTimeout(sumUpTalk, 2000); return send(res, 200, { ended: !!t }); }
    // Something she just did on the page with no brain (a timer, a note, the time): kept in the talk like any other turn.
    if (p === "/api/core/turn" && req.method === "POST") {
      const b = await readBody(req, 16 * 1024), him = String(b.him || "").trim().slice(0, 2000), her = String(b.her || "").trim().slice(0, 4000), sideChat = !!b.side;
      if (!him || !her) return send(res, 400, { error: "nothing to keep" });
      if (!sideChat) { const t = mem.beginTurn(); if (t.ended) setTimeout(sumUpTalk, 1000); }
      mem.addTurn("user", him, { sideChat }); mem.addTurn("assistant", her, { sideChat });
      return send(res, 200, { ok: true });
    }
    // He says something. Answered as a stream of small events: {w: "words"} as they're written, then {done: true, …}.
    if (p === "/api/core/say" && req.method === "POST") {
      const reqAt = Date.now(), body = await readBody(req, 64 * 1024);
      const text = String(body.text || "").trim().slice(0, 2000), sideChat = !!body.side;
      if (!text) return send(res, 400, { error: "nothing to say" });
      const gone = new AbortController(); res.on("close", () => { if (!res.writableEnded) gone.abort(); });
      warmAbort?.abort();
      const turn = sideChat ? { ended: null, newTalk: false, gapMs: 0 } : mem.beginTurn();
      if (turn.ended) setTimeout(sumUpTalk, 1000);          // (summed up after this answer, when the brain is free)
      const feel = sideChat ? { mood: mem.state.mood } : mem.feel(text, turn);
      res.sse = true; res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
      const out = o => { try { res.write("data: " + JSON.stringify(o) + "\n\n"); } catch {} };
      out({ mood: feel.mood });
      let reply = "", brain = "offline", firstAt = 0, failed = "", ranOut = false;
      // (v2.22) What she said out loud lately and the changelog lines that fit ride along. Something read from his
      // notifications in the last quarter hour keeps the talk on the offline brain, when it's there: its words stay on the phone.
      const keepHome = heard.freshPrivate() && (await localState()) !== "down";
      const extra = off => [self.about(text, { chars: off ? 700 : 2000 }), heard.note({ online: !off })].filter(Boolean).join("; ");
      const online = !keepHome && onlineBrains().length && await checkOnline() ? await coreOnline(mem.build({ persona: personaText(), room: 6000, sideChat, offline: false, text, extra: extra(false) }).messages, gone.signal) : null;
      if (online) { reply = online.text; brain = online.brain; firstAt = Date.now(); out({ w: reply }); }
      else {
        const maxTok = 200;
        if (tuning()) failed = "the offline brain is being tuned right now";
        else if (!(await waitForBrain(120000, gone.signal))) failed = "the offline brain isn't running";
        else {
          const built = mem.build({ persona: personaText(), room: await coreRoom(CORE_TOK), sideChat, offline: true, text, extra: extra(true) });
          const { r, error, notes } = await localChat({ messages: built.messages, max_tokens: maxTok }, true, gone.signal);
          if (error || !r?.body) failed = error || "empty answer";
          else {
            streaming++;
            let buf = "", tail = "";
            const unthink = host.thinks(brainModel()) ? host.thinkStripper() : null;      // (Qwen: anything it thinks out loud stays off her screen and out of her voice)
            try {
              for await (const chunk of r.body) {
                const s = Buffer.from(chunk).toString("utf8"); buf += s; tail = (tail + s).slice(-3000);
                let i;
                while ((i = buf.indexOf("\n")) >= 0) {
                  const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
                  if (!line.startsWith("data:")) continue;
                  const d = line.slice(5).trim(); if (d === "[DONE]") continue;
                  try { const c = JSON.parse(d).choices?.[0]; if (c?.finish_reason === "length") ranOut = true;
                    let w = c?.delta?.content; if (w && unthink) w = unthink(w); if (w) { if (!firstAt && w.trim()) firstAt = Date.now(); reply += w; out({ w }); } } catch {}
                }
              }
              const rest = unthink?.(null); if (rest) { reply += rest; out({ w: rest }); }
            } catch {} finally { streaming--; }
            const m = tail.match(/"timings":(\{[^{}]*\})/); if (m) try { noteSpeed(JSON.parse(m[1])); } catch {}
            if (notes && !gone.signal.aborted) keepNotes(notes);
          }
        }
      }
      reply = reply.replace(/\[(mood|hands|effect|drive|part|stop)[^\]]*\]\s*/gi, "").trim();
      if (ranOut) reply = lastWholeSentence(reply);         // (she ran out of room mid-sentence: she ends where her last sentence did, like the classic page)
      if (!gone.signal.aborted) {
        const priv = !online && heard.freshPrivate();      // (a turn that may hold words from his notifications: never handed to an online brain)
        mem.addTurn("user", text, { sideChat, priv });
        if (reply) mem.addTurn("assistant", reply, { sideChat, priv });
      }
      if (firstAt) noteFirstWord(sideChat ? "core side chat" : "core", reqAt, firstAt, Date.now(), brain);
      if (failed) log({ kind: "error", where: "core", detail: failed });
      out({ done: true, text: reply, mood: mem.state.mood, brain, firstMs: firstAt ? firstAt - reqAt : null, error: failed || undefined });
      return res.end();
    }

    // ---- offline hearing: a WAV clip in, the words out ----
    if (p === "/api/hear" && req.method === "POST") {
      warmAbort?.abort();                                                // his words come first: a read-ahead never delays hearing them
      const wav = await readRaw(req, 6 * 1024 * 1024);
      const t0 = Date.now();
      const text = await transcribe(wav, (url.searchParams.get("name") || "").replace(/[^\p{L}\p{N} '-]/gu, "").slice(0, 40));
      if (text === null) return send(res, 503, { error: "Offline hearing isn't installed. In Termux run: robot-hearing-setup" });
      return send(res, 200, { text, ms: Date.now() - t0 });
    }
    // ---- offline reading: printed text in a camera picture, via tesseract (pkg install tesseract) ----
    if (p === "/api/ocr" && req.method === "POST") {
      warmAbort?.abort();                                                // (same: reading for him beats reading ahead)
      const img = await readRaw(req, 12 * 1024 * 1024);
      const tmp = path.join(os.tmpdir(), `nessari-ocr-${Date.now()}.jpg`);
      fs.writeFileSync(tmp, img);
      try {
        let text = await run("tesseract", [tmp, "stdout", "-l", "eng", "--psm", "3"], 40000);
        if (text === null) return send(res, 503, { error: "The text reader isn't installed. In Termux run: pkg install tesseract" });
        if (text.replace(/[^a-z0-9]/gi, "").length < 3) text = (await run("tesseract", [tmp, "stdout", "-l", "eng", "--psm", "11"], 40000)) || "";   // sparse text: signs, labels
        // keep lines that look like words, drop the specks OCR makes out of texture
        const lines = text.split("\n").map(l => l.trim()).filter(l => l.replace(/[^a-z0-9]/gi, "").length >= 2 && l.replace(/[^a-z0-9 ]/gi, "").length / l.length > 0.6);
        return send(res, 200, { text: lines.join("\n") });
      } finally { fs.rmSync(tmp, { force: true }); }
    }
    // ---- offline voice: the phone's own text-to-speech, for when Chrome's voice needs the internet ----
    // ---- her Piper voice (piper_tts.py): natural speech made on the phone, a sentence at a time ----
    if (p === "/api/tts/voices") return send(res, 200, { voices: piperVoices() });
    // is the natural voice loaded right now (her page doesn't make him wait for it), and load it on request
    if (p === "/api/tts/ready") { const up = Date.now() - piperOk < 30000 || (await timedFetch(PIPER_URL + "/voices", {}, 800).then(r => r.ok).catch(() => false)); if (up) piperOk = Date.now(); return send(res, 200, { ready: !!up, voices: piperVoices().length }); }
    if (p === "/api/tts/warm" && req.method === "POST") { piperWarmUp(); return send(res, 200, { ok: true }); }          // (nothing in the app asks yet; cheap, and useful for a voice picker or a check from Termux)
    if (p === "/api/tts" && req.method === "POST") {
      if (!piperVoices().length) return send(res, 404, { error: "No Piper voice installed. In Termux run: robot-piper" });
      const body = await readBody(req, 16 * 1024); piperUsedAt = Date.now();
      // (v2.33) a voice that isn't loaded yet is loaded in the background: her page speaks with the phone's voice meanwhile,
      // instead of waiting up to a minute and a half for Termux to start it
      const up = Date.now() - piperOk < 30000 || (await timedFetch(PIPER_URL + "/voices", {}, 1500).then(r => r.ok).catch(() => false));
      if (!up) { piperWarmUp(); return send(res, 503, { error: "Her natural voice is still loading", loading: true }); }
      piperOk = Date.now();
      try {
        const r = await timedFetch(PIPER_URL + "/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: String(body.text || "").slice(0, 2000), voice: body.voice || undefined, rate: body.rate || 1, shift: Number(body.shift) || 1, calm: !!body.calm }) }, 60000);
        const buf = Buffer.from(await r.arrayBuffer());
        if (!r.ok) return send(res, r.status, buf.toString("utf8"));
        piperIdle();
        res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": buf.length }); return res.end(buf);
      } catch (e) { piperOk = 0; return send(res, 502, { error: "Piper voice: " + e.message }); }
    }
    if (p === "/api/say" && req.method === "POST") {
      const body = await readBody(req);
      const text = String(body.text || "").slice(0, 1500); if (!text) return send(res, 200, { ok: true });
      const args = ["-r", String(Math.min(3, Math.max(0.3, Number(body.rate) || 1))), "-p", String(Math.min(2, Math.max(0.1, Number(body.pitch) || 1))), text];
      const out = await run("termux-tts-speak", args, 15000 + text.length * 150);
      if (out === null) return send(res, 503, { error: "The phone's text-to-speech didn't answer (Termux:API)" });
      return send(res, 200, { ok: true });
    }
    if (p === "/api/say/stop" && req.method === "POST") { run("pkill", ["-f", "termux-tts-speak"], 3000); return send(res, 200, { ok: true }); }

    // ---- files ----
    if (p === "/api/files" && req.method === "GET") {
      const target = safePath(url.searchParams.get("path") || "");
      const st = fs.statSync(target, { throwIfNoEntry: false });
      if (!st) return send(res, 404, { error: "No such file yet" });   // normal for files she hasn't made yet
      if (st.isDirectory()) {
        const items = fs.readdirSync(target, { withFileTypes: true })
          .filter(d => !d.name.startsWith("."))
          .map(d => { const s = fs.statSync(path.join(target, d.name)); return { name: d.name, dir: d.isDirectory(), size: d.isDirectory() ? 0 : s.size, at: Math.round(s.mtimeMs) }; })
          .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
        return send(res, 200, { path: path.relative(DATA, target), items });
      }
      if (st.size > 2 * 1024 * 1024) return send(res, 413, { error: "File too big to open here" });
      return send(res, 200, { path: path.relative(DATA, target), content: fs.readFileSync(target, "utf8") });
    }
    if (p === "/api/files" && req.method === "PUT") {
      const body = await readBody(req);
      const target = safePath(body.path);
      if (target === DATA) throw new Error("Need a file name");
      const content = String(body.content ?? "");
      // the same 2 MB the Files tab can open: a bigger one couldn't be read back here, and a save that size is a mistake
      if (!body.append && Buffer.byteLength(content) > 2 * 1024 * 1024) return send(res, 413, { error: `Too big to save: ${body.path} is over 2 MB` });
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (body.append) fs.appendFileSync(target, content);
      else writeAtomic(target, content);                    // (whole or not at all)
      // Her own state files are saved all day long; only the other writes (his edits in the Files tab, notes...) get a log line.
      if (!ROUTINE_FILE.test(String(body.path))) log({ kind: "file", action: body.append ? "append" : "write", path: body.path });
      return send(res, 200, { ok: true });
    }

    if (p.startsWith("/api/recap") && (await recap.handle(p, req, res, { send, readBody, url })) !== false) return;
    // ---- his trips (trips.js): notes, photos and spots kept together, each with where he was ----
    if (p.startsWith("/api/trips") && (await trips.handle(p, req, res, { send, readBody, readRaw, url, scan: f => run("termux-media-scan", [f], 5000) })) !== false) return;

    // ---- the toy car (car.js): the WL Tech FPV car, over its own Wi-Fi ----
    if (p.startsWith("/api/car/")) return car.handle(p, req, res, { send, readBody });

    // ---- Darkly Agent: it asks her for things, she asks it things (darkly.js). Only from this phone. ----
    if (p.startsWith("/api/darkly/")) return darkly.handle(p, req, res, { send, readBody, url });
    // ---- the Claude link: Claude drives this phone and talks to her (claude-link.js). Only from this phone. ----
    if (p.startsWith("/api/claude-link/")) return claudeLink.handle(p, req, res, { send, readBody, url });
    // ---- what she's doing and what she needs from him, for her app's pop-up (busy.js). Only from this phone. ----
    if (p.startsWith("/api/busy") && (await busy.handle(p, req, res, { send, readBody, url })) !== false) return;

    // ---- weather (Open-Meteo: free, no key) and look-ups (Wikipedia). Both need internet; neither needs an account. ----
    if (p === "/api/weather/place" && req.method === "POST") {
      const body = await readBody(req, 4096), name = String(body.name || "").trim().slice(0, 80);
      if (!name) return send(res, 400, { error: "Which town?" });
      const place = await geocode(name);
      if (place === undefined) return send(res, 502, { error: "I couldn't reach the place search." });
      if (!place) return send(res, 404, { error: `I couldn't find a place called "${name}".` });
      writeAtomic(path.join(DATA, "place.json"), JSON.stringify(place));
      return send(res, 200, place);
    }
    if (p === "/api/weather/place") { try { return send(res, 200, JSON.parse(fs.readFileSync(path.join(DATA, "place.json"), "utf8"))); } catch { return send(res, 200, {}); } }
    if (p === "/api/weather") {
      const named = url.searchParams.get("place");
      let place = null;
      if (named) { place = await geocode(named); if (place === undefined) return send(res, 502, { error: "The weather service didn't answer." }); if (!place) return send(res, 404, { error: `I couldn't find a place called "${named}".` }); }
      else { try { place = JSON.parse(fs.readFileSync(path.join(DATA, "place.json"), "utf8")); } catch {} }
      if (!place) place = await placeFromPhone();
      if (!place) return send(res, 409, { error: "I don't know where we are. Tell me once: \"my town is Reno\"." });
      // Fahrenheit and miles where he'd expect them: he can say which, else by the country of the place, else by the page's language
      const want = url.searchParams.get("units");
      const us = want ? want === "f" : place.country_code ? ["US", "LR", "MM", "BS", "KY", "PW"].includes(place.country_code) : url.searchParams.get("us") !== "0";
      const q = new URLSearchParams({ latitude: place.lat, longitude: place.lon, current: "temperature_2m,apparent_temperature,weather_code,wind_speed_10m", daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
        temperature_unit: us ? "fahrenheit" : "celsius", wind_speed_unit: us ? "mph" : "kmh", timezone: "auto", forecast_days: "3" });
      const r = await timedFetch((process.env.ROBOT_WEATHER_URL || "https://api.open-meteo.com/v1/forecast") + "?" + q, {}, 9000).catch(() => null);
      const j = r && await r.json().catch(() => null);
      if (!r?.ok || !j?.current) return send(res, 502, { error: "The weather service didn't answer." });
      const d = j.daily || {};
      return send(res, 200, { place: place.name, unit: us ? "°F" : "°C", wind: us ? "mph" : "km/h",
        now: { temp: Math.round(j.current.temperature_2m), feels: Math.round(j.current.apparent_temperature), sky: skyWords(j.current.weather_code), wind: Math.round(j.current.wind_speed_10m) },
        days: (d.time || []).map((t, i) => ({ date: t, sky: skyWords(d.weather_code?.[i]), hi: Math.round(d.temperature_2m_max?.[i]), lo: Math.round(d.temperature_2m_min?.[i]), rain: d.precipitation_probability_max?.[i] ?? null })) });
    }
    if (p === "/api/lookup") {
      const q = String(url.searchParams.get("q") || "").trim().slice(0, 120);
      if (!q) return send(res, 400, { error: "Look up what?" });
      const base = process.env.ROBOT_WIKI_URL || "https://en.wikipedia.org";
      const ua = { headers: { "user-agent": "NessariRobot/1.0 (personal robot; github.com/ADarklyScanner/Nessari)" } };
      const s = await timedFetch(`${base}/w/api.php?action=query&list=search&format=json&srlimit=1&srsearch=${encodeURIComponent(q)}`, ua, 9000).then(r => r.json()).catch(() => null);
      if (!s?.query) return send(res, 502, { error: "Wikipedia didn't answer." });
      const title = s.query.search?.[0]?.title;
      if (!title) return send(res, 404, { error: `I couldn't find anything about "${q}".` });
      const j = await timedFetch(`${base}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`, ua, 9000).then(r => r.json()).catch(() => null);
      if (!j?.extract) return send(res, 404, { error: `I couldn't find anything about "${q}".` });
      return send(res, 200, { title: j.title, kind: j.type, text: j.extract, source: "Wikipedia" });
    }

    // ---- her library (library.js): public-domain books on the phone, searched and read with no network and no brain ----
    if (p === "/api/library") return send(res, 200, { books: library.list(), problems: library.problems() });
    // ---- her reach onto the web (web.js): search, read a page, read Reddit; and open a site on his phone ----
    if (p === "/api/web/search" || p === "/api/web/read" || p === "/api/web/reddit") {
      try {
        const q = url.searchParams;
        if (p === "/api/web/search") return send(res, 200, await web.search(q.get("q"), Math.min(10, Number(q.get("n")) || 8)));
        if (p === "/api/web/read") return send(res, 200, await web.read(q.get("url") || "", q.get("page")));
        return send(res, 200, await web.reddit({ sub: q.get("sub") || "", url: q.get("url") || "", sort: q.get("sort") || "hot", q: q.get("q") || "", n: Math.min(25, Number(q.get("n")) || 12) }));
      } catch (e) { return send(res, 502, { error: e.message }); }
    }
    if (p === "/api/web/open" && req.method === "POST") {
      const b = await readBody(req, 4096); let u; try { u = new URL(String(b.url || "")); } catch { return send(res, 400, { error: "That isn't a web address." }); }
      if (!/^https?:$/.test(u.protocol)) return send(res, 400, { error: "Only web pages." });
      const r = await run("termux-open-url", [u.href], 8000);
      return send(res, 200, { ok: true, how: r !== null ? "termux" : "page" });
    }
    if (p === "/api/library/search") return send(res, 200, library.search(url.searchParams.get("q"), { book: url.searchParams.get("book") || "", n: Math.min(10, Number(url.searchParams.get("n")) || 5) }));
    if (p === "/api/library/read") return send(res, 200, library.read(url.searchParams.get("book"), url.searchParams.get("at"), url.searchParams.get("n")));

    // ---- look-ups from public services (lookups.js): a definition, a price, a score, a recipe... ----
    if (p === "/api/find") {
      const kind = String(url.searchParams.get("kind") || ""), q = String(url.searchParams.get("q") || "").slice(0, 300);
      let place = null; try { place = JSON.parse(fs.readFileSync(path.join(DATA, "place.json"), "utf8")); } catch {}
      if (url.searchParams.get("check")) return send(res, 200, await lookups.check({ place }));
      if (!kind) return send(res, 200, { kinds: lookups.KINDS });
      if (!place && /^(?:sun|air|alerts|quakes)$/.test(kind)) place = await placeFromPhone().catch(() => null);
      try { return send(res, 200, await lookups.find(kind, q, { place })); }
      catch (e) { if (e.detail) log({ kind: "error", where: "find", detail: e.detail }); return send(res, /couldn't reach/.test(e.message) ? 502 : 404, { error: e.message }); }
    }

    // ---- the news: headlines from Google News' public feed (no key), a topic or the front page ----
    if (p === "/api/news") {
      const q = String(url.searchParams.get("q") || "").trim().slice(0, 80);
      const base = process.env.ROBOT_NEWS_URL || "https://news.google.com";
      const feed = q ? `${base}/rss/search?q=${encodeURIComponent(q + " when:7d")}&hl=en-US&gl=US&ceid=US:en` : `${base}/rss?hl=en-US&gl=US&ceid=US:en`;
      const xml = await timedFetch(feed, { headers: { "user-agent": "NessariRobot/1.0 (personal robot)" } }, 9000).then(r => r.ok ? r.text() : "").catch(() => "");
      if (!xml) return send(res, 502, { error: "The news didn't answer." });
      const un = t => String(t || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
      const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 15).map(m => {
        const title = un((m[1].match(/<title>([\s\S]*?)<\/title>/) || [])[1]), source = un((m[1].match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1]);
        return { title: source && title.endsWith(" - " + source) ? title.slice(0, -(source.length + 3)) : title, source, at: Date.parse((m[1].match(/<pubDate>([^<]*)/) || [])[1] || "") || 0 };
      }).filter(i => i.title);
      if (!items.length) return send(res, 404, { error: q ? `I found no news about "${q}".` : "I found no headlines." });
      return send(res, 200, { topic: q, items: items.slice(0, 6) });
    }

    // ---- his music: the audio files in the phone's Music folder (jobs.js plays them through her page) ----
    if (p === "/api/music") return send(res, 200, musicList());
    if (p === "/api/music/file") {
      const lib = musicList(), rel = url.searchParams.get("path") || "";
      const file = path.resolve(lib.dir || "/nonexistent", rel);
      if (!lib.dir || !file.startsWith(lib.dir + path.sep) || !fs.existsSync(file)) return send(res, 404, { error: "No such song" });
      const size = fs.statSync(file).size, type = AUDIO_TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";
      const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
      let start = 0, end = size - 1;
      if (m) { if (m[1] === "") { start = Math.max(0, size - Number(m[2])); } else { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); } }
      if (start > end || start >= size) { res.writeHead(416, { "Content-Range": `bytes */${size}` }); return res.end(); }
      res.writeHead(m ? 206 : 200, { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Length": end - start + 1, ...(m ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}) });
      return fs.createReadStream(file, { start, end }).on("error", () => res.end()).pipe(res);
    }
    // ---- voice memos: the recording itself (the words go in notes/memos.md) ----
    if (p === "/api/memo") {
      const name = (url.searchParams.get("name") || "").replace(/[^\w.-]/g, "");
      if (!/^[\w.-]+\.wav$/.test(name)) return send(res, 400, { error: "Which memo?" });
      const dir = path.join(DATA, "memos"), file = path.join(dir, name);
      if (req.method === "PUT") { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, await readRaw(req, 16 * 1024 * 1024)); return send(res, 200, { ok: true }); }
      if (!fs.existsSync(file)) return send(res, 404, { error: "No such memo" });
      return send(res, 200, fs.readFileSync(file), "audio/wav");
    }

    // ---- room watch: the pictures she takes while he's out (watch.js); the list of what happened is an ordinary file beside them ----
    if (p === "/api/watch/photo" || p === "/api/watch/session") {
      const session = (url.searchParams.get("session") || "").replace(/[^\w-]/g, ""), name = (url.searchParams.get("name") || "").replace(/[^\w.-]/g, "");
      if (!session) return send(res, 400, { error: "Which watch?" });
      const dir = path.join(DATA, "watch", session);
      if (p === "/api/watch/session" && req.method === "DELETE") {
        if (!fs.existsSync(dir)) return send(res, 404, { error: "No such watch" });
        const trash = path.join(DATA, ".trash"); fs.mkdirSync(trash, { recursive: true });
        fs.renameSync(dir, path.join(trash, Date.now() + "-watch-" + session));
        for (const f of fs.readdirSync(trash).sort().reverse().slice(100)) { try { fs.rmSync(path.join(trash, f), { recursive: true, force: true }); } catch {} }
        return send(res, 200, { ok: true });
      }
      if (!/^[\w.-]+\.jpg$/.test(name)) return send(res, 400, { error: "Which picture?" });
      if (req.method === "PUT") {
        const jpg = await readRaw(req, 2 * 1024 * 1024);
        fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), jpg);
        return send(res, 200, { ok: true });
      }
      const file = path.join(dir, name);
      if (!fs.existsSync(file)) return send(res, 404, { error: "No such picture" });
      return send(res, 200, fs.readFileSync(file), "image/jpeg");
    }

    // Deleting from her pages never destroys anything: the file is moved to a hidden .trash folder (the newest 100 are kept).
    if (p === "/api/files" && req.method === "DELETE") {
      const target = safePath(url.searchParams.get("path") || "");
      const st = fs.statSync(target, { throwIfNoEntry: false });
      if (!st || st.isDirectory()) return send(res, 404, { error: "No such file" });
      if (path.dirname(target) === DATA) return send(res, 400, { error: "Her main files can't be deleted from here" });
      const trash = path.join(DATA, ".trash"); fs.mkdirSync(trash, { recursive: true });
      fs.renameSync(target, path.join(trash, Date.now() + "-" + path.basename(target)));
      const old = fs.readdirSync(trash).sort().reverse().slice(100);
      for (const f of old) { try { fs.rmSync(path.join(trash, f), { recursive: true, force: true }); } catch {} }
      log({ kind: "file", action: "delete", path: path.relative(DATA, target) });
      return send(res, 200, { ok: true });
    }

    // ---- logs ----
    if (p === "/api/log" && req.method === "POST") {
      const body = await readBody(req, 8 * 1024);           // (a log line is a line, not a file)
      log(body);
      return send(res, 200, { ok: true });
    }
    if (p === "/api/logs") {
      return send(res, 200, { entries: tailLog(Math.min(Number(url.searchParams.get("n")) || 100, 1000)) });
    }

    // ---- static page ----
    if (req.method === "GET" || req.method === "HEAD") {      // (HEAD: her vision checks which models are on the phone this way)
      const file = path.resolve(PUBLIC, p === "/" ? (uiNow() === "core" ? "core/index.html" : "index.html") : p === "/classic" ? "index.html" : "." + p);
      if (!file.startsWith(PUBLIC)) return send(res, 404, { error: "Not found" });
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        return send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || "application/octet-stream");
      }
    }
    return send(res, 404, { error: "Not found" });
  } catch (e) {
    const msg = e.name === "AbortError" ? "Timed out" : String(e.message || e);
    log({ kind: "error", where: p, detail: msg });
    return send(res, e instanceof SyntaxError ? 400 : 500, { error: msg });
  }
});

const PORT = Number(process.env.PORT) || config().port;
phone.init({ dataDir: DATA, apiKeys, geminiKeys, geminiModels, timedFetch, log, writeAtomic, config: () => ({ ...config(), port: PORT }), GEMINI_BASE, geminiAuth, askGemini,
  CLAUDE_URL: process.env.ROBOT_CLAUDE_URL || "https://api.anthropic.com/v1/messages" });
// Listens on all interfaces so the optional remote page works; everything except /remote is refused
// for other devices (see the isLocal check at the top of the handler).
darkly.init({ log, hw: () => hwCache.data, dataDir: DATA, writeAtomic, on: () => savedSettings().darkly === true });
claudeLink.init({ log, hw: () => hwCache.data, stopCar: () => car.stop(), version: (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version; } catch { return ""; } })() });
friend.init({ dataDir: DATA, log, config }); friend.start();
host.init({ dataDir: DATA, log, config, tuning, choose: chooseBrain, busy: () => inFlight > 0 || streaming > 0 || !!warmAbort,
  fresh: () => { speed = { read: 0, write: 0, basis: 0, model: "" }; benchedFor = ""; localStateCache = { at: 0, value: "" }; cacheSys = ""; try { fs.rmSync(path.join(DATA, ".brain-speed.json"), { force: true }); } catch {} } });
ears.init({ dataDir: DATA, log, whisperModel, script: BRAIN_SH, changed: () => { whisperUpCache = { at: 0, ok: null }; } });
// On a phone that is hers (robot-dedicate has been run), power saving has no business being on: it caps the processor
// her brain runs on. She looks every ten minutes and switches it back off if it has come on unasked (phone.js).
const powerLook = () => { if (fs.existsSync(path.join(DATA, ".disabled-packages")) && !tuning()) phone.powerWatch().catch(() => {}); };
setTimeout(powerLook, 90 * 1000).unref?.(); setInterval(powerLook, 10 * 60 * 1000).unref?.();
// Her Piper voice is a child of this server: when the server goes (a stop, a restart, ctrl-c), it goes too, so a
// restart doesn't leave the old one holding its port (and a stale voice) behind.
const killPiper = () => { try { if (piperProc && piperProc.exitCode == null) piperProc.kill(); } catch {} };
// Loaded only when someone's voice needs it (her page asks), and let go after 15 minutes of nobody speaking with it:
// it holds about 200 MB, and on this phone that's memory her brain may need (Android has been ending Termux for it).
let piperIdleTimer = null;
let piperUsedAt = 0;
function piperIdle() { piperUsedAt = Date.now(); clearTimeout(piperIdleTimer); piperIdleTimer = setTimeout(() => { if (piperProc && piperProc.exitCode == null) { killPiper(); piperOk = 0; log({ kind: "auto", where: "piper voice", detail: "unloaded after 15 quiet minutes (to give the memory back)" }); } }, 15 * 60000); piperIdleTimer.unref?.(); }
// Her phone controls (adb) come back by themselves (v2.17): after a restart they were only looked for again when
// something needed them, so the chip on her face stayed off and Claude's link found them gone. Now she looks every
// few minutes while they're down (phone.controls tries at most every 5 minutes), and says when they're back.
// Inside her app, adb is Termux's (inapp.js): the moment Termux's helper is back (her app 2.5 starts it again by
// itself), she tries at once rather than waiting out the five minutes.
let controlsWere = null, termuxWas = null;
async function keepControls() {
  try {
    const t = IN_APP ? await helperUp() : true, back = t && termuxWas === false;
    termuxWas = t;
    const c = await phone.controls(back && controlsWere === false);
    if (c.up && controlsWere === false) log({ kind: "auto", where: "phone", detail: "phone controls back by themselves (" + c.how + ")" });
    controlsWere = c.up;
  } catch {}
}
setTimeout(keepControls, 20 * 1000).unref?.(); setInterval(keepControls, 60 * 1000).unref?.();   // (a cheap look: phone.controls itself tries again at most every 5 minutes)
// Running short of memory. Android has been ending Termux (her server) for it, a few times a day, with her brain
// holding about 2 GB inside her app. Every 30 seconds the phone's free memory is read; when it runs low she lets her
// natural voice go early (it loads again the next time she speaks with it), and her log gets what was holding the
// memory, read through her phone controls, so the check-up can show it. At most once every 20 minutes.
const MEM_LOW_MB = 600;
let memLowAt = 0;
const memAvailableMb = () => { try { const m = fs.readFileSync("/proc/meminfo", "utf8").match(/^MemAvailable:\s+(\d+)/m); return m ? Math.round(+m[1] / 1024) : null; } catch { return null; } };
// While the toy car's picture is coming in (her page decoding it, her server passing it on) memory goes much faster:
// Android ended Termux twice in six minutes of driving on Oct 15 (21:00 and 21:06 Pacific) with no warning from the
// 30-second look. So while she drives it is looked at every 10 seconds, and her voice goes at 900 MB, not 600.
const driving = () => { try { return car.status().video === "live"; } catch { return false; } };
// And while she drives, her offline brain rests (brainhost.js): after 20 seconds of the car's picture, until 10 seconds
// after it stops. A question for it wakes it (waitForBrain). The car's own words don't need it.
let memTick = 0, driveSince = 0, parkedSince = 0;
const restTick = () => {
  const d = driving(), t = Date.now();
  if (d) { parkedSince = 0; driveSince ||= t; } else { driveSince = 0; parkedSince ||= t; }
  const want = d ? t - driveSince >= 20000 : !(t - parkedSince >= 10000) && host.resting();
  if (host.setRest(want)) log({ kind: "brain", detail: want ? "resting while the car is driven (gives Android about 1.2 GB back)" : "back from its rest: the car stopped" });
};
const memTimer = setInterval(async () => {
  restTick();
  if (!driving() && ++memTick % 3) return;
  const mb = memAvailableMb(); if (mb == null || mb >= (driving() ? 900 : MEM_LOW_MB) || Date.now() - memLowAt < 20 * 60000) return;
  memLowAt = Date.now();
  let freed = "";
  if (piperProc && piperProc.exitCode == null && Date.now() - piperUsedAt > 60000) { killPiper(); piperOk = 0; freed = "; let her natural voice go early (about 200 MB)"; }
  const holders = await phone.memoryHolders().catch(() => null);
  log({ kind: "memory", detail: `only ${mb} MB free${driving() ? " while driving the car" : ""}${freed}${holders?.length ? `; holding the most: ${holders.map(x => `${x[0]} ${x[1]} MB`).join(", ")}` : ""}` });
}, 10000);
memTimer.unref?.();
process.on("exit", killPiper);
// A mistake in one request mustn't end her whole server (and every other answer with it): it's written to her log,
// where robot-send can show it, and she carries on.
process.on("unhandledRejection", e => { try { log({ kind: "error", where: "server", detail: "unhandled: " + String(e?.stack || e).slice(0, 400) }); } catch {} });
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => { killPiper(); process.exit(0); });
// Inside her app, Termux's server can still be letting go of the port for a moment after handing her over.
server.on("error", e => { if (IN_APP && e.code === "EADDRINUSE") { console.log("port " + PORT + " still taken; trying again"); setTimeout(() => server.listen(PORT, "0.0.0.0"), 2000); } else throw e; });
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Darkly robot brain on http://127.0.0.1:${PORT}  (files: ${DATA}${IN_APP ? "; inside her app" : ""})`);
  log({ kind: "boot", port: PORT, ...(IN_APP ? { where: "app" } : {}) });
});
