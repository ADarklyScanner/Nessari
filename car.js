// The toy car: the WL Tech FPV CAR (HD720 Wi-Fi camera module on a 1/64 RC car), driven from her server.
// The protocol comes from Darkly's controller remake (github.com/ADarklyScanner/RC-Controller-wifi.app.rebuild.):
// the phone joins the car's open Wi-Fi "WL_FPV_CAR_xxxx" (no internet there, so she's offline while driving),
// the car is 172.16.11.1, a hello goes to UDP 23459 and the car answers it, and drive packets go to UDP 23458:
//   ca 47 d5 00 00 00 00 00 66 [steer] [throttle] [trim] 00 00 [xor] 99   (128 = centre; xor of bytes 9-13)
// Speeds 1-3 send up to +/-25/51/76 of 127; MAX (the drive screen's "Unlock full speed") sends the full +/-127.
// Extra lock: at a full turn the car's own trim byte is leaned that much further the same way, for a tighter circle
// (the stock app's trick); it goes back to the plain trim as soon as the wheel comes off full lock.
// Light on the phone: the socket opens on first use, and packets go out 20 a second only while the car is moving
// and for a second after it stops (so it surely hears the stop); otherwise nothing runs at all.
// Video: only while the drive screen is open (a viewer is connected to /api/car/video). The car sends H.264 (1280x720,
// ~25 a second) to the phone's UDP port 1234 in pieces; they are joined into frames here and passed on as they are.
// Her page decodes them with the phone's hardware decoder. With nobody watching, the video socket is closed.
import dgram from "node:dgram";
import os from "node:os";

export const CAR_IP = process.env.NESSARI_CAR_IP || "172.16.11.1";   // (tests point it at a pretend car)
const CTRL_PORT = 23458, HELLO_PORT = 23459, RATE = 50;
const HELLO = [Buffer.from("a88a210006000000010000000000", "hex"), Buffer.from("a88a200008000000010002000000d204", "hex")];
export const GEARS = [0, 25, 51, 76];        // speed 1-3 (of 127), as in the controller remake; 3 is twice the stock app's top speed
export const MAX_LIMIT = 127;                // MAX: the full range, what the stock app sends with its speed all the way up
const STEER = 127, TAIL_MS = 1000, MAX_MS = 10000;

export function packet(steer, thr, trim = 0) {
  const a = Math.max(0, Math.min(255, 128 + Math.round(trim)));
  return Buffer.from([0xca, 0x47, 0xd5, 0, 0, 0, 0, 0, 0x66, steer, thr, a, 0, 0, steer ^ thr ^ a, 0x99]);
}
export const toByte = (v, limit) => 128 + Math.round(Math.max(-1, Math.min(1, Number(v) || 0)) * limit);
// the packet for throttle t and steer s (-1..1) with a speed gear (1-3), MAX (oc), the trim and the extra lock
export function packetFor(t, s, { gear = 2, oc = false, trim = 0, boost = 0 } = {}) {
  const side = s >= 0.95 ? 1 : s <= -0.95 ? -1 : 0;
  return packet(toByte(s, STEER), toByte(t, oc ? MAX_LIMIT : GEARS[gear]), trim + side * boost);
}

const st = { t: 0, s: 0, until: 0, idleAt: 0, gear: 2, oc: false, trim: 0, boost: 0, answeredAt: 0, helloAt: 0, sent: 0 };
let sock = null, loop = null;

function open() {
  if (sock) return sock;
  sock = dgram.createSocket("udp4");
  sock.on("message", () => { st.answeredAt = Date.now(); });
  sock.on("error", () => { try { sock.close(); } catch {} sock = null; });
  sock.bind(0); sock.unref();                    // (an idle car socket never keeps her server, or a test, running)
  return sock;
}
function hello() { const s = open(); st.helloAt = Date.now(); for (const p of HELLO) s.send(p, HELLO_PORT, CAR_IP, () => {}); }

function tick() {
  const now = Date.now();
  if (st.until && now > st.until) { st.t = st.s = 0; st.until = 0; st.idleAt = now; st.oc = false; }
  if (!st.t && !st.s && now - st.idleAt > TAIL_MS) { clearInterval(loop); loop = null; return; }   // nothing left to say
  if (now - st.helloAt > 3000) hello();          // the stock app repeats its hello every few seconds
  const p = packetFor(st.t, st.s, st);
  try { open().send(p, CTRL_PORT, CAR_IP, () => {}); st.sent++; } catch {}
}
function run() { if (!loop) { tick(); loop = setInterval(tick, RATE); } }

// throttle t and steer s from -1 to 1 (t > 0 forward, s > 0 right); ms: how long, then it stops by itself;
// oc: MAX, the full range, for this command only (anything sent without it is back at the speed gear)
export function drive(t, s, ms = 500, gear, oc = false) {
  if (gear) st.gear = Math.max(1, Math.min(3, Math.round(gear)));
  st.t = Math.max(-1, Math.min(1, Number(t) || 0)); st.s = Math.max(-1, Math.min(1, Number(s) || 0)); st.oc = oc === true;
  st.until = Date.now() + Math.max(50, Math.min(MAX_MS, Number(ms) || 500));
  if (!st.t && !st.s) { st.until = 0; st.idleAt = Date.now(); st.oc = false; }
  // (a new command goes out at once and the 50 ms ticks start from it, so a pulse of n ticks is always n packets;
  //  before, it waited up to 50 ms for the running tick, so the same pulse was sometimes a packet longer)
  if (loop) { clearInterval(loop); loop = null; }
  run();
  return status();
}
export function stop() { const moving = !!(st.t || st.s); st.t = st.s = 0; st.oc = false; st.until = 0; st.idleAt = Date.now(); if (moving || loop) run(); return moving; }
export function setGear(g) { st.gear = Math.max(1, Math.min(3, Math.round(Number(g) || 2))); return st.gear; }
export function setTrim(v) { st.trim = Math.max(-60, Math.min(60, Math.round(Number(v) || 0))); return st.trim; }
export function setBoost(v) { st.boost = Math.max(0, Math.min(48, Math.round(Number(v) || 0))); return st.boost; }

// is the phone on the car's Wi-Fi (an address in 172.16.11.x)?
export function onCarWifi() {
  try { return Object.values(os.networkInterfaces()).flat().some(a => a && a.family === "IPv4" && a.address.startsWith("172.16.11.")); } catch { return false; }
}
// say hello and wait a moment for the car's answer
export async function check(ms = 700) {
  hello();
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (st.answeredAt >= t0) break; await new Promise(r => setTimeout(r, 50)); }
  return status();
}
export function status() {
  const now = Date.now();
  return { wifi: onCarWifi(), answered: st.answeredAt > 0 && now - st.answeredAt < 15000, answeredAgo: st.answeredAt ? Math.round((now - st.answeredAt) / 1000) : null,
    moving: !!(st.t || st.s), t: st.t, s: st.s, gear: st.gear, oc: st.oc, trim: st.trim, boost: st.boost, sending: !!loop,
    video: vid.subs.size ? (now - vid.lastFrame < 2000 ? "live" : vid.busy ? "busy" : "waiting") : "off" };
}

// ---- video ----
// Each UDP piece: 32-byte little-endian header (0 magic c6 6c a5 5a, 4 frame size, 8 frame number, 20 piece count,
// 24 offset in the frame, 28 piece length), then the piece. A whole frame is Annex-B H.264.
const VIDEO_PORT = Number(process.env.NESSARI_CAR_VIDEO_PORT) || 1234, MAGIC = 0x5aa56cc6;
const vid = { sock: null, subs: new Set(), frames: new Map(), newest: 0, needKey: true, lastFrame: 0, keep: null, closeTimer: null, busy: false, retry: null };
export const isKey = buf => {
  for (let i = buf.indexOf(Buffer.from([0, 0, 0, 1])); i >= 0 && i + 4 < buf.length; i = buf.indexOf(Buffer.from([0, 0, 0, 1]), i + 4))
    if ([5, 7].includes(buf[i + 4] & 31)) return true;
  return false;
};
function onPiece(d) {
  if (d.length < 32 || d.readUInt32LE(0) !== MAGIC) return;
  const size = d.readUInt32LE(4), fno = d.readUInt32LE(8), count = d.readUInt16LE(20), off = d.readUInt32LE(24), len = d.readUInt32LE(28);
  if (fno + 100 < vid.newest) { vid.frames.clear(); vid.newest = fno; vid.needKey = true; }        // the camera restarted its count
  if (fno > vid.newest) { for (const k of vid.frames.keys()) if (k < fno - 2) { vid.frames.delete(k); vid.needKey = true; } vid.newest = fno; }   // never finished = lost
  let f = vid.frames.get(fno); if (!f) vid.frames.set(fno, f = { size, count, parts: new Map() });
  f.parts.set(off, d.subarray(32, 32 + len));
  if (f.parts.size < f.count) return;
  vid.frames.delete(fno);
  const buf = Buffer.concat([...f.parts.keys()].sort((a, b) => a - b).map(k => f.parts.get(k)));
  if (buf.length !== size) { vid.needKey = true; return; }
  const key = isKey(buf);
  if (vid.needKey && !key) return;                 // after a lost frame, wait for the next whole picture
  vid.needKey = false; vid.lastFrame = Date.now();
  for (const sub of vid.subs) sub(buf, key);
}
// The port is held alone (no reuseAddr), as the FPV Car app and the Termux controller hold it: two listeners would
// each get half the pieces. While one of them has it ("busy"), she tries again every 2 s as long as someone watches.
function videoOn() {
  clearTimeout(vid.closeTimer); vid.closeTimer = null;
  if (vid.sock || vid.retry) return;
  const sock = vid.sock = dgram.createSocket({ type: "udp4" });
  sock.on("message", onPiece);
  sock.on("listening", () => { vid.busy = false; });
  sock.on("error", e => {
    try { sock.close(); } catch {} if (vid.sock === sock) vid.sock = null;
    vid.busy = e?.code === "EADDRINUSE";
    if (vid.subs.size && !vid.retry) vid.retry = setTimeout(() => { vid.retry = null; if (vid.subs.size) videoOn(); }, 2000);
  });
  sock.bind(VIDEO_PORT);
  if (!vid.keep) { hello(); vid.keep = setInterval(hello, 3000); }   // the car keeps sending while it hears a hello every few seconds
}
function videoOff(now) {
  const off = () => { clearInterval(vid.keep); vid.keep = null; clearTimeout(vid.retry); vid.retry = null; vid.busy = false;
    try { vid.sock?.close(); } catch {} vid.sock = null; vid.frames.clear(); vid.needKey = true; };
  if (now) return off();
  clearTimeout(vid.closeTimer); vid.closeTimer = setTimeout(() => { if (!vid.subs.size) off(); }, 3000);
}
// the stream to her page: [u32 length][1 byte: 1 whole picture, 0 change][H.264 frame], repeated. Each viewer starts on a
// whole picture, and one that falls behind (its connection backs up) skips to the next one instead of lagging.
function videoStream(req, res) {
  res.writeHead(200, { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" }); res.flushHeaders();
  let needKey = true;
  const sub = (buf, key) => {
    if (res.writableLength > 400000) needKey = true;
    if (needKey && !key) return;
    needKey = false;
    const h = Buffer.alloc(5); h.writeUInt32BE(buf.length, 0); h[4] = key ? 1 : 0;
    res.write(h); res.write(buf);
  };
  vid.subs.add(sub); videoOn();
  res.on("close", () => { vid.subs.delete(sub); if (!vid.subs.size) videoOff(); });
}

// /api/car/... routes
export async function handle(p, req, res, { send, readBody }) {
  if (p === "/api/car/status") return send(res, 200, status());
  if (p === "/api/car/video") return videoStream(req, res);
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  const b = await readBody(req, 4096).catch(() => ({})) || {};
  if (p === "/api/car/check") return send(res, 200, await check());
  if (p === "/api/car/drive") return send(res, 200, drive(b.t, b.s, b.ms, b.gear, b.oc === true));
  if (p === "/api/car/stop") { stop(); return send(res, 200, status()); }
  if (p === "/api/car/gear") { setGear(b.gear); return send(res, 200, status()); }
  if (p === "/api/car/trim") { if (b.trim != null) setTrim(b.trim); if (b.boost != null) setBoost(b.boost); return send(res, 200, status()); }
  return send(res, 404, { error: "no such car command" });
}
