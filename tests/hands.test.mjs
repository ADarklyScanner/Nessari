// Hands-free (hands.js): what he says to "Ask Nessari" from any screen, as something her app can do.
import test from "node:test";
import assert from "node:assert/strict";
import { parse, handle } from "../hands.js";

test("the phone's own things, said the ways he'd say them", () => {
  assert.deepEqual(parse("Flashlight on."), { act: "torch", on: true });
  assert.deepEqual(parse("Hey Nessari, turn off the flashlight please"), { act: "torch", on: false });
  assert.deepEqual(parse("torch"), { act: "torch", on: null });
  assert.equal(parse("louder").dir, "up"); assert.equal(parse("turn the volume down").dir, "down"); assert.equal(parse("mute the phone").dir, "mute");
  assert.equal(parse("how's my battery?").act, "battery");
  assert.equal(parse("what time is it").act, "time");
  assert.equal(parse("go home").act, "home");
  assert.deepEqual(parse("open Organic Maps"), { act: "open", app: "organic maps", text: "open Organic Maps" });
});

test("calls: his last missed call, or who it was", () => {
  for (const t of ["call back my last missed call", "Call my missed call back", "return the missed call", "call them back", "call back whoever called me"])
    assert.equal(parse(t).act, "call_missed", t);
  assert.equal(parse("who called me?").act, "missed_who");
  assert.equal(parse("redial").act, "call_last");
  assert.equal(parse("call mom").act, "her", "anyone else by name is left to her");
});

test("the switches are done by her phone controls; anything else goes to her", async () => {
  assert.deepEqual(parse("battery saver on"), { act: "switch", what: "battery saver", to: "on" });
  assert.deepEqual(parse("turn off wifi"), { act: "switch", what: "wifi", to: "off" });
  assert.equal(parse("close all apps").act, "close_apps");
  assert.deepEqual(parse("start a trip called Red Rock"), { act: "her", text: "start a trip called Red Rock" }, "(\"start\" opens no app: it starts too many other things)");
  assert.deepEqual(parse("what should I make for dinner?"), { act: "her", text: "what should I make for dinner?" });
  assert.equal(parse("  ").act, "none");

  const calls = [];
  const direct = async (what, a) => { calls.push([what, a]); return what === "set" ? "Battery saver is on." : "FAILED: no phone controls"; };
  const ask = async text => { let out; await handle("/api/hands", { method: "POST" }, {}, { send: (_r, _s, b) => (out = b), readBody: async () => ({ text }), direct }); return out; };
  assert.deepEqual(await ask("battery saver on"), { act: "said", said: "Battery saver is on.", did: { act: "switch", what: "battery saver", to: "on" } });
  assert.equal((await ask("close all apps")).said, "No phone controls");
  assert.deepEqual(await ask("flashlight on"), { act: "torch", on: true }, "her app does the flashlight itself");
  assert.equal(calls.length, 2);
  assert.equal(await handle("/api/hands", { method: "GET" }, {}, {}), false);
});

test("her name however the recognizer wrote it comes off first (v2.17)", () => {
  assert.deepEqual(parse("Necessary, flashlight on"), { act: "torch", on: true });
  assert.deepEqual(parse("Hey Nasari turn off the flashlight"), { act: "torch", on: false });
  assert.equal(parse("what time is it Nessari").act, "time");
  assert.equal(parse("is that necessary").act, "her");
});
