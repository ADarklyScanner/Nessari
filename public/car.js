/* The toy car: the WL Tech FPV CAR, driven by her (her server sends the car's packets, see car.js at the top).
   Join the phone to the car's Wi-Fi (WL_FPV_CAR_...), then any of these drives it, with no internet and no brain:
     Body tab > Toy car > Open drive screen: the car's camera full screen, a hold-to-drive stick, speed 1 2 3, STOP
     A game controller: R2 forward, L2 reverse (or the right stick up and down), left stick steers, ○ stops; with the
                  drive screen open every button is the car's (the same as Darkly's controller, see C.pad)
     The drive screen also has speed 1 2 3 and MAX (behind "Unlock full speed", off again each time it opens), turn 1 2 3,
     circle left and right, a photo button, a connected timer (gold at 4:00, about when the battery runs low), a notice
     when the car drops out, and a settings sheet (picture fit, zoom, brightness, flip; circle speed, less steering at
     speed, extra lock at full turn, steering trim), remembered on this phone.
     Plain words: "drive the car forward for 2 seconds", "car left", "spin the car", "car faster", "stop the car",
                  "is the car connected"
   The red STOP button stops the car too. Every drive command runs out by itself in under half a second unless it's
   repeated, so a closed page or a dropped controller never leaves the car running. */
(() => {
  "use strict";
  const mtk = () => { try { return motionToken; } catch { return 0; } };   // (app.js bumps it on every STOP)
  const C = window.Car = { wifi: false, answered: false, gear: 2, trim: 0, moving: false };
  // (until when the wheels may still be turning: a drive lasts its ms, then it coasts a moment. The room compass only
  //  carries a turn on through looks it can't read while they are)
  let wheelsUntil = 0;
  // kick start (Darkly, Oct 22: "that's how fans work"): a motor needs more push to start turning than to keep going,
  // so a slow throttle from a stop (30% at speed 2 just sat there) gets a moment at full first, then drops to what was
  // asked. Also when it changes between forward and back. Full throttle (and anything from 70%) needs none.
  const KICK = 120; let rollDir = 0, rollUntil = 0;
  C.needsKick = (t, now = Date.now()) => !!t && Math.abs(t) < 0.7 && (now > rollUntil || Math.sign(t) !== rollDir);
  const post = (p, b) => { const now = Date.now();
    if (p === "drive" && b?.t) { wheelsUntil = now + (b.ms || 300) + 250;
      const kick = cfg.kick && C.needsKick(b.t, now); rollDir = Math.sign(b.t); rollUntil = now + (b.ms || 300) + 100;
      if (kick) return send("drive", { ...b, t: Math.sign(b.t), ms: KICK }).then(() => pause(KICK)).then(() => send(p, b)); }
    else if (p === "stop") { wheelsUntil = Math.min(wheelsUntil, now + 250); rollUntil = Math.min(rollUntil, now + 150); }
    else if (p === "drive") rollUntil = Math.min(rollUntil, now + 150);
    return send(p, b); };
  const send = (p, b) => fetch("/api/car/" + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b || {}) }).then(r => r.json()).catch(() => null);
  // what the car did goes in her log as "where":"car", so robot-doctor (and robot-send) can show it
  const note = detail => { try { logEvent("auto", { where: "car", detail }); } catch {} };
  const take = s => { if (s) {
      const was = C.answered ? "answered" : C.wifi ? "wifi" : "none", now = s.answered ? "answered" : s.wifi ? "wifi" : "none";
      if (C.checkedAt && was !== now) note(now === "answered" ? "the car answered: connected" : now === "wifi" ? "on the car's Wi-Fi, but the car isn't answering" : "the car is gone (not on its Wi-Fi)");
      C.wifi = s.wifi; C.answered = s.answered; C.video = s.video; C.gear = s.gear; C.trim = s.trim; C.checkedAt = Date.now(); paint(); } return s; };
  C.refresh = async () => take(await fetch("/api/car/status").then(r => r.json()).catch(() => null));
  C.check = async () => take(await post("check"));
  C.ready = () => C.wifi || C.answered;

  // ---- the drive screen's settings, remembered on this phone ----
  const GEARS = [0, 25, 51, 76];                         // (as car.js: speed 1-3 of 127; MAX is all 127)
  const DEF = { tg: 3, ssr: 0.4, boost: 32, orbit: 0.35, trim: 0, fit: "contain", zoom: 1, bright: 1, flip: 0, ruler: 1, bubble: 1, kick: 1, stuck: 1, corner: 0, nudge: 0, hold: 0, reverse: 0, autotrim: 1, v: 2 };
  const cfg = C.cfg = { ...DEF };
  // (v 2, Oct 22: "turn it all down until the car isn't a cheap one": corner limit, side nudge, straight hold and the
  //  reverse limit start off, once, on a phone that remembered them on; each can still be switched back on)
  try { const was = JSON.parse(localStorage.getItem("nessariCarDrive") || "{}"); if (was.v !== 2) for (const k of ["corner", "nudge", "hold", "reverse", "v"]) delete was[k]; Object.assign(cfg, was); } catch {}
  const saveCfg = () => { try { localStorage.setItem("nessariCarDrive", JSON.stringify(cfg)); } catch {} };
  C.max = false; C.unlocked = false;                     // MAX speed, and the switch that allows it (never remembered)
  // a stick or controller position, as the drive screen's settings shape it: the turn gear scales the steering, and
  // the faster it goes the less it steers. MAX is sent as oc (the full range, for that command only).
  const shape = (t, s) => {
    s *= cfg.tg / 3;
    if (t) s *= 1 - cfg.ssr * Math.abs(t) * (C.max ? 1 : GEARS[C.gear] / 127);
    const b = { t, s: Math.round(s * 100) / 100, ms: HOLD };
    if (C.max) b.oc = true;
    return b;
  };

  // one place that hand driving talks to the server through: a change goes at once (at most every 60 ms), a held position every 120 ms
  let last = { t: 0, s: 0, at: 0 }, token = 0, handAt = 0, want = null, pump = null, inflight = 0, sends = 0, slowest = 0, stopSent = false;
  const HOLD = 700;                               // how long one drive command keeps the car going (ms)
  C.send = (t, s, raw) => {                       // (raw: as given, without the turn gear or MAX)
    t = Math.round(t * 20) / 20; s = Math.round(s * 20) / 20;
    const now = Date.now();
    // while she's exploring, his stick or controller takes the car for as long as he drives it; a moment after he
    // lets go she takes it back (explore waits on C.handUntil)
    if (C.exploring) C.handUntil = now + (t || s ? 1500 : 1000);
    if (tricking === "goto" && (t || s)) C.stoppedAt = now;    // (the stick takes over from tap to go or going to a spot)
    if (!t && !s) {
      clearInterval(pump); pump = null; want = null; C.assistReset();
      if (last.t || last.s) { last = { t: 0, s: 0, at: now }; C.moving = false; post("stop");
        if (handAt) { const n = ast.n, b = (bub.slowed + bub.braked + bub.panics + bub.held ? `; speed bubble: slowed ${bub.slowed}, braked ${bub.braked}, panic stops ${bub.panics}, held back ${bub.held}` : "") +
            (n.stuck + n.corner + n.nudge + n.hold + n.reverse ? `; helpers: stuck stops ${n.stuck}, corner eased ${n.corner}, nudged ${n.nudge}, held straight ${n.hold}, reverse capped ${n.reverse}` : "");
          note(`driven by hand for ${((now - handAt) / 1000).toFixed(1)}s (${sends} sends, slowest answer ${slowest} ms${b})`); handAt = 0; } }
      return;
    }
    if (!handAt) { handAt = now; sends = 0; slowest = 0; bub.slowed = bub.braked = bub.panics = bub.held = 0; for (const k in ast.n) ast.n[k] = 0; }
    want = raw ? { t, s, ms: HOLD } : { ...shape(t, s), ms: HOLD };
    C.moving = true;
    if ((t !== last.t || s !== last.s) && now - last.at >= 60) { last = { t, s, at: now }; push(); }
    if (!pump) pump = setInterval(push, 120);       // a held stick is sent again every 120 ms, changed or not
  };
  // Hand driving: the car is told the latest position on a steady beat, and each command keeps it going for HOLD ms,
  // so a slow answer from her server (or a timer firing a little late) never lets it run out between sends. Before,
  // a held stick was re-sent every 250 ms but each command lasted only 400 ms, and a late timer skipped a send, so
  // the car cut out for a moment every half second.
  function push() {
    if (!want || inflight >= 2) return;            // (never pile requests up behind a busy server)
    let body = want;
    if (body.t) { body = assist(body); if (body.stop) { if (stopSent) return; stopSent = true; inflight++; post("stop").finally(() => inflight--); return; } }
    if (cfg.bubble && body.t > 0) { body = bubbleBody(body); if (!body) return; if (body.stop) { if (stopSent) return; stopSent = true; inflight++; post("stop").finally(() => inflight--); return; } }
    else if (body.t <= 0) bub.v = 0;
    stopSent = false; inflight++; sends++; const t0 = Date.now();
    post("drive", body).finally(() => { inflight--; slowest = Math.max(slowest, Date.now() - t0); });
  }
  // a timed move for words: drives, then stops, unless STOP (or something else) comes first
  C.move = async (t, s, seconds) => {
    const my = ++token, mt = mtk(), end = Date.now() + seconds * 1000;
    C.moving = true;
    while (Date.now() < end && my === token && mt === mtk()) { await post("drive", { t, s, ms: HOLD }); await new Promise(r => setTimeout(r, 200)); }
    if (my === token) { C.moving = false; await post("stop"); }
    return my === token && mt === mtk();
  };
  C.stop = () => { circleOff(); clearInterval(pump); pump = null; want = null; C.stoppedAt = Date.now(); token++; last = { t: 0, s: 0, at: Date.now() }; C.moving = false; return post("stop"); };
  C.setGear = async g => take(await post("gear", { gear: g }));
  C.setTrim = async v => { cfg.trim = Math.max(-60, Math.min(60, Math.round(Number(v) || 0))); saveCfg(); return take(await post("trim", { trim: cfg.trim })); };
  let trimSoon = null;
  const sendTrim = () => { clearTimeout(trimSoon); trimSoon = setTimeout(() => post("trim", { trim: cfg.trim, boost: cfg.boost }).then(take), 150); };
  // speed: 1 2 3, then MAX when it's unlocked
  const setMax = on => { C.max = !!on && C.unlocked; if (C.max && C.gear !== 3) C.setGear(3); paint(); };
  C.gearStep = d => {
    if (d > 0) { if (C.gear >= 3) return C.unlocked && !C.max && setMax(true); C.setGear(C.gear + 1); }
    else { if (C.max) return setMax(false); C.setGear(C.gear - 1); }
  };
  const setTurn = g => { cfg.tg = Math.max(1, Math.min(3, g)); saveCfg(); paint(); };

  // ---- circle left / right: round and round at the circle speed, full lock; the sticks, STOP or ○ end it ----
  let orbit = 0, orbitTimer = null, orbitMt = null;
  function circleOff() { if (!orbit) return; orbit = 0; clearInterval(orbitTimer); orbitTimer = null; last = { t: 0, s: 0, at: Date.now() }; C.moving = false; post("stop"); paint(); }
  C.circle = d => {
    if (!d || orbit === d) return circleOff();
    if (C.exploring || tricking) C.stop();
    orbit = d; orbitMt = mtk(); clearInterval(orbitTimer);
    const go = () => { if (mtk() !== orbitMt || !C.driving) return circleOff(); C.send(Math.min(1, cfg.orbit * 76 / GEARS[C.gear]), orbit, true); };
    go(); orbitTimer = setInterval(go, 130);
    note("circling " + (d < 0 ? "left" : "right")); paint();
  };

  // ---- the controller (pad.js hands each reading here); true means the sticks are the car's, not the stick figure's ----
  let padStopped = false, padMt = null, padWas = [], padIndex = null;
  const ZOOMS = [1, 1.5, 2, 3];
  C.pad = g => {
    if (!C.checkedAt || Date.now() - C.checkedAt > 10000) { C.checkedAt = Date.now(); C.refresh(); }
    padIndex = g.index;
    const pr = i => !!g.buttons?.[i]?.pressed, owns = C.driving;
    const before = padWas; padWas = (g.buttons || []).map(b => !!b?.pressed);
    if (!owns && !C.ready()) return false;
    if (owns) {                                  // the drive screen: every button is the car's (pad.js leaves them alone)
      const e = i => pr(i) && !before[i];
      if (e(12)) C.gearStep(1); if (e(13)) C.gearStep(-1);
      if (e(15)) setTurn(cfg.tg + 1); if (e(14)) setTurn(cfg.tg - 1);
      if (e(2)) C.photo(); if (e(4)) C.circle(-1); if (e(5)) C.circle(1);
      if (e(10)) { setOpt("fit", cfg.fit === "fill" ? "contain" : "fill"); toast(cfg.fit === "fill" ? "Fill screen" : "Whole picture"); }
      if (e(11)) { setOpt("zoom", ZOOMS[(ZOOMS.findIndex(z => z >= cfg.zoom - 0.01) + 1) % ZOOMS.length] || 1); toast("Zoom " + cfg.zoom + "×"); }
    }
    const val = i => g.buttons?.[i]?.value || 0;          // (pad.js has taken out drift and applied the dead zones)
    let t = val(7) - val(6); if (!t) t = -(g.axes?.[3] || 0);
    const s = g.axes?.[0] || 0;
    if (pr(1)) { if (!before[1]) C.stop(); padStopped = true; return true; }                 // ○ stops
    if (owns && pr(0)) { circleOff(); C.send(0, 0); return true; }                            // hold ✕: brake
    if (padMt !== mtk()) { padMt = mtk(); padStopped = true; }    // so does the red STOP button
    if (padStopped) { if (!t && !s) padStopped = false; else return true; }               // until the sticks are let go
    if (orbit) { if (!t && !s) return true; circleOff(); }                                // any stick ends circling
    C.send(t, s);
    return true;
  };
  // a buzz in his hands (at 4:00, and when the car drops out)
  const buzz = (ms, strong) => { try {
    const g = padIndex == null ? null : navigator.getGamepads?.()?.[padIndex];
    g?.vibrationActuator?.playEffect?.("dual-rumble", { duration: ms, strongMagnitude: strong, weakMagnitude: strong * 0.6 })?.catch?.(() => {});
  } catch {} };

  // ---- the screens: Body > Toy car (status, speed, trim), and the drive screen: the car's camera full screen with the
  //      stick and STOP on it ("Open drive screen", or "let me drive the car"). Her face and her own camera rest
  //      while it's open, so the phone only works on the car's picture, and that decoding is the phone's hardware. ----
  const $c = q => document.querySelector(q);
  const box = $c("#carBox"), over = $c("#carDrive");
  const state = () => C.answered ? (C.driving && cam.frames ? ["ok", "Connected, camera live"] : ["ok", "Connected"]) : C.wifi ? ["warn", "Car Wi-Fi, no answer yet"] : ["", "Not connected"];
  function paint() {
    const [cls, label] = state();
    document.querySelectorAll("[data-gear]").forEach(b => b.classList.toggle("on", +b.dataset.gear === C.gear && !C.max));
    if (over) {
      const mx = over.querySelector("#carMax"); mx.hidden = !C.unlocked; mx.classList.toggle("on", C.max);
      over.querySelectorAll("[data-turn]").forEach(b => b.classList.toggle("on", +b.dataset.turn === cfg.tg));
      over.querySelector("#carOrbL").classList.toggle("on", orbit === -1); over.querySelector("#carOrbR").classList.toggle("on", orbit === 1);
      over.querySelector("#carPhoto").disabled = !cam.frames;
    }
    if (over) { const pill = over.querySelector("#carState"); pill.className = "cdPill " + cls; pill.querySelector("b").textContent = label; viewNote();
      const ex = over.querySelector("#carExplore"); if (ex) { ex.textContent = C.exploring ? "Stop exploring" : "Explore"; ex.classList.toggle("on", !!C.exploring); } }
    if (!box) return;
    box.querySelector("#carDot").className = "dot " + cls;
    box.querySelector("#carTitle").textContent = C.answered ? "Car connected" : C.wifi ? "On the car's Wi-Fi" : "Not connected";
    box.querySelector("#carInfo").textContent = C.answered ? "Tap Drive the car to see through its camera and drive." : C.wifi ? "The car hasn't answered yet. Turn mobile data off, then tap Check. If the phone asks whether to stay on a Wi-Fi with no internet, say yes." : "Turn the car on and join WL_FPV_CAR in the phone's Wi-Fi settings. Turn mobile data off while you drive: with it on, the phone sends my messages to the car over mobile data and the car never hears them.";
    box.querySelector("#carTrim").textContent = (C.trim > 0 ? "+" : "") + C.trim;
  }
  // The stick's direction picks the steering, by angle: within 20° of straight up (or down) it goes straight; past
  // that it turns gently at first, more and more, to a full turn when the stick points straight sideways (90°).
  // How far it's pushed is the speed, full in the straight window and easing off toward sideways.
  const STRAIGHT = 20, TURN_CURVE = 1.8;
  C.stickToDrive = (x, y) => {
    const r = Math.min(1, Math.hypot(x, y)); if (r < 0.05) return { t: 0, s: 0 };
    const ang = Math.atan2(Math.abs(x), Math.abs(y)) * 180 / Math.PI;            // 0 straight up or down, 90 sideways
    const u = Math.max(0, Math.min(1, (ang - STRAIGHT) / (90 - STRAIGHT)));
    const s = Math.sign(x) * Math.pow(u, TURN_CURVE);
    const t = (y <= 0 ? 1 : -1) * r * Math.min(1, Math.cos(ang * Math.PI / 180) / Math.cos(STRAIGHT * Math.PI / 180));
    return { t: Math.round(t * 100) / 100 || 0, s: Math.round(s * 100) / 100 || 0 };
  };
  function stick(pad) {
    const knob = pad.querySelector("i");
    let held = null, hold = null;
    const read = e => { const r = pad.getBoundingClientRect(), rad = r.width / 2;
      let x = (e.clientX - r.left - rad) / rad, y = (e.clientY - r.top - rad) / rad; const d = Math.hypot(x, y); if (d > 1) { x /= d; y /= d; }
      knob.style.transform = `translate(${x * rad * 0.62}px,${y * rad * 0.62}px)`; held = C.stickToDrive(x, y); C.send(held.t, held.s); };
    pad.onpointerdown = e => { e.preventDefault(); e.stopPropagation(); pad.setPointerCapture(e.pointerId); circleOff(); read(e); clearInterval(hold); hold = setInterval(() => held && C.send(held.t, held.s), 250); };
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
      : C.video === "busy" ? "Another controller has the car's picture (the FPV Car app or the Termux controller page). Close it and the picture comes here by itself."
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
      output: f => { if (cv.width !== f.displayWidth) { cv.width = f.displayWidth; cv.height = f.displayHeight; drawRuler(); }
        cx.drawImage(f, 0, 0); if (cam.frames % (C.exploring || tricking ? 3 : C.bubbleLooking() ? 4 : 6) === 0) look(f); if (yaw.on) try { yawFrame(f); } catch {} if ((seek.on || race.on) && cam.frames % 3 === 0) C.seekFrame(f); f.close(); cam.lastAt = Date.now(); if (!cam.frames++) { viewNote(); paint(); drawRuler(); note("car camera showing"); }
        if (!live.since) { live.since = cam.lastAt; live.late = false; }
        live.ever = true; if (live.down) { live.down = false; over.classList.remove("down"); over.querySelector("#carLost").hidden = true; note("the car is back"); } },
      error: () => { cam.dec = null; if (++cam.fails === 3) { viewNote(); note("car camera: this phone couldn't decode it"); } }
    });
    cam.configured = false;
  }
  async function camStart() {
    if (!over || !canDecode() || cam.reader) return viewNote();
    const my = ++cam.gen, cv = over.querySelector("#carView");
    cam.frames = 0; cam.behind = false; cam.fails = 0; cam.lastAt = Date.now(); viewNote();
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

  // ---- connected timer (m:ss since the picture came up; gold at 4:00, about when the battery runs low) and the
  //      "Car disconnected" notice when the picture stops for 2 s after it was live: the car is stopped then.
  //      One check a second, only while the drive screen is open. ----
  const live = { since: 0, ever: false, down: false, late: false };
  let secTimer = null;
  function second() {
    const now = Date.now(), el = over.querySelector("#carTime");
    if (live.ever && !live.down && !document.hidden && now - cam.lastAt > 2000) {
      live.down = true; live.since = 0; C.stop(); buzz(900, 1);
      over.classList.add("down"); over.querySelector("#carLost").hidden = false;
      note("the car dropped out (no picture for 2 s): stopped it");
    }
    el.hidden = !live.since;
    if (!live.since) return el.classList.remove("late");
    const sec = Math.floor((now - live.since) / 1000);
    el.textContent = Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0"); el.classList.toggle("late", sec >= 240);
    if (sec >= 240 && !live.late) { live.late = true; buzz(600, 1); note("4:00 on the car"); }
  }
  const liveReset = () => { Object.assign(live, { since: 0, ever: false, down: false, late: false }); if (over) { over.classList.remove("down"); over.querySelector("#carLost").hidden = true; } };

  let toastT = null;
  function toast(msg) { const el = over?.querySelector("#carToast"); if (!el) return; el.textContent = msg; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 2500); }

  // ---- photo: the picture as it is on the screen (upside down if flipped), saved to Pictures/Nessari by her server ----
  C.photo = () => {
    const cv = over?.querySelector("#carView");
    if (!cv || !cam.frames) return toast("No picture yet");
    let src = cv;
    if (cfg.flip) { src = document.createElement("canvas"); src.width = cv.width; src.height = cv.height;
      const x = src.getContext("2d"); x.translate(cv.width, cv.height); x.rotate(Math.PI); x.drawImage(cv, 0, 0); }
    src.toBlob(async b => {
      if (!b) return toast("Photo failed");
      const r = await fetch("/api/media?kind=photo&label=car", { method: "PUT", body: b }).then(r => r.json()).catch(() => null);
      if (!r?.ok) return toast("Photo failed");
      toast("Saved to " + String(r.shown || r.file).replace(/\/[^/]*$/, "")); note("car photo saved: " + r.file);
    }, "image/jpeg", 0.9);
  };

  // ---- car eyes: the car's picture handed to her brain to look at (the online brains can see; offline she can only
  //      read words in it, and says so). One picture per question: nothing runs while it just drives. ----
  const flat = () => { const cv = over?.querySelector("#carView"); if (!cv || !cam.frames) return null;
    const w = Math.min(640, cv.width), h = Math.round(cv.height * w / cv.width), c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d"); if (cfg.flip) { x.translate(w, h); x.rotate(Math.PI); } x.drawImage(cv, 0, 0, w, h); return c; };
  C.frame = () => { try { return flat()?.toDataURL("image/jpeg", 0.8).split(",")[1] || null; } catch { return null; } };
  const camReady = async () => { C.show(true); const t0 = Date.now(); while (!cam.frames && Date.now() - t0 < 5000) await pause(200); await pause(300); return cam.frames > 0; };
  const lookWith = (image, what) => { let b = false; try { b = busy; } catch {} if (b) return line("I'm still thinking about something else. Ask me again in a moment.");
    window.ask?.(`(system: this is a picture from the toy car's camera, not your own. ${what} Say what you see in one to three short sentences.)`, { image, quiet: true }); };
  C.see = async question => {
    if (!(await camReady())) return line("I can't get the car's picture right now.");
    const image = C.frame(); if (!image) return line("I can't get the car's picture right now.");
    note("car eyes: looked when asked"); lookWith(image, `He asked: "${question}".`);
  };
  // four looks as the car turns, put side by side in one picture
  C.lookAround = async () => {
    if (tricking || !(await camReady())) return line("I can't get the car's picture right now.");
    tricking = "look"; const shots = [];
    try {
      for (let i = 0; i < 4; i++) {
        if (i) { if (!(await C.move(0.6, 1, 0.7))) break; await pause(700); }
        const c = flat(); if (c) shots.push(c);
      }
    } finally { tricking = null; }
    if (!shots.length) return line("I couldn't get a picture from the car.");
    const w = shots[0].width / 2, h = shots[0].height / 2, all = document.createElement("canvas"); all.width = w * 2; all.height = h * (shots.length > 2 ? 2 : 1);
    const x = all.getContext("2d"); shots.forEach((c, i) => x.drawImage(c, (i % 2) * w, Math.floor(i / 2) * h, w, h));
    note(`car eyes: looked around (${shots.length} pictures)`);
    lookWith(all.toDataURL("image/jpeg", 0.8).split(",")[1], `It turned a little between each of these ${shots.length} views (left to right, then the next row), so together they show what's around it.`);
  };

  // ---- place memory: while she explores, each view is turned into numbers by her scene model (the one that knows her
  //      rooms) and kept as a "place". A view like one she has seen is that place again; a new one is a new place. She
  //      remembers which places led to which, and where she got stuck, so she turns away from known trap spots and from
  //      places she knows well, toward ones she doesn't. No floor plan: the car can't measure where it is. Kept in
  //      data/car-places.json between trips (the 120 that matter most). One look per leg, about every 3 seconds. ----
  const SAME = 0.68, MAX_PLACES = 120;   // 0.82 till v1.35, 0.75 till v1.38: in 2 trips round one room (Oct 22) her closest matches sat at 0.64 in the middle, so she knew 1 spot a trip
  let places = [], placeSeq = 0, here = null, placesDirty = false;
  const toB64 = a => { let t = ""; const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); for (let i = 0; i < u.length; i++) t += String.fromCharCode(u[i]); return btoa(t); };
  const fromB64 = b => { const t = atob(b), a = new Int8Array(t.length); for (let i = 0; i < t.length; i++) a[i] = t.charCodeAt(i) << 24 >> 24; return a; };
  fetch("/api/files?path=car-places.json").then(r => r.ok ? r.json() : null).then(j => { try {
    const d = JSON.parse(j?.content || "{}"); placeSeq = d.seq || 0;
    places = (d.places || []).map(p => ({ ...p, v: fromB64(p.v) })).filter(p => p.v.length);
  } catch {} }).catch(() => {});
  // (the scene model hands back its numbers as bytes, 0 to 255, that are really -128 to 127: read them that way, or
  // every picture looks alike)
  const signed = vec => vec.every(x => Number.isInteger(x) && x >= 0 && x <= 255) && vec.some(x => x > 1) ? vec.map(x => x > 127 ? x - 256 : x) : vec;
  const squash = vec => { vec = signed(Array.from(vec)); let n = 0; for (const x of vec) n += x * x; n = Math.sqrt(n) || 1; return Int8Array.from(vec, x => Math.max(-127, Math.min(127, Math.round(x / n * 127)))); };
  const likeness = (a, b) => { if (a.length !== b.length) return 0; let d = 0; for (let i = 0; i < a.length; i++) d += a[i] * b[i]; return d / 16129; };
  C.trap = p => !!p && p.stuck >= 2 && p.stuck / p.n >= 0.3;
  // a view's numbers: the place it is (new or known), linked to the place before it
  C.placeOf = vec => {
    const q = squash(vec); let best = null, score = 0;
    for (const p of places) { const l = likeness(q, p.v); if (l > score) { score = l; best = p; } }
    let isNew = false;
    if (!best || score < SAME) { best = { id: ++placeSeq, v: q, n: 0, stuck: 0, links: {} }; places.push(best); isNew = true; }
    best.n++; best.at = Date.now();
    if (here && here !== best) here.links[best.id] = (here.links[best.id] || 0) + 1;
    here = best; placesDirty = true;
    if (places.length > MAX_PLACES) {                   // the least seen, least recent, unnamed one goes
      const drop = places.filter(p => !p.name && p !== here).sort((a, b) => (a.n + a.stuck * 3) - (b.n + b.stuck * 3) || a.at - b.at)[0];
      if (drop) places = places.filter(p => p !== drop);
    }
    return { place: best, isNew, score };
  };
  C.stuckHere = () => { if (here) { here.stuck++; placesDirty = true; } };
  const placeNow = async () => { const c = flat(); if (!c || !window.Vision?.embedPicture) return null;
    let v = null; try { v = await Vision.embedPicture(c); } catch {} return v?.length ? C.placeOf(v) : null; };
  const savePlaces = () => { if (!placesDirty) return; placesDirty = false;
    const out = { seq: placeSeq, places: places.map(p => ({ ...p, v: toB64(p.v) })) };
    fetch("/api/files", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: "car-places.json", content: JSON.stringify(out) }) }).catch(() => {}); };
  C.placeCount = () => places.length;
  // "this is the kitchen" with the drive screen open names the car's place
  C.namePlace = async name => { const r = await placeNow(); if (!r) return null; r.place.name = name; savePlaces(); return r.place; };
  C.placeName = () => here?.name || "";

  // ---- the settings sheet ----
  const pct = v => Math.round(v * 100) + "%";
  const FMT = { zoom: v => (+v).toFixed(1) + "×", bright: pct, orbit: pct, ssr: pct, boost: v => v ? "+" + v : "Off", trim: v => (v > 0 ? "R " : v < 0 ? "L " : "") + Math.abs(v) };
  function applyView() {
    const cv = over?.querySelector("#carView"); if (!cv) return;
    cv.classList.toggle("fill", cfg.fit === "fill");
    cv.style.transform = `scale(${cfg.zoom}) rotate(${cfg.flip ? 180 : 0}deg)`;
    cv.style.filter = `brightness(${cfg.bright}) contrast(${1 + (cfg.bright - 1) * 0.25})`;
    drawRuler();
  }
  // the ruler on the drive screen (Darkly, Oct 22): lines across the floor at 5, 10, 20, 30 and 50 cm and 1 m in front
  // of the car's nose, as wide as a tile (30 cm), drawn over the picture by the same floor ruler the checks use. Right
  // while the car sits flat on the floor. Drawn once per picture size or setting, not per frame.
  function drawRuler() {
    const sv = over?.querySelector("#carRuler"), cv = over?.querySelector("#carView"); if (!sv || !cv) return;
    const W = cv.width, H = cv.height, off = !cfg.ruler || !cam.frames || W < 50; sv.style.display = off ? "none" : "block";   // (style, not hidden: an svg has no hidden switch)
    if (off) return;
    const key = [W, H, cfg.fit, cfg.zoom].join(); sv.style.transform = `scale(${cfg.zoom})`; if (sv.dataset.k === key) return; sv.dataset.k = key;
    sv.setAttribute("viewBox", `0 0 ${W} ${H}`); sv.setAttribute("preserveAspectRatio", cfg.fit === "fill" ? "xMidYMid slice" : "xMidYMid meet");
    // (bent the way the lens bends them (his chart photos, Oct 22): a straight line across the floor shows up curved
    //  in the picture, so the ruler's lines are drawn curved too, and they lie along the tile lines)
    const fs = Math.round(H * 0.026), P = (x, d) => C.floorAt(x, d, W, H), inside = p => p[0] >= 0 && p[0] <= W && p[1] <= H;
    const poly = (pts, cls = "") => `<polyline${cls ? ` class="${cls}"` : ""} points="${pts.map(p => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ")}"/>`;
    let g = "", prev = null;
    for (const d of [5, 10, 20, 30, 50, 100]) {
      const pts = []; for (let i = 0; i <= 24; i++) { const p = P(-15 + i * 1.25, d); if (inside(p) && p[1] <= H - 2) pts.push(p); }
      if (pts.length < 2) continue;
      g += poly(pts);
      if (prev != null) for (const sx of [-15, 15]) { const side = []; for (let i = 0; i <= 10; i++) { const p = P(sx, prev + (d - prev) * i / 10); if (inside(p)) side.push(p); } if (side.length > 1) g += poly(side, "side"); }
      const e = pts[pts.length - 1], lx = Math.min(e[0] + fs * 0.4, W - fs * 3.2), ly = lx < e[0] ? e[1] - fs * 0.4 : e[1] + fs * 0.35;
      g += `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}">${d < 100 ? d + " cm" : "1 m"}</text>`;
      prev = d;
    }
    { const yTop = P(0, 100)[1]; g += `<line x1="${W / 2}" y1="${H}" x2="${W / 2}" y2="${yTop.toFixed(1)}" class="mid"/>`; }   // (straight ahead, from the nose out to 1 m: to line the car up; the middle of the picture isn't bent)
    sv.innerHTML = `<g stroke="#fff" stroke-width="1" vector-effect="non-scaling-stroke" stroke-opacity=".6" font-size="${fs}" fill="#fff" fill-opacity=".85" paint-order="stroke" style="font-family:system-ui,sans-serif">${g}</g>`;
  }
  function paintSheet() {
    const sh = over?.querySelector("#carSheet"); if (!sh) return;
    sh.querySelectorAll("input[data-opt]").forEach(i => { const k = i.dataset.opt; i.value = cfg[k]; i.nextElementSibling.textContent = FMT[k](cfg[k]); });
    sh.querySelectorAll(".seg[data-opt]").forEach(g => { const v = String(g.dataset.opt === "ocu" ? +C.unlocked : cfg[g.dataset.opt]);
      g.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === v)); });
  }
  function setOpt(k, v) {
    if (k === "ocu") { C.unlocked = !!+v; if (!C.unlocked) C.max = false; note("full speed " + (C.unlocked ? "unlocked" : "locked")); }
    else { cfg[k] = k === "fit" ? v : +v; saveCfg(); }
    if (k === "trim" || k === "boost") sendTrim();
    applyView(); paintSheet(); paint();
  }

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
      if (tiny.prev) { let sum = 0, l = 0, r = 0;
        for (let i = 0; i < 576; i++) { const d = Math.abs(g[i] - tiny.prev[i]); sum += d; if (i % 32 < 16) l += d; else r += d; }
        cam.motion = sum / 576; cam.left = l / 288; cam.right = r / 288; cam.motionAt = Date.now(); }
      // how much detail the upper middle has (a wall or box right in front fills it with one flat colour; the floor is
      // lower down) and how bright the picture is, each with a slow average of the last few seconds to compare against
      let m = 0, mm = 0, b = 0;
      for (let y = 0; y < 9; y++) for (let x = 8; x < 24; x++) { const v = g[y * 32 + x]; m += v; mm += v * v; }
      for (let i = 0; i < 576; i++) b += g[i];
      m /= 144; cam.detail = Math.sqrt(Math.max(0, mm / 144 - m * m)); cam.bright = b / 576;
      cam.detailAvg = cam.detailAvg == null ? cam.detail : cam.detailAvg * 0.9 + cam.detail * 0.1;
      cam.brightAvg = cam.brightAvg == null ? cam.bright : cam.brightAvg * 0.9 + cam.bright * 0.1;
      tiny.prev = g;
      pickedUp();
      if (C.exploring || C.bubbleLooking()) try { floorFrame(f); } catch {}
    } catch {}
  }
  // ---- the floor just ahead (Darkly's idea, Oct 22): the camera sits about 3.7 cm off the floor, so the lower part
  //      of the picture is the floor from 10 to 40 cm in front, about the next tile. Its colours are learned from the
  //      strip right under the nose (floor, while it drives freely), so anything in the middle of the next foot that
  //      matches none of them is something on the floor. Clear: she goes a little faster. Something there: she turns
  //      before she gets to it. Far-off floor is left alone: the shiny tiles mirror the room there. One 160x90
  //      picture, about 8 times a second, only while she explores. ----
  const FLOOR = { yh: 0.483, k: 3.214, nose: 4.5, lens: 0.48, w: 160, h: 90 };  // (horizon at 48% of the picture's height; lens: its reach as a share of the width, from the tape marks; camera height times the lens's reach, per picture height, in cm, from the camera; the camera sits 4.5 cm behind the front. From his tape-measure photos, Oct 22: 12 marks from 6 to 38 cm, within 2 px)
  // ---- the lens (his chart photos, Oct 22 12:56: a letter sheet across the wall and a tape on the floor, the car 10,
  //      20, 30, 40 and 50 cm off it). It bends: straight lines show up curved, bowing away from the middle, and things
  //      near the sides are squeezed in. Unbent, the baseboard, the floor tape and the sheet's edges come out straight
  //      to within 1 to 2 px, and the sheet's width at all five distances fits one straight lens to within 3 px.
  //      f: the straight lens's reach as a share of the picture's width (the same 0.44 the wall plates and the circles
  //      found); k: how much it bends (a point half a width out sits 0.71 of where a straight lens would put it);
  //      cy: where the middle of the bend sits, as a share of the height (where the horizon is, so the camera looks
  //      level); h: the camera's height off the floor and nose: how far it sits behind the front, in cm, fitted so
  //      the floor ruler stays where the tape put it. Across the whole picture it sees about 117 degrees. ----
  const LENS = { f: 0.443, k: -1.163, cy: 0.479, h: 4.22, nose: 4.4 };
  // a point of a w x h picture (pixels) as a straight lens would have shown it, in picture widths from the middle
  C.unbend = (x, y, w, h) => { const u = (x - w / 2) / w, v = (y - LENS.cy * h) / w, s = 1 + LENS.k * (u * u + v * v); return [u / s, v / s]; };
  // and back: where a point a straight lens would put at (u, v) shows up in the picture (pixels)
  C.bend = (u, v, w, h) => { const r = Math.hypot(u, v), k = LENS.k, s = r < 1e-9 ? 1 : (1 - Math.sqrt(1 - 4 * k * r * r)) / (2 * k * r * r); return [w / 2 + u * s * w, LENS.cy * h + v * s * w]; };
  // how far round from straight ahead a picture point is (degrees, plus: right)
  C.lensAngle = (x, y, w, h) => Math.atan(C.unbend(x, y, w, h)[0] / LENS.f) * 180 / Math.PI;
  // where a spot on the floor shows up: x cm to the right of the middle, d cm in front of the nose
  C.floorAt = (x, d, w, h) => { const z = Math.max(0.5, d + LENS.nose); return C.bend(LENS.f * x / z, LENS.f * LENS.h / z, w, h); };
  const flo = { cv: null, cx: null, pal: new Map(), no: new Set(), learned: 0, ring: [], misses: null, blocks: null, lum: 0, hits: 0, keptAt: 0, pending: null, mark: null };
  // d: RGBA w x h; pal: the floor's colours so far (learned from here unless learn is false); no: colours a missed bump
  // showed aren't floor. Says how much of the next foot looks like floor, how many rows of it are mostly something
  // else, and how far off the nearest one is.
  const fbin = (d, i) => ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
  // the car's own blue lights on the floor right in front (his pictures, Oct 22: under a bed or in a dim room the
  // bottom quarter of the picture is mostly their glow): neither floor nor something on it, so it's left out
  const glow = (d, i) => d[i + 2] > d[i] + 30 && d[i + 2] > d[i + 1] + 20;
  const lum = (d, i) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
  // the colours that pass for floor: the ones it has more than a trace of, and their near neighbours
  const floorOk = (pal, no) => {
    let tot = 0; for (const v of pal.values()) tot += v;
    const ok = new Set();
    for (const [k, c] of pal) if (c > tot * 0.001) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let e = -1; e <= 1; e++) ok.add(k + (a << 8) + (b << 4) + e);
    if (no) for (const k of no) ok.delete(k);
    return ok;
  };
  // mark (optional, w x h): set to 1 where a pixel isn't floor, for the pictures kept of a turn
  C.floorCheck = (d, w, h, pal, learn = true, no = null, mark = null) => {
    const rowAt = cm => FLOOR.yh * h + FLOOR.k * h / cm, ok = floorOk(pal, no);
    const y0 = Math.ceil(rowAt(40)), x0 = Math.floor(w * 0.3), x1 = Math.ceil(w * 0.7); let n = 0, bad = 0, rows = 0, near = 0, L = 0;
    if (ok.size) for (let y = y0; y < h; y++) { let rb = 0, rn = 0;
      for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4; if (glow(d, i)) continue; rn++; L += lum(d, i); if (!ok.has(fbin(d, i))) { rb++; if (mark) mark[y * w + x] = 1; } }
      n += rn; bad += rb; if (rn >= (x1 - x0) * 0.25 && rb / rn > 0.3) { rows++; near = y; } }
    if (learn) C.floorLearn(d, w, h, pal, no);
    return { pct: n ? Math.round(100 * (1 - bad / n)) : 0, rows, cm: near ? Math.round(FLOOR.k * h / (near - FLOOR.yh * h)) : 0, lum: n ? Math.round(L / n) : 0 };
  };
  // adds the strip right under the nose (15 cm in, to the bumper) to the floor's colours. careful: once it knows the
  // floor, rows mostly unlike it are left out (a look taken while it turned from something is still learned from,
  // so new light in a new room gets learned bit by bit, but not the thing it turned from). Says how bright it was.
  C.floorLearn = (d, w, h, pal, no = null, careful = false) => {
    let tot = 0; for (const v of pal.values()) tot += v;
    const ok = careful && tot ? floorOk(pal, no) : null, x0 = Math.floor(w * 0.3), x1 = Math.ceil(w * 0.7);
    if (tot > 200000) for (const [k, c] of pal) { if (c < 4) pal.delete(k); else pal.set(k, c >> 1); }
    let L = 0, m = 0;
    for (let y = Math.floor(FLOOR.yh * h + FLOOR.k * h / 15); y < h; y++) {
      if (ok) { let rb = 0, rn = 0; for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4; if (glow(d, i)) continue; rn++; if (!ok.has(fbin(d, i))) rb++; } if (rn && rb / rn > 0.3) continue; }
      for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (glow(d, i)) continue; const k = fbin(d, i); if (!no?.has(k)) { pal.set(k, (pal.get(k) || 0) + 1); L += lum(d, i); m++; } } }
    return m ? L / m : 0;
  };
  // a bump the floor check missed (Darkly, Oct 22: a wall, a sock and a sagging wall liner, all close to the tiles'
  // colours): the colours in the middle of the next foot just before it that the floor has only a little of (it
  // took them for floor through a near match, or learned them from the thing itself) stop counting as floor. At most
  // the 40 it saw most of: Oct 22 one dark miss took away 139, real floor among them, and it turned at nothing after.
  C.floorForget = (d, w, h, pal, no) => {
    let tot = 0; for (const v of pal.values()) tot += v;
    const y0 = Math.ceil(FLOOR.yh * h + FLOOR.k * h / 40), x0 = Math.floor(w * 0.3), x1 = Math.ceil(w * 0.7), seen = new Map(); let out = 0;
    for (let y = y0; y < h; y++) for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4; if (glow(d, i)) continue; const k = fbin(d, i); seen.set(k, (seen.get(k) || 0) + 1); }
    for (const [k, c] of [...seen].sort((a, b) => b[1] - a[1])) if (out < 40 && c >= 3 && (pal.get(k) || 0) < tot * 0.01 && !no.has(k)) { no.add(k); pal.delete(k); out++; }
    return out;
  };
  // Pictures are learned from 3 s late, and only if no bump came in between: a sock it's heading for doesn't become
  // floor on the way in. The last few seconds are kept (small pictures, reused) so a missed bump can be looked back on.
  const RING = 20, LATE = 3000, GAP = 180;   // (one kept every 180 ms or more: 20 cover over 3.6 s, so each is learned before it drops off; v1.41 kept 12 at 8 a second, which never lasted 3 s, so nothing was learned and the floor never read clear)
  const learnLook = e => { const L = C.floorLearn(e.d, FLOOR.w, FLOOR.h, flo.pal, flo.no, flo.learned >= 20); if (L) flo.lum = flo.lum ? flo.lum * 0.9 + L * 0.1 : L; e.free = false; flo.learned++; };
  function floorFrame(f) {
    if (!flo.cv) { flo.cv = document.createElement("canvas"); flo.cv.width = FLOOR.w; flo.cv.height = FLOOR.h; flo.cx = flo.cv.getContext("2d", { willReadFrequently: true }); }
    const x = flo.cx; x.save(); if (cfg.flip) { x.translate(FLOOR.w, FLOOR.h); x.rotate(Math.PI); } x.drawImage(f, 0, 0, FLOOR.w, FLOOR.h); x.restore();
    // learns only while it's rolling, so a shoe it's pressed against doesn't become floor (v1.44 also skipped looks
    // taken while it saw something ahead: once the light changed it saw something all the time and never learned
    // again; Oct 22 the floor read clear 1% of the time. Those looks are now learned carefully instead.)
    const free = cam.motion > STILL, d = x.getImageData(0, 0, FLOOR.w, FLOOR.h).data, now = Date.now(); flo.at = now;
    for (const e of flo.ring) if (e.free && now - e.at > LATE) learnLook(e);
    if (!flo.ring.length || now - flo.ring.at(-1).at >= GAP) {
      const old = flo.ring.length >= RING ? flo.ring.shift() : null, e = old || { d: new Uint8ClampedArray(d.length) };
      if (old?.free) learnLook(old);   // (dropping off unlearned: learn it now)
      e.d.set(d); e.at = now; e.free = free; flo.ring.push(e); }
    const ready = flo.learned >= 20;                  // (a few seconds of floor first: one look alone can miss a tile colour)
    const mark = ready && !flo.hits && now - flo.keptAt > 10000 ? (flo.mark ||= new Uint8Array(FLOOR.w * FLOOR.h)).fill(0) : null;
    const r = C.floorCheck(d, FLOOR.w, FLOOR.h, flo.pal, false, flo.no, mark);
    // far darker than the floor it learned (under a bed, a dark corner): its colours can't be judged there, so it says
    // neither; the dark check and the bump check still look out
    cam.floorDim = ready && flo.lum > 0 && r.lum < flo.lum * 0.55;
    // something has to show in two looks running: one glint of glare isn't a sock
    flo.hits = ready && !cam.floorDim && r.rows >= 3 ? (flo.hits || 0) + 1 : 0;
    cam.floorClear = ready && !cam.floorDim && r.rows <= 1 && r.pct >= 97; cam.floorBlocked = flo.hits >= 2; cam.floorCm = r.cm;
    if (mark && r.rows >= 3) flo.pending = { d: new Uint8ClampedArray(d), mark: new Uint8Array(mark), cm: r.cm, pct: r.pct, rows: r.rows, lum: r.lum };
    if (cam.floorBlocked && flo.pending) { floorKeep(flo.pending); flo.pending = null; flo.keptAt = now; }
    else if (!flo.hits) flo.pending = null;
  }
  // a turn for something on the floor: the picture, with what didn't pass for floor tinted pink, kept in
  // data/car-blocks.json (the last 8, one per 10 s at most) so Claude can see what it turned for
  function floorKeep(p) {
    try { const w = FLOOR.w, h = FLOOR.h, d = p.d; for (let j = 0; j < w * h; j++) if (p.mark[j]) { const i = j * 4; d[i] = (d[i] + 255) >> 1; d[i + 1] = d[i + 1] >> 1; d[i + 2] = (d[i + 2] + 255) >> 1; }
      const cv = document.createElement("canvas"); cv.width = w; cv.height = h; cv.getContext("2d").putImageData(new ImageData(d, w, h), 0, 0);
      const entry = { at: new Date().toISOString(), cm: Math.max(1, Math.round(p.cm - FLOOR.nose)), floorPct: p.pct, rows: p.rows, bright: p.lum, floorBright: Math.round(flo.lum || 0), colours: flo.pal.size, notFloor: flo.no.size, pic: cv.toDataURL("image/jpeg", 0.7) };
      (flo.blocks ? Promise.resolve(flo.blocks) : fetch("/api/files?path=car-blocks.json").then(r => r.ok ? r.json() : null).then(j => { try { return JSON.parse(j?.content || "[]"); } catch { return []; } }).catch(() => []))
        .then(list => { flo.blocks = [...(Array.isArray(list) ? list : []), entry].slice(-8);
          return fetch("/api/files", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: "car-blocks.json", content: JSON.stringify(flo.blocks) }) }); }).catch(() => {});
    } catch {}
  }
  // after a missed bump: nothing from the last 3 s is learned, the picture from about 1.8 s before it stopped (it
  // notices a bump once it's been still 0.8 s) teaches what isn't floor, and is kept in data/car-misses.json (the
  // last 12, small) for Claude to look at
  function floorMiss(why) {
    const now = Date.now(); let pick = null;
    for (const e of flo.ring) { e.free = false; if (!pick || Math.abs(now - 1800 - e.at) < Math.abs(now - 1800 - pick.at)) pick = e; }
    if (!pick) return -1;
    const out = C.floorForget(pick.d, FLOOR.w, FLOOR.h, flo.pal, flo.no);
    try { const cv = document.createElement("canvas"); cv.width = FLOOR.w; cv.height = FLOOR.h; cv.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(pick.d), FLOOR.w, FLOOR.h), 0, 0);
      const pic = cv.toDataURL("image/jpeg", 0.7), entry = { at: new Date(now).toISOString(), before: ((now - pick.at) / 1000).toFixed(1) + " s", why, forgot: out, pic };
      (flo.misses ? Promise.resolve(flo.misses) : fetch("/api/files?path=car-misses.json").then(r => r.ok ? r.json() : null).then(j => { try { return JSON.parse(j?.content || "[]"); } catch { return []; } }).catch(() => []))
        .then(list => { flo.misses = [...(Array.isArray(list) ? list : []), entry].slice(-12);
          return fetch("/api/files", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: "car-misses.json", content: JSON.stringify(flo.misses) }) }); }).catch(() => {});
    } catch {}
    return out;
  }
  // the picture swinging about while nobody is driving: someone picked the car up
  let swingSince = 0, saidPutDown = 0;
  function pickedUp() {
    if (C.exploring || C.moving || tricking || pump || Date.now() - last.at < 1500 || !C.driving) { swingSince = 0; return; }
    if (cam.motion > 14) { swingSince ||= Date.now();
      if (Date.now() - swingSince > 700 && Date.now() - saidPutDown > 30000) { saidPutDown = Date.now(); note("the car was picked up (picture swinging while parked)");
        line(pickOne(["Hey! Put me down.", "Whoa, I'm flying.", "Where are we going?"])); } }
    else swingSince = 0;
  }
  // what's coming, judged from the picture: a wall filling the view (its detail drops to a flat colour) or going dark
  // (heading under a couch or bed). Both only count as a sudden change from the last few seconds, so a dim room or a
  // plain wall far off doesn't.
  C.ahead = c => c.detail < 8 && c.detail < c.detailAvg * 0.5 ? "wall" : c.bright < 40 && c.bright < c.brightAvg * 0.6 ? "dark" : "";
  // ---- learning its speed: the two blank cover plates low on the wall (12.3 cm tall, their middles 27.5 cm apart,
  //      measured Oct 22) look further apart the closer the car is, so their gap in the picture says how far off the
  //      wall it is. Parked facing them, she drives short bursts forward and back at a few throttles and measures how
  //      far each went: a table of centimetres a second per throttle, per speed (1 2 3), kept in data/car-speed.json.
  //      Pictures are only read while it's parked between bursts (plus a quick small one while it drives toward the
  //      wall, to stop short of it), so it costs the phone nothing the rest of the time. ----
  const PLATE = { gap: 27.5, tall: 12.3 };   // (how far off they are comes from the lens, unbent: his chart photos, Oct 22; before that one straight-lens reach of 0.435 from the car's photo 63 cm off the wall)
  // finds the two plates in a picture (RGBA, w x h): the whitest pair of upright rectangles side by side, the right
  // size for each other. The wall is yellow in warm light and the plates are whiter, so it tries the whitest cut-off
  // first and lowers it until a pair turns up. Says how far off they are by their gap, and by their height as a check.
  C.findPlates = (d, w, h) => {
    const n = w * h, sc = new Uint16Array(n), hist = new Uint32Array(766);
    for (let i = 0; i < n; i++) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2]; const v = Math.min(r, g, b) * 2 + ((r + g + b) / 3 | 0); sc[i] = v; hist[v]++; }
    const pct = p => { let k = 0; for (let v = 0; v < 766; v++) if ((k += hist[v]) >= n * p) return v; return 765; };
    const mid = pct(0.5), top = pct(0.999), lab = new Int32Array(n), stack = new Int32Array(n);
    for (let th = top - 4; th > mid + 15; th -= 12) {
      lab.fill(0); const blobs = [];
      for (let i = 0; i < n; i++) { if (lab[i] || sc[i] < th) continue;
        const id = blobs.length + 1; let sp = 0, a = 0, sx = 0, sy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0; stack[sp++] = i; lab[i] = id;
        while (sp) { const j = stack[--sp], x = j % w, y = (j - x) / w; a++; sx += x; sy += y;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          if (x > 0 && !lab[j - 1] && sc[j - 1] >= th) { lab[j - 1] = id; stack[sp++] = j - 1; }
          if (x < w - 1 && !lab[j + 1] && sc[j + 1] >= th) { lab[j + 1] = id; stack[sp++] = j + 1; }
          if (y > 0 && !lab[j - w] && sc[j - w] >= th) { lab[j - w] = id; stack[sp++] = j - w; }
          if (y < h - 1 && !lab[j + w] && sc[j + w] >= th) { lab[j + w] = id; stack[sp++] = j + w; } }
        const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
        if (a >= 8 && bh >= 4 && bh / bw >= 1 && bh / bw <= 2.6 && a / (bw * bh) >= 0.55 && bh < h / 2) blobs.push({ cx: sx / a, cy: sy / a, bw, bh }); }
      let best = null;
      for (let i = 0; i < blobs.length; i++) for (let j = i + 1; j < blobs.length; j++) {
        const p = blobs[i], q = blobs[j], hh = (p.bh + q.bh) / 2, ww = (p.bw + q.bw) / 2, sep = Math.hypot(p.cx - q.cx, p.cy - q.cy);
        if (p.bh / q.bh < 0.7 || p.bh / q.bh > 1.43 || Math.abs(p.cy - q.cy) > 0.4 * hh) continue;
        const r = sep / hh; if (r < 1.4 || r > 3.4 || sep / ww < 2 || sep / ww > 5.5) continue;
        const pu = C.unbend(p.cx, p.cy, w, h), qu = C.unbend(q.cx, q.cy, w, h), tu = (o, dy) => Math.abs(C.unbend(o.cx, o.cy - dy, w, h)[1] - C.unbend(o.cx, o.cy + dy, w, h)[1]);
        const cm = LENS.f * PLATE.gap / Math.hypot(pu[0] - qu[0], pu[1] - qu[1]), cmTall = LENS.f * PLATE.tall / ((tu(p, p.bh / 2) + tu(q, q.bh / 2)) / 2);
        if (Math.abs(cm - cmTall) > 0.3 * cm || cm < 20 || cm > 250) continue;   // (further off than that they're a few dots: something else)
        const bad = Math.abs(r - PLATE.gap / PLATE.tall); if (!best || bad < best.bad) best = { bad, cm, cmTall, x: (p.cx + q.cx) / 2 / w };
      }
      if (best) return best;
    }
    return null;
  };
  const plates = (small) => { if (C.fakePlates) return C.fakePlates(small); try { const c = flat(); if (!c) return null; let cv = c;
    if (small) { cv = document.createElement("canvas"); cv.width = 320; cv.height = Math.round(c.height * 320 / c.width); cv.getContext("2d").drawImage(c, 0, 0, cv.width, cv.height); }
    return C.findPlates(cv.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height); } catch { return null; } };
  // parked: a moment for the car to settle and the late picture to catch up, then the middle of three looks
  const plateCm = async () => { await pause(700); const got = [];
    for (let i = 0; i < 3; i++) { const p = plates(false); if (p) got.push(p.cm); await pause(120); }
    if (got.length < 2) return null; got.sort((a, b) => a - b); return got[got.length >> 1]; };
  let speeds = {};
  fetch("/api/files?path=car-speed.json").then(r => r.ok ? r.json() : null).then(j => { try { const s = JSON.parse(j?.content || "{}"); if (s && typeof s === "object") speeds = s; } catch {}
    // (once: the Oct 22 07:10 tile run mixed up the lines at 70 and 100% and saved wrong speeds; these are the Oct 21
    //  runs, refitted by the other Claude thread, speed 2. 30% stalls, so it's left out.)
    if (!speeds.fixedOct22) { speeds[2] = { ...speeds[2], fwd: { 50: 20, 70: 41, 100: 56 }, back: { 50: 17, 70: 40, 100: 56 }, lag: { fwd: { 50: 736, 70: 358, 100: 159 }, back: { 50: 209, 70: 352, 100: 218 } } };
      speeds.fixedOct22 = 1; fetch("/api/files", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: "car-speed.json", content: JSON.stringify(speeds) }) }).catch(() => {}); }
    // (once: the compass scale the Oct 22 09:50 spins set (2.18) came from counting while moving, which over-counted;
    //  back to 1 until the stepped circle measures it parked)
    if (!speeds.scaleReset22) { delete speeds.pxScale; delete speeds.pxScales; speeds.scaleReset22 = 1; fetch("/api/files", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: "car-speed.json", content: JSON.stringify(speeds) }) }).catch(() => {}); }
    // (once: the lens guessed from pairs of still pictures (v1.50-1.53) wandered from 0.4 to 1.2 and was wrong; back
    //  to the floor ruler's until a stepped circle measures it)
    if (!speeds.lensReset22) { for (const k of ["lens", "lensSeen", "pxScale", "pxScales"]) delete speeds[k]; speeds.lensReset22 = 1; fetch("/api/files", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: "car-speed.json", content: JSON.stringify(speeds) }) }).catch(() => {}); }
    // (once: the lens is now measured from his chart photos (Oct 22) and stays put; the lens the circles worked out
    //  and the compass scale read through the old straight-lens layout are dropped, so one circle measures it again)
    if (!speeds.lensChart22) { for (const k of ["lens", "lensSeen", "lensNext", "circleLens", "pxScale", "pxScales"]) delete speeds[k]; speeds.lensChart22 = 1; saveSpeeds(); }
  }).catch(() => {});
  // centimetres a second at throttle t (minus is backing up) at the speed it's on, from what she measured; 0 if never
  C.speedOf = (t, gear = C.gear) => {
    const tab = speeds[gear]?.[t < 0 ? "back" : "fwd"]; if (!tab) return 0;
    const pts = Object.entries(tab).map(([k, v]) => [+k / 100, v]).filter(p => p[1] > 0).sort((a, b) => a[0] - b[0]); if (!pts.length) return 0;
    const a = Math.abs(t); if (a <= pts[0][0]) return pts[0][1] * a / pts[0][0];
    for (let i = 1; i < pts.length; i++) if (a <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + (y1 - y0) * (a - x0) / (x1 - x0); }
    return pts.at(-1)[1];
  };
  // ---- the speed bubble (Darkly, Oct 22): the floor check's distance to the nearest thing ahead caps how fast it may
  //      go forward. It stops (and starts back) in under 10 cm from full speed, and what it sees is a moment old (the
  //      picture's delay, the gap between looks, the command's), so the top speed is the one it can still stop from
  //      before 3 cm: full when the next 40 cm are clear, easing down to not going forward inside 3 cm. Going faster
  //      than the bubble allows (something turned up close) brakes with a burst of reverse; at speed with something
  //      already inside the close circle, a panic stop at full reverse. Hand driving and going to a spot; not the tests. ----
  const BUB = { near: 2, delay: 0.35, brake: 180, top: 60 };   // (cm; s; cm/s² from 60 cm/s to a stop in 10 cm; cm/s at speed 2 flat out if never measured)
  // when he drives (Oct 22, second round: "I'd rather watch it race around and barely avoid things than its 5 cm then
  // brake"): never slowed, only a last-moment brake when what's ahead is inside its stopping distance (picture delay
  // taken as 0.25 s, a hard reverse burst), and no forward with the nose within 2 cm (the cat)
  const HAND = { near: 1, delay: 0.25, brake: 220, nose: 2 };
  C.handStop = v => HAND.near + v * HAND.delay + v * v / (2 * HAND.brake);
  // the fastest it may go (cm/s) with the nearest thing cm ahead of the nose: what it covers in the delay plus its
  // stopping distance has to fit before the close circle. Infinity: nothing seen.
  C.bubbleSpeed = cm => { if (!(cm < Infinity)) return Infinity; const d = cm - BUB.near; if (d <= 0) return 0;
    return BUB.brake * (Math.sqrt(BUB.delay * BUB.delay + 2 * d / BUB.brake) - BUB.delay); };
  // its speed (cm/s) at throttle t in this gear, from the speed test if it ran. MAX was never measured: taken as half
  // again speed 2's (a guess on the safe side; speed 2 flat out is about 60 cm/s, well short of 127/51 times it)
  const speedAt = (t, gear = C.gear, max = C.max) => { const g = GEARS[gear] || 51, v = C.speedOf(t, gear);
    return v ? v * (max ? Math.min(1.5, 127 / g) : 1) : BUB.top * Math.abs(t) * (max ? 1.5 : g / 51); };
  // the most forward throttle the bubble allows (0 to 1)
  C.bubbleCap = (cm, gear = C.gear, max = C.max) => { const v = C.bubbleSpeed(cm); if (v === Infinity || v >= speedAt(1, gear, max)) return 1; if (v <= 0) return 0;
    for (let t = 0.95; t > 0.04; t -= 0.05) if (speedAt(t, gear, max) <= v) return Math.round(t * 100) / 100; return 0; };
  // how far ahead (cm from the nose) the nearest thing is, as far as it can tell. Careful when unsure: no fresh
  // picture, the floor not learned yet (the first few seconds of driving) or too dark to judge.
  // (the car's picture stutters: a gap under 1.2 s keeps the last reading, so a hiccup doesn't brake it; a longer
  //  freeze slows it as if something were 15 cm ahead until the picture comes back)
  // hand: when he drives (Oct 22: "too sensitive to be fun with the shiny floor"), only something it's sure of and
  // close counts: seen in two looks running, within 25 cm, or a wall right in front. Not knowing the floor yet, too
  // dark to judge or glare on the tiles leave his speed alone. When she drives herself it stays careful.
  const clear = { cm: 15, at: 0 }, HAND_NEAR = 40;
  C.clearAhead = (now = Date.now(), hand = false) => {
    if (!cam.frames || now - cam.lastAt > 500 || now - (flo.at || 0) > 700) return clear.at && now - clear.at < 1200 && now - cam.lastAt < 1200 ? clear.cm : hand && (!cam.frames || now - cam.lastAt < 2000) ? Infinity : 15;
    clear.at = now;
    if (hand) { const w = C.ahead(cam) === "wall", cm = cam.floorBlocked && cam.floorCm ? Math.max(0, cam.floorCm - FLOOR.nose) : Infinity;
      return clear.cm = w ? 8 : cm <= HAND_NEAR ? cm : Infinity; }
    return clear.cm = clearNow(); };
  const clearNow = () => {
    if (C.ahead(cam)) return 8;
    if (flo.hits && cam.floorCm) return Math.max(0, cam.floorCm - FLOOR.nose);
    if (cam.floorClear) return Infinity;
    return cam.floorDim || flo.learned < 20 ? 20 : 30; };
  // something seen on the floor ahead (cm from the nose), or null
  C.obstacle = () => flo.hits && cam.floorCm && Date.now() - (flo.at || 0) < 700 ? Math.max(0, cam.floorCm - FLOOR.nose) : null;
  const bub = { v: 0, at: 0, until: 0, slowed: 0, braked: 0, panics: 0, held: 0, saidAt: 0 };
  C.bubbleLooking = () => !!cfg.bubble && (C.moving || tricking === "goto" || tricking === "seek");
  // the command to send instead of a forward one (hand driving): capped, a brake, or a stop. est: its speed now,
  // eased toward what it was last told (it takes a moment to get going, and coasts down)
  const bubbleBody = (b, now = Date.now(), cm = C.clearAhead(now, true), hand = true) => {
    if (now < bub.until) return null;                                      // (still braking)
    const dt = bub.at ? Math.min(1, (now - bub.at) / 1000) : 1, v0 = bub.at && now - bub.at < 1500 ? bub.v : 0;
    if (hand) { const want = speedAt(b.t);
      if (cm <= HAND.nose) { bub.held++; bub.v = 0; bub.at = now; return { stop: true }; }
      if (v0 > 20 && C.handStop(v0) >= cm) {
        const panic = cm <= HAND.near + 4, ms = Math.round(Math.max(80, Math.min(300, 1000 * v0 / HAND.brake)));
        bub.until = now + ms; bub.v = 0; bub.at = now; if (panic) bub.panics++; else bub.braked++;
        if (now - bub.saidAt > 3000) { bub.saidAt = now; note(`speed bubble: ${panic ? "panic stop" : "braked"} from about ${Math.round(v0)} cm/s, something about ${Math.round(cm)} cm ahead`); }
        return panic ? { t: -1, s: 0, ms, oc: true } : { t: -1, s: 0, ms }; }
      bub.v = v0 + (want - v0) * Math.min(1, dt / (want > v0 ? 0.4 : 0.8)); bub.at = now;
      return b; }
    const cap = C.bubbleCap(cm), t = Math.min(b.t, cap), want = speedAt(t), vmax = C.bubbleSpeed(cm);
    // (brakes only when the bubble is what's holding it back: easing off the stick himself just coasts, Oct 22's log
    //  had it braking "for something Infinity cm ahead" each time he let off)
    if (cap < b.t && v0 > 20 && v0 - want > 15) {
      const panic = cm <= BUB.near + 5 || v0 - vmax > 30, ms = Math.round(Math.max(80, Math.min(350, 1000 * (v0 - want) / BUB.brake)));
      bub.until = now + ms; bub.v = want; bub.at = now; if (panic) bub.panics++; else bub.braked++;
      if (now - bub.saidAt > 3000) { bub.saidAt = now; note(`speed bubble: ${panic ? "panic stop" : "braked"} from about ${Math.round(v0)} cm/s, something about ${Math.round(cm)} cm ahead`); }
      return panic ? { t: -1, s: 0, ms, oc: true } : { t: -1, s: 0, ms };
    }
    bub.v = v0 + (want - v0) * Math.min(1, dt / (want > v0 ? 0.4 : 0.8)); bub.at = now;
    if (t <= 0) { bub.held++; bub.v = 0; return { stop: true }; }
    if (t < b.t - 0.01) bub.slowed++;
    return t < b.t ? { ...b, t } : b; };
  C.bubbleBody = bubbleBody; C.bubbleState = bub;
  // ---- smart hand driving (Darkly, Oct 22: "what other smart controls like the bubble"), each with its own switch:
  //      stuck: throttle on but the picture hasn't moved for a second, it stops pushing (motor and battery) until the
  //        stick is let go or turned the other way.
  //      corner: at full lock the top speed is eased to 75%, so it doesn't slide wide.
  //      nudge: going forward with the stick straight, something close sweeping past one side steers it a little away
  //        (explore's veer, half as strong).
  //      hold: with the stick in the straight window, the room compass keeps the heading it started with (the tile
  //        edges knock it crooked). The compass only runs while it's driven straight.
  //      reverse: backing up is capped at 70% (it backs up faster than it goes forward, and can't see behind it).
  //      auto trim: if straight hold keeps steering the same way, the car's own trim is moved 2 steps that way after
  //        the drive (and back, the other way round from then on, if that made it worse).
  //      Counts go in the hand-driving log line. ----
  const CORNER = 0.75, REVERSE = 0.7;
  const ast = { dir: 0, since: 0, veer: 0, holding: false, aim: null, stuckSince: 0, stuckDir: 0, trimSum: 0, trimN: 0, lastAvg: null, n: { stuck: 0, corner: 0, nudge: 0, hold: 0, reverse: 0 } };
  C.assistState = ast;
  const holdOff = () => { if (ast.holding) { ast.holding = false; ast.aim = null; yawStop(); } };
  C.assistReset = () => { holdOff(); ast.dir = 0; ast.stuckDir = 0; ast.stuckSince = 0; ast.veer = 0; autoTrim(); };
  // after a drive: 2.5 s or more of straight hold steering one way on average moves the trim 2 steps that way
  const autoTrim = () => { const n = ast.trimN, avg = n ? ast.trimSum / n : 0; ast.trimSum = 0; ast.trimN = 0;
    if (!cfg.autotrim || n < 20) return null;
    if (ast.lastAvg != null && Math.abs(avg) > Math.abs(ast.lastAvg) + 0.03 && Math.sign(avg) === Math.sign(ast.lastAvg)) {   // (worse after the last step: the trim runs the other way)
      cfg.trimSign = -(cfg.trimSign || 1); C.setTrim(cfg.trim - 2 * ast.lastStep); note(`auto trim: the last step made it worse; trim back to ${cfg.trim}, and it runs the other way round`); ast.lastAvg = null; return 0; }
    if (Math.abs(avg) < 0.08) { ast.lastAvg = null; return 0; }
    const step = Math.sign(avg) * (cfg.trimSign || 1); ast.lastStep = step; ast.lastAvg = avg; C.setTrim(cfg.trim + 2 * step);
    note(`auto trim: straight hold steered ${avg > 0 ? "right" : "left"} ${Math.abs(avg).toFixed(2)} on average; trim moved to ${cfg.trim}`); return step; };
  C.autoTrim = autoTrim;
  const assist = (b, now = Date.now(), still = stopSent) => {
    const dir = Math.sign(b.t);
    if (dir !== ast.dir) { ast.dir = dir; ast.since = now; ast.stuckSince = 0; ast.veer = 0; holdOff(); }
    if (ast.stuckDir) { if (dir === ast.stuckDir) return { stop: true }; ast.stuckDir = 0; }
    let t = b.t, s = b.s, v = 0;
    if (cfg.stuck && dir && !still && now - ast.since > 1200 && cam.frames && now - cam.lastAt < 400) {
      if (cam.motion < STILL) { ast.stuckSince ||= now;
        if (now - ast.stuckSince > 1000) { ast.stuckDir = dir; ast.n.stuck++; holdOff(); note(`stuck: pushing ${dir > 0 ? "forward" : "back"} but the picture hasn't moved for a second; stopped until the stick is let go or turned around`); return { stop: true }; } }
      else ast.stuckSince = 0; }
    if (cfg.corner && t > CORNER && Math.abs(s) >= 0.8) { t = CORNER; ast.n.corner++; }
    if (cfg.reverse && t < -REVERSE) { t = -REVERSE; ast.n.reverse++; }
    if (cfg.nudge && t > 0.3 && Math.abs(s) < 0.15 && now - ast.since > 700) { ast.veer = C.veer(cam.left, cam.right, ast.veer); v = ast.veer * 0.5; if (Math.abs(v) > 0.1) ast.n.nudge++; else v = 0; }
    else ast.veer = 0;
    if (cfg.hold && t && s === 0 && !v && now - ast.since > 300) {
      if (!ast.holding) { ast.holding = true; ast.aim = null; yawStart(); }
      if (yaw.score >= 0.5 && now - yaw.at < 400) { if (ast.aim == null) ast.aim = yaw.deg;
        const err = yaw.deg - ast.aim, r = C.turnRate(Math.abs(t), 1, err > 0 ? -1 : 1) || 60;
        if (Math.abs(err) > 1) { s = Math.max(-0.5, Math.min(0.5, -dir * err / (0.6 * r))); ast.n.hold++; }
        if (dir > 0) { ast.trimSum += s; ast.trimN++; } }
    } else holdOff();
    return { ...b, t, s: Math.round((s + v) * 100) / 100 };
  };
  C.assist = assist;
  // ---- tap to go (Oct 22): two quick taps on the floor in the picture and she drives there, by the measured lens and
  //      going to a spot. Any stick or STOP takes over. ----
  // where on the floor (cm right of the middle, cm ahead of the nose) a point in the picture is; null above the horizon
  C.floorFrom = (px, py, w, h) => { const [u, v] = C.unbend(px, py, w, h); if (!(v > 0.004)) return null;
    const z = LENS.f * LENS.h / v; return { x: u * z / LENS.f, d: z - LENS.nose }; };
  // a tap on the screen, as a point in the picture (as drawn: contain or cover, and zoomed)
  const tapPoint = (cv, cx, cy) => { const r = cv.getBoundingClientRect(), W = cv.width, H = cv.height; if (!W || !H) return null;
    const k = (cfg.fit === "fill" ? Math.max : Math.min)(r.width / W, r.height / H);
    return [(cx - r.left - (r.width - W * k) / 2) / k, (cy - r.top - (r.height - H * k) / 2) / k, W, H]; };
  let lastTap = null;
  C.tapGo = (px, py, w, h) => { const p = C.floorFrom(px, py, w, h); if (!p || p.d < 8 || p.d > 300 || Math.abs(p.x) > 300) return null;
    note(`tap to go: ${Math.round(p.x)} cm right, ${Math.round(p.d)} cm ahead`); return C.goTo(p.x, p.d); };
  function tapToGo(cv) {
    cv.addEventListener("pointerup", e => { if (!C.driving || !cam.frames) return; const now = Date.now();
      if (lastTap && now - lastTap.at < 400 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
        lastTap = null; const q = tapPoint(cv, e.clientX, e.clientY); const ok = q ? C.tapGo(...q) : null; if (ok === null) line("I can only go to a spot on the floor I can see, between 8 cm and 3 m away."); }
      else lastTap = { at: now, x: e.clientX, y: e.clientY }; });
  }
  C.learnSpeed = () => {
    if (tricking || !over) return false;
    circleOff(); C.show(true); tricking = "speed"; const started = Date.now(), mt = mtk(), gear = C.gear;
    const stopped = () => C.stoppedAt >= started || mt !== mtk() || !C.driving;
    const fwd = {}, back = {}; let why = "";
    // one burst: throttle t for ms, then stop. Toward the wall it keeps a quick eye on the plates and stops short.
    const burst = async (t, ms) => { const t0 = Date.now();
      while (Date.now() - t0 < ms && !stopped()) { await post("drive", { t, s: 0, ms: HOLD }); await pause(150);
        if (t > 0) { const p = plates(true); if (p && p.cm < 35) break; } }
      await post("stop"); return Date.now() - t0; };
    (async () => {
      if (!(await camReady())) { why = "no picture"; return line("I can't get the car's picture right now."); }
      let z = await plateCm();
      if (z == null) { why = "plates not in view"; return line("I can't see the two plates on the wall. Point me straight at them, a couple of tiles away, and ask again."); }
      note(`speed: the plates are ${Math.round(z)} cm away; learning at speed ${gear}`);
      line("Learning how fast I go. Keep the way in front of me clear.");
      let guess = 0, prevT = 0.3;                        // cm a second at the last throttle, to keep the next burst short of the wall
      for (const t of [0.3, 0.5, 0.7, 1]) {
        // room to work: back up if it's close, come in if the plates are getting small
        for (let k = 0; k < 4 && !stopped() && z != null && (z < 75 || z > 160); k++) { await burst(z < 75 ? -0.4 : 0.4, 400); z = await plateCm(); }
        if (stopped() || z == null) break;
        const room = z - 45, ms = Math.round(Math.max(250, Math.min(700, guess ? room / (guess * t / prevT * 1.3) * 1000 : 500)));
        const a = z, took = await burst(t, ms), b = await plateCm(); if (b == null || stopped()) { z = b; break; }
        const pc = Math.round(t * 100); fwd[pc] = Math.round((a - b) / took * 1000);
        const took2 = await burst(-t, ms), c = await plateCm(); z = c; if (c == null) break;
        back[pc] = Math.round((c - b) / took2 * 1000);
        note(`speed: throttle ${Math.round(t * 100)}%: forward ${a - b > 0 ? Math.round(a - b) : 0} cm in ${took} ms (${fwd[pc]} cm/s), back ${Math.round(c - b)} cm in ${took2} ms (${back[pc]} cm/s)`);
        guess = Math.max(fwd[pc], 10); prevT = t;
      }
      if (z == null && !stopped()) why = "lost sight of the plates";
    })().catch(() => {}).finally(async () => {
      tricking = null; await post("stop");
      const n = Object.keys(fwd).length;
      if (!n) { if (why === "lost sight of the plates") line("I lost sight of the plates before I learned anything. Straighten me up facing them and try again."); return; }
      speeds[gear] = { at: Date.now(), fwd: { ...speeds[gear]?.fwd, ...fwd }, back: { ...speeds[gear]?.back, ...back } };   // (a run cut short keeps what an earlier one learned for the rest)
      fetch("/api/files", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: "car-speed.json", content: JSON.stringify(speeds) }) }).catch(() => {});
      const lo = Object.keys(fwd)[0], hi = Object.keys(fwd).at(-1);
      note(`speed: learned at speed ${gear}: forward ${JSON.stringify(fwd)}, back ${JSON.stringify(back)} (cm a second, by throttle %)${why ? "; ended early: " + why : ""}`);
      line(`Done. At speed ${gear}, a light touch takes me about ${fwd[lo]} centimetres a second` + (hi !== lo ? `, and full throttle about ${fwd[hi]}` : "") + (back[hi] != null ? `. Backing up at full throttle, about ${back[hi]}.` : ".") + (why ? " I lost sight of the plates partway, so that's all I got this time." : ""));
    });
    return true;
  };
  // ---- learning its speed on the tiles (Darkly's idea, Oct 22): the floor is square tiles in two colours, about 30.5
  //      cm (12 in) a side. Parked, the line where one tile meets the next shows as a sharp change from one row of the
  //      picture to the next, and its row says how far off it is (the same floor ruler as the floor check). Which colour
  //      is on the near side of it says which line it is of each pair, so where the car stands is known to within two
  //      tiles. She drives one, two and three tiles at each throttle, forward and back, and measures where she ended up:
  //      the 1-2-3 runs split how long the car takes to get going from how fast it then goes. ----
  const TILE = 30.5;
  // d: RGBA w x h (parked, full size). The tile lines across the middle of the next half metre, nearest first:
  // { cm, light } (light: the near side is the lighter tile), plus the gap between the two nearest when two show.
  C.floorLines = (d, w, h) => {
    const yh = FLOOR.yh * h, rowAt = cm => yh + FLOOR.k * h / cm, x0 = Math.floor(w * 0.42), x1 = Math.ceil(w * 0.58);
    const L = (x, y) => { const i = (y * w + x) * 4; return d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; };
    const row = y => { let s = 0; for (let x = x0; x < x1; x++) s += L(x, y); return s / (x1 - x0); };
    const top = Math.ceil(rowAt(90)), k = Math.max(1, Math.round(h / 180)), g = new Float32Array(h), m = new Float32Array(h);
    for (let y = top; y < h; y++) m[y] = row(y);
    for (let y = top + k; y < h - k; y++) { let s = 0; for (let x = x0; x < x1; x++) s += Math.abs(L(x, y + k) - L(x, y - k)); g[y] = s / (x1 - x0); }
    const v = [...g.slice(top + k, h - k)].sort((a, b) => a - b), med = v[v.length >> 1] || 0, out = [], r = 3 * k;
    for (let y = h - 1 - k - 2 * r; y > top + k + r; y--) {
      if (g[y] < Math.max(8, med * 3)) continue;
      let peak = true; for (let j = -r; j <= r; j++) if (g[y + j] > g[y]) { peak = false; break; } if (!peak) continue;
      let near = 0, far = 0; for (let j = r; j < 3 * r; j++) { near += m[Math.min(h - 1, y + j)]; far += m[y - j]; }
      const cm = FLOOR.k * h / (y - yh); if (cm >= 6 && cm <= 60) out.push({ cm: Math.round(cm * 10) / 10, light: near > far });
      y -= r;
    }
    return { lines: out, gap: out.length >= 2 ? Math.round((out[1].cm - out[0].cm) * 10) / 10 : 0 };
  };
  // how far it moved (cm, minus is back) between two parked looks at the nearest line, given a rough guess: the
  // distance is only known to the nearest two tiles, so the guess picks which
  C.tileMoved = (a, b, guess, tile = TILE) => {
    let m = a.cm - b.cm + (a.light === b.light ? 0 : tile);
    m -= Math.round((m - guess) / (2 * tile)) * 2 * tile;
    return Math.round(m * 10) / 10;
  };
  // cm = v (cm/s) x (ms - lag): from runs of different lengths at one throttle, how fast it goes once going and how
  // long it takes to get there
  C.fitRuns = runs => {
    const ok = runs.filter(p => p.cm > 0 && p.ms > 0);
    if (!ok.length) return null;
    if (ok.length === 1 || new Set(ok.map(p => Math.round(p.ms / 50))).size === 1) { const lag = 150, p = ok[0]; return { v: Math.round(p.cm / Math.max(100, p.ms - lag) * 1000), lag }; }
    const n = ok.length, mx = ok.reduce((s, p) => s + p.ms, 0) / n, my = ok.reduce((s, p) => s + p.cm, 0) / n;
    const sl = ok.reduce((s, p) => s + (p.ms - mx) * (p.cm - my), 0) / ok.reduce((s, p) => s + (p.ms - mx) ** 2, 0);
    if (!(sl > 0)) return null;
    return { v: Math.round(sl * 1000), lag: Math.round(Math.max(0, Math.min(800, mx - my / sl))) };
  };
  const linesNow = () => { try { const c = flat(); if (!c) return null; return C.floorLines(c.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data, c.width, c.height); } catch { return null; } };
  // parked: a moment to settle, then three looks; the nearest line two of them agree on (within 2 cm)
  const tileSpot = async () => { await pause(700); const got = [], gaps = [];
    for (let i = 0; i < 3; i++) { const r = C.fakeLines ? C.fakeLines() : linesNow(); if (r?.lines.length) { got.push(r.lines[0]); if (r.gap) gaps.push(r.gap); } await pause(120); }
    for (const a of got) { const agree = got.filter(b => Math.abs(b.cm - a.cm) <= 2 && b.light === a.light); if (agree.length >= 2) return { cm: agree.reduce((s, b) => s + b.cm, 0) / agree.length, light: a.light, gaps }; }
    return null; };
  const msFor = (cm, t, gear = C.gear) => { const v = C.speedOf(t, gear) || 20, lag = speeds[gear]?.lag?.[t < 0 ? "back" : "fwd"]?.[Math.round(Math.abs(t) * 100)] ?? 150;
    return Math.round(Math.max(150, Math.min(6000, cm / v * 1000 + lag))); };
  // ---- the room as a compass (Oct 22). The floor's lines didn't work: down at 4 cm the shiny tiles mirror the room,
  //      and his line-ups ended further off than they started. So she watches the room instead: when the car turns,
  //      everything above the floor slides sideways across the picture, about 2.7 pixels a degree (in a picture 320
  //      wide). Each picture is matched against a kept one (a fresh one is kept once it's slid a way), so small errors
  //      don't pile up frame by frame. Only runs while something needs it. ----
  // (the room row laid out by angle through the lens: for each of its steps, which column of a w x h picture looks
  //  that way, along the middle of the rows it reads (26% down). Worked out once per picture size)
  const rowMap = new Map(), roomMap = (w, h) => { const key = w + "x" + h; let m = rowMap.get(key); if (m) return m;
    const ang = new Float64Array(w); for (let x = 0; x < w; x++) ang[x] = C.lensAngle(x + 0.5, h * 0.26, w, h);
    const half = Math.min(-ang[0], ang[w - 1]), src = new Float32Array(w);
    for (let k = 0, x = 0; k < w; k++) { const a = -half + (k + 0.5) * 2 * half / w; while (x < w - 2 && ang[x + 1] < a) x++; src[k] = x + (a - ang[x]) / (ang[x + 1] - ang[x]); }
    m = { src, half }; rowMap.set(key, m); return m; };
  const YW = 320, pxdeg = () => YW / (2 * roomMap(YW, 180).half);   // (steps of the room row a degree: its width over the angle it covers, from the chart photos)
  C.pxdeg = pxdeg;
  const yaw = { on: 0, deg: 0, ref: null, refDeg: 0, shift: 0, v: 0, score: 0, at: 0, good: 0, bad: 0, cv: null, cx: null, stats: { frames: 0, good: 0, sum: 0, low: 0, unclear: 0, spread: 0, blank: 0, rekeys: 0, cuts: 0 } };
  // a picture's room as one row: how much edge each column has above the floor (8% to 44% down; the horizon is at
  // 48%, so the floor's reflections stay out), as the size of the change from one column to the next, which doesn't
  // care how bright the room is; scaled to compare fairly
  C.roomRow = (d, w, h) => {
    const y0 = Math.floor(h * 0.08), y1 = Math.floor(h * 0.44), q = new Float32Array(w);
    for (let y = y0; y < y1; y++) { let prev = 0; for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, L = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; if (x) q[x] += Math.abs(L - prev); prev = L; } }
    q[0] = q[1];
    // (softened over a few columns: edges land a pixel or two apart from one picture to the next, and spikes that
    //  miss each other by a pixel don't match at all)
    const sm = new Float32Array(w); for (let x = 0; x < w; x++) { let t = 0, n = 0; for (let k = Math.max(0, x - 3); k <= Math.min(w - 1, x + 3); k++) { t += q[k]; n++; } sm[x] = t / n; }
    // (laid out by angle rather than by pixel: this lens squeezes the sides, so a turn moves things near the edges less
    //  far across the picture than things in the middle, but by angle everything moves the same)
    const { src } = roomMap(w, h); for (let k = 0; k < w; k++) { const x = src[k], x0 = Math.max(0, Math.min(w - 2, Math.floor(x))), t = Math.max(0, Math.min(1, x - x0)); q[k] = sm[x0] * (1 - t) + sm[x0 + 1] * t; }
    let m = 0, v = 0; for (let x = 0; x < w; x++) m += q[x]; m /= w;
    for (let x = 0; x < w; x++) { q[x] -= m; v += q[x] * q[x]; }
    v = Math.sqrt(v / w); if (v < 1e-6 || m < (y1 - y0) * 1.5) return null;   // (a blank wall or the dark: nothing to go by)
    for (let x = 0; x < w; x++) q[x] /= v; return q;
  };
  // how far b has slid from a (pixels; plus: things moved left, so the car turned right), looking at b's columns x0 to
  // x1, searching around guess, and how well they match (0 to 1). At least half of those columns have to overlap.
  C.roomShift = (a, b, guess = 0, span = 40, x0 = 0, x1 = b.length, minOver = 0.5) => {
    const w = a.length, sc = new Map(); let best = -2, bs = 0;
    for (let s0 = Math.round(guess) - span; s0 <= Math.round(guess) + span; s0++) {
      const lo = Math.max(x0, -s0), hi = Math.min(x1, w - s0); if (hi - lo < (x1 - x0) * minOver) continue;
      let c = 0, aa = 0, bb = 0; for (let x = lo; x < hi; x++) { const u = a[x + s0], v = b[x]; c += u * v; aa += u * u; bb += v * v; }
      const r = c / Math.sqrt(aa * bb + 1e-9); sc.set(s0, r); if (r > best) { best = r; bs = s0; } }
    const l = sc.get(bs - 1), r = sc.get(bs + 1); let sub = 0;
    if (l != null && r != null) { const den = l - 2 * best + r; if (den < 0) sub = Math.max(-0.5, Math.min(0.5, 0.5 * (l - r) / den)); }
    // (a repeating thing, like blinds or a shelf, matches nearly as well a few pixels off: then it can't be trusted)
    let second = -2; for (const [k, v] of sc) if (Math.abs(k - bs) > 4 && v > second) second = v;
    return { px: bs + sub, score: Math.max(0, best), clear: best - second };
  };
  // the turn between two rows: the left and right halves each matched on their own. Driving forward spreads the
  // picture out from the middle (the halves slide opposite ways), turning slides both the same way: the turn is their
  // average. Null when they disagree by more than 12 pixels (something close going by) or match poorly.
  C.roomTurn = (a, b, guess = 0, span = 40) => {
    const w = b.length, L = C.roomShift(a, b, guess, span, 0, w >> 1), R = C.roomShift(a, b, guess, span, w >> 1, w);
    const score = Math.min(L.score, R.score);
    const spreadBad = Math.abs(L.px - R.px) > 16;
    return { px: (L.px + R.px) / 2, spread: (R.px - L.px) / 2, score, spreadBad, ok: score >= 0.5 && Math.min(L.clear, R.clear) >= 0.06 && !spreadBad };
  };
  // (Oct 22, first try: it only looked at every sixth picture, about 4 a second, and a spin moved the room further
  //  between looks than it searched, so it counted 0 degrees in a whole circle. Now it looks at every picture while
  //  it's needed, expects the room to keep sliding the way it just was, and if a few looks fail it carries on at that
  //  rate rather than losing the turn.)
  function yawFrame(f) {
    if (!yaw.cv) { yaw.cv = document.createElement("canvas"); yaw.cx = yaw.cv.getContext("2d", { willReadFrequently: true }); }
    const w = YW, h = Math.round(YW * (f.displayHeight || f.height || 180) / (f.displayWidth || f.width || 320)) || 180;
    if (yaw.cv.width !== w || yaw.cv.height !== h) { yaw.cv.width = w; yaw.cv.height = h; }
    const x = yaw.cx; x.save(); if (cfg.flip) { x.translate(w, h); x.rotate(Math.PI); } x.drawImage(f, 0, 0, w, h); x.restore();
    const d = x.getImageData(0, 0, w, Math.ceil(h * 0.45)).data; yaw.img = { d, w, h }; yawStep(C.roomRow(d, w, h));
  }
  function yawStep(row) {
    const st = yaw.stats, k = pxdeg() * (speeds.pxScale || 1); st.frames++; if (yaw.at && Date.now() - yaw.at > 300 && st.frames > 1) st.cuts++; yaw.at = Date.now();
    // (a look it can't read carries the turn on at the rate it was going, but only while the wheels are turning. Oct 22:
    //  it carried on for as long as a plain wall filled the picture, so a stopped car facing a wall kept "turning")
    if (Date.now() > wheelsUntil) yaw.v = 0;
    if (!row) { yaw.score = 0; st.blank++; if (yaw.ref) { yaw.shift += yaw.v; yaw.deg = yaw.refDeg + yaw.shift / k; yaw.bad++; } return; } yaw.last = row; yaw.lastAt = yaw.at;
    if (!yaw.ref) { yaw.ref = row; yaw.refDeg = yaw.deg; yaw.shift = 0; yaw.v = 0; yaw.score = 1; return; }
    const sure = yaw.good > 1 && !yaw.bad, m = C.roomTurn(yaw.ref, row, yaw.shift + yaw.v, sure ? 30 : 75); yaw.score = m.ok ? m.score : 0;   // (wide search until it knows how fast it's turning)
    if (!m.ok) { st[m.score < 0.5 ? "low" : m.spreadBad ? "spread" : "unclear"]++;
      yaw.shift += yaw.v; yaw.deg = yaw.refDeg + yaw.shift / k;          // (carry on at the rate it was turning)
      if (++yaw.bad > 4 || Math.abs(yaw.shift) > 60) { yaw.ref = row; yaw.refDeg = yaw.deg; yaw.shift = 0; yaw.bad = 0; yaw.v *= 0.5; st.rekeys++; }
      return; }
    st.good++; st.sum += m.score;
    yaw.v = yaw.bad ? yaw.v : m.px - yaw.shift; yaw.bad = 0; yaw.good++; yaw.shift = m.px; yaw.deg = yaw.refDeg + m.px / k;
    // (slid most of the way out of the overlap a match needs: keep this one instead. Oct 22: it re-keyed every 18 steps,
    //  about 5 degrees, and every re-key adds a little error; now a turn of up to about 15 degrees keeps one keyframe)
    if (Math.abs(m.px) > 60) { yaw.ref = row; yaw.refDeg = yaw.deg; yaw.shift = 0; st.rekeys++; }
  }
  C.yawFeed = { start: () => { yaw.on = 0; yawStart(); yaw.deg = 0; }, step: (row, rolling = true) => { if (rolling) wheelsUntil = Date.now() + 1000; else wheelsUntil = 0; yawStep(row); }, deg: () => yaw.deg, stop: () => yawStop() };   // (for the tests)
  const yawWords = () => { const s2 = yaw.stats; return `room compass: ${s2.frames} looks, ${s2.good} good${s2.good ? ` (match ${(s2.sum / s2.good).toFixed(2)})` : ""}, ${s2.low} poor, ${s2.unclear} unclear, ${s2.spread} halves disagreed, ${s2.blank} too plain, ${s2.rekeys} re-keys, ${s2.cuts} picture cut-outs`; };
  const yawStart = () => { if (!yaw.on++) { yaw.ref = null; yaw.good = 0; yaw.bad = 0; yaw.v = 0; yaw.stats = { frames: 0, good: 0, sum: 0, low: 0, unclear: 0, spread: 0, blank: 0, rekeys: 0, cuts: 0 }; } };
  const yawStop = () => { yaw.on = Math.max(0, yaw.on - 1); };
  // waits for a fresh reading; true if the room can be read
  const yawSettle = async (ms = 400) => { await pause(ms); const t0 = Date.now(); while (Date.now() - yaw.at > 300 && Date.now() - t0 < 4000) await pause(50); return Date.now() - yaw.at < 600 && yaw.score >= 0.5; };   // (the car's picture cuts out now and then: up to 4 s for a fresh one)
  // drives at throttle t and steer s for ms. hold: keeps the heading it started with (Darkly, Oct 22: the tile edges
  // sometimes knock it crooked), steering back by what the turning test learned; how it went is in held (the most it
  // was off, in degrees, and its average steer)
  let held = null, cutOut = false, blockedAt = null, bubShare = 1;   // (blockedAt: the speed bubble stopped it, something that many cm ahead; bubShare: how much of the asked speed it allowed)
  const drive = async (t, s, ms, stopped, hold = false) => { const t0 = Date.now(); let st = s, worst = 0, sum = 0, n = 0; if (hold) yawStart(); const aim = yaw.deg;
    cutOut = false; const bubOn = cfg.bubble && t > 0 && tricking === "goto", stuckOn = cfg.stuck && tricking === "goto"; let got = 0, meant = 0, stillSince = 0; blockedAt = null; if (bubOn) { bub.v = bub.at = bub.until = 0; }
    try { while (Date.now() - t0 < ms && !stopped()) {
      // (the car's picture cuts out now and then: never more than 0.3 s driving blind while the compass is needed)
      if (yaw.on && Date.now() - yaw.at > 300 && Date.now() - t0 > 300) { cutOut = true; break; }
      if (hold) { if (yaw.score >= 0.5 && Date.now() - yaw.at < 400) { const err = yaw.deg - aim, r = C.turnRate(Math.abs(t), 1, err > 0 ? -1 : 1) || 60;
        worst = Math.max(worst, Math.abs(err)); st = Math.max(-0.7, Math.min(0.7, -Math.sign(t) * err / (0.6 * r))); } else st *= 0.5; sum += st; n++; }
      // (stuck: the picture hasn't moved for a second after it got going: something's in the way)
      if (stuckOn && Date.now() - t0 > 1200 && Date.now() - cam.lastAt < 400) { if (cam.motion < STILL) { stillSince ||= Date.now(); if (Date.now() - stillSince > 1000) { blockedAt = 0; note("going to a spot: stuck, the picture stopped moving"); break; } } else stillSince = 0; }
      // (the speed bubble: slowed, or the leg ends here with a burst of reverse, or at once if it's already crawling)
      let tt = t; if (bubOn) { const cm = C.clearAhead(), bb = bubbleBody({ t, s: 0, ms: HOLD }, Date.now(), cm, false);
        if (!bb || bb.stop) { blockedAt = cm; break; } if (bb.t < 0) { await post("drive", bb); await pause(bb.ms); blockedAt = cm; break; }
        tt = bb.t; got += tt; meant += t; }
      await post("drive", { t: tt, s: Math.round(st * 100) / 100, ms: Math.min(HOLD, Math.max(150, ms - (Date.now() - t0))) }); await pause(Math.min(150, Math.max(20, ms - (Date.now() - t0)))); }
    } finally { bubShare = meant ? got / meant : 1; await post("stop"); if (hold) { yawStop(); held = { worst: Math.round(worst * 10) / 10, steer: n ? Math.round(sum / n * 100) / 100 : 0 }; } }
    return Date.now() - t0; };
  const straight = (t, ms, stopped, hold = true) => drive(t, 0, ms, stopped, hold);
  const heldWords = () => held && held.worst ? ` (kept straight: off by up to ${held.worst}°, steering ${held.steer} on average)` : "";
  const saveSpeeds = () => fetch("/api/files", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: "car-speed.json", content: JSON.stringify(speeds) }) }).catch(() => {});
  // degrees a second it turns at throttle t (0 to 1, forward) with the wheel at sp (0 to 1) to one side (1 right, -1
  // left), from the turning test (the nearest steer and throttle it tried); 0 if never
  C.turnRate = (t, sp, side, gear = C.gear) => {
    const tab = speeds[gear]?.turn; if (!tab) return 0; let best = null, bd = 9;
    for (const k of Object.keys(tab)) { if (k === "at") continue; const [a, b] = k.split("/").map(n => +n / 100), e = tab[k][side > 0 ? "R" : "L"] || tab[k][side > 0 ? "L" : "R"];
      if (!e?.v) continue; const dd = Math.abs(a - t) + Math.abs(b - sp) * 2; if (dd < bd) { bd = dd; best = e.v * Math.min(1, sp / b); } }
    return best || 0;
  };
  // turns back to a heading (yaw.deg is counted from when the compass started): a nudge forward with the wheel one way,
  // then back with it the other way (both turn it the same way, and it ends about where it started), until it's within
  // 2 degrees. At 70%: 50% takes about 0.7 s to get rolling forward but only 0.2 s back. Says how far off it ended.
  const faceTo = async (aim, stopped) => {
    let err = null, blind = 0;
    for (let k = 0; k < 10 && !stopped(); k++) {
      // (can't make out the room, facing a plain wall or too close to something (Oct 22, it gave up there): a short
      //  nudge the way it was heading, up to three times, and look again)
      if (!(await yawSettle(250))) { if (++blind > 3) return null; const side = err != null && err > 0 ? -1 : 1;
        await drive(0.7, side, Math.round((speeds[C.gear]?.lag?.fwd?.[70] ?? 350) + 250), stopped); await pause(150);
        await drive(-0.7, -side, Math.round((speeds[C.gear]?.lag?.back?.[70] ?? 250) + 250), stopped); continue; }
      err = yaw.deg - aim; if (Math.abs(err) < 2) break;
      const side = err > 0 ? -1 : 1, r = C.turnRate(0.7, 1, side) || 60, lf = speeds[C.gear]?.lag?.fwd?.[70] ?? 350, lb = speeds[C.gear]?.lag?.back?.[70] ?? 250;
      const turn = Math.min(60, Math.abs(err)) / 2 / r * 1000;
      await drive(0.7, side, Math.round(Math.min(1200, turn + lf)), stopped); await pause(150); await drive(-0.7, -side, Math.round(Math.min(1200, turn + lb)), stopped);
    }
    return err == null ? null : Math.round(err * 10) / 10;
  };
  // ---- stop and look (Darkly, Oct 22: "turn and then wait a second to take a picture or two before it can trust the
  // reading"). Counting while moving over-counted (the same circle read 345 to 1133 degrees), but parked pictures,
  // each compared straight with the one from before the move, read true. So turns are measured parked.
  // the turn between two parked pictures, whole row against whole row (a third of it has to overlap, so up to about 25
  // degrees at a time): steps (plus right), how well they match, and whether it can be trusted
  C.parkedTurn = (a, b, guess = 0, span = 200) => { if (!a || !b) return null; const m = C.roomShift(a, b, guess, span, 0, b.length, 0.33);
    return { px: m.px, score: m.score, ok: m.score >= 0.6 && m.clear >= 0.05 }; };
  const stepsPerDeg = () => pxdeg() * (speeds.pxScale || 1);
  // the same, but when the whole-row match can't be trusted, searched only near where the move should have left it
  // (within 12 degrees, or the size of the move, either side). Oct 22: two look-alike bottles along his wall matched
  // nearly as well one bottle off, so a still look was thrown out; and a basket close by moves differently from the
  // room behind it as the car swings round, so a true match came out a little weaker there (0.57 against 0.6)
  C.parkedNear = (a, b, guess = 0) => { const m = C.parkedTurn(a, b, guess); if (!m || m.ok) return m;
    const n = C.roomShift(a, b, guess, Math.round(Math.max(12 * stepsPerDeg(), Math.abs(guess))), 0, b.length, 0.33);
    if (n.score >= 0.55 && n.clear >= 0.05) return { px: n.px, score: n.score, ok: true, near: true };
    // (still two near-equal answers, like two bottles side by side (Oct 22 11:24): of the best few peaks within 8
    //  degrees of where the move should have left it, the one nearest that)
    const k = stepsPerDeg(), w = Math.round(8 * k), sc = [];
    for (let s0 = Math.round(guess) - w - 1; s0 <= Math.round(guess) + w + 1; s0++) sc.push([s0, C.roomShift(a, b, s0, 0, 0, b.length, 0.33).score]);
    const peaks = sc.filter((p, i) => i > 0 && i < sc.length - 1 && p[1] >= sc[i - 1][1] && p[1] >= sc[i + 1][1]), top = Math.max(0, ...peaks.map(p => p[1]));
    const pick = peaks.filter(p => p[1] >= Math.max(0.75, top - 0.05)).sort((x, y) => Math.abs(x[0] - guess) - Math.abs(y[0] - guess))[0];
    return pick ? { px: pick[0], score: pick[1], ok: true, near: "nearest" } : m; };
  // parked: waits for the car to stop rocking, then five looks over about half a second, each compared with the
  // picture from before (ref); the middle reading if at least three agree within a degree, else two more tries.
  // Without ref, just a still picture. Says { row, px, score } or null (no picture, or the looks don't agree).
  let lookWhy = "";   // (why the last parked look failed, for the notes)
  const lookParked = async (ref, guess = 0) => {
    for (let tries = 0; tries < 3; tries++) {
      await pause(tries ? 300 : 800); const got = []; let seen = 0; const t0 = Date.now();
      while (got.length < 5 && Date.now() - t0 < 4000) { await pause(70); if (yaw.lastAt > seen && yaw.lastAt === yaw.at) { seen = yaw.lastAt; got.push(yaw.last); } }
      if (!got.length) { lookWhy = "no readable picture"; continue; }
      if (!ref) return { row: got.at(-1), px: 0, score: 1 };
      const all = got.map(row => ({ row, ...C.parkedNear(ref, row, guess) })), r = all.filter(x => x.ok).sort((x, y) => x.px - y.px);
      const k = stepsPerDeg(), best = Math.max(...all.map(x => x.score || 0));
      if (r.length < 3) { lookWhy = `${r.length} of ${got.length} looks matched (best ${best.toFixed(2)}${r.length ? `, at ${r.map(x => Math.round(x.px / k)).join("/")}°` : ""}; expected about ${Math.round(guess / k)}°)`; continue; }
      const mid = r[r.length >> 1], agree = r.filter(x => Math.abs(x.px - mid.px) <= k);
      if (agree.length >= 3) return { row: mid.row, px: mid.px, score: mid.score };
      lookWhy = `the looks disagreed (${r.map(x => Math.round(x.px / k * 10) / 10).join(", ")}°; expected about ${Math.round(guess / k)}°)`;
    }
    return null;
  };
  // one pulse at full throttle with the wheel all the way over, forward (wheel to side) or back (wheel the other way):
  // both turn it toward side, and taking turns forward and back it stays about where it is. (Full throttle, not 70%:
  // the short pulses sat right on 70%'s third of a second before it moves, Oct 22.)
  // (the phone tells the car what to do in packets 50 ms apart, the first one at once, so a pulse really lasts a
  //  whole number of packets: the other thread's fit of Oct 22 11:56, about 9 degrees a packet at full lock, with 3
  //  packets 13 degrees and 4 about 23. So pulses are asked for as n packets, 25 ms short of the next one)
  const packets = ms => Math.max(1, Math.round((ms + 25) / 50)) * 50 - 25;
  const pulse = (fwd, side, ms, stopped) => drive(fwd ? 1 : -1, fwd ? side : -side, Math.round(ms), stopped);
  const pulseLag = fwd => speeds[C.gear]?.lag?.[fwd ? "fwd" : "back"]?.[100] ?? (fwd ? 160 : 220);
  // ms for a pulse to turn deg degrees, from the fit the stepped circle learned (or k = 1.3 degrees a cm at full lock)
  const pulseMs = (fwd, deg) => { const t = speeds[C.gear]?.turn?.step, f = t?.packets ? t[fwd ? "fwd" : "back"] : null, v = f?.v || 200, lag = f?.lag ?? 60;   // (until it has its own fit: Oct 22, 140 ms turned it about 7 degrees and 215 ms about 16)
    return packets(Math.max(lag + 10, Math.min(1500, lag + Math.abs(deg) / v * 1000))); };
  // how far one pulse of n whole packets turns it at full lock, forward or back: a table, not a line (the other thread's
  // fit of the Oct 22 12:38 run: 2 packets about 5 degrees, 3 about 11, 4 about 21, 5 about 28 to 31, each side alike
  // within a degree; the steering still speeds up through the first packets, so no straight line fits). It starts from
  // those and every parked look at a full-lock pulse adds to it (the last 7 of each, the middle one counts).
  const PK0 = { 2: 5.5, 3: 11, 4: 20.7, 5: 29 };
  C.pkDeg = (fwd, n) => { const a = speeds[C.gear]?.turn?.pk?.[fwd ? "fwd" : "back"]?.[n]; if (a?.length) { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; } return PK0[n] ?? null; };
  C.pkLearn = (fwd, ms, deg) => { const n = Math.round((ms + 25) / 50); if (n < 1 || n > 8 || !(deg > 0) || deg > 60) return;
    const t = ((speeds[C.gear] ||= {}).turn ||= {}), d = ((t.pk ||= {})[fwd ? "fwd" : "back"] ||= {}); d[n] = [...(d[n] || []), Math.round(deg * 10) / 10].slice(-7); };
  // the pulse (whole packets) whose usual turn is nearest deg degrees: { n, ms, deg }
  C.pkFor = (fwd, deg, most = 8) => { let best = null; for (let n = 2; n <= most; n++) { const d = C.pkDeg(fwd, n); if (d == null) continue; const e = Math.abs(d - Math.abs(deg)); if (!best || e < best.e) best = { n, ms: n * 50 - 25, deg: d, e }; } return best; };
  // the circle by counting steps: the same small turn again and again, parked and looked at after each, until the view
  // matches the first still picture. Then the steps' readings add up to exactly 360 degrees, which gives the compass
  // scale with no lens guesswork (the other thread's idea). A match counts only if the next step matches the first
  // step's view too, so a hallway that looks alike both ways can't pass for a circle. step() makes one turn and says
  // the new parked look against the last one ({ row, px }), or null. Says { steps, px } (steps a full circle) or null.
  C.circleBySteps = async (start, step, stopped, most = 90) => {
    const views = [start], tot = [0]; let cand = null;
    for (let i = 1; i <= most && !stopped(); i++) {
      const r = await step(i); if (!r) return null;
      views.push(r.row); tot.push(tot[i - 1] + r.px);
      if (cand) { const d = C.parkedTurn(views[1], r.row, 0, 120), circ = d?.ok ? tot[i] - tot[1] - d.px : null;
        if (circ != null && Math.abs(circ - cand.px) < 3 * stepsPerDeg()) return { steps: i - 1, px: (circ + cand.px) / 2 };
        cand = null; }
      // (only near where a circle should be by the lens: Oct 22 it took a view about 150 degrees round for the start)
      // (Oct 22 11:24, the lens back at the ruler's 0.48: room left either side, since the real one may differ; and it
      //  stops after two and a half circles' worth)
      const full = 360 * pxdeg(); if (Math.abs(tot[i]) > 2.5 * full) return null;
      if (Math.abs(tot[i]) > 0.4 * full) { const c = C.parkedTurn(start, r.row, 0, 120); const circ = c?.ok ? tot[i] - c.px : null;
        if (circ != null && Math.abs(circ) > 0.5 * full && Math.abs(circ) < 2 * full) cand = { px: circ }; }
    }
    return null;
  };
  // turns deg degrees (plus right) in parked steps, forward and back by turns so it stays put, each step looked at
  // parked. Steps come from the packet table: 4 packets (about 20 degrees) while more than that is left, then the one
  // nearest what's left (the other thread's plan, Oct 22: within about 2.5 degrees). It stops when what's left is under
  // half the smallest step. Says how far off it ended (degrees), the last parked look and how many steps it had to
  // count as their usual turn, or null if it lost the room.
  // (Oct 22 13:44: with 5-packet steps (about 30 degrees) the full circle lost the room after its third step and the
  //  car ended facing the wrong way. 4-packet steps are the size the stepped circle closed with. A look that can't be
  //  read is tried again, and up to 3 steps a turn are counted as what the table says, like the circle does. A turn
  //  far off what the table says isn't added to it: it's more likely a look that matched the wrong place.)
  const turnParked = async (deg, stopped, from = null) => {
    let prev = from || await lookParked(null); if (!prev) return null; let done = 0, fwd = true, guessed = 0;
    for (let i = 0; i < 40 && !stopped(); i++) {
      const left = deg - done; if (Math.abs(left) < Math.max(1.5, (C.pkDeg(fwd, 2) || 5) / 2)) break;
      const side = left > 0 ? 1 : -1, p = C.pkFor(fwd, Math.min(Math.abs(left), C.pkDeg(fwd, 4) || 20), 4);
      await pulse(fwd, side, p.ms, stopped);
      let r = await lookParked(prev.row, side * p.deg * stepsPerDeg());
      if (!r && !stopped()) { await pause(1500); r = await lookParked(prev.row, side * p.deg * stepsPerDeg()); }
      if (!r) { if (guessed >= 3 || stopped()) return null; const still = await lookParked(null); if (!still) return null;
        guessed++; done += side * p.deg; prev = still; fwd = !fwd; continue; }
      const turned = r.px / stepsPerDeg(), t = side * turned; if (t > 0.5 * p.deg && t < 1.8 * p.deg) C.pkLearn(fwd, p.ms, t); fwd = !fwd;
      done += turned; prev = r;
    }
    saveSpeeds();
    return { off: Math.round((done - deg) * 10) / 10, last: prev, guessed };
  };
  // turns to face the way a still picture faced (within about 25 degrees of it), parked
  const faceView = async (ref, stopped, guessDeg = 0) => { const now = await lookParked(ref, guessDeg * stepsPerDeg()) || (guessDeg ? await lookParked(ref) : null); if (!now) return null; const off = now.px / stepsPerDeg();
    if (Math.abs(off) < 1.5) return 0; const r = await turnParked(-off, stopped, now); return r ? r.off : null; };
  // the turning test (Darkly, Oct 22, and the other thread's test ladder): everything measured parked.
  //   1. the circle by counting steps: the compass scale and how far each pulse turns it
  //   2. building up: 5, 10, 15, 20 degrees with the wheel all the way and half over, each side, aimed from what's
  //      learned so far, each backed out with the same pulse and looked at again
  //   3. a full circle in steps, judged by the view from the start
  //   4. there and back: half turn, 91 cm, half turn, 91 cm, judged by the view from the start
  C.turnTest = () => {
    if (tricking || !over) return false;
    circleOff(); C.show(true); tricking = "turns"; const started = Date.now(), mt = mtk(), gear = C.gear;
    const stopped = () => C.stoppedAt >= started || mt !== mtk() || !C.driving;
    const aims = [], checks = {}; let why = "", runs = 0, refaced = 0; yawStart();
    (async () => {
      if (!(await camReady())) { why = "no picture"; return line("I can't get the car's picture right now."); }
      line("Learning how I turn, a little at a time: I stop and look after every move. Give me about a metre of room all round.");
      // (the lens from his chart photos, Oct 22: before that it was guessed as a straight lens, from the floor ruler, from
      //  pairs of still pictures (0.4 to 1.2) and from the circles (0.40 to 0.48), and none of them fitted the whole width)
      note(`ladder: seeing by the lens from the chart photos, ${Math.round(2 * roomMap(YW, 180).half)}° across, compass scale ${speeds.pxScale || "not measured yet"}`);
      let home = await lookParked(null);
      // (turns back to face the start; if the start view can't be found (Oct 22 12:07: after 20 circle steps the car had
      //  moved, and the view from the start matched 0.56), the way it faces now becomes the start and the test goes on)
      const reface = async (guessDeg = 0) => { if (await faceView(home.row, stopped, guessDeg) != null) return true; if (stopped()) return false;
        const now = await lookParked(null); if (!now) return false; home = now; refaced++; return true; };
      if (!home || !C.parkedTurn(home.row, home.row)?.ok) { why = "can't read the room"; return line("I can't make out enough of the room to steer by. Point me where I can see furniture or walls, not under something, and ask again."); }
      // 1. the stepped circle, full lock, aiming for about 60 compass steps a turn (17 degrees at scale 1); each pulse's length is adjusted from
      //    the last one forward or back, and kept with what it turned (in steps for now; degrees once it's closed)
      // (the circle is the calibration: once two circles have agreed on the lens and the scale is kept, it's skipped,
      //  and the test goes straight to the aimed turns. Oct 22 12:15: with that already known, two more circles each
      //  failed on a third unreadable look after 15 and 20 steps, and the aimed turns never ran)
      // (a fit from before pulses came in whole packets (v1.58) is replaced by the packet one: 3 packets about 13 degrees,
      //  4 about 23, so 200 degrees a second after 60 ms)
      const st0 = speeds[gear]?.turn?.step, pk = st0?.packets ? null : { v: 200, lag: 60 };
      let fitF = pk || st0?.fwd || null, fitB = pk || st0?.back || null;
      const calibrated = speeds.pxScale && Date.now() - (speeds[gear]?.turn?.step?.at || 0) < 7 * 864e5;
      if (calibrated) note(`ladder: circle skipped, already measured (compass scale ${speeds.pxScale}); aimed turns start from the last pulse fit and then fit their own`);
      else {
        const runsF = [], runsB = []; let prev = home, fwd = true;   // (Oct 22: 140 ms at full lock already turned it about 15 degrees)
        // (two fixed pulse lengths, each used forward and back, rather than one that changed every step: the other
        //  thread's review, Oct 22. Two lengths give a fit; the guess for each look is what that pulse turned before)
        const PULSES = [125, 175], did = { 125: [], 175: [] }; let n = 0, guessed = 0, guessWhy = "";
        const circle = await C.circleBySteps(home.row, async () => {
          const f = fwd, ms = PULSES[(n++ >> 1) % 2]; await pulse(f, 1, ms, stopped); runs++; fwd = !fwd;
          const seen = did[ms], guess = seen.length ? [...seen].sort((x, y) => x - y)[seen.length >> 1] : (ms === 125 ? 13 : 23) * stepsPerDeg();
          let r = await lookParked(prev.row, guess);
          if (!r) { await pause(1500); r = await lookParked(prev.row, guess); }   // (once more, in case the picture was late)
          // (still no match: Oct 22 11:42 two runs got 4 and 11 steps round and then one look matched nothing (best 0.48
          //  and 0.66), which ended the circle. Up to two such steps are counted as what that pulse usually turns, a few
          //  degrees' error at most, and it carries on from a fresh still picture)
          if (!r && guessed < 3 && seen.length) { const still = await lookParked(null); if (still) { guessed++; guessWhy = lookWhy; r = { row: still.row, px: guess, score: 0 }; prev = r; return r; } }
          if (!r) return null; prev = r; seen.push(r.px);
          (f ? runsF : runsB).push({ ms, cm: Math.max(0, r.px) });
          return r; }, stopped);
        if (stopped()) return;
        // (no longer the end of the test: the lens is known from the chart photos, so the aimed turns go on at scale 1)
        if (!circle) { note(`ladder: stepped circle: couldn't find the start again after ${runs} steps${lookWhy ? ` (last look: ${lookWhy})` : ""}${guessed ? `; ${guessed} step${guessed > 1 ? "s" : ""} counted as the usual turn` : ""}; going on by the chart lens; ${yawWords()}`); line("I couldn't find where I started after going round, so I'll aim by the lens from your chart photos."); } else {
        const scale = circle.px / 360 / pxdeg(), okScale = scale > 0.6 && scale < 1.7;
        const toDeg = r => ({ ms: r.ms, cm: r.cm * 360 / circle.px });
        fitF = C.fitRuns(runsF.map(toDeg)); fitB = C.fitRuns(runsB.map(toDeg));
        if (okScale) { const last = [...(speeds.pxScales || []), scale].slice(-3); speeds.pxScales = last; speeds.pxScale = Math.round([...last].sort((x, y) => x - y)[last.length >> 1] * 1000) / 1000; }
        ((speeds[gear] ||= {}).turn ||= {}).step = { at: Date.now(), fwd: fitF, back: fitB, packets: 1 }; saveSpeeds();
        note(`ladder: stepped circle: ${runs} steps at full throttle, wheel all the way right, came round after ${circle.steps}+ steps = ${Math.round(circle.px)} compass steps a circle${guessed ? ` (${guessed} step${guessed > 1 ? "s" : ""} counted as the usual turn: ${guessWhy})` : ""}; compass scale ${Math.round(scale * 1000) / 1000}${okScale ? `, using ${speeds.pxScale}` : ", which looks wrong, not kept; going on at scale 1"}; a pulse turns ${fitF ? fitF.v + "°/s after " + fitF.lag + " ms" : "?"} forward, ${fitB ? fitB.v + "°/s after " + fitB.lag + " ms" : "?"} back; ${yawWords()}`);
        }
      }
      // 2. building up: open-loop pulses aimed from what's known, each looked at parked, backed out, looked at again
      if (!(await reface())) { why = `lost sight of the room: ${lookWhy}`; return; }
      for (const sp of [1, 0.5]) for (const side of [1, -1]) {
        const key = `100/${Math.round(sp * 100)}`, f = [];
        for (const aim of [5, 10, 15, 20]) {
          if (stopped() || why) break;
          // (from the circle's pulse fit until two of its own turns at different lengths give a better one; Oct 22 a single
          //  turn's fit assumed a 150 ms start and the next pulse turned 3 times too far)
          // (full lock aims from the packet table; half over keeps the fit, though it isn't steady: 4 packets turned 13 to 30 degrees)
          const own = f.length > 1 && new Set(f.map(p => p.ms)).size > 1 ? C.fitRuns(f) : null, v = own?.v || (fitF?.v || 120) * sp, lag = own?.lag ?? fitF?.lag ?? pulseLag(true), ms = sp === 1 ? C.pkFor(true, aim).ms : packets(Math.max(lag + 10, Math.min(1500, lag + aim / v * 1000)));
          const before = await lookParked(null); if (!before) { why = `lost sight of the room: ${lookWhy}`; break; }
          await drive(1, side * sp, ms, stopped); runs++;
          const after = await lookParked(before.row, side * aim * stepsPerDeg()); if (!after) { why = `lost sight of the room: ${lookWhy}`; break; }
          const turned = side * after.px / stepsPerDeg(); f.push({ ms, cm: Math.max(0, turned) }); if (sp === 1) C.pkLearn(true, ms, turned); if (f.length > 1) aims.push({ key, aim, off: turned - aim });
          await drive(-1, side * sp, ms, stopped); runs++;
          const back = await lookParked(before.row, 0), backTo = back ? Math.round(side * back.px / stepsPerDeg() * 10) / 10 : null;
          if (sp === 1 && backTo != null) C.pkLearn(false, ms, turned - backTo);
          note(`ladder: rung 1, throttle 100%, wheel ${Math.round(sp * 100)}% ${side > 0 ? "R" : "L"}, aimed ${aim}°, ${ms} ms (~${Math.round((C.speedOf(1) || 55) * Math.max(0, ms - lag) / 1000)} cm): turned ${Math.round(turned * 10) / 10}°, back to ${backTo ?? "?"}°; parked looks, match ${after.score.toFixed(2)}`);
          if (backTo == null || Math.abs(backTo) > 10) { if (!(await reface(backTo == null ? 0 : side * backTo))) { why = `lost sight of the room: ${lookWhy}`; break; } }
        }
        const ff = C.fitRuns(f); if (ff) { const t2 = speeds[gear].turn; t2[key] = { ...t2[key], [side > 0 ? "R" : "L"]: ff }; t2.at = Date.now(); saveSpeeds(); }
        if (stopped() || why) break;
      }
      if (stopped() || why) return;
      // 3. a full circle in parked steps, then 4. there and back, each judged by the still picture from the start
      line("Now checking: a full circle, then there and back. I need about a metre clear behind me.");
      if (!(await reface())) { why = `lost sight of the room: ${lookWhy}`; return; }
      let start = await lookParked(null); const c = await turnParked(360, stopped, start); if (stopped()) return;
      const cv = c ? await lookParked(start.row) : null; checks.circle = { off: c?.off, view: cv ? Math.round(cv.px / stepsPerDeg() * 10) / 10 : null };
      note(`ladder: rung 3, a full circle in parked steps: the steps add up to ${c ? c.off + "° off 360" + (c.guessed ? ` (${c.guessed} step${c.guessed > 1 ? "s" : ""} counted as the usual turn)` : "") : `? (lost the room: ${lookWhy})`}; the start picture says ${checks.circle.view ?? "?"}° off`);
      if (!c || stopped()) return;
      if (!(await reface())) { why = `lost sight of the room: ${lookWhy}`; return; }
      start = await lookParked(null); const legMs = msFor(91, 0.7, gear);
      const h1 = await turnParked(180, stopped, start); if (!h1 || stopped()) { why = why || `lost sight of the room: ${lookWhy}`; return; }
      await drive(0.7, 0, legMs, stopped); await pause(300);
      const h2 = await turnParked(180, stopped); if (!h2 || stopped()) { why = why || `lost sight of the room: ${lookWhy}`; return; }
      await drive(0.7, 0, legMs, stopped); const end = await lookParked(start.row);
      checks.back = end ? { deg: Math.round(end.px / stepsPerDeg() * 10) / 10, match: Math.round(end.score * 100) / 100 } : null;
      note(`ladder: rung 4, there and back (half turn, 91 cm at 70% (${legMs} ms), half turn, 91 cm): half turns ended ${h1.off}° and ${h2.off}° off; at the end the start picture says ${checks.back ? `${checks.back.deg}° off, match ${checks.back.match}` : "it isn't facing where it started, or can't tell"}`);
    })().catch(() => {}).finally(async () => {
      tricking = null; yawStop(); await post("stop");
      const avg = a => a.length ? Math.round(a.reduce((s2, x) => s2 + Math.abs(x.off), 0) / a.length * 10) / 10 : null, by = {};
      for (const x of aims) (by[x.key] ||= []).push(x);
      const pkLine = fwd => [2, 3, 4, 5, 6].map(n => { const a = speeds[gear]?.turn?.pk?.[fwd ? "fwd" : "back"]?.[n]; return a?.length ? `${n}: ${C.pkDeg(fwd, n)}° (${a.length})` : null; }).filter(Boolean).join(", ") || "nothing yet";
      note(`ladder: packet table at full lock, the middle of the last 7 turns: forward ${pkLine(true)}; back ${pkLine(false)}`); saveSpeeds();
      note(`ladder: rung 1, how close the aimed turns got: ${Object.keys(by).map(k => `${k}%: off by ${avg(by[k])}° on average (${by[k].map(x => `${x.aim}→${x.off > 0 ? "+" : ""}${Math.round(x.off * 10) / 10}`).join(", ")})`).join("; ") || "none aimed"}; ${runs} moves${refaced ? `; ${refaced} time${refaced > 1 ? "s" : ""} it couldn't find the start view and started again from where it faced` : ""}${why ? "; ended early: " + why : ""}; ${yawWords()}`);
      if (why && why !== "no picture" && why !== "can't read the room" && why !== "couldn't close the circle") line("I lost track of the room partway, so that's all I got.");
      else if (!why) { const all = avg(aims), c = checks.circle?.view, b = checks.back;
        line(`Done.${all != null ? ` My aimed turns were off by about ${all} degrees.` : ""}${c != null ? ` The full circle ended ${Math.abs(c)} degrees off.` : ""}${b ? ` There and back, I ended facing ${Math.abs(b.deg)} degrees off where I started.` : ""} How far am I from your tape?`); }
    });
    return true;
  };
  // a turn of deg degrees (plus right), in parked steps
  C.turnBy = deg => {
    if (tricking || !over) return false;
    circleOff(); C.show(true); tricking = "turn"; const started = Date.now(), mt = mtk(); yawStart();
    const stopped = () => C.stoppedAt >= started || mt !== mtk() || !C.driving;
    (async () => {
      if (!(await camReady())) return line("I can't get the car's picture right now.");
      const r = await turnParked(deg, stopped); if (!r) return line("I can't make out enough of the room to turn by.");
      if (Date.now() - pos.at > 10 * 60000) C.posReset(); pos.h = wrap(pos.h + deg + r.off); pos.at = Date.now();
      note(`turned ${deg}° in parked steps: ended ${r.off}° off`);
    })().catch(() => {}).finally(async () => { tricking = null; yawStop(); await post("stop"); });
    return true;
  };
  // ---- where she is, and going to a spot (Darkly, Oct 22: turning is close enough, on to smart control; the roadmap's
  //      step 2). She keeps a running position: x cm to the right of where she started, y cm ahead of it, and h, which
  //      way she faces (degrees, plus right of the way she first faced). Turns are measured parked by the room
  //      compass; straight runs come from the speed table, in legs of at most 50 cm with the compass holding the
  //      heading, and a parked look after each leg to catch any drift. (Parked turns rock forward and back by turns,
  //      so they're counted as not moving her.) A new start is taken when she's been still for 10 minutes. ----
  const pos = { x: 0, y: 0, h: 0, at: 0 };
  C.pos = () => ({ x: Math.round(pos.x), y: Math.round(pos.y), h: Math.round(pos.h) });
  C.posReset = () => Object.assign(pos, { x: 0, y: 0, h: 0, at: Date.now() });
  const wrap = d => ((d % 360) + 540) % 360 - 180;
  // a spot right cm to the right and ahead cm in front of her as she faces now, in start terms
  C.spotFrom = (right, ahead, p = pos) => { const r = p.h * Math.PI / 180; return { x: p.x + right * Math.cos(r) + ahead * Math.sin(r), y: p.y - right * Math.sin(r) + ahead * Math.cos(r) }; };
  // how to get there from p: turn this many degrees, then drive this many cm
  C.legTo = (x, y, p = pos) => { const dx = x - p.x, dy = y - p.y, cm = Math.hypot(dx, dy); return { turn: cm < 1 ? 0 : wrap(Math.atan2(dx, dy) * 180 / Math.PI - p.h), cm }; };
  const goRun = (label, target, faceAfter) => {
    if (tricking || !over) return false;
    if (Date.now() - pos.at > 10 * 60000) C.posReset();
    const tgt = target(); circleOff(); C.show(true); tricking = "goto"; const started = Date.now(), mt = mtk(); yawStart();
    const stopped = () => C.stoppedAt >= started || mt !== mtk() || !C.driving; let why = "";
    (async () => {
      if (!(await camReady())) { why = "no picture"; return line("I can't get the car's picture right now."); }
      for (let leg = 0; leg < 12 && !stopped(); leg++) {
        const g = C.legTo(tgt.x, tgt.y); if (g.cm < 8) break;
        if (Math.abs(g.turn) > 6) { const r = await turnParked(g.turn, stopped); if (!r) { why = `lost the room turning: ${lookWhy}`; break; } pos.h = wrap(pos.h + g.turn + r.off); pos.at = Date.now(); continue; }
        // (something seen on the floor ahead: only as far as the speed bubble's edge, and no further if it's that close)
        const ob = cfg.bubble ? C.obstacle() : null; if (ob != null && ob < 12) { why = `something in the way about ${Math.round(ob)} cm ahead`; break; }
        const cm = Math.min(50, g.cm, ob != null ? ob - 6 : 50), before = await lookParked(null);
        const ms = msFor(cm, 0.7), took = await drive(0.7, 0, ms, stopped, true); await pause(300); if (stopped()) break;
        // (slowed or stopped by the bubble: it went only part of the way)
        const went = blockedAt != null || bubShare < 0.99 ? cm * Math.min(1, took / ms) * bubShare : cm;
        const after = before ? await lookParked(before.row) : null, drift = after ? after.px / stepsPerDeg() : 0;
        pos.h = wrap(pos.h + drift / 2); const r = pos.h * Math.PI / 180; pos.x += went * Math.sin(r); pos.y += went * Math.cos(r); pos.h = wrap(pos.h + drift / 2); pos.at = Date.now();
        if (blockedAt != null) { why = blockedAt ? `something in the way about ${Math.round(blockedAt)} cm ahead` : "something in the way (stuck)"; break; }
      }
      if (!why && faceAfter != null && !stopped()) { const t = wrap(faceAfter - pos.h); if (Math.abs(t) > 6) { const r = await turnParked(t, stopped); if (r) pos.h = wrap(pos.h + t + r.off); } }
    })().catch(() => {}).finally(async () => {
      tricking = null; yawStop(); await post("stop"); const left = C.legTo(tgt.x, tgt.y);
      note(`${label}: aimed for ${Math.round(tgt.x)} cm right, ${Math.round(tgt.y)} cm ahead of the start; she thinks she's at ${C.pos().x}, ${C.pos().y}, facing ${C.pos().h}° (${Math.round(left.cm)} cm short)${why ? `; stopped: ${why}` : ""}`);
      if (why === "no picture") return;
      line(/^something/.test(why) ? "Something's in the way, so I stopped short." : why ? "I lost track of the room on the way, so I stopped." : `I'm there, as far as I can tell${left.cm >= 8 ? `, about ${Math.round(left.cm)} cm short` : ""}. How close am I?`);
    });
    return true;
  };
  C.goTo = (right, ahead) => goRun("go to a spot", () => C.spotFrom(right, ahead), null);
  // a spot in words: how far ahead and to the side, the pieces in any order, joined by and / then / commas; null if
  // anything else is in the sentence
  C.spotWords = (s, NUM = "(\\d+(?:\\.\\d+)?|a|an|one|two|three|four|five|six|half a)", UNIT = "(cm|centimet(?:er|re)s?|m|met(?:er|re)s?|feet|foot|ft|inch(?:es)?|in)") => {
    let m = s.match(/^(?:car,? )?(?:go|drive|move)(?: the car)?(?: to)?(?: a| the)?(?: spot| point)?\b(.*)$/); if (!m) return null; let rest = " " + m[1].replace(/,/g, " ") + " ";
    const n = w => ({ a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, "half a": 0.5 })[w] ?? parseFloat(w);
    const cm = (v, u) => Math.min(500, n(v) * (/^(?:m|met)/.test(u) ? 100 : /^(?:f|ft)/.test(u) ? 30.48 : /^in/.test(u) ? 2.54 : 1));
    let ahead = null, right = 0, x;
    if ((x = rest.match(new RegExp(` ${NUM} ${UNIT} (?:ahead|forwards?|in front) `))) || (x = rest.match(new RegExp(` (?:ahead|forwards?) ${NUM} ${UNIT} `)))) { ahead = cm(x[1], x[2]); rest = rest.replace(x[0], " "); }
    if ((x = rest.match(new RegExp(` ${NUM} ${UNIT} (?:to the )?(left|right) `)))) { right = cm(x[1], x[2]) * (x[3] === "left" ? -1 : 1); rest = rest.replace(x[0], " "); }
    else if ((x = rest.match(new RegExp(` (?:to the )?(left|right) ${NUM} ${UNIT} `)))) { right = cm(x[2], x[3]) * (x[1] === "left" ? -1 : 1); rest = rest.replace(x[0], " "); }
    if (ahead == null || rest.replace(/\b(?:and|then|go|turn|move|drive)\b/g, "").trim()) return null;
    return { ahead, right }; };
  C.goHome = () => goRun("back to the start", () => ({ x: 0, y: 0 }), 0);
  C.tileSpeed = () => {
    if (tricking || !over) return false;
    circleOff(); C.show(true); tricking = "tiles"; const started = Date.now(), mt = mtk(), gear = C.gear;
    const stopped = () => C.stoppedAt >= started || mt !== mtk() || !C.driving;
    const res = {}, tile = speeds.tile || TILE; let why = "", runs = 0, misses = 0; const gaps = [];
    (async () => {
      if (!(await camReady())) { why = "no picture"; return line("I can't get the car's picture right now."); }
      yawStart(); await yawSettle(300); const home = yaw.deg;
      let at = await tileSpot();
      if (!at) { why = "no tile line in view"; return line("I can't make out the tile lines. Point me straight along the tiles with about a metre clear in front, and ask again."); }
      note(`tile speed: nearest tile line ${Math.round(at.cm)} cm ahead; learning at speed ${gear}`);
      line("Learning my speed on the tiles. Keep about a metre in front of me clear.");
      for (const t of [0.3, 0.5, 0.7, 1]) {
        const pc = Math.round(t * 100), f = [], b = [];
        // first a short look-see each way (0.7 s): even flat out that's under 40 cm, too short to mistake one pair of
        // lines for the next, so it gives a first speed to judge the longer runs by
        for (const dir of [1, -1]) {
          if (stopped() || why) break;
          const took = await straight(t * dir, 700, stopped), now = await tileSpot(); runs++; if (stopped()) break;
          if (!now) { misses++; at = await tileSpot(); if (!at) { why = "lost the tile lines"; break; } continue; }
          const moved = C.tileMoved(at, now, dir * 18, tile); gaps.push(...now.gaps);
          (dir > 0 ? f : b).push({ ms: took, cm: moved * dir > 0 ? Math.abs(moved) : 0 });
          note(`tile speed: throttle ${pc}% ${dir > 0 ? "forward" : "back"}, a short ${took} ms: went ${moved * dir > 0 ? Math.round(Math.abs(moved)) : 0} cm${heldWords()}`);
          at = now;
        }
        for (const n of [1, 2, 3]) {
          if (why) break;
          for (const dir of [1, -1]) {
            if (stopped()) break;
            // what this throttle's own runs so far say (the old speed table can be far off: Oct 22 it said 70% was
            // half what it was, and the guess picked the wrong pair of lines for 2 and 3 tiles)
            const tt = t * dir, want = n * tile, est = C.fitRuns(dir > 0 ? f : b);
            const ms = est ? Math.round(Math.max(150, Math.min(6000, want / est.v * 1000 + est.lag))) : msFor(want, tt, gear), took = await straight(tt, ms, stopped);
            const v0 = est?.v || C.speedOf(tt, gear), guess = v0 ? Math.max(0, took - (est?.lag ?? 150)) * v0 / 1000 : want;
            const now = await tileSpot(); runs++;
            if (stopped()) break;
            if (!now) { misses++; at = await tileSpot(); if (!at) { why = "lost the tile lines"; break; } continue; }
            const moved = C.tileMoved(at, now, dir * guess, tile), cm = Math.abs(moved);
            gaps.push(...now.gaps);
            (dir > 0 ? f : b).push({ ms: took, cm: moved * dir > 0 ? cm : 0 });
            note(`tile speed: throttle ${pc}% ${dir > 0 ? "forward" : "back"}, aimed ${n} tile${n > 1 ? "s" : ""} (${Math.round(want)} cm) in ${took} ms: went ${moved * dir > 0 ? Math.round(cm) : 0} cm${heldWords()}`);
            at = now;
          }
          // knocked crooked on the way (the tile edges do it): line back up before the next run
          if (!stopped() && await yawSettle(200) && Math.abs(yaw.deg - home) > 3) { const was = Math.round((yaw.deg - home) * 10) / 10, o = await faceTo(home, stopped); note(`tile speed: ${was}° crooked, turned back (${o ?? "?"}°)`); at = await tileSpot() || at; }
          if (stopped() || why) break;
        }
        const ff = C.fitRuns(f), bb = C.fitRuns(b);
        if (ff || bb) res[pc] = { fwd: ff, back: bb };
        if (ff) { speeds[gear] ||= {}; (speeds[gear].fwd ||= {})[pc] = ff.v; ((speeds[gear].lag ||= {}).fwd ||= {})[pc] = ff.lag; }
        if (bb) { speeds[gear] ||= {}; (speeds[gear].back ||= {})[pc] = bb.v; ((speeds[gear].lag ||= {}).back ||= {})[pc] = bb.lag; }
        if (stopped() || why) break;
      }
    })().catch(() => {}).finally(async () => {
      tricking = null; yawStop(); await post("stop");
      const g = gaps.filter(x => x >= 24 && x <= 38).sort((a, b) => a - b), gap = g.length >= 3 ? g[g.length >> 1] : 0;
      const keys = Object.keys(res);
      if (keys.length) { speeds[gear].at = Date.now(); speeds[gear].tiles = { at: Date.now(), runs, misses }; saveSpeeds(); }
      note(`tile speed: speed ${gear}: ${keys.map(k => `${k}%: forward ${res[k].fwd ? res[k].fwd.v + " cm/s after " + res[k].fwd.lag + " ms" : "-"}, back ${res[k].back ? res[k].back.v + " cm/s after " + res[k].back.lag + " ms" : "-"}`).join("; ") || "nothing learned"}; ${runs} runs, ${misses} without a clear line after${gap ? `; tile lines ${gap} cm apart in the picture (counting ${tile})` : ""}${why ? "; ended early: " + why : ""}`);
      if (!keys.length) { if (why && why !== "no picture" && why !== "no tile line in view") line("I lost the tile lines before I learned anything. Straighten me up along the tiles and try again."); return; }
      const hi = keys.at(-1), lo = keys[0];
      line(`Done. At speed ${gear}, ${lo}% throttle takes me about ${res[lo].fwd?.v ?? "?"} centimetres a second` + (hi !== lo ? ` and full throttle about ${res[hi].fwd?.v ?? "?"}` : "") + `, once I get going. Now I can drive a set number of tiles.` + (why ? " I lost the lines partway, so that's all I got." : ""));
    });
    return true;
  };
  // drive straight a set distance by what she learned, then look at the tile lines to see how close she came
  C.goTiles = (n, back = false, t = 0.5) => {
    if (tricking || !over) return false;
    circleOff(); C.show(true); tricking = "tiles"; const started = Date.now(), mt = mtk(), gear = C.gear, tile = speeds.tile || TILE;
    const stopped = () => C.stoppedAt >= started || mt !== mtk() || !C.driving;
    (async () => {
      if (!(await camReady())) return line("I can't get the car's picture right now.");
      const a = await tileSpot(), dir = back ? -1 : 1, want = n * tile, ms = msFor(want, dir * t, gear);
      const took = await straight(dir * t, ms, stopped); if (stopped()) return;
      const b = a && await tileSpot();
      if (!a || !b) { note(`tiles: drove ${n} tile${n > 1 ? "s" : ""} ${back ? "back" : "forward"} for ${took} ms (couldn't check it by the lines)`); return; }
      const moved = Math.abs(C.tileMoved(a, b, dir * want, tile)), off = Math.round(moved - want);
      note(`tiles: aimed ${n} tile${n > 1 ? "s" : ""} ${back ? "back" : "forward"} (${Math.round(want)} cm) in ${took} ms, went ${Math.round(moved)} cm (${off >= 0 ? "+" : ""}${off})${heldWords()}`);
      if (Math.abs(off) > 6) line(off > 0 ? `I went about ${off} centimetres too far.` : `I came up about ${-off} centimetres short.`);
    })().catch(() => {}).finally(async () => { tricking = null; await post("stop"); });
    return true;
  };
  // ---- her trip diary: one line per explore in data/car-trips.json (the last 30), so later she can talk about how
  //      the car's been doing when it comes up. Nothing is read or written while the car is driving. ----
  let trips = [];
  fetch("/api/files?path=car-trips.json").then(r => r.ok ? r.json() : null)
    .then(j => { try { const t = JSON.parse(j?.content || "[]"); if (Array.isArray(t)) trips = t.slice(-30); } catch {} }).catch(() => {});
  const times = n => n === 1 ? "once" : n + " times";
  const tripWords = t => {
    let when = ""; try { when = new Date(t.at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }); } catch {}
    return `${when}: explored for ${t.secs} seconds, bumped into things ${times(t.bumps)}` + (t.hard ? `, properly stuck and wriggled free ${times(t.hard)}` : "")
      + (t.newPlaces ? `, found ${t.newPlaces} new spot${t.newPlaces === 1 ? "" : "s"}` : "") + (t.dodged ? `, steered clear of a known trap spot ${times(t.dodged)}` : "")
      + (t.rescue ? ", got trapped and he had to rescue it" : "") + (t.stopped ? ", he stopped it" : "");
  };
  C.noteTrip = rec => {
    trips = [...trips, { at: Date.now(), ...rec }].slice(-30);
    fetch("/api/files", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: "car-trips.json", content: JSON.stringify(trips) }) }).catch(() => {});
  };
  // (added to what he said, for her brain only, when he talks about the car)
  C.diaryHint = text => !trips.length || !/\b(?:car|drive|drove|driving|explor\w*|stuck|bump\w*|crash\w*)\b/i.test(String(text)) ? ""
    : `\n(Your toy car trips lately, for if it comes up: ${trips.slice(-5).map(tripWords).join("; ")}.)`;
  // At the end of a trip her brain says something about it in her own words: one answer, with the car parked.
  // If her brain is already busy, a ready-made line instead. A ready-made line too when it would be her own offline
  // brain with the car's picture still coming in: that answer, on top of the video, ran the phone out of memory and
  // Android closed Termux (her server) about a minute after each trip (Oct 16, 00:42 and 00:45 Pacific).
  // (her brain can come back with nothing, offline or with a repeat it drops: then the ready-made line, so a trip
  // never ends in silence)
  const idle = () => { try { return !busy; } catch { return true; } };
  C.debrief = async (rec, fallback) => {
    let local = false; try { local = !!(C.driving && window.brainIsLocal?.()); } catch {}
    if (!idle() || typeof window.ask !== "function" || local) return line(fallback);
    const before = window.lastSpokeAt || 0;
    const what = (rec.bumps ? `You bumped into things ${times(rec.bumps)}.` + (rec.hard ? ` ${rec.hard === 1 ? "Once" : rec.hard + " times"} you were properly stuck and wriggled free.` : "") : "You didn't hit anything.")
      + (rec.newPlaces ? ` You found ${rec.newPlaces} spot${rec.newPlaces === 1 ? "" : "s"} you hadn't seen before.` : "") + (rec.dodged ? ` You recognized a spot where you get stuck and steered clear of it.` : "");
    const text = `(system: you just drove the toy car around the room by yourself, by its camera, for ${rec.secs} seconds. ${what} Say one or two short sentences about the trip, in your own words.)`;
    try { await window.ask(text, { quiet: true, auto: true, note: "car trip", topic: "cartrip" }); } catch {}
    if ((window.lastSpokeAt || 0) <= before && idle()) { note("explore: her brain said nothing about the trip, so the ready-made line"); line(fallback); }
  };
  C.exploring = false;
  // ---- seeking and following (Darkly, Oct 22): her eyes pick a target in the picture, a few times a second, and she
  //      steers to it at a walking pace, with the speed bubble and the corner limit:
  //      laser: the brightest spot of strong red, green or blue (his laser pointers); she follows it on the floor and
  //        waits when it's close or gone (up to 20 s).
  //      tape: a line of tape on the floor (a colour, or anything unlike the floor), 15 to 30 cm ahead; "between":
  //        the middle of the lines on either side, for a track.
  //      bright / dark: the brightest or darkest part of the room; she drives that way until she gets there.
  //      wall: along a wall on one side, about a hand's width off, turning away at corners.
  //      One small picture (96x54) about 8 times a second, only while one of these runs. ----
  const SEEK = { w: 96, h: 54, R: 44 };      // (R: its tightest turn, cm, from the turning test)
  const seek = { on: false, mode: null, color: null, side: 1, res: null, cv: null, cx: null, lastX: null, gap: null };
  C.seekState = seek;
  // which tape or laser colour a pixel is (or ""): by hue and how strong the colour is
  C.colorOf = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0;
    if (mx < 50) return "black"; if (sat < 0.2) return mx > 190 ? "white" : "";
    if (sat < 0.35 || mx < 70) return "";
    let h = mx === r ? 60 * (((g - b) / (mx - mn)) % 6) : mx === g ? 60 * ((b - r) / (mx - mn) + 2) : 60 * ((r - g) / (mx - mn) + 4); if (h < 0) h += 360;
    return h < 20 || h >= 330 ? "red" : h < 40 ? "orange" : h < 72 ? "yellow" : h < 165 ? "green" : h < 260 ? "blue" : "purple"; };
  // a laser dot's colour: very bright, and that colour well above the others (the middle of the dot can wash out white,
  // so a bright pixel with the colour still leading counts)
  const laserHit = (c, r, g, b) => c === "red" ? r > 170 && r > g * 1.5 && r > b * 1.5 : c === "green" ? g > 170 && g > r * 1.3 && g > b * 1.15 : b > 170 && b > r * 1.3 && b > g * 1.1;
  // steering to a point on the floor (cm right, cm ahead), by pure pursuit: the arc through it
  C.steerTo = (x, d) => { const L2 = x * x + d * d; return L2 ? Math.max(-1, Math.min(1, 2 * x * SEEK.R / L2)) : 0; };
  // steering toward something at an angle (degrees right)
  const steerAt = deg => Math.max(-1, Math.min(1, deg / 20));
  // what to do from one small picture d (w x h, rgba): { found, s, t, arrived, ... }
  C.seekLook = (d, w, h, mode = seek.mode, color = seek.color) => {
    const px = (x, y) => (y * w + x) * 4;
    if (mode === "laser") { let n = 0, sx = 0, sy = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = px(x, y); if (laserHit(color, d[i], d[i + 1], d[i + 2])) { n++; sx += x; sy += y; } }
      if (!n || n > w * h * 0.04) return { found: false, n };
      const cx = (sx / n + 0.5) * 1, cy = (sy / n + 0.5) * 1, p = C.floorFrom(cx, cy, w, h);
      if (p && p.d < 300) return { found: true, s: C.steerTo(p.x, Math.max(1, p.d)), t: 0.6, arrived: p.d < 15, cm: Math.round(p.d), n };
      return { found: true, s: steerAt(C.lensAngle(cx, cy, w, h)), t: 0.6, arrived: false, n }; }
    if (mode === "bright" || mode === "dark") { const cols = 11, L = new Array(cols).fill(0), y0 = Math.floor(h * 0.1), y1 = Math.floor(h * 0.85);
      for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) { const i = px(x, y); L[Math.min(cols - 1, Math.floor(x * cols / w))] += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; }
      const per = (y1 - y0) * w / cols, sm = L.map((v, i) => ((L[i - 1] ?? v) + v * 2 + (L[i + 1] ?? v)) / 4 / per);
      // (the brightest or darkest; of several about as bright, the one nearest straight ahead)
      const ext = mode === "bright" ? Math.max(...sm) : Math.min(...sm); let best = 0, bd = 99;
      for (let i = 0; i < cols; i++) if (Math.abs(sm[i] - ext) <= 3 && Math.abs(i - (cols - 1) / 2) < bd) { bd = Math.abs(i - (cols - 1) / 2); best = i; }
      const all = sm.reduce((a, b) => a + b, 0) / cols, cx = (best + 0.5) * w / cols;
      return { found: true, s: steerAt(C.lensAngle(cx, h * 0.5, w, h)), t: 0.6, arrived: mode === "dark" ? all < 22 : false, lum: Math.round(sm[best]), all: Math.round(all) }; }
    if (mode === "tape" || mode === "between") { const pts = [];
      for (const cm of [15, 22, 30]) { const y = Math.round(C.floorAt(0, cm, w, h)[1]); if (y < 0 || y >= h) continue;
        // (tape: the colour asked for, or anything far from the row's usual colour)
        let med = null; if (!color) { med = [0, 1, 2].map(c => { const v = []; for (let x = 0; x < w; x += 2) v.push(d[px(x, y) + c]); v.sort((a, b) => a - b); return v[v.length >> 1]; }); }
        const hit = x => { const i = px(x, y); return color ? C.colorOf(d[i], d[i + 1], d[i + 2]) === color : Math.abs(d[i] - med[0]) + Math.abs(d[i + 1] - med[1]) + Math.abs(d[i + 2] - med[2]) > 120; };
        const runs = []; let a = -1; for (let x = 0; x <= w; x++) { const on = x < w && hit(x); if (on && a < 0) a = x; if (!on && a >= 0) { if (x - a >= 1 && x - a <= w * 0.3) runs.push((a + x - 1) / 2); a = -1; } }
        if (!runs.length) continue;
        const fl = r => C.floorFrom(r, y + 0.5, w, h); let target = null;
        if (mode === "tape") { const want = seek.lastX ?? 0; let bx = null, be = 1e9; for (const r of runs) { const p = fl(r); if (p && Math.abs(p.x - want) < be) { be = Math.abs(p.x - want); bx = p; } } target = bx; }
        else { const ps = runs.map(fl).filter(Boolean), L = ps.filter(p => p.x < 0).sort((p, q) => q.x - p.x)[0], R = ps.filter(p => p.x >= 0).sort((p, q) => p.x - q.x)[0];
          if (L && R) { seek.gap = R.x - L.x; target = { x: (L.x + R.x) / 2, d: (L.d + R.d) / 2 }; }
          else if (L || R) { const g = seek.gap || 30, p = L || R; target = { x: p.x + (L ? g / 2 : -g / 2), d: p.d }; } }
        if (target) pts.push(target); }
      if (!pts.length) return { found: false };
      const far = pts[pts.length - 1]; if (mode === "tape") seek.lastX = far.x * 0.7;
      return { found: true, s: C.steerTo(far.x, far.d), t: 0.55, arrived: false, rows: pts.length, x: Math.round(far.x) }; }
    return { found: false };
  };
  function seekFrame(f) {
    if (!seek.cv) { seek.cv = document.createElement("canvas"); seek.cv.width = SEEK.w; seek.cv.height = SEEK.h; seek.cx = seek.cv.getContext("2d", { willReadFrequently: true }); }
    const x = seek.cx; x.save(); if (cfg.flip) { x.translate(SEEK.w, SEEK.h); x.rotate(Math.PI); } x.drawImage(f, 0, 0, SEEK.w, SEEK.h); x.restore();
    const d = x.getImageData(0, 0, SEEK.w, SEEK.h).data;
    if (seek.on && seek.mode !== "wall") seek.res = { ...C.seekLook(d, SEEK.w, SEEK.h), at: Date.now() };
    if (race.on && C.startLine(d, SEEK.w, SEEK.h)) C.raceCross();
  }
  C.seekFrame = f => { if ((seek.on && seek.mode !== "wall") || race.on) try { seekFrame(f); } catch {} };
  // along a wall: keeps the wall's half of the picture busier than the other by about a third (near things sweep
  // past faster): too little and it eases toward the wall, too much and it eases away
  C.wallSteer = (l, r, side) => { const near = side > 0 ? r : l, far = side > 0 ? l : r, sum = near + far; if (sum < 2 * STILL) return side * 0.25;
    const err = (near - far) / sum - 0.33; return Math.max(-0.6, Math.min(0.6, side * -1.5 * err)); };
  const SEEK_SAY = {
    laser: { start: "Show me the dot.", lost: "I lost the dot.", done: "That was fun." },
    tape: { start: "Following the tape.", lost: "I lost the line.", done: "End of the line." },
    between: { start: "Staying between the lines.", lost: "I can't see the lines any more.", done: "Lap done." },
    bright: { start: "Looking for the light.", lost: "", done: "This is as bright as I can get." },
    dark: { start: "Going to hide.", lost: "", done: "Found a dark spot. You can't see me." },
    wall: { start: "Following the wall.", lost: "", done: "Done following the wall." } };
  const seekRun = (mode, color = null, side = 1, secs = 60) => {
    if (tricking || !over) return false;
    circleOff(); C.show(true); tricking = "seek"; Object.assign(seek, { on: true, mode, color, side, res: null, lastX: null });
    const started = Date.now(), mt = mtk(), stopped = () => C.stoppedAt >= started || mt !== mtk() || !C.driving;
    const label = `seek ${mode}${color ? " " + color : ""}${mode === "wall" ? side > 0 ? " right" : " left" : ""}`; let why = "", ticks = 0, seen = 0, lostSince = 0, turns = 0;
    (async () => {
      if (!(await camReady())) { why = "no picture"; return; }
      line(SEEK_SAY[mode].start);
      while (!stopped() && Date.now() - started < secs * 1000) {
        ticks++; let r;
        if (mode === "wall") r = { found: true, s: C.wallSteer(cam.left, cam.right, side), t: 0.6 };
        else r = seek.res && Date.now() - seek.res.at < 700 ? seek.res : null;
        if (race.on && race.who === "her" && mode === "between" && race.n >= race.lapsWanted) { why = "laps done"; break; }
        if (!r || !r.found) { if (race.on && !lostSince) race.lost++; await post("stop"); lostSince ||= Date.now(); if (Date.now() - lostSince > (mode === "laser" ? 20000 : 3000)) { why = "lost"; break; } await pause(150); continue; }
        lostSince = 0; seen++;
        if (r.arrived) { await post("stop"); if (mode === "laser") { await pause(200); continue; } why = "arrived"; break; }
        let t = race.on && race.who === "her" && mode === "between" ? raceRec().t : r.t; const ahead = C.ahead(cam);
        if (mode === "tape" || mode === "between") { if (ahead === "wall") t = 0; }       // (the tape itself isn't in the way)
        else if (cfg.bubble) t = Math.min(t, C.bubbleCap(C.clearAhead()));
        if (t <= 0) { await post("stop");
          if (mode === "wall") { turns++; await drive(0.6, -side, 800, stopped); continue; }
          if (mode === "laser") { await pause(200); continue; }       // (something by the dot: wait for him to move it, as when it's close)
          why = mode === "bright" || mode === "dark" ? "arrived" : "blocked"; break; }
        if (cfg.corner && Math.abs(r.s) >= 0.8) t = Math.min(t, CORNER);
        await post("drive", { t, s: Math.round(r.s * 100) / 100, ms: 400 }); await pause(150);
      }
    })().catch(() => {}).finally(async () => {
      tricking = null; seek.on = false; await post("stop"); const raced = race.on && race.who === "her"; if (raced) race.on = false;
      note(`${label}: ${why || "time up"} (${seen} of ${ticks} looks found it${mode === "wall" ? `, ${turns} corners` : ""})`);
      if (why === "no picture") return line("I can't get the car's picture right now.");
      const say = SEEK_SAY[mode]; if (why === "laps done") return line(`${race.n} laps done. ${C.raceWords()}`);
      line(why === "lost" ? say.lost : why === "blocked" ? "Something's in the way, so I stopped." : say.done);
    });
    return true;
  };
  C.seekRun = seekRun;
  // ---- racing on a tape track (Darkly, Oct 22: "take turns racing Nessari around it for the better time, if it can
  //      keep learning"): a start line of tape across the track; each time the car crosses it a lap is timed, his when
  //      he drives, hers when she does ("your turn"). She drives between the lines at a speed she learns: a clean lap
  //      (never lost the lines) and she goes 5% faster next time, a lap where she lost them and she backs off 10%.
  //      Best times and her speed are kept in data/car-speed.json. ----
  const race = { on: false, start: null, lane: null, who: "you", lastCross: 0, laps: [], lapsWanted: 3, lost: 0, n: 0 };
  C.raceState = race;
  const raceRec = () => (speeds.race ||= { t: 0.55, best: { you: null, her: null }, laps: [] });
  // the start line: tape across most of the row just ahead (the colour asked for, or anything unlike the floor that
  // spans half the picture; a lane line is never that wide)
  C.startLine = (d, w, h, color = race.start) => { for (const cm of [14, 18]) { const y = Math.round(C.floorAt(0, cm, w, h)[1]); if (y < 0 || y >= h) continue;
      const x0 = Math.floor(w * 0.15), x1 = Math.ceil(w * 0.85), i0 = (y * w) * 4; let med = null, n = 0;
      if (!color) med = [0, 1, 2].map(c => { const v = []; for (let x = 0; x < w; x += 2) v.push(d[i0 + x * 4 + c]); v.sort((a, b) => a - b); return v[v.length >> 1]; });
      for (let x = x0; x < x1; x++) { const i = i0 + x * 4; if (color ? C.colorOf(d[i], d[i + 1], d[i + 2]) === color : Math.abs(d[i] - med[0]) + Math.abs(d[i + 1] - med[1]) + Math.abs(d[i + 2] - med[2]) > 120) n++; }
      if (n > (x1 - x0) * 0.5) return true; }
    return false; };
  // a crossing: the first starts the clock, each after (3 s or more later) ends a lap
  C.raceCross = (now = Date.now()) => { if (now - race.lastCross < 3000) return null;
    const was = race.lastCross; race.lastCross = now; if (!was) { line(race.who === "her" ? "Go!" : "Clock's running."); return 0; }
    const s = Math.round((now - was) / 100) / 10, rec = raceRec(), who = race.who, best = rec.best[who] == null || s < rec.best[who];
    race.n++; rec.laps = [...rec.laps, { who, s, at: new Date(now).toISOString(), clean: who === "her" ? race.lost < 3 : null, t: who === "her" ? rec.t : null }].slice(-30);
    if (best) rec.best[who] = s;
    if (who === "her") { const was2 = rec.t; rec.t = Math.round(Math.max(0.45, Math.min(1, race.lost < 3 ? rec.t + 0.05 : rec.t - 0.1)) * 100) / 100;
      note(`race: my lap ${race.n} in ${s} s at ${Math.round(was2 * 100)}%${race.lost >= 3 ? ` (lost the lines ${race.lost} times)` : ""}; next lap at ${Math.round(rec.t * 100)}%`); race.lost = 0; }
    else note(`race: his lap ${race.n} in ${s} s`);
    saveSpeeds();
    const other = rec.best[who === "her" ? "you" : "her"];
    line(`${who === "her" ? "My" : "Your"} lap ${race.n}: ${s} seconds.${best ? ` ${who === "her" ? "My" : "Your"} best!` : ""}${best && other != null ? s < other ? ` Beats ${who === "her" ? "yours" : "mine"} by ${Math.round((other - s) * 10) / 10}.` : ` ${who === "her" ? "You're" : "I'm"} still ahead by ${Math.round((s - other) * 10) / 10}.` : ""}`);
    return s; };
  C.raceOn = (who = "you") => { race.on = true; race.who = who; race.lastCross = 0; race.n = 0; race.lost = 0; note(`race mode on (${who})${race.start ? `, ${race.start} start line` : ""}${race.lane ? `, ${race.lane} lines` : ""}`); };
  C.raceOff = () => { race.on = false; };
  C.raceWords = () => { const rec = raceRec(), b = rec.best;
    return b.you == null && b.her == null ? "No laps yet." : `Your best lap is ${b.you ?? "not set yet"}${b.you != null ? " seconds" : ""}, mine is ${b.her ?? "not set yet"}${b.her != null ? " seconds" : ""}.${b.you != null && b.her != null ? b.you < b.her ? " You're winning." : b.her < b.you ? " I'm winning." : " Tied." : ""} I drive at ${Math.round(rec.t * 100)}% now.`; };
  // her laps: between the lines at her learned speed, until she's done the laps asked for
  C.raceHer = (laps = 3) => { if (tricking || !over) return false; race.lapsWanted = laps; C.raceOn("her"); return seekRun("between", race.lane, 1, 30 + laps * 60); };
  C.fakeSight = (motion, l, r, at = Date.now()) => { cam.frames++; cam.lastAt = at; cam.motion = motion; if (l != null) { cam.left = l; cam.right = r; } };   // (tests: a picture changing this much)
  // steering away from the busier half of the picture (left and right change, of 255): nothing while the two are about
  // even or the picture is barely moving; smoothed so one jumpy picture doesn't swerve it
  C.veer = (l, r, was = 0) => { l = l || 0; r = r || 0; const sum = l + r;
    const want = sum < 2 * STILL || Math.abs(r - l) / sum < 0.25 ? 0 : -1.4 * (r - l) / sum;
    return Math.max(-1, Math.min(1, was * 0.5 + want * 0.5)); };
  const STILL = 2.5;                                     // average change (of 255) below which the picture counts as stopped
  C.explore = (seconds = 60) => {
    if (tricking || !over) return false;
    circleOff(); C.show(true); tricking = "explore"; C.exploring = true; cam.motion = 99; tiny.prev = null;
    const started = Date.now(), mt = mtk(); let end = started + seconds * 1000;
    C.handUntil = 0;
    const hand = () => Date.now() < (C.handUntil || 0);   // he's driving it (or just let go): hands off
    let helped = 0, handMs = 0;
    // he took over (backed it out of a corner, say): wait until he lets go, then carry on from where he left it, with
    // the minute made up and what it was watching for started fresh
    const waitHand = async () => { const t0 = Date.now();
      while (hand() && !stopped()) await pause(200);
      const took = Date.now() - t0; end += took; handMs += took; helped++;
      tiny.prev = null; cam.detailAvg = cam.brightAvg = null; cam.motion = 99;
      if (!stopped()) { note(`explore: he drove it for ${(took / 1000).toFixed(1)}s; taking back over`); if (helped === 1 || Math.random() < 0.3) line(pickOne(["Thanks. I've got it.", "Okay, my turn again.", "Got it from here."])); } };
    const stopped = () => C.stoppedAt >= started || mt !== mtk() || !C.driving;
    let bumps = 0, hard = 0, blind = false, newPlaces = 0, knownPlaces = 0, dodged = 0, veered = 0, warned = 0, paused = 0; const seen = [], scores = []; here = null; let cm = 0, ticks = 0, clearTicks = 0, unseen = 0, unseenClear = 0, clearAt = 0, dimTicks = 0; cam.floorClear = cam.floorBlocked = cam.floorDim = false; flo.ring = []; flo.hits = 0; flo.pending = null;
    // drives for ms and says how much the picture changed at most once it got going (to tell freed from still stuck)
    const step = async (t, s, ms, oc) => { const t0 = Date.now(), until = t0 + ms; let peak = 0;
      while (Date.now() < until && !stopped() && !hand()) { await post("drive", oc ? { t, s, ms: HOLD, oc: true } : { t, s, ms: HOLD }); await pause(200); cm += C.speedOf(t) / 5;
        if (Date.now() - t0 > 400) peak = Math.max(peak, cam.motion); }
      return peak; };
    // stuck (under a shoe, wedged in a corner): each try is harder than the last; free as soon as the picture moves
    const ESCAPES = away => [[-0.6, away, 800], [-1, -away, 900, true], [1, away, 700, true], [-1, away, 500, true], [-1, -away, 500, true], [1, -away, 600, true]];
    let rescue = false;
    (async () => {
      const t0 = Date.now(); while (!cam.frames && Date.now() - t0 < 5000 && !stopped()) await pause(200);
      if (!cam.frames) { blind = true; return; }
      line(pickOne(["Exploring. Tell me to stop whenever.", "Off I go. Say stop if I head for something precious."]));
      while (Date.now() < end && !stopped()) {
        if (hand()) { await waitHand(); continue; }
        if (Date.now() - (cam.lastAt || 0) > 1500) { await post("stop"); await pause(500); if (Date.now() - (cam.lastAt || 0) > 5000) { blind = true; break; } continue; }
        // where am I? a known trap: back off and turn before driving into it again; a place seen often: turn harder,
        // toward somewhere less known; a new place: keep going the way it was
        let s = (Math.random() - 0.5) * 0.7;
        const at = await placeNow();
        if (at?.isNew && Math.random() < 0.3) {            // somewhere new: stop and take it in for a moment
          paused++; await post("stop"); if (Math.random() < 0.3) line(pickOne(["Ooh. Haven't been here.", "New spot.", "Hm, what's this?"]));
          await pause(1200); if (!stopped()) { await step(0.4, -1, 400); await step(0.4, 1, 400); } }
        if (at) { if (at.isNew) newPlaces++; else knownPlaces++; if (at.score > 0) scores.push(at.score);
          if (!at.isNew && C.trap(at.place)) { dodged++; note(`explore: this looks like a spot I get stuck in (place ${at.place.id}); turning away`);
            await step(-0.6, 0, 500); await step(0.6, pickOne([-1, 1]), 900); continue; }
          if (!at.isNew && at.place.n > 3) s = pickOne([-1, 1]) * (0.6 + Math.random() * 0.4); }
        if (stopped()) break;
        const legEnd = Date.now() + 1500 + Math.random() * 2500, legStart = Date.now();
        let stillSince = 0, hit = false;
        // Near things sweep across the picture faster than far ones, so while it drives forward the half of the
        // picture that's changing much more has something close on that side: it veers away before it gets there.
        let veer = 0;
        while (Date.now() < legEnd && !stopped() && !hand()) {
          const go = cam.floorClear ? 0.8 : 0.6; ticks++; if (cam.floorDim) dimTicks++; if (go > 0.6) { clearTicks++; clearAt = Date.now(); }    // (the next foot of floor is clear: a little faster)
          // (the speed bubble and the corner limit, as when he drives it)
          const steer = Math.max(-1, Math.min(1, s + veer)); let gt = go; if (cfg.bubble) gt = Math.min(gt, C.bubbleCap(C.clearAhead())); if (cfg.corner && Math.abs(steer) >= 0.8) gt = Math.min(gt, CORNER);
          await post("drive", { t: gt, s: steer, ms: HOLD }); await pause(200); cm += C.speedOf(gt) / 5;
          if (Date.now() - legStart > 700) { veer = C.veer(cam.left, cam.right, veer); if (Math.abs(veer) > 0.5 && !veered++) note(`explore: something close on the ${veer < 0 ? "right" : "left"}, veering away`);
            const what = C.ahead(cam) || (cam.floorBlocked ? "floor" : "");
            if (what) { warned++; note(what === "wall" ? `explore: wall ahead (detail ${cam.detail.toFixed(1)}, was ${cam.detailAvg.toFixed(1)}); turning before I hit it` : what === "floor" ? `explore: something on the floor about ${Math.max(1, Math.round(cam.floorCm - FLOOR.nose))} cm ahead; turning before I hit it` : `explore: going dark (brightness ${Math.round(cam.bright)}, was ${Math.round(cam.brightAvg)}); backing out before I get wedged`);
              if (what === "dark" && Math.random() < 0.5) line(pickOne(["Too dark under there.", "Nope, not going under that."]));
              await step(-0.6, 0, what === "dark" ? 900 : 400); cam.detailAvg = cam.brightAvg = null; await step(0.6, pickOne([-1, 1]), 700); break; } }
          if (Date.now() - legStart < 700) continue;     // (it takes a moment to get going)
          seen.push(Math.round(cam.motion * 10) / 10);
          if (cam.motion < STILL) { stillSince ||= Date.now(); if (Date.now() - stillSince > 800) { hit = true; break; } } else stillSince = 0;
        }
        if (stopped()) break;
        if (hand()) continue;
        if (hit) {
          // a bump nothing saw coming (no wall, dark, veer or floor warning this leg) is counted, and whether the floor
          // looked clear just before, so the checks can be judged by how often they miss
          const missed = Math.abs(veer) <= 0.5, looked = Date.now() - clearAt < 2500; if (missed) { unseen++; if (looked) unseenClear++; }
          let forgot = -1; if (missed) try { forgot = floorMiss(looked ? "floor looked clear" : "nothing saw it"); } catch {}
          bumps++; C.stuckHere(); note(`explore: bumped into something (picture change ${cam.motion.toFixed(1)})${missed ? looked ? "; nothing saw it coming, and the floor ahead looked clear" : "; nothing saw it coming" : ""}${forgot > 0 ? `; ${forgot} colours from just before it no longer count as floor` : ""}${forgot >= 0 ? " (picture kept)" : ""}`);
          if (bumps === 1 || Math.random() < 0.3) line(pickOne(["Oof. Wall.", "Something's there.", "Bonk. Backing up.", "Nope, not that way."]));
          const away = pickOne([-1, 1]); let free = false, tries = 0;
          for (const [t, st, ms, oc] of ESCAPES(away)) {
            if (stopped() || hand()) break;
            tries++; if (tries === 2) line(pickOne(["Hm. I'm caught on something.", "It won't budge. Trying harder."]));
            if (await step(t, st, ms, oc) >= STILL * 1.5) { free = true; break; }
          }
          if (stopped()) break;
          if (hand()) continue;                           // (he's getting it out himself)
          if (!free) {                                    // stuck for good: ask him to back it out, and wait a while for him
            note(`explore: stuck after ${tries} tries to get free, asked for help`);
            line(pickOne(["I'm stuck. Can you back me out? I'll take over again after.", "Help. I can't get out. Steer me out and I'll carry on."]));
            const t0 = Date.now(); while (!hand() && !stopped() && Date.now() - t0 < 30000) await pause(200);
            end += Date.now() - t0;
            if (hand()) continue;
            rescue = !stopped(); break; }
          if (tries > 1) { hard++; note(`explore: got free after ${tries} tries`); line(pickOne(["Free!", "Got out. That was a trap.", "Escaped."])); }
          if (!hand()) await step(0.6, -away, 700);
        } else if (Math.random() < 0.35) await step(0.5, pickOne([-1, 1]), 500 + Math.random() * 600);   // a look around a corner
      }
    })().catch(() => {}).finally(async () => {
      tricking = null; C.exploring = false; C.handUntil = 0; await post("stop");
      const q = (a, f) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.floor((b.length - 1) * f)].toFixed(2) : "-"; };
      const mid = a => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1].toFixed(2) : "-"; };
      const avg = seen.length ? (seen.reduce((a, b) => a + b, 0) / seen.length).toFixed(1) : "-";
      note(`explore: ${Math.round((Date.now() - started) / 1000)}s, ${bumps} bump${bumps === 1 ? "" : "s"}, picture change while moving ${avg} on average${cm ? `, about ${(cm / 100).toFixed(1)} m driven (by the speeds she learned; less if it was stuck)` : ""}${helped ? `, he took over ${times(helped)} (${Math.round(handMs / 1000)}s)` : ""}${blind ? ", ended: no picture" : ""}`
        + (newPlaces + knownPlaces ? `; places: ${newPlaces} new, ${knownPlaces} known, ${dodged} trap spots avoided, ${places.length} remembered; veered from something close: ${veered ? "yes" : "no"}; walls or dark seen coming: ${warned}; looked around new spots: ${paused}; floor ahead clear ${ticks ? Math.round(100 * clearTicks / ticks) : 0}% of the time, too dark to judge ${ticks ? Math.round(100 * dimTicks / ticks) : 0}%; bumps nothing saw coming: ${unseen} (with the floor looking clear: ${unseenClear}); closest match to a known place: quarter ${q(scores, 0.25)}, middle ${mid(scores)}, three quarters ${q(scores, 0.75)}, best ${scores.length ? Math.max(...scores).toFixed(2) : "-"} (counted as the same place from ${SAME})` : `; places: off (${window.Vision?.embedWhy || "no scene model"})`));
      savePlaces();
      paint();
      const rec = { secs: Math.round((Date.now() - started) / 1000), bumps, hard, rescue, stopped: !rescue && !blind && C.stoppedAt >= started, newPlaces, dodged };
      if (!blind && seen.length) C.noteTrip(rec);
      if (blind) line("I can't see through its camera, so I won't drive blind.");
      else if (rescue) line(pickOne(["I'm still stuck, so I'll stop here. Come get the car when you can.", "Nothing works and nobody came. Parking it right here, stuck."]));
      else if (!stopped()) C.debrief(rec, bumps ? pickOne([`Done exploring. I hit ${bumps} thing${bumps === 1 ? "" : "s"}. The furniture is winning.`, `That's the tour. ${bumps} bump${bumps === 1 ? "" : "s"}, zero regrets.`]) : "Done exploring. Not a single bump.");
    });
    paint();
    return true;
  };

  let watchStatus = null, openedAt = 0, sendsAtOpen = 0;
  C.driving = false;
  C.show = on => {
    if (!over || C.driving === !!on) return;
    C.driving = !!on; over.hidden = !on;
    document.body.classList.toggle("car-driving", !!on);
    if (on) {
      try { $c("#panel").hidden = true; document.body.classList.remove("panel-open"); } catch {}
      window.Face?.pause?.(true);                      // nobody is looking at her face; her eyes rest too (eyesTick)
      if (C.max) C.setGear(3);                         // full speed goes back off every time
      C.max = false; C.unlocked = false; liveReset(); applyView(); paintSheet(); sendTrim();
      C.refresh(); camStart();
      watchStatus = setInterval(C.refresh, 3000);      // (one small request every 3 s, only while this screen is open)
      openedAt = Date.now(); sendsAtOpen = sends;
      secTimer = setInterval(second, 1000);
    } else {
      clearInterval(watchStatus); clearInterval(secTimer); camStop(); C.stop(); liveReset();
      if (C.max) C.setGear(3);
      C.max = false; C.unlocked = false; over.querySelector("#carSheet").hidden = true;
      window.Face?.pause?.(!!window.Dark?.on); window.Face?.poke?.();
      // (so she knows the car went out, when he drove it himself: explores have their own trip notes)
      const mins = Math.round((Date.now() - openedAt) / 60000);
      if (openedAt && sends - sendsAtOpen > 20) try { window.Behaviors?.did?.("car:the drive screen was open " + (mins < 1 ? "under a minute" : mins + " min") + " and the toy car was driven"); } catch {}
      openedAt = 0;
    }
    note("drive screen " + (on ? "opened" : "closed"));
  };
  document.querySelectorAll(".carStick").forEach(stick);
  { const cv = over?.querySelector("#carView"); if (cv) tapToGo(cv); }
  document.querySelectorAll("[data-gear]").forEach(b => b.onclick = () => { C.max = false; C.setGear(+b.dataset.gear); });
  if (over) {
    over.querySelector("#carStop").onclick = () => C.stop(); over.querySelector("#carHide").onclick = () => C.show(false);
    over.querySelector("#carMax").onclick = () => setMax(!C.max);
    over.querySelectorAll("[data-turn]").forEach(b => b.onclick = () => setTurn(+b.dataset.turn));
    over.querySelector("#carOrbL").onclick = () => C.circle(-1); over.querySelector("#carOrbR").onclick = () => C.circle(1);
    over.querySelector("#carPhoto").onclick = () => C.photo();
    const sheet = over.querySelector("#carSheet");
    over.querySelector("#carCfg").onclick = () => { sheet.hidden = !sheet.hidden; paintSheet(); };
    over.querySelector("#carSheetX").onclick = () => { sheet.hidden = true; };
    sheet.querySelectorAll("input[data-opt]").forEach(i => i.oninput = () => setOpt(i.dataset.opt, i.value));
    sheet.querySelectorAll(".seg[data-opt]").forEach(g => g.querySelectorAll("button").forEach(b => b.onclick = () => setOpt(g.dataset.opt, b.dataset.v)));
    over.querySelector("#carReset").onclick = () => { Object.assign(cfg, DEF, { tg: cfg.tg }); saveCfg(); sendTrim(); applyView(); paintSheet(); paint(); };
    over.querySelector("#carExplore").onclick = () => { if (C.exploring) C.stop(); else if (!C.explore()) line("The car's busy. Stop it first."); };
    document.addEventListener("visibilitychange", () => { if (!C.driving) return; if (document.hidden) { camStop(); C.stop(); live.ever = false; } else camStart(); });   // (no picture for a screen that's off)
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
    try { window.Behaviors?.did?.("car:a car trick, " + name.replace(/_/g, " ")); } catch {}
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
    if (/^(?:car,? )?(?:learn|measure|test|check|work out|figure out) (?:how fast (?:you|it|the car) (?:go(?:es)?|drives?)|(?:your |its |the car'?s |the |car )?speed)$|^calibrate(?: the car| your speed)?$/.test(s)) {
      const no = await needCar(); if (no) return no;
      note("learn speed when asked");
      return C.learnSpeed() ? "Let me find the two plates on the wall." : "The car's already busy.";
    }
    if (/^(?:car,? )?(?:(?:turn|turning|steering) test|(?:do|run) (?:a |the )?(?:turn|turning|steering) test|learn (?:how (?:to|you) turn|(?:your |to )?(?:turning|steering|turns))|learn to (?:turn|steer))$/.test(s)) {
      const no = await needCar(); if (no) return no;
      note("turning test when asked");
      return C.turnTest() ? "Okay. I'll start with a full circle, so give me a metre of room." : "The car's already busy.";
    }
    if ((m = s.match(/^(?:car,? )?turn (?:the car )?(left|right) (\d{1,3}) degrees$|^(?:car,? )?(?:do |make )?(?:a )?(quarter|half) turn (?:to the )?(left|right)$|^(?:car,? )?turn (?:the car )?(left|right) (?:a )?(quarter|half)(?: turn)?$/))) {
      const no = await needCar(); if (no) return no;
      const dir = m[1] || m[4] || m[5], amt = m[2] ? Math.min(360, +m[2]) : (m[3] || m[6]) === "half" ? 180 : 90;
      return C.turnBy(dir === "left" ? -amt : amt) ? "Okay." : "The car's already busy.";
    }
    // going to a spot: "go to a spot 1 meter ahead and 50 cm left", "drive 2 feet forward and 1 foot right"; "turn around";
    // "come back to the start"; "start here" (this spot becomes the start)
    { const NUM = "(\\d+(?:\\.\\d+)?|a|an|one|two|three|four|five|six|half a)", UNIT = "(cm|centimet(?:er|re)s?|m|met(?:er|re)s?|feet|foot|ft|inch(?:es)?|in)";
      // (the pieces in any order: "1 meter ahead and 50 cm left", "forward 1 meter then right 20 cm", "1 m forward, 20 cm to the right")
      const G = C.spotWords(s, NUM, UNIT);
      if (G) {
        const no = await needCar(); if (no) return no;
        const { ahead, right } = G;
        note(`go to a spot when asked: ${Math.round(ahead)} cm ahead, ${Math.round(right)} cm right`);
        return C.goTo(right, ahead) ? "On my way. I'll stop and look as I go." : "The car's already busy.";
      } }
    // seeking and following: "follow the red laser", "follow the tape", "follow the blue line", "stay between the lines",
    // "find the brightest spot", "go to the light", "find the darkest spot", "car, hide", "follow the wall on the left"
    { const COL = "(red|orange|yellow|green|blue|purple|white|black)", go = async (mode, color, side, ok) => { const no = await needCar(); if (no) return no;
        note(`${mode}${color ? " " + color : ""} when asked`); return C.seekRun(mode, color, side) ? ok : "The car's already busy."; };
      if ((m = s.match(/^(?:car,? )?(?:follow|chase) (?:the |my )?(?:(red|green|blue) )?laser(?: dot| pointer)?$/))) return go("laser", m[1] || "red", 1, "Okay.");
      if ((m = s.match(new RegExp(`^(?:car,? )?(?:follow|drive along|go along) (?:the )?(?:${COL} )?(?:tape|line)(?: on the floor)?$`)))) return go("tape", m[1] || null, 1, "Okay.");
      if ((m = s.match(new RegExp(`^(?:car,? )?(?:stay|drive|keep|go) (?:in )?between (?:the )?(?:${COL} )?(?:lines|tape|tapes|tape lines)$|^(?:car,? )?(?:drive|follow|do) (?:the )?track$`)))) return go("between", m[1] || null, 1, "Okay.");
      if (/^(?:car,? )?(?:find|go to|look for|drive to) (?:the )?(?:brightest (?:spot|area|place|part)(?: in the room)?|light)$/.test(s)) return go("bright", null, 1, "Okay.");
      if (/^(?:car,? )?(?:find|go to|look for|drive to) (?:the )?darkest (?:spot|area|place|part)(?: in the room)?$|^car,? (?:go )?hide$|^hide the car$/.test(s)) return go("dark", null, 1, "Okay.");
      // racing: "race mode" / "time my laps" (his laps), "your turn" / "race the track" / "do 5 laps" (hers), "the start line
      // is red", "the lines are blue", "best times", "race mode off"
      if ((m = s.match(new RegExp(`^(?:the )?start(?:ing)? line is ${COL}$|^(?:the )?(?:track |lane )?lines are ${COL}$`)))) {
        if (m[1]) race.start = m[1]; else race.lane = m[2]; return m[1] ? `Okay, the start line is ${m[1]}.` : `Okay, the lines are ${m[2]}.`; }
      if (/^(?:car,? )?(?:race mode(?: on)?|start (?:a |the )?race|time my laps?|my turn)$/.test(s)) { const no = await needCar(); if (no) return no; C.raceOn("you"); return "Race mode on. Cross the start line to start the clock."; }
      if (/^(?:car,? )?(?:race mode off|stop (?:the )?race|stop timing)$/.test(s)) { C.raceOff(); return `Race over. ${C.raceWords()}`; }
      if (/^(?:car,? )?(?:best (?:lap )?times|who'?s winning|what are the (?:lap )?times|lap times)$/.test(s)) return C.raceWords();
      if ((m = s.match(/^(?:car,? |nessari,? )?(?:your turn|race (?:the|around the|round the) track|do (\d|one|two|three|four|five|ten) laps?)$/))) {
        const no = await needCar(); if (no) return no; const n = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10 }[m[1]] || parseInt(m[1]) || 3;
        note(`race: my turn, ${n} laps`); return C.raceHer(Math.min(10, n)) ? `My turn. ${n} laps.` : "The car's already busy."; }
      if ((m = s.match(/^(?:car,? )?(?:follow|hug) (?:the |a )?wall(?: on (?:the |your )?(left|right))?$/))) return go("wall", null, m[1] === "left" ? -1 : 1, "Okay."); }
    // (these need "car" in them: on their own, "turn around" and "come back" belong to her stick figure's tricks)
    if (/^car,? (?:turn|spin) around$|^(?:turn|spin) the car around$|^car,? face the other way$/.test(s)) {
      const no = await needCar(); if (no) return no;
      return C.turnBy(180) ? "Okay." : "The car's already busy.";
    }
    if (/^car,? (?:come back|go back|drive back|return|go home)(?: to (?:the start|where you started|your start|start))?$|^(?:bring|drive|take) the car back(?: to (?:the start|where it started))?$|^(?:car,? )?go back to (?:the start|where you started)$/.test(s)) {
      const no = await needCar(); if (no) return no;
      note("back to the start when asked");
      return C.goHome() ? "Heading back to where I started." : "The car's already busy.";
    }
    if ((m = s.match(/^(?:car,? )?(?:turn |switch )?(?:the )?(stuck stop|corner limit|side nudge|straight hold|reverse limit|auto ?trim) (on|off)$|^(?:car,? )?(?:turn |switch )(on|off) (?:the )?(stuck stop|corner limit|side nudge|straight hold|reverse limit|auto ?trim)$/))) {
      const name = (m[1] || m[4]).replace("autotrim", "auto trim"), on = (m[2] || m[3]) === "on", key = { "stuck stop": "stuck", "corner limit": "corner", "side nudge": "nudge", "straight hold": "hold", "reverse limit": "reverse", "auto trim": "autotrim" }[name];
      cfg[key] = on ? 1 : 0; saveCfg(); note(`${name} ${on ? "on" : "off"} when asked`); return `${name[0].toUpperCase() + name.slice(1)} ${on ? "on" : "off"}.`;
    }
    if ((m = s.match(/^(?:car,? )?(?:turn |switch )?(?:the )?kick ?start (on|off)$|^(?:car,? )?(?:turn |switch )(on|off) (?:the )?kick ?start$/))) {
      cfg.kick = (m[1] || m[2]) === "on" ? 1 : 0; saveCfg(); note(`kick start ${cfg.kick ? "on" : "off"} when asked`);
      return cfg.kick ? "Kick start on. Slow speeds get a push to get going." : "Kick start off.";
    }
    if ((m = s.match(/^(?:car,? )?(?:turn |switch )?(?:the )?(?:speed )?bubble (on|off)$|^(?:car,? )?(?:turn |switch )(on|off) (?:the )?(?:speed )?bubble$/))) {
      cfg.bubble = (m[1] || m[2]) === "on" ? 1 : 0; saveCfg(); note(`speed bubble ${cfg.bubble ? "on" : "off"} when asked`);
      return cfg.bubble ? "Speed bubble on. I'll slow down near things." : "Speed bubble off. Careful, I won't slow down for anything.";
    }
    if (/^car,? (?:start here|this is (?:the start|home))$|^(?:car,? )?remember this spot as (?:the )?(?:car'?s )?start$/.test(s)) {
      C.posReset(); return "Okay, this is my starting spot.";
    }
    if (/^(?:car,? )?(?:learn|measure|test|check) (?:your |its |the car'?s |the )?speed (?:on|by|with) the (?:tiles|squares|floor)$|^(?:tile|square|floor) speed test$|^(?:do|run) (?:a |the )?(?:tile|square|floor) (?:speed )?test$/.test(s)) {
      const no = await needCar(); if (no) return no;
      note("tile speed test when asked");
      return C.tileSpeed() ? "Let me find the tile lines." : "The car's already busy.";
    }
    if ((m = s.match(/^(?:car,? )?(?:go|drive|move)(?: the car)? (forward|ahead|back|backward|backwards) (one|two|three|four|five|a|an|1|2|3|4|5) (?:tiles?|squares?)$|^(?:car,? )?(?:go|drive|move)(?: the car)? (one|two|three|four|five|a|an|1|2|3|4|5) (?:tiles?|squares?)(?: (forward|ahead|back|backward|backwards))?$/))) {
      const no = await needCar(); if (no) return no;
      const w = m[2] || m[3], d = m[1] || m[4] || "forward", n = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 }[w] || parseInt(w);
      return C.goTiles(n, /back/.test(d)) ? "Okay." : "The car's already busy.";
    }
    if (C.driving && (m = s.match(/^(?:car,? )?this (?:is|spot is|place is) (?:the |my |our )?([a-z][a-z' ]{1,28})$/))) {
      const p = await C.namePlace(m[1].trim());
      return p ? `Got it. The car's at the ${p.name}. I'll know it when it sees it again.` : "I can't get a good look through the car right now.";
    }
    if (/^where(?:'s| is) (?:the |my |your )?car$/.test(s) && C.driving && C.placeName()) return `Last I saw, it was at the ${C.placeName()}.`;
    if (!/\bcar\b|figure (?:8|eight)|victory lap/.test(s)) return null;
    if (/^(?:show |open )?(?:the )?car (?:controls|controller|remote)$|^(?:let me|i want to|can i|i'?ll) drive(?: the car)?$/.test(s)) { C.show(true); await C.refresh(); return C.ready() ? "It's yours. Stick on the left, and that's its camera." : "Here's the drive screen. " + NO_CAR; }
    if (/^(?:what (?:does|can) (?:the|your) car see|what(?:'s| is) (?:in front of|around) (?:the|your) car|(?:have a |take a )?look (?:with|through) the car(?: and tell me what you see)?|what do you see (?:through|with) the car)$/.test(s)) {
      const no = await needCar(); if (no) return no;
      C.see(text); return "Let me look.";
    }
    if (/^(?:(?:car,? )?look around|look around with the car|(?:have|take) a look around with the car|spin the car and look)$/.test(s) && /car/.test(s + (C.driving ? " car" : ""))) {
      const no = await needCar(); if (no) return no;
      if (tricking) return "The car's already busy.";
      C.lookAround(); return "Looking around.";
    }
    if (/^(?:take a (?:picture|photo)|snap a (?:picture|photo)) (?:with|through|from) (?:the |your )?car$|^car,? (?:take a )?(?:picture|photo)$/.test(s)) {
      const no = await needCar(); if (no) return no;
      (async () => { if (await camReady()) C.photo(); })(); return "Say cheese.";
    }
    if (/^(?:watch|see) (?:through|with|from) (?:the |your )?car|car(?:'s)? camera/.test(s))
      { C.show(true); return "Here's the car's camera."; }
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
      return "Say: drive the car forward for two seconds, go to a spot 1 meter ahead and 50 cm left, car come back, car turn around, car back, car left, car right, spin the car, car faster or slower, speed bubble on or off, kick start on or off, stuck stop, corner limit, side nudge, straight hold, reverse limit or auto trim on or off, stop the car. Tap the floor in the picture twice and I drive there. Follow the red laser, follow the tape, stay between the lines, find the light, car hide, follow the wall. On a track: race mode (your laps), your turn (mine), best times. Tricks: car dance, figure eight, victory lap, let the car pick, and car tag. Say explore and I drive it around by its camera. Face it at the two plates on the wall and say learn your speed, and I'll measure how fast it goes; or point it along the tiles and say tile speed test, and turning test. Then: go forward two tiles, turn left a quarter turn. Or hold the stick in Body, or use a controller: R2 forward, L2 back, left stick steers.";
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
