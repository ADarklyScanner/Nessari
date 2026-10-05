/* Darkly Agent and her.
   Darkly Agent can ask her for a fixed list of named things (the list is in darkly.js, on the server side of this
   phone). This file is where they get done, and where he is asked first.

     reads (what's on a list, who's in the room, what's set) just happen.
     anything that changes something (say this out loud, set a reminder, add to a list, start the music) she asks him
       about first, out loud and with a Yes / No on screen. In Settings > Phone he can tick "always allow" for
       the ones he's happy to let through. A request the agent made right after reading something off the web is
       always asked, ticked or not, and she says so.
     he is always asked before notifications or the phone's location are sent.

   And the other way round: "ask Darkly how the trades did today" sends his words to the agent's own chat and she
   reads back the answer. Only when he says so: her own brains can't call the agent. */
(() => {
  "use strict";
  const A = window.Agent = { status: null, waiting: null, log: [] };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const yes = v => v === true || /^(?:true|on|yes|1|start)$/i.test(String(v).trim());
  const txt = (v, n = 300) => String(v ?? "").replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
  const quick = async sentence => { const r = await Quick.handle(sentence); if (!r) throw new Error("she didn't understand that request"); return r; };
  const listNames = async () => ((await api("/api/files?path=notes")).items || []).filter(i => /-list\.md$/.test(i.name)).map(i => i.name.replace(/-list\.md$/, "").replace(/-/g, " "));

  // ---- the things she can be asked for, by the same names the server declares ----
  const DO = {
    "robot.status": async () => ({ appOpen: true, time: new Date().toString(), batteryPercent: battery ? Math.round(battery.level * 100) : null, charging: battery ? !!battery.charging : null,
      brain: status.online && (status.hasKey || status.geminiKeyCount > 0) && settings.brain !== "local" ? "online" : status.local ? "offline (on the phone)" : "none",
      watchingTheRoom: !!window.Watch?.on, timersAndReminders: Quick.reminders.length, musicPlaying: !!window.Jobs?.musicOn?.(), stickFigure: !!window.Stick?.on, facesInView: window.Vision?.faces || 0 }),
    "robot.who_is_here": async () => ({ camera: !!(settings.vision && window.Vision?.available), facesInView: window.Vision?.faces || 0, description: window.People ? txt(await People.who(), 400) : "She can't tell who people are right now." }),
    "robot.reminders": async () => ({ count: Quick.reminders.length, items: Quick.reminders.map(r => ({ kind: r.kind, what: r.label || "", when: Quick.whenWords(r.at), at: new Date(r.at).toISOString(), repeats: r.repeat || "" })) }),
    "robot.list_read": async p => { const name = txt(p.list, 40); if (!name) return { lists: await listNames() }; return { list: name, items: await Quick.lists.read(Quick.lists.name(name)) }; },
    "robot.notes_search": async p => ({ query: txt(p.query, 80), found: await Quick.handle("what did i say about " + txt(p.query, 80)) || "Nothing found." }),
    "robot.watch_report": async () => {
      if (window.Watch?.on) return { watchingNow: true, since: new Date(Watch.started).toISOString(), report: Watch.report(Watch.events, Watch.started, Date.now()) };
      const last = (await Watch.sessions())[0]; if (!last) return { report: "She hasn't watched the room yet." };
      const ev = await Watch.load(last); return { watchingNow: false, report: Watch.report(ev, ev[0]?.t || Date.now(), ev[ev.length - 1]?.t || Date.now()) };
    },
    "robot.notifications": async () => ({ notifications: await Phone.readNotes() }),
    "robot.location": async () => { const l = (await api("/api/hw/extra?what=location")).result; if (!l || l.latitude == null) throw new Error("the phone didn't give a location"); return { latitude: l.latitude, longitude: l.longitude, accuracyMetres: l.accuracy ?? null }; },
    "robot.say": async p => { const t = txt(p.text, 500); if (!t) throw new Error("nothing to say"); transcriptLine("bot", t); await speak(t); window.lastSpokeAt = Date.now(); return { said: t }; },
    "robot.ask": async p => {
      const qn = txt(p.question, 300); if (!qn) throw new Error("no question");
      transcriptLine("bot", qn); await speak(qn); window.lastSpokeAt = Date.now();
      const answer = await hear(30000);
      return answer === null ? { answered: false, note: "He didn't answer within half a minute." } : { answered: true, answer };
    },
    "robot.remind": async p => { const r = await quick(`remind me ${txt(p.when, 80)} to ${txt(p.text, 160)}`); if (/^When\?/.test(r)) { await Quick.handle("never mind"); throw new Error(`she couldn't work out the time from "${txt(p.when, 80)}"`); } return { set: r }; },
    "robot.timer": async p => { const m = Number(p.minutes); if (!(m > 0 && m <= 24 * 60)) throw new Error("minutes must be between 1 and 1440"); return { set: await quick(`set a ${txt(p.label, 30)} timer for ${m} minutes`.replace(/\s+/g, " ")) }; },
    "robot.list_add": async p => { if (!txt(p.items)) throw new Error("nothing to add"); return { done: await quick(`add ${txt(p.items, 200)} to the ${txt(p.list, 40) || "to-do"} list`) }; },
    "robot.note": async p => { if (!txt(p.text)) throw new Error("nothing to note"); return { done: await quick(`note that ${txt(p.text, 300)}`) }; },
    "robot.flashlight": async p => { await api("/api/hw/extra?what=torch_" + (yes(p.on) ? "on" : "off")); return { flashlight: yes(p.on) ? "on" : "off" }; },
    "robot.volume": async p => { const n = Number(p.percent); if (!(n >= 0 && n <= 100)) throw new Error("percent must be 0 to 100"); return { volumePercent: await Phone.volume(Math.round(n), 0) }; },
    "robot.music": async p => { const w = txt(p.play, 80); return { result: /^(?:stop|off|pause|none)$/i.test(w) ? (await Quick.handle("stop the music")) || "Nothing was playing." : await quick(!w || /^(?:anything|something|shuffle|music|some music)$/i.test(w) ? "play some music" : "play " + w) }; },
    "robot.watch": async p => ({ result: yes(p.on) ? await Watch.start() : Watch.stop() })
  };
  A.can = id => !!DO[id];
  // what she's being asked to do, in words he can say yes or no to
  const SAYS = {
    "robot.say": p => `say: "${txt(p.text, 160).replace(/[.]+$/, "")}"`, "robot.ask": p => `ask you: "${txt(p.question, 160)}"`, "robot.remind": p => `remind you ${txt(p.when, 60)} to ${txt(p.text, 120)}`,
    "robot.timer": p => `start a ${txt(p.label, 30)} timer for ${Number(p.minutes) || "?"} minutes`.replace(/\s+/g, " "), "robot.list_add": p => `add ${txt(p.items, 120)} to the ${txt(p.list, 40) || "to-do"} list`,
    "robot.note": p => `write down: "${txt(p.text, 160)}"`, "robot.flashlight": p => `turn the flashlight ${yes(p.on) ? "on" : "off"}`, "robot.volume": p => `set my volume to ${Number(p.percent)} percent`,
    "robot.music": p => /^(?:stop|off|pause|none)$/i.test(txt(p.play)) ? "stop the music" : `play ${txt(p.play, 60) || "some music"}`, "robot.watch": p => yes(p.on) ? "start watching the room" : "stop watching the room",
    "robot.notifications": () => "send it the notifications on this phone", "robot.location": () => "tell it where this phone is"
  };

  // ---- waiting for him: a yes or no, or an answer to a question she was asked to put to him ----
  const YES = /^(?:yes|yeah|yep|yup|sure|ok(?:ay)?|go ahead|do it|fine|please do|allow(?: it)?|go for it|alright|all right)\b/i, NO = /^(?:no|nope|nah|don'?t|do not|stop|cancel|never ?mind|not now|deny|leave it)\b/i;
  function hear(ms, onlyYesNo = false) {
    return new Promise(resolve => {
      const done = v => { clearTimeout(t); A.waiting = null; card(null); resolve(v); };
      const t = setTimeout(() => done(null), ms);
      A.waiting = { onlyYesNo, done };
    });
  }
  if (window.Quick) {
    Quick.expecting.push(text => !!A.waiting && (!A.waiting.onlyYesNo || YES.test(Quick.clean(text)) || NO.test(Quick.clean(text))));
    Quick.before.push(async (text, low, raw) => {
      const w = A.waiting; if (!w) return null;
      if (!w.onlyYesNo) { w.done(txt(raw, 400)); return "Got it."; }
      if (YES.test(text)) { w.done(true); return "Okay."; }
      if (NO.test(text)) { w.done(false); return "Okay, I won't."; }
      return null;
    });
  }
  let cardEl = null;
  function card(text) {
    if (!text) { cardEl?.remove(); cardEl = null; return; }
    cardEl?.remove();
    cardEl = document.createElement("div"); cardEl.id = "agentCard";
    cardEl.innerHTML = `<p></p><div><button class="yes">Yes</button><button class="no ghost">No</button></div>`;
    cardEl.querySelector("p").textContent = text;
    cardEl.querySelector(".yes").onclick = () => A.waiting?.done(true); cardEl.querySelector(".no").onclick = () => A.waiting?.done(false);
    document.body.appendChild(cardEl);
  }
  async function confirm(cmd) {
    const what = (SAYS[cmd.actionId] || (() => cmd.actionId.replace(/^robot\./, "").replace(/_/g, " ")))(cmd.params || {});
    const line = `Darkly wants me to ${what}${/[.?!]"?$/.test(what) ? "" : "."}${cmd.requestedAfterReadingExternalContent ? " It asked right after reading something from the web." : ""} Should I?`;
    for (let i = 0; i < 40 && ((typeof busy !== "undefined" && busy) || (typeof talking !== "undefined" && talking)); i++) await sleep(500);   // not over the top of whatever she's saying
    transcriptLine("bot", line); card(line);
    const answer = hear(60000, true);
    try { await speak(line); window.lastSpokeAt = Date.now(); } catch {}
    return answer;
  }
  const allowed = id => !!(settings.agentAllow && settings.agentAllow[id]);
  async function run(cmd) {
    const act = (A.status?.actions || []).find(a => a.id === cmd.actionId);
    if (!act || !DO[cmd.actionId]) return { ok: false, error: "The robot doesn't have that action." };
    const needs = act.effect === "write" || act.alwaysConfirm || !!cmd.requiresConfirmation;     // (the phone's own list decides; the agent can ask for more caution, never less)
    const standing = allowed(act.id) && !act.alwaysConfirm && !cmd.requestedAfterReadingExternalContent;
    if (needs && !standing) {
      if (window.Watch?.on) return { ok: false, error: "She's watching the room and he isn't there to say yes, so it wasn't done." };
      const ok = await confirm(cmd);
      if (ok === null) return { ok: false, error: "Nobody answered on the phone within a minute, so it wasn't done." };
      if (!ok) return { declined: true };
    }
    try { return { ok: true, result: await DO[cmd.actionId](cmd.params || {}) }; }
    catch (e) { return { ok: false, error: String(e.message || e).slice(0, 300) }; }
  }

  // ---- collecting what Darkly asked for (the request is held open on this phone until there's something) ----
  let stopped = false, wakeUp = null;
  const nap = ms => new Promise(r => { wakeUp = r; setTimeout(r, ms); });       // (cut short the moment he connects it in Settings)
  async function loop() {
    for (;;) {
      if (stopped) return;
      try {
        if (!A.status?.configured) { await refresh(); if (!A.status?.configured) { await nap(60000); continue; } }
        const r = await api("/api/darkly/next");
        for (const n of r.news || []) await announce(n.text);
        for (const cmd of r.commands || []) {
          const out = await run(cmd);
          A.log.unshift({ at: Date.now(), what: cmd.actionId, outcome: out.declined ? "you said no" : out.ok ? "done" : out.error }); A.log = A.log.slice(0, 12);
          await api("/api/darkly/result", { method: "POST", body: JSON.stringify({ commandId: cmd.id, actionId: cmd.actionId, ...out }) }).catch(() => {});
          render();
        }
      } catch { await sleep(8000); }
    }
  }
  // Something the trader did, said in the room. She waits for a gap, doesn't interrupt herself, and says nothing
  // while she's watching the room or it's her quiet hours. It isn't added to what her brains re-read.
  async function announce(text) {
    try {
      if (!text || window.Watch?.on || settings.muted && document.hidden) return;
      if (settings.night && typeof nightNow === "function" && nightNow()) return;
      for (let i = 0; i < 40 && (talking || busy); i++) await sleep(1500);      // (not "while she's listening": when she always listens, that's always)
      const line = window.Agent.plain ? Agent.plain(text) : text;
      try { window.Stick?.news?.(text); } catch {}          // (a good day gets a cheer, a bad one a facepalm)
      transcriptLine("bot", line); logEvent("said", { text: line, brain: "none (Darkly's trader)" });
      await speak(line); window.lastSpokeAt = Date.now();
    } catch (e) { try { logEvent("error", { where: "darkly", detail: "couldn't say the trader's news: " + e.message }); } catch {} }
  }
  A.announce = announce;
  async function refresh() { try { A.status = await api("/api/darkly/status"); } catch {} render(); if (A.status?.configured) wakeUp?.(); return A.status; }
  A.refresh = refresh; A.run = run;

  // ---- "are you connected to Darkly?" : answered from what is actually the case, not from a brain's guess ----
  // (he may call it by the name in its address, too: "referral market")
  const nick = () => String(A.status?.host || "").split(".")[0].replace(/-(?:production|prod|staging|app)$/i, "").replace(/-/g, " ").trim();
  A.about = () => {
    const s = A.status || {};
    if (!s.configured) return "No. Darkly Agent isn't linked on this phone yet. It's in Settings, Phone, Darkly Agent: its address and its passcode.";
    if (!s.connected) return `It's set up, but I can't reach it right now${s.lastError ? ": " + s.lastError.replace(/\.$/, "") : ""}.`;
    return `Yes, I'm linked to Darkly Agent${nick() && !/^\d/.test(nick()) ? ", the one at " + nick() : ""}. Say "ask Darkly" and what you want, and I'll pass it on and read you the answer. It can ask me for things too, and I check with you before I do anything that changes something.`;
  };
  // one line for her brains, so they don't deny knowing it
  A.line = () => A.status?.configured ? `You're linked to Darkly Agent${nick() ? ` (he may also call it "${nick()}")` : ""}, his own assistant app that runs his trading, leads and schedules. When he says "ask Darkly ...", that is passed on for you and the answer comes back, and for a couple of minutes afterwards his replies go to it too. You can't message it on your own, and you don't know what it knows. If he wants something from it now, he says "ask Darkly" and then what he wants. If he wants it checked regularly, he can set a schedule by saying it, for example "every two hours ask Darkly what's going on" or "every weekday at 9 ask Darkly for today's plan"; you then ask it those exact words at those times and tell him what it says. "What did Darkly say" repeats the last report, "stop asking Darkly" ends the schedules. If he asks you to keep an eye on Darkly, tell him those phrases. It can ask you to do things, and you check with him first.` : "";
  // "how did Darkly do today", "any trades today": the trader's own numbers, read straight off, no brain and no AI call
  if (window.Quick) Quick.before.push(async (text, low) => {
    if (!/^(?:how(?:'s| is| did| are) (?:darkly|the (?:auto ?)?trader|(?:my |the )?(?:trading|trades|stocks|portfolio|account))(?: do(?:ing)?| go(?:ing)?| look(?:ing)?)?(?: today)?|(?:any|what) trades(?: today)?|did (?:darkly|the trader) (?:trade|buy|sell)(?: anything)?(?: today)?|what did (?:darkly|the trader) (?:do|trade|buy|sell)(?: today)?|darkly'?s day|what(?:'s| is) (?:my|the) account at)$/.test(low)) return null;
    if (!A.status?.configured) return "Darkly Agent isn't connected on this phone. Settings, Phone, Darkly Agent.";
    try { return (await api("/api/darkly/trading")).day; } catch (e) { return "I couldn't get that from Darkly: " + e.message; }
  });
  if (window.Quick) Quick.before.push(async (text, low) => {
    const name = `(?:the )?(?:dark ?l(?:y|ey|ee|ie)(?: agent)?|my agent|the agent${nick() ? "|" + nick().replace(/[^a-z0-9 ]/gi, "") : ""})`;
    if (new RegExp(`^(?:are you|you|is it|are we) (?:still )?(?:connected|linked|hooked up|talking|paired|synced)(?: up)? (?:to|with) ${name}\\b.*$`, "i").test(low)
      || new RegExp(`^(?:do you know|can you (?:talk to|reach|use|see)|what(?:'s| is)|what about|have you got|do you have) ${name}\\b.*$`, "i").test(low)
      || /^(?:or|and|what about|how about) (?:the |my )?[a-z']+(?: [a-z']+){0,2}\??$/.test(low) && !/\b(?:we|i|you|it|could|should|can|get|is|are|do|go)\b/.test(low) && Date.now() - askedAboutAt < 60000) { askedAboutAt = Date.now(); await refresh(); return A.about(); }   // ("or referral market?" right after)
    return null;
  });
  let askedAboutAt = 0;

  // ---- "ask Darkly ..." and the conversation that follows ----
  // The agent writes for a screen (headings, bullets, bold, tables, ticks). She reads it out as sentences.
  const plain = s => {
    const lines = String(s).replace(/```[\s\S]*?```/g, " ").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").split(/\n+/), out = [];
    for (let k = 0; k < lines.length; k++) {
      let l = lines[k];
      if (/^[\s|:+-]{3,}$/.test(l)) continue;                                              // the rule under a table's heading
      if (/\|/.test(l) && /^[\s|:+-]{3,}$/.test(lines[k + 1] || "")) continue;             // the table's heading itself
      if (/\|/.test(l)) l = l.split("|").map(c => c.trim()).filter(Boolean).join(", ");      // a table row: its cells, one after another
      l = l.replace(/[*_#`>]+/g, "").replace(/[←-⇿⌀-➿⬀-⯿️]|[\u{1F000}-\u{1FAFF}]/gu, "").replace(/^\s*(?:[-•]|\d+[.)])\s+/, "").replace(/\s+—\s+/g, ", ").replace(/\s{2,}/g, " ").trim();
      if (l) out.push(/[.!?:;,]$/.test(l) ? l : l + ".");
    }
    return out.join(" ").replace(/\s{2,}/g, " ").trim();
  };
  A.plain = plain;
  // Once he's asked Darkly something, what he says next is for Darkly too (its "want me to run it?" needs his "yes"),
  // until he says thanks, taps the chip away, or two minutes pass. Her own quick jobs (a timer, the time) still work.
  A.thread = { until: 0 };
  const inThread = () => Date.now() < A.thread.until;
  function chip() {
    let el = document.querySelector("#agentChip");
    if (!inThread()) { el?.remove(); return; }
    if (!el) { el = document.createElement("button"); el.id = "agentChip"; el.onclick = () => endThread(); document.body.appendChild(el); }
    el.textContent = "Talking to Darkly  ✕";
  }
  const endThread = () => { A.thread.until = 0; chip(); };
  setInterval(chip, 5000);
  async function toDarkly(message, { thread = true } = {}) {
    if (!A.status?.configured) return "Darkly Agent isn't connected on this phone yet. It's in Settings, Phone, Darkly Agent.";
    $("#heard").textContent = "asking Darkly…";
    let r; try { r = await api("/api/darkly/ask", { method: "POST", body: JSON.stringify({ message }) }); } catch (e) { return e.message; } finally { try { $("#heard").textContent = ""; } catch {} }
    const full = plain(r.reply); if (!full) return "Darkly didn't say anything.";
    if (thread) { A.thread.until = Date.now() + (/\?\s*$/.test(full) ? 180000 : 120000); chip(); }
    const bits = full.split(/(?<=[.!?])\s+/); let out = "";
    for (const b of bits) { if (out.length + b.length > 520) break; out += (out ? " " : "") + b; }
    out = out.trim() || full.slice(0, 500);
    if (out.length < full.length - 5) {
      transcriptLine("act", "Darkly: " + full.slice(0, 4000));
      const last = bits[bits.length - 1];                    // if it ended by asking him something, he should hear that part
      return out + (/\?$/.test(last) && !out.endsWith(last) ? " … " + last : " … The rest is in the chat.");
    }
    return out;
  }
  // ---- on a schedule: "every two hours ask Darkly what's going on", "every weekday at 9 ask Darkly for the plan" ----
  // Her brains still can't message Darkly on their own. A schedule is his instruction, given once: the exact words
  // he said are what's sent, at the times he said, and she reads the schedule back and waits for a yes before it
  // counts. What Darkly answers is said out loud (kept quiet at night and while she's watching the room) and kept
  // in a short list of reports; like the trader's news, it isn't put in what her brains re-read. A scheduled
  // question doesn't open the back-and-forth with Darkly, so what he says next is not passed on.
  const REPORTS = "darkly-reports.json", STATUS_Q = "What's going on? A short status: the trader, anything waiting on me, anything that went wrong.";
  A.reports = [];
  (async () => { try { const j = await loadJson(REPORTS, []); if (Array.isArray(j)) A.reports = j; } catch {} })();
  const keep = (asked, reply) => { A.reports.push({ t: Date.now(), asked, reply: String(reply).slice(0, 4000) }); A.reports = A.reports.slice(-20); writeFile(REPORTS, JSON.stringify(A.reports, null, 1)).catch(() => {}); };
  async function scheduled(r) {
    if (!A.status?.configured) return;
    const h = new Date().getHours(), night = settings.night && (h >= 23 || h < 7), interval = /^every:/.test(r.repeat || "");
    if (interval && night) return;                            // (a round-the-clock check doesn't run, or cost anything, while he's asleep)
    for (let i = 0; i < 60 && ((typeof busy !== "undefined" && busy) || (typeof talking !== "undefined" && talking)); i++) await sleep(1000);
    const reply = await toDarkly(r.label, { thread: false });
    keep(r.label, reply);
    const line = "Darkly: " + reply;
    transcriptLine("bot", line); logEvent("said", { text: line.slice(0, 300), brain: "none (Darkly, on his schedule)" });
    if (night || window.Watch?.on) return;
    try { window.Dark?.on && Dark.wake("Darkly's report"); } catch {}
    try { await speak(reply); window.lastSpokeAt = Date.now(); } catch {}
  }
  const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, "forty five": 45, "forty-five": 45 };
  const DARK = "dark ?l(?:y|ey|ee|ie)(?: agent)?";
  // -> { message, at, repeat, words } when the sentence is a schedule for Darkly, else null
  A.schedule = (text, now = Date.now()) => {
    const low = String(text).toLowerCase().replace(/[.!?]+$/, "").trim();
    const v = low.match(new RegExp("\\b(?:(?:ask|tell|have|get|ping) (?:the )?" + DARK + "[,:]?(?: to\\b)?|(?:check(?:[- ]?(?:up|in))?(?: up)?(?: on| in on| in with| with)|report (?:on|from)|update (?:on|from))(?: the)? " + DARK + ")"));
    if (!v) return null;
    const isAsk = /^(?:ask|tell|have|get|ping)/.test(v[0]), head = low.slice(0, v.index).trim(), tail = low.slice(v.index + v[0].length).trim();
    // when: "every two hours", "hourly", or a clock time / "in 20 minutes" ("today" in "any trades today" is part of the question)
    const sched = s => {
      const iv = s.match(/\b(?:every|each) (?:(\d+|an?|one|two|three|four|five|six|eight|ten|twelve|fifteen|twenty|thirty|forty[- ]five|half an?) )?(minutes?|mins?|hours?|hrs?)\b|\b(hourly)\b/);
      if (iv) {
        const n = iv[3] ? 1 : /half/.test(iv[1] || "") ? 0.5 : iv[1] ? (NUM[iv[1]] || +iv[1] || 1) : 1, mins = Math.max(15, Math.round(n * (iv[3] || /^h/.test(iv[2]) ? 60 : 1)));   // (never more often than every 15 minutes)
        return { at: now + mins * 60000, repeat: "every:" + mins, from: iv.index, to: iv.index + iv[0].length, words: mins % 60 ? `every ${mins} minutes` : mins === 60 ? "every hour" : `every ${mins / 60} hours` };
      }
      const w = Quick.when(s, now); if (!w || !(w.repeat || /\b(?:at (?:\d|noon|midday|midnight|half|quarter)|in (?:\d|an?\b|one|two|five|ten|half))/.test(s.slice(w.from, w.to)))) return null;
      if (s.slice(w.from, w.to).split(/\s+/).length > 7) return null;       // (two time words far apart: the words between them are the question, not a time)
      return { at: w.at, repeat: w.repeat, from: w.from, to: w.to, words: w.repeat ? (w.repeat === "daily" ? "every day" : w.repeat === "weekdays" ? "every weekday" : "every " + w.repeat) + " at " + Quick.clock(w.at) : Quick.whenWords(w.at) };
    };
    // the schedule comes before "ask Darkly", or at one end of what follows it
    let s, message;
    if (head) {
      s = sched(head); if (!s) return null;
      if (!/^(?:and|then|please|can you|could you|i want you to|you (?:can|should)|schedule(?: a| an)?(?: task| check| check[- ]?up)?(?: to)?|\s)*$/.test((head.slice(0, s.from) + " " + head.slice(s.to)).trim())) return null;
      message = tail;
    } else {
      s = sched(tail); if (!s) return null;
      if (s.from > 1 && s.to < tail.length - 1 && !/^every:/.test(s.repeat)) return null;   // (a time in the middle of the question belongs to the question)
      message = (tail.slice(0, s.from) + " " + tail.slice(s.to)).replace(/\s+/g, " ").trim();
    }
    message = message.replace(/^(?:and|then)\s+/, "").replace(/\s+and$/, "").trim();
    if (!isAsk || /^(?:(?:and )?(?:tell|let) me (?:know )?)?(?:what(?:'s| is) (?:going on|happening|up))?$/.test(message)) message = isAsk && !message ? "" : (isAsk ? message : STATUS_Q);
    if (!message) return null;
    return { message, at: s.at, repeat: s.repeat, words: s.words };
  };
  let nested = false;
  if (window.Quick) {
    Quick.jobs.darkly = scheduled;
    Quick.before.push(async (text, low, raw) => {
      // what Darkly last reported
      if (new RegExp("^(?:what did " + DARK + " (?:say|report)|(?:any (?:word|news|report|update)s? from|(?:last|latest) (?:report|update) from|what(?:'s| is) the (?:latest|last) from) " + DARK + "|" + DARK + "(?:'s)? (?:last |latest )?reports?)$").test(low)) {
        const r = A.reports[A.reports.length - 1]; return r ? `${Quick.whenWords(r.t)[0].toUpperCase() + Quick.whenWords(r.t).slice(1)}, Darkly said: ${r.reply.slice(0, 600)}` : "Darkly hasn't reported anything yet.";
      }
      // what's scheduled, and stopping it
      const mine = () => Quick.reminders.filter(r => r.kind === "darkly");
      if (new RegExp("^(?:what(?:'s| is| are)? (?:scheduled|(?:my |the )?" + DARK + " (?:schedules?|checks?|tasks?))(?: (?:for|with) " + DARK + ")?|what (?:do|are) you (?:ask(?:ing)?|check(?:ing)?) " + DARK + "(?: for| about)?)$").test(low)) {
        const l = mine(); return l.length ? "Scheduled for Darkly: " + l.map(r => `"${r.label}" ${Quick.everyWords(r) || Quick.whenWords(r.at)}`).join("; ") + "." : "Nothing is scheduled for Darkly.";
      }
      if (new RegExp("^(?:stop|cancel|quit|no more|turn off|delete|remove|clear) (?:asking |checking (?:on |in (?:on |with ))?|pinging |(?:all )?(?:the |my )?)" + DARK + "(?:'s)?(?: (?:schedules?|checks?|check[- ]?ups?|tasks?|reports?|updates?))?$").test(low)) {
        const l = mine(); l.forEach(r => Quick.remove(r)); return l.length ? `Okay, I've stopped ${l.length === 1 ? "that" : "all " + l.length}.` : "Nothing was scheduled for Darkly.";
      }
      const s = A.schedule(text); if (!s) return null;
      if (!A.status?.configured) return "Darkly Agent isn't connected on this phone yet. It's in Settings, Phone, Darkly Agent.";
      // read back, and a yes before it counts: from then on these words go to Darkly without him being asked again
      const line = `${s.words[0].toUpperCase() + s.words.slice(1)}, I'll ask Darkly: "${s.message}". Okay?`;
      transcriptLine("bot", line); card(line); const answer = hear(30000, true);
      try { await speak(line); window.lastSpokeAt = Date.now(); } catch {}
      const ok = await answer;
      if (!ok) return ok === false ? "Okay, not scheduled." : "I didn't hear a yes, so I didn't schedule it.";
      Quick.add({ at: s.at, label: s.message, kind: "darkly", repeat: s.repeat });
      return `Scheduled. Say "stop asking Darkly" to end it.`;
    });
    // a reply while the conversation with Darkly is open
    Quick.before.push(async (text, low, raw) => {
      if (nested || !inThread() || A.waiting || Quick.ringing) return null;
      // Only what he actually said or typed goes to Darkly. A nod or a shake of the head that her camera saw arrives
      // here as a note in brackets ("(he shakes his head no)"); that is for her, never for the agent.
      if (/^\s*\(/.test(String(raw))) return null;
      const said = String(raw).trim().toLowerCase().replace(/[.!?,]+$/, "");
      if (/^(?:thanks|thank you|that'?s all|that is all|never ?mind|forget it|stop|done|ok(?:ay)?,? thanks|ok(?:ay)?,? thank you|bye|we'?re done|end|that'?s it)$/.test(said)) { endThread(); return "Okay."; }
      if (!text) return null;
      nested = true; let mine = null; try { mine = await Quick.handle(raw); } catch {} finally { nested = false; }
      if (mine) return mine;                                  // one of her own jobs (a timer, the time, a list): hers
      // A bare "yes" that she HEARD could have come from the TV, and Darkly may act on it (run the auto-trader).
      // So a heard yes is read back first. A typed one, and anything longer, goes straight through.
      const spoken = !!window.inputHeard;
      if (spoken && low.split(/\s+/).length <= 3 && YES.test(text)) {
        const line = `Tell Darkly "${text}"?`;
        transcriptLine("bot", line); card(line); const answer = hear(20000, true);
        try { await speak(line); window.lastSpokeAt = Date.now(); } catch {}
        const ok = await answer;
        if (!ok) return ok === false ? "Okay, I didn't send it." : "I didn't hear a yes, so I didn't send it.";
      }
      return toDarkly(text);
    });
    Quick.after.push(async (text) => {
      const m = text.match(/^(?:ask|tell|have|get) (?:the )?(?:dark ?l(?:y|ey|ee|ie)(?: agent)?|agent)[,:]?\s+(?:to\s+)?(.{2,})$/i) || text.match(/^dark ?l(?:y|ey|ee|ie)(?: agent)?[,:]\s*(.{2,})$/i);
      if (!m) return null;
      if (A.status?.configured) try { speak("Asking Darkly."); } catch {}
      return toDarkly(m[1]);
    });
  }

  // ---- Settings > Phone > Darkly Agent ----
  function render() {
    const box = document.querySelector("#agentBox"); if (!box) return;
    const s = A.status || {};
    document.querySelector("#agentState").textContent = !s.configured ? "Not connected." : s.connected ? `Connected to ${s.host}. It has asked for ${s.asked} thing${s.asked === 1 ? "" : "s"} since she started.` : `Set up for ${s.host}, but not reachable right now${s.lastError ? ": " + s.lastError : "."}`;
    document.querySelector("#agentForm").hidden = !!s.configured; document.querySelector("#btnAgentOff").hidden = !s.configured;
    const list = document.querySelector("#agentAllow"); list.innerHTML = ""; list.hidden = !s.configured;
    {                                                      // her saying what the trader did
      const l = document.createElement("label"); l.className = "check";
      l.innerHTML = `<span><b>Say what the trader does</b></span><input type="checkbox">`;
      const c = l.querySelector("input"); c.checked = s.trades !== false;
      c.onchange = async () => { try { A.status = await api("/api/darkly/trades", { method: "POST", body: JSON.stringify({ on: c.checked }) }); } catch {} };
      list.appendChild(l);
    }
    for (const a of (s.actions || []).filter(a => a.effect === "write")) {
      const l = document.createElement("label"); l.className = "check";
      l.innerHTML = `<span><b></b></span><input type="checkbox">`;
      l.querySelector("b").textContent = "Always allow: " + a.id.replace(/^robot\./, "").replace(/_/g, " ");
      const c = l.querySelector("input"); c.checked = allowed(a.id);
      c.onchange = () => { settings.agentAllow = { ...(settings.agentAllow || {}), [a.id]: c.checked }; saveSettings(); };
      list.appendChild(l);
    }
    const log = document.querySelector("#agentLog"); log.textContent = A.log.length ? A.log.map(x => `${new Date(x.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}  ${x.what.replace(/^robot\./, "")}: ${x.outcome}`).join("\n") : "";
  }
  const on = (id, fn) => { const el = document.querySelector(id); if (el) el.onclick = fn; };
  on("#btnAgentOn", async () => {
    const url = document.querySelector("#agentUrl").value, pass = document.querySelector("#agentPass").value, st = document.querySelector("#agentState");
    st.textContent = "Connecting…";
    try { A.status = await api("/api/darkly/connect", { method: "POST", body: JSON.stringify({ url, passcode: pass }) }); document.querySelector("#agentPass").value = ""; render(); wakeUp?.(); }
    catch (e) { st.textContent = e.message; }
  });
  on("#btnAgentOff", async () => { try { A.status = await api("/api/darkly/connect", { method: "DELETE" }); } catch {} render(); });
  refresh().then(loop);
  setInterval(() => { if (!document.hidden && !document.querySelector("#panel")?.hidden && !document.querySelector("#tab-phone")?.hidden) refresh(); }, 20000);   // (the tab counts as shown inside a closed panel)
})();
