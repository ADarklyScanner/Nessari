// Opens her page in a real browser and operates every control on it: every button is clicked, every switch flipped
// both ways, every list given each of its choices, every slider moved to both ends and the middle, every box typed in
// (plain text, a very long line, markup, and an emoji). For each one it records what happened: what changed on the
// page, what went to her server and what came back, what was saved, any error. Used by buttons.test.mjs and by
// build-map.mjs; it knows nothing about what any control is for, so it can't miss a new one.

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const WEIRD = ["test 123", "x".repeat(5000), "<img src=x onerror=window.__pwned=1>\"'`${}", "😀 ünï 日本語 \u202e rtl"];
const CONTROL = "button, input, select, textarea, summary, [role=button], [role=switch], [role=tab], a[href], [onclick]";

export const INSTALL = () => {
  window.__mut = 0; window.__dialogs = 0; window.__opened = [];
  const go = () => new MutationObserver(m => { window.__mut += m.length; }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  document.documentElement ? go() : document.addEventListener("DOMContentLoaded", go);
  window.open = u => { window.__opened.push(String(u)); return null; };
  // things she can do that leave no mark on the page or her server: make a sound, speak, buzz, copy, go full screen
  window.__fx = 0;
  const count = (o, k) => { try { const f = o[k]; if (typeof f === "function") o[k] = function (...a) { window.__fx++; return f.apply(this, a); }; } catch {} };
  try { count(window.AudioScheduledSourceNode.prototype, "start"); } catch {}
  try { count(window.AudioBufferSourceNode.prototype, "start"); } catch {}
  try { count(window.HTMLMediaElement.prototype, "play"); } catch {}
  try { count(window.speechSynthesis, "speak"); } catch {}
  try { count(navigator, "vibrate"); } catch {}
  try { count(navigator.clipboard, "writeText"); } catch {}
  try { count(window.Element.prototype, "requestFullscreen"); } catch {}
  try { count(window.HTMLCanvasElement.prototype, "toBlob"); } catch {}
  try { const N = window.Notification; if (N) window.Notification = new Proxy(N, { construct(t, a) { window.__fx++; return new t(...a); } }); } catch {}
};

export async function newSession(browser, base, { width = 412, height = 915 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, permissions: ["camera", "microphone", "geolocation", "notifications"], geolocation: { latitude: 39.5, longitude: -119.8 }, acceptDownloads: true });
  await ctx.addInitScript(INSTALL);
  const page = await ctx.newPage();
  const log = { errors: [], pageErrors: [], requests: [], dialogs: [], downloads: 0, navigations: 0, notFound: [] };
  page.on("pageerror", e => log.pageErrors.push(String(e.message || e).slice(0, 300)));
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) log.errors.push(m.text().slice(0, 300)); });
  page.on("dialog", d => { log.dialogs.push(d.type() + ": " + d.message().slice(0, 80)); d.accept(d.type() === "prompt" ? "test" : undefined).catch(() => {}); });
  page.on("download", () => { log.downloads++; });
  page.on("framenavigated", f => { if (f === page.mainFrame()) log.navigations++; });
  page.on("response", r => { const u = new URL(r.url()); if (u.origin === base) { log.requests.push({ m: r.request().method(), url: u.pathname + (u.search ? u.search.slice(0, 60) : ""), status: r.status() }); if (r.status() === 404 && !u.pathname.startsWith("/api/files") && !u.pathname.startsWith("/vendor/")) log.notFound.push(u.pathname); } });
  // The one route that would run a real updater is answered by the test itself; routes.test.mjs covers the real one with a fake helper.
  await page.route("**/api/update", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, note: "(answered by the test)" }) }));
  return { ctx, page, log };
}

// wait until the page has defined her functions and stopped asking her server for things
export async function settle(page, quietMs = 700) {
  await page.waitForFunction(() => typeof showTab === "function", null, { timeout: 30000 });
  let last = -1;
  for (let i = 0; i < 40; i++) { const n = await page.evaluate(() => performance.getEntriesByType("resource").length); if (n === last) break; last = n; await page.waitForTimeout(quietMs); }
}

// reveal: also un-hide what her page keeps hidden inside the tab until something calls for it (a picture preview, the
// Android settings box, the agent box), so that its controls can be operated too
export async function openTab(page, name, { reveal = false } = {}) {
  await page.waitForFunction(() => typeof showTab === "function", null, { timeout: 15000 });
  await page.evaluate(n => { document.getElementById("panel").hidden = false; document.body.classList.add("panel-open"); showTab(n); }, name);
  await page.waitForTimeout(250);
  // (the file editor stays hidden: it's for an open file, which the Files flow test does)
  await page.evaluate(([n, r]) => { const t = document.getElementById("tab-" + n); t?.querySelectorAll("details").forEach(d => { d.open = true; }); if (r) t?.querySelectorAll("[hidden]").forEach(e => { if (e.id !== "fileEditor") e.hidden = false; }); }, [name, reveal]);
  // some tabs fill themselves in from her server after they open: wait for that to finish
  let last = -1; for (let i = 0; i < 12; i++) { const n = await page.evaluate(() => performance.getEntriesByType("resource").length); if (n === last) break; last = n; await page.waitForTimeout(250); }
}

const describe = el => {
  const pathOf = n => { const parts = []; while (n && n.nodeType === 1 && n !== document.body) { const sib = [...n.parentElement.children].filter(x => x.tagName === n.tagName); parts.unshift(n.tagName.toLowerCase() + (sib.length > 1 ? `:nth-of-type(${sib.indexOf(n) + 1})` : "")); n = n.parentElement; } return "body > " + parts.join(" > "); };
  const t = (el.innerText || el.value || el.getAttribute("aria-label") || el.getAttribute("title") || el.getAttribute("placeholder") || "").replace(/\s+/g, " ").trim().slice(0, 50);
  return { path: pathOf(el), tag: el.tagName.toLowerCase(), type: el.type || "", id: el.id || "", cls: (el.className && el.className.baseVal === undefined ? el.className : "").toString().slice(0, 40), text: t, dataTab: el.dataset?.tab || "", options: el.tagName === "SELECT" ? [...el.options].map(o => o.value) : undefined };
};

// Finds what you can see and touch inside a scope: real controls, plus anything her page made clickable in script
// (a row with an onclick, or one styled as clickable) that isn't a control of its own. Runs inside the page.
const COLLECT = (scope, CONTROL) => {
  const root = scope ? document.querySelector(scope) : document.body; if (!root) return [];
  const ok = el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return !(el.closest("[hidden]") || cs.visibility === "hidden" || cs.display === "none" || (r.width < 1 && r.height < 1) || el.disabled || el.type === "hidden" || (scope === null && el.closest("#panel"))); };
  const out = [];
  root.querySelectorAll(CONTROL).forEach(el => { if (!out.includes(el) && ok(el)) out.push(el); });
  root.querySelectorAll("*").forEach(el => {
    if (out.includes(el) || el.matches(CONTROL) || el.parentElement?.closest(CONTROL) || !ok(el)) return;
    if (typeof el.onclick === "function" || (getComputedStyle(el).cursor === "pointer" && !el.parentElement?.closest("[onclick]") && (!el.parentElement || getComputedStyle(el.parentElement).cursor !== "pointer"))) out.push(el);
  });
  return out;
};

export async function listControls(page, scope) {
  await page.evaluate(sc => (sc ? document.querySelector(sc) : document).querySelectorAll("details").forEach(d => { d.open = true; }), scope).catch(() => {});
  return page.evaluate(({ scope, CONTROL, src, collect }) => {
    const describe = eval("(" + src + ")"), COLLECT = eval("(" + collect + ")");
    return COLLECT(scope, CONTROL).map((el, i) => ({ ...describe(el), i, scripted: !el.matches(CONTROL) }));
  }, { scope, CONTROL, src: describe.toString(), collect: COLLECT.toString() });
}

async function snapshot(page, log) {
  return { mut: await page.evaluate(() => window.__mut).catch(() => 0), req: log.requests.length, dlg: log.dialogs.length, err: log.errors.length + log.pageErrors.length, nav: log.navigations, dl: log.downloads,
    store: await page.evaluate(() => { try { return JSON.stringify(localStorage); } catch { return ""; } }).catch(() => ""),
    tab: await page.evaluate(() => (typeof tabNow !== "undefined" ? tabNow : "")).catch(() => ""),
    opened: await page.evaluate(() => window.__opened.length).catch(() => 0), fx: await page.evaluate(() => window.__fx).catch(() => 0), pwned: await page.evaluate(() => !!window.__pwned).catch(() => false) };
}

async function nth(page, scope, d) {
  // re-find the same control after the page has changed: where it sits in the page first, then by id, then by its words
  const h = await page.evaluateHandle(({ scope, CONTROL, d, collect }) => {
    const all = eval("(" + collect + ")")(scope, CONTROL);
    const at = d.path && document.querySelector(d.path);
    if (at && all.includes(at) && at.tagName.toLowerCase() === d.tag) return at;
    return all.find(x => d.id && x.id === d.id) || all.find(x => x.tagName.toLowerCase() === d.tag && (x.type || "") === d.type && ((x.innerText || x.value || x.getAttribute("aria-label") || x.getAttribute("title") || x.getAttribute("placeholder") || "").replace(/\s+/g, " ").trim().slice(0, 50)) === d.text && d.text) || null;
  }, { scope, CONTROL, d, collect: COLLECT.toString() });
  return h.asElement();
}

// Operate one control every way it can be operated. Returns what happened, one entry per action.
export async function operate(page, log, scope, d) {
  const results = [];
  const run = async (action, fn) => {
    const before = await snapshot(page, log), reqFrom = log.requests.length, errFrom = log.errors.length, peFrom = log.pageErrors.length, dlgFrom = log.dialogs.length;
    let threw = "";
    try { await fn(); } catch (e) { threw = String(e.message || e).split("\n")[0].slice(0, 160); }
    await page.waitForTimeout(180);
    const after = await snapshot(page, log);
    const reqs = log.requests.slice(reqFrom).filter(r => !/^\/api\/(status|hw|phone\/controls)\b/.test(r.url));
    const res = { action, threw, dom: after.mut - before.mut, requests: reqs.map(r => `${r.m} ${r.url} ${r.status}`), saved: before.store !== after.store, tabChanged: before.tab !== after.tab ? after.tab : "", dialog: log.dialogs.slice(dlgFrom), download: after.dl - before.dl, navigated: after.nav - before.nav, opened: after.opened - before.opened, sound: after.fx - before.fx,
      errors: [...log.errors.slice(errFrom), ...log.pageErrors.slice(peFrom)], serverErrors: reqs.filter(r => r.status >= 500).map(r => `${r.m} ${r.url} ${r.status}`), pwned: after.pwned };
    res.effect = !!(res.dom || res.requests.length || res.saved || res.tabChanged || res.dialog.length || res.download || res.navigated || res.opened || res.sound);
    results.push(res);
    return res;
  };
  const el = async () => nth(page, scope, d);
  const first = await (await nth(page, scope, d))?.evaluate(n => n.value).catch(() => undefined);
  const alive = async () => { const e = await el(); if (!e) throw new Error("control went away"); return e; };
  const press = async () => { const e = await alive(); try { await e.click({ timeout: 2500 }); } catch (err) { if (!/timeout|intercept|not visible|outside/i.test(err.message)) throw err; await e.evaluate(n => n.click()); } };

  if (d.tag === "select") { for (const v of d.options || []) await run("choose " + JSON.stringify(v), async () => { await (await alive()).selectOption(v); }); }
  else if (d.type === "checkbox" || d.type === "radio" || d.tag === "input" && d.type === "switch") { await run("switch on/off", press); if (d.type === "checkbox") await run("switch back", press); }
  else if (d.type === "range") {
    for (const where of ["min", "max", "mid"]) await run("slide to " + where, async () => { await (await alive()).evaluate((n, w) => { const lo = +n.min || 0, hi = +n.max || 100; n.value = w === "min" ? lo : w === "max" ? hi : (lo + hi) / 2; n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); }, where); });
  }
  else if (d.type === "file") { await run("choose a picture", async () => { await (await alive()).setInputFiles({ name: "test.png", mimeType: "image/png", buffer: PNG }); }); }
  else if (d.type === "color") { await run("pick a colour", async () => { await (await alive()).evaluate(n => { n.value = "#12ab34"; n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); }); }); }
  else if (["text", "search", "number", "tel", "email", "url", "password", "textarea", "date", "time", "datetime-local", ""].includes(d.type) && (d.tag === "input" || d.tag === "textarea")) {
    const filler = d.type === "number" ? ["5", "-1", "99999999999", "0"] : d.type === "date" ? ["2026-02-30", "2026-12-31", "2024-02-29"] : d.type === "time" ? ["23:59", "00:00"] : d.type === "datetime-local" ? ["2026-12-31T23:59"] : WEIRD;
    for (const [n, v] of filler.entries()) await run(`type #${n + 1} (${String(v).length} chars)`, async () => { const e = await alive(); try { await e.fill(v, { timeout: 2000 }); } catch { await e.evaluate((x, val) => { x.value = val; }, v); } await e.evaluate(x => { x.dispatchEvent(new Event("input", { bubbles: true })); x.dispatchEvent(new Event("change", { bubbles: true })); }); });
    await run("press Enter in it", async () => { const e = await alive(); await e.focus().catch(() => {}); await page.keyboard.press("Enter"); });
  }
  else { await run("click", press); }
  if (first !== undefined && (d.tag === "input" || d.tag === "textarea") && !["checkbox", "radio", "file", "range", "color"].includes(d.type)) {
    const e = await nth(page, scope, d).catch(() => null);
    if (e) await e.evaluate((n, v) => { n.value = v; n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); }, first).catch(() => {});
  }
  return results;
}

// Everything on one tab (or the face screen when scope is null). Opening state is restored by loading the page afresh for each tab.
export async function sweepTab(browser, base, name, { skip = () => false } = {}) {
  const { ctx, page, log } = await newSession(browser, base);
  const out = { tab: name, controls: [] };
  try {
    const overlay = name.startsWith("#");   // something that covers the screen when she needs it (the car's drive screen, the permission help, the controller test)
    const pageMode = name.startsWith("/");   // a whole other page (her new look, the remote page, the tags sheet) rather than a tab of the main one
    const show = async () => { if (overlay) await page.evaluate(sel => { const o = document.querySelector(sel); for (let e = o; e && e !== document.body; e = e.parentElement) e.hidden = false; o.querySelectorAll("[hidden]").forEach(e => { e.hidden = false; }); }, name); };
    const land = async () => { await page.goto(base + (pageMode ? name : "/"), { waitUntil: "load" }); if (pageMode) await page.waitForTimeout(2000); else await settle(page); await show(); };
    await land();
    const scope = overlay ? name : name === "(face)" || pageMode ? null : "#tab-" + name;
    const tabbed = !pageMode && !overlay && name !== "(face)";
    if (tabbed) await openTab(page, name, { reveal: true });
    const list = await listControls(page, scope);
    for (const d of list) {
      if (skip(d, name)) { out.controls.push({ ...d, skipped: true, results: [] }); continue; }
      let results;
      try { results = await operate(page, log, scope, d); }
      catch (e) { results = [{ action: "(gave up)", threw: String(e.message).split("\n")[0].slice(0, 160), effect: false, errors: [], serverErrors: [], requests: [] }]; }
      out.controls.push({ ...d, results });
      if (page.isClosed()) break;
      if (log.navigations > 1) { // the control reloaded or left the page: come back and go on
        log.navigations = 1; await land().catch(() => {}); if (tabbed) await openTab(page, name, { reveal: true }).catch(() => {});
      }
      if (overlay) { await show().catch(() => {}); continue; }
      if (pageMode) continue;
      // a control may have closed the panel or moved to another tab: put things back where they were
      if (name === "(face)") await page.evaluate(() => { const p = document.getElementById("panel"); if (p && !p.hidden) { p.hidden = true; document.body.classList.remove("panel-open"); } }).catch(() => {});
      else await openTab(page, name, { reveal: true }).catch(() => {});   // every time: a row may have opened a folder or changed the list under the others
    }
    out.notFound = [...new Set(log.notFound)];
  } finally { await ctx.close().catch(() => {}); }
  return out;
}
