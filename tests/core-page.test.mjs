// The new Nessari's page (public/core/core.js), run against a small pretend page and a pretend server:
// a long answer stays whole on the screen and scrolls, she reads all of it out loud,
// tapping her face stops her, and tapping her words shows the whole talk.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const sleep = ms => new Promise(r => setTimeout(r, ms));

function element(id) {
  const classes = new Set();
  const el = {
    id, textContent: "", hidden: false, value: "", checked: false, placeholder: "", style: {}, children: [], title: "",
    scrollTop: 0, clientHeight: 300, className: "",
    get scrollHeight() { return Math.max(300, el.textContent.length) + el.children.length * 40; },
    classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c),
      toggle: (c, on) => { (on ?? !classes.has(c)) ? classes.add(c) : classes.delete(c); return classes.has(c); } },
    on: {}, addEventListener(ev, f) { (el.on[ev] ||= []).push(f); }, fire(ev, e = {}) { for (const f of el.on[ev] || []) f({ preventDefault() { e.prevented = true; }, ...e }); return e; },
    setAttribute() {}, blur() {}, remove() {}, play: async () => {}, videoWidth: 1280, videoHeight: 720,
    toBlob: (cb, type) => cb(new Blob(["picture"], { type })),
    append(...k) { el.children.push(...k); }, requestSubmit() { el.onsubmit?.({ preventDefault() {} }); },
    getBoundingClientRect: () => ({ width: 300, height: 300 }),
    getContext: () => new Proxy({}, { get: () => () => {}, set: () => true })
  };
  Object.defineProperty(el, "textContent", { get: () => el._t ?? "", set: v => { el._t = String(v); if (v === "") el.children = []; } });
  return el;
}

const LONG = "I think there may be a bit of confusion here! As a robot in a phone, I don't have direct access to codes like that. " +
  "However, it might be a hexadecimal code for a place in a digital system. In other words, it could be an address. " +
  "If I had to take a wild guess, it's a file.";

function page({ chat = [], files = {}, reply = LONG, stream, settings = {}, ocr = "", drops = 0, dropAfter = 0, statusDown = 0, darkly = null } = {}) {
  const els = {}, docListeners = {}, kept = [], camera = { opened: 0, stopped: 0 };
  const $ = sel => els[sel] || (els[sel] = element(sel.replace(/^#/, "")));
  const spoken = [], calls = [], sent = [];
  let cancelled = 0;
  class Utterance { constructor(t) { this.text = t; } }
  const synth = {
    speak(u) { spoken.push(u.text); u._t = setTimeout(() => u.onend?.(), 30); synth.last = u; },
    cancel() { cancelled++; if (synth.last) { clearTimeout(synth.last._t); synth.last.onerror?.(); } }
  };
  const sse = (events, signal, breakAt = -1) => new Response(new ReadableStream({ async start(c) {   // (stops when the page gives up on it, like a real one)
    for (const [n, e] of events.entries()) { if (n === breakAt) return c.error(new TypeError("network error"));   /* (her server went away mid-answer) */ if (signal?.aborted) return c.error(new Error("aborted")); c.enqueue(new TextEncoder().encode("data: " + JSON.stringify(e) + "\n\n")); await sleep(2); } c.close(); } }));
  const fetch = async (u, opt = {}) => {
    calls.push(u);
    const json = o => new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });
    if (u === "/api/settings") { if (opt.method === "POST") settings = JSON.parse(opt.body); return json(settings); }
    if (u === "/api/ocr") return json({ text: ocr });
    if (u === "/api/status") { if (statusDown > 0) { statusDown--; throw new TypeError("Failed to fetch"); } return json({ piper: [] }); }
    if (u === "/api/core/state") return json({ mood: "calm", chat, side: [], gap: chat.length ? 60000 : 1e12, local: true, facts: [] });
    if (u.startsWith("/api/files")) {                       // her files (reminders.json, notes/), kept in memory
      if (opt.method === "PUT") { const b = JSON.parse(opt.body); files[b.path] = (b.append ? files[b.path] || "" : "") + b.content; return json({ ok: true }); }
      const f = decodeURIComponent(u.split("path=")[1] || "");
      if (f === "notes") return json({ items: Object.keys(files).filter(k => k.startsWith("notes/")).map(k => ({ name: k.slice(6) })) });
      return f in files ? json({ content: files[f] }) : new Response(JSON.stringify({ error: "not found" }), { status: 404 });
    }
    // Darkly Agent's link, through her server (darkly.js): linked only when the test says so
    if (darkly && u === "/api/darkly/status") return json({ configured: true, connected: true, host: "darkly.example", actions: [] });
    if (darkly && u === "/api/darkly/ask") { darkly.asked.push(JSON.parse(opt.body).message); return json({ reply: darkly.reply }); }
    if (darkly && u === "/api/darkly/next") return new Promise(() => {});          // (held open: Darkly hasn't asked for anything)
    if (u === "/api/core/turn") { kept.push(JSON.parse(opt.body)); return json({ ok: true }); }
    if (u === "/api/core/say") { sent.push(JSON.parse(opt.body).text); const breakAt = drops > 0 ? (drops--, 1 + dropAfter) : -1;
      return sse([{ mood: "calm" }, ...(stream || reply).split(/(?<= )/).map(w => ({ w })), { done: true, text: reply, mood: "calm", brain: "offline" }], opt.signal, breakAt); }
    return json({});
  };
  const ctx = {
    document: { querySelector: sel => sel === "#agentBox" ? null : $(sel), createElement: () => element(""), hidden: false,
      body: { appendChild: el => { if (el.src) vm.runInContext(fs.readFileSync(path.join(ROOT, "public", el.src), "utf8"), ctx, { filename: el.src }); } },
      addEventListener: (ev, f) => (docListeners[ev] ||= []).push(f) },
    localStorage: { getItem: () => null, setItem() {} },
    performance, requestAnimationFrame() {}, clearTimeout, fetch,
    setTimeout: (f, ms, ...a) => { const t = setTimeout(f, ms, ...a); t.unref?.(); return t; },   // (an alarm's next ring doesn't hold the tests open)
    setInterval: (f, ms, ...a) => { const t = setInterval(f, ms, ...a); t.unref?.(); return t; }, clearInterval,
    Response, TextDecoder, TextEncoder, AbortController,
    URL, JSON, Math, Promise, Error, Uint8Array, Float32Array, Int16Array, ArrayBuffer, DataView, Set, Map,
    speechSynthesis: synth, SpeechSynthesisUtterance: Utterance, devicePixelRatio: 2, Blob,
    navigator: { mediaDevices: { getUserMedia: async () => { camera.opened++; return { getTracks: () => [{ stop: () => camera.stopped++ }] }; } } },
    addEventListener() {}, console
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  // the page's own scripts, in the order its HTML loads them (native.js is the Android app's bridge, and claudelink.js
  // waits on Claude's link for good, so neither is here; claudelink.js has its own test)
  const html = fs.readFileSync(path.join(ROOT, "public/core/index.html"), "utf8");
  for (const [, src] of html.matchAll(/<script src="\/([^"]+)"><\/script>/g)) if (src !== "native.js" && src !== "claudelink.js") vm.runInContext(fs.readFileSync(path.join(ROOT, "public", src), "utf8"), ctx, { filename: src });
  const tap = () => (docListeners.pointerdown || []).forEach(f => f({}));
  return { $, spoken, calls, sent, ctx, kept, files, tap, camera, settings: () => settings, cancelled: () => cancelled };
}

test("a long answer: all of it on the screen, the face makes room, and she reads every sentence out loud", async () => {
  const p = page();
  await sleep(20);
  p.$("#say").value = "what is 994f5";
  p.$("#talk").onsubmit({ preventDefault() {} });
  for (let i = 0; i < 200 && p.$("#hers").textContent !== LONG; i++) await sleep(10);
  assert.equal(p.$("#hers").textContent, LONG, "the whole answer is on the screen");
  assert.ok(p.$("#stage").classList.contains("long"), "a long answer makes her face smaller so the words have room");
  assert.ok(await until(() => p.spoken.length === 5, 3000), JSON.stringify(p.spoken));
  assert.deepEqual(p.spoken, ["I think there may be a bit of confusion here!", "As a robot in a phone, I don't have direct access to codes like that.",
    "However, it might be a hexadecimal code for a place in a digital system.", "In other words, it could be an address.", "If I had to take a wild guess, it's a file."]);
  assert.equal(p.spoken.join(" "), LONG, "nothing left out and nothing said twice");
  assert.equal(p.$("#hers").scrollTop, p.$("#hers").scrollHeight, "her words follow what she's writing");
});

test("tapping her face stops her talking", async () => {
  const p = page();
  await sleep(20);
  p.$("#say").value = "what is 994f5";
  p.$("#talk").onsubmit({ preventDefault() {} });
  for (let i = 0; i < 200 && !p.spoken.length; i++) await sleep(5);
  assert.equal(p.spoken.length, 1);
  const before = p.cancelled();
  p.$("#face").onclick();
  assert.equal(p.cancelled(), before + 1, "she stops at once");
  await sleep(300);
  assert.equal(p.spoken.length, 1, "and doesn't carry on with the next sentence");
});

test("tapping her words shows the whole talk so far, his lines and hers", async () => {
  const p = page({ chat: [{ role: "user", content: "what is 994f5" }, { role: "assistant", content: LONG }] });
  await sleep(30);
  assert.equal(p.$("#hers").textContent, LONG, "a talk going on now carries on where it was");
  assert.equal(p.$("#talkView").hidden, false, "(starts closed in the real page: hidden in the HTML)");
  p.$("#talkView").hidden = true;
  p.$("#hers").onclick();
  await sleep(20);
  assert.equal(p.$("#talkView").hidden, false);
  assert.deepEqual(p.$("#lines").children.map(c => [c.className, c.textContent]), [["him", "what is 994f5"], ["her", LONG]]);
  assert.equal(p.ctx.onAppBack(), true, "the phone's back button closes it");
  assert.equal(p.$("#talkView").hidden, true);
});

test("the page has the talk view, hidden until tapped", () => {
  const html = fs.readFileSync(path.join(ROOT, "public/core/index.html"), "utf8");
  assert.match(html, /<aside id="talkView" class="panel" hidden>/);
  assert.match(html, /id="lines"/);
});

/* ================= v2.02: the things she just does, on this screen too ================= */
const tell = (p, text) => { p.$("#say").value = text; p.$("#talk").onsubmit({ preventDefault() {} }); };
const until = async (f, ms = 3000) => { for (let i = 0; i < ms / 10 && !f(); i++) await sleep(10); return f(); };
const brainCalls = p => p.calls.filter(u => u === "/api/core/say").length;

test("a timer: set at once with no brain, kept in the talk, rings, and a tap stops it", async () => {
  const p = page();
  await sleep(20);
  tell(p, "Nessari, set a timer for 2 seconds");
  assert.ok(await until(() => /^Timer set/.test(p.$("#hers").textContent)), "her answer: " + p.$("#hers").textContent);
  assert.equal(brainCalls(p), 0, "no brain asked");
  assert.match(p.spoken[0], /^Timer set/);
  assert.equal(JSON.parse(p.files["reminders.json"]).length, 1, "saved in the same file the classic page uses");
  assert.ok(await until(() => p.kept.length === 1));
  assert.equal(p.kept[0].him, "Nessari, set a timer for 2 seconds");
  assert.ok(await until(() => p.spoken.includes("Time's up."), 5000), "it rings: " + JSON.stringify(p.spoken));
  assert.equal(p.$("#hers").textContent, "Time's up.");
  p.tap();
  assert.equal(p.$("#hers").textContent, "Okay.");
  assert.ok(await until(() => JSON.parse(p.files["reminders.json"]).length === 0), "and it's gone");
});

test("a timer set on the classic page rings on the new screen", async () => {
  const p = page({ files: { "reminders.json": JSON.stringify([{ id: "a", at: Date.now() + 2000, label: "pizza", kind: "timer", repeat: "", made: Date.now() }]) } });
  assert.ok(await until(() => p.spoken.includes("Time's up: pizza."), 6000), JSON.stringify(p.spoken));
  p.tap();
});

test("lists and notes: kept in her notes, read back, with no brain", async () => {
  const p = page();
  await sleep(20);
  tell(p, "add milk to my shopping list");
  assert.ok(await until(() => /milk/i.test(p.files["notes/shopping-list.md"] || "")), JSON.stringify(p.files));
  await until(() => p.$("#hers").textContent);
  tell(p, "what's on my shopping list");
  assert.ok(await until(() => /milk/.test(p.$("#hers").textContent)), p.$("#hers").textContent);
  tell(p, "note that the spare key is under the blue pot");
  assert.ok(await until(() => /spare key is under the blue pot/.test(p.files["notes/notes.md"] || "")));
  assert.equal(brainCalls(p), 0);
});

test("anything else still goes to her brain", async () => {
  const p = page();
  await sleep(20);
  tell(p, "what is love");
  assert.ok(await until(() => p.$("#hers").textContent === LONG));
  assert.equal(brainCalls(p), 1);
  assert.equal(p.kept.length, 0, "(her brain's answers are kept by the server)");
});

test("'be quiet' while she's talking: she stops, says nothing back, and no brain is asked", async () => {
  const p = page();
  await sleep(20);
  tell(p, "what is 994f5");
  await until(() => p.spoken.length);
  tell(p, "be quiet");
  await sleep(300);
  assert.equal(brainCalls(p), 1, "only the first question went to the brain");
  assert.equal(p.spoken.length, 1, "nothing more out loud");
  assert.notEqual(p.$("#hers").textContent, LONG, "her answer stopped where it was");
  assert.ok(p.$("#hers").textContent.length > 0, "and what she'd said stays to read");
});

test("a [mood] tag from the brain is never read out, and her second sentence isn't lost", async () => {
  const said = "Hello there. How are you doing today? I missed you.";
  const p = page({ stream: "[mood:happy] " + said, reply: said });
  await sleep(20);
  tell(p, "hi");
  assert.ok(await until(() => p.spoken.length === 3, 2000), JSON.stringify(p.spoken));
  await sleep(150);
  assert.deepEqual(p.spoken, ["Hello there.", "How are you doing today?", "I missed you."]);
  assert.equal(p.$("#hers").textContent, said);
});

test("the whole answer is read even when the last sentence has no full stop", async () => {
  const said = "I found it. It was under the couch the whole time";
  const p = page({ stream: said, reply: said });
  await sleep(20);
  tell(p, "where are my keys");
  assert.ok(await until(() => p.spoken.length === 2, 2000), JSON.stringify(p.spoken));
  await sleep(150);
  assert.deepEqual(p.spoken, ["I found it.", "It was under the couch the whole time"]);
});

test("tapping her face partway through a long answer stops the rest of it", async () => {
  const p = page();
  await sleep(20);
  tell(p, "what is 994f5");
  await until(() => p.spoken.length >= 2, 2000);
  p.$("#face").onclick();
  const at = p.spoken.length;
  await sleep(400);
  assert.equal(p.spoken.length, at, "nothing more after the tap");
  assert.ok(at < 5, "she didn't finish it: " + at);
  assert.equal(p.$("#hers").textContent, LONG, "the whole answer stays on the screen to read");
});

test("something she says all at once (an alarm, a quick answer) is read out whole too", async () => {
  const p = page();
  await sleep(30);
  const awake = setInterval(() => {}, 50);                    // (the page's own timers don't keep the test running)
  try { await p.ctx.Core.speak("Time's up. Your pizza is ready. Don't burn your mouth."); } finally { clearInterval(awake); }
  assert.deepEqual(p.spoken, ["Time's up.", "Your pizza is ready.", "Don't burn your mouth."]);
});

/* ================= v2.04: when her server goes away mid-answer ================= */
const says = p => p.calls.filter(u => u === "/api/core/say").length;
test("her server goes away before she's said anything: she waits for it to come back and asks again, no 'network error'", async () => {
  const p = page({ reply: "Go on where? I was just getting comfortable.", drops: 1, statusDown: 2 });
  await sleep(20);
  tell(p, "Go on");
  assert.ok(await until(() => p.$("#hers").textContent === "Go on where? I was just getting comfortable.", 8000), p.$("#note").textContent);
  assert.equal(says(p), 2, "asked twice: once, then again when her server was back");
  assert.equal(p.$("#note").hidden !== false || !p.$("#note").textContent, true, "no error shown: " + p.$("#note").textContent);
  await until(() => p.spoken.length === 2);
  assert.deepEqual(p.spoken, ["Go on where?", "I was just getting comfortable."]);
});

test("Android closed Termux, so her server can't come back by itself: her app starts it again, once, and she answers", async () => {
  const p = page({ reply: "There you are. Where did I go?", drops: 1, statusDown: 6 });
  let woken = 0;
  p.ctx.NessariApp = { startHer: () => woken++ };
  await sleep(20);
  tell(p, "Go on");
  assert.ok(await until(() => p.$("#hers").textContent === "There you are. Where did I go?", 15000), p.$("#note").textContent);
  assert.equal(woken, 1, "woken once, not every time she looked");
  assert.equal(says(p), 2);
});

test("a quick restart (a crash) is waited out without waking anything", async () => {
  const p = page({ drops: 1, statusDown: 0 });
  let woken = 0;
  p.ctx.NessariApp = { startHer: () => woken++ };
  await sleep(20);
  tell(p, "Go on");
  assert.ok(await until(() => p.$("#hers").textContent === LONG, 8000));
  assert.equal(woken, 0);
});

test("if it breaks again, she asks only once more and says plainly what happened", async () => {
  const p = page({ drops: 5 });
  await sleep(20);
  tell(p, "Go on");
  assert.ok(await until(() => !!p.$("#note").textContent, 8000));
  assert.equal(says(p), 2, "no endless retrying");
  assert.match(p.$("#note").textContent, /lost touch with her brain/);
  assert.doesNotMatch(p.$("#note").textContent, /network error/);
});

test("if it breaks after some of her words, they stay and she isn't asked the same thing twice", async () => {
  const p = page({ drops: 1, dropAfter: 12 });
  await sleep(20);
  tell(p, "what is 994f5");
  assert.ok(await until(() => !!p.$("#note").textContent, 4000));
  assert.equal(says(p), 1);
  assert.match(p.$("#hers").textContent, /^I think there may be a bit of confusion here!/);
  assert.match(p.$("#note").textContent, /lost her train of thought/);
});

/* ================= v2.03: add-ons, off until switched on ================= */
test("add-ons start off: 'read this' says where to switch Reading on, and the camera never opens", async () => {
  const p = page({ ocr: "MILK" });
  await sleep(30);
  assert.equal(p.ctx.Addons.on("read"), false);
  const row = p.$("#addons").children[0];
  assert.equal(row.children[0].textContent.startsWith("Reading"), true, "the switch is under ⋯ > Add-ons");
  assert.equal(row.children[1].checked, false);
  tell(p, "read this");
  assert.ok(await until(() => /switched off/.test(p.$("#hers").textContent)), p.$("#hers").textContent);
  assert.match(p.$("#hers").textContent, /under ⋯, in Add-ons/);
  assert.equal(p.camera.opened, 0);
  assert.equal(brainCalls(p), 0, "not sent to her brain to guess at");
  assert.equal(typeof p.ctx.Addons.list[0].src, "string");
  assert.ok(!p.calls.includes("/api/ocr"));
});

test("Reading switched on: one picture, the camera closes again, she reads it out, and 'save that' keeps it", async () => {
  const p = page({ ocr: "WHOLE MILK\n1 gallon\nKeep refrigerated" });
  await sleep(30);
  const sw = p.$("#addons").children[0].children[1];
  sw.checked = true; await sw.onchange();
  assert.equal(p.settings().addons.read, true, "the switch is saved in her settings");
  tell(p, "Nessari, read this");
  assert.ok(await until(() => /^It says/.test(p.$("#hers").textContent), 4000), p.$("#hers").textContent);
  assert.equal(p.$("#hers").textContent, "It says: WHOLE MILK. 1 gallon. Keep refrigerated");
  assert.equal(p.camera.opened, 1); assert.equal(p.camera.stopped, 1, "the camera is shut right after the picture");
  assert.equal(brainCalls(p), 0);
  tell(p, "save that");
  assert.ok(await until(() => /\(read from a label\) WHOLE MILK/.test(p.files["notes/notes.md"] || "")));
});

test("an add-on that was on stays on after a restart", async () => {
  const p = page({ settings: { addons: { read: true } }, ocr: "STOP" });
  await sleep(30);
  assert.equal(p.ctx.Addons.on("read"), true);
  assert.equal(p.$("#addons").children[0].children[1].checked, true);
  tell(p, "what does this say");
  assert.ok(await until(() => p.$("#hers").textContent === "It says: STOP", 4000), p.$("#hers").textContent);
});

test("the page has the Add-ons section under ⋯", () => {
  const html = fs.readFileSync(path.join(ROOT, "public/core/index.html"), "utf8");
  assert.match(html, /<h3>Add-ons<\/h3>\s*<div id="addons"><\/div>/);
  assert.match(html, /<script src="\/core\/addons\.js"><\/script>/);
  assert.doesNotMatch(html, /addon-read\.js/, "an add-on's own file isn't loaded until it's on");
});

// v2.08: Enter in her chat box starts a new line; the send arrow (in place of ⋯ while he's typing) sends.
test("Enter adds a new line in the chat box, and the send arrow sends the whole message, lines and all", async () => {
  const html = fs.readFileSync(path.join(ROOT, "public/core/index.html"), "utf8");
  assert.match(html, /<textarea id="say" rows="1"[^>]*enterkeyhint="enter"/, "a box that takes more than one line, with Enter on the keyboard");
  assert.match(html, /<button type="submit" id="send" class="round" aria-label="Send" hidden>/);
  const p = page({ reply: "Got it." });
  await sleep(20);
  const box = p.$("#say");
  assert.equal(p.$("#send").hidden, true, "no send arrow while the box is empty: ⋯ is there");
  box.value = "First thing\nsecond thing"; box.fire("input");
  assert.equal(p.$("#send").hidden, false, "the send arrow shows up once he types");
  assert.equal(p.$("#more").hidden, true, "and takes ⋯'s place");
  const enter = box.fire("keydown", { key: "Enter" });
  assert.ok(!enter.prevented, "plain Enter is left alone, so it puts in a new line");
  await sleep(30);
  assert.equal(p.sent.length, 0, "and nothing was sent");
  p.$("#talk").onsubmit({ preventDefault() {} });          // (the send arrow is the form's submit button)
  await sleep(60);
  assert.deepEqual(p.sent, ["First thing\nsecond thing"], "the message goes with its line breaks");
  assert.equal(box.value, "");
  assert.equal(p.$("#send").hidden, true); assert.equal(p.$("#more").hidden, false, "⋯ is back once it's sent");
  box.value = "typed on a keyboard"; box.fire("input");
  assert.ok(box.fire("keydown", { key: "Enter", ctrlKey: true }).prevented, "Ctrl+Enter sends, on a keyboard plugged in");
  await sleep(60);
  assert.equal(p.sent.at(-1), "typed on a keyboard");
});

test("the classic screen's two typing boxes take Enter as a new line too, and still send with their buttons", () => {
  const html = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8"), js = fs.readFileSync(path.join(ROOT, "public/app.js"), "utf8");
  assert.match(html, /<form id="faceForm"><textarea id="faceBox" rows="1"[^>]*enterkeyhint="enter"[^>]*><\/textarea><button aria-label="Send">/);
  assert.match(html, /<textarea id="typeBox" rows="1"[^>]*><\/textarea><button>Send<\/button><\/form>/);
  assert.doesNotMatch(html, /enterkeyhint="send"/, "no box tells the keyboard that Enter sends");
  assert.match(js, /if \(e\.key === "Enter" && \(e\.ctrlKey \|\| e\.metaKey\)\)/, "only Ctrl+Enter sends from the keyboard");
  const css = fs.readFileSync(path.join(ROOT, "public/style.css"), "utf8");
  assert.match(css, /\.line\.me\{[^}]*white-space:pre-line/, "his line breaks show in the chat");
});

// The Darkly Agent link on the new screen too (core/darkly.js loads the classic agent.js)
test("the new screen loads the Darkly link, and it has its own switch under Add-ons", () => {
  const html = fs.readFileSync(path.join(ROOT, "public/core/index.html"), "utf8");
  assert.match(html, /<script src="\/core\/darkly\.js"><\/script>\s*<script src="\/agent\.js"><\/script>/, "the helpers first, then the link itself");
});

test("'ask Darkly …' on the new screen goes to Darkly, and her answer is what Darkly said", async () => {
  const awake = setInterval(() => {}, 50);                    // (the page's own timers don't keep the test running)
  try {
  const darkly = { asked: [], reply: "The trader is **up $12** today." };
  const p = page({ darkly, settings: { darkly: true } });
  await sleep(40);
  await p.ctx.Core.talk("ask Darkly how did the trader do");
  assert.deepEqual(darkly.asked, ["how did the trader do"], "his words, as he said them");
  assert.equal(p.$("#hers").textContent, "The trader is up $12 today.", "read as a sentence, without the screen's markup");
  assert.equal(p.sent.length, 0, "no brain was asked");
  } finally { clearInterval(awake); }
});

test("on the new screen, with the Darkly switch off, she says where to turn it on", async () => {
  const awake = setInterval(() => {}, 50);                    // (the page's own timers don't keep the test running)
  try {
  const p = page({ darkly: { asked: [], reply: "x" }, settings: { darkly: false } });
  await sleep(40);
  assert.equal(await p.ctx.Quick.handle("ask Darkly how are the leads"), "Darkly Agent is switched off. Turn it on under ⋯, in Add-ons.");
  await p.ctx.Addons.set("darkly", true);
  assert.equal(p.settings().darkly, true, "the same setting the classic page's switch uses");
  } finally { clearInterval(awake); }
});

test("on the new screen, what it can't do yet is turned down at once, without asking him", async () => {
  const awake = setInterval(() => {}, 50);                    // (the page's own timers don't keep the test running)
  try {
  const p = page({ darkly: { asked: [], reply: "x" }, settings: { darkly: true } });
  await sleep(40);
  p.ctx.Agent.status.actions = [{ id: "robot.volume", effect: "write" }];
  const out = await p.ctx.Agent.run({ id: "c1", actionId: "robot.volume", params: { percent: 40 } });
  assert.deepEqual(JSON.parse(JSON.stringify(out)), { ok: false, error: "That's only on the classic Nessari screen for now." });
  } finally { clearInterval(awake); }
});
