// Every way into her server. Three things are held to account here:
//   1. Nothing is missing: every route her code answers is in tests/routes.table.json (or has its own test below), and the
//      table names no route that is gone. Add a route and this fails until you run `node tests/support/gen-route-table.mjs`.
//   2. Nothing has changed without being meant: each route is asked every way (each method; no body, {}, broken JSON, plain
//      text) in each way her server runs (on its own, as Nessari Solo, inside her app) and must answer as the table says.
//   3. The ones that matter work: files, settings, logs, the new look, the remote page, her music, running code, updating.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startRobot } from "./support/harness.mjs";
import { routes, ROOT } from "./support/inventory.mjs";
import { ask } from "./support/route-probe.mjs";
import { SPECIAL, OPEN, MODES } from "./support/route-special.mjs";
import { keyFile } from "../guard.js";

const TABLE = JSON.parse(fs.readFileSync(path.join(ROOT, "tests", "routes.table.json"), "utf8"));
const CODE = routes().filter(r => !r.prefix || r.route === "/api/solo");

test("every route her code answers is in the table, or has a test of its own", () => {
  const inTable = new Set(TABLE.map(r => r[1]));
  const missing = CODE.map(r => r.route).filter(r => !inTable.has(r) && !SPECIAL.has(r));
  assert.deepEqual(missing, [], "not in tests/routes.table.json: run `node tests/support/gen-route-table.mjs`, read the diff, and keep it if it's what you meant");
});

test("the table names no route that is gone", () => {
  const code = new Set(CODE.map(r => r.route));
  const gone = [...new Set(TABLE.map(r => r[1]))].filter(r => !code.has(r));
  assert.deepEqual(gone, [], "in the table but not in her code any more: run `node tests/support/gen-route-table.mjs`");
});

test("the routes handed their own test are all still there, and each is tested below", () => {
  const code = new Set(CODE.map(r => r.route));
  for (const r of SPECIAL) assert.ok(code.has(r), r + " is gone: take it out of tests/support/route-special.mjs");
  const me = fs.readFileSync(new URL(import.meta.url), "utf8");
  for (const r of SPECIAL) assert.ok(me.includes(`"${r}"`), r + " has no test of its own in routes.test.mjs");
});

// routes that depend on the phone, the internet or what's installed: their answer can differ from machine to machine
const ENV = /^\/api\/(hw|status|phone|weather|say|tts|ocr|news|web|lookup|car|hear|local|solo|brain|hearing|darkly|music)/;
const same = (want, got) => want === got || (want.startsWith("json:") && got.startsWith("json:") && want.slice(5).split(",").filter(Boolean).every(k => got.slice(5).split(",").includes(k)));
for (const [mode, env] of Object.entries(MODES)) {
  test(`every route, every method, every kind of body, running ${mode === "plain" ? "on its own" : mode === "solo" ? "as Nessari Solo" : "inside her app"}`, { timeout: 180000 }, async () => {
    const robot = await startRobot({ env }), rows = TABLE.filter(r => r[0] === mode), bad = [];
    try {
      const mine = [...rows];
      await Promise.all(Array.from({ length: 6 }, async () => { for (let r; (r = mine.shift());) {
        const [, route, method, body, status, shape] = r, a = await ask(robot.BASE, method, route, body, { wait: OPEN.has(route) ? 1200 : 2500 });
        if (a.status === status && same(shape, a.shape)) continue;
        if (ENV.test(route) && a.status !== -1 && [status, 200, 400, 404, 500, 502, 503, 504].includes(a.status) && (a.status === 200 || a.shape.startsWith("json:") || a.shape === "empty")) continue;
        if (ENV.test(route) && (status === -1 || a.status === -1) && mode !== "plain") continue;     // (waiting on Termux or the voice engine: it answers when it's up)
        bad.push(`${method} ${route} [${body}]: was ${status} ${shape}, now ${a.status} ${a.shape}`);
      } }));
    } finally { await robot.stop(); }
    assert.deepEqual(bad.sort(), [], `${bad.length} answers changed`);
  });
}

// ---------------------------------------------------------------------------------------------------------------------
let robot;
const json = async (method, p, body, headers = {}) => { const r = await fetch(robot.BASE + p, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null), headers: r.headers }; };
const MUSIC = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-music-"));
fs.mkdirSync(path.join(MUSIC, "sub")); fs.writeFileSync(path.join(MUSIC, "a.mp3"), Buffer.from(Array.from({ length: 100 }, (_, i) => i))); fs.writeFileSync(path.join(MUSIC, "sub", "b.ogg"), "ogg");
fs.writeFileSync(path.join(MUSIC, "notes.txt"), "not a song");
test.before(async () => { robot = await startRobot({ env: { ROBOT_MUSIC: MUSIC } }); });
test.after(async () => { await robot?.stop(); fs.rmSync(MUSIC, { recursive: true, force: true }); });

test("a request with a body nobody can read gets an answer, not silence (Darkly Agent and the toy car)", async () => {
  const darkly = ["ask", "books", "connect", "readings", "result", "trades", "trading"].map(x => "/api/darkly/" + x), car = ["check", "drive", "gear", "stop", "trim", "status"].map(x => "/api/car/" + x);
  for (const route of [...darkly, ...car]) for (const kind of ["badjson", "text"]) {
    const a = await ask(robot.BASE, "POST", route, kind, { wait: 3000 });
    assert.ok(a.status > 0 && a.ms < 3000, `${route} [${kind}] gave no answer (${a.shape}, ${a.ms}ms)`);
    assert.ok([200, 400, 403, 404, 500].includes(a.status), `${route} [${kind}] gave ${a.status}`);
  }
});

test("/api/darkly/next is held open until there is something to say (and then lets go)", async () => {
  const waiting = ask(robot.BASE, "GET", "/api/darkly/next", "none", { wait: 1500 });
  const other = await ask(robot.BASE, "GET", "/api/darkly/status", "none");           // (and while it waits, she answers everything else)
  assert.equal(other.status, 200);
  const a = await waiting;
  assert.equal(a.shape, "no-answer:timeout", "answered at once instead of waiting for Darkly: " + a.status + " " + a.shape);
});

test("/api/car/video keeps its answer open, and says so when the car isn't there", async () => {
  const a = await ask(robot.BASE, "GET", "/api/car/video", "none", { wait: 1500 });
  assert.ok([200, 502, 503, 404].includes(a.status), String(a.status));
});

test("/api/local-stream answers as a stream of events", async () => {
  const a = await ask(robot.BASE, "POST", "/api/local-stream", "none", { wait: 4000, raw: { body: JSON.stringify({ messages: [{ role: "user", content: "hi" }], max_tokens: 20 }), type: "application/json" } });
  assert.ok([200, 400, 500, 502, 503].includes(a.status), String(a.status));
  if (a.status === 200) assert.match(a.type, /event-stream|json/);
});

test("updating: refused unless it comes from her own page; Solo says to install the newer app; nothing here runs the real updater", async () => {
  const noHeader = await ask(robot.BASE, "POST", "/api/update", "text", { wait: 3000 });
  assert.equal(noHeader.status, 415, "another site could trigger an update");
  const solo = await startRobot({ env: { NESSARI_SOLO: "1" } });
  try { const r = await (await fetch(solo.BASE + "/api/update", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json(); assert.equal(r.state, "error"); assert.match(r.error, /installing a newer app/); }
  finally { await solo.stop(); }
});

test("/api/host/stop belongs to the app's own host (port 3001), not her server", async () => {
  assert.equal((await ask(robot.BASE, "POST", "/api/host/stop", "{}")).status, 404);
});

test("files: save, read, append, list, overwrite, delete; and nothing outside her folder", async () => {
  assert.deepEqual((await json("PUT", "/api/files", { path: "notes/today.md", content: "one" })).body, { ok: true });
  assert.equal((await json("GET", "/api/files?path=notes%2Ftoday.md")).body.content, "one");
  await json("PUT", "/api/files", { path: "notes/today.md", content: " two", append: true });
  assert.equal((await json("GET", "/api/files?path=notes/today.md")).body.content, "one two");
  await json("PUT", "/api/files", { path: "notes/today.md", content: "three" });
  assert.equal((await json("GET", "/api/files?path=notes/today.md")).body.content, "three");
  const dir = (await json("GET", "/api/files?path=notes")).body; assert.deepEqual(dir.items.map(i => i.name), ["today.md"]);
  assert.equal((await json("GET", "/api/files?path=notes/missing.md")).status, 404);
  assert.equal((await json("DELETE", "/api/files?path=notes/today.md")).status, 200);
  assert.equal((await json("GET", "/api/files?path=notes/today.md")).status, 404);
  // out of her folder: in, out, and as an absolute path
  for (const bad of ["../outside.txt", "../../etc/passwd", "notes/../../x", "a/../../x"]) {
    const put = await json("PUT", "/api/files", { path: bad, content: "x" }); assert.ok(put.status >= 400, `wrote ${bad}`);
    assert.ok(!fs.existsSync(path.join(robot.DATA, "..", "outside.txt")) && !fs.existsSync(path.join(robot.HOME, "x")), "a file landed outside her folder: " + bad);
    assert.ok((await json("GET", "/api/files?path=" + encodeURIComponent(bad))).status >= 400, `read ${bad}`);
    assert.ok((await json("DELETE", "/api/files?path=" + encodeURIComponent(bad))).status >= 400, `deleted ${bad}`);
  }
  assert.equal((await json("GET", "/api/files?path=/etc/passwd")).status, 404, "an absolute path is read inside her folder, not the phone's");
  // too big to open or save here: 2 MB
  assert.equal((await json("PUT", "/api/files", { path: "big.txt", content: "x".repeat(2 * 1024 * 1024 + 1) })).status, 413);
  // a file that is there but unnamed
  assert.ok((await json("PUT", "/api/files", { path: "", content: "x" })).status >= 400);
});

test("settings: an object is kept and read back; anything else is turned down", async () => {
  assert.deepEqual((await json("POST", "/api/settings", { brain: "local", rate: 1.1, nested: { a: [1, 2] } })).body, { ok: true });
  assert.deepEqual((await json("GET", "/api/settings")).body, { brain: "local", rate: 1.1, nested: { a: [1, 2] } });
  for (const bad of [[1, 2], "text", 5, null]) assert.equal((await json("POST", "/api/settings", bad)).status, 400, JSON.stringify(bad));
  assert.ok((await json("POST", "/api/settings", { big: "x".repeat(70 * 1024) })).status >= 400, "a settings file over 64 KB");
  assert.equal((await json("GET", "/api/settings")).body.brain, "local", "a refused save left the old settings");
});

test("logs: a line goes in and comes back, and the length asked for is kept sensible", async () => {
  await json("POST", "/api/log", { kind: "test", detail: "hello-from-the-test" });
  const has = n => json("GET", "/api/logs?n=" + n).then(r => r.body.entries);
  assert.ok((await has(5)).some(e => e.detail === "hello-from-the-test"));
  for (const n of ["0", "-5", "abc", "", "99999999", "1e9", "NaN", "2.5"]) { const e = await has(n); assert.ok(Array.isArray(e) && e.length <= 1000, `n=${n} gave ${Array.isArray(e) ? e.length : typeof e}`); }
  assert.equal((await json("POST", "/api/log", { detail: "x".repeat(9 * 1024) })).status >= 400, true, "a log line is a line, not a file");
});

test("the new look: switch to it, \"/\" shows it, switch back, and a strange answer means the classic", async () => {
  const classic = await (await fetch(robot.BASE + "/")).text();
  assert.deepEqual((await json("POST", "/api/core/ui", { ui: "core" })).body, { ui: "core" });
  const core = await (await fetch(robot.BASE + "/")).text();
  assert.notEqual(core, classic); assert.equal((await json("GET", "/api/core/ui")).body.ui, "core");
  assert.equal(await (await fetch(robot.BASE + "/classic")).text(), classic, "/classic always opens the old one");
  assert.deepEqual((await json("POST", "/api/core/ui", { ui: "classic" })).body, { ui: "classic" });
  assert.equal(await (await fetch(robot.BASE + "/")).text(), classic);
  await json("POST", "/api/core/ui", { ui: "core" }); assert.deepEqual((await json("POST", "/api/core/ui", { ui: "<script>" })).body, { ui: "classic" });
  assert.equal(await (await fetch(robot.BASE + "/")).text(), classic);
});

test("what she's told about him: learn, see it, forget it; a talk is kept; empty things are turned down", async () => {
  assert.equal((await json("POST", "/api/core/learn", { text: "hi" })).status, 400);
  const learned = await json("POST", "/api/core/learn", { text: "He keeps bees behind the garage" });
  assert.equal(learned.status, 200);
  let st = (await json("GET", "/api/core/state")).body; assert.ok(st.facts.some(f => /bees/.test(f.text)));
  assert.equal((await json("POST", "/api/core/forget", { id: learned.body.id })).body.ok, true);
  st = (await json("GET", "/api/core/state")).body; assert.ok(!st.facts.some(f => /bees/.test(f.text)));
  assert.equal((await json("POST", "/api/core/forget", { id: "no-such-id" })).body.ok, false);
  assert.equal((await json("POST", "/api/core/turn", { him: "", her: "x" })).status, 400);
  assert.equal((await json("POST", "/api/core/turn", { him: "what time is it", her: "It's noon." })).status, 200);
  assert.ok((await json("GET", "/api/core/state")).body.chat.some(t => t.text === "It's noon." || /noon/.test(JSON.stringify(t))));
  assert.equal((await json("POST", "/api/core/say", { text: "" })).status, 400);
  assert.equal((await json("POST", "/api/core/side", { copy: false })).body.ok, true);
});

test("running code: needs her code key, runs short code, stops long code, says what went wrong", async () => {
  const code = c => fetch(robot.BASE + "/api/run-code", { method: "POST", headers: { "content-type": "application/json", "x-nessari-key": KEY }, body: JSON.stringify({ code: c }) }).then(r => r.json());
  const KEY = fs.readFileSync(keyFile(robot.HOME), "utf8").trim();
  assert.equal((await json("POST", "/api/run-code", { code: "console.log(1)" })).status, 403);
  assert.equal((await json("POST", "/api/run-code", { code: "console.log(1)" }, { "x-nessari-key": "wrong" + KEY })).status, 403);
  const sum = await code("console.log(6*7)"); assert.equal(sum.ok, true); assert.equal(sum.text, "42\n");
  const slow = await code("while(true){}"); assert.equal(slow.ok, false); assert.match(slow.text, /Took too long/);
  const broken = await code("this is not javascript"); assert.equal(broken.ok, false); assert.match(broken.text, /Error/);
  assert.match((await code("")).text, /nothing printed/);
});

test("another website can't use her: a request from a page on another address is refused", async () => {
  for (const [method, p] of [["POST", "/api/settings"], ["PUT", "/api/files"], ["POST", "/api/core/ui"], ["POST", "/api/say"], ["GET", "/api/files?path="]]) {
    const r = await fetch(robot.BASE + p, { method, headers: { "content-type": "application/json", origin: "https://evil.example", "sec-fetch-site": "cross-site" }, body: method === "GET" ? undefined : "{}" });
    assert.equal(r.status, 403, `${method} ${p} from another website`);
  }
  assert.equal((await fetch(robot.BASE + "/api/status", { headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" } })).status, 403, "even reading is refused");
  // while her own page is fine
  assert.equal((await fetch(robot.BASE + "/api/settings", { headers: { origin: robot.BASE, "sec-fetch-site": "same-origin" } })).status, 200);
});

test("her music: the list, whole files, a slice of a file, and no way out of the music folder", async () => {
  const list = await json("GET", "/api/music"); assert.equal(list.status, 200);
  const names = JSON.stringify(list.body); assert.match(names, /a\.mp3/); assert.match(names, /b\.ogg/); assert.doesNotMatch(names, /notes\.txt/, "a text file isn't a song");
  const whole = await fetch(robot.BASE + "/api/music/file?path=a.mp3"); assert.equal(whole.status, 200); assert.equal(whole.headers.get("content-type"), "audio/mpeg"); assert.equal((await whole.arrayBuffer()).byteLength, 100);
  const part = await fetch(robot.BASE + "/api/music/file?path=a.mp3", { headers: { range: "bytes=10-19" } });
  assert.equal(part.status, 206); assert.equal(part.headers.get("content-range"), "bytes 10-19/100"); assert.deepEqual([...new Uint8Array(await part.arrayBuffer())], [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  const tail = await fetch(robot.BASE + "/api/music/file?path=a.mp3", { headers: { range: "bytes=-5" } }); assert.deepEqual([...new Uint8Array(await tail.arrayBuffer())], [95, 96, 97, 98, 99]);
  const open = await fetch(robot.BASE + "/api/music/file?path=a.mp3", { headers: { range: "bytes=90-" } }); assert.equal(open.status, 206); assert.equal((await open.arrayBuffer()).byteLength, 10);
  assert.equal((await fetch(robot.BASE + "/api/music/file?path=a.mp3", { headers: { range: "bytes=500-600" } })).status, 416);
  assert.equal((await fetch(robot.BASE + "/api/music/file?path=sub/b.ogg")).status, 200);
  for (const bad of ["../a.mp3", "../../etc/passwd", "/etc/passwd", "missing.mp3", "", "sub"]) assert.equal((await fetch(robot.BASE + "/api/music/file?path=" + encodeURIComponent(bad))).status, 404, bad);
});

// ---- the remote page: another phone on her Wi-Fi, with a PIN -----------------------------------------------------------
const LAN = Object.values(os.networkInterfaces()).flat().find(a => a && a.family === "IPv4" && !a.internal)?.address;
test("remote control: off means off; on needs the PIN; with it, only the remote page's own things", { skip: !LAN && "no network address besides 127.0.0.1 to ask from" }, async () => {
  const off = await startRobot({ host: LAN });
  try {
    for (const p of ["/", "/api/status", "/remote.html", "/api/files?path="]) assert.equal((await fetch(off.BASE + p)).status, 403, "remote is off: " + p);
  } finally { await off.stop(); }
  const on = await startRobot({ host: LAN, config: { remote: true, remotePin: "4321" } }), L = on.LOCAL, R = on.BASE;
  const remote = (m, p, body, pin = "4321") => fetch(R + p, { method: m, headers: { "content-type": "application/json", ...(pin ? { "x-pin": pin } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  try {
    assert.equal((await fetch(R + "/remote.html")).status, 200, "the page itself needs no PIN, only what it asks for");
    assert.equal((await fetch(R + "/remote")).status, 200);
    for (const pin of [null, "", "0000", "43210", "432", "4321x"]) assert.equal((await remote("GET", "/api/remote/state", undefined, pin)).status, 401, `PIN ${JSON.stringify(pin)}`);
    assert.equal((await fetch(R + "/api/remote/state?pin=4321")).status, 200, "the PIN in the address works too");
    // a command goes in; the phone picks it up once
    assert.equal((await remote("POST", "/api/remote/send", { cmd: "say", arg: "hello" })).status, 200);
    const polled = await (await fetch(L + "/api/remote/poll")).json(); assert.equal(polled.commands.length, 1); assert.equal(polled.commands[0].cmd, "say"); assert.equal(polled.watching, true);
    assert.deepEqual((await (await fetch(L + "/api/remote/poll")).json()).commands, []);
    // the phone reports; the remote reads it
    await fetch(L + "/api/remote/report", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mood: "curious", battery: 61 }) });
    const st = await (await remote("GET", "/api/remote/state")).json(); assert.equal(st.mood, "curious"); assert.equal(st.battery, 61);
    // a picture
    await fetch(L + "/api/remote/photo", { method: "PUT", body: Buffer.from("fake-jpeg") });
    assert.equal((await (await remote("GET", "/api/remote/state")).json()).photoAt > 0, true);
    const photo = await remote("GET", "/api/remote/photo"); assert.equal(photo.status, 200); assert.equal(await photo.text(), "fake-jpeg");
    // a live-view answer, with its session name checked
    assert.equal((await remote("POST", "/api/remote/rtc", { session: "short", answer: {} })).status, 400);
    assert.equal((await remote("POST", "/api/remote/rtc", { session: "session-0001", answer: { sdp: "x" } })).status, 200);
    assert.equal((await (await fetch(L + "/api/rtc/answer?session=session-0001")).json()).answer.sdp, "x");
    // with the right PIN she still shows nothing else: not her files, her settings, her memory, her log, or a way to run code
    for (const [m, p] of [["GET", "/api/files?path="], ["GET", "/api/settings"], ["POST", "/api/settings"], ["GET", "/api/logs"], ["GET", "/api/core/state"], ["POST", "/api/run-code"], ["POST", "/api/say"], ["PUT", "/api/files"], ["GET", "/api/status"], ["GET", "/api/music"], ["GET", "/"], ["GET", "/app.js"]]) {
      const r = await remote(m, p, m === "GET" ? undefined : {}); assert.equal(r.status, 404, `${m} ${p} with the PIN gave ${r.status}`);
    }
  } finally { await on.stop(); }
});

test("a wrong PIN can't be guessed past by the remote page's quirks", { skip: !LAN && "no network address" }, async () => {
  const on = await startRobot({ host: LAN, config: { remote: true, remotePin: "0042" } });
  try {
    for (const pin of ["42", "00420", "0x2a", "42.0", "0042.0", "0043", "+42", "00042"]) assert.equal((await fetch(on.BASE + "/api/remote/state", { headers: { "x-pin": pin } })).status, 401, "PIN " + pin + " got in (the PIN is 0042, kept as text)");
    assert.equal((await fetch(on.BASE + "/api/remote/state", { headers: { "x-pin": "0042" } })).status, 200);
  } finally { await on.stop(); }
});
