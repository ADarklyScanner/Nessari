// Her vision's plain helpers (public/perception-common.js), without a browser or the vision engine.
import test from "node:test";
import assert from "node:assert/strict";
import { vecOf } from "../public/perception-common.js";

test("a scene-memory picture's numbers come out signed, as the engine meant them", () => {
  assert.deepEqual(vecOf({ quantizedEmbedding: new Uint8Array([255, 1, 128, 0]) }), [-1, 1, -128, 0]);
  assert.deepEqual(vecOf({ floatEmbedding: new Float32Array([0.5, -0.25]) }), [0.5, -0.25]);
  assert.deepEqual(vecOf(null), []);
});
