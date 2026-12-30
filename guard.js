// Who is allowed to ask her anything. Coming from this phone isn't enough: a web page open in a browser here, or one
// that points its own name at 127.0.0.1 (DNS rebinding), also arrives from this phone. So a request has to name her
// by this phone's own address, and if a browser says which page sent it, that page has to be hers. Her scripts and
// her app's own Java send no Origin at all, and pass. Another APP on the phone can still write whatever it likes,
// which is why running code also needs the key below.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

/** Why a request from this phone is refused, or "" if it may go on. api: also refuse what a browser marks cross-site. */
export function refused(req, port, api = true) {
  const h = req.headers || {}, host = String(h.host || "").toLowerCase();
  if (![`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`].includes(host)) return "not addressed to this phone";
  if (h.origin !== undefined && String(h.origin).toLowerCase() !== "http://" + host) return "sent by another web page";
  const site = h["sec-fetch-site"];
  if (api && site && site !== "same-origin" && site !== "none") return "sent by another web page";
  return "";
}

// ---------------- the key for running code ----------------
// Kept in her home, NOT in data/: the Files routes read anything in data/, and another app can ask them. Her app's
// screen is handed it by the app itself (MainActivity runKey); a browser has it typed in once (Settings > Advanced).
const NAME = ".nessari-run-key";
export const keyFile = (home = process.env.HOME || "") => path.join(home, NAME);
/** The key, made the first time. "" if it can't be kept: then no code runs. */
export function runKey(home) {
  const f = keyFile(home);
  const read = () => { try { const k = fs.readFileSync(f, "utf8").trim(); return k.length >= 16 ? k : ""; } catch { return ""; } };
  if (read()) return read();
  try { fs.writeFileSync(f, crypto.randomBytes(12).toString("hex") + "\n", { mode: 0o600 }); fs.chmodSync(f, 0o600); } catch {}
  return read();
}
export function keyMatches(given, key) {
  const a = Buffer.from(String(given || "")), b = Buffer.from(String(key || ""));
  return b.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}
