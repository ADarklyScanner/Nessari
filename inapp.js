// What changes when her server runs inside her own app instead of in Termux (v2.06).
//
// Android closes Termux whenever it wants the memory, and her server went with it: she lost her train of thought,
// or couldn't answer at all, until Termux was started again. Her brain and her hearing had already moved into her
// app (BrainHost.java), and her brain kept going every time Termux was closed. Now her server lives there too
// (ServerHost.java runs apphost.js, which runs this server). Termux stays her workshop: robot-go updates her from
// there, and a small helper there (scripts/termux-helper.js) runs the few things only Termux can, while Termux is
// up: her Piper voice, the Termux:API extras, the phone controls (adb). When Termux is closed those wait, and the
// rest of her carries on.
//
// Her app keeps the same layout Termux has, under its own storage: HOME/robot (her code), HOME/robot/data (her
// files) and HOME/models (her brain and hearing models: links to the copies her app already keeps).
import fs from "node:fs";
import path from "node:path";
import { execFile as realExecFile } from "node:child_process";

export const IN_APP = process.env.NESSARI_HOST === "app";
export const HELPER = "http://127.0.0.1:" + (process.env.NESSARI_HELPER_PORT || 3002);
const HOME = () => process.env.HOME || "";
const TERMUX_HOME = "/data/data/com.termux/files/home";

/** A program packed into her app (robot-app puts them there, named like libraries), or "". */
export function packed(name) {
  if (!IN_APP || !process.env.NESSARI_LIB) return "";
  const p = path.join(process.env.NESSARI_LIB, name);
  try { return fs.statSync(p).isFile() ? p : ""; } catch { return ""; }
}

/** What to run for a small program of Termux's: the copy packed into her app (Nessari Solo has tesseract, pdftotext
 *  and pdfinfo that way), or its plain name. */
export const own = cmd => /^[a-z]+$/.test(cmd) && packed(`libprog-${cmd}.so`) || cmd;

/** A path written in Termux (in config.json, .brain-model…) as it is inside her app: the same file under her app's
 *  home, or, for a model, the one of that name in HOME/models. Outside her app it is left as it is. */
export function here(p) {
  p = String(p || "");
  if (!IN_APP || !p) return p;
  if (p.startsWith(TERMUX_HOME + "/")) p = path.join(HOME(), p.slice(TERMUX_HOME.length + 1));
  try { if (fs.existsSync(p)) return p; } catch {}
  if (/\.(gguf|bin|onnx)$/i.test(p)) return path.join(HOME(), "models", path.basename(p));
  return p;
}

/** The other way: a path inside her app as Termux would write it (for a file both read, like .brain-model). */
export function there(p) {
  p = String(p || "");
  const h = HOME();
  if (!IN_APP || !h || !p.startsWith(h + "/")) return p;
  return path.join(TERMUX_HOME, p.slice(h.length + 1));
}

/** The models Termux has that her app doesn't keep a copy of yet: their names and sizes (robot-hand pushes this list).
 *  kind: "brain" (.gguf), "hearing" (ggml-*.bin), "voice" (Piper .onnx). */
export function termuxModels(kind) {
  if (!IN_APP) return [];
  let list = []; try { list = JSON.parse(fs.readFileSync(path.join(process.env.ROBOT_DATA || "", ".termux-models.json"), "utf8")).models || []; } catch {}
  return list.filter(m => !kind || m.kind === kind);
}

// ---------------- the helper in Termux ----------------
// Things only Termux can do (its programs can't be run from her app), asked of Termux's helper while it is up.
// Asked only for these: Termux:API, the phone controls, and starting her brain or voice there.
export const forTermux = cmd => /^termux-[a-z-]+$/.test(cmd) || cmd === "adb" || cmd === "pdftotext" || cmd === "pdfinfo";
let helperDownAt = 0;
export async function helper(p, body, ms = 8000) {
  if (Date.now() - helperDownAt < 5000) throw new Error("Termux isn't running");
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(HELPER + p, { method: body === undefined ? "GET" : "POST", signal: ctl.signal,
      headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return r;
  } catch (e) { if (!ctl.signal.aborted) helperDownAt = Date.now(); throw new Error("Termux isn't running"); }
  finally { clearTimeout(t); }
}
export async function helperUp() { try { return (await helper("/status", undefined, 1500)).ok; } catch { return false; } }

// Whether Termux is running a brain or hearing of its own right now (her app can't see Termux's programs, so its
// helper says). Answered from what it said last, at most a few seconds ago, so asking never makes anyone wait.
let tstate = { at: 0, up: false, brain: false, hearing: false };
export function termuxState() {
  if (IN_APP && Date.now() - tstate.at > 4000) {
    tstate.at = Date.now();
    helper("/status", undefined, 1500).then(r => r.json())
      .then(j => { tstate = { at: Date.now(), up: true, brain: !!j.brain, hearing: !!j.hearing }; })
      .catch(() => { tstate = { at: Date.now(), up: false, brain: false, hearing: false }; });
  }
  return tstate;
}
/** Has Termux stop its own brain or hearing ("brain" | "hearing"), so her app's can take the port. */
export function stopInTermux(what) { tstate[what] = false; return helper("/stop", { what }).then(() => true, () => false); }

/** child_process.execFile, except that inside her app a Termux program is run by Termux's helper (when Termux is up).
 *  Same callback: (err, stdout, stderr). */
export function execFile(cmd, args, opts, cb) {
  if (typeof opts === "function") { cb = opts; opts = {}; }
  opts = opts || {};
  const mine = own(cmd);
  if (!IN_APP || mine !== cmd || !forTermux(cmd)) return realExecFile(mine, args, opts, cb);
  const binary = opts.encoding === "buffer";
  helper("/run", { cmd, args: args || [], ms: opts.timeout || 6000 }, (opts.timeout || 6000) + 3000)
    .then(async r => {
      const out = Buffer.from(await r.arrayBuffer());
      const code = Number(r.headers.get("x-code") || 0), err = r.headers.get("x-error") || "";
      const stdout = binary ? out : out.toString("utf8");
      cb && cb(code || err ? Object.assign(new Error(err || `${cmd} exited with ${code}`), { code: code || "EHELPER" }) : null, stdout, binary ? Buffer.alloc(0) : "");
    })
    .catch(e => cb && cb(Object.assign(e, { code: "ENOENT" }), binary ? Buffer.alloc(0) : "", binary ? Buffer.alloc(0) : ""));
  return { kill() {}, on() { return this; } };
}
