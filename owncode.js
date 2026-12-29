// Her own code, looked up. All of it is far too much for a brain on a phone to hold at once (millions of characters,
// against a few thousand), so she finds the part a question is about and reads that.
import fs from "node:fs/promises";
import path from "node:path";

// Only what she is made of: never data/, where his notes, chats and keys are.
const PLACES = [["", /\.(js|md)$/], ["public", /\.(js|html|css)$/]];
const SKIP = new Set(["that", "this", "your", "you", "own", "code", "file", "files", "what", "how", "does", "the", "and", "for", "with", "work", "works", "about", "can", "see", "know", "when", "why", "where", "look", "tell", "show", "read",
  "decide", "decides", "choose", "chose", "pick", "why", "change", "changes", "get", "make", "happen", "happens"]);   // words about the asking, not the thing
const words = q => [...new Set(String(q || "").toLowerCase().match(/[a-z]{3,}/g) || [])].filter(w => !SKIP.has(w)).map(w => w.replace(/(ing|ies|es|s)$/, "") || w);

export async function lookUp(root, question, max = 900) {
  const want = words(question);
  if (!want.length) return "";
  const parts = [];
  for (const [dir, kind] of PLACES) {
    for (const name of await fs.readdir(path.join(root, dir)).catch(() => [])) {
      if (!kind.test(name) || /^(asisel|package|CHANGELOG|owncode)/.test(name)) continue;
      const lines = (await fs.readFile(path.join(root, dir, name), "utf8").catch(() => "")).split("\n");
      for (let i = 0; i < lines.length; i += 8) {
        const part = lines.slice(i, i + 16).join("\n");
        parts.push({ name: name.toLowerCase(), file: dir ? `${dir}/${name}` : name, at: i + 1, part, low: part.toLowerCase() });
      }
    }
  }
  // a word that is nearly everywhere ("draw") says little; a rare one ("straw") says what he means
  const rare = want.map(w => Math.log(parts.length / (1 + parts.filter(p => p.low.includes(w)).length)));
  for (const p of parts) {
    let found = 0, score = 0;
    want.forEach((w, k) => {
      const n = p.low.split(w).length - 1;
      if (n) { found++; score += rare[k] * (2 + Math.min(n, 6) / 2); }
      if (p.name.includes(w)) score += rare[k];
      if (new RegExp(`(function |const |^\\s*)\\w*${w}\\w*\\s*[(=:]`, "m").test(p.low)) score += rare[k] * 3;   // where it is made
      if (p.low.split("\n").some(l => /^\s*\/\//.test(l) && l.includes(w))) score += rare[k] * 2;             // where it is explained
    });
    p.score = score * (1 + found);
  }
  const best = parts.filter(p => p.score > 0).sort((a, b) => b.score - a.score);
  const hit = best[0];
  if (!hit) return "";
  const text = hit.part.split("\n").map(l => l.trim().slice(0, 200)).filter(Boolean).join("\n");
  return `From your own code, ${hit.file} at line ${hit.at}:\n${text.slice(0, max)}`;
}
