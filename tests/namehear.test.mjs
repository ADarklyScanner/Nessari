// Her name, however his phone writes it (public/namehear.js, v2.17).
import test from "node:test";
import assert from "node:assert/strict";
await import("../public/namehear.js");
const N = globalThis.NameHear;

test("her name the ways his phone writes it, and not the words that only look like it", () => {
  for (const t of ["Nessari what time is it", "nasari flashlight on", "Hey necessary, flashlight on", "okay nessary louder", "Nazari", "ness ari open maps", "Nasa ray louder", "what time is it, Nessari?"])
    assert.ok(N.says(t), t);
  for (const t of ["is that necessary", "nursery rhymes", "Nissan", "the nasty one", "Missouri", "nice sorry about that", "a sorry"])
    assert.ok(!N.says(t), t);
  assert.ok(N.says("Nestor e turn off wifi", { heardAs: "nestor e" }), "a spelling he taught her");
  assert.ok(!N.says("guess what", { name: "Gus" }) && !N.says("goes on", { name: "Gus" }) && N.says("Gus, hi", { name: "Gus" }), "a short name only as it is");
});

test("her name taken off what he said, front or back", () => {
  assert.equal(N.strip("Hey necessary, flashlight on"), "flashlight on");
  assert.equal(N.strip("Nasari: turn off Wi-Fi."), "turn off Wi-Fi.");
  assert.equal(N.strip("what time is it, Nessari?"), "what time is it");
  assert.equal(N.strip("is that necessary"), "is that necessary");
});
