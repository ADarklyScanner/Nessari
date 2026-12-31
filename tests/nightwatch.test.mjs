import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, webcrypto } from "node:crypto";

if (!globalThis.crypto) globalThis.crypto = webcrypto;
await import("../public/nightwatch.js");
const NW = globalThis.NightWatch;

test("Night Watch signing matches HMAC-SHA256", async () => {
  assert.equal(await NW.sign("k", "a\nb"), createHmac("sha256", "k").update("a\nb").digest("hex"));
});
test("Night Watch state is what she is really doing", () => {
  assert.equal(NW.state({ busy: true, talking: true, listening: true }), "talking");
  assert.equal(NW.state({ busy: true, talking: false, listening: true }), "thinking");
  assert.equal(NW.state({ busy: false, talking: false, listening: true }), "listening");
  assert.equal(NW.state({ busy: false, talking: false, listening: false }), "idle");
});
