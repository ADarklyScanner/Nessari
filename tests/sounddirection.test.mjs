// Where a sound came from, out of how much sooner it reached each microphone (public/audiosmarts.js, v1.25).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const ctx = { performance, setInterval, clearInterval, setTimeout }; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL("../public/audiosmarts.js", import.meta.url), "utf8"), ctx);
const A = ctx.AudioSmarts, RATE = 48000;

// Three microphones like a Galaxy S22's (metres; x across the screen, y up it, z out of it): bottom edge, top edge,
// and one on the back by the cameras.
const POS = [{ x: 0.035, y: 0, z: 0.004 }, { x: 0.035, y: 0.146, z: 0.004 }, { x: 0.012, y: 0.13, z: 0 }];
// What Senses.java would send for a far-off sound from direction u: [a, b, samples by which it reached a first, sharpness]
function lagsFor(u) {
  const t = POS.map(p => -(p.x * u[0] + p.y * u[1] + p.z * u[2]) / 343);
  const out = [];
  for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) out.push([a, b, Math.round((t[b] - t[a]) * RATE), 6]);
  return out;
}
const unit = v => { const n = Math.hypot(...v); return v.map(x => x / n); };

test("a sound from above, below, the screen's left and right", () => {
  for (const [u, words] of [[[0, 1, 0], /above/], [[0, -1, 0], /below/], [[1, 0, 0], /to your left/], [[-1, 0, 0], /to your right/]]) {
    const d = A.solveDirection(lagsFor(u), POS, RATE);
    assert.ok(d, "no direction for " + u);
    assert.match(A.directionWords(d), words, JSON.stringify(d));
  }
});
test("a slanting sound keeps its slant", () => {
  const d = A.solveDirection(lagsFor(unit([1, 1, 0])), POS, RATE);
  assert.match(A.directionWords(d), /left/); assert.match(A.directionWords(d), /above/);
});
test("in front or behind comes from loudness at the back microphone", () => {
  const lags = lagsFor([0, 0.3, 0]);
  assert.match(A.directionWords(A.solveDirection(lags, POS, RATE, [60, 60, 68])), /behind/);
  assert.match(A.directionWords(A.solveDirection(lags, POS, RATE, [66, 66, 58])), /in front/);
});
test("blurry timing says nothing rather than guessing", () => {
  assert.equal(A.solveDirection([[0, 1, 30, 1.2]], POS, RATE), null);
  assert.equal(A.solveDirection([], POS, RATE), null);
});
test("her app's report becomes a direction she hears, without positions too", () => {
  const seen = []; A.onDirection = d => seen.push(d);
  A.onNative({ t: "status", channels: 3, how: "unprocessed 3", rate: RATE, mics: POS.map((p, i) => ({ ...p, desc: "mic " + i, channels: [i] })) });
  assert.equal(A.stereo.ok, true); assert.match(A.directionStatus(), /3 microphones/);
  A.onNative({ t: "sound", lags: lagsFor([0, 1, 0]), levels: [60, 60, 60], rate: RATE });
  assert.match(seen.at(-1).words, /above/);
  A.onNative({ t: "status", channels: 2, how: "camcorder 2", rate: RATE, mics: [] });
  A.onNative({ t: "sound", lags: [[0, 1, -20, 5]], levels: [60, 60], rate: RATE });          // reached channel 1 (the top) first
  assert.ok(seen.at(-1).y > 0);
});

test("when her app gives up, she goes back to saying she has one microphone", () => {
  A.onNative({ t: "status", channels: 2, how: "camcorder 2 (2 different microphones)", rate: RATE, mics: [] });
  assert.equal(A.stereo.ok, true);
  A.onNative({ t: "status", channels: 0, how: "every way of opening the microphones together took the microphone from her own ears (tried: camcorder 3, camcorder 2, the rest gave one)" });
  assert.equal(A.stereo.ok, false);
  assert.match(A.directionStatus(), /no sound direction/);
});
