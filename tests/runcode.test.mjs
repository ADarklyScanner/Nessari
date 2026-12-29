import test from "node:test";
import assert from "node:assert/strict";
import { run } from "../runcode.js";

test("she gets back exactly what her code prints", async () => {
  const r = await run("console.log(2 + 2)");
  assert.equal(r.ok, true);
  assert.equal(r.text.trim(), "4");
});
test("a real mistake in her code comes back as a real error, not a crash of the asking", async () => {
  const r = await run("JSON.parse('not json')");
  assert.equal(r.ok, false);
  assert.match(r.text, /^Error:/);
});
test("code that never finishes is stopped, not left running forever", async () => {
  const r = await run("while (true) {}", { timeoutMs: 300 });
  assert.equal(r.ok, false);
  assert.match(r.text, /too long/);
});
test("nothing outside her own throwaway folder is reachable by name", async () => {
  const r = await run("const fs=require('fs'); console.log(fs.readdirSync('.').length)");
  assert.equal(r.ok, true);
  assert.equal(r.text.trim(), "1");   // only script.js itself is in her sandbox folder
});
