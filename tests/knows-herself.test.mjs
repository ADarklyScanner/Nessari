// v2.22: she knows what she just read out loud, who she is, and what changed in her (heard.js, self.js, core-memory.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as heard from "../heard.js";
import * as self from "../self.js";
import { makeMemory, PRIVATE_TURN } from "../core-memory.js";

const read = f => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "nes-"));
const writeAtomic = (f, s) => fs.writeFileSync(f, s);

test("what she read out loud rides with his next message, and an online brain never gets a text's words", () => {
  let t = 1_000_000; heard.setup({ dataDir: tmp(), clock: () => t });
  heard.add("text", "Sam says: running late, save me a seat");
  heard.add("news", "Nessari: Your day, in a few lines");
  t += 3 * 60000;
  const off = heard.note(), on = heard.note({ online: true });
  assert.match(off, /Sam says: running late/); assert.match(off, /that was you/);
  assert.doesNotMatch(on, /Sam|running late/); assert.match(on, /a message from his phone/); assert.match(on, /Your day/);
  assert.equal(heard.freshPrivate(), true);
  t += 20 * 60000; assert.equal(heard.freshPrivate(), false);
  t += 20 * 60000; assert.equal(heard.note(), "");
});
test("the same line twice in a minute is kept once; it survives a restart", () => {
  const dir = tmp(); let t = 5; heard.setup({ dataDir: dir, clock: () => t });
  heard.add("call", "Call from Mom."); heard.add("call", "Call from Mom.");
  heard.setup({ dataDir: dir, clock: () => t });
  assert.equal(heard.since(0).length, 1); assert.equal(heard.since(0)[0].priv, true);
});
test("she knows who she is, and her changelog answers questions about her updates", () => {
  self.setup({ root: path.dirname(new URL("../package.json", import.meta.url).pathname) });
  const me = self.selfText("Nessari");
  assert.match(me, /You are Nessari/); assert.match(me, /phone's assistant/); assert.match(me, /Darkly Exchange/); assert.match(me, /own app, Nessari/);
  const secs = self.sections();
  assert.ok(secs[0].items.length > 0, "the newest entry has lines");
  assert.match(self.latest(), /v\d+\.\d\d/);
  assert.match(self.about("did your font change?"), /v2\.21.*Darkly Exchange/);
  assert.match(self.about("what's new"), new RegExp(secs[0].version.replace(".", "\\.")));
  assert.equal(self.about("how are you today"), "");
});
test("core memory: her sense of herself is in her notes, and a private turn reaches only the offline brain", () => {
  const mem = makeMemory({ dir: tmp(), writeAtomic, self: off => "## Who you are\nYou are Nessari." + (off ? "" : " (online)") });
  mem.addTurn("user", "what did Sam say?", { priv: true });
  mem.addTurn("assistant", "Sam's running late.", { priv: true });
  const off = mem.build({ persona: "p", offline: true, text: "thanks", extra: "from your changelog: v2.21" });
  assert.match(off.messages[0].content, /## Who you are/);
  assert.equal(off.messages[1].content, "what did Sam say?");
  assert.match(off.messages.at(-1).content, /from your changelog: v2\.21/);
  const on = mem.build({ persona: "p", offline: false, text: "thanks" });
  assert.equal(on.messages[1].content, PRIVATE_TURN.user); assert.equal(on.messages[2].content, PRIVATE_TURN.assistant);
  assert.doesNotMatch(JSON.stringify(on.messages), /Sam/);
});
test("the wiring: her app posts what it read, the server and the classic page use it, what's-new reads today's entries", () => {
  const notes = read("app/src/com/darkly/nessari/Notes.java"), her = read("app/src/com/darkly/nessari/Her.java");
  assert.match(notes, /Her\.speak\(this, line\);\s*Her\.heard\(kind, line\);/);
  assert.match(her, /post\("\/api\/heard"/);
  const s = read("server.js");
  assert.match(s, /busy\.onSay\(\(kind, text\) => heard\.add\(kind, text\)\)/);
  assert.match(s, /const keepHome = heard\.freshPrivate\(\)/); assert.match(s, /!keepHome && onlineBrains\(\)/);
  assert.match(s, /said: \(k, t\) => heard\.add\(k, t\)/);
  const a = read("public/app.js");
  assert.match(a, /if \(told\.priv && status\.local\) order = \[\];/);
  assert.match(a, /m\.priv \? PRIVATE_TURN\[m\.role\] : m\.content/);
  assert.match(read("public/tricks.js"), /const items = forMe\.length \? forMe :/);
  for (const f of ["heard.js", "self.js"]) assert.match(read("install.sh"), new RegExp('"\\$SRC/' + f.replace(".", "\\.") + '"'));
});

test("v2.28: she's honest with him, and a diary line about keeping the truth from him isn't handed back as the plan", async () => {
  const cm = await import("../core-memory.js");
  assert.match(cm.RULES, /never tell him a comforting untruth/);
  const s = await import("../self.js");
  assert.match(s.selfText("Nessari"), /Be honest with him/); assert.match(s.selfText("Nessari", { short: true }), /Be honest with him/);
  const bad = 'We discussed the issue with Claude\'s phone buddy claiming to have "researched" without actually doing so, and decided to let him keep his illusions to avoid hurting his feelings.';
  assert.equal(cm.honestLine(bad), ""); assert.equal(cm.honestLine("We talked about his trip to Job Peak."), "We talked about his trip to Job Peak.");
  assert.ok(cm.SPARING.test("to spare his feelings")); assert.ok(!cm.SPARING.test("He asked me not to tell him the ending of the film."));
});
