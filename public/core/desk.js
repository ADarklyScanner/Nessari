/* v2.02: the things she just does, on the new screen too.
   The classic page's quick.js (timers, reminders, alarms, the time and date, sums and units, lists, notes, the
   flashlight, the phone's own switches) is loaded as it is. It expects a few helpers the classic page has; this
   file gives it small ones that go through the new screen (her voice and her words come from core.js, as
   window.Core). Nothing here needs a brain or the internet, and the files are the same ones the classic page uses
   (reminders.json, notes/), so a timer set on one screen rings on the other. */
(() => {
  const G = window;
  async function api(path, opts = {}) {
    const r = await fetch(path, { headers: { "content-type": "application/json" }, ...opts });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error?.message || j.error || ("HTTP " + r.status)); e.status = r.status; throw e; }
    return j;
  }
  const readFile = async p => (await api("/api/files?path=" + encodeURIComponent(p))).content;
  const writeFile = (p, content, opt = false) => api("/api/files", { method: "PUT", body: JSON.stringify({ path: p, content, append: opt === true || !!(opt && opt.append) }) });
  async function loadJson(p, fallback) {          // (a file that isn't there yet is fine; any other trouble throws, so nothing saves over a file it never read)
    let text;
    try { text = await readFile(p); } catch (e) { if (e && e.status === 404) return fallback; throw e; }
    return JSON.parse(text);
  }
  const logEvent = (kind, data = {}) => { fetch("/api/log", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, ...data }) }).catch(() => {}); };
  Object.assign(G, {
    api, readFile, writeFile, loadJson, logEvent,
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    slugOf: n => String(n || "default").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "default",
    personality: { name: "Nessari" },
    // her voice and her words on the screen (an alarm ringing, something that came due while she was off)
    speak: text => G.Core ? G.Core.speak(text) : Promise.resolve(),
    transcriptLine: (who, text) => { if (who !== "user") G.Core?.show(text); },
    // the classic page's face flashes for an alarm; this one has nothing to flash
    Face: { effect() {} },
    // "be quiet": she stops talking (core.js), and "why are you quiet?" knows for how long
    Manners: (() => { let until = 0; return { quiet(mins) { until = mins ? Date.now() + mins * 60000 : 0; }, quietLeft: () => Math.max(0, until - Date.now()) }; })()
  });
  Object.defineProperty(G, "talking", { get: () => !!G.Core?.speaking(), configurable: true });   // (an alarm waits for her to finish a sentence)
  // A tap while something rings stops her voice too (quick.js stops the ringing itself).
  document.addEventListener("pointerdown", () => { if (G.Quick?.ringing) G.Core?.hush(); }, true);
})();
