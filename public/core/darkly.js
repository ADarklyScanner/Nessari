/* The Darkly Agent link on the new screen.
   The classic page's agent.js is loaded here as it is: Darkly's requests (with his yes first for anything that
   changes something), "ask Darkly …" and the talk that follows, her books ("what's going on", "how did the trader
   do"), and the checks he schedules ("every two hours ask Darkly what's going on"). It expects a few things the
   classic page has; desk.js already gives most of them (api, speak, files, the log), this file gives the rest.
   These are top-level on purpose: agent.js reads them by their bare names, as the classic page's app.js declares
   them. (This file is only ever loaded by the new screen, so nothing here meets app.js's own.) */

// the shared settings (his "always allow" ticks, quiet hours, which brain), the same ones the classic page saves
let settings = {};
// what her server says about her brains (agent.js only reads it for "robot.status")
let status = {};
// the phone's battery, for "robot.status"
let battery = null;

(() => {
  const G = window;
  fetch("/api/settings").then(r => r.json()).then(s => { if (s && typeof s === "object") settings = s; }).catch(() => {});
  fetch("/api/status").then(r => r.json()).then(s => { if (s && typeof s === "object") status = s; }).catch(() => {});
  try { navigator.getBattery?.().then(b => { battery = b; }).catch(() => {}); } catch {}
  // "asking Darkly…" goes in the classic page's #heard line; here it goes nowhere
  if (!G.$) G.$ = s => document.querySelector(s) || document.createElement("i");
  // she's in the middle of an answer: Darkly's news and asks wait for it
  if (!Object.getOwnPropertyDescriptor(G, "busy")) Object.defineProperty(G, "busy", { get: () => !!G.Core?.busy?.(), configurable: true });
  // agent.js asks whether she may speak up ("be quiet" on this screen counts) and notes when she did
  if (G.Manners && !G.Manners.ok) Object.assign(G.Manners, { ok: () => !(G.Manners.quietLeft?.() > 0), note() {} });
  // This screen can't tell a heard "yes" from a typed one, so a short yes for Darkly is always read back first
  // (the classic page only reads back the heard ones: a "yes" from the TV mustn't reach Darkly).
  G.inputHeard = true;
  // What this screen can't do yet (no camera watch, no music, no phone controls here). Darkly is told so at once,
  // before he's asked to say yes to something that couldn't happen.
  const CLASSIC = "That's only on the classic Nessari screen for now.";
  G.AgentNotHere = {
    "robot.watch_report": CLASSIC, "robot.watch": CLASSIC, "robot.music": CLASSIC,
    "robot.notifications": CLASSIC, "robot.volume": CLASSIC
  };
})();
