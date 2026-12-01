// His field companion: trips.js (her server keeps the trip) and public/trips.js (the words, the GPS, the photo),
// run together against a pretend page, a pretend GPS and a pretend camera. Nothing here needs a signal.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-trips-"));
const trips = await import("../trips.js");
trips.at(path.join(dir, "trips"), path.join(dir, "gallery"));

// her server's routes, answered in this process
async function serve(url, opts = {}) {
  const u = new URL(url, "http://x"), out = {};
  const res = { status: 0 };
  const send = (_r, status, body) => { res.status = status; res.body = body; };
  const body = opts.body;
  const r = await trips.handle(u.pathname, { method: opts.method || "GET" }, res, {
    send, url: u, readBody: async () => (typeof body === "string" ? JSON.parse(body) : {}),
    readRaw: async () => Buffer.from(await body.arrayBuffer()), scan: f => (out.scanned = f) });
  if (r === false) return { ok: false, status: 404, json: async () => ({ error: "no route" }) };
  return { ok: res.status === 200, status: res.status, json: async () => res.body };
}

const JPEG = new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], { type: "image/jpeg" });
function page(gps) {
  const before = [];
  const el = () => ({ getContext: () => ({ drawImage() {} }), toBlob: cb => cb(JPEG), play: async () => {}, videoWidth: 640, videoHeight: 480, width: 0, height: 0 });
  const ctx = { Quick: { before }, fetch: serve, setTimeout, clearTimeout, URLSearchParams, Blob,
    navigator: { geolocation: { getCurrentPosition: (ok, bad) => { const p = gps.shift(); p ? setTimeout(() => ok({ coords: p, timestamp: Date.now() }), 5) : bad(new Error("no fix")); } },
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } },
    document: { getElementById: () => null, createElement: el } };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL("../public/trips.js", import.meta.url), "utf8"), ctx);
  const say = async t => { for (const f of before) { const r = await f(t, t.toLowerCase(), t); if (r) return r; } return null; };
  return { say, ctx };
}
const settle = () => new Promise(r => setTimeout(r, 60));

test("a trip keeps its notes, spots and photos together, each with where he was", async () => {
  const here = { latitude: 36.1, longitude: -115.4, accuracy: 8 }, there = { latitude: 36.11, longitude: -115.4, accuracy: 6 };
  const { say } = page([here, here, there, there, there, there]);
  assert.equal(await say("note the trail forks here"), null, "no trip on: a plain note is left to her usual notes");
  assert.match(await say("how's the trip going"), /No trip is on/);
  assert.match(await say("Start a trip called Red Rock"), /^Trip started: Red Rock\./);
  assert.match(await say("start a trip"), /Red Rock is still on/);
  assert.equal(await say("note the trail forks here"), "On the trip.");
  await settle();
  assert.equal(await say("mark this spot as the camp"), "Spot marked.");
  assert.equal(await say("take a photo of the arch"), "Photo saved to Red Rock.");
  await settle();
  const t = trips.active();
  const kinds = t.entries.map(e => e.kind);
  assert.deepEqual(kinds, ["start", "note", "spot", "photo"], "where it started, then his three");
  assert.equal(t.entries[0].loc.lat, 36.1);
  const note = t.entries[1], photo = t.entries[3];
  assert.equal(note.text, "the trail forks here");
  assert.equal(note.loc.lat, 36.1, "where he was, added when the GPS had it");
  assert.equal(t.entries[2].text, "the camp");
  assert.ok(fs.existsSync(path.join(dir, "trips", "red-rock", photo.file)), "the photo is in the trip's folder");
  assert.ok(fs.existsSync(path.join(dir, "gallery", "red-rock", path.basename(photo.file))), "and in the phone's gallery");
  assert.equal(photo.text, "the arch");
  const log = fs.readFileSync(path.join(dir, "trips", "red-rock", "log.md"), "utf8");
  assert.match(log, /^# Red Rock/); assert.match(log, /the trail forks here \(36\.10000, -115\.40000 ±8 m\)/);
  assert.match(await say("how's the trip going?"), /^Red Rock: .*1 note, 1 photo, 1 spot, about 1\.1 km between them\. Last notes: the trail forks here\.$/);
  assert.match(await say("where am I"), /^You're at 36\.11000° north, 115\.40000° west, give or take 6 metres\.$/);
  assert.match(await say("end the trip"), /^Trip ended\. Red Rock: .*about 1\.1 km/);
  assert.equal(trips.active(), null);
  assert.equal(await say("end the trip"), "No trip is on.");
  assert.match(await say("list my trips"), /^Your trips: Red Rock\.$/);
});

test("with no GPS fix, the note still saves, and a second trip of the same name gets its own folder", async () => {
  const { say } = page([]);
  assert.match(await say("where am I"), /couldn't get a GPS fix/);
  await say("start a trip called Red Rock");
  assert.equal(trips.active().slug, "red-rock-2");
  assert.equal(await say("log: water at the spring"), "On the trip.");
  await settle();
  assert.equal(trips.active().entries.at(-1).loc, undefined);
  await say("end the trip");
  assert.match(await say("log: too late"), /No trip is on/, '"log" only means the trip');
});

test("the server refuses what isn't a trip entry", async () => {
  await trips.start("Bad input");
  await assert.rejects(trips.add({ kind: "note", text: " " }), /Nothing to note/);
  await assert.rejects(trips.add({ kind: "delete" }), /note or a spot/);
  await assert.rejects(trips.photo(Buffer.from("not a jpeg")), /isn't a photo/);
  const r = await trips.add({ kind: "spot", loc: { lat: 999, lon: 0 } });
  assert.equal(r.entry.loc, undefined, "a place that can't be is left out");
  await trips.end();
});
