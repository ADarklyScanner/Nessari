// Her Update button (v2.10): run where git and her scripts are (Termux). Says "current" or "offline", or starts
// scripts/robot-button.sh on its own, so it carries on while it stops and restarts whoever started it.
import fs from "node:fs";
import path from "node:path";
import { execFile, spawn } from "node:child_process";

let startedAt = 0;
export async function update(dir) {
  const script = path.join(dir, "robot-button.sh");
  if (Date.now() - startedAt < 5 * 60000) return { state: "updating" };          // (one at a time)
  const found = await new Promise(done => execFile("bash", [script, "check"], { timeout: 30000 }, (err, out) => done(err ? "" : String(out).trim())));
  if (found === "current" || found === "offline") return { state: found };
  if (found !== "new") return { state: "error", error: "The update check didn't run." };
  const log = fs.openSync(path.join(dir, "data", "logs", "update.log"), "w");
  const c = spawn("bash", [script], { detached: true, stdio: ["ignore", log, log] }); c.on("error", () => { startedAt = 0; }); c.unref();
  fs.closeSync(log);
  startedAt = Date.now();
  return { state: "updating" };
}
