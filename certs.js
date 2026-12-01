// (v2.29) Who her server trusts online when it runs inside her app. The node there was built to read the system's
// certificate list, and SSL_CERT_DIR pointed at Android's folder, but Android names those files by an older hash than
// the one OpenSSL looks them up by, so no certificate was ever found ("unable to get local issuer certificate") and
// her online brains couldn't be reached. Here Android's own trusted list (the system one, not certificates a user or an
// app added) is read into one file and handed to node. Certificate checks stay on, always.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";

// (Android 14 and later keep the list in the Conscrypt module; older ones in /system)
export const ANDROID_CA_DIRS = ["/apex/com.android.conscrypt/cacerts", "/system/etc/security/cacerts"];
export const pemsFrom = text => String(text || "").replace(/\r/g, "").match(/-----BEGIN CERTIFICATE-----\n[\s\S]+?\n-----END CERTIFICATE-----/g) || [];

export function androidCAs(dirs = ANDROID_CA_DIRS) {
  const seen = new Set();
  for (const d of dirs) {
    let names = []; try { names = fs.readdirSync(d); } catch { continue; }
    for (const n of names) { try { for (const p of pemsFrom(fs.readFileSync(path.join(d, n), "utf8"))) seen.add(p); } catch {} }
  }
  return [...seen];
}

/** Hands node Android's trusted list: as SSL_CERT_FILE (read when the first secure connection is made) and, where node
 *  can, straight into its default list. Returns how many certificates, and how. */
export function trustAndroid({ dirs, out, env = process.env } = {}) {
  const pems = androidCAs(dirs);
  if (!pems.length) return { n: 0, file: "", set: false };
  let file = "";
  if (out) { try { fs.writeFileSync(out, pems.join("\n") + "\n"); file = out; if (!env.SSL_CERT_FILE) env.SSL_CERT_FILE = out; } catch {} }
  let set = false;
  if (typeof tls.setDefaultCACertificates === "function") {
    try { const bundled = typeof tls.getCACertificates === "function" ? tls.getCACertificates("bundled") : []; tls.setDefaultCACertificates([...new Set([...bundled, ...pems])]); set = true; } catch {}
  }
  return { n: pems.length, file, set };
}

/** Who signed the certificate a site shows this phone: to name what's in the way when a check fails (PCAPdroid's own
 *  certificate when its decryption is on). Only looks: nothing is sent over it, and it's closed at once. */
export function issuerOf(host, port = 443, ms = 6000) {
  return new Promise(resolve => {
    let done = false; const end = v => { if (!done) { done = true; try { s.destroy(); } catch {} resolve(v); } };
    const s = tls.connect({ host, port, servername: host, rejectUnauthorized: false }, () => {
      const c = s.getPeerCertificate(true) || {}; let top = c; const seen = new Set();
      while (top.issuerCertificate && top.issuerCertificate !== top && !seen.has(top.fingerprint256)) { seen.add(top.fingerprint256); top = top.issuerCertificate; }
      const name = x => [x?.O, x?.CN].filter(Boolean).join(" / ");
      end({ issuer: name(c.issuer), root: name(top.issuer || top.subject) });
    });
    s.on("error", () => end(null)); s.setTimeout(ms, () => end(null));
  });
}

export let trusted = { n: 0, file: "", set: false };
if (process.env.NESSARI_HOST === "app" && !process.env.NESSARI_KEEP_CA) {
  trusted = trustAndroid({ out: path.join(process.env.TMPDIR || os.tmpdir(), "android-cacerts.pem") });
  console.log(`trusted certificates: ${trusted.n} from Android${trusted.set ? " (set in node)" : ""}${trusted.file ? " (SSL_CERT_FILE)" : ""}`);
}
