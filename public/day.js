/* The morning rundown, and the news.
   Rundown: the first time she sees him on a given morning (or when he says "good morning", "what's my day",
   "brief me"), she says what today looks like: the weather, what's on his reminders, and what Darkly is holding if
   he's linked it. No brain is involved: it's put together from what she already has, so it is the same with or
   without internet, minus the parts that need it. Once a day by herself; any time when asked.
   Settings > Phone > Morning rundown turns the unprompted one off.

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
    if (window.Agent?.status?.configured) try { const t = await within(api("/api/darkly/trading"), 9000); if (t.morning && Date.now() - (t.at || Date.now()) < 18 * 3600000) parts.push(t.morning); } catch {}
    return parts.join(" ");
  };
  const done = () => { settings.morningDay = today(); saveSettings(); };
  // by herself: once, in the morning, when she first sees him
  let trying = false;
  async function onSight() {
    if (trying || settings.morning === false || settings.morningDay === today()) return;
    if (window.Manners?.quietLeft()) return;                            // (told to be quiet: it keeps until she may)
    const h = new Date().getHours(); if (h < 4 || h >= 12) return;
    if (window.Watch?.on || window.Dark?.on || document.hidden || settings.muted) return;
    trying = true;
    try {
      await sleep(3500);
      for (let i = 0; i < 30 && (busy || talking); i++) await sleep(1500);   // let her finish whatever she said on seeing him
      if (busy || talking || window.Watch?.on || settings.morningDay === today()) return;
      done();
      const text = await D.rundown();
      transcriptLine("bot", text); logEvent("said", { text, brain: "none (morning rundown)" });
      await speak(text); window.lastSpokeAt = now(); window.Manners?.note();
    } catch (e) { try { logEvent("error", { where: "morning", detail: e.message }); } catch {} }
    finally { trying = false; }
  }
  D.onSight = onSight;
  const hook = () => { const V = window.Vision; if (!V?.on) return setTimeout(hook, 1500); V.on("arrive", () => { onSight(); }); };
  hook();

  if (Q) Q.before.push(async (text, low) => {
    if (/^(?:good morning|morning|what(?:'s| is) (?:my day|on today|today looking like|today look like|the plan(?: for)? today|happening today)|what does (?:my day|today) look like|(?:give me |do |run )?(?:the |my )?(?:morning |daily )?(?:rundown|run down|briefing|brief)|brief me|what do i (?:have|need to know)(?: for)? today|start my day)$/.test(low)) { done(); return D.rundown({ asked: true }); }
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
