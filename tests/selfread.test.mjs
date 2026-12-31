import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pages, makeSelf } from "../selfread.js";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

test("her pages miss not one character of her code", () => {
  const got = pages(ROOT).filter(p => p.file === "public/asisel.js").map(p => p.text).join("");
  assert.equal(got, fs.readFileSync(path.join(ROOT, "public/asisel.js"), "utf8"));
});
test("she reads on from where she was, and knows how far she is", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "self-")), "s.json"), make = () => makeSelf({ root: ROOT, file, writeAtomic: fs.writeFileSync });
  const a = make(), p = a.next();
  assert.equal(a.record(p, ""), false);
  assert.ok(a.record(p, "This part finds things on my phone."));
  assert.notEqual(make().next().key, p.key);
  assert.match(make().about(), /Yes, you can see your own code.*read 1 of/);
});
