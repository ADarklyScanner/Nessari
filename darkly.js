// The link to Darkly Agent.
//
// Darkly Agent (the Railway app) was built with a place for a phone: the phone declares a list of named things it
// can do, the agent asks for one of them by name, the phone does it and reports back. The agent never connects to
// the phone; the phone collects its requests. This file is the phone's side of that, for the robot.
//
// What that gives him:
//   - from Darkly's chat: "tell the robot to remind me at six", "what's on the robot's shopping list", "have her say
//     dinner's ready", "is anyone in the room"
//   - from her: "ask Darkly how the trades did today"
//
// What it is not, on purpose:
//   - not remote control of the phone. Darkly can only ask for the actions listed below. It cannot open apps or tap
//     the screen, and the list has nothing that drives the phone.
//   - not a second copy of Darkly Agent. One copy runs the auto-trader; a second one on this phone would trade twice.
//
// Anything that changes something is asked of him first, on this phone, out loud and on screen, unless he has
// ticked "always allow" for that one action here. A request the agent made right after reading something from the
// web is always asked, whatever is ticked. That check lives here, on the phone, where the agent can't skip it.
//
// The address and passcode live in ~/.robot-darkly on this phone (address on the first line, passcode on the
// second). They are never in the code, never sent to her page, and only ever sent to that address.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { makeBooks, nyNow, money, andList, tradeLine, filledOn, dayLine } from "./books.js";
import * as busy from "./busy.js";
export { nyNow, tradeLine, dayLine };

const FILE = process.env.ROBOT_DARKLY_FILE || path.join(os.homedir(), ".robot-darkly");
export const DEVICE_ID = "nessari";
const EVERY = (Number(process.env.ROBOT_DARKLY_POLL) || 30) * 1000;      // how often she collects what Darkly asked for

// What she can be asked to do. "read" only reads; "write" changes something and needs his okay.
// (Params are name -> a description for the agent. Only these are accepted.)
export const ACTIONS = [
  { id: "robot.status", effect: "read", description: "How the robot is right now: whether her app is open, battery, which brain she is on, whether she is watching the room, how many timers and reminders are set." },
  { id: "robot.who_is_here", effect: "read", description: "Who the robot can see right now: how many faces, and the names of any she has been introduced to." },
  { id: "robot.reminders", effect: "read", description: "The timers, reminders and alarms set on the robot, with their times." },
  { id: "robot.list_read", effect: "read", description: "Read one of the lists kept on the robot (shopping, parts, to do...). Leave the name empty to get the names of all lists.", params: { list: "The list's name, e.g. shopping. Empty for all list names." } },
  { id: "robot.notes_search", effect: "read", description: "Search the notes and voice memos kept on the robot for a few words.", params: { query: "What to look for." } },
  { id: "robot.watch_report", effect: "read", description: "What the robot saw and heard the last time she was left watching the room: movement, people, sounds, things said." },
  { id: "robot.notifications", effect: "read", alwaysConfirm: true, description: "The notifications showing on the robot's phone (which app, title, text). He is asked each time, because this sends their contents to the agent." },
  { id: "robot.location", effect: "read", alwaysConfirm: true, description: "Where the robot's phone is (latitude and longitude). He is asked each time." },
  { id: "robot.say", effect: "write", description: "Have the robot say something out loud in the room, in her voice.", params: { text: "What she should say. One to three sentences." } },
  { id: "robot.ask", effect: "write", description: "Have the robot ask him a question out loud and report back what he answers (she listens for up to half a minute).", params: { question: "The question to ask him." } },
  { id: "robot.remind", effect: "write", description: "Set a reminder on the robot. She says it out loud at that time and repeats until he answers.", params: { text: "What to remind him of.", when: "When, in plain words: 'at 6 pm', 'in 20 minutes', 'tomorrow at 9', 'every weekday at 7'." } },
  { id: "robot.timer", effect: "write", description: "Start a timer on the robot.", params: { minutes: "How many minutes.", label: "Optional name, e.g. pizza." } },
  { id: "robot.list_add", effect: "write", description: "Add things to one of the lists kept on the robot.", params: { list: "The list's name, e.g. shopping.", items: "What to add, separated by commas." } },
  { id: "robot.note", effect: "write", description: "Write a note into the robot's notes, which he can search later by voice.", params: { text: "The note." } },
  { id: "robot.flashlight", effect: "write", description: "Turn the robot phone's flashlight on or off.", params: { on: "true or false." } },
  { id: "robot.volume", effect: "write", description: "Set how loud the robot is.", params: { percent: "0 to 100." } },
  { id: "robot.music", effect: "write", description: "Play music from the robot phone's Music folder, or stop it.", params: { play: "What to play: a song, album or artist name, 'anything' for a shuffle, or 'stop'." } },
  { id: "robot.watch", effect: "write", description: "Start or stop the robot watching the room (she goes dark and quiet and writes down what happens, with pictures of movement).", params: { on: "true to start, false to stop." } }
];

// ---- the address and passcode ----
export function conf() {
  try {
    const lines = fs.readFileSync(FILE, "utf8").split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith("#"));
    const url = (lines[0] || "").replace(/\/+$/, ""), passcode = lines[1] || "";
    return /^https?:\/\/[^\s/]+/.test(url) && passcode ? { url, passcode } : null;
  } catch { return null; }
}
export function saveConf(url, passcode) {
  url = String(url || "").trim().replace(/\/+$/, ""); passcode = String(passcode || "").trim();
  if (!/^https:\/\/[^\s]+$/.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/\S*)?$/.test(url)) throw new Error("The address should start with https:// (the one you open Darkly Agent at).");
  if (passcode.length < 4 || /\s/.test(passcode)) throw new Error("That passcode doesn't look right.");
  fs.writeFileSync(FILE, `# Darkly Agent: address, then passcode. Stays on this phone.\n${url}\n${passcode}\n`, { mode: 0o600 });
  try { fs.chmodSync(FILE, 0o600); } catch {}
}
export function forget() { try { fs.rmSync(FILE, { force: true }); } catch {} st.registered = false; st.ok = false; }

const st = { ok: false, registered: false, lastOk: 0, lastError: "", news: [], toPage: [], waiters: [], pageAt: 0, inFlight: new Map(), fails: 0, readings: [], asked: 0, done: 0 };
let deps = { log: () => {}, hw: () => null, pageState: () => ({}) }, timer = null;

async function call(pathname, { method = "GET", body, ms = 15000, headers = {} } = {}) {
  const c = conf(); if (!c) throw new Error("Darkly Agent isn't connected on this phone.");
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(c.url + pathname, { method, signal: ctl.signal, headers: { "x-agent-passcode": c.passcode, ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) throw new Error("Darkly Agent refused the passcode.");
    if (r.status === 404 && pathname.startsWith("/device/")) throw new Error("That Darkly Agent doesn't have the phone link yet. It needs deploying from its current code (the main branch).");
    if (!r.ok) throw new Error(j.error || "Darkly Agent answered " + r.status);
    return j;
  } catch (e) { throw new Error(e.name === "AbortError" ? "Darkly Agent took too long to answer." : /fetch failed|ENOTFOUND|ECONN|EAI_AGAIN/i.test(String(e.message) + String(e.cause?.code || "")) ? "Couldn't reach Darkly Agent (no internet, or the address is wrong)." : e.message); }
  finally { clearTimeout(t); }
}

// A plain GET that hands back the response itself: for the history files, which are streamed to disk.
async function raw(pathname, { ms = 120000 } = {}) {
  const c = conf(); if (!c) throw new Error("Darkly Agent isn't connected on this phone.");
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms), stop = () => { clearTimeout(t); try { ctl.abort(); } catch {} };
  try {
    const res = await fetch(c.url + pathname, { signal: ctl.signal, headers: { "x-agent-passcode": c.passcode } });
    if (res.status === 401) throw new Error("Darkly Agent refused the passcode.");
    if (!res.ok) throw new Error("Darkly Agent answered " + res.status);
    return { res, stop };
  } catch (e) { stop(); throw new Error(e.name === "AbortError" ? "Darkly Agent took too long to answer." : /fetch failed|ENOTFOUND|ECONN|EAI_AGAIN/i.test(String(e.message) + String(e.cause?.code || "")) ? "Couldn't reach Darkly Agent (no internet, or the address is wrong)." : e.message); }
}

export async function register() {
  const r = await call("/device/register", { method: "POST", body: { deviceId: DEVICE_ID, name: "Nessari (the robot)", actions: ACTIONS.map(a => ({ params: {}, ...a })) } });
  st.registered = true; st.ok = true; st.lastOk = Date.now(); st.lastError = ""; st.registeredAt = Date.now();
  deps.log({ kind: "auto", where: "darkly", detail: `connected to Darkly Agent: ${r.actionCount} things it can ask her for` });
  return r;
}
const report = (commandId, out) => call("/device/result", { method: "POST", body: { commandId, ...out } }).catch(e => deps.log({ kind: "error", where: "darkly", detail: "couldn't report back: " + e.message }));
// Her page is there if it is waiting for a request right now, is in the middle of one, or asked a moment ago.
const pageOpen = () => st.waiters.length > 0 || st.inFlight.size > 0 || Date.now() - st.pageAt < 5000;

// What the server can answer by itself when her app isn't open.
function statusOnly() {
  const b = deps.hw()?.battery || {};
  return { appOpen: false, note: "Her app isn't open on the phone, so she can't speak, listen or see right now.", batteryPercent: b.percentage ?? null, charging: b.status ? /charging|full/i.test(b.status) : null };
}
function toPage(cmd) {
  const giveUp = why => { if (!st.inFlight.has(cmd.id)) return; clearTimeout(st.inFlight.get(cmd.id)); st.inFlight.delete(cmd.id); st.toPage = st.toPage.filter(c => c.id !== cmd.id); report(cmd.id, { ok: false, error: why }); };
  st.inFlight.set(cmd.id, setTimeout(() => giveUp("The robot didn't answer in time."), 150000));     // (asking him can take a minute, and listening for his answer half of one)
  setTimeout(() => { if (st.toPage.includes(cmd)) giveUp("Her app isn't open on the phone, so nothing was done."); }, 12000);   // her page never came for it
  st.toPage.push(cmd); flush();
}
function flush() {
  if (!st.toPage.length || !st.waiters.length) return;
  const cmds = st.toPage.splice(0), w = st.waiters.shift();
  w(cmds);
}
async function poll() {
  const c = conf();
  if (!c) { st.registered = false; st.ok = false; return 60000; }
  try {
    if (!st.registered || Date.now() - (st.registeredAt || 0) > 6 * 3600000) await register();
    const r = await call(`/device/commands?deviceId=${DEVICE_ID}&max=5`);
    if (r.ok === false) { st.registered = false; throw new Error(r.error || "the agent doesn't know this phone"); }
    st.ok = true; st.lastOk = Date.now(); st.lastError = ""; st.fails = 0;
    for (const cmd of r.commands || []) {
      st.asked++;
      deps.log({ kind: "auto", where: "darkly", detail: `Darkly asked for ${cmd.actionId}${cmd.reason ? " (" + String(cmd.reason).slice(0, 120) + ")" : ""}` });
      if (!ACTIONS.some(a => a.id === cmd.actionId)) { report(cmd.id, { ok: false, error: "The robot doesn't have that action." }); continue; }
      if (!pageOpen()) { report(cmd.id, cmd.actionId === "robot.status" ? { ok: true, result: statusOnly() } : { ok: false, error: "Her app isn't open on the phone, so nothing was done." }); continue; }
      toPage(cmd);
    }
    await pushReadings();
    return EVERY;
  } catch (e) {
    st.ok = false; if (e.message !== st.lastError) deps.log({ kind: "error", where: "darkly", detail: e.message }); st.lastError = e.message;
    return Math.min(300000, 30000 * 2 ** Math.min(4, ++st.fails));          // not hammered while it's unreachable
  }
}
// A little of what the phone senses, so the agent can answer "is the robot charged", "is it dark in there".
let pushedAt = 0;
async function pushReadings() {
  if (Date.now() - pushedAt < 5 * 60000) return;
  const out = st.readings.splice(0), hw = deps.hw(), at = new Date().toISOString();
  const b = hw?.battery;
  if (b && b.percentage != null) out.push({ sensor: "battery", value: b.percentage, unit: "%", at, meta: { charging: /charging|full/i.test(b.status || ""), from: "robot" } });
  const light = Object.entries(hw?.sensors || {}).find(([n]) => /light/i.test(n))?.[1]?.[0];
  if (light != null) out.push({ sensor: "light", value: light, unit: "lux", at, meta: { from: "robot" } });
  if (!out.length) return;
  pushedAt = Date.now();
  await call("/sensor-reading", { method: "POST", body: { readings: out.slice(-20) } }).catch(() => {});
}

// ---- what the auto-trader did, for her to say out loud ----
// Read-only. She asks the agent's own trading page for its numbers (the same request its Stocks tab makes: no AI
// call, nothing that costs money), every few minutes while the US market is open and once after the close. A newly
// filled order becomes one sentence; after the close, one line on the day. Nothing here can place, change or cancel
// an order: it only ever sends a GET.
const NEWS_EVERY = (Number(process.env.ROBOT_DARKLY_TRADES) || 300) * 1000;
let news = null;
const newsFile = () => path.join(deps.dataDir || os.tmpdir(), "darkly-news.json");
function newsState() {
  if (!news) { try { news = JSON.parse(fs.readFileSync(newsFile(), "utf8")); } catch { news = {}; } news = { on: true, init: false, seen: [], closeDay: "", ...news }; }
  return news;
}
// (written whole-or-not-at-all, and only when something in it changed: most market checks find nothing new)
let lastNewsJson = null;
const saveNews = () => { try { const j = JSON.stringify(news); if (j === lastNewsJson) return; (deps.writeAtomic || fs.writeFileSync)(newsFile(), j); lastNewsJson = j; } catch {} };
// What's new since last time: -> the sentences to say (and the state is brought up to date).
export function newsFrom(s, d, ny, closeDue = false) {
  const out = [], filled = (d.orders || []).filter(o => o.status === "filled" && o.id);
  if (!s.init) { s.init = true; s.seen = filled.map(o => o.id); }           // the first look: what's already there isn't news
  const fresh = filled.filter(o => !s.seen.includes(o.id)).reverse();        // (the agent lists newest first)
  if (fresh.length) {
    s.seen = [...s.seen, ...fresh.map(o => o.id)].slice(-300);
    out.push(fresh.length <= 3 ? `Darkly ${andList(fresh.map(tradeLine))}.` : `Darkly made ${fresh.length} trades: ${fresh.slice(0, 2).map(tradeLine).join(", ")}, and ${fresh.length - 2} more.`);
  }
  if (closeDue && s.closeDay !== ny.day) {
    s.closeDay = ny.day;
    if (filledOn(d, ny.day).length || Math.abs(Number(d.account?.dayPnl) || 0) >= 0.005) out.push(dayLine(d, ny.day));   // (a holiday, or nothing held and nothing done: nothing to say)
  }
  return out;
}
function tell(text, kind) {
  st.news.push({ id: "n" + Date.now() + Math.random().toString(36).slice(2, 6), text, kind, at: Date.now() }); st.news = st.news.slice(-10);
  deps.log({ kind: "auto", where: "darkly", detail: "trader news for her to say: " + text.slice(0, 160) });
  if (st.waiters.length) st.waiters.shift()([]);            // her page is waiting: it gets this now
}
async function newsTick(force = false) {
  const s = newsState(); if (!s.on || !conf()) return 0;
  const ny = nyNow(), open = ny.weekday && ny.mins >= 570 && ny.mins <= 965, closeDue = ny.weekday && ny.mins >= 968 && ny.mins < 1140 && s.closeDay !== ny.day;   // 9:30 to 4:05; the day's line between 4:08 and 7
  if (!force && !open && !closeDue) return 0;
  const d = await call("/trading-data", { ms: 25000 });
  books?.filed("trading", d);
  const lines = newsFrom(s, d, ny, closeDue || force === "close");
  saveNews();
  lines.forEach((l, i) => tell(l, i === lines.length - 1 && /Darkly's day/.test(l) ? "day" : "trade"));
  return lines.length;
}
const freshNews = () => { const now = Date.now(); const out = st.news.filter(n => now - n.at < (n.kind === "day" ? 6 : 2) * 3600000); st.news = []; return out; };   // (an hours-old trade isn't said late)

// v2.0: only while he has the link switched on (Settings > Darkly Agent > Stay linked). Off by default.
const linkOn = () => !deps.on || deps.on();
const loop = async () => { let wait = 60000; try { if (linkOn()) wait = await poll(); } catch {} timer = setTimeout(loop, wait); };
const kick = (ms = 100) => { clearTimeout(timer); timer = setTimeout(loop, ms); };
// Her books (books.js): the agent's numbers, copied to this phone every so often and answered from there.
let books = null;
const BOOKS_TICK = (Number(process.env.ROBOT_BOOKS_TICK) || 300) * 1000;
const booksOn = () => newsState().books !== false;
const booksTick = () => { if (books && conf() && booksOn() && linkOn()) books.sync().catch(e => deps.log({ kind: "error", where: "books", detail: e.message })); };
export function init(d) {
  deps = { ...deps, ...d }; kick(4000);
  if (deps.dataDir) books = makeBooks({ dir: path.join(deps.dataDir, "books"), call, raw, log: deps.log, writeAtomic: deps.writeAtomic });
  setInterval(() => linkOn() && newsTick().catch(e => { if (e.message !== st.newsError) deps.log({ kind: "error", where: "darkly", detail: "trader news: " + e.message }); st.newsError = e.message; }), NEWS_EVERY).unref?.();
  setTimeout(booksTick, 20000).unref?.(); setInterval(booksTick, BOOKS_TICK).unref?.();
}

export function status() {
  const c = conf();
  return { configured: !!c, host: c ? new URL(c.url).host : "", connected: !!c && st.ok, trades: newsState().on, books: booksOn(), booksAt: books?.index().syncedAt || 0, lastOk: st.lastOk, lastError: st.lastError, asked: st.asked, done: st.done, actions: ACTIONS.map(a => ({ id: a.id, effect: a.effect, description: a.description, alwaysConfirm: !!a.alwaysConfirm })) };
}

// The routes her page uses (all of them only from this phone: the server refuses outside callers before this).
export async function handle(p, req, res, { send, readBody, url }) {
  if (p === "/api/darkly/status") return send(res, 200, status());
  if (p === "/api/darkly/connect" && req.method === "POST") {
    const b = await readBody(req, 4096);
    let before = null; try { before = fs.readFileSync(FILE, "utf8"); } catch {}
    try { saveConf(b.url, b.passcode); st.registered = false; await register(); kick(); return send(res, 200, status()); }
    catch (e) {                                            // it didn't work: what was there before stays, a wrong passcode is not kept
      try { if (before === null) fs.rmSync(FILE, { force: true }); else fs.writeFileSync(FILE, before, { mode: 0o600 }); } catch {}
      st.registered = false; kick();
      return send(res, 400, { error: e.message });
    }
  }
  if (p === "/api/darkly/connect" && req.method === "DELETE") { forget(); return send(res, 200, status()); }
  if (p === "/api/darkly/next") {                          // held open until Darkly asks for something (or 25 s pass)
    st.pageAt = Date.now();
    if (st.toPage.length || st.news.length) return send(res, 200, { commands: st.toPage.splice(0), news: freshNews() });
    const cmds = await new Promise(resolve => {
      const w = c => { clearTimeout(t); resolve(c); }, t = setTimeout(() => { st.waiters = st.waiters.filter(x => x !== w); resolve([]); }, 25000);
      st.waiters.push(w); res.on("close", () => { clearTimeout(t); st.waiters = st.waiters.filter(x => x !== w); resolve(null); });
    });
    st.pageAt = Date.now();
    if (cmds === null) return;                             // her page went away
    return send(res, 200, { commands: cmds, news: freshNews() });
  }
  // the trader's numbers, in a sentence, when he asks ("how did Darkly do today"); and the switch for her saying trades
  if (p === "/api/darkly/trading" && req.method === "GET") {
    try {
      if (url.searchParams.get("check")) return send(res, 200, { queued: await newsTick(url.searchParams.get("check") === "close" ? "close" : true) });
      // (fresh from the agent when it can be reached; otherwise her own copy, and `at` says how old that is)
      const r = books ? await books.say("trader") : { empty: true, error: "" }, d = books?.read("trading");
      if (r.empty || !d) return send(res, 400, { error: r.error || "Darkly Agent isn't connected on this phone." });
      const pos = d.positions || [];
      return send(res, 200, { day: r.text, at: r.at, stale: r.error || "", mode: d.mode, equity: d.account?.equity ?? null, positions: pos.length,
        morning: `Darkly is holding ${pos.length ? andList(pos.slice(0, 5).map(x => x.symbol)) + (pos.length > 5 ? " and " + (pos.length - 5) + " more" : "") : "nothing"}, with the account at ${money(d.account?.equity)}.` });
    } catch (e) { return send(res, 400, { error: e.message }); }
  }
  // her books: one answer from them ("what=overview"), how they stand, bringing them up to date now, and the switch
  if (p === "/api/darkly/books" && req.method === "GET") {
    if (!books) return send(res, 400, { error: "She has nowhere to keep them." });
    const what = url.searchParams.get("what");
    if (!what) return send(res, 200, { on: booksOn(), configured: !!conf(), ...books.status() });
    try { return send(res, 200, { configured: !!conf(), ...(await books.say(what, { fresh: !!conf() && booksOn() && url.searchParams.get("fresh") !== "0" })) }); }
    catch (e) { return send(res, 400, { error: e.message }); }
  }
  if (p === "/api/darkly/books" && req.method === "POST") {
    const b = await readBody(req, 1024); let done = null;
    if (typeof b.on === "boolean") { newsState().books = b.on; saveNews(); }
    if (b.sync && books && conf()) done = await books.sync({ force: true }).catch(e => ({ got: [], failed: [], error: e.message }));
    return send(res, 200, { on: booksOn(), configured: !!conf(), done, ...(books ? books.status() : {}) });
  }
  if (p === "/api/darkly/trades" && req.method === "POST") { const b = await readBody(req, 1024); newsState().on = !!b.on; saveNews(); return send(res, 200, status()); }
  if (p === "/api/darkly/result" && req.method === "POST") {
    const b = await readBody(req, 64 * 1024);
    const t = st.inFlight.get(b.commandId); if (!t) return send(res, 410, { error: "too late" });
    clearTimeout(t); st.inFlight.delete(b.commandId); st.done++;
    const out = b.declined ? { declined: true } : b.ok ? { ok: true, result: b.result ?? null } : { ok: false, error: String(b.error || "It didn't work.").slice(0, 900) };
    deps.log({ kind: "auto", where: "darkly", detail: `${b.actionId || "request"}: ${b.declined ? "he said no" : b.ok ? "done" : "failed: " + out.error}` });
    await report(b.commandId, out);
    return send(res, 200, { ok: true });
  }
  if (p === "/api/darkly/ask" && req.method === "POST") {  // "ask Darkly ...": his words go to the agent's own chat
    const b = await readBody(req, 16 * 1024), message = String(b.message || "").trim().slice(0, 2000);
    if (!message) return send(res, 400, { error: "Ask it what?" });
    try { const r = await busy.during("Asking Darkly", "darkly", () => call("/chat", { method: "POST", body: { message }, ms: 150000, headers: { "x-session-id": "chat" } })); return send(res, 200, { reply: String(r.reply || ""), provider: r.provider || "" }); }
    catch (e) { return send(res, 502, { error: e.message }); }
  }
  if (p === "/api/darkly/readings" && req.method === "POST") {
    const b = await readBody(req, 16 * 1024);
    for (const r of (Array.isArray(b.readings) ? b.readings : []).slice(0, 10)) if (r && r.sensor && r.value != null) st.readings.push({ sensor: String(r.sensor), value: r.value, unit: r.unit || null, at: new Date().toISOString(), meta: { from: "robot" } });
    st.readings = st.readings.slice(-20);
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: "unknown" });
}
