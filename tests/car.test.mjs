// The toy car (car.js): its packets match the controller remake's, and it talks to a pretend car on this machine.
import test from "node:test";
import assert from "node:assert/strict";
import dgram from "node:dgram";

process.env.NESSARI_CAR_IP = "127.0.0.1";
const car = await import("../car.js");

test("a drive packet is the 16 bytes the car expects", () => {
  // centre, no trim: the controller remake's resting packet
  assert.equal(car.packet(128, 128).toString("hex"), "ca47d500000000006680808000008099");
  const p = car.packet(car.toByte(-1, 127), car.toByte(1, 76), 4);
  assert.equal(p[9], 1); assert.equal(p[10], 204); assert.equal(p[11], 132);
  assert.equal(p[14], p[9] ^ p[10] ^ p[11] ^ p[12] ^ p[13]); assert.equal(p[15], 0x99);
});

test("drives a pretend car, stops by itself, then goes quiet", { timeout: 8000 }, async () => {
  const got = { hello: 0, drive: [] };
  const helloSock = dgram.createSocket("udp4"), ctrl = dgram.createSocket("udp4");
  helloSock.on("message", (m, r) => { got.hello++; helloSock.send(Buffer.from("a88a2100020000000100", "hex"), r.port, r.address); });
  ctrl.on("message", m => got.drive.push([m[9], m[10], Date.now()]));
  await new Promise(r => helloSock.bind(23459, "127.0.0.1", r));
  await new Promise(r => ctrl.bind(23458, "127.0.0.1", r));
  try {
    const s = await car.check();
    assert.ok(s.answered, "the car's answer to the hello was heard");
    car.drive(1, 0, 300, 3);
    await new Promise(r => setTimeout(r, 200));
    assert.ok(got.drive.some(([st, th]) => st === 128 && th === 128 + 76), "full forward at speed 3");
    await new Promise(r => setTimeout(r, 1600));
    assert.deepEqual(got.drive.at(-1).slice(0, 2), [128, 128], "it ends on a stop");
    assert.equal(car.status().sending, false, "nothing is sent once it's been still a second");
    const n = got.drive.length; await new Promise(r => setTimeout(r, 300));
    assert.equal(got.drive.length, n);
  } finally { helloSock.close(); ctrl.close(); }
});
