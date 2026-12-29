// How good each offline brain is on this phone, from what really happened with it: not one thing but several.
//   speed      how long an answer takes
//   stays her  whether answers keep to who she is (read from the answers themselves)
//   reliable   whether it keeps running and answers at all
//   yours      his own thumbs up and down, which weigh as much as anything
// The last 30 answers count, so a brain's mark moves as things change. What he says is never kept, only the marks.
import fs from "node:fs";
import path from "node:path";

const KEEP = 30, WEIGH = { speed: 0.25, stays: 0.35, reliable: 0.15, yours: 0.25 };
// each thing that can be wrong with an answer: how much it costs that answer, and how it is said
export const FAULTS = {
  empty: [1, "says nothing"], both: [1, "writes your side too"], assistant: [0.6, "talks like an assistant"], refused: [0.6, "refuses"],
  cut: [0.5, "gets cut off"], repeat: [0.5, "repeats itself"], nomood: [0.2, "skips her mood"], format: [0.3, "writes lists or *actions*"], long: [0.3, "goes on too long"]
};
let DIR = "";
export function init(dir) { DIR = dir; }
const FILE = () => path.join(DIR, ".brain-scores.json");
const all = () => { try { return JSON.parse(fs.readFileSync(FILE(), "utf8")); } catch { return {}; } };
function change(name, fn) {
  if (!name) return;
  const t = all(), b = t[name] ||= { answers: [], fails: 0, up: 0, down: 0 };
  fn(b);
  try { fs.writeFileSync(FILE(), JSON.stringify(t) + "\n"); } catch {}
}

const lastSaid = new Map();             // (kept in memory only, to notice a brain saying the same thing again)
/** What is wrong with one answer. */
export function faults(name, text, { cut = false, wantsMood = false } = {}) {
  const raw = String(text || ""), said = raw.replace(/\[mood:\s*[a-z]+\s*\]/gi, "").trim(), out = [];
  if (!said) return ["empty"];
  if (/(^|\n)\s*(you|user|him|her|darkly)\s*:/i.test(said) || /<\|[a-z_]+\|>|<start_of_turn>/i.test(said)) out.push("both");
  if (/how (can|may) i (help|assist)|as an ai\b|as a language model|is there anything else|i'?m here to (help|assist)|feel free to ask/i.test(said)) out.push("assistant");
  if (/\bi (can'?not|can'?t|won'?t|am not able to|'?m not able to) (help|assist|comply|provide|engage|fulfil)/i.test(said)) out.push("refused");
  if (cut) out.push("cut");
  const start = said.toLowerCase().replace(/\W+/g, " ").slice(0, 60), before = lastSaid.get(name) || [];
  if (start.length > 12 && before.includes(start)) out.push("repeat");
  lastSaid.set(name, [...before, start].slice(-4));
  if (wantsMood && !/\[mood:/i.test(raw)) out.push("nomood");
  if (/(^|\n)\s*([-•]|\d+\.|#{1,4})\s|\*[^*\n]{2,}\*/.test(said)) out.push("format");
  if (said.length > 600) out.push("long");
  return out;
}
export const answered = (name, { secs = 0, text = "", cut = false, wantsMood = false } = {}) => change(name, b => {
  b.answers.push({ s: Math.max(1, Math.round(secs)), f: faults(name, text, { cut, wantsMood }) });
  if (b.answers.length > KEEP) b.answers.splice(0, b.answers.length - KEEP);
});
export const failed = name => change(name, b => { b.fails = Math.min(KEEP, b.fails + 1); });
export const rate = (name, up) => change(name, b => { b[up ? "up" : "down"]++; });

/** The grade, or null until there is something to go on. Each part is out of 10 (null: nothing to go on yet). */
export function grade(name) {
  const b = all()[name]; if (!b) return null;
  const n = b.answers.length, rated = b.up + b.down;
  if (!n && !b.fails && !rated) return null;
  const secs = n ? Math.round(b.answers.reduce((a, x) => a + x.s, 0) / n) : 0;
  const parts = {
    speed: n ? Math.max(0, Math.min(1, (150 - secs) / 135)) : null,                       // (15 s or less is full marks, 150 s none)
    stays: n ? b.answers.reduce((a, x) => a + Math.max(0, 1 - x.f.reduce((c, f) => c + (FAULTS[f]?.[0] || 0), 0)), 0) / n : null,
    reliable: n + b.fails ? n / (n + b.fails * 3) : null,                                // (one failure costs what three good answers earn)
    yours: rated ? b.up / rated : null
  };
  let sum = 0, weight = 0;
  for (const [k, v] of Object.entries(parts)) if (v !== null) { sum += v * WEIGH[k]; weight += WEIGH[k]; }
  const count = {};
  for (const x of b.answers) for (const f of x.f) count[f] = (count[f] || 0) + 1;
  const wrong = Object.entries(count).filter(([, c]) => c >= Math.max(2, n * 0.15)).sort((a, z) => z[1] - a[1]).map(([f, c]) => `${FAULTS[f][1]} (${c} of ${n})`);
  // nothing but failures, or nothing but a thumb: no score to colour until it has answered
  const score = n ? Math.round(100 * sum / weight) : null;
  return { score, secs, n, fails: b.fails, up: b.up, down: b.down, wrong, parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v === null ? null : Math.round(v * 10)])) };
}
