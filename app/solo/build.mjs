#!/usr/bin/env node
// Builds Nessari Solo (her app that needs no Termux) into app/solo/work/nessari-solo-unsigned.apk. Run on a computer.
//
//   node app/solo/build.mjs            fetches every piece (kept in app/solo/work/dl), compiles, packs, checks
//   node scripts/apk-sign.js app/solo/work/nessari-solo-unsigned.apk <signed.apk> <key folder>      signs it (see README.md)
//
// Needs a JDK, python3, git, tar, dpkg-deb, and the same three as app/build.sh: ANDROID_JAR, AAPT2, D8_CP (OLD_D8=1).
// What goes in:
//   node, llama-server, tesseract, pdftotext    packages.termux.dev (newest; each checked against Termux's own list)
//   her voice, her hearing                      sherpa-onnx's releases on GitHub (pinned below)
//   camera, sounds, memory by meaning           Google's MediaPipe, npm and storage.googleapis.com (pinned below)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";

const HERE = path.dirname(new URL(import.meta.url).pathname), REPO = path.resolve(HERE, "../.."), WORK = process.env.SOLO_WORK || path.join(HERE, "work");
const DL = path.join(WORK, "dl"), need = n => process.env[n] || fail(`set ${n} (see app/build.sh)`);
function fail(why) { console.error("Not built: " + why); process.exit(1); }
const sh = (cmd, args, opt = {}) => { try { return execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28, ...opt }).toString(); } catch (e) { fail(`${path.basename(cmd)} ${args.slice(0, 3).join(" ").slice(0, 200)}…\n${String(e.stdout || "").slice(-3000)}${String(e.stderr || e.message).slice(-3000)}`); } };
const fresh = d => { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); return d; };
const sha = f => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
async function got(url, name, want) {
  const f = path.join(DL, name);
  if (!fs.existsSync(f) || (want && sha(f) !== want)) { console.log("  getting " + name); fs.mkdirSync(DL, { recursive: true }); sh("curl", ["-fsSL", "--retry", "4", "-o", f + ".part", url]); fs.renameSync(f + ".part", f); }
  if (want && sha(f) !== want) fail(`${name} isn't the file it should be (${sha(f)})`);
  return f;
}

// ---------------- the pinned pieces ----------------
const GH = "https://github.com/k2-fsa/sherpa-onnx/releases/download/", MP = "https://storage.googleapis.com/mediapipe-models/", NPM = p => `https://registry.npmjs.org/@mediapipe/tasks-${p}/-/tasks-${p}-1.0.1.tgz`;
const SHERPA = "4d40f91e0ddedf4bc7937aee5a2ca5862785a745";             // (v2.0.4)
const PINNED = {
  "sherpa-android.tar.bz2": [GH + "v2.0.4/sherpa-onnx-v2.0.4-android.tar.bz2", "f173fd0253aba5a2258816a72dc2789e34f9a7ac27d29994e347adb9bdfe7305"],
  "supertonic.tar.bz2": [GH + "tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2", "82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427"],
  "whisper.tar.bz2": [GH + "asr-models/sherpa-onnx-whisper-base.en.tar.bz2", "475bc7052ce299c007f6d5d5407ba8601f819a2867f6eecee510ed17df581542"],
  "silero.onnx": [GH + "asr-models/silero_vad.int8.onnx", "c36d490aff5ab924ca6c7aeec4d8f6bd3d22db6fa17611b9c5b17eae58ac3a20"],
  "tasks-vision.tgz": [NPM("vision"), "ee318eaa3d42230aa10910d114faf2a488c577c4e4d33c7cb04126924aca505f"],
  "tasks-audio.tgz": [NPM("audio"), "9eb0d901b7ac904a03e031aed7f0833654a8f30d205045af85409223efc2c25a"],
  "tasks-text.tgz": [NPM("text"), "b61658cc3646df7f44e00d04c9989b11bc5189d06fc3e0ac688a2038e421b431"],
  "face_landmarker.task": [MP + "face_landmarker/face_landmarker/float16/latest/face_landmarker.task", "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff"],
  "gesture_recognizer.task": [MP + "gesture_recognizer/gesture_recognizer/float16/latest/gesture_recognizer.task", "97952348cf6a6a4915c2ea1496b4b37ebabc50cbbf80571435643c455f2b0482"],
  "efficientdet_lite0.tflite": [MP + "object_detector/efficientdet_lite0/float16/latest/efficientdet_lite0.tflite", "4b59100025bea1235a84c1038879a6cccc9f6c49f5e41144e91e74d99e780993"],
  "pose_landmarker_lite.task": [MP + "pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task", "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a"],
  "mobilenet_v3_small.tflite": [MP + "image_embedder/mobilenet_v3_small/float32/latest/mobilenet_v3_small.tflite", "bbbb4c51a55a53905af1daec995ca1aae355046f8839bb8c9f5ce9271394bc40"],
  "yamnet.tflite": [MP + "audio_classifier/yamnet/float32/latest/yamnet.tflite", "4d8b4a53282dc83ef04e3e7dbc4fbc98082e34e44ed798e16c3a0cdd4c584faf"],
  "universal_sentence_encoder.tflite": [MP + "text_embedder/universal_sentence_encoder/float32/latest/universal_sentence_encoder.tflite", "89ad3c74175dd8caa398cc22b657296d94302d20c525c12b58b29420f7249749"]
};

// ---------------- Termux's programs, unpacked into a folder laid out like Termux ----------------
const TERMUX = "https://packages.termux.dev/apt/termux-main/", WANTED = ["nodejs-lts", "llama-cpp", "tesseract", "poppler"];
async function termux(root) {
  const list = zlib.gunzipSync(fs.readFileSync(await got(TERMUX + "dists/stable/main/binary-aarch64/Packages.gz", "termux-packages.gz"))).toString("utf8");
  const all = new Map(), gives = new Map();
  for (const block of list.split("\n\n")) {
    const f = Object.fromEntries([...block.matchAll(/^([A-Za-z0-9-]+): (.*)$/gm)].map(m => [m[1], m[2]])); if (!f.Package) continue;
    all.set(f.Package, f); for (const p of (f.Provides || "").split(",").map(s => s.trim().split(" ")[0]).filter(Boolean)) if (!gives.has(p)) gives.set(p, f.Package);
  }
  const take = new Map(), queue = [...WANTED];
  while (queue.length) {
    const n = queue.shift(), p = all.get(n) || all.get(gives.get(n)); if (!p) fail(`Termux has no package "${n}"`);
    if (take.has(p.Package)) continue;
    take.set(p.Package, p);
    for (const d of `${p.Depends || ""},${p["Pre-Depends"] || ""}`.split(",").map(s => s.split("|")[0].trim().split(/[ (]/)[0]).filter(Boolean)) queue.push(d);
  }
  for (const p of take.values()) sh("dpkg-deb", ["-x", await got(TERMUX + p.Filename, `${p.Package}_${p.Version}.deb`.replace(/[^\w.+-]/g, "_"), p.SHA256), root]);
  return new Map([...take].map(([n, p]) => [n, p.Version]));
}

// ---------------- the app's own code ----------------
function compile(out) {
  const JAR = need("ANDROID_JAR"), AAPT2 = need("AAPT2"), D8 = need("D8_CP"), t = fresh(path.join(WORK, "compile")), S = path.join(DL, "sherpa-src");
  if (!fs.existsSync(S) || sh("git", ["-C", S, "rev-parse", "HEAD"]).trim() !== SHERPA) {
    fs.rmSync(S, { recursive: true, force: true });
    sh("git", ["clone", "-q", "--depth", "1", "--branch", "v2.0.4", "--filter=blob:none", "--sparse", "https://github.com/k2-fsa/sherpa-onnx", S]);
    sh("git", ["-C", S, "sparse-checkout", "set", "sherpa-onnx/java-api/src/main/java"]);
    if (sh("git", ["-C", S, "rev-parse", "HEAD"]).trim() !== SHERPA) fail("sherpa-onnx v2.0.4 isn't the code it should be");
  }
  const java = d => fs.readdirSync(d).filter(f => f.endsWith(".java")).map(f => path.join(d, f)), classes = d => fs.readdirSync(d, { recursive: true }).filter(f => f.endsWith(".class")).map(f => path.join(d, f));
  // sherpa-onnx's own classes first (plain Java; they use a lambda, which android.jar can't compile), then hers against Android
  const a = fresh(path.join(t, "sherpa")), b = fresh(path.join(t, "hers")), x = fresh(path.join(t, "dex"));
  sh("javac", ["-nowarn", "--release", "8", "-d", a, ...java(path.join(S, "sherpa-onnx/java-api/src/main/java/com/k2fsa/sherpa/onnx"))]);
  sh("javac", ["-nowarn", "-source", "8", "-target", "8", "-bootclasspath", JAR, "-cp", a, "-d", b, ...java(path.join(REPO, "app/src/com/darkly/nessari")), ...java(path.join(HERE, "src/com/darkly/nessari"))]);
  if (process.env.OLD_D8) { sh("javac", ["-nowarn", "-cp", D8, "-d", path.join(t, "tools"), path.join(REPO, "app/tools/StripParams.java")]); sh("java", ["-cp", D8 + ":" + path.join(t, "tools"), "StripParams", ...classes(a), ...classes(b)]); }
  sh("java", ["-cp", D8, "com.android.tools.r8.D8", "--release", "--min-api", "26", "--lib", JAR, "--output", x, ...classes(a), ...classes(b)]);
  sh(AAPT2, ["compile", "--dir", path.join(REPO, "app/res"), "-o", path.join(t, "res.zip")]);
  sh(AAPT2, ["link", "-o", path.join(t, "base.apk"), "-I", JAR, "--manifest", path.join(HERE, "AndroidManifest.xml"), path.join(t, "res.zip")]);
  sh("python3", ["-I", path.join(REPO, "app/pack.py"), path.join(t, "base.apk"), path.join(x, "classes.dex"), out]);
}

// ---------------- her server's code, with what install.sh and robot-vision-download add in Termux ----------------
async function code(root) {
  fresh(root);
  for (const f of sh("git", ["-C", REPO, "ls-files", "-co", "--exclude-standard"]).split("\n")) {
    if (!(/^[^/]+\.(js|json)$/.test(f) || /^(public|library)\//.test(f)) || !fs.existsSync(path.join(REPO, f))) continue;
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.copyFileSync(path.join(REPO, f), path.join(root, f));
  }
  fs.mkdirSync(path.join(root, "seed")); for (const f of ["body.json", "config.json", "persona.md", "memory.md"]) fs.copyFileSync(path.join(REPO, "data", f), path.join(root, "seed", f));
  for (const [kind, dir, models] of [["vision", "mediapipe", ["face_landmarker.task", "gesture_recognizer.task", "efficientdet_lite0.tflite", "pose_landmarker_lite.task", "mobilenet_v3_small.tflite"]], ["audio", "mediapipe-audio", ["yamnet.tflite"]], ["text", "mediapipe-text", ["universal_sentence_encoder.tflite"]]]) {
    const to = path.join(root, "public/vendor", dir), t = fresh(path.join(WORK, "npm-" + kind)); fs.mkdirSync(path.join(to, "wasm"), { recursive: true });
    sh("tar", ["xzf", path.join(DL, `tasks-${kind}.tgz`), "-C", t]);
    fs.copyFileSync(path.join(t, "package", `${kind}_bundle.mjs`), path.join(to, `${kind}_bundle.mjs`));
    for (const v of ["internal", "module_internal"]) for (const e of ["js", "wasm"]) fs.copyFileSync(path.join(t, `package/wasm/${kind}_wasm_${v}.${e}`), path.join(to, `wasm/${kind}_wasm_${v}.${e}`));      // (the third kind is for processors without SIMD: every arm64 phone has it)
    for (const m of models) fs.copyFileSync(path.join(DL, m), path.join(to, m));
  }
}

// ---------------- her voice and hearing, named the way VoiceHost.java looks for them ----------------
function voices(to) {
  fresh(to); const t = fresh(path.join(WORK, "models"));
  for (const f of ["sherpa-android", "supertonic", "whisper"]) sh("tar", ["xjf", path.join(DL, f + ".tar.bz2"), "-C", t]);
  const find = (re) => { const f = fs.readdirSync(t, { recursive: true }).find(f => re.test(f)); if (!f) fail("missing " + re); return path.join(t, f); };
  for (const [name, re] of Object.entries({
    "onnxruntime": /arm64-v8a\/libonnxruntime\.so$/, "sherpa-onnx-jni": /arm64-v8a\/libsherpa-onnx-jni\.so$/,
    "voice-duration": /duration_predictor\.int8\.onnx$/, "voice-text": /text_encoder\.int8\.onnx$/, "voice-vector": /vector_estimator\.int8\.onnx$/, "voice-vocoder": /vocoder\.int8\.onnx$/,
    "voice-json": /supertonic.*tts\.json$/, "voice-letters": /unicode_indexer\.bin$/, "voice-styles": /voice\.bin$/,
    "ears-encoder": /base\.en-encoder\.int8\.onnx$/, "ears-decoder": /base\.en-decoder\.int8\.onnx$/, "ears-tokens": /base\.en-tokens\.txt$/ })) fs.copyFileSync(find(re), path.join(to, `lib${name}.so`));
  fs.copyFileSync(path.join(DL, "silero.onnx"), path.join(to, "libears-speech.so"));
}

// ---------------- is everything really in there? ----------------
// What Android itself gives every app's programs. Anything else a program needs has to be in the app.
const ANDROID = new Set(["libc.so", "libm.so", "libdl.so", "liblog.so", "libandroid.so", "libz.so"]);
function check(apk) {
  const t = fresh(path.join(WORK, "check")); sh("unzip", ["-q", apk, "-d", t]);
  const lib = path.join(t, "lib/arm64-v8a"), have = new Set(fs.readdirSync(lib)), bad = [];
  for (const f of have) {
    const b = fs.readFileSync(path.join(lib, f)); if (b.readUInt32BE(0) !== 0x7f454c46) continue;
    if (b.readUInt16LE(18) !== 183) bad.push(`${f} isn't for arm64`);
    for (const [, n] of sh("readelf", ["-dW", path.join(lib, f)]).matchAll(/NEEDED.*\[(.+?)\]/g)) if (!have.has(n) && !ANDROID.has(n)) bad.push(`${f} needs ${n}`);
  }
  for (const f of ["libnode.so", "libnessari-code.so", "libllama-server.so", "libprog-tesseract.so", "libprog-pdftotext.so", "libprog-pdfinfo.so", "libsherpa-onnx-jni.so", "libvoice-vector.so", "libears-encoder.so"]) if (!have.has(f)) bad.push(`${f} is missing`);
  if (bad.length) fail("the app isn't whole:\n  " + bad.join("\n  "));
  return have.size;
}

fs.mkdirSync(WORK, { recursive: true });
const base = path.join(WORK, "base.apk"), out = path.join(WORK, "nessari-solo-unsigned.apk");
console.log("Compiling"); compile(base);
if (process.argv.includes("--compile")) { console.log("Compiled."); process.exit(0); }
console.log("Her voice, hearing and eyes"); for (const [n, [u, s]] of Object.entries(PINNED)) await got(u, n, s);
voices(path.join(WORK, "also"));
console.log("Termux's programs"); const root = fresh(path.join(WORK, "termux")), versions = await termux(root), PREFIX = path.join(root, "data/data/com.termux/files/usr");
// llama.cpp has its fast code once for each kind of processor and opens the best one itself, from the folder it runs in
const kinds = fs.readdirSync(path.join(PREFIX, "lib")).filter(f => /^libggml-cpu.*\.so$/.test(f)); if (kinds.length < 2) fail("llama-cpp has no libggml-cpu-….so files any more: see how it finds its processor code now");
for (const f of kinds) fs.copyFileSync(path.join(PREFIX, "lib", f), path.join(WORK, "also", f));
await code(path.join(WORK, "code"));
{ const to = path.join(WORK, "code/public/vendor/tessdata"); fs.mkdirSync(to, { recursive: true }); fs.copyFileSync(path.join(PREFIX, "share/tessdata/eng.traineddata"), path.join(to, "eng.traineddata")); }
{ // the licences of everything that isn't hers, shown from her panel
  const real = f => { try { const l = fs.lstatSync(f).isSymbolicLink() && fs.readlinkSync(f); if (l) return real(l.startsWith("/") ? path.join(root, l) : path.resolve(path.dirname(f), l)); return fs.statSync(f).isFile() ? f : ""; } catch { return ""; } };      // (Termux links many of them to one shared text)
  const doc = path.join(PREFIX, "share/doc"), parts = [["Supertonic 3 (her voice)", path.join(WORK, "models", fs.readdirSync(path.join(WORK, "models")).find(d => /supertonic/.test(d)), "LICENSE")]];
  for (const f of fs.readdirSync(doc, { recursive: true }).sort()) if (/copyright|licen[cs]e/i.test(path.basename(f)) && versions.has(f.split("/")[0])) { const at = real(path.join(doc, f)); if (at) parts.push([`${f.split("/")[0]} ${versions.get(f.split("/")[0])}`, at]); }
  const intro = "Nessari Solo carries these, unchanged except for library file names. The programs come from packages.termux.dev (source and build recipes: https://github.com/termux/termux-packages).\nsherpa-onnx 2.0.4 and MediaPipe 1.0.1: Apache License 2.0. ONNX Runtime: MIT. Whisper base.en and Silero VAD: MIT.\n";
  const seen = new Map(); for (const [n, f] of parts) { const t = fs.readFileSync(f, "utf8"); seen.set(t, [...(seen.get(t) || []), n]); }
  fs.writeFileSync(path.join(WORK, "code/public/licences.txt"), intro + [...seen].map(([t, n]) => `\n\n======== ${n.join(", ")} ========\n\n${t}`).join(""));
}
fs.writeFileSync(path.join(WORK, "code/parts.json"), JSON.stringify({ solo: fs.readFileSync(path.join(HERE, "version"), "utf8").trim(), termux: Object.fromEntries(versions), sherpa: "2.0.4", voice: "supertonic-3 int8", hearing: "whisper base.en int8" }, null, 1));
console.log("Packing");
const bin = n => path.join(PREFIX, "bin", n);
console.log(sh(process.execPath, [path.join(REPO, "scripts/apk-brain.js"), base, out, bin("llama-server"), "--server", bin("node"), "--code", path.join(WORK, "code"), "--rename", "--also", path.join(WORK, "also"), ...["tesseract", "pdftotext", "pdfinfo"].flatMap(p => ["--program", `${p}=${bin(p)}`])], { env: { ...process.env, PREFIX, LD_LIBRARY_PATH: "" } }).trim());
console.log(`Whole: ${check(out)} files for the phone's processor, ${(fs.statSync(out).size / 1048576).toFixed(0)} MB. Unsigned: ${out}`);
