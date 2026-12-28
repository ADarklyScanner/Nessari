#!/usr/bin/env node
// Packs her offline brain program (and her offline hearing program) into her Android app, on the phone, before
// the app is signed.
//
// Android only lets an app run a program that came inside the app itself, unpacked from the app's library
// folder, and only if it is named like a library (lib….so). So the brain program this phone already has (the one
// robot-brain-build made, or the one from Termux) is copied into the app as lib/arm64-v8a/libllama-server.so,
// together with every library it needs that isn't part of Android. Her app then runs it as its own child
// (app/…/BrainHost.java), which is what gets her brain onto the fast cores while she is on the screen. Her
// hearing program (whisper-server) goes in the same way, as libwhisper-server.so. And since v2.06 her server too:
// Termux's node program, as libnode.so, with a copy of her code (libnessari-code.so, a zip her app unpacks the
// first time), so Android closing Termux no longer takes her server with it (app/…/ServerHost.java).
//
//   node apk-brain.js <app.apk> <out.apk> <llama-server> [--hearing <whisper-server>] [--server <node> --code <dir>] [--note file.json]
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
const serverProg = rest.indexOf("--server") >= 0 ? rest[rest.indexOf("--server") + 1] : "";
const codeDir = rest.indexOf("--code") >= 0 ? rest[rest.indexOf("--code") + 1] : "";
const also = rest.indexOf("--also") >= 0 ? rest[rest.indexOf("--also") + 1] : "";      // (Nessari Solo: a folder of lib….so files that go in as they are)
const programs = rest.flatMap((a, i) => a === "--program" ? [rest[i + 1].split("=")] : []);      // (Nessari Solo: --program tesseract=<file>, packed with its libraries as libprog-tesseract.so)
const rename = rest.includes("--rename");      // (Nessari Solo: her brain program is Termux's own, so its libraries get plain names too, as node's do)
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
// A library with a version on the end of its name (libz.so.1, libcrypto.so.3) can't go into an app as it is. With
// rename, it goes in as libz1.so, libcrypto3.so…, and every program and library that names it is changed to match.
export const plainName = name => { const m = name.match(/^(lib[A-Za-z0-9_.+-]+?)\.so\.([0-9.]+)$/); return m ? `${m[1]}${m[2].replace(/\./g, "")}.so` : name; };
function gather(file, what, rename = false) {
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
    if (!/^lib[A-Za-z0-9_.+-]+\.so$/.test(rename ? plainName(name) : name)) throw new Error(`it needs "${name}", and Android only unpacks libraries named lib….so. ${what}`);
    libs.set(name, found);
    const l = elf(found); if (l) queue.push(...l.needed);
  }
  return { arch: e.arch, libs };
}
// The strings a program keeps its library names in (.dynstr), changed in place: each "libz.so.1" becomes "libz1.so"
// (always shorter, so nothing moves), wherever it is named (what it needs, its own name, version requirements).
export function renamed(buf, names) {
  const out = Buffer.from(buf);
  if (out.readUInt32BE(0) !== 0x7f454c46 || out[4] !== 2) return out;
  const phoff = Number(out.readBigUInt64LE(32)), phentsize = out.readUInt16LE(54), phnum = out.readUInt16LE(56);
  const loads = []; let dyn = null;
  for (let i = 0; i < phnum; i++) { const o = phoff + i * phentsize, type = out.readUInt32LE(o), offset = Number(out.readBigUInt64LE(o + 8)), vaddr = Number(out.readBigUInt64LE(o + 16)), filesz = Number(out.readBigUInt64LE(o + 32));
    if (type === 1) loads.push({ offset, vaddr, filesz }); else if (type === 2) dyn = { offset, filesz }; }
  if (!dyn) return out;
  let strtab = 0, strsz = 0;
  for (let o = dyn.offset; o + 16 <= dyn.offset + dyn.filesz; o += 16) { const tag = Number(out.readBigInt64LE(o)), val = Number(out.readBigUInt64LE(o + 8)); if (tag === 0) break; if (tag === 5) strtab = val; if (tag === 10) strsz = val; }
  const seg = loads.find(l => strtab >= l.vaddr && strtab < l.vaddr + l.filesz); if (!seg || !strsz) return out;
  const start = seg.offset + (strtab - seg.vaddr), end = start + strsz;
  for (const name of names) {
    const to = plainName(name); if (to === name) continue;
    const from = Buffer.from("\0" + name + "\0");
    for (let i = out.indexOf(from, start - 1); i >= 0 && i < end; i = out.indexOf(from, i + 1)) {
      const b = Buffer.alloc(name.length); b.write(to); b.copy(out, i + 1);      // (the rest of the old name becomes zeros)
    }
  }
  return out;
}
let main; try { main = gather(prog, "A brain program built by robot-brain-build doesn't have this problem.", rename); } catch (e) { cant(e.message); }
const libs = main.libs, mainNames = [...libs.keys()];
if (rename) for (const n of mainNames) if (plainName(n) !== n) { libs.set(plainName(n), libs.get(n)); libs.delete(n); }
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

// Her server (v2.06): Termux's node, its libraries renamed where they need it. If it can't go in, it is only left
// out, and her server stays in Termux.
let srv = null;
if (serverProg && codeDir) {
  try {
    srv = gather(serverProg, "", true);
    if (srv.arch !== main.arch) throw new Error("node was built for a different kind of processor than her brain program");
    for (const [name, file] of srv.libs) {
      const n = plainName(name);
      const same = [...libs].find(([k]) => k === n);
      if (same && fs.realpathSync(same[1]) !== fs.realpathSync(file) && !fs.readFileSync(same[1]).equals(fs.readFileSync(file))) throw new Error(`node needs its own "${name}", different from the one her brain program uses`);
    }
  } catch (e) { srv = null; console.log("Her server can't be packed into her app, so it stays in Termux: " + e.message); }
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
  const data = Buffer.isBuffer(file) ? file : fs.readFileSync(file), packed = zlib.deflateRawSync(data, { level: 6 }), n = Buffer.from(name), crc = crc32(data);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
  local.writeUInt16LE(0, 10); local.writeUInt16LE(0x5c21, 12);                                       // (a fixed date, 2026-01-01: the same input gives the same app)
  local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(0x0314, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10);
  central.writeUInt16LE(0, 12); central.writeUInt16LE(0x5c21, 14); central.writeUInt32LE(crc, 16); central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(n.length, 28); central.writeUInt32LE((0o100755 << 16) >>> 0, 38); central.writeUInt32LE(at, 42);
  pieces.push(local, n, packed); directory.push(central, n);
  at += 30 + n.length + packed.length; added++; bytes += data.length;
}
const mine = f => rename ? renamed(fs.readFileSync(f), mainNames) : f;
add(`lib/${main.arch}/libllama-server.so`, mine(prog));
if (ears) add(`lib/${main.arch}/libwhisper-server.so`, hearing);
for (const [name, file] of [...libs].sort()) add(`lib/${main.arch}/${name}`, mine(file));
let codeFiles = 0;
if (srv) {
  const all = [...srv.libs.keys()];
  add(`lib/${main.arch}/libnode.so`, renamed(fs.readFileSync(serverProg), all));
  for (const [name, file] of [...srv.libs].sort()) { const n = plainName(name); if (!libs.has(n)) add(`lib/${main.arch}/${n}`, renamed(fs.readFileSync(file), all)); }
  const zip = codeZip(codeDir); codeFiles = zip.files;
  add(`lib/${main.arch}/libnessari-code.so`, zip.buf);
}
if (programs.length || also) {
  const has = new Map([...libs].map(([n, f]) => [n, f])); if (srv) for (const [n, f] of srv.libs) has.set(plainName(n), f);
  for (const [name, file] of programs) {
    let p; try { p = gather(file, "", true); } catch (e) { cant(`${name}: ${e.message}`); }
    const all = [...p.libs.keys()];
    add(`lib/${main.arch}/libprog-${name}.so`, renamed(fs.readFileSync(file), all));
    for (const [lib, f] of [...p.libs].sort()) {
      const n = plainName(lib);
      if (!has.has(n)) { has.set(n, f); add(`lib/${main.arch}/${n}`, renamed(fs.readFileSync(f), all)); }
      else if (fs.realpathSync(has.get(n)) !== fs.realpathSync(f)) cant(`${name} needs a "${lib}" of its own`);
    }
  }
  if (also) for (const f of fs.readdirSync(also).sort()) { if (!/^lib[A-Za-z0-9_.+-]+\.so$/.test(f) || has.has(f)) cant(`"${f}" can't go in under that name`); add(`lib/${main.arch}/${f}`, path.join(also, f)); }
}
// Her code, as a zip (her app unpacks it into its own storage the first time, and after each new app).
function codeZip(dir) {
  const isCode = rel => /^[^/]+\.(js|mjs|json)$/.test(rel) && !/^(robot-hand|termux-helper|apk-brain|apk-sign)\.js$|^package-lock\.json$/.test(rel) || /^(public|library|seed)\//.test(rel);
  const walk = (d, out = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name), rel = path.relative(dir, f).split(path.sep).join("/");
    if (/(^|\/)(node_modules|\.git|data)(\/|$)/.test(rel)) continue; if (e.isDirectory()) walk(f, out); else if (e.isFile() && isCode(rel)) out.push(rel); } return out; };
  const loc = [], cen = []; let off = 0, n = 0;
  for (const rel of walk(dir).sort()) {
    const data = fs.readFileSync(path.join(dir, rel)), packed = zlib.deflateRawSync(data, { level: 6 }), name = Buffer.from(rel), crc = crc32(data);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(0x0800, 6); l.writeUInt16LE(8, 8); l.writeUInt16LE(0x5c21, 12);
    l.writeUInt32LE(crc, 14); l.writeUInt32LE(packed.length, 18); l.writeUInt32LE(data.length, 22); l.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10); c.writeUInt16LE(0x5c21, 14);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(packed.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    loc.push(l, name, packed); cen.push(c, name); off += 30 + name.length + packed.length; n++;
  }
  const cd = Buffer.concat(cen), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(n, 8); e.writeUInt16LE(n, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return { buf: Buffer.concat([...loc, cd, e]), files: n };
}
const cd = Buffer.concat(directory), tail = Buffer.from(apk.subarray(end));
tail.writeUInt16LE(count + added, 8); tail.writeUInt16LE(count + added, 10); tail.writeUInt32LE(cd.length, 12); tail.writeUInt32LE(at, 16);
fs.writeFileSync(out, Buffer.concat([...pieces, cd, tail]));

const st = fs.statSync(prog), hst = ears ? fs.statSync(hearing) : null;
if (noteAt) fs.writeFileSync(noteAt, JSON.stringify({ program: fs.realpathSync(prog), size: st.size, mtime: Math.round(st.mtimeMs), libs: [...libs.keys()].sort(), arch: main.arch, at: new Date().toISOString(),
  ...(ears ? { hearing: { program: fs.realpathSync(hearing), size: hst.size, mtime: Math.round(hst.mtimeMs) } } : {}),
  ...(srv ? { server: { program: fs.realpathSync(serverProg), libs: [...srv.libs.keys()].map(plainName).sort(), code: codeFiles } } : {}) }) + "\n");
const many = libs.size === 1 ? "y" : "ies", both = ears ? "they need" : "it needs";
if (srv) console.log(`Packed her server (node, ${(fs.statSync(serverProg).size / 1048576).toFixed(1)} MB, with ${srv.libs.size} librar${srv.libs.size === 1 ? "y" : "ies"}) and ${codeFiles} files of her code into her app.`);
console.log(`Packed her brain program (${(st.size / 1048576).toFixed(1)} MB)${ears ? `, her hearing program (${(hst.size / 1048576).toFixed(1)} MB)` : ""}${libs.size ? ` and ${libs.size} librar${many} ${both} (${[...libs.keys()].sort().join(", ")})` : ""} into her app.`);
