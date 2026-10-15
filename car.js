// The toy car: the WL Tech FPV CAR (HD720 Wi-Fi camera module on a 1/64 RC car), driven from her server.
// The protocol comes from Darkly's controller remake (github.com/ADarklyScanner/RC-Controller-wifi.app.rebuild.):
// the phone joins the car's open Wi-Fi "WL_FPV_CAR_xxxx" (no internet there, so she's offline while driving),
// the car is 172.16.11.1, a hello goes to UDP 23459 and the car answers it, and drive packets go to UDP 23458:
//   ca 47 d5 00 00 00 00 00 66 [steer] [throttle] [trim] 00 00 [xor] 99   (128 = centre; xor of bytes 9-13)
// Light on the phone: the socket opens on first use, and packets go out 20 a second only while the car is moving
// and for a second after it stops (so it surely hears the stop); otherwise nothing runs at all.
// No video here: her own camera is her eyes, and decoding the car's 720p stream would heat the phone.
import dgram from "node:dgram";
import os from "node:os";

export const CAR_IP = process.env.NESSARI_CAR_IP || "172.16.11.1";   // (tests point it at a pretend car)
const CTRL_PORT = 23458, HELLO_PORT = 23459, RATE = 50;
const HELLO = [Buffer.from("a88a210006000000010000000000", "hex"), Buffer.from("a88a200008000000010002000000d204", "hex")];
export const GEARS = [0, 25, 51, 76];        // speed 1-3 (of 127), as in the controller remake; 3 is twice the stock app's top speed
const STEER = 127, TAIL_MS = 1000, MAX_MS = 10000;

export function packet(steer, thr, trim = 0) {
  const a = Math.max(0, Math.min(255, 128 + Math.round(trim)));
  return Buffer.from([0xca, 0x47, 0xd5, 0, 0, 0, 0, 0, 0x66, steer, thr, a, 0, 0, steer ^ thr ^ a, 0x99]);
}
export const toByte = (v, limit) => 128 + Math.round(Math.max(-1, Math.min(1, Number(v) || 0)) * limit);

const st = { t: 0, s: 0, until: 0, idleAt: 0, gear: 2, trim: 0, answeredAt: 0, helloAt: 0, sent: 0 };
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
  if (st.until && now > st.until) { st.t = st.s = 0; st.until = 0; st.idleAt = now; }
  if (!st.t && !st.s && now - st.idleAt > TAIL_MS) { clearInterval(loop); loop = null; return; }   // nothing left to say
  if (now - st.helloAt > 3000) hello();          // the stock app repeats its hello every few seconds
  const p = packet(toByte(st.s, STEER), toByte(st.t, GEARS[st.gear]), st.trim);
  try { open().send(p, CTRL_PORT, CAR_IP, () => {}); st.sent++; } catch {}
}
function run() { if (!loop) { tick(); loop = setInterval(tick, RATE); } }

// throttle t and steer s from -1 to 1 (t > 0 forward, s > 0 right); ms: how long, then it stops by itself
export function drive(t, s, ms = 500, gear) {
  if (gear) st.gear = Math.max(1, Math.min(3, Math.round(gear)));
  st.t = Math.max(-1, Math.min(1, Number(t) || 0)); st.s = Math.max(-1, Math.min(1, Number(s) || 0));
  st.until = Date.now() + Math.max(50, Math.min(MAX_MS, Number(ms) || 500));
  if (!st.t && !st.s) { st.until = 0; st.idleAt = Date.now(); }
  run();
  return status();
}
export function stop() { const moving = !!(st.t || st.s); st.t = st.s = 0; st.until = 0; st.idleAt = Date.now(); if (moving || loop) run(); return moving; }
export function setGear(g) { st.gear = Math.max(1, Math.min(3, Math.round(Number(g) || 2))); return st.gear; }
export function setTrim(v) { st.trim = Math.max(-60, Math.min(60, Math.round(Number(v) || 0))); return st.trim; }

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
    moving: !!(st.t || st.s), t: st.t, s: st.s, gear: st.gear, trim: st.trim, sending: !!loop };
}

// /api/car/... routes
export async function handle(p, req, res, { send, readBody }) {
  if (p === "/api/car/status") return send(res, 200, status());
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  const b = await readBody(req, 4096).catch(() => ({})) || {};
  if (p === "/api/car/check") return send(res, 200, await check());
  if (p === "/api/car/drive") return send(res, 200, drive(b.t, b.s, b.ms, b.gear));
  if (p === "/api/car/stop") { stop(); return send(res, 200, status()); }
  if (p === "/api/car/gear") { setGear(b.gear); return send(res, 200, status()); }
  if (p === "/api/car/trim") { setTrim(b.trim); return send(res, 200, status()); }
  return send(res, 404, { error: "no such car command" });
}
