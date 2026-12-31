// The toy car (car.js): its packets match the controller remake's, and it talks to a pretend car on this machine.
import test from "node:test";
import assert from "node:assert/strict";
import dgram from "node:dgram";
import http from "node:http";

process.env.NESSARI_CAR_IP = "127.0.0.1";
process.env.NESSARI_CAR_VIDEO_PORT = String(40000 + Math.floor(Math.random() * 20000));
const car = await import("../car.js");

test("a drive packet is the 16 bytes the car expects", () => {
  // centre, no trim: the controller remake's resting packet
  assert.equal(car.packet(128, 128).toString("hex"), "ca47d500000000006680808000008099");
  const p = car.packet(car.toByte(-1, 127), car.toByte(1, 76), 4);
  assert.equal(p[9], 1); assert.equal(p[10], 204); assert.equal(p[11], 132);
  assert.equal(p[14], p[9] ^ p[10] ^ p[11] ^ p[12] ^ p[13]); assert.equal(p[15], 0x99);
});

test("MAX sends the full range, and extra lock leans the trim only at full turn", () => {
  // speed 3: +/-76; MAX: +/-127 (the stock app's top setting)
  assert.equal(car.packetFor(1, 0, { gear: 3 })[10], 128 + 76);
  assert.equal(car.packetFor(1, 0, { gear: 3, oc: true })[10], 255);
  assert.equal(car.packetFor(-1, 0, { gear: 1, oc: true })[10], 1);
  assert.equal(car.packetFor(0.5, 0, { gear: 2 })[10], 128 + 26);
  // trim 4, extra lock 32: right full lock 128+4+32, left full lock 128+4-32, short of full lock just the trim
  const r = car.packetFor(1, 1, { gear: 3, oc: true, trim: 4, boost: 32 });
  assert.equal(r.toString("hex"), "ca47d5000000000066ffffa40000a499");
  assert.equal(car.packetFor(0.4, -1, { trim: 4, boost: 32 })[11], 100);
  assert.equal(car.packetFor(0.4, -0.9, { trim: 4, boost: 32 })[11], 132);
  assert.equal(car.packetFor(0, 1, { trim: -60, boost: 48 })[11], 116);
  for (const p of [r, car.packetFor(0.4, -1, { trim: 4, boost: 32 })]) assert.equal(p[14], p[9] ^ p[10] ^ p[11] ^ p[12] ^ p[13]);
});

test("MAX lasts only for the command that asks for it; boost and trim are kept within range", () => {
  car.setTrim(0); assert.equal(car.setBoost(99), 48); assert.equal(car.setBoost(-5), 0); car.setBoost(32);
  assert.equal(car.drive(1, 0, 300, 3, true).oc, true);
  assert.equal(car.drive(1, 0, 300).oc, false);
  car.stop(); assert.equal(car.status().oc, false); car.setBoost(0);
});

test("drives a pretend car, stops by itself, then goes quiet", { timeout: 8000 }, async () => {
  const got = { hello: 0, drive: [], trimmed: [] };
  const helloSock = dgram.createSocket("udp4"), ctrl = dgram.createSocket("udp4");
  helloSock.on("message", (m, r) => { got.hello++; helloSock.send(Buffer.from("a88a2100020000000100", "hex"), r.port, r.address); });
  ctrl.on("message", m => { got.drive.push([m[9], m[10], Date.now()]); got.trimmed.push([m[9], m[10], m[11]]); });
  await new Promise(r => helloSock.bind(23459, "127.0.0.1", r));
  await new Promise(r => ctrl.bind(23458, "127.0.0.1", r));
  try {
    const s = await car.check();
    assert.ok(s.answered, "the car's answer to the hello was heard");
    car.drive(1, 0, 300, 3);
    await new Promise(r => setTimeout(r, 200));
    assert.ok(got.drive.some(([st, th]) => st === 128 && th === 128 + 76), "full forward at speed 3");
    car.setBoost(32); car.drive(1, 1, 300, 3, true);
    await new Promise(r => setTimeout(r, 200));
    assert.ok(got.trimmed.some(([st, th, a]) => st === 255 && th === 255 && a === 160), "MAX, full right, trim leaned by the extra lock");
    car.setBoost(0);
    await new Promise(r => setTimeout(r, 1600));
    assert.deepEqual(got.drive.at(-1).slice(0, 2), [128, 128], "it ends on a stop");
    assert.equal(car.status().sending, false, "nothing is sent once it's been still a second");
    const n = got.drive.length; await new Promise(r => setTimeout(r, 300));
    assert.equal(got.drive.length, n);
  } finally { helloSock.close(); ctrl.close(); }
});

test("passes the car's video on whole, starting on a whole picture, and lets go of the port when nobody watches", { timeout: 8000 }, async () => {
  const port = Number(process.env.NESSARI_CAR_VIDEO_PORT);
  const server = http.createServer((req, res) => car.handle(new URL(req.url, "http://x").pathname, req, res, { send: (r, c, b) => { r.writeHead(c); r.end(JSON.stringify(b)); }, readBody: async () => ({}) }));
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const out = dgram.createSocket("udp4");
  // a frame in pieces of up to 1440 bytes with the camera's 32-byte header
  const sendFrame = (fno, buf) => {
    const n = Math.ceil(buf.length / 1440);
    for (let i = 0; i < n; i++) {
      const part = buf.subarray(i * 1440, (i + 1) * 1440), h = Buffer.alloc(32);
      h.writeUInt32LE(0x5aa56cc6, 0); h.writeUInt32LE(buf.length, 4); h.writeUInt32LE(fno, 8);
      h.writeUInt16LE(n, 20); h.writeUInt16LE(i, 22); h.writeUInt32LE(i * 1440, 24); h.writeUInt32LE(part.length, 28);
      out.send(Buffer.concat([h, part]), port, "127.0.0.1");
    }
  };
  const delta = Buffer.concat([Buffer.from([0, 0, 0, 1, 0x41]), Buffer.alloc(2000, 7)]);
  const key = Buffer.concat([Buffer.from([0, 0, 0, 1, 0x67, 0x42, 0, 0x1f]), Buffer.from([0, 0, 0, 1, 0x65]), Buffer.alloc(3000, 9)]);
  try {
    const ac = new AbortController();
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/car/video`, { signal: ac.signal });
    const rd = r.body.getReader();
    await new Promise(r => setTimeout(r, 200));
    assert.equal(car.status().video, "waiting");
    sendFrame(1, delta);                         // a change before any whole picture: not passed on
    sendFrame(2, key); sendFrame(3, delta);
    let got = Buffer.alloc(0);
    while (got.length < 5 + key.length + 5 + delta.length) { const { value } = await rd.read(); got = Buffer.concat([got, Buffer.from(value)]); }
    assert.equal(got.readUInt32BE(0), key.length); assert.equal(got[4], 1);
    assert.ok(got.subarray(5, 5 + key.length).equals(key), "the whole picture, joined in order");
    assert.equal(got.readUInt32BE(5 + key.length), delta.length); assert.equal(got[5 + key.length + 4], 0);
    assert.equal(car.status().video, "live");
    ac.abort(); await new Promise(r => setTimeout(r, 3400));
    assert.equal(car.status().video, "off");
    const probe = dgram.createSocket("udp4");          // the port is free again
    await new Promise((ok, bad) => { probe.once("error", bad); probe.bind(port, "127.0.0.1", ok); });
    probe.close();
  } finally { out.close(); server.close(); }
});

test("holds the video port alone; while another controller has it the status says busy, and it takes the port once free", { timeout: 10000 }, async () => {
  const port = Number(process.env.NESSARI_CAR_VIDEO_PORT);
  const other = dgram.createSocket("udp4");          // the FPV Car app or the Termux controller, holding the port
  await new Promise(r => other.bind(port, r));
  const server = http.createServer((req, res) => car.handle(new URL(req.url, "http://x").pathname, req, res, { send: (r, c, b) => { r.writeHead(c); r.end(JSON.stringify(b)); }, readBody: async () => ({}) }));
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const ac = new AbortController();
  try {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/car/video`, { signal: ac.signal });
    const rd = r.body.getReader(); rd.read().catch(() => {});
    await new Promise(r => setTimeout(r, 300));
    assert.equal(car.status().video, "busy");
    other.close();
    await new Promise(r => setTimeout(r, 2600));
    assert.equal(car.status().video, "waiting", "it took the port once the other let go");
    const probe = dgram.createSocket("udp4");          // and holds it alone
    await assert.rejects(new Promise((ok, bad) => { probe.once("error", bad); probe.bind(port, ok); }));
    try { probe.close(); } catch {}
  } finally { ac.abort(); await new Promise(r => setTimeout(r, 3400)); server.close(); }
  assert.equal(car.status().video, "off");
});
