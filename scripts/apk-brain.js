#!/usr/bin/env node
// Packs her offline brain program (and her offline hearing program) into her Android app, on the phone, before
// the app is signed.
//
// Android only lets an app run a program that came inside the app itself, unpacked from the app's library
// folder, and only if it is named like a library (lib….so). So the brain program this phone already has (the one
// robot-brain-build made, or the one from Termux) is copied into the app as lib/arm64-v8a/libllama-server.so,
// together with every library it needs that isn't part of Android. Her app then runs it as its own child
// (app/…/BrainHost.java), which is what gets her brain onto the fast cores while she is on the screen. Her
// hearing program (whisper-server) goes in the same way, as libwhisper-server.so.
//
//   node apk-brain.js <app.apk> <out.apk> <llama-server> [--hearing <whisper-server>] [--note file.json]
// Exit 0: packed. Exit 3: this brain program can't be packed (the reason is printed); the app is still fine
// without it, and her brain then stays in Termux. A hearing program that can't be packed is only left out
// (the reason is printed), and her hearing stays in Termux.
import fs from "fs";
import path from "path";
import zlib from "zlib";

const [src, out, prog, ...rest] = process.argv.slice(2);
if (!src || !out || !prog) { console.error("use: node apk-brain.js <app.apk> <out.apk> <llama-server> [--note file.json]"); process.exit(2); }
const noteAt = rest.indexOf("--note") >= 0 ? rest[rest.indexOf("--note") + 1] : "";
const hearing = rest.indexOf("--hearing") >= 0 ? rest[rest.indexOf("--hearing") + 1] : "";
const cant = why => { console.error("Her brain program can't be packed into her app: " + why); process.exit(3); };

// ---------- what a program needs: read from the program file itself ----------
// -> { arch, needed: ["libc++_shared.so", …], paths: [folders it says to look in] }, or null if it isn't a 64-bit program
function elf(file) {
  const fd = fs.openSync(file, "r");
  try {
    const head = Buffer.alloc(64); fs.readSync(fd, head, 0, 64, 0);
    if (head.readUInt32BE(0) !== 0x7f454c46 || head[4] !== 2 || head[5] !== 1) return null;
    const arch = { 183: "arm64-v8a", 62: "x86_64" }[head.readUInt16LE(18)] || "";
    const phoff = Number(head.readBigUInt64LE(32)), phentsize = head.readUInt16LE(54), phnum = head.readUInt16LE(56);
    const ph = Buffer.alloc(phentsize * phnum); fs.readSync(fd, ph, 0, ph.length, phoff);
    const loads = []; let dyn = null;
    for (let i = 0; i < phnum; i++) {
      const o = i * phentsize, type = ph.readUInt32LE(o), offset = Number(ph.readBigUInt64LE(o + 8)), vaddr = Number(ph.readBigUInt64LE(o + 16)), filesz = Number(ph.readBigUInt64LE(o + 32));
      if (type === 1) loads.push({ offset, vaddr, filesz }); else if (type === 2) dyn = { offset, filesz };
    }
    if (!dyn) return { arch, needed: [], paths: [] };
    const d = Buffer.alloc(dyn.filesz); fs.readSync(fd, d, 0, d.length, dyn.offset);
    const tags = []; let strtab = 0;
    for (let o = 0; o + 16 <= d.length; o += 16) { const tag = Number(d.readBigInt64LE(o)), val = Number(d.readBigUInt64LE(o + 8)); if (tag === 0) break; if (tag === 5) strtab = val; tags.push([tag, val]); }
    const seg = loads.find(l => strtab >= l.vaddr && strtab < l.vaddr + l.filesz); if (!seg) return { arch, needed: [], paths: [] };
    const str = at => { const b = Buffer.alloc(512); const n = fs.readSync(fd, b, 0, 512, seg.offset + (strtab - seg.vaddr) + at); const end = b.indexOf(0); return b.toString("utf8", 0, end < 0 ? n : end); };
    const needed = tags.filter(t => t[0] === 1).map(t => str(t[1]));
    const paths = tags.filter(t => t[0] === 15 || t[0] === 29).flatMap(t => str(t[1]).split(":")).filter(Boolean).map(p => p.replace(/\$\{?ORIGIN\}?/g, path.dirname(fs.realpathSync(file))));
    return { arch, needed, paths };
  } finally { fs.closeSync(fd); }
}

// What one program needs packed with it: itself, and every library it uses that isn't part of Android.
// Its libraries are looked for beside it, where it says, and where Termux keeps its own. A library found in none
// of those is one of Android's (libc, libm, libdl, liblog …), which every app already has.
function gather(file, what) {
  const e = elf(file);
  if (!e) throw new Error(`${file} isn't a 64-bit program`);
  if (!e.arch) throw new Error("it was built for a kind of processor Android apps don't run on");
  const dirs = [...new Set([path.dirname(fs.realpathSync(file)), ...e.paths, ...(process.env.LD_LIBRARY_PATH || "").split(":"), process.env.PREFIX ? path.join(process.env.PREFIX, "lib") : ""].filter(Boolean))];
  const libs = new Map();                                    // name in the app -> file on the phone
  const queue = [...e.needed];
  while (queue.length) {
    const name = queue.shift(); if (libs.has(name)) continue;
    const found = dirs.map(d => path.join(d, name)).find(f => { try { return fs.statSync(f).isFile(); } catch { return false; } });
    if (!found) continue;
    if (!/^lib[A-Za-z0-9_.+-]+\.so$/.test(name)) throw new Error(`it needs "${name}", and Android only unpacks libraries named lib….so. ${what}`);
    libs.set(name, found);
    const l = elf(found); if (l) queue.push(...l.needed);
  }
  return { arch: e.arch, libs };
}
let main; try { main = gather(prog, "A brain program built by robot-brain-build doesn't have this problem."); } catch (e) { cant(e.message); }
const libs = main.libs;
let ears = null;
if (hearing) {
  try {
    ears = gather(hearing, "The one robot-hearing-setup builds doesn't have this problem.");
    if (ears.arch !== main.arch) throw new Error("it was built for a different kind of processor than her brain program");
    for (const [name, file] of ears.libs) {
      if (libs.has(name) && fs.realpathSync(libs.get(name)) !== fs.realpathSync(file) && !fs.readFileSync(libs.get(name)).equals(fs.readFileSync(file))) throw new Error(`it needs its own "${name}", different from the one her brain program uses`);
    }
    for (const [name, file] of ears.libs) libs.set(name, file);
  } catch (e) { ears = null; console.log("Her hearing program can't be packed into her app, so her hearing stays in Termux: " + e.message); }
}

// ---------- adding files to the app (an APK is a zip: the files, then a list of them, then where the list is) ----------
const apk = fs.readFileSync(src);
let end = apk.length - 22; while (end >= 0 && apk.readUInt32LE(end) !== 0x06054b50) end--;
if (end < 0) cant("the app file is damaged (no end-of-archive record)");
const count = apk.readUInt16LE(end + 10), cdSize = apk.readUInt32LE(end + 12), cdAt = apk.readUInt32LE(end + 16);
if (cdAt + cdSize !== end) cant("the app file is already signed; this works on the unsigned one");
const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = buf => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const pieces = [apk.subarray(0, cdAt)], directory = [apk.subarray(cdAt, end)];
let at = cdAt, added = 0, bytes = 0;
function add(name, file) {
  const data = fs.readFileSync(file), packed = zlib.deflateRawSync(data, { level: 6 }), n = Buffer.from(name), crc = crc32(data);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
  local.writeUInt16LE(0, 10); local.writeUInt16LE(0x5c21, 12);                                       // (a fixed date, 2026-01-01: the same input gives the same app)
  local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(0x0314, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10);
  central.writeUInt16LE(0, 12); central.writeUInt16LE(0x5c21, 14); central.writeUInt32LE(crc, 16); central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(n.length, 28); central.writeUInt32LE((0o100755 << 16) >>> 0, 38); central.writeUInt32LE(at, 42);
  pieces.push(local, n, packed); directory.push(central, n);
  at += 30 + n.length + packed.length; added++; bytes += data.length;
}
add(`lib/${main.arch}/libllama-server.so`, prog);
if (ears) add(`lib/${main.arch}/libwhisper-server.so`, hearing);
for (const [name, file] of [...libs].sort()) add(`lib/${main.arch}/${name}`, file);
const cd = Buffer.concat(directory), tail = Buffer.from(apk.subarray(end));
tail.writeUInt16LE(count + added, 8); tail.writeUInt16LE(count + added, 10); tail.writeUInt32LE(cd.length, 12); tail.writeUInt32LE(at, 16);
fs.writeFileSync(out, Buffer.concat([...pieces, cd, tail]));

const st = fs.statSync(prog), hst = ears ? fs.statSync(hearing) : null;
if (noteAt) fs.writeFileSync(noteAt, JSON.stringify({ program: fs.realpathSync(prog), size: st.size, mtime: Math.round(st.mtimeMs), libs: [...libs.keys()].sort(), arch: main.arch, at: new Date().toISOString(),
  ...(ears ? { hearing: { program: fs.realpathSync(hearing), size: hst.size, mtime: Math.round(hst.mtimeMs) } } : {}) }) + "\n");
const many = libs.size === 1 ? "y" : "ies", both = ears ? "they need" : "it needs";
console.log(`Packed her brain program (${(st.size / 1048576).toFixed(1)} MB)${ears ? `, her hearing program (${(hst.size / 1048576).toFixed(1)} MB)` : ""}${libs.size ? ` and ${libs.size} librar${many} ${both} (${[...libs.keys()].sort().join(", ")})` : ""} into her app.`);
