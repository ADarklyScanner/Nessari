// How much a camera's picture shows her (public/autocam.js, v1.25): what decides which camera she looks through.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const ctx = { setInterval: () => 0, Date, Math }; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL("../public/autocam.js", import.meta.url), "utf8"), ctx);
const AC = ctx.AutoCam;
const frame = f => { const g = new Uint8Array(64 * 48); for (let i = 0; i < g.length; i++) g[i] = f(i % 64, Math.floor(i / 64)); return g; };
const look = (g, move = 0, face = false) => AC.value({ ...AC.measure(g), move, face });

const room = frame((x, y) => 60 + ((x * 7 + y * 13) % 40) + (x % 8 < 4 ? 30 : 0));        // a lit room with edges in it
const table = frame(() => 3);                                                             // lying on the table: black
const blur = frame(x => 90 + x * 0.3);                                                    // something right up against the lens
const ceiling = frame(() => 120);                                                         // a blank, evenly lit ceiling

test("a lit room with things in it beats black, blur and a blank ceiling", () => {
  for (const g of [table, blur, ceiling]) assert.ok(look(room) > look(g) + 0.2, `${look(room)} vs ${look(g)}`);
});
test("black, blur and a blank surface all count as nothing to see", () => {
  for (const g of [table, blur, ceiling]) assert.ok(look(g) < 0.15, String(look(g)));     // (autocam.js tries the other camera below 0.15)
});
test("a dim room with things in it is still worth looking at", () => {
  const dim = frame((x, y) => 20 + ((x * 7 + y * 13) % 20) + (x % 8 < 4 ? 15 : 0));
  assert.ok(look(dim) > 0.15, String(look(dim)));
});
test("movement adds to it, and a face settles it", () => {
  assert.ok(look(room, 0.15) > look(room, 0));
  assert.equal(look(table, 0, true), 1);
});
