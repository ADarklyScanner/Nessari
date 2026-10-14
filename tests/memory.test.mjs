// Less memory: the brain's working space, and her eyes' models loaded only when a look asks for them.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { leanOpts } from "../brainhost.js";

test("the brain is started with the lean options its program knows", () => {
  const now = "-ub, --ubatch-size N  physical maximum batch size\n-fa, --flash-attn [on|off|auto]  set Flash Attention use\n-ctk, --cache-type-k TYPE\n-ctv, --cache-type-v TYPE\n";
  assert.deepEqual(leanOpts(now), ["-ub", "256", "-fa", "on", "-ctk", "q8_0", "-ctv", "q8_0"]);
  const older = "-ub, --ubatch-size N\n-fa, --flash-attn  enable Flash Attention (default: disabled)\n-ctk, --cache-type-k TYPE  (default: f16)\n-ctv, --cache-type-v TYPE\n";
  assert.deepEqual(leanOpts(older), ["-ub", "256", "-fa", "-ctk", "q8_0", "-ctv", "q8_0"]);
  // without flash attention an 8-bit store can't be used, so it isn't asked for
  assert.deepEqual(leanOpts("-ub, --ubatch-size N\n-ctk, --cache-type-k TYPE\n-ctv, --cache-type-v TYPE\n"), ["-ub", "256"]);
  assert.deepEqual(leanOpts("usage"), []);
});

// A stand-in for MediaPipe's vision engine: counts what is made and closed.
const vendor = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/vendor");
const made = [], closed = [];
globalThis.__mp = { made, closed };
fs.mkdirSync(path.join(vendor, "mediapipe"), { recursive: true });
fs.writeFileSync(path.join(vendor, "mediapipe/vision_bundle.mjs"), `
const { made, closed } = globalThis.__mp;
const task = name => ({ createFromOptions: async (f, o) => { made.push(name); return { name, close() { closed.push(name); },
  detectForVideo: () => ({}), recognizeForVideo: () => ({}), embed: () => ({ embeddings: [{ floatEmbedding: [1, 2] }] }) }; } });
export const FilesetResolver = { forVisionTasks: async () => ({}) };
export const FaceLandmarker = task("face"), GestureRecognizer = task("hand"), ObjectDetector = task("obj"), PoseLandmarker = task("pose"), ImageEmbedder = task("embed");
`);
after(() => fs.rmSync(vendor, { recursive: true, force: true }));

test("her eyes load faces at once and the rest when a look asks, and let them go when nobody asks", async () => {
  const C = await import("../public/perception-common.js");
  const t = await C.makeVisionTasks(true);
  assert.deepEqual(made, ["face"]);
  assert.deepEqual(C.haveTasks(t), { face: true, hand: true, obj: true, pose: true, embed: true });

  C.detect(t, {}, 1, { face: true, hand: true }, 480, 640);        // asks for hands: they start loading, this look goes without
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(made, ["face", "hand"]);
  assert.ok(t.hand);
  const out = C.detect(t, {}, 2, { face: true, hand: true }, 480, 640);
  assert.ok(out.hand, "loaded, so the next look has it");

  assert.ok(await C.ensure(t, "embed"), "a one-off use loads it and waits for it");
  assert.deepEqual(made, ["face", "hand", "embed"]);

  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 6 * 60000;                          // six minutes later, nobody about: faces only
    C.detect(t, {}, 3, { face: true }, 480, 640);
    assert.deepEqual(closed.sort(), ["embed", "hand"]);
    assert.equal(t.hand, null); assert.ok(t.face);
    assert.deepEqual(C.haveTasks(t), { face: true, hand: true, obj: true, pose: true, embed: true }, "still there to load again");
  } finally { Date.now = realNow; }
});
