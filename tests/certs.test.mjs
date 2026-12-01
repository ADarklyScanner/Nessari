// (v2.29) Inside her app, node couldn't check any site's certificate ("unable to get local issuer certificate"), so
// her online brains (Gemini, Claude) were never reached. certs.js hands node Android's own trusted list. Checks stay on.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import https from "node:https";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const hasOpenssl = spawnSync("openssl", ["version"]).status === 0;

test("Android's certificate files (a certificate, then its text) are read into a list", async () => {
  const { pemsFrom } = await import("../certs.js");
  const pem = "-----BEGIN CERTIFICATE-----\nMIIBszCCAVmgAwIBAgIUQ\n-----END CERTIFICATE-----";
  assert.deepEqual(pemsFrom(pem + "\nCertificate:\n    Data:\n        Version: 3 (0x2)\n"), [pem]);
  assert.deepEqual(pemsFrom("nothing here"), []);
});

test("with Android's list handed over, a site signed by an authority on it is reached, with checks on", { skip: !hasOpenssl && "no openssl" }, async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-ca-")), android = path.join(d, "cacerts"); fs.mkdirSync(android);
  const ossl = (...a) => execFileSync("openssl", a, { cwd: d, stdio: "pipe" });
  ossl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.pem", "-days", "2", "-subj", "/O=Test Root/CN=Test Root CA");
  ossl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "srv.key", "-out", "srv.csr", "-subj", "/CN=localhost");
  fs.writeFileSync(path.join(d, "ext"), "subjectAltName=DNS:localhost,IP:127.0.0.1\n");
  ossl("x509", "-req", "-in", "srv.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-out", "srv.pem", "-days", "2", "-extfile", "ext");
  // (the way Android keeps it: named by the old hash, the certificate followed by its text)
  fs.writeFileSync(path.join(android, "5ed36f99.0"), fs.readFileSync(path.join(d, "ca.pem"), "utf8") + "Certificate:\n    Data:\n        Version: 3 (0x2)\n");
  const srv = https.createServer({ key: fs.readFileSync(path.join(d, "srv.key")), cert: fs.readFileSync(path.join(d, "srv.pem")) }, (q, s) => s.end("ok"));
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const url = `https://localhost:${srv.address().port}/`;
  const run = trust => new Promise(resolve => {
    const code = `import { trustAndroid } from ${JSON.stringify(path.join(ROOT, "certs.js"))};
      ${trust ? `const t = trustAndroid({ dirs: [${JSON.stringify(android)}], out: ${JSON.stringify(path.join(d, "bundle.pem"))} }); if (t.n !== 1) throw new Error("read " + t.n);` : ""}
      try { const r = await fetch(${JSON.stringify(url)}); console.log("got " + await r.text()); } catch (e) { console.log("failed " + (e.cause?.code || e.message)); }`;
    const env = { ...process.env }; delete env.NESSARI_HOST; delete env.SSL_CERT_FILE; delete env.NODE_EXTRA_CA_CERTS; delete env.NODE_TLS_REJECT_UNAUTHORIZED;
    const p = spawn(process.execPath, ["--input-type=module", "-e", code], { env });     // (not spawnSync: the test's own site has to answer)
    let out = ""; p.stdout.on("data", b => out += b); p.stderr.on("data", b => out += b);
    const t = setTimeout(() => p.kill(), 20000); p.on("close", () => { clearTimeout(t); resolve(out); });
  });
  try {
    assert.match(await run(false), /failed (UNABLE_TO_GET_ISSUER_CERT_LOCALLY|SELF_SIGNED|DEPTH_ZERO|UNABLE_TO_VERIFY)/, "without it, the check fails (it isn't turned off)");
    assert.match(await run(true), /got ok/);
    assert.ok(fs.readFileSync(path.join(d, "bundle.pem"), "utf8").includes("BEGIN CERTIFICATE"));
  } finally { srv.close(); fs.rmSync(d, { recursive: true, force: true }); }
});

test("her server loads certs.js first, and never turns certificate checks off", () => {
  const s = fs.readFileSync(path.join(ROOT, "server.js"), "utf8");
  assert.ok(s.indexOf('import "./certs.js"') < s.indexOf('import http from "node:http"'));
  for (const f of ["server.js", "certs.js", "apphost.js", "phone.js"]) {
    const t = fs.readFileSync(path.join(ROOT, f), "utf8");
    assert.doesNotMatch(t, /NODE_TLS_REJECT_UNAUTHORIZED/);
    assert.equal((t.match(/rejectUnauthorized:\s*false/g) || []).length, f === "certs.js" ? 1 : 0, "only issuerOf, which sends nothing");
  }
  assert.match(fs.readFileSync(path.join(ROOT, "install.sh"), "utf8"), /"\$SRC\/certs\.js"/);
});
