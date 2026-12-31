// v2.0, the new Nessari (core-memory.js, /api/core/*, public/core/), tested the way her phone runs her: the
// offline brain only, no keys, no internet. A pretend offline brain stands in for the real one. It answers at her
// phone's measured speed (reads 43 tokens a second, writes 10), and like the real one it remembers the start of
// the last thing it read, so only what's new costs reading time. Its clock runs 25 times faster than the phone's
// so the tests stay quick; the times printed are converted back to phone seconds.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { makeMemory, nextMood, readSummary, gapWords, TALK_GAP_MS } from "../core-memory.js";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const listen = handler => new Promise(r => { const s = http.createServer(handler); s.listen(0, "127.0.0.1", () => r(s)); });
const readAll = req => new Promise(r => { const b = []; req.on("data", c => b.push(c)); req.on("end", () => r(Buffer.concat(b).toString())); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const writeAtomic = (f, s) => { fs.writeFileSync(f + ".tmp", s); fs.renameSync(f + ".tmp", f); };

/* ================= her memory, on its own ================= */

function freshMemory() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-core-mem-"));
  let t = Date.parse("2026-11-22T12:00:00Z");
  const clock = { now: () => t, pass: ms => { t += ms; } };
  return { dir, clock, mem: makeMemory({ dir, writeAtomic, now: clock.now }) };
}
function chatTurn(mem, he, she, opt = {}) {
  const turn = opt.side ? null : mem.beginTurn();
  if (turn) mem.feel(he, turn);
  const built = mem.build({ room: 3200, text: he, sideChat: !!opt.side });
  mem.addTurn("user", he, { sideChat: !!opt.side }); mem.addTurn("assistant", she, { sideChat: !!opt.side });
  return { built, turn };
}

test("mood: worked out from what he says, not written by the brain", () => {
  assert.equal(nextMood("calm", "you're amazing, thank you").mood, "happy");
  assert.match(nextMood("calm", "shut up, you're useless").mood, /irritated|angry/);
  assert.equal(nextMood("calm", "hey", { newTalk: true, gapMs: 4 * 86400000 }).mood, "anxious", "four days away and she missed him");
  assert.equal(nextMood("calm", "hey", { newTalk: true, gapMs: 5 * 3600000 }).mood, "happy", "back after a few hours");
  assert.equal(nextMood("irritated", "so what's for dinner", { sinceMoodMs: 3 * 3600000 }).mood, "calm", "moods fade");
});

test("a talk ends after half an hour of quiet, and the next one starts knowing how long it's been", () => {
  const { mem, clock } = freshMemory();
  chatTurn(mem, "I started a new job at the garage today", "Look at you, employed.");
  clock.pass(5 * 60000);
  assert.equal(chatTurn(mem, "it was long", "Long is better than boring.").turn.ended, null, "five minutes is the same talk");
  clock.pass(TALK_GAP_MS + 60000);
  const { turn, built } = chatTurn(mem, "hey", "Hey yourself.");
  assert.ok(turn.ended, "half an hour later, the old talk is over");
  assert.equal(turn.ended.turns.filter(t => t.role === "user").length, 2);
  assert.match(built.messages.at(-1).content, /\(it's been 31 minutes since you last talked\)/, "how long it's been rides on his first line, so her standing notes don't change");
  assert.doesNotMatch(built.messages[0].content, /since you last talked/);
  assert.match(built.messages[0].content, /Last time: he said "I started a new job at the garage today", then "it was long"/, "not summed up yet: his own last words stand in");
  assert.equal(gapWords(3 * 86400000), "3 days");
});

test("the brain's diary entry becomes the summary and the facts about him", () => {
  const { mem, clock } = freshMemory();
  chatTurn(mem, "my sister Dana is visiting next week", "Then I'll be on my best behavior. Probably.");
  mem.endTalk();
  const got = readSummary("SUMMARY: He told me Dana is coming. I promised to behave.\nFACTS:\n- His sister is Dana\n- Dana visits next week");
  const t = mem.recordTalk(got);
  assert.equal(t.summary, "He told me Dana is coming. I promised to behave.");
  assert.deepEqual(mem.facts.map(f => f.text), ["His sister is Dana", "Dana visits next week"]);
  clock.pass(2 * 86400000);
  const { built } = chatTurn(mem, "guess who's here", "Dana, obviously.");
  assert.match(built.messages[0].content, /Last time: He told me Dana is coming/);
  assert.match(built.messages[0].content, /## What you know about him\n- (His sister is Dana|Dana visits next week)/);
  assert.equal(mem.closing, null);
});

test("facts get edited, not piled up", () => {
  const { mem } = freshMemory();
  mem.learn("He drives a red truck");
  mem.learn("He drives a blue truck now");
  assert.equal(mem.facts.length, 1);
  assert.equal(mem.facts[0].text, "He drives a blue truck now");
  mem.learn("His dog is called Biscuit");
  assert.equal(mem.facts.length, 2);
  assert.ok(mem.forget(mem.facts[0].id)); assert.equal(mem.facts.length, 1);
});

test("a side chat isn't remembered unless he says to keep it", () => {
  const { mem } = freshMemory();
  chatTurn(mem, "main thing", "Main answer.");
  chatTurn(mem, "random side question", "Side answer.", { side: true });
  assert.equal(mem.chat.length, 2, "the side chat stays out of the main talk");
  assert.equal(mem.side.length, 2);
  assert.ok(!chatTurn(mem, "back to it", "Okay.").built.messages.some(m => /random side question/.test(m.content)));
  mem.clearSide(); assert.equal(mem.side.length, 0);
  chatTurn(mem, "keep this one", "Kept.", { side: true });
  mem.copySide();
  assert.ok(mem.chat.some(t => t.content === "keep this one"), "copied over when he asks");
});

test("what the brain reads first stays word for word the same all talk long, and fits her phone's room", () => {
  const { mem, clock } = freshMemory();
  const known = ["He works nights at a garage", "His sister Dana lives in Ohio", "He drives a blue Ford truck", "His dog Biscuit is afraid of thunder",
    "He hates cilantro", "He is saving up for a motorcycle", "His favorite band plays metal", "He grew up near a lake", "He fixes old radios for fun",
    "His best friend Marcus moved away last spring", "He wants to learn to weld", "His mom calls every Sunday"];
  for (const k of known) mem.learn(k);
  assert.equal(mem.facts.length, known.length);
  const seen = new Set();
  for (const w of ["hi", "work was rough tonight", "my truck made a weird noise", "the dog hid under the bed again", "ok"]) {
    const { built } = chatTurn(mem, w, "Sure."); clock.pass(60000);
    seen.add(built.messages[0].content);
    assert.ok(built.messages[0].content.length <= 3200, "fits the room");
  }
  assert.equal(seen.size, 1, "the same system part every turn, so the brain reads it once");
  const inSys = new Set(known.filter(k => [...seen][0].includes(k)));
  const outside = known.find(k => !inSys.has(k));
  assert.ok(outside, "with the phone's room, not every fact fits in the standing notes");
  const last = chatTurn(mem, "tell me again: " + outside.replace(/^He |^His /, ""), "Of course.").built.messages.at(-1).content;
  assert.match(last, new RegExp("\\(you remember: [^)]*" + outside), "what fits now rides on his message instead");
});

/* ================= her server, the way the phone runs it ================= */

const SCALE = 25, READ = 43, WRITE = 10;                     // phone speed, tokens a second; and how much faster the pretend clock runs
const tokens = s => Math.ceil(s.length / 3.2);
const brain = { asked: [], last: "", lastTiming: null };
const brainServer = await listen(async (req, res) => {
  const body = await readAll(req);
  if (req.url === "/health") return res.end('{"status":"ok"}');
  if (req.url.startsWith("/props")) { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ default_generation_settings: { n_ctx: 4096 }, n_ctx: 4096 })); }
  if (!req.url.startsWith("/v1/chat/completions")) return res.end("{}");
  const j = JSON.parse(body); brain.asked.push(j);
  const prompt = j.messages.map(m => m.role + ":" + m.content).join("\n");
  let same = 0; while (same < prompt.length && same < brain.last.length && prompt[same] === brain.last[same]) same++;
  brain.last = prompt;
  const fresh = tokens(prompt.slice(same)), readS = fresh / READ;
  if (/trip the wire/.test(j.messages.at(-1).content)) {    // (the brain fails, then its connection drops halfway through saying why)
    res.writeHead(500, { "content-type": "application/json", "content-length": "400" }); res.write('{"error":{"message":"out of'); return setTimeout(() => res.socket.destroy(), 20);
  }
  const diary = /Write two parts, exactly like this/.test(prompt);
  const ramble = /ramble on/.test(j.messages.at(-1).content);   // (a long answer that runs out of room mid-sentence, like a real one did)
  const answer = diary ? "SUMMARY: He told me about his garage job and his truck. It went well.\nFACTS:\n- He works at a garage\n- He drives a blue truck"
    : ramble ? "I think there may be a bit of confusion here! It might refer to a code for a place within a digital system. If I had to take a wild guess, I'd say that it is probably"
    : "Well look who it is. Missed me, did you?";
  const words = answer.split(/(?<= )/), writeS = tokens(answer) / WRITE;
  brain.lastTiming = { fresh, readS, writeS, total: tokens(prompt) };
  await sleep(readS * 1000 / SCALE);
  const timings = { prompt_n: fresh, prompt_per_second: READ, predicted_n: tokens(answer), predicted_per_second: WRITE };
  if (!j.stream) { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: answer } }], timings })); }
  res.setHeader("content-type", "text/event-stream");
  for (const w of words) { res.write("data: " + JSON.stringify({ choices: [{ delta: { content: w } }] }) + "\n\n"); await sleep(writeS * 1000 / SCALE / words.length); }
  res.write("data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: ramble ? "length" : "stop" }], timings }) + "\n\n");
  res.end("data: [DONE]\n\n");
});
// pretend Gemini and Claude: here only to prove nothing calls them while she's on her offline brain
const outside = { calls: 0 };
const outsideServer = await listen(async (req, res) => { outside.calls++; await readAll(req); res.statusCode = 500; res.end("{}"); });

const MODEL = "Llama-3.2-3B-Instruct-abliterated.Q4_0.gguf";
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-core-")), DATA = path.join(HOME, "data");
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, "config.json"), JSON.stringify({ localUrl: `http://127.0.0.1:${brainServer.address().port}`, whisperUrl: "http://127.0.0.1:9" }));
fs.writeFileSync(path.join(DATA, ".brain-model"), MODEL + "\n");
fs.writeFileSync(path.join(DATA, ".brain-speed.json"), JSON.stringify({ read: READ, write: WRITE, basis: READ, model: MODEL }));
fs.writeFileSync(path.join(DATA, "settings.json"), JSON.stringify({ brain: "local", _at: 1 }));
fs.copyFileSync(path.join(ROOT, "data", "persona.md"), path.join(DATA, "persona.md"));          // her real personality

let server, BASE, output = "";
const PORT = 30000 + Math.floor(Math.random() * 20000); BASE = `http://127.0.0.1:${PORT}`;
{
  const out = `http://127.0.0.1:${outsideServer.address().port}`;
  const env = { ...process.env, HOME, ROBOT_DATA: DATA, PORT: String(PORT), ROBOT_CLAUDE_URL: out + "/v1/messages", ROBOT_GEMINI_URL: out + "/gemini" };
  delete env.ANTHROPIC_API_KEY; delete env.GEMINI_API_KEY;
  server = spawn(process.execPath, [path.join(ROOT, "server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.on("data", d => { output += d; }); server.stderr.on("data", d => { output += d; });
  for (let i = 0; i < 100; i++) { try { await fetch(BASE + "/api/status"); break; } catch { await sleep(100); } }
}
test.after(async () => { await new Promise(r => { server.once("exit", r); server.kill(); }); brainServer.close(); outsideServer.close(); fs.rmSync(HOME, { recursive: true, force: true }); });
const post = (p, body) => fetch(BASE + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });
async function say(text, side = false) {
  const t0 = Date.now(), r = await post("/api/core/say", { text, side });
  assert.equal(r.status, 200, output);
  const events = []; let first = 0, buf = "";
  const dec = new TextDecoder();
  for await (const c of r.body) { buf += dec.decode(c, { stream: true }); let i;
    while ((i = buf.indexOf("\n\n")) >= 0) { const e = JSON.parse(buf.slice(0, i).replace(/^data:\s?/, "")); buf = buf.slice(i + 2); if (e.w && !first) first = Date.now(); events.push(e); } }
  return { events, done: events.at(-1), firstPhoneS: (first - t0) * SCALE / 1000, timing: brain.lastTiming };
}
const logLines = () => fs.readFileSync(path.join(DATA, "logs", "robot-log.jsonl"), "utf8").trim().split("\n").map(l => JSON.parse(l));

test("on the offline brain, nothing checks the internet or calls an online brain", async () => {
  const st = await (await fetch(BASE + "/api/status")).json();
  assert.equal(st.online, false);
  assert.equal(st.onlineChecked, false, "no online brain picked, so no check");
  assert.equal(st.ui, "classic", "the classic Nessari is still what opens until he switches");
  await say("Hello");
  assert.equal(outside.calls, 0);
});

test("hello: she answers word by word, both lines are remembered, and the time to her first word is logged", async t => {
  for (const f of ["He works nights at a garage", "His sister Dana lives in Ohio", "His dog Biscuit is afraid of thunder", "He is saving up for a motorcycle"]) await post("/api/core/learn", { text: f });
  await post("/api/core/ui", { ui: "core" });                  // he switched to the new Nessari
  await post("/api/core/end");                                 // and the last talk is over: she writes it up, then reads her notes ahead
  for (let i = 0; i < 40 && !logLines().some(l => /read her notes ahead for the next talk/.test(l.detail || "")); i++) await sleep(200);
  assert.ok(logLines().some(l => /read her notes ahead for the next talk/.test(l.detail || "")), "between talks she reads ahead: " + output.slice(-400));
  const a = await say("Hello, I just got home from the garage");
  assert.equal(a.events[0].mood !== undefined, true, "her mood comes first, so the face changes right away");
  assert.ok(a.events.filter(e => e.w).length > 3, "answered as it's written, not all at once");
  assert.equal(a.done.done, true); assert.equal(a.done.brain, "offline"); assert.match(a.done.text, /Missed me/);
  const b = await say("yeah I drive my blue truck there");
  const st = await (await fetch(BASE + "/api/core/state")).json();
  assert.ok(st.chat.some(t => t.content === "yeah I drive my blue truck there"));
  const speed = logLines().filter(l => l.kind === "speed" && l.where === "core");
  assert.ok(speed.length >= 2 && speed.at(-1).firstMs > 0);
  t.diagnostic(`first hello of a talk, notes read ahead: reads ${a.timing.fresh} new tokens (of ${a.timing.total}); first word after about ${a.firstPhoneS.toFixed(1)} s at phone speed`);
  t.diagnostic(`(if the brain had just restarted with nothing kept, it would read all ${a.timing.total}: about ${(a.timing.total / READ + 1).toFixed(0)} s)`);
  assert.ok(a.timing.fresh < a.timing.total / 3, "the first hello of a talk only reads his words and the last few lines");
  assert.ok(a.firstPhoneS < 8, "first hello starts in seconds on the phone");
  t.diagnostic(`next line in the same talk: reads ${b.timing.fresh} new tokens (of ${b.timing.total}); first word after about ${b.firstPhoneS.toFixed(1)} s at phone speed`);
  assert.ok(b.timing.fresh < b.timing.total / 3, "within a talk, the brain only reads what's new");
  assert.ok(b.firstPhoneS < 8, "a reply within the same talk starts in seconds on the phone");
  await post("/api/core/ui", { ui: "classic" });
});

test("an answer that runs out of room ends on her last whole sentence, on screen and in what she remembers", async () => {
  const a = await say("ramble on about 994f5");
  assert.ok(a.events.some(e => e.w && /probably/.test(e.w)), "the words still arrive as they're written");
  assert.equal(a.done.text, "I think there may be a bit of confusion here! It might refer to a code for a place within a digital system.");
  const st = await (await fetch(BASE + "/api/core/state")).json();
  assert.equal(st.chat.at(-1).content, a.done.text, "what she remembers saying is what's left on screen");
});

test("a side chat isn't remembered, and the main talk's notes stay where the brain left them", async () => {
  const before = (await (await fetch(BASE + "/api/core/state")).json()).chat.length;
  await say("quick side question about nothing", true);
  const st = await (await fetch(BASE + "/api/core/state")).json();
  assert.equal(st.chat.length, before);
  assert.equal(st.side.length, 2);
  assert.equal((await (await post("/api/core/side", { copy: true })).json()).copied, 2);
});

test("v2.02: what she does at once on the page (a timer, a note) is kept in the talk, with no brain, and her desk files are there", async () => {
  const asked = brain.asked.length, before = (await (await fetch(BASE + "/api/core/state")).json()).chat.length;
  assert.equal((await post("/api/core/turn", { him: "set a timer for 10 minutes", her: "Timer set for 10 minutes." })).status, 200);
  const st = await (await fetch(BASE + "/api/core/state")).json();
  assert.equal(st.chat.length, before + 2);
  assert.deepEqual(st.chat.slice(-2).map(t => t.content), ["set a timer for 10 minutes", "Timer set for 10 minutes."]);
  assert.equal(brain.asked.length, asked, "no brain was asked");
  assert.equal((await post("/api/core/turn", { him: "", her: "x" })).status, 400);
  // the same reminders file and notes the classic page uses
  const put = await fetch(BASE + "/api/files", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: "reminders.json", content: "[]" }) });
  assert.equal(put.status, 200);
  assert.equal((await (await fetch(BASE + "/api/files?path=reminders.json")).json()).content, "[]");
  for (const f of ["/core/desk.js", "/quick.js", "/abilities.js"]) assert.equal((await fetch(BASE + f)).status, 200, f + " is served");
});

test("when a talk ends, her offline brain writes it up once it's free, and learns facts about him", async () => {
  const before = (await (await fetch(BASE + "/api/core/state")).json()).lastTalk?.end;
  assert.equal((await (await post("/api/core/end")).json()).ended, true);
  let st;
  for (let i = 0; i < 60; i++) { await sleep(200); st = await (await fetch(BASE + "/api/core/state")).json(); if (st.lastTalk && st.lastTalk.end !== before) break; }
  assert.ok(st.lastTalk, "the talk was summed up: " + output.slice(-500));
  assert.match(st.lastTalk.summary, /garage job/);
  assert.ok(st.facts.some(f => /works at a garage/.test(f.text)));
  assert.equal(st.waitingSummary, false);
  const learned = await (await post("/api/core/learn", { text: "His favorite food is tacos" })).json();
  assert.ok(learned.id);
  assert.equal((await (await post("/api/core/forget", { id: learned.id })).json()).ok, true);
});

test("the next talk picks up from last time", async () => {
  await say("hey again");
  const sys = brain.asked.filter(a => a.stream).at(-1).messages[0].content;
  assert.match(sys, /Last time: He told me about his garage job/);
  assert.match(sys, /## What you know about him/);
  assert.match(sys, /offline brain/);
});

test("which page opens: the switch in Settings, and the classic one is always there", async () => {
  const classic = await (await fetch(BASE + "/")).text();
  assert.match(classic, /id="btnTryCore"/, "classic has the button to try the new one");
  assert.equal((await (await post("/api/core/ui", { ui: "core" })).json()).ui, "core");
  const core = await (await fetch(BASE + "/")).text();
  assert.match(core, /\/core\/core\.js/);
  assert.match(await (await fetch(BASE + "/classic")).text(), /id="btnTryCore"/, "/classic still opens the classic one");
  assert.equal((await fetch(BASE + "/core/core.css")).status, 200);
  await post("/api/core/ui", { ui: "classic" });
  assert.match(await (await fetch(BASE + "/")).text(), /id="btnTryCore"/);
});

test("quiet by default: Darkly link, camera and vision start off, and the Darkly link only runs when switched on", () => {
  const app = fs.readFileSync(path.join(ROOT, "public/app.js"), "utf8");
  assert.match(app, /if \(!settings\.quiet1\) \{ settings\.track = false; settings\.vision = false; settings\.darkly = false;/);
  const dk = fs.readFileSync(path.join(ROOT, "darkly.js"), "utf8");
  assert.match(dk, /const linkOn = \(\) => !deps\.on \|\| deps\.on\(\);/);
  assert.match(fs.readFileSync(path.join(ROOT, "server.js"), "utf8"), /on: \(\) => savedSettings\(\)\.darkly === true/);
  assert.match(fs.readFileSync(path.join(ROOT, "install.sh"), "utf8"), /"\$SRC\/core-memory\.js"/, "the installer copies the new memory file");
  assert.match(fs.readFileSync(path.join(ROOT, "install.sh"), "utf8"), /robot-measure\.sh" "\$BIN\/robot-measure"/);
});

test("a brain that breaks off mid-answer doesn't take her server down with it: he gets a plain reason, and she answers the next thing", async () => {
  const r = await post("/api/core/say", { text: "trip the wire" });
  assert.equal(r.status, 200);
  const events = []; let buf = "";
  try { for await (const c of r.body) { buf += new TextDecoder().decode(c); let i; while ((i = buf.indexOf("\n\n")) >= 0) { events.push(JSON.parse(buf.slice(0, i).replace(/^data:\s?/, ""))); buf = buf.slice(i + 2); } } }
  catch (e) { assert.fail("the answer's connection broke (" + e.message + "): that's the 'network error' he saw\n" + output.slice(-1500)); }
  assert.ok(events.at(-1)?.done, "the answer ends properly: " + JSON.stringify(events));
  assert.ok(events.at(-1).error, "with the reason");
  await sleep(200);
  const st = await fetch(BASE + "/api/status").then(x => x.ok).catch(() => false);
  assert.ok(st, "her server is still running\n" + output.slice(-1500));
  const next = await say("Hello");
  assert.match(next.done.text, /Missed me/);
});
