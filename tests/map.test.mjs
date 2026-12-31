// MAP-DEEP.md is built from her code and her tests. If either changes and the map isn't rebuilt, this fails.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { build } from "./support/build-map.mjs";
import { ROOT, routes, staticControls } from "./support/inventory.mjs";

const written = () => fs.readFileSync(path.join(ROOT, "MAP-DEEP.md"), "utf8");

test("MAP-DEEP.md is what her code and tests say now (rebuild: node tests/support/build-map.mjs)", () => {
  assert.equal(written(), build());
});

test("the map names every route and every control, and no flow it points to is missing", () => {
  const m = written();
  for (const r of routes()) assert.ok(m.includes("`" + r.route), "route missing from the map: " + r.route);
  for (const c of staticControls().filter(c => c.id)) assert.ok(m.includes("#" + c.id), "control missing from the map: #" + c.id);
  assert.ok(!/MISSING FLOW TEST/.test(m), "the map points at a flow test that doesn't exist");
});

test("MAP.md points at the deep map, and the deep map's tests are all in npm test", () => {
  assert.match(fs.readFileSync(path.join(ROOT, "MAP.md"), "utf8"), /MAP-DEEP\.md/);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.match(pkg.scripts.test, /tests\/\*\.test\.mjs/);
});
