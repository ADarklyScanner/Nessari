// What she's doing right now, and what she needs from him (v2.11). Her app (2.2, Pip.java) asks /api/busy and shows
// it in a small pop-up over whatever app is in front:
//   - working: her brain thinking, Claude using the phone through the link, a phone job. Gone a moment after it ends.
//   - needs you: something only he can do (his yes to a tap, a screenshot to send, a key to type in Termux). It stays
//     until he closes it, or until whoever raised it says it's done.
// One "needs you" at a time: a new one takes the old one's place.
const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const jobs = new Map(), waiters = new Set();
let seq = 0, gen = 0, need = null, seen = null;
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

/** Something only he can do. from: who needs it ("Claude", "Nessari"). Returns its id. */
export function needs(words, from = "Nessari") {
  const w = clip(words, 140); if (!w) throw new Error("Nothing to ask him for.");
  need = { id: ++seq, words: w, from: clip(from, 20) || "Nessari", since: Date.now() };
  changed();
  return need.id;
}
/** Cleared: by him (closed on the phone) or by whoever raised it. No id clears whatever is up. */
export function done(id) {
  if (!need || (id && Number(id) !== need.id)) return false;
  need = null; changed(); return true;
}

export function now() {
  if (need && Date.now() - need.since > NEED_FOR) { need = null; gen++; }
  const list = [...jobs.values()], top = list[list.length - 1] || null;
  return { gen, work: top ? { ...top, more: list.length - 1 } : null, need, seen };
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
export function shownBy(how) { if (how) seen = { how: clip(how, 20), at: Date.now() }; }

// ---- the server's side: the routes ----
export async function handle(p, req, res, { send, readBody, url }) {
  if (p === "/api/busy" && req.method === "GET") {
    shownBy(url.searchParams.get("shown"));
    return send(res, 200, await wait(url.searchParams.get("gen") ?? -1, Math.min(25000, Number(url.searchParams.get("wait")) || 25000)));
  }
  if (p === "/api/busy/done" && req.method === "POST") { const b = await readBody(req, 1024); return send(res, 200, { cleared: done(b.id) }); }
  if (p === "/api/busy/need" && req.method === "POST") {        // (her page or Termux: something only he can do)
    const b = await readBody(req, 4096);
    try { return send(res, 200, { id: needs(b.text, b.from || "Nessari") }); } catch (e) { return send(res, 400, { error: e.message }); }
  }
  return false;
}
