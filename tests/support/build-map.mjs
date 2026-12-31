// Builds MAP-DEEP.md: everything she is made of, from what her code and her tests actually contain (nothing here is typed by
// hand except the notes at the bottom of this file). tests/map.test.mjs fails when the written map isn't what this builds, so
// the map can't go stale; refresh it with `node tests/support/build-map.mjs`.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ROOT, routes, staticControls, configKeys, dataFiles, rootModules, publicScripts } from "./inventory.mjs";
import { SPECIAL, MODES } from "./route-special.mjs";
import { NO_EFFECT, NOT_OPERATED, OFF_PHONE_5XX, SKIPPED_IN_SWEEP } from "./button-reasons.mjs";

const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const table = JSON.parse(read("tests/routes.table.json"));
const ledger = JSON.parse(read("tests/controls.json"));
const titlesOf = f => [...read(f).matchAll(/^\s*test\(\s*(["'`])((?:\\.|(?!\1).)*)\1/gm)].map(m => m[2]);

// Controls that are followed all the way through to what they are for (title of the test in tests/buttons.test.mjs → ids it covers)
export const FLOWS = [
  ["typing to her", ["typeBox", "typeForm", "faceBox", "faceForm"]],
  ["teaching her a fact", ["teachText", "teach", "memList"]],
  ["a reminder:", ["remList"]],
  ["her name:", ["pName", "pSave", "pUndo", "pSaveAs", "pSaveName", "pSaved"]],
  ["every switch on the settings screens", ["*checkbox*"]],
  ["the Files tab", ["fileList", "filePath", "fileEditor", "fileText", "fileSave", "fileClose", "fileName"]],
  ["Try the new Nessari", ["btnTryCore", "classic"]],
  ["Put settings back", ["btnDefaults"]],
  ["the new page: say something", ["say", "send", "more", "side", "sideCopy", "sideClear"]],
  ["STOP stops", ["stopBtn"]],
  ["the remote page turns down", ["pin", "go", "err"]],
  ["the face screen", ["openPanel", "openStuff", "openTalk", "closePanel"]],
  ["every button on the settings list", ["*data-tab*"]],
  ["opening Personality before she has loaded", ["pName"]],
];

const sweepName = c => c.page === "index.html" ? (c.tab === "(page)" ? "(face)" : c.tab) : c.page === "core/index.html" ? "/core/index.html" : "/" + c.page;
const keyOf = c => `${sweepName(c)} | ${c.tag}${c.id ? "#" + c.id : ""}`;

function proof(c, flowTitles) {
  const bits = [];
  const k = keyOf(c), led = c.id ? ledger[k] : undefined;
  if (SKIPPED_IN_SWEEP.includes(c.id)) bits.push("flow only");
  else if (led === "effect") bits.push("operated: did something");
  else if (led === "no-effect") { const why = NO_EFFECT.find(([re]) => re.test(k + (c.tag === "button" && c.type === "submit" ? "" : ""))); bits.push("operated: " + (why ? why[1] : "nothing visible")); }
  else if (NOT_OPERATED.some(([re]) => re.test(k))) bits.push("see flow");
  else bits.push(c.id ? "wired (handler found); on a screen the sweep can't open" : "wired");
  for (const [title, ids] of FLOWS) if (ids.includes(c.id) || (ids.includes("*checkbox*") && c.type === "checkbox") || (ids.includes("*data-tab*") && c.dataTab)) { if (!flowTitles.some(t => t.includes(title))) bits.push("MISSING FLOW TEST " + title); else bits.push("flow: " + title); }
  return bits.join("; ");
}

function modesOf(route) {
  const rows = table.filter(r => r[1] === route), out = {};
  for (const [mode, , method, , status] of rows) ((out[mode] ||= {})[method] ||= new Set()).add(status);
  return out;
}

export function build() {
  const L = [], add = (...x) => L.push(...x);
  const buttonTitles = titlesOf("tests/buttons.test.mjs"), routeTitles = titlesOf("tests/routes.test.mjs"), dateTitles = titlesOf("tests/dates.test.mjs");
  const ctrls = staticControls(), rs = routes(), mods = rootModules(), pub = Object.keys(publicScripts());
  const tabs = [...read("public/index.html").matchAll(/<div class="tab" id="tab-([\w-]+)"/g)].map(m => m[1]);

  add("# Nessari, mapped all the way down", "",
    "Built by `tests/support/build-map.mjs` from her code and her tests, and checked by `tests/map.test.mjs`: if her code changes and this page doesn't, `npm test` fails.",
    "Refresh it with `node tests/support/build-map.mjs`. For how she thinks, see HOW-SHE-WORKS.md; for the short map, MAP.md.", "",
    "## How each thing here is proved", "",
    "| What | The proof | Where |", "|---|---|---|",
    `| Every route of her server (${rs.length} patterns), asked every way, in all three ways she runs | the answers are written down and must not change | tests/routes.table.json (${table.length} rows), tests/routes.test.mjs |`,
    `| The routes that do something | followed through (files, settings, logs, the new look, remote PIN, music, run-code, updating, Darkly, the car) | tests/routes.test.mjs (${routeTitles.length} tests) |`,
    `| Every control on every screen (${ctrls.length} written in the pages; ${Object.keys(ledger).length} kinds found on screen) | operated in a real browser every way it can be (clicked, switched both ways, every option, slid to both ends, typed with nothing/junk/5,000 characters/markup/emoji, dates that don't exist, Enter, a picture) | tests/buttons.test.mjs, tests/controls.json |`,
    `| The ones that matter | followed to what they are for | tests/buttons.test.mjs (${buttonTitles.length} tests) |`,
    `| Days and times (including days that don't exist) | every day of 2026–2028 in five time zones, daylight-saving changes, skipped days | tests/dates.test.mjs (${dateTitles.length} tests) |`, "");

  add("## The three ways she runs", "");
  for (const [m, env] of Object.entries(MODES)) add(`- **${m}**: ${m === "plain" ? "on a computer or in Termux (`node server.js`)" : m === "solo" ? "Nessari Solo (`NESSARI_SOLO=1`): her own app, nothing else needed" : "inside her app (`NESSARI_HOST=app`): the app's helper does what Termux would"}${Object.keys(env).length ? " — " + JSON.stringify(env) : ""}`);
  add("");

  add(`## Screens (${tabs.length} tabs on the classic page, and three other pages)`, "");
  const bySection = {};
  for (const c of ctrls) (bySection[`${c.page} / ${c.tab}`] ||= []).push(c);
  for (const [sec, cs] of Object.entries(bySection)) {
    add(`### ${sec}  (${cs.length})`, "", "| Control | What it says | Script that listens | Proof |", "|---|---|---|---|");
    for (const c of cs) add(`| ${c.tag}${c.type && c.type !== "button" ? "[" + c.type + "]" : ""}${c.id ? " #" + c.id : ""} | ${String(c.label || "").replace(/\|/g, "/").slice(0, 60)} | ${c.handlers.join(", ") || (c.id ? "(none found)" : "inline/list")} | ${proof(c, buttonTitles)} |`);
    add("");
  }
  add("### Buttons built by her scripts as she runs (lists, rows, tricks)", "",
    `The sweep operated ${Object.keys(ledger).length} kinds of control in all, many more than are written in the pages: each list row, trick, saved copy, reminder and file is made by script. They are held in \`tests/controls.json\`; a new one fails \`npm run test:buttons\` until it is looked at.`, "");

  add(`## Her server: ${rs.length} routes`, "", "Statuses are what each method answered in the table, per way of running (plain / solo / app). `-1` means it held the request open on purpose.", "",
    "| Route | In | Methods her code names | plain | solo | app |", "|---|---|---|---|---|---|");
  const fmt = o => o ? Object.entries(o).map(([m, s]) => `${m} ${[...s].sort((a, b) => a - b).join("/")}`).join(", ") : "—";
  for (const r of rs) { const mo = modesOf(r.route); add(`| \`${r.route}${r.prefix ? "…" : ""}\` | ${r.file} | ${r.methods.join(", ") || "any"} | ${fmt(mo.plain)} | ${fmt(mo.solo)} | ${fmt(mo.app)} |`); }
  add("", `Routes that can't be asked blindly (they'd run the real updater, stop the helper, hold a stream open, or open the car's camera) are tested by name instead: ${Object.keys(SPECIAL).map(s => "`" + s + "`").join(", ")}.`, "");

  add("## What she keeps (files in her data folder)", "", ...dataFiles().map(f => `- \`${f}\``), "");
  add("## Settings in config.json", "", ...configKeys().map(k => `- \`${k}\``), "");
  add(`## Her code: ${mods.length} server modules, ${pub.length} page scripts`, "", "| Module | Lines | What it is |", "|---|---|---|", ...mods.map(m => `| ${m.file} | ${m.lines} | ${m.head.replace(/\|/g, "/")} |`), "");
  add("Page scripts: " + pub.map(p => "`" + p.replace(/^public\//, "") + "`").join(", "), "");

  add("## Days, times and other edges that are written down and tested", "", ...dateTitles.map(t => `- ${t}`), "");
  add("## Other edges, held by tests", "", ...[...routeTitles, ...buttonTitles].map(t => `- ${t}`), "");
  add("## What the browser sweep may find, and why (tests/support/button-reasons.mjs)", "",
    "Server errors her own page may get with no phone attached: " + OFF_PHONE_5XX.map(([r, s]) => `\`${r}\` ${s}`).join(", ") + ".", "",
    "Controls that show nothing when operated on their own:", ...NO_EFFECT.map(([re, why, where]) => `- \`${re.source.replace(/\\/g, "")}\`: ${why} (${where})`), "");

  add("## What no test here can reach", "",
    "These need the real phone, a person, or the internet, and are listed so nobody thinks they were checked:", "",
    "- Termux's own tools (speech, the camera, sensors, notifications, SMS and calls), the phone's battery and temperature, Android permissions",
    "- The body board and the toy car over real Wi-Fi/Bluetooth; Darkly Agent over a real link",
    "- Real weather, news, Wikipedia, geocoding and the Claude/Gemini services (the tests give her stand-ins that are unreachable or pretend)",
    "- The vision models (`/vendor/mediapipe`, downloaded by `scripts/robot-vision-download.sh`) and the speech and voice engines",
    "- How it looks and feels in a hand: only a person can say the face is right", "");
  add("## Bugs this mapping found and fixed", "",
    "- A Darkly or toy-car request with a body that couldn't be read hung forever instead of answering (server.js)",
    "- `/api/music/file` answered 200 with nothing for a folder (server.js)",
    "- \"every day at 0:00\" meant noon (quick.js)",
    "- Impossible days (February 30, April 31…) were quietly moved to another date; now she says there's no such day (quick.js)",
    "- A weekday could be wrong, or \"tomorrow\" could be today, on the days clocks change (quick.js)",
    "- A date out of range or not-a-number threw instead of being spoken (quick.js)",
    "- Opening the Personality tab before she had loaded threw an error (app.js)",
    "- A PIN with characters a web header can't carry threw an uncaught error on the remote page (remote.html)",
    "- A fact taught in her first seconds went to a file she never reads again (memory.js)", "");
  return L.join("\n") + "\n";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) { fs.writeFileSync(path.join(ROOT, "MAP-DEEP.md"), build()); console.log("wrote MAP-DEEP.md"); }
