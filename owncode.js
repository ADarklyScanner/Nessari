// Her own code, looked up. All of it is far too much for a brain on a phone to hold at once (millions of characters,
// against a few thousand), so she finds the part a question is about and reads that.
import fs from "node:fs/promises";
import path from "node:path";

// Only what she is made of: never data/, where his notes, chats and keys are.
const PLACES = [["", /\.(js|md)$/], ["public", /\.(js|html|css)$/]];
const SKIP = new Set(["that", "this", "your", "you", "own", "code", "file", "files", "what", "how", "does", "the", "and", "for", "with", "work", "works", "about", "can", "see", "know", "when", "why", "where", "look", "tell", "show", "read",
  "decide", "decides", "choose", "chose", "pick", "why", "change", "changes", "get", "make", "happen", "happens"]);   // words about the asking, not the thing
const words = q => [...new Set(String(q || "").toLowerCase().match(/[a-z]{3,}/g) || [])].filter(w => !SKIP.has(w)).map(w => w.replace(/(ing|ies|es|s)$/, "") || w);

// His question may name a file, a line, or one exact name out of the code: then nothing has to be guessed.
async function files(root) {
  const out = [];
  for (const [dir, kind] of PLACES) {
    for (const name of await fs.readdir(path.join(root, dir)).catch(() => [])) {
      if (!kind.test(name) || /^package/.test(name)) continue;
      out.push({ name, file: dir ? `${dir}/${name}` : name, lines: (await fs.readFile(path.join(root, dir, name), "utf8").catch(() => "")).split("\n") });
    }
  }
  return out;
}
const tidy = (lines, max) => lines.map(l => l.trim().slice(0, 200)).filter(Boolean).join("\n").slice(0, max);
async function exact(root, question, max) {
  const q = String(question || ""), named = q.match(/\b([\w-]+\.(?:js|html|css|md))\b/i)?.[1]?.toLowerCase();
  const line = +(q.match(/\bline\s+(\d+)/i)?.[1] || 0);
  // a name from the code: written like one (someName, SOME_NAME, some_name) or put in quotes
  const id = q.match(/\b([a-z]+[A-Z]\w+|[A-Za-z]+_\w+)\b/)?.[1] || q.match(/[`"']([A-Za-z_]\w{2,})[`"']/)?.[1];
  if (!named && !id) return "";
  const all = await files(root), file = named && all.find(f => f.name.toLowerCase() === named);
  if (file && line) return `${file.file}, lines ${Math.max(1, line - 3)} on:\n` + tidy(file.lines.slice(Math.max(0, line - 4), line + 12), max);
  if (id) {
    const uses = [];
    for (const f of file ? [file] : all) f.lines.forEach((l, i) => { if (l.includes(id)) uses.push({ f, i, made: new RegExp(`(function|const|let|class)\\s+${id}\\b|^\\s*${id}\\s*[(:=]`).test(l) }); });
    if (uses.length) {
      const at = uses.find(u => u.made) || uses[0];
      let from = at.i; while (from > 0 && /^\s*\/\//.test(at.f.lines[from - 1])) from--;       // with the note written above it
      return (`"${id}" is on ${uses.length} lines: ${uses.slice(0, 8).map(u => `${u.f.file}:${u.i + 1}`).join(", ")}${uses.length > 8 ? " and more" : ""}.\n` +
        `${at.f.file} at line ${from + 1}:\n` + tidy(at.f.lines.slice(from, at.i + 10), max)).slice(0, max);
    }
  }
  if (file) {
    const top = []; for (const l of file.lines) { if (/^\s*(\/\/|#|\/\*|<!--)/.test(l)) top.push(l); else if (top.length || top.push("") > 8) break; }
    const made = file.lines.map(l => l.match(/^(?:export )?(?:async )?function (\w+)/)?.[1]).filter(Boolean);
    return `${file.file}, ${file.lines.length} lines.\n${tidy(top, 500)}${made.length ? `\nIn it: ${made.join(", ")}` : ""}`.slice(0, max);
  }
  return "";
}

// What has gone wrong lately, from her own log: the ones that share a word with his question first.
export async function troubles(logFile, question, max = 500) {
  const text = await fs.readFile(logFile, "utf8").catch(() => "");
  const errs = text.slice(-400000).split("\n").map(l => { try { return JSON.parse(l); } catch { return null; } })
    .filter(e => e && e.kind === "error").slice(-60);
  if (!errs.length) return "";
  const want = words(question), said = e => `${e.where || ""}: ${String(e.detail || "").slice(0, 160)}`;
  const hit = errs.filter(e => want.some(w => said(e).toLowerCase().includes(w)));
  return "Errors from your own log, newest last:\n" + [...new Set((hit.length ? hit : errs).map(said))].slice(-4).join("\n").slice(0, max);
}

export async function lookUp(root, question, max = 900) {
  const sure = await exact(root, question, max);
  if (sure) return `From your own code. ${sure}`;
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
