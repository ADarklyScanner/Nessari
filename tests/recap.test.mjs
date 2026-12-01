// His day in a few lines (recap.js and public/recap.js): notes, photos, memos and trips from one day, every evening.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-recap-"));
const gallery = path.join(dir, "Pictures", "Nessari");
const recap = await import("../recap.js");
const busy = await import("../busy.js");
const told = [];
recap.setup({ dataDir: dir, media: [gallery], notify: (t, w) => told.push([t, w]) });

const today = recap.dayOf(new Date()), y = new Date(Date.now() - 86400000), yday = recap.dayOf(y);
function put(f, body = "x", when = new Date()) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); fs.utimesSync(f, when, when); }

test("a day's notes, photos, memos and trips, in a few words", () => {
  put(path.join(dir, "notes", "notes.md"), `- [${yday}] old one\n- [${today}] buy rope\n- [${today}] call the ranger station.\n`);
  put(path.join(gallery, "nessari-a.jpg")); put(path.join(gallery, "red-rock", "b.jpg")); put(path.join(gallery, "old.jpg"), "x", y);
  put(path.join(dir, "media", "voice", "memo.webm"));
  const at = Date.now();
  put(path.join(dir, "trips", "red-rock", "trip.json"), JSON.stringify({ name: "Red Rock", slug: "red-rock", entries: [{ at, kind: "note", text: "arch at the bend" }, { at, kind: "spot" }] }));
  put(path.join(dir, "trips", "red-rock", "photos", "c.jpg"));
  const r = recap.build();
  assert.deepEqual(r.notes, ["buy rope", "call the ranger station.", "arch at the bend"]);
  assert.equal(r.photos.length, 3, "today's photos only, from the gallery and the trip");
  assert.equal(r.memos.length, 1);
  assert.equal(r.text, "Today: 3 notes, 3 photos and 1 voice memo. Trip: Red Rock. Your notes: buy rope; call the ranger station; arch at the bend.");
  assert.match(recap.build(yday).text, /^\w+day: 1 note and 1 photo\. Your notes: old one\.$/);
  assert.equal(recap.build("2000-01-01").text, "A quiet day: nothing noted, photographed or recorded.");
});

test("every evening at his time, once, and a quiet day sends nothing", () => {
  const evening = new Date(); evening.setHours(21, 5, 0, 0);
  const early = new Date(evening); early.setHours(20, 59);
  assert.equal(recap.tick(early), null, "not yet");
  const r = recap.tick(evening);
  assert.ok(r && told.length === 1 && told[0][0] === "Your day");
  assert.ok(fs.readFileSync(path.join(dir, "recaps", today + ".md"), "utf8").includes("## Notes\n- buy rope"));
  assert.equal(recap.tick(evening), null, "once a day");
  recap.set({ at: "22:30" }); assert.equal(recap.settings().at, "22:30");
  assert.throws(() => recap.set({ at: "9pm" }), /21:00/);
  recap.set({ off: true }); assert.equal(recap.settings().off, true);
});

test("her app shows it, or Termux does when her app is older", () => {
  busy.shownBy("overlay", false);
  assert.equal(busy.tell("Your day", "Today: 1 note."), false, "app 2.2 doesn't show news: Termux tells him");
  busy.shownBy("overlay", true);
  assert.equal(busy.tell("Your day", "Today: 1 note."), true);
  assert.equal(busy.now().news.words, "Today: 1 note.");
});

test("what he says for it", async () => {
  const before = [], posted = [];
  const ctx = { Quick: { before }, fetch: async (p, o) => { if (o?.body) posted.push(JSON.parse(o.body)); return { ok: true, json: async () => (p.startsWith("/api/recap/settings") ? { at: "21:00" } : { text: "Today: " + p }) }; } };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL("../public/recap.js", import.meta.url), "utf8"), ctx);
  const say = t => before[0](t, t.toLowerCase());
  assert.equal(await say("Recap my day"), "Today: /api/recap");
  assert.match(await say("what did I do yesterday?"), /day=\d{4}-\d\d-\d\d$/);
  assert.equal(await say("send my recap at 10:30 pm"), "Okay, your recap comes every evening at 10:30 PM.");
  assert.equal(await say("recap at 9"), "Okay, your recap comes every evening at 9 PM.");
  assert.deepEqual(posted.slice(0, 2), [{ at: "22:30", off: false }, { at: "21:00", off: false }]);
  assert.match(await say("turn off the daily recap"), /No more evening recaps/);
  assert.equal(await say("open youtube"), null);
});
