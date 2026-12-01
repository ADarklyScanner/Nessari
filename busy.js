// What she's doing right now, and what she needs from him (v2.11). Her app (2.2, Pip.java) asks /api/busy and shows
// it in a small pop-up over whatever app is in front:
//   - working: her brain thinking, Claude using the phone through the link, a phone job. Gone a moment after it ends.
//   - needs you: something only he can do (his yes to a tap, a screenshot to send, a key to type in Termux). It stays
//     until he closes it, or until whoever raised it says it's done.
// One "needs you" at a time: a new one takes the old one's place.
const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const jobs = new Map(), waiters = new Set();
let seq = 0, gen = 0, need = null, seen = null, news = null;
const NEED_FOR = 6 * 3600 * 1000;                              // (a need nobody cleared is dropped after six hours)

function changed() { gen++; for (const w of [...waiters]) w(); }

/** Something she's doing. Returns the function that says it's over. */
export function begin(words, kind = "work") {
  const id = ++seq;
  jobs.set(id, { words: clip(words, 90) || "Working", kind, since: Date.now() });
  changed();
  return () => { if (jobs.delete(id)) changed(); };
}
export async function during(words, kind, fn) {
  const end = begin(words, kind);
  try { return await fn(); } finally { end(); }
}

/** Something only he can do. from: who needs it ("Claude", "Nessari"). tick: the pop-up has a box he ticks when
 *  he's done it (v2.16; not for a question he answers somewhere else). Returns its id. */
export function needs(words, from = "Nessari", { tick = true } = {}) {
  const w = clip(words, 140); if (!w) throw new Error("Nothing to ask him for.");
  if (need) ended(need.id, "replaced");
  need = { id: ++seq, words: w, from: clip(from, 20) || "Nessari", since: Date.now(), tick: !!tick };
  said("needs", need.from + " needs you: " + w);
  changed();
  return need.id;
}
// How each need ended: "done" (he ticked it), "dismissed" (he closed it with ✕), "closed" (her older app's ✕),
// "cleared" (whoever raised it), "replaced" (a newer one took its place), "expired".
const ends = new Map();
function ended(id, how) { ends.set(id, how); if (ends.size > 50) ends.delete(ends.keys().next().value); }
/** Cleared: by him on the phone (how: done, dismissed) or by whoever raised it. No id clears whatever is up. */
export function done(id, how = "cleared") {
  if (!need || (id && Number(id) !== need.id)) return false;
  ended(need.id, ["done", "dismissed", "closed"].includes(how) ? how : "cleared");
  need = null; changed(); return true;
}
/** Where a need is: "up", or how it ended, or "unknown". */
export function outcome(id) {
  now();
  if (need && need.id === Number(id)) return "up";
  return ends.get(Number(id)) || "unknown";
}
/** Waits (up to ms) for a need to end, and says how. */
export async function until(id, ms) {
  const stop = Date.now() + ms;
  while (outcome(id) === "up" && Date.now() < stop) await wait(gen, Math.max(1, stop - Date.now()));
  return outcome(id);
}

/** Something to tell him that needs nothing from him (his day's recap): her app shows it once, as a notification.
 *  Returns whether her app is looking (if not, the caller can tell him another way). */
export function tell(title, words) {
  const w = clip(words, 600); if (!w) return false;
  news = { id: ++seq, title: clip(title, 60) || "Nessari", words: w, at: Date.now() };
  said("news", news.title + ": " + w);
  changed();
  return !!seen?.tells && Date.now() - seen.at < 90000;
}

export function now() {
  if (need && Date.now() - need.since > NEED_FOR) { ended(need.id, "expired"); need = null; gen++; }
  const list = [...jobs.values()], top = list[list.length - 1] || null;
  if (news && Date.now() - news.at > NEED_FOR) news = null;
  const work = top ? { ...top, more: list.length - 1 } : null;
  return { gen, work, need, news, seen, line: line({ work, need }, idle()) };
}

// ---- one short line for her app's ongoing notification (app 2.5): what's happening, in a few words ----
// "Looking at the screen", "Opening Maps", "Waiting on you: tick when Termux is open", "Thinking", or when nothing is
// going on, the idle words (her server says "Listening" while she listens for her name all the time).
let idle = () => "Idle";
// (v2.22) What her app is about to show him, so her brain knows she said it (server.js hands it to heard.js).
let onSayFn = null;
export function onSay(fn) { onSayFn = typeof fn === "function" ? fn : null; }
function said(kind, text) { try { onSayFn?.(kind, text); } catch {} }
export function setIdle(fn) { if (typeof fn === "function") idle = fn; }
const ING = { open: "Opening", find: "Finding", check: "Checking", turn: "Turning", set: "Setting", send: "Sending", call: "Calling",
  play: "Playing", look: "Looking", search: "Searching", take: "Taking", read: "Reading", close: "Closing", start: "Starting",
  stop: "Stopping", show: "Showing", go: "Going", get: "Getting", write: "Writing", make: "Making", add: "Adding", move: "Moving",
  copy: "Copying", save: "Saving", delete: "Deleting", reply: "Replying", text: "Texting", type: "Typing", scroll: "Scrolling", tap: "Tapping" };
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const fit = (s, n) => (s = String(s || "").replace(/\s+/g, " ").trim().replace(/[.!]+$/, "")).length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s;
/** The notification's line for a state: { work, need }. */
export function line(state, idleWords = "Idle") {
  const need = state?.need, work = state?.work;
  if (need) return fit("Waiting on you: " + need.words, 44);
  if (!work) return fit(idleWords || "Idle", 44);
  let w = String(work.words || "Working").replace(/\s+/g, " ").trim()
    .replace(/^(?:claude|nessari|she|her brain)(?: is|'s)\s+/i, "")
    .replace(/^(?:claude:|nessari:)\s*/i, "");
  const m = w.match(/^using the phone:\s*(.*)$/i);
  if (m) { const v = m[1].trim().split(/\s+(?:and|then)\s+|[,;]/)[0].trim().split(/\s+/); const ing = ING[(v[0] || "").toLowerCase()]; w = ing ? [ing, ...v.slice(1)].join(" ") : "Using the phone"; }
  return fit(cap(w), 44);
}
/** Her app's long look: answers at once if anything changed since gen, otherwise when it does (or after ms). */
export function wait(since, ms = 25000) {
  if (Number(since) !== gen) return Promise.resolve(now());
  return new Promise(resolve => {
    let t = null;
    const w = () => { waiters.delete(w); clearTimeout(t); resolve(now()); };
    waiters.add(w);
    t = setTimeout(w, ms);
  });
}
/** How her app shows it (overlay: over other apps; note: as a notification), so the link can tell Claude. */
export function shownBy(how, tells = false, app = "") { if (how) seen = { how: clip(how, 20), at: Date.now(), tells: !!tells, app: /^[0-9][0-9.]{0,9}$/.test(app || "") ? app : null }; }   // (tells: her app 2.4 and newer shows news too)

/** Her app's version, as her app itself said in the last few minutes (2.6 and newer say it); null if it hasn't. */
export const appVersion = () => (seen?.app && Date.now() - seen.at < 300000 ? seen.app : null);

// ---- the server's side: the routes ----
export async function handle(p, req, res, { send, readBody, url }) {
  if (p === "/api/busy" && req.method === "GET") {
    shownBy(url.searchParams.get("shown"), url.searchParams.get("tells") === "1", url.searchParams.get("app"));
    return send(res, 200, await wait(url.searchParams.get("gen") ?? -1, Math.min(25000, Number(url.searchParams.get("wait")) || 25000)));
  }
  if (p === "/api/busy/done" && req.method === "POST") { const b = await readBody(req, 1024); return send(res, 200, { cleared: done(b.id, b.how || "closed") }); }   // (her app: how is done or dismissed; 2.2 sends none)
  if (p === "/api/busy/need" && req.method === "POST") {        // (her page or Termux: something only he can do)
    const b = await readBody(req, 4096);
    try { return send(res, 200, { id: needs(b.text, b.from || "Nessari", { tick: b.tick !== false }) }); } catch (e) { return send(res, 400, { error: e.message }); }
  }
  return false;
}
