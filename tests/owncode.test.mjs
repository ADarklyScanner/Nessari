import test from "node:test"; import assert from "node:assert/strict"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { lookUp } from "../owncode.js";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
test("she finds the part of her code a question is about", async () => {
  assert.match(await lookUp(ROOT, "how do your cooling fans work"), /cooling fans/);
  assert.match(await lookUp(ROOT, "how does your code grade a brain"), /brain/i);
  assert.match(await lookUp(ROOT, "how do you decide your mood"), /her mood: worked out here/);
  assert.equal(await lookUp(ROOT, "how do you"), "");
  assert.ok((await lookUp(ROOT, "straw", 200)).length < 320);
});
