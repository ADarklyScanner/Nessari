// The toy car's plain words (public/car.js): what each sentence asks her server for, with no brain and no page.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const sent = [];
let car = { wifi: true, answered: true, gear: 2, trim: 0 };
const fetch = async (url, o = {}) => {
  const p = url.replace("/api/car/", ""), b = o.body ? JSON.parse(o.body) : {};
  sent.push([p, b]);
  if (p === "gear") car.gear = Math.max(1, Math.min(3, b.gear));
  return { json: async () => ({ ...car }) };
};
const Quick = { before: [], expecting: [] };
const win = { Quick };
win.window = win;
const ctx = vm.createContext({ window: win, Quick, fetch, document: { querySelector: () => null, querySelectorAll: () => [] }, settings: {}, console, setTimeout, setInterval: () => 0, clearInterval() {},
  transcriptLine() {}, speak: async () => {}, logEvent() {}, canSpeakUp: () => true, Math, Date, JSON, Promise });
vm.runInContext(fs.readFileSync(new URL("../public/car.js", import.meta.url), "utf8"), ctx);
const say = async s => { for (const f of Quick.before) { const r = await f(s, s.toLowerCase(), s); if (r) return r; } return null; };
const drives = () => sent.filter(x => x[0] === "drive").map(x => x[1]);

test("words that aren't about the car are left alone", async () => {
  for (const s of ["drive me to the store", "what time is it", "stop", "go forward"]) assert.equal(await say(s), null, s);
});

test("drive the car forward for two seconds", async () => {
  sent.length = 0;
  assert.match(await say("Drive the car forward for two seconds"), /forward/);
  await new Promise(r => setTimeout(r, 50));
  assert.deepEqual({ t: drives()[0].t, s: drives()[0].s }, { t: 1, s: 0 });
  assert.equal(await say("stop"), "Stopped.");         // while it's going, "stop" is the car's
  assert.equal(sent.at(-1)[0], "stop");
});

test("speed, status and tricks", async () => {
  assert.equal(await say("car faster"), "Car speed 3 of 3.");
  assert.equal(await say("car speed one"), "Car speed 1 of 3.");
  assert.match(await say("is the car connected"), /connected/);
  assert.equal(await say("make the car dance"), "Watch this.");
  assert.equal(await say("car dance"), "The car's already busy.");
  assert.equal(await say("stop the car"), "Car stopped.");
});

test("\"drive the car\" means she drives it; \"let me drive\" gives him the controls", async () => {
  car = { wifi: true, answered: true, gear: 2, trim: 0 };
  await new Promise(r => setTimeout(r, 600));          // (the dance stopped above finishes its last step)
  const r = await say("Drive the car");
  assert.equal(r, "On it. Watch.");
  assert.equal(await say("stop"), "Stopped.");
  assert.match(await say("let me drive the car"), /yours/);
  assert.equal(await say("watch through the car"), "Here's the car's camera.");
  assert.equal(await say("what does the car see"), "Let me look.");
  assert.equal(await say("take a picture with the car"), "Say cheese.");
});

test("no car, no driving", async () => {
  car = { wifi: false, answered: false, gear: 2, trim: 0 }; sent.length = 0;
  assert.match(await say("car left"), /can't reach the car.*mobile data/);
  assert.match(await say("explore"), /can't reach the car/);
  assert.match(await say("go find the door"), /can't reach the car/);
  assert.equal(drives().length, 0);
});

test("the stick is shaped by the turn gear and less steering at speed; MAX goes as oc", async () => {
  const C = win.Car;
  await C.setGear(3);
  C.cfg.tg = 3; C.cfg.ssr = 0.4;
  await new Promise(r => setTimeout(r, 120)); sent.length = 0; C.send(0, 1);
  assert.deepEqual(drives().at(-1), { t: 0, s: 1, ms: 700 }, "standing still: full lock");
  C.send(0, 0); await new Promise(r => setTimeout(r, 120)); sent.length = 0;
  C.send(1, 1);
  assert.equal(drives().at(-1).s, Math.round((1 - 0.4 * 76 / 127) * 100) / 100, "flat out at speed 3: less steering");
  C.send(0, 0); await new Promise(r => setTimeout(r, 120)); sent.length = 0;
  C.cfg.tg = 1; C.send(0, 1);
  assert.equal(drives().at(-1).s, 0.33, "turn 1: a third");
  C.send(0, 0); await new Promise(r => setTimeout(r, 120)); sent.length = 0;
  C.cfg.tg = 3; C.unlocked = true; C.max = true; C.send(1, 0);
  assert.equal(drives().at(-1).oc, true, "MAX");
  C.max = false; C.unlocked = false; C.send(0, 0);
});

test("after a trip her brain says something about it, or a ready-made line if it's busy; the trip goes in her diary", async () => {
  const C = win.Car, asked = [], said = [];
  ctx.transcriptLine = (who, t) => said.push(t);
  sent.length = 0;
  C.noteTrip({ secs: 61, bumps: 5, hard: 2, rescue: false, stopped: false });
  const put = sent.find(x => x[0] === "/api/files");
  assert.equal(put[1].path, "car-trips.json");
  assert.equal(JSON.parse(put[1].content).at(-1).bumps, 5);
  assert.match(C.diaryHint("how did the car do"), /bumped into things 5 times, properly stuck and wriggled free 2 times/);
  assert.equal(C.diaryHint("what time is it"), "", "only when he talks about the car");

  C.debrief({ secs: 61, bumps: 5, hard: 2 }, "Done exploring.");        // (no brain on this page: the ready-made line)
  assert.deepEqual(said, ["Done exploring."]);
  vm.runInContext("var busy = false", ctx); win.ask = async (t, o) => { asked.push([t, o]); win.lastSpokeAt = Date.now() + 1; };
  await C.debrief({ secs: 61, bumps: 5, hard: 2 }, "Done exploring.");
  assert.equal(asked.length, 1);
  assert.equal(said.length, 1, "her brain spoke: no ready-made line as well");
  assert.match(asked[0][0], /^\(system: you just drove the toy car.*61 seconds\. You bumped into things 5 times\. 2 times you were properly stuck/);
  assert.equal(asked[0][1].auto, true);
  vm.runInContext("busy = true", ctx);
  C.debrief({ secs: 30, bumps: 0, hard: 0 }, "Done exploring. Not a single bump.");
  assert.equal(asked.length, 1, "her brain is busy: not asked");
  assert.equal(said.at(-1), "Done exploring. Not a single bump.");
  vm.runInContext("busy = false", ctx); win.ask = async (t, o) => { asked.push([t, o]); };    // (her brain came back with nothing)
  await C.debrief({ secs: 30, bumps: 1, hard: 0 }, "That's the tour.");
  assert.equal(asked.length, 2);
  assert.equal(said.at(-1), "That's the tour.", "silence from her brain: the ready-made line");
});

test("car eyes: look around once the car is free", async () => {
  car = { wifi: true, answered: true, gear: 2, trim: 0 };
  assert.equal(await say("car look around"), "Looking around.");
  assert.equal(await say("look around"), null, "without the car, it isn't the car's");
});

test("place memory: a view like one seen before is that place again; new views are new places; trap spots are marked", () => {
  const C = win.Car;
  const view = k => Array.from({ length: 64 }, (_, i) => Math.sin(i * (k + 1) * 0.7) + (i % (k + 2)));
  const a = C.placeOf(view(1));
  assert.equal(a.isNew, true);
  const again = C.placeOf(view(1).map(x => x + 0.01));      // (the same view, a little different)
  assert.equal(again.isNew, false); assert.equal(again.place.id, a.place.id);
  const b = C.placeOf(view(5));
  assert.equal(b.isNew, true); assert.notEqual(b.place.id, a.place.id);
  assert.equal(a.place.links[b.place.id], 1, "it remembers that A led to B");
  assert.equal(C.trap(b.place), false);
  C.stuckHere(); C.placeOf(view(5)); C.stuckHere();
  assert.equal(C.trap(b.place), true, "stuck twice in two visits: a trap spot");
  // the scene model's numbers come as bytes (-128..127 stored as 0..255): read as such, they're the same view
  const w = Array.from({ length: 64 }, (_, i) => Math.round(Math.sin(i * 1.9) * 40));
  const p = C.placeOf(w);
  assert.equal(p.isNew, true);
  const fromBytes = C.placeOf(Array.from(new Uint8Array(Int8Array.from(w).buffer)));
  assert.equal(fromBytes.isNew, false, "the same view, handed over as bytes"); assert.equal(fromBytes.place.id, p.place.id);
});

test("veering: away from the half of the picture that's changing much more", () => {
  const C = win.Car;
  assert.equal(C.veer(8, 8), 0, "even: straight on");
  assert.equal(C.veer(1, 2), 0, "barely moving: straight on");
  let v = 0; for (let i = 0; i < 6; i++) v = C.veer(4, 16, v);
  assert.ok(v < -0.7, "the right is busier: steer left, " + v);
  v = 0; for (let i = 0; i < 6; i++) v = C.veer(16, 4, v);
  assert.ok(v > 0.7, "the left is busier: steer right, " + v);
});

test("seeing what's coming: a wall filling the view or going dark, only as a sudden change", () => {
  const C = win.Car;
  assert.equal(C.ahead({ detail: 20, detailAvg: 22, bright: 120, brightAvg: 118 }), "", "normal room");
  assert.equal(C.ahead({ detail: 4, detailAvg: 20, bright: 120, brightAvg: 118 }), "wall", "detail suddenly gone");
  assert.equal(C.ahead({ detail: 4, detailAvg: 5, bright: 120, brightAvg: 118 }), "", "a plain view all along");
  assert.equal(C.ahead({ detail: 15, detailAvg: 16, bright: 25, brightAvg: 90 }), "dark", "suddenly dark: under something");
  assert.equal(C.ahead({ detail: 15, detailAvg: 16, bright: 25, brightAvg: 28 }), "", "a dim room all along");
});

test("the touch stick: a wide straight window, gentle turns at first, full turn at 90 degrees", () => {
  const C = win.Car, at = (deg, r = 1, back = false) => { const a = deg * Math.PI / 180; return C.stickToDrive(Math.sin(a) * r, (back ? 1 : -1) * Math.cos(a) * r); };
  assert.deepEqual({ ...at(0) }, { t: 1, s: 0 });
  assert.equal(at(15).s, 0, "15°: still straight");
  assert.equal(at(15).t, 1, "15°: full speed");
  assert.ok(at(35).s > 0 && at(35).s < 0.15, "35°: a gentle turn, " + at(35).s);
  assert.ok(at(60).s < 0.5, "60°: still under half, " + at(60).s);
  assert.equal(at(90).s, 1, "90°: full turn");
  assert.equal(at(-90).s, -1, "the other way");
  assert.ok(at(10, 1, true).t === -1 && at(10, 1, true).s === 0, "backwards straight too");
  assert.deepEqual({ ...at(0, 0.02) }, { t: 0, s: 0 }, "a touch in the middle: nothing");
});

test("the wall plates: found in a picture, and how far off they are", () => {
  const C = win.Car, w = 640, h = 360, d = new Uint8ClampedArray(w * h * 4);
  const paint = (x0, y0, x1, y1, [r, g, b]) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255; } };
  paint(0, 0, w, 150, [209, 185, 95]);                  // the yellow wall
  paint(0, 150, w, 190, [51, 44, 28]);                  // the dark baseboard
  paint(0, 190, w, h, [126, 126, 118]);                 // the floor
  paint(120, 200, 520, 215, [175, 168, 150]);           // a pale floor tile far off: wide and flat, not a plate
  paint(245, 98, 275, 148, [222, 210, 160]);            // the two plates: 30 x 50, their middles 120 apart
  paint(365, 98, 395, 148, [218, 206, 158]);
  const p = C.findPlates(d, w, h);
  assert.ok(p, "found them");
  const u1 = C.unbend(260, 123, w, h), u2 = C.unbend(380, 123, w, h);   // (the plates' middles, unbent through the lens)
  assert.ok(Math.abs(p.cm - 0.443 * 27.5 / Math.hypot(u2[0] - u1[0], u2[1] - u1[1])) < 1.5, `${p.cm} cm`);
  assert.ok(Math.abs(p.x - 0.5) < 0.02);
  paint(365, 98, 395, 148, [209, 185, 95]);             // one covered up: no pair, no guess
  assert.equal(C.findPlates(d, w, h), null);
});

test("learn your speed needs the car", async () => {
  car.answered = false; car.wifi = false;
  assert.match(await say("learn your speed"), /can't reach the car/);
  assert.match(await say("calibrate the car"), /can't reach the car/);
  car.answered = true; car.wifi = true;
});

test("the floor just ahead: clear, or something on it", () => {
  const C = win.Car, w = 160, h = 90, d = new Uint8ClampedArray(w * h * 4);
  // a checkerboard of grey and white tiles below the horizon, yellow wall above
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4;
    const c = y < 42 ? [209, 185, 95] : ((Math.floor(x / 20) + Math.floor(y / 6)) % 2 ? [126, 126, 118] : [175, 168, 150]); d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; }
  const pal = new Map();
  assert.equal(C.floorCheck(d, w, h, pal).rows, 0, "nothing learned yet: no judgement");
  const r = C.floorCheck(d, w, h, pal, false);
  assert.equal(r.rows, 0); assert.ok(r.pct >= 97, `clear: ${r.pct}%`);
  const rowAt = cm => 0.483 * h + 3.214 * h / cm;               // a dark shoe 22 to 35 cm ahead, in the middle
  for (let y = Math.round(rowAt(35)); y < Math.round(rowAt(22)); y++) for (let x = 70; x < 95; x++) { const i = (y * w + x) * 4; d[i] = 40; d[i + 1] = 38; d[i + 2] = 35; }
  const s = C.floorCheck(d, w, h, pal, false);
  assert.ok(s.rows >= 3, `blocked rows: ${s.rows}`); assert.ok(s.cm >= 18 && s.cm <= 28, `${s.cm} cm`);
});

test("a missed bump teaches what isn't floor", () => {
  const C = win.Car, w = 160, h = 90, d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4;
    const c = y < 42 ? [209, 185, 95] : ((Math.floor(x / 20) + Math.floor(y / 6)) % 2 ? [126, 126, 118] : [175, 168, 150]); d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; }
  const pal = new Map(), no = new Set();
  for (let k = 0; k < 5; k++) C.floorLearn(d, w, h, pal);
  const rowAt = cm => 0.483 * h + 3.214 * h / cm;               // a sock nearly the light tile's colour, 15 to 30 cm ahead
  for (let y = Math.round(rowAt(30)); y < Math.round(rowAt(15)); y++) for (let x = 65; x < 100; x++) { const i = (y * w + x) * 4; d[i] = 188; d[i + 1] = 182; d[i + 2] = 165; }
  assert.equal(C.floorCheck(d, w, h, pal, false, no).rows, 0, "the sock passes for floor at first");
  assert.ok(C.floorForget(d, w, h, pal, no) >= 1, "its colour stops counting as floor");
  const s = C.floorCheck(d, w, h, pal, false, no);
  assert.ok(s.rows >= 3, `seen now: ${s.rows} rows`);
  C.floorLearn(d, w, h, pal, no); assert.ok(C.floorCheck(d, w, h, pal, false, no).rows >= 3, "and isn't learned back");
});

test("the car's own blue glow isn't something on the floor, and learning stays careful", () => {
  const C = win.Car, w = 160, h = 90, d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4;
    const c = y < 42 ? [209, 185, 95] : ((Math.floor(x / 20) + Math.floor(y / 6)) % 2 ? [126, 126, 118] : [175, 168, 150]); d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; }
  const pal = new Map(), no = new Set();
  for (let k = 0; k < 5; k++) C.floorLearn(d, w, h, pal);
  const lit = C.floorCheck(d, w, h, pal, false, no).lum;
  // its lights: blue blotches in the bottom rows, in the middle
  for (let y = 75; y < h; y++) for (let x = 55; x < 105; x++) { const i = (y * w + x) * 4; d[i] = 40; d[i + 1] = 60; d[i + 2] = 200; }
  const g = C.floorCheck(d, w, h, pal, false, no);
  assert.equal(g.rows, 0, `glow rows: ${g.rows}`); assert.ok(g.pct >= 97, `${g.pct}%`);
  const before = pal.size; C.floorLearn(d, w, h, pal, no, true); assert.equal(pal.size, before, "the glow isn't learned as floor");
  // a dark shoe right under the nose isn't learned once the floor is known
  const rowAt = cm => 0.483 * h + 3.214 * h / cm;
  for (let y = Math.round(rowAt(14)); y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; d[i] = 40; d[i + 1] = 38; d[i + 2] = 35; }
  C.floorLearn(d, w, h, pal, no, true); assert.ok(!pal.has(((40 >> 4) << 8) | ((38 >> 4) << 4) | (35 >> 4)), "careful learning skips it");
  // a dim scene says how bright it is, so the floor check can stand aside
  for (let i = 0; i < d.length; i += 4) { d[i] >>= 2; d[i + 1] >>= 2; d[i + 2] >>= 2; }
  assert.ok(C.floorCheck(d, w, h, pal, false, no).lum < lit * 0.55, "darker than the floor it knows");
});

test("one missed bump forgets 40 colours at most", () => {
  const C = win.Car, w = 160, h = 90, d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < d.length; i += 4) { d[i] = 150; d[i + 1] = 140; d[i + 2] = 120; d[i + 3] = 255; }
  const pal = new Map(), no = new Set(); for (let k = 0; k < 5; k++) C.floorLearn(d, w, h, pal);
  for (let y = 45; y < h; y++) for (let x = 48; x < 112; x++) { const i = (y * w + x) * 4; d[i] = ((x >> 2) * 40) & 255; d[i + 1] = ((y >> 2) * 60) & 255; d[i + 2] = Math.min(d[i], d[i + 1]); }
  assert.equal(C.floorForget(d, w, h, pal, no), 40);
});

test("tile lines: how far off the next one is, and how far it drove", () => {
  const C = win.Car, w = 640, h = 360, T = 30.5;
  // the car's view of a checkerboard floor, the camera `at` cm past a line (the tiles' rows run across the picture)
  const view = at => { const d = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; let c = [209, 185, 95];
      if (y > 0.483 * h + 1) { const Z = 3.214 * h / (y - 0.483 * h), X = (x - w / 2) * Z / (0.435 * w) + T / 2 + 3;
        c = (Math.floor((Z + at) / T) + Math.floor(X / T)) % 2 ? [126, 126, 118] : [175, 168, 150]; }
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; }
    return C.floorLines(d, w, h); };
  const a = view(10), b = view(47);                            // the next line is 20.5 cm off; then it drives 37 cm
  assert.ok(Math.abs(a.lines[0].cm - 20.5) <= 1.5, `first line ${a.lines[0].cm} cm`);
  assert.ok(Math.abs(a.gap - T) <= 4, `tiles ${a.gap} cm apart`);
  assert.ok(Math.abs(C.tileMoved(a.lines[0], b.lines[0], 30) - 37) <= 2, "drove about 37 cm");
  assert.ok(Math.abs(C.tileMoved(b.lines[0], a.lines[0], -40) + 37) <= 2, "and back");
  const f = C.fitRuns([{ ms: 900, cm: 30.5 }, { ms: 1580, cm: 61 }, { ms: 2260, cm: 91.5 }]);
  assert.ok(Math.abs(f.v - 45) <= 2 && Math.abs(f.lag - 220) <= 30, JSON.stringify(f));
});

test("the lens, from his chart photos (Oct 22)", () => {
  const C = win.Car, W = 1280, H = 720;
  // lines that are straight in the room (the baseboard's foot with the car 20 cm off the wall; the floor tape across
  // at 40 cm) come out straight once unbent: within 2.5 px of a line, though they bow by 15 to 60 px in the picture
  for (const pts of [[[10, 416], [90, 423], [160, 429], [240, 434], [1000, 431], [1090, 424], [1160, 419], [1270, 410]],
                     [[80, 496], [230, 513], [390, 524], [550, 527], [790, 520], [950, 509], [1110, 491], [1270, 463]]]) {
    const u = pts.map(([x, y]) => C.unbend(x, y, W, H).map(v => v * W)), n = u.length;
    const mx = u.reduce((s, p) => s + p[0], 0) / n, my = u.reduce((s, p) => s + p[1], 0) / n;
    let sxx = 0, sxy = 0; for (const [x, y] of u) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); }
    const b = sxy / sxx, worst = Math.max(...u.map(([x, y]) => Math.abs(y - my - b * (x - mx)) / Math.hypot(1, b)));
    assert.ok(worst < 2.5, `straight to within ${worst.toFixed(1)} px`);
  }
  // the sheet (27.9 cm wide) at five distances: its width, unbent, says how far off the wall the camera is
  for (const [nose, l, r] of [[10.7, 129, 1129], [20.6, 314, 955], [29.6, 396, 875], [39.4, 450, 819], [50.6, 489, 784]]) {
    const cm = 0.443 * 27.94 / (C.unbend(r, 375, W, H)[0] - C.unbend(l, 375, W, H)[0]);
    assert.ok(Math.abs(cm - (nose + 2.3)) < 0.8, `car ${nose} cm off: camera read ${cm.toFixed(1)} cm off`);
  }
  // bend undoes unbend; the floor ruler stays where the tape put it down the middle; about 117 degrees across
  const [x, y] = C.bend(...C.unbend(1100, 650, W, H), W, H); assert.ok(Math.abs(x - 1100) < 0.01 && Math.abs(y - 650) < 0.01);
  for (const d of [6, 10, 20, 38]) { const got = C.floorAt(0, d, W, H)[1], old = (0.483 + 3.214 / (d + 4.5)) * H; assert.ok(Math.abs(got - old) < 2, `${d} cm: row ${got.toFixed(1)}, the tape's ${old.toFixed(1)}`); }
  const across = 320 / C.pxdeg(); assert.ok(across > 112 && across < 122, `${across.toFixed(0)}° across`);
});

test("the packet table: aims a full-lock turn by whole packets", () => {
  const C = win.Car;
  assert.equal(C.pkFor(true, 10).n, 3, "10 degrees: 3 packets (about 11)");
  assert.equal(C.pkFor(true, 22).n, 4, "22 degrees: 4 packets (about 21)");
  assert.equal(C.pkFor(true, 40).n, 5, "past the table: the biggest step");
  assert.equal(C.pkFor(true, 40, 4).n, 4, "big turns: no bigger than 4 packets");
  for (let i = 0; i < 3; i++) C.pkLearn(true, 175, 15.5);         // (it learns 4 packets turn 15.5 here)
  assert.equal(C.pkDeg(true, 4), 15.5); assert.equal(C.pkFor(true, 15).n, 4);
  assert.equal(C.pkFor(false, 15).n, 3, "backing up keeps its own table");
  C.pkLearn(true, 175, -3); C.pkLearn(true, 175, 90); assert.equal(C.pkDeg(true, 4), 15.5, "nonsense turns aren't kept");
});

test("the room as a compass: how far the car turned", async () => {
  const C = win.Car, w = 320, h = 180; let seed = 11;
  // (each column looks the way the lens from his chart photos says: wider than a straight lens, squeezed at the sides)
  const colAng = Array.from({ length: w }, (_, x) => C.lensAngle(x + 0.5, 0.26 * h, w, h));
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  // a room all round: random furniture edges at headings 0-360, each a block of some brightness
  const things = []; for (let i = 0; i < 70; i++) things.push({ at: rnd() * 360, wide: 3 + rnd() * 12, v: 40 + rnd() * 180, top: 0.05 + rnd() * 0.3 });
  // the car facing `head` degrees (plus: right), moved `fwd` (things spread out from the middle by that factor)
  const view = (head, fwd = 1) => { const d = new Uint8ClampedArray(w * h * 4);
    for (let x = 0; x < w; x++) { const ang = head + Math.atan(Math.tan(colAng[x] * Math.PI / 180) / fwd) * 180 / Math.PI;
      for (let y = 0; y < h; y++) { let v = 120; if (y < 0.48 * h) for (const t of things) { const dd = ((ang - t.at) % 360 + 540) % 360 - 180; if (Math.abs(dd) < t.wide / 2 && y > t.top * h) v = t.v; }
        const i = (y * w + x) * 4; seed = (seed * 1103515245 + 12345) & 0x7fffffff; const nz = (seed % 9) - 4; d[i] = v + nz; d[i + 1] = v + nz; d[i + 2] = v + nz; d[i + 3] = 255; } }
    return C.roomRow(d, w, h); };
  const pxdeg = C.pxdeg(), a = view(0);
  for (const turn of [3, -6, 10]) { const m = C.roomTurn(a, view(turn), 0, 45);
    assert.ok(m.ok, `${turn}°: ${JSON.stringify(m)}`); assert.ok(Math.abs(m.px / pxdeg - turn) <= 1, `${turn}°: read ${(m.px / pxdeg).toFixed(1)}°`); }
  const g = C.roomTurn(a, view(0, 1.15), 0, 45);                // driving straight ahead: spreads out, doesn't turn
  assert.ok(Math.abs(g.px / pxdeg) <= 1.5, `straight read ${(g.px / pxdeg).toFixed(1)}°`);
  const blank = new Uint8ClampedArray(w * h * 4).fill(120); assert.equal(C.roomRow(blank, w, h), null, "a blank wall: nothing to go by");
  // a whole spin, 7 degrees between looks, with a few looks lost on the way: it should count about a full circle
  C.yawFeed.start(); for (let d = 0, i = 0; d <= 360; d += 7, i++) C.yawFeed.step(i % 11 === 5 ? null : view(d));
  const got = C.yawFeed.deg(); C.yawFeed.stop(); assert.ok(Math.abs(got - 357) <= 12, `a spin counted ${got.toFixed(0)}°`);
  // stopped facing a plain wall straight after turning: it mustn't keep counting the turn
  C.yawFeed.start(); for (let d = 0; d <= 40; d += 8) C.yawFeed.step(view(d)); const before = C.yawFeed.deg();
  for (let i = 0; i < 60; i++) C.yawFeed.step(null, false); const drift = C.yawFeed.deg() - before; C.yawFeed.stop();
  assert.ok(Math.abs(drift) < 50, `facing a wall it drifted ${drift.toFixed(0)}°`);
  // parked: two still pictures 20 degrees apart read 20 degrees, whole row against whole row
  const pk = C.parkedTurn(view(0), view(20)); assert.ok(pk.ok && Math.abs(pk.px / pxdeg - 20) <= 1, `parked 20°: ${JSON.stringify(pk)}`);
  // look-alike things (Oct 22, two bottles along a wall): a room that repeats every 60 steps matches nearly as well a
  // repeat off, so the whole-row match isn't clear, but searched near where the move should have left it, it reads true
  { let sd = 3; const ns = () => ((sd = (sd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 0.2;
    const long = Array.from({ length: 400 }, (_, x) => Math.sin(2 * Math.PI * x / 60) + ns());
    const A = Float32Array.from(long.slice(0, 320)), B = Float32Array.from(long.slice(35, 355));
    const wide = C.parkedTurn(A, B), near = C.parkedNear(A, B, 30);
    assert.ok(!wide.ok && near?.ok && Math.abs(near.px - 35) <= 1, `repeating room: wide ${JSON.stringify(wide)}, near ${JSON.stringify(near)}`); }
  // two bottles side by side (Oct 22 11:24): repeats every 25 steps, so even near the guess it's a tie; the peak
  // nearest where the move should have left it wins
  { let sd = 7; const ns = () => ((sd = (sd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 0.2;
    const long = Array.from({ length: 400 }, (_, x) => Math.sin(2 * Math.PI * x / 25) + ns());
    const A = Float32Array.from(long.slice(0, 320)), B = Float32Array.from(long.slice(35, 355)), near = C.parkedNear(A, B, 32);
    assert.ok(near?.ok && Math.abs(near.px - 35) <= 1, `twins side by side: ${JSON.stringify(near)}`); }
  // the circle by counting steps: 13 degrees a step, each step read parked; it should come round at 360
  let head = 0; const circ = await C.circleBySteps(view(0), async () => { const before = view(head); head += 13; const after = view(head), m = C.parkedTurn(before, after, 45); return m.ok ? { row: after, px: m.px } : null; }, () => false);
  assert.ok(circ && Math.abs(circ.px / pxdeg - 360) <= 6, `stepped circle: ${JSON.stringify(circ)} (${circ && (circ.px / pxdeg).toFixed(1)}°)`);
});

test("turning words", async () => {
  car.answered = false; car.wifi = false;
  for (const s of ["turning test", "learn how to turn", "learn your steering", "turn left 45 degrees", "turn right a quarter turn", "do a half turn left"]) assert.match(await say(s), /can't reach the car/, s);
  car.answered = true; car.wifi = true;
});

test("where she is: a spot ahead and to the side, and the way back", () => {
  const C = win.Car, near = (a, b) => Math.abs(a - b) < 0.01;
  let g = C.legTo(-50, 100, { x: 0, y: 0, h: 0 }); assert.ok(near(g.turn, -26.57) && near(g.cm, 111.8), JSON.stringify(g));   // (1 m ahead, 50 cm left)
  const p = { x: 0, y: 0, h: 90 }, sp = C.spotFrom(0, 100, p); assert.ok(near(sp.x, 100) && near(sp.y, 0), "facing right, 1 m ahead is to the start's right");
  g = C.legTo(0, 0, { x: 0, y: 100, h: 0 }); assert.ok(near(Math.abs(g.turn), 180) && near(g.cm, 100), "back home from 1 m ahead: a half turn and 1 m");
  g = C.legTo(0, 0, { x: 0, y: 0, h: 30 }); assert.equal(g.cm, 0, "already there");
});

test("going-to words", async () => {
  car.answered = false; car.wifi = false;
  for (const s of ["go to a spot 1 meter ahead and 50 cm left", "drive 2 feet forward and 1 foot right", "go 50 cm ahead", "car turn around", "car come back to the start", "car go home", "bring the car back"]) assert.match(await say(s), /can't reach the car/, s);
  assert.match(await say("car, start here"), /starting spot/);
  car.answered = true; car.wifi = true;
});

test("speed bubble: full speed with 40 cm clear, none inside 2 cm, brakes when something turns up (self-driving)", () => {
  const C = win.Car, was = C.max; C.max = false;   // (speed 2: about 56 cm/s flat out in the test data)
  assert.equal(C.bubbleSpeed(Infinity), Infinity);
  assert.ok(C.bubbleSpeed(40) > 63, "40 cm clear: faster than its top speed");
  assert.equal(C.bubbleSpeed(2), 0); assert.equal(C.bubbleSpeed(1), 0);
  assert.ok(C.bubbleSpeed(10) < C.bubbleSpeed(20) && C.bubbleSpeed(20) < C.bubbleSpeed(30), "eases down as things get closer");
  assert.equal(C.bubbleCap(40), 1); assert.equal(C.bubbleCap(1.5), 0);
  const c20 = C.bubbleCap(20), c10 = C.bubbleCap(10); assert.ok(c20 > c10 && c10 > 0 && c20 < 1, `${c20} ${c10}`);
  // (what it covers in the delay plus its braking fits before the close circle)
  for (const cm of [8, 15, 25, 35]) { const v = C.bubbleSpeed(cm); assert.ok(Math.abs(v * 0.35 + v * v / 360 - (cm - 2)) < 0.01, `stops in time at ${cm} cm`); }
  const st = C.bubbleState; st.until = 0; st.at = 0;
  let t = 0; for (let i = 0; i < 20; i++) { t += 120; assert.equal(C.bubbleBody({ t: 1, s: 0, ms: 700 }, t, Infinity, false).t, 1); }
  assert.ok(st.v > 50, "up to speed in the open");
  let b = C.bubbleBody({ t: 1, s: 0, ms: 700 }, t += 120, 20, false); assert.equal(b.t, -1, "something at 20 cm at full speed: brakes"); assert.ok(!b.oc && b.ms >= 80, JSON.stringify(b));   // (a burst of reverse)
  assert.equal(C.bubbleBody({ t: 1, s: 0, ms: 700 }, t + 10, 20, false), null, "nothing else while braking");
  st.until = 0; st.v = 60; st.at = t;
  b = C.bubbleBody({ t: 1, s: 0, ms: 700 }, t += 120, 5, false); assert.ok(b.t === -1 && b.oc === true, "something inside the close circle at full speed: full reverse");
  st.until = 0; st.v = 0; st.at = t;
  assert.ok(C.bubbleBody({ t: 1, s: 0, ms: 700 }, t += 120, 1.5, false).stop, "inside 2 cm: no forward");
  C.max = was;
});

test("speed bubble, hand driving: never slowed, only a last-moment brake, no forward at the nose", () => {
  const C = win.Car, was = C.max, st = C.bubbleState; C.max = false; st.until = 0; st.at = 0;
  let t = 0; for (let i = 0; i < 20; i++) { t += 120; assert.equal(C.bubbleBody({ t: 1, s: 0, ms: 700 }, t, Infinity).t, 1); }
  assert.ok(st.v > 50, "up to speed in the open");
  const v = st.v, stop = C.handStop(v); assert.ok(stop > 15 && stop < 25, `stops from ${Math.round(v)} cm/s in ${stop.toFixed(1)} cm`);
  assert.equal(C.bubbleBody({ t: 1, s: 0, ms: 700 }, t += 120, 30).t, 1, "30 cm ahead at full speed: not slowed");
  assert.equal(C.bubbleBody({ t: 0.6, s: 0, ms: 700 }, t += 120, 30).t, 0.6, "easing off: no brake");
  st.v = v; st.at = t; let b = C.bubbleBody({ t: 1, s: 0, ms: 700 }, t += 120, 14); assert.ok(b.t === -1 && !b.oc, "inside its stopping distance: brakes " + JSON.stringify(b));
  assert.equal(C.bubbleBody({ t: 1, s: 0, ms: 700 }, t + 10, 14), null, "nothing else while braking");
  st.until = 0; st.v = 60; st.at = t; b = C.bubbleBody({ t: 1, s: 0, ms: 700 }, t += 120, 4); assert.ok(b.t === -1 && b.oc === true, "something right at the nose at full speed: full reverse");
  st.until = 0; st.v = 0; st.at = t;
  assert.equal(C.bubbleBody({ t: 1, s: 0, ms: 700 }, t += 120, 6).t, 1, "slow, 6 cm away: creeps on");
  assert.ok(C.bubbleBody({ t: 1, s: 0, ms: 700 }, t += 120, 1.5).stop, "nose within 2 cm: no forward");
  st.until = 0; st.v = 0; st.at = 0; C.max = was;
});

test("speed bubble words", async () => {
  assert.match(await say("speed bubble off"), /bubble off/); assert.equal(win.Car.cfg.bubble, 0);
  assert.match(await say("car, turn on the speed bubble"), /bubble on/); assert.equal(win.Car.cfg.bubble, 1);
});

test("kick start: a slow throttle from a stop, or a change of direction, gets a push first", () => {
  const C = win.Car, now = Date.now() + 60000;
  assert.equal(C.needsKick(0.3, now), true, "slow, from a stop");
  assert.equal(C.needsKick(1, now), false, "full throttle needs none");
  assert.equal(C.needsKick(0.7, now), false);
  assert.equal(C.needsKick(0, now), false);
  assert.equal(C.needsKick(-0.4, now), true, "slow back, from a stop");
});

test("kick start words", async () => {
  assert.match(await say("kick start off"), /Kick start off/); assert.equal(win.Car.cfg.kick, 0);
  assert.match(await say("car, turn on the kickstart"), /Kick start on/); assert.equal(win.Car.cfg.kick, 1);
});

test("smart hand driving: corner limit, side nudge, stuck stop", () => {
  const C = win.Car, a = C.assist; C.assistReset(); Object.assign(C.cfg, { hold: 0, corner: 1, nudge: 1 });
  let now = Date.now() + 100000;
  assert.equal(a({ t: 1, s: 1, ms: 700 }, now, false).t, 0.75, "full lock: eased to 75%");
  assert.equal(a({ t: 1, s: 0.3, ms: 700 }, now, false).t, 1, "a gentle turn: full speed");
  C.assistReset(); C.fakeSight(9, 2, 14, now); a({ t: 0.8, s: 0, ms: 700 }, now, false);
  now += 800; C.fakeSight(9, 2, 14, now); const b = a({ t: 0.8, s: 0, ms: 700 }, now, false);
  assert.ok(b.s < 0 && b.s > -0.5, `something close on the right: steers a little left (${b.s})`);
  C.assistReset(); now += 5000; C.fakeSight(9, 5, 5, now); a({ t: 0.8, s: 0, ms: 700 }, now, false);
  now += 1300; C.fakeSight(0.5, 0.2, 0.3, now); assert.ok(!a({ t: 0.8, s: 0, ms: 700 }, now, false).stop, "still for a moment: keeps going");
  now += 1100; C.fakeSight(0.5, 0.2, 0.3, now); assert.ok(a({ t: 0.8, s: 0, ms: 700 }, now, false).stop, "still for a second: stops pushing");
  assert.ok(a({ t: 0.8, s: 0, ms: 700 }, now + 200, false).stop, "and stays stopped that way");
  assert.ok(!a({ t: -0.8, s: 0, ms: 700 }, now + 300, false).stop, "the other way goes");
  C.assistReset(); Object.assign(C.cfg, { corner: 0, nudge: 0 });
});

test("corner limit, side nudge, straight hold and the reverse limit start off", () => {
  for (const k of ["corner", "nudge", "hold", "reverse"]) assert.equal(win.Car.cfg[k], 0, k);
  assert.equal(win.Car.cfg.stuck, 1); assert.equal(win.Car.cfg.bubble, 1);
});

test("tap to go: a point in the picture back to the floor", () => {
  const C = win.Car, W = 1280, H = 720;
  for (const [x, d] of [[0, 30], [-20, 50], [25, 100], [10, 12]]) { const [px, py] = C.floorAt(x, d, W, H), p = C.floorFrom(px, py, W, H);
    assert.ok(Math.abs(p.x - x) < 0.1 && Math.abs(p.d - d) < 0.1, `${x},${d} -> ${JSON.stringify(p)}`); }
  assert.equal(C.floorFrom(W / 2, H * 0.3, W, H), null, "above the horizon: not floor");
});

test("smart driving words", async () => {
  for (const [w, k] of [["stuck stop", "stuck"], ["corner limit", "corner"], ["side nudge", "nudge"], ["straight hold", "hold"]]) {
    assert.match(await say(`${w} off`), / off\./); assert.equal(win.Car.cfg[k], 0, w);
    assert.match(await say(`turn on the ${w}`), / on\./); assert.equal(win.Car.cfg[k], 1, w); }
});

test("reverse limit and auto trim", () => {
  const C = win.Car, a = C.assist, st = C.assistState; C.assistReset(); C.cfg.reverse = 1;
  assert.equal(a({ t: -1, s: 0, ms: 700 }, Date.now() + 200000, false).t, -0.7, "backing up: capped at 70%"); C.cfg.reverse = 0;
  C.assistReset();
  const t0 = C.cfg.trim; st.lastAvg = null;
  st.trimSum = 0.2 * 30; st.trimN = 30; assert.equal(C.autoTrim(), 1); assert.equal(C.cfg.trim, t0 + 2, "kept steering right: trim 2 steps right");
  st.trimSum = 0.3 * 30; st.trimN = 30; assert.equal(C.autoTrim(), 0); assert.equal(C.cfg.trim, t0, "worse: back, and the other way round from now");
  st.trimSum = 0.02 * 30; st.trimN = 30; assert.equal(C.autoTrim(), 0, "close enough: left alone");
  st.trimSum = 0.2 * 5; st.trimN = 5; assert.equal(C.autoTrim(), null, "too short a drive to judge");
  C.cfg.trimSign = 1; C.setTrim(t0);
});

test("reverse limit and auto trim words", async () => {
  assert.match(await say("reverse limit off"), /Reverse limit off\./); assert.equal(win.Car.cfg.reverse, 0);
  assert.match(await say("turn on the reverse limit"), / on\./); assert.equal(win.Car.cfg.reverse, 1);
  assert.match(await say("auto trim off"), /Auto trim off\./); assert.equal(win.Car.cfg.autotrim, 0);
  assert.match(await say("autotrim on"), /Auto trim on\./); assert.equal(win.Car.cfg.autotrim, 1);
});

test("seeking: colours, laser dot, brightest side, tape lines", () => {
  const C = win.Car, w = 96, h = 54;
  assert.equal(C.colorOf(220, 30, 30), "red"); assert.equal(C.colorOf(30, 200, 40), "green"); assert.equal(C.colorOf(30, 60, 220), "blue");
  assert.equal(C.colorOf(230, 210, 40), "yellow"); assert.equal(C.colorOf(240, 240, 235), "white"); assert.equal(C.colorOf(20, 22, 25), "black"); assert.equal(C.colorOf(120, 115, 110), "");
  const pic = (fill = [90, 90, 95]) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { d.set(fill, i * 4); d[i * 4 + 3] = 255; } return d; };
  const put = (d, x, y, c) => { if (x >= 0 && x < w && y >= 0 && y < h) d.set(c, (y * w + x) * 4); };
  // a red dot on the floor 40 cm ahead and 15 cm right: steer right, not there yet; 10 cm ahead: there
  let d = pic(), [x, y] = C.floorAt(15, 40, w, h).map(Math.round); for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) put(d, x + i, y + j, [255, 60, 50]);
  let r = C.seekLook(d, w, h, "laser", "red"); assert.ok(r.found && r.s > 0.1 && !r.arrived, JSON.stringify(r));
  assert.equal(C.seekLook(d, w, h, "laser", "green").found, false, "no green dot");
  d = pic(); [x, y] = C.floorAt(0, 10, w, h).map(Math.round); put(d, x, y, [255, 40, 40]); put(d, x + 1, y, [255, 40, 40]);
  assert.ok(C.seekLook(d, w, h, "laser", "red").arrived, "the dot's right in front: there");
  // the left of the room brighter: steer left; darker: steer right
  d = pic(); for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < 20; xx++) put(d, xx, yy, [230, 230, 230]);
  assert.ok(C.seekLook(d, w, h, "bright").s < -0.3); assert.ok(C.seekLook(d, w, h, "dark").s > -0.1, "dark: not toward the bright side");
  // a blue tape line on the floor 10 cm left of the middle: follow it left; two lines 30 cm apart: aim between them
  const line = (d, xc, c) => { for (let cm = 12; cm <= 34; cm += 0.5) for (const dx of [-1.2, 0, 1.2]) { const p = C.floorAt(xc + dx, cm, w, h).map(Math.round); put(d, p[0], p[1], c); } };
  C.seekState.lastX = null; d = pic(); line(d, -10, [30, 60, 220]);
  r = C.seekLook(d, w, h, "tape", "blue"); assert.ok(r.found && r.s < -0.1 && Math.abs(r.x + 10) < 4, JSON.stringify(r));
  C.seekState.lastX = null; r = C.seekLook(d, w, h, "tape", null); assert.ok(r.found && Math.abs(r.x + 10) < 4, "any tape unlike the floor: " + JSON.stringify(r));
  d = pic(); line(d, -10, [30, 60, 220]); line(d, 20, [30, 60, 220]); C.seekState.gap = null;
  r = C.seekLook(d, w, h, "between", "blue"); assert.ok(r.found && r.s > 0.02 && Math.abs(r.x - 5) < 4, JSON.stringify(r));
  assert.equal(C.seekLook(pic(), w, h, "tape", "blue").found, false, "no tape");
  assert.ok(C.steerTo(10, 30) > 0 && C.steerTo(-10, 30) < 0 && C.steerTo(0, 30) === 0);
  assert.ok(C.wallSteer(5, 7, 1) > 0, "wall on the right too far off: toward it"); assert.ok(C.wallSteer(2, 30, 1) < 0, "too close: away");
});

test("speed bubble: a short picture hiccup keeps the last reading, a long freeze slows it", () => {
  const C = win.Car, now = Date.now(); C.fakeSight(9, 1, 1, now);
  const first = C.clearAhead(now); C.fakeSight(9, 1, 1, now - 800);
  assert.equal(C.clearAhead(now), first === 15 ? 15 : first, "0.8 s without a picture: same as before");
  C.fakeSight(9, 1, 1, now - 2000); assert.equal(C.clearAhead(now), 15, "2 s frozen: careful");
});

test("seeking words", async () => {
  car.answered = false; car.wifi = false;
  for (const s of ["follow the red laser", "chase the laser", "follow the green laser dot", "follow the tape", "follow the blue line", "stay between the lines", "drive the track", "find the brightest spot", "go to the light", "find the darkest spot", "car, hide", "follow the wall on the left", "hug the wall"]) assert.match(await say(s), /can't reach the car/, s);
  car.answered = true; car.wifi = true;
});

test("racing: the start line, lap times, best laps, and her speed learned lap by lap", async () => {
  const C = win.Car, w = 96, h = 54, d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { d.set([90, 90, 95], i * 4); d[i * 4 + 3] = 255; }
  assert.equal(C.startLine(d, w, h, "red"), false);
  for (let cm = 13; cm <= 19; cm += 0.25) for (let x = -40; x <= 40; x += 0.5) { const p = C.floorAt(x, cm, w, h).map(Math.round); if (p[0] >= 0 && p[0] < w && p[1] >= 0 && p[1] < h) d.set([230, 40, 40], (p[1] * w + p[0]) * 4); }
  assert.equal(C.startLine(d, w, h, "red"), true, "red tape across the track");
  assert.equal(C.startLine(d, w, h, null), true, "any tape across the track");
  assert.equal(C.startLine(d, w, h, "blue"), false);
  const st = C.raceState, t0 = Date.now() + 1e6; C.raceOn("you");
  assert.equal(C.raceCross(t0), 0, "the first crossing starts the clock");
  assert.equal(C.raceCross(t0 + 1000), null, "too soon: the same crossing");
  assert.equal(C.raceCross(t0 + 12400), 12.4, "a 12.4 s lap");
  C.raceOn("her"); C.raceCross(t0 + 20000);
  st.lost = 0; const s1 = C.raceCross(t0 + 31000); assert.equal(s1, 11);
  assert.match(C.raceWords(), /I'm winning/);
  st.lost = 5; C.raceCross(t0 + 45000); assert.match(C.raceWords(), /I drive at \d+%/);
  C.raceOff();
});

test("racing words", async () => {
  assert.match(await say("the start line is red"), /start line is red/); assert.equal(win.Car.raceState.start, "red");
  assert.match(await say("the lines are blue"), /lines are blue/); assert.equal(win.Car.raceState.lane, "blue");
  assert.match(await say("best times"), /best lap|No laps/);
  car.answered = false; car.wifi = false;
  for (const s of ["race mode", "time my laps", "your turn", "race the track", "do 5 laps"]) assert.match(await say(s), /can't reach the car/, s);
  car.answered = true; car.wifi = true; win.Car.raceState.start = win.Car.raceState.lane = null;
});

test("speed bubble: easing off the stick in the open coasts, it doesn't brake", () => {
  const C = win.Car, st = C.bubbleState, was = C.max; C.max = false; st.until = 0; st.at = 0;
  let t = Date.now() + 5e6; for (let i = 0; i < 20; i++) { t += 120; C.bubbleBody({ t: 1, s: 0, ms: 700 }, t, Infinity); }
  const b = C.bubbleBody({ t: 0.3, s: 0, ms: 700 }, t += 120, Infinity); assert.equal(b.t, 0.3, "he let off: just the lower throttle");
  C.max = was;
});

test("going-to words in any order", () => {
  const C = win.Car, g = s => JSON.parse(JSON.stringify(C.spotWords(s)));
  assert.deepEqual(g("go forward 1 meter then right 20 cm"), { ahead: 100, right: 20 });
  assert.deepEqual(g("go to a spot 1 meter ahead and 50 cm left"), { ahead: 100, right: -50 });
  assert.deepEqual(g("drive 2 feet forward, 1 foot to the right"), { ahead: 60.96, right: 30.48 });
  assert.deepEqual(g("go 50 cm ahead"), { ahead: 50, right: 0 });
  assert.deepEqual(g("move ahead 30 cm and left 10 cm"), { ahead: 30, right: -10 });
  assert.equal(g("go forward two tiles"), null); assert.equal(g("drive the car forward for two seconds"), null); assert.equal(g("go 50 cm left"), null);
});

test("tile words", async () => {
  car.answered = false; car.wifi = false;
  for (const s of ["tile speed test", "learn your speed on the tiles", "go forward two tiles", "drive one square back", "go back three squares"]) assert.match(await say(s), /can't reach the car/, s);
  car.answered = true; car.wifi = true;
});
