// Nessari with the screen off. Three separate things, because "off" means different things to Android:
//
//  1. GO DARK. Her page stays up but shows pure black (on this kind of screen, black pixels are switched off).
//     Nothing else changes: camera, eyes, ears, voice and brain all keep running. Touch the screen, or say
//     "screen on", and her face is back. This is the one that keeps ALL of her working.
//
//  2. THE POWER BUTTON. With the screen really off, Chrome takes her camera away and stops drawing. What can
//     keep going is sound: her microphone, her offline hearing (whisper on the phone) and her voice. So she keeps
//     listening, but since she can't see who's talking, she only answers when she hears her name (or within a
//     little while of her own last answer, so a conversation can carry on).
//
//  3. THE LOCK SCREEN. A web page can't draw over Android's lock screen. What it can do is show a media card
//     there, like a music player does: her face as the picture, her name and mood, the last thing she said,
//     and three buttons. A silent sound loop keeps that card (and her page) alive in the background.
(() => {
  "use strict";
  const D = window.Dark = { on: false, card: false, cardError: "", shots: {}, lastShot: "" };
  const S = () => (typeof settings !== "undefined" ? settings : {});
  const herName = () => (typeof personality !== "undefined" && personality?.name) || "Nessari";

  // =============================== 1. go dark ===============================
  let veil = null, wokeAt = 0;
  D.go = (why = "asked") => {
    if (D.on) return "Your screen is already dark.";
    if (Date.now() - wokeAt < 1500) return "Your face just came back; not going dark again right away.";
    if (!veil) {
      veil = document.createElement("div");
      veil.id = "veil";
      veil.style.cssText = "position:fixed;inset:0;background:#000;z-index:2147483000;touch-action:none;display:none;align-items:flex-end;justify-content:center";
      // a tiny breathing dot and a hint, so "she's dark" can be told from "the phone is off"
      veil.innerHTML = '<div id="veilHint" style="position:absolute;bottom:14%;left:0;right:0;text-align:center;color:#8a6aa8;font:15px system-ui;transition:opacity 1.5s">touch anywhere to bring her face back</div>'
        + '<div id="veilDot" style="position:absolute;bottom:6%;left:50%;width:7px;height:7px;margin-left:-3px;border-radius:50%;background:#7a3fb0;opacity:.12"></div>';
      // any kind of touch brings her back; whichever of these the phone delivers first
      for (const ev of ["pointerdown", "touchstart", "mousedown", "click"]) veil.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); D.wake("touched"); }, { passive: false });
      document.body.appendChild(veil);
    }
    // She stays on the dark screen as her stick figure in a dark silver (darker than any text), with nothing else
    // showing: the veil goes see-through over a page where only the figure is left visible.
    D.stick = !!window.Stick?.show;
    if (D.stick) {
      if (!document.getElementById("darkStickCss")) {
        const css = document.createElement("style"); css.id = "darkStickCss";
        css.textContent = "body.dark-stick #faceView>:not(#stick),body.dark-stick>:not(#faceView):not(#veil):not(script):not(style){visibility:hidden!important}";
        document.head.appendChild(css);
      }
      D.lookBefore = Stick.look();
      Stick.show("stick", "went dark"); Stick.ink("#555555"); document.body.classList.add("dark-stick");
    }
    veil.style.background = D.stick ? "transparent" : "#000";
    veil.style.display = "flex"; veil.style.opacity = "1"; veil.style.pointerEvents = "auto";
    const hint = veil.querySelector("#veilHint"); hint.style.opacity = "1"; setTimeout(() => { hint.style.opacity = "0"; }, 5000);
    D.on = true; D.since = Date.now();
    // The dot breathes in two steps, a change every 2 seconds. (It was a never-ending CSS animation, and that keeps
    // the phone redrawing the whole screen at full speed, 120 times a second, all the while she is dark.)
    const dot = veil.querySelector("#veilDot"); clearInterval(D.dotTimer);
    D.dotTimer = setInterval(() => { dot.style.opacity = dot.style.opacity === "0.4" ? "0.12" : "0.4"; }, 2000);
    if (!D.stick) {
      window.NessariNative?.brightness(0.01);                  // in her own app: the backlight right down as well
      window.Face?.pause?.(true);                             // no point drawing a face nobody can see
    }                                                         // (with her figure showing, the backlight stays, or it couldn't be seen)
    try { logEvent("auto", { detail: "went dark (" + why + "); still seeing, hearing and talking" }); } catch {}
    return "Your screen is dark now. A touch, picking you up, or \"screen on\" brings your face back.";   // (short: with no brain in between, this is what she says, as \"My screen is dark now…\")
  };
  D.wake = (why = "asked") => {
    if (!D.on) return "Your face is already showing.";
    D.on = false; wokeAt = Date.now(); clearInterval(D.dotTimer);
    window.NessariNative?.brightness(-1);
    if (D.stick) {
      document.body.classList.remove("dark-stick"); Stick.ink(null);
      if (D.lookBefore !== "stick") Stick.show(Stick.wanted(), "face back on"); else Stick.refresh?.();
      D.stick = false;
    }
    // stay in the way (invisible) for a moment, so the touch that woke her doesn't also press whatever is underneath
    veil.style.opacity = "0";
    setTimeout(() => { if (!D.on) veil.style.display = "none"; }, 450);
    window.Face?.pause?.(false); window.Face?.poke?.();
    if (window.brightnessSet) { window.brightnessSet = false; fetch("/api/hw/extra?what=brightness&value=auto").catch(() => {}); }   // if her brain also turned the backlight down, put it back
    try { logEvent("auto", { detail: "face back on (" + why + ")" }); } catch {}
    return "Your face is showing again.";
  };
  // picking the phone up or giving it a shake wakes her too
  let lastG = null;
  // (through the page's one shared motion listener, window.Motion in app.js, which loads after this file)
  const onMotion = fn => { const go = () => (window.Motion ? Motion.on(fn) : window.addEventListener("devicemotion", fn)); document.readyState === "loading" ? addEventListener("DOMContentLoaded", go) : go(); };
  onMotion(e => {
    if (!D.on) { lastG = null; return; }
    const a = e.accelerationIncludingGravity; if (!a || a.x == null) return;
    if (lastG && Date.now() - D.since > 1500 && Math.hypot(a.x - lastG.x, a.y - lastG.y, a.z - lastG.z) > 6) D.wake("picked up");
    lastG = { x: a.x, y: a.y, z: a.z };
  });
  D.set = state => /dark|off|black|hide/i.test(String(state)) ? D.go() : D.wake();

  // =============================== 2. the screen is really off ===============================
  // Did that sound like it was meant for her? Whisper spells her name every which way ("Nasari", "Nessary"),
  // so any word within two letters of it counts.
  const lev = (a, b) => {
    const m = a.length, n = b.length; if (!m || !n) return m + n;
    let prev = Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  };
  // spelled the way it sounds: z as s, y as i, doubled letters once ("Nazari", "Nessary" and "Nessari" all become close)
  const sound = w => w.replace(/z/g, "s").replace(/y/g, "i").replace(/ph/g, "f").replace(/ck/g, "k").replace(/(.)\1+/g, "$1");
  // How he says her name, as the recognizer writes it (learned with "learn how I say your name", or typed in
  // Settings > Personality > What her name sounds like): one personality's list, comma separated.
  const heardAs = () => String((typeof personality !== "undefined" && personality?.heardAs) || "").split(",").map(s => s.trim()).filter(Boolean);
  D.heardAs = heardAs;
  D.saysName = text => {
    // (v2.17) by how it sounds, wherever the recognizer put it: namehear.js, shared with "Ask Nessari"
    if (window.NameHear) return NameHear.says(text, { name: herName(), heardAs: heardAs(), extra: ["robot"], wake: S().wake || "" });
    const words = String(text || "").toLowerCase().replace(/[^a-z' ]+/g, " ").split(/\s+/).filter(Boolean).map(sound);
    // learned ones, spaces out ("nestor e" -> "nestore"): the recognizer splits his way of saying it differently
    // each time, so they're matched against one, two or three words run together, a letter or two of slack
    for (const f of heardAs().map(h => sound(h.toLowerCase().replace(/[^a-z]+/g, ""))).filter(f => f.length >= 3)) {
      const slack = f.length >= 8 ? 2 : f.length >= 5 ? 1 : 0;      // (2 at 7 letters let "disarray" through for "dasarni")
      for (let i = 0; i < words.length; i++) for (let k = 1; k <= 3 && i + k <= words.length; k++) {
        const w = sound(words.slice(i, i + k).join(""));
        if (w[0] === f[0] && Math.abs(w.length - f.length) <= slack && lev(w, f) <= slack) return true;
      }
    }
    const names = [herName(), "robot", (S().wake || "").trim()].filter(Boolean).map(n => n.toLowerCase().replace(/[^a-z ]+/g, "")).map(n => n.includes(" ") ? n : sound(n));
    for (const n of names) {
      if (n.includes(" ")) { if (words.join(" ").includes(n.split(" ").map(sound).join(" "))) return true; continue; }
      // one letter off at most, same first letter; and two short words that run together ("ness ari") count too
      const slack = n.length >= 5 ? 1 : 0;
      const close = w => w[0] === n[0] && Math.abs(w.length - n.length) <= slack && lev(w, n) <= slack;
      if (words.some(close) || words.some((w, i) => i + 1 < words.length && close(sound(w + words[i + 1])))) return true;
    }
    return false;
  };
  // ---- learning how he says her name ----
  // "Learn how I say your name": she asks for it three times, listening each time for the next thing said (no name
  // needed, it's what's being learned), and keeps what the recognizer wrote for any that it didn't already take
  // for her name. "Forget how I say your name" clears the list; "how do I say your name" reads it.
  let teach = null;
  const nameWords = t => String(t || "").toLowerCase().replace(/[^a-z' ]+/g, " ").replace(/'/g, "").split(/\s+/).filter(Boolean);
  async function askAgain(line) {
    await speak(line);
    for (let i = 0; i < 50 && talking; i++) await new Promise(r => setTimeout(r, 300));     // (not while she's still saying it)
    if (teach) window.listenForNext?.(15000);
  }
  D.teaching = text => {                                   // onHeard asks first: true when this was a sample, not a request
    if (!teach) return false;
    if (Date.now() > teach.until) { teach = null; return false; }
    const w = nameWords(text);
    if (/^(stop|cancel|never ?mind|forget it)$/.test(w.join(" "))) { teach = null; speak("Okay, never mind."); return true; }
    if (!w.length || w.length > 3) { askAgain("Just my name, nothing else."); return true; }
    teach.got.push(w.join(" ")); teach.until = Date.now() + 60000;
    logEvent("auto", { where: "ears", detail: `her name, sample ${teach.got.length}: "${text}"` });
    if (teach.got.length < 3) { askAgain(["Again.", "Once more."][teach.got.length - 1]); return true; }
    const had = new Set(heardAs().map(s => s.toLowerCase()));
    const fresh = [...new Set(teach.got)].filter(f => !had.has(f) && !D.saysName(f));
    teach = null;
    if (!fresh.length) { speak(`That one I already get. If I miss it, it's the room, not how you say it.`); return true; }
    personality.heardAs = [...heardAs(), ...fresh].join(", ");
    savePersonality().catch(() => {});
    try { if (!$("#tab-persona").hidden) renderPersonaForm(); } catch {}
    logEvent("persona", { detail: "her name is also heard as: " + fresh.join(", ") });
    speak(`Got it. "${fresh.join('", "')}" is me now.`);
    return true;
  };
  D.teachCommand = (text, low) => {
    if (/\b(forget|clear|reset)\b.*\b(how|way) i (say|pronounce)\b.*\byour name\b/.test(low)) {
      if (!heardAs().length) return "There was nothing to forget.";
      personality.heardAs = ""; savePersonality().catch(() => {}); return "Forgotten. Just my name as it's spelled now.";
    }
    if (/\bhow (do|does) (i|he) (say|pronounce) your name\b/.test(low))
      return heardAs().length ? `I also answer to "${heardAs().join('", "')}".` : `Just ${herName()}, as it's spelled. "Learn how I say your name" teaches me yours.`;
    if (/\b(learn|teach|listen to|get)\b.*\b(how|way) i (say|pronounce)\b.*\byour name\b|\b(learn|teach you|train|practi[cs]e) (on )?your name\b|\bsay (my|your) name three times\b|\bname training\b|\byou (don'?t|never|can'?t) (hear|understand|get|catch|recogni[sz]e) your (own )?name\b/.test(low)) {
      teach = { got: [], until: Date.now() + 60000 };
      askAgain(`Say my name the way you say it. Just my name.`);
      return "[quiet]";                                    // (she has just said what to do)
    }
    return null;
  };
  addEventListener("load", () => window.Quick?.before.push((text, low) => D.teachCommand(text, low)));

  // With the screen off: answer only when named, or while a conversation is going (45 s after she last spoke).
  D.forMe = text => D.saysName(text) || Date.now() - (window.lastSpokeAt || 0) < 45000;

  let offHearing = false;                                     // offline hearing was switched on by the screen going off
  function onHidden() {
    D.hiddenSince = Date.now();
    if (window.NessariApp) return;                             // her own app keeps the microphone with the screen off, and her real face shows on the lock screen: nothing to hand over, no card needed
    startCard();                                               // the lock screen card (and its silent sound) only exist while she's in the background
    if (S().offListen === false || !window.Hearing?.available?.()) return;
    try { if (typeof rec !== "undefined" && rec && typeof listening !== "undefined" && listening) rec.abort(); } catch {}   // Google's recognizer stops with the screen anyway
    if (!Hearing.active) { offHearing = true; Hearing.start({ oneShot: false }); }
    else if (Hearing.oneShot) { offHearing = true; Hearing.oneShot = false; }
    try { logEvent("auto", { detail: "screen off: listening with the phone's own hearing; she answers to her name" }); } catch {}
  }
  function onVisible() {
    const away = D.hiddenSince ? Math.round((Date.now() - D.hiddenSince) / 1000) : 0; D.hiddenSince = 0;
    if (offHearing) {
      offHearing = false;
      if (S().listen !== "always") Hearing.stop();            // back to how he had it set
      else if (!Hearing.useOffline()) { Hearing.stop(); try { startListening(); } catch {} }
    }
    if (away > 5) try { logEvent("auto", { detail: `screen back on after ${away}s` }); } catch {}
    try { audio?.pause(); } catch {} D.card = false;            // give the audio focus back before anything listens
    if (D.on) D.wake("the screen came back on");               // he just turned the screen on: show him her face
    snapSoon(400);
  }
  document.addEventListener("visibilitychange", () => (document.hidden ? onHidden() : onVisible()));

  // =============================== 3. the lock screen card ===============================
  // A silent sound, looped. While it "plays", Android treats her page like a music player: it isn't put to
  // sleep in the background, and its card shows on the lock screen.
  function silentWav(seconds = 30) {
    const rate = 8000, n = rate * seconds, buf = new ArrayBuffer(44 + n), v = new DataView(buf);
    const str = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
    str(0, "RIFF"); v.setUint32(4, 36 + n, true); str(8, "WAVE"); str(12, "fmt "); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate, true);
    v.setUint16(32, 1, true); v.setUint16(34, 8, true); str(36, "data"); v.setUint32(40, n, true);
    new Uint8Array(buf, 44).fill(128);                         // 8-bit silence
    return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
  }
  // IMPORTANT: the silent sound only plays while her page is in the BACKGROUND. On Android, anything that plays
  // sound holds the "audio focus", and Google's speech recognizer needs that focus to listen: with the sound
  // looping in the foreground the two kept taking it from each other, and she stopped hearing (v0.19 to v0.21).
  let audio = null, unlocked = false;
  function ensureAudio() { if (!audio) { audio = new Audio(silentWav()); audio.loop = true; } return audio; }
  // The first touch lets the page play sound later by itself. Done muted, so it takes nothing from the recognizer.
  function unlockAudio() {
    if (unlocked || S().lockCard === false || window.NessariApp) return;
    const a = ensureAudio(); a.muted = true;
    a.play().then(() => { a.pause(); a.muted = false; unlocked = true; }).catch(() => { a.muted = false; });
  }
  async function startCard() {
    if (S().lockCard === false || window.NessariApp) return stopCard();
    if (!("mediaSession" in navigator)) { D.cardError = "this browser has no lock screen cards"; return; }
    setActions(); D.cardReady = true;
    if (!document.hidden) { try { audio?.pause(); } catch {} D.card = false; return; }     // on screen: no sound, no card needed
    try { const a = ensureAudio(); a.muted = false; await a.play(); D.card = true; D.cardError = ""; updateCard(true); }
    catch (e) { D.card = false; D.cardError = e.name === "NotAllowedError" ? "Chrome wouldn't start it in the background" : e.message; }
  }
  function stopCard() {
    if (audio) { try { audio.pause(); } catch {} }
    D.card = false;
    try { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = "none"; } catch {}
  }
  D.startCard = startCard; D.stopCard = stopCard;
  window.addEventListener("pointerdown", unlockAudio, { capture: true });

  // The buttons on the card.
  function setActions() {
    const ms = navigator.mediaSession, set = (name, fn) => { try { ms.setActionHandler(name, fn); } catch {} };
    const mute = on => {
      try {
        settings.muted = on; saveSettings(); renderMute();
        if (on) { speechSynthesis.cancel(); fetch("/api/say/stop", { method: "POST" }).catch(() => {}); }
      } catch {}
      updateCard(true);
    };
    set("pause", () => mute(true));                            // ⏸ quiet
    set("play", () => mute(false));                            // ▶ she may talk again
    set("stop", () => mute(true));
    set("nexttrack", () => {                                   // ⏭ "say something"
      try {
        if (typeof busy !== "undefined" && busy) return;
        ask("(system: he pressed your button on the lock screen. Say something to him: one or two sentences, whatever's on your mind.)", { quiet: true, auto: true, note: "he pressed her lock screen button", topic: "lockbutton" });
      } catch {}
    });
    set("previoustrack", () => {                               // ⏮ say that again
      try { const last = [...history].reverse().find(m => m.role === "assistant"); if (last && !(typeof talking !== "undefined" && talking)) speak(last.content); } catch {}
    });
  }

  // A square picture of her face as it is now, kept per mood (the face isn't drawn while the screen is off).
  const shot = document.createElement("canvas"); shot.width = shot.height = 512;
  function snap() {
    if (document.hidden || D.on || window.Car?.driving) return;   // (driving, her face is paused: a picture of it would be a stale one)
    const c = document.getElementById("face"); if (!c || !c.width) return;
    const side = Math.min(c.width, c.height), g = shot.getContext("2d");
    g.fillStyle = "#000"; g.fillRect(0, 0, 512, 512);
    try { g.drawImage(c, (c.width - side) / 2, (c.height - side) / 2, side, side, 0, 0, 512, 512); } catch { return; }
    const m = typeof mood !== "undefined" ? mood : "neutral";
    shot.toBlob(b => {
      if (!b) return;
      if (D.shots[m]) URL.revokeObjectURL(D.shots[m]);
      D.shots[m] = D.lastShot = URL.createObjectURL(b);
      updateCard(true);
    }, "image/png");
  }
  let snapT = 0;
  const snapSoon = (ms = 900) => { clearTimeout(snapT); snapT = setTimeout(snap, ms); };
  D.snap = snap;

  let cardKey = "";
  function updateCard(force = false) {
    if (!D.card || !("mediaSession" in navigator)) return;
    const m = typeof mood !== "undefined" ? mood : "neutral";
    const said = (document.getElementById("said")?.textContent || "").replace(/\s+/g, " ").trim();
    const muted = !!S().muted;
    const state = (typeof busy !== "undefined" && busy) ? "thinking" : (typeof talking !== "undefined" && talking) ? "talking" : (window.Hearing?.state === "hearing" ? "listening" : m);
    const art = D.shots[m] || D.lastShot;
    const key = [said, state, muted, art, herName()].join("|");
    if (!force && key === cardKey) return;
    cardKey = key;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: said ? said.slice(0, 110) : herName(),
        artist: `${herName()} · ${state}${muted ? " · muted" : ""}`,
        album: document.hidden && S().offListen !== false && window.Hearing?.active ? `Say "${herName()}" to talk to her` : "",
        artwork: art ? [{ src: art, sizes: "512x512", type: "image/png" }] : []
      });
      navigator.mediaSession.playbackState = muted ? "paused" : "playing";
    } catch (e) { D.cardError = e.message; }
  }
  D.updateCard = updateCard;
  let lastMood = "";
  // In her own app the lock screen shows her real face and the card is never started, so none of this runs there
  // (the snapshots are only the card's artwork). D.snap still works when asked.
  if (!window.NessariApp) {
    setInterval(() => {
      const m = typeof mood !== "undefined" ? mood : "";
      if (m !== lastMood) { lastMood = m; if (!D.shots[m]) snapSoon(); }
      updateCard();
    }, 2000);
    setInterval(() => { if (!D.shots[typeof mood !== "undefined" ? mood : ""]) snap(); }, 15000);
    setTimeout(snap, 6000);
  }

  // for "systems check" and the Status tab
  D.status = () => `${D.on ? "dark (still running)" : document.hidden ? "screen off" : "on"}; lock screen ${window.NessariApp ? "shows her face itself" : S().lockCard === false ? "card off" : D.card ? "card showing" : "card not started (" + (D.cardError || "touch her once") + ")"}; screen-off listening ${S().offListen === false ? "off" : window.NessariApp || window.Hearing?.available?.() ? "ready" : "needs robot-hearing-setup"}`;
})();
