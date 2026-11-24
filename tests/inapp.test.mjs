// v2.06, her server inside her app: the handover between Termux and her app, Termux's helper, and packing node.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFileSync, spawnSync } from "node:child_process";

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const T = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-inapp-"));
const APP = path.join(T, "app"), DATA = path.join(APP, "data");
fs.mkdirSync(path.join(DATA, "logs"), { recursive: true });
process.env.ROBOT_DATA = DATA;
process.env.HOME = APP;
process.env.NESSARI_HOST = "app";
process.env.NESSARI_HELPER_PORT = String(40000 + Math.floor(Math.random() * 9000));

const host = await import("../apphost.js");
const inapp = await import("../inapp.js");
const hand = await import("../scripts/robot-hand.js");
const helper = await import("../scripts/termux-helper.js");

const put = (f, s, mtime) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); if (mtime) fs.utimesSync(f, new Date(mtime), new Date(mtime)); };
const b64 = s => Buffer.from(s).toString("base64");

test("what goes to her app and what stays where it was made", () => {
  assert.equal(host.isCode("server.js"), true);
  assert.equal(host.isCode("public/index.html"), true);
  assert.equal(host.isCode("robot-hand.js"), false, "Termux's own scripts stay in Termux");
  assert.equal(host.isCode("data/memory.md"), false);
  assert.equal(host.isShared("memory.md"), true);
  assert.equal(host.isShared("core/chat.json"), true);
  assert.equal(host.isShared(".brain-pid"), false, "which programs run means nothing in the other place");
  assert.equal(host.isShared(".live"), false);
  assert.equal(host.isShared("media/photo.jpg"), false);
  assert.equal(host.isShared("big.bin", 40 * 1024 * 1024), false);
});

test("a handover: Termux's newer files win, her app's newer ones stay, nothing outside her folder", () => {
  put(path.join(DATA, "memory.md"), "app's newer memory", 2_000_000_000_000);
  put(path.join(DATA, "persona.md"), "app's older persona", 1_000_000_000_000);
  const r = host.receive({ data: [
    { rel: "memory.md", b64: b64("termux's older memory"), mtime: 1_500_000_000_000 },
    { rel: "persona.md", b64: b64("termux's newer persona"), mtime: 1_700_000_000_000 },
    { rel: ".brain-pid", b64: b64("123"), mtime: 1_700_000_000_000 },
  ], models: [{ name: "brain.gguf", size: 5, mtime: 1, kind: "brain" }], live: true });
  assert.equal(fs.readFileSync(path.join(DATA, "memory.md"), "utf8"), "app's newer memory");
  assert.equal(fs.readFileSync(path.join(DATA, "persona.md"), "utf8"), "termux's newer persona");
  assert.equal(fs.statSync(path.join(DATA, "persona.md")).mtimeMs, 1_700_000_000_000, "its time comes with it, so the next look agrees");
  assert.equal(fs.existsSync(path.join(DATA, ".brain-pid")), false);
  assert.equal(r.live, true); assert.equal(r.restart, true);
  assert.deepEqual(inapp.termuxModels("brain").map(m => m.name), ["brain.gguf"]);
  assert.throws(() => host.receive({ data: [{ rel: "../../escape.txt", b64: b64("x"), mtime: 9e12 }] }), /not a path inside/);
  assert.throws(() => host.receive({ code: [{ rel: "public/../../../x.js", b64: b64("x") }] }), /not a path inside/);
});

test("a big handover in several pushes starts her server again only after the last", () => {
  const a = host.receive({ data: [{ rel: "notes/a.md", b64: b64("a"), mtime: Date.now() }], more: true });
  assert.equal(a.restart, false);
  const b = host.receive({ data: [{ rel: "notes/b.md", b64: b64("b"), mtime: Date.now() }] });
  assert.equal(b.restart, true);
});

test("a copy back: only what her app has newer than Termux", () => {
  const all = host.snapshot({}).files.map(f => f.rel);
  assert.ok(all.includes("memory.md") && all.includes("persona.md"));
  const have = { "memory.md": 2_000_000_000_000, "persona.md": 1_700_000_000_000 };
  const some = host.snapshot(have).files.map(f => f.rel);
  assert.ok(!some.includes("memory.md") && !some.includes("persona.md"));
});

test("robot-hand sends only changed code and newer files, never Termux's logs", () => {
  const root = path.join(T, "termux", "robot"), data = path.join(root, "data"), home = path.join(T, "termux");
  put(path.join(root, "server.js"), "new code");
  put(path.join(root, "same.js"), "same");
  put(path.join(root, "robot-hand.js"), "termux only");
  put(path.join(data, "memory.md"), "x", 3_000_000_000_000);
  put(path.join(data, "persona.md"), "x", 1_000_000_000_000);
  put(path.join(data, "logs", "server.log"), "termux's log", 3_000_000_000_000);
  put(path.join(home, ".robot-darkly"), "link", 3_000_000_000_000);
  put(path.join(home, "models", "brain.gguf"), "g"); put(path.join(home, "models", "ggml-base.en.bin"), "h"); put(path.join(home, "models", "piper", "amy.onnx"), "v");
  const m = { code: { "same.js": host.sha(Buffer.from("same")), "server.js": "old", "gone.js": "x" }, data: { "memory.md": 2_000_000_000_000, "persona.md": 2_000_000_000_000 }, home: {} };
  const p = hand.plan(m, root, data, home);
  assert.deepEqual(p.code.map(f => f.rel), ["server.js"]);
  assert.deepEqual(p.remove, ["gone.js"]);
  assert.deepEqual(p.files.map(f => f.rel), ["memory.md"]);
  assert.deepEqual(p.homes.map(f => f.rel), [".robot-darkly"]);
  assert.deepEqual(hand.modelList(home).map(x => x.kind + ":" + x.name).sort(), ["brain:brain.gguf", "hearing:ggml-base.en.bin", "voice:amy.onnx"]);
});

test("Termux's helper runs only Termux's few things, and her server reaches them through it", async () => {
  assert.equal(helper.allowed("termux-torch"), true);
  assert.equal(helper.allowed("adb"), true);
  assert.equal(helper.allowed("bash"), false);
  assert.equal(helper.allowed("rm"), false);
  assert.equal(helper.modelPath("../.robot-key"), "");
  // a stand-in termux-battery-status in Termux's PATH
  const bin = path.join(T, "bin"); fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, "termux-battery-status"), '#!/bin/sh\necho "{\\"percentage\\": 73}"\n', { mode: 0o755 });
  const oldPath = process.env.PATH; process.env.PATH = bin + ":" + oldPath;
  const server = http.createServer((q, s) => helper.handle(q, s));
  await new Promise(r => server.listen(Number(process.env.NESSARI_HELPER_PORT), "127.0.0.1", r));
  try {
    const out = await new Promise(r => inapp.execFile("termux-battery-status", [], { timeout: 4000 }, (e, so) => r({ e, so })));
    assert.equal(out.e, null); assert.match(out.so, /"percentage": 73/);
    const bad = await fetch(`${inapp.HELPER}/run`, { method: "POST", body: JSON.stringify({ cmd: "sh", args: ["-c", "echo hi"] }) });
    assert.equal(bad.status, 403);
    const missing = await new Promise(r => inapp.execFile("termux-torch", ["on"], { timeout: 4000 }, e => r(e)));
    assert.ok(missing, "a Termux:API command that isn't installed fails, it doesn't hang");
  } finally { server.close(); process.env.PATH = oldPath; }
  const down = await new Promise(r => inapp.execFile("termux-battery-status", [], { timeout: 2000 }, e => r(e)));
  assert.equal(down.code, "ENOENT", "with Termux closed it fails at once, like a program that isn't there");
});

test("a library with a version on its name is packed as lib…so, and everything that names it follows", { skip: !spawnSync("gcc", ["--version"]).stdout?.length && "no C compiler here" }, () => {
  const d = path.join(T, "elf"); fs.mkdirSync(path.join(d, "libs"), { recursive: true });
  fs.writeFileSync(path.join(d, "foo.c"), "int foo(void){return 41;}\n");
  fs.writeFileSync(path.join(d, "foo.map"), "FOO_1 { global: foo; local: *; };\n");
  fs.writeFileSync(path.join(d, "main.c"), '#include <stdio.h>\nint foo(void);\nint main(void){printf("%d\\n",foo()+1);return 0;}\n');
  execFileSync("gcc", ["-shared", "-fPIC", "-Wl,-soname,libfoo.so.1", "-Wl,--version-script," + path.join(d, "foo.map"), "-o", path.join(d, "libs", "libfoo.so.1"), path.join(d, "foo.c")]);
  fs.symlinkSync("libfoo.so.1", path.join(d, "libs", "libfoo.so"));
  execFileSync("gcc", ["-o", path.join(d, "prog"), path.join(d, "main.c"), "-L" + path.join(d, "libs"), "-lfoo"]);
  // an unsigned app: a plain zip
  execFileSync("python3", ["-c", "import zipfile,sys; z=zipfile.ZipFile(sys.argv[1],'w'); z.writestr('AndroidManifest.xml','x'); z.close()", path.join(d, "base.apk")]);
  const code = path.join(d, "code"); put(path.join(code, "apphost.js"), "// her code"); put(path.join(code, "public", "index.html"), "<p>"); put(path.join(code, "data", "memory.md"), "private");
  const r = spawnSync("node", [path.join(REPO, "scripts", "apk-brain.js"), path.join(d, "base.apk"), path.join(d, "with.apk"), "/bin/true", "--server", path.join(d, "prog"), "--code", code, "--note", path.join(d, "note.json")],
    { env: { ...process.env, LD_LIBRARY_PATH: path.join(d, "libs") }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const note = JSON.parse(fs.readFileSync(path.join(d, "note.json"), "utf8"));
  assert.deepEqual(note.server.libs, ["libfoo1.so"]);
  const out = path.join(d, "out");
  execFileSync("python3", ["-c", "import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])", path.join(d, "with.apk"), out]);
  const lib = path.join(out, "lib", "x86_64");
  if (!fs.existsSync(lib)) return;                              // (a computer of another kind: the packing is checked, not the running)
  fs.chmodSync(path.join(lib, "libnode.so"), 0o755);
  assert.equal(execFileSync(path.join(lib, "libnode.so"), { env: { LD_LIBRARY_PATH: lib }, encoding: "utf8" }).trim(), "42", "the packed program runs with the renamed library");
  const names = execFileSync("python3", ["-c", "import zipfile,sys; print('\\n'.join(zipfile.ZipFile(sys.argv[1]).namelist()))", path.join(lib, "libnessari-code.so")], { encoding: "utf8" }).trim().split("\n").sort();
  assert.deepEqual(names, ["apphost.js", "public/index.html"], "her code goes in; her files never do");
});
