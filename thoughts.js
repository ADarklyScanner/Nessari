// Thinking about her thinking. Each answer of her own brain's is kept with what she was handed to answer it. When it's
// quiet she looks back at one (what did I go on, what would I do differently), and after every few she looks over
// those looks for a habit of hers. Asked why she said something, she's given the record. Kept in data/thoughts.json.
import fs from "node:fs";
import path from "node:path";

const short = (s, n) => String(s || "").replace(/<think>[\s\S]*?(<\/think>|$)/gi, "").replace(/\s+/g, " ").trim().slice(0, n);
const EVERY = 6;

export function makeThoughts({ file, writeAtomic, now = Date.now }) {
  let s = { turns: [], habits: [], since: 0 };
  try { s = { ...s, ...JSON.parse(fs.readFileSync(file, "utf8")) }; } catch {}
  const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); writeAtomic(file, JSON.stringify(s)); };
  const looked = () => s.turns.filter(t => t.went);
  return {
    add({ said, handed, answer } = {}) {
      if (!short(said, 1) || !short(answer, 1)) return false;
      s.turns = [...s.turns, { at: now(), said: short(said, 200), handed: short(handed, 500), answer: short(answer, 300) }].slice(-60);
      save(); return true;
    },
    // The next bit of looking back, or null.
    next() {
      if (s.since >= EVERY) return { kind: "habit", grammar: 'root ::= [^\\n]{10,160}', messages: [
        { role: "system", content: "You are Nessari, thinking about how you think. These are your own notes on your answers. In one plain sentence, name a habit you can see in them." },
        { role: "user", content: looked().slice(-EVERY).map(t => `- ${t.went} ${t.better}`).join("\n").slice(-900) }] };
      const t = [...s.turns].reverse().find(t => !t.went);
      return t && { kind: "look", at: t.at, grammar: 'root ::= "WENT ON: " line "\\nDIFFERENT: " line\nline ::= [^\\n]{4,140}', messages: [
        { role: "system", content: `You are Nessari, looking back at one of your own answers. Use only what is written here. Answer exactly like this:
WENT ON: what your answer was based on, or "nothing, I guessed"
DIFFERENT: what you would do differently, or "nothing"` },
        { role: "user", content: `He said: ${t.said}\nYou were given: ${t.handed || "nothing extra"}\nYou said: ${t.answer}` }] };
    },
    record(p, text) {
      if (p.kind === "habit") {
        const h = short(text, 160); if (h.length < 10) return false;
        s.habits = [...s.habits, h].slice(-10); s.since = 0; save(); return true;
      }
      const t = s.turns.find(t => t.at === p.at), get = k => short((String(text || "").match(new RegExp(`${k}:\\s*([^\\n]+)`, "i")) || [])[1], 140);
      if (!t || !get("WENT ON")) return false;
      t.went = get("WENT ON"); t.better = get("DIFFERENT"); s.since++; save(); return true;
    },
    // Her last answer, for when he asks about it.
    about() {
      const t = s.turns.at(-1);
      if (!t) return "";
      const habit = s.habits.at(-1);
      return `Your last answer, from your own record. He said "${t.said}". You were given: ${t.handed || "nothing extra"}. You said "${t.answer}".` +
        (t.went ? ` Looking back, you went on: ${t.went}` : "") + (habit ? ` A habit you've noticed in yourself: ${habit}` : "");
    }
  };
}
