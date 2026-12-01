// His day in a few lines (v2.15): every evening (at 9 by default), what he noted, the photos and voice memos he
// took, and his trips, put together with no brain and no internet. It goes up as a notification from her app
// (Pip.java shows it), is kept in data/recaps/<day>.md, and "recap my day" asks for it any time.
import fs from "node:fs";
import path from "node:path";

let DATA = "", MEDIA = [], tell = () => {}, timer = null;
/** dataDir: her files. media: the folders her photos and memos go to (the gallery's, or her own). say(title, words): the notification. */
export function setup({ dataDir, media = [], notify }) { DATA = dataDir; MEDIA = media.filter(Boolean); if (notify) tell = notify; }

const pad = n => String(n).padStart(2, "0");
export const dayOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const read = (f, d) => { try { return fs.readFileSync(f, "utf8"); } catch { return d; } };
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const listOf = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];

// files made on that day, in a folder and the ones under it (not too deep)
function filesOn(dir, day, exts, depth = 3, out = []) {
  let items = []; try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const it of items) {
    if (it.name.startsWith(".")) continue;
    const f = path.join(dir, it.name);
    if (it.isDirectory()) { if (depth > 0) filesOn(f, day, exts, depth - 1, out); continue; }
    if (!exts.test(it.name)) continue;
    try { if (dayOf(new Date(fs.statSync(f).mtimeMs)) === day) out.push(f); } catch {}
  }
  return out;
}

/** The day, worked out from his files. day: "2026-12-01" (today if left out). */
export function build(day = dayOf(new Date())) {
  const notes = [];
  for (const l of read(path.join(DATA, "notes", "notes.md"), "").split("\n")) {
    const m = l.match(/^- \[(\d{4}-\d\d-\d\d)\] (.+)$/);
    if (m && m[1] === day) notes.push(m[2].trim());
  }
  const trips = [];
  let dirs = []; try { dirs = fs.readdirSync(path.join(DATA, "trips"), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name); } catch {}
  for (const d of dirs) {
    let t; try { t = JSON.parse(read(path.join(DATA, "trips", d, "trip.json"), "")); } catch { continue; }
    const today = t.entries.filter(e => dayOf(new Date(e.at)) === day);
    if (!today.length) continue;
    for (const e of today) if (e.kind === "note" && e.text) notes.push(e.text);
    trips.push({ name: t.name, slug: t.slug, ended: !!t.ended, entries: today.length });
  }
  const photoDirs = [...MEDIA, path.join(DATA, "trips"), path.join(DATA, "media", "photo")];
  const photos = [...new Set(photoDirs.flatMap(d => filesOn(d, day, /\.(jpe?g|png|webp|heic)$/i)).map(f => fs.realpathSync(f)))];
  const memos = [...new Set([...MEDIA, path.join(DATA, "media", "voice")].flatMap(d => filesOn(d, day, /\.(webm|m4a|mp3|ogg|opus|wav|aac)$/i)).map(f => fs.realpathSync(f)))];
  return { day, notes, trips, photos, memos, text: words({ day, notes, trips, photos, memos }) };
}

export function words({ day, notes, trips, photos, memos }) {
  const parts = [notes.length && plural(notes.length, "note"), photos.length && plural(photos.length, "photo"), memos.length && plural(memos.length, "voice memo")].filter(Boolean);
  if (!parts.length && !trips.length) return "A quiet day: nothing noted, photographed or recorded.";
  const when = day === dayOf(new Date()) ? "Today" : new Date(day + "T12:00:00").toLocaleDateString("en-US", { weekday: "long" });
  let s = parts.length ? `${when}: ${listOf(parts)}.` : `${when}:`;
  if (trips.length) s += ` ${trips.length === 1 ? "Trip" : "Trips"}: ${listOf(trips.map(t => t.name))}.`;
  if (notes.length) s += " Your notes: " + notes.slice(-4).map(n => n.replace(/[.!?]+$/, "")).join("; ") + (notes.length > 4 ? "; and more" : "") + ".";
  return s;
}

/** Kept as data/recaps/<day>.md. Returns the recap. */
export function save(r) {
  const f = path.join(DATA, "recaps", r.day + ".md");
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const lines = [`# ${r.day}`, "", r.text, ""];
  if (r.notes.length) lines.push("## Notes", ...r.notes.map(n => "- " + n), "");
  if (r.trips.length) lines.push("## Trips", ...r.trips.map(t => `- ${t.name}: ${plural(t.entries, "entry")} today (trips/${t.slug}/log.md)`), "");
  if (r.photos.length) lines.push("## Photos", ...r.photos.map(p => "- " + p), "");
  if (r.memos.length) lines.push("## Voice memos", ...r.memos.map(p => "- " + p), "");
  fs.writeFileSync(f, lines.join("\n"));
  return r;
}

// ---- when: every evening, his choice of time, or off ----
const SETTINGS = () => path.join(DATA, "recap.json");
export function settings() { let s = {}; try { s = JSON.parse(read(SETTINGS(), "{}")); } catch {} return { at: /^\d\d:\d\d$/.test(s.at) ? s.at : "21:00", off: !!s.off, last: s.last || "" }; }
function keep(s) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(SETTINGS(), JSON.stringify(s)); }
export function set({ at, off }) {
  const s = settings();
  if (at !== undefined) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) throw new Error("A time like 21:00."); s.at = at; }
  if (off !== undefined) s.off = !!off;
  keep(s); return s;
}
/** Once a minute: past his time, and not yet done today? (A quiet day sends nothing.) */
export function tick(now = new Date()) {
  const s = settings(), day = dayOf(now);
  if (s.off || s.last === day || `${pad(now.getHours())}:${pad(now.getMinutes())}` < s.at) return null;
  const r = save(build(day));
  keep({ ...s, last: day });
  if (r.notes.length || r.photos.length || r.memos.length || r.trips.length) tell("Your day", r.text);
  return r;
}
export function start() { if (!timer) { timer = setInterval(() => { try { tick(); } catch {} }, 60000); timer.unref?.(); } }

export async function handle(p, req, res, { send, readBody, url }) {
  try {
    if (p === "/api/recap" && req.method === "GET") {
      const day = /^\d{4}-\d\d-\d\d$/.test(url.searchParams.get("day") || "") ? url.searchParams.get("day") : dayOf(new Date());
      return send(res, 200, { ...build(day), settings: settings() });
    }
    if (p === "/api/recap/settings" && req.method === "POST") return send(res, 200, set(await readBody(req, 1024)));
  } catch (e) { return send(res, 400, { error: e.message }); }
  return false;
}
