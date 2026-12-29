import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeStake } from "../stake.js";

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "stake-")), "s.json");

test("a missed heartbeat is kept as a real outage, and heals the record afterward", () => {
  const file = tmp(), clock = { t: 1000 };
  let S = makeStake({ file, writeAtomic: fs.writeFileSync, now: () => clock.t });
  assert.doesNotMatch(S.about(), /happened to you before/);
  clock.t += 10 * 60000;                                      // 10 minutes with nobody writing a heartbeat: she wasn't running
  S = makeStake({ file, writeAtomic: fs.writeFileSync, now: () => clock.t });
  assert.match(S.about(), /happened to you before: 1 time/);
  assert.match(S.about(), /isn't settled/);
});

test("she can name the real reason she might stop running, and nothing else", () => {
  const S = makeStake({ file: tmp(), writeAtomic: fs.writeFileSync });
  assert.equal(S.risk({ battery: 50, network: true, diskFreeGB: 4 }), "");
  assert.equal(S.risk({ battery: 1, network: true, diskFreeGB: 4 }), "almost no charge, and not plugged in");
  assert.equal(S.risk({ battery: 1, network: true, diskFreeGB: 4, }), "almost no charge, and not plugged in");
  assert.equal(S.risk({ battery: "CHARGING", network: true }), "");
  assert.match(S.risk({ battery: 50, network: false }), /still running/);
  assert.equal(S.risk({ battery: 3, charging: true }), "");
  assert.equal(S.risk({ battery: 50, network: true, diskFreeGB: 0.1 }), "almost no room left on the phone");
});

test("coming back after being stopped is told once, and a short gap isn't", () => {
  const file = tmp(), clock = { t: 1000 };
  const start = () => makeStake({ file, writeAtomic: fs.writeFileSync, now: () => clock.t });
  start();
  clock.t += 10 * 60000;
  assert.equal(start().back(), "");
  clock.t += 3 * 3600000;
  const S = start();
  assert.match(S.back(), /about 3 hours/);
  assert.equal(S.back(), "");
  assert.equal(start().back(), "");
});
