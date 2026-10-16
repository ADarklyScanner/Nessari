/* The toy car: the WL Tech FPV CAR, driven by her (her server sends the car's packets, see car.js at the top).
   Join the phone to the car's Wi-Fi (WL_FPV_CAR_...), then any of these drives it, with no internet and no brain:
     Body tab > Toy car > Open drive screen: the car's camera full screen, a hold-to-drive stick, speed 1 2 3, STOP
     A game controller: R2 forward, L2 reverse (or the right stick up and down), left stick steers, ○ stops
     Plain words: "drive the car forward for 2 seconds", "car left", "spin the car", "car faster", "stop the car",
                  "is the car connected"
   The red STOP button stops the car too. Every drive command runs out by itself in under half a second unless it's
   repeated, so a closed page or a dropped controller never leaves the car running. */
(() => {
  "use strict";
  const mtk = () => { try { return motionToken; } catch { return 0; } };   // (app.js bumps it on every STOP)
  const C = window.Car = { wifi: false, answered: false, gear: 2, trim: 0, moving: false };
  const post = (p, b) => fetch("/api/car/" + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b || {}) }).then(r => r.json()).catch(() => null);
  // what the car did goes in her log as "where":"car", so robot-doctor (and robot-send) can show it
  const note = detail => { try { logEvent("auto", { where: "car", detail }); } catch {} };
  const take = s => { if (s) {
      const was = C.answered ? "answered" : C.wifi ? "wifi" : "none", now = s.answered ? "answered" : s.wifi ? "wifi" : "none";
      if (C.checkedAt && was !== now) note(now === "answered" ? "the car answered: connected" : now === "wifi" ? "on the car's Wi-Fi, but the car isn't answering" : "the car is gone (not on its Wi-Fi)");
      C.wifi = s.wifi; C.answered = s.answered; C.video = s.video; C.gear = s.gear; C.trim = s.trim; C.checkedAt = Date.now(); paint(); } return s; };
  C.refresh = async () => take(await fetch("/api/car/status").then(r => r.json()).catch(() => null));
  C.check = async () => take(await post("check"));
  C.ready = () => C.wifi || C.answered;

  // one place that talks to the server: at most 10 times a second, and a held position is repeated every 250 ms
  let last = { t: 0, s: 0, at: 0 }, token = 0, handAt = 0;
  C.send = (t, s) => {
    t = Math.round(t * 20) / 20; s = Math.round(s * 20) / 20;
    const now = Date.now(), same = t === last.t && s === last.s;
    if (!t && !s) { if (last.t || last.s) { last = { t: 0, s: 0, at: now }; C.moving = false; post("stop"); if (handAt) { note(`driven by hand for ${((now - handAt) / 1000).toFixed(1)}s`); handAt = 0; } } return; }
    if (!handAt) handAt = now;
    if ((same && now - last.at < 250) || (!same && now - last.at < 100)) return;
    last = { t, s, at: now }; C.moving = true;
    post("drive", { t, s, ms: 400 });
  };
  // a timed move for words: drives, then stops, unless STOP (or something else) comes first
  C.move = async (t, s, seconds) => {
    const my = ++token, mt = mtk(), end = Date.now() + seconds * 1000;
    C.moving = true;
    while (Date.now() < end && my === token && mt === mtk()) { await post("drive", { t, s, ms: 400 }); await new Promise(r => setTimeout(r, 250)); }
    if (my === token) { C.moving = false; await post("stop"); }
    return my === token && mt === mtk();
  };
  C.stop = () => { C.stoppedAt = Date.now(); token++; last = { t: 0, s: 0, at: Date.now() }; C.moving = false; return post("stop"); };
  C.setGear = async g => take(await post("gear", { gear: g }));
  C.setTrim = async v => take(await post("trim", { trim: v }));

  // ---- the controller (pad.js hands each reading here); true means the sticks are the car's, not the stick figure's ----
  let padStopped = false, padMt = null;
  C.pad = g => {
    if (!C.checkedAt || Date.now() - C.checkedAt > 10000) { C.checkedAt = Date.now(); C.refresh(); }
    if (!C.ready()) return false;
    const val = i => g.buttons?.[i]?.value || 0, dz = v => Math.abs(v) < 0.12 ? 0 : v;
    let t = val(7) - val(6); if (Math.abs(t) < 0.05) t = dz(-(g.axes?.[3] || 0));
    const s = dz(g.axes?.[0] || 0);
    if (g.buttons?.[1]?.pressed) { padStopped = true; C.send(0, 0); return true; }          // ○ stops
    if (padMt !== mtk()) { padMt = mtk(); padStopped = true; }    // so does the red STOP button
    if (padStopped) { if (!t && !s) padStopped = false; else return true; }               // until the sticks are let go
    C.send(t, s);
    return true;
  };

  // ---- the screens: Body > Toy car (status, speed, trim), and the drive screen: the car's camera full screen with the
  //      stick and STOP on it ("Open drive screen", or "let me drive the car"). Her face and her own camera rest
  //      while it's open, so the phone only works on the car's picture, and that decoding is the phone's hardware. ----
  const $c = q => document.querySelector(q);
  const box = $c("#carBox"), over = $c("#carDrive");
  const state = () => C.answered ? (C.driving && cam.frames ? ["ok", "Connected, camera live"] : ["ok", "Connected"]) : C.wifi ? ["warn", "Car Wi-Fi, no answer yet"] : ["", "Not connected"];
  function paint() {
    const [cls, label] = state();
    document.querySelectorAll("[data-gear]").forEach(b => b.classList.toggle("on", +b.dataset.gear === C.gear));
    if (over) { const pill = over.querySelector("#carState"); pill.className = "cdPill " + cls; pill.querySelector("b").textContent = label; viewNote();
      const ex = over.querySelector("#carExplore"); if (ex) { ex.textContent = C.exploring ? "Stop exploring" : "Explore"; ex.classList.toggle("on", !!C.exploring); } }
    if (!box) return;
    box.querySelector("#carDot").className = "dot " + cls;
    box.querySelector("#carTitle").textContent = C.answered ? "Car connected" : C.wifi ? "On the car's Wi-Fi" : "Not connected";
    box.querySelector("#carInfo").textContent = C.answered ? "Tap Drive the car to see through its camera and drive." : C.wifi ? "The car hasn't answered yet. Turn mobile data off, then tap Check. If the phone asks whether to stay on a Wi-Fi with no internet, say yes." : "Turn the car on and join WL_FPV_CAR in the phone's Wi-Fi settings. Turn mobile data off while you drive: with it on, the phone sends my messages to the car over mobile data and the car never hears them.";
    box.querySelector("#carTrim").textContent = (C.trim > 0 ? "+" : "") + C.trim;
  }
  function stick(pad) {
    const knob = pad.querySelector("i");
    let held = null, hold = null;
    const read = e => { const r = pad.getBoundingClientRect(), rad = r.width / 2;
      let x = (e.clientX - r.left - rad) / rad, y = (e.clientY - r.top - rad) / rad; const d = Math.hypot(x, y); if (d > 1) { x /= d; y /= d; }
      knob.style.transform = `translate(${x * rad * 0.62}px,${y * rad * 0.62}px)`; held = { t: -y, s: x }; C.send(held.t, held.s); };
    pad.onpointerdown = e => { e.preventDefault(); e.stopPropagation(); pad.setPointerCapture(e.pointerId); if (C.exploring) C.stop(); read(e); clearInterval(hold); hold = setInterval(() => held && C.send(held.t, held.s), 250); };
    pad.onpointermove = e => { if (held) read(e); };
    pad.onpointerup = pad.onpointercancel = () => { held = null; clearInterval(hold); knob.style.transform = ""; C.send(0, 0); };
  }

  // the car's camera: her server joins its pieces into H.264 frames and streams them as [u32 length][1 key/0 not][frame]
  const cam = { reader: null, dec: null, frames: 0, ts: 0, behind: false, gen: 0, fails: 0, motion: 99, lastAt: 0 };
  const canDecode = () => typeof VideoDecoder === "function" && typeof EncodedVideoChunk === "function";
  function viewNote() {
    const el = over?.querySelector("#carNoView"); if (!el) return;
    el.hidden = cam.frames > 0;
    el.textContent = !canDecode() || cam.fails >= 3 ? "This phone can't show the car's camera. The controls still work."
      : C.answered ? "Waiting for the car's camera..." : C.wifi ? "On the car's Wi-Fi, waiting for the car to answer..." : "The car isn't answering. Turn it on, join WL_FPV_CAR in the phone's settings, and turn mobile data off while you drive.";
  }
  const codecOf = buf => {                               // from the picture's settings (SPS): avc1.PPCCLL
    for (let i = 0; i + 8 < buf.length; i++) if (!buf[i] && !buf[i + 1] && !buf[i + 2] && buf[i + 3] === 1 && (buf[i + 4] & 31) === 7)
      return "avc1." + [buf[i + 5], buf[i + 6], buf[i + 7]].map(x => x.toString(16).padStart(2, "0")).join("");
    return null;
  };
  function newDecoder(cv) {
    const cx = cv.getContext("2d");
    try { cam.dec?.close(); } catch {}
    cam.dec = new VideoDecoder({
      output: f => { if (cv.width !== f.displayWidth) { cv.width = f.displayWidth; cv.height = f.displayHeight; }
        cx.drawImage(f, 0, 0); if (C.exploring && cam.frames % 3 === 0) look(f); f.close(); cam.lastAt = Date.now(); if (!cam.frames++) { viewNote(); note("car camera showing"); } },
      error: () => { cam.dec = null; if (++cam.fails === 3) { viewNote(); note("car camera: this phone couldn't decode it"); } }
    });
    cam.configured = false;
  }
  async function camStart() {
    if (!over || !canDecode() || cam.reader) return viewNote();
    const my = ++cam.gen, cv = over.querySelector("#carView");
    cam.frames = 0; cam.behind = false; cam.fails = 0; viewNote();
    try {
      const r = await fetch("/api/car/video", { cache: "no-store" });
      if (my !== cam.gen || !r.body) return;
      cam.reader = r.body.getReader();
      let pend = new Uint8Array(0);
      for (;;) {
        const { value, done } = await cam.reader.read();
        if (done || my !== cam.gen) break;
        const j = new Uint8Array(pend.length + value.length); j.set(pend); j.set(value, pend.length); pend = j;
        let at = 0;
        while (pend.length - at >= 5) {
          const len = (pend[at] << 24 | pend[at + 1] << 16 | pend[at + 2] << 8 | pend[at + 3]) >>> 0, key = pend[at + 4] === 1;
          if (pend.length - at - 5 < len) break;
          const frame = pend.subarray(at + 5, at + 5 + len); at += 5 + len;
          if (!cam.dec) newDecoder(cv);
          if (!cam.configured) { if (!key) continue; const codec = codecOf(frame); if (!codec) continue;
            try { cam.dec.configure({ codec, optimizeForLatency: true }); cam.configured = true; } catch { cam.dec = null; if (++cam.fails === 3) { viewNote(); note("car camera: this phone couldn't decode it"); } continue; } }
          if (cam.fails >= 3) { camStop(); viewNote(); return; }            // (the controls still work)
          if (cam.dec.decodeQueueSize > 2) cam.behind = true;          // the phone can't keep up: skip to the next whole picture
          if (cam.behind && !key) continue;
          cam.behind = false;
          try { cam.dec.decode(new EncodedVideoChunk({ type: key ? "key" : "delta", timestamp: (cam.ts += 40000), data: frame })); } catch { cam.dec = null; }
        }
        pend = pend.slice(at);
      }
    } catch {}
    if (my === cam.gen) { cam.reader = null; if (!over.hidden) setTimeout(() => !over.hidden && my === cam.gen && camStart(), 2000); }   // the stream dropped: try again
  }
  function camStop() { cam.gen++; try { cam.reader?.cancel(); } catch {} cam.reader = null; try { cam.dec?.close(); } catch {} cam.dec = null; cam.frames = 0; }

  // ---- explore: she drives it herself by its camera. Each third picture, shrunk to 32x18 grey, is compared with the
  //      one before; while she's driving forward a picture that stops changing means the car hit something and is
  //      stuck, so she backs off, turns and goes on. (A few hundred pixels, about 8 times a second: nothing to the phone.) ----
  const tiny = { cv: null, cx: null, prev: null };
  function look(f) {
    try {
      if (!tiny.cv) { tiny.cv = document.createElement("canvas"); tiny.cv.width = 32; tiny.cv.height = 18; tiny.cx = tiny.cv.getContext("2d", { willReadFrequently: true }); }
      tiny.cx.drawImage(f, 0, 0, 32, 18);
      const d = tiny.cx.getImageData(0, 0, 32, 18).data, g = new Uint8Array(576);
      for (let i = 0; i < 576; i++) g[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
      if (tiny.prev) { let sum = 0; for (let i = 0; i < 576; i++) sum += Math.abs(g[i] - tiny.prev[i]); cam.motion = sum / 576; cam.motionAt = Date.now(); }
      tiny.prev = g;
    } catch {}
  }
  C.exploring = false;
  C.fakeSight = motion => { cam.frames++; cam.lastAt = Date.now(); cam.motion = motion; };   // (tests: a picture changing this much)
  const STILL = 2.5;                                     // average change (of 255) below which the picture counts as stopped
  C.explore = (seconds = 60) => {
    if (tricking || !over) return false;
    C.show(true); tricking = "explore"; C.exploring = true; cam.motion = 99; tiny.prev = null;
    const started = Date.now(), mt = mtk(), end = started + seconds * 1000;
    const stopped = () => C.stoppedAt >= started || mt !== mtk() || !C.driving;
    let bumps = 0, blind = false; const seen = [];
    const step = async (t, s, ms) => { const until = Date.now() + ms; while (Date.now() < until && !stopped()) { await post("drive", { t, s, ms: 400 }); await pause(250); } };
    (async () => {
      const t0 = Date.now(); while (!cam.frames && Date.now() - t0 < 5000 && !stopped()) await pause(200);
      if (!cam.frames) { blind = true; return; }
      line(pickOne(["Exploring. Tell me to stop whenever.", "Off I go. Say stop if I head for something precious."]));
      while (Date.now() < end && !stopped()) {
        if (Date.now() - (cam.lastAt || 0) > 1500) { await post("stop"); await pause(500); if (Date.now() - (cam.lastAt || 0) > 5000) { blind = true; break; } continue; }
        const s = (Math.random() - 0.5) * 0.7, legEnd = Date.now() + 1500 + Math.random() * 2500, legStart = Date.now();
        let stillSince = 0, hit = false;
        while (Date.now() < legEnd && !stopped()) {
          await post("drive", { t: 0.6, s, ms: 400 }); await pause(250);
          if (Date.now() - legStart < 700) continue;     // (it takes a moment to get going)
          seen.push(Math.round(cam.motion * 10) / 10);
          if (cam.motion < STILL) { stillSince ||= Date.now(); if (Date.now() - stillSince > 800) { hit = true; break; } } else stillSince = 0;
        }
        if (stopped()) break;
        if (hit) {
          bumps++; note(`explore: bumped into something (picture change ${cam.motion.toFixed(1)})`);
          if (bumps === 1 || Math.random() < 0.3) line(pickOne(["Oof. Wall.", "Something's there.", "Bonk. Backing up.", "Nope, not that way."]));
          const away = pickOne([-1, 1]);
          await step(-0.6, away, 800); await step(0.6, -away, 700);
        } else if (Math.random() < 0.35) await step(0.5, pickOne([-1, 1]), 500 + Math.random() * 600);   // a look around a corner
      }
    })().catch(() => {}).finally(async () => {
      tricking = null; C.exploring = false; await post("stop");
      const avg = seen.length ? (seen.reduce((a, b) => a + b, 0) / seen.length).toFixed(1) : "-";
      note(`explore: ${Math.round((Date.now() - started) / 1000)}s, ${bumps} bump${bumps === 1 ? "" : "s"}, picture change while moving ${avg} on average${blind ? ", ended: no picture" : ""}`);
      paint();
      if (blind) line("I can't see through its camera, so I won't drive blind.");
      else if (!stopped()) line(bumps ? pickOne([`Done exploring. I hit ${bumps} thing${bumps === 1 ? "" : "s"}. The furniture is winning.`, `That's the tour. ${bumps} bump${bumps === 1 ? "" : "s"}, zero regrets.`]) : "Done exploring. Not a single bump.");
    });
    paint();
    return true;
  };

  let watchStatus = null;
  C.driving = false;
  C.show = on => {
    if (!over || C.driving === !!on) return;
    C.driving = !!on; over.hidden = !on;
    document.body.classList.toggle("car-driving", !!on);
    if (on) {
      try { $c("#panel").hidden = true; document.body.classList.remove("panel-open"); } catch {}
      window.Face?.pause?.(true);                      // nobody is looking at her face; her eyes rest too (eyesTick)
      C.refresh(); camStart();
      watchStatus = setInterval(C.refresh, 3000);      // (one small request every 3 s, only while this screen is open)
    } else {
      clearInterval(watchStatus); camStop(); C.stop();
      window.Face?.pause?.(!!window.Dark?.on); window.Face?.poke?.();
    }
    note("drive screen " + (on ? "opened" : "closed"));
  };
  document.querySelectorAll(".carStick").forEach(stick);
  document.querySelectorAll("[data-gear]").forEach(b => b.onclick = () => C.setGear(+b.dataset.gear));
  if (over) {
    over.querySelector("#carStop").onclick = () => C.stop(); over.querySelector("#carHide").onclick = () => C.show(false);
    over.querySelector("#carExplore").onclick = () => { if (C.exploring) C.stop(); else if (!C.explore()) line("The car's busy. Stop it first."); };
    document.addEventListener("visibilitychange", () => { if (!C.driving) return; if (document.hidden) { camStop(); C.stop(); } else camStart(); });   // (no picture for a screen that's off)
    paint();
  }
  if (box) {
    box.querySelector("#carCheck").onclick = () => C.check();
    box.querySelector("#carShow").onclick = () => C.show(true);
    box.querySelector("#carTrimL").onclick = () => C.setTrim(C.trim - 2);
    box.querySelector("#carTrimR").onclick = () => C.setTrim(C.trim + 2);
    // look when the Body tab is opened (nothing is polled otherwise)
    new MutationObserver(() => { if (!$c("#tab-body").hidden) C.refresh(); }).observe($c("#tab-body"), { attributes: true, attributeFilter: ["hidden"] });
    paint();
  }

  // ---- tricks: her own reasons to drive it ----
  const pause = ms => new Promise(r => setTimeout(r, ms));
  const pickOne = a => a[Math.floor(Math.random() * a.length)];
  // each step: [throttle, steer, seconds]; [0, 0, s] is a pause
  const TRICKS = {
    dance: { steps: [[0.7, -1, 0.4], [-0.7, 1, 0.4], [0.7, 1, 0.4], [-0.7, -1, 0.4], [0.6, -1, 0.3], [0.6, 1, 0.3], [0, 0, 0.3], [0.9, 1, 1.2]],
      start: "Watch this.", done: ["Ta-da. It has rhythm. I taught it.", "That's the car dance. Applause is allowed."] },
    eight: { steps: [[0.7, 1, 2.6], [0.7, -1, 2.6]], start: "One figure eight, coming up.", done: ["A figure eight. Roughly. It's a tiny car.", "Eight. Or a very confident snowman."] },
    lap: { steps: [[0.9, 1, 2.5], [0, 0, 0.2], [-0.6, 0, 0.4], [0.6, -1, 0.5]], start: "Victory lap!", done: ["That one's for you.", "And the crowd goes wild."] },
    pick: { start: "Spinning. Wherever it points is the answer.", done: ["The car has spoken.", "That's the one. Don't argue with the car."] },
    tag: { start: "Catch it! Say got it when you have it.", done: ["Time! The car wins.", "Thirty seconds and you never caught it."], caught: ["Fine, you got it.", "Caught. This time."] }
  };
  const TRICK_WORDS = [
    [/^(?:make )?(?:the |your )?car (?:dance|do a dance)$|^(?:do )?(?:a |the )?car dance$|^dance with (?:the |your )?car$/, "dance"],
    [/^(?:do |drive )?(?:a )?figure (?:8|eight)(?: with the car)?$|^car,? figure (?:8|eight)$/, "eight"],
    [/^(?:do |take )?(?:a )?victory lap(?: with the car)?$|^car,? victory lap$/, "lap"],
    [/^(?:spin the car to (?:pick|choose|decide)|pick (?:one )?with the car|let the car (?:pick|choose|decide)|car roulette)$/, "pick"],
    [/^(?:play )?(?:tag|chase|catch) (?:with )?(?:the |your )?car$|^car (?:tag|chase)$|^chase the car$/, "tag"]
  ];
  let tricking = null;                      // the trick running now, by name
  const line = t => { if (!t) return; try { transcriptLine("bot", t); speak(t).catch(() => {}); } catch {} };
  // runs in the background, so she stays free to hear "stop"; says how it went when it's over
  C.trick = name => {
    if (tricking) return false;
    tricking = name; const t = TRICKS[name], started = Date.now(), mt = mtk();
    const stopped = () => C.stoppedAt >= started || mt !== mtk();
    (async () => {
      if (name === "pick") await C.move(0.9, pickOne([-1, 1]), 1.5 + Math.random() * 2.5);
      else if (name === "tag") {
        const end = started + 30000;
        while (Date.now() < end && !stopped()) {
          await C.move(pickOne([0.8, 0.8, -0.6]), pickOne([-1, -0.5, 0, 0.5, 1]), 0.6 + Math.random() * 0.9);
          if (!stopped()) await pause(300 + Math.random() * 900);
        }
      } else for (const [th, st, sec] of t.steps) { if (stopped()) break; if (!th && !st) await pause(sec * 1000); else await C.move(th, st, sec); }
    })().catch(() => {}).finally(() => {
      tricking = null;
      if (name === "tag" && C.stoppedAt >= started) line(pickOne(t.caught));
      else if (!stopped()) line(pickOne(t.done));
    });
    return true;
  };

  // ---- plain words ----
  const NUM = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, "half a": 0.5 };
  const secs = w => { const n = w == null ? 1 : NUM[w] ?? parseFloat(w); return Math.max(0.3, Math.min(5, n || 1)); };
  const WAY = { forward: [1, 0], forwards: [1, 0], ahead: [1, 0], straight: [1, 0], back: [-1, 0], backward: [-1, 0], backwards: [-1, 0], reverse: [-1, 0], left: [0.7, -1], right: [0.7, 1] };
  const NO_CAR = "I can't reach the car. Turn it on, join its Wi-Fi, WL_FPV_CAR, and turn mobile data off while we drive.";
  const needCar = async () => { await C.refresh(); return C.ready() ? null : NO_CAR; };
  const STOP_WORDS = /^(?:stop|halt|freeze|stop it|whoa|got it|caught it|i got it|gotcha)$/;
  const tidy = low => String(low).toLowerCase().replace(/[.!?,]+$/g, "").replace(/^(?:(?:please|ok(?:ay)?|hey|nessari|can you|could you|will you|would you|now)[, ]+)+/, "").trim();
  if (window.Quick) Quick.expecting.push(raw => (C.moving || !!tricking) && STOP_WORDS.test(tidy(raw)));   // ("stop" is the car's while it's going, not "be quiet")
  if (window.Quick) Quick.before.push(async (text, low) => {
    const s = tidy(low);
    let m;
    if (STOP_WORDS.test(s) && (C.moving || tricking)) { const was = tricking; await C.stop(); return was === "tag" ? pickOne(TRICKS.tag.caught) : "Stopped."; }
    if (/^(?:(?:go |let'?s )?explore(?: (?:with )?the car| the (?:room|house|place|floor))?|drive (?:the car )?around(?: on your own| by yourself)?|car,? explore|go find the (?:door|exit|kitchen|couch|bed)|explore mode)$/.test(s)) {
      const no = await needCar(); if (no) return no;
      note("explore when asked");
      return C.explore() ? (/find/.test(s) ? "I'll go looking. I can't tell a door from a wall yet, but I'll know when I hit one." : "Opening its camera.") : "The car's already busy.";
    }
    if (!/\bcar\b|figure (?:8|eight)|victory lap/.test(s)) return null;
    if (/^(?:show |open )?(?:the )?car (?:controls|controller|remote)$|^(?:let me|i want to|can i|i'?ll) drive(?: the car)?$/.test(s)) { C.show(true); await C.refresh(); return C.ready() ? "It's yours. Stick on the left, and that's its camera." : "Here's the drive screen. " + NO_CAR; }
    if (/^(?:look|see|watch) (?:through|with|from) (?:the |your )?car|car(?:'s)? camera|what (?:does|can) (?:the|your) car see/.test(s))
      { C.show(true); return "I can't see through the car's camera myself, but you can. There it is."; }
    if (/^(?:drive|take|play with) (?:the |your )?car(?: around| for a (?:spin|bit)| for me)?$|^(?:go )?(?:for a |take a )?(?:spin|ride) (?:in|with) the car$/.test(s)) {
      const no = await needCar(); if (no) return no;
      note("drove it when asked: lap");
      return C.trick(pickOne(["lap", "eight", "dance"])) ? "On it. Watch." : "The car's already busy.";
    }
    if (/^(?:hide|close) (?:the )?car (?:controls|controller|remote)$/.test(s)) { C.show(false); return "Okay."; }
    if (/^(?:stop|halt|park) (?:the |your |my )?car$|^car,? stop$/.test(s)) { await C.stop(); return "Car stopped."; }
    if (/^(?:is (?:the |my |your )?car (?:connected|there|on|ready)|car status|can you (?:see|reach) the car|are you connected to the car)$/.test(s)) {
      await C.check();
      return C.answered ? `The car is connected. Speed ${C.gear} of 3.` : C.wifi ? "I'm on the car's Wi-Fi, but it isn't answering. Is it switched on? If mobile data is on, turn it off." : "No. Join the phone to the car's Wi-Fi, WL_FPV_CAR, and turn mobile data off.";
    }
    if (/^(?:what can (?:the|your) car do|car (?:help|commands|tricks)|how do i (?:drive|use) the car)$/.test(s))
      return "Say: drive the car forward for two seconds, car back, car left, car right, spin the car, car faster or slower, stop the car. Tricks: car dance, figure eight, victory lap, let the car pick, and car tag. Say explore and I drive it around by its camera. Or hold the stick in Body, or use a controller: R2 forward, L2 back, left stick steers.";
    if ((m = s.match(/^(?:car )?(faster|slower|speed up|slow down)(?: (?:the )?car)?$/)) || (m = s.match(/^(?:set )?(?:the )?car(?:'s)? (?:to )?speed (?:to )?(1|2|3|one|two|three)$/))) {
      const g = NUM[m[1]] || parseInt(m[1]) || (/faster|up/.test(m[1]) ? C.gear + 1 : C.gear - 1);
      await C.setGear(g);
      return `Car speed ${C.gear} of 3.`;
    }
    for (const [re, name] of TRICK_WORDS) if (re.test(s)) {
      const no = await needCar(); if (no) return no;
      if (!C.trick(name)) return "The car's already busy.";
      note("trick when asked: " + name); return TRICKS[name].start;
    }
    if ((m = s.match(/^(?:spin|circle|turn) (?:the |your )?car(?: around| in a circle)?(?: to the)?(?: (left|right))?$/)) || (m = s.match(/^(?:do a )?(?:donut|circle) with the car(?: (left|right))?$/))) {
      const no = await needCar(); if (no) return no;
      C.move(0.8, m[1] === "left" ? -1 : 1, 3); note("spun when asked");
      return "Spinning.";
    }
    if ((m = s.match(/^(?:drive|move|go|take|send|roll) (?:the |your |my )?car (forwards?|ahead|straight|back(?:wards?)?|reverse|left|right)(?: for (a|one|two|three|four|five|half a|[\d.]+) seconds?)?$/))
     || (m = s.match(/^car,? (?:go )?(forwards?|ahead|straight|back(?:wards?)?|reverse|left|right)(?: for (a|one|two|three|four|five|half a|[\d.]+) seconds?)?$/))) {
      const no = await needCar(); if (no) return no;
      const [t, st] = WAY[m[1]], n = secs(m[2]);
      C.move(t, st, n); note(`drove ${m[1]} ${n}s when asked`);
      return `Going ${m[1]}.`;
    }
    return null;
  });

  // ---- on her own, only with "Let her play with the car on her own" on (Body > Safety), and only when the car is
  //      there: a trick now and then when she's bored, a victory lap for his good news, and the car runs off when a
  //      timer rings. She asks her manners first, like anything else she'd do unasked, and it costs no brain. ----
  function showOff(name, kind) {
    if (!settings.carPlay || !C.ready() || tricking || C.moving || window.Watch?.on) return;
    if (!window.Manners?.ok(kind) || !canSpeakUp()) return;
    Manners.note(); note("played on her own: " + name);
    if (C.trick(name)) line(kind === "idle" ? pickOne(["I'm bored. Watch this.", "Hold on, the car needs exercise.", "Nobody's driving it, so I am."]) : TRICKS[name].start);
  }
  let wasRinging = false, ticks = 0;
  setInterval(() => {                         // (a few property reads every 3 s, and only with the switch on)
    if (!settings.carPlay) return;
    const ringing = !!window.Quick?.ringing;
    if (ringing && !wasRinging && C.ready() && !tricking) { note("timer rang: the car ran off"); C.move(0.8, pickOne([-0.6, 0.6]), 1.5); }
    wasRinging = ringing;
    if (++ticks % 40 === 0) C.refresh().then(() => { if (Math.random() < 0.3) showOff(pickOne(["dance", "eight", "lap"]), "idle"); });   // every two minutes or so
  }, 3000);
  if (window.Quick) Quick.before.push(async (text, low) => {
    if (settings.carPlay && /^(?:i (?:did it|fixed (?:it|the \w+)|got (?:the job|it working)|passed|won|finished)|good news|we won|nailed it)\b/.test(low))
      setTimeout(() => showOff("lap", "react"), 2500);
    return null;                              // (never takes the words: her answer comes as usual)
  });
})();
