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
function run(app) {
  const body = el(), head = el(), before = [];
  const ctx = { document: { createElement: el, head, body, addEventListener() {}, hidden: false }, localStorage: { getItem: () => null, setItem() {} },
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
