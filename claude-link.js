// The link to Claude: Claude drives this phone, and talks to her, through a small relay of his own on Hatchable.
//
// Like the Darkly link, the phone collects its requests: it asks the relay "anything for me?" (every 20 s, every
// second while Claude is using it) and answers each request there. Nothing ever connects to the phone, so no port
// is opened, and it works on any network. The relay (the "Nessari Link" project) gives Claude these tools and
// queues what Claude asks for; this file is the phone's side.
//
// What Claude can do:
//   - the phone itself, one step at a time, the way she does it: look at the screen (phone.js look), tap, long-press,
//     type, swipe, a key, open an app; or hand her a whole phone job (phone.js runTask); or stop
//   - her: talk to her and get her answer back, have her say something, or one of her remote-page actions
//     (a trick, a sound, a mood...): those go to her page (public/claudelink.js), so they need her app open
//
// What stays his, on this phone, where Claude can't skip it:
//   - a tap on anything that looks like it pays, sends, posts, deletes, uninstalls or signs out; Enter in a
//     messaging, mail or social app; and a whole job that names one of those: he is asked first, in a dialog over
//     whatever is on the screen (Termux:API), and no answer in a minute is a no
//   - STOP: her red button, "stop", or the phone task's STOP pauses the link for two minutes
//   - one request at a time, in order, and anything older than 90 s is dropped by the relay, so nothing runs late
//   - every request goes in her log ("Claude asked for ...")
//
// The address and passcode live in ~/.robot-claude on this phone (address on the first line, passcode on the
// second). No file, no link: it does nothing until he writes one.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import * as phone from "./phone.js";
import https from "node:https";
import http from "node:http";
import tls from "node:tls";
import { execFile, IN_APP, HELPER } from "./inapp.js";
import * as busy from "./busy.js";

const FILE = () => process.env.ROBOT_CLAUDE_FILE || path.join(os.homedir(), ".robot-claude");
const IDLE = 20000, MAX_BACKOFF = 300000, PAGE_WAIT = 12000, PAUSE = 120000;

// ---- the address and passcode ----
export function conf() {
  try {
    const lines = fs.readFileSync(FILE(), "utf8").split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith("#"));
    const url = (lines[0] || "").replace(/\/+$/, ""), passcode = lines[1] || "";
    return /^(?:https:\/\/[^\s/]+|http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$))/.test(url) && passcode.length >= 12 && !/\s/.test(passcode) ? { url, passcode } : null;
  } catch { return null; }
}

const st = { ok: false, lastOk: 0, lastError: "", fails: 0, asked: 0, done: 0, pausedUntil: 0, current: null, bg: null,
  toPage: [], waiters: [], pageAt: 0, inFlight: new Map(), log: [] };
let deps = { log: () => {}, hw: () => null, version: "" }, timer = null, started = false;

export function init(d) { deps = { ...deps, ...d }; if (!started) { started = true; schedule(4000); } }
function schedule(ms) { clearTimeout(timer); timer = setTimeout(loop, ms); timer.unref?.(); }
async function loop() { let wait = IDLE; try { wait = await tick(); } catch {} schedule(wait); }
export function kick() { schedule(0); }
/** His STOP: nothing new is taken for two minutes (what's already running is stopped by phone.stop and the page). */
export function pause(ms = PAUSE) { st.pausedUntil = Date.now() + ms; }

// One request to the relay. Her server may be running inside her app, where Termux's node can't read Termux's own
// list of who to trust online, so the relay's certificate is checked against node's own list (tls.rootCertificates).
// If her app still can't get through, Termux's helper sends it for her (it reads ~/.robot-claude in Termux itself).
function post(url, headers, data, ms) {
  return new Promise((resolve, reject) => {
    const u = new URL(url), secure = u.protocol === "https:";
    const req = (secure ? https : http).request(u, { method: "POST", timeout: ms, ...(secure ? { ca: tls.rootCertificates } : {}),
      headers: { ...headers, "content-length": Buffer.byteLength(data) } }, res => {
      let text = ""; res.setEncoding("utf8"); res.on("data", c => { text += c; }); res.on("end", () => resolve({ status: res.statusCode, text })); res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("the relay took too long to answer"), { code: "ETIMEDOUT" })));
    req.on("error", reject); req.end(data);
  });
}
const errWords = e => [e.code || e.cause?.code, e.cause?.message || e.message].filter(Boolean).join(": ").slice(0, 240);
async function viaTermux(pathname, body, ms) {
  const r = await fetch(HELPER + "/claude-link", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ path: pathname, body: body || {} }), signal: AbortSignal.timeout(ms + 5000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status === 404 ? "Termux's helper is older than the link (run robot-stop; robot)" : j.error || `Termux's helper answered ${r.status}`);
  return j;
}
async function call(pathname, body, ms = 15000) {
  const c = conf(); if (!c) throw new Error("The Claude link isn't set up on this phone (~/.robot-claude).");
  let r, direct = "";
  if (!(IN_APP && st.via === "termux" && Date.now() - st.viaAt < 10 * 60000)) {         // (her app tries again itself every ten minutes)
    try { r = await post(c.url + pathname, { "x-link-passcode": c.passcode, "content-type": "application/json" }, JSON.stringify(body || {}), ms); st.via = "direct"; }
    catch (e) { direct = errWords(e); }
  } else direct = st.directError;
  if (!r && IN_APP) {
    try { r = await viaTermux(pathname, body, ms); if (st.via !== "termux") st.viaAt = Date.now(); st.via = "termux"; st.directError = direct; }
    catch (e) { throw new Error(`Couldn't reach the relay from her app (${direct}) or through Termux (${errWords(e)}).`); }
  }
  if (!r) throw new Error(`Couldn't reach the relay (${direct}).`);
  let j = {}; try { j = JSON.parse(r.text); } catch {}
  if (r.status === 401) throw new Error("The relay refused the passcode.");
  if ((r.status < 200 || r.status >= 300) && r.status !== 410)
    throw new Error(j.error || (/<html/i.test(r.text) ? "The relay answered with a web page: is the Nessari Link project public?" : `The relay answered ${r.status}`));
  return j;
}

// A little about the phone, sent with each check-in, so Claude's link_status can say how she is without asking.
const pageOpen = () => st.waiters.length > 0 || Date.now() - st.pageAt < 5000;
function info() {
  const b = deps.hw?.()?.battery || {};
  return { battery: b.percentage ?? null, charging: b.status ? /charging|full/i.test(b.status) : null, herAppOpen: pageOpen(),
    frontApp: phone.lastApp() || null, paused: Date.now() < st.pausedUntil, version: deps.version || null,
    app: busy.appVersion(), task: phone.progress() };   // (version: her code; app: her Android app, as it says itself)
}

async function tick() {
  if (!conf()) { st.ok = false; return 60000; }
  try {
    const r = await call("/api/device/next", { info: info() });
    st.ok = true; st.lastOk = Date.now(); st.lastError = ""; st.fails = 0;
    if (r.command && BACKGROUND.has(r.command.tool) && !st.bg) {           // a whole job: it runs while the link keeps checking in,
      st.bg = r.command.args?.goal || r.command.tool;                     // so link_result can say how far it's got and phone_stop gets through
      doCommand(r.command).finally(() => { st.bg = null; });
      return 0;
    }
    if (r.command) { await doCommand(r.command); return 0; }                  // straight back for the next one
    return Math.max(800, Math.min(30000, Number(r.pollMs) || IDLE));
  } catch (e) {
    st.ok = false; if (e.message !== st.lastError) deps.log({ kind: "error", where: "claude link", detail: e.message }); st.lastError = e.message;
    return Math.min(MAX_BACKOFF, 15000 * 2 ** Math.min(4, ++st.fails));     // not hammered while it's unreachable
  }
}

// What Claude is doing, in a few words, for her app's pop-up (busy.js).
const shortText = (v, n = 40) => { const t = String(v ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
export function doing(tool, a = {}) {
  switch (tool) {
    case "phone_look": return "Claude is looking at the screen";
    case "phone_tap": return a.long ? "Claude is pressing and holding" : "Claude is tapping";
    case "phone_type": return `Claude is typing "${shortText(a.text, 30)}"`;
    case "phone_swipe": return "Claude is scrolling";
    case "phone_key": return `Claude is pressing ${shortText(a.key, 12) || "a key"}`;
    case "phone_open_app": return `Claude is opening ${shortText(a.app, 30) || "an app"}`;
    case "phone_task": return `Claude asked her to: ${shortText(a.goal, 50)}`;
    case "nessari_chat": return "Claude is talking to her";
    case "nessari_say": return "Claude asked her to say something";
    case "phone_needs_you": return "Claude needs you";
    default: return "Claude is using the phone";
  }
}

async function doCommand(cmd) {
  st.asked++; st.current = cmd.tool;
  const what = `${cmd.tool}${cmd.args && Object.keys(cmd.args).length ? " " + JSON.stringify(cmd.args).slice(0, 140) : ""}`;
  deps.log({ kind: "auto", where: "claude link", detail: "Claude asked for " + what });
  let out;
  try {
    if (Date.now() < st.pausedUntil) throw new Error(`He pressed STOP on the phone, so nothing new is done for ${Math.ceil((st.pausedUntil - Date.now()) / 1000)} s more.`);
    out = { ok: true, result: await busy.during(doing(cmd.tool, cmd.args || {}), "claude", () => run(cmd.tool, cmd.args || {})) };
  } catch (e) { out = { ok: false, error: String(e.message || e).slice(0, 900) }; }
  st.current = null; st.done++;
  st.log.unshift({ at: Date.now(), what: cmd.tool, outcome: out.ok ? "done" : out.error }); st.log = st.log.slice(0, 20);
  try { await call("/api/device/result", { id: cmd.id, ...out }, 20000); }
  catch (e) { deps.log({ kind: "error", where: "claude link", detail: "couldn't report back: " + e.message }); }
}

const SAID = { up: "Still waiting: the pop-up is up on the phone.", done: "He ticked it: done.", dismissed: "He closed it without ticking done.",
  closed: "He closed it (her older app has no done box, so it may or may not be done).", cleared: "It was cleared from this side.",
  replaced: "A newer pop-up took its place before he answered.", expired: "Nobody answered it in six hours.", unknown: "No such pop-up on the phone." };

// ---- his yes, on the phone ----
// A dialog over whatever is on the screen (Termux:API), so it works while Claude has another app open. No answer in
// a minute, or no way to ask, is a no.
export const CHATTY = /(messag|mms|sms|\.gm$|mail|outlook|whatsapp|telegram|discord|slack|facebook|instagram|twitter|\.x\.|reddit|signal|teams|snapchat|tiktok|linkedin|threads|bluesky|mastodon)/i;
let askImpl = null;
export function _setAsk(f) { askImpl = f; }                                // (tests)
function ask(question) {
  if (askImpl) return askImpl(question);
  return new Promise(resolve => {
    execFile("termux-dialog", ["confirm", "-t", "Claude is asking", "-i", question], { timeout: 70000 }, (err, out) => {
      if (err) { deps.log({ kind: "error", where: "claude link", detail: "couldn't ask him on the phone: " + (err.message || err) }); return resolve(null); }
      let j = {}; try { j = JSON.parse(String(out)); } catch {}
      resolve(String(j.text || "").toLowerCase() === "yes");
    });
  });
}
async function askFirst(question) {
  const need = busy.needs("Claude is asking for your yes (on the screen)", "Claude", { tick: false });
  let ok; try { ok = await ask(question); } finally { busy.done(need); }
  deps.log({ kind: "auto", where: "claude link", detail: `asked him: ${question} → ${ok === null ? "couldn't ask" : ok ? "yes" : "no"}` });
  if (ok === null) throw new Error("This needs his yes on the phone, and the phone couldn't ask him (Termux and Termux:API have to be running). Nothing was done.");
  return ok;
}
const NO = "He said no on the phone (or didn't answer within a minute), so it wasn't done.";
const why = a => a.why ? ` (${String(a.why).slice(0, 120)})` : "";

// ---- what each request does ----
// A phone job (phone_task) runs in the background (v2.18). Meanwhile the steps that would get in its way are turned
// away; looking, the pop-up, stopping and talking to her still work.
export const BACKGROUND = new Set(["phone_task"]);
const IN_THE_WAY = new Set(["phone_tap", "phone_type", "phone_swipe", "phone_key", "phone_open_app", "phone_task"]);
export function _setBg(goal) { st.bg = goal; }                           // (tests)
export async function run(tool, a) {
  if (st.bg && IN_THE_WAY.has(tool))
    throw new Error(`She's in the middle of a phone job ("${shortText(st.bg, 80)}"). link_result on its id says how far she's got; phone_stop stops it.`);
  switch (tool) {
    case "phone_look": return await phone.look();
    case "phone_tap": {
      const step = { action: a.long ? "long_press" : "tap", index: a.index, x: a.x, y: a.y };
      const t = await phone.target(step);
      if (t.error) return t.error;
      let allowed = false;
      if (t.el && phone.risky(t.el.label)) {
        if (!(await askFirst(`Tap "${t.el.label}"${t.app ? " in " + t.app : ""}${why(a)}?`))) return NO;
        allowed = true;
      }
      return await phone.step(step, { allowed });
    }
    case "phone_type": {
      const app = a.enter ? await phone.frontApp() : "";
      if (a.enter && (!app || CHATTY.test(app))) {
        if (!(await askFirst(`Type "${String(a.text || "").slice(0, 120)}" and press Enter in ${app || "this app"}? Enter may send it.`))) return NO;
      }
      return await phone.step({ action: "type", index: a.index, text: a.text, enter: !!a.enter });
    }
    case "phone_swipe": return await phone.step({ action: "swipe", direction: a.direction });
    case "phone_key": {
      // (asked of Android now: a tap since the last look throws that look away, and Enter was let through unasked)
      const app = a.key === "enter" ? await phone.frontApp() : "";
      if (a.key === "enter" && (!app || CHATTY.test(app))) {
        if (!(await askFirst(`Press Enter in ${app || "this app"}? It may send something.`))) return NO;
      }
      return await phone.step({ action: "key", key: a.key });
    }
    case "phone_open_app": return await phone.step({ action: "open_app", app: a.app });
    case "phone_task": {
      const goal = String(a.goal || "").trim().slice(0, 500);
      if (!goal) throw new Error("What should she do on the phone?");
      // A goal that names paying, sending, deleting... would let her press those buttons, so he's asked first.
      if (phone.risky(goal) && !(await askFirst(`Claude wants Nessari to: ${goal}. Go ahead?`))) return NO;
      return await phone.runTask(goal, { maxSteps: Math.min(40, Number(a.maxSteps) || 25) });
    }
    case "phone_needs_you": {
      // Something only he can do (send a screenshot, type in Termux, give a key): a pop-up on the phone that stays
      // until he ticks it done, closes it, or Claude says it's done. Asking him for nothing, it only tells him.
      // check: how it went (wait: up to 18 s for him, within the link's 20 s).
      if (a.done) return busy.done(a.id) ? "Cleared the pop-up on the phone." : "There was no pop-up up on the phone to clear.";
      if (a.check) {
        const how = a.wait ? await busy.until(a.id, Math.min(18, Number(a.wait) || 0) * 1000) : busy.outcome(a.id);
        return { id: Number(a.id), state: how, said: SAID[how] || SAID.unknown };
      }
      const id = busy.needs(a.text, "Claude"), s = busy.now().seen;
      const shown = !s || Date.now() - s.at > 90000 ? "her app isn't showing pop-ups (it needs app 2.2 open or awake), so he may not see it"
        : s.how === "overlay" ? "it shows over whatever app he has open" : "it shows as a notification (pop-ups over other apps aren't allowed for her app yet)";
      return { id, shown, then: s?.tells ? "He ticks its box when he's done: check with phone_needs_you {id, check: true, wait: 15}." : "Her app is older than 2.4, so it has only a close button: closing it may not mean done." };
    }
    case "phone_stop": { const stopped = phone.stop(); try { deps.stopCar?.(); } catch {} return stopped ? "Stopped her phone task." : "Nothing was running on the phone."; }
    case "nessari_chat": case "nessari_say": case "nessari_do":
      return await toPage({ tool, args: a });
    default: throw new Error(`The phone doesn't know "${tool}".`);
  }
}

// ---- requests for her page (public/claudelink.js holds a request open here) ----
let seq = 0;
function toPage(cmd) {
  if (!pageOpen()) throw new Error("Her app isn't open on the phone, so she can't hear or answer right now. Open it (phone_open_app nessari) and try again.");
  return new Promise((resolve, reject) => {
    const id = String(++seq), item = { id, ...cmd };
    const done = (err, val) => { if (!st.inFlight.has(id)) return; clearTimeout(st.inFlight.get(id).t); st.inFlight.delete(id); st.toPage = st.toPage.filter(c => c !== item); err ? reject(new Error(err)) : resolve(val); };
    const t = setTimeout(() => done("She didn't answer in time."), cmd.tool === "nessari_chat" ? 55000 : 30000);
    st.inFlight.set(id, { t, done }); t.unref?.();
    setTimeout(() => { if (st.toPage.includes(item)) done("Her page never came for it, so nothing was done."); }, PAGE_WAIT).unref?.();
    st.toPage.push(item); flush();
  });
}
function flush() {
  if (!st.toPage.length || !st.waiters.length) return;
  const w = st.waiters.shift(); w(st.toPage.splice(0));
}

export function status() {
  const c = conf();
  return { configured: !!c, host: c ? new URL(c.url).host : "", connected: !!c && st.ok, lastOk: st.lastOk, lastError: st.lastError,
    via: st.via || "", asked: st.asked, done: st.done, current: st.current, paused: Date.now() < st.pausedUntil, log: st.log.slice(0, 8) };
}

// The routes her page uses (only from this phone: the server refuses outside callers before this).
export async function handle(p, req, res, { send, readBody }) {
  if (p === "/api/claude-link/status") return send(res, 200, status());
  if (p === "/api/claude-link/next") {                       // held open until Claude asks her for something (or 25 s pass)
    st.pageAt = Date.now();
    if (st.toPage.length) return send(res, 200, { commands: st.toPage.splice(0) });
    const cmds = await new Promise(resolve => {
      const w = c => { clearTimeout(t); resolve(c); }, t = setTimeout(() => { st.waiters = st.waiters.filter(x => x !== w); resolve([]); }, 25000);
      st.waiters.push(w); res.on("close", () => { clearTimeout(t); st.waiters = st.waiters.filter(x => x !== w); resolve(null); });
    });
    st.pageAt = Date.now();
    if (cmds === null) return;                                // (the page went away; anything queued waits for its next ask)
    return send(res, 200, { commands: cmds });
  }
  if (p === "/api/claude-link/result" && req.method === "POST") {
    const b = await readBody(req, 256 * 1024);
    const f = st.inFlight.get(String(b.id)); if (!f) return send(res, 410, { error: "too late" });
    f.done(b.ok === false ? String(b.error || "It didn't work.").slice(0, 900) : null, b.result ?? null);
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: "Not found" });
}
