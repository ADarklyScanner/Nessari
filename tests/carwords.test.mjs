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
  assert.match(await say("look through the car"), /can.t see through the car.s camera myself, but you can/);
});

test("no car, no driving", async () => {
  car = { wifi: false, answered: false, gear: 2, trim: 0 }; sent.length = 0;
  assert.match(await say("car left"), /can't reach the car.*mobile data/);
  assert.match(await say("explore"), /can't reach the car/);
  assert.match(await say("go find the door"), /can't reach the car/);
  assert.equal(drives().length, 0);
});
