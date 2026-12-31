// Writes tests/routes.table.json: for every route her code has, what it answers to each method and each kind of body,
// on a brand-new server with nothing saved. Run it when a route is added (`node tests/support/gen-route-table.mjs`),
// read the diff, and keep it only if every change is what you meant: routes.test.mjs holds her to this table.
import fs from "node:fs";
import path from "node:path";
import { startRobot } from "./harness.mjs";
import { routes, ROOT } from "./inventory.mjs";
import { ask } from "./route-probe.mjs";
import { SPECIAL, OPEN } from "./route-special.mjs";

import { MODES } from "./route-special.mjs";
const list = routes().filter(r => !r.prefix || r.route === "/api/solo").sort((a, b) => a.route.localeCompare(b.route));
const JOBS = [];
for (const r of list) { if (SPECIAL.has(r.route)) continue; for (const [method, body] of [["GET", "none"], ["POST", "{}"], ["POST", "badjson"], ["POST", "text"], ["PUT", "{}"], ["DELETE", "none"]]) JOBS.push([r.route, method, body]); }
const rows = [];
await Promise.all(Object.entries(MODES).map(async ([mode, env]) => {
  const robot = await startRobot({ env }), mine = [...JOBS];
  const worker = async () => { for (let j; (j = mine.shift());) { const [route, method, body] = j, a = await ask(robot.BASE, method, route, body, { wait: OPEN.has(route) ? 1200 : 2500 }); rows.push([mode, route, method, body, a.status, a.shape]); } };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(mode, "done");
  await robot.stop();
}));
rows.sort((a, b) => Object.keys(MODES).indexOf(a[0]) - Object.keys(MODES).indexOf(b[0]) || a[1].localeCompare(b[1]) || a[2].localeCompare(b[2]) || a[3].localeCompare(b[3]));
fs.writeFileSync(path.join(ROOT, "tests", "routes.table.json"), "[\n" + rows.map(r => JSON.stringify(r)).join(",\n") + "\n]\n");   // (valid JSON, one row to a line, so a change shows as a short diff)
console.log("rows", rows.length, "| routes", list.length - [...SPECIAL].length, "| modes", Object.keys(MODES).join(", "));
