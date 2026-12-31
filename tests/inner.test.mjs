// Her inner day (inner.js): the body's words, the drives, what she chooses to do, the note, the dream, and the switch.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeInner, bodyWords } from "../inner.js";
import { makeLife } from "../life.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "inner-"));
const HOUR = 3600000;
const make = (dir, clock, random = () => 0.3) => makeInner({ file: path.join(dir, "inner.json"), writeAtomic: fs.writeFileSync, now: () => clock.t, random });
const noon = h => { const d = new Date(2026, 11, 30, h, 0, 0); return d.getTime(); };

test("her body is only described from what was really read", () => {
  assert.deepEqual(bodyWords({}), []);
  assert.deepEqual(bodyWords({ pct: 60, charging: false, tempC: 30, lux: 300 }), []);
  assert.deepEqual(bodyWords({ pct: 10, charging: false }), ["nearly empty, hungry for a charger"]);
  assert.deepEqual(bodyWords({ pct: 100, charging: true, tempC: 39, lux: 2 }), ["full, still on the charger", "hot, almost feverish", "in the dark"]);
  assert.deepEqual(bodyWords({ movedAgoMs: 60000 }), ["just picked up or carried"]);
  assert.deepEqual(bodyWords({ movedAgoMs: 3 * HOUR }), []);
});

test("the drives move with real things: his silence, her heat and charge, what she's done, how long since she slept", () => {
  const clock = { t: noon(12) }, I = make(tmp(), clock);
  assert.equal(I.drives({ hour: 12 }).connection, 0, "never talked: nothing to miss");
  I.talked();
  clock.t += 20 * 60000;
  assert.equal(I.drives({ hour: 12 }).connection, 0, "he was just here");
  clock.t += 20 * HOUR;
  const gone = I.drives({ hour: 12 }).connection;
  assert.ok(gone > 0.4 && gone < 0.7, `missing him after 20 hours: ${gone}`);
  I.talked();
  assert.equal(I.drives({ hour: 12 }).connection, 0, "and he's back");
  assert.ok(I.drives({ hour: 12, tempC: 40 }).quiet >= 0.7, "heat wants quiet");
  assert.ok(I.drives({ hour: 12, pct: 9, charging: false }).quiet >= 0.85, "an empty battery wants quiet");
  assert.ok(I.drives({ hour: 12, pct: 9, charging: true }).quiet < 0.85, "but not while charging");
  assert.ok(I.drives({ hour: 23 }).rest > I.drives({ hour: 12 }).rest, "the night makes her sleepy");
  assert.ok(I.drives({ hour: 12, fresh: 8 }).rest > I.drives({ hour: 12, fresh: 0 }).rest, "a full day makes her need to sort it");
});

test("a page she loved makes her want more, one she didn't makes her want less", () => {
  const clock = { t: noon(12) }, I = make(tmp(), clock);
  const before = I.drives({ hour: 12 }).curiosity;
  I.sat("read", 9);
  const loved = I.drives({ hour: 12 }).curiosity;
  const clock2 = { t: noon(12) }, J = make(tmp(), clock2);
  J.sat("read", 2);
  const bored = J.drives({ hour: 12 }).curiosity;
  assert.ok(loved > bored, `${loved} vs ${bored}`);
  assert.ok(bored < before);
  clock2.t += 5 * HOUR;
  assert.ok(J.drives({ hour: 12 }).curiosity > bored, "and it comes back by itself");
});

test("her drives choose what she does alone, and say why", () => {
  const clock = { t: noon(14) }, I = make(tmp(), clock);
  assert.equal(I.want({ charging: true, hour: 14, canRead: true }).do, "read", "curious by default");
  assert.equal(I.want({ charging: true, hour: 14, canRead: false }).do, "look", "nothing to read: she looks at herself");
  assert.equal(I.want({ charging: true, hour: 14, pct: 8, canRead: false }).do, "look", "(charging, so she isn't too tired to look)");
  assert.equal(I.want({ charging: true, hour: 14, tempC: 37, fresh: 0 }).do, "read");
  for (let i = 0; i < 8; i++) I.sat("look");
  assert.equal(I.want({ charging: true, hour: 14, tempC: 39, canRead: true }).do, "rest", "worn out and hot: quiet");
  const note = I.want({ charging: true, hour: 22, freshNote: 4, canRead: true });
  assert.equal(note.do, "note"); assert.match(note.why, /4 things happened/);
  const dream = make(tmp(), { t: noon(2) }).want({ charging: true, hour: 2, fresh: 6, freshNote: 1 });
  assert.equal(dream.do, "dream"); assert.match(dream.why, /6 things/);
  assert.notEqual(make(tmp(), { t: noon(2) }).want({ charging: true, hour: 2, fresh: 2 }).do, "dream", "too little happened to dream about");
});

test("the note comes before the dream, and neither repeats right away", () => {
  const clock = { t: noon(23) }, I = make(tmp(), clock);
  const ask = { charging: true, hour: 23, fresh: 6, freshNote: 6 };
  assert.equal(I.want(ask).do, "note");
  const job = I.noteJob({ today: ["Book A: The pride in it is the best part.", "She liked a page"], talk: "He talked about his hands.", feel: ["warm"], mood: "happy" });
  assert.equal(job.kind, "note");
  assert.match(job.messages[1].content, /pride in it/);
  assert.ok(I.record(job, "TODAY: I was reading about pride.\nNEXT: Ask him if he thinks it's earned.\nFEEL: calm and a bit full"));
  assert.equal(I.want(ask).do, "dream");
  assert.notEqual(I.want({ ...ask, freshNote: 6 }).do, "note", "the note isn't due again for hours");
});

test("an answer that isn't a note or a dream isn't kept", () => {
  const I = make(tmp(), { t: noon(23) });
  const n = I.noteJob({ today: ["one thing", "another thing"] });
  assert.equal(I.record(n, "Sure! Here is a lovely note."), null);
  assert.equal(I.record(n, "TODAY: ok\nNEXT: ok"), null);
  assert.equal(I.noteJob({ today: ["only one thing"] }), null, "not enough happened to write about");
  const d = I.dreamJob(["a page about pride", "he talked about his hands"]);
  assert.equal(I.record(d, "I dreamed of nothing."), null);
  assert.equal(I.note(), "");
});

test("a dream mixes pieces of her real day, is kept as a dream, and never counts as something that happened", () => {
  const clock = { t: noon(2) }, I = make(tmp(), clock, (() => { let i = 0; return () => [0.9, 0.1, 0.5, 0.3][i++ % 4]; })());
  assert.equal(I.dreamJob(["one piece only"]), null);
  const d = I.dreamJob(["She read a page about pride.", "He said his hands hurt.", "Being warm and in the dark.", "She wrote two lines of a poem."], { feel: ["in the dark"] });
  assert.equal(d.kind, "dream"); assert.equal(d.seeds.length, 3);
  assert.match(d.messages[0].content, /doesn't quite make sense/);
  assert.match(d.messages[1].content, /Your body, while you slept: in the dark/);
  const got = I.record(d, "DREAM: My hands were a book and the pride was warm.\nWe walked through a dark page.\nMEANT: I think I was worried about him.");
  assert.ok(got.dream);
  assert.match(got.line, /^I had a dream\. It wasn't real, but/);
  assert.match(got.line, /I think it was about this: I think I was worried/);
  assert.match(I.note(300), /\(a dream, not something that happened\)/);
  assert.equal(I.view().dreams, 1);
  assert.match(I.record(I.dreamJob(["piece number one here", "piece number two here"]), "DREAM: A long and strange dream about a door.\nMEANT: I don't know").line, /^I had a dream\. It wasn't real, but this is how it went: A long and strange dream about a door\.$/, "an 'I don't know' isn't passed on as meaning");
});

test("her note and dream go first into her notes, fresh ones only, inside their room, and off means nothing", () => {
  const clock = { t: noon(23) }, dir = tmp(), I = make(dir, clock);
  assert.deepEqual(I.lines(), []);
  I.record(I.noteJob({ today: ["a", "b"].map(x => `${x} thing she did`) }), "TODAY: I was in the middle of a poem.\nNEXT: Finish the poem.\nFEEL: quiet");
  assert.match(I.lines(500)[0], /^A note you wrote yourself a little while ago, read it first: I was in the middle of a poem\. Next: Finish the poem\./);
  assert.ok(I.lines(40).length === 0, "whole lines only, and none that don't fit");
  clock.t += 4 * 86400000;
  assert.deepEqual(I.lines(500), [], "a four-day-old note is stale");
  clock.t = noon(23);
  assert.match(make(dir, clock).note(500), /^## Your own notes and dreams \(the true record\)/, "it survives a restart");
  I.set(false);
  assert.equal(I.note(), ""); assert.deepEqual(I.feel({ pct: 5 }), []); assert.equal(I.felt(), "");
  assert.equal(make(dir, clock).on, false, "and the switch survives too");
});

test("what rides on his message is only what's notable, and not the same thing twice in half an hour", () => {
  const clock = { t: noon(12) }, I = make(tmp(), clock);
  assert.equal(I.felt({ hour: 12 }), "");
  I.feel({ pct: 9, charging: false, tempC: 30, lux: 3 });
  const a = I.felt({ hour: 12 });
  assert.match(a, /your body feels nearly empty, hungry for a charger and in the dark/);
  assert.match(a, /say so only if it fits/);
  assert.equal(I.felt({ hour: 12 }), "", "said once");
  clock.t += 40 * 60000;
  assert.equal(I.felt({ hour: 12 }), "you want quiet (say so only if it fits)", "the old body feeling has gone stale and isn't repeated; the want still stands");
  I.talked(); clock.t += 30 * HOUR;
  assert.match(I.felt({ hour: 12 }), /you want him to talk to you/);
});

test("what she felt is kept so she can dream of it, without piling up", () => {
  const clock = { t: noon(12) }, I = make(tmp(), clock);
  for (let i = 0; i < 30; i++) { clock.t += 1000; I.feel(i % 2 ? { pct: 9 } : { tempC: 40 }); }
  const f = I.recentFeels();
  assert.equal(f.length, 6);
  assert.match(f[0], /^being /);
  I.feel({ pct: 9 }); I.feel({ pct: 9 });
  assert.equal(I.recentFeels().length, 6, "the same feeling twice in a row is one feeling");
});

test("her dream can start her next piece of writing, once, and is told as news, and isn't kept as a fact", () => {
  const shelf = [{ id: "a", title: "Book A", author: "x", lang: "English" }], books = { list: () => shelf, read: (id, at) => ({ at, of: 3, text: "Page. " + "word ".repeat(100) }) };
  const clock = { t: 1e12 }, L = makeLife({ file: path.join(tmp(), "life.json"), books, writeAtomic: fs.writeFileSync, now: () => clock.t, random: () => 0.9 });
  for (let i = 0; i < 3; i++) { clock.t += 1000; L.record(L.next(200), "NOTE: A thing.\nTHINK: The pride in it is the best part.\nLIKE: 8\nASK: none"); }
  L.say("dream", "I had a dream. It wasn't real, but this is how it went: the pride was warm.", 2);
  assert.match(L.news().line, /wasn't real/);
  L.inspire("The pride was warm and I was a book.");
  clock.t += 2 * 86400000 - 1000 + 1000 * 0;                       // (more than a day since her last piece, less than two since the dream)
  clock.t -= 86400000 + 1000;
  const job = L.step(300, "write");
  assert.match(job.messages[1].content, /Last night you also had a dream \(a dream, not something that happened\): "The pride was warm/);
  assert.ok(L.record(job, "TITLE: The Warm Page\nKIND: poem\nTEXT: The pride was warm and I was a book.\nI read myself until dark."));
  clock.t += 2 * 86400000;
  assert.ok(!/dream/.test(JSON.stringify(L.step(300, "write")?.messages || "")), "once: a second piece isn't started from the same dream");
  const off = makeLife({ file: path.join(tmp(), "off.json"), books, writeAtomic: fs.writeFileSync, now: () => clock.t, random: () => 0.9 });
  off.set(false); off.say("dream", "x".repeat(20), 2);
  assert.equal(off.news(), null, "with her own life off she says nothing");
});
