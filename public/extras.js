// More things she can do, built on her on-phone senses:
//  - tools for the online brains (count fingers, learn a gesture, name a marker tag, read text, read notifications,
//    which note is that, hum it back, remember this place...)
//  - games that need real eyes or ears (scavenger hunt, what's missing, pose Simon Says, finger math, follow my finger,
//    balance, guess the sound, match my note)
//  - "offline skills": the small offline brain can't call tools, so plain requests ("how many fingers", "play
//    scavenger hunt", "where's my charger") are recognized here, done for real, and the result handed to it to say.
//  - NFC tags as triggers, and opt-in automatic photos.
(() => {
  "use strict";
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const now = () => performance.now();
  const V = () => window.Vision;
  const E = window.Extras = {};

  // =============================== tools ===============================
  const obj = (properties = {}, required = []) => ({ type: "object", properties, required });
  E.tools = [
    { name: "count_fingers", description: "Instantly check his hand in front of your camera (offline): how many fingers he's holding up, any hand sign (ok, rock on, finger gun...), and which way he's pointing.", input_schema: obj() },
    { name: "learn_gesture", description: "Learn a hand gesture he's holding up right now and give it a name. Optionally link it to one of your tricks so the gesture starts that trick. He must hold the gesture still in front of your camera while you call this.",
      input_schema: obj({ name: { type: "string" }, trick: { type: "string", description: "optional trick name to run when you see this gesture" } }, ["name"]) },
    { name: "forget_gesture", description: "Forget a hand gesture he taught you.", input_schema: obj({ name: { type: "string" } }, ["name"]) },
    { name: "see_tags", description: "List the printed marker tags (little black-and-white squares) in view right now, where they are and roughly how far, plus every tag you have a name for. Offline and instant.", input_schema: obj() },
    { name: "name_tag", description: "Give a marker tag a name (what it's stuck on: charger, toolbox, kitchen door...). With no id, names the single tag currently in view. Optionally link a trick to run when you see it.",
      input_schema: obj({ name: { type: "string" }, id: { type: "number" }, trick: { type: "string" } }, ["name"]) },
    { name: "forget_tag", description: "Forget a marker tag's name (by name or number).", input_schema: obj({ tag: { type: "string" } }, ["tag"]) },
    { name: "read_text", description: "Read printed text in front of your camera with the phone's own text reader (offline, no internet): labels, signs, pages, model numbers. Returns the text it found. For handwriting or tricky text, use look instead if you're online.", input_schema: obj() },
    { name: "read_notifications", description: "Read the notifications currently showing on this phone (which app, title, text). Only when he asks.", input_schema: obj() },
    { name: "listen_pitch", description: "Listen for a couple of seconds and tell which musical note he's singing, humming, whistling or playing, and whether it's in tune.", input_schema: obj({ seconds: { type: "number" } }) },
    { name: "hum_back", description: "Listen to him hum, sing or whistle a tune for a few seconds, then play the same tune back on your synthesizer.", input_schema: obj({ seconds: { type: "number" }, instrument: { type: "string" } }) },
    { name: "remember_face", description: "Learn the face of the person in front of your camera so you recognize them from now on (stored only on this phone). Use when he introduces someone or himself: 'this is Sam', 'remember my face'. They should face you for a few seconds.",
      input_schema: obj({ name: { type: "string" }, notes: { type: "string", description: "optional: one line about who they are" } }, ["name"]) },
    { name: "who_is_here", description: "Check who is in front of your camera right now: names of people you know by face, and whether there are strangers. Offline.", input_schema: obj() },
    { name: "forget_face", description: "Forget someone's face (delete their face print).", input_schema: obj({ name: { type: "string" } }, ["name"]) },
    { name: "list_people", description: "List everyone you know by face, how often you've seen them and when last.", input_schema: obj() },
    { name: "note_about_person", description: "Add a short note about a person you know by face (who they are, what they like, how to greet them).", input_schema: obj({ name: { type: "string" }, note: { type: "string" } }, ["name", "note"]) },
    { name: "phone_routines", description: "List the phone tasks you've learned to do from memory (these work with no internet and no AI).", input_schema: obj() },
    { name: "forget_phone_routine", description: "Forget a learned phone routine, so next time you work the task out afresh.", input_schema: obj({ goal: { type: "string" } }, ["goal"]) },
    { name: "self_check", description: "Run a check of every part of you (brains, hearing, voice, camera, vision, sensors, battery, temperature, memory, storage) and get the results. Use for 'are you okay', 'systems check', or when something seems wrong with you.", input_schema: obj() },
    { name: "calibrate_ears", description: "Teach yourself which way is up for sound direction: he claps once right above the top edge of the phone and you note which microphone heard it first. Also reports whether the phone gives you two microphones at all.", input_schema: obj() },
    { name: "name_room", description: "He tells you what room this is ('this is the kitchen'). You remember how it looks, recognize it later, and remember which room things were in.", input_schema: obj({ name: { type: "string" } }, ["name"]) },
    { name: "which_room", description: "Which room are you in, going by how it looks?", input_schema: obj() },
    { name: "learn_thing", description: "He's holding up a particular object and telling you its name ('this is Frank', 'this is my good screwdriver'). Remember what it looks like so you recognize that exact thing later. He must hold it in the middle of your view.", input_schema: obj({ name: { type: "string" } }, ["name"]) },
    { name: "remember_place", description: "Remember where you are right now under a name (home, workshop, mom's house), using the phone's location. Later you'll know when you're there again.", input_schema: obj({ name: { type: "string" } }, ["name"]) },
    { name: "hearing_test", description: "Test your own hearing: records five seconds from your microphone, measures how loud his voice is against the room, and has the phone's own hearing write down what it heard. Use it when he says you're not hearing him, or asks you to test your ears or microphone. Ask him to say a sentence while it runs.", input_schema: obj() },
    { name: "hands", description: "Use your two floating hands. gesture: one of " + (window.Hands?.list || []).join(", ") + ". Or count: show a number 0-10 on your fingers. Or show: false to put your hands away, true to bring them back. Use them like a person would: wave hello, thumbs up, shrug, facepalm, count along.",
      input_schema: obj({ gesture: { type: "string" }, count: { type: "number" }, show: { type: "boolean" } }) },
    { name: "move", description: "Move your body. The figure on your screen IS your body: head, arms, hands, legs and feet. When he asks you to do something with it (stand on one foot, lift your left foot, wave, bow, nod, shrug, point, salute, dance, jumping jacks, a handstand, a cartwheel, juggle...), do it with this, then talk about it as something you did, because you did. If only your face is showing, you step out as your whole figure for it.",
      input_schema: obj({ move: { type: "string", description: "what to do, in plain words: 'stand on one foot', 'lift your right foot', 'wave', 'bow', 'dance', 'handstand'" } }, ["move"]) },
    { name: "screen", description: "Turn your screen dark (pure black; you keep seeing, hearing and talking, it just saves the display and the battery) or bring your face back. Use when he says 'go dark', 'screen off', 'lights out', 'screen on', 'show your face'. Also switches how you look: 'light' = a simple stick figure of you on black (light mode, much less work for the phone), 'avatar' (or 'face', the same thing) = your avatar: your full face if you are Nessari, otherwise your own body in colour. With 'light' you can also give a colour for the figure.", input_schema: obj({ state: { type: "string", enum: ["dark", "on", "light", "avatar", "face"] }, color: { type: "string", enum: ["white", "gray", "dim", "purple", "pink", "red", "orange", "yellow", "green", "cyan", "blue"] } }, ["state"]) },
    { name: "switch_camera", description: "Switch which of the phone's cameras you see through: front (the screen side, facing him), back (the other side), other (flip to the one you're not using), or auto (you pick by yourself again, which you normally do: whichever side shows more, a face first). Front, back or other holds for 20 minutes. Use when he says 'switch cameras', 'flip the camera', 'use your back camera', 'pick your camera yourself'.", input_schema: obj({ which: { type: "string", enum: ["front", "back", "other", "auto"] } }) },
    { name: "where_am_i", description: "Check the phone's location and tell which remembered place you're at or near (or that it's somewhere new).", input_schema: obj() },
    { name: "weather", description: "The real weather outside right now and the forecast for today and the next two days (needs internet). Leave place empty for where he lives.", input_schema: obj({ place: { type: "string", description: "A town, only if he asks about somewhere else" } }) },
    { name: "find", description: "Look something up from a public service (needs internet). kind is one of: define, synonyms, rhymes, money, crypto, stock, scores, quakes, joke, fact, quote, onthisday, holiday, sun, air, alerts, timein, recipe, drink, lottery, show, space, translate, country. query depends on the kind: a word; amount|from|to for money; a coin; a ticker or company; league or league|team for scores; a city for timein; a dish; a drink; powerball or mega; a show; text|language for translate; a country. Use it instead of guessing prices, scores, times or facts.", input_schema: obj({ kind: { type: "string" }, query: { type: "string" } }, ["kind"]) },
    { name: "news", description: "Current news headlines (needs internet): leave topic empty for the front page, or give one (\"AI\", \"Reno\", a company, a team). Use it when he asks what's new, what's happening or for news, instead of saying you have no news feed. Returns titles and where they're from.", input_schema: obj({ topic: { type: "string" } }) },
    { name: "look_up", description: "Look something up on Wikipedia (needs internet): a person, place, thing or event. Use it when he asks about a fact you aren't sure of. Returns the article's summary.", input_schema: obj({ query: { type: "string" } }, ["query"]) }
  ];
  // =============================== her desk, as tools ===============================
  // What the plain words already do for timers, lists and music (quick.js, jobs.js), now for her online brains too, so
  // "cancel my pizza timer", "put eggs on the shopping list" or "skip this song" don't depend on his exact wording.
  // Each goes through the same stores and the same code the plain words use (Quick.reminders, Quick.lists, Quick.handle
  // for the music), so there is one place that knows how they work.
  const Qk = () => window.Quick, onHisOwn = () => { try { return !!autoTurn; } catch { return false; } };
  const KINDS_MINE = ["timer", "alarm", "reminder"];
  const clock = ms => Qk().clock(ms);
  const describeR = r => { const Q = Qk(), rep = Q.everyWords?.(r), left = r.kind === "timer" ? `${Q.span((r.at - Date.now()) / 1000)} left` : Q.whenWords(r.at);
    return `[${r.id}] ${r.kind}${r.label && r.label !== "timer" ? ` "${r.label}"` : ""}, ${left}${rep ? ", " + rep : ""}`; };
  async function manageTimers(i) {
    const Q = Qk(); if (!Q?.reminders) return "FAILED: timers aren't loaded.";
    const a = String(i.action || "list").toLowerCase(), mine = () => Q.reminders.filter(r => KINDS_MINE.includes(r.kind));
    const aimed = () => {                                               // which ones he means: an id, or a kind and some of the label
      if (i.id) return Q.reminders.filter(r => r.id === i.id);
      const kind = KINDS_MINE.find(k => new RegExp("^" + k).test(String(i.kind || "").toLowerCase())), lab = String(i.label || "").toLowerCase();
      return mine().filter(r => (!kind || r.kind === kind) && (!lab || (r.label || "").toLowerCase().includes(lab)));
    };
    if (a === "list") return mine().length ? mine().map(describeR).join("\n") : "Nothing is set.";
    if (a === "cancel" || a === "snooze") {
      if (onHisOwn()) return "FAILED: you only change his timers when he asks.";
      let hit = a === "snooze" && Q.ringing ? [Q.ringing] : aimed();
      if (!hit.length) return "FAILED: no timer, alarm or reminder matches that. Use manage_timers list.";
      if (hit.length > 1 && !i.all && a === "cancel") return `FAILED: which one? ${hit.map(describeR).join("; ")}. Give the id, or all: true.`;
      if (a === "cancel") { hit.forEach(r => Q.remove(r)); return hit.length === 1 ? `Cancelled ${hit[0].kind}${hit[0].label && hit[0].label !== "timer" ? ` "${hit[0].label}"` : ""}.` : `Cancelled ${hit.length}.`; }
      if (hit.length > 1) return `FAILED: which one? ${hit.map(describeR).join("; ")}.`;
      const r = hit[0], secs = Math.max(30, Math.min(7200, Math.round(+i.seconds || 300)));
      Q.remove(r); const n = Q.add({ at: Date.now() + secs * 1000, label: r.label, kind: r.kind }); return `Snoozed for ${Q.span(secs)}: ${describeR(n)}.`;
    }
    if (a === "alarm" || a === "remind" || a === "set") {
      const kind = a === "alarm" ? "alarm" : a === "remind" ? "reminder" : "timer";
      let at = 0, repeat = "";
      if (i.time) {
        const t = String(i.time), w = Q.when(/^(in|at|on|every|tomorrow|tonight|today|this|next|around|noon|midnight)\b/i.test(t) ? t : "at " + t);
        if (!w) return `FAILED: couldn't make a time of "${t}". Try "6:30 pm", "tomorrow at 7" or "every weekday at 8 am".`;
        at = w.at; repeat = w.repeat;
      } else if (+i.seconds > 0) at = Date.now() + Math.min(+i.seconds, 30 * 86400) * 1000;
      else return "FAILED: give a time (like \"6:30 pm\") or seconds.";
      const r = Q.add({ at, label: kind === "timer" ? i.label || "timer" : i.label || "", kind, repeat });
      return `${kind[0].toUpperCase() + kind.slice(1)} set: ${describeR(r)}.`;
    }
    return "FAILED: action is list, cancel, snooze, set, alarm or remind.";
  }
  const toItems = v => (Array.isArray(v) ? v : String(v || "").split(/\n|\s*,\s*(?:and\s+)?|\s+and\s+/i)).map(x => String(x).replace(/^[-*]\s*/, "").trim().replace(/^(?:some|a|an|the)\s+/i, "").replace(/[.!?]+$/, "")).filter(Boolean);
  async function listsTool(i) {
    const Q = Qk(); if (!Q?.lists) return "FAILED: lists aren't loaded.";
    const a = String(i.action || "read").toLowerCase();
    if (a === "all") {
      let names = []; try { names = ((await api("/api/files?path=notes")).items || []).filter(f => /-list\.md$/.test(f.name)).map(f => f.name.replace(/-list\.md$/, "").replace(/-/g, " ")); } catch {}
      return names.length ? "Lists: " + names.join(", ") + "." : "No lists yet.";
    }
    const raw = String(i.list || i.name || "shopping").trim(), file = /\blist$/i.test(raw) ? raw : raw + " list", nm = Q.lists.name(file);
    const cur = await Q.lists.read(file);
    if (a === "read") return cur.length ? `The ${nm} list has ${cur.length} thing${cur.length === 1 ? "" : "s"}: ${Q.lists.say(cur)}.` : `The ${nm} list is empty.`;
    if (onHisOwn()) return "FAILED: you change his lists when he asks.";
    if (a === "clear") { await Q.lists.write(file, []); return `The ${nm} list is empty now.`; }
    const items = toItems(i.items ?? i.item);
    if (!items.length) return "FAILED: which items?";
    if (a === "add") {
      const added = items.filter((x, k) => !cur.some(c => c.toLowerCase() === x.toLowerCase()) && items.findIndex(y => y.toLowerCase() === x.toLowerCase()) === k);
      await Q.lists.write(file, [...cur, ...added]); try { E.body("nod"); } catch {}
      return added.length ? `Added ${Q.lists.say(added)} to the ${nm} list.` : `Already on the ${nm} list.`;
    }
    if (a === "remove") {
      const gone = items.map(x => x.toLowerCase()), kept = cur.filter(c => !gone.some(x => c.toLowerCase() === x || c.toLowerCase().includes(x)));
      if (kept.length === cur.length) return `Nothing like that is on the ${nm} list.`;
      await Q.lists.write(file, kept); return `Removed. ${kept.length ? kept.length + " left." : "The list is empty now."}`;
    }
    return "FAILED: action is add, read, remove, clear or all.";
  }
  // his music (the files on the phone), through the same words he'd say: jobs.js owns the player
  async function musicTool(i) {
    const Q = Qk(), J = window.Jobs; if (!Q?.handle || !J?.music) return "FAILED: the music player isn't loaded.";
    const a = String(i.action || "play").toLowerCase(), M = J.music;
    if (a === "play") { const q = String(i.query || "").trim(); return (await Q.handle(q ? "play " + q : "play some music")) || `FAILED: couldn't start ${q || "music"}.`; }
    if (a === "shuffle") return (await Q.handle("shuffle")) || "FAILED: couldn't shuffle.";
    const words = { pause: "pause", resume: "resume", next: "next", previous: "previous", stop: "stop", now: "what's playing", louder: "louder", quieter: "quieter" }[a];
    if (!words) return "FAILED: action is play, pause, resume, next, previous, shuffle, stop, now, louder or quieter.";
    if (!M.queue.length) return "Nothing is playing right now.";
    return (await Q.handle(words)) || "Okay.";
  }
  async function watchTool(i) {
    const W = window.Watch; if (!W) return "FAILED: room watch isn't loaded.";
    if (i.on === false) return W.stop();
    if (onHisOwn()) return "FAILED: you watch the room when he asks (he says he's leaving).";
    return await W.start();
  }
  async function switchTool(i) {
    if (onHisOwn()) return "FAILED: you switch personality when he asks.";
    const T = window.Tricks; if (!T?.becomePersona) return "FAILED: not loaded.";
    const names = (typeof PRESETS === "object" ? Object.values(PRESETS).map(p => p.name) : ["Nessari", "Gus", "Sparky", "Robot"]);
    if (!i.name) return `You are ${personality.name}. You can be: ${names.join(", ")}.`;
    const now = await T.becomePersona(String(i.name));
    if (!now) return `FAILED: no personality called "${i.name}". They are: ${names.join(", ")}.`;
    try { window.Who?.mark?.(); } catch {}
    return now === personality.name && String(i.name).toLowerCase() === String(now).toLowerCase() ? `Now ${now}. Everything after this is theirs, in their own voice.` : `Now ${now}.`;
  }
  E.tools.push(
    { name: "manage_timers", description: "His timers, alarms and reminders. action: list (shows each with its id), cancel (by id, or kind + part of the label; all: true for several), snooze (the one ringing, or a named one; seconds, default 300), set (a timer: seconds + label), alarm (time like \"6:30 pm\" or \"tomorrow at 7\" or \"every weekday at 8 am\"), remind (time + label of what for). set_timer is quicker for a plain countdown.",
      input_schema: obj({ action: { type: "string", enum: ["list", "cancel", "snooze", "set", "alarm", "remind"] }, id: { type: "string" }, kind: { type: "string", enum: ["timer", "alarm", "reminder"] }, label: { type: "string" }, time: { type: "string" }, seconds: { type: "number" }, all: { type: "boolean" } }, ["action"]) },
    { name: "lists", description: "His lists (shopping, to-do, anything), kept in the same place the plain words keep them. action: add (items), read, remove (items), clear, or all (which lists exist). list: its name, like \"shopping\" or \"to-do\". Use this, not save_note, for any list.",
      input_schema: obj({ action: { type: "string", enum: ["add", "read", "remove", "clear", "all"] }, list: { type: "string" }, items: { type: "array", items: { type: "string" } } }, ["action"]) },
    { name: "music", description: "His own music, the audio files on the phone (not your synthesizer: play_song is that). action: play (with a query: a song, artist or album name; without: shuffles everything), pause, resume, next, previous, shuffle, stop, now (what's playing), louder, quieter. If nothing matches the query it says so; don't substitute a synth song unless he asks.",
      input_schema: obj({ action: { type: "string", enum: ["play", "pause", "resume", "next", "previous", "shuffle", "stop", "now", "louder", "quieter"] }, query: { type: "string" } }, ["action"]) },
    { name: "watch_room", description: "Watch the room while he's out: you go dark and quiet, keep your eyes and ears on, and log what happens (on: true). on: false ends it and gives him the report. Only when he asks.",
      input_schema: obj({ on: { type: "boolean" } }, ["on"]) },
    { name: "switch_personality", description: "Become another of your personalities when he asks (Nessari, Gus, Sparky, Robot, or one he saved). With no name: says who you are and who you can be.",
      input_schema: obj({ name: { type: "string" } }) });
  const DESK = { manage_timers: manageTimers, lists: listsTool, music: musicTool, watch_room: watchTool, switch_personality: switchTool };

  // =============================== her body answers ===============================
  // A little of her body for what she's doing, with no words: a nod when something is kept, a hand to her chin while a
  // look-up runs, a book while she reads her library, an umbrella or a shiver for the weather he asked about.
  // The figure does these when it's up (stick.js), her face and hands when that's what's showing. Quiet when she's
  // asleep or her screen is dark.
  E.body = (what, text = "") => {
    try {
      if (window.Mind?.isSleeping?.() || window.Dark?.on) return;
      const S = window.Stick, F = window.Face, fig = !!S?.on;
      if (what === "nod") { if (fig) S.gesture("nod"); else F?.gesture("nod"); }
      else if (what === "think") { if (fig) S.gesture("think"); else window.Hands?.hold?.("chin_stroke"); }
      else if (what === "thought") { window.Hands?.release?.("chin_stroke"); }
      else if (what === "read") { if (fig) S.idle("read"); else F?.pastime?.("read"); }
      else if (what === "umbrella" || what === "shiver") { if (fig) S.idle(what); else F?.pastime?.(what); }
      else if (what === "weather") {                                    // (the brain's weather tool: the sky right now, not the forecast)
        const now = String(text).split(/(?<=\.)\s/)[0] || "";
        if (/\b(snow|sleet|freezing|frost|blizzard)\b/i.test(now)) E.body("shiver"); else if (/\b(rain|shower|drizzle|thunder|storm)/i.test(now)) E.body("umbrella");
      }
    } catch {}
  };

  // =============================== plain words for what she can do ===============================
  // The library and her studying, singing, sound effects, face effects, Morse, voice styles and the echo, said plainly and
  // done at once with no brain (so they work offline too), and "play X" saying so when he doesn't have X.
  const norm = s => String(s || "").toLowerCase().replace(/[_-]+/g, " ").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
  const SING_LINES = ["la la la, I am singing, la la la, I do not know the words", "do re mi fa so la ti do, up the stairs and down we go", "oh the phone is warm and the battery is low, but I will sing, I will sing",
    "ba ba boo, ba ba boo, nobody asked but here is a tune", "hey hey hey, what a day, what a day, hey hey hey"];
  // what she does is done once she has finished saying "Okay." (the sound would be talked over otherwise)
  const afterSpeaking = fn => { let tries = 0; const t = setInterval(() => { if ((typeof talking === "undefined" || !talking) || ++tries > 30) { clearInterval(t); try { fn(); } catch {} } }, 250); };
  addEventListener("load", () => {
    const Q = window.Quick; if (!Q) return;
    const FLASH = /\b(?:flashlight|torch|light)\b/;
    Q.before.push(async (text, low) => {
      let m;
      const t = norm(low);
      // ---- the library and her study ----
      if (window.Study) {
        if ((m = t.match(/^(?:start |go )?(?:study|studying|learn|read up on|get to know)(?: up on| up| about)? (.+?)(?: for (\d+|a few|a couple of|five|ten) (?:passages?|pages?))?$/)) && !/^(?:for |at |to |hard|up\b)/.test(m[1])) {
          const b = await Study.bookNamed(m[1]); if (!b) return /\b(?:book|library|grimoire|goetia|abramelin|key|lemegeton|solomon)\b/.test(m[1]) ? `I don't have a book like that. Ask me what's in my library.` : null;
          const n = /^\d+$/.test(m[2] || "") ? +m[2] : { "a few": 3, "a couple of": 2, five: 5, ten: 10 }[m[2]] || 5;
          const r = await Study.start(b.id, n); E.body("read"); return r;
        }
        if (/^(?:read (?:me )?(?:the )?next (?:page|passage|bit|part)|read (?:me )?(?:a|another|one more) (?:page|passage)|read on|carry on reading|continue reading|keep reading|go on reading|next (?:page|passage))$/.test(t)) { E.body("read"); return await Study.readNext(); }
        if ((m = t.match(/^read (?:me )?(?:from |some of |a (?:page|passage) (?:of|from) )(?:the |my )?(.+)$/))) { const b = await Study.bookNamed(m[1]); if (b) { E.body("read"); return await Study.readNext(b.id); } }
        if (/^(?:quiz yourself|test yourself|quiz me on (?:your|the) notes|go over (?:your|the) notes|review (?:your|the) notes|check your notes|recite (?:your )?notes)$/.test(t)) { E.body("think"); const r = await Study.recite(3); E.body("thought"); return r; }
        if (/^(?:what are you (?:reading|studying|learning)|what(?:'s| is) (?:your|the) (?:study|reading)|how(?:'s| is) (?:your )?(?:studying|study|reading)|what have you (?:learned|studied|read))$/.test(t)) return await Study.brief();
        if (/^(?:stop|quit|end|finish) (?:studying|reading|the study)$/.test(t)) return await Study.stop();
        if (/^(?:what|which) (?:books|texts|grimoires) do you have|^(?:what(?:'s| is) in|list|show) (?:your |the )?library$|^what(?:'s| is) in your library$/.test(t)) {
          try { const r = await api("/api/library"); return r.books?.length ? `My library has ${r.books.length} books: ${r.books.map(b => b.title).join("; ")}.` : "My library is empty."; } catch { return "I can't open my library right now."; }
        }
      }
      // ---- sing ----
      if ((m = t.match(/^sing(?: me)?(?: a| the| some| something)?(?: song| tune| little song)?(?: about (.+))?$/)) || (m = t.match(/^(?:sing|do) (?:a )?(?:little )?(?:song|karaoke)(?: about (.+))?$/))) {
        const about = m[1] ? m[1].trim() : "", lyrics = about ? `oh ${about}, oh ${about}, I sing of ${about}, la la la ${about}` : SING_LINES[Math.floor(Math.random() * SING_LINES.length)];
        afterSpeaking(() => runTool("sing", { lyrics })); return "Ahem.";
      }
      if ((m = t.match(/^(?:sing|play|do) (.+)$/)) && window.Abilities) {                  // "sing happy birthday": her synth does the tune (she doesn't know the words to songs)
        const song = Abilities.songList.find(s => norm(s) === norm(m[1]) || norm(Abilities.songs[s]?.title) === norm(m[1]));
        if (song && /^sing/.test(t)) { afterSpeaking(() => runTool("play_song", { song })); return "Here goes."; }
      }
      // ---- sound effects ----
      if (window.Abilities && ((m = t.match(/^(?:play|make|do|give me|let me hear|use)(?: me)?(?: an?| the| some)? (.+?) (?:sound effect|sound|noise|sfx)$/)) || (m = t.match(/^(?:play|do|use|make) (?:the |an? )?(?:sound effect|sfx|sound)(?: of| called| named)? (.+)$/)))) {
        const name = Abilities.sfxList.find(s => norm(s) === norm(m[1]) || norm(m[1]).replace(/ /g, "") === norm(s).replace(/ /g, ""));
        if (/^(?:an?|the|some|my|your|that|this|it|one)$/.test(m[1])) return null;
        if (name) { afterSpeaking(() => runTool("sound_effect", { name })); return "Okay."; }
        return `I don't have a sound called ${m[1]}. I have: ${Abilities.sfxList.map(s => s.replace(/_/g, " ")).join(", ")}.`;
      }
      // ---- face effects ----
      if (window.Face?.effects && (m = t.match(/^(?:do|show|give me|make|use|turn on|start|put on|switch on)(?: me)?(?: an?| the| your| some)? (.+?)( effect| mode| face)?$/))) {
        const eff = Face.effects.find(e => norm(e) === norm(m[1]));
        if (eff && (m[2] || /^(?:show|give me|put on|turn on|switch on)/.test(t))) { afterSpeaking(() => runTool("face_effect", { effect: eff, seconds: 8 })); return "Okay."; }
      }
      // ---- morse ----
      if ((m = t.match(/^(?:say|send|tap out|spell|write|beep|blink|flash|signal)(?: out)?(?: me)? (.+?) in morse(?: code)?(?: (?:with|using|on) (?:the |your )?(?:flashlight|torch|light))?$/)) || (m = t.match(/^(?:send|tap out|do|beep|blink|flash) (?:a )?morse(?: code)?(?: message)?(?: saying| that says| of| for| with)? (.+)$/)) || (m = t.match(/^morse (?:code )?(?:for |of )?(.+)$/))) {
        const msg = m[1].replace(/\b(?:with|using|on) (?:the |your )?(?:flashlight|torch|light)$/, "").trim().toUpperCase();
        if (msg) { afterSpeaking(() => runTool("morse", { text: msg, flashlight: FLASH.test(t) })); return `${msg}, in Morse.`; }
      }
      // ---- voice styles ----
      if (typeof VOICE_STYLES === "object" && ((m = t.match(/^(?:use|switch to|go to|change to|put on|try|go back to|back to|talk in|speak in|go|be|sound)(?: in)?(?: your| a| an| the| back to your)? (\w+)(?: voice| tone| style)?$/)) || (m = t.match(/^(?:talk|speak|sound) like (?:a |an |the )?(\w+)$/)) || (m = t.match(/^(?:change|set) (?:your )?voice to (\w+)$/))) && VOICE_STYLES[m[1]] && /voice|tone|style|talk|speak|sound/.test(t)) {              // ("go slow", "be excited" aren't about voices)
        settings.voiceStyle = m[1]; saveSettings(); return m[1] === "normal" ? "Back to my normal voice." : `This is my ${m[1]} voice.`;
      }
      // ---- echo ----
      if ((m = t.match(/^(?:echo me|echo|repeat after me|play (?:it|me|that) back|record me and play it back|say it back)(?: (?:in|as|with|like)(?: a| an| the)? (\w+)(?: voice| effect)?)?$/)) || (m = t.match(/^play (?:it|that|me) (backwards?)$/))) {
        const eff = /^backward/.test(m[1] || "") ? "reverse" : ["chipmunk", "deep", "reverse", "robot", "fast", "slow", "normal"].find(e => e === m[1]) || (m[1] === "backwards" ? "reverse" : "chipmunk");
        afterSpeaking(() => runTool("echo", { seconds: 4, effect: eff })); return "Say something.";
      }
      return null;
    });
    // "play X" with nothing by that name in his music, and not one of her own songs or games: say so, instead of her brain making up a synth song
    Q.after.push(async (text, low) => {
      const m = low.match(/^(?:play|put on)(?: me)?(?: some| the song| the album| the artist| something by| anything by)?\s+(.+)$/); if (!m) return null;
      const want = m[1].replace(/^(?:some|the|my)\s+/, "").replace(/\s+(?:music|songs?|album|please)$/, "").trim(), t = norm(want);
      if (!t || (window.Abilities?.songList || []).some(s => norm(s) === t || norm(Abilities.songs[s]?.title) === t)) return null;
      if (/\b(?:game|games|rock paper|scissors|trivia|hide and seek|hide|simon|dead|dumb|a (?:sound|trick|joke|song|tune|piece)|with me|along|again|your (?:own|latest|last|new|piece|song|tune|synth)|something|anything|ball|fetch|catch|tag|cards?|chess|quiz|twenty|20|guess|red light|staring|reaction|color|colour|claps?|clap|scavenger|bingo|tricks?|piano|instrument|beat|drums?|sound|noise|it|that|this|back)\b/.test(want) || want.length < 2) return null;
      let files = []; try { files = (await api("/api/music")).files || []; } catch { return null; }
      const hit = files.some(f => t.split(" ").every(w => norm(f).includes(w)));
      if (hit) return null;                                             // (jobs.js plays those; it only got here because it was busy)
      return files.length ? `I don't have ${want} on this phone. I can shuffle what's there, or play one of my own synth songs.` : `I don't have ${want}: there's no music on this phone at all. Audio files in the phone's Music folder would do it, or I can play one of my own synth songs.`;
    });
  });

  const NAMES = new Set(E.tools.map(t => t.name));
  E.handles = n => NAMES.has(n);
  E.run = async (name, input = {}) => {
    if (DESK[name]) return await DESK[name](input);
    if (name === "name_room" || name === "which_room" || name === "learn_thing") return V()?.run ? await V().run(name, input) : "FAILED: vision isn't loaded.";
    if (name === "count_fingers" || name === "learn_gesture" || name === "forget_gesture") return V()?.run ? await V().run(name, input) : "FAILED: vision isn't loaded.";
    if (name === "remember_face") return window.People ? await People.remember(input.name, input.notes) : "FAILED: not loaded.";
    if (name === "who_is_here") return window.People ? await People.who() : "FAILED: not loaded.";
    if (name === "forget_face") return window.People ? await People.forget(input.name) : "FAILED: not loaded.";
    if (name === "list_people") return window.People ? await People.list() : "FAILED: not loaded.";
    if (name === "note_about_person") return window.People ? await People.note(input.name, input.note) : "FAILED: not loaded.";
    if (name === "phone_routines") { try { const r = (await api("/api/phone/routines")).routines; return r.length ? "Phone tasks you can do from memory: " + r.map(x => `"${x.goal}" (${x.steps} steps, done ${x.runs} more times since learning)`).join("; ") + "." : "You haven't learned any phone routines yet. You learn one each time you finish a phone task successfully."; } catch (err) { return "FAILED: " + err.message; } }
    if (name === "forget_phone_routine") { try { return (await api("/api/phone/routines?goal=" + encodeURIComponent(input.goal || ""), { method: "DELETE" })).forgotten ? "Forgotten." : "No routine matched that."; } catch (err) { return "FAILED: " + err.message; } }
    if (name === "calibrate_ears") return await calibrateEars();
    if (name === "hearing_test") return window.hearingTest ? await window.hearingTest() : "FAILED: not loaded.";
    if (name === "screen" && (input.state === "light" || input.state === "face" || input.state === "avatar")) {
      if (!window.Stick) return "FAILED: not loaded.";
      settings.light = input.state === "light"; saveSettings();
      const box = document.querySelector("#setLight"); if (box) box.checked = settings.light;
      const colored = input.color && settings.light ? " " + Stick.color(input.color) : "";
      return Stick.show(input.state === "light" ? "stick" : "avatar", "asked") + colored;
    }
    if (name === "switch_camera") return typeof turnCamera === "function" ? await turnCamera(input.which) : "FAILED: not loaded.";
    if (name === "screen") return window.Dark ? Dark.set(input.state) : "FAILED: not loaded.";
    if (name === "move") return window.Stick?.move ? await Stick.move(input.move) : "FAILED: not loaded.";
    if (name === "hands") {
      const Hd = window.Hands; if (!Hd) return "FAILED: not loaded.";
      if (typeof input.show === "boolean") { settings.hands = input.show; saveSettings(); Hd.show(input.show); try { $("#setHands").checked = input.show; } catch {} if (!input.gesture && input.count == null) return input.show ? "Your hands are out." : "Your hands are put away."; }
      if (!settings.hands) { settings.hands = true; saveSettings(); Hd.show(true); }
      if (input.count != null) { Hd.count(input.count); return `You're holding up ${Math.max(0, Math.min(10, Math.round(input.count)))} fingers.`; }
      const g = String(input.gesture || "wave"); const d = Hd.gesture(g);
      return d ? `Did it: ${g.replace(/_/g, " ")}.` : `FAILED: you don't know a "${g}" gesture. You know: ${Hd.list.join(", ")}.`;
    }
    if (name === "self_check") return window.selfCheck ? await selfCheck() : "FAILED: not loaded.";
    if (name === "see_tags") return window.Tags?.available ? Tags.describe() : "FAILED: the tag reader didn't load.";
    if (name === "name_tag") return window.Tags ? await Tags.name(input.name, input.id, input.trick) : "FAILED: the tag reader didn't load.";
    if (name === "forget_tag") return window.Tags ? await Tags.forget(input.tag) : "FAILED: the tag reader didn't load.";
    if (name === "read_text") return await readText();
    if (name === "read_notifications") return await readNotifications();
    if (name === "listen_pitch") return window.AudioSmarts ? await AudioSmarts.listenPitch(input.seconds || 3) : "FAILED: not loaded.";
    if (name === "hum_back") return window.AudioSmarts ? await AudioSmarts.humBack(input.seconds || 6, input.instrument || "flute") : "FAILED: not loaded.";
    if (name === "remember_place") return await rememberPlace(input.name);
    if (name === "where_am_i") return await whereAmI();
    if (name === "find") return window.Find ? await Find.tool(input) : "FAILED: not loaded.";
    if (name === "news") return window.Day ? await Day.tool(input) : "FAILED: not loaded.";
    if (name === "weather" || name === "look_up") return window.Phone ? await Phone.tool(name, input) : "FAILED: not loaded.";
    return "Unknown tool " + name;
  };

  // ---- reading text offline (tesseract on the phone, through her server) ----
  async function readText() {
    try { await camSharp(); } catch { return "FAILED: no camera."; }      // (small print needs the sharp picture)
    const v = $("#cam"); for (let i = 0; i < 20 && !v.videoWidth; i++) await sleep(100);
    if (!v.videoWidth) return "FAILED: camera gave no picture.";
    const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext("2d").drawImage(v, 0, 0);
    const blob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.92));
    try {
      const r = await fetch("/api/ocr", { method: "POST", headers: { "content-type": "image/jpeg" }, body: blob });
      const j = await r.json(); if (!r.ok) return "FAILED: " + (j.error || r.status);
      const text = (j.text || "").trim();
      if (text.replace(/[^a-z0-9]/gi, "").length < 3) return "You couldn't make out any text. He should hold it closer, flatter and in better light.";
      window.Mind?.event("read", `you read: "${text.slice(0, 120)}"`, { source: "SAW", salience: 0.5 });
      return `The text you can read (offline reader, may have small mistakes):\n${text.slice(0, 1500)}`;
    } catch (e) { return "FAILED: " + e.message; }
  }
  E.readText = readText;

  async function readNotifications() {
    try {
      const r = await api("/api/hw/extra?what=notifications");
      const list = Array.isArray(r.result) ? r.result : [];
      const mine = list.filter(n => !/^com\.termux/.test(n.packageName || "") && (n.title || n.content)).slice(0, 8);
      if (!mine.length) return "No notifications on the phone right now.";
      return "Notifications on the phone:\n" + mine.map(n => `- ${String(n.packageName || "").split(".").pop()}: ${n.title || ""}${n.content ? " — " + String(n.content).slice(0, 160) : ""}`).join("\n");
    } catch (e) { return "FAILED: " + e.message + " (To allow it: Android Settings > Notifications > Device & app notifications (Notification access) > Termux:API > Allow.)"; }
  }

  // ---- which microphone is the top one? ----
  async function calibrateEars() {
    const A = window.AudioSmarts; if (!A) return "FAILED: not loaded.";
    if (!(await window.Tricks?.earsStart?.(true))) return "FAILED: your ears (microphone) aren't available right now.";
    if (A.native?.pos?.filter(Boolean).length >= 2) return `Nothing to calibrate: your app knows where each of your microphones sits (${A.directionStatus()}).`;
    if (A.stereo.ok === false) return "The phone only gives you one microphone here, so you can't tell where sounds come from. Nothing to calibrate.";
    await speak("Clap once, right above my head, close to the top edge of the phone.");
    const t0 = performance.now(); let hit = null;
    while (performance.now() - t0 < 8000 && !hit) { if (A.stereo.last && A.stereo.last.t > t0) hit = A.stereo.last; await sleep(100); }
    if (!hit) return A.stereo.ok === true ? "You didn't catch a clear clap from one end. He should clap sharply, a hand's width above the top of the phone." : "You couldn't tell yet whether the phone has two usable microphones. Try again after a few louder sounds.";
    if (hit.top < 0) { settings.micTopFirst = settings.micTopFirst === false ? true : false; saveSettings(); return "Calibrated: you had top and bottom swapped, and it's fixed now. Sounds from above will make you look up."; }
    return "Calibrated: you already had it right. Sounds from above make you look up, from below make you look down.";
  }

  // ---- places ----
  let places = null;
  // (no file yet: no places remembered; any other trouble reading it fails the request, so the list isn't saved over)
  const loadPlaces = async () => { if (!places) { try { const j = await loadJson("places.json", []); places = Array.isArray(j) ? j : []; } catch (e) { logEvent("error", { where: "places.json", detail: e.message }); throw new Error("your list of places couldn't be read (" + e.message + ")"); } } return places; };
  const metres = (a, b) => { const R = 6371000, r = x => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLon = r(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  async function here() { const r = await api("/api/hw/extra?what=location"); const l = r.result; if (!l || l.latitude == null) throw new Error("the phone didn't give a location (is Location on?)"); return { lat: l.latitude, lon: l.longitude, acc: l.accuracy || 100 }; }
  async function rememberPlace(name) {
    name = String(name || "").trim().slice(0, 40); if (!name) return "FAILED: give the place a name.";
    try { const p = await here(); await loadPlaces(); places = places.filter(x => x.name.toLowerCase() !== name.toLowerCase()); places.push({ name, ...p, t: Date.now() });
      await writeFile("places.json", JSON.stringify(places, null, 1)); return `Remembered this spot as "${name}" (accurate to about ${Math.round(p.acc)} m).`; }
    catch (e) { return "FAILED: " + e.message; }
  }
  async function whereAmI() {
    try { const p = await here(); await loadPlaces();
      if (!places.length) return "You have a location but no remembered places yet. He can tell you 'remember this place as home'.";
      const near = places.map(x => ({ ...x, d: metres(p, x) })).sort((a, b) => a.d - b.d)[0];
      return near.d < Math.max(150, p.acc * 1.5) ? `You're at "${near.name}".` : `You're not at a place you know. The nearest is "${near.name}", about ${near.d > 2000 ? (near.d / 1000).toFixed(1) + " km" : Math.round(near.d / 10) * 10 + " m"} away.`; }
    catch (e) { return "FAILED: " + e.message; }
  }

  // =============================== games ===============================
  const ask3 = async (prompt, ms, test) => { await speak(prompt); const t0 = now(); while (now() - t0 < ms) { const r = test(); if (r) return { ok: true, t: (now() - t0) / 1000, r }; await sleep(150); } return { ok: false }; };
  const needEyes = () => !V()?.available ? "FAILED: her vision engine isn't running (robot-vision-download)." : !settings.track ? "FAILED: her camera eyes are off (Settings > Eyes follow movement)." : null;
  const hold = (test, ms = 500) => { let since = 0; return () => { if (test()) { if (!since) since = now(); return now() - since > ms; } since = 0; return false; }; };

  const FINDABLE = ["cup", "bottle", "book", "cell phone", "remote", "spoon", "fork", "banana", "apple", "orange", "scissors", "keyboard", "mouse", "teddy bear", "backpack", "clock", "toothbrush", "bowl", "laptop", "knife"];
  async function scavenger() {
    const err = needEyes(); if (err) return err;
    V().gameBusy = true; let score = 0; const log = [];
    try {
      await speak("Scavenger hunt. I name it, you show it to me. Three rounds.");
      for (let round = 1; round <= 3; round++) {
        const color = round === 2 && window.Tricks?.colorNow;                       // the middle round is a color
        const target = color ? pick(["red", "blue", "green", "yellow", "orange", "purple", "pink"]) : pick(FINDABLE.filter(f => !log.some(l => l.startsWith(f))));
        const r = await ask3(color ? `Round two. Bring me something ${target}.` : `Round ${round}. Show me a ${target}.`, 25000,
          hold(() => color ? Tricks.colorNow()?.name === target : V().objectsVisible().includes(target), 600));
        if (r.ok) { score++; Abilities.sfx("coin"); Face.gesture("wide"); log.push(`${target}: found in ${r.t.toFixed(0)}s`); } else { Abilities.sfx("sad_trombone"); log.push(`${target}: not found (she saw ${V().objectsVisible().join(", ") || "nothing she recognized"})`); await sleep(2500); }
      }
    } finally { V().gameBusy = false; }
    window.Tricks?.bump?.("scavenger_finds", score);
    return `Scavenger hunt: he found ${score} of 3. ${log.join("; ")}.`;
  }

  async function missing() {
    const err = needEyes(); if (err) return err;
    await speak("What's missing. Put a few things where I can see them.");
    let before = []; const t0 = now();
    while (now() - t0 < 15000) { before = V().objectsVisible(); if (before.length >= 3) break; await sleep(400); }
    if (before.length < 2) return `What's missing: she could only recognize ${before.length ? before.join(", ") : "nothing"}. It needs at least two things she knows (cup, bottle, book, phone, remote, scissors, fruit...).`;
    await sleep(1500); before = [...new Set([...before, ...V().objectsVisible()])];
    await speak("Got it. I'm closing my eyes. Take one away.");
    Face.prim?.squint(0, 0, 6500); await sleep(6500);
    await speak("Opening."); await sleep(2500);
    const after = V().objectsVisible();
    const gone = before.filter(o => !after.includes(o)), added = after.filter(o => !before.includes(o));
    window.Tricks?.bump?.("missing_games");
    return `What's missing: before she saw ${before.join(", ")}. Now she sees ${after.join(", ") || "nothing"}. Her answer: ${gone.length ? "the " + gone.join(" and the ") + (gone.length > 1 ? " are" : " is") + " gone" : "nothing looks missing"}${added.length ? `, and there's a new ${added.join(", ")}` : ""}.`;
  }

  // Simon Says with his whole body: only do it if she says "Simon says".
  const POSES = [["put both hands up", () => V().posture === "both hands up"], ["raise one hand", () => V().posture === "one hand raised"], ["crouch down", () => V().posture === "crouching down"],
    ["give me a thumbs up", () => V().gesture === "Thumb_Up"], ["show me an open hand", () => V().gesture === "Open_Palm" || V().fingers === 5], ["make a fist", () => V().gesture === "Closed_Fist"],
    ["show me three fingers", () => V().fingers === 3], ["smile", () => V().expression === "smiling"]];
  async function poses() {
    const err = needEyes(); if (err) return err;
    V().gameBusy = true; let round = 0;
    try {
      await speak("Simon Says, with your body. Only do it if Simon says.");
      const pool = POSES;
      for (round = 1; round <= 7; round++) {
        const [what, test] = pick(pool), simon = Math.random() < 0.7, heldTest = hold(test, 400);
        const r = await ask3((simon ? "Simon says " : "") + what + ".", simon ? 7000 : 4000, heldTest);
        if (simon && !r.ok) { Abilities.sfx("sad_trombone"); return `Pose Simon Says: out in round ${round}. She said "Simon says ${what}" and didn't see him do it.`; }
        if (!simon && r.ok) { Abilities.sfx("alarm"); Face.gesture("squint"); return `Pose Simon Says: out in round ${round}. She never said "Simon says" and he did "${what}" anyway.`; }
        Abilities.sfx("coin");
      }
    } finally { V().gameBusy = false; }
    window.Tricks?.bump?.("pose_simon_wins");
    return "Pose Simon Says: he survived all 7 rounds.";
  }

  async function fingerMath() {
    const err = needEyes(); if (err) return err;
    V().gameBusy = true; let score = 0; const log = [];
    try {
      await speak("Finger math. Answer with your fingers, both hands if you need them.");
      for (let i = 0; i < 4; i++) {
        const a = 1 + Math.floor(Math.random() * 5), b = Math.floor(Math.random() * 5), minus = Math.random() < 0.3 && a > b, ans = minus ? a - b : a + b;
        const r = await ask3(`${a} ${minus ? "minus" : "plus"} ${b}.`, 9000, hold(() => V().fingers === ans, 700));
        if (r.ok) { score++; Abilities.sfx("coin"); } else { Abilities.sfx("boop"); }
        log.push(`${a}${minus ? "-" : "+"}${b}=${ans}: ${r.ok ? "right" : `he showed ${V().fingers ?? "no hand"}`}`);
      }
    } finally { V().gameBusy = false; }
    window.Tricks?.bump?.("finger_math_right", score);
    return `Finger math: ${score} of 4 right. ${log.join("; ")}.`;
  }

  async function followFinger() {
    const err = needEyes(); if (err) return err;
    await speak("Hold up one finger and move it around. I'll follow it.");
    let tracked = 0; const t0 = now(), dirs = new Set();
    while (now() - t0 < 14000) { if (V().pointing) { tracked += 150; dirs.add(V().pointing.x < -0.3 ? "left" : V().pointing.x > 0.3 ? "right" : V().pointing.y < -0.2 ? "up" : "middle"); } await sleep(150); }
    return tracked < 1500 ? "Follow my finger: she never got a clear look at one raised finger." : `Follow my finger: her eyes stayed on his fingertip for ${(tracked / 1000).toFixed(0)} of 14 seconds (it went ${[...dirs].join(", ")}).`;
  }

  async function balance() {
    if (typeof orient === "undefined" || !orient || orient.tiltSide == null) return "FAILED: no tilt sensor reading (the phone hasn't reported its orientation yet).";
    await speak("Balance game. Pick me up and hold me perfectly still and level. Ten seconds. Go.");
    await sleep(800);
    const base = { fb: orient.tiltFrontBack, s: orient.tiltSide }; let good = 0, worst = 0; const t0 = now();
    while (now() - t0 < 10000) {
      const off = Math.hypot(orient.tiltFrontBack - base.fb, orient.tiltSide - base.s); worst = Math.max(worst, off);
      if (off < 4) good += 100; else if (off > 12) { Face.gesture(orient.tiltSide - base.s > 0 ? "look_right" : "look_left"); Face.prim?.tremble(0.6, 200); }
      Face.lookAt((orient.tiltSide - base.s) / 20, (orient.tiltFrontBack - base.fb) / 20, 200);
      await sleep(100);
    }
    const pct = Math.round(good / 100); Abilities.sfx(pct >= 80 ? "tada" : "boing"); window.Tricks?.bump?.("balance_games");
    return `Balance game: he kept her level ${pct}% of the time. Worst wobble: ${worst.toFixed(0)} degrees.`;
  }

  async function soundGuess() {
    if (!V()?.hearing) return "FAILED: her sound recognizer isn't running (robot-vision-download).";
    await window.Tricks?.earsStart?.(true);
    await speak("Make a sound. Any sound. I'll guess what it is. Three tries.");
    const guesses = [];
    for (let i = 0; i < 3; i++) {
      Abilities.sfx("beep"); await sleep(600); const heard = {}; const t0 = now();
      while (now() - t0 < 4000) { for (const s of V().sounds || []) if (!/^(speech|silence|inside|outside)/i.test(s)) heard[s] = (heard[s] || 0) + 1; await sleep(500); }
      const top = Object.entries(heard).sort((a, b) => b[1] - a[1])[0];
      guesses.push(top ? top[0].toLowerCase() : "nothing she could name");
      await speak(top ? `I think that was ${top[0].toLowerCase()}.` : "I couldn't tell what that was.");
    }
    return `Guess the sound: her three guesses were ${guesses.join("; ")}. Ask him how many she got right.`;
  }

  async function matchNote() {
    const A = window.AudioSmarts; if (!A) return "FAILED: not loaded.";
    if (!(await window.Tricks?.earsStart?.(true))) return "FAILED: her ears (microphone) aren't available right now.";
    await speak("Match my note. I play it, you sing it back. Any octave.");
    const log = []; let score = 0;
    for (let i = 0; i < 3; i++) {
      const note = pick(["C4", "D4", "E4", "F4", "G4", "A4"]);
      await Abilities.play({ notes: note + "/1", tempo: 100, instrument: "flute", drums: "", vibrate: false }); await sleep(500);
      A.wantPitch?.(5000);                                     // (pitch is only worked out while a game or tool asks for it)
      const seen = []; const t0 = now();
      while (now() - t0 < 4500) { if (A.pitch) seen.push(A.pitch.midi); await sleep(60); if (seen.length > 14) break; }
      if (seen.length < 4) { log.push(`${note}: no clear note from him`); await speak("I didn't hear a note."); continue; }
      seen.sort((a, b) => a - b); const med = seen[seen.length >> 1];
      const target = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9 }[note[0]];
      let diff = ((med - target) % 12 + 12) % 12; if (diff > 6) diff -= 12;                 // semitones off, ignoring the octave
      const good = Math.abs(diff) < 0.6; if (good) { score++; Abilities.sfx("coin"); } else Abilities.sfx("boop");
      log.push(`${note}: he sang ${A.noteName(med)} (${good ? "close enough" : `${Math.abs(diff).toFixed(1)} semitones ${diff > 0 ? "sharp" : "flat"}`})`);
    }
    window.Tricks?.bump?.("notes_matched", score);
    return `Match my note: ${score} of 3. ${log.join("; ")}.`;
  }

  E.games = { scavenger, missing, poses, finger_math: fingerMath, follow_finger: followFinger, balance, sound_guess: soundGuess, match_note: matchNote };
  E.gameHelp = "scavenger (scavenger hunt: he shows you objects you name), missing (what's missing: he removes an object while your eyes are closed), poses (Simon Says with his body), finger_math (sums answered with fingers), follow_finger, balance (he holds you level), sound_guess (you guess sounds he makes), match_note (he sings back notes you play)";
  for (const [k, fn] of Object.entries(E.games)) window.Tricks?.registerGame?.(k, fn);

  // =============================== offline skills ===============================
  // The offline brain can't call tools. So ordinary requests are matched here and carried out for real;
  // askLocal() then tells the offline brain what just happened so it can say it in character.
  const GAME_WORDS = [[/rock.?paper|\brps\b/, "rps"], [/simon says.*(body|pose)|pose/, "poses"], [/simon/, "simon"], [/reaction/, "reaction"], [/staring/, "staring"], [/red light/, "redlight"],
    [/colou?r hunt/, "color"], [/clap/, "claps"], [/scavenger/, "scavenger"], [/missing|disappear/, "missing"], [/finger math|math/, "finger_math"], [/follow my finger/, "follow_finger"],
    [/balanc/, "balance"], [/guess (the|that|my) sound|sound game/, "sound_guess"], [/match (my|the) note|note game|sing/, "match_note"]];
  const INTENTS = [
    [/\b(?:let'?s |wanna |want to |can we )?play\b(.*)/i, m => { const g = GAME_WORDS.find(([re]) => re.test(m[1].toLowerCase())); return g ? ["play_game", { game: g[1] }] : /\bgame\b/.test(m[1]) ? ["play_game", { game: pick(["simon", "reaction", "staring", "scavenger", "finger_math", "poses"]) }] : null; }],
    [/\b(?:do|show me|perform)\b.*\btrick\b/i, m => { const names = window.Tricks?.list?.() || []; const t = m[0].toLowerCase(); const hit = names.find(n => t.includes(n.replace(/_/g, " "))); return ["do_trick", { name: hit || "random" }]; }],
    [/(?:remember|learn) my face(?: as| ?,? i'?m| ?,? my name is)? ?(.*)/i, m => ["remember_face", { name: m[1].replace(/[.!?]+$/, "").trim() || "him" }]],
    [/^(?:this is|meet) (?!a |an |the |my (?!friend|wife|husband|son|daughter|mom|dad|brother|sister))(?:my \w+,? )?([A-Z][\w'-]+(?: [A-Z][\w'-]+)?)[.!]*$/, m => V()?.faces > 0 && !V()?.hand ? ["remember_face", { name: m[1] }] : null],   // a face in view and nothing held up: it's a person
    [/who am i\b|do you (?:know|recognize|remember) (?:me|who i am|this (?:person|guy))|who(?:'s| is) (?:this|that|here)\b/i, () => ["who_is_here", {}]],
    [/forget (\w+)'?s? face/i, m => ["forget_face", { name: m[1] }]],
    [/who do you know|list (?:the )?people/i, () => ["list_people", {}]],
    [/calibrate (?:your )?ears/i, () => ["calibrate_ears", {}]],
    [/\b(?:hearing test|test (?:your|the|my) (?:hearing|ears|mic(?:rophone)?)|can you hear me)\b/i, () => ["hearing_test", {}]],
    [/what do you look like|look at (?:yourself|your(?: own)? face)|(?:can you )?see your(?: own)? face|look in (?:the|a) mirror|describe your(?: own)? face|how do you look/i, () => ["see_my_face", {}]],
    [/\b(?:hide|put away|lose) your hands\b/i, () => ["hands", { show: false }]],
    [/\b(?:show (?:me )?your hands|get your hands out|where are your hands)\b/i, () => ["hands", { show: true, gesture: "jazz_hands" }]],
    [/\b(?:show(?: me)?|hold up|count to) (zero|one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2}) ?(?:fingers?)?\b/i, m => { const w = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"].indexOf(m[1].toLowerCase()); const n = w >= 0 ? w : +m[1]; return n <= 10 ? ["hands", { count: n }] : null; }],
    [/\bhigh[- ]?five\b/i, () => ["hands", { gesture: "high_five" }]],
    [/\b(?:give me a |do a |can you )?(wave|thumbs up|thumbs down|peace sign|shrug|facepalm|salute|clap|jazz hands|rock on|finger guns?|fist pump|blow (?:me )?a kiss)\b(?: (?:for|at|to) me)?[.!?]*$/i, m => ["hands", { gesture: { "peace sign": "peace", "finger guns": "finger_gun", "finger gun": "finger_gun", "blow me a kiss": "blow_kiss", "blow a kiss": "blow_kiss" }[m[1].toLowerCase()] || m[1].toLowerCase().replace(/ /g, "_") }]],
    [/\bstick ?(?:figure|girl|woman|person)?\b.*\b(white|gr[ae]y|dim|purple|pink|red|orange|yellow|green|cyan|blue)\b|\b(white|gr[ae]y|dim|purple|pink|red|orange|yellow|green|cyan|blue) stick/i, m => ["screen", { state: "light", color: (m[1] || m[2]).toLowerCase().replace("grey", "gray") }]],
    [/\b(?:light(?:er)? mode|stick ?(?:figure|man|girl|woman|person)(?: mode)?|simple (?:mode|face)|easy mode)\b/i, () => ["screen", { state: "light" }]],
    [/\b(?:avatar(?: mode)?|colou?r(?:ed)? (?:mode|form|body|robot|version)|(?:your |the )?robot (?:body|form|mode)|(?:show|be|in) (?:me )?(?:your|the) (?:colou?r(?:ed)?|robot|3d|real) (?:body|form|self|model))\b/i, () => ["screen", { state: "avatar" }]],
    [/\b(?:face mode|full face|normal (?:mode|face)|real face|(?:your|the) (?:whole|regular|old) face)\b/i, () => ["screen", { state: "avatar" }]],
    [/\b(?:pick|choose) (?:your|the|which) cameras? (?:by )?yourself\b|\b(?:camera|cameras) (?:on|to) auto\b|\bauto(?:matic)? cameras?\b/i, () => ["switch_camera", { which: "auto" }]],
    [/\b(?:switch|flip|swap|change|turn) (?:(?:to )?(?:your|the) )?cameras?\b(?!.*\b(?:off|on)\b)|\b(?:use|switch to|try|look through|go to) (?:your |the )?(front|back|rear|selfie) (?:camera|cam)\b/i, m => ["switch_camera", { which: !m[1] ? "other" : /front|selfie/i.test(m[1]) ? "front" : "back" }]],
    [/\b(?:go dark|screen off|lights out|(?:turn|switch) (?:off )?(?:your|the) (?:screen|face|display)(?: off)?\b(?!.* on\b)|hide your face|black ?out)/i, () => ["screen", { state: "dark" }]],
    [/\b(?:screen on|(?:turn|switch) (?:your|the) (?:screen|face|display) (?:back )?on|show (?:me )?your face|lights on|face on)\b/i, () => ["screen", { state: "on" }]],
    [/systems? check|self.?(?:check|test)|diagnostic|are you (?:ok|okay|working|broken)|what(?:'s| is) wrong with you/i, () => ["self_check", {}]],
    [/^(?:use|on) (?:the|your|my) phone,? (?:to )?(.+)/i, m => ["use_phone", { goal: m[1].replace(/[.!]+$/, "") }]],
    [/what phone (?:tasks|routines)|phone routines/i, () => ["phone_routines", {}]],
    [/^(?:this is|you'?re in|we'?re in|this room is) (?:the |my |our )?(kitchen|bedroom|living room|bathroom|garage|workshop|office|hallway|basement|dining room|shop|den|porch|car|truck|[a-z]+ room)[.!]*$/i, m => ["name_room", { name: m[1] }]],
    [/what room|which room|where are you right now/i, () => ["which_room", {}]],
    // "this is my good screwdriver" / "this is Frank" while something is held up: learn what that thing looks like
    [/^(?:this is|this thing is|call this|this one is) ((?:called |named )|(?:my |the |a |an ))?(.{2,40}?)[.!]*$/i, m => {
      const name = m[2].trim(), proper = /^[A-Z]/.test(name);
      const head = name.split(/\s+/).pop();                    // "a good idea" is not a thing she can look at
      if (!(m[1] || proper) || /^(joke|test|problem|waste|mess|disaster|shame|lot|bit|mistake|nightmare|dream|idea|way|one|thing|kind|part|end|point|reason|question|time|day|life|fun)$/i.test(head)) return null;
      return V()?.hand || V()?.objectsVisible?.().length ? ["learn_thing", { name }] : null; }],
    [/how many fingers|count my fingers/i, () => ["count_fingers", {}]],
    [/what (?:am i|i'?m) holding|what(?:'s| is) (?:this|that)\b|what (?:objects|things) (?:do|can) you see/i, m => /\b(screen|square|shape|tank|aquarium)\b|\byour\b/i.test(m.input) ? null : ["see_objects", {}]],
    [/what (?:do|can) you see|who(?:'s| is) (?:there|here)|can you see me|how many (?:people|faces)|am i smiling|look at me/i, () => ["see_people", {}]],
    [/what colou?r/i, () => ["what_color", {}]],
    [/read (?:this|that|it|the \w+)|what does (?:this|that|it) say/i, () => ["read_text", {}]],
    [/(?:read|check|any|what are) (?:my |the |new )*(?:notifications|messages)/i, () => ["read_notifications", {}]],
    [/what note|which note|am i in tune/i, () => ["listen_pitch", {}]],
    [/hum (?:it|this|that) back|play (?:it|this|that|my tune) back|listen to (?:this|my) (?:tune|melody|song)/i, () => ["hum_back", {}]],
    [/(?:what|which) tags?|see (?:a |any |the )?tags?/i, () => ["see_tags", {}]],
    [/this (?:tag|marker) is (?:the |my |a )?(.+)/i, m => ["name_tag", { name: m[1].replace(/[.!?]+$/, "") }]],
    [/(?:learn|remember) this (?:gesture|sign|hand)(?: (?:as|called|is))? ?(.*)/i, m => ["learn_gesture", { name: m[1].replace(/[.!?]+$/, "") || "my gesture" }]],
    [/where(?:'s| is| are| did i (?:put|leave))\s+(?:my |the |that )?(.+?)[?.!]*$/i, m => ["recall", { thing: m[1] }]],
    [/\bi (?:put|left|am putting|'m putting)\s+(?:my |the )?(.+?)\s+((?:on|in|at|under|by|next to|behind|inside)\b.+?)[.!]*$/i, m => ["note_where", { thing: m[1], where: m[2], how: "told" }]],
    [/remember this place as (.+)/i, m => ["remember_place", { name: m[1].replace(/[.!?]+$/, "") }]],
    [/where are (?:we|you)\b|what place is this/i, () => ["where_am_i", {}]],
    [/^(?:please )?remember (?:that )?(.+)/i, m => ["remember", { note: m[1] }]],
    [/(?:set|start) (?:a )?timer (?:for )?(\d+) ?(second|minute|hour)/i, m => ["set_timer", { seconds: +m[1] * ({ second: 1, minute: 60, hour: 3600 }[m[2].toLowerCase()]), label: "timer" }]],
    [/take (?:a |my )?(?:photo|picture|selfie)/i, () => ["take_photo", { label: "asked" }]],
    [/\b(?:play|sing) (?:the song |a song |some music|me )?(.*)/i, m => { const songs = window.Abilities?.songList || []; const t = m[1].toLowerCase().replace(/[^a-z ]/g, ""); const hit = songs.find(s => t && (t.includes(s.replace(/_/g, " ")) || s.replace(/_/g, " ").includes(t.trim()))); return ["play_song", { song: hit || pick(songs) }]; }],
    [/how was your day|what did you do today|read (?:your|the) diary/i, () => ["read_diary", {}]],
    [/(?:copy|mirror) (?:my face|me|my expression)/i, () => ["mirror_mode", { on: true }]],
    [/stop (?:copying|mirroring)/i, () => ["mirror_mode", { on: false }]],
    [/follow (?:the |my )?(light|flashlight)/i, () => ["eye_mode", { mode: "bright" }]],
    [/follow (?:the |anything )?(red|blue|green|yellow|orange|purple|pink)/i, m => ["eye_mode", { mode: m[1].toLowerCase() }]],
    [/what(?:'s| is) new|change ?log|what changed in you/i, () => ["read_changelog", {}]],
    [/open (?:the |my )?([\w ]{2,30}?)(?: app)?[.!]*$/i, m => ["open_app", { app: m[1].trim() }]]
  ];
  // Only sentences shaped like a request count: a short one, or one where the request comes first (after her name,
  // "hey", "please", "can you"). "I was telling my brother to play the song again" has "play" in it and is a story.
  const FILLER = /^(?:hey|hi|ok|okay|yo|so|um|uh|please|can|could|would|will|you|just|now|and|then|also|nessari|robot)$/i;
  const commandShaped = (t, m) => {
    if (t.split(/\s+/).length <= 8) return true;
    const name = String((typeof personality !== "undefined" && personality?.name) || "").toLowerCase().replace(/[^\w]/g, "");
    const before = t.slice(0, m.index).split(/\s+/).map(w => w.replace(/[^\w']/g, "")).filter(w => w && !FILLER.test(w) && w.toLowerCase() !== name);
    return before.length <= 3;
  };
  E.offlineIntent = text => {
    const t = String(text || "").split("\n")[0].trim(); if (!t || t.startsWith("(")) return null;      // system notes aren't requests
    // A question about her ("what's missing from you", "why did you do that") is answered, never acted out: no
    // song, trick, game or screen change for a sentence that starts with what, why, how, who, where or when.
    const asks = /^(?:\w+,? )?(?:what|why|how|who|where|when)\b/i.test(t);
    for (const [re, make] of INTENTS) { const m = t.match(re); if (m && commandShaped(t, m)) { try { const r = make(m); if (r && !(asks && DO_TOOLS.has(r[0]))) return { tool: r[0], input: r[1] }; } catch {} } }
    return null;
  };
  E.intentCount = INTENTS.length;
  // Two kinds of request, for both brains (ask() in app.js). DO: the tool does the thing, and what it says back is
  // the answer; no brain needed. LOOK: the tool looks or reads and comes back with a sentence; said as it is when the
  // offline brain would otherwise rephrase it (10 to 40 seconds for the same sentence) or the phone is warm, and
  // handed to the online brain as a note when the phone is cool. Anything not listed is treated as LOOK.
  const DO_TOOLS = new Set(["hands", "screen", "switch_camera", "play_game", "do_trick", "play_song", "mirror_mode", "eye_mode", "take_photo", "open_app", "name_room", "note_where", "remember",
    "remember_face", "forget_face", "remember_place", "name_tag", "learn_gesture", "learn_thing", "calibrate_ears", "hearing_test", "set_timer", "use_phone", "hum_back"]);
  E.intentKind = tool => DO_TOOLS.has(tool) ? "do" : "look";

  // =============================== NFC tags ===============================
  // Tap a programmable NFC sticker to the back of the phone. Text like "nessari:trick:possessed" runs a command
  // (same format as her QR codes); anything else she just reads and reacts to.
  E.nfc = { on: false, error: "" };
  E.startNfc = async () => {
    if (!("NDEFReader" in window) || E.nfc.on) return E.nfc.on;
    try {
      const reader = new NDEFReader(); await reader.scan(); E.nfc.on = true;
      reader.onreading = ev => {
        for (const rec of ev.message.records) {
          let text = ""; try { text = rec.recordType === "text" || rec.recordType === "url" ? new TextDecoder(rec.encoding || "utf-8").decode(rec.data) : ""; } catch {}
          if (!text) continue;
          window.Abilities?.sfx("coin");
          if (window.Tricks?.onCode) Tricks.onCode(text, "nfc_tag"); else if (typeof react === "function") react("nfc", `an NFC tag was tapped against you. It says: "${text.slice(0, 200)}"`, 1);
        }
      };
    } catch (e) { E.nfc.error = e.message; }
    return E.nfc.on;
  };

  // =============================== automatic photos (off unless he turns it on) ===============================
  let lastAuto = 0;
  E.autoPhoto = why => {
    if (typeof settings === "undefined" || !settings.autoPhoto || Date.now() - lastAuto < 10 * 60000 || typeof takePhoto !== "function" || window.Car?.driving) return;
    lastAuto = Date.now(); takePhoto("auto " + why).then(r => typeof logEvent === "function" && logEvent("auto", { detail: "auto photo (" + why + "): " + r })).catch(() => {});
  };
  const hookAuto = () => { const v = V(); if (!v?.on || v._auto) return; v._auto = true;
    v.on("arrive", () => setTimeout(() => E.autoPhoto("someone arrived"), 1500)); v.on("sign", s => { if (/rock_on|custom/.test(s.sign)) E.autoPhoto("a hand sign"); }); };
  setTimeout(hookAuto, 4000); setTimeout(hookAuto, 16000);
})();
