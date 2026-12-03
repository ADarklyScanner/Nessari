// (v2.26) His Gemini key, pasted in her settings: checked with Google, kept on this phone only (~/.robot-gemini-key,
// readable by her alone), never sent back to the page, changeable only from her own page, and removable.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const GOOD = "AIzaTESTgoodkey_0123456789abcdefghijkl", BAD = "AIzaTESTbadkey__0123456789abcdefghijkl";
const AQ = "AQ.AbTESTnewkey-0123456789abcdefghijklmnopqrstuvwx_yz";

test("the Gemini key: saved after Google takes it, never shown again, only from her page, removable", async () => {
  const H = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-gkey-")), D = path.join(H, "data"); fs.mkdirSync(D);
  const seen = []; let busy = false, chatBusy = false;
  const google = http.createServer((q, s) => {                // (Google: the key in x-goog-api-key; an "AQ." key as a Bearer token is turned down)
    seen.push({ url: q.url, key: q.headers["x-goog-api-key"], bearer: q.headers.authorization });
    if (busy) { s.writeHead(429, { "content-type": "application/json" }); return s.end('[{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","message":"Quota exceeded for this project."}}]'); }
    const key = q.headers["x-goog-api-key"] || (q.headers.authorization || "").replace(/^Bearer /, ""), aqBearer = /^Bearer AQ\./.test(q.headers.authorization || "");
    // (v2.30, as on his phone: the OpenAI-style address wants an Authorization header, which an "AQ." key can't be)
    if (q.url.startsWith("/openai/") && !q.headers.authorization) { s.writeHead(400, { "content-type": "application/json" }); return s.end('[{"error":{"code":400,"message":"Missing or invalid Authorization header.","status":"INVALID_ARGUMENT"}}]'); }
    const ok = [GOOD, AQ].includes(key) && !aqBearer;
    let body = ""; q.on("data", c => body += c); q.on("end", () => {
      if (ok && q.url.includes(":generateContent")) seen[seen.length - 1].body = JSON.parse(body);
      if (ok && chatBusy && q.url.includes(":generateContent")) { s.writeHead(503, { "content-type": "application/json" }); return s.end('{"error":{"code":503,"status":"UNAVAILABLE","message":"This model is currently experiencing high demand."}}'); }
      s.writeHead(ok ? 200 : aqBearer ? 401 : 400, { "content-type": "application/json" });
      s.end(!ok ? '{"error":{}}' : q.url.includes(":generateContent") ? '{"candidates":[{"content":{"role":"model","parts":[{"text":"Hi"}]},"finishReason":"STOP"}]}'
        : q.url.startsWith("/models") ? JSON.stringify({ models: ["gemini-2.5-flash", "gemini-3.6-flash", "gemini-3.1-flash-lite", "gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.5-flash"].map(n => ({ name: "models/" + n, supportedGenerationMethods: ["generateContent"] })) }) : '{"choices":[{"message":{"content":"Hi"}}]}');
    });
  });
  await new Promise(r => google.listen(0, "127.0.0.1", r));
  fs.writeFileSync(path.join(D, "config.json"), JSON.stringify({ localUrl: "http://127.0.0.1:9", whisperUrl: "http://127.0.0.1:9" }));
  const PORT = 30000 + Math.floor(Math.random() * 20000), BASE = `http://127.0.0.1:${PORT}`, file = path.join(H, ".robot-gemini-key");
  const env = { ...process.env, HOME: H, ROBOT_DATA: D, PORT: String(PORT), ROBOT_GEMINI_URL: `http://127.0.0.1:${google.address().port}` };
  delete env.ANTHROPIC_API_KEY; delete env.GEMINI_API_KEY; delete env.NESSARI_HOST;
  const srv = spawn(process.execPath, [path.join(ROOT, "server.js")], { env, stdio: "ignore" });
  const post = (key, h = {}) => fetch(BASE + "/api/gemini-key", { method: "POST", headers: { "content-type": "application/json", origin: BASE, ...h }, body: JSON.stringify({ key }) });
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(BASE + "/api/status"); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
    assert.deepEqual(await (await fetch(BASE + "/api/gemini-key")).json(), { saved: false, count: 0, fromEnv: false });
    assert.equal((await post(GOOD, { origin: "https://elsewhere.example" })).status, 403, "a web page elsewhere can't set it");
    assert.equal((await fetch(BASE + "/api/gemini-key", { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify({ key: GOOD }) })).status, 403);
    assert.equal((await post("hello")).status, 400);
    const bad = await post(BAD); assert.equal(bad.status, 400); assert.match((await bad.json()).error, /turned that key down \(Google answered 400\)/);
    assert.equal(fs.existsSync(file), false, "a key Google turns down isn't kept");
    const ok = await post(GOOD), okText = await ok.text();
    assert.equal(ok.status, 200); assert.match(okText, /Saved\. Google took the key, and a test chat with Gemini worked/); assert.ok(!okText.includes(GOOD.slice(4, 12)), "the key never comes back");
    assert.ok(fs.readFileSync(file, "utf8").split("\n").includes(GOOD));
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    const got = await (await fetch(BASE + "/api/gemini-key")).text();
    assert.deepEqual(JSON.parse(got), { saved: true, count: 1, fromEnv: false }); assert.ok(!got.includes("AIza"));
    assert.equal((await (await fetch(BASE + "/api/status")).json()).geminiKeyCount, 1, "Gemini is one of her online brains now");
    assert.equal((await fetch(BASE + "/api/gemini-key", { method: "DELETE", headers: { origin: "https://elsewhere.example", "content-type": "application/json" } })).status, 403);
    const del = await (await fetch(BASE + "/api/gemini-key", { method: "DELETE", headers: { "content-type": "application/json" } })).json();
    assert.equal(del.ok, true); assert.equal(fs.existsSync(file), false);
    // (v2.27) AI Studio's new keys start "AQ.": taken, checked in Google's x-goog-api-key header, never sent as a Bearer token
    seen.length = 0;
    const aq = await post(AQ), aqText = await aq.text();
    assert.equal(aq.status, 200, aqText); assert.match(aqText, /test chat with Gemini worked/); assert.ok(!aqText.includes("AQ."));
    assert.ok(fs.readFileSync(file, "utf8").split("\n").includes(AQ));
    assert.ok(seen.length >= 2 && seen.every(x => x.key === AQ && !x.bearer), "the key in x-goog-api-key only, for the model list and the chat");
    assert.ok(seen.some(x => x.url === "/models/gemini-3.8-flash:generateContent"), "(v2.30) an \"AQ.\" key's test chat goes to Google's own address");
    assert.ok(!seen.some(x => x.url.startsWith("/openai/")), "never to the OpenAI-style one, which turns it down");
    // (v2.30) and her talks with that key go the same way: OpenAI-style in and out for her pages
    seen.length = 0;
    const talk = await (await fetch(BASE + "/api/gemini", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "system", content: "Be her." }, { role: "user", content: "Hello?" }] }) })).json();
    assert.equal(talk.choices[0].message.content, "Hi");
    const g = seen.find(x => x.url.includes(":generateContent"));
    assert.equal(g.key, AQ); assert.equal(g.bearer, undefined);
    assert.deepEqual(g.body.systemInstruction, { parts: [{ text: "Be her." }] }); assert.deepEqual(g.body.contents, [{ role: "user", parts: [{ text: "Hello?" }] }]);
    assert.equal(g.body.generationConfig.maxOutputTokens, 1500 + 2048, "(v2.32) room for her words, and room on top for Gemini's thinking"); assert.deepEqual(g.body.generationConfig.thinkingConfig, { thinkingLevel: "low" });
    // (v2.31) Gemini busy ("high demand"): newest Flash, then a Flash-Lite at once, and then she goes on to her next brain
    chatBusy = true; seen.length = 0;
    const b = await fetch(BASE + "/api/gemini", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content: "Hello?" }] }) });
    assert.equal(b.status, 503); assert.match((await b.json()).error, /high demand/);
    assert.deepEqual(seen.filter(x => x.url.includes(":generateContent")).map(x => x.url), ["/models/gemini-3.8-flash:generateContent", "/models/gemini-3.5-flash-lite:generateContent"]);
    seen.length = 0;
    const tb = await (await fetch(BASE + "/api/gemini-key", { method: "POST", headers: { "content-type": "application/json" }, body: '{"check":true}' })).json();
    assert.equal(tb.ok, true); assert.match(tb.said, /Google took the key, and it works\. Gemini is just busy right now \(Google answered 503 UNAVAILABLE: This model is currently experiencing high demand\.\)/);
    assert.equal(seen.filter(x => x.url.includes(":generateContent")).length, 2, "two short tries, not a minute of them");
    chatBusy = false;
    // (v2.33) a spoken talk asks with fast: Flash-Lite first, and "fast" itself isn't sent on to Google
    seen.length = 0;
    const quick = await (await fetch(BASE + "/api/gemini", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fast: true, messages: [{ role: "user", content: "Hi" }] }) })).json();
    assert.equal(quick.choices[0].message.content, "Hi");
    const q1 = seen.find(x => x.url.includes(":generateContent"));
    assert.equal(q1.url, "/models/gemini-3.5-flash-lite:generateContent"); assert.ok(!("fast" in q1.body));
    assert.equal((await (await fetch(BASE + "/api/status")).json()).geminiKeyCount, 1);
    // (v2.28) "Test the key": the saved key checked again, and what really went wrong, never "no internet?" for everything
    busy = true;
    const t = await (await fetch(BASE + "/api/gemini-key", { method: "POST", headers: { "content-type": "application/json" }, body: '{"check":true}' })).json();
    assert.equal(t.ok, false); assert.match(t.said, /I couldn't check it with Google \(Google answered 429 RESOURCE_EXHAUSTED: Quota exceeded for this project\.\)/);
    busy = false;
    const t2 = await (await fetch(BASE + "/api/gemini-key", { method: "POST", headers: { "content-type": "application/json" }, body: '{"check":true}' })).json();
    assert.equal(t2.ok, true); assert.match(t2.said, /test chat with Gemini worked/); assert.ok(!JSON.stringify(t2).includes("AQ."));
  } finally { srv.kill(); google.close(); fs.rmSync(H, { recursive: true, force: true }); }
});

test("both her settings pages have the Gemini key field, masked, run by brainkey.js", () => {
  for (const [f, s] of [["public/index.html", 'src="brainkey.js"'], ["public/core/index.html", 'src="/brainkey.js"']]) {
    const html = fs.readFileSync(path.join(ROOT, f), "utf8");
    assert.match(html, /<h3>Gemini key<\/h3>/); assert.match(html, /<input id="gkInput" type="password"/); assert.ok(html.includes(s));
    assert.match(html, /id="gkClear"/);
  }
  const js = fs.readFileSync(path.join(ROOT, "public/brainkey.js"), "utf8");
  assert.match(js, /"Content-Type": "application\/json"/); assert.match(js, /input\.value = ""/);
});

test("when Google can't be reached, the key field says why (not just \"no internet?\")", async () => {
  const H = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-gkey2-")), D = path.join(H, "data"); fs.mkdirSync(D);
  const gone = http.createServer(); await new Promise(r => gone.listen(0, "127.0.0.1", r)); const closed = gone.address().port; await new Promise(r => gone.close(r));
  fs.writeFileSync(path.join(D, "config.json"), JSON.stringify({ localUrl: "http://127.0.0.1:9", whisperUrl: "http://127.0.0.1:9" }));
  const PORT = 30000 + Math.floor(Math.random() * 20000), BASE = `http://127.0.0.1:${PORT}`;
  const env = { ...process.env, HOME: H, ROBOT_DATA: D, PORT: String(PORT), ROBOT_GEMINI_URL: `http://127.0.0.1:${closed}/v1beta` };
  delete env.ANTHROPIC_API_KEY; delete env.GEMINI_API_KEY; delete env.NESSARI_HOST;
  const srv = spawn(process.execPath, [path.join(ROOT, "server.js")], { env, stdio: "ignore" });
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(BASE + "/api/status"); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
    const j = await (await fetch(BASE + "/api/gemini-key", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: AQ }) })).json();
    assert.equal(j.ok, true); assert.match(j.said, /^Saved\. I couldn't check it with Google \(couldn't reach Google: ECONNREFUSED/);
  } finally { srv.kill(); fs.rmSync(H, { recursive: true, force: true }); }
});
