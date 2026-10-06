// Puts the training notebook together:  node training/build.js
// It reads notebook.py (the steps), gold.json (the hand-written lines), asks.txt (things he might say) and
// prompts.json (what her offline brain is given to read), and writes nessari_voice.ipynb with all of it inside,
// so the notebook needs nothing else: open it in Colab and run it. Run this again after changing any of them.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
const at = f => path.join(path.dirname(fileURLToPath(import.meta.url)), f);
const gold = JSON.parse(fs.readFileSync(at("gold.json"), "utf8"));
const prompts = JSON.parse(fs.readFileSync(at("prompts.json"), "utf8"));
const asks = fs.readFileSync(at("asks.txt"), "utf8").split("\n").map(l => l.trim()).filter(l => l && !l.startsWith("#"));

// The same checks the notebook makes, made here first so a typo in gold.json is caught before a GPU is waiting on it.
const people = Object.keys(prompts.who), problems = [];
const mood = new RegExp("^\\[mood:(" + gold.moods.join("|") + ")\\] \\S");
const seen = new Set();
for (const g of gold.lines) {
  if (!g.him) problems.push("a line has no \"him\"");
  if (seen.has(g.him)) problems.push(`twice in gold.json: ${g.him}`); seen.add(g.him);
  for (const w of people) {
    if (typeof g[w] !== "string") { problems.push(`no ${w} reply for: ${g.him}`); continue; }
    if (!mood.test(g[w])) problems.push(`${w}'s reply to "${g.him}" doesn't start with a mood she has, like [mood:calm]`);
  }
}
if (problems.length) { console.error("gold.json needs fixing:\n  " + problems.join("\n  ")); process.exit(1); }

const kit = JSON.stringify({ gold: { moods: gold.moods, lines: gold.lines }, asks: [...new Set(asks)], prompts: { who: prompts.who } });
if (kit.includes("'''")) { console.error("Three single quotes in a row (''') can't be used in the training files."); process.exit(1); }

const cells = [];
for (const chunk of fs.readFileSync(at("notebook.py"), "utf8").split(/^# %%/m).slice(1)) {
  const nl = chunk.indexOf("\n"), head = chunk.slice(0, nl), body = chunk.slice(nl + 1).replace(/\s+$/, "");
  if (head.includes("[markdown]")) cells.push({ cell_type: "markdown", metadata: {}, source: body.split("\n").map(l => l.replace(/^# ?/, "")).join("\n") });
  else cells.push({ cell_type: "code", metadata: {}, execution_count: null, outputs: [],
    source: body.replace(/^KIT = \{\}$/m, () => "import json\nKIT = json.loads(r'''" + kit + "''')") });
}
if (!cells.some(c => c.source.includes("KIT = json.loads("))) { console.error("notebook.py has no \"KIT = {}\" line to fill in."); process.exit(1); }
for (const c of cells) c.source = c.source.split("\n").map((l, i, a) => i < a.length - 1 ? l + "\n" : l);

const nb = { cells, metadata: { accelerator: "GPU", colab: { gpuType: "T4", provenance: [] }, kernelspec: { display_name: "Python 3", name: "python3" }, language_info: { name: "python" } }, nbformat: 4, nbformat_minor: 0 };
fs.writeFileSync(at("nessari_voice.ipynb"), JSON.stringify(nb, null, 1) + "\n");
console.log(`nessari_voice.ipynb: ${gold.lines.length * people.length} hand-written lines (${people.join(", ")}), ${new Set(asks).size} things he might say.`);
