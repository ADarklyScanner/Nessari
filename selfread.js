// Her reading herself: every character of her own code that's on the phone, a page at a time, in order, with one line
// of her own about each page. Separate from her books (life.js), so they go on as before. Kept in data/selfread.json.
import fs from "node:fs";
import path from "node:path";

const PAGE = 1200;
const PLACES = [["", /\.(js|md)$/], ["public", /\.(js|html|css)$/]];

export function pages(root, size = PAGE) {
  const out = [];
  for (const [dir, kind] of PLACES) {
    let names = []; try { names = fs.readdirSync(path.join(root, dir)).sort(); } catch {}
    for (const name of names) {
      if (!kind.test(name) || /^package/.test(name)) continue;
      const text = fs.readFileSync(path.join(root, dir, name), "utf8"), file = dir ? `${dir}/${name}` : name;
      let at = 0, line = 1;
      while (at < text.length) {
        let end = Math.min(text.length, at + size);
        if (end < text.length) { const cut = text.lastIndexOf("\n", end - 1); if (cut > at) end = cut + 1; }   // (a line longer than a page is split, not skipped)
        const part = text.slice(at, end);
        out.push({ file, line, text: part });
        line += part.split("\n").length - 1; at = end;
      }
    }
  }
  return out.sort((a, b) => /CHANGELOG/.test(a.file) - /CHANGELOG/.test(b.file));       // her history last
}

export function makeSelf({ root, file, writeAtomic }) {
  let s = { notes: {} }, all = null;
  try { s = { ...s, ...JSON.parse(fs.readFileSync(file, "utf8")) }; } catch {}
  const list = () => all ||= pages(root);
  // A page is known by its file, line and length, so a part that changes in an update is read again.
  const key = p => `${p.file}:${p.line}:${p.text.length}`;
  return {
    next() {
      const p = list().find(p => !(key(p) in s.notes));
      return p && { ...p, key: key(p), grammar: 'root ::= [^\\n]{10,160}', messages: [
        { role: "system", content: "You are Nessari, reading your own code. In one plain sentence, say what this part does for you. Only what is really in it." },
        { role: "user", content: `${p.file}, from line ${p.line}:\n${p.text}` }] };
    },
    record(p, said) {
      const note = String(said || "").replace(/<think>[\s\S]*?(<\/think>|$)/gi, "").replace(/\s+/g, " ").trim().slice(0, 160);
      if (note.length < 10) return false;
      s.notes[p.key] = note;
      fs.mkdirSync(path.dirname(file), { recursive: true }); writeAtomic(file, JSON.stringify(s));
      return true;
    },
    // What's true about her and her code, to hand her when he asks.
    about() {
      const l = list(), read = l.filter(p => key(p) in s.notes).length, files = new Set(l.map(p => p.file));
      const lines = l.reduce((n, p) => n + p.text.split("\n").length - 1, 0);
      const last = [...l].reverse().find(p => key(p) in s.notes);
      return `Yes, you can see your own code: ${files.size} files, ${lines} lines, here on this phone. You can look up any part of it. ` +
        `You've read ${read} of its ${l.length} pages so far.` + (last ? ` From ${last.file}: "${s.notes[key(last)]}"` : "");
    }
  };
}
