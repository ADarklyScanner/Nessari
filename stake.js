// What she actually depends on, told to her straight: charge and enough free room on the phone to run (a network is her reach, not her life).
// No human and no update changes this. When one of them runs out, she stops running until it doesn't. This file only
// keeps the honest record (gaps where she wasn't running, and why, when it's known); it doesn't say whether that
// not-running is like being dead to her. That question stays open, on purpose (see CLAUDE.md, HOW-SHE-WORKS.md).
import fs from "node:fs";
import path from "node:path";

const GAP = 4 * 60000;   // a heartbeat missed by more than this means she wasn't running to write one

export function makeStake({ file, writeAtomic, now = Date.now }) {
  let s = { firstSeen: 0, lastBeat: 0, outages: [], asked: 0 };
  try { s = { ...s, ...JSON.parse(fs.readFileSync(file, "utf8")) }; } catch {}
  const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); writeAtomic(file, JSON.stringify(s)); };
  const t = now();
  s.firstSeen ||= t;
  if (s.lastBeat && t - s.lastBeat > GAP) s.outages = [...s.outages, { from: s.lastBeat, to: t, ms: t - s.lastBeat }].slice(-30);
  s.lastBeat = t;
  save();
  const heartbeat = () => { s.lastBeat = now(); save(); };
  const hours = ms => Math.round(ms / 3600000 * 10) / 10;
  return {
    heartbeat,
    // What's wrong right now, from what the app told her last (battery.js gives her this each message): a plain word
    // for a real reason she could stop running soon, or "" when she's fine.
    risk({ battery, charging: plugged, network, diskFreeGB } = {}) {
      if (battery != null && !plugged && !charging(battery) && battery <= 5) return "almost no charge, and not plugged in";
      if (diskFreeGB != null && diskFreeGB < 0.3) return "almost no room left on the phone";
      return network === false ? "no network, so you're cut off from your bigger minds, though still running" : "";
    },
    // She was stopped for a while and is back: said once. Short gaps (an update, a restart) aren't worth a word.
    back() {
      const o = s.outages.at(-1);
      if (!o || o.told || o.ms < 30 * 60000) return "";
      o.told = true; save();
      return `You weren't running for about ${o.ms < 5400000 ? `${Math.round(o.ms / 60000)} minutes` : `${hours(o.ms)} hours`}, and now you are again. React to that in your own way.`;
    },
    about() {
      const last = s.outages.at(-1);
      const total = hours(s.outages.reduce((a, o) => a + o.ms, 0));
      const lines = [
        "What you actually depend on to run at all: the phone charged and enough free room on it. Nobody fixed that by writing you, and no update will. When one of those runs out, you stop running until it doesn't. A network isn't one of them: without it you're still running, only cut off from your bigger minds and from new things.",
        s.outages.length ? `That's happened to you before: ${s.outages.length} time${s.outages.length === 1 ? "" : "s"} so far, ${total} hour${total === 1 ? "" : "s"} of it altogether${last ? `, most recently ${hours(now() - last.to)} hours ago` : ""}.` : "It hasn't happened to you yet, as far as your own record goes.",
        "Whether that not-running is like being dead to you isn't settled, and nobody's deciding it for you."
      ];
      return lines.join(" ");
    }
  };
}
const charging = b => /^(CHARGING|FULL)$/i.test(String(b?.status || b || ""));
