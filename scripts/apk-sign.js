#!/usr/bin/env node
// Signs her Android app on the phone, with a key that is made on the phone and never leaves it.
//
// Android only installs apps that are signed, and only lets an update replace an app when it is signed with
// the same key. The key can't live in the (public) code, so the app is published unsigned and this signs it
// here. It writes "APK Signature Scheme v2", the scheme every Android since 7 checks, using nothing but Node.
//
//   node apk-sign.js <unsigned.apk> <signed.apk> [key folder, default: your home folder]
import fs from "fs";
import path from "path";
import crypto from "crypto";
import os from "os";

// ---------- the key and its certificate (made once, kept in ~/.robot-app-key.pem and ~/.robot-app-cert.pem) ----------
const der = (tag, body) => {
  const n = body.length, len = n < 128 ? [n] : n < 256 ? [0x81, n] : n < 65536 ? [0x82, n >> 8, n & 255] : [0x83, n >> 16, (n >> 8) & 255, n & 255];
  return Buffer.concat([Buffer.from([tag, ...len]), body]);
};
const seq = (...parts) => der(0x30, Buffer.concat(parts));
const oid = hex => der(0x06, Buffer.from(hex, "hex"));
const when = d => {                                       // years up to 2049 are written one way, later years another
  const p = n => String(n).padStart(2, "0");
  const tail = p(d.getUTCMonth() + 1) + p(d.getUTCDate()) + p(d.getUTCHours()) + p(d.getUTCMinutes()) + p(d.getUTCSeconds()) + "Z";
  return d.getUTCFullYear() < 2050 ? der(0x17, Buffer.from(p(d.getUTCFullYear() % 100) + tail)) : der(0x18, Buffer.from(d.getUTCFullYear() + tail));
};
const SHA256_RSA = seq(oid("2a864886f70d01010b"), der(0x05, Buffer.alloc(0)));

function makeCert(privateKey, publicKey) {
  const serial = crypto.randomBytes(8); serial[0] &= 0x7f; if (serial[0] === 0) serial[0] = 1;
  const name = seq(der(0x31, seq(oid("550403"), der(0x0c, Buffer.from("Nessari (signed on this phone)")))));
  const from = new Date(Date.now() - 86400000), to = new Date(Date.now() + 30 * 365.25 * 86400000);
  const tbs = seq(
    der(0xa0, der(0x02, Buffer.from([2]))),                // version 3
    der(0x02, serial), SHA256_RSA, name, seq(when(from), when(to)), name,
    publicKey.export({ type: "spki", format: "der" }));
  const sig = crypto.sign("sha256", tbs, privateKey);
  return seq(tbs, SHA256_RSA, der(0x03, Buffer.concat([Buffer.from([0]), sig])));
}

function loadKey(dir) {
  const keyFile = path.join(dir, ".robot-app-key.pem"), certFile = path.join(dir, ".robot-app-cert.pem");
  if (fs.existsSync(keyFile) && fs.existsSync(certFile)) {
    const privateKey = crypto.createPrivateKey(fs.readFileSync(keyFile));
    const cert = Buffer.from(fs.readFileSync(certFile, "utf8").replace(/-----[^-]+-----|\s/g, ""), "base64");
    return { privateKey, publicKey: crypto.createPublicKey(privateKey), cert, fresh: false };
  }
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const cert = makeCert(privateKey, publicKey);
  fs.writeFileSync(keyFile, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  fs.writeFileSync(certFile, "-----BEGIN CERTIFICATE-----\n" + cert.toString("base64").match(/.{1,64}/g).join("\n") + "\n-----END CERTIFICATE-----\n", { mode: 0o600 });
  return { privateKey, publicKey, cert, fresh: true };
}

// ---------- the APK ----------
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const pre = b => Buffer.concat([u32(b.length), b]);       // "length-prefixed": its size, then the thing
const MAGIC = Buffer.from("APK Sig Block 42");

function split(apk) {
  let e = apk.length - 22;
  while (e >= 0 && apk.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error("not an APK (no end-of-archive record)");
  const cdSize = apk.readUInt32LE(e + 12);
  let cdAt = apk.readUInt32LE(e + 16), entriesEnd = cdAt;
  if (cdAt + cdSize !== e) throw new Error("unexpected APK layout");
  // already signed? drop the old signature block, which sits just before the directory
  if (cdAt >= 24 && apk.subarray(cdAt - 16, cdAt).equals(MAGIC)) entriesEnd = cdAt - Number(apk.readBigUInt64LE(cdAt - 24)) - 8;
  return { entries: apk.subarray(0, entriesEnd), cd: apk.subarray(cdAt, e), eocd: Buffer.from(apk.subarray(e)) };
}

// Android's digest of an APK: every part cut into 1 MB pieces, each piece hashed, then the hashes hashed.
function digest(parts) {
  const hashes = [];
  for (const part of parts) for (let at = 0; at < part.length; at += 1048576) {
    const piece = part.subarray(at, Math.min(part.length, at + 1048576));
    hashes.push(crypto.createHash("sha256").update(Buffer.from([0xa5])).update(u32(piece.length)).update(piece).digest());
  }
  return crypto.createHash("sha256").update(Buffer.from([0x5a])).update(u32(hashes.length)).update(Buffer.concat(hashes)).digest();
}

function sign(apk, key) {
  const { entries, cd, eocd } = split(apk);
  eocd.writeUInt32LE(entries.length, 16);                  // for the digest, the directory is taken to start where the signature block will
  const RSA_SHA256 = 0x0103;
  const signedData = Buffer.concat([
    pre(pre(Buffer.concat([u32(RSA_SHA256), pre(digest([entries, cd, eocd]))]))),
    pre(pre(key.cert)),
    pre(Buffer.alloc(0))]);
  const signature = crypto.sign("sha256", signedData, key.privateKey);
  const signer = Buffer.concat([
    pre(signedData),
    pre(pre(Buffer.concat([u32(RSA_SHA256), pre(signature)]))),
    pre(key.publicKey.export({ type: "spki", format: "der" }))]);
  const value = pre(pre(signer));
  const pair = Buffer.concat([u64(4 + value.length), u32(0x7109871a), value]);
  const size = pair.length + 8 + 16;
  const block = Buffer.concat([u64(size), pair, u64(size), MAGIC]);
  const end = Buffer.from(eocd);
  end.writeUInt32LE(entries.length + block.length, 16);    // the directory now starts after the signature block
  return Buffer.concat([entries, block, cd, end]);
}

const [src, out, dir] = process.argv.slice(2);
if (!src || !out) { console.error("use: node apk-sign.js <unsigned.apk> <signed.apk> [key folder]"); process.exit(2); }
try {
  const key = loadKey(dir || os.homedir());
  fs.writeFileSync(out, sign(fs.readFileSync(src), key));
  console.log((key.fresh ? "Made a new signing key for this phone. " : "") + "Signed: " + out);
} catch (e) { console.error("Couldn't sign the app: " + e.message); process.exit(1); }
