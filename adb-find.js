// Getting hold of the phone's own controls (adb), and finding Wireless debugging's port without being told it.
//
// Android gives Wireless debugging a new port number every time its control service starts: after a restart, after
// Wi-Fi drops, and after some settings change. The usual way to learn the number is Android's own announcement on
// the network ("adb mdns services"), and on some phones that announcement never reaches Termux. Then the only thing
// that could find the port was a person reading it off the Settings screen and typing it in.
//
// So this looks for it. The port is always on this phone, in the range Android hands out by itself: try every port
// in that range on this phone only (127.0.0.1; a closed one answers at once, so the whole range takes a second or
// two), ask each open one whether it speaks adb, and connect to the first that lets us in.
//
// One place does the whole job, for phone.js (she reconnects by herself), robot.sh (at start), robot-dedicate and
// robot-doctor, in this order:
//   1. a connection that is already up and answers
//   2. her fixed local port (127.0.0.1:5555: stays up when Wi-Fi drops, until the phone restarts)
//   3. Wireless debugging: announced, or looked for; switched on first if Termux has been allowed to (robot-dedicate)
//   4. from there, switch the phone to the fixed port, so 2. works from then on
//
// From a shell:  node adb-find.js [--no-fixed] [--no-wifi] [--wait SECONDS] [-v]
//   prints the address it is connected to and exits 0
//   exit 2: Wireless debugging is on, but this Termux isn't paired with it
//   exit 1: nothing to connect to (Wireless debugging is off, or there's no Wi-Fi or hotspot)
import net from "node:net";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "./inapp.js";            // (inside her app, Termux runs adb for her: see inapp.js)
import { fileURLToPath, pathToFileURL } from "node:url";

const HOST = "127.0.0.1";
// Inside her app, adb is Termux's: her app asks Termux's helper to run it (inapp.js). With Termux closed it can't
// run at all, and that is told apart from "not paired" (v2.17: after a restart it said "pair me again" when Termux
// was simply closed, and Wireless debugging was already paired).
const NO_TERMUX = /Termux isn't running/i;
export const FIXED = "127.0.0.1:5555";
const FROM = 30000, TO = 60999;          // Android picks from 32768-60999; a little below is included to be safe
const HERE = path.dirname(fileURLToPath(import.meta.url));
// If switching to the fixed port ever fails on this phone, that's written here and not tried again by itself:
// each try restarts Android's control service, which drops the connection we had. robot-dedicate tries afresh.
const NO_FIXED = path.join(HERE, "data", ".no-fixed-port");
// Her server, the start script and robot-doctor can all want the controls at the same moment, and two of them
// switching ports at once would each drop the other's connection. One looks at a time; the rest wait for it.
const LOCK = path.join(HERE, "data", ".adb-find.lock");

const sleep = ms => new Promise(r => setTimeout(r, ms));
// The lines of "adb devices" that are devices: [address, state]. (It can print other lines first, such as its own start-up.)
const deviceRows = out => out.split("\n").map(l => l.trim().match(/^(\S+)\s+(device|offline|unauthorized|authorizing|connecting|recovery|sideload|bootloader|host|no permissions)\b/)).filter(Boolean).map(m => [m[1], m[2]]);
const run = (cmd, args, ms) => new Promise(res => {
  execFile(cmd, args, { timeout: ms, encoding: "utf8" }, (err, out, errOut) => res({ ok: !err, out: String(out || ""), err: String(errOut || err?.message || "") }));
});
// A connection counts when a command goes there and back, not when adb merely lists it.
async function answers(serial) { return (await run("adb", ["-s", serial, "shell", "echo", "ok"], 6000)).out.trim() === "ok"; }
let lastDial = "";                                         // what adb said the last time a connection was refused
async function dial(serial) {
  const c = await run("adb", ["connect", serial], 8000);
  if (/connected to/.test(c.out) && await answers(serial)) return true;
  lastDial = (c.out + " " + c.err).trim();
  await run("adb", ["disconnect", serial], 4000);          // (don't leave a dead entry behind for "adb devices")
  return false;
}

// adb's opening line ("CNXN"). What comes back says what's listening: "STLS" is Wireless debugging, "AUTH" or
// "CNXN" is a plain adb port, anything else (or silence) is some other program.
function hello() {
  const payload = Buffer.from("host::\0");
  const h = Buffer.alloc(24);
  h.writeUInt32LE(0x4e584e43, 0);                       // "CNXN"
  h.writeUInt32LE(0x01000001, 4);                       // protocol version
  h.writeUInt32LE(1024 * 1024, 8);                      // largest message we take
  h.writeUInt32LE(payload.length, 12);
  h.writeUInt32LE(payload.reduce((a, b) => a + b, 0), 16);
  h.writeUInt32LE((0x4e584e43 ^ 0xffffffff) >>> 0, 20);
  return Buffer.concat([h, payload]);
}
const HELLO = hello();

// One port: closed (null), or open and what it answered. Never throws.
function knock(port, ms = 700, host = HOST) {
  return new Promise(res => {
    let done = false, open = false;
    const s = net.connect({ host, port });
    const end = kind => { if (done) return; done = true; s.destroy(); res(open ? { port, kind } : null); };
    s.setTimeout(ms, () => end("other"));
    s.once("connect", () => { open = true; s.write(HELLO); });
    s.once("data", d => {
      // Our own words coming straight back means this socket connected to itself (it happens when a port in this
      // range is handed to us as our own): nothing is listening there.
      if (d.equals(HELLO.subarray(0, d.length))) { open = false; return end("other"); }
      const w = d.subarray(0, 4).toString("latin1"); end(w === "STLS" ? "tls" : (w === "AUTH" || w === "CNXN") ? "plain" : "other");
    });
    s.once("error", () => end("other"));
    s.once("close", () => end("other"));
  });
}

// Every open port in the range on this phone, Wireless debugging ports first.
export async function openPorts(from = FROM, to = TO, atOnce = 200, host = HOST) {
  const found = [];
  let next = from;
  const worker = async () => { while (next <= to) { const p = next++; const r = await knock(p, 700, host); if (r) found.push(r); } };
  await Promise.all(Array.from({ length: atOnce }, worker));
  const rank = { tls: 0, plain: 1, other: 2 };
  return found.sort((a, b) => rank[a.kind] - rank[b.kind] || a.port - b.port);
}

// Wireless debugging by Android's own announcement. Returns the address connected to, or null.
async function announced() {
  const m = await run("adb", ["mdns", "services"], 8000);
  const hit = m.out.match(/_adb-tls-connect\._tcp\.?\s+([\d.]+:\d+)/) || m.out.match(/_adb-tls-connect[^\n]*?([\d.]+:\d+)/);
  return hit && await dial(hit[1]) ? hit[1] : null;
}
// This phone's own Wi-Fi or hotspot addresses (Settings shows Wireless debugging at one of them, like 10.0.0.5:41739).
export function ownAddresses(ifs = os.networkInterfaces()) {
  return Object.entries(ifs || {}).flatMap(([name, list]) => (list || []).filter(a => (a.family === "IPv4" || a.family === 4) && !a.internal && /^(wlan|swlan|ap|rndis|eth|en|wl)/i.test(name)).map(a => a.address));
}
// Wireless debugging by looking for it. seen: a Wireless debugging port was there (there but refusing = not paired).
// On this phone first (127.0.0.1); then, if nothing there answered, at the phone's own Wi-Fi address, where
// Settings shows it (some phones only take Wireless debugging there).
async function looked(log, hosts = [HOST, ...ownAddresses()]) {
  let seen = false;
  for (const host of [...new Set(hosts)]) {
    const ports = await openPorts(FROM, TO, 200, host);
    log(`open ports at ${host}: ${ports.map(p => p.port + (p.kind === "other" ? "" : " (" + p.kind + ")")).join(", ") || "none"}`, true);
    // Ports that answered as adb first; a few others after, in case this phone's adb answers in a way not known here.
    const tries = [...ports.filter(p => p.kind !== "other"), ...ports.filter(p => p.kind === "other").slice(0, 6)];
    for (const { port } of tries) if (await dial(`${host}:${port}`)) return { serial: `${host}:${port}`, seen: true };
    seen = seen || ports.some(p => p.kind === "tls");
    if (ports.some(p => p.kind !== "other")) break;            // (an adb port was there and refused us: the next address is the same phone)
  }
  return { serial: null, seen };
}

// One pass. Returns { serial, seen }.
async function once({ fixed, wifi, log }) {
  const d = await run("adb", ["devices"], 8000);
  if (!d.ok && NO_TERMUX.test(d.err)) return { serial: null, seen: false, termux: false };
  if (!d.ok && /ENOENT|not found/i.test(d.err)) throw new Error("adb isn't installed. In Termux: pkg install android-tools");
  const rows = deviceRows(d.out);
  rows.sort((a, b) => (b[0] === FIXED) - (a[0] === FIXED));                       // the fixed port first, if it's among them
  const toFixed = fixed && !fs.existsSync(NO_FIXED);                               // is the fixed port still to be set up?
  let tls = null, seen = false;
  for (const [sr, st] of rows) {
    if (st === "device" && await answers(sr)) {
      if (sr === FIXED || !toFixed) return { serial: sr, seen: true };
      tls = tls || sr; continue;                                                  // up, but on Wireless debugging: moved to the fixed port below
    }
    await run("adb", ["disconnect", sr], 4000);                                   // stale leftovers
  }
  if (await dial(FIXED)) return { serial: FIXED, seen: true };

  if (!tls) { tls = await announced(); seen = !!tls; }
  if (!tls) { const r = await looked(log); tls = r.serial; seen = r.seen; }
  if (!tls && !seen && wifi) {
    await run("settings", ["put", "global", "adb_wifi_enabled", "1"], 5000);     // works once robot-dedicate granted the permission
    for (const until = Date.now() + 9000; !tls && !seen && Date.now() < until;) {      // (it takes a second or two to come up)
      await sleep(1500);
      tls = await announced();
      if (!tls) { const r = await looked(log); tls = r.serial; seen = r.seen; }
    }
  }
  if (!tls) return { serial: null, seen, refused: seen ? lastDial.slice(0, 160) : "" };
  if (!toFixed) return { serial: tls, seen: true };

  // From now on: a fixed local port. Switching to it restarts Android's control service, so the connection we
  // have goes away and Wireless debugging comes back on a new port; the fixed one takes a few seconds to appear.
  if (await dial(FIXED)) { await run("adb", ["disconnect", tls], 4000); return { serial: FIXED, seen: true }; }   // (it came up while we looked)
  log("switching the phone to the fixed port");
  const sw = await run("adb", ["-s", tls, "tcpip", "5555"], 10000);
  const refused = !sw.ok && await answers(tls);              // said no and nothing restarted: no point waiting for it
  for (let i = 0; i < 8 && !refused; i++) {
    await sleep(2000);
    if (await dial(FIXED)) { await run("adb", ["disconnect", tls], 4000); return { serial: FIXED, seen: true }; }
  }
  log("the fixed port didn't come up; staying on Wireless debugging" + (refused ? " (" + (sw.err || sw.out).trim().split("\n")[0].slice(0, 120) + ")" : ""));
  try { fs.mkdirSync(path.dirname(NO_FIXED), { recursive: true }); fs.writeFileSync(NO_FIXED, new Date().toISOString() + "\n"); } catch {}
  if (await answers(tls)) return { serial: tls, seen: true };
  await run("adb", ["disconnect", tls], 4000);
  tls = await announced();
  if (tls) return { serial: tls, seen: true };
  return looked(log);
}

// Connected to her own phone controls, one way or another. Returns { serial, seen }; serial is null when there
// is nothing to connect to (termux: false when that's because Termux, which runs adb for her app, is closed;
// refused: what adb said when Wireless debugging was there and turned us away). waitMs keeps trying that long
// (for when the control service is restarting).
// log(message, detail): detail is true for the fine print (which ports were open), worth showing only when asked.
export async function connectAdb({ fixed = true, wifi = true, waitMs = 0, log = () => {} } = {}) {
  // The usual case, with nothing to wait for: already on the fixed port (or on anything, when that's all that's wanted).
  const d = await run("adb", ["devices"], 8000);
  if (!d.ok && NO_TERMUX.test(d.err)) return { serial: null, seen: false, termux: false };
  if (!d.ok && /ENOENT|not found/i.test(d.err)) throw new Error("adb isn't installed. In Termux: pkg install android-tools");
  const up = deviceRows(d.out).filter(p => p[1] === "device").map(p => p[0]);
  const want = up.includes(FIXED) ? FIXED : (!fixed || fs.existsSync(NO_FIXED)) ? up[0] : null;
  if (want && await answers(want)) return { serial: want, seen: true };

  const release = await takeTurn();
  try {
    const until = Date.now() + waitMs;
    for (;;) {
      const r = await once({ fixed, wifi, log });
      if (r.serial || r.termux === false || Date.now() >= until) return r;
      await sleep(2000);
    }
  } finally { release(); }
}
const running = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
async function takeTurn(maxWaitMs = 60000) {
  const until = Date.now() + maxWaitMs;
  for (;;) {
    try {
      fs.mkdirSync(path.dirname(LOCK), { recursive: true });
      fs.writeFileSync(LOCK, String(process.pid), { flag: "wx" });
      return () => { try { fs.rmSync(LOCK, { force: true }); } catch {} };
    } catch (e) {
      if (e.code !== "EEXIST") return () => {};                  // can't write there at all: carry on without taking turns
      let stale = true;                                          // left behind by something that was stopped mid-way?
      try { stale = Date.now() - fs.statSync(LOCK).mtimeMs > 120000 || !running(+fs.readFileSync(LOCK, "utf8")); } catch {}
      if (stale) { try { fs.rmSync(LOCK, { force: true }); } catch {} continue; }
      if (Date.now() > until) return () => {};                   // waited long enough
      await sleep(700);
    }
  }
}
// robot-dedicate, run by hand, gives the fixed port a fresh try.
export function forgetNoFixed() { try { fs.rmSync(NO_FIXED, { force: true }); } catch {} }

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const a = process.argv.slice(2), w = a.indexOf("--wait");
  if (a.includes("--retry-fixed")) forgetNoFixed();
  connectAdb({ fixed: !a.includes("--no-fixed"), wifi: !a.includes("--no-wifi"), waitMs: w >= 0 ? (+a[w + 1] || 0) * 1000 : 0,
    log: a.includes("-v") ? m => console.error(m) : undefined })
    .then(r => { if (r.serial) { console.log(r.serial); process.exit(0); } process.exit(r.seen ? 2 : 1); })
    .catch(e => { console.error(e.message); process.exit(1); });
}
