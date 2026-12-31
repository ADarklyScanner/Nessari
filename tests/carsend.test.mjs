// Hand driving (public/car.js C.send): a held stick keeps the car going with no gaps, even when her server answers
// slowly, and letting go stops it at once. Before v1.20 a held stick was re-sent every 250 ms with commands that
// lasted 400 ms, and a timer firing a hair early skipped a send, so the car cut out every half second.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const sent = [], timers = new Set();
let delay = 0;
const fetch = async (url, o = {}) => {
  sent.push([url.replace("/api/car/", ""), o.body ? JSON.parse(o.body) : {}, Date.now()]);
  await new Promise(r => setTimeout(r, delay));
  return { json: async () => ({ wifi: true, answered: true, gear: 2, trim: 0 }) };
};
const win = {}; win.window = win;
const ctx = vm.createContext({ window: win, fetch, document: { querySelector: () => null, querySelectorAll: () => [] }, settings: {}, console, setTimeout,
  setInterval: (f, ms) => { const id = setInterval(f, ms); timers.add(id); return id; }, clearInterval: id => { clearInterval(id); timers.delete(id); },
  transcriptLine() {}, speak: async () => {}, logEvent() {}, canSpeakUp: () => true, Math, Date, JSON, Promise });
vm.runInContext(fs.readFileSync(new URL("../public/car.js", import.meta.url), "utf8"), ctx);
const C = win.Car, wait = ms => new Promise(r => setTimeout(r, ms));

async function hold(ms) {
  sent.length = 0;
  const end = Date.now() + ms;
  while (Date.now() < end) { C.send(0.8, 0.1); await wait(16); }   // a finger held still, read every frame
  C.send(0, 0); await wait(50);
  const drives = sent.filter(x => x[0] === "drive");
  const gaps = drives.slice(1).map((d, i) => d[2] - drives[i][2]);
  return { drives, worst: Math.max(...gaps), lastIsStop: sent.at(-1)[0] === "stop" };
}

test("a held stick is sent on a steady beat, well inside how long each command lasts", async () => {
  delay = 5;
  const { drives, worst, lastIsStop } = await hold(1500);
  assert.ok(drives.length >= 10, `${drives.length} sends in 1.5 s`);
  assert.ok(worst < 250, `longest gap ${worst} ms`);
  assert.ok(drives.filter(d => !(Math.abs(d[1].t) === 1 && d[1].ms === 120)).every(d => d[1].ms >= 600), "each command outlasts the gap (but the kick start, followed at once by the real one)");
  assert.ok(lastIsStop, "letting go stops it");
});

test("a slow server: no pile-up, and still no gap the car notices", async () => {
  delay = 300;
  const { drives, worst } = await hold(1500);
  assert.ok(drives.length <= 12, `${drives.length} sends: not piling up`);
  assert.ok(worst < 600, `longest gap ${worst} ms, commands last ${drives[0][1].ms} ms`);
  await wait(400);
});

test.after(() => { for (const id of timers) clearInterval(id); });
