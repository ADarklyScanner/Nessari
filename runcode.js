// Her running code, when running it beats guessing. Not a security sandbox: a throwaway folder, a short time limit, nothing
// kept after. The same process rights as her server already has, same as Termux always gave her, nothing wider.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function run(code, { timeoutMs = 4000, maxOut = 4000 } = {}) {
  return new Promise(resolve => {
    let dir;
    try { dir = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-run-")); }
    catch (e) { return resolve({ ok: false, text: "Couldn't even start: " + e.message }); }
    const file = path.join(dir, "script.js");
    fs.writeFileSync(file, String(code ?? "").slice(0, 20000));
    const started = Date.now();
    execFile(process.execPath, [file], { timeout: timeoutMs, cwd: dir, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      fs.rm(dir, { recursive: true, force: true }, () => {});
      const out = String(stdout || "").slice(0, maxOut), errOut = String(stderr || "").slice(0, maxOut), ms = Date.now() - started;
      if (err?.killed || err?.signal === "SIGTERM") return resolve({ ok: false, ms, text: `Took too long (over ${timeoutMs}ms) and was stopped before it finished.` });
      if (err) return resolve({ ok: false, ms, text: `Error: ${String(err.message || err).split("\n").slice(0, 6).join("\n").slice(0, maxOut)}${errOut ? "\n" + errOut : ""}` });
      resolve({ ok: true, ms, text: out || "(ran, nothing printed — use console.log to see something)" });
    });
  });
}
