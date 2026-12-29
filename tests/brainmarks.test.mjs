// The marks beside each offline brain: a brain that took the app down is marked crashed, and she goes back.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("a brain still loading when everything went down is marked crashed, and the one before is picked again", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "marks-")), data = path.join(home, "data");
  fs.mkdirSync(path.join(home, "models"), { recursive: true }); fs.mkdirSync(data);
  process.env.HOME = home; process.env.NESSARI_SOLO = "1";
  for (const n of ["small-3B.gguf", "big-9B.gguf"]) { fs.writeFileSync(path.join(home, "models", n), ""); fs.truncateSync(path.join(home, "models", n), 60 * 1024 * 1024); }
  fs.writeFileSync(path.join(data, ".brain-tries.json"), JSON.stringify({ trying: { name: "big-9B.gguf" } }));
  fs.writeFileSync(path.join(data, ".brain-choice-prev"), path.join(home, "models", "small-3B.gguf"));
  const config = { localModel: path.join(home, "models", "big-9B.gguf") };
  const host = await import("../brainhost.js");
  host.init({ dataDir: data, config: () => config, choose: f => { config.localModel = f; }, fresh() {}, log() {}, say() {} });
  const b = host.brains();
  assert.equal(b.list.find(m => m.name === "big-9B.gguf").tried, "crashed");
  assert.equal(b.picked, "small-3B.gguf");
  assert.match(b.note, /back on/);
  const small = () => host.brains().list.find(m => m.name === "small-3B.gguf").grade;
  assert.equal(small(), null, "no grade until something happened with it");
  host.noteAnswer("small-3B.gguf", { secs: 10, text: "[mood:happy] Long day, huh.", wantsMood: true });
  const good = small();
  assert.equal(good.score, 100); assert.deepEqual(good.wrong, []);
  for (const text of ["How can I help you today?\nYou: nothing", "As an AI, is there anything else?\nUser: no"]) host.noteAnswer("small-3B.gguf", { secs: 100, text, wantsMood: true });
  const worse = small();
  assert.ok(worse.score < 70, "slow, out of character: " + worse.score);
  assert.ok(worse.wrong.some(w => /your side/.test(w)));
  host.rate(path.join(home, "models", "small-3B.gguf"), false);
  assert.ok(small().score < worse.score, "his thumbs down counts");
});
