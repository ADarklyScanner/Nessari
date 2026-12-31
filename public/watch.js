/* Watching the room.
   "Nessari, watch the room." She goes dark and quiet and keeps a record of what happens while he's out:
   movement (with pictures), anyone who comes into view (by name if she knows them), sounds she recognizes
   (a knock, a doorbell, a dog, glass breaking), anything said, being picked up or moved, the lights, the charger.
   "I'm back" ends it and she tells him what happened; the pictures and the full list are on the Room watch page.

   She adds no new senses for this. Everything she already notices goes through react(key, what); while she's
   watching, that is written down instead of being remarked on. Movement gets a closer look than usual
   (her tracker calls Watch.motion every frame), and speech is written down instead of answered.

   Files: data/watch/<session>/events.jsonl and the pictures beside it; data/watch/current.json while a watch is on,
   so a reload or a restart carries on watching. */
(() => {
  "use strict";
  const W = window.Watch = { on: false, session: "", started: 0, events: [], grace: 20000 };
  const DIR = "watch", now = () => Date.now();
  const pad = n => String(n).padStart(2, "0");
  const stampOf = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`; };
  const clock = ms => window.Quick ? Quick.clock(ms) : new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const span = s => window.Quick ? Quick.span(s) : Math.round(s / 60) + " minutes";
  let armedAt = 0, prev = null, photos = 0, lastPhotoAt = 0, episode = null, hits = [], realReact = null;

  // what each thing she notices is called in the record: [which react keys, kind, how to say it (or null: use her own words for it)]
  const KINDS = [
    [/^motion$/, "motion", "something moved"],
    [/^person-/, "person", null], [/^face-arrive$|^face-count$/, "person", "someone came into view"], [/^stranger$/, "person", "someone I don't know came into view"], [/^face-left$/, "left", "they went out of view"],
    [/^face-close$|^near$|^loom$|^covered$|^peekaboo$/, "close", "something came right up to my camera"],
    [/^shake$|^impact$|^caught$|^tip$|^untip$|^upside$|^putdown$|^scene-new$|^tilt$/, "moved", "I was picked up or moved"],
    [/^bang$/, "sound", "a loud bang"], [/^shout$/, "sound", "shouting"], [/^applause$/, "sound", "clapping"], [/^sound-/, "sound", null],
    [/^bright$/, "light", "the lights came on"], [/^dark$/, "light", "the lights went off"],
    [/^touch-/, "touched", null], [/^object-/, "other", null],
    [/^charge$/, "power", null], [/^offline$|^online$/, "net", null], [/^nfc$|^code-|^tag-/, "other", null]
  ];
  // her notes to herself are written as "you ..."; in the record they read from her side
  const mine = s => String(s).replace(/\s*\(you heard it:[^)]*\)/i, "").replace(/\byou're\b/gi, "I'm").replace(/\byou are\b/gi, "I am").replace(/\byour\b/gi, "my").replace(/\byou were\b/gi, "I was")
    .replace(/\byou (?:just |now )?(saw|heard|spotted|recognize|see)\b/gi, "I $1").replace(/\byou\b/gi, "me").replace(/^(.)/, c => c.toLowerCase()).replace(/[.\s]+$/, "");

  function record(kind, text, extra = {}) {
    const e = { t: now(), kind, text, ...extra };
    W.events.push(e);
    writeFile(`${DIR}/${W.session}/events.jsonl`, JSON.stringify(e) + "\n", true).catch(() => {});
    try { render(); } catch {}
    return e;
  }
  async function photo(e) {
    if (photos >= 80 || now() - lastPhotoAt < 2500) return;
    lastPhotoAt = now(); photos++;
    try {
      const b64 = await snapshot(), name = stampOf(now()) + ".jpg";
      const r = await fetch(`/api/watch/photo?session=${encodeURIComponent(W.session)}&name=${encodeURIComponent(name)}`, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: Uint8Array.from(atob(b64), c => c.charCodeAt(0)) });
      if (r.ok && e) { e.photo = name; writeFile(`${DIR}/${W.session}/events.jsonl`, JSON.stringify({ t: e.t, photoFor: e.t, photo: name }) + "\n", true).catch(() => {}); try { render(); } catch {} }
    } catch (err) { try { logEvent("error", { where: "watch", detail: "picture: " + err.message }); } catch {} }
  }

  // everything she notices, while she's watching
  W.note = (key, what) => {
    if (now() < armedAt) return;                                                 // him leaving doesn't count
    const k = KINDS.find(([re]) => re.test(key));
    if (!k) return;                                                              // gestures, expressions and the like aren't news
    const [, kind, words] = k;
    if (kind === "motion") return W.motion(0.1, true);
    const last = W.events[W.events.length - 1];
    if (last && last.kind === kind && now() - last.t < 20000 && kind !== "person") return;   // the same thing again within seconds is one event
    const who = /^person-/.test(key) ? (String(what).match(/^(.+?) just came into view/) || [])[1] : "";
    const e = record(kind, who ? `${who} came into view` : words || mine(what), who ? { who } : {});
    if (kind === "person" || kind === "close" || kind === "moved" || (kind === "sound" && /knock|doorbell|glass|alarm|slam|bang|crying/.test(e.text))) photo(e);   // (someone at the door gets a picture too)
    if (kind === "person" || kind === "moved") challenge();
  };
  // her tracker calls this with how much of the picture changed (0..1)
  W.motion = (frac, sure = false) => {
    if (!W.on || now() < armedAt) return;
    if (!sure) {
      if (frac < 0.012 || frac > 0.6) return;                                    // sensor noise, or the whole picture changing (lights)
      hits.push(now()); hits = hits.filter(t => now() - t < 1500);
      if (hits.length < 2) return;                                               // two changed frames close together: something really moved
    }
    if (episode && now() - episode.last < 15000) {                               // still the same bit of movement
      episode.last = now(); episode.e.until = now();
      if (episode.shots < 3 && now() - lastPhotoAt > 12000) { episode.shots++; photo(null); }
      return;
    }
    const e = record("motion", "something moved");
    episode = { e, last: now(), shots: 1 };
    photo(e);
    challenge();
  };
  // If he's set it so: someone's there, and she says so. "Speak": she asks who it is. "Alarm": she asks, waits eight
  // seconds for "I'm back", then sounds the alarm. At most once a minute.
  let challengedAt = 0;
  function challenge() {
    const mode = settings.watchAlarm || "off";
    if (mode === "off" || !W.on || now() - challengedAt < 60000) return;
    challengedAt = now();
    (async () => {
      try {
        try { window.Dark?.on && Dark.wake("someone's here"); } catch {}
        const ask1 = mode === "alarm" ? "Who's there? Say \"I'm back\", or the alarm goes off." : "Who's there? If it's you, say \"I'm back\".";
        record("alarm", "I asked who was there"); transcriptLine("bot", ask1); await speak(ask1); window.lastSpokeAt = now();
        if (mode === "alarm") {
          await sleep(8000); if (!W.on) return;
          record("alarm", "nobody answered: I sounded the alarm");
          for (let i = 0; i < 3 && W.on; i++) { try { Face.effect("strobe", 3); Abilities.vibrate("alarm"); await Abilities.sfx("alarm"); } catch {} }
          if (W.on) await speak("This room is being watched, and you are being recorded.");
        }
        setTimeout(() => { if (W.on) try { window.Dark?.go("watching the room"); } catch {} }, 20000);
      } catch {}
    })();
  }
  // something was said while she's watching
  W.heard = text => { if (W.on && now() >= armedAt) record("speech", `someone said: "${String(text).slice(0, 200)}"`); };

  // ---------------- starting and stopping ----------------
  const save = () => writeFile(`${DIR}/current.json`, JSON.stringify(W.on ? { session: W.session, started: W.started, prev } : {})).catch(() => {});
  function hookReact() {
    if (realReact || typeof window.react !== "function") return;
    realReact = window.react;
    window.react = function (key, what, ...rest) { return W.on ? W.note(key, what) : realReact.call(this, key, what, ...rest); };
  }
  async function begin(resumed) {
    hookReact();
    W.on = true; document.body.classList.add("watching");
    // she needs her eyes for this, whatever they were set to (put back when she stops)
    if (!resumed) prev = { track: settings.track, vision: settings.vision, eyeMode: settings.eyeMode };
    settings.track = true; settings.eyeMode = "motion"; if (window.Vision?.available) settings.vision = true;
    try { await startTracking(); } catch {}
    try { if (settings.listen === "always" && !listening && !window.Hearing?.active) startListening(); } catch {}
    save(); try { render(); } catch {}
  }
  W.start = async () => {
    if (W.on) return `I'm already watching, since ${clock(W.started)}.`;
    W.session = stampOf(now()); W.started = now(); W.events = []; photos = 0; episode = null; hits = [];
    armedAt = now() + W.grace;
    await begin(false);
    try { logEvent("auto", { detail: "started watching the room" }); } catch {}
    setTimeout(() => { if (W.on) try { window.Dark?.go("watching the room"); } catch {} }, Math.min(W.grace, 9000));
    return "Watching the room. I'll go dark and keep quiet. Say \"I'm back\" when you are.";
  };
  W.stop = () => {
    if (!W.on) return "I wasn't watching.";
    W.on = false; document.body.classList.remove("watching");
    const ended = now(), text = W.report(W.events, W.started, ended);
    if (prev) { settings.track = prev.track; settings.vision = prev.vision; settings.eyeMode = prev.eyeMode; try { if (!settings.track) stopTracking(); } catch {} }
    prev = null; save();
    try { window.Dark?.on && Dark.wake("he's back"); } catch {}
    try { logEvent("auto", { detail: "stopped watching the room: " + W.events.length + " things in " + span((ended - W.started) / 1000) }); } catch {}
    try { render(); } catch {}
    return text;
  };

  // ---------------- what happened, in words ----------------
  W.report = (events, started, ended) => {
    const gone = `You were gone ${span((ended - started) / 1000)}.`;
    const ev = events.filter(e => e.kind);
    if (!ev.length) return `${gone} Nothing happened: nothing moved, nobody came in, and I didn't hear anything.`;
    const of = k => ev.filter(e => e.kind === k), times = n => n === 1 ? "once" : n === 2 ? "twice" : n + " times";
    const first = list => clock(list[0].t), range = list => list.length === 1 || first(list) === clock(list[list.length - 1].t) ? `at ${first(list)}` : `first at ${first(list)}, last at ${clock(list[list.length - 1].t)}`;
    const parts = [];
    const people = of("person");
    if (people.length) {
      const names = [...new Set(people.map(e => e.who).filter(Boolean))];
      parts.push(names.length ? `${names.join(" and ")} ${names.length > 1 ? "were" : "was"} here (${range(people)})` : `Someone came into view ${times(people.length)} (${range(people)})`);
    }
    const motion = of("motion"); if (motion.length) parts.push(`${people.length ? "something" : "Something"} moved ${times(motion.length)} (${range(motion)})`);
    const moved = of("moved").concat(of("close")); if (moved.length) parts.push(`I was picked up, moved or covered ${times(moved.length)} (${range(moved)})`);
    const sounds = of("sound");
    if (sounds.length) { const c = {}; for (const e of sounds) c[e.text] = (c[e.text] || 0) + 1; parts.push("sounds I heard: " + Object.entries(c).slice(0, 4).map(([t, n]) => t.replace(/\s*\([^)]*\)/g, "") + (n > 1 ? " (" + times(n) + ")" : "")).join(", ")); }
    const speech = of("speech"); if (speech.length) parts.push(`${speech.length === 1 ? "one thing was" : speech.length + " things were"} said, ${speech.length > 1 ? "the first " : ""}at ${first(speech)}: ${speech[0].text.replace(/^someone said: /, "")}`);
    const light = of("light"); if (light.length) parts.push(light.map(e => `${e.text} at ${clock(e.t)}`).slice(0, 3).join(", "));
    const alarms = of("alarm").filter(e => /sounded/.test(e.text)); if (alarms.length) parts.push(`I sounded the alarm ${times(alarms.length)} (${range(alarms)})`);
    const touched = of("touched"); if (touched.length) parts.push(`someone touched my screen ${times(touched.length)} (${range(touched)})`);
    const power = of("power"); if (power.length) parts.push(power.map(e => `${e.text} at ${clock(e.t)}`).slice(0, 2).join(", "));
    const pics = events.filter(e => e.photo).length || photos;
    const cap = s => s[0].toUpperCase() + s.slice(1);
    return `${gone} ${parts.map(cap).join(". ")}.${pics ? ` I took ${pics === 1 ? "one picture" : pics + " pictures"}.` : ""} It's all in Settings, Room watch.`;
  };

  // ---------------- what he says to her about it ----------------
  const START = /^(?:(?:i'?m|i am) (?:leaving|heading out|going out|off)[,.!]?\s*(?:so\s+)?)?(?:watch|guard|keep (?:an eye|watch) on|keep watch over|look after|monitor)\s+(?:the |my |this )?(?:room|place|house|apartment|garage|shop|workshop|things|stuff|everything|door)\b.*$|^(?:keep watch|stand guard|guard mode|watch mode|start watching|go on watch)$/i;
  const STOP = /\b(?:i'?m|i am|we'?re) (?:back|home)\b|^(?:stop|quit|end|done) (?:watching|guarding)\b|^stand down\b|^(?:you can )?stop (?:the )?watch\b|\bwhat happened\b|\banything happen\b|\bwhat did (?:you see|i miss)\b/i;
  const clean = t => String(t).trim().replace(/^(?:(?:hey|ok(?:ay)?|so)[,\s]+)*/i, "").replace(new RegExp("^(?:" + (window.Quick?.who?.() || "nessari") + ")[,.!?\\s]+", "i"), "").replace(/^(?:please|can you|could you|would you|will you)\s+/i, "").replace(/[.!?\s]+$/, "");
  W.isStop = text => STOP.test(clean(text));
  W.handle = async text => {
    const t = clean(text);
    if (!W.on && START.test(t)) return W.start();
    if (W.on && STOP.test(t)) return W.stop();
    if (/^(?:are you (?:still )?watching|is (?:the )?watch (?:mode )?on)/i.test(t)) return W.on ? `Yes, since ${clock(W.started)}. ${W.events.length ? W.events.length + (W.events.length === 1 ? " thing" : " things") + " so far." : "Nothing yet."}` : "No. Say \"watch the room\" and I will.";
    if (!W.on && /^what happened (?:while|when) i was (?:out|gone|away)|^(?:show|read)(?: me)? the (?:last )?watch/i.test(t)) {
      const last = await W.sessions().then(s => s[0]).catch(() => null);
      if (!last) return "I haven't watched the room yet. Say \"watch the room\" when you leave.";
      const ev = await W.load(last); return W.report(ev, ev[0]?.t || now(), ev[ev.length - 1]?.t || now()).replace(/^You were gone[^.]*\./, "Last time I watched:");
    }
    return null;
  };

  // ---------------- the Room watch page ----------------
  W.sessions = async () => { try { return ((await api(`/api/files?path=${DIR}`)).items || []).filter(i => i.dir).map(i => i.name).sort().reverse(); } catch { return []; } };
  W.load = async session => {
    let raw = ""; try { raw = await readFile(`${DIR}/${session}/events.jsonl`); } catch { return []; }
    const all = raw.split("\n").filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    const ev = all.filter(e => e.kind);
    for (const p of all.filter(e => e.photoFor)) { const e = ev.find(x => x.t === p.photoFor); if (e) e.photo = p.photo; }
    return ev;
  };
  let showing = "";
  async function render() {
    const box = document.querySelector("#watchList"); if (!box || document.querySelector("#tab-watch")?.hidden) return;
    const btn = document.querySelector("#watchToggle"); btn.textContent = W.on ? "Stop watching (I'm back)" : "Watch the room";
    document.querySelector("#watchState").textContent = W.on ? `Watching since ${clock(W.started)}. ${W.events.length} ${W.events.length === 1 ? "thing" : "things"} so far.` : "Not watching.";
    const sessions = await W.sessions(), sel = document.querySelector("#watchPick");
    if (!showing || W.on) showing = W.on ? W.session : sessions[0] || "";
    sel.innerHTML = ""; for (const s of sessions) sel.append(new Option(s.replace(/^(\d{4}-\d\d-\d\d)_(\d\d)-(\d\d)-\d\d$/, "$1 at $2:$3"), s)); sel.value = showing;
    const ev = showing === W.session && W.on ? W.events : showing ? await W.load(showing) : [];
    box.innerHTML = ev.length ? "" : `<p class='muted'>${showing ? "Nothing happened during this watch." : "No watches yet."}</p>`;
    for (const e of ev.slice().reverse().slice(0, 150)) {
      const d = document.createElement("div"); d.className = "part";
      const line = document.createElement("div"); line.textContent = `${clock(e.t)} · ${e.text}`; d.append(line);
      if (e.photo) { const im = document.createElement("img"); im.loading = "lazy"; im.alt = "what she saw"; im.style.cssText = "width:100%;border-radius:8px;margin-top:6px"; im.src = `/api/watch/photo?session=${encodeURIComponent(showing)}&name=${encodeURIComponent(e.photo)}`; d.append(im); }
      box.append(d);
    }
    document.querySelector("#watchDelete").hidden = !showing || (W.on && showing === W.session);
  }
  W.render = render;
  function wirePage() {
    const btn = document.querySelector("#watchToggle"); if (!btn) return;
    btn.onclick = async () => { const text = W.on ? W.stop() : await W.start(); try { transcriptLine("bot", text); speak(text); } catch {} render(); };
    document.querySelector("#watchPick").onchange = e => { showing = e.target.value; render(); };
    document.querySelector("#watchDelete").onclick = async () => {
      if (!showing || !confirm("Delete this watch and its pictures?")) return;
      try { await api(`/api/watch/session?session=${encodeURIComponent(showing)}`, { method: "DELETE" }); } catch (e) { alert("Couldn't delete: " + e.message); }
      showing = ""; render();
    };
  }

  // a touch while she's watching: say so, rather than just showing her face as if nothing was going on
  let hintAt = 0;
  document.addEventListener("pointerdown", () => { if (W.on && now() - hintAt > 8000 && now() > armedAt) { hintAt = now(); try { document.querySelector("#heard").textContent = "I'm watching the room. Say \"I'm back\" for what happened."; } catch {} } }, true);

  // carry on after a reload or restart
  setTimeout(async () => {
    wirePage(); hookReact();
    try {
      const cur = JSON.parse(await readFile(`${DIR}/current.json`));
      if (cur && cur.session) { W.session = cur.session; W.started = cur.started; prev = cur.prev || null; W.events = await W.load(cur.session); armedAt = now() + 4000; await begin(true); setTimeout(() => { if (W.on) try { window.Dark?.go("watching the room"); } catch {} }, 4000); }
    } catch {}
  }, 2500);
})();
