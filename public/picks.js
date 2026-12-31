/* For someone who doesn't chat: things to tap instead of things to say.
   Three answers to "how do you design a chatbot for people who don't chat much" were merged into six rules, and
   this file is the first of them. (The others are in talk.js and app.js; DESIGN notes are in the README.)

     1. Tap, don't type.      After she says something there are two to four small buttons for what he's likely to
                              want next. A tap on the empty screen brings up what she can do right now. Her questions
                              come with their answers as buttons.
     2. She leads, lightly.   When she starts something it needs one tap to answer, or no answer at all.
     3. Quiet is a move.      Ignored, she speaks up less, and stops asking.
     4. Say less.             The answer, then stop. No "anything else?".
     5. One strike.           Not understood once: she offers what she can do, instead of asking him to try again.
     6. The right moment.     What's offered depends on the time of day, what just happened, and what he actually uses.

   The buttons are dim, appear only when there's a reason, and go away by themselves, so the dark screen stays dark. */
(() => {
  "use strict";
  const P = window.Picks = { now: [], until: 0 };
  let box = null, timer = null;
  const el = () => box || (box = document.querySelector("#picks"));
  const norm = s => String(s).toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();

  // show: [label] or [{ label, say, run }]
  P.show = (list, ms = 25000) => {
    const b = el(); if (!b || settings.picks === false) return;
    P.now = (list || []).filter(Boolean).slice(0, 5).map(x => typeof x === "string" ? { label: x, say: x } : x);
    b.innerHTML = "";
    // On the stick-figure screen they start folded into one "Show" button, so the screen stays nearly empty; a tap
    // opens them. Folded or open, they go away by themselves as before.
    if (P.now.length && document.body.classList.contains("stick") && !P.open) {
      const t = document.createElement("button"); t.type = "button"; t.textContent = "Show";
      t.onclick = e => { e.stopPropagation(); P.open = true; P.show(P.now, ms); P.open = false; };
      b.appendChild(t);
      b.hidden = false; P.until = Date.now() + ms;
      clearTimeout(timer); timer = setTimeout(P.hide, ms);
      return;
    }
    for (const p of P.now) {
      const t = document.createElement("button"); t.type = "button"; t.textContent = p.label;
      t.onclick = e => { e.stopPropagation(); P.tap(p); };
      b.appendChild(t);
    }
    b.hidden = !P.now.length; P.until = Date.now() + ms;
    clearTimeout(timer); if (P.now.length) timer = setTimeout(P.hide, ms);
  };
  P.hide = () => { const b = el(); if (b) { b.hidden = true; b.innerHTML = ""; } P.now = []; clearTimeout(timer); };
  P.tap = p => {
    P.hide(); try { window.Talk?.engaged?.(); } catch {}
    if (p.run) return p.run();
    ask(p.say || p.label);
  };

  /* ---- what he's likely to want next, from what was just asked and answered ---- */
  const AFTER = [
    [/weather|forecast|rain|umbrella|\bhot\b|\bcold\b/, /./, a => /Tomorrow/.test(a) ? [["Sunset", "when is sunset"], ["Alerts", "any weather alerts"]] : [["Tomorrow", "what's the weather tomorrow"], ["Sunset", "when is sunset"], ["Alerts", "any weather alerts"]]],
    [/sunset|sunrise|sun set|sun rise/, /sets at/, () => [["Weather", "what's the weather"], ["Air quality", "how's the air quality"]]],
    [/\bnews\b|headlines|happening/, /^(?:News on|The headlines)/, a => [/News on AI/.test(a) ? ["Top headlines", "any news"] : ["AI news", "any AI news"], ["Scores", "nfl scores"]]],
    [/./, /^(?:Morning|Good morning|Afternoon|Evening)\b.*reminders today/, () => [["News", "any news"], ["Scores", "nfl scores"], ["Sunset", "when is sunset"]]],
    [/timer/, /^(?:\w+[.!] )?(?:\w+ )?[Tt]imer set/, () => [["How long is left", "how long is left on the timer"], ["Cancel it", "cancel the timer"]]],
    [/remind|alarm|wake me/, /^(?:\w+[.!] )?(?:Okay|Alarm set)/, () => [["What's set", "what are my reminders"]]],
    [/recipe|how (?:do|to) (?:i|you)? ?(?:make|cook)/, /Say tell me more/, () => [["How to make it", "tell me more"], ["Save it", "save it"]]],
    [/./, /Say tell me more/, () => [["Tell me more", "tell me more"]]],
    [/define|mean|word for/, /./, () => Find?.hasMore?.() ? [["Tell me more", "tell me more"]] : []],
    [/scores?|win|game|play/, /final|board|at \d/, () => [["NBA", "nba scores"], ["MLB", "mlb scores"], ["NHL", "nhl scores"]]],
    [/stock|market|bitcoin|crypto|ethereum|price/, /\$/, () => [["The market", "how's the market doing"], ["Bitcoin", "what's bitcoin at"]]],
    [/darkly|trader|trades|account/, /^Darkly's day/, () => [["The market", "how's the market doing"], ["News", "any news"]]],
    [/fact/, /./, () => [["Another", "tell me a fact"], ["Quiz me", "quiz me"]]],
    [/joke/, /./, () => [["Another", "tell me a dad joke"]]],
    [/quote/, /./, () => [["Another", "give me a quote"]]],
    [/powerball|mega/, /./, a => [/Mega/.test(a) ? ["Powerball", "powerball numbers"] : ["Mega Millions", "mega millions numbers"]]],
    [/what can you (?:do|look up)/, /./, () => P.menu(1)]
  ];
  const pair = l => l.map(x => Array.isArray(x) ? { label: x[0], say: x[1] } : x);
  // her own question, turned into its answers
  function forQuestion(reply) {
    const lastS = String(reply).replace(/\[[^\]]*\]/g, "").trim().split(/(?<=[.!?…])\s+/).pop() || "";
    if (/^A, B, C or D\?$/.test(lastS) || / A: .+ B: .+ C: .+ D: /.test(" " + reply)) return [..."ABCD"].map(x => ({ label: x, say: x })).concat([{ label: "Skip", say: "skip" }]);
    if (!/\?["')\]]*$/.test(lastS)) return null;
    if (/^When\?$/.test(lastS)) return pair([["In 10 minutes", "in 10 minutes"], ["In an hour", "in an hour"], ["Tomorrow at 9", "tomorrow at 9"]]);
    const or = lastS.match(/(?:^|[,:;] |\b(?:or was it|was it|is it|are you|do you want|you want|should i|would you rather(?: have)?) )([a-z0-9' -]{2,22}?),? or ([a-z0-9' -]{2,26})\?["')\]]*$/i);
    if (or && !/\b(?:not|what|something|anything)\b/i.test(or[2])) { const c = s => s.trim().replace(/^(?:a|an|the|just|is it|was it) /i, "").replace(/^./, x => x.toUpperCase()); return [{ label: c(or[1]), say: c(or[1]) }, { label: c(or[2]), say: c(or[2]) }]; }
    if (/^(?:want|should|shall|do you|did you|did it|does it|is it|is that|are you|was it|were you|have you|has it|can i|ready|need|still|you want|would you|will you|okay\b|ok\b|right\b)/i.test(lastS) || /\b(?:right|okay|yeah|huh|or not|isn't it|didn't you|do you|is it)\?["')\]]*$/i.test(lastS)) return pair([["Yes", "yes"], ["No", "no"]]);
    return null;                                           // an open question: nothing to tap, and he can leave it
  }
  // after she answers something he asked (quick jobs and brain replies both come through here)
  P.after = (asked, reply, { brain = false } = {}) => {
    try {
      if (settings.picks === false || !reply) return;
      if (window.Quick?.ringing) return P.show(pair([["Stop", "stop"], ["Snooze 10 minutes", "snooze for 10 minutes"]]), 60000);
      const q = forQuestion(reply); if (q) return P.show(q, 45000);
      if (brain) return;                                   // a plain reply from her brain: nothing to add, the screen stays clear
      const a = norm(asked);
      for (const [onAsk, onReply, make] of AFTER) if (onAsk.test(a) && onReply.test(reply)) { const l = make(reply) || []; if (l.length) return P.show(l[0] && Array.isArray(l[0]) ? pair(l) : l); return; }
      P.hide();
    } catch (e) { console.error(e); }
  };
  P.oops = () => P.show(P.menu(0), 30000);                 // she didn't understand: here's what she can do

  /* ---- what she can do right now: a tap on the empty screen ---- */
  // His usuals first: anything he's asked for three times or more (kept as he said it).
  P.used = text => {
    const k = norm(text); if (!k || k.length > 48 || k.split(" ").length > 8 || /^(?:yes|no|stop|ok|okay|skip|[abcd]|next|back|more|tell me more|save it)$/.test(k)) return;
    const u = settings.usual || (settings.usual = {}); u[k] = (u[k] || 0) + 1;
    const keys = Object.keys(u); if (keys.length > 60) for (const x of keys.sort((a, b) => u[a] - u[b]).slice(0, 20)) delete u[x];
    saveSettings();
  };
  P.usuals = () => Object.entries(settings.usual || {}).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => ({ label: k.replace(/^./, c => c.toUpperCase()), say: k }));
  P.menu = (page = 0) => {
    const h = new Date().getHours(), wd = ![0, 6].includes(new Date().getDay()), darkly = !!window.Agent?.status?.configured;
    const now = h >= 4 && h < 11 ? [["My day", "what's my day"], ["News", "any news"], ["Weather", "what's the weather"]]
      : h < 17 ? [["News", "any news"], ["Weather", "what's the weather"], darkly && wd ? ["Darkly today", "how did darkly do today"] : ["Tell me a fact", "tell me a fact"]]
      : h < 22 ? [["Scores", "nfl scores"], ["Tomorrow", "what's the weather tomorrow"], darkly && wd ? ["Darkly today", "how did darkly do today"] : ["Quiz me", "quiz me"]]
      : [["Tomorrow", "what's the weather tomorrow"], ["Alarm for 7", "wake me up at 7 am"], ["Go dark", "go dark"]];
    const pages = [now, [["Timer 10 min", "set a timer for 10 minutes"], ["My reminders", "what are my reminders"], ["My lists", "what lists do i have"]], [["Quiz me", "quiz me"], ["A fact", "tell me a fact"], ["Dad joke", "tell me a dad joke"]],
      [["Do something", "do something"], { label: "Switch", run: () => { P.hide(); window.Who?.show(); } }, settings.light ? ["Avatar", "avatar mode"] : ["Light mode", "light mode"]]];
    const i = ((page % pages.length) + pages.length) % pages.length, usual = i === 0 ? P.usuals().filter(u => !now.some(([, s]) => norm(s) === norm(u.say))) : [];
    return [...usual, ...pair(pages[i])].slice(0, 4).concat([{ label: "More", run: () => P.show(P.menu(i + 1), 30000) }]);
  };
  // In light mode a tap on empty screen (not on her, not on a button) brings up the menu; another tap puts it away.
  document.addEventListener("click", e => {
    if (!document.body.classList.contains("stick") || settings.picks === false) return;
    if (e.target.closest("button, input, textarea, select, a, label, #panel, #agentCard, #picks, #caption, #whoPop")) return;
    if (document.body.classList.contains("panel-open") || window.Dark?.on || window.Watch?.on || window.Quick?.ringing) return;
    const at = window.Stick?.at; if (at && Math.abs(e.clientX - at.x) <= at.w && Math.abs(e.clientY - at.y) <= at.h) return;   // (that tap was for her)
    if (P.now.length) P.hide(); else P.show(P.menu(0), 30000);
  });
  if (window.Quick) Quick.before.push(async (text, low) => {
    if (/^(?:menu|options|what can i (?:ask|say|do)|show me (?:the )?(?:menu|options|buttons)|what are my options)$/.test(low)) { P.show(P.menu(0), 30000); return "Tap one."; }
    if (/^(?:no (?:more )?buttons|hide the buttons|turn off the buttons|stop showing buttons)$/.test(low)) { settings.picks = false; saveSettings(); P.hide(); return "No more buttons."; }
    if (/^(?:show (?:the )?buttons|buttons (?:on|back)|turn on the buttons|bring back the buttons)$/.test(low)) { settings.picks = true; saveSettings(); return "Buttons are back."; }
    return null;
  });
  // a timer starts ringing: the two things he might want are right there
  let wasRinging = false;
  setInterval(() => { const r = !!window.Quick?.ringing; if (r && !wasRinging) P.show(pair([["Stop", "stop"], ["Snooze 10 minutes", "snooze for 10 minutes"]]), 120000); else if (!r && wasRinging && P.now.some(p => p.say === "stop")) P.hide(); wasRinging = r; }, 1000);
})();
