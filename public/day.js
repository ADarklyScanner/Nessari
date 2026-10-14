/* The morning rundown, and the news.
   Rundown: the first time she sees him on a given morning, at the time he set (Settings: "Daily rundown at"), or
   when he asks ("what's my day", "brief me"), she says what today looks like: the weather, what's on his reminders
   and what's coming up, his lists, what Darkly is holding if he's linked it. No brain is involved: it's put together
   from what she already has, so it is the same with or without internet, minus the parts that need it.
   By herself at most once a day (seeing him in the morning and the set time share one "done today"); any time
   when asked. A bare "good morning" gets it only if "'Good morning' gets the rundown" is on and she hasn't given it
   today; otherwise it's a greeting, for her brain. Settings > Phone > Morning rundown turns the unprompted one off.
   (This is the one rundown: jobs.js used to have a second, and both could play.)

   News: "any news", "AI news", "news about the Raiders". Headlines come from Google News' public feed through her
   own server; she reads out the top few with where they're from. Needs internet. */
(() => {
  "use strict";
  const D = window.Day = {};
  const Q = window.Quick, now = () => Date.now();
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("too slow")), ms))]);
  const andList = l => l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " and " + l[l.length - 1];
  const HELLO = { grumpy: "Morning. Apparently.", eager: "Good morning! Good morning!", literal: "Good morning.", sharp: "Morning.", warm: "Good morning.", plain: "Morning." };

  // what's on his reminders before midnight (timers aren't plans)
  D.todays = () => {
    const end = new Date(); end.setHours(23, 59, 59, 999);
    return (Q?.reminders || []).filter(r => r.kind !== "timer" && r.at > now() && r.at <= end.getTime()).sort((a, b) => a.at - b.at)
      .map(r => `${r.kind === "alarm" ? "an alarm" : Q.yours ? Q.yours(r.label || "a reminder") : r.label || "a reminder"} at ${Q.clock(r.at)}`);
  };
  D.rundown = async ({ asked = false } = {}) => {
    const parts = [], d = new Date(), manner = window.Talk?.profile ? Talk.profile(personality) : "plain";
    const hello = d.getHours() < 12 ? HELLO[manner] || HELLO.plain : d.getHours() < 18 ? "Afternoon." : "Evening.";
    parts.push(asked ? `${hello} It's ${Q.clock(now())}, ${d.toLocaleDateString([], { weekday: "long" })}.` : hello);
    try { const r = await within(Phone.weather("", 6000), 7000); parts.push(Phone.weatherDay(r.w, 0)); } catch {}        // (no town set, or no internet: left out)
    const mine = D.todays();
    parts.push(mine.length ? `On your reminders today: ${andList(mine.slice(0, 4))}${mine.length > 4 ? ", and " + (mine.length - 4) + " more" : ""}.` : "Nothing on your reminders today.");
    const end = new Date(); end.setHours(23, 59, 59, 999);
    const later = (Q?.reminders || []).filter(r => r.kind !== "timer" && r.at > end.getTime()).sort((a, b) => a.at - b.at);
    if (later.length && Q.whenWords) parts.push(`Coming up: ${later.slice(0, 3).map(r => `${r.kind === "alarm" ? "an alarm" : Q.yours?.(r.label) || r.label || "a reminder"} ${Q.whenWords(r.at)}`).join("; ")}${later.length > 3 ? `, and ${later.length - 3} more` : ""}.`);
    try {                                                  // his lists, by how much is on them
      const lists = [];
      for (const it of (await within(api("/api/files?path=notes"), 4000)).items || []) if (/-list\.md$/.test(it.name)) { const name = it.name.replace(/-list\.md$/, "").replace(/-/g, " "), n = (await Q.lists.read(name)).length; if (n) lists.push(`${n} on the ${name} list`); }
      if (lists.length) parts.push(lists.join(", ").replace(/^./, c => c.toUpperCase()) + ".");
    } catch {}
    try { if (window.Watch?.on) parts.push(`I'm still watching the room, since ${Q.clock(Watch.started)}: ${Watch.events.length} ${Watch.events.length === 1 ? "thing" : "things"} so far.`); } catch {}
    if (window.Agent?.status?.configured) try { const t = await within(api("/api/darkly/trading"), 9000); if (t.morning && Date.now() - (t.at || Date.now()) < 18 * 3600000) parts.push(t.morning); } catch {}
    return parts.join(" ");
  };
  const done = () => { settings.morningDay = today(); saveSettings(); };
  // By herself: once a day, in the morning when she first sees him, or at the time he set. Never on top of what she
  // just said (his hello, the ghost report, the cards): she waits until 45 s after the last thing she volunteered.
  let trying = false;
  async function sayIt(why, wait = 3500) {
    if (trying || settings.morningDay === today()) return;
    trying = true;
    try {
      await sleep(wait);
      for (let i = 0; i < 120 && (busy || talking || (window.Manners?.since?.() ?? Infinity) < 45000); i++) await sleep(1500);   // let her finish whatever she said on seeing him
      if (busy || talking || window.Watch?.on || window.Manners?.quietLeft() || settings.morningDay === today()) return;
      done();
      const text = await D.rundown();
      transcriptLine("bot", text); logEvent("said", { text, brain: `none (${why})` });
      await speak(text); window.lastSpokeAt = now(); window.Manners?.note();
    } catch (e) { try { logEvent("error", { where: "morning", detail: e.message }); } catch {} }
    finally { trying = false; }
  }
  function onSight() {
    if (trying || settings.morning === false || settings.morningDay === today()) return;
    if (window.Manners?.quietLeft()) return;                            // (told to be quiet: it keeps until she may)
    const h = new Date().getHours(); if (h < 4 || h >= 12) return;
    if (window.Watch?.on || window.Dark?.on || document.hidden || settings.muted) return;
    sayIt("morning rundown");
  }
  D.onSight = onSight;
  const hook = () => { const V = window.Vision; if (!V?.on) return setTimeout(hook, 1500); V.on("arrive", () => { onSight(); }); };
  hook();
  // at the time he set, as soon as there's someone to say it to
  setInterval(() => {
    try {
      const at = settings.rundownAt; if (!at || trying || settings.morningDay === today() || window.Manners?.quietLeft()) return;   // (the time is one he set, so night doesn't stop it)
      const [h, mi] = at.split(":").map(Number), due = new Date().setHours(h, mi, 0, 0);
      if (now() < due || now() - due > 8 * 3600000) return;                 // not yet, or the day has moved on
      const someone = (window.Vision?.faces || 0) > 0 || now() - (typeof lastTalk !== "undefined" ? lastTalk : 0) < 120000;
      if (!someone || talking || busy || window.Watch?.on || Q?.ringing) return;
      sayIt("daily rundown at " + at, 0);
    } catch {}
  }, 20000);

  const ASKED = /^(?:good morning[,.! ]*|morning[,.! ]*)?(?:what(?:'s| is) (?:my day|on today|today looking like|today look like|the plan(?: for)? today|happening today|on (?:my|the) (?:agenda|schedule|plate)(?: today)?)|what(?:'s| is) today(?: look(?:ing)?)? like|what does (?:my day|today) look like|what'?s my day(?: look(?:ing)?)? like|(?:give me |do |run |what'?s )?(?:the |my )?(?:morning |daily )?(?:rundown|run down|briefing|brief)|(?:give me |what'?s )?(?:the|my) (?:daily |morning )?(?:summary|agenda|schedule)|brief me|what do i (?:have|need to know)(?: (?:on|going on|for))? today|anything (?:on )?today|start my day)$/;
  if (Q) Q.before.push(async (text, low) => {
    low = low.replace(/[,.!?]+$/, "").trim();
    // a bare "good morning": the rundown only if he's switched that on and she hasn't given it today; else a greeting
    if (/^(?:good morning|morning)$/.test(low)) {
      if (settings.rundownOnMorning === false || settings.morningDay === today()) return null;
      done(); return D.rundown();
    }
    if (ASKED.test(low)) { done(); return D.rundown({ asked: true }); }
    if (/^(?:stop|no more|turn off|don'?t do) (?:the |my )?(?:morning )?(?:rundown|briefing)s?$/.test(low)) { settings.morning = false; saveSettings(); sync(); return "No more morning rundown unless you ask for it."; }
    if (/^(?:start|turn on|do|give me) (?:the |my |a )?(?:morning )?(?:rundown|briefing)s? (?:again|every (?:day|morning)|each morning)$/.test(low)) { settings.morning = true; saveSettings(); sync(); return "I'll give you the rundown when I first see you each morning."; }
    return null;
  });

  /* ============================== the news ============================== */
  const NOT_A_TOPIC = /^(?:good|bad|great|big|some|no|any|the|my|your|more|other|that|this|fake|old|breaking|latest|recent|new|today'?s|local)$/;
  D.news = async (topic = "") => {
    const r = await api("/api/news?q=" + encodeURIComponent(topic)), items = r.items.slice(0, 4), nth = ["One", "Two", "Three", "Four"];
    return `${topic ? `News on ${topic}` : "The headlines"}: ${items.map((it, i) => `${nth[i]}: ${String(it.title).replace(/[.\s]+$/, "")}${it.source ? ", from " + it.source : ""}`).join(". ")}.`;
  };
  if (Q) Q.after.push(async (text, low) => {
    let topic = null, m;
    if (/^(?:(?:what(?:'s| is) (?:in )?the news|what(?:'s| is) (?:going on|happening) in the world)(?: today)?|(?:any|the|today'?s|the latest|latest|top)? ?(?:news|headlines)(?: today| lately| this morning)?|read (?:me )?the (?:news|headlines))$/.test(low)) topic = "";
    else if ((m = low.match(/^(?:is there |got |you got |have you got |tell me )?(?:any |the |some )?(?:good |big |new |latest |recent )?(.+?) news(?: lately| today| this week| recently)?$/)) && !NOT_A_TOPIC.test(m[1]) && !/^(?:i|i've|i'd|we|you|he|she|they|that|that's|it|it's|this|there|there's|what|no|not|is|was|have|has|got|here's|so|and|but)\b/.test(m[1]) && m[1].split(" ").length <= 4) topic = m[1];
    else if ((m = low.match(/^(?:(?:what(?:'s| is)|give me|read me|tell me) )?(?:the |any )?(?:latest |recent |new )?(?:news|headlines) (?:about|on|for|in|from) (.+?)(?: lately| today)?$/))) topic = m[1];
    else if ((m = low.match(/^what(?:'s| is) (?:new|happening|going on) (?:with|in) (.+?)(?: lately| today| these days)?$/)) && !/^(?:you|me|us|the world|here|there|that|this|it)$/.test(m[1])) topic = m[1];
    if (topic === null) return null;
    topic = topic.replace(/^(?:the )/, "").replace(/\bai\b/g, "AI").trim();
    try { return await D.news(topic); }
    catch (e) { return navigator.onLine === false ? "I can't get the news without internet." : e.message || "I couldn't get the news just now."; }
  });
  D.tool = async (input = {}) => { try { const r = await api("/api/news?q=" + encodeURIComponent(String(input.topic || ""))); return `Headlines${input.topic ? " on " + input.topic : ""} (title, source): ` + r.items.map(i => `${i.title} (${i.source || "?"})`).join("; "); } catch (e) { return "FAILED: " + e.message; } };

  /* ============================== the switch ============================== */
  function sync() { const c = document.querySelector("#setMorning"); if (c) { c.checked = settings.morning !== false; c.onchange = () => { settings.morning = c.checked; saveSettings(); }; } }
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", sync); else sync();
})();
