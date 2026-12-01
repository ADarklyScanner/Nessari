/* Her own Android app.
   When this page runs inside it (window.NessariApp exists), the phone's own voice and speech recognizer stand in
   for the browser's, and Android's permissions stand in for Chrome's. The rest of her code doesn't change: it
   still talks to speechSynthesis, SpeechRecognition and navigator.permissions, and this file answers for them.
   In an ordinary browser this file does nothing. */
(() => {
  const A = window.NessariApp;
  if (!A) return;
  const N = window.NessariNative = { app: true };
  const info = () => { try { return JSON.parse(A.info()); } catch { return {}; } };
  N.info = info;
  N.version = info().version || "?";
  document.documentElement.classList.add("in-app");
  const later = fn => setTimeout(fn, 0);
  const fire = (target, type, extra) => {
    const fn = target && target["on" + type];
    if (typeof fn === "function") { try { fn.call(target, Object.assign({ type, target }, extra || {})); } catch (e) { console.error(e); } }
  };

  /* ================= her voice: the phone's own text-to-speech ================= */
  const said = new Map();                                  // id -> utterance, from speak() until it ends
  let seq = 0, nowId = null, ticker = null, voiceList = null;
  function Utterance(text) {
    this.text = text == null ? "" : String(text); this.lang = ""; this.voice = null; this.rate = 1; this.pitch = 1; this.volume = 1;
    this.onstart = this.onend = this.onerror = this.onboundary = this.onpause = this.onresume = this.onmark = null;
  }
  const stopTicker = () => { clearInterval(ticker); ticker = null; };
  // Some voices don't report each word as they say it. Then the mouth is kept moving by a guess at the pace.
  function guessWords(u, id) {
    const words = []; u.text.replace(/\S+/g, (w, i) => { words.push(i); return w; });
    let k = 0; const gap = Math.max(120, 330 / Math.max(0.3, u.rate || 1));
    stopTicker();
    ticker = setInterval(() => {
      if (nowId !== id || u._real || k >= words.length) return stopTicker();
      fire(u, "boundary", { charIndex: words[k++], name: "word", guessed: true });
    }, gap);
  }
  const synth = {
    onvoiceschanged: null, pending: false, paused: false,
    get speaking() { return nowId !== null; },
    getVoices() {
      if (voiceList) return voiceList;
      let raw = []; try { raw = JSON.parse(A.voices()); } catch {}
      if (!raw.length) return [];
      const mine = (navigator.language || "en").slice(0, 2);
      voiceList = raw.filter(v => v.lang.startsWith("en") || v.lang.startsWith(mine))
        .sort((a, b) => (b.def - a.def) || (b.local - a.local) || (b.quality - a.quality) || a.name.localeCompare(b.name))
        .map(v => ({ name: v.name, voiceURI: v.name, lang: v.lang, localService: !!v.local, default: !!v.def }));
      return voiceList;
    },
    speak(u) {
      if (!u || !String(u.text || "").trim()) { later(() => fire(u, "end", { utterance: u })); return; }
      const id = "u" + (++seq); u._id = id; u._real = false; said.set(id, u);
      A.speak(id, String(u.text), +u.rate || 1, u.pitch == null ? 1 : +u.pitch, u.volume == null ? 1 : +u.volume, (u.voice && (u.voice.voiceURI || u.voice.name)) || "");
    },
    cancel() {
      const all = [...said.entries()]; said.clear();
      const was = nowId; nowId = null; stopTicker();
      A.stopSpeaking();
      for (const [id, u] of all) later(() => fire(u, "error", { error: id === was ? "interrupted" : "canceled", utterance: u }));
    },
    pause() {}, resume() {},
    addEventListener(type, fn) { if (type === "voiceschanged") this.onvoiceschanged = fn; },
    removeEventListener() {}
  };
  N.tts = ev => {
    if (ev.t === "ready" || ev.t === "failed") { voiceList = null; N.voice = ev.t; fire(synth, "voiceschanged"); return; }
    const u = said.get(ev.id); if (!u) return;             // (cancelled before the phone got to it)
    if (ev.t === "start") { nowId = ev.id; fire(u, "start", { utterance: u, charIndex: 0 }); setTimeout(() => { if (nowId === ev.id && !u._real) guessWords(u, ev.id); }, 450); }
    else if (ev.t === "boundary") { u._real = true; fire(u, "boundary", { charIndex: ev.i, name: "word", utterance: u }); }
    else if (ev.t === "end") { said.delete(ev.id); if (nowId === ev.id) { nowId = null; stopTicker(); } fire(u, "end", { utterance: u }); }
    else if (ev.t === "error") { said.delete(ev.id); if (nowId === ev.id) { nowId = null; stopTicker(); } fire(u, "error", { error: ev.error, utterance: u }); }
  };
  try {
    Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true, writable: true });
    window.SpeechSynthesisUtterance = Utterance;
  } catch (e) { console.error("couldn't take over the voice", e); }

  /* ================= her ears: the phone's own speech recognizer ================= */
  let live = null, fails = 0;                              // the recognizer that is listening now; failures in a row
  const quiet = () => { try { return localStorage.getItem("nessariBeep") !== "1"; } catch { return true; } };
  const service = () => { try { return localStorage.getItem("nessariRecognizer") || ""; } catch { return ""; } };
  function Recognition() {
    this.lang = "en-US"; this.continuous = false; this.interimResults = false; this.maxAlternatives = 1;
    this.onstart = this.onend = this.onerror = this.onresult = this.onaudiostart = this.onsoundstart = this.onspeechstart = this.onspeechend = this.onaudioend = this.onnomatch = null;
    this._finals = []; this._stopping = false; this._on = false;
  }
  // Listening all the time: one long listen where her app and the phone can do it (app 1.2+), instead of a new
  // listen every couple of seconds. An older app only has the short kind.
  const go = r => (r.continuous && typeof A.listenOn === "function" ? A.listenOn : A.listen).call(A, r.lang || "en-US", !!r.interimResults, !navigator.onLine, quiet(), service());
  Recognition.prototype.start = function () {
    if (this._on) throw new DOMException("recognition has already started", "InvalidStateError");
    if (live && live !== this) { const old = live; live = null; old._on = false; A.cancelListening(); later(() => fire(old, "end")); }
    live = this; this._on = true; this._stopping = false; this._finals = []; this._began = false;
    go(this);
  };
  Recognition.prototype.stop = function () { if (!this._on) return; this._stopping = true; A.stopListening(); };
  Recognition.prototype.abort = function () {
    if (!this._on) return;
    this._on = false; if (live === this) live = null;
    A.cancelListening();
    later(() => { fire(this, "error", { error: "aborted" }); fire(this, "end"); });
  };
  const results = (r, interim) => {
    const list = r._finals.map(f => Object.assign([{ transcript: f.text, confidence: f.conf }], { isFinal: true }));
    if (interim) list.push(Object.assign([{ transcript: interim, confidence: 0 }], { isFinal: false }));
    return list;
  };
  N.sr = ev => {
    if (ev.t === "note") { try { logEvent("auto", { where: "ears", detail: ev.text }); } catch {} return; }
    const r = live; if (!r) return;
    if (ev.t === "alive") { fire(r, "audiostart"); return; }   // still listening, just nothing said
    if (ev.service && ev.service !== N.recognizer) {
      N.recognizer = ev.service;
      if (ev.t === "start") try { logEvent("auto", { where: "ears", detail: "listening with the phone's speech service: " + ev.service }); } catch {}
    }
    if (ev.t === "start") { fails = 0; if (!r._began) { r._began = true; fire(r, "start"); } fire(r, "audiostart"); }
    else if (ev.t === "speechstart") { fire(r, "soundstart"); fire(r, "speechstart"); }
    else if (ev.t === "speechend") fire(r, "speechend");
    else if (ev.t === "partial") fire(r, "result", { resultIndex: r._finals.length, results: results(r, ev.text) });
    else if (ev.t === "result") {
      if (r._finals.length >= 20) r._finals = [];           // (a long listen can run for hours)
      r._finals.push({ text: ev.text + " ", conf: ev.conf > 0 ? ev.conf : 0.9 });
      fire(r, "result", { resultIndex: r._finals.length - 1, results: results(r) });
      if (!ev.more) r._again = r.continuous && !r._stopping;   // (more: the same long listen carries on, nothing to restart)
    }
    else if (ev.t === "error") {
      // Nothing said for a few seconds is not an error when she's listening all the time: just keep listening.
      if (ev.error === "no-speech" && r.continuous && !r._stopping) { r._again = true; return; }
      r._again = false; r._failed = true;
      if (ev.error !== "no-speech") fails++;
      N.lastError = ev;
      fire(r, "error", { error: ev.error, message: (ev.service || "") + (ev.code ? " code " + ev.code : "") });
    }
    else if (ev.t === "end") {
      if (ev.aborted) return;                              // stop() or abort() already reported it
      if (r._again && r._on && live === r) { r._again = false; if (r._finals.length > 20) r._finals = []; setTimeout(() => { if (r._on && live === r) go(r); }, 120); return; }
      r._on = false; live = null;
      // a service that fails over and over is given longer and longer rests, not hammered
      setTimeout(() => fire(r, "end"), r._failed ? Math.min(6000, 250 * fails * fails) : 0);
      r._failed = false;
    }
  };
  window.SpeechRecognition = window.webkitSpeechRecognition = Recognition;

  /* ================= her own sounds ================= */
  // While she listens her app mutes the phone's sound, so the speech service's beeps aren't heard. Her voice
  // un-mutes by itself; her songs and sound effects ask for the sound back here, and keep it while they play.
  let loudAt = 0;
  N.loud = () => { if (typeof A.unmute !== "function" || Date.now() - loudAt < 800) return; loudAt = Date.now(); try { A.unmute(); } catch {} };
  const hookSounds = () => {
    const Ab = window.Abilities; if (!Ab) return setTimeout(hookSounds, 300);
    for (const name of ["play", "sfx", "morse", "ctx", "out"]) { const orig = Ab[name]; if (typeof orig === "function") Ab[name] = function (...a) { N.loud(); return orig.apply(this, a); }; }
    setInterval(() => { try { if (Ab.isPlaying()) N.loud(); } catch {} }, 900);
  };
  hookSounds();

  /* ================= permissions: Android's, not a browser's ================= */
  const stateOf = k => { try { return A.perm(k); } catch { return "prompt"; } };
  const watchers = [];
  const realQuery = navigator.permissions && navigator.permissions.query ? navigator.permissions.query.bind(navigator.permissions) : null;
  const query = d => {
    const k = d && d.name === "microphone" ? "mic" : d && d.name === "camera" ? "cam" : null;
    if (!k) return realQuery ? realQuery(d) : Promise.reject(new TypeError("unknown permission"));
    const st = { name: d.name, state: stateOf(k), onchange: null, _k: k };
    watchers.push(st); if (watchers.length > 12) watchers.shift();
    return Promise.resolve(st);
  };
  try {
    if (navigator.permissions) navigator.permissions.query = query;
    else Object.defineProperty(navigator, "permissions", { value: { query }, configurable: true });
  } catch (e) { console.error(e); }
  N.perms = () => { for (const st of watchers) { const now = stateOf(st._k); if (now !== st.state) { st.state = now; fire(st, "change"); } } };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) N.perms(); });   // back from the Settings app

  /* ================= the screen ================= */
  // Chrome's "keep the screen awake" doesn't exist here; the app holds the screen on itself.
  try {
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request: async () => {
      A.keepScreenOn(true);
      const lock = { released: false, onrelease: null, release: async () => { if (lock.released) return; lock.released = true; A.keepScreenOn(false); fire(lock, "release"); }, addEventListener() {} };
      return lock;
    } } });
  } catch {}
  N.sense = ev => { try { window.PhoneSenses?.onEvent(ev); } catch (e) { console.error(e); } };    // her app's sensors (Senses.java, senses.js)
  N.dir = ev => { try { window.PhoneSenses?.dirStatus?.(ev); window.AudioSmarts?.onNative(ev); } catch (e) { console.error(e); } };      // all of the phone's microphones (audiosmarts.js)
  N.brightness = v => { try { A.brightness(v); } catch {} };
  N.fullscreen = on => { try { A.fullscreen(!!on); } catch {} };
  // Android's Back button: close whatever is open on her page; with nothing open the app goes to the background.
  N.back = () => { try { return !!(window.onAppBack && window.onAppBack()); } catch { return false; } };
  // (app 2.1) Home pressed while she is the home screen and already up: back to her face (home.js closes her drawer),
  // and an app her drawer couldn't open.
  N.home = () => { try { window.onAppHome?.(); } catch (e) { console.error(e); } };
  N.appFailed = ev => { try { window.onAppFailed?.(ev); } catch {} };
  // (2.3) what he said to "Ask Nessari" over another app, when it was for her: answered here as if said to her.
  // false until her page is ready for it (her app tries again).
  N.say = ev => {
    const t = String(ev?.text || "").trim(); if (!t) return true;
    if (window.Core?.talk) { window.Core.talk(t); return true; }
    if (typeof window.ask === "function") { window.ask(t); return true; }
    return false;
  };
})();
