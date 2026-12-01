/* His day in a few lines (v2.15), on both her screens, with no brain and no internet (her server's recap.js):
     "recap my day", "what did I do today", "what did I do yesterday"
     "send my recap at 10 pm", "turn off the daily recap" (it comes every evening at 9 unless he changes it) */
(() => {
  "use strict";
  const G = window;
  if (!G.Quick?.before) return;
  async function req(path, body) {
    const r = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
    return j;
  }
  const pad = n => String(n).padStart(2, "0");
  const dayOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  // "9", "9 pm", "21:00", "10:30 p.m.", "noon" -> "21:00" (a bare small hour is taken as the evening)
  function clock(s) {
    s = s.toLowerCase().replace(/\./g, "").trim();
    if (s === "noon") return "12:00"; if (s === "midnight") return "00:00";
    const m = s.match(/^(\d{1,2})(?::(\d\d))?\s*(am|pm)?(?: (?:at night|in the evening|tonight))?$/);
    if (!m) return null;
    let h = +m[1]; const min = +(m[2] || 0);
    if (h > 23 || min > 59) return null;
    if (m[3] === "pm" && h < 12) h += 12; else if (m[3] === "am" && h === 12) h = 0; else if (!m[3] && h >= 1 && h <= 11) h += 12;
    return `${pad(h)}:${pad(min)}`;
  }
  const say12 = at => { const [h, m] = at.split(":").map(Number); return `${h % 12 || 12}${m ? ":" + pad(m) : ""} ${h < 12 ? "AM" : "PM"}`; };

  Quick.before.push(async (text, low) => {
    const s = low.replace(/[.!?]+$/, "").trim();
    let m;
    if (/^(?:recap|sum up|summari[sz]e)(?: my| the)? day$|^(?:daily|day's|my day's|today's) recap$|^what did i do today$|^how was my day$/.test(s))
      return (await req("/api/recap")).text;
    if (/^(?:recap|sum up|summari[sz]e) yesterday$|^what did i do yesterday$|^yesterday's recap$/.test(s)) {
      const y = new Date(); y.setDate(y.getDate() - 1);
      return (await req("/api/recap?day=" + dayOf(y))).text;
    }
    if ((m = s.match(/^(?:send|give me|do|change)(?: me)?(?: my| the)? (?:daily |nightly |evening )?recap(?: time)?(?: to)? at (.+)$|^recap(?: my day)? at (.+)$/))) {
      const at = clock(m[1] || m[2]);
      if (!at) return "What time? Say something like 9 PM.";
      await req("/api/recap/settings", { at, off: false });
      return `Okay, your recap comes every evening at ${say12(at)}.`;
    }
    if ((m = s.match(/^(?:turn|switch) (off|on) (?:the |my )?(?:daily |nightly |evening )?recaps?$|^(stop|no more) (?:the |my )?(?:daily |nightly |evening )?recaps?$/))) {
      const off = m[1] === "off" || !!m[2];
      const r = await req("/api/recap/settings", { off });
      return off ? "No more evening recaps. \"Recap my day\" still works." : `Your recap comes every evening at ${say12(r.at)}.`;
    }
    return null;
  });
  G.Recap = { clock };
})();
