// The Claude link (claude-link.js): the phone collects Claude's requests from his relay and answers them there.
// A pretend relay stands in for the real one; nothing here touches adb or the screen.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-claude-link-"));
const FILE = path.join(dir, ".robot-claude");
process.env.ROBOT_CLAUDE_FILE = FILE;
const link = await import("../claude-link.js");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const readAll = req => new Promise(r => { const b = []; req.on("data", c => b.push(c)); req.on("end", () => r(Buffer.concat(b).toString())); });

test("the address and passcode file", () => {
  fs.rmSync(FILE, { force: true });
  assert.equal(link.conf(), null, "no file, no link");
  fs.writeFileSync(FILE, "# Claude link\nhttps://nessari-link.hatchable.site/\nlong-enough-passcode-123\n");
  assert.deepEqual(link.conf(), { url: "https://nessari-link.hatchable.site", passcode: "long-enough-passcode-123" });
  fs.writeFileSync(FILE, "https://nessari-link.hatchable.site\nshort\n");
  assert.equal(link.conf(), null, "a short passcode is refused");
  fs.writeFileSync(FILE, "http://example.com\nlong-enough-passcode-123\n");
  assert.equal(link.conf(), null, "plain http only to this phone itself");
});

test("Enter in a messaging app counts as sending", () => {
  for (const app of ["com.google.android.apps.messaging", "com.whatsapp", "org.telegram.messenger", "com.google.android.gm", "com.discord"])
    assert.ok(link.CHATTY.test(app), app);
  for (const app of ["com.android.settings", "com.google.android.youtube", "com.sec.android.app.camera"])
    assert.ok(!link.CHATTY.test(app), app);
});

test("a phone job that names sending or paying waits for his yes on the phone", async () => {
  const asked = [];
  link._setAsk(async q => { asked.push(q); return false; });
  const r = await link.run("phone_task", { goal: "send mom a text saying I'm on my way" });
  assert.match(r, /said no/);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /send mom a text/);
  link._setAsk(async () => null);
  await assert.rejects(link.run("phone_task", { goal: "delete the old photos" }), /couldn't ask him/);
});

test("a tap by number needs a look first; unknown requests are refused", async () => {
  assert.match(await link.run("phone_tap", { index: 3 }), /look at the screen first/);
  await assert.rejects(link.run("format_disk", {}), /doesn't know/);
  await assert.rejects(link.run("nessari_say", { text: "hi" }), /Her app isn't open/);
});

test("requests come from the relay, answers go back, and STOP pauses it", async () => {
  const queue = [{ id: 1, tool: "nessari_say", args: { text: "hello" } }, { id: 2, tool: "nessari_chat", args: { text: "how are you" } }, { id: 3, tool: "phone_tap", args: { index: 0 } }];
  const results = [], seen = [];
  const relay = http.createServer(async (req, res) => {
    const body = JSON.parse(await readAll(req) || "{}");
    seen.push({ path: req.url, passcode: req.headers["x-link-passcode"], body });
    if (req.headers["x-link-passcode"] !== "long-enough-passcode-123") { res.writeHead(401); return res.end("{}"); }
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/device/next") return res.end(JSON.stringify({ command: queue.shift() || null, pollMs: 60000 }));
    if (req.url === "/api/device/result") { results.push(body); return res.end("{}"); }
    res.writeHead(404); res.end("{}");
  });
  await new Promise(r => relay.listen(0, "127.0.0.1", r));
  fs.writeFileSync(FILE, `http://127.0.0.1:${relay.address().port}\nlong-enough-passcode-123\n`);

  // her page: holds a request open, answers what Claude sent her
  const page = http.createServer((req, res) => {
    const send = (r, code, obj) => { r.writeHead(code, { "content-type": "application/json" }); r.end(JSON.stringify(obj)); };
    const readBody = async r => JSON.parse(await readAll(r) || "{}");
    link.handle(new URL(req.url, "http://x").pathname, req, res, { send, readBody });
  });
  await new Promise(r => page.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${page.address().port}`;
  let pageOn = true;
  (async () => {
    while (pageOn) {
      const r = await fetch(base + "/api/claude-link/next").then(x => x.json()).catch(() => ({ commands: [] }));
      for (const c of r.commands || []) {
        const result = c.tool === "nessari_say" ? { said: c.args.text } : { answered: true, said: "I'm good, thanks." };
        await fetch(base + "/api/claude-link/result", { method: "POST", body: JSON.stringify({ id: c.id, ok: true, result }) });
      }
    }
  })();
  await sleep(150);

  const logged = [];
  link.init({ log: e => logged.push(e), hw: () => ({ battery: { percentage: 80, status: "CHARGING" } }), version: "test" });
  link.kick();
  for (let i = 0; i < 100 && results.length < 3; i++) await sleep(50);
  assert.equal(results.length, 3);
  assert.deepEqual(results[0], { id: 1, ok: true, result: { said: "hello" } });
  assert.deepEqual(results[1], { id: 2, ok: true, result: { answered: true, said: "I'm good, thanks." } });
  assert.equal(results[2].id, 3); assert.equal(results[2].ok, true); assert.match(results[2].result, /look at the screen first/);
  assert.equal(seen[0].body.info.battery, 80); assert.equal(seen[0].body.info.charging, true);
  assert.ok(logged.some(e => /Claude asked for nessari_say/.test(e.detail)), "every request goes in her log");

  link.pause(60000);
  queue.push({ id: 4, tool: "nessari_say", args: { text: "again" } });
  link.kick();
  for (let i = 0; i < 60 && results.length < 4; i++) await sleep(50);
  assert.equal(results[3].ok, false); assert.match(results[3].error, /pressed STOP/);
  link.pause(0);

  const st = link.status();
  assert.equal(st.connected, true); assert.equal(st.done, 4);
  pageOn = false; link.pause(1e9);
  relay.close(); page.closeAllConnections?.(); page.close();
  fs.rmSync(FILE, { force: true });
});

test("an unreachable relay says why, in the link's status", async () => {
  const s = http.createServer(); await new Promise(r => s.listen(0, "127.0.0.1", r)); const port = s.address().port; s.close();
  fs.writeFileSync(FILE, `http://127.0.0.1:${port}\nlong-enough-passcode-123\n`);
  link.pause(0); link.kick();
  for (let i = 0; i < 60 && !link.status().lastError; i++) await sleep(50);
  assert.match(link.status().lastError, /Couldn't reach the relay \(ECONNREFUSED/);
  link.pause(1e9); fs.rmSync(FILE, { force: true });
});

test("Termux's helper sends only the link's own check-ins, to the address in Termux's own file", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "nessari-helper-home-"));
  const prev = process.env.HOME; process.env.HOME = home;
  const helper = await import("../scripts/termux-helper.js?link");
  process.env.HOME = prev;
  const srv = http.createServer((req, res) => helper.handle(req, res)); await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const ask = b => fetch(`http://127.0.0.1:${srv.address().port}/claude-link`, { method: "POST", body: JSON.stringify(b) }).then(async r => ({ status: r.status, j: await r.json() }));
  assert.equal((await ask({ path: "/api/anything", body: {} })).status, 403);
  const r = await ask({ path: "/api/device/next", body: {} });
  assert.equal(r.status, 409); assert.match(r.j.error, /isn't set up/);
  srv.close();
});

test("the app in front is read from Android, and search boxes count as text fields", async () => {
  const phone = await import("../phone.js");
  assert.equal(phone.focusedPkg("  mCurrentFocus=Window{1a2b u0 com.whatsapp/com.whatsapp.Conversation}\n  mFocusedApp=ActivityRecord{9 u0 com.whatsapp/.Conversation t5}"), "com.whatsapp");
  assert.equal(phone.focusedPkg("  mCurrentFocus=Window{1a2b u0 PopupWindow:abc}\n  mFocusedApp=ActivityRecord{9 u0 com.google.android.gm/.ConversationListActivityGmail t5}"), "com.google.android.gm");
  assert.equal(phone.focusedPkg("nothing here"), "");
  assert.ok(phone.isField("android.widget.EditText"));
  assert.ok(phone.isField("android.widget.AutoCompleteTextView"), "My Files' search box");
  assert.ok(!phone.isField("android.widget.TextView"));
});

test("while a phone job runs, steps that would get in its way are turned away; stopping and looking still go through (v2.18)", async () => {
  assert.ok(link.BACKGROUND.has("phone_task"));
  link._setBg("order more coffee filters");
  try {
    for (const tool of ["phone_tap", "phone_type", "phone_swipe", "phone_key", "phone_open_app", "phone_task"])
      await assert.rejects(link.run(tool, { goal: "x", index: 1, text: "a", direction: "up", key: "back", app: "maps" }), /middle of a phone job \("order more coffee filters"\).*phone_stop/s, tool);
    assert.match(await link.run("phone_stop", {}), /Nothing was running|Stopped/);
  } finally { link._setBg(null); }
});
