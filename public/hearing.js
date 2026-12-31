// Offline hearing. Chrome's built-in speech recognition sends your voice to Google, so with no internet she's deaf.
// This listens with the phone's own microphone instead: it waits for speech, records until you stop,
// and has whisper.cpp on the phone (see robot-hearing-setup) turn it into words. No internet involved.
//
// The microphone is shared with her "ears" (claps, bangs, sound recognition) in tricks.js, which hands
// every block of sound to Hearing.onAudio().
(() => {
  "use strict";
  const now = () => performance.now();
  const H = window.Hearing = { active: false, state: "idle", lastError: "", heardCount: 0, forcedUntil: 0 };

  // Should she use offline hearing right now?
  H.available = () => typeof status !== "undefined" && (status.hearing === "ready" || status.hearing === "slow");
  H.useOffline = () => {
    const want = (typeof settings !== "undefined" && settings.hearing) || "auto";
    if (!H.available()) return false;
    // screen off: Google's recognizer stops with the screen, the phone's own keeps going
    if (document.hidden && !window.NessariApp && (typeof settings === "undefined" || settings.offListen !== false)) return true;   // (her own app keeps the normal recognizer going)
    if (window.srBroken) return true;                              // Google's recognizer is refused on this phone right now
    if (want === "online") return false;
    if (want === "offline") return true;
    if (now() < H.notWorkingUntil && (window.SpeechRecognition || window.webkitSpeechRecognition)) return false;   // her own hearing missed his taps (tapMissed)
    // In her own app this is how she listens unless told otherwise: she holds the microphone open herself, so
    // nothing starts and stops (no beeps), the first words aren't lost, and a pause doesn't cut you off.
    if (window.NessariApp) return true;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    return !SR || !navigator.onLine || !status.online || now() < H.forcedUntil;     // auto: offline whenever the internet isn't there
  };
  // Chrome's recognizer just failed for lack of network: stay on offline hearing for a while.
  H.preferOffline = (minutes = 5) => { H.forcedUntil = now() + minutes * 60000; };
  // He tapped the circle to talk and her own hearing got nothing: no sentence noticed, or a sentence that came back
  // with no words or an error. Twice in a row and it's her hearing, not him: tap-to-talk goes to the phone's speech
  // service for half an hour (her ears let go of the microphone for it, so it isn't handed silence). The reason, with
  // how loud the room and the loudest sound were, goes in her log for the check-up.
  let missed = 0, loudest = 0;
  H.notWorkingUntil = 0;
  function tapMissed(why) {
    if (!H.oneShot) return;
    missed++;
    const detail = `tap-to-talk got nothing from her own hearing (${why}; loudest ${loudest.toFixed(4)}, speech line ${trigger().toFixed(4)}, room ${floor.toFixed(4)})`;
    try { logEvent("error", { where: "offline hearing", detail: detail + (missed >= 2 ? ": switching to the phone's speech service for 30 minutes" : "") }); } catch {}
    if (missed < 2) return;
    missed = 0; H.notWorkingUntil = now() + 30 * 60000;
    try { $("#heard").textContent = "(my own hearing isn't catching you: the phone's speech service listens for now. Tap again.)"; } catch {}
  }
  const tapHeard = () => { if (H.oneShot) missed = 0; };

  // ---- voice activity detection ----
  let floor = 0.003;                      // the room's background level, learned as it goes
  // Her microphone delivers the raw signal (no automatic volume), where normal speech across a room is only a few
  // thousandths of full scale, far quieter than a bang. So "someone is talking" is judged against the room's own
  // background level, with a very low absolute minimum. (It used to need a fixed 0.008, which raw speech often
  // never reached: she reacted to thuds and was deaf to words.)
  // He tapped the circle, so he is about to talk: a voice only has to be twice the room, not three times.
  const trigger = () => Math.max(0.002, floor * (H.oneShot ? 2 : 3));
  let pre = [], rec = null, speechBlocks = 0, silentBlocks = 0, startedAt = 0, quietSince = 0, rate = 48000, idleSince = 0, sending = 0, recent = [];
  const PRE_MS = 900;                     // sound kept from before she noticed speech: the first word is in here
  let END_MS = 1400;                      // this long with nothing said = you've finished (a breath or a "um" is shorter)
  let MAX_MS = 25000;                     // one sentence can't run longer than this
  // For the next thing said only: wait longer before deciding it's over, and let it run longer (a voice memo).
  H.patience = (endMs, maxMs) => { END_MS = endMs; MAX_MS = maxMs; patient = true; };
  let patient = false;
  let preBlocks = 11;
  let recLevels = [], nodAt = 0, nodGap = 4000;
  // Everything heard since he tapped, kept until a sentence starts (at most 12 seconds of it), for when he spoke too
  // softly to cross the line: that goes to her hearing anyway, and whisper says whether there were words in it.
  let tapBuf = [];
  function reset() { rec = null; speechBlocks = 0; silentBlocks = 0; recLevels = []; }

  H.onAudio = (block, sampleRate) => {
    if (!H.active) return;                 // (still listening while an earlier sentence is being worked out)
    rate = sampleRate;
    // don't listen to herself, or to her own music and sound effects
    if ((typeof talking !== "undefined" && talking) || window.Abilities?.isPlaying?.()) { reset(); pre = []; quietSince = now(); return; }
    if (now() - quietSince < 350) return;                          // the echo right after she stops
    let sum = 0; for (let i = 0; i < block.length; i++) sum += block[i] * block[i];
    const rms = Math.sqrt(sum / block.length);
    const blockMs = block.length / sampleRate * 1000;
    preBlocks = Math.max(2, Math.round(PRE_MS / blockMs));
    H.level = rms; H.floor = floor; if (rms > loudest) loudest = rms;
    if (capture) { capture.blocks.push(new Float32Array(block)); capture.levels.push(rms); return; }   // the hearing test is recording: nothing else acts on this sound
    const loud = rms > trigger();
    if (!rec) {
      // her own music is playing: the music is the room now, and a voice has to rise above it to count
      if (window.Jobs?.musicOn?.()) floor = floor * 0.9 + rms * 0.1;
      // After a tap the room's level is only learned downwards. It used to learn his soft voice as "the room" in a few
      // seconds, so the line rose out of his reach and he was never heard (loudest 0.0186, line 0.0269, room 0.0090).
      else if (H.oneShot) { if (rms < floor) floor = floor * 0.95 + rms * 0.05; }
      else if (!loud) floor = floor * 0.95 + rms * 0.05;           // only learn the background from quiet moments
      else if (rms < floor * 6) floor = floor * 0.995 + rms * 0.005;  // and creep up slowly if the room really has got noisier
      pre.push(new Float32Array(block)); if (pre.length > preBlocks) pre.shift();
      if (H.oneShot && !sending) { tapBuf.push(pre[pre.length - 1]); if (tapBuf.length * blockMs > 12000) tapBuf.shift(); }
      // someone started talking: two loud blocks out of the last three (a soft first syllable wobbles around the line)
      recent.push(loud ? 1 : 0); if (recent.length > 3) recent.shift();
      speechBlocks = recent.reduce((a, b) => a + b, 0);
      if (speechBlocks >= 2 && !(H.oneShot && sending)) {          // (after a tap, one sentence: nothing new starts while it is worked out)
        recent = []; tapBuf = [];
        rec = [...pre]; pre = []; silentBlocks = 0; startedAt = now(); H.state = "hearing";
        try { window.onSpeechStart?.(); } catch {}
        try { listening = true; setFaceState("listening", true); $("#heard").textContent = "…"; } catch {}   // "listening" also stops her talking over you
        window.Mind?.onUserSpeaking?.(""); nodAt = now(); nodGap = 3000 + Math.random() * 2000;
      } else if (H.oneShot && !sending && now() - idleSince > 12000) {   // tapped the circle, and 12 seconds with no sentence noticed (not while what he said is still being worked out)
        const heardSome = tapBuf.length && loudest > floor * 1.5, bl = tapBuf; tapBuf = [];
        if (heardSome) { H.lastLevel = { level: loudest, floor, quiet: true, noisy: floor > 0.02 }; H.state = "working"; send(bl, sampleRate); }   // something louder than the room: let her hearing judge it (no words back counts as a miss, in work())
        else { tapMissed("no sentence noticed in 12 seconds"); H.stop(); }
      }
      return;
    }
    rec.push(new Float32Array(block)); if (loud) recLevels.push(rms);
    // Whether he has finished is judged against a higher line than the tap line (2.5 times the room after a tap, 3
    // otherwise): the tap line only helps a soft voice start a sentence. With the room's own murmur crossing it, the
    // end of a short sentence went unnoticed and clips ran on to 12 seconds or more.
    const talkingStill = rms > Math.max(0.002, floor * (H.oneShot ? 2.5 : 3));
    silentBlocks = talkingStill ? 0 : silentBlocks + 1;
    // No words until he's done, but she knows he's still talking: every 3 to 5 seconds of it, a nod (mind.js)
    if (loud && now() - startedAt > 2500 && now() - nodAt > nodGap) { nodAt = now(); nodGap = 3000 + Math.random() * 2000; try { window.Mind?.backchannel?.(); } catch {} }
    const long = now() - startedAt > MAX_MS;
    if (silentBlocks * blockMs >= END_MS || long) {
      // (the quiet at the end is trimmed to a short tail: nothing in it, and less for the recognizer to chew through)
      const keepTail = Math.round(700 / blockMs), blocks = silentBlocks > keepTail ? rec.slice(0, rec.length - (silentBlocks - keepTail)) : rec;
      const spoken = recLevels.length * blockMs;
      // how loudly he spoke: a whisper gets a whisper back; a noisy room is worth knowing about
      const lv = [...recLevels].sort((a, b) => a - b), level = lv.length ? lv[lv.length >> 1] : 0;
      H.lastLevel = { level, floor, quiet: level > 0 && level < Math.max(0.004, floor * 5) && floor < 0.002, noisy: floor > 0.02 };
      reset(); recent = [];
      if (patient) { patient = false; END_MS = 1400; MAX_MS = 25000; }
      if (spoken < 280) { H.state = "listening"; try { listening = false; setFaceState("listening", !!H.oneShot); window.onSpeechNothing?.(); } catch {} return; }   // a click or a cough, not words
      send(blocks, sampleRate);
    }
  };

  // ---- to 16 kHz mono WAV ----
  function toWav(blocks, inRate) {
    let n = 0; for (const b of blocks) n += b.length;
    const all = new Float32Array(n); let o = 0; for (const b of blocks) { all.set(b, o); o += b.length; }
    const ratio = inRate / 16000, outN = Math.floor(n / ratio), out = new Float32Array(outN), pcm = new Int16Array(outN);
    for (let i = 0; i < outN; i++) {                                // average each stretch of input (a simple low-pass)
      const a = Math.floor(i * ratio), b = Math.min(n, Math.floor((i + 1) * ratio)); let s = 0;
      for (let k = a; k < b; k++) s += all[k];
      out[i] = s / Math.max(1, b - a);
    }
    // take out rumble and any steady offset (table thumps, hum): a gentle high-pass at about 90 Hz
    let px = 0, py = 0; for (let i = 0; i < outN; i++) { const x = out[i]; py = 0.965 * (py + x - px); px = x; out[i] = py; }
    // Turn it up to a normal speaking level. Measured on the loudest parts that aren't one-off spikes, so a single
    // knock doesn't decide the volume for the whole sentence (it used to: the peak set the gain, speech stayed faint).
    const win = 320, levels = [];
    for (let i = 0; i + win <= outN; i += win) { let s = 0; for (let k = i; k < i + win; k++) s += out[k] * out[k]; levels.push(Math.sqrt(s / win)); }
    levels.sort((a, b) => a - b);
    const speech = levels.length ? levels[Math.floor(levels.length * 0.8)] : 0.01;
    const gain = Math.min(80, 0.1 / Math.max(speech, 1e-4));
    for (let i = 0; i < outN; i++) pcm[i] = Math.tanh(out[i] * gain) * 32000;   // (a spike is rounded off, not clipped square)
    const buf = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(buf);
    const str = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
    str(0, "RIFF"); v.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVE"); str(12, "fmt "); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 16000, true); v.setUint32(28, 32000, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, pcm.length * 2, true);
    new Int16Array(buf, 44).set(pcm);
    return buf;
  }
  H.toWav = toWav;

  // Sentences are worked out one at a time, in the order they were said, while she keeps listening for the next.
  // Working one out takes a few seconds, so in a room with a TV on they pile up, and anything he says then waits its
  // turn behind them. So: no more than two are ever kept waiting (an answer to something said a quarter of a minute ago
  // is no use to anyone), and when he taps the circle to say something, whatever was waiting is dropped.
  const queue = []; let pumping = false;
  function send(blocks, inRate) {
    const lv = { ...(H.lastLevel || {}), t1: Date.now(), t0: Date.now() - blocks.reduce((n, b) => n + b.length, 0) / inRate * 1000 };
    queue.push({ blocks, inRate, lv }); while (queue.length > 2) queue.shift();
    sending = queue.length + (pumping ? 1 : 0); pump();
  }
  async function pump() {
    if (pumping) return; pumping = true;
    while (queue.length) { const j = queue.shift(); sending = queue.length + 1; try { await work(j.blocks, j.inRate, j.lv); } catch (e) { console.error(e); } }
    sending = 0; pumping = false;
  }
  // He's about to say something to her: forget what was waiting to be worked out, and anything half-heard.
  H.flush = () => { queue.length = 0; reset(); pre = []; recent = []; idleSince = now(); };
  async function work(blocks, inRate, lv) {
    H.state = "working";
    try { if (!rec) $("#heard").textContent = "(working out what you said…)"; } catch {}
    let text = "";
    const secs = (blocks.reduce((n, b) => n + b.length, 0) / inRate).toFixed(1);
    let skipped = false;
    try {
      const name = (typeof personality !== "undefined" && personality?.name) || "";
      const hear = async bl => {
        // Whisper shares the processor with her face and eyes, same as the brain: tell them to ease off while it works.
        try { window.brainBusy?.(true); } catch {}
        try {
          const r = await fetch("/api/hear" + (name ? "?name=" + encodeURIComponent(name) : ""), { method: "POST", headers: { "content-type": "audio/wav" }, body: toWav(bl, inRate) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.error || "hearing failed (" + r.status + ")");
          H.lastMs = (H.lastMs || 0) + (j.ms || 0); return (j.text || "").trim();
        } finally { try { window.brainBusy?.(false); } catch {} }
      };
      H.lastMs = 0;
      // A long stretch of talk that only her name could make hers (a video, the TV, a conversation across the room):
      // work out the first few seconds only. If her name isn't in them, the rest isn't worth the processor.
      const headBlocks = Math.ceil(6.5 * inRate / (blocks[0]?.length || 4096));
      H.lastClip = { blocks, rate: inRate, at: Date.now() };          // (a voice memo keeps the recording as well as the words)
      if (blocks.length > headBlocks * 1.25 && window.onlyMyNameCounts?.()) {
        const head = await hear(blocks.slice(0, headBlocks));
        if (window.Dark?.saysName(head)) text = await hear(blocks);
        else { skipped = true; text = head; }
      } else text = await hear(blocks);
    } catch (e) { H.lastError = e.message; try { logEvent("error", { where: "offline hearing", detail: e.message }); $("#heard").textContent = "(couldn't work out what you said: " + e.message + ")"; } catch {} }
    try { logEvent("auto", { where: "ears", detail: `clip of ${secs}s (level ${(lv.level || 0).toFixed(4)}, room ${(lv.floor || 0).toFixed(4)}) -> ${text ? '"' + text.slice(0, 80) + '"' : H.lastMs && H.lastMs < 450 ? "not speech (a knock, a tap, a hum)" : "no words"}${skipped ? " (long, her name wasn't at the start: the rest wasn't worked out)" : ""}${H.lastMs ? " in " + H.lastMs + " ms" : ""}` }); } catch {}
    if (skipped) { try { window.onSpeechNothing?.(); } catch {} H.state = H.active ? "listening" : "idle"; idleSince = now(); try { if (!rec) { listening = false; setFaceState("listening", false); $("#heard").textContent = ""; } } catch {} return; }
    H.state = H.active ? "listening" : "idle"; idleSince = now();
    try { if (!rec) { listening = false; setFaceState("listening", false); $("#heard").textContent = text; } } catch {}
    if (!text) { try { window.onSpeechNothing?.(); } catch {} if (H.oneShot) { tapMissed(H.lastError ? "error: " + H.lastError : `a ${secs}s sentence came back with no words`); H.stop(); } return; }
    tapHeard();
    H.heardCount++; H.lastError = ""; try { hearState.lastHeardAt = Date.now(); } catch {}
    try { if (window.Mind?.saysName?.(text)) Mind.nameSnap?.(); } catch {}   // her name in it: she snaps to him (the words came too late for it to be mid-sentence)
    const wasOneShot = !!H.oneShot;
    if (H.oneShot) H.stop();
    try { onHeard(text, 0.9, { ...lv, direct: wasOneShot }); } catch (e) { console.error(e); }
  }

  // ---- the hearing test: record a few seconds no matter what, and say what was in it ----
  let capture = null;
  H.capture = async (seconds = 5) => {
    const was = H.active; if (!was) H.active = true;                 // onAudio only runs while she's "listening"
    capture = { blocks: [], levels: [] };
    await new Promise(r => setTimeout(r, seconds * 1000));
    const c = capture; capture = null; if (!was) H.active = false;
    const sorted = [...c.levels].sort((a, b) => a - b), at = q => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : 0;
    return { blocks: c.blocks, rate, quiet: at(0.15), loud: at(0.9), peak: at(1), trigger: trigger(), heard: c.levels.filter(v => v > trigger()).length, total: c.levels.length };
  };
  H.transcribe = async (blocks, inRate) => {
    const t0 = now(), r = await fetch("/api/hear", { method: "POST", headers: { "content-type": "audio/wav" }, body: toWav(blocks, inRate) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "hearing failed (" + r.status + ")");
    return { text: (j.text || "").trim(), ms: Math.round(now() - t0) };
  };

  // ---- start / stop ----
  H.start = async ({ oneShot = false } = {}) => {
    H.oneShot = oneShot; H.active = true; H.state = "listening"; idleSince = now(); reset(); pre = []; tapBuf = []; loudest = 0; H.lastError = "";
    const ok = await window.Tricks?.earsStart?.(true);              // opens the microphone (shared with her ears)
    if (!ok) {
      H.active = false; H.state = "idle"; H.lastError = "couldn't open the microphone";
      if (document.hidden) return false;               // off screen: Chrome won't hand over the microphone; she tries again when her page is back
      try { logEvent("error", { where: "offline hearing", detail: H.lastError }); $("#heard").textContent = "(can't listen: the microphone didn't open. In Chrome: the icon left of the address > Permissions > Microphone > Allow)"; } catch {}
      return false;
    }
    try { setFaceState("listening", oneShot); $("#micBtn").classList.add("live"); } catch {}
    return true;
  };
  // keep the microphone open while she's supposed to be listening (other things borrow and return it)
  setInterval(() => {
    if (!H.active || (typeof recording !== "undefined" && recording)) return;
    window.Tricks?.earsStart?.(true);                              // (also with the screen off: it resumes the sound engine if Chrome paused it)
  }, 4000);
  H.stop = () => {
    H.active = false; H.state = "idle"; reset();
    try { listening = false; setFaceState("listening", false); $("#micBtn").classList.remove("live"); } catch {}
  };
})();
