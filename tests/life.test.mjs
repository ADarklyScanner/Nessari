// Her own life (life.js): what she reads and makes of it is recorded, and only that goes in her prompt.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeLife, readPage } from "../life.js";
import { makeMemory } from "../core-memory.js";

const shelf = [{ id: "a", title: "Book A", author: "x", lang: "English" }, { id: "fr", title: "Livre", lang: "French" }];
const books = { list: () => shelf, read: (id, at) => ({ at, of: 3, text: `Page ${at} of ${id}. ` + "word ".repeat(100) }) };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "life-"));
const answer = (like, think = "The pride in it is the best part.") => `NOTE: A thing happens.\nTHINK: ${think}\nLIKE: ${like}\nASK: Do you think he was right to fall?`;
const make = (dir, clock) => makeLife({ file: path.join(dir, "life.json"), books, writeAtomic: fs.writeFileSync, now: () => clock.t, random: () => 0.9 });

test("an answer without an opinion and a mark isn't kept", () => {
  assert.equal(readPage("Sure! Here's a story about my day."), null);
  assert.equal(readPage("THINK: It was quite good overall.\nLIKE: lots"), null);
  assert.equal(readPage(answer(8)).like, 8);
});

test("she reads through a book, keeps her opinions, finishes it, and it survives a restart", () => {
  const dir = tmp(), clock = { t: 1e12 }, L = make(dir, clock);
  assert.match(L.note(), /haven't read anything/);
  let steps = 0;
  for (let p; (p = L.next(300)) && steps < 30; steps++) { assert.equal(p.id, "a", "English books only"); clock.t += 1000; assert.ok(L.record(p, answer(9, "Opinion number " + steps + " about it."))); }
  assert.ok(steps > 3 && steps < 30);
  const again = make(dir, clock).view();
  assert.equal(again.shelf[0].state, "finished");
  assert.ok(again.shelf[0].think.length > 1);
  assert.equal(again.questions.length, 1, "the same question is saved once");
  assert.equal(L.next(), null);
});

test("a book she doesn't like gets put down, an untouched one stalls, a bad answer leaves the page unread", () => {
  const clock = { t: 1e12 }, L = make(tmp(), clock);
  const p = L.next(200);
  assert.equal(L.record(p, "nonsense"), null);
  assert.equal(L.next(200).off, p.off);
  L.record(p, answer(2));
  clock.t += 5 * 86400000;
  assert.equal(L.view().shelf[0].stalled, true);
  for (let i = 0; i < 3; i++) L.record(L.next(200), answer(2));
  assert.equal(L.view().shelf[0].state, "dropped");
  assert.match(L.note(), /gave up on "Book A"/);
});

test("the note fits its room, keeps the rule, and a question counts as asked once she asks it", () => {
  const L = make(tmp(), { t: 1e12 });
  L.record(L.next(200), answer(7));
  assert.ok(L.note(300).length <= 300);
  assert.match(L.note(300), /if it isn't here, it didn't happen/);
  L.heard("Nice weather.");
  assert.equal(L.view().questions.length, 1);
  L.heard("Hey, do you think he was right to fall?");
  assert.equal(L.view().questions.length, 0);
  L.set(false);
  assert.equal(L.note(), "");
});

test("the new screen's standing notes carry the record, and only change between talks", () => {
  const mem = makeMemory({ dir: tmp(), writeAtomic: fs.writeFileSync });
  const a = mem.prepare({ room: 3000, life: "## Your own life (the true record)\nYou're reading A." });
  assert.match(a, /You're reading A/);
  assert.match(mem.prepare({ room: 3000, life: "## Your own life (the true record)\nYou're reading B." }), /reading B/);
  mem.addTurn("user", "hello");
  assert.match(mem.prepare({ room: 3000, life: "## Your own life (the true record)\nYou're reading C." }), /reading B/);
});
