// Words her hearing gets wrong (public/hearfix.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const ctx = {}; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL("../public/hearfix.js", import.meta.url), "utf8"), ctx);
const fix = s => ctx.HearFix.fix(s);

test("puts right what was heard on 2026-10-14", () => {
  assert.equal(fix("Use your amine voice"), "Use your anime voice");
  assert.equal(fix("Amine voice, please"), "Anime voice, please");
  assert.equal(fix("an amine style"), "an anime style");
});
test("only whole words change", () => {
  assert.equal(fix("examine the aminex"), "examine the aminex");
  assert.equal(fix("nothing to fix here"), "nothing to fix here");
});
test("never throws on odd input", () => {
  assert.equal(fix(""), ""); assert.equal(fix(null), ""); assert.equal(fix(undefined), "");
});
