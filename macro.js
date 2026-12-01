// Macro burst (v2.18): "macro burst" (or "macro burst for the pond") opens Open Camera for close-ups, and when he
// leaves it the shots he took go into a folder of their own: Pictures/Nessari/<project>/macro-<date>, which his
// gallery shows as an album. The project is the one he names, or the trip that's on, or just "Macro".
//
// Open Camera is used only here, by name. His Samsung Camera (Pro mode) and Expert RAW stay his camera: nothing here
// changes which camera opens anywhere else, or switches either off.
//
// Open Camera's own settings can't be set from outside it, so the first time she asks him (her pop-up, a box to
// tick) to pick its burst mode himself: Fast burst, or Focus bracketing for stacking. Open Camera remembers it.
// Shots are found by time: every file in Open Camera's folder made since "macro burst", moved, not copied.
import fs from "node:fs";
import path from "node:path";

export const PKG = "net.sourceforge.opencamera";
export const FROM = "/sdcard/DCIM/OpenCamera";
export const INTO = "/sdcard/Pictures/Nessari";
const WATCH_MS = 15000, GIVE_UP_MS = 45 * 60000;
const q = s => "'" + String(s).replace(/'/g, "'\\''") + "'";
export const slug = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "macro";

let d = null;            // { shell, frontApp, busy, trips, scan, log, dataDir }
let session = null;      // { project, folder, since, seen, timer, started }
export function setup(deps) { d = deps; }

/** Where this session's shots go. */
export function folderFor(project, when = new Date()) {
  const day = new Date(when.getTime() - when.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return `${INTO}/${slug(project)}/macro-${day}`;
}
/** The shots in a "stat -c '%Y %n'" listing made at or after since (seconds), photos and videos only. */
export function newShots(listing, since) {
  return String(listing || "").split("\n").map(l => l.trim().match(/^(\d+) (\/\S.*)$/)).filter(Boolean)
    .filter(m => Number(m[1]) >= since - 2 && /\.(jpe?g|dng|heic|png|mp4)$/i.test(m[2]) && !/\/\.|\.pending/i.test(m[2])).map(m => m[2]);
}

const flagFile = () => path.join(d.dataDir, ".macro-mode-set");
export async function start(project = "") {
  if (!d) throw new Error("not set up");
  const inst = (await d.shell(`pm path ${PKG}`)).out || "";
  if (!/package:/.test(inst)) return "Open Camera isn't on this phone. It's free on F-Droid; once it's in, say \"macro burst\" again.";
  if (session) await file("restarted");
  const name = String(project || "").trim() || d.trips?.active?.()?.name || "Macro";
  const since = Number(((await d.shell("date +%s")).out || "").trim()) || Math.floor(Date.now() / 1000);
  const r = await d.shell(`am start -n ${PKG}/.MainActivity`);
  if (/Error|does not exist/i.test(r.out || "")) return "Open Camera wouldn't open: " + String(r.out).trim().slice(0, 120);
  session = { project: name, folder: folderFor(name), since, seen: false, away: 0, started: Date.now() };
  session.timer = setInterval(() => watch().catch(e => d.log?.({ kind: "error", where: "macro", detail: e.message })), WATCH_MS);
  session.timer.unref?.();
  d.log?.({ kind: "auto", where: "macro", detail: `macro burst for ${name}` });
  let first = "";
  if (!fs.existsSync(flagFile())) {
    const id = d.busy.needs("In Open Camera, tap the mode icon and pick Fast burst (or Focus bracketing to stack). It remembers.", "Nessari");
    d.busy.until(id, 10 * 60000).then(how => { if (how === "done") try { fs.writeFileSync(flagFile(), String(Date.now())); } catch {} });
    first = " The first time, my pop-up asks you to pick its burst mode; Open Camera remembers it after that.";
  }
  return `Open Camera's up for ${name}. When you leave it, your shots go into Pictures/Nessari/${slug(name)}.${first}`;
}

async function watch() {
  if (!session) return;
  const front = await d.frontApp();
  if (front === PKG) { session.seen = true; session.away = 0; return; }
  if (Date.now() - session.started > GIVE_UP_MS || (session.seen && ++session.away >= 2)) {
    const said = await file("left");
    if (said) d.busy.tell("Macro shots filed", said);
  }
}

/** Moves the shots taken since "macro burst" into the project's folder. Returns what it did, in a sentence. */
export async function file(why = "asked") {
  const s = session; if (!s) return why === "asked" ? "There's no macro burst going on to file." : "";
  clearInterval(s.timer); session = null;
  const list = (await d.shell(`stat -c '%Y %n' ${FROM}/* 2>/dev/null`, 20000)).out;
  const shots = newShots(list, s.since);
  if (!shots.length) return `No new shots in Open Camera's folder, so nothing was filed for ${s.project}.`;
  await d.shell(`mkdir -p ${q(s.folder)}`);
  const moved = [];
  for (let i = 0; i < shots.length; i += 20) {
    const part = shots.slice(i, i + 20);
    await d.shell(`mv -n ${part.map(q).join(" ")} ${q(s.folder)}/`, 30000);
    for (const f of part) moved.push(`${s.folder}/${path.basename(f)}`);
  }
  try { await d.scan?.(moved); } catch {}
  try { d.trips?.active?.() && await d.trips.add({ kind: "note", text: `${moved.length} macro shots, in Pictures/Nessari/${slug(s.project)}` }); } catch {}
  d.log?.({ kind: "auto", where: "macro", detail: `filed ${moved.length} shots into ${s.folder}` });
  return `Filed ${moved.length} shot${moved.length === 1 ? "" : "s"} into Pictures/Nessari/${slug(s.project)}/${path.basename(s.folder)}.`;
}
export const active = () => (session ? { project: session.project, folder: session.folder, since: session.since } : null);

export async function handle(p, req, res, { send, readBody }) {
  if (p === "/api/macro/start" && req.method === "POST") {
    const b = await readBody(req, 2048);
    try { return send(res, 200, { said: await start(b.project) }); } catch (e) { return send(res, 200, { said: "I couldn't reach my phone controls: " + e.message }); }
  }
  if (p === "/api/macro/file" && req.method === "POST") {
    try { return send(res, 200, { said: await file("asked") }); } catch (e) { return send(res, 200, { said: "I couldn't file them: " + e.message }); }
  }
  return false;
}
