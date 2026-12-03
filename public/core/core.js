/* v2.0, the new Nessari's page.
   One face, her last line, and a way to talk to her (tap the mic or type). The thinking happens on the server
   (core-memory.js and /api/core/say): this page draws her, hears him, and speaks her answer as it's written.
   Kept small on purpose: nothing here runs in the background while she's idle except a slow blink. */
(() => {
  const $ = s => document.querySelector(s);
  const inApp = !!window.NessariApp;
  const store = { get: (k, d) => { try { const v = localStorage.getItem("nessari.core." + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
                  set: (k, v) => { try { localStorage.setItem("nessari.core." + k, JSON.stringify(v)); } catch {} } };
  const getJSON = async (u, opt) => { const r = await fetch(u, opt); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.status); return j; };
  const postJSON = (u, body) => getJSON(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });

  let status = {}, settings = {}, side = store.get("side", false), voiceOn = store.get("voice", true);
  const face = { mood: "calm", mouth: 0, thinking: false, listening: false, blink: 0, nextBlink: performance.now() + 2500, look: 0 };

  /* ================= her face ================= */
  // A glowing ring for a head, two eyes that blink, brows and a mouth that follow her mood.
  // Mood -> brow tilt (inner ends up is worried, down is cross), mouth curve, and a tint toward gold or red.
  const MOOD = {
    calm:      { brow: 0,     lift: 0,   smile: 0.25, tint: "#e07ae0" },
    happy:     { brow: 0.05,  lift: 3,   smile: 0.75, tint: "#ffd27a" },
    anxious:   { brow: 0.35,  lift: 4,   smile: -0.1, tint: "#b49cff" },
    irritated: { brow: -0.25, lift: -1,  smile: -0.2, tint: "#ff8fb0" },
    defensive: { brow: -0.15, lift: 1,   smile: -0.05, tint: "#d58cff" },
    angry:     { brow: -0.45, lift: -3,  smile: -0.55, tint: "#ff5a6e" }
  };
  const cv = $("#face"), cx = cv.getContext("2d");
  let shown = { ...MOOD.calm }, lastDraw = 0;
  const mix = (a, b, t) => a + (b - a) * t;
  function fit() { const d = Math.min(2, window.devicePixelRatio || 1), r = cv.getBoundingClientRect(); cv.width = r.width * d; cv.height = r.height * d; }
  function draw(t) {
    const W = cv.width, H = cv.height, s = Math.min(W, H) / 200, want = MOOD[face.mood] || MOOD.calm;
    for (const k of ["brow", "lift", "smile"]) shown[k] = mix(shown[k], want[k], 0.12);
    shown.tint = want.tint;
    cx.clearRect(0, 0, W, H); cx.save(); cx.translate(W / 2, H / 2); cx.scale(s, s);
    const breathe = Math.sin(t / 1400) * 1.2;
    // head
    cx.lineWidth = 2.5; cx.strokeStyle = shown.tint; cx.shadowColor = shown.tint; cx.shadowBlur = 14;
    cx.beginPath(); cx.arc(0, 0, 82 + breathe, 0, Math.PI * 2); cx.stroke();
    // thinking: a soft arc running round the head; listening: a steady inner glow
    if (face.thinking) { const a = (t / 420) % (Math.PI * 2); cx.globalAlpha = 0.7; cx.lineWidth = 3; cx.beginPath(); cx.arc(0, 0, 90 + breathe, a, a + 1.1); cx.stroke(); cx.globalAlpha = 1; }
    if (face.listening) { cx.globalAlpha = 0.18 + 0.12 * Math.sin(t / 300); cx.fillStyle = shown.tint; cx.beginPath(); cx.arc(0, 0, 80, 0, Math.PI * 2); cx.fill(); cx.globalAlpha = 1; }
    cx.shadowBlur = 8; cx.fillStyle = "#efe6fa"; cx.strokeStyle = "#efe6fa";
    // eyes (blink squashes them)
    const open = 1 - face.blink, ey = -14 - shown.lift * 0.5, lx = face.look * 3;
    for (const side of [-1, 1]) {
      cx.beginPath(); cx.ellipse(side * 30 + lx, ey, 8, Math.max(0.8, 11 * open), 0, 0, Math.PI * 2); cx.fill();
      // brow: the inner end rises or falls with the mood
      const bx = side * 30, by = ey - 22 - shown.lift, tilt = shown.brow * 14;
      cx.lineWidth = 3.5; cx.lineCap = "round"; cx.beginPath();
      cx.moveTo(bx - side * 13, by - tilt); cx.lineTo(bx + side * 13, by + tilt * 0.3); cx.stroke();   // (inner end, then outer)
    }
    // mouth: a curve whose bend is her mood, opened by how loud she's speaking
    const mw = 26, my = 32, bend = shown.smile * 14, gape = face.mouth * 14;
    cx.lineWidth = 3.5; cx.beginPath();
    cx.moveTo(-mw, my); cx.quadraticCurveTo(0, my + bend + gape, mw, my);
    if (gape > 1) { cx.quadraticCurveTo(0, my + bend * 0.4 - gape * 0.3, -mw, my); cx.globalAlpha = 0.25; cx.fill(); cx.globalAlpha = 1; }
    cx.stroke();
    cx.restore();
  }
  function tick(t) {
    requestAnimationFrame(tick);
    if (document.hidden) return;
    const busy = face.thinking || face.listening || speaking || face.blink > 0 || Math.abs(shown.smile - (MOOD[face.mood] || MOOD.calm).smile) > 0.01;
    if (t - lastDraw < (busy ? 33 : 140)) return;          // ~30 frames a second when something moves, ~7 when she's still
    lastDraw = t;
    if (t > face.nextBlink) { face.blink = Math.min(1, face.blink + 0.35); if (face.blink >= 1) { face.nextBlink = t + 2600 + Math.random() * 4200; face.closing = true; } }
    if (face.closing) { face.blink = Math.max(0, face.blink - 0.25); if (!face.blink) face.closing = false; }
    if (speaking) face.mouth = mix(face.mouth, 0.25 + Math.random() * 0.75 * mouthLevel(), 0.5); else face.mouth = mix(face.mouth, 0, 0.3);
    face.look = mix(face.look, face.listening ? 0 : Math.sin(t / 5200), 0.05);
    draw(t);
  }
  window.addEventListener("resize", fit); cv.addEventListener("transitionend", fit); fit(); requestAnimationFrame(tick);
  cv.onclick = () => { if (speaking || queue.length) hush(); };   // tap her face to stop her talking

  /* ================= her voice ================= */
  // Her natural Piper voice when one is installed (made on the phone), otherwise the phone's own voice.
  // Sentences are spoken as soon as each one is written, so she starts talking before the answer is finished.
  let speaking = false, queue = [], audio = null, analyser = null, level = 0, gen = 0;   // (gen: bumped when she's cut off, so an old sentence never carries on)
  let piperRest = 0;                                       // (v2.33: her natural voice was slow or still loading: the phone's voice until then)
  const piperName = () => { const v = status.piper || []; if (!v.length || settings.engine === "phone" || Date.now() < piperRest) return "";
    const want = String(settings.piperVoice || "").replace(/^piper:/, ""); return v.includes(want) ? want : (v.find(n => /lessac/.test(n)) || v[0]); };
  function mouthLevel() { if (!analyser) return 1; const a = new Uint8Array(analyser.fftSize); analyser.getByteTimeDomainData(a); let s = 0; for (const x of a) s += (x - 128) ** 2; level = Math.min(1, Math.sqrt(s / a.length) / 30); return level; }
  function say(text) { text = text.replace(/[*_#`]/g, "").trim(); if (!text || !voiceOn) return; queue.push(text); if (!speaking) next(); }
  function hush() { gen++; queue = []; try { audio?.pause(); } catch {} try { speechSynthesis.cancel(); } catch {} speaking = false; }
  async function next(g = gen) {
    if (g !== gen) return;
    const text = queue.shift(); if (!text) { speaking = false; return; }
    speaking = true;
    const voice = piperName();
    if (voice) {
      try {
        // (v2.33) a sentence her natural voice hasn't made in a few seconds is said in the phone's voice instead, and so is
        // the rest of the answer: no minute of silence while it loads, or while Android has Termux slowed down
        const slow = new AbortController(), timer = setTimeout(() => slow.abort(), 6000 + text.length * 60);
        let r; try { r = await fetch("/api/tts", { method: "POST", signal: slow.signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ text, voice, rate: settings.rate || 1 }) }); } finally { clearTimeout(timer); }
        if (!r.ok) throw new Error(r.status);
        const url = URL.createObjectURL(await r.blob());
        audio = new Audio(url);
        analyser = null;
        try {                                                // (her mouth follows the real loudness, if the page may play sound through it)
          const ac = window._coreAC || (window._coreAC = new AudioContext()); if (ac.state !== "running") await ac.resume().catch(() => {});
          if (ac.state === "running") { const src = ac.createMediaElementSource(audio); analyser = ac.createAnalyser(); analyser.fftSize = 256; src.connect(analyser); analyser.connect(ac.destination); }
        } catch { analyser = null; }
        await new Promise(res => { audio.onended = audio.onerror = audio.onpause = res; audio.play().catch(res); });
        URL.revokeObjectURL(url); analyser = null;
        return next(g);
      } catch { if (g !== gen) return; piperRest = Date.now() + 90000; }      // (her natural voice isn't ready: the phone's voice for a minute and a half, then it's tried again)
    }
    analyser = null;
    try {
      const u = new SpeechSynthesisUtterance(text); u.rate = settings.rate || 1; u.pitch = settings.pitch ?? 1;
      await new Promise(res => { u.onend = u.onerror = res; speechSynthesis.speak(u); setTimeout(res, 4000 + text.length * 120); });
    } catch {}
    next(g);
  }

  /* ================= talking to her ================= */
  const his = $("#his"), hers = $("#hers"), note = $("#note"), stage = $("#stage");
  const TAGS = /\[(mood|hands|effect|drive|part|stop)[^\]]*\]\s*/gi;
  // something she says all at once (a quick answer, an alarm), read out whole, a sentence at a time
  function readOut(text) {
    let rest = String(text || "");
    while (rest.trim()) { const m = rest.match(/^[\s\S]*?[.!?…](\s|$)/) || [rest]; say(m[0]); rest = rest.slice(m[0].length); }
  }
  let talking = null;
  // Her words. A long answer makes room for itself (her face gets smaller) and scrolls; it follows what she's
  // writing unless he has scrolled back up to read.
  function show(text) {
    const atEnd = hers.scrollHeight - hers.scrollTop - hers.clientHeight < 24;
    hers.textContent = text;
    const long = text.length > 140;
    if (long !== stage.classList.contains("long")) { stage.classList.toggle("long", long); fit(); }
    if (atEnd) hers.scrollTop = hers.scrollHeight;
  }
  const tell = msg => { note.textContent = msg || ""; note.hidden = !msg; };
  async function talk(text) {
    text = String(text || "").trim(); if (!text) return;
    talking?.abort(); hush(); tell("");
    const ctl = talking = new AbortController();
    his.textContent = (side ? "(side chat) " : "") + text;
    // Things she just does (a timer, a note, the time, a sum, the flashlight): done at once, with no brain (desk.js).
    if (window.Quick?.handle) {
      let quick = null; try { quick = await Quick.handle(text); } catch {}
      if (talking !== ctl) return;                             // (he said something else meanwhile)
      if (quick) {
        talking = null;
        if (quick === "[quiet]") return;                       // told to be quiet: she just stops (what she'd said stays to read)
        show(quick); readOut(quick);
        postJSON("/api/core/turn", { him: text, her: quick, side }).catch(() => {});   // (so it's in the talk, and her brain knows it was done)
        return;
      }
    }
    show(""); hers.classList.add("thinking"); face.thinking = true;
    let full = "", spoken = 0;
    const voiceGen = gen;
    const said = () => full.replace(TAGS, "").replace(/^\s+/, "");   // (her answer as the server will keep it: no [mood:…] tags)                                      // (tapping her face bumps this: she stays quiet for the rest of this answer)
    const speakDone = final => {                               // speak each finished sentence as it arrives, all the way to the end
      if (gen !== voiceGen) return;                            // (unless his tap on her face has stopped this answer)
      const rest = said().slice(spoken), m = final ? [rest] : rest.match(/^[\s\S]*?[.!?…](\s|$)/);
      if (m && m[0].trim()) { say(m[0]); spoken += m[0].length; if (!final) speakDone(false); }
    };
    // If her server goes away while she's thinking (Android closing Termux to free memory, or a crash), the answer's
    // connection just breaks. Before any of her words have come, she waits for her server to be back and asks again,
    // once, instead of showing a bare "network error".
    try {
      for (let tries = 0; ; tries++) {
        let finished = false, failed = "";
        try {
          const r = await fetch("/api/core/say", { method: "POST", signal: ctl.signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ text, side }) });
          if (!r.ok || !r.body) failed = (await r.json().catch(() => ({}))).error || "she couldn't answer just now";
          else {
            const rd = r.body.getReader(), dec = new TextDecoder(); let buf = "";
            for (;;) {
              const { value, done } = await rd.read(); if (done) break;
              buf += dec.decode(value, { stream: true });
              let i;
              while ((i = buf.indexOf("\n\n")) >= 0) {
                const line = buf.slice(0, i).replace(/^data:\s?/, ""); buf = buf.slice(i + 2);
                let ev; try { ev = JSON.parse(line); } catch { continue; }
                if (ev.mood) face.mood = ev.mood;
                if (ev.w) { if (!full) { face.thinking = false; hers.classList.remove("thinking"); } full += ev.w; show(said()); speakDone(false); }
                if (ev.done) { finished = true; if (ev.error && !full) tell(plainError(ev.error)); full = ev.text || full; show(full); speakDone(true); }
              }
            }
          }
        } catch { if (ctl.signal.aborted) return; }          // (the connection broke: handled just below)
        if (failed) { tell(plainError(failed)); return; }
        if (finished) return;
        if (full) { speakDone(true); tell("She lost her train of thought partway through. Ask again if you want the rest."); return; }
        if (tries >= 1 || !(await serverBack(ctl.signal))) { if (!ctl.signal.aborted) tell("She lost touch with her brain and couldn't get it back just now. Try again in a minute."); return; }
        if (talking !== ctl) return;
      }
    } finally { if (talking === ctl) { talking = null; face.thinking = false; hers.classList.remove("thinking"); } }
  }
  // Her server is back when it answers again (up to a minute and a half). After a crash it restarts by itself in a
  // few seconds. But when Android closes Termux to free memory, it takes her server with it and nothing in Termux is
  // left to restart it, so if it's still gone after the first look, her app starts it again (the same as typing
  // robot in Termux; the brain inside her app keeps running).
  async function serverBack(signal) {
    let woke = false;
    for (let i = 0; i < 60 && !signal.aborted; i++) {
      await new Promise(r => setTimeout(r, 1500));
      try { if ((await fetch("/api/status", { signal })).ok) return true; } catch {}
      if (!woke && i >= 1 && window.NessariApp?.startHer) { woke = true; try { NessariApp.startHer(); } catch {} }
    }
    return false;
  }
  const plainError = e => /isn't running|not running/.test(e) ? "Her offline brain isn't running yet. Give her a moment and try again."
    : /tuned/.test(e) ? "She's busy tuning her brain. Try again in a minute." : "She couldn't answer just now (" + e + ").";

  // The chat box (v2.08): Enter starts a new line, the way he types. The send arrow takes the place of ⋯ while
  // there's something in the box, and sends it. (On a keyboard plugged into the phone, Ctrl+Enter sends too.)
  const box = $("#say"), sendBtn = $("#send"), moreBtn = $("#more");
  const fitBox = () => {
    box.style.height = "48px";
    if (box.scrollHeight > 48) box.style.height = Math.min(box.scrollHeight + 2, 140) + "px";
    box.style.overflowY = box.scrollHeight > 140 ? "auto" : "hidden";
    const has = !!box.value.trim(); sendBtn.hidden = !has; moreBtn.hidden = has;
  };
  box.addEventListener("input", fitBox); fitBox();
  box.addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $("#talk").requestSubmit(); } });
  sendBtn.addEventListener("mousedown", e => e.preventDefault());   // (the tap sends before the keyboard goes away and moves things)
  $("#talk").onsubmit = e => { e.preventDefault(); const t = box.value; box.value = ""; fitBox(); box.blur(); talk(t); };

  /* ================= hearing him ================= */
  // Tap the mic and talk. She stops listening a little after he stops, after 15 seconds, or when he taps again.
  // The words are worked out on the phone (/api/hear), nothing goes online.
  let rec = null;
  async function listen() {
    if (rec) return rec.stop();
    hush(); talking?.abort();
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch {
      if (inApp) { try { NessariApp.askPerms(true, false); } catch {} }
      return tell("She needs the microphone. Allow it, then tap the mic again.");
    }
    tell("");
    const ac = new (window.AudioContext || window.webkitAudioContext)(), src = ac.createMediaStreamSource(stream), node = ac.createScriptProcessor(4096, 1, 1);
    const blocks = [], t0 = performance.now(); let heard = 0, quietSince = 0, stopped = false;
    const stop = async () => {
      if (stopped) return; stopped = true; rec = null;
      try { node.disconnect(); src.disconnect(); } catch {} stream.getTracks().forEach(t => t.stop());
      $("#mic").classList.remove("on"); face.listening = false;
      const rate = ac.sampleRate; ac.close().catch(() => {});
      if (heard < 250) return;                                 // a tap and nothing said
      face.thinking = true; hers.classList.add("thinking");
      try {
        const r = await getJSON("/api/hear", { method: "POST", headers: { "content-type": "audio/wav" }, body: toWav(blocks, rate) });
        face.thinking = false; hers.classList.remove("thinking");
        if (r.text && r.text.trim()) talk(r.text); else tell("She didn't catch that.");
      } catch (e) { face.thinking = false; hers.classList.remove("thinking"); tell(/hearing/i.test(e.message) ? "Her offline hearing isn't installed. In Termux run: robot-hearing-setup" : "She couldn't hear that (" + e.message + ")."); }
    };
    node.onaudioprocess = e => {
      const d = new Float32Array(e.inputBuffer.getChannelData(0)); blocks.push(d);
      let s = 0; for (const x of d) s += x * x; const rms = Math.sqrt(s / d.length), now = performance.now(), ms = d.length / ac.sampleRate * 1000;
      if (rms > 0.012) { heard += ms; quietSince = 0; } else if (heard > 250 && !quietSince) quietSince = now;
      if ((quietSince && now - quietSince > 1200) || now - t0 > 15000 || (!heard && now - t0 > 6000)) stop();
    };
    src.connect(node); node.connect(ac.destination);
    rec = { stop }; $("#mic").classList.add("on"); face.listening = true;
  }
  $("#mic").onclick = listen;

  // 16 kHz mono WAV, the same as the classic page makes (hearing.js)
  function toWav(blocks, inRate) {
    let n = 0; for (const b of blocks) n += b.length;
    const all = new Float32Array(n); let o = 0; for (const b of blocks) { all.set(b, o); o += b.length; }
    const ratio = inRate / 16000, outN = Math.floor(n / ratio), out = new Float32Array(outN), pcm = new Int16Array(outN);
    for (let i = 0; i < outN; i++) { const a = Math.floor(i * ratio), b = Math.min(n, Math.floor((i + 1) * ratio)); let s = 0; for (let k = a; k < b; k++) s += all[k]; out[i] = s / Math.max(1, b - a); }
    let px = 0, py = 0; for (let i = 0; i < outN; i++) { const x = out[i]; py = 0.965 * (py + x - px); px = x; out[i] = py; }
    const win = 320, levels = [];
    for (let i = 0; i + win <= outN; i += win) { let s = 0; for (let k = i; k < i + win; k++) s += out[k] * out[k]; levels.push(Math.sqrt(s / win)); }
    levels.sort((a, b) => a - b);
    const speech = levels.length ? levels[Math.floor(levels.length * 0.8)] : 0.01, gain = Math.min(80, 0.1 / Math.max(speech, 1e-4));
    for (let i = 0; i < outN; i++) pcm[i] = Math.tanh(out[i] * gain) * 32000;
    const buf = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(buf), str = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
    str(0, "RIFF"); v.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVE"); str(12, "fmt "); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 16000, true); v.setUint32(28, 32000, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, pcm.length * 2, true);
    new Int16Array(buf, 44).set(pcm);
    return buf;
  }

  /* ================= the ⋯ panel ================= */
  const panel = $("#panel");
  const ago = ms => { const m = Math.round(ms / 60000); return m < 2 ? "just now" : m < 60 ? m + " minutes ago" : m < 120 ? "an hour ago" : m < 48 * 60 ? Math.round(m / 60) + " hours ago" : Math.round(m / 1440) + " days ago"; };
  async function fillPanel() {
    let st; try { st = await getJSON("/api/core/state"); } catch { return; }
    $("#brain").value = st.brain || "local";
    const bits = [];
    if (st.talks) bits.push(`${st.talks} talk${st.talks === 1 ? "" : "s"} so far.`);
    if (st.lastTalk?.summary) bits.push("Last time: " + plain(st.lastTalk.summary));
    else if (st.waitingSummary) bits.push("She'll write up your last talk when she's free.");
    $("#where").textContent = bits.join(" ") || "Nothing yet. She'll remember as you talk.";
    $("#remBox").hidden = !(window.Quick?.reminders || []).length;      // (quick.js keeps the list in #remList up to date)
    const ul = $("#facts"); ul.textContent = "";
    for (const f of st.facts || []) {
      const li = document.createElement("li"), sp = document.createElement("span"), x = document.createElement("button");
      sp.textContent = plain(f.text); sp.title = "Tap to change it"; x.textContent = "✕"; x.setAttribute("aria-label", "Forget this");
      x.onclick = async () => { li.remove(); await postJSON("/api/core/forget", { id: f.id }).catch(() => {}); };
      // tap a fact to put it right: Enter or leaving the box keeps it, Escape puts it back as it was
      sp.onclick = () => {
        if (li.querySelector("input")) return;
        const box = document.createElement("input"); box.type = "text"; box.value = sp.textContent; box.maxLength = 300; box.className = "fixfact";
        let done = false;
        const finish = async keep => {
          if (done) return; done = true;
          const t = box.value.trim();
          if (keep && t && t !== sp.textContent) {
            try { const r = await postJSON("/api/core/fix", { id: f.id, text: t }); sp.textContent = plain(r.text || t); } catch { tell("Couldn't change that one."); }
          }
          box.replaceWith(sp);
        };
        box.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); finish(true); } else if (e.key === "Escape") finish(false); };
        box.onblur = () => finish(true);
        sp.replaceWith(box); box.focus();
      };
      li.append(sp, x); ul.append(li);
    }
  }
  // what a brain wrote, as plain words: no **bold**, # headings or "SUMMARY:" labels, and a summary stops where
  // its list of facts begins (those are shown one by one below it)
  function plain(t) {
    return String(t || "").replace(/\*{0,2}\s*facts\s*\*{0,2}\s*:?[\s\S]*$/i, "").replace(/\*{0,2}\s*summary\s*\*{0,2}\s*:?/i, "")
      .replace(/[*_#`]+/g, "").replace(/^\s*[-•]\s*/, "").replace(/\s+/g, " ").trim();
  }
  // Tap her words: the whole talk so far, his lines and hers, as a chat.
  const talkView = $("#talkView"), lines = $("#lines");
  async function openTalk() {
    let st; try { st = await getJSON("/api/core/state"); } catch { return; }
    const turns = (side ? st.side : st.chat) || [];
    $("#talkTitle").textContent = side ? "Off the record" : "This talk";
    lines.textContent = "";
    if (!turns.length) { const p = document.createElement("p"); p.className = "muted"; p.textContent = "Nothing said yet this talk."; lines.append(p); }
    for (const t of turns) { const p = document.createElement("p"); p.className = t.role === "user" ? "him" : "her"; p.textContent = t.content; lines.append(p); }
    talkView.hidden = false;
    lines.scrollTop = lines.scrollHeight;
  }
  const closeTalk = () => { talkView.hidden = true; };
  hers.onclick = () => { if (hers.textContent.trim()) openTalk(); };
  $("#talkClose").onclick = closeTalk;
  talkView.onclick = e => { if (e.target === talkView) closeTalk(); };
  // Offline brain (v2.07): which of the brain models on the phone she thinks with. Shown once there are two to pick
  // from; while the new one is copied into her app and loaded, the line under it says how far along it is.
  const modelSel = $("#brainModel"), modelNote = $("#modelNote");
  const noteModel = t => { modelNote.textContent = t || ""; modelNote.hidden = !t; };
  const nameOf = (b, n) => (b.list.find(m => m.name === n) || {}).label || "";
  let watching = 0;
  async function fillBrains() {
    let b; try { b = await getJSON("/api/brain/models"); } catch { return null; }
    $("#modelRow").hidden = b.list.length < 2;
    if (b.list.length >= 2 && modelSel.options.length !== b.list.length) {
      modelSel.textContent = "";
      for (const m of b.list) { const o = document.createElement("option"); o.value = m.name; o.textContent = m.label; modelSel.append(o); }
    }
    if (b.picked) modelSel.value = b.picked;
    if (!watching) noteModel(b.list.length >= 2 ? b.note || "" : "");
    return b;
  }
  async function watchBrain(name) {
    const me = ++watching, until = Date.now() + 8 * 60000;
    while (me === watching && Date.now() < until) {
      const b = await fillBrains();
      if (b) {
        if (b.note) { noteModel(b.note); break; }
        if (b.picked !== name) break;
        if (b.copying?.of) noteModel(`Getting ${nameOf(b, name)} ready inside her app: ${Math.floor(100 * b.copying.got / b.copying.of)}%`);
        else if (b.copyError) noteModel(`Her app couldn't get ${nameOf(b, name)} yet (${b.copyError}). Open Termux and it carries on.`);
        else if (b.ready) { noteModel(`She's thinking with ${nameOf(b, name)} now.`); setTimeout(() => { if (me === watching) noteModel(""); }, 8000); break; }
        else noteModel(`Starting ${nameOf(b, name)}. Her first answer takes a little longer.`);
      }
      await new Promise(r => setTimeout(r, 2000));
    }
    if (me === watching) watching = 0;
  }
  modelSel.onchange = async () => {
    const name = modelSel.value;
    try { await postJSON("/api/brain/model", { name }); watchBrain(name); }
    catch (err) { noteModel("Couldn't switch her brain (" + err.message + ")."); fillBrains(); }
  };
  const openPanel = () => { panel.hidden = false; fillPanel(); fillBrains(); };
  const closePanel = () => { panel.hidden = true; };
  $("#more").onclick = openPanel; $("#close").onclick = closePanel;
  panel.onclick = e => { if (e.target === panel) closePanel(); };
  window.onAppBack = () => { if (!talkView.hidden) { closeTalk(); return true; } if (!panel.hidden) { closePanel(); return true; } if (rec) { rec.stop(); return true; } return false; };

  $("#brain").onchange = async e => {
    try { const cur = await getJSON("/api/settings"); settings = { ...cur, brain: e.target.value, _at: Date.now() }; await postJSON("/api/settings", settings); }
    catch (err) { tell("Couldn't change her brain (" + err.message + ")."); }
  };
  const vo = $("#voice"); vo.checked = voiceOn; vo.onchange = () => { voiceOn = vo.checked; store.set("voice", voiceOn); if (!voiceOn) hush(); };
  const sd = $("#side"), sideTools = $("#sideTools");
  const showSide = () => { sd.checked = side; sideTools.hidden = !side; $("#say").placeholder = side ? "Off the record" : "Say something"; };
  sd.onchange = () => { side = sd.checked; store.set("side", side); showSide(); };
  $("#sideCopy").onclick = async () => { await postJSON("/api/core/side", { copy: true }).catch(() => {}); side = false; store.set("side", false); showSide(); tell("She'll remember that chat now."); };
  $("#sideClear").onclick = async () => { await postJSON("/api/core/side", {}).catch(() => {}); tell("Off-the-record chat wiped."); };
  showSide();
  $("#teach").onsubmit = async e => { e.preventDefault(); const t = $("#teachText").value.trim(); if (!t) return; $("#teachText").value = ""; await postJSON("/api/core/learn", { text: t }).catch(() => {}); fillPanel(); };
  $("#classic").onclick = async () => { hush(); await postJSON("/api/core/ui", { ui: "classic" }).catch(() => {}); location.href = "/"; };

  /* ================= for desk.js (timers, alarms, notes: quick.js) ================= */
  window.Core = {
    show, hush, speaking: () => speaking || queue.length > 0,
    // an alarm or a reminder: on the screen and read out whole, done when she's finished
    speak: async text => { show(text); readOut(text); for (let i = 0; i < 3000 && (speaking || queue.length); i++) await new Promise(r => setTimeout(r, 100)); },
    // for Claude's link (claudelink.js): what he says to her goes in like a line of his, and her whole answer comes back
    busy: () => !!talking,
    talk: async text => {
      await talk(text);
      for (let i = 0; i < 600 && (speaking || queue.length); i++) await new Promise(r => setTimeout(r, 100));
      return { said: hers.textContent.trim(), note: note.hidden ? "" : note.textContent };
    }
  };
  if (window.Quick) Quick.helpText = "Right away, with or without internet: timers, reminders and alarms; the time and date; sums and unit conversions; lists; notes, and finding them again; the flashlight and the phone's own switches; opening your apps (\"open Maps\", \"navigate to the library\", \"search the web for…\", \"show recent apps\", \"show my notifications\"); trips, with notes, spots and photos; a macro burst for close-ups; and, if Darkly Agent is linked, asking Darkly and what's going on with it. And you can just talk to me. The rest is on the classic Nessari, under ⋯.";

  /* ================= start ================= */
  // Opened while her brain is still loading (after an update or a restart it takes a minute or two): say so, and
  // take the line down once it's up. It used to be said once and left there, so she looked stuck on "starting"
  // long after she could answer. Anything else she has said in the meantime is left alone.
  const STARTING = "Her offline brain is still starting.";
  async function waitForBrain() {
    tell(STARTING);
    for (let i = 0; i < 200; i++) {                                // (every 3 s, for up to 10 minutes)
      await new Promise(r => setTimeout(r, 3000));
      if (note.textContent !== STARTING) return;                  // (he said something, or she has something else to say)
      let st = null; try { st = await getJSON("/api/core/state"); } catch {}
      if (st && (st.local || (st.onlineBrains || []).length)) {
        if (note.textContent === STARTING) { tell("Her offline brain is ready."); setTimeout(() => { if (note.textContent === "Her offline brain is ready.") tell(""); }, 4000); }
        return;
      }
    }
    if (note.textContent === STARTING) tell("Her offline brain hasn't come up after 10 minutes. In Termux run: robot-doctor");
  }
  (async () => {
    try { settings = await getJSON("/api/settings"); } catch {}
    if (settings.muted) { voiceOn = store.get("voice", false); vo.checked = voiceOn; }
    try { status = await getJSON("/api/status"); } catch {}
    try {
      const st = await getJSON("/api/core/state");
      face.mood = st.mood || "calm";
      const last = (st.chat || []).filter(m => m.role === "assistant").pop();
      if (last && st.gap != null && st.gap < 30 * 60000) show(last.content);   // carry on where they were
      if (!st.local && !(st.onlineBrains || []).length) waitForBrain();
    } catch {}
    if (piperName()) fetch("/api/tts/warm", { method: "POST" }).catch(() => {});        // her natural voice takes a moment to load the first time
  })();
})();
