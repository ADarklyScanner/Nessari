// Nessari Solo's own part of her server: what only happens in the app that needs no Termux (app/solo).
//
// Her server is the same one everywhere. In Nessari Solo it runs with NESSARI_SOLO=1 and on ports of its own
// (Solo.java), her voice and hearing are answered by the app (VoiceHost.java), and the things he used to do in
// Termux are done from her page (public/solo.js), through here: a brain taken off the phone again, a key for an
// online brain, and bringing over everything the Nessari he already has remembers.
import fs from "node:fs";
import path from "node:path";

export const SOLO = process.env.NESSARI_SOLO === "1";
// The first is hers unless he picks another. (The same list as VoiceHost.java's.)
export const VOICES = ["en_US-emily", "en_US-sarah", "en_US-lily", "en_US-jessica", "en_US-olivia", "en_US-alex", "en_US-james", "en_US-robert", "en_US-sam", "en_US-daniel"];
const OTHER = "http://127.0.0.1:" + (process.env.NESSARI_OTHER_DOOR || 3001);       // the door of the Nessari he already has (apphost.js)
const HOME = () => process.env.HOME || "";
const DATA = () => process.env.ROBOT_DATA || "";
const STAGED = () => path.join(HOME(), ".bringing");

/** What Solo needs different in config.json, whatever the file says (one brought over names the other app's ports). */
export function ports() {
  if (!SOLO) return {};
  const at = p => `http://127.0.0.1:${p}`;
  return { port: Number(process.env.PORT) || 3100, localUrl: at(process.env.NESSARI_BRAIN_PORT || 8180), whisperUrl: at(process.env.NESSARI_HEARING_PORT || 8181) };
}

// ---------------- when her app starts her server (apphost.js) ----------------
/** The files she starts with, where she has none yet (install.sh does this in Termux). They come with her code, in seed/. */
export function seed(root, data) {
  const from = path.join(root, "seed"); let n = 0, names = [];
  try { names = fs.readdirSync(from); } catch {}
  for (const f of names) { const to = path.join(data, f); if (!fs.existsSync(to)) { fs.copyFileSync(path.join(from, f), to); n++; } }
  return n;
}
/** Puts in place what was brought over (bring), before her server has read anything. What was here is kept in before-bringing. */
export function putInPlace(data) {
  if (!fs.existsSync(path.join(STAGED(), ".ready"))) return 0;
  const keep = path.join(HOME(), "before-bringing");
  fs.rmSync(keep, { recursive: true, force: true });
  fs.cpSync(data, keep, { recursive: true, filter: f => !/^(logs|media|brain-saves)$/.test(path.relative(data, f)) });
  fs.rmSync(path.join(STAGED(), ".ready"));
  const n = fs.readdirSync(STAGED(), { recursive: true, withFileTypes: true }).filter(d => d.isFile()).length;
  fs.cpSync(STAGED(), data, { recursive: true, force: true, preserveTimestamps: true });
  fs.rmSync(STAGED(), { recursive: true, force: true });
  return n;
}

// ---------------- bringing her memory over ----------------
// Everything she knows, her talks, personality, notes, hobbies and settings. Not what belongs to the other app or to
// Termux: the dot files (which programs ran, how fast), its logs, and what config.json says about files over there.
// (apphost.js is only asked for here, when needed: it is what starts her server, so waiting for it any earlier would be waiting for ourselves)
const wanted = (isShared, rel, size) => isShared(rel, size) && !/(^|\/)\.[^/]*$/.test(rel) && !/^logs\//.test(rel);
export function fitted(rel, buf) {
  if (!/\.json$/.test(rel) || buf.length > 256 * 1024) return buf;
  let j; try { j = JSON.parse(buf.toString("utf8")); } catch { return buf; }
  if (!j || typeof j !== "object" || Array.isArray(j)) return buf;
  let changed = false;
  const drop = k => { if (k in j) { delete j[k]; changed = true; } };
  if (rel === "config.json") for (const k of ["port", "localUrl", "whisperUrl", "localModel", "localLora", "whisperModel"]) drop(k);
  // A voice picked over there is one of the phone's, or a Piper one that isn't here: hers starts out as the built-in one.
  if (j.voice && typeof j.voice === "object" && typeof j.voice.uri === "string" && j.voice.uri && !VOICES.includes(j.voice.uri.replace(/^piper:/, ""))) { j.voice.uri = ""; changed = true; }
  if (rel === "settings.json") { if (j.engine === "phone") { j.engine = "auto"; changed = true; } drop("piperVoice"); if (changed) j._at = Date.now(); }
  return changed ? Buffer.from(JSON.stringify(j, null, 2) + "\n") : buf;
}
let bringing = false;
async function bring() {
  if (bringing) throw new Error("already doing it");
  bringing = true;
  try {
    const { isShared } = await import("./apphost.js");
    fs.rmSync(STAGED(), { recursive: true, force: true }); fs.mkdirSync(STAGED(), { recursive: true });
    const have = {}; let n = 0;
    for (let round = 0; round < 40; round++) {              // (she hands over at most about 100 MB at a time)
      let r; try { r = await fetch(OTHER + "/api/host/snapshot", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ have }), signal: AbortSignal.timeout(120000) }); }
      catch { throw new Error("The other Nessari isn't answering. Open her app, wait for her face, then come back here and try again."); }
      if (!r.ok) throw new Error("The other Nessari said no (" + r.status + ").");
      const files = (await r.json()).files || [];
      if (!files.length) break;
      for (const f of files) {
        const rel = String(f.rel || ""); have[rel] = f.mtime || 1;
        const buf = Buffer.from(String(f.b64 || ""), "base64"), full = path.resolve(STAGED(), rel);
        if (!wanted(isShared, rel, buf.length) || !full.startsWith(STAGED() + path.sep)) continue;
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, fitted(rel, buf));
        if (f.mtime) { const t = new Date(f.mtime); fs.utimesSync(full, t, t); }
        n++;
      }
    }
    if (!fs.existsSync(path.join(STAGED(), "memory.md")) && !fs.existsSync(path.join(STAGED(), "core"))) throw new Error("The other Nessari's app doesn't have her memory in it (it may still be only in Termux). Open Termux, type: robot, then try again.");
    fs.writeFileSync(path.join(STAGED(), ".ready"), "");
    return n;
  } catch (e) { fs.rmSync(STAGED(), { recursive: true, force: true }); throw e; }
  finally { bringing = false; }
}

// ---------------- what her page asks for ----------------
const KEYS = { claude: [".robot-key", /^sk-ant-\S{20,}$/], gemini: [".robot-gemini-key", /^[\w-]{30,}$/] };
export async function handle(req, res, url, send, { readBody, brains, keep, layer, voiceUrl, log, brainWhy }) {
  const p = url.pathname;
  if (!SOLO || !p.startsWith("/api/solo")) return false;
  if (p === "/api/solo" && req.method === "GET") {
    let voice = null; try { voice = await (await fetch(voiceUrl + "/voices", { signal: AbortSignal.timeout(1500) })).json(); } catch {}
    let roomMB = null; try { const s = fs.statfsSync(HOME()); roomMB = Math.round(s.bavail * s.bsize / 1048576); } catch {}
    send(res, 200, { solo: true, voice, roomMB, brain: await brainWhy(), layer: layer.get() }); return true;
  }
  if (req.method !== "POST" || !/^application\/json/.test(req.headers["content-type"] || "")) { send(res, 415, { error: "not from her page" }); return true; }
  const body = await readBody(req, 8192);
  try {
    if (p === "/api/solo/key") {
      const [file, looks] = KEYS[body.kind] || [], key = String(body.key || "").trim();
      if (!file) throw new Error("which kind of key?");
      if (!looks.test(key) || (body.kind === "gemini" && key.startsWith("sk-"))) throw new Error(body.kind === "claude" ? "A Claude key starts with sk-ant-" : "That doesn't look like a Gemini key.");
      const full = path.join(HOME(), file); let old = ""; try { old = fs.readFileSync(full, "utf8"); } catch {}
      fs.writeFileSync(full, [key, ...old.split(/\r?\n/).filter(l => l.trim() && l.trim() !== key)].join("\n") + "\n", { mode: 0o600 });       // (the newest first; the ones before are her spares)
      send(res, 200, { ok: true }); return true;
    }
    if (p === "/api/solo/voice") {                          // her trained voice: a small file that sits on top of a brain
      const name = path.basename(String(body.name || "")), had = layer.get()?.name;
      if (name) {
        const full = path.join(HOME(), "models", name);
        if (!/lora|adapter/i.test(name) || !fs.existsSync(full)) throw new Error("that voice file isn't on this phone");
        layer.set(full); log({ kind: "brain", detail: `he gave her the voice file ${name}` });
      } else if (had) {
        const link = path.join(HOME(), "models", had);
        try { fs.rmSync(fs.realpathSync(link), { force: true }); } catch {} fs.rmSync(link, { force: true });
        layer.set(""); log({ kind: "brain", detail: `he took her voice file ${had} off this phone` });
      }
      send(res, 200, { ok: true }); return true;
    }
    if (p === "/api/solo/brain/keep") { keep(); send(res, 200, { ok: true }); return true; }
    if (p === "/api/solo/brain/remove") {
      const b = brains(), m = b.list.find(x => x.id === body.id);
      if (!m) throw new Error("that brain isn't on this phone");
      if (m.id === b.pickedId && b.list.length > 1) throw new Error("She's thinking with that one. Pick another first.");
      const link = path.join(HOME(), "models", m.name), real = fs.realpathSync(link);
      fs.rmSync(real, { force: true }); fs.rmSync(link, { force: true });
      log({ kind: "brain", detail: `he took ${m.name} off this phone` });
      send(res, 200, { ok: true }); return true;
    }
    if (p === "/api/solo/bring") {
      const n = await bring();
      log({ kind: "boot", detail: `bringing ${n} of her files over from the other Nessari` });
      send(res, 200, { ok: true, files: n });
      setTimeout(() => process.exit(3), 400);                 // (3: her app starts her server again at once, and it puts them in place)
      return true;
    }
    send(res, 404, { error: "no such thing" });
  } catch (e) { send(res, 400, { error: e.message }); }
  return true;
}
