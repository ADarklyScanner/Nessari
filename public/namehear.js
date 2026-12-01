/* Her name, however his phone writes it (v2.17).
 *
 * Every recognizer on his phone writes "Nessari" its own way: "Nasari", "Nessary", "Nazari", "Ness ari", and at
 * the start of a sentence even "Necessary". So her name is matched by how it sounds, not how it's spelled:
 *   - anywhere: her name or a spelling he taught her ("learn how I say your name"), a letter or two off
 *   - at the start (after "hey", "ok" and the like): any word, or two or three run together, that has her name's
 *     consonants in the same order (n-s-r), give or take a few vowels. "Necessary, what time is it" is her name;
 *     "is that necessary" is not.
 * One copy for her page (dark.js, behaviors.js, mind.js) and her server (hands.js, for "Ask Nessari").
 */
(function (G) {
  "use strict";
  const lev = (a, b) => {
    const m = a.length, n = b.length; if (!m || !n) return m + n;
    let prev = Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  };
  // spelled the way it sounds: z as s, y as i, doubled letters once ("Nazari", "Nessary" and "Nessari" all come close)
  const sound = w => w.replace(/z/g, "s").replace(/y/g, "i").replace(/ph/g, "f").replace(/ck/g, "k").replace(/(.)\1+/g, "$1");
  // just the consonants, in order ("nessari", "nasari", "necessary", "nazari" are all n-s-r)
  const skel = w => { const s = sound(w).replace(/c(?=[eiy])/g, "s").replace(/c/g, "k"); return (s[0] + s.slice(1).replace(/[aeiouhw]/g, "")).replace(/(.)\1+/g, "$1"); };
  const words = t => String(t || "").toLowerCase().replace(/[^a-z' ]+/g, " ").replace(/'/g, "").split(/\s+/).filter(Boolean);
  const LEAD = /^(hey|hi|hello|ok|okay|yo|oh|um|uh|so|a|ay|hay|eh)$/;
  const list = v => (Array.isArray(v) ? v : String(v || "").split(",")).map(s => String(s).trim()).filter(Boolean);

  /** Where her name is in what was heard: { at, len } (in words), or null. o: { name, heardAs, wake, extra } */
  function find(text, o = {}) {
    const w = words(text), sw = w.map(sound);
    // the spellings he taught her: one, two or three words run together, a letter or two of slack
    for (const f of list(o.heardAs).map(h => sound(h.toLowerCase().replace(/[^a-z]+/g, ""))).filter(f => f.length >= 3)) {
      const slack = f.length >= 8 ? 2 : f.length >= 5 ? 1 : 0;
      for (let i = 0; i < w.length; i++) for (let k = 1; k <= 3 && i + k <= w.length; k++) {
        const x = sound(w.slice(i, i + k).join(""));
        if (x[0] === f[0] && Math.abs(x.length - f.length) <= slack && lev(x, f) <= slack) return { at: i, len: k };
      }
    }
    const names = [o.name || "Nessari", ...list(o.extra), (o.wake || "").trim()].filter(Boolean).map(n => n.toLowerCase().replace(/[^a-z ]+/g, "")).filter(Boolean);
    for (const raw of names) {
      if (raw.includes(" ")) {                                       // a wake phrase of more than one word: as said
        const p = raw.split(" ").map(sound);
        for (let i = 0; i + p.length <= sw.length; i++) if (p.every((x, k) => sw[i + k] === x)) return { at: i, len: p.length };
        continue;
      }
      const n = sound(raw), slack = n.length >= 5 ? 1 : 0;
      const close = x => x[0] === n[0] && Math.abs(x.length - n.length) <= slack && lev(x, n) <= slack;
      for (let i = 0; i < sw.length; i++) {
        if (close(sw[i])) return { at: i, len: 1 };
        if (i + 1 < sw.length && close(sound(w[i] + w[i + 1]))) return { at: i, len: 2 };
      }
      // at the start: her name's consonants in order. Only for a name with three or more of them (not "Gus").
      const ns = skel(raw);
      if (ns.length < 3) continue;
      let i = 0; while (i < w.length - 1 && i < 2 && LEAD.test(w[i])) i++;
      for (let k = 1; k <= 3 && i + k <= w.length; k++) {
        const x = sound(w.slice(i, i + k).join(""));
        if (x[0] === n[0] && skel(x) === ns && x.length >= n.length - 2 && x.length <= n.length + 3 && lev(x, n) <= 2) return { at: i, len: k };
      }
    }
    return null;
  }
  /** Did that sound like her name? */
  const says = (text, o) => !!find(text, o);
  /** What was said, with her name (and a "hey" before it) taken off the front: "Necessary, flashlight on" -> "flashlight on". */
  function strip(text, o) {
    const f = find(text, o);
    if (!f) return String(text || "").trim();
    const w = words(text), parts = String(text).trim().split(/\s+/);
    if (f.at > 0 && f.at + f.len === w.length) {                 // at the very end ("what time is it, Nessari")
      let keep = parts.length, seen = 0;
      while (keep > 0 && seen < f.len) { seen += words(parts[keep - 1]).length; keep--; }
      return parts.slice(0, keep).join(" ").replace(/[,\s]+$/, "").trim();
    }
    if (f.at > 2 || !w.slice(0, f.at).every(x => LEAD.test(x))) return String(text || "").trim();   // (only a name at the very start)
    // the same number of words off the original text, punctuation and all
    let drop = 0, seen = 0;
    while (drop < parts.length && seen < f.at + f.len) { seen += words(parts[drop]).length; drop++; }
    return parts.slice(drop).join(" ").replace(/^[,.!?:;\s]+/, "").trim();
  }
  const NameHear = { find, says, strip, sound, skel };
  G.NameHear = NameHear;
})(typeof window !== "undefined" ? window : globalThis);
