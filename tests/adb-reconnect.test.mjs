// Her phone controls after a restart (v2.17): what she says when they can't be reached, and where she looks.
import test from "node:test";
import assert from "node:assert/strict";
import { whyNoAdb } from "../phone.js";
import { ownAddresses } from "../adb-find.js";

test("Termux closed is not 'pair me again'", () => {
  assert.match(whyNoAdb({ serial: null, seen: false, termux: false }), /Termux is closed/);
  assert.doesNotMatch(whyNoAdb({ serial: null, seen: false, termux: false }), /robot-dedicate|pair again/);
  assert.match(whyNoAdb({ serial: null, seen: true, refused: "failed to authenticate to 127.0.0.1:41739" }), /pair again/);
  assert.match(whyNoAdb({ serial: null, seen: true, refused: "failed to connect to 127.0.0.1:41739: Connection refused" }), /still paired/);
  assert.match(whyNoAdb({ serial: null, seen: false }), /Wi-Fi or the hotspot/);
});

test("Wireless debugging is also looked for at the phone's own Wi-Fi address", () => {
  const ifs = { lo: [{ family: "IPv4", address: "127.0.0.1", internal: true }], wlan0: [{ family: "IPv4", address: "10.235.246.159", internal: false }, { family: "IPv6", address: "fe80::1", internal: false }], rmnet_data0: [{ family: "IPv4", address: "100.64.1.2", internal: false }] };
  assert.deepEqual(ownAddresses(ifs), ["10.235.246.159"]);
});
