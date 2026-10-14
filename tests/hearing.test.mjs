// Her offline hearing on the page (public/hearing.js), fed made-up sound: a quiet room, a soft voice after a tap.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const RATE = 48000, N = 4096, BLOCK_MS = N / RATE * 1000;
function load() {
  const h = { t: 0, sent: [], logs: [] };
  const ctx = { performance: { now: () => h.t }, document: { hidden: false }, console, Date, Math, Float32Array, ArrayBuffer, DataView, Int16Array, encodeURIComponent, setTimeout,
    setInterval() {}, setFaceState() {}, onHeard() {}, logEvent: (k, o) => h.logs.push(o.detail),
    $: () => ({ textContent: "", classList: { add() {}, remove() {} } }),
    fetch: async (url, o) => { h.sent.push({ at: h.t, bytes: o.body.byteLength }); return { ok: true, json: async () => ({ text: "hello there" }) }; } };
  ctx.window = ctx; ctx.Tricks = { earsStart: async () => true };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(new URL("../public/hearing.js", import.meta.url), "utf8"), ctx);
  h.H = ctx.Hearing;
  h.feed = (level, blocks = 1) => { for (let k = 0; k < blocks && (h.H.active || !h.H.oneShot); k++) { h.t += BLOCK_MS; h.H.onAudio(tone(typeof level === "function" ? level(k) : level), RATE); } };
  return h;
}
function tone(a) { const b = new Float32Array(N); for (let i = 0; i < N; i++) b[i] = a * Math.SQRT2 * Math.sin(i * 0.3 + Math.random()); return b; }
const settle = () => new Promise(r => setTimeout(r, 20));
const secs = n => Math.round(n * 1000 / BLOCK_MS);
const clipSeconds = h => h.logs.map(l => l.match(/clip of ([\d.]+)s/)).filter(Boolean).map(m => +m[1]);

async function tapAndSay(room, voice, sayFor = 3) {
  const h = load();
  await h.H.start({}); h.feed(room, secs(15));                          // listening for a while: she learns the room
  await h.H.start({ oneShot: true });
  h.feed(room, secs(1)); if (voice) h.feed(voice, secs(sayFor)); h.feed(room, secs(14));
  await settle(); return h;
}

test("a soft voice in a slightly noisy room is heard after a tap (the 12-second miss of 2026-10-14)", async () => {
  const h = await tapAndSay(0.009, () => 0.0186 * (0.8 + Math.random() * 0.3));
  assert.equal(h.sent.length, 1, h.logs.join("\n"));
  assert.ok(!h.logs.some(l => /tap-to-talk got nothing/.test(l)));
});
test("the end of a short sentence is noticed in a murmuring room (no 12-second clips)", async () => {
  const h = await tapAndSay(() => 0.002 + Math.random() * 0.005, 0.0185);
  assert.equal(h.sent.length, 1, h.logs.join("\n"));
  assert.ok(clipSeconds(h)[0] < 6, "clip of " + clipSeconds(h)[0] + "s");
});
test("a tap with nothing said counts as a miss", async () => {
  const h = await tapAndSay(0.009, null);
  assert.equal(h.sent.length, 0);
  assert.ok(h.logs.some(l => /no sentence noticed/.test(l)));
});
