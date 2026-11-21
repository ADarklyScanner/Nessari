// She's offline first (v1.74): her offline brain answers him and her own remarks unless he turns an online brain on
// in Settings > Brain. Having a key on the phone doesn't change that by itself.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");

test("a fresh install starts with the offline brain answering him and her own remarks", () => {
  const defaults = read("public/app.js").match(/const DEFAULTS = \{[\s\S]*?\};/)[0];
  assert.match(defaults, /brain: "local"/);
  assert.match(defaults, /chatter: "offline"/);
});

test("his phone, which v1.71 switched to Gemini first, is switched back once", () => {
  const app = read("public/app.js");
  assert.match(app, /if \(!settings\.offlineFirst1\) \{ settings\.brain = "local"; settings\.chatter = "offline"; settings\.offlineFirst1 = 1; saveSettings\(\); \}/);
  assert.ok(app.indexOf("settings.offlineFirst1") > app.indexOf("settings.talkFix1"), "it runs after v1.71's switch, so it wins");
});

test("offline is the first choice in Settings > Brain", () => {
  const sel = read("public/index.html").match(/<select id="setBrain">([\s\S]*?)<\/select>/)[1];
  assert.match(sel, /^<option value="local">/);
});

test("nothing that follows her brain setting falls back to Gemini or Claude when it says offline", () => {
  for (const f of ["public/app.js", "public/talk.js", "public/study.js"]) {
    for (const m of read(f).matchAll(/\{ auto: \["gemini", "claude"\][^}]*\}\[settings\.brain\]/g)) assert.match(m[0], /local: \[\]/, f);
  }
});
