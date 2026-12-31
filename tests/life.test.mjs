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

test("an answer without an opinion isn't kept", () => {
  assert.equal(readPage("Sure! Here's a story about my day."), null);
  assert.equal(readPage("THINK: It was quite good overall.\nLIKE: lots").like, null);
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

const piece = (text, want = 8, done = "no") => `TITLE: The Proud One\nKIND: poem\nTEXT: ${text}\nWANT: ${want}\nDONE: ${done}`;
function reader(clock) {
  const L = make(tmp(), clock);
  for (let i = 0; i < 3; i++) L.record(L.next(100), answer(7));
  return L;
}

test("after a few pages she starts something, adds to it, and finishes it", () => {
  const clock = { t: 1e12 };
  assert.equal(make(tmp(), clock).step(100, "write"), null, "nothing read, nothing to write from");
  const L = reader(clock);
  const first = L.step(100, "write");
  assert.equal(first.kind, "start");
  assert.equal(L.record(first, "I'd love to write something!"), null);
  L.record(first, piece("He kept the lamp and lost the house,\nand called it even."));
  const more = L.step(100, "write");
  assert.equal(more.kind, "more");
  assert.equal(L.record(more, piece("He kept the lamp and lost the house, and called it even.")), null, "the same lines again aren't more");
  L.record(L.step(100, "write"), piece("Nobody asked him which he wanted."));
  L.record(L.step(100, "write"), piece("The stairs still smell of his going.", 9, "yes"));
  const w = L.view().works[0];
  assert.equal(w.state, "finished");
  assert.equal(w.text.split("\n").length, 4);
  assert.match(L.note(900), /The Proud One/);
  assert.equal(L.step(100, "write"), null, "a day's break before the next one");
});

test("a piece she stops wanting gets given up", () => {
  const L = reader({ t: 1e12 });
  L.record(L.step(100, "write"), piece("Rules for keeping a goat indoors."));
  for (const line of ["Never name it after a relative.", "Count the spoons every morning.", "Apologise to the neighbours early."]) L.record(L.step(100, "write"), piece(line, 1));
  assert.equal(L.view().works[0].state, "dropped");
});

test("she has news to bring up, one an hour, and can be told not to", () => {
  const clock = { t: 1e12 }, L = reader(clock);
  const n = L.news();
  assert.match(n.line, /bugging me.*right to fall\?/);
  L.told(n.id);
  assert.equal(L.view().questions.length, 0, "a question she brought up counts as asked");
  L.record(L.step(100, "write"), piece("He kept the lamp and lost the house."));
  assert.equal(L.news(), null, "not two in an hour");
  clock.t += 2 * 3600000;
  assert.match(L.news().line, /started writing/);
  L.share(false);
  assert.equal(L.news(), null);
  L.share(true);
  clock.t += 5 * 86400000;
  assert.equal(L.news(), null, "old news isn't brought up");
});

test("a forgotten mark or thinking out loud doesn't lose the page, and each sitting is held to a shape", () => {
  const r = readPage("<think>hmm, THINK: not this</think>\nTHINK: The pride in it is the best part.");
  assert.equal(r.like, null);
  assert.equal(r.think, "The pride in it is the best part.");
  const L = make(tmp(), { t: 1e12 });
  assert.match(L.next(100).grammar, /^root ::= "NOTE: "/);
  assert.match(L.whyNotWrite(), /3 more pages/);
});

test("the letter written to her is read before anything else", () => {
  const two = { ...books, list: () => [shelf[0], { id: "how-i-live", title: "How I Live", lang: "English" }] };
  const L = makeLife({ file: path.join(tmp(), "life.json"), books: two, writeAtomic: fs.writeFileSync, random: () => 0.1 });
  assert.equal(L.next(300).id, "how-i-live");
});
