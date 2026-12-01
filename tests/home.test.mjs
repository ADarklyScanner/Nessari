// Her home screen (public/home.js): run against a pretend page and a pretend Android app.
// "open YouTube" opens it straight away, a name that fits two apps is left to her, "show my apps" opens the drawer,
// Back closes the drawer before anything else, and in a browser (no app) nothing happens at all.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const src = fs.readFileSync(new URL("../public/home.js", import.meta.url), "utf8");
function el() {
  const e = { hidden: false, textContent: "", value: "", dataset: {}, style: {}, children: [], on: {},
    set innerHTML(_) {}, setAttribute() {}, blur() {}, append(...k) { e.children.push(...k); }, replaceWith() {},
    addEventListener(ev, f) { (e.on[ev] ||= []).push(f); }, querySelector: s => (e.q[s] ||= el()), q: {} };
  return e;
}
function run(app, saved = {}) {
  const body = el(), head = el(), before = [];
  const ctx = { document: { createElement: el, head, body, addEventListener() {}, hidden: false }, localStorage: { getItem: k => k in saved ? saved[k] : null, setItem() {} },
    IntersectionObserver: class { observe() {} unobserve() {} }, Image: class {}, setTimeout, clearTimeout, setInterval, clearInterval, Quick: { before }, NessariApp: app };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
  return { ctx, before, head, drawer: () => body.children.find(c => c.id === "drawer") };
}
const APPS = [{ pkg: "com.google.android.youtube", cls: "Y", label: "YouTube" }, { pkg: "a.music", cls: "M", label: "YouTube Music" },
  { pkg: "com.spotify.music", cls: "S", label: "Spotify" }, { pkg: "x.cam1", cls: "C", label: "Camera" }, { pkg: "x.cam2", cls: "D", label: "Camera Pro" }];

test("open an app by name, only when it's clear which", async () => {
  const opened = [];
  const { before, drawer, ctx } = run({ apps: () => JSON.stringify(APPS), isHome: () => true, openApp: (p, c) => opened.push(p), appIcon: () => "", appSettings() {}, chooseHome() {} });
  const say = t => before[0](t, t.toLowerCase());
  assert.equal(await say("open YouTube"), "Opening YouTube.");
  assert.equal(await say("launch spot"), "Opening Spotify.");
  assert.equal(await say("open camera"), "Opening Camera.", "an exact name wins over a longer one");
  assert.equal(await say("open cam"), null, "two apps start with cam: left to her");
  assert.equal(await say("open the front door"), null);
  assert.deepEqual(opened, ["com.google.android.youtube", "com.spotify.music", "x.cam1"]);
  assert.equal(await say("show my apps"), "Here are your apps.");
  assert.equal(drawer().hidden, false);
  let classicBack = 0; ctx.onAppBack = () => { classicBack++; return true; };   // (her screen sets its own Back afterwards)
  assert.equal(ctx.onAppBack(), true); assert.equal(drawer().hidden, true, "Back closes the drawer first");
  assert.equal(classicBack, 0);
  assert.equal(ctx.onAppBack(), true); assert.equal(classicBack, 1, "then her screen's own Back");
});

test("in a browser, or her older app, nothing changes", () => {
  const { before, drawer } = run(undefined);
  assert.equal(before.length, 0); assert.equal(drawer(), undefined);
  const old = run({ startHer() {} });
  assert.equal(old.before.length, 0);
});

test("the drawer's two offers go once he's said yes, also when he comes back from settings", async () => {
  let home = false, pip = false;
  const { before, drawer, head, ctx } = run({ apps: () => "[]", isHome: () => home, pipAllowed: () => pip, openApp() {}, appIcon: () => "", appSettings() {}, chooseHome() {}, allowPip() {} });
  assert.match(head.children[0].textContent, /#drawer \.hint\[hidden\]\{display:none\}/, "hidden really hides (the hint's own display:flex used to win)");
  await before[0]("show my apps", "show my apps");
  const d = drawer(), homeHint = d.q[".hint"], pipHint = d.q[".hint.pip"];
  assert.equal(homeHint.hidden, false); assert.equal(pipHint.hidden, false);
  home = true; pip = true;                                        // (he said yes in Android's settings and came back)
  await new Promise(r => setTimeout(r, 2300));
  assert.equal(homeHint.hidden, true); assert.equal(pipHint.hidden, true);
  ctx.onAppBack();
});

test("v2.23: Hers 6 across, Most used 4, All apps 5; Samsung's Gallery kept out; × closes, 🔔 opens her notifications", async () => {
  const apps = [{ pkg: "com.sec.android.gallery3d", cls: "G", label: "Gallery" }, { pkg: "org.fossify.gallery", cls: "F", label: "Gallery" },
    { pkg: "app.organicmaps", cls: "O", label: "Organic Maps" }, ...APPS];
  const { before, drawer, ctx } = run({ apps: () => JSON.stringify(apps), isHome: () => true, openApp() {}, appIcon: () => "", appSettings() {}, chooseHome() {} });
  let notes = 0; ctx.Hers = { notes: () => notes++ };
  await before[0]("show my apps", "show my apps");
  const d = drawer(), list = d.q[".list"];
  const grids = list.children.filter(c => /grid/.test(c.className)), heads = list.children.filter(c => !/grid/.test(c.className || "")).map(h => h.textContent);
  assert.deepEqual(heads, ["Hers", "All apps"]);
  assert.equal(grids[0].className, "grid hers"); assert.equal(grids[1].className, "grid");
  const labels = grids[1].children.map(b => b.children.find(c => c.textContent)?.textContent);
  assert.ok(labels.includes("Gallery"), "Fossify's is just Gallery"); assert.ok(!labels.some(l => /Samsung/.test(l)));
  assert.equal(labels.filter(l => l === "Gallery").length, 1); assert.ok(!labels.includes("Organic Maps"));
  assert.equal(await before[0]("open gallery", "open gallery"), "Opening Gallery.");
  await before[0]("show my apps", "show my apps");
  d.q[".x.close"].onclick(); assert.equal(d.hidden, true, "× closes the drawer");
  await before[0]("show my apps", "show my apps");
  d.q['[data-go="notes"]'].onclick(); assert.equal(notes, 1, "🔔 opens her notification panel"); assert.equal(d.hidden, true);
  const css = run({ apps: () => "[]", openApp() {}, appIcon: () => "" }).head.children[0].textContent;
  assert.match(css, /\.grid\{display:grid;grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/); assert.match(css, /\.grid\.hers\{grid-template-columns:repeat\(6,minmax\(0,1fr\)\)\}/);
  assert.match(css, /\.grid\.most\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)\}/);
  assert.match(src, /\.slice\(0, 4\);\s*section\(most\.length \? "Most used" : "", most, "most"\)/);
  assert.doesNotMatch(src, /data-go="recents"/); assert.doesNotMatch(src, /className = "more"/);
  assert.match(src, /"Show the apps behind hers"/); assert.match(src, /"Her icon style"/); assert.match(src, /textContent = "App menu"/);
});

test("v2.24: the drawer never scrolls sideways, and Samsung's Gallery stays out even with the apps behind hers shown", async () => {
  const css = run({ apps: () => "[]", openApp() {}, appIcon: () => "" }).head.children[0].textContent;
  assert.doesNotMatch(css, /repeat\(\d,1fr\)/, "a plain 1fr column grows to its longest label and pushes the row off the screen");
  assert.match(css, /#drawer \.list\{[^}]*overflow-x:hidden/); assert.match(css, /#drawer\{[^}]*overflow-x:hidden/);
  assert.match(css, /#drawer \.app\{min-width:0/); assert.match(css, /#drawer \.app em\{[^}]*width:100%[^}]*text-overflow:ellipsis/);
  const apps = [{ pkg: "com.sec.android.gallery3d", cls: "G", label: "Gallery" }, { pkg: "org.fossify.gallery", cls: "F", label: "Gallery" },
    { pkg: "app.organicmaps", cls: "O", label: "Organic Maps" }, ...APPS];
  const { before, drawer, ctx } = run({ apps: () => JSON.stringify(apps), isHome: () => true, openApp() {}, appIcon: () => "", appSettings() {}, chooseHome() {} },
    { "nessari.home.showAll": "true" });
  await before[0]("show my apps", "show my apps");
  const grids = drawer().q[".list"].children.filter(c => /grid/.test(c.className));
  const labels = grids[grids.length - 1].children.map(b => b.children.find(c => c.textContent)?.textContent);
  assert.ok(labels.includes("Organic Maps"), "the switch still shows the apps behind hers");
  assert.equal(labels.filter(l => /^Gallery/.test(l)).length, 1); assert.ok(labels.includes("Gallery")); assert.ok(!labels.some(l => /Samsung|Fossify/.test(l)));
  ctx.onAppBack();
});

test("v2.25: a phone step she finished from her chat leaves the card, and the card goes when nothing is left", async () => {
  const her = () => JSON.stringify({ assistant: true, notes: true, tts: true, keys: true, wallpaper: true });
  const app = { apps: () => "[]", isHome: () => true, her, openApp() {}, appIcon: () => "", appSettings() {}, chooseHome() {}, openSetting() {} };
  const open = async saved => { const r = run(app, saved); r.ctx.Hers = { tones() {}, lock() {} }; r.ctx.fetch = async () => { throw new Error("offline"); };
    await r.before[0]("show my apps", "show my apps"); const s = r.drawer().q[".setup"]; r.ctx.onAppBack(); return s; };
  const left = await open({ "nessari.home.tonesAsked": "true", "nessari.home.lockAsked": "true" });
  assert.equal(left.hidden, true, "nothing left: the whole card goes");
  const tones = await open({ "nessari.home.lockSet": "true" });
  assert.equal(tones.hidden, false); assert.match(tones.q["summary"].textContent, /\(1 left\)/);
  const done = await open({ "nessari.home.tonesSet": "true", "nessari.home.lockSet": "true" });
  assert.equal(done.hidden, true, "her \"Done\" for the tones and the lock screen counts");
  assert.match(fs.readFileSync(new URL("../public/hers.js", import.meta.url), "utf8"), /if \(\/\^Done\/\.test\(s\)\) window\.Home\?\.mark\?\.\("tonesSet"\)/);
});
