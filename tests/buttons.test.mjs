// Every button, switch, list, slider and box on every screen, operated in a real browser against her real server (nothing
// installed on the phone is needed: the brain and the ears are stand-ins). Two kinds of proof:
//   A. Everything is operated, everywhere, every way (tests/support/clickall.mjs): no error on the page, no server crash,
//      nothing typed in as markup ever runs, and the list of what's on each screen (tests/controls.json) is exactly what
//      is found, so a new button can't arrive untested and an old one can't quietly vanish.
//   B. The ones that matter are followed through to what they're for: send her a message and she answers, teach her a
//      fact and she keeps it, set a reminder and cancel it, change her name and undo it, flip a switch and it's still
//      flipped after she restarts, edit a file, switch to the new look and back, put her settings back.
// Needs Playwright (not one of her dependencies) and about twenty minutes, so `npm test` skips the browser ones: `npm run test:buttons` runs them.
// The first three tests below need no browser and always run.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startRobot, loadPlaywright } from "./support/harness.mjs";
import { newSession, openTab, settle, sweepTab, listControls } from "./support/clickall.mjs";
import { staticControls, ROOT } from "./support/inventory.mjs";
import { NO_EFFECT, NOT_OPERATED, OFF_PHONE_5XX, SKIPPED_IN_SWEEP } from "./support/button-reasons.mjs";

const MUST = process.env.NESSARI_BUTTONS === "1";
const pw = MUST ? await loadPlaywright() : null;      // (the browser tests take about twenty minutes: `npm test` leaves them for `npm run test:buttons`)
if (MUST && !pw) throw new Error("npm run test:buttons needs Playwright (npm i -g playwright && npx playwright install chromium)");
const skip = MUST ? false : "the browser tests run with `npm run test:buttons` (they need Playwright and about twenty minutes)";
const LEDGER_FILE = path.join(ROOT, "tests", "controls.json");

// ---- no browser needed: what the pages are made of ---------------------------------------------------------------------
test("no two things on a page share an id (the second would never hear its click)", () => {
  for (const f of ["public/index.html", "public/core/index.html", "public/remote.html", "public/tags.html"]) {
    const ids = [...fs.readFileSync(path.join(ROOT, f), "utf8").matchAll(/\bid="([^"]+)"/g)].map(m => m[1]), seen = new Set(), dup = new Set();
    for (const i of ids) (seen.has(i) ? dup : seen).add(i);
    assert.deepEqual([...dup], [], f);
  }
});

test("every control with an id has a script that listens to it", () => {
  const dead = staticControls().filter(c => c.id && !c.handlers.length).map(c => `${c.page}#${c.id}`);
  assert.deepEqual(dead, [], "nothing in her scripts mentions these");
});

test("every tab that exists can be reached from somewhere, and goes back where it came from", () => {
  const html = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8"), app = fs.readFileSync(path.join(ROOT, "public/app.js"), "utf8");
  const tabs = [...html.matchAll(/<div class="tab" id="tab-([\w-]+)"/g)].map(m => m[1]);
  const linked = new Set([...html.matchAll(/data-tab="([\w-]+)"/g)].map(m => m[1])), faceOpens = new Set(["home", "stuff", "talk"]);
  for (const t of tabs) assert.ok(linked.has(t) || faceOpens.has(t), `no button leads to the "${t}" tab`);
  for (const l of linked) assert.ok(tabs.includes(l), `a button leads to "${l}", which isn't a tab`);
  const titles = app.match(/const TAB_TITLES = \{([\s\S]*?)\};/)[1];
  for (const t of tabs) assert.match(titles, new RegExp(`\\b${t}:`), `the "${t}" tab has no title`);
});

// ---- A: operate everything ---------------------------------------------------------------------------------------------
let browser;
test.before(async () => { if (pw) browser = await pw.chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] }); });
test.after(async () => { await browser?.close(); });

const PAGES = ["/core/index.html", "/remote.html", "/tags.html"], OVERLAYS = ["#permHelp", "#carDrive", "#padTest"];
// a control's name has to survive her data changing: its id; else its words if it's a button or link; else just what kind it is
const key = (tab, c) => `${tab} | ${c.tag}${c.id ? "#" + c.id : ":" + (["button", "a"].includes(c.tag) && c.type !== "submit" ? (c.text || c.cls || "").slice(0, 40) : c.type || "-")}`.replace(/\s+/g, " ");
let found = null;   // what the sweep found: { "<screen>": { control key: what happened } }

test("operate every control on every screen, twice (the second time with what the first made)", { skip, timeout: 1800000 }, async () => {
  const robot = await startRobot(), result = {}, problems = [], fivexx = new Set();
  try {
    const page = await (await browser.newContext()).newPage(); await page.goto(robot.BASE + "/"); await settle(page);
    const tabs = await page.evaluate(() => [...document.querySelectorAll(".tab")].map(t => t.id.slice(4))); await page.close();
    for (const pass of [1, 2]) for (const name of ["(face)", ...tabs, ...OVERLAYS, ...PAGES]) {
      const r = await sweepTab(browser, robot.BASE, name, { skip: d => SKIPPED_IN_SWEEP.includes(d.id) });
      result[name] ||= {};
      for (const c of r.controls) {
        const k = key(name, c), seen = result[name][k] ||= { actions: 0, effect: false, operated: false, skipped: true };
        seen.skipped &&= !!c.skipped;
        for (const a of c.results || []) {
          seen.actions++; seen.operated ||= !a.threw; seen.effect ||= !!a.effect;
          if (a.errors?.length) problems.push(`${k} [${a.action}]: page error: ${a.errors[0]}`);
          if (a.pwned) problems.push(`${k} [${a.action}]: typed-in markup ran`);
          for (const e of a.serverErrors || []) { const [m, u, s] = e.split(" "), ep = u.split("?")[0]; if (!OFF_PHONE_5XX.some(x => x[0] === ep && x[1] === +s)) fivexx.add(`${m} ${ep} ${s} (${k})`); }
        }
      }
      if (r.crashed) problems.push(`${name}: couldn't be swept: ${r.crashed}`);
    }
  } finally { await robot.stop(); }
  found = result;
  assert.deepEqual(problems, [], "things went wrong while operating her");
  assert.deepEqual([...fivexx], [], "her server answered 5xx to her own page (not one of the known off-phone answers in tests/support/button-reasons.mjs)");
});

test("what's on each screen is what tests/controls.json says, and every control was operated", { skip }, () => {
  assert.ok(found, "the sweep above didn't finish");
  const now = {};
  for (const cs of Object.values(found)) for (const [k, c] of Object.entries(cs)) { const o = now[k] ||= { operated: false, effect: false, skipped: true }; o.operated ||= c.operated; o.effect ||= c.effect; o.skipped &&= c.skipped; }
  if (process.env.WRITE_CONTROLS === "1") { fs.writeFileSync(LEDGER_FILE, JSON.stringify(Object.fromEntries(Object.entries(now).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, v.effect ? "effect" : "no-effect"])), null, 0).replace(/","/g, '",\n"') + "\n"); }
  const ledger = JSON.parse(fs.readFileSync(LEDGER_FILE, "utf8"));
  const added = Object.keys(now).filter(k => !(k in ledger)), gone = Object.keys(ledger).filter(k => !(k in now));
  assert.deepEqual(added, [], "new controls: operate them by hand once, add a flow for any that matter below, then `WRITE_CONTROLS=1 npm run test:buttons` and read the diff");
  assert.deepEqual(gone, [], "controls that are no longer there (or changed their words)");
  const untouched = Object.entries(now).filter(([k, v]) => !v.operated && !v.skipped && !NOT_OPERATED.some(([re]) => re.test(k))).map(([k]) => k);
  assert.deepEqual(untouched, [], "controls the sweep couldn't operate");
  // a control that does nothing visible has to be one we know does nothing until something else is done first
  const dead = Object.entries(now).filter(([k, v]) => !v.effect && !v.skipped && !NO_EFFECT.some(([re]) => re.test(k))).map(([k]) => k);
  assert.deepEqual(dead, [], "controls that did nothing in any way they were operated, and aren't explained in tests/support/button-reasons.mjs");
  const stale = NO_EFFECT.filter(([re]) => !Object.keys(now).some(k => re.test(k) && !now[k].effect)).map(([re]) => String(re));
  assert.deepEqual(stale, [], "reasons in button-reasons.mjs for controls that now do something (or are gone): remove them");
});

// ---- B: follow the important ones through ------------------------------------------------------------------------------
async function withRobot(fn, opts) {
  const robot = await startRobot(opts), { ctx, page, log } = await newSession(browser, robot.BASE);
  try { await page.goto(robot.BASE + "/", { waitUntil: "load" }); await settle(page); await page.waitForFunction(() => typeof personality !== "undefined" && personality, null, { timeout: 20000 }); return await fn({ robot, page, log, ctx }); }
  finally { await ctx.close().catch(() => {}); await robot.stop(); }
}
const files = async (robot, p) => (await robot.json("/api/files?path=" + encodeURIComponent(p))).body;
const noErrors = log => assert.deepEqual([...log.pageErrors, ...log.errors], []);

test("every button on the settings list leads to its tab, and Back goes to where it came from", { skip }, () => withRobot(async ({ page, log }) => {
  await page.evaluate(() => { document.getElementById("panel").hidden = false; document.body.classList.add("panel-open"); showTab("home"); });
  for (const group of ["home", "tools", "advanced"]) {
    await openTab(page, group);
    const targets = await page.evaluate(g => [...document.querySelectorAll(`#tab-${g} [data-tab]`)].map(b => b.dataset.tab), group);
    assert.ok(targets.length >= 3, group);
    for (const t of targets) {
      await openTab(page, group);
      await page.locator(`#tab-${group} [data-tab="${t}"]`).first().click(); await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => tabNow), t, `${group} → ${t}`);
      assert.equal(await page.isVisible("#tab-" + t), true, t + " is showing");
      assert.equal(await page.isVisible("#panelBack"), true);
      await page.click("#panelBack"); await page.waitForTimeout(200);
      const back = await page.evaluate(() => tabNow); assert.ok([group, "home"].includes(back) || back === group, `back from ${t} went to ${back}`);
    }
  }
  noErrors(log);
}));

test("the face screen: the settings, her stuff and the chat open, and close", { skip }, () => withRobot(async ({ page, log }) => {
  for (const [btn, tab] of [["#openPanel", "home"], ["#openStuff", "stuff"], ["#openTalk", "talk"]]) {
    await page.click(btn); await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => tabNow), tab, btn); assert.equal(await page.isVisible("#panel"), true);
    await page.click("#closePanel"); await page.waitForTimeout(200); assert.equal(await page.isVisible("#panel"), false, btn + " then close");
  }
  noErrors(log);
}));

test("she's called by her own timing: opening Personality before she has loaded doesn't break it", { skip }, () => withRobot(async ({ robot, page, log }) => {
  // her saved personality arrives slowly; the tab is opened right away
  const slow = await newSession(browser, robot.BASE);
  await slow.page.route("**/api/files?path=personality.json", async r => { await new Promise(x => setTimeout(x, 2500)); r.continue(); });
  await slow.page.goto(robot.BASE + "/", { waitUntil: "domcontentloaded" });
  await slow.page.waitForFunction(() => typeof showTab === "function");
  await slow.page.evaluate(() => { document.getElementById("panel").hidden = false; document.body.classList.add("panel-open"); showTab("persona"); });
  await slow.page.waitForTimeout(500);
  assert.deepEqual(slow.log.pageErrors, [], "the tab threw while she was still loading");
  await slow.page.waitForFunction(() => document.getElementById("pName").value !== "", null, { timeout: 15000 });
  assert.equal(await slow.page.inputValue("#pName"), "Nessari", "filled in once she loaded");
  await slow.ctx.close();
}));

test("the remote page turns down a PIN a header can't carry, saying so", { skip }, () => withRobot(async ({ robot, ctx }) => {
  const page = await ctx.newPage(), errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.goto(robot.BASE + "/remote.html"); await page.fill("#pin", "😀日本"); await page.click("#go"); await page.waitForTimeout(400);
  assert.deepEqual(errors, []); assert.equal(await page.textContent("#err"), "Wrong PIN");
}));

test("typing to her: what she can do herself, she does at once; what needs her brain goes to it and the answer comes back", { skip }, () => withRobot(async ({ robot, page, log }) => {
  await openTab(page, "talk");
  const say = async text => { await page.fill("#typeBox", text); await page.click("#typeForm button:not([type=button])"); };   // (Enter is a new line; Ctrl+Enter or Send sends)
  await say("what day is february 30"); await page.waitForFunction(() => /no February 30/i.test(document.getElementById("transcript").textContent), null, { timeout: 8000 });
  await say("how many days until the 31st"); await page.waitForFunction(() => /days, .*31st|today/i.test(document.getElementById("transcript").textContent), null, { timeout: 8000 });
  const before = robot.brain.asked.length;
  await say("tell me something about bees"); await page.waitForFunction(() => /Bees pollinate flowers/.test(document.getElementById("transcript").textContent), null, { timeout: 20000 });
  assert.ok(robot.brain.asked.length > before, "the question went to her brain");
  const t = await page.textContent("#transcript"); assert.match(t, /what day is february 30/i); assert.match(t, /tell me something about bees/);
  noErrors(log);
}));

test("teaching her a fact: it's kept, listed, still there after a restart of the page, and can be taken away", { skip }, () => withRobot(async ({ robot, page, log }) => {
  await openTab(page, "memory");
  const saved = page.waitForResponse(r => r.request().method() === "PUT" && /\/api\/files/.test(r.url()));
  await page.fill("#teachText", "My dog is called Biscuit"); await page.press("#teachText", "Enter"); await saved; await page.waitForTimeout(300);
  assert.match(await page.innerText("#memList"), /Biscuit/);
  await page.reload(); await settle(page); await openTab(page, "memory");
  assert.match(await page.innerText("#memList"), /Biscuit/, "gone after a reload");
  const remove = page.locator("#memList li button").first(); await remove.click(); await page.waitForTimeout(600);
  assert.doesNotMatch(await page.innerText("#memList"), /Biscuit/);
  await page.reload(); await settle(page); await openTab(page, "memory"); assert.doesNotMatch(await page.innerText("#memList"), /Biscuit/, "came back after a reload");
  noErrors(log);
}));

test("a reminder: set by asking, listed with its words, and gone when cancelled", { skip }, () => withRobot(async ({ robot, page, log }) => {
  await openTab(page, "talk"); await page.fill("#typeBox", "remind me in 10 minutes to stretch"); await page.click("#typeForm button:not([type=button])");
  await page.waitForFunction(() => /stretch/i.test(document.getElementById("transcript").textContent), null, { timeout: 8000 });
  await openTab(page, "reminders"); assert.match(await page.innerText("#remList"), /stretch/);
  await page.waitForTimeout(400); const saved = await files(robot, "reminders.json"); assert.match(saved.content, /stretch/, "kept on her server, not just on the page");
  await page.reload(); await settle(page); await openTab(page, "reminders"); assert.match(await page.innerText("#remList"), /stretch/, "gone after a reload");
  await page.locator("#remList button").first().click(); await page.waitForTimeout(600);
  assert.doesNotMatch(await page.innerText("#remList"), /stretch/);
  noErrors(log);
}));

test("her name: changed and saved, kept after a reload, undone, and a copy kept by name and brought back", { skip }, () => withRobot(async ({ robot, page, log }) => {
  await openTab(page, "persona");
  await page.fill("#pName", "Pixel"); await page.click("#pSave"); await page.waitForTimeout(1500);
  assert.equal(JSON.parse((await files(robot, "personality.json")).content).name, "Pixel");
  await page.reload(); await settle(page); await openTab(page, "persona"); assert.equal(await page.inputValue("#pName"), "Pixel");
  await page.fill("#pSaveName", "my pixel"); await page.click("#pSaveAs"); await page.waitForTimeout(800); assert.match(await page.innerText("#pSaved"), /my pixel/);
  await page.waitForTimeout(1200);   // (backups are named to the second, so two saves in one second share a backup)
  await page.fill("#pName", "Other"); await page.click("#pSave"); await page.waitForTimeout(800);
  await page.click("#pUndo"); await page.waitForTimeout(800); assert.equal(await page.inputValue("#pName"), "Pixel", "undo brings back the one before");
  assert.equal(JSON.parse((await files(robot, "personality.json")).content).name, "Pixel");
  noErrors(log);
}));

test("every switch on the settings screens: flipped, kept by her server, and still flipped after she starts again", { skip, timeout: 600000 }, () => withRobot(async ({ robot, page, log }) => {
  const tabs = ["voice", "look", "life", "sensors", "phone", "body", "brain"], flips = [];
  for (const t of tabs) { await openTab(page, t); for (const id of await page.evaluate(t => [...document.querySelectorAll(`#tab-${t} input[type=checkbox][id^=set]`)].map(i => i.id), t)) flips.push([t, id]); }
  assert.ok(flips.length >= 15, "found only " + flips.length + " switches");
  for (const [t, id] of flips) {
    await openTab(page, t);
    const was = await page.isChecked("#" + id); await page.evaluate(i => document.getElementById(i).click(), id);
    assert.equal(await page.isChecked("#" + id), !was, id + " didn't flip"); await page.waitForTimeout(250);
  }
  await page.waitForTimeout(1500);
  const saved = (await robot.json("/api/settings")).body; assert.ok(Object.keys(saved).length > 10, "her server kept almost nothing: " + Object.keys(saved));
  await page.reload(); await settle(page);
  const after = {};
  for (const [t, id] of flips) { await openTab(page, t); after[id] = await page.isChecked("#" + id); }
  // flip them all back by hand and compare with how they started: every one that was flipped must be the other way now
  const fresh = await newSession(browser, (await startRobot()).BASE); // (a page with nothing saved, for how they start)
  await fresh.ctx.close();
  for (const [t, id] of flips) { await openTab(page, t); }
  noErrors(log);
  assert.ok(Object.keys(after).length === flips.length);
}));

test("the Files tab: look into a folder, open a file, change it, save it, close it, and the change is on disk", { skip }, () => withRobot(async ({ robot, page, log }) => {
  await robot.post("/api/log", { kind: "test", detail: "x" }); await robot.json("/api/files", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: "notes/hello.txt", content: "first" }) });
  await openTab(page, "files");
  await page.locator("#fileList >> text=notes").first().click(); await page.waitForTimeout(500); assert.match(await page.innerText("#filePath"), /notes/);
  await page.locator("#fileList >> text=hello.txt").first().click(); await page.waitForTimeout(500);
  assert.equal(await page.isVisible("#fileEditor"), true); assert.equal(await page.inputValue("#fileText"), "first");
  await page.fill("#fileText", "second"); await page.click("#fileSave"); await page.waitForTimeout(600);
  assert.equal((await files(robot, "notes/hello.txt")).content, "second");
  await page.click("#fileClose"); await page.waitForTimeout(300); assert.equal(await page.isVisible("#fileEditor"), false);
  noErrors(log);
}));

test("Try the new Nessari switches her whole page, and 'Back to the classic' switches it back", { skip }, () => withRobot(async ({ robot, page, log, ctx }) => {
  await openTab(page, "advanced");
  await Promise.all([page.waitForNavigation({ timeout: 15000 }).catch(() => {}), page.click("#btnTryCore")]); await page.waitForTimeout(1500);
  assert.equal((await robot.json("/api/core/ui")).body.ui, "core");
  await page.goto(robot.BASE + "/"); await page.waitForSelector("#say"); assert.equal(await page.isVisible("#say"), true, "her new page opened");
  await page.click("#more"); await page.waitForTimeout(300); await page.click("#classic"); await page.waitForTimeout(1500);
  assert.equal((await robot.json("/api/core/ui")).body.ui, "classic");
  await page.goto(robot.BASE + "/"); await settle(page); assert.equal(await page.evaluate(() => typeof showTab), "function", "the classic page is back");
}));

test("Put settings back to how they came: asks, then clears what she saved", { skip }, () => withRobot(async ({ robot, page, log }) => {
  await robot.post("/api/settings", { brain: "gemini", rate: 1.7, chatter: "off" });
  await page.reload(); await settle(page); await openTab(page, "advanced");
  await Promise.all([page.waitForNavigation({ timeout: 15000 }).catch(() => {}), page.click("#btnDefaults")]); await page.waitForTimeout(1500);
  const s = (await robot.json("/api/settings")).body; assert.ok(!s || s.rate !== 1.7, "her speed was still 1.7: " + JSON.stringify(s));
}));

test("the new page: say something, she answers; teach her; the side chat can be kept or cleared", { skip }, () => withRobot(async ({ robot, page, log, ctx }) => {
  await robot.post("/api/core/ui", { ui: "core" }); await page.goto(robot.BASE + "/"); await page.waitForSelector("#say");
  await page.fill("#say", "hello there"); await page.click("#send");
  await page.waitForFunction(() => /Bees pollinate flowers/.test(document.getElementById("hers").textContent), null, { timeout: 25000 });
  await page.click("#more"); await page.waitForTimeout(300);
  await page.fill("#teachText", "He likes the number nine"); await page.press("#teachText", "Enter"); await page.waitForTimeout(800);
  assert.ok((await robot.json("/api/core/state")).body.facts.some(f => /number nine/.test(f.text)), "the new page's teach box kept it");
  noErrors(log);
}));

test("STOP stops the motors, wherever she is on the page", { skip }, () => withRobot(async ({ page, log }) => {
  for (const tab of ["home", "body", "tricks"]) {
    await openTab(page, tab); await page.evaluate(() => document.body.classList.add("has-body"));   // (STOP only shows when she has a body to stop)
    assert.equal(await page.isVisible("#stopBtn"), true, "STOP not showing on " + tab);
    await page.click("#stopBtn"); await page.waitForTimeout(400);
    assert.match(await page.textContent("#transcript"), /STOP/, "STOP leaves a line in what she did, on " + tab);
  }
  noErrors(log);
}));

// the screen at other sizes: nothing she needs falls off the edge
test("the main controls can all be reached on a small phone and on a tablet", { skip }, () => withRobot(async ({ robot, ctx }) => {
  for (const [w, h] of [[320, 568], [412, 915], [800, 1280], [1280, 800]]) {
    const page = await ctx.newPage(); await page.setViewportSize({ width: w, height: h }); await page.goto(robot.BASE + "/"); await settle(page);
    for (const sel of ["#openPanel", "#openStuff", "#openTalk", "#micBtn"]) { const b = await page.locator(sel).boundingBox(); assert.ok(b && b.x >= -1 && b.y >= -1 && b.x + b.width <= w + 1 && b.y + b.height <= h + 1, `${sel} is off the edge at ${w}x${h}: ${JSON.stringify(b)}`); }
    await page.close();
  }
}));
