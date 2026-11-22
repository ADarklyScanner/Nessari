// The new Nessari's page (public/core/core.js), run against a small pretend page and a pretend server:
// a long answer stays whole on the screen and scrolls, she reads only its first two sentences out loud,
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
    addEventListener() {}, setAttribute() {}, blur() {}, remove() {},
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

function page({ chat = [] } = {}) {
  const els = {};
  const $ = sel => els[sel] || (els[sel] = element(sel.replace(/^#/, "")));
  const spoken = [], calls = [];
  let cancelled = 0;
  class Utterance { constructor(t) { this.text = t; } }
  const synth = {
    speak(u) { spoken.push(u.text); u._t = setTimeout(() => u.onend?.(), 30); synth.last = u; },
    cancel() { cancelled++; if (synth.last) { clearTimeout(synth.last._t); synth.last.onerror?.(); } }
  };
  const sse = events => new Response(new ReadableStream({ async start(c) {
    for (const e of events) { c.enqueue(new TextEncoder().encode("data: " + JSON.stringify(e) + "\n\n")); await sleep(2); } c.close(); } }));
  const fetch = async (u, opt = {}) => {
    calls.push(u);
    const json = o => new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });
    if (u === "/api/settings") return json({});
    if (u === "/api/status") return json({ piper: [] });
    if (u === "/api/core/state") return json({ mood: "calm", chat, side: [], gap: chat.length ? 60000 : 1e12, local: true, facts: [] });
    if (u === "/api/core/say") return sse([{ mood: "calm" }, ...LONG.split(/(?<= )/).map(w => ({ w })), { done: true, text: LONG, mood: "calm", brain: "offline" }]);
    return json({});
  };
  const ctx = {
    document: { querySelector: $, createElement: () => element(""), hidden: false },
    localStorage: { getItem: () => null, setItem() {} },
    performance, requestAnimationFrame() {}, setTimeout, clearTimeout, fetch, Response, TextDecoder, TextEncoder, AbortController,
    URL, JSON, Math, Promise, Error, Uint8Array, Float32Array, Int16Array, ArrayBuffer, DataView, Set, Map,
    speechSynthesis: synth, SpeechSynthesisUtterance: Utterance, navigator: {}, devicePixelRatio: 2,
    addEventListener() {}, console
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "public/core/core.js"), "utf8"), ctx);
  return { $, spoken, calls, ctx, cancelled: () => cancelled };
}

test("a long answer: all of it on the screen, the face makes room, and only the first two sentences are read out", async () => {
  const p = page();
  await sleep(20);
  p.$("#say").value = "what is 994f5";
  p.$("#talk").onsubmit({ preventDefault() {} });
  for (let i = 0; i < 200 && p.$("#hers").textContent !== LONG; i++) await sleep(10);
  assert.equal(p.$("#hers").textContent, LONG, "the whole answer is on the screen");
  assert.ok(p.$("#stage").classList.contains("long"), "a long answer makes her face smaller so the words have room");
  await sleep(200);
  assert.deepEqual(p.spoken, ["I think there may be a bit of confusion here!", "As a robot in a phone, I don't have direct access to codes like that."]);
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
