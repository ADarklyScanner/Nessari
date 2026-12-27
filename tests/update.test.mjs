// Her Update button: it only starts when there is something newer, and only once.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { update } from "../update.js";

test("update: says current, then starts once when there is newer code", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "up-"));
  fs.mkdirSync(path.join(dir, "data", "logs"), { recursive: true });
  const script = word => fs.writeFileSync(path.join(dir, "robot-button.sh"), `[ "$1" = check ] && { echo ${word}; exit 0; }\necho ran >> "${dir}/ran"\n`);
  script("current");
  assert.deepEqual(await update(dir), { state: "current" });
  script("new");
  assert.deepEqual(await update(dir), { state: "updating" });
  assert.deepEqual(await update(dir), { state: "updating" });
  await new Promise(r => setTimeout(r, 1000));
  assert.equal(fs.readFileSync(path.join(dir, "ran"), "utf8"), "ran\n");
});
