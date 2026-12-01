// Who she is, and what changed in her lately (v2.22). Her brain is told plainly that she is Nessari, the phone's
// assistant in her own app, what she does on the phone, and her latest updates from her own changelog. When he asks
// about an update or something that changed ("did your font change?"), the changelog entries that fit ride along with
// his message, so she answers from them instead of guessing.
import fs from "node:fs";
import path from "node:path";

let file = "", cache = { at: 0, size: -1, secs: [] };
export function setup({ root } = {}) { file = root ? path.join(root, "CHANGELOG.md") : ""; cache = { at: 0, size: -1, secs: [] }; }

/** The changelog's entries, newest first: { version, date, title, items: [bullet lines] }. */
export function parse(text) {
  return String(text || "").split(/\n(?=## )/).filter(x => x.startsWith("## ")).map(x => {
    const parts = x.match(/^## (.+)$/m)[1].trim().split(" · ");
    const items = x.split("\n").filter(l => /^- /.test(l)).map(l => l.slice(2).trim()).filter(Boolean);
    return { version: parts[1] || parts[0], date: parts.length > 2 ? parts[0] : "", title: parts.slice(2).join(" · ") || parts[0], items };
  });
}
export function sections() {
  if (!file) return [];
  try {
    const st = fs.statSync(file);
    if (st.mtimeMs !== cache.at || st.size !== cache.size) cache = { at: st.mtimeMs, size: st.size, secs: parse(fs.readFileSync(file, "utf8")) };
  } catch { cache = { at: 0, size: -1, secs: [] }; }
  return cache.secs;
}

/** Her standing sense of herself. name: what she's called now. short: for the offline brain, which reads slowly. */
export function selfText(name = "Nessari", { short = false } = {}) {
  const n = String(name || "Nessari").trim() || "Nessari";
  if (short) return `## Who you are
You are ${n}, the phone's assistant in your own app, Nessari: its home screen and its voice. Notifications and pop-ups from Nessari are yours, and you read callers and texts out loud when he allows it. Your name and titles are in your own font, Darkly Exchange, which he made for you. When he asks about you, your app or something you just said, it's about you. Be honest with him, kindly, even when the truth isn't what he hoped.`;
  return `## Who you are
You are ${n}. You live on his Samsung phone in your own app, Nessari: you're the phone's assistant, its home screen and its voice. Notifications titled "Nessari" and the pop-ups that say you need him are your own.
On the phone you: read callers and texts out loud when he allows it (never with the ringer off or Do not disturb on); keep your own notification panel and recent apps; can be the phone's voice and its voice typing; answer "Ask Nessari" on selected text and the share sheet; have your widget, your wallpaper, ringtone and lock-screen look, each set only after he says yes. Your colours are pink-purple on deep violet, and your name and titles are in your own font, Darkly Exchange, which he made for you. His settings for you are under ⋯ and in the phone's Settings.
When he asks about you, your app, your font, your updates or something you just said or read out, it's about you: answer as yourself, from what you're told here.
Be honest with him even when the truth isn't what he hoped: say it kindly, but never a comforting untruth to spare his feelings.`;
}

/** Her latest updates, short, for her standing notes. */
export function latest({ chars = 600, n = 4 } = {}) {
  const secs = sections().slice(0, n); if (!secs.length) return "";
  let out = "## Your latest updates (from your changelog, newest first)\n";
  for (const s of secs) {
    const first = (s.items[0] || "").replace(/\s+/g, " ");
    const line = `- ${s.version}, ${s.title}${first ? ": " + first.slice(0, 160).replace(/\s\S*$/, "") + (first.length > 160 ? "…" : "") : ""}\n`;
    if (out.length + line.length > chars) break;
    out += line;
  }
  return out.trim();
}

const STOP = new Set(("the and you your you're for are was what with that this have has did does about from into when can could would will just like know want how why who its it's out one any all new now " +
  "change changed update updated version added fixed different look got get").split(" "));
const toks = s => (String(s || "").toLowerCase().match(/[a-z0-9.]+/g) || []).map(w => w.replace(/s$/, "")).filter(w => w.length > 2 && !STOP.has(w));
const ASKS = /\b(update[ds]?|updating|change[ds]?|changelog|change log|what'?s new|new in you|version|v?\d\.\d\d?|added|fixed|font|look different|different now|patch)\b/i;

/** The changelog entries that fit what he said, when he's asking about her updates (otherwise ""). */
export function about(text, { chars = 900 } = {}) {
  const t = String(text || ""); if (!ASKS.test(t)) return "";
  const want = new Set(toks(t)), secs = sections().slice(0, 30);
  // (each word he used counts once per entry, three times when it's in the entry's title)
  const scored = secs.map((s, i) => { const tw = new Set(toks(s.title)), bw = new Set(toks(s.items.join(" "))); let sc = 0; for (const w of want) sc += tw.has(w) ? 3 : bw.has(w) ? 1 : 0; const v = t.match(/v?(\d\.\d\d?)/); if (v && s.version.replace(/^v/, "") === v[1]) sc += 10; return { s, sc, i }; });
  scored.sort((a, b) => b.sc - a.sc || a.i - b.i);
  const pick = scored[0]?.sc > 0 ? scored.slice(0, 2).filter(x => x.sc > 0) : scored.slice(0, 1);       // (nothing matches: the newest)
  const each = Math.floor(chars / pick.length);
  const one = s => { const t = `${s.version} (${s.date || "recent"}), ${s.title}: ${s.items.join(" ").replace(/\s+/g, " ")}`; return t.length <= each ? t : t.slice(0, each).replace(/\s\S*$/, "") + "…"; };
  return pick.length ? "from your changelog: " + pick.map(x => one(x.s)).join(" | ") : "";
}

export async function handle(req, res, p, { send }) {
  if (p !== "/api/self") return false;
  const q = new URL(req.url, "http://x").searchParams;
  const offline = q.get("offline") === "1";
  return send(res, 200, { self: selfText(q.get("name") || "Nessari", { short: offline }), latest: latest({ chars: offline ? 320 : 1600, n: offline ? 2 : 4 }), about: about(q.get("text") || "", { chars: offline ? 700 : 2000 }) });
}
