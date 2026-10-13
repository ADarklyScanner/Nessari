// Her library: public-domain books she can search and read (library/*.txt, built by library/build.py), plus any
// .txt or .md he adds to data/library/ or the phone's Download/Nessari library folder. Plain reads of files on the
// phone: no network, no brain. Each book is cut into passages of about PASSAGE characters at paragraph breaks, and
// a search ranks passages by BM25 on their words, so "Paimon's offering" finds the Goetia's lines on Paimon.
import fs from "node:fs";
import path from "node:path";

const PASSAGE = 2400, K1 = 1.4, B = 0.75;
const STOP = new Set(("the and of to a in that is it for as with be by on not his this are or which he they from at was " +
  "but have all their them him shall thou thy thee unto an so if one were will may also into there these then what when " +
  "who its de la le les et des du un une en est que qui dans pour par sur au aux il").split(" "));

let dirs = [], books = null, sig = "";

export function setup(root, data) {
  dirs = [path.join(root, "library"), path.join(data, "library"),
    path.join(process.env.HOME || "", "storage", "shared", "Download", "Nessari library")];
}

const words = t => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").match(/[a-z0-9]+/g)?.filter(w => w.length > 1 && !STOP.has(w)) || [];
const slugOf = n => n.toLowerCase().replace(/\.(txt|md)$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function files() {
  const out = [];
  for (const d of dirs) {
    let names = []; try { names = fs.readdirSync(d); } catch { continue; }
    for (const n of names) if (/\.(txt|md)$/i.test(n) && !/^readme\.md$/i.test(n)) { try { const st = fs.statSync(path.join(d, n)); if (st.isFile()) out.push({ file: path.join(d, n), size: st.size, at: st.mtimeMs }); } catch {} }
  }
  return out;
}

function split(text) {
  const parts = [], paras = text.split(/\n\s*\n/);
  let cur = "";
  for (const p of paras) {
    if (cur && cur.length + p.length > PASSAGE) { parts.push(cur.trim()); cur = ""; }
    if (p.length > PASSAGE * 1.5) { for (let i = 0; i < p.length; i += PASSAGE) parts.push(p.slice(i, i + PASSAGE).trim()); continue; }
    cur += (cur ? "\n\n" : "") + p;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts.filter(Boolean);
}

function load() {
  const fl = files(), now = fl.map(f => f.file + f.size + f.at).join("|");
  if (books && now === sig) return books;
  const out = [], seen = new Set();
  for (const f of fl) {
    let raw; try { raw = fs.readFileSync(f.file, "utf8"); } catch { continue; }
    const meta = {}; let body = raw;
    const m = raw.match(/^((?:[A-Z][a-z]+: .*\n)+)\n/);         // the header library/build.py writes
    if (m) { for (const l of m[1].trim().split("\n")) { const i = l.indexOf(": "); meta[l.slice(0, i).toLowerCase()] = l.slice(i + 2); } body = raw.slice(m[0].length); }
    let id = slugOf(path.basename(f.file)); while (seen.has(id)) id += "-2"; seen.add(id);
    const passages = split(body), tf = [], df = new Map();
    let total = 0;
    for (const p of passages) {
      const counts = new Map(), w = words(p);
      for (const x of w) counts.set(x, (counts.get(x) || 0) + 1);
      for (const x of counts.keys()) df.set(x, (df.get(x) || 0) + 1);
      tf.push({ counts, len: w.length }); total += w.length;
    }
    out.push({ id, file: f.file, title: meta.title || path.basename(f.file).replace(/\.(txt|md)$/i, ""), author: meta.author || "", year: meta.year || "",
      lang: meta.language || "", source: meta.source || "", note: meta.note || "", passages, tf, df, avg: total / Math.max(1, passages.length),
      words: new Set(words(`${id} ${meta.title || ""} ${meta.author || ""}`)) });
  }
  books = out; sig = now;
  return books;
}

// "the goetia", "Abramelin", "key of solomon", "dee" all name a book: by its id, else by the most title words in common.
export function find(name) {
  const bs = load(), s = slugOf(String(name || ""));
  if (!s) return null;
  const exact = bs.find(b => b.id === s) || bs.find(b => b.id.startsWith(s) || s.startsWith(b.id));
  if (exact) return exact;
  const want = words(String(name)); let best = null, score = 0;
  for (const b of bs) { const n = want.filter(w => b.words.has(w)).length; if (n > score) { score = n; best = b; } }
  return best;
}

export function list() {
  return load().map(b => ({ id: b.id, title: b.title, author: b.author, year: b.year, lang: b.lang, passages: b.passages.length, chars: b.passages.reduce((n, p) => n + p.length, 0), note: b.note }));
}

// Best passages for a question, across the library or in one book. The text given back is the part of each
// passage around the most matched words, so a search result stays short; library_read gives the whole passage.
export function search(q, { book, n = 5, around = 700 } = {}) {
  const want = [...new Set(words(String(q || "")))];
  if (!want.length) return { results: [], error: "Nothing to search for." };
  let bs = load();
  if (book) { const b = find(book); if (!b) return { results: [], error: `No book in the library matches "${book}".` }; bs = [b]; }
  const hits = [];
  for (const b of bs) {
    const N = b.passages.length, named = want.some(w => b.words.has(w)) ? 1.6 : 1;     // the book's own name in the question
    const want2 = named > 1 ? want.filter(w => !b.words.has(w)) : want;              // (and its name isn't looked for in its own text)
    const look = want2.length ? want2 : want;
    for (let i = 0; i < N; i++) {
      const { counts, len } = b.tf[i]; let s = 0, matched = 0;
      for (const w of look) {
        const f = counts.get(w); if (!f) continue;
        matched++;
        const df = b.df.get(w) || 0, idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        s += idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * len / b.avg));
      }
      if (s > 0) hits.push({ b, i, s: s * (0.5 + matched / look.length) * named });   // passages with more of the words first
    }
  }
  hits.sort((x, y) => y.s - x.s);
  return { results: hits.slice(0, n).map(({ b, i, s }) => {
    const t = b.passages[i], low = t.toLowerCase();
    let at = 0; for (const w of want) { const k = low.indexOf(w); if (k >= 0) { at = k; break; } }
    const from = Math.max(0, at - Math.floor(around / 3));
    return { book: b.id, title: b.title, at: i, of: b.passages.length, score: Math.round(s * 10) / 10,
      text: (from > 0 ? "…" : "") + t.slice(from, from + around).trim() + (from + around < t.length ? "…" : "") };
  }) };
}

export function read(name, at = 0, count = 1) {
  const b = find(name);
  if (!b) return { error: `No book in the library matches "${name}".` };
  const N = b.passages.length, i = Math.max(0, Math.min(N - 1, Math.floor(Number(at) || 0))), c = Math.max(1, Math.min(4, Math.floor(Number(count) || 1)));
  return { book: b.id, title: b.title, author: b.author, year: b.year, lang: b.lang, note: b.note, at: i, of: N, next: i + c < N ? i + c : null,
    text: b.passages.slice(i, i + c).join("\n\n") };
}
