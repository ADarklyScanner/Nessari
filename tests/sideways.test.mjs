// Turned sideways, the phone's taps go by 2340x1080, not the 1080x2340 "wm size" says (v2.17).
import test from "node:test";
import assert from "node:assert/strict";
import { screenFrom } from "../phone.js";

test("upright, the screen is as wm size says", () => {
  assert.deepEqual(screenFrom("Physical size: 1080x2340\nmCurrentRotation=ROTATION_0\nSurfaceOrientation: 0"), { w: 1080, h: 2340 });
  assert.deepEqual(screenFrom("Physical size: 1080x2340"), { w: 1080, h: 2340 });
});
test("turned sideways either way, width and height swap", () => {
  assert.deepEqual(screenFrom("Physical size: 1080x2340\nmCurrentRotation=ROTATION_90"), { w: 2340, h: 1080 });
  assert.deepEqual(screenFrom("Physical size: 1080x2340\nSurfaceOrientation: 3"), { w: 2340, h: 1080 });
  assert.deepEqual(screenFrom('1080x2340 rotation="1"'), { w: 2340, h: 1080 });
  assert.deepEqual(screenFrom('2340x1080 rotation="0"'), { w: 1080, h: 2340 });   // (back upright after a sideways look)
});
test("an override size wins over the physical one", () => {
  assert.deepEqual(screenFrom("Physical size: 1080x2340\nOverride size: 720x1560\nmCurrentRotation=ROTATION_270"), { w: 1560, h: 720 });
});
test("nothing readable leaves the last size alone", () => assert.equal(screenFrom("error: no devices"), null));
