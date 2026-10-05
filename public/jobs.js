/* More things she just does (on top of quick.js), all without a brain and without internet:
     where things are        "the 10 mm socket is in the top drawer"  ...  "where's the 10 mm socket"
     read it to me           "read this" (whatever is held up to her camera), then "save that"
     step by step            "walk me through the oil change list"  ...  "next", "repeat", "back", "stop"
     voice memos             "take a memo", then talk: the words are kept, and the recording
     the day's rundown       "what's on today", or by herself at a set time once she sees someone
     music                   "play some music", "play <name>", "pause", "next", "louder", "what's playing"
   Each registers with Quick: recognized here, done on the spot, and the sentence she says back is returned. */
(() => {
  "use strict";
  const Q = window.Quick; if (!Q) return;
  const J = window.Jobs = {};
  const now = () => Date.now();
  const pad = n => String(n).padStart(2, "0");
  const dayStamp = (ms = now()) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
  const ago = ms => { const s = (now() - ms) / 1000; return s < 90 ? "just now" : s < 5400 ? Math.round(s / 60) + " minutes ago" : s < 129600 ? Math.round(s / 3600) + " hours ago" : Math.round(s / 86400) + " days ago"; };

  /* ============================== where things are ============================== */
  const PLACE = "in|on|under|behind|inside|next to|beside|by|at|above|below|near|on top of|in front of|underneath";
  // people and pets aren't "things": "my mom is in the hospital" is conversation, not a place to file
  const NOT_A_THING = /\b(mom|mum|mother|dad|father|wife|husband|son|daughter|brother|sister|friend|boss|girlfriend|boyfriend|kid|kids|baby|dog|cat|he|she|they|we|you|i|it|this|that|there|here|what|who|everything|something|nothing|problem|point|thing is)\b/i;
  Q.after.push(async (text, low) => {
    let m;
    // "I put the X in Y" / "remember the X is in Y" / "the X is in Y"
    if ((m = low.match(new RegExp(`^(?:i (?:just )?(?:put|left|keep|kept|stored|hid|parked|stuck|stashed|set) )(?:the |my |a |an )?(.+?) (${PLACE}) (.+)$`)))
      || (m = low.match(new RegExp(`^(?:remember (?:that )?|note (?:that )?|fyi,? |so you know,? |just so you know,? )(?:the |my )?(.+?) (?:is|are|goes|go|lives?|stays?|belongs?) (?:kept |stored |sitting |hanging )?(${PLACE}) (.+)$`)))
      || ((m = low.match(new RegExp(`^(?:the|my) (.+?) (?:is|are|goes|go|lives?|belongs?) (?:kept |stored |sitting |hanging )?(${PLACE}) ((?:the|my|a|an|that|your) .+)$`))) && m[1].split(" ").length <= 5 && m[3].split(" ").length <= 8)) {
      const thing = m[1].trim(), where = `${m[2]} ${m[3]}`.trim();
      if (NOT_A_THING.test(thing) || !window.Mind?.noteWhere) return null;
      Mind.noteWhere(thing, where, "told");
      return `Got it: the ${thing} ${/s$/.test(thing) && !/ss$/.test(thing) ? "are" : "is"} ${Q.yours(where)}.`;
    }
    // "where's the X" / "where did I put the X"
    if ((m = low.match(/^(?:where(?:'s| is| are| did i (?:put|leave|park|stash)| do i keep| can i find| would i find| have i put)|have you seen|do you know where(?: i put| i left)?|find)\s+(?:the |my |a |an )?(.+?)(?:\s+(?:at|kept|stored|go|is|are|again|right now))?$/))) {
      if (!window.Mind?.whereIs || NOT_A_THING.test(m[1])) return null;
      const hit = Mind.whereIs(m[1]);
      if (!hit) return null;                               // not something she was told about: her brain may still know
      const plural = /s$/.test(hit.name) && !/ss$/.test(hit.name);
      return `The ${hit.name} ${plural ? "are" : "is"} ${Q.yours(hit.where)}.${hit.exact ? "" : ` (That's the closest thing I know to "${m[1]}".)`} ${hit.source === "SAW" ? "I saw it there" : "You told me"} ${ago(hit.t)}.`;
    }
    return null;
  });

  /* ============================== read it to me ============================== */
  let lastRead = null;
  Q.after.push(async (text, low) => {
    if (/^(?:read (?:this|that|it)(?: to me| out| out loud| aloud)?|what does (?:this|that|it) say|what(?:'s| is) (?:this|that) say|read (?:me )?(?:this|that|the) (?:label|sign|page|text|note|letter|box|screen|paper|package|bottle|card|receipt)(?: to me)?|can you read (?:this|that))$/.test(low)) {
      let out = ""; try { out = await runTool("read_text", {}); } catch (e) { out = "FAILED: " + e.message; }
      out = String(out);
      if (/^FAILED/.test(out)) return /no camera|no picture/.test(out) ? "I can't open my camera." : /not installed|ocr/i.test(out) ? "My text reader isn't installed. In Termux, run install again." : "I couldn't read it: " + out.replace(/^FAILED:\s*/, "");
      if (/couldn't make out any text/i.test(out)) return "I can't make out any words. Hold it closer, flat, and in better light.";
      const body = out.replace(/^The text you can read[^\n]*\n/, "").replace(/\s*\n\s*/g, ". ").replace(/\s+/g, " ").replace(/\.\s*\./g, ".").trim();
      lastRead = { text: body, at: now() };
      return `It says: ${body.slice(0, 700)}${body.length > 700 ? " … and more. Say \"save that\" to keep all of it." : ""}`;
    }
    if (lastRead && now() - lastRead.at < 180000 && /^(?:save (?:that|it|this)|note (?:that|it) down|write (?:that|it) down|keep (?:that|it)|remember (?:that|it))$/.test(low)) {
      await writeFile("notes/notes.md", `- [${dayStamp()}] (read from a label) ${lastRead.text}\n`, true); lastRead = null;
      return "Saved to your notes.";
    }
    return null;
  });

  /* ============================== step by step ============================== */
  let walk = null;                                         // { name, steps, i, at }
  const stepLine = () => `Step ${walk.i + 1} of ${walk.steps.length}: ${walk.steps[walk.i]}.${walk.i === walk.steps.length - 1 ? " That's the last one." : ""}`;
  const STEP_WORDS = /^(?:(?:ok(?:ay)?|all right|alright|and|so)[, ]+)?(?:next(?: step| one)?|done|go on|continue|keep going|then what|what'?s next|and then|got it|check|repeat(?: that)?|again|say (?:that|it) again|what was that|one more time|back|go back|previous(?: step)?|last step|which step|what step(?: are we on)?|where (?:are|were) we|stop|quit|exit|cancel|that'?s enough|never ?mind|stop the (?:list|walkthrough|steps))$/;
  Q.expecting.push(text => !!walk && now() - walk.at < 1800000 && STEP_WORDS.test(Q.clean(text).toLowerCase()));
  Q.before.push(async (text, low) => {
    if (!walk || now() - walk.at > 1800000) { walk = null; return null; }
    if (!STEP_WORDS.test(low)) return null;
    walk.at = now();
    if (/stop|quit|exit|cancel|enough|never ?mind/.test(low)) { const n = walk.name; walk = null; return `Okay, leaving the ${n} list.`; }
    if (/which step|what step|where (?:are|were) we/.test(low)) return stepLine();
    if (/repeat|again|what was that|one more time/.test(low)) return stepLine();
    if (/back|previous|last step/.test(low)) { walk.i = Math.max(0, walk.i - 1); return stepLine(); }
    if (walk.i >= walk.steps.length - 1) { const n = walk.name; walk = null; return `That was the last step. The ${n} list is done.`; }
    walk.i++; return stepLine();
  });
  Q.after.push(async (text, low) => {
    const m = low.match(/^(?:walk me through|take me through|go through|step through|run through|guide me through|start|do)\s+(?:the |my )?(.+?)(?:\s+(?:list|checklist|steps|procedure))?(?:\s+(?:step by step|one (?:step|at a time|by one)).*)?$/);
    if (!m) return null;
    const steps = await Q.lists.read(m[1]);
    if (!steps.length) return /walk me through|take me through|step through|guide me through/.test(low) ? `I don't have a ${Q.lists.name(m[1])} list. Make one first: "add drain the oil to the ${Q.lists.name(m[1])} list".` : null;
    walk = { name: Q.lists.name(m[1]), steps, i: 0, at: now() };
    return `The ${walk.name} list, ${steps.length} ${steps.length === 1 ? "step" : "steps"}. Say "next" when you're ready for the next one. ${stepLine()}`;
  });

  /* ============================== voice memos ============================== */
  let memo = null;                                         // waiting for him to speak: { until }
  Q.expecting.push(() => !!memo && now() < memo.until);
  Q.capturing.push(() => !!memo && now() < memo.until);
  Q.before.push(async (text, low, raw) => {
    if (!memo) return null;
    if (now() > memo.until) { memo = null; return null; }
    memo = null;
    if (/^(?:never ?mind|cancel|forget it|stop)$/.test(low)) return "Okay, no memo.";
    const words = String(raw).trim(), d = new Date(), stamp = `${dayStamp()}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
    let kept = "";
    try {                                                  // the recording too, when she heard it with her own ears
      const c = window.Hearing?.lastClip;
      if (c && now() - c.at < 20000 && Hearing.toWav) { const r = await fetch(`/api/memo?name=${stamp}.wav`, { method: "PUT", headers: { "content-type": "audio/wav" }, body: Hearing.toWav(c.blocks, c.rate) }); if (r.ok) kept = ` (recording: memos/${stamp}.wav)`; }
    } catch {}
    await writeFile("notes/memos.md", `- [${dayStamp()} ${pad(d.getHours())}:${pad(d.getMinutes())}] ${words}${kept}\n`, true);
    const count = words.split(/\s+/).length;
    return `Memo saved, ${count} ${count === 1 ? "word" : "words"}${kept ? ", with the recording" : ""}: "${words.split(/\s+/).slice(0, 10).join(" ")}${count > 10 ? "…" : ""}"`;
  });
  Q.after.push(async (text, low) => {
    if (/^(?:take|record|make|start|save) (?:a |an |another )?(?:voice |quick )?(?:memo|voice note|recording|dictation)$|^(?:take|start) dictation$|^(?:memo|voice memo|new memo)$/.test(low)) {
      memo = { until: now() + 60000 };
      try { window.Hearing?.patience?.(3000, 120000); } catch {}       // a memo may have long pauses, and run for two minutes
      return "Go ahead.";
    }
    if (/^(?:read|play|what are|show)(?: me)?(?: back)? (?:my |the )?(?:last |latest |recent )?(?:voice )?memos?$|^what memos do i have$/.test(low)) {
      let lines = []; try { lines = (await readFile("notes/memos.md")).split("\n").filter(l => l.trim()); } catch {}
      if (!lines.length) return "You haven't made any memos yet. Say \"take a memo\".";
      const last = lines.slice(/last|latest/.test(low) ? -1 : -3).map(l => l.replace(/^- \[(\d{4}-\d\d-\d\d) (\d\d:\d\d)\]\s*/, (x, day, t) => `${day === dayStamp() ? "Today" : day} at ${t}: `).replace(/\s*\(recording: [^)]*\)/, ""));
      return (lines.length > last.length ? `You have ${lines.length} memos. The latest: ` : "") + last.join(" … ");
    }
    return null;
  });

  /* ============================== the day's rundown ============================== */
  J.rundown = async (greet = "") => {
    const t = now(), endToday = new Date(t).setHours(23, 59, 59, 999);
    const parts = [`${greet ? greet + " " : ""}It's ${Q.clock(t)} on ${Q.dateWords(t)}.`];
    const today = Q.reminders.filter(r => r.at <= endToday && r.kind !== "timer"), later = Q.reminders.filter(r => r.at > endToday);
    if (today.length) parts.push(`Today: ${today.map(r => `${r.kind === "alarm" ? "an alarm" : Q.yours(r.label) || "a reminder"} at ${Q.clock(r.at)}`).join("; ")}.`);
    else parts.push("Nothing is set for today.");
    if (later.length) parts.push(`Coming up: ${later.slice(0, 3).map(r => `${r.kind === "alarm" ? "an alarm" : Q.yours(r.label) || "a reminder"} ${Q.whenWords(r.at)}`).join("; ")}${later.length > 3 ? `, and ${later.length - 3} more` : ""}.`);
    try {
      const lists = [];
      for (const it of (await api("/api/files?path=notes")).items || []) if (/-list\.md$/.test(it.name)) { const n = (await Q.lists.read(it.name.replace(/-list\.md$/, "").replace(/-/g, " "))).length; if (n) lists.push(`${n} on the ${it.name.replace(/-list\.md$/, "").replace(/-/g, " ")} list`); }
      if (lists.length) parts.push(cap(lists.join(", ")) + ".");
    } catch {}
    try {                                                  // a watch he hasn't heard about (she was restarted, or he never said "I'm back")
      if (window.Watch?.on) parts.push(`I'm still watching the room, since ${Q.clock(Watch.started)}: ${Watch.events.length} ${Watch.events.length === 1 ? "thing" : "things"} so far.`);
    } catch {}
    return parts.join(" ");
  };
  Q.after.push(async (text, low) => {
    const m = low.match(/^(good morning|morning)?[,.! ]*(?:what'?s (?:on|happening|up|the plan)(?: for)? today|what(?:'s| is) today(?: look(?:ing)?)? like|what do i have (?:on |going on )?today|(?:give me |what'?s )?(?:the|my) (?:daily |morning )?(?:rundown|briefing|brief|summary|agenda|schedule)|brief me|what'?s my day(?: look(?:ing)?)? like|what'?s on (?:my|the) (?:agenda|schedule|plate)(?: today)?|anything (?:on )?today)?$/);
    if (!m || (!m[1] && !m[0].trim())) return null;
    if (m[1] && m[0].replace(m[1], "").replace(/[,.! ]/g, "") === "" && !settings.rundownOnMorning) return null;   // a bare "good morning" is a greeting, for her brain (unless he's switched this on)
    return J.rundown(m[1] ? "Good morning." : "");
  });
  // by herself, once a day at the time he set, as soon as there's someone to say it to
  setInterval(async () => {
    try {
      const at = settings.rundownAt; if (!at || settings.rundownDay === dayStamp()) return;
      if (window.Manners?.quietLeft()) return;                             // (told to be quiet: it keeps; the time is one he set, so night doesn't stop it)
      const [h, mi] = at.split(":").map(Number), due = new Date().setHours(h, mi, 0, 0);
      if (now() < due || now() - due > 8 * 3600000) return;                 // not yet, or the day has moved on
      const someone = (window.Vision?.faces || 0) > 0 || now() - (typeof lastTalk !== "undefined" ? lastTalk : 0) < 120000;
      if (!someone || (typeof talking !== "undefined" && talking) || (typeof busy !== "undefined" && busy) || window.Watch?.on || Q.ringing) return;
      settings.rundownDay = dayStamp(); saveSettings();
      const text = await J.rundown("Good morning."); transcriptLine("bot", text); await speak(text); window.lastSpokeAt = now(); window.Manners?.note();
    } catch {}
  }, 20000);

  /* ============================== music ============================== */
  const M = J.music = { audio: null, queue: [], i: 0, lib: null, libAt: 0 };
  J.musicOn = () => !!M.audio && !M.audio.paused;
  const titleOf = rel => rel.split("/").pop().replace(/\.[a-z0-9]+$/i, "").replace(/^\d+[\s._-]+/, "").replace(/[_]+/g, " ").trim();
  async function library() {
    if (!M.lib || now() - M.libAt > 120000) { try { M.lib = await api("/api/music"); M.libAt = now(); } catch { M.lib = { files: [] }; } }
    return M.lib.files || [];
  }
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function bar() {
    let el = document.querySelector("#musicBar");
    if (!M.queue.length) { el?.remove(); return; }
    if (!el) {
      el = document.createElement("div"); el.id = "musicBar";
      el.innerHTML = "<span></span><button aria-label='Previous'>⏮</button><button aria-label='Pause or play'>⏯</button><button aria-label='Next'>⏭</button><button aria-label='Stop'>✕</button>";
      const [prev, pp, next, stop] = el.querySelectorAll("button");
      prev.onclick = () => step(-1); pp.onclick = () => (M.audio.paused ? M.audio.play().catch(() => {}) : M.audio.pause()); next.onclick = () => step(1); stop.onclick = stopMusic;
      const fb = document.querySelector("#faceBar"); if (fb) fb.parentNode.insertBefore(el, fb); else document.body.append(el);
    }
    el.firstChild.textContent = "♪ " + titleOf(M.queue[M.i] || "");
  }
  function playCurrent() {
    if (!M.audio) {
      M.audio = new Audio(); M.audio.preload = "auto"; M.vol = 0.8;
      M.audio.onended = () => step(1, true);
      M.audio.onerror = () => { M.errors = (M.errors || 0) + 1; if (M.errors < 4) step(1, true); else stopMusic(); };
      M.audio.onplaying = () => { M.errors = 0; };
    }
    // her own voice comes through over the music: the music drops while she talks (the timer only runs while music plays)
    if (!M.volTimer) M.volTimer = setInterval(() => { if (M.audio) M.audio.volume = Math.max(0, Math.min(1, (typeof talking !== "undefined" && talking ? 0.2 : 1) * M.vol)); }, 250);
    M.audio.src = "/api/music/file?path=" + encodeURIComponent(M.queue[M.i]);
    M.audio.play().catch(e => { try { logEvent("error", { where: "music", detail: e.message }); } catch {} });
    bar();
  }
  function step(d, auto) {
    if (!M.queue.length) return;
    const n = M.i + d;
    if (n >= M.queue.length) { if (auto) return stopMusic(); M.i = 0; } else M.i = Math.max(0, n);
    playCurrent();
  }
  function stopMusic() { try { M.audio?.pause(); if (M.audio) M.audio.removeAttribute("src"); } catch {} clearInterval(M.volTimer); M.volTimer = null; M.queue = []; M.i = 0; bar(); }
  const afterSpeaking = fn => { let tries = 0; const t = setInterval(() => { if ((typeof talking === "undefined" || !talking) || ++tries > 40) { clearInterval(t); fn(); } }, 250); };
  const MUSIC_WORDS = /^(?:pause|pause (?:the |this )?(?:music|song)|stop|stop (?:the |this )?(?:music|song|playing)|quiet|resume|continue|keep playing|unpause|play|next|skip|skip (?:this|it|that)(?: one| song)?|next (?:song|one|track)|previous|back|go back|last (?:song|one)|previous (?:song|one|track)|louder|turn it up|volume up|up|quieter|softer|turn it down|volume down|down|what'?s playing|what(?:'s| is) this(?: song)?|what song is this|who is this)$/;
  Q.expecting.push(text => M.queue.length > 0 && MUSIC_WORDS.test(Q.clean(text).toLowerCase()));
  Q.before.push(async (text, low) => {
    if (!M.queue.length || !MUSIC_WORDS.test(low)) return null;
    if (/^(?:pause|quiet)/.test(low)) { M.audio.pause(); return "Paused."; }
    if (/^stop/.test(low)) { stopMusic(); return "Music off."; }
    if (/^(?:resume|continue|keep playing|unpause|play)$/.test(low)) { afterSpeaking(() => M.audio.play().catch(() => {})); return "Okay."; }
    if (/^(?:next|skip)/.test(low)) { afterSpeaking(() => step(1)); return "Next."; }
    if (/^(?:previous|back|go back|last)/.test(low)) { afterSpeaking(() => step(-1)); return "Going back."; }
    if (/louder|turn it up|volume up|^up$/.test(low)) { M.vol = Math.min(1, M.vol + 0.2); return M.vol >= 1 ? "That's as loud as I go. The rest is the phone's volume buttons." : "Louder."; }
    if (/quieter|softer|turn it down|volume down|^down$/.test(low)) { M.vol = Math.max(0.1, M.vol - 0.2); return "Quieter."; }
    return `This is ${titleOf(M.queue[M.i])}${M.queue[M.i].includes("/") ? ", from " + M.queue[M.i].split("/").slice(0, -1).join(", ") : ""}.`;
  });
  Q.after.push(async (text, low) => {
    let m;
    if (/^(?:play|put on|shuffle|start|give me)(?: me)?(?: some| my| the| a little)? ?(?:music|songs|tunes|tracks|playlist|jams)$|^shuffle(?: (?:it|everything|all))?$|^music$/.test(low)) {
      const files = await library();
      if (!files.length) return "I don't see any music on this phone. Put audio files in the phone's Music folder and ask again.";
      M.queue = shuffle(files); M.i = 0; afterSpeaking(playCurrent);
      return `Shuffling ${files.length === 1 ? "your one song" : "your " + files.length + " songs"}.`;
    }
    if ((m = low.match(/^(?:play|put on)(?: me)?(?: some| the song| the album| the artist| something by| anything by)?\s+(.+)$/))) {
      const want = m[1].replace(/^(?:some|the|my)\s+/, "").replace(/\s+(?:music|songs?|album)$/, "").trim();
      // not hers to take: her own synth songs, her games and so on go to the things that already handle them
      if (!want || (window.Abilities?.songList || []).some(s => s.replace(/_/g, " ") === want) || /\b(game|rock paper|trivia|hide and seek|simon|dead|a (?:sound|trick|joke)|with me|along)\b/.test(want)) return null;
      const files = await library(), words = want.replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
      const norm = f => f.toLowerCase().replace(/[^a-z0-9]+/g, " ");
      const hits = files.filter(f => words.every(w => norm(f).includes(w)));
      if (!hits.length) return null;                       // nothing by that name on the phone: let her brain decide what he meant
      const exact = hits.filter(f => norm(titleOf(f)).trim() === words.join(" "));
      M.queue = exact.length ? [...exact, ...hits.filter(f => !exact.includes(f))] : hits; M.i = 0; afterSpeaking(playCurrent);
      return hits.length === 1 || exact.length ? `Playing ${titleOf(M.queue[0])}.` : `Playing ${hits.length} songs that match ${want}, starting with ${titleOf(M.queue[0])}.`;
    }
    return null;
  });
})();
