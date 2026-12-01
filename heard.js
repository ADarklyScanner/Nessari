// What she has just said out loud outside a talk (v2.22): a caller or a text read from his notifications (her app
// posts each one here), her own notifications and pop-ups (busy.js), and the morning hello. Her brain is handed the
// recent ones with his next message, so "what did she say?" or "what was that about?" has an answer.
//
// Lines read from his notifications are private: they stay on the phone. An online brain is told only that something
// was read out, never who it was from or what it said, and while one is fresh the talk stays on the offline brain
// when that brain is there (server.js, app.js).
import fs from "node:fs";
import path from "node:path";

const KEEP = 20, FRESH = 30 * 60000, PRIVATE_FRESH = 15 * 60000;
export const PRIVATE_KINDS = new Set(["call", "text"]);
let file = "", items = [], seq = 0, now = () => Date.now();

export function setup({ dataDir, clock } = {}) {
  if (clock) now = clock;
  file = dataDir ? path.join(dataDir, "heard.json") : "";
  items = []; seq = 0;
  try { items = JSON.parse(fs.readFileSync(file, "utf8")) || []; seq = Math.max(0, ...items.map(i => i.id || 0)); } catch { items = []; }
}
const save = () => { if (!file) return; try { fs.writeFileSync(file + ".tmp", JSON.stringify(items)); fs.renameSync(file + ".tmp", file); } catch {} };

/** Something she just said out loud. kind: call | text (from his notifications) | hello | news | needs | other. */
export function add(kind, text) {
  kind = String(kind || "other").toLowerCase().replace(/[^a-z]/g, "").slice(0, 12) || "other";
  text = String(text || "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!text) return null;
  const last = items[items.length - 1];
  if (last && last.text === text && now() - last.at < 60000) return last;       // (the same line twice in a minute is one)
  const it = { id: ++seq, at: now(), kind, text, priv: PRIVATE_KINDS.has(kind) };
  items.push(it); items = items.slice(-KEEP); save();
  return it;
}
/** The ones from the last half hour, newest last. */
export function recent(ms = FRESH, n = 3) { const t = now() - ms; return items.filter(i => i.at >= t).slice(-n); }
export function since(id = 0) { return items.filter(i => i.id > Number(id || 0)); }
/** Was something read out of his notifications in the last quarter hour? (Then the talk stays on the phone.) */
export function freshPrivate(ms = PRIVATE_FRESH) { const t = now() - ms; return items.some(i => i.priv && i.at >= t); }

const ago = ms => { const m = Math.round(ms / 60000); return m < 1 ? "just now" : m === 1 ? "a minute ago" : m < 60 ? m + " minutes ago" : "an hour ago"; };
const WHERE = { call: "read out from his phone's notifications", text: "read out from his phone's notifications", hello: "your hello when he picked up the phone", news: "your own notification to him", needs: "your own pop-up asking for him", other: "said on your own" };
/** The note her brain gets with his message. online: what an online brain may see (nothing of his notifications). */
export function note({ online = false, list = recent() } = {}) {
  if (!list.length) return "";
  const t = now();
  const lines = list.map(i => online && i.priv
    ? `you read out ${i.kind === "call" ? "an incoming call" : "a message"} from his phone (${ago(t - i.at)}; what it said stays on the phone, so if he asks about it, say you can tell him once he switches you to your offline brain)`
    : `you said out loud "${i.text}" (${ago(t - i.at)}, ${WHERE[i.kind] || WHERE.other})`);
  return "earlier, outside this talk: " + lines.join("; ") + ". If he asks about it, that was you";
}

export async function handle(req, res, p, { send, readBody }) {
  if (p === "/api/heard" && req.method === "POST") { const b = await readBody(req, 8192); return send(res, 200, { ok: !!add(b.kind, b.text) }); }
  if (p === "/api/heard" && req.method === "GET") return send(res, 200, { items: since(new URL(req.url, "http://x").searchParams.get("since")) });
  return false;
}
