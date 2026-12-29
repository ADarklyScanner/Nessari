// Nessari Solo (app/solo): her server as the app that needs no Termux starts it, on the same computer as the Nessari
// he already has. She starts by herself, on her own ports, and can bring over what the other one remembers.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import http from "node:http"; import { spawn } from "node:child_process";
import { codeList } from "../apphost.js";
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const read = f => fs.readFileSync(path.join(REPO, f), "utf8");
const sleep = ms => new Promise(r => setTimeout(r, ms));

test("Nessari Solo: starts by herself, keeps to her own ports, and brings her memory over", { timeout: 90000 }, async () => {
  const T = fs.mkdtempSync(path.join(os.tmpdir(), "solo-")), P = 41000 + Math.floor(Math.random() * 8000), kids = [];
  const lay = (name, seed) => {
    const home = path.join(T, name), robot = path.join(home, "robot"), data = path.join(robot, "data");
    fs.mkdirSync(path.join(data, "logs"), { recursive: true }); fs.mkdirSync(path.join(home, "models"), { recursive: true });
    for (const f of codeList(REPO)) { const to = path.join(robot, f.rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(REPO, f.rel), to); }
    const first = seed ? path.join(robot, "seed") : data; fs.mkdirSync(first, { recursive: true });
    for (const f of ["body.json", "config.json", "persona.md", "memory.md"]) fs.copyFileSync(path.join(REPO, "data", f), path.join(first, f));
    return { home, robot, data };
  };
  const run = (at, env) => {                                // (as ServerHost does: started again when it asks to be)
    const k = { stop: false }; kids.push(k);
    const go = () => { k.p = spawn(process.execPath, [path.join(at.robot, "apphost.js")], { env: { PATH: process.env.PATH, TMPDIR: T, HOME: at.home, ROBOT_DATA: at.data, NESSARI_HOST: "app", ...env }, stdio: ["ignore", "pipe", "pipe"] });
      k.out = ""; k.p.stdout.on("data", d => k.out += d); k.p.stderr.on("data", d => k.out += d); k.p.on("exit", c => { k.code = c; if (!k.stop && c === 3) go(); }); };
    go(); return k;
  };
  const get = async (port, p, body, type = "application/json") => { const r = await fetch(`http://127.0.0.1:${port}${p}`, { signal: AbortSignal.timeout(20000), ...(body ? { method: "POST", headers: { "content-type": type }, body: JSON.stringify(body) } : {}) }); return { status: r.status, ...(await r.json()) }; };
  const until = async (fn, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(150)) { try { const v = await fn(); if (v) return v; } catch {} } return null; };
  const voice = http.createServer((q, r) => { q.resume(); r.end(q.url === "/voices" ? '{"voices":["en_US-emily"]}' : "{}"); }).listen(P + 14, "127.0.0.1");
  try {
    // the Nessari he already has, with things she remembers
    const old = lay("old", false);
    fs.writeFileSync(path.join(old.data, "memory.md"), "- Darkly's favourite tea is rooibos.\n");
    fs.writeFileSync(path.join(old.data, "config.json"), JSON.stringify({ port: 3000, localUrl: "http://127.0.0.1:8080", localModel: "/data/x.gguf", claudeModel: "kept" }));
    fs.writeFileSync(path.join(old.data, "settings.json"), JSON.stringify({ brain: "local", engine: "phone", piperVoice: "en_US-lessac-medium", _at: 5 }));
    fs.writeFileSync(path.join(old.data, "personality.json"), JSON.stringify({ name: "Nessari", voice: { uri: "en-us-x-sfg-local", pitch: 1 } }));
    fs.writeFileSync(path.join(old.data, ".live"), "x");
    const before = fs.readdirSync(old.data).sort().map(f => f + ":" + (fs.statSync(path.join(old.data, f)).isFile() ? fs.readFileSync(path.join(old.data, f), "utf8") : "")).filter(f => /^(memory|config|settings|personality)/.test(f));
    run(old, { PORT: String(P), NESSARI_HOST_PORT: String(P + 1), NESSARI_HELPER_PORT: String(P + 2) });

    const solo = lay("solo", true);
    const lib = path.join(T, "lib"); fs.mkdirSync(lib); fs.writeFileSync(path.join(lib, "libllama-server.so"), "#!/bin/sh\necho usage\n", { mode: 0o755 });      // (a stand-in for the packed brain program)
    const S = run(solo, { NESSARI_SOLO: "1", NESSARI_LIB: lib, PORT: String(P + 10), NESSARI_HOST_PORT: String(P + 11), NESSARI_HELPER_PORT: String(P + 12), NESSARI_BRAIN_PORT: String(P + 13), NESSARI_HEARING_PORT: String(P + 15), PIPER_PORT: String(P + 14), NESSARI_OTHER_DOOR: String(P + 1) });
    const st = await until(() => get(P + 10, "/api/status"));
    assert.ok(st, "she answers without being handed over by Termux: " + S.out);
    assert.equal(st.solo, true); assert.equal(st.piper[0], "en_US-emily", "her built-in voice comes first");
    assert.match(fs.readFileSync(path.join(solo.data, "persona.md"), "utf8"), /\S/, "she starts with the files she needs");
    assert.ok(await until(() => get(P, "/api/status")), "the other Nessari runs at the same time");
    await assert.rejects(fetch(`http://127.0.0.1:${P + 11}/`), "no door for Termux");
    assert.equal((await get(P, "/api/status")).solo, undefined);
    assert.equal((await fetch(`http://127.0.0.1:${P}/api/solo`)).status, 404, "none of this exists in the other one");

    // her voice comes from the app
    assert.equal((await get(P + 10, "/api/tts/ready")).ready, true);
    assert.match((await get(P + 10, "/api/update", {})).error, /newer app file/);

    // no brain file yet: she says so at once, on both screens, and says what to do
    const t0 = Date.now(), none = await get(P + 10, "/api/local", { messages: [{ role: "user", content: "hi" }] });
    assert.equal(none.status, 503); assert.match(none.error, /^I don't have a brain yet\. .*Find files for her/); assert.ok(Date.now() - t0 < 5000, "without waiting");
    const said = await (await fetch(`http://127.0.0.1:${P + 10}/api/core/say`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"text":"tell me about the sea","side":false}' })).text();
    assert.match(said, /I don't have a brain yet/); assert.match((await get(P + 10, "/api/solo")).brain, /Find files for her/);

    // a brain file that was handed to her: in the list, and gone again when he says so
    const kept = path.join(T, "brains"); fs.mkdirSync(kept);
    for (const n of ["one.gguf", "two.gguf"]) { fs.writeFileSync(path.join(kept, n), "GGUF"); fs.truncateSync(path.join(kept, n), (n === "one.gguf" ? 60 : 70) * 1048576); fs.symlinkSync(path.join(kept, n), path.join(solo.home, "models", n)); }
    const list = await until(async () => { const b = await get(P + 10, "/api/brain/models"); return b.list.length === 2 && b; });
    assert.ok(list, "both brains are listed"); assert.equal(list.list[0].folder, "in this app");
    // one that keeps dying: she gives the reason it gave
    const host = (extra) => fetch(`http://127.0.0.1:${P + 10}/api/brain/host`, { method: "POST", body: `v 1\nprogram 5\nkey x\npid 0\nstarted 0\n${extra}have ${70 * 1048576} two.gguf\nhave ${60 * 1048576} one.gguf\n` });
    await host("state dead\nexits 3 3 1 500\nlog " + encodeURIComponent("0.01 E error loading model: unknown model architecture: 'zebra'") + "\n");
    assert.match((await get(P + 10, "/api/solo")).brain, /^My offline brain, two\.gguf, won't run on this phone: .*zebra/);
    const other = list.list.find(m => m.id !== list.pickedId);
    assert.equal((await get(P + 10, "/api/solo/brain/remove", { id: list.pickedId })).status, 400, "not the one she's thinking with");
    assert.equal((await get(P + 10, "/api/solo/brain/remove", { id: "../../x" })).status, 400);
    assert.equal((await get(P + 10, "/api/solo/brain/remove", { id: other.id })).status, 200);
    assert.deepEqual(fs.readdirSync(kept), [list.list.find(m => m.id === list.pickedId).name]);

    // a key: kept privately, never handed back, and not from a web page elsewhere
    assert.equal((await get(P + 10, "/api/solo/key", { kind: "claude", key: "sk-ant-" + "a".repeat(30) }, "text/plain")).status, 415);
    assert.equal((await get(P + 10, "/api/solo/key", { kind: "claude", key: "nonsense" })).status, 400);
    assert.equal((await get(P + 10, "/api/solo/key", { kind: "claude", key: "sk-ant-" + "a".repeat(30) })).status, 200);
    assert.equal(fs.statSync(path.join(solo.home, ".robot-key")).mode & 0o777, 0o600);
    assert.equal((await get(P + 10, "/api/status")).hasKey, true);

    // everything the other one remembers
    const boot = (await get(P + 10, "/api/status")).boot, r = await get(P + 10, "/api/solo/bring", {});
    assert.equal(r.status, 200, r.error);
    assert.ok(await until(async () => (await get(P + 10, "/api/status")).boot !== boot), "she starts again");
    assert.match(fs.readFileSync(path.join(solo.data, "memory.md"), "utf8"), /rooibos/);
    const cfg = JSON.parse(fs.readFileSync(path.join(solo.data, "config.json"))), set = JSON.parse(fs.readFileSync(path.join(solo.data, "settings.json")));
    assert.equal(cfg.claudeModel, "kept"); assert.equal(cfg.port, undefined); assert.equal(cfg.localModel, undefined);
    assert.equal(set.engine, "auto", "not the phone's voice"); assert.equal(JSON.parse(fs.readFileSync(path.join(solo.data, "personality.json"))).voice.uri, "");
    assert.ok(fs.existsSync(path.join(solo.home, "before-bringing", "memory.md")), "what she had is kept once");
    assert.deepEqual(fs.readdirSync(old.data).sort().filter(f => /^(memory|config|settings|personality)/.test(f)).map(f => f + ":" + (fs.statSync(path.join(old.data, f)).isFile() ? fs.readFileSync(path.join(old.data, f), "utf8") : "")), before, "nothing changed in the other one");
  } finally { for (const k of kids) { k.stop = true; k.p.kill("SIGKILL"); } voice.close(); await sleep(200); fs.rmSync(T, { recursive: true, force: true }); }
});

test("Nessari Solo's ports, name and voices agree everywhere, and none is the other app's", () => {
  const j = read("app/solo/src/com/darkly/nessari/Solo.java"), ports = j.match(/PAGE = (\d+), HELPER = (\d+), BRAIN = (\d+), HEARING = (\d+), VOICE = (\d+)/).slice(1).map(Number);
  assert.equal(new Set(ports).size, 5);
  for (const p of ports) assert.ok(![3000, 3001, 3002, 5590, 8080, 8081].includes(p), `${p} is the other app's`);
  const m = read("app/solo/AndroidManifest.xml"), v = read("app/solo/version").trim();
  assert.match(m, /package="com\.darkly\.nessari\.solo"/); assert.ok(m.includes(`android:versionName="${v}"`));
  assert.doesNotMatch(m.replace(/<!--[\s\S]*?-->/g, ""), /termux/i);
  const java = read("app/solo/src/com/darkly/nessari/VoiceHost.java").match(/VOICES = \{([^}]*)\}/)[1].match(/"[^"]+"/g).map(s => s.slice(1, -1));
  const js = read("solo.js").match(/VOICES = \[([^\]]*)\]/)[1].match(/"[^"]+"/g).map(s => s.slice(1, -1));
  assert.deepEqual(js, java);
});

test("no signing key is in the repository", () => {
  const bad = codeList(REPO).filter(f => /\.(pem|jks|keystore|p12)$/.test(f.rel));
  assert.deepEqual(bad, []);
  assert.match(read(".gitignore"), /\.pem/);
});
