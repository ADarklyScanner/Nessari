// Her field companion (v2.13): a trip keeps his voice notes, photos and the spots he marks together, each with
// where he was. Everything stays on the phone and works with no signal: the place comes from the phone's GPS
// (her page asks for it), the photos from her camera.
//
// data/trips/active.json   which trip is on, if any
// data/trips/<slug>/trip.json   the trip: its name, when it started and ended, and every entry
// data/trips/<slug>/log.md     the same, written out to read
// data/trips/<slug>/photos/    the photos (and a copy in the phone's gallery, Pictures/Nessari/<slug>, when there is one)
import fs from "node:fs";
import path from "node:path";

let ROOT = path.join(process.env.ROBOT_DATA || path.join(process.cwd(), "data"), "trips");
let GALLERY = "";                                              // (the phone's Pictures/Nessari, when Termux has storage access)
/** Where the trips are kept (her server sets it to data/trips), and the gallery folder for copies. */
export function at(dir, gallery = "") { ROOT = dir; GALLERY = gallery; }

const slug = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
function write(f, data) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + ".tmp"; fs.writeFileSync(tmp, typeof data === "string" ? data : JSON.stringify(data, null, 1)); fs.renameSync(tmp, f);
}
const tripFile = s => path.join(ROOT, s, "trip.json");
// One change at a time, so a photo and a note that land together can't save over each other.
let chain = Promise.resolve();
const queued = fn => (chain = chain.then(fn, fn));

export function active() {
  const a = read(path.join(ROOT, "active.json"), null);
  return a?.slug ? read(tripFile(a.slug), null) : null;
}
export function list() {
  let dirs = []; try { dirs = fs.readdirSync(ROOT, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name); } catch {}
  return dirs.map(d => read(tripFile(d), null)).filter(Boolean).sort((a, b) => b.started - a.started)
    .map(t => ({ name: t.name, slug: t.slug, started: t.started, ended: t.ended || 0, entries: t.entries.length }));
}
export function get(s) { return read(tripFile(slug(s)), null); }

// ---- how far, how long, what's in it ----
function km(a, b) {
  const r = x => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLon = r(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
export function distance(trip) {
  const pts = trip.entries.filter(e => e.loc && (e.loc.acc ?? 0) <= 200).sort((a, b) => a.at - b.at).map(e => e.loc);
  let d = 0; for (let i = 1; i < pts.length; i++) d += km(pts[i - 1], pts[i]);
  return d;
}
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
function howLong(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return "under a minute";
  if (m < 60) return plural(m, "minute");
  const h = Math.floor(m / 60), r = m % 60;
  return plural(h, "hour") + (r ? " " + plural(r, "minute") : "");
}
export function summary(trip, now = Date.now()) {
  const n = k => trip.entries.filter(e => e.kind === k).length;
  const parts = [plural(n("note"), "note"), plural(n("photo"), "photo"), plural(n("spot"), "spot")].filter(p => !p.startsWith("0 "));
  const d = distance(trip);
  return `${trip.name}: ${howLong((trip.ended || now) - trip.started)}` + (parts.length ? ", " + parts.join(", ") : ", nothing logged yet")
    + (d >= 0.05 ? `, about ${d < 10 ? d.toFixed(1) : Math.round(d)} km between them` : "") + ".";
}
const where = l => l ? ` (${l.lat.toFixed(5)}, ${l.lon.toFixed(5)}${l.acc ? ` ±${Math.round(l.acc)} m` : ""})` : "";
function markdown(t) {
  const time = ms => new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const lines = [`# ${t.name}`, "", `Started ${time(t.started)}` + (t.ended ? `, ended ${time(t.ended)}` : "") + ".", "", summary(t), ""];
  for (const e of t.entries) {
    const what = e.kind === "start" ? "Started" : e.kind === "photo" ? `Photo: ${e.file}` + (e.text ? ` (${e.text})` : "") : e.kind === "spot" ? "Spot" + (e.text ? `: ${e.text}` : "") : e.text;
    lines.push(`- ${time(e.at)}: ${what}${where(e.loc)}`);
  }
  return lines.join("\n") + "\n";
}
function save(t) { write(tripFile(t.slug), t); write(path.join(ROOT, t.slug, "log.md"), markdown(t)); return t; }

// ---- the changes ----
const goodLoc = l => l && isFinite(l.lat) && isFinite(l.lon) && Math.abs(l.lat) <= 90 && Math.abs(l.lon) <= 180
  ? { lat: +l.lat, lon: +l.lon, acc: isFinite(l.acc) ? Math.round(l.acc) : undefined, at: Number(l.at) || Date.now() } : undefined;
let last = 0;
const stamp = () => (last = Math.max(Date.now(), last + 1));     // (every entry has its own time, which is also its id)

export const start = name => queued(() => {
  const cur = active();
  if (cur) return { already: true, trip: cur };
  name = clip(name, 60) || "Trip on " + new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" });
  let s = slug(name) || "trip", i = 2;
  const base = s; while (fs.existsSync(path.join(ROOT, s))) s = `${base}-${i++}`;
  const started = stamp();
  const t = save({ name, slug: s, started, ended: 0, entries: [{ at: started, kind: "start" }] });   // (where it started: the GPS adds it)
  write(path.join(ROOT, "active.json"), { slug: s });
  return { trip: t };
});
export const end = () => queued(() => {
  const t = active(); if (!t) return { none: true };
  t.ended = stamp(); save(t);
  fs.rmSync(path.join(ROOT, "active.json"), { force: true });
  return { trip: t, said: summary(t) };
});
/** A note or a marked spot on the trip that's on. Returns the entry (its at is its id). */
export const add = ({ kind, text, loc }) => queued(() => {
  const t = active(); if (!t) return { none: true };
  if (!["note", "spot"].includes(kind)) throw new Error("A trip entry is a note or a spot.");
  const e = { at: stamp(), kind, text: clip(text, 2000) || undefined, loc: goodLoc(loc) };
  if (kind === "note" && !e.text) throw new Error("Nothing to note.");
  t.entries.push(e); save(t);
  return { entry: e, trip: t };
});
/** Where an entry was, found a little after it was saved (GPS can take a few seconds). */
export const place = (id, loc) => queued(() => {
  const t = active(), e = t?.entries.find(x => x.at === Number(id)), l = goodLoc(loc);
  if (!e || !l) return { ok: false };
  e.loc = l; save(t); return { ok: true };
});
export const photo = (buf, { loc, text } = {}) => queued(() => {
  const t = active(); if (!t) return { none: true };
  if (!buf?.length || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error("That isn't a photo.");
  const at = stamp(), name = new Date(at).toISOString().replace(/[:T]/g, "-").slice(0, 19) + ".jpg";
  const file = path.join(ROOT, t.slug, "photos", name);
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, buf);
  let gallery = "";
  if (GALLERY) try { gallery = path.join(GALLERY, t.slug, name); fs.mkdirSync(path.dirname(gallery), { recursive: true }); fs.copyFileSync(file, gallery); } catch { gallery = ""; }
  const e = { at, kind: "photo", file: "photos/" + name, text: clip(text, 200) || undefined, loc: goodLoc(loc) };
  t.entries.push(e); save(t);
  return { entry: e, trip: t, gallery };
});

// ---- the server's side ----
export async function handle(p, req, res, { send, readBody, readRaw, url, scan }) {
  try {
    if (p === "/api/trips" && req.method === "GET") { const a = active(); return send(res, 200, { active: a, said: a ? summary(a) : "", trips: list() }); }
    if (p === "/api/trips/one" && req.method === "GET") { const t = get(url.searchParams.get("slug")); return t ? send(res, 200, t) : send(res, 404, { error: "No trip by that name" }); }
    if (p === "/api/trips/start" && req.method === "POST") { const b = await readBody(req, 4096); return send(res, 200, await start(b.name)); }
    if (p === "/api/trips/end" && req.method === "POST") return send(res, 200, await end());
    if (p === "/api/trips/add" && req.method === "POST") { const b = await readBody(req, 16384); return send(res, 200, await add(b)); }
    if (p === "/api/trips/place" && req.method === "POST") { const b = await readBody(req, 4096); return send(res, 200, await place(b.at, b.loc)); }
    if (p === "/api/trips/photo" && req.method === "PUT") {
      const q = k => url.searchParams.get(k);
      const loc = q("lat") ? { lat: Number(q("lat")), lon: Number(q("lon")), acc: Number(q("acc")), at: Number(q("locAt")) } : undefined;
      const r = await photo(await readRaw(req, 20 * 1024 * 1024), { loc, text: q("text") || "" });
      if (r.gallery && scan) scan(r.gallery);                    // (so it shows in the Gallery app)
      return send(res, 200, r);
    }
  } catch (e) { return send(res, 400, { error: e.message }); }
  return false;
}
