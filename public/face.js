// Nessari's face. Drawn fresh every frame on a canvas; everything eases between moods.
// app.js talks to it through window.Face:
//   Face.setMood(name)        calm happy excited smug annoyed angry sad sleepy confused flirty
//   Face.setTalking(bool)     mouth equalizer on/off
//   Face.kick()               a spoken word just started (mouth pulse)
//   Face.setState(name, on)   listening | thinking | offline
//   Face.setLabel(text)       small HUD label (which brain is up)
//   Face.poke()               activity: wakes her if she dozed off
(() => {
  "use strict";
  const canvas = document.getElementById("face");
  const ctx = canvas.getContext("2d");
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const lerpHue = (a, b, t) => { const d = ((b - a + 540) % 360) - 180; return (a + d * t + 360) % 360; };

  // ---------- moods: every number eases toward its target ----------
  const BASE = { hue: 285, sat: 90, light: 62, open: 0.85, low: 0.1, tilt: 0, pupil: 0.42, browY: 0, browA: 0, browAsym: 0,
    mouth: 0.25, mouthW: 0.9, skew: 0, blush: 0, vents: 0, glitch: 0.02, zzz: 0, sparkle: 0, tear: 0, spin: 1, dim: 1, question: 0 };
  const MOODS = {
    calm: {},
    happy:    { hue: 320, open: 0.72, low: 0.4, pupil: 0.48, browY: -0.35, mouth: 0.85, blush: 0.8, sparkle: 0.5, spin: 1.4 },
    excited:  { hue: 45, sat: 100, open: 1, low: 0.05, pupil: 0.62, browY: -0.75, mouth: 1, sparkle: 1, spin: 3 },
    smug:     { hue: 285, open: 0.5, low: 0.32, browAsym: 0.75, mouth: 0.45, skew: 0.6, spin: 0.7 },
    annoyed:  { hue: 20, open: 0.48, low: 0.22, tilt: 0.45, browY: 0.35, browA: 0.55, mouth: -0.25, vents: 0.35, spin: 0.8 },
    angry:    { hue: 2, sat: 100, light: 58, open: 0.62, low: 0.15, tilt: 0.85, pupil: 0.28, browY: 0.6, browA: 1, mouth: -0.75, vents: 1, glitch: 0.14, spin: 2.2 },
    sad:      { hue: 215, open: 0.72, low: 0.1, tilt: -0.6, pupil: 0.52, browY: -0.1, browA: -0.85, mouth: -0.6, tear: 1, spin: 0.4, dim: 0.85 },
    sleepy:   { hue: 255, light: 55, open: 0.12, low: 0.14, pupil: 0.35, browY: 0.25, mouth: 0.02, zzz: 1, spin: 0.15, dim: 0.55 },
    confused: { hue: 170, open: 0.85, browAsym: -0.8, mouth: -0.12, skew: -0.7, glitch: 0.45, question: 1, spin: 0.5 },
    bored:    { hue: 240, sat: 45, open: 0.45, low: 0.25, tilt: -0.1, pupil: 0.4, browY: 0.2, mouth: -0.05, skew: 0.5, spin: 0.25, dim: 0.8 },
    suspicious: { hue: 95, open: 0.35, low: 0.35, tilt: 0.3, pupil: 0.3, browY: 0.35, browA: 0.4, browAsym: 0.5, mouth: -0.15, skew: -0.4, spin: 0.6 },
    grumpy:   { hue: 32, sat: 70, light: 56, open: 0.4, low: 0.3, tilt: 0.55, pupil: 0.34, browY: 0.55, browA: 0.45, mouth: -0.45, skew: -0.25, vents: 0.2, spin: 0.45, dim: 0.9 },
    amused:   { hue: 300, open: 0.6, low: 0.42, pupil: 0.46, browY: -0.2, browAsym: 0.55, mouth: 0.6, skew: 0.45, sparkle: 0.3, spin: 1.2 },
    relieved: { hue: 140, sat: 70, open: 0.45, low: 0.35, tilt: -0.2, pupil: 0.46, browY: -0.4, browA: -0.3, mouth: 0.45, blush: 0.25, spin: 0.5 },
    flirty:   { hue: 330, open: 0.58, low: 0.32, browY: -0.3, browAsym: 0.3, mouth: 0.6, skew: 0.35, blush: 1, sparkle: 0.35, spin: 1 }
  };
  let mood = "calm";
  const cur = { ...BASE };
  const st = { talking: false, listening: 0, thinking: 0, offline: 0, label: "" };
  let amp = 0, kickV = 0, lastActivity = performance.now();
  // short reactions layered over the mood (flinch, squint...), something to look at, shake, touch ripples
  let trans = null;                         // { until, props }
  let ext = null;                           // { x, y, until } where something outside wants her to look
  let shakeUntil = 0, ripples = [];
  // show effects: disco, rainbow, dance, dizzy, heart_eyes, shades, laser_eyes, glitch_storm, sparkle, strobe
  let fx = { name: null, until: 0 }, flashOn = false;
  // what her pastimes leave on her face (the lipstick, mascara and blush fade over a few minutes), and the voice she
  // hums, sings or talks to Asisel with (mouth only: no sound), and a mouth held open (mascara, blowing on her nails)
  const vfx = { lip: 0, lashL: 0, lashR: 0, blush: 0, talk: 0, hum: 0, mo: 0 };
  let eyeScale = 1, noBlinkUntil = 0, highlight = null, nightDim = 0, gestureTimers = [];
  let blend = {}, blinkRate = 1, sacc = { x: 0, y: 0, next: 0 }, idleDim = 0, idleDimNow = 0;
  const fxOn = n => fx.name === n && nowMs() < fx.until;
  // ---------- facial primitives: small building blocks that behaviors.js combines into thousands of reactions ----------
  // L / R = the eye on the screen's left / right (her right / left eye).
  const prim = {
    sqL: 1, sqR: 1, sqTL: 1, sqTR: 1, sqUntil: 0,      // per-eye openness multipliers (asymmetric squints, one eye open)
    pupil: 1, pupilT: 1, pupilUntil: 0,                // pupil size multiplier
    saccAmp: 1, saccRate: 1, wander: 1, eyeSpeed: 1,   // idle eye darts and drift
    freezeUntil: 0, snapUntil: 0,                      // gaze locked / eyes jump fast
    chew: 0, chewOn: false, chewRate: 1.6, chewPh: 0, swallowT: -1,
    fan: 0, fanT: 0, fanUntil: 0, fanPh: 0, straw: 0, strawOn: false, sip: 0, sipOn: false,   // her cooling fans; the straw she drinks from while charging
    tremble: 0, trembleUntil: 0, puffs: [],
    blinkMs: 130, thinkKind: "online", thinkSince: 0, ahaUntil: 0,
    yawnT: -1, yawnDur: 2.4, yawn: 0,                  // a yawn: eyes squeeze shut while the mouth opens wide
    beat: null, level: null,                           // music beat { bpm, t0 } for dancing in time; battery level 0..1 for the side meters
    tilt: 0, tiltT: 0, tiltUntil: 0,                   // whole-head tilt (curious, confused)
    lean: 0, leanT: 0, leanUntil: 0,                   // leaning in (+) or pulling back (-)
    conv: 0, convT: 0,                                 // eyes converging on something very close
    earL: 0, earR: 0, earTL: 0, earTR: 0, earUntil: 0, earTw: 0   // her two little ears: angle (-1 down .. 1 perked up) and a twitch
  };
  const nowMs = () => performance.now();

  // ---------- eyes: where they look, blinking ----------
  const look = { x: 0, y: 0, tx: 0, ty: 0, next: 0 };
  const tiltIn = { x: 0, y: 0 };
  // (through the page's one shared orientation listener, window.Motion in app.js, which loads after this file: ~12 readings
  // a second is plenty for a tilt of at most three degrees)
  const onOrient = fn => { const go = () => (window.Motion ? Motion.onOrient(fn) : window.addEventListener("deviceorientation", fn)); document.readyState === "loading" ? addEventListener("DOMContentLoaded", go) : go(); };
  onOrient(e => {
    if (e.gamma == null) return;
    tiltIn.x = clamp(e.gamma / 40, -1, 1);
    tiltIn.y = clamp(((e.beta ?? 80) - 75) / 40, -1, 1);
  });
  const blink = { L: 0, R: 0, t: 0, phase: 0, next: 2000, wink: false, double: false };

  // ---------- sizes ----------
  let W = 0, H = 0, DPR = 1, U = 100, CX = 0, CY = 0;
  let hexLayer = null, hexHue = -999, scanPattern = null;
  let traces = [], particles = [], zs = [], sparks = [], tears = [];

  function resize() {
    const r = canvas.getBoundingClientRect();
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    U = Math.min(W * 0.47, H * 0.28);
    CX = W / 2; CY = H * 0.4;
    hexHue = -999; bgHue = -999; fgLayer = null;
    buildScan(); buildTraces(); buildParticles();
  }

  function buildHex(hue) {
    hexLayer = document.createElement("canvas");
    hexLayer.width = canvas.width; hexLayer.height = canvas.height;
    const g = hexLayer.getContext("2d");
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    const s = U * 0.11, h = s * Math.sqrt(3);
    g.strokeStyle = `hsl(${hue},80%,60%)`; g.lineWidth = 0.7;
    for (let row = -1, y = 0; y < H + h; row++, y = row * h / 2) {
      for (let x = (row % 2 ? s * 1.5 : 0); x < W + s * 3; x += s * 3) {
        g.beginPath();
        for (let k = 0; k < 6; k++) { const a = TAU * k / 6; g.lineTo(x + s * Math.cos(a), y + s * Math.sin(a)); }
        g.closePath(); g.stroke();
      }
    }
    hexHue = hue;
  }
  function buildScan() {
    const p = document.createElement("canvas"); p.width = 1; p.height = 3;
    const g = p.getContext("2d"); g.fillStyle = "rgba(0,0,0,0.55)"; g.fillRect(0, 2, 1, 1);
    scanPattern = ctx.createPattern(p, "repeat");
  }
  function buildTraces() {
    traces = [];
    const n = 16;
    for (let i = 0; i < n; i++) {
      const side = i % 4;
      let x = side === 0 ? 0 : side === 1 ? W : rand(0, W);
      let y = side === 2 ? 0 : side === 3 ? H : rand(0, H);
      const pts = [[x, y]];
      for (let k = 0; k < 6; k++) {
        const horiz = (k + i) % 2 === 0;
        const dx = (CX - x), dy = (CY - y);
        const step = rand(0.12, 0.3) * U;
        if (horiz) x += Math.sign(dx || 1) * Math.min(Math.abs(dx), step);
        else y += Math.sign(dy || 1) * Math.min(Math.abs(dy), step);
        if (Math.hypot((x - CX) / 1.3, y - CY) < U * 1.35) break;
        pts.push([x, y]);
      }
      if (pts.length < 2) continue;
      let len = 0; for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      traces.push({ pts, len, p: Math.random(), speed: rand(0.08, 0.25) });
    }
  }
  function buildParticles() {
    particles = Array.from({ length: 40 }, () => ({ x: rand(0, W), y: rand(0, H), v: rand(6, 22), r: rand(0.5, 1.8), ph: rand(0, TAU) }));
  }
  window.addEventListener("resize", resize);

  // Her wires and straw are teal in her everyday colour. As a mood pulls her hue away from that, they go with it.
  const wireHue = () => { const d = ((cur.hue - BASE.hue + 540) % 360) - 180, w = Math.max(0, 1 - Math.abs(d) / 45); return (cur.hue + (((175 - cur.hue + 540) % 360) - 180) * w + 360) % 360; };
  const wire = (dl = 0, a = 1) => `hsla(${wireHue()},${cur.sat}%,${clamp(cur.light + dl - 8 * Math.max(0, 1 - Math.abs(cur.hue - BASE.hue) / 45), 0, 100)}%,${a})`;

  // ---------- helpers ----------
  // Her eyes are teal in her everyday colour too, turning with her moods the way her wires do.
  const iris = (dl = 0, a = 1, dh = 0) => `hsla(${(wireHue() + dh + 360) % 360},${cur.sat}%,${clamp(cur.light + dl - 6, 0, 100)}%,${a})`;
  const col = (dl = 0, a = 1, dh = 0) => `hsla(${(cur.hue + dh + 360) % 360},${cur.sat}%,${clamp(cur.light + dl, 0, 100)}%,${a})`;
  // A glow is a blur pass, and blur passes are the expensive part of a frame. While her brain is working
  // (lowPower) only the big ones stay: the rims of her eyes and her voice.
  let lowPower = false, fpsCap = 30;
  function glow(on, blur = 0.08) { if (on && lowPower && blur < 0.065) on = false; ctx.shadowColor = on ? col(5, 0.9) : "transparent"; ctx.shadowBlur = on ? U * blur : 0; }
  function noise(i, t) { return Math.abs(Math.sin(t * 9 + i * 1.7) * 0.5 + Math.sin(t * 13.3 + i * 0.6) * 0.3 + Math.sin(t * 5.1 + i * 2.9) * 0.2); }
  function pointOnTrace(tr, p) {
    let d = p * tr.len;
    for (let k = 1; k < tr.pts.length; k++) {
      const [x1, y1] = tr.pts[k - 1], [x2, y2] = tr.pts[k], s = Math.hypot(x2 - x1, y2 - y1);
      if (d <= s) return [x1 + (x2 - x1) * d / s, y1 + (y2 - y1) * d / s];
      d -= s;
    }
    return tr.pts[tr.pts.length - 1];
  }

  // ---------- update ----------
  function update(dt, t) {
    const idle = (performance.now() - lastActivity) / 1000;
    const dozing = mood === "calm" && !st.talking && !st.listening && !st.thinking && idle > 180;
    const target = { ...BASE, ...MOODS[dozing ? "sleepy" : mood] };
    for (const [k, v] of Object.entries(blend)) if (k in target) target[k] += v;      // the mind's continuous state, layered on
    target.blush += vfx.blush;
    vfx.lip = Math.max(0, vfx.lip - dt / 240); vfx.lashL = Math.max(0, vfx.lashL - dt / 240); vfx.lashR = Math.max(0, vfx.lashR - dt / 240); vfx.blush = Math.max(0, vfx.blush - dt / 90);
    if (st._thinking && prim.thinkSince) {                       // waiting ages for an answer: growing impatience
      const waited = (nowMs() - prim.thinkSince) / 1000;
      if (waited > 8) { const im = Math.min(1, (waited - 8) / 20); target.browA += im * 0.6; target.tilt += im * 0.4; target.open -= im * 0.15; }
      if (prim.thinkKind === "local") target.open -= 0.12;
    }
    if (nowMs() < prim.ahaUntil) { target.open = 1; target.low = 0; target.browY -= 0.5; target.pupil = 0.55; }   // "aha": the answer arrived
    if (trans && nowMs() < trans.until) Object.assign(target, trans.props); else trans = null;
    const k = 1 - Math.exp(-dt * (trans ? 14 : 5));
    for (const key of Object.keys(BASE)) {
      cur[key] = key === "hue" ? lerpHue(cur.hue, target.hue, k) : lerp(cur[key], target[key], k);
    }
    if (fxOn("disco")) cur.hue = (t * 160) % 360;
    if (fxOn("rainbow")) cur.hue = (t * 45) % 360;
    if (fxOn("glitch_storm")) cur.glitch = 3;
    if (fxOn("sparkle")) cur.sparkle = 1.5;
    if (fxOn("dizzy")) ext = { x: Math.cos(t * 7) * 0.85, y: Math.sin(t * 7) * 0.6, until: nowMs() + 120 };
    st.listening = lerp(st.listening, st._listening ? 1 : 0, k);
    st.thinking = lerp(st.thinking, st._thinking ? 1 : 0, k);
    st.offline = lerp(st.offline, st._offline ? 1 : 0, k);

    // mouth loudness
    kickV *= Math.exp(-dt * 6);
    const ampT = st.talking ? 0.55 + 0.45 * kickV + 0.15 * Math.sin(t * 17)
      : vfx.talk > 0.01 ? vfx.talk * (0.35 + 0.65 * noise(5, t * 0.8)) : vfx.hum > 0.01 ? vfx.hum * (0.12 + 0.08 * Math.sin(t * 5.5)) : 0;
    amp = lerp(amp, ampT, 1 - Math.exp(-dt * (st.talking ? 14 : 6)));

    // where the eyes look: little darts around, up and to the side while thinking, tilt adds parallax
    const frozen = nowMs() < prim.freezeUntil;
    if (t > look.next && !frozen) {
      look.tx = rand(-0.5, 0.5) * prim.wander; look.ty = rand(-0.35, 0.35) * prim.wander;
      if (Math.random() < 0.3) { look.tx = 0; look.ty = 0; }
      look.next = t + rand(0.8, 3.5) / Math.max(0.2, prim.wander < 1 ? 0.5 + prim.wander / 2 : prim.wander);
    }
    let tx = look.tx, ty = look.ty;
    const following = ext && nowMs() < ext.until;
    if (following) { tx = ext.x; ty = ext.y; }
    else if (st._thinking) {
      // a different "thinking" look for each kind of thinking
      const k = prim.thinkKind;
      if (k === "local") { tx = -0.5 + 0.08 * Math.sin(t * 1.1); ty = -0.55; }               // inward: up and to the other side
      else if (k === "visual") { tx = Math.sin(t * 2.2) * 0.8; ty = 0.1; }                   // scanning back and forth
      else if (k === "memory") { tx = -0.6 + 0.15 * Math.sin(t * 0.7); ty = 0.35; }          // down-and-aside, recalling
      else { tx = 0.55 + 0.1 * Math.sin(t * 1.3); ty = -0.6; }                                // online lookup: up and away
    }
    // while thinking she mostly keeps looking at you, glancing away up-and-aside every couple of seconds
    if (st._thinking && following && (t % 2.7) < 0.75) { tx = (Math.floor(t / 2.7) % 2 ? 0.6 : -0.6); ty = -0.55; }
    // microsaccades: tiny involuntary corrections, so a fixed gaze never looks frozen
    if (t > sacc.next && !frozen) { sacc.x = rand(-0.05, 0.05) * prim.saccAmp; sacc.y = rand(-0.04, 0.04) * prim.saccAmp; sacc.next = t + rand(0.35, 1.4) / Math.max(0.2, prim.saccRate); }
    if (!frozen) { tx += sacc.x; ty += sacc.y; } else { tx = look.x; ty = look.y; }
    if (st.talking && !following) { tx *= 0.3; ty *= 0.3; }
    if (!following) { tx += tiltIn.x * 0.6; ty += tiltIn.y * 0.4; }
    const lk = frozen ? 0 : 1 - Math.exp(-dt * (nowMs() < prim.snapUntil ? 30 : 12 * prim.eyeSpeed));

    // squints, pupils, chewing, swallowing, trembling ease toward their targets
    const pk = 1 - Math.exp(-dt * 10);
    if (nowMs() > prim.sqUntil) { prim.sqTL = 1; prim.sqTR = 1; }
    prim.sqL = lerp(prim.sqL, prim.sqTL, pk); prim.sqR = lerp(prim.sqR, prim.sqTR, pk);
    if (nowMs() > prim.pupilUntil) prim.pupilT = 1;
    prim.pupil = lerp(prim.pupil, prim.pupilT, pk);
    const chewing = prim.chewOn && !st.talking && prim.swallowT < 0 && !prim.strawOn;
    prim.chew = lerp(prim.chew, chewing ? 1 : 0, 1 - Math.exp(-dt * 4));
    if (chewing) prim.chewPh += dt * prim.chewRate * TAU;
    if (prim.swallowT >= 0) { prim.swallowT += dt; if (prim.swallowT > 0.8) prim.swallowT = -1; }
    if (nowMs() > prim.trembleUntil) prim.tremble = 0;
    if (nowMs() > prim.tiltUntil) prim.tiltT = 0;
    if (nowMs() > prim.leanUntil) prim.leanT = 0;
    if (nowMs() > prim.earUntil) { prim.earTL = 0; prim.earTR = 0; }
    prim.tilt = lerp(prim.tilt, prim.tiltT, 1 - Math.exp(-dt * 6)); prim.lean = lerp(prim.lean, prim.leanT, 1 - Math.exp(-dt * 8));
    prim.conv = lerp(prim.conv, prim.convT, pk); prim.earL = lerp(prim.earL, prim.earTL, 1 - Math.exp(-dt * 14)); prim.earR = lerp(prim.earR, prim.earTR, 1 - Math.exp(-dt * 14));
    prim.earTw *= Math.exp(-dt * 7);
    if (prim.yawnT >= 0) { prim.yawnT += dt; prim.yawn = Math.sin(Math.PI * Math.min(1, prim.yawnT / prim.yawnDur)) ** 0.7; if (prim.yawnT > prim.yawnDur) { prim.yawnT = -1; prim.yawn = 0; } }
    prim.puffs = prim.puffs.filter(p => (p.life += dt) < 1.4);
    look.x = lerp(look.x, clamp(tx, -1, 1), lk); look.y = lerp(look.y, clamp(ty, -1, 1), lk);

    // blinking (sometimes double, flirty sometimes winks)
    blink.t += dt * 1000;
    if (nowMs() < noBlinkUntil) { blink.phase = 0; blink.L = blink.R = 0; blink.t = 0; }
    else if (blink.phase === 0 && blink.t > blink.next) {
      blink.phase = 1; blink.t = 0;
      blink.wink = mood === "flirty" && Math.random() < 0.35;
      blink.double = !blink.wink && Math.random() < 0.2;
    }
    if (blink.phase) {
      const T = prim.blinkMs, v = blink.t < T ? blink.t / T : blink.t < 2 * T ? 1 - (blink.t - T) / T : 0;
      blink.L = blink.wink ? 0 : v; blink.R = v;
      if (blink.t >= 2 * T) {
        if (blink.double) { blink.double = false; blink.t = 0; }
        else { blink.phase = 0; blink.t = 0; prim.blinkMs = 130; blink.next = (Math.random() < 0.15 ? rand(500, 1200) : rand(2200, 6500)) * blinkRate; blink.L = blink.R = 0; }
      }
    }

    // floating bits
    for (const p of particles) {
      p.y -= p.v * dt * (0.5 + cur.spin * 0.4);
      if (p.y < -5) { p.y = H + 5; p.x = rand(0, W); }
    }
    for (const tr of traces) tr.p = (tr.p + tr.speed * dt * (0.6 + cur.spin * 0.4)) % 1;
    if (cur.zzz > 0.5 && Math.random() < dt * 0.8) zs.push({ x: 0.55 * U, y: -0.55 * U, life: 0, s: rand(0.7, 1.1) });
    zs = zs.filter(z => (z.life += dt) < 3.2);
    if (cur.sparkle > 0.2 && Math.random() < dt * 4 * cur.sparkle) sparks.push({ x: rand(-1, 1) * U, y: rand(-0.7, 0.2) * U, life: 0, s: rand(0.5, 1) });
    sparks = sparks.filter(s => (s.life += dt) < 0.9);
    if (cur.tear > 0.5 && Math.random() < dt * 0.3) tears.push({ side: Math.random() < 0.5 ? -1 : 1, life: 0 });
    tears = tears.filter(d => (d.life += dt) < 2.4);
  }

  // ---------- draw pieces ----------
  // Everything that doesn't move is painted once into two off-screen pictures and then stamped on each frame:
  // the backdrop (glow, hexagons, circuit traces) under her face, and the scan lines and dark corners over it.
  // Painting them fresh every frame was most of the cost of drawing her, and that cost comes out of her brain's share of the processor.
  let bgLayer = null, bgHue = -999, bgDim = -9, fgLayer = null;
  function buildBackdrop() {
    if (!bgLayer || bgLayer.width !== canvas.width || bgLayer.height !== canvas.height) { bgLayer = document.createElement("canvas"); bgLayer.width = canvas.width; bgLayer.height = canvas.height; }
    const g = bgLayer.getContext("2d"); g.setTransform(DPR, 0, 0, DPR, 0, 0);
    const gr = g.createRadialGradient(CX, CY, U * 0.2, CX, CY, Math.max(W, H) * 0.8);
    gr.addColorStop(0, `hsla(${cur.hue},60%,${12 * cur.dim}%,1)`); gr.addColorStop(1, "#05020a");
    g.globalAlpha = 1; g.fillStyle = gr; g.fillRect(0, 0, W, H);
    if (Math.abs(((cur.hue - hexHue + 540) % 360) - 180) > 8 || !hexLayer) buildHex(Math.round(cur.hue));
    g.globalAlpha = 0.06 * cur.dim; g.drawImage(hexLayer, 0, 0, W, H); g.globalAlpha = 1;
    g.lineWidth = 1;
    for (const tr of traces) {
      g.strokeStyle = wire(-10, 0.2 * cur.dim);
      g.beginPath(); tr.pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke();
      const [ex, ey] = tr.pts[tr.pts.length - 1];
      g.fillStyle = wire(0, 0.35 * cur.dim); g.beginPath(); g.arc(ex, ey, 2, 0, TAU); g.fill();
    }
    bgHue = cur.hue; bgDim = cur.dim;
  }
  function buildForeground() {
    fgLayer = document.createElement("canvas"); fgLayer.width = canvas.width; fgLayer.height = canvas.height;
    const g = fgLayer.getContext("2d"); g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.globalAlpha = 0.22; g.fillStyle = scanPattern; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
    const v = g.createRadialGradient(CX, H / 2, Math.min(W, H) * 0.35, CX, H / 2, Math.max(W, H) * 0.75);
    v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,0.6)");
    g.fillStyle = v; g.fillRect(0, 0, W, H);
  }
  function background(t) {
    if (!bgLayer || bgLayer.width !== canvas.width || Math.abs(((cur.hue - bgHue + 540) % 360) - 180) > 5 || Math.abs(cur.dim - bgDim) > 0.05) buildBackdrop();
    ctx.drawImage(bgLayer, 0, 0, W, H);
    // light pulses running along the traces toward her face (a soft halo drawn as a second, fainter dot: no blur needed)
    for (const tr of traces) {
      const [px, py] = pointOnTrace(tr, tr.p);
      ctx.fillStyle = wire(20, 0.16 * cur.dim); ctx.beginPath(); ctx.arc(px, py, 4.5, 0, TAU); ctx.fill();
      ctx.fillStyle = wire(20, 0.7 * cur.dim); ctx.beginPath(); ctx.arc(px, py, 1.6, 0, TAU); ctx.fill();
    }
    if (!lowPower) for (const p of particles) {
      ctx.fillStyle = col(20, (0.25 + 0.25 * Math.sin(t * 2 + p.ph)) * cur.dim);
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
    }
  }

  function hud(t) {
    // big slow rings behind her head
    ctx.save(); ctx.lineWidth = 1;
    ctx.strokeStyle = col(0, 0.09 * cur.dim);
    ctx.setLineDash([U * 0.04, U * 0.07]); ctx.lineDashOffset = -t * 6 * cur.spin;
    ctx.beginPath(); ctx.arc(0, -0.02 * U, 1.32 * U, 0, TAU); ctx.stroke();
    ctx.setLineDash([2, U * 0.05]); ctx.lineDashOffset = t * 10;
    ctx.beginPath(); ctx.arc(0, -0.02 * U, 1.45 * U, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    // two arc sweeps
    ctx.strokeStyle = col(10, 0.22 * cur.dim); ctx.lineWidth = 2;
    const a = t * 0.4 * cur.spin;
    ctx.beginPath(); ctx.arc(0, -0.02 * U, 1.32 * U, a, a + 0.6); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -0.02 * U, 1.32 * U, a + Math.PI, a + Math.PI + 0.35); ctx.stroke();

    // corner brackets
    const bx = Math.min(1.12 * U, W / 2 / 1.02 - 10), top = -0.82 * U, bot = 1.03 * U, L = 0.16 * U;
    ctx.strokeStyle = col(10, 0.45 * cur.dim); ctx.lineWidth = 2;
    for (const [x, y, sx, sy] of [[-bx, top, 1, 1], [bx, top, -1, 1], [-bx, bot, 1, -1], [bx, bot, -1, -1]]) {
      ctx.beginPath(); ctx.moveTo(x, y + sy * L); ctx.lineTo(x, y); ctx.lineTo(x + sx * L, y); ctx.stroke();
    }
    // readouts
    ctx.font = `${Math.round(U * 0.05)}px ui-monospace, monospace`;
    ctx.fillStyle = col(15, 0.5 * cur.dim);
    ctx.textAlign = "left"; ctx.fillText(`NSR-01 // ${mood.toUpperCase()}`, -bx + 6, top + U * 0.09);
    ctx.textAlign = "right";
    const hex = (Math.floor(t * 7) * 2654435761 >>> 0).toString(16).slice(-6).toUpperCase();
    ctx.fillText(`0x${hex}`, bx - 6, bot - U * 0.04);
    if (st.label) { ctx.textAlign = "right"; ctx.fillText(st.label.toUpperCase(), bx - 6, top + U * 0.09); }
    // side ears: a housing around each meter, tied to the temple and cheekbone, with sound rings when she's listening
    for (const s of [-1, 1]) {
      const xe = s * (bx - U * 0.0475), hw2 = U * 0.043, y0 = -0.35 * U, y1 = 0.285 * U;
      ctx.strokeStyle = col(10, 0.5 * cur.dim); ctx.lineWidth = U * 0.008; ctx.fillStyle = "rgba(7,3,13,0.55)";
      ctx.beginPath(); ctx.roundRect(xe - hw2, y0, hw2 * 2, y1 - y0, hw2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = col(5, 0.25 * cur.dim); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(xe - s * hw2, -0.3 * U); ctx.lineTo(s * 0.8 * U, -0.44 * U); ctx.moveTo(xe - s * hw2, 0.22 * U); ctx.lineTo(s * 0.77 * U, 0.2 * U); ctx.stroke();
      const hear = Math.max(st.listening, prim.earTw);
      if (hear > 0.03) for (let i = 0; i < 2; i++) {
        const ph = (t * 1.3 + i * 0.5) % 1;
        ctx.strokeStyle = `hsla(190,100%,65%,${(1 - ph) * 0.6 * hear})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(xe + s * hw2, -0.03 * U, U * (0.03 + ph * 0.07), s > 0 ? -1.1 : Math.PI - 1.1, s > 0 ? 1.1 : Math.PI + 1.1); ctx.stroke();
      }
    }
    // side meters
    for (const s of [-1, 1]) {
      for (let i = 0; i < 8; i++) {
        // left meter: her battery, filled from the bottom (flickers when low). right meter: idle activity.
        const on = s < 0 && prim.level != null ? (7 - i) < Math.max(1, Math.round(prim.level * 8)) && !(prim.level < 0.15 && Math.sin(t * 6) > 0)
          : (Math.sin(t * 3 + i * 0.8 + s) + 1) / 2 > 0.45 + 0.05 * i;
        ctx.fillStyle = col(10, (on ? 0.5 : 0.12) * cur.dim);
        ctx.fillRect(s * (bx - U * 0.03) - (s > 0 ? U * 0.035 : 0), -0.3 * U + i * U * 0.07, U * 0.035, U * 0.04);
      }
    }
    ctx.restore();
  }

  function eye(side, t) {
    const ex = side * 0.42 * U, ey = -0.12 * U, r = 0.25 * U * eyeScale;
    const inner = -side;                         // direction toward the middle of the face
    let bl = side < 0 ? blink.L : blink.R;
    if (eyeShut.side === side && nowMs() < eyeShut.until) bl = 1;
    const swallowing = prim.swallowT >= 0 && prim.swallowT < 0.45;
    const open = cur.open * (1 - bl) * (st._thinking ? 0.9 : 1) * (side < 0 ? prim.sqL : prim.sqR) * (swallowing ? 0.55 : 1) * (1 - prim.yawn * 0.9);
    ctx.save(); ctx.translate(ex, ey);

    // rotating outer rings and ticks
    ctx.lineWidth = U * 0.012; ctx.strokeStyle = col(0, 0.55 * cur.dim);
    ctx.setLineDash([U * 0.07, U * 0.045]); ctx.lineDashOffset = -t * 18 * cur.spin * side;
    ctx.beginPath(); ctx.arc(0, 0, r * 1.28, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    ctx.save(); ctx.rotate(-t * 0.15 * cur.spin * side);
    for (let i = 0; i < 40; i++) {
      const a = TAU * i / 40, long = i % 5 === 0;
      ctx.strokeStyle = col(10, (long ? 0.5 : 0.22) * cur.dim); ctx.lineWidth = long ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 1.4, Math.sin(a) * r * 1.4);
      ctx.lineTo(Math.cos(a) * r * (long ? 1.52 : 1.46), Math.sin(a) * r * (long ? 1.52 : 1.46)); ctx.stroke();
    }
    ctx.restore();
    glow(true, 0.06); ctx.strokeStyle = col(10, 0.8 * cur.dim); ctx.lineWidth = U * 0.02;
    const sa = t * 0.9 * cur.spin * side;
    ctx.beginPath(); ctx.arc(0, 0, r * 1.15, sa, sa + 1.0); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, r * 1.15, sa + Math.PI, sa + Math.PI + 0.5); ctx.stroke();
    glow(false);

    // eyeball
    ctx.save(); ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.clip();
    ctx.fillStyle = "#06020b"; ctx.fillRect(-r, -r, 2 * r, 2 * r);
    const crossed = nowMs() < crossUntil;
    const px = crossed ? -side * r * 0.4 : look.x * r * 0.38 - side * prim.conv * r * 0.22, py = crossed ? r * 0.05 : look.y * r * 0.32;
    // a ball of glass with the iris set down inside it: lit from the upper left, so nothing sits dead centre
    const ig = ctx.createRadialGradient(px - r * 0.22, py - r * 0.26, r * 0.04, px, py, r * 1.02);
    ig.addColorStop(0, iris(30, 1)); ig.addColorStop(0.42, iris(0, 0.97)); ig.addColorStop(0.8, iris(-28, 0.94, 12)); ig.addColorStop(1, "rgba(0,0,0,1)");
    ctx.fillStyle = ig; ctx.beginPath(); ctx.arc(px * 0.6, py * 0.6, r * 0.95, 0, TAU); ctx.fill();
    // light that has gone through and pooled on the far side, opposite the shine
    const cg = ctx.createRadialGradient(px + r * 0.28, py + r * 0.34, 0, px + r * 0.28, py + r * 0.34, r * 0.5);
    cg.addColorStop(0, iris(34, 0.7, -14)); cg.addColorStop(1, iris(20, 0, -14));
    ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(px * 0.6, py * 0.6, r * 0.95, 0, TAU); ctx.fill();
    // iris spokes
    ctx.save(); ctx.translate(px, py); ctx.rotate(t * 0.25 * cur.spin * side);
    ctx.strokeStyle = iris(30, 0.22); ctx.lineWidth = 1;
    const pr = r * (0.2 + cur.pupil * 0.3) * (1 + 0.15 * st.listening) * prim.pupil;
    for (let i = 0; i < 28; i++) {
      const a = TAU * i / 28;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * pr * 1.1, Math.sin(a) * pr * 1.1);
      ctx.lineTo(Math.cos(a) * r * (0.62 + 0.08 * (i % 3)), Math.sin(a) * r * (0.62 + 0.08 * (i % 3))); ctx.stroke();
    }
    ctx.strokeStyle = iris(35, 0.35); ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, TAU); ctx.stroke();
    ctx.strokeStyle = iris(-42, 0.75); ctx.lineWidth = r * 0.09; ctx.beginPath(); ctx.arc(0, 0, r * 0.82, 0, TAU); ctx.stroke();   // the dark ring round the iris
    for (let i = 0; i < 46; i++) {                                                 // fine fibres at uneven depths
      const a = TAU * i / 46 + (i % 5) * 0.04, from = pr * (1.15 + (i % 4) * 0.12), to = r * (0.5 + 0.07 * ((i * 7) % 5));
      ctx.strokeStyle = iris(i % 2 ? 28 : -20, 0.3, (i % 3) * 9 - 9); ctx.lineWidth = i % 3 ? 1 : 2;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * from, Math.sin(a) * from); ctx.lineTo(Math.cos(a + 0.05) * to, Math.sin(a + 0.05) * to); ctx.stroke();
    }
    // pupil
    ctx.fillStyle = "#040006"; ctx.beginPath(); ctx.arc(0, 0, pr, 0, TAU); ctx.fill();
    ctx.strokeStyle = iris(30, 0.9); ctx.lineWidth = 1.5; ctx.stroke();
    ctx.strokeStyle = iris(20, 0.35); ctx.beginPath(); ctx.arc(0, 0, pr * 0.55, 0, TAU); ctx.stroke();
    ctx.restore();
    // the ball curving away at its edge
    const sg = ctx.createRadialGradient(-r * 0.18, -r * 0.22, r * 0.35, 0, 0, r * 1.02);
    sg.addColorStop(0, "rgba(0,0,0,0)"); sg.addColorStop(0.72, "rgba(0,0,0,0.12)"); sg.addColorStop(1, "rgba(0,0,0,0.78)");
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    // the shine on the glass over it, which drifts against her gaze, so it never lines up with the iris
    const gx = -look.x * r * 0.07, gy = -look.y * r * 0.05;
    ctx.lineCap = "round"; ctx.strokeStyle = "rgba(255,255,255,0.2)"; ctx.lineWidth = r * 0.11;
    ctx.beginPath(); ctx.arc(gx, gy, r * 0.76, Math.PI * 1.04, Math.PI * 1.36); ctx.stroke();
    ctx.strokeStyle = iris(38, 0.45); ctx.lineWidth = r * 0.04;
    ctx.beginPath(); ctx.arc(-gx, -gy, r * 0.84, Math.PI * 0.12, Math.PI * 0.4); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.beginPath(); ctx.ellipse(-r * 0.34 + gx, -r * 0.4 + gy, r * 0.14, r * 0.09, -0.7, 0, TAU); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.beginPath(); ctx.arc(r * 0.26 - gx, r * 0.3 - gy, r * 0.045, 0, TAU); ctx.fill();

    // eyelids (they shape the expression)
    const lidFill = "#07030d";
    const topC = -r + (1 - open) * 2 * r * 0.95;
    const yTop = x => topC + cur.tilt * (x * inner / r) * 0.38 * r - 0.22 * r * (1 - (x / r) ** 2) * open;
    ctx.fillStyle = lidFill; ctx.beginPath(); ctx.moveTo(-r * 1.1, -r * 1.1); ctx.lineTo(r * 1.1, -r * 1.1);
    for (let x = r * 1.1; x >= -r * 1.1; x -= r / 12) ctx.lineTo(x, yTop(x));
    ctx.closePath(); ctx.fill();
    const low = clamp(cur.low + bl * 0.15 + prim.chew * 0.07 * (0.5 + 0.5 * Math.sin(prim.chewPh)), 0, 1);
    const botC = r - low * 2 * r * 0.55;
    const yBot = x => botC - 0.4 * r * low * (1 - (x / r) ** 2);
    ctx.beginPath(); ctx.moveTo(-r * 1.1, r * 1.1); ctx.lineTo(r * 1.1, r * 1.1);
    for (let x = r * 1.1; x >= -r * 1.1; x -= r / 12) ctx.lineTo(x, yBot(x));
    ctx.closePath(); ctx.fill();
    // glowing lid edges
    glow(true, 0.05); ctx.strokeStyle = col(15, 0.95 * cur.dim); ctx.lineWidth = U * 0.018;
    ctx.beginPath(); for (let x = -r; x <= r; x += r / 12) ctx.lineTo(x, yTop(x)); ctx.stroke();
    if (low > 0.05) { ctx.beginPath(); for (let x = -r; x <= r; x += r / 12) ctx.lineTo(x, yBot(x)); ctx.stroke(); }
    glow(false);
    ctx.restore();

    // lashes, after mascara: longer toward the outer corner
    const lash = side < 0 ? vfx.lashL : vfx.lashR;
    if (lash > 0.02 && open > 0.08) {
      ctx.strokeStyle = col(20, 0.85 * lash * cur.dim); ctx.lineWidth = U * 0.008; ctx.lineCap = "round";
      for (let i = 0; i < 8; i++) { const f = -0.8 + i * (1.6 / 7), x = f * r, y = Math.max(-r * 0.98, yTop(x)), out = f * -inner, len = r * (0.12 + 0.1 * Math.max(0, out)) * lash, an = -Math.PI / 2 + f * 0.75;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + Math.cos(an) * len * 0.5, y + Math.sin(an) * len, x + Math.cos(an) * len, y + Math.sin(an) * len * 1.1); ctx.stroke(); }
    }
    // rim
    glow(true, 0.07); ctx.strokeStyle = col(10, 0.9 * cur.dim); ctx.lineWidth = U * 0.016;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke(); glow(false);

    // listening: soft ripples around each eye
    if (st.listening > 0.02) {
      for (let i = 0; i < 2; i++) {
        const ph = (t * 0.8 + i * 0.5) % 1;
        ctx.strokeStyle = `hsla(190,100%,65%,${(1 - ph) * 0.5 * st.listening})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, r * (1.3 + ph * 0.6), 0, TAU); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Two small ears on top of her head. They perk up, droop, turn toward sounds and twitch.
  function ears(t) {
    for (const side of [-1, 1]) {
      const a = side < 0 ? prim.earL : prim.earR, tw = prim.earTw * Math.sin(t * 38) * 0.12;
      const sleepy = clamp(1 - cur.open * 1.3, 0, 0.6);                    // ears droop when her eyes do
      ctx.save(); ctx.translate(side * 0.78 * U, -0.66 * U);
      ctx.rotate(side * (0.55 - a * 0.5 + sleepy * 0.8) + tw * side);
      const len = U * (0.2 + 0.05 * Math.max(0, a)), w = U * 0.075;
      glow(true, 0.05); ctx.strokeStyle = col(10, 0.85 * cur.dim); ctx.fillStyle = col(-25, 0.35 * cur.dim); ctx.lineWidth = U * 0.014; ctx.lineJoin = "round";
      ctx.beginPath(); ctx.moveTo(-w, 0); ctx.quadraticCurveTo(-w * 0.6, -len * 0.7, 0, -len); ctx.quadraticCurveTo(w * 0.6, -len * 0.7, w, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = col(30, 0.5 * cur.dim); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, -len * 0.15); ctx.lineTo(0, -len * 0.75); ctx.stroke();
      glow(false); ctx.restore();
    }
  }

  function brows() {
    for (const side of [-1, 1]) {
      const inner = -side;
      const bx = side * 0.42 * U, by = -0.12 * U - 0.25 * U * 1.62 + cur.browY * 0.1 * U - cur.browAsym * side * 0.07 * U;
      const half = 0.21 * U;
      const ix = bx + inner * half, ox = bx - inner * half;
      const iy = by + cur.browA * 0.075 * U, oy = by - cur.browA * 0.035 * U;
      glow(true, 0.06); ctx.strokeStyle = col(10, 0.95 * cur.dim); ctx.lineWidth = U * 0.045; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.quadraticCurveTo(bx, Math.min(iy, oy) - 0.05 * U, ix, iy); ctx.stroke();
      ctx.lineWidth = U * 0.012; ctx.strokeStyle = col(35, 0.6 * cur.dim);
      ctx.beginPath(); ctx.moveTo(ox + inner * 0.03 * U, oy - 0.03 * U); ctx.quadraticCurveTo(bx, Math.min(iy, oy) - 0.09 * U, ix - inner * 0.05 * U, iy - 0.035 * U); ctx.stroke();
      glow(false);
    }
  }

  // Her mouth: two lips that part when she talks, corners that lift into a smile, teeth, a tongue when it's wide
  // open, and her voice (the dancing bars) living inside. The shape wanders between wide, tall and small-round
  // while she talks, so it isn't the same flap for every word. mouthGeo() is shared with the jaw and chin.
  let mg = { w: 1, my: 0, open: 0, round: 0, chewOpen: 0 };
  function mouthGeo(t) {
    const chewOpen = prim.chew * Math.max(0, Math.sin(prim.chewPh));
    const loud = Math.min(1, amp * 1.6);
    const round = st.talking ? clamp((noise(3, t * 0.33) - 0.42) * 2.4, 0, 1) : 0;       // "oo"
    const wide = st.talking ? clamp((noise(7, t * 0.27) - 0.5) * 2.2, 0, 1) : 0;         // "ee"
    const w = 0.66 * U * cur.mouthW * (1 - prim.chew * 0.25) * (1 - prim.sip * 0.45) * (1 - prim.yawn * 0.4) * (1 - 0.3 * round * loud) * (1 + 0.08 * wide * loud);
    const my = 0.45 * U + chewOpen * 0.025 * U;
    const open = clamp(amp * (0.8 + 0.4 * round - 0.35 * wide) + prim.yawn * 1.9 + chewOpen * 0.35 + st.listening * 0.05 + vfx.mo, 0, 2.2) * (prim.swallowT >= 0 ? 0.4 : 1);
    return { w, my, open, round, chewOpen };
  }
  function mouth(t) {
    const { w, my, open, round, chewOpen } = mg;
    const hw = w / 2, oh = open * 0.15 * U;
    const cy = f => my + cur.mouth * 0.11 * U * (1 - f * f) + cur.skew * 0.05 * U * f + cur.question * 0.018 * U * Math.sin(f * 6 + t * 3);
    const prof = f => Math.pow(Math.max(0, 1 - f * f), 0.75 - 0.3 * round);
    const yU = f => cy(f) - oh * 0.3 * prof(f), yL = f => cy(f) + oh * 0.7 * prof(f);            // the inner edges of the lips
    const lipU = U * 0.024, lipL = U * 0.034;
    const oU = f => yU(f) - lipU * (Math.sqrt(Math.max(0, 1 - f * f)) - 0.42 * Math.exp(-((f / 0.17) ** 2)));   // outer upper lip, with a cupid's bow
    const oL = f => yL(f) + lipL * Math.pow(Math.max(0, 1 - f * f), 0.6);
    const S = 28, pts = fn => { for (let i = 0; i <= S; i++) { const f = i / S * 2 - 1; ctx.lineTo(f * hw, fn(f)); } };
    const rpts = fn => { for (let i = S; i >= 0; i--) { const f = i / S * 2 - 1; ctx.lineTo(f * hw, fn(f)); } };

    // philtrum: the two faint lines from her nose to her upper lip
    ctx.strokeStyle = col(5, 0.2 * cur.dim); ctx.lineWidth = 1;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * 0.022 * U, 0.215 * U); ctx.lineTo(s * 0.03 * U, oU(0) - U * 0.008); ctx.stroke(); }

    // inside of the mouth
    ctx.save();
    ctx.beginPath(); pts(yU); rpts(yL); ctx.closePath();
    ctx.fillStyle = "#06020b"; ctx.fill(); ctx.clip();
    if (oh > U * 0.02) {
      const depth = clamp(oh / (U * 0.12), 0, 1);
      // tongue
      if (oh > U * 0.06) {
        ctx.fillStyle = col(-2, 0.42 * depth * cur.dim, 25);
        ctx.beginPath(); ctx.ellipse(Math.sin(t * 2.3) * hw * 0.05, yL(0) + oh * 0.05, hw * (0.5 - 0.12 * round), oh * 0.42, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = col(-20, 0.35 * depth); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, yL(0) - oh * 0.3); ctx.lineTo(0, yL(0)); ctx.stroke();
      }
      // upper teeth: little plates
      const th = Math.min(U * 0.034, oh * 0.4), n = 8, tw = hw * 1.24 / n;
      ctx.fillStyle = col(38, 0.8 * depth * cur.dim, 10);
      for (let i = 0; i < n; i++) { const f = ((i + 0.5) / n * 2 - 1) * 0.62; ctx.beginPath(); ctx.roundRect(f * hw - tw * 0.42, yU(f) - 1, tw * 0.84, th * (1 - 0.35 * f * f), tw * 0.2); ctx.fill(); }
      if (prim.yawn > 0.25 || oh > U * 0.13) {                                              // lower teeth show when it's really wide
        const lt = Math.min(U * 0.02, oh * 0.18);
        ctx.fillStyle = col(30, 0.55 * depth * cur.dim, 10);
        for (let i = 0; i < n; i++) { const f = ((i + 0.5) / n * 2 - 1) * 0.5; ctx.beginPath(); ctx.roundRect(f * hw - tw * 0.36, yL(f) - lt, tw * 0.72, lt + 1, tw * 0.2); ctx.fill(); }
      }
    }
    ctx.restore();

    // her voice: bars along the seam of the lips, growing into the opening as she speaks
    ctx.beginPath();
    const N = 30, bw = (w / N) * 0.5;
    for (let i = 0; i < N; i++) {
      const f = i / (N - 1) * 2 - 1, x = f * hw * 0.94, room = (yL(f) - yU(f));
      let h = U * 0.011 + U * 0.005 * (1 + Math.sin(t * 2 + i * 0.5));
      h += Math.min(room * 0.8, amp * (0.3 + 0.7 * noise(i, t)) * (1 - 0.6 * f * f) * 0.15 * U);
      h += st.listening * Math.abs(Math.sin(t * 5 + i * 0.45)) * 0.03 * U;
      const mid = (yU(f) + yL(f)) / 2 + room * 0.12;
      ctx.roundRect(x - bw / 2, mid - h / 2, bw, h, bw / 2);
    }
    glow(true, 0.07); ctx.fillStyle = col(14, (oh > U * 0.02 ? 0.8 : 0.95) * cur.dim); ctx.fill(); glow(false);

    // lips
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    const lip = vfx.lip, lipHue = lerpHue(cur.hue, 335, lip * 0.8);       // lipstick: fuller, brighter, pinker lips (it wears off)
    ctx.fillStyle = lip > 0.02 ? `hsla(${lipHue},95%,${lerp(cur.light - 18, 60, lip * 0.7)}%,${(0.5 + 0.4 * lip) * cur.dim})` : col(-18, 0.5 * cur.dim);
    ctx.beginPath(); pts(oU); rpts(yU); ctx.closePath(); ctx.fill();
    ctx.beginPath(); pts(yL); rpts(oL); ctx.closePath(); ctx.fill();
    glow(true, 0.05); ctx.strokeStyle = col(12, 0.9 * cur.dim); ctx.lineWidth = U * 0.011;
    ctx.beginPath(); pts(oU); ctx.stroke();
    ctx.beginPath(); pts(oL); ctx.stroke();
    glow(false);
    ctx.strokeStyle = col(25, 0.55 * cur.dim); ctx.lineWidth = 1;
    ctx.beginPath(); pts(yU); ctx.stroke(); ctx.beginPath(); pts(yL); ctx.stroke();
    // a highlight on the lower lip (a wet shine with lipstick on)
    ctx.strokeStyle = lip > 0.02 ? `rgba(255,235,250,${(0.35 + 0.45 * lip) * cur.dim})` : col(40, 0.35 * cur.dim); ctx.lineWidth = U * (0.006 + 0.004 * lip);
    ctx.beginPath(); for (let i = 0; i <= 10; i++) { const f = (i / 10 * 2 - 1) * 0.4; ctx.lineTo(f * hw, yL(f) + lipL * 0.55); } ctx.stroke();

    // the corners: small nodes, and dimples when she's really smiling
    for (const s of [-1, 1]) {
      const x = s * hw, y = cy(s);
      ctx.fillStyle = "#07030d"; ctx.strokeStyle = col(15, 0.85 * cur.dim); ctx.lineWidth = U * 0.008;
      ctx.beginPath(); ctx.arc(x + s * U * 0.012, y, U * 0.016, 0, TAU); ctx.fill(); ctx.stroke();
      const sm = clamp((cur.mouth - 0.4) / 0.6, 0, 1), fr = clamp((-cur.mouth - 0.3) / 0.7, 0, 1);
      if (sm > 0.02) { ctx.strokeStyle = col(15, 0.6 * sm * cur.dim); ctx.lineWidth = U * 0.008; ctx.beginPath(); ctx.arc(x + s * U * 0.03, y - U * 0.01, U * 0.055, s > 0 ? -0.9 : Math.PI - 0.9, s > 0 ? 0.9 : Math.PI + 0.9); ctx.stroke(); }
      if (fr > 0.02) { ctx.strokeStyle = col(5, 0.45 * fr * cur.dim); ctx.lineWidth = U * 0.007; ctx.beginPath(); ctx.moveTo(x + s * U * 0.03, y + U * 0.01); ctx.lineTo(x + s * U * 0.055, y + U * 0.07); ctx.stroke(); }
    }

    // swallow: a little "gulp" of light slides down from the mouth
    if (prim.swallowT >= 0) {
      const p = prim.swallowT / 0.8;
      ctx.fillStyle = col(25, (1 - p) * 0.9); glow(true, 0.05);
      ctx.beginPath(); ctx.arc(0, my + U * (0.08 + p * 0.3), U * 0.025 * (1 - p * 0.5), 0, TAU); ctx.fill(); glow(false);
    }
    // burps and puffs
    for (const pf of prim.puffs) {
      const p = pf.life / 1.4;
      ctx.strokeStyle = col(30, (1 - p) * 0.7); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(pf.x * U + Math.sin(p * 8) * U * 0.02, my - U * 0.05 - p * U * 0.4, U * (0.03 + p * 0.05) * pf.s, 0, TAU); ctx.stroke();
    }
  }

  // The rest of her head: a jawline that drops when her mouth opens, a chin node that pulses with her voice,
  // cheekbone, jaw and temple nodes, a band across the forehead with a sensor in the middle, and a nose.
  function structure(t) {
    const jaw = mg.open * 0.05 * U, smile = clamp(cur.mouth, -1, 1), a = cur.dim;
    const Tn = [0.8 * U, -0.44 * U], Cn = [0.77 * U, (0.2 - smile * 0.035) * U], Jn = [0.55 * U, 0.68 * U + jaw * 0.6], CHy = 0.9 * U + jaw;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    // jawline and forehead band
    ctx.strokeStyle = col(5, 0.34 * a); ctx.lineWidth = U * 0.009;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * Tn[0], Tn[1]);
      ctx.quadraticCurveTo(s * 0.87 * U, -0.1 * U, s * Cn[0], Cn[1]);
      ctx.quadraticCurveTo(s * 0.75 * U, 0.52 * U + jaw * 0.3, s * Jn[0], Jn[1]);
      ctx.quadraticCurveTo(s * 0.3 * U, CHy + 0.03 * U, s * 0.075 * U, CHy);
      ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(-Tn[0], Tn[1]); ctx.quadraticCurveTo(0, -1.06 * U, Tn[0], Tn[1]); ctx.stroke();
    // fine lines tying things together: cheekbone to the corner of the mouth, jaw to chin
    ctx.strokeStyle = wire(5, 0.32 * a); ctx.lineWidth = 1;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * Cn[0], Cn[1]); ctx.lineTo(s * (mg.w / 2 + U * 0.03), mg.my + cur.skew * 0.05 * U * s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(s * Jn[0], Jn[1]); ctx.lineTo(s * 0.06 * U, CHy - 0.03 * U); ctx.stroke();
      // smile lines from the nose to the mouth, only when she's beaming
      const sm = clamp((smile - 0.35) / 0.65, 0, 1);
      if (sm > 0.02) { ctx.strokeStyle = col(8, 0.3 * sm * a); ctx.beginPath(); ctx.moveTo(s * 0.11 * U, 0.2 * U); ctx.quadraticCurveTo(s * 0.3 * U, 0.3 * U, s * (mg.w / 2 + U * 0.07), mg.my - 0.03 * U); ctx.stroke(); ctx.strokeStyle = wire(5, 0.32 * a); }
    }
    // nodes
    const node = (x, y, r) => { ctx.fillStyle = "#07030d"; ctx.strokeStyle = col(15, 0.75 * a); ctx.lineWidth = U * 0.008; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.stroke(); };
    for (const s of [-1, 1]) { node(s * Tn[0], Tn[1], U * 0.016); node(s * Cn[0], Cn[1], U * 0.02); node(s * Jn[0], Jn[1], U * 0.016); }
    // forehead sensor: a diamond that lights up while she's thinking
    const fy = -0.75 * U, fr = U * 0.036, think = st.thinking;
    ctx.fillStyle = "#07030d"; ctx.strokeStyle = col(15, 0.75 * a); ctx.lineWidth = U * 0.008;
    ctx.beginPath(); ctx.moveTo(0, fy - fr); ctx.lineTo(fr * 0.8, fy); ctx.lineTo(0, fy + fr); ctx.lineTo(-fr * 0.8, fy); ctx.closePath(); ctx.fill(); ctx.stroke();
    glow(true, 0.05); ctx.fillStyle = col(30, (0.35 + 0.6 * think * (0.6 + 0.4 * Math.sin(t * 9)) + 0.15 * Math.sin(t * 1.7)) * a);
    ctx.beginPath(); ctx.arc(0, fy, fr * (0.3 + 0.12 * think), 0, TAU); ctx.fill(); glow(false);
    // chin node: a hexagon with a core that pulses with her voice
    const cr = U * 0.05;
    ctx.strokeStyle = col(5, 0.3 * a); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, CHy - cr); ctx.lineTo(0, mg.my + mg.open * 0.105 * U + U * 0.05); ctx.stroke();
    ctx.fillStyle = "#07030d"; ctx.strokeStyle = col(15, 0.85 * a); ctx.lineWidth = U * 0.01;
    ctx.beginPath(); for (let i = 0; i < 6; i++) { const an = TAU * i / 6 + Math.PI / 6; ctx.lineTo(Math.cos(an) * cr, CHy + Math.sin(an) * cr); } ctx.closePath(); ctx.fill();
    glow(true, 0.05); ctx.stroke();
    ctx.fillStyle = col(28, (0.45 + 0.55 * Math.min(1, amp * 1.4)) * a);
    ctx.beginPath(); ctx.arc(0, CHy, cr * (0.28 + 0.3 * Math.min(1, amp)), 0, TAU); ctx.fill(); glow(false);
    for (const s of [-1, 1]) { ctx.strokeStyle = col(15, 0.5 * a); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(s * cr * 1.25, CHy); ctx.lineTo(s * cr * 1.7, CHy); ctx.stroke(); }
    // nose: bridge, tip and nostrils (it glows when it's booped)
    const boop = nowMs() < crossUntil ? 1 : 0;
    ctx.strokeStyle = col(10 + 25 * boop, (0.42 + 0.5 * boop) * a); ctx.lineWidth = U * 0.008;
    if (boop) glow(true, 0.06);
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * 0.045 * U, -0.03 * U); ctx.quadraticCurveTo(s * 0.03 * U, 0.1 * U, s * 0.068 * U, 0.165 * U);
      ctx.quadraticCurveTo(s * 0.075 * U, 0.2 * U, s * 0.04 * U, 0.198 * U); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(-0.028 * U, 0.2 * U); ctx.quadraticCurveTo(0, 0.222 * U, 0.028 * U, 0.2 * U); ctx.stroke();
    glow(false);
  }

  function cheeks(t) {
    if (prim.chew > 0.03) {
      for (const s of [-1, 1]) {
        const puff = prim.chew * (0.5 + 0.5 * Math.sin(prim.chewPh + 0.6 + (s > 0 ? 0.3 : 0)));
        ctx.strokeStyle = col(15, 0.45 * puff * cur.dim); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(s * 0.5 * U, 0.42 * U, U * (0.07 + 0.03 * puff), s > 0 ? -0.9 : Math.PI - 0.9 + 0.9 * 0, s > 0 ? 0.9 : Math.PI + 0.9); ctx.stroke();
      }
    }
    if (cur.blush > 0.02) {
      for (const s of [-1, 1]) {
        const x = s * 0.5 * U, y = 0.2 * U;
        const g = ctx.createRadialGradient(x, y, 0, x, y, U * 0.16);
        g.addColorStop(0, `hsla(340,100%,65%,${0.38 * cur.blush})`); g.addColorStop(1, "hsla(340,100%,65%,0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, U * 0.17, U * 0.09, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = `hsla(340,100%,75%,${0.7 * cur.blush})`; ctx.lineWidth = 2;
        for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(x + i * U * 0.045 - U * 0.012, y + U * 0.025); ctx.lineTo(x + i * U * 0.045 + U * 0.012, y - U * 0.025); ctx.stroke(); }
      }
    }
    if (cur.vents > 0.02) {
      for (const s of [-1, 1]) {
        const a = cur.vents * (0.55 + 0.45 * Math.sin(t * 9 + s));
        ctx.save(); ctx.translate(s * 0.86 * U, 0.12 * U); ctx.rotate(s * -0.35);
        ctx.shadowColor = "rgba(255,40,40,0.9)"; ctx.shadowBlur = U * 0.06;
        ctx.fillStyle = `rgba(255,60,50,${a})`;
        for (let i = 0; i < 3; i++) ctx.fillRect(-U * 0.06, i * U * 0.05 - U * 0.05, U * 0.12, U * 0.022);
        ctx.restore();
      }
    }
  }

  function extras(t) {
    // sleepy Zs
    ctx.font = `bold ${Math.round(U * 0.12)}px ui-monospace, monospace`; ctx.textAlign = "center";
    for (const z of zs) {
      const p = z.life / 3.2;
      ctx.fillStyle = col(25, (1 - p) * 0.9);
      ctx.save(); ctx.translate(z.x + p * U * 0.5 + Math.sin(p * 9) * U * 0.05, z.y - p * U * 0.7); ctx.scale(z.s * (0.6 + p), z.s * (0.6 + p));
      ctx.fillText("z", 0, 0); ctx.restore();
    }
    // confused question marks
    if (cur.question > 0.05) {
      ctx.font = `bold ${Math.round(U * 0.2)}px system-ui, sans-serif`;
      ctx.fillStyle = col(20, 0.8 * cur.question);
      ctx.fillText("?", 0.92 * U, -0.58 * U + Math.sin(t * 2.2) * U * 0.04);
      ctx.font = `bold ${Math.round(U * 0.12)}px system-ui, sans-serif`;
      ctx.fillText("?", 1.08 * U, -0.75 * U + Math.sin(t * 2.2 + 1) * U * 0.04);
    }
    // sparkles
    for (const s of sparks) {
      const p = s.life / 0.9, a = Math.sin(p * Math.PI), sz = U * 0.05 * s.s * a;
      ctx.fillStyle = `rgba(255,255,255,${a * 0.9})`; ctx.beginPath();
      ctx.moveTo(s.x, s.y - sz); ctx.quadraticCurveTo(s.x, s.y, s.x + sz, s.y); ctx.quadraticCurveTo(s.x, s.y, s.x, s.y + sz);
      ctx.quadraticCurveTo(s.x, s.y, s.x - sz, s.y); ctx.quadraticCurveTo(s.x, s.y, s.x, s.y - sz); ctx.fill();
    }
    // tears
    for (const d of tears) {
      const p = d.life / 2.4, x = d.side * 0.42 * U + -d.side * 0.12 * U, y = 0.1 * U + p * p * U * 0.55;
      ctx.fillStyle = `hsla(200,100%,75%,${(1 - p) * 0.85})`;
      ctx.beginPath(); ctx.moveTo(x, y - U * 0.05); ctx.quadraticCurveTo(x + U * 0.03, y, x, y + U * 0.025); ctx.quadraticCurveTo(x - U * 0.03, y, x, y - U * 0.05); ctx.fill();
    }
    // a word in the HUD beside her mouth ("DON'T.")
    if (say && nowMs() < say.until && nowMs() > (say.at || 0)) {
      const k = Math.min(1, (say.until - nowMs()) / 400);
      ctx.font = `bold ${Math.round(U * 0.06)}px ui-monospace, monospace`; ctx.textAlign = "left"; ctx.fillStyle = col(25, 0.9 * k);
      ctx.fillText(say.text, 0.42 * U, 0.66 * U); ctx.strokeStyle = col(15, 0.5 * k); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0.36 * U, 0.52 * U); ctx.lineTo(0.41 * U, 0.62 * U); ctx.stroke();
    }
    // thinking: dots orbiting over her head
    if (st.thinking > 0.02) {
      for (let i = 0; i < 3; i++) {
        const a = t * 3 + i * TAU / 3;
        ctx.fillStyle = col(30, 0.9 * st.thinking);
        ctx.beginPath(); ctx.arc(Math.cos(a) * U * 0.22, -0.95 * U + Math.sin(a) * U * 0.06, U * 0.025 * (1 + 0.3 * Math.sin(a)), 0, TAU); ctx.fill();
      }
    }
  }

  function touchRipples(dt) {
    ripples = ripples.filter(r => (r.life += dt) < 0.6);
    for (const r of ripples) {
      const p = r.life / 0.6;
      ctx.strokeStyle = col(25, (1 - p) * 0.8); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(r.x, r.y, 8 + p * U * 0.25, 0, TAU); ctx.stroke();
    }
  }

  function overlays(t) {
    if (st.offline > 0.02) {
      if (!lowPower) { ctx.fillStyle = `rgba(255,200,0,${0.05 * st.offline})`; ctx.fillRect(0, 0, W, H); }
      ctx.font = `${Math.round(U * 0.05)}px ui-monospace, monospace`; ctx.textAlign = "center";
      ctx.fillStyle = `rgba(255,210,60,${0.8 * st.offline})`;
      ctx.fillText("OFFLINE BRAIN", CX, CY - 0.95 * U);
    }
    // a slow bright band rolling down
    if (!lowPower) {
      const by = ((t * 0.12) % 1.3) * H - 0.15 * H;
      const g = ctx.createLinearGradient(0, by, 0, by + H * 0.12);
      g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.5, `hsla(${cur.hue},100%,80%,0.05)`); g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g; ctx.fillRect(0, by, W, H * 0.12);
    }
    // scan lines and dark corners (painted once, stamped each frame)
    if (!fgLayer || fgLayer.width !== canvas.width || fgLayer.height !== canvas.height) buildForeground();
    ctx.drawImage(fgLayer, 0, 0, W, H);
  }

  let glitchUntil = 0;
  function glitch(t) {
    if (t > glitchUntil && Math.random() < cur.glitch * 0.03) glitchUntil = t + rand(0.06, 0.18);
    if (t > glitchUntil) return;
    const n = 3 + Math.floor(Math.random() * 4);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i < n; i++) {
      const y = Math.floor(rand(0, canvas.height)), h = Math.floor(rand(4, 30) * DPR), dx = Math.floor(rand(-1, 1) * U * 0.08 * DPR);
      ctx.drawImage(canvas, 0, y, canvas.width, h, dx, y, canvas.width, h);
    }
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = `hsla(${(cur.hue + 180) % 360},100%,50%,0.06)`; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  // ---------- frame loop ----------
  // what hands.js needs from here to draw her hands in the same style, in the same place
  const handEnv = { ctx, col, glow, cur, st, prim, get U() { return U; }, get CX() { return CX; }, get CY() { return CY; }, get W() { return W; }, get H() { return H; },
    get amp() { return amp; }, get mood() { return mood; }, get mouth() { return mg; }, get look() { return look; } };
  let last = performance.now();
  let paused = false;                                   // her screen is dark (dark.js): keep time, draw nothing
  // How fast to draw right now. 30 a second normally, 15 while her brain is working, and 9 when she's dozing: the
  // screen is dimmed because nobody has been in front of her for a while (behaviors.js), or she's asleep (mind.js),
  // and nothing has happened for a few seconds. Any touch, poke, word, mood or state change is activity and brings
  // the full rate straight back. (No auto screen-off here: that's dark.js's business.)
  function wantFps() {
    let f = lowPower ? Math.min(15, fpsCap) : fpsCap;
    const quiet = performance.now() - lastActivity > 5000 && !st.talking && !st.listening && !st.thinking && !gest;
    if (quiet && (idleDim > 0 || window.Mind?.isSleeping?.())) f = Math.min(f, 9);
    return f;
  }
  // ---------- her fans, and the straw ----------
  // Two little cooling fans low on the sides of her face, under her ears. They idle slowly, and spin up when the
  // phone is warm, when she's thinking hard, while she talks, while she charges, when she's worked up, and in short
  // whirrs of their own every minute or so; at speed they blow little streams of air out to the sides.
  // The straw (her own design): a bendy straw that clips onto the charging cable, so she can sip the power instead of
  // chugging it off the cable. A tiny flow valve lets it through only under fifty percent; a spill guard over the
  // clip, because Asisel would try to dust it; and a slurp when she hits full (behaviors.js).
  let fanBurstAt = performance.now() + 20000;
  function fanTarget(t) {
    let f = 0.04;
    const temp = typeof hw !== "undefined" && hw?.battery?.temperature;
    if (temp) f = Math.max(f, clamp((temp - 35) / 7, 0, 1));
    if (typeof hw !== "undefined" && hw?.battery?.status === "CHARGING") f = Math.max(f, 0.35);
    f = Math.max(f, st.thinking * 0.65, st.talking ? 0.3 : 0, mood === "excited" ? 0.55 : 0, mood === "angry" ? 1 : mood === "annoyed" ? 0.5 : 0, cur.vents * 0.9);
    if (nowMs() < prim.fanUntil) f = Math.max(f, prim.fanT);
    if (nowMs() > fanBurstAt) { fanBurstAt = nowMs() + rand(35000, 90000); if (!paused) { prim.fanT = rand(0.5, 0.95); prim.fanUntil = nowMs() + rand(2500, 7000); } }
    return f;
  }
  function fans(t, dt) {
    prim.fan = lerp(prim.fan, fanTarget(t), 1 - Math.exp(-dt * 1.6));
    prim.fanPh += dt * (1.2 + 26 * prim.fan);
    const a = cur.dim, f = prim.fan;
    for (const s of [-1, 1]) {
      const x = s * 0.9 * U, y = 0.47 * U, r = 0.08 * U;
      ctx.strokeStyle = col(5, 0.25 * a); ctx.lineWidth = 1;                                                  // tied to her cheekbone
      ctx.beginPath(); ctx.moveTo(x - s * r * 0.7, y - r * 0.7); ctx.lineTo(s * 0.79 * U, 0.23 * U); ctx.stroke();
      ctx.fillStyle = "#07030d"; ctx.strokeStyle = col(10, (0.45 + 0.35 * f) * a); ctx.lineWidth = U * 0.008;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); if (f > 0.25) glow(true, 0.04 + 0.04 * f); ctx.stroke(); glow(false);
      ctx.strokeStyle = col(0, 0.2 * a); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, r * 0.82, 0, TAU); ctx.stroke();
      for (let i = 0; i < 12; i++) { const an = i / 12 * TAU; ctx.beginPath(); ctx.moveTo(x + Math.cos(an) * r * 0.86, y + Math.sin(an) * r * 0.86); ctx.lineTo(x + Math.cos(an) * r * 0.95, y + Math.sin(an) * r * 0.95); ctx.stroke(); }
      // the blades, blurring into a disc as they speed up
      if (f > 0.55) { ctx.fillStyle = col(15, 0.12 * f * a); ctx.beginPath(); ctx.arc(x, y, r * 0.78, 0, TAU); ctx.fill(); }
      ctx.fillStyle = col(15, (0.55 - 0.25 * Math.max(0, f - 0.55)) * a);
      const ph = prim.fanPh * s;
      for (let i = 0; i < 5; i++) {
        const an = ph + i / 5 * TAU; ctx.beginPath(); ctx.moveTo(x + Math.cos(an) * r * 0.18, y + Math.sin(an) * r * 0.18);
        ctx.quadraticCurveTo(x + Math.cos(an + 0.5) * r * 0.55, y + Math.sin(an + 0.5) * r * 0.55, x + Math.cos(an + 0.35) * r * 0.76, y + Math.sin(an + 0.35) * r * 0.76);
        ctx.lineTo(x + Math.cos(an - 0.12) * r * 0.76, y + Math.sin(an - 0.12) * r * 0.76);
        ctx.quadraticCurveTo(x + Math.cos(an + 0.05) * r * 0.45, y + Math.sin(an + 0.05) * r * 0.45, x + Math.cos(an - 0.4) * r * 0.18, y + Math.sin(an - 0.4) * r * 0.18); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = "#07030d"; ctx.strokeStyle = col(20, 0.8 * a); ctx.lineWidth = U * 0.006; ctx.beginPath(); ctx.arc(x, y, r * 0.17, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = col(30, (0.3 + 0.6 * f) * a); ctx.beginPath(); ctx.arc(x, y, r * 0.07, 0, TAU); ctx.fill();
      // the air it moves
      if (f > 0.2) { ctx.lineWidth = U * 0.006; ctx.lineCap = "round";
        for (let i = 0; i < 4; i++) { const k = (t * (0.8 + f) + i / 4) % 1, yy = y + (i - 1.5) * r * 0.45 + Math.sin(t * 6 + i) * r * 0.08, x1 = x + s * (r * 1.1 + k * U * 0.22), x2 = x1 + s * U * (0.04 + 0.05 * f);
          ctx.strokeStyle = `hsla(190,100%,75%,${(1 - k) * 0.55 * (f - 0.2) * a})`; ctx.beginPath(); ctx.moveTo(x1, yy); ctx.quadraticCurveTo((x1 + x2) / 2, yy - r * 0.15 * Math.sin(k * 6 + i), x2, yy); ctx.stroke(); } }
    }
  }
  // What her hands do with it. Every act is a path in face units (x to the screen's right, y down from the middle of
  // her face) for the straw's top end and its bend, and where each hand is, second by second; hands.js follows
  // Face's lead (Hands.lead) while one runs. pull: a hand takes it from the clip up to her mouth. away: back down
  // into the guard. fidget: she worries it in her teeth and jiggles it. bend: two hands kink it this way and that.
  // share_you: out of her mouth and held toward you ("want some?"). share_rock: lowered to Asisel, who flares; he
  // gets a pebble stuck in it, and it rattles up to her when she puts it back in her mouth.
  const SACT = { pull: 2.2, away: 2.2, fidget: 3.4, bend: 3.6, share_you: 4.2, share_rock: 4.8 };
  let sAct = null, sHands = null, pebbleAt = -1;
  const sm = (s, a, b) => { const k = clamp((s - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const mix = (p, q, k) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
  const PINCH = [0.6, 0.7, 0.9, 1, 1];
  const handAt = (p, side = 1, o = {}) => ({ x: side * p[0] + 0.03, y: p[1] + 0.14, rot: side > 0 ? -0.25 : -0.25, s: 0.85, a: 1, f: PINCH, spread: 0.2, ...o });
  function strawGeo(t) {
    const M = [mg.w * 0.18 / U, mg.my / U + 0.005], K0 = [0.52, 0.64], G = [0.76, 0.74], stub = [0.74, 0.66];
    let top = M, bend = K0, L = null, R = null, open = 0;
    if (sAct) {
      const s = (nowMs() - sAct.t0) / 1000, n = sAct.name;
      if (s > SACT[n]) { if (n === "away") prim.strawOn = false; if (n === "share_rock") pebbleAt = nowMs(); sAct = null; }
      else if (n === "pull" || n === "away") {
        const k = n === "pull" ? sm(s, 0.5, 1.5) : 1 - sm(s, 0.6, 1.6);
        top = mix(stub, M, k); bend = mix(mix(G, top, 0.5), K0, k);
        const grab = n === "pull" ? s < 1.8 : s > 0.25;
        if (grab) R = handAt(n === "pull" && s < 0.5 ? mix([0.62, 1.1], stub, sm(s, 0, 0.5)) : top);
      } else if (n === "fidget") {
        const w = sm(s, 0, 0.4) * (1 - sm(s, 3.0, 3.4));
        top = [M[0] + Math.sin(s * 5.5) * 0.035 * w, M[1] + Math.sin(s * 3.1) * 0.012 * w];
        bend = [K0[0] + Math.sin(s * 3.3) * 0.06 * w, K0[1] + Math.cos(s * 4.1) * 0.05 * w];
        if (s > 0.2 && s < 3.1) R = handAt(bend, 1, { wob: { rot: 0.15, hz: 3 } });
      } else if (n === "bend") {
        bend = mix(mix(mix(K0, [0.38, 0.84], sm(s, 0.4, 1.3)), [0.64, 0.48], sm(s, 1.4, 2.4)), K0, sm(s, 2.6, 3.3));
        if (s > 0.2 && s < 3.4) { R = handAt(bend); L = handAt(mix(top, bend, 0.45), -1, { rot: 0.3 }); }
      } else if (n === "share_you" || n === "share_rock") {
        const you = n === "share_you", far = you ? [0.04, 0.74] : [0.03, 1.02], end = you ? 3.6 : 4.0;
        const k = sm(s, 0.6, 1.5) * (1 - sm(s, end - 0.9, end));
        top = mix(M, far, k); bend = mix(K0, you ? [0.5, 0.78] : [0.48, 0.9], k); open = you ? k : 0;
        if (s > 0.15 && s < end + 0.25) R = handAt(top, 1, s > 1.5 && s < end - 0.9 ? { wob: { y: 0.01, hz: 1.4 } } : {});
        if (you && s > 1.5 && s < 1.6 && !sAct.said) { sAct.said = true; trans = { until: nowMs() + 1800, props: { browY: -0.45, browAsym: 0.4, mouth: 0.5, open: 0.95 } }; }
        if (!you && s > 1.7 && !sAct.flared) { sAct.flared = true; azPokeAt = nowMs(); }
      }
    }
    sHands = L || R ? { L, R } : null;
    return { top, bend, open, M };
  }
  function straw(t, dt) {
    const valveOpen = prim.level == null || prim.level < 0.5;                            // her flow valve: power only comes up it under fifty percent
    const out = prim.strawOn || !!sAct;
    prim.straw = lerp(prim.straw, out ? 1 : 0, 1 - Math.exp(-dt * (out ? 6 : 3)));
    const geo = strawGeo(t), atMouth = !sAct || sAct.name === "fidget";
    prim.sip = lerp(prim.sip, prim.sipOn && valveOpen && atMouth && !st.talking && prim.straw > 0.85 ? 1 : 0, 1 - Math.exp(-dt * 6));
    if (prim.straw < 0.02) return;
    const k = prim.straw, a = cur.dim * k;
    // the charging cable, coming up from the bottom of the screen
    const cx = 0.76 * U, clipY = 0.85 * U;
    ctx.save(); ctx.globalAlpha = k;
    ctx.strokeStyle = wire(-5, 0.75 * cur.dim); ctx.lineWidth = U * 0.024; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(cx + U * 0.06, H); ctx.quadraticCurveTo(cx + U * 0.1, clipY + 0.4 * U, cx, clipY + 0.12 * U); ctx.lineTo(cx, clipY - 0.03 * U); ctx.stroke();
    ctx.strokeStyle = "rgba(7,3,13,0.8)"; ctx.lineWidth = U * 0.01; ctx.stroke();
    ctx.restore();
    ctx.save();
    // the clip on the cable: two jaws round it, a hinge pin
    ctx.fillStyle = "rgba(7,3,13,0.95)"; ctx.strokeStyle = wire(15, 0.9 * a); ctx.lineWidth = U * 0.007;
    ctx.beginPath(); ctx.roundRect(cx - U * 0.035, clipY - U * 0.03, U * 0.07, U * 0.075, U * 0.012); ctx.fill(); glow(true, 0.04); ctx.stroke(); glow(false);
    for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(cx + sd * U * 0.035, clipY - U * 0.01); ctx.lineTo(cx + sd * U * 0.05, clipY + U * 0.005); ctx.lineTo(cx + sd * U * 0.035, clipY + U * 0.03); ctx.stroke(); }
    ctx.fillStyle = wire(25, 0.8 * a); ctx.beginPath(); ctx.arc(cx, clipY + U * 0.025, U * 0.007, 0, TAU); ctx.fill();
    // the straw: from the guard up through the valve, a bend, to wherever its top end is; striped, ridged at the bend
    const vy = clipY - U * 0.14, end = [cx, clipY - U * 0.07], B = [geo.bend[0] * U, geo.bend[1] * U], T = [geo.top[0] * U, geo.top[1] * U];
    const path = () => { ctx.beginPath(); ctx.moveTo(...end); ctx.lineTo(cx, vy); ctx.lineTo(...B); ctx.lineTo(...T); };
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    // a round glossy tube: dark at its rim, teal through the middle, a soft light and then a hard shine off to one side
    const tube = (w, colour, dx = 0, dy = 0) => { ctx.save(); ctx.translate(dx * U, dy * U); path(); ctx.strokeStyle = colour; ctx.lineWidth = w * U; ctx.stroke(); ctx.restore(); };
    tube(0.046, iris(-42, 0.98 * a));
    tube(0.037, iris(-18, a));
    tube(0.026, iris(2, a), -0.003, -0.002);
    ctx.setLineDash([U * 0.014, U * 0.026]); tube(0.036, iris(30, 0.4 * a, -18)); ctx.setLineDash([]);      // its stripe, winding round
    tube(0.011, iris(30, 0.8 * a), -0.008, -0.004);
    tube(0.004, `rgba(255,255,255,${0.8 * a})`, -0.012, -0.006);
    tube(0.004, iris(20, 0.55 * a, -20), 0.015, 0.007);                                                    // light bounced back under it
    { const ux = T[0] - B[0], uy = T[1] - B[1], L = Math.hypot(ux, uy) || 1, nx = -uy / L, ny = ux / L, squeeze = sAct?.name === "bend" ? 7 : 4; ctx.strokeStyle = wire(25, 0.7 * a); ctx.lineWidth = 1;
      for (let i = 0; i < squeeze; i++) { const f = (0.02 + i * 0.022) * (0.3 * U / L), x = B[0] + ux * f, y = B[1] + uy * f; ctx.beginPath(); ctx.moveTo(x - nx * U * 0.016, y - ny * U * 0.016); ctx.lineTo(x + nx * U * 0.016, y + ny * U * 0.016); ctx.stroke(); } }
    if (geo.open > 0.05) {                                   // held out toward you: its open end, coming at the camera
      const r = U * (0.016 + 0.03 * geo.open); ctx.fillStyle = "rgba(7,3,13,0.95)"; ctx.strokeStyle = wire(25, 0.95 * a); ctx.lineWidth = U * 0.008;
      ctx.beginPath(); ctx.ellipse(T[0], T[1], r, r * 0.8, 0, 0, TAU); ctx.fill(); glow(true, 0.05); ctx.stroke(); glow(false);
      ctx.strokeStyle = `hsla(${(wireHue() + 10) % 360},90%,70%,${0.6 * a})`; ctx.beginPath(); ctx.ellipse(T[0], T[1], r * 0.6, r * 0.48, 0, 0, TAU); ctx.stroke();
    }
    // the flow valve: a little wheel on the straw, green and turned open under fifty percent, red and shut above
    { const vx = cx, vyy = vy + U * 0.035, r = U * 0.022, green = valveOpen;
      ctx.fillStyle = "rgba(7,3,13,0.95)"; ctx.strokeStyle = green ? `rgba(80,255,140,${0.9 * a})` : `rgba(255,80,80,${0.9 * a})`; ctx.lineWidth = U * 0.006;
      ctx.beginPath(); ctx.arc(vx, vyy, r, 0, TAU); ctx.fill(); ctx.save(); ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = lowPower ? 0 : U * 0.03; ctx.stroke(); ctx.restore();
      const an = green ? Math.PI / 2 : 0; ctx.beginPath(); ctx.moveTo(vx - Math.cos(an) * r * 0.75, vyy - Math.sin(an) * r * 0.75); ctx.lineTo(vx + Math.cos(an) * r * 0.75, vyy + Math.sin(an) * r * 0.75); ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.arc(vx, vyy, r * 0.2, 0, TAU); ctx.fill();
      ctx.font = `${Math.round(U * 0.022)}px ui-monospace, monospace`; ctx.textAlign = "left"; ctx.fillText(green ? "FLOW" : "FULL", vx + r * 1.4, vyy + U * 0.008); }
    // the spill guard: a little collar over the clip (Asisel would dust it), drawn over the straw's foot
    ctx.strokeStyle = wire(10, 0.75 * a); ctx.fillStyle = wire(-15, 0.35 * a); ctx.lineWidth = U * 0.006;
    ctx.beginPath(); ctx.moveTo(cx - U * 0.065, clipY - U * 0.075); ctx.lineTo(cx + U * 0.065, clipY - U * 0.075); ctx.lineTo(cx + U * 0.04, clipY - U * 0.035); ctx.lineTo(cx - U * 0.04, clipY - U * 0.035); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(cx, clipY - U * 0.075, U * 0.065, U * 0.012, 0, 0, TAU); ctx.stroke();
    const along = (pts, f) => { const seg = []; let tot = 0; for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(d); tot += d; }
      let d = f * tot, j = 0; while (j < seg.length - 1 && d > seg[j]) { d -= seg[j]; j++; } const p = pts[j], q = pts[j + 1], g = Math.min(1, d / (seg[j] || 1)); return [p[0] + (q[0] - p[0]) * g, p[1] + (q[1] - p[1]) * g]; };
    const route = [[cx, clipY], end, [cx, vy], B, T];
    // the power going up it while she sips: little sparks from the cable into her mouth
    if (prim.sip > 0.05) {
      ctx.fillStyle = `hsla(52,100%,65%,${0.95 * prim.sip * cur.dim})`; ctx.save(); ctx.shadowColor = "rgba(255,230,80,0.9)"; ctx.shadowBlur = lowPower ? 0 : U * 0.03;
      for (let i = 0; i < 8; i++) { const [x, y] = along(route, (t * 1.4 + i / 8) % 1); ctx.beginPath(); ctx.arc(x, y, U * 0.006, 0, TAU); ctx.fill(); }
      ctx.restore();
      ctx.strokeStyle = col(10, 0.4 * prim.sip * cur.dim); ctx.lineWidth = U * 0.006;                       // her cheeks drawing in
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * 0.36 * U, 0.4 * U, U * 0.07, s > 0 ? Math.PI * 0.7 : -Math.PI * 0.3, s > 0 ? Math.PI * 1.3 : Math.PI * 0.3); ctx.stroke(); }
    }
    // Asisel's pebble, stuck in it, rattling up to her
    if (pebbleAt > 0) { const p = (nowMs() - pebbleAt) / 1400;
      if (p >= 1) { pebbleAt = -1; prim.puffs.push({ life: 0, x: 0.05, s: 1.2 }); trans = { until: nowMs() + 1300, props: { browY: 0.4, browA: 0.5, mouth: -0.3, open: 0.5 } }; shakeUntil = nowMs() + 250; }
      else { const [x, y] = along([B, T], p); ctx.fillStyle = `rgba(150,150,160,${a})`; ctx.strokeStyle = col(25, a); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x + Math.sin(p * 40) * U * 0.004, y, U * 0.011, 0, TAU); ctx.fill(); ctx.stroke(); } }
    ctx.restore();
  }
  // ---------- Asisel, as a hologram ----------
  // Her pet rock, here too: projected on a little pad below her chin, between her hands, in her colours. Every bit
  // of him, overdone: a faceted wireframe through the basalt, the quartz vein lit like lightning with a spark running
  // along it, the red fleck of his third eye pulsing behind a crosshair, the pit that makes his squint, his heavy,
  // uneven, judging eyebrows (they answer her moods, and one goes up now and then on its own), his black felt and
  // the chalk sigil under it, his crown or his red cloth when the stick figure's Asisel has them on, a scan line
  // sweeping down him, a targeting frame, and a readout. The projector flickers; he never moves.
  const AZ_OUT = [[-0.5, 0.25], [-0.5, 0.05], [-0.46, -0.12], [-0.38, -0.26], [-0.3, -0.33], [-0.22, -0.38], [-0.14, -0.43], [-0.08, -0.46], [-0.02, -0.5], [0.05, -0.47], [0.12, -0.45],
    [0.2, -0.43], [0.28, -0.38], [0.36, -0.3], [0.43, -0.18], [0.48, -0.04], [0.5, 0.12], [0.47, 0.28], [0.38, 0.4], [0.22, 0.48], [0, 0.5], [-0.22, 0.49], [-0.38, 0.43], [-0.47, 0.36]];
  const AZ_IN = [[-0.27, -0.08], [0.04, -0.24], [0.3, -0.06], [-0.08, 0.16], [0.22, 0.26], [-0.33, 0.2], [0.08, 0.02]];
  const AZ_EDGES = (() => {                                 // each inner node to its two nearest inner nodes and two nearest edge points
    const e = [], d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    AZ_IN.forEach((p, i) => {
      AZ_IN.map((q, j) => [d(p, q), j]).filter(([, j]) => j !== i).sort((a, b) => a[0] - b[0]).slice(0, 2).forEach(([, j]) => { if (i < j || !e.some(x => x[0] === AZ_IN[j] && x[1] === p)) e.push([p, AZ_IN[j]]); });
      AZ_OUT.map((q, j) => [d(p, q), j]).sort((a, b) => a[0] - b[0]).slice(0, 2).forEach(([, j]) => e.push([p, AZ_OUT[j]]));
    });
    return e;
  })();
  const AZ_SIGIL = [[-0.6, 0.5], [0.1, -0.7], [0.5, 0.2], [-0.3, -0.1], [0.6, -0.5], [0.2, 0.7]];
  const AZ_STATUS = ["JUDGING", "UNIMPRESSED", "OBSERVING", "DISAPPROVES", "ETERNAL", "NOT MOVING (BY CHOICE)", "NOTED", "OLDER THAN YOU"];
  const AZ_BROWS = { happy: [0.2, 0.25], excited: [0.3, 0.3], flirty: [0.3, -0.2], angry: [-0.5, -0.4], sad: [0, -0.3], sleepy: [0.25, 0.15], smug: [0.15, -0.45], confused: [0, -0.6], suspicious: [0.2, -0.5], annoyed: [0.1, -0.2], grumpy: [-0.3, -0.35], amused: [0.15, -0.3], relieved: [0.3, 0.15] };
  const azB = { l: 0, r: 0 };
  // what she's doing to him right now (Face.azazel): his brows held, lifted, zoomed, a status, pebbles on his pad,
  // cards in front of him, a chalk circle round him (it stays a while)
  const azx = { brows: null, lift: 0, zoom: 1, status: "", glitch: false, pebbles: [], cards: 0, cardT: 0, chalk: 0, chalkAt: -1e9 };
  let azMutterAt = performance.now() + 90000, azPokeAt = -1e9, azGlanceAt = performance.now() + 30000, azGlitchUntil = 0;
  const azOn = () => { try { return !figure() && (typeof settings === "undefined" || settings.azazel !== false) && (typeof figureOf !== "function" || figureOf() === "woman"); } catch { return false; } };
  const azAt = () => ({ x: CX, y: CY + 1.26 * U });
  // The aquarium she keeps him in, its glass and water in her colour (it turns with her moods, like her eyes): water, pebbles, weed, a few bubbles.
  function tank(t, x, y, a) {
    const w = 0.96 * U, top = y - 0.4 * U, floor = y + 0.3 * U, h = floor - top, L = x - w / 2;
    ctx.save(); ctx.lineCap = "round";
    const g = ctx.createLinearGradient(0, top, 0, floor); g.addColorStop(0, col(-30, 0.22 * a)); g.addColorStop(1, col(-50, 0.7 * a));
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(L, top, w, h, U * 0.04); ctx.fill();
    ctx.save(); ctx.clip();
    for (let i = 0; i < 7; i++) {                                                  // weed
      const bx = L + w * [0.05, 0.11, 0.17, 0.8, 0.86, 0.92, 0.96][i], ht = h * [0.55, 0.38, 0.26, 0.3, 0.6, 0.42, 0.24][i], sway = Math.sin(t * 0.9 + i * 1.7) * U * 0.025;
      ctx.strokeStyle = `hsla(${152 + i * 5},45%,${26 + (i % 3) * 7}%,${0.8 * a})`; ctx.lineWidth = U * 0.012;
      ctx.beginPath(); ctx.moveTo(bx, floor); ctx.quadraticCurveTo(bx - sway, floor - ht * 0.55, bx + sway, floor - ht); ctx.stroke();
    }
    for (let i = 0; i < 26; i++) { const r = U * (0.013 + 0.009 * ((i * 7) % 5) / 5); ctx.fillStyle = `hsla(${180 + (i * 37) % 60},18%,${22 + (i * 11) % 22}%,${a})`;
      ctx.beginPath(); ctx.ellipse(L + w * (i + 0.5) / 26, floor - r * 0.4 - ((i * 3) % 4) * U * 0.003, r * 1.3, r, 0, 0, TAU); ctx.fill(); }
    ctx.strokeStyle = col(30, 0.4 * a); ctx.lineWidth = 1;
    for (let i = 0; i < 6; i++) { const k = (t * 0.09 + i * 0.173) % 1; ctx.beginPath(); ctx.arc(L + w * (i % 2 ? 0.76 : 0.22) + Math.sin(t * 2 + i) * U * 0.012, floor - k * h, U * (0.006 + 0.008 * ((i % 3) / 2)), 0, TAU); ctx.stroke(); }
    ctx.restore();
    ctx.strokeStyle = col(30, 0.16 * a); ctx.beginPath();                // the water line
    for (let i = 0; i <= 24; i++) { const px = L + w * i / 24, py = top + U * 0.045 + Math.sin(i * 0.8 + t * 1.6) * U * 0.006; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); } ctx.stroke();
    ctx.strokeStyle = col(0, 0.55 * a); ctx.lineWidth = U * 0.007; ctx.beginPath(); ctx.roundRect(L, top, w, h, U * 0.04); ctx.stroke();
    ctx.restore();
  }
  function speech(x, y) {                                                          // what he's saying, a few seconds
    const text = window.Asisel?.line(); if (!text) return;
    ctx.save(); ctx.font = `italic ${Math.round(U * 0.06)}px Georgia, serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const max = 1.3 * U, lines = [""];
    for (const word of text.split(/\s+/)) { const tryIt = (lines[lines.length - 1] + " " + word).trim(); if (ctx.measureText(tryIt).width > max && lines[lines.length - 1]) lines.push(word); else lines[lines.length - 1] = tryIt; }
    const lh = U * 0.075, bw = Math.max(...lines.map(l => ctx.measureText(l).width)) + U * 0.1, bh = lines.length * lh + U * 0.05, top = y - bh;
    ctx.fillStyle = "rgba(7,22,28,0.92)"; ctx.strokeStyle = "rgba(127,163,160,0.6)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(x - bw / 2, top, bw, bh, U * 0.05); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#d8ece6"; lines.forEach((l, i) => ctx.fillText(l, x, top + U * 0.025 + lh * (i + 0.5)));
    ctx.restore();
  }
  function azazel(t, dt) {
    if (!azOn()) return;
    const { x: ax, y: ay } = azAt(), w = 0.46 * U, h = 0.32 * U, a = cur.dim, Z = window.Stick?.azazel || {};
    const P = ([x, y]) => [x * w, y * h];
    // his brows: her mood sets them (+ is a frown, lower and in; - is that one raised), a judging lift every so often, a jolt when poked
    const mb = AZ_BROWS[mood] || [0.05, -0.1], judge = Math.max(0, Math.sin(t * 0.21) * 3 - 2.2), poke = Math.max(0, 1 - (nowMs() - azPokeAt) / 1200);
    const bl = azx.brows ? azx.brows[0] : mb[0] + poke * -0.6, br = azx.brows ? azx.brows[1] : mb[1] - judge * 0.6 + poke * -0.8;
    azB.l += (bl - azB.l) * Math.min(1, dt * 3); azB.r += (br - azB.r) * Math.min(1, dt * 3);
    // she looks down at him now and then
    if (nowMs() > azGlanceAt) { azGlanceAt = nowMs() + rand(45000, 120000); if (!st.talking && !st.listening) lookAtScreen(ax, ay, 1400); }
    if (t > azGlitchUntil && Math.random() < dt * 0.08) azGlitchUntil = t + rand(0.05, 0.15);
    const glitching = t < azGlitchUntil || azx.glitch, flick = (0.86 + 0.14 * Math.sin(t * 31) * Math.sin(t * 7.3)) * a;
    tank(t, ax, ay, a);
    if (nowMs() > azMutterAt) { azMutterAt = nowMs() + rand(240000, 540000); if (!st.talking && !st.listening) window.Asisel?.poke("quiet"); }
    ctx.save(); ctx.translate(ax + (glitching ? rand(-1, 1) * U * 0.03 : 0), ay - azx.lift * U + (azx.zoom - 1) * 0.3 * U); ctx.scale(1.2 * azx.zoom, 1.2 * azx.zoom);
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    const padY = h * 0.5 + 0.055 * U;
    // the projector pad: rings, ticks, a core, two little emitters
    ctx.lineWidth = 1; ctx.strokeStyle = col(0, 0.35 * a);
    ctx.setLineDash([U * 0.012, U * 0.02]); ctx.lineDashOffset = -t * 12;
    ctx.beginPath(); ctx.ellipse(0, padY, 0.36 * U, 0.062 * U, 0, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    for (let i = 0; i < 24; i++) { const an = i / 24 * TAU + t * 0.25, c = Math.cos(an), s = Math.sin(an); ctx.strokeStyle = col(10, (i % 6 ? 0.18 : 0.5) * a);
      ctx.beginPath(); ctx.moveTo(c * 0.3 * U, padY + s * 0.05 * U); ctx.lineTo(c * (i % 6 ? 0.32 : 0.335) * U, padY + s * (i % 6 ? 0.054 : 0.057) * U); ctx.stroke(); }
    ctx.fillStyle = "rgba(7,3,13,0.8)"; ctx.strokeStyle = col(10, 0.6 * a); ctx.lineWidth = U * 0.006;
    ctx.beginPath(); ctx.ellipse(0, padY, 0.27 * U, 0.045 * U, 0, 0, TAU); ctx.fill(); ctx.stroke();
    glow(true, 0.06); ctx.fillStyle = col(25, (0.35 + 0.15 * Math.sin(t * 3)) * a); ctx.beginPath(); ctx.ellipse(0, padY, 0.16 * U, 0.022 * U, 0, 0, TAU); ctx.fill(); glow(false);
    for (const s of [-1, 1]) { ctx.fillStyle = col(30, (0.5 + 0.5 * Math.sin(t * 5 + s)) * a); ctx.beginPath(); ctx.arc(s * 0.3 * U, padY, U * 0.008, 0, TAU); ctx.fill(); }
    // the beam, with its lines climbing
    { const g = ctx.createLinearGradient(0, padY, 0, -h * 0.7); g.addColorStop(0, col(20, 0.2 * a)); g.addColorStop(1, col(20, 0)); ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(-0.24 * U, padY); ctx.lineTo(-w * 0.62, -h * 0.7); ctx.lineTo(w * 0.62, -h * 0.7); ctx.lineTo(0.24 * U, padY); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = col(20, 0.12 * a); ctx.lineWidth = 1;
      for (let i = 0; i < 4; i++) { const k = ((t * 0.35 + i / 4) % 1), y = padY - k * (padY + h * 0.7), hw = 0.24 * U + (w * 0.62 - 0.24 * U) * k; ctx.globalAlpha = 1 - k; ctx.beginPath(); ctx.moveTo(-hw, y); ctx.lineTo(hw, y); ctx.stroke(); }
      ctx.globalAlpha = 1; }
    // a chalk circle she drew round him on the pad (it fades)
    { const age = (nowMs() - azx.chalkAt) / 1000, ca = azx.chalk * (age < 40 ? 1 : Math.max(0, 1 - (age - 40) / 20));
      if (ca > 0.01) { ctx.strokeStyle = `rgba(240,240,255,${0.8 * ca * flick})`; ctx.lineWidth = U * 0.006; ctx.setLineDash([U * 0.03, U * 0.008]);
        ctx.beginPath(); ctx.ellipse(0, padY - U * 0.004, 0.3 * U, 0.05 * U, 0, Math.PI * 0.5, Math.PI * 0.5 + TAU * Math.min(1, azx.chalk)); ctx.stroke(); ctx.setLineDash([]); } }
    // his felt, and the chalk sigil under it showing through
    const fy = h * 0.5 + 0.012 * U;
    ctx.fillStyle = "rgba(4,2,8,0.92)"; ctx.strokeStyle = col(-5, 0.55 * a); ctx.lineWidth = U * 0.005;
    ctx.beginPath(); ctx.ellipse(0, fy, w * 0.62, 0.034 * U, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = col(0, 0.25 * a); for (let i = 0; i < 28; i++) { const an = i / 28 * TAU, c = Math.cos(an), s = Math.sin(an); ctx.beginPath(); ctx.moveTo(c * w * 0.62, fy + s * 0.034 * U); ctx.lineTo(c * w * 0.65, fy + s * 0.036 * U + U * 0.004); ctx.stroke(); }
    ctx.strokeStyle = `rgba(235,235,255,${0.35 * flick})`; ctx.lineWidth = 1; ctx.beginPath();
    AZ_SIGIL.forEach(([x, y], i) => { const px = x * w * 0.4, py = fy + y * 0.02 * U; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }); ctx.stroke();
    // him: the stone, shaded, with his facets
    const outline = () => { ctx.beginPath(); const pts = AZ_OUT.map(P), n = pts.length; ctx.moveTo((pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2);
      for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); } ctx.closePath(); };
    outline(); { const g = ctx.createRadialGradient(-w * 0.18, -h * 0.25, 0, 0, 0, w * 0.62); g.addColorStop(0, col(-25, 0.55 * flick, 0)); g.addColorStop(0.6, "rgba(12,8,20,0.88)"); g.addColorStop(1, "rgba(5,3,9,0.95)"); ctx.fillStyle = g; ctx.fill(); }
    ctx.save(); outline(); ctx.clip();
    ctx.strokeStyle = col(10, 0.16 * flick); ctx.lineWidth = 1;
    for (const [p, q] of AZ_EDGES) { const [x1, y1] = P(p), [x2, y2] = P(q); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
    ctx.fillStyle = col(20, 0.35 * flick); for (const p of AZ_IN) { const [x, y] = P(p); ctx.beginPath(); ctx.arc(x, y, U * 0.005, 0, TAU); ctx.fill(); }
    ctx.strokeStyle = col(5, 0.1 * flick); for (let y = -h / 2; y < h / 2; y += U * 0.012) { ctx.beginPath(); ctx.moveTo(-w / 2, y); ctx.lineTo(w / 2, y); ctx.stroke(); }   // the hologram's own lines
    for (let i = 0; i < 9; i++) { const yy = -h * 0.42 + (i % 3) * h * 0.05, xx = -w * 0.3 + i * w * 0.07; ctx.fillStyle = col(15, 0.2 * flick); ctx.fillRect(xx, yy, U * 0.004, U * 0.004); }   // grit, rough on top
    { const k = (t * 0.28) % 1.4, y = -h * 0.6 + k * h * 1.3; if (k < 1) { const g = ctx.createLinearGradient(0, y - U * 0.04, 0, y); g.addColorStop(0, col(30, 0)); g.addColorStop(1, col(30, 0.35 * flick)); ctx.fillStyle = g; ctx.fillRect(-w, y - U * 0.04, w * 2, U * 0.04);
      ctx.strokeStyle = col(40, 0.7 * flick); ctx.beginPath(); ctx.moveTo(-w, y); ctx.lineTo(w, y); ctx.stroke(); } }                                       // the scan, sweeping down
    ctx.restore();
    outline(); glow(true, 0.05); ctx.strokeStyle = col(15, 0.95 * flick); ctx.lineWidth = U * 0.009; ctx.stroke(); glow(false);
    ctx.strokeStyle = col(35, 0.35 * flick); ctx.lineWidth = U * 0.004;                                   // the light catching his top edge
    ctx.beginPath(); AZ_OUT.slice(3, 14).map(P).forEach(([x, y], i) => i ? ctx.lineTo(x * 0.96, y * 0.96 + U * 0.006) : ctx.moveTo(x * 0.96, y * 0.96 + U * 0.006)); ctx.stroke();
    // the quartz vein: lightning, with a spark running along it
    const vein = [[-0.36, -0.18], [-0.2, -0.08], [-0.08, 0.0], [-0.14, 0.1], [0.06, 0.2], [0.3, 0.34]].map(P);
    ctx.strokeStyle = `rgba(245,240,255,${0.85 * flick})`; ctx.lineWidth = U * 0.009; ctx.shadowColor = "rgba(230,220,255,0.9)"; ctx.shadowBlur = lowPower ? 0 : U * 0.04;
    ctx.beginPath(); vein.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
    ctx.lineWidth = U * 0.004; ctx.beginPath(); ctx.moveTo(...P([-0.08, 0])); ctx.lineTo(...P([0.0, -0.1])); ctx.lineTo(...P([0.04, -0.08])); ctx.moveTo(...P([0.06, 0.2])); ctx.lineTo(...P([0.12, 0.12])); ctx.stroke();
    { const k = (t * 0.5) % 1.8; if (k < 1) { const seg = k * (vein.length - 1), i = Math.floor(seg), f = seg - i, [x1, y1] = vein[i], [x2, y2] = vein[Math.min(i + 1, vein.length - 1)];
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(x1 + (x2 - x1) * f, y1 + (y2 - y1) * f, U * 0.012, 0, TAU); ctx.fill(); } }
    ctx.shadowBlur = 0;
    // the pit: his permanent skeptical squint, hatched, with a glint
    { const [px, py] = P([-0.24, -0.12]), r = U * 0.042;
      ctx.strokeStyle = col(20, 0.9 * flick); ctx.lineWidth = U * 0.007; ctx.beginPath(); ctx.arc(px, py, r, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
      ctx.strokeStyle = col(5, 0.45 * flick); ctx.lineWidth = 1; for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(px + i * r * 0.32, py - r * 0.55); ctx.lineTo(px + i * r * 0.32 + r * 0.18, py + r * 0.05); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(px, py + r * 0.15, r * 0.75, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
      ctx.fillStyle = `rgba(255,255,255,${0.7 * flick})`; ctx.beginPath(); ctx.arc(px + r * 0.35, py - r * 0.35, U * 0.005, 0, TAU); ctx.fill(); }
    // his third eye: the dull red fleck, pulsing, in a crosshair
    { const [ex, ey] = P([0.04, -0.3]), pulse = 0.5 + 0.5 * Math.sin(t * 1.6), r = U * 0.016 * (1 + poke * 0.6);
      ctx.save(); ctx.shadowColor = "rgba(255,40,40,0.9)"; ctx.shadowBlur = lowPower ? 0 : U * (0.03 + 0.03 * pulse + poke * 0.05);
      ctx.fillStyle = `rgba(${200 + 55 * poke},${40 + 20 * pulse},${40},${0.9 * flick})`; ctx.beginPath(); ctx.arc(ex, ey, r, 0, TAU); ctx.fill(); ctx.restore();
      ctx.strokeStyle = `rgba(255,80,80,${(0.25 + 0.3 * pulse) * flick})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(ex, ey, r * (2 + pulse), 0, TAU); ctx.stroke();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.beginPath(); ctx.moveTo(ex + dx * r * 2.6, ey + dy * r * 2.6); ctx.lineTo(ex + dx * r * 3.6, ey + dy * r * 3.6); ctx.stroke(); } }
    // his eyebrows: thick, heavy and uneven (his right, the screen's left, lower and longer; his left higher and shorter)
    const brow = (x1, y1, x2, y2, th, up) => {
      const [a1, b1] = P([x1, y1 - up * 0.12]), [a2, b2] = P([x2, y2 - up * 0.12]), nx = -(b2 - b1), ny = a2 - a1, L = Math.hypot(nx, ny) || 1, ox = nx / L, oy = ny / L;
      ctx.fillStyle = col(30, 0.95 * flick); ctx.beginPath();
      ctx.moveTo(a1 + ox * th * 0.3, b1 + oy * th * 0.3); ctx.quadraticCurveTo((a1 + a2) / 2 + ox * th * 0.9, (b1 + b2) / 2 + oy * th * 0.9, a2 + ox * th * 0.2, b2 + oy * th * 0.2);
      ctx.lineTo(a2 - ox * th * 0.6, b2 - oy * th * 0.6); ctx.quadraticCurveTo((a1 + a2) / 2 - ox * th * 0.6, (b1 + b2) / 2 - oy * th * 0.6, a1 - ox * th * 0.7, b1 - oy * th * 0.7); ctx.closePath();
      glow(true, 0.04); ctx.fill(); glow(false);
      ctx.strokeStyle = "rgba(7,3,13,0.6)"; ctx.lineWidth = 1;                                              // the hairs in them
      for (let i = 1; i < 9; i++) { const f = i / 9, x = a1 + (a2 - a1) * f, y = b1 + (b2 - b1) * f; ctx.beginPath(); ctx.moveTo(x - ox * th * 0.4, y - oy * th * 0.4); ctx.lineTo(x + ox * th * 0.3 + (a2 - a1) * 0.03, y + oy * th * 0.3); ctx.stroke(); }
    };
    brow(-0.38, -0.3 + azB.l * 0.12, -0.12, -0.2 + azB.l * 0.2, U * 0.024, 0);
    brow(0.1, -0.15 + azB.r * 0.12 + 0.05, 0.33, -0.27 - (azB.r < 0 ? -azB.r * 0.15 : 0), U * 0.028, azB.r < 0 ? -azB.r : 0);
    // his crown (copper wire) for formal occasions; his red cloth when he's in trouble
    if (Z.crown) { const top = -h * 0.5; ctx.strokeStyle = `hsla(28,85%,58%,${0.95 * flick})`; ctx.lineWidth = U * 0.007; glow(true, 0.04);
      ctx.beginPath(); [[-0.12, 0.02], [-0.12, -0.2], [-0.06, -0.08], [0, -0.24], [0.06, -0.08], [0.12, -0.2], [0.12, 0.02]].forEach(([x, y], i) => { const px = x * w, py = top + y * h; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }); ctx.stroke(); glow(false);
      for (const x of [-0.12, 0, 0.12]) { ctx.fillStyle = "hsla(28,90%,70%,0.9)"; ctx.beginPath(); ctx.arc(x * w, top + (x ? -0.2 : -0.24) * h, U * 0.006, 0, TAU); ctx.fill(); } }
    if (Z.cloth) { ctx.fillStyle = `rgba(200,30,40,${0.75 * flick})`; ctx.strokeStyle = "rgba(255,90,90,0.9)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(...P([0.08, -0.42])); ctx.lineTo(...P([0.52, 0.08])); ctx.lineTo(...P([0.3, 0.3])); ctx.closePath(); ctx.fill(); ctx.stroke(); }
    // the pebbles she paid him with, on the pad beside him
    azx.pebbles = azx.pebbles.filter(pb => nowMs() - pb.at < 30000);
    for (const pb of azx.pebbles) {
      if (!pb.rest) { pb.vy += dt * U * 3.2; pb.y += pb.vy * dt; if (pb.y >= padY - U * 0.012) { pb.y = padY - U * 0.012; if (pb.vy > U * 0.35) pb.vy *= -0.35; else pb.rest = true; } }
      const fade = Math.min(1, (30000 - (nowMs() - pb.at)) / 3000);
      ctx.fillStyle = `rgba(165,160,180,${0.95 * fade})`; ctx.strokeStyle = col(30, 0.95 * fade * a); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(pb.x, pb.y, U * 0.024 * pb.s, U * 0.016 * pb.s, pb.r, 0, TAU); ctx.fill(); ctx.stroke();
    }
    // three little cards fanned out in front of him
    if (azx.cards > 0.01) for (let i = 0; i < 3; i++) {
      const k = clamp((nowMs() - azx.cardT) / 350 - i * 1.2, 0, 1) * azx.cards; if (k <= 0) continue;
      ctx.save(); ctx.translate((i - 1) * 0.15 * U * k, h * 0.42 + 0.02 * U); ctx.rotate((i - 1) * 0.32 * k); ctx.globalAlpha = k;
      ctx.fillStyle = "rgba(7,3,13,0.95)"; ctx.strokeStyle = col(25, 0.95 * a); ctx.lineWidth = U * 0.005;
      ctx.beginPath(); ctx.roundRect(-0.04 * U, -0.065 * U, 0.08 * U, 0.12 * U, U * 0.008); ctx.fill(); glow(true, 0.04); ctx.stroke(); glow(false);
      cardGlyph(["The Moon", "The Tower", "The Star"][i], 0, -0.008 * U, 0.024 * U, a); ctx.restore();
    }
    // the targeting frame
    { const bx = 0.31 * U, by0 = -h * 0.5 - 0.06 * U, by1 = padY + 0.03 * U, L = 0.05 * U; ctx.strokeStyle = col(10, 0.4 * a); ctx.lineWidth = 1.5;
      for (const [x, y, sx, sy] of [[-bx, by0, 1, 1], [bx, by0, -1, 1], [-bx, by1, 1, -1], [bx, by1, -1, -1]]) { ctx.beginPath(); ctx.moveTo(x, y + sy * L); ctx.lineTo(x, y); ctx.lineTo(x + sx * L, y); ctx.stroke(); }
      const ty = by0 + (by1 - by0) * ((Math.sin(t * 0.7) + 1) / 2); ctx.strokeStyle = col(20, 0.5 * a); ctx.beginPath(); ctx.moveTo(-bx, ty); ctx.lineTo(-bx + U * 0.02, ty); ctx.moveTo(bx, ty); ctx.lineTo(bx - U * 0.02, ty); ctx.stroke(); }
    // the readout
    { const status = azx.status || (poke > 0.2 ? "DO NOT TOUCH" : AZ_STATUS[Math.floor(t / 7) % AZ_STATUS.length]), y = padY + 0.11 * U;
      ctx.font = `${Math.round(U * 0.036)}px ui-monospace, monospace`; ctx.textAlign = "center"; ctx.fillStyle = col(15, 0.65 * a);
      ctx.fillText(`ASISEL // ${status}`, 0, y);
      const segs = 10, on = 7 + Math.round(poke * 3 + Math.max(0, Math.sin(t * 0.21)) * 1.5); for (let i = 0; i < segs; i++) { ctx.fillStyle = i < on ? (i > 7 ? "rgba(255,70,70,0.75)" : col(15, 0.55 * a)) : col(0, 0.12 * a); ctx.fillRect(-0.15 * U + i * 0.03 * U, y + 0.02 * U, 0.022 * U, 0.012 * U); }
      ctx.font = `${Math.round(U * 0.026)}px ui-monospace, monospace`; ctx.fillStyle = col(10, 0.4 * a); ctx.fillText("CONTEMPT", 0, y + 0.065 * U);
      ctx.textAlign = "left"; ctx.fillText("BASALT · QTZ", 0.31 * U + U * 0.01, -h * 0.5 - 0.03 * U); ctx.textAlign = "right"; ctx.fillText(`MOVT 0.000`, -0.31 * U - U * 0.01, -h * 0.5 - 0.03 * U); }
    ctx.restore();
  }
  // ---------- her pastimes ----------
  // Little things she does on her own when nothing's going on, every half a minute or so (much less when nobody's
  // here; never while she talks, listens, thinks, sips or sleeps): her makeup (a compact and lipstick, mascara, blush,
  // perfume), a loose lock of hair tucked away, a tarot card, a sigil traced in the air, a tune she's writing, her
  // nails, humming, a yawn and a stretch, holding a hand out to the rain, and bothering Asisel. Each is a few seconds
  // of cues on her face, poses for her hands (Hands.lead, like the straw) and things drawn in her hands, in her
  // colours. Face.pastime(name) plays one now; Face.azazel(act) has her do something to the hologram; Face.hobby()
  // shows a hobby while it runs (the ghost meter in her hand through a ghost hunt). While her brain is working
  // (lowPower) she starts none of her own, and the ones she's asked for skip their dust, mist and notes.
  const FR = [0.3, 0.3, 0.35, 0.42, 0.5], FL = [0.15, 0, 0, 0, 0], FO = [0, 0, 0, 0, 0], FP = [1, 0, 1, 1, 1], FPI = [0.6, 0.7, 0.9, 1, 1], FG = [0.55, 0.6, 0.65, 0.7, 0.75];
  const hp = (side, x, y, o = {}) => ({ x: side * x, y, rot: 0, s: 1, a: 1, f: FR, spread: 0.4, ...o });      // a hand pose at a spot in face units
  // a hand placed so that one point on it (lx, ly in the hand's own units) lands on a spot in face units
  const reach = (side, [mx, my], [lx, ly], rot = 0, o = {}) => { const k = 0.2 * (o.s || 1), c = Math.cos(rot), sn = Math.sin(rot);
    return hp(side, mx - side * (lx * c - ly * sn) * k, my - (lx * sn + ly * c) * k, { rot, ...o }); };
  const earsTo = (l, r, ms) => { prim.earTL = clamp(l, -1, 1); prim.earTR = clamp(r, -1, 1); prim.earUntil = nowMs() + ms; };
  const squintTo = (l, r, ms) => { prim.sqTL = l; prim.sqTR = r; prim.sqUntil = nowMs() + ms; };
  const gz = (x, y, ms = 250) => { ext = { x: clamp(x, -1, 1), y: clamp(y, -1, 1), until: nowMs() + ms }; };
  const fu = ([px, py]) => [(px - CX) / U, (py - CY) / U];                                                       // pixels to face units
  // draw in a hand's own frame (mirrored for her other hand), so what she holds moves with it
  function inHand(side, fn) { const d = window.Hands?.drawnAt?.(side); if (!d) return; ctx.save(); ctx.translate(d.x, d.y); ctx.scale(side, 1); ctx.rotate(d.rot); try { fn(d.s); } finally { ctx.restore(); } }
  const cue = (o, s, at, fn) => { if (s >= at && !o["@" + at]) { o["@" + at] = 1; fn(); } };
  // loose bits: mist, dust, notes, raindrops, sparkles, puffs of air (pixels; a few dozen at most)
  let bits = [];
  const bit = (kind, x, y, vx, vy, max, o = {}) => { if (bits.length < 70) bits.push({ kind, x, y, vx, vy, life: 0, max, ...o }); };
  function drawBits(dt) {
    bits = bits.filter(b => (b.life += dt) < b.max);
    for (const b of bits) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.vy += (b.g || 0) * dt; b.vx *= 1 - Math.min(1, dt * (b.drag || 0));
      if (b.splashAt && b.y >= b.splashAt) { b.life = b.max; bit("splash", b.x, b.y, 0, 0, 0.35); continue; }
      const p = b.life / b.max, a = (p < 0.15 ? p / 0.15 : 1 - (p - 0.15) / 0.85) * cur.dim;
      if (b.kind === "mist") { ctx.fillStyle = `hsla(${(cur.hue + 50) % 360},90%,80%,${0.5 * a})`; ctx.beginPath(); ctx.arc(b.x, b.y, U * (0.006 + 0.022 * p), 0, TAU); ctx.fill(); }
      else if (b.kind === "dust") { ctx.fillStyle = `rgba(210,205,225,${0.7 * a})`; ctx.fillRect(b.x, b.y, U * 0.007, U * 0.007); }
      else if (b.kind === "note") { ctx.font = `${Math.round(U * (0.07 + 0.03 * (b.s || 0)))}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.fillStyle = col(25, 0.9 * a, b.dh || 0); ctx.fillText(b.ch || "♪", b.x + Math.sin(b.life * 4 + (b.ph || 0)) * U * 0.02, b.y); }
      else if (b.kind === "drop") { ctx.strokeStyle = `hsla(195,100%,75%,${0.75 * a})`; ctx.lineWidth = U * 0.006; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * 0.03, b.y - b.vy * 0.03); ctx.stroke(); }
      else if (b.kind === "splash") { ctx.strokeStyle = `hsla(195,100%,80%,${0.8 * a})`; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(b.x, b.y, U * (0.01 + 0.04 * p), Math.PI * 1.1, Math.PI * 1.9); ctx.stroke(); }
      else if (b.kind === "spark") { const sz = U * 0.03 * (b.s || 1) * Math.sin(p * Math.PI); ctx.fillStyle = b.c || `rgba(255,255,255,${0.9 * a})`; ctx.beginPath();
        ctx.moveTo(b.x, b.y - sz); ctx.quadraticCurveTo(b.x, b.y, b.x + sz, b.y); ctx.quadraticCurveTo(b.x, b.y, b.x, b.y + sz); ctx.quadraticCurveTo(b.x, b.y, b.x - sz, b.y); ctx.quadraticCurveTo(b.x, b.y, b.x, b.y - sz); ctx.fill(); }
      else if (b.kind === "air") { ctx.strokeStyle = `hsla(190,100%,78%,${0.6 * a})`; ctx.lineWidth = U * 0.006; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * 0.06, b.y - b.vy * 0.06); ctx.stroke(); }
    }
  }
  // a tarot card's picture, in neon lines, by its name
  function cardGlyph(name, x, y, r, a = 1) {
    const n = String(name || "").toLowerCase();
    ctx.save(); ctx.translate(x, y); ctx.strokeStyle = col(30, 0.95 * a); ctx.fillStyle = col(30, 0.95 * a); ctx.lineWidth = Math.max(1, r * 0.12); ctx.lineCap = "round"; ctx.lineJoin = "round";
    const P = (pts, close) => { ctx.beginPath(); pts.forEach(([px, py], i) => i ? ctx.lineTo(px * r, py * r) : ctx.moveTo(px * r, py * r)); if (close) ctx.closePath(); ctx.stroke(); };
    if (/moon/.test(n)) { ctx.beginPath(); ctx.arc(0, 0, r, Math.PI * 0.35, Math.PI * 1.65); ctx.arc(r * 0.45, 0, r * 0.8, Math.PI * 1.45, Math.PI * 0.55, true); ctx.closePath(); ctx.stroke(); }
    else if (/sun/.test(n)) { ctx.beginPath(); ctx.arc(0, 0, r * 0.5, 0, TAU); ctx.stroke(); for (let i = 0; i < 8; i++) { const an = i / 8 * TAU; P([[Math.cos(an) * 0.7, Math.sin(an) * 0.7], [Math.cos(an) * 1.05, Math.sin(an) * 1.05]]); } }
    else if (/star/.test(n)) P([0, 1, 2, 3, 4, 5].map(i => { const an = -Math.PI / 2 + i * TAU * 2 / 5; return [Math.cos(an), Math.sin(an)]; }));
    else if (/tower/.test(n)) { P([[-0.4, 1], [-0.4, -0.5], [0.4, -0.5], [0.4, 1]]); P([[-0.5, -0.5], [-0.5, -0.75], [-0.25, -0.75], [-0.25, -0.6], [0, -0.6], [0, -0.75], [0.25, -0.75], [0.25, -0.6], [0.5, -0.6], [0.5, -0.5]]); P([[0.7, -1.1], [0.35, -0.7], [0.55, -0.65], [0.2, -0.25]]); }
    else if (/death/.test(n)) { ctx.beginPath(); ctx.arc(0, -0.2 * r, r * 0.6, Math.PI * 0.85, Math.PI * 2.15); ctx.stroke(); P([[-0.35, 0.2], [-0.35, 0.6], [0.35, 0.6], [0.35, 0.2]]); for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * 0.25 * r, -0.2 * r, r * 0.13, 0, TAU); ctx.fill(); } }
    else if (/lover/.test(n)) { ctx.beginPath(); ctx.moveTo(0, r * 0.8); ctx.bezierCurveTo(-r * 1.2, -r * 0.1, -r * 0.5, -r * 1.1, 0, -r * 0.4); ctx.bezierCurveTo(r * 0.5, -r * 1.1, r * 1.2, -r * 0.1, 0, r * 0.8); ctx.stroke(); }
    else if (/magician/.test(n)) { ctx.beginPath(); for (let i = 0; i <= 40; i++) { const an = i / 40 * TAU, d = 1 + Math.sin(an) ** 2; ctx.lineTo(Math.cos(an) / d * r, Math.sin(an) * Math.cos(an) / d * r); } ctx.stroke(); }
    else if (/wheel|fortune/.test(n)) { ctx.beginPath(); ctx.arc(0, 0, r * 0.9, 0, TAU); ctx.stroke(); for (let i = 0; i < 4; i++) { const an = i / 4 * Math.PI; P([[Math.cos(an) * 0.9, Math.sin(an) * 0.9], [-Math.cos(an) * 0.9, -Math.sin(an) * 0.9]]); } }
    else if (/hermit/.test(n)) { P([[-0.3, -0.3], [0.3, -0.3], [0.4, 0.5], [-0.4, 0.5]], true); P([[0, -0.3], [0, -0.75]]); ctx.beginPath(); ctx.arc(0, 0.12 * r, r * 0.15, 0, TAU); ctx.fill(); }
    else if (/fool/.test(n)) { ctx.beginPath(); ctx.arc(0, r * 0.35, r * 0.35, 0, TAU); ctx.stroke(); P([[-0.6, 0.2], [0, -0.9], [0.6, 0.2]]); ctx.beginPath(); ctx.arc(0, -0.9 * r, r * 0.12, 0, TAU); ctx.fill(); }
    else { ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.55, 0, 0, TAU); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, r * 0.28, 0, TAU); ctx.fill(); }   // an eye, for any other card
    ctx.restore();
  }
  const CARDS = ["The Moon", "The Star", "The Sun", "The Tower", "Death", "The Lovers", "The Magician", "Wheel of Fortune", "The Hermit", "The Fool"];
  // the things she holds
  function stick(s, x, y0, y1, w, body, tip, tipLen) {          // lipstick, mascara wand, chalk: a little tube from y0 up to y1 in a hand's frame
    ctx.lineCap = "round"; ctx.strokeStyle = col(15, 0.95 * cur.dim); ctx.lineWidth = w * s + 2; ctx.beginPath(); ctx.moveTo(x * s, y0 * s); ctx.lineTo(x * s, y1 * s); ctx.stroke();
    ctx.strokeStyle = body; ctx.lineWidth = w * s; ctx.stroke();
    if (tip) { ctx.strokeStyle = tip; ctx.lineWidth = w * s * 0.75; glow(true, 0.04); ctx.beginPath(); ctx.moveTo(x * s, y1 * s); ctx.lineTo(x * s, (y1 - tipLen) * s); ctx.stroke(); glow(false); }
  }
  function emfMeter(px, py, level, flash) {                    // a ghost meter: five lights, a needle, an antenna (always drawn upright)
    const w = U * 0.13, h = U * 0.2;
    ctx.save(); ctx.translate(px, py);
    ctx.fillStyle = "rgba(7,3,13,0.95)"; ctx.strokeStyle = col(15, 0.95 * cur.dim); ctx.lineWidth = U * 0.007;
    ctx.beginPath(); ctx.roundRect(-w / 2, -h, w, h, U * 0.02); ctx.fill(); glow(true, 0.04); ctx.stroke(); glow(false);
    ctx.beginPath(); ctx.moveTo(w * 0.3, -h); ctx.lineTo(w * 0.3, -h - U * 0.07); ctx.stroke(); ctx.fillStyle = col(30, 0.9 * cur.dim); ctx.beginPath(); ctx.arc(w * 0.3, -h - U * 0.07, U * 0.008, 0, TAU); ctx.fill();
    const on = Math.round(clamp(level, 0, 1) * 5);
    for (let i = 0; i < 5; i++) { const lit = i < on, c = ["80,255,140", "160,255,100", "255,230,80", "255,150,60", "255,60,60"][i];
      ctx.fillStyle = lit ? `rgba(${c},${flash && i >= 3 ? 0.6 + 0.4 * Math.sin(nowMs() / 40) : 0.95})` : "rgba(255,255,255,0.08)";
      if (lit && !lowPower) { ctx.shadowColor = `rgb(${c})`; ctx.shadowBlur = U * 0.03; }
      ctx.beginPath(); ctx.arc(-w * 0.32 + i * w * 0.16, -h * 0.78, U * 0.011, 0, TAU); ctx.fill(); ctx.shadowBlur = 0; }
    ctx.strokeStyle = col(10, 0.6 * cur.dim); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, -h * 0.25, w * 0.32, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    const an = Math.PI * (1.18 + 0.64 * clamp(level, 0, 1)); ctx.strokeStyle = level > 0.75 ? "rgba(255,80,80,0.95)" : col(30, 0.95 * cur.dim); ctx.lineWidth = U * 0.006;
    ctx.beginPath(); ctx.moveTo(0, -h * 0.25); ctx.lineTo(Math.cos(an) * w * 0.3, -h * 0.25 + Math.sin(an) * w * 0.3); ctx.stroke();
    ctx.font = `${Math.round(U * 0.026)}px ui-monospace, monospace`; ctx.textAlign = "center"; ctx.fillStyle = col(20, 0.7 * cur.dim); ctx.fillText(level > 0.75 ? "!!" : "mG", 0, -h * 0.07);
    ctx.restore();
  }
  // the loose lock of hair at her temple (screen left): root, where its end is, how visible
  let lock = null;
  function hair() {
    if (!lock || lock.a < 0.02) return;
    const [rx, ry] = lock.root, [ex, ey] = lock.end;
    ctx.save(); ctx.lineCap = "round"; glow(true, 0.05);
    for (let i = 0; i < 4; i++) {
      const o = (i - 1.5) * 0.022, sway = Math.sin(nowMs() / 600 + i) * 0.012;
      ctx.strokeStyle = col(15 + i * 4, (0.85 - i * 0.12) * lock.a * cur.dim); ctx.lineWidth = U * (0.012 - i * 0.002);
      ctx.beginPath(); ctx.moveTo((rx + o) * U, ry * U); ctx.bezierCurveTo((rx + o - 0.06) * U, (ry + 0.12) * U, (ex + o * 1.5 + 0.08 + sway) * U, (ey - 0.18) * U, (ex + o * 0.6 + sway) * U, (ey + i * 0.015) * U); ctx.stroke();
    }
    glow(false); ctx.restore();
  }
  // what's in the middle of being done: a pastime, an act with Asisel, a hobby
  let vig = null, vHands = null, vNext = performance.now() + rand(25000, 45000), vLast = [], vSince = {};
  const hob = { ghost: false, spikeAt: -1e9, found: -1 };
  const VIG = {
    // makeup: a compact mirror held up in one hand, lipstick in the other, a press of the lips, a smug blink
    lipstick: { dur: 7.2, words: "putting lipstick on in a compact mirror", run(s, o) {
      const up = s > 0.2 && s < 6.6, swipe = sm(s, 1.7, 4.7), u = (s - 1.7) / 3;
      if (s > 0.5 && s < 5.0) gz(-0.6, 0.55);
      vfx.lip = Math.max(vfx.lip, swipe);
      cue(o, s, 1.5, () => { trans = { until: nowMs() + 3300, props: { mouth: 0.05, mouthW: 0.95, browY: -0.4, open: 0.8, low: 0.15 } }; });
      cue(o, s, 4.8, () => { trans = { until: nowMs() + 450, props: { mouth: 0.2, mouthW: 0.78 } }; });
      cue(o, s, 5.3, () => { trans = { until: nowMs() + 1700, props: MOODS.smug }; prim.blinkMs = 300; blink.phase = 1; blink.t = 0; blink.double = false; blink.wink = false; });
      const R = s > 1.0 && s < 5.0 ? (s < 1.7 ? reach(1, [0.3, 0.5], [-0.35, -1.45], -0.9, { f: FPI }) : s < 4.7 ? reach(1, [0.27 * Math.cos(u * TAU), mg.my / U + (u < 0.5 ? -0.025 : 0.03)], [-0.35, -1.45], -0.9, { f: FPI }) : reach(1, [0.36, 0.56], [-0.35, -1.45], -0.7, { f: FPI })) : null;
      return { L: up ? hp(-1, -0.66, 0.88, { rot: 0.12, f: FG, spread: 0.2 }) : null, R };
    }, draw(s) {
      const open = sm(s, 0.8, 1.3) * (1 - sm(s, 5.9, 6.4));
      if (s > 0.2 && s < 6.6) inHand(-1, k => {                // the compact: its base on her fingers, the lid open toward her (we see its back)
        ctx.fillStyle = "rgba(7,3,13,0.95)"; ctx.strokeStyle = col(20, 0.95 * cur.dim); ctx.lineWidth = U * 0.007;
        const by = -0.8 * k, rx = 0.6 * k, ry = 0.6 * k * (0.2 + 0.8 * open);
        ctx.beginPath(); ctx.ellipse(0, by - ry, rx, ry, 0, 0, TAU); ctx.fill(); glow(true, 0.05); ctx.stroke(); glow(false);
        ctx.strokeStyle = col(30, 0.5 * open * cur.dim); ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(0, by - ry, rx * 0.78, ry * 0.78, 0, 0, TAU); ctx.stroke();
        if (open > 0.3) { ctx.fillStyle = col(30, 0.8 * open * cur.dim); ctx.beginPath(); ctx.moveTo(0, by - ry * 1.45); ctx.lineTo(rx * 0.16, by - ry); ctx.lineTo(0, by - ry * 0.55); ctx.lineTo(-rx * 0.16, by - ry); ctx.closePath(); ctx.fill(); }
        ctx.fillStyle = "rgba(7,3,13,0.95)"; ctx.strokeStyle = col(15, 0.95 * cur.dim); ctx.lineWidth = U * 0.007;
        ctx.beginPath(); ctx.ellipse(0, by, rx, 0.14 * k, 0, 0, TAU); ctx.fill(); ctx.stroke();
      });
      if (s > 1.0 && s < 5.0) inHand(1, k => stick(k, -0.35, -0.6, -1.25, 0.16, "rgba(20,10,30,0.95)", "hsla(335,95%,62%,0.95)", 0.22));
    } },
    mascara: { dur: 7.4, words: "doing your mascara", run(s, o) {
      const first = s < 3.7, side = first ? 1 : -1, k0 = first ? 0.4 : 3.9, a = s - k0, on = a > 0.4 && a < 2.9;
      const ex = side * 0.42, tip = [ex + side * 0.06 + Math.sin(a * 7) * 0.09, -0.36 - Math.abs(Math.sin(a * 5)) * 0.06];
      if (on) { vfx.mo = 0.35; gz(0, -0.35); prim.sqTL = side > 0 ? 0.5 : 1.15; prim.sqTR = side > 0 ? 1.15 : 0.5; prim.sqUntil = nowMs() + 200;
        if (side > 0) vfx.lashR = Math.max(vfx.lashR, sm(a, 0.5, 2.6)); else vfx.lashL = Math.max(vfx.lashL, sm(a, 0.5, 2.6)); }
      else vfx.mo = 0;
      cue(o, s, 0.5, () => { trans = { until: nowMs() + 6400, props: { browY: -0.75, mouth: -0.05, mouthW: 0.8 } }; });
      cue(o, s, 7.0, () => { blink.phase = 1; blink.t = 0; blink.double = true; blink.wink = false; trans = { until: nowMs() + 1200, props: { mouth: 0.55, low: 0.3, browY: -0.3 } }; });
      const pose = a > 0 && a < 3.2 ? reach(side, a < 0.4 ? [ex + side * 0.2, 0.1] : tip, [-0.35, -1.75], -0.35, { f: FPI }) : null;
      return first ? { R: pose } : { L: pose };
    }, draw(s) {
      const first = s < 3.7, a = s - (first ? 0.4 : 3.9);
      if (a > 0 && a < 3.2) inHand(first ? 1 : -1, k => { stick(k, -0.35, -0.6, -1.45, 0.1, col(-10, 0.95), null, 0);
        ctx.fillStyle = "rgba(20,8,30,1)"; ctx.strokeStyle = col(25, 0.9 * cur.dim); ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(-0.35 * k, -1.6 * k, 0.07 * k, 0.17 * k, 0, 0, TAU); ctx.fill(); ctx.stroke();
        for (let i = 0; i < 6; i++) { const y = (-1.48 - i * 0.05) * k; ctx.beginPath(); ctx.moveTo(-0.45 * k, y); ctx.lineTo(-0.25 * k, y); ctx.stroke(); } });
    } },
    blush: { dur: 5.6, words: "brushing blush on your cheeks", run(s, o) {
      const first = s < 2.8, side = first ? 1 : -1, a = s - (first ? 0.3 : 2.8), on = a > 0.5 && a < 2.2;
      vfx.blush = Math.max(vfx.blush, sm(s, 0.9, 4.8) * 0.9);
      cue(o, s, 0.6, () => { trans = { until: nowMs() + 4600, props: { open: 0.55, low: 0.35, mouth: 0.45, browY: -0.25 } }; });
      if (on) { prim.tiltT = -side * 0.07; prim.tiltUntil = nowMs() + 200; gz(side * 0.5, 0.3); }
      if (on && Math.random() < 0.3 && !lowPower) { const p = window.Hands?.pt?.(side, -0.35, -1.75); if (p) bit("spark", p[0] + rand(-1, 1) * U * 0.04, p[1] + rand(-1, 1) * U * 0.04, 0, -U * 0.05, 0.7, { s: 0.4, c: "rgba(255,150,200,0.85)" }); }
      const c = [side * 0.52 + Math.cos(a * 6) * 0.06, 0.22 + Math.sin(a * 6) * 0.035];
      const pose = a > 0 && a < 2.6 ? reach(side, on ? c : [side * 0.62, 0.5], [-0.35, -1.75], -0.3, { f: FPI }) : null;
      return first ? { R: pose } : { L: pose };
    }, draw(s) {
      const first = s < 2.8, a = s - (first ? 0.3 : 2.8);
      if (a > 0 && a < 2.6) inHand(first ? 1 : -1, k => { stick(k, -0.35, -0.6, -1.4, 0.12, col(-10, 0.95), null, 0);
        ctx.fillStyle = "hsla(340,90%,70%,0.55)"; ctx.strokeStyle = "hsla(340,100%,80%,0.9)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.ellipse(-0.35 * k, -1.72 * k, 0.24 * k, 0.32 * k, 0, 0, TAU); ctx.fill(); ctx.stroke();
        for (let i = 0; i < 7; i++) { const an = -Math.PI / 2 + (i - 3) * 0.3; ctx.beginPath(); ctx.moveTo(-0.35 * k, -1.5 * k); ctx.lineTo((-0.35 + Math.cos(an) * 0.26) * k, (-1.72 + Math.sin(an) * 0.34) * k); ctx.stroke(); } });
    } },
    perfume: { dur: 5.4, words: "putting perfume on", run(s, o) {
      if (s > 0.6 && s < 3.0) gz(0.6, 0.55);
      const spray = at => cue(o, s, at, () => { const p = window.Hands?.pt?.(1, -0.5, -1.55); if (!p || lowPower) return;
        for (let i = 0; i < 16; i++) { const an = Math.PI * 1.08 + rand(-0.3, 0.3), v = U * rand(0.4, 0.9); bit("mist", p[0], p[1], Math.cos(an) * v, Math.sin(an) * v + U * 0.05, rand(1.0, 1.8), { drag: 2.5 }); } });
      spray(1.5); spray(2.4);
      cue(o, s, 3.2, () => { trans = { until: nowMs() + 1800, props: { open: 0.3, low: 0.6, mouth: 0.7, blush: 0.5, sparkle: 0.6, browY: -0.4 } }; earsTo(1, 1, 1600); prim.tiltT = -0.06; prim.tiltUntil = nowMs() + 1600; });
      const press = (s > 1.4 && s < 1.65) || (s > 2.3 && s < 2.55);
      return { R: s > 0.3 && s < 4.6 ? reach(1, [0.68, 0.66], [-0.2, -0.95], -0.25, { s: 1.15, f: press ? [0.7, 0.75, 0.55, 0.6, 0.65] : [0.7, 0.45, 0.55, 0.6, 0.65], spread: 0.2 }) : null };
    }, draw(s) {
      if (s > 0.3 && s < 4.6) inHand(1, k => {
        ctx.fillStyle = `hsla(${(cur.hue + 50) % 360},80%,55%,0.35)`; ctx.strokeStyle = col(25, 0.95 * cur.dim); ctx.lineWidth = U * 0.007;
        ctx.beginPath(); ctx.roundRect(-0.52 * k, -1.32 * k, 0.64 * k, 0.72 * k, 0.12 * k); ctx.fill(); glow(true, 0.05); ctx.stroke(); glow(false);
        ctx.fillStyle = "rgba(255,255,255,0.35)"; ctx.fillRect(-0.42 * k, -1.22 * k, 0.07 * k, 0.45 * k);
        ctx.fillStyle = "rgba(7,3,13,0.95)"; ctx.beginPath(); ctx.roundRect(-0.3 * k, -1.52 * k, 0.2 * k, 0.2 * k, 0.04 * k); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-0.3 * k, -1.44 * k); ctx.lineTo(-0.48 * k, -1.44 * k); ctx.stroke();
      });
    } },
    // a lock of hair falls loose at her temple: she blows it up, it falls back, her hand tucks it behind her ear
    hair: { dur: 5.2, words: "tucking a loose lock of hair back behind your ear", run(s, o) {
      if (!lock) lock = { root: [-0.8, -0.5], end: [-0.86, -0.4], a: 0 };
      const fall = sm(s, 0.1, 0.6), blow = Math.sin(Math.PI * clamp((s - 1.0) / 0.8, 0, 1)), tuck = sm(s, 2.3, 3.2);
      lock.a = Math.min(1, s * 4) * (1 - sm(s, 4.4, 5.1));
      let end = [lerp(-0.86, -0.6, fall), lerp(-0.4, 0.06, fall) - blow * 0.22];
      end = [lerp(end[0], -0.96, tuck), lerp(end[1], -0.25, tuck)];
      lock.end = end;
      cue(o, s, 0.6, () => { trans = { until: nowMs() + 1300, props: { browA: 0.35, browY: 0.15, mouth: -0.15, skew: -0.6 } }; });
      cue(o, s, 0.95, () => { prim.puffs.push({ life: 0, x: -0.18, s: 0.9 }); });
      cue(o, s, 3.1, () => { prim.earTw = 1; earsTo(1, 0.2, 900); });
      cue(o, s, 3.4, () => { trans = { until: nowMs() + 1400, props: { mouth: 0.45, low: 0.3, open: 0.6 } }; });
      if (s > 0.6 && s < 2.4) gz(-0.55, -0.1);
      const L = s > 1.7 && s < 4.4 ? (s < 2.3 ? reach(-1, [-0.66, -0.05], [-0.1, -1.15], 0.3, { f: FL, spread: 0.2 })
        : s < 3.3 ? reach(-1, [lerp(-0.66, -0.95, tuck), lerp(-0.05, -0.45, tuck)], [-0.1, -1.15], lerp(0.3, -0.2, tuck), { f: FL, spread: 0.2 })
        : reach(-1, [-0.97, lerp(-0.4, 0.15, sm(s, 3.3, 4.2))], [0, -1.1], 0.05, { f: FL, spread: 0.1 })) : null;
      return { L };
    }, end() { lock = null; } },
    tarot: { dur: 6.2, words: "turning over a tarot card", run(s, o) {
      if (!o.card) o.card = CARDS[Math.floor(Math.random() * CARDS.length)];
      const k = sm(s, 0.2, 0.8) * (1 - sm(s, 5.4, 6.0)), y = lerp(1.25, 1.0, k);
      if (s > 0.8 && s < 5.2) gz(0, 0.85);
      cue(o, s, 2.2, () => { trans = { until: nowMs() + 1200, props: { open: 1, low: 0, browY: -0.6, pupil: 0.58, mouth: 0.1 } }; prim.earTw = 0.6; });
      cue(o, s, 3.6, () => { trans = { until: nowMs() + 1500, props: /tower|death/i.test(o.card) ? { browA: 0.4, browY: 0.2, mouth: -0.3, skew: 0.4 } : MOODS.smug }; });
      cue(o, s, 5.0, () => { if (lowPower) return; for (let i = 0; i < 10; i++) bit("spark", CX + rand(-0.12, 0.12) * U, CY + rand(0.62, 0.98) * U, rand(-1, 1) * U * 0.1, -U * rand(0.1, 0.3), rand(0.5, 0.9), { s: 0.5 }); });
      return { L: hp(-1, -0.27, y, { rot: -0.45, f: FL, spread: 0.15 }), R: hp(1, 0.27, y, { rot: -0.45, f: FL, spread: 0.15 }) };
    }, draw(s, o) {
      const k = sm(s, 0.7, 1.3) * (1 - sm(s, 4.9, 5.3)); if (k < 0.01) return;
      const flip = Math.cos(Math.PI * sm(s, 1.7, 2.3)), cx = CX, cy = CY + lerp(0.95, 0.74, sm(s, 0.7, 1.6)) * U, w = 0.26 * U, h = 0.4 * U;
      ctx.save(); ctx.translate(cx, cy); ctx.globalAlpha = k; ctx.scale(Math.max(0.03, Math.abs(flip)), 1);
      ctx.fillStyle = "rgba(7,3,13,0.95)"; ctx.strokeStyle = col(25, 0.95 * cur.dim); ctx.lineWidth = U * 0.008;
      ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, U * 0.015); ctx.fill(); glow(true, 0.06); ctx.stroke(); glow(false);
      ctx.strokeStyle = col(10, 0.5 * cur.dim); ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(-w * 0.42, -h * 0.44, w * 0.84, h * 0.88, U * 0.01); ctx.stroke();
      if (flip > 0) { for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(-w * 0.42, i * h * 0.15); ctx.lineTo(0, i * h * 0.15 - h * 0.12); ctx.lineTo(w * 0.42, i * h * 0.15); ctx.stroke(); } }   // its back
      else { cardGlyph(o.card, 0, -h * 0.07, w * 0.28);
        ctx.font = `${Math.round(U * 0.026)}px ui-monospace, monospace`; ctx.textAlign = "center"; ctx.fillStyle = col(25, 0.9 * cur.dim); ctx.fillText(String(o.card).toUpperCase().slice(0, 14), 0, h * 0.36); }
      ctx.restore();
    } },
    // a sigil traced in the air with one finger, then charged (three pulses) and let go
    sigil: { dur: 5.6, words: "tracing a sigil in the air", run(s, o) {
      if (!o.pts) { const sh = window.Stick?.sigilShape; o.pts = Array.isArray(sh) && sh.length > 2 ? sh.slice(0, 9) : Array.from({ length: 6 }, () => [rand(-0.8, 0.8), rand(-0.8, 0.8)]); o.trail = []; }
      const c = [0.5, 0.64], R = 0.27, k = sm(s, 0.7, 3.3), P = o.pts.map(([x, y]) => [c[0] + x * R, c[1] + y * R]);
      let tip = P[0];
      if (s >= 0.7) { const segs = P.length - 1, f = k * segs, i = Math.min(segs - 1, Math.floor(f)), g = f - i; tip = mix(P[i], P[i + 1], g); if (s < 3.4) o.trail.push(tip); }
      if (s > 0.5 && s < 4.6) gz((tip[0] - 0.42) * 1.1, tip[1] * 0.9);
      cue(o, s, 0.6, () => { trans = { until: nowMs() + 2800, props: { open: 0.55, low: 0.3, browA: 0.25, browY: 0.1, mouth: -0.05 } }; });
      cue(o, s, 3.5, () => { trans = { until: nowMs() + 1300, props: { open: 1, low: 0, pupil: 0.6, browY: -0.5, glitch: 0.2 } }; prim.fanT = 0.8; prim.fanUntil = nowMs() + 1500; });
      cue(o, s, 5.2, () => { if (o.auto) try { window.Hobbies?.onPastime?.("sigil"); } catch {} });
      return { R: s > 0.3 && s < 3.6 ? reach(1, s < 0.7 ? P[0] : tip, [-0.36, -1.12], -0.15, { f: FP, spread: 0.3 }) : null };
    }, draw(s, o) {
      if (!o.trail?.length) return;
      const pulse = s > 3.4 && s < 4.6 ? 0.5 + 0.5 * Math.sin((s - 3.4) / 1.2 * Math.PI * 6) : 0, fade = 1 - sm(s, 4.6, 5.4);
      ctx.save(); ctx.globalAlpha = fade; ctx.lineCap = ctx.lineJoin = "round";
      ctx.strokeStyle = pulse ? `rgb(${200 + 55 * pulse},${150 + 105 * pulse},255)` : "#b98cff"; ctx.lineWidth = U * (0.012 + 0.01 * pulse);
      if (!lowPower) { ctx.shadowColor = "#b98cff"; ctx.shadowBlur = U * (0.04 + 0.08 * pulse); }
      ctx.beginPath(); o.trail.forEach(([x, y], i) => i ? ctx.lineTo(CX + x * U, CY + y * U) : ctx.moveTo(CX + x * U, CY + y * U)); ctx.stroke();
      ctx.beginPath(); ctx.arc(CX + o.trail[0][0] * U, CY + o.trail[0][1] * U, U * 0.02, 0, TAU); ctx.stroke();
      ctx.restore();
    } },
    // writing a tune: she hums it with her eyes half shut, one hand keeping time, the notes floating up
    compose: { dur: 6.6, words: "humming a tune you're writing", run(s, o) {
      vfx.hum = s > 0.4 && s < 5.8 ? 1 : 0;
      cue(o, s, 0.4, () => { trans = { until: nowMs() + 5400, props: { open: 0.38, low: 0.4, mouth: 0.35, browY: -0.35, spin: 0.6 } }; });
      if (s > 0.4 && s < 5.8) { prim.tiltT = Math.sin(s * Math.PI / 0.9) * 0.07; prim.tiltUntil = nowMs() + 200;
        if (!lowPower && s - (o.n || 0) > 0.5) { o.n = s; const p = window.Hands?.pt?.(1, -0.3, -1.1); if (p) bit("note", p[0], p[1], rand(-0.1, 0.15) * U, -U * rand(0.25, 0.4), 2.2, { ch: Math.random() < 0.5 ? "♪" : "♫", dh: rand(-30, 30), ph: rand(0, TAU), s: Math.random() }); } }
      cue(o, s, 6.0, () => { if (o.auto) try { window.Hobbies?.onPastime?.("compose"); } catch {} });
      const on = s > 0.3 && s < 6.0;
      return { R: on ? hp(1, 0.62, 0.86, { rot: -0.2, f: FPI, wob: { rot: 0.25, hz: 1.1 } }) : null, L: on ? hp(-1, -0.6, 0.98, { rot: 0.25, f: FL, spread: 0.6, wob: { y: 0.015, hz: 0.55 } }) : null };
    }, end() { vfx.hum = 0; } },
    // her nails: a long look, a blow on them, held out flat, a little shine, approved
    nails: { dur: 5.8, words: "inspecting your nails", run(s, o) {
      if (s > 0.5 && s < 4.6) gz(-0.5, 0.45);
      cue(o, s, 0.7, () => { trans = { until: nowMs() + 1500, props: { open: 0.45, low: 0.3, browA: 0.3, browY: 0.15, mouth: -0.1 } }; });
      vfx.mo = s > 2.1 && s < 2.9 ? 0.18 : 0;
      cue(o, s, 2.1, () => { trans = { until: nowMs() + 800, props: { mouthW: 0.55, mouth: 0, open: 0.6 } }; });
      if (s > 2.15 && s < 2.85 && !lowPower && Math.random() < 0.6) bit("air", CX - 0.1 * U, CY + mg.my, -U * rand(0.4, 0.6), U * rand(0.2, 0.35), 0.5);
      cue(o, s, 3.4, () => { if (lowPower) return; for (const fx of [-0.33, -0.11, 0.11, 0.33]) { const p = window.Hands?.pt?.(-1, fx, -1.15); if (p) bit("spark", p[0], p[1], 0, 0, 0.6, { s: 0.45 }); } });
      cue(o, s, 4.0, () => { trans = { until: nowMs() + 1500, props: MOODS.smug }; });
      return { L: s > 0.3 && s < 5.0 ? (s < 3.0 ? hp(-1, -0.4, 0.72, { rot: 0.35, s: 1.15, f: [0.2, 0.55, 0.55, 0.6, 0.6], spread: 0.3 }) : hp(-1, -0.58, 0.74, { rot: -0.15, s: 1.15, f: FL, spread: 0.9, wob: { rot: 0.1, hz: 1.2 } })) : null };
    }, end() { vfx.mo = 0; } },
    hum: { dur: 6.2, words: "humming to yourself, swaying", run(s, o) {
      vfx.hum = s > 0.3 && s < 5.6 ? 1 : 0;
      cue(o, s, 0.3, () => { trans = { until: nowMs() + 5300, props: { open: 0.45, low: 0.35, mouth: 0.4, browY: -0.25 } }; });
      if (s > 0.3 && s < 5.6) { prim.tiltT = Math.sin(s * Math.PI / 0.8) * 0.09; prim.tiltUntil = nowMs() + 200; }
      if (!lowPower && s > 0.8 && s < 5.2 && s - (o.n || 0) > 1.1) { o.n = s; bit("note", CX + (0.3 + rand(0, 0.1)) * U, CY + 0.42 * U, U * rand(0.05, 0.15), -U * 0.25, 2, { ch: "♪", dh: rand(-20, 20), ph: rand(0, TAU) }); }
      return null;
    }, end() { vfx.hum = 0; } },
    // a yawn and a stretch, hands up over her ears
    stretch: { dur: 4.6, words: "yawning and stretching", run(s, o) {
      cue(o, s, 0.5, () => { prim.yawnDur = 2.6; prim.yawnT = 0; earsTo(-0.4, -0.4, 600); });
      cue(o, s, 1.2, () => { earsTo(1, 1, 2000); prim.leanT = 0.4; prim.leanUntil = nowMs() + 2000; });
      if (s > 1.0 && s < 3.4) { prim.tiltT = Math.sin((s - 1) * 2.6) * 0.08; prim.tiltUntil = nowMs() + 200; }
      const up = s > 0.3 && s < 3.6;
      return up ? { L: hp(-1, -0.9, -0.74, { rot: 0.3, s: 1.1, f: FO, spread: 1, wob: { rot: 0.08, hz: 1.5 } }), R: hp(1, 0.9, -0.74, { rot: 0.3, s: 1.1, f: FO, spread: 1, wob: { rot: 0.08, hz: 1.7 } }) } : null;
    } },
    // rain: a hand out to catch it, then one drop right on her nose
    rain: { dur: 6.2, words: "catching raindrops", run(s, o) {
      if (s > 0.4 && s < 2.8) gz(0.55, -0.6);
      const p = window.Hands?.pt?.(1, 0, -0.5);
      if (p && s > 1.0 && s < 4.6 && !lowPower && Math.random() < 0.25) bit("drop", p[0] + rand(-1, 1) * U * 0.1, p[1] - U * rand(0.6, 0.9), 0, U * 1.6, 0.45, { splashAt: p[1] });
      cue(o, s, 2.9, () => { o.nose = { y: -0.9, at: nowMs() }; });
      if (o.nose && !o.hit) { o.nose.y = -0.9 + (nowMs() - o.nose.at) / 1000 * 2.0; if (o.nose.y >= 0.12) { o.hit = true;
        blink.phase = 1; blink.t = 0; blink.double = false; blink.wink = false; squintTo(0.25, 0.25, 700); trans = { until: nowMs() + 900, props: { browY: 0.45, mouth: -0.2, mouthW: 0.8, open: 0.3 } }; prim.earTw = 1; shakeUntil = nowMs() + 200; crossUntil = nowMs() + 600;
        if (!lowPower) for (let i = 0; i < 5; i++) bit("splash", CX + rand(-0.03, 0.03) * U, CY + 0.12 * U, 0, 0, 0.35); } }
      cue(o, s, 4.2, () => { trans = { until: nowMs() + 1500, props: { mouth: 0.75, low: 0.4, open: 0.6, blush: 0.4 } }; });
      return { R: s > 0.6 && s < 4.8 ? hp(1, 0.78, 0.5, { rot: -1.25, f: FL, spread: 0.5 }) : null };
    }, draw(s, o) {
      if (o.nose && !o.hit) { const x = CX, y = CY + o.nose.y * U; ctx.fillStyle = "hsla(195,100%,78%,0.9)"; ctx.beginPath(); ctx.moveTo(x, y - U * 0.035); ctx.quadraticCurveTo(x + U * 0.02, y, x, y + U * 0.015); ctx.quadraticCurveTo(x - U * 0.02, y, x, y - U * 0.035); ctx.fill(); }
    } }
  };
  // Asisel: what she does to him (Face.azazel). His brows, status and readout answer; he never moves on his own.
  const AZACT = {
    polish: { dur: 5.6, words: "polishing Asisel", run(s, o) {
      const on = s > 0.6 && s < 4.4, a = (s - 0.6) * 5;
      azx.brows = s > 0.8 ? [0.9, 0.95] : null; azx.status = s > 0.8 ? (s < 3 ? "BEING POLISHED" : "UNDIGNIFIED") : "";
      if (s > 0.4 && s < 4.6) gz(0, 0.95);
      cue(o, s, 0.6, () => { trans = { until: nowMs() + 3800, props: { mouth: 0.6, low: 0.35, open: 0.6, browY: -0.3 } }; });
      if (on && !lowPower && Math.random() < 0.5) { const { x, y } = azAt(); const sd = Math.random() < 0.5 ? -1 : 1; bit("dust", x + sd * U * rand(0.15, 0.3), y - U * rand(0, 0.2), sd * U * rand(0.15, 0.4), -U * rand(0.05, 0.25), rand(0.8, 1.4), { g: U * 0.2, drag: 1 }); }
      cue(o, s, 5.0, () => { if (o.auto) try { window.Hobbies?.onPastime?.("azazel_polish"); } catch {} });
      return { R: s > 0.3 && s < 4.7 ? reach(1, on ? [0.04 + Math.cos(a) * 0.13, 1.2 + Math.sin(a) * 0.06] : [0.3, 1.15], [0, -0.2], -0.5, { f: FL, spread: 0.2 }) : null };
    } },
    glare: { dur: 5.2, words: "having a staring contest with Asisel", run(s, o) {
      const k = sm(s, 0.4, 3.2); azx.brows = [0.3 + 0.8 * k, 0.3 + 0.8 * k]; azx.status = s < 3.8 ? "STARE-OFF" : "ASISEL WINS";
      if (s < 3.8) { gz(0, 1); prim.sqTL = prim.sqTR = lerp(1, 0.4, k); prim.sqUntil = nowMs() + 200; noBlinkUntil = nowMs() + 200; }
      cue(o, s, 0.4, () => { trans = { until: nowMs() + 3400, props: { browA: 0.6, browY: 0.35, mouth: -0.2, tilt: 0.3 } }; });
      cue(o, s, 3.8, () => { prim.blinkMs = 200; blink.phase = 1; blink.t = 0; blink.double = false; blink.wink = false; trans = { until: nowMs() + 1400, props: { browA: -0.4, mouth: -0.45, skew: 0.5, open: 0.6 } }; azPokeAt = nowMs() - 600; });
      cue(o, s, 4.4, () => { prim.puffs.push({ life: 0, x: 0.05, s: 1 }); });
      return null;
    } },
    sing: { dur: 5.6, words: "singing to Asisel", run(s, o) {
      const on = s > 0.4 && s < 4.8; vfx.talk = on ? 0.8 : 0;
      azx.brows = s > 0.9 ? [-0.9, -0.95] : null; azx.status = s > 0.9 ? "PLEASE STOP" : ""; azx.glitch = s > 2 && s < 2.25;
      cue(o, s, 0.4, () => { trans = { until: nowMs() + 4400, props: { open: 0.3, low: 0.6, browY: -0.6, mouth: 0.55 } }; });
      if (on) { prim.tiltT = Math.sin(s * 3) * 0.08; prim.tiltUntil = nowMs() + 200;
        if (!lowPower && s - (o.n || 0) > 0.35) { o.n = s; bit("note", CX + rand(-0.15, 0.15) * U, CY + 0.55 * U, rand(-0.1, 0.1) * U, U * rand(0.2, 0.35), 1.8, { ch: Math.random() < 0.5 ? "♪" : "♫", dh: rand(-30, 30), ph: rand(0, TAU) }); } }
      return { R: on ? hp(1, 0.68, 0.72, { rot: 0.4, f: FO, spread: 0.9, wob: { rot: 0.15, hz: 1.4 } }) : null };
    }, end() { vfx.talk = 0; } },
    pay: { dur: 4.8, words: "paying Asisel in pebbles", run(s, o) {
      if (s > 0.3 && s < 4) gz(0.25, 0.95);
      const drop = i => cue(o, s, 1.1 + i * 0.6, () => { const p = window.Hands?.pt?.(1, -0.4, -0.85); if (!p) return; const { x, y } = azAt(), sc = 1.2 * azx.zoom;
        azx.pebbles.push({ x: (p[0] - x) / sc + (i - 1) * U * 0.04, y: (p[1] - y) / sc, vy: 0, at: nowMs(), s: rand(0.8, 1.2), r: rand(-0.5, 0.5) }); azx.status = `PAYMENT: ${i + 1} PEBBLE${i ? "S" : ""}`; });
      [0, 1, 2].forEach(drop);
      const opening = [1.1, 1.7, 2.3].some(t => s > t - 0.05 && s < t + 0.2);
      cue(o, s, 3.2, () => { azx.status = "ACCEPTABLE"; azx.brows = [0.2, -0.5]; trans = { until: nowMs() + 1300, props: { mouth: 0.5, low: 0.3 } }; });
      return { R: s > 0.4 && s < 3.6 ? hp(1, 0.38, 1.0, { rot: -0.35, f: opening ? [0.3, 0.2, 0.3, 0.4, 0.5] : FPI }) : null };
    } },
    cards: { dur: 4.8, words: "reading the cards for Asisel", run(s, o) {
      cue(o, s, 0.7, () => { azx.cardT = nowMs(); }); azx.cards = sm(s, 0.6, 0.8) * (1 - sm(s, 4.2, 4.7));
      azx.status = s > 1 ? "READING: DECLINED" : ""; azx.brows = s > 1.5 ? [0.1, -0.6] : null;
      if (s > 0.5 && s < 4) gz(0, 1);
      cue(o, s, 2.2, () => { trans = { until: nowMs() + 1800, props: { browY: -0.4, browAsym: 0.5, mouth: 0.2, open: 0.8 } }; });
      return { R: s > 0.2 && s < 2.0 ? hp(1, lerp(0.42, -0.08, sm(s, 0.5, 1.6)), 1.38, { rot: -1.0, f: FL, spread: 0.6 }) : null };
    }, end() { azx.cards = 0; } },
    zoom: { dur: 4.0, words: "zooming in on Asisel", run(s, o) {
      azx.zoom = 1 + 0.85 * sm(s, 0.3, 1.2) * (1 - sm(s, 2.6, 3.5)); azx.glitch = s > 1.15 && s < 1.3; azx.status = s > 0.8 && s < 3.2 ? "MAGNIFIED. UNMOVED" : "";
      cue(o, s, 0.9, () => { trans = { until: nowMs() + 1300, props: { open: 1, low: 0, pupil: 0.62, browY: -0.7, mouth: 0.3 } }; prim.pupilT = 1.4; prim.pupilUntil = nowMs() + 1400; });
      if (s > 0.5 && s < 3) gz(0, 1);
      const out = s > 0.3 && s < 3.4;
      return out ? { L: hp(-1, -0.86, 1.15, { rot: 0.5, f: FO, spread: 0.8 }), R: hp(1, 0.86, 1.15, { rot: 0.5, f: FO, spread: 0.8 }) } : null;
    }, end() { azx.zoom = 1; } },
    pet: { dur: 4.2, words: "patting Asisel", run(s, o) {
      azx.brows = s > 1.0 ? [0.25, -0.55] : null; azx.status = s > 1.0 ? "TOLERATING" : "";
      if (s > 0.4 && s < 3.6) gz(-0.1, 0.95);
      cue(o, s, 0.8, () => { trans = { until: nowMs() + 2600, props: { mouth: 0.8, low: 0.45, open: 0.45, blush: 0.6, browY: -0.4 } }; });
      const pat = s > 1.0 && s < 3.2 ? Math.abs(Math.sin((s - 1) * Math.PI * 1.4)) * 0.08 : 0.08;
      return { L: s > 0.3 && s < 3.6 ? reach(-1, [-0.03, 1.15 - pat], [0, 0.2], 0.15, { f: FL, spread: 0.3 }) : null };
    } },
    present: { dur: 4.6, words: "holding Asisel up for him to admire", run(s, o) {
      const k = sm(s, 0.7, 1.6) * (1 - sm(s, 3.4, 4.3)); azx.lift = k * 0.3; azx.status = k > 0.5 ? "BEHOLD" : "";
      if (k > 0.2 && !lowPower && Math.random() < 0.35) { const { x, y } = azAt(); bit("spark", x + rand(-0.4, 0.4) * U, y - azx.lift * U + rand(-0.3, 0.25) * U, 0, -U * 0.08, 0.8, { s: 0.6 }); }
      cue(o, s, 0.9, () => { trans = { until: nowMs() + 2600, props: { open: 1, low: 0.1, mouth: 0.95, browY: -0.6, sparkle: 0.8 } }; });
      if (s > 0.4 && s < 4) gz(0, 0.9);
      const y = 1.66 - k * 0.3, on = s > 0.3 && s < 4.4;
      return on ? { L: hp(-1, -0.34, y, { rot: -0.6, f: FL, spread: 0.3 }), R: hp(1, 0.34, y, { rot: -0.6, f: FL, spread: 0.3 }) } : null;
    }, end() { azx.lift = 0; } },
    chalk: { dur: 5.4, words: "redrawing Asisel's chalk circle", run(s, o) {
      const k = sm(s, 0.9, 4.1); if (s > 0.9 && s < 4.3) { azx.chalk = k; azx.chalkAt = nowMs(); }
      azx.status = s > 1 ? (s < 4.2 ? "SUPERVISING" : "CIRCLE: INADEQUATE") : ""; azx.brows = s > 4.2 ? [0.6, 0.7] : null;
      const an = Math.PI * 0.5 + TAU * k, sc = 1.2, pt = [0.3 * sc * Math.cos(an), 1.26 + (0.215 + 0.05 * Math.sin(an)) * sc];
      if (s > 0.6 && s < 4.4) gz(pt[0] * 1.5, 1);
      cue(o, s, 4.3, () => { trans = { until: nowMs() + 1200, props: { mouth: 0.4, browAsym: 0.4 } }; });
      return { R: s > 0.4 && s < 4.6 ? reach(1, s < 0.9 ? [0.05, 1.6] : pt, [-0.35, -1.1], -0.35, { f: FPI }) : null };
    }, draw(s) { if (s > 0.4 && s < 4.6) inHand(1, k => stick(k, -0.35, -0.7, -1.1, 0.13, "rgba(240,240,255,0.95)", null, 0)); } },
    emf: { dur: 4.8, words: "pointing a ghost meter at Asisel", run(s, o) {
      const spike = s > 1.7 && s < 2.9; o.level = spike ? 0.95 + 0.05 * Math.sin(s * 40) : 0.15 + 0.15 * noise(2, s);
      azx.status = s > 1.7 ? "EMF: ALL ME" : ""; azx.brows = s > 1.7 ? [-0.1, -0.7] : null;
      cue(o, s, 1.7, () => { azPokeAt = nowMs(); azGlitchUntil = nowMs() / 1000 + 0.2; prim.pupilT = 1.5; prim.pupilUntil = nowMs() + 1300; prim.earTw = 1; earsTo(1, 1, 1300);
        trans = { until: nowMs() + 1300, props: { open: 1, low: 0, browY: -0.8, mouth: -0.3 } }; });
      cue(o, s, 3.1, () => { gz(-0.6, 0.6, 900); const { hue, ...sus } = MOODS.suspicious; trans = { until: nowMs() + 1500, props: sus }; });
      if (s > 0.5 && s < 3.0) gz(0.3, 0.95);
      return { R: s > 0.3 && s < 4.2 ? hp(1, 0.44, 1.2, { rot: -0.2, f: FG, spread: 0.2 }) : null };
    }, draw(s, o) { const p = s > 0.3 && s < 4.2 && window.Hands?.pt?.(1, -0.05, -0.75); if (p) emfMeter(p[0], p[1], o.level || 0, (o.level || 0) > 0.75); } },
    talk: { dur: 5.2, words: "talking to Asisel", run(s, o) {
      const on = s > 0.5 && s < 4.0; vfx.talk = on ? 0.65 : 0;
      azx.brows = [0.12, 0.12]; azx.status = s > 0.8 ? "NOT LISTENING" : "";
      if (s > 0.3 && s < 4.2) gz(0.05, 0.95);
      cue(o, s, 0.5, () => { trans = { until: nowMs() + 3500, props: { browY: -0.3, browAsym: 0.3, mouth: 0.3 } }; });
      cue(o, s, 4.2, () => { prim.puffs.push({ life: 0, x: 0, s: 1.1 }); trans = { until: nowMs() + 1000, props: { browA: 0.35, mouth: -0.25, open: 0.6 } }; });
      return { R: on ? hp(1, 0.6, 0.98, { rot: -0.2, f: FO, spread: 0.7, wob: { rot: 0.3, hz: 1.3 } }) : null };
    }, draw(s) {
      if (s < 0.5 || s > 4.0) return;
      for (let i = 0; i < 3; i++) { const p = ((s * 0.9) + i / 3) % 1; ctx.strokeStyle = col(20, (1 - p) * 0.6 * cur.dim); ctx.lineWidth = U * 0.006;
        ctx.beginPath(); ctx.ellipse(CX, CY + (0.66 + p * 0.3) * U, U * (0.08 + p * 0.12), U * (0.02 + p * 0.025), 0, 0.15, Math.PI - 0.15); ctx.stroke(); }
    }, end() { vfx.talk = 0; } }
  };
  for (const v of Object.values(AZACT)) v.az = true;
  // her season's hat (the same days as the stick figure's: Christmas, Halloween, New Year) and the rain, both
  // checked once a minute
  let season = { at: -1e9, wear: "", rain: false }, drops = [];
  function seasonNow() {
    if (nowMs() - season.at < 60000 && !seasonNow.stale) return season;
    seasonNow.stale = false;
    const d = window.Stick?.now || new Date(), m = d.getMonth() + 1, day = d.getDate();
    const wear = window.Stick?.wear || (m === 12 && day >= 15 && day <= 26 ? "santa" : m === 10 && day >= 25 ? "witch" : (m === 12 && day === 31) || (m === 1 && day === 1) ? "party" : "");
    let rain = /rain|drizzl|shower|storm|thunder|pour|wet/i.test(String(window.lastWeatherWord || ""));
    try { const w = JSON.parse(localStorage.getItem("nessariWeather") || "null"); if (w && Date.now() - w.at < 3 * 3600000 && /rain|drizzle|shower|thunder/i.test(w.now?.sky || "")) rain = true; } catch {}
    return season = { at: nowMs(), wear, rain };
  }
  function hat() {
    const wear = seasonNow().wear; if (!wear) return;
    const r = 0.34 * U, y = -0.8 * U, a = cur.dim;
    ctx.save(); ctx.translate(0, y); ctx.rotate(-0.06); ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.lineWidth = U * 0.01;
    const body = (fill, line) => { ctx.fillStyle = fill; ctx.fill(); glow(true, 0.05); ctx.strokeStyle = line; ctx.stroke(); glow(false); };
    if (wear === "santa") {
      ctx.beginPath(); ctx.moveTo(-r * 0.9, 0); ctx.quadraticCurveTo(-r * 0.4, -r * 1.25, r * 0.95, -r * 0.6); ctx.quadraticCurveTo(r * 0.45, -r * 0.6, r * 0.9, 0); ctx.closePath(); body(`rgba(200,30,45,${0.45 * a})`, `rgba(255,90,100,${0.95 * a})`);
      ctx.beginPath(); ctx.roundRect(-r, -r * 0.14, r * 2, r * 0.26, r * 0.13); body(`rgba(240,240,255,${0.3 * a})`, `rgba(245,245,255,${0.95 * a})`);
      ctx.beginPath(); ctx.arc(r * 1.0, -r * 0.55, r * 0.15, 0, TAU); body(`rgba(240,240,255,${0.4 * a})`, `rgba(245,245,255,${0.95 * a})`);
    } else if (wear === "witch") {
      ctx.beginPath(); ctx.ellipse(0, 0, r * 1.35, r * 0.17, 0, 0, TAU); body(`rgba(40,20,70,${0.75 * a})`, col(15, 0.95 * a));
      ctx.beginPath(); ctx.moveTo(-r * 0.6, -r * 0.05); ctx.quadraticCurveTo(-r * 0.15, -r * 0.9, r * 0.5, -r * 1.45); ctx.quadraticCurveTo(r * 0.25, -r * 0.8, r * 0.6, -r * 0.05); ctx.closePath(); body(`rgba(40,20,70,${0.75 * a})`, col(15, 0.95 * a));
      ctx.strokeStyle = `rgba(255,150,40,${0.95 * a})`; ctx.lineWidth = U * 0.014; ctx.beginPath(); ctx.moveTo(-r * 0.52, -r * 0.2); ctx.quadraticCurveTo(0, -r * 0.26, r * 0.53, -r * 0.2); ctx.stroke();
    } else if (wear === "party") {
      ctx.beginPath(); ctx.moveTo(-r * 0.48, 0); ctx.lineTo(r * 0.05, -r * 1.3); ctx.lineTo(r * 0.52, 0); ctx.closePath(); body(`rgba(40,170,230,${0.35 * a})`, `rgba(90,210,255,${0.95 * a})`);
      ctx.strokeStyle = `rgba(255,224,102,${0.9 * a})`; ctx.lineWidth = U * 0.008; for (const k of [0.3, 0.62]) { ctx.beginPath(); ctx.moveTo(-r * 0.48 * (1 - k), -r * 1.3 * k + r * 0.05); ctx.lineTo(r * 0.52 * (1 - k) + r * 0.05 * k, -r * 1.3 * k - r * 0.08); ctx.stroke(); }
      ctx.fillStyle = `rgba(255,224,102,${0.95 * a})`; ctx.beginPath(); ctx.arc(r * 0.05, -r * 1.36, r * 0.1, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
  function rainOnHud(t, dt) {                                  // a drizzle behind her, and beads running down the glass
    if (!seasonNow().rain || lowPower) return;
    if (drops.length < 22) drops.push({ x: rand(0, W), y: rand(-H, 0), v: rand(0.9, 1.4) * H, glass: Math.random() < 0.15 });
    ctx.lineWidth = 1;
    for (const d of drops) {
      d.y += d.v * dt * (d.glass ? 0.06 : 1); if (d.y > H + 20) { d.y = rand(-H * 0.3, 0); d.x = rand(0, W); }
      if (d.glass) { ctx.fillStyle = "hsla(195,100%,80%,0.35)"; ctx.beginPath(); ctx.arc(d.x, d.y, 2.2, 0, TAU); ctx.fill(); ctx.strokeStyle = "hsla(195,100%,80%,0.12)"; ctx.beginPath(); ctx.moveTo(d.x, d.y - 2); ctx.lineTo(d.x, d.y - 30); ctx.stroke(); }
      else { ctx.strokeStyle = `hsla(195,90%,75%,${0.32 * cur.dim})`; ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - 2, d.y - U * 0.08); ctx.stroke(); }
    }
  }
  // asleep: a slow breathing glow behind her face
  function sleepGlow(t) {
    const asleep = cur.zzz > 0.5 || !!window.Mind?.isSleeping?.(); if (!asleep) return;
    const b = 0.5 + 0.5 * Math.sin(t * TAU / 5.5), g = ctx.createRadialGradient(CX, CY, U * 0.3, CX, CY, U * 1.5);
    g.addColorStop(0, col(5, 0.1 + 0.12 * b)); g.addColorStop(1, col(0, 0));
    ctx.fillStyle = g; ctx.fillRect(CX - U * 1.5, CY - U * 1.5, U * 3, U * 3);
  }
  // what to play, and when
  const isAz = n => !!AZACT[n];
  function startVig(name, o = {}) {
    const d = VIG[name] || AZACT[name]; if (!d) return 0;
    if (vig) endVig();
    vig = { name, d, t0: nowMs(), o }; vSince[name] = nowMs(); vLast = [name, ...vLast.filter(n => n !== name)].slice(0, 30);
    lastActivity = nowMs();
    try { window.Behaviors?.did?.("pastime:" + name, [d.words, o.card].filter(Boolean).join(": ")); } catch {}
    return d.dur;
  }
  function endVig() {
    if (!vig) return; try { vig.d.end?.(vig.o); } catch {}
    if (vig.d.az) { azx.brows = null; azx.status = ""; azx.glitch = false; }
    vfx.mo = 0; vfx.talk = 0; vfx.hum = 0; vig = null; vHands = null;
  }
  function pastimes(t, dt) {
    vHands = null;
    if (vig) {
      const s = (nowMs() - vig.t0) / 1000;
      if (s > vig.d.dur) endVig();
      else { try { vHands = vig.d.run(s, vig.o, dt) || null; if (vHands && !vHands.L && !vHands.R) vHands = null; } catch (e) { console.error(e); endVig(); } }
    }
    ghostHobby(t);
    // her own, now and then
    if (nowMs() < vNext) return;
    const sleeping = cur.zzz > 0.5 || !!window.Mind?.isSleeping?.(), alone = idleDim > 0 || (window.Mind?.presenceScore?.() ?? 1) < 0.5;
    const busy = vig || hob.ghost || st.talking || st._listening || st._thinking || st.offline > 0.5 || gest || sAct || prim.strawOn || prim.yawnT >= 0 || window.Hands?.busy || fxOn(fx.name) || lowPower;
    if (sleeping || busy) { vNext = nowMs() + rand(4000, 9000); return; }
    vNext = nowMs() + rand(20000, 60000) * (alone ? 3 : 1);
    const pool = Object.keys(VIG).filter(n => n !== "rain" || seasonNow().rain).concat(azOn() ? ["polish", "glare", "sing", "pay", "cards", "pet", "present", "chalk", "emf", "talk", "zoom"].filter(() => Math.random() < 0.35) : []);
    // the longer since she last did one, the likelier (so they all come round)
    const w = pool.map(n => Math.min(10, (nowMs() - (vSince[n] || -6e5)) / 60000) * (alone && /lipstick|mascara|blush|perfume/.test(n) ? 0.4 : 1));
    let r = Math.random() * w.reduce((a, b) => a + b, 0), pick = pool[0];
    for (let i = 0; i < pool.length; i++) { r -= w[i]; if (r <= 0) { pick = pool[i]; break; } }
    startVig(pick, { auto: true });
  }
  // the ghost hunt: the meter in her hand, her eyes sweeping the room, and a spike on every spirit
  function ghostHobby(t) {
    const G = window.Hobbies?.ghost, on = hob.ghost || !!(G?.on && !G.watch);
    if (!on) { hob.found = -1; return; }
    const n = G?.found?.length ?? 0; if (hob.found >= 0 && n > hob.found) spike(); hob.found = n;
    if (vig) return;
    const sp = (nowMs() - hob.spikeAt) / 1000;
    if (!ext || nowMs() > ext.until) gz(Math.sin(t * 0.8) * 0.85, -0.05 + Math.sin(t * 0.37) * 0.15, 300);
    vHands = { R: hp(1, 0.74, 0.92 - (sp < 2 ? 0.12 : 0), { rot: -0.15, f: FG, spread: 0.2, wob: sp < 1.5 ? { x: 0.012, hz: 9 } : { y: 0.01, hz: 0.7 } }) };
  }
  function spike() {
    hob.spikeAt = nowMs(); prim.pupilT = 1.5; prim.pupilUntil = nowMs() + 1500; prim.earTw = 1; earsTo(1, 1, 1500);
    trans = { until: nowMs() + 1200, props: { open: 1, low: 0, browY: -0.8, mouth: -0.25 } }; gz(Math.random() < 0.5 ? -0.9 : 0.9, -0.2, 1200); prim.snapUntil = nowMs() + 250;
  }
  function drawPastimes(t, dt) {
    if (vig?.d.draw) { const s = (nowMs() - vig.t0) / 1000; try { ctx.save(); vig.d.draw(s, vig.o); ctx.restore(); } catch (e) { console.error(e); endVig(); } }
    if (!vig && (hob.ghost || (window.Hobbies?.ghost?.on && !window.Hobbies.ghost.watch))) {
      const p = window.Hands?.pt?.(1, -0.05, -0.75), sp = (nowMs() - hob.spikeAt) / 1000;
      if (p) emfMeter(p[0], p[1], sp < 1.6 ? 0.95 : 0.12 + 0.2 * noise(4, t * 0.5), sp < 1.6);
    }
    drawBits(dt);
  }

  function frame(now) {
    if (paused) { last = now; setTimeout(() => requestAnimationFrame(frame), 500); return; }
    // Phones refresh the screen up to 120 times a second; her face doesn't need that, and every frame she draws
    // is processor time her brain doesn't get.
    const interval = 1000 / wantFps();
    if (now - last < interval - 4) { requestAnimationFrame(frame); return; }
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const t = now / 1000;
    if (canvas.clientWidth !== Math.round(W) || canvas.clientHeight !== Math.round(H)) resize();
    update(dt, t);
    try { pastimes(t, dt); } catch (e) { if (!pastimes.warned) { pastimes.warned = true; console.error(e); } }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    background(t);
    sleepGlow(t);
    rainOnHud(t, dt);
    ctx.save();
    const shk = (now < shakeUntil ? U * 0.025 : 0) + prim.tremble * U * 0.008;
    ctx.translate(CX + rand(-shk, shk), CY + Math.sin(t * 0.9) * U * 0.012 - st.thinking * U * 0.02 + rand(-shk, shk));
    if (fxOn("dance") || fxOn("disco")) {
      const ph = prim.beat ? Math.PI * ((nowMs() - prim.beat.t0) / (60000 / prim.beat.bpm)) : t * 4.2;   // on the beat when she can hear one
      ctx.translate(Math.sin(ph) * U * 0.06, -Math.abs(Math.sin(prim.beat ? ph : t * 8.4)) * U * 0.06);
      ctx.rotate(Math.sin(ph) * 0.09);
    }
    if (fxOn("dizzy")) ctx.rotate(Math.sin(t * 3) * 0.12);
    ctx.rotate(tiltIn.x * 0.05 + Math.sin(t * 0.5) * 0.012 + cur.skew * 0.02 + prim.tilt);
    const breathe = (1 + Math.sin(t * 1.1) * 0.01) * (1 + prim.lean * 0.09);
    ctx.scale(breathe, breathe);
    mg = mouthGeo(t);
    hud(t);
    structure(t);
    ears(t);
    hat();
    cheeks(t);
    fans(t, dt);
    eye(-1, t); eye(1, t);
    if (fxOn("heart_eyes")) hearts(t);
    if (fxOn("laser_eyes")) lasers(t);
    brows();
    hair();
    if (fxOn("shades")) shades(t);
    mouth(t);
    straw(t, dt);
    extras(t);
    ctx.restore();
    if (window.Hands) { const lead = sHands || vHands; Hands.lead = lead ? () => lead : null; }   // the straw's hands first, then a pastime's
    try { azazel(t, dt); } catch (e) { if (!azazel.warned) { azazel.warned = true; console.error(e); } }   // her pet rock, projected below her chin
    if (azOn()) speech(CX, CY + 0.94 * U);                                   // (after him, so nothing sits on his words)
    try { drawPastimes(t, dt); } catch (e) { if (!drawPastimes.warned) { drawPastimes.warned = true; console.error(e); } }   // what's in her hands, the notes, mist and dust
    try { window.Hands?.frame(handEnv, t, dt); } catch (e) { if (!frame.warned) { frame.warned = true; console.error(e); } }   // her floating hands (hands.js)
    if (highlight && nowMs() < highlight.until) {
      const a = (highlight.until - nowMs()) / highlight.ms;
      ctx.save(); ctx.shadowColor = "#fff"; ctx.shadowBlur = U * 0.15;
      ctx.fillStyle = `hsla(${highlight.hue},100%,70%,${0.65 * a})`;
      ctx.beginPath(); ctx.arc(CX + highlight.x * U, CY + highlight.y * U, U * 0.22, 0, TAU); ctx.fill(); ctx.restore();
    }
    idleDimNow += ((idleDim - idleDimNow) * Math.min(1, dt * 1.5));                       // fades in and out gently
    const dimAll = Math.max(nightDim, idleDimNow);
    if (dimAll > 0.01) { ctx.fillStyle = `rgba(0,0,0,${dimAll})`; ctx.fillRect(0, 0, W, H); }
    if (flashOn) { ctx.fillStyle = "rgba(255,255,255,0.55)"; ctx.fillRect(0, 0, W, H); }
    if (fxOn("strobe") && Math.floor(t * 3) % 2) { ctx.fillStyle = col(30, 0.3); ctx.fillRect(0, 0, W, H); }
    touchRipples(dt);
    overlays(t);
    glitch(t);
    // Wake up only when the next frame is nearly due (the way the paused branch does), instead of at every screen
    // refresh: a bare requestAnimationFrame fires 60-120 times a second and most of those would just return early.
    const wait = interval - 6 - (performance.now() - now);
    if (wait > 2) setTimeout(() => requestAnimationFrame(frame), wait); else requestAnimationFrame(frame);
  }

  // ---------- effect drawings ----------
  function heart(x, y, s) {
    ctx.beginPath(); ctx.moveTo(x, y + s * 0.35);
    ctx.bezierCurveTo(x - s * 1.1, y - s * 0.4, x - s * 0.45, y - s * 1.15, x, y - s * 0.45);
    ctx.bezierCurveTo(x + s * 0.45, y - s * 1.15, x + s * 1.1, y - s * 0.4, x, y + s * 0.35); ctx.fill();
  }
  function hearts(t) {
    const s = U * 0.22 * (1 + 0.12 * Math.sin(t * 9));
    ctx.save(); ctx.shadowColor = "rgba(255,40,120,1)"; ctx.shadowBlur = U * 0.1; ctx.fillStyle = "#ff3d8b";
    for (const side of [-1, 1]) heart(side * 0.42 * U, -0.12 * U + s * 0.25, s);
    ctx.restore();
  }
  function lasers(t) {
    ctx.save(); ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      const x0 = side * 0.42 * U, y0 = -0.12 * U, x1 = side * 1.6 * U + Math.sin(t * 3) * U * 0.6, y1 = 2.4 * U;
      ctx.shadowColor = "red"; ctx.shadowBlur = U * 0.12;
      ctx.strokeStyle = `rgba(255,30,30,${0.6 + 0.4 * Math.random()})`; ctx.lineWidth = U * 0.05;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      ctx.strokeStyle = "rgba(255,230,230,0.9)"; ctx.lineWidth = U * 0.015; ctx.stroke();
    }
    ctx.restore();
  }
  function shades(t) {
    ctx.save(); const y = -0.15 * U;
    ctx.fillStyle = "#050505"; ctx.strokeStyle = "#222"; ctx.lineWidth = 3;
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.roundRect(side * 0.42 * U - 0.3 * U, y - 0.16 * U, 0.6 * U, 0.3 * U, [U * 0.03, U * 0.03, U * 0.14, U * 0.14]);
      ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(side * 0.42 * U - 0.2 * U, y - 0.1 * U); ctx.lineTo(side * 0.42 * U - 0.08 * U, y + 0.04 * U); ctx.stroke();
      ctx.strokeStyle = "#222"; ctx.lineWidth = 3;
    }
    ctx.fillStyle = "#050505"; ctx.fillRect(-0.13 * U, y - 0.13 * U, 0.26 * U, 0.05 * U);
    ctx.font = `bold ${Math.round(U * 0.07)}px ui-monospace, monospace`; ctx.textAlign = "center";
    ctx.fillStyle = col(30, 0.8); ctx.fillText("DEAL WITH IT", 0, 0.78 * U);
    ctx.restore();
  }

  // ---------- touches on her face: WHERE (zone) and HOW (gesture) ----------
  // Instant face reactions per gesture. Props are mood numbers held for `ms`.
  const REACT = {
    tap:        { ms: 450,  props: { open: 1, low: 0, pupil: 0.3, browY: -0.8, mouth: -0.1 } },
    double_tap: { ms: 600,  props: { open: 1, low: 0, pupil: 0.25, browY: -1, mouth: -0.3, question: 0.6 }, shake: 150 },
    eye:        { ms: 900,  props: { open: 0.05, low: 0.5, browY: 0.7, browA: 0.9, mouth: -0.7, vents: 0.6 }, shake: 250, vib: [120] },
    listen:     { ms: 700,  props: { browY: -0.35, open: 0.95 } },
    hold:       { ms: 1200, props: { open: 0.95, pupil: 0.6, browY: -0.3, browAsym: 0.6, mouth: 0.1, question: 0.5 } },
    stroke:     { ms: 1600, props: { open: 0.35, low: 0.55, browY: -0.4, browA: -0.2, mouth: 0.8, blush: 1, spin: 0.6 } },
    scratch:    { ms: 1800, props: { open: 0.15, low: 0.7, browY: -0.6, browA: -0.4, mouth: 1, blush: 1, sparkle: 0.6 }, vib: "purr" },
    rub:        { ms: 1800, props: { open: 0.4, low: 0.5, browY: -0.3, mouth: 0.6, blush: 0.7, spin: 2 } },
    tickle:     { ms: 1500, props: { open: 0.3, low: 0.6, browY: -0.7, mouth: 1, blush: 0.8, sparkle: 1 }, shake: 900, vib: "laugh" },
    slap:       { ms: 1300, props: { hue: 0, open: 0.55, tilt: 1, low: 0.1, browY: 0.7, browA: 1, mouth: -0.9, vents: 1, glitch: 0.6 }, shake: 600, vib: [250] },
    squish:     { ms: 1200, props: { open: 0.15, low: 0.4, browY: 0.4, browAsym: -0.4, mouth: -0.2, mouthW: 0.6, question: 0.4 }, shake: 200 },
    stretch:    { ms: 1000, props: { open: 1, low: 0, pupil: 0.2, browY: -1, mouth: -0.4, mouthW: 1.25 } },
    boop:       { ms: 1100, props: { open: 0.9, browY: -0.6, mouth: 0.5, blush: 0.5 }, cross: true },
    swipe:      { ms: 500,  props: { open: 1, browY: -0.4, mouth: -0.2 } },
    eye_close:  { ms: 1500, props: { browA: 0.4, mouth: -0.3 } },
    chin:       { ms: 2000, props: { open: 0.1, low: 0.75, browY: -0.6, mouth: 1, blush: 1, sparkle: 0.8, tilt: -0.3 }, vib: "purr" },
    head_pat:   { ms: 1700, props: { open: 0.2, low: 0.65, browY: -0.5, mouth: 0.9, blush: 0.9 } },
    knock:      { ms: 700,  props: { open: 1, browY: -0.9, browAsym: 0.5, mouth: -0.2, question: 1 } },
    // her brows, cheeks, neck, the sides of her head and her ears each feel different (the side is set when it happens)
    brow:       { ms: 800,  props: { open: 1, browY: -0.5, mouth: 0.05, question: 0.3 } },
    cheek:      { ms: 900,  props: { low: 0.35, mouth: 0.4, blush: 0.7, skew: 0.3 } },
    cheek_rub:  { ms: 1800, props: { open: 0.3, low: 0.55, browY: -0.4, mouth: 0.75, blush: 1 } },
    neck:       { ms: 1300, props: { open: 0.3, low: 0.55, browY: -0.6, browA: -0.3, mouth: 0.95, mouthW: 1.05, blush: 0.7, sparkle: 0.4 }, shake: 300, vib: "laugh" },
    side:       { ms: 800,  props: { open: 1, low: 0, browY: -0.45, mouth: -0.1 } },
    ear:        { ms: 700,  props: { open: 0.85, browY: -0.3, mouth: 0.15 } },
    ear_rub:    { ms: 1800, props: { open: 0.2, low: 0.6, browY: -0.5, mouth: 0.8, blush: 0.8 }, vib: "purr" }
  };
  let crossUntil = 0, eyeShut = { side: 0, until: 0 }, azTouchAt = 0, say = null;
  function react(kind) {
    const r = REACT[kind]; if (!r) return;
    trans = { until: nowMs() + r.ms, props: r.props };
    if (r.shake) shakeUntil = nowMs() + r.shake;
    if (r.cross) crossUntil = nowMs() + r.ms;
    if (r.vib && window.Abilities) Abilities.vibrate(r.vib);
    if (kind === "eye") { blink.L = blink.R = 1; }
    lastActivity = nowMs();
  }
  function lookAtScreen(x, y, ms = 1500) {
    ext = { x: clamp((x - CX) / (U * 0.9), -1, 1), y: clamp((y - CY) / (U * 0.9), -1, 1), until: nowMs() + ms };
  }

  // Zones are named from HER point of view: the eye on your left is her right eye.
  // While the figure is up (light mode, or a colour body) it's the figure that's being touched, not this face:
  // stick.js says what's under the finger, or null when the finger isn't on it at all.
  const figure = () => !!window.Stick?.on;
  function zoneAt(x, y) {
    if (figure()) return window.Stick.zoneAt(x, y);
    const hz = window.Hands?.hit?.(x, y); if (hz) return hz;
    if (azOn() && Math.hypot((x - CX) / (0.36 * U), (y - (CY + 1.3 * U)) / (0.2 * U)) < 1) { azPokeAt = nowMs(); window.Asisel?.poke(); return "Asisel"; }
    const fx = (x - CX) / U, fy = (y - CY) / U, her = fx < 0 ? "right" : "left";
    if (Math.hypot(Math.abs(fx) - 0.42, fy + 0.12) < 0.33) return her + " eye";
    if (Math.hypot(Math.abs(fx) - 0.86, fy + 0.78) < 0.15) return her + " ear";
    if (fy < -1.15) return "top of your head";
    if (fy < -0.62) return "forehead";
    if (fy < -0.38 && Math.abs(fx) > 0.12 && Math.abs(fx) < 0.75) return her + " eyebrow";
    if (Math.abs(fx) < 0.16 && fy < 0.28) return "nose";
    if (Math.abs(fx) < 0.46 && fy >= 0.28 && fy < 0.62) return "mouth";
    if (Math.abs(fx) < 0.55 && fy >= 0.62 && fy < 1.08) return "chin";
    if (fy >= 1.08) return "neck";
    if (Math.abs(fx) > 0.95) return "side of your head (" + her + ")";
    return her + " cheek";
  }

  const ptrs = new Map();                   // active fingers
  let gest = null, taps = [];
  // The puppy's ball (stick.js): a finger that lands on it has the ball, not him. It's carried about and thrown
  // without any of it counting as a touch on his body.
  let ballPtr = null;
  canvas.addEventListener("pointerdown", e => {
    canvas.setPointerCapture?.(e.pointerId);
    if (ballPtr === null && !gest && window.Stick?.ballGrab?.(e.clientX, e.clientY, e.pointerType === "touch")) { ballPtr = e.pointerId; return; }
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    ripples.push({ x: e.clientX, y: e.clientY, life: 0 });
    lookAtScreen(e.clientX, e.clientY);
    if (!gest) {
      gest = { t: nowMs(), x: e.clientX, y: e.clientY, path: [[e.clientX, e.clientY, nowMs()]], dist: 0, maxP: 1, big: false,
        rev: 0, lastDx: 0, lastDy: 0, ang: 0, lastA: null, minX: e.clientX, maxX: e.clientX, minY: e.clientY, maxY: e.clientY,
        pinch0: null, pinch1: null, live: null };
      gest.timer = setTimeout(() => {
        if (gest && gest.maxP === 1 && gest.dist < 25) { gest.held = true; const z = zoneAt(gest.x, gest.y); if (!figure()) react("hold"); else if (z) { window.Stick.hold(z); gest.holding = z; } Face.onTouch?.("hold", z || "screen"); }
      }, 650);
    }
    gest.maxP = Math.max(gest.maxP, ptrs.size);
    if ((e.width || 0) > 70 || (e.height || 0) > 70) gest.big = true;      // a whole palm
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; gest.pinch0 = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  canvas.addEventListener("pointermove", e => {
    if (e.pointerId === ballPtr) { window.Stick?.ballDrag?.(e.clientX, e.clientY); return; }
    const p = ptrs.get(e.pointerId); if (!p || !gest) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (ptrs.size >= 2) { const [a, b] = [...ptrs.values()]; gest.pinch1 = Math.hypot(a.x - b.x, a.y - b.y); return; }
    if (gest.holding) { window.Stick.pull(e.clientX - gest.x); if (!gest.pullSaid && Math.abs(e.clientX - gest.x) > 40) { gest.pullSaid = true; Face.onTouch?.("pull", gest.holding, e.clientX > gest.x ? "right" : "left"); } return; }
    gest.dist += Math.hypot(dx, dy);
    gest.path.push([e.clientX, e.clientY, nowMs()]);
    gest.minX = Math.min(gest.minX, e.clientX); gest.maxX = Math.max(gest.maxX, e.clientX);
    gest.minY = Math.min(gest.minY, e.clientY); gest.maxY = Math.max(gest.maxY, e.clientY);
    // direction reversals (scratching is lots of quick back-and-forth)
    const big = Math.abs(dx) > Math.abs(dy);
    if (big && Math.abs(dx) > 3) { if (gest.lastDx && Math.sign(dx) !== Math.sign(gest.lastDx)) gest.rev++; gest.lastDx = dx; }
    if (!big && Math.abs(dy) > 3) { if (gest.lastDy && Math.sign(dy) !== Math.sign(gest.lastDy)) gest.rev++; gest.lastDy = dy; }
    // how far it went around in a circle (rubbing)
    const cx = (gest.minX + gest.maxX) / 2, cy = (gest.minY + gest.maxY) / 2, a = Math.atan2(e.clientY - cy, e.clientX - cx);
    if (gest.lastA != null) { let d = a - gest.lastA; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; gest.ang += d; }
    gest.lastA = a;
    lookAtScreen(e.clientX, e.clientY, 800);
    // live feedback while the finger is still moving
    const live = Math.abs(gest.ang) > Math.PI * 1.6 ? "rub" : gest.rev >= 5 ? "scratch" : gest.dist > 90 ? "stroke" : null;
    if (live && gest.live !== live) {
      gest.live = live;
      if (figure()) { const z = zoneAt(gest.x, gest.y) || zoneAt(e.clientX, e.clientY); if (z && live !== "stroke") window.Stick.touched(live, z); }   // (a stroke may still turn out to be a push)
      else { const z = zoneAt(gest.x, gest.y); if (z !== "Asisel") react(z === "chin" && live === "scratch" ? "chin" : /cheek$/.test(z) && live !== "stroke" ? "cheek_rub" : /ear$/.test(z) ? "ear_rub" : live); }
    }
    if (gest.live && trans) trans.until = nowMs() + 500;
  });
  const end = e => {
    if (e.pointerId === ballPtr) { ballPtr = null; window.Stick?.ballDrop?.(); return; }
    ptrs.delete(e.pointerId);
    if (!gest || ptrs.size > 0) return;      // wait until every finger is up
    clearTimeout(gest.timer);
    const g2 = gest; gest = null;
    if (g2.held) { if (g2.holding) window.Stick.release(); return; }
    const dur = nowMs() - g2.t, zone = zoneAt(g2.x, g2.y);
    const [lx, ly] = g2.path[g2.path.length - 1];
    const net = Math.hypot(lx - g2.x, ly - g2.y), boxW = g2.maxX - g2.minX, boxH = g2.maxY - g2.minY;
    let kind, extra = "";

    if (g2.maxP >= 3 || g2.big) kind = "slap";
    else if (g2.maxP === 2) {
      const ratio = g2.pinch0 && g2.pinch1 ? g2.pinch1 / g2.pinch0 : 1;
      kind = ratio < 0.75 ? "squish" : ratio > 1.35 ? "stretch" : "boop";
    }
    else if (g2.dist < 22) {
      // taps only chain when they're quick (under ~0.4s apart) and in the same spot
      const t = nowMs(), prev = taps[taps.length - 1];
      if (prev && (t - prev.t > 400 || Math.hypot(prev.x - g2.x, prev.y - g2.y) > 90)) taps = [];
      taps.push({ t, x: g2.x, y: g2.y });
      if (taps.length >= 4) { taps = []; kind = "tickle"; }
      else if (taps.length >= 2 && Math.hypot(taps[taps.length - 2].x - g2.x, taps[taps.length - 2].y - g2.y) < 60 && t - taps[taps.length - 2].t < 380) kind = "double_tap";
      else kind = "tap";
    }
    else if (Math.abs(g2.ang) > Math.PI * 1.6) kind = "rub";
    else if (g2.rev >= 4 && Math.max(boxW, boxH) < U * 0.6) kind = "scratch";
    else if (net / g2.dist > 0.75 && (net / Math.max(dur, 1) > 0.7 || (figure() && zone && net > 70 && !zoneAt(lx, ly)))) {
      kind = "swipe";
      extra = Math.abs(lx - g2.x) > Math.abs(ly - g2.y) ? (lx > g2.x ? "right" : "left") : (ly > g2.y ? "down" : "up");
      if ((extra === "left" || extra === "right") && Math.abs(lx - g2.x) > W * 0.6) extra += " (all the way across)";
    }
    else kind = "stroke";
    if (kind !== "tap" && kind !== "double_tap") taps = [];
    if (figure()) {
      const across = kind === "swipe" && /all the way/.test(extra);
      // (a finger that started beside her and ran onto her still touched her: the first part of her it crossed)
      let z = zone; if (!z) for (let i = 0; i < g2.path.length && !z; i += 3) z = zoneAt(g2.path[i][0], g2.path[i][1]);
      if (across || !z) { if (across) Face.onTouch?.("swipe", "screen", extra); return; }       // not on her: nothing felt
      if (/stroke|rub|scratch/.test(kind) && /eye|nose|mouth/.test(z)) z = "head";              // petting her face is petting her head
      if (kind === "tap" && z === "nose") { kind = "boop"; window.Abilities?.sfx("boop"); }
      if (kind === "slap") window.Abilities?.sfx("rimshot");
      window.Stick.touched(kind, z, extra);
      Face.onTouch?.(kind, z, extra);
      return;
    }

    // poking the hologram: a look down at him, then a side glance at you that says "don't"
    if (zone === "Asisel") {
      if (/tap|boop|double_tap|stroke|rub|scratch|swipe|tickle/.test(kind) && nowMs() - azTouchAt > 1500) { azTouchAt = nowMs();
        gz(0, 1, 500); setTimeout(() => { gz(zone && g2.x < CX ? -0.85 : 0.85, 0.15, 1400); trans = { until: nowMs() + 1600, props: { open: 0.45, low: 0.3, browA: 0.45, browY: 0.25, browAsym: 0.5, mouth: -0.25, skew: -0.4 } }; }, 450);
        say = { text: "DON'T.", until: nowMs() + 2000, at: nowMs() + 450 }; }
      Face.onTouch?.(kind, zone, extra); return;
    }
    // the visual reaction depends on where, too
    let visual = kind;
    const sideOf = /^left/.test(zone) ? 1 : -1;                // her left is the screen's right
    if (/eyebrow$/.test(zone) && kind === "tap") visual = "brow";
    if (/cheek$/.test(zone)) visual = kind === "tap" || kind === "double_tap" ? "cheek" : /stroke|rub|scratch/.test(kind) ? "cheek_rub" : kind;
    if (zone === "neck" && /tap|stroke|scratch|tickle|rub/.test(kind)) visual = "neck";
    if (/^side of/.test(zone) && kind === "tap") visual = "side";
    if (/ear$/.test(zone)) visual = /stroke|rub|scratch/.test(kind) ? "ear_rub" : kind === "tap" || kind === "double_tap" ? "ear" : kind;
    if (kind === "tap" && /eye$/.test(zone)) visual = "eye";
    if (kind === "tap" && zone === "nose") { visual = "boop"; kind = "boop"; window.Abilities?.sfx("boop"); }
    if (kind === "tap" && /forehead|top of/.test(zone)) visual = "knock";
    if (kind === "swipe" && /eye$/.test(zone) && extra === "down") { visual = "eye_close"; eyeShut = { side: zone.startsWith("right") ? -1 : 1, until: nowMs() + 1500 }; }
    if (kind === "swipe") ext = { x: { left: -1, right: 1 }[extra] || 0, y: { up: -1, down: 1 }[extra] || 0, until: nowMs() + 700 };
    if ((kind === "scratch" || kind === "stroke") && zone === "chin") visual = "chin";
    if ((kind === "stroke" || kind === "rub") && /top of|forehead/.test(zone)) visual = "head_pat";
    if (kind === "slap") window.Abilities?.sfx("rimshot");
    if (kind === "squish") Face.eyeSize(0.87);
    if (kind === "stretch") Face.eyeSize(1.15);
    react(visual);
    if (trans && visual === "brow") trans.props = { ...trans.props, browAsym: sideOf * 0.85 };
    if (visual === "cheek") squintTo(sideOf < 0 ? 0.55 : 1, sideOf > 0 ? 0.55 : 1, 900);       // a cheek pushed up closes that eye a little
    if (visual === "cheek_rub") { prim.tiltT = sideOf * 0.1; prim.tiltUntil = nowMs() + 1800; }    // she leans into the hand
    if (visual === "neck") { prim.tiltT = sideOf * 0.14; prim.tiltUntil = nowMs() + 900; earsTo(-0.6, -0.6, 900); }   // ticklish: scrunches toward it
    if (visual === "side") { prim.tiltT = -sideOf * 0.12; prim.tiltUntil = nowMs() + 700; earsTo(sideOf < 0 ? 1 : 0, sideOf > 0 ? 1 : 0, 700); prim.earTw = 0.6; }
    if (visual === "ear") { earsTo(sideOf < 0 ? -0.9 : 0.3, sideOf > 0 ? -0.9 : 0.3, 350); prim.earTw = 1; setTimeout(() => earsTo(sideOf < 0 ? 1 : 0, sideOf > 0 ? 1 : 0, 600), 380); }
    if (visual === "ear_rub") { earsTo(sideOf < 0 ? -0.8 : 0, sideOf > 0 ? -0.8 : 0, 1800); prim.tiltT = sideOf * 0.1; prim.tiltUntil = nowMs() + 1800; }
    Face.onTouch?.(kind, zone, extra);
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);

  window.Face = {
    react,
    // little face moves: wink_left wink_right double_blink squint wide eye_roll side_eye_left side_eye_right
    // look_left look_right look_up look_down scan_room startle reboot nod shake_head
    gesture(name) {
      gestureTimers.forEach(clearTimeout); gestureTimers = [];
      const at = (ms, fn) => gestureTimers.push(setTimeout(fn, ms));
      const gaze = (x, y, ms = 900) => { ext = { x, y, until: nowMs() + ms }; };
      const hold = (props, ms) => { trans = { until: nowMs() + ms, props }; };
      lastActivity = nowMs();
      switch (name) {
        case "wink_left": eyeShut = { side: 1, until: nowMs() + 450 }; hold({ mouth: 0.6, skew: 0.5, browAsym: -0.4 }, 900); break;
        case "wink_right": eyeShut = { side: -1, until: nowMs() + 450 }; hold({ mouth: 0.6, skew: -0.5, browAsym: 0.4 }, 900); break;
        case "double_blink": blink.phase = 1; blink.t = 0; blink.double = true; blink.wink = false; break;
        case "squint": hold({ open: 0.25, low: 0.45, browY: 0.3, browA: 0.3 }, 1600); break;
        case "wide": hold({ open: 1, low: 0, pupil: 0.22, browY: -1 }, 1300); break;
        case "eye_roll": hold({ open: 0.6, low: 0.1, browY: -0.2, mouth: -0.1 }, 1500);
          [[-0.9, -0.2], [-0.6, -0.9], [0, -1], [0.6, -0.9], [0.9, -0.2], [0, 0]].forEach(([x, y], i) => at(i * 170, () => gaze(x, y, 400))); break;
        case "side_eye_left": gaze(-1, 0.1, 2500); hold({ open: 0.42, low: 0.32, browAsym: 0.6, mouth: -0.1, skew: -0.4 }, 2500); break;
        case "side_eye_right": gaze(1, 0.1, 2500); hold({ open: 0.42, low: 0.32, browAsym: -0.6, mouth: -0.1, skew: 0.4 }, 2500); break;
        case "look_left": gaze(-1, 0, 1500); break;
        case "look_right": gaze(1, 0, 1500); break;
        case "look_up": gaze(0, -1, 1500); break;
        case "look_down": gaze(0, 1, 1500); break;
        case "scan_room": for (let i = 0; i <= 20; i++) at(i * 200, () => gaze(-1 + (i / 10 <= 1 ? i / 10 : 2 - i / 10) * 2, -0.1, 300)); break;
        case "startle": hold({ open: 1, low: 0, pupil: 0.18, browY: -1, mouth: -0.5 }, 900); shakeUntil = nowMs() + 400; break;
        case "reboot": hold({ open: 0, low: 0.5, dim: 0.3, glitch: 0.8 }, 2200); at(2300, () => hold({ open: 1, pupil: 0.2, browY: -0.8 }, 700)); break;
        case "nod": [0.5, -0.3, 0.5, -0.3, 0].forEach((y, i) => at(i * 160, () => gaze(0, y, 250))); break;
        case "shake_head": [-0.7, 0.7, -0.7, 0.7, 0].forEach((x, i) => at(i * 150, () => gaze(x, 0, 250))); break;
        default: return false;
      }
      return true;
    },
    gestures: ["wink_left", "wink_right", "double_blink", "squint", "wide", "eye_roll", "side_eye_left", "side_eye_right",
      "look_left", "look_right", "look_up", "look_down", "scan_room", "startle", "reboot", "nod", "shake_head"],
    setBlend(b) { blend = b || {}; },
    setBlinkRate(r) { blinkRate = clamp(r, 0.4, 2.5); },
    noBlink(seconds) { noBlinkUntil = nowMs() + seconds * 1000; },
    eyeSize(mult) { eyeScale = clamp(eyeScale * mult, 0.65, 1.5); return eyeScale; },
    resetEyes() { eyeScale = 1; },
    // light up a spot on her face (for games): zone names like the touch zones
    highlightZone(zone, ms = 500, hue = 50) {
      const Z = { "left eye": [0.42, -0.12], "right eye": [-0.42, -0.12], nose: [0, 0.08], mouth: [0, 0.45], "left cheek": [0.7, 0.2], "right cheek": [-0.7, 0.2], forehead: [0, -0.85], chin: [0, 0.9] };
      const p = Z[zone]; if (!p) return;
      highlight = { x: p[0], y: p[1], until: nowMs() + ms, ms, hue };
    },
    pause(on) { paused = !!on; },
    // Her brain is working (offline): draw fewer frames and skip the small glows, so the brain gets the processor.
    lowPower(on) { lowPower = !!on; },
    fps(n) { if (n) fpsCap = clamp(+n || 30, 10, 120); return fpsCap; },
    get drawing() { return { fps: lowPower ? Math.min(15, fpsCap) : fpsCap, lowPower, paused }; },
    // A picture of her face exactly as it's drawn right now (JPEG, base64), for her own brain to look at.
    picture(max = 900) {
      const k = Math.min(1, max / Math.max(canvas.width, canvas.height));
      const c = document.createElement("canvas"); c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k);
      const g = c.getContext("2d"); g.fillStyle = "#000"; g.fillRect(0, 0, c.width, c.height); g.drawImage(canvas, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", 0.8).split(",")[1];
    },
    // The same thing in words, for the offline brain (which can't look at pictures).
    describe() {
      const hueName = h => ["red", "orange", "yellow", "lime green", "green", "teal", "cyan", "sky blue", "blue", "violet", "purple", "magenta pink", "red"][Math.round(((h % 360) + 360) % 360 / 30)];
      const open = cur.open, m = cur.mouth, parts = [];
      parts.push(`glowing ${hueName(cur.hue)} lines on a dark screen, showing the mood "${mood}"`);
      parts.push(`two big round ${hueName(wireHue())} eyes with rings around them, ${open < 0.2 ? "almost shut" : open < 0.5 ? "half-lidded" : open > 0.92 ? "wide open" : "open"}, looking ${Math.abs(look.x) < 0.2 && Math.abs(look.y) < 0.2 ? "straight ahead" : `${look.y < -0.2 ? "up" : look.y > 0.2 ? "down" : ""}${look.x < -0.2 ? " to the viewer's left" : look.x > 0.2 ? " to the viewer's right" : ""}`.trim()}`);
      parts.push(`eyebrows ${cur.browA > 0.4 ? "angled down in a scowl" : cur.browA < -0.4 ? "tilted up in worry" : cur.browY < -0.3 ? "raised" : cur.browY > 0.3 ? "lowered" : "level"}`);
      parts.push(`a mouth with two lips, ${mg.open > 0.5 ? "wide open with teeth showing" : mg.open > 0.12 ? "open" : "closed"}, ${m > 0.5 ? "in a big smile" : m > 0.15 ? "in a small smile" : m < -0.5 ? "in a deep frown" : m < -0.15 ? "turned down" : "flat"}`);
      parts.push("a small nose, a jawline with little nodes at the temples, cheekbones and jaw, a hexagon node on the chin, a diamond sensor on the forehead, two pointed ears on top and a meter in a capsule on each side of your head");
      if (cur.blush > 0.3) parts.push("blushing cheeks");
      if (cur.tear > 0.5) parts.push("tears");
      if (cur.zzz > 0.5) parts.push("little Z's floating up");
      if (vig) parts.push(`right now you're ${vig.d.words}`); else if (hob.ghost || window.Hobbies?.ghost?.on) parts.push("you're holding a ghost meter and scanning the room");
      if (seasonNow().wear) parts.push(`a ${{ santa: "Santa hat", witch: "witch's hat", party: "party hat" }[seasonNow().wear] || "hat"} on your head`);
      if (vfx.lip > 0.3) parts.push("fresh lipstick"); if (vfx.lashL + vfx.lashR > 0.6) parts.push("mascara on your lashes");
      const Hd = window.Hands;
      if (Hd) parts.push(!Hd.shown ? "your hands are put away" : Hd.playing ? `your two floating hands are doing "${Hd.playing.replace(/_/g, " ")}"` : "your two floating hands rest below your chin");
      // the rest of what's drawn, each only while it is actually there
      parts.push("two small cooling fans low on the sides of your face" + (prim.fan > 0.4 ? ", spinning fast" : ""));
      if (prim.straw > 0.5) parts.push(`your bendy charging straw in ${hueName(wireHue())}, running up from the cable to your mouth`);
      if (st.label) parts.push(`the words "${st.label}" above your head`);
      if (azOn()) {
        const Z = window.Stick?.azazel || {};
        parts.push(`below your chin a ${hueName(cur.hue)} glass tank of water with weed, pebbles and bubbles, and in it Asisel your pet rock: a domed see-through shape with a white zigzag vein, a red dot for a third eye and two heavy eyebrows${Z.cloth ? ", a red triangle across one side that is his red cloth" : ""}${Z.crown ? ", his copper crown" : ""}, with his name and mood written under him`);
      }
      return parts.join("; ") + ".";
    },
    setNightDim(v) { nightDim = clamp(v, 0, 0.7); },
    setIdleDim(v) { idleDim = clamp(v, 0, 0.8); },                  // nobody around: dim the screen (saves battery and the display)
    effect(name, seconds = 6) { fx = { name, until: nowMs() + Math.min(seconds, 60) * 1000 }; lastActivity = nowMs(); try { window.Behaviors?.did?.("effect:" + name); } catch {} },
    flash(on) { flashOn = !!on; },
    effects: ["disco", "rainbow", "dance", "dizzy", "heart_eyes", "shades", "laser_eyes", "glitch_storm", "sparkle", "strobe"],
    // something outside (the camera tracker) wants her to look at x,y in -1..1 (right / down positive)
    lookAt(x, y, ms = 700) { if (!gest) ext = { x: clamp(x, -1, 1), y: clamp(y, -1, 1), until: nowMs() + ms }; },
    onTouch: null,
    touching: () => !!gest,                                   // a finger is on her face right now
    setMood(m) { if (MOODS[m]) { mood = m; lastActivity = performance.now(); } },
    setTalking(on) { st.talking = !!on; lastActivity = performance.now(); },
    kick() { kickV = 1; },
    setState(name, on) {
      if (name === "thinking") {
        if (on && !st._thinking) prim.thinkSince = nowMs();
        if (!on && st._thinking) { if (nowMs() - prim.thinkSince > 600) prim.ahaUntil = nowMs() + 380; prim.thinkSince = 0; prim.thinkKind = "online"; }
      }
      st["_" + name] = !!on; if (on) lastActivity = performance.now();
    },
    thinkStyle(kind) { prim.thinkKind = kind; },
    // primitives for behaviors.js (see the list at the top of that file)
    prim: {
      gaze(x, y, { ms = 900, snap = false, overshoot = false } = {}) {
        x = clamp(x, -1, 1); y = clamp(y, -1, 1);
        if (snap) prim.snapUntil = nowMs() + 250;
        if (overshoot) {                                           // land a little past the target, then correct
          ext = { x: clamp(x * 1.18 + Math.sign(x) * 0.05, -1, 1), y: clamp(y * 1.18, -1, 1), until: nowMs() + 110 };
          setTimeout(() => { ext = { x, y, until: nowMs() + ms }; }, 110);
        } else ext = { x, y, until: nowMs() + ms };
      },
      blink({ ms = 130, double = false, side = null } = {}) {
        prim.blinkMs = ms; blink.phase = 1; blink.t = 0; blink.double = double; blink.wink = false;
        if (side) { eyeShut = { side: side === "left" ? -1 : 1, until: nowMs() + ms * 2 }; blink.phase = 0; }
      },
      squint(l = 1, r = 1, ms = 1200) { prim.sqTL = clamp(l, 0, 1.2); prim.sqTR = clamp(r, 0, 1.2); prim.sqUntil = nowMs() + ms; },
      pupils(mult = 1, ms = 1500) { prim.pupilT = clamp(mult, 0.4, 1.8); prim.pupilUntil = nowMs() + ms; },
      freeze(ms = 300) { prim.freezeUntil = nowMs() + ms; },
      saccades(amp = 1, rate = 1) { prim.saccAmp = amp; prim.saccRate = rate; },
      wander(scale = 1, speed = 1) { prim.wander = scale; prim.eyeSpeed = speed; },
      chew(on, rate = 1.6) { prim.chewOn = !!on; prim.chewRate = rate; },
      swallow() { prim.swallowT = 0; },
      fan(level = 0.8, ms = 4000) { prim.fanT = clamp(level, 0, 1); prim.fanUntil = nowMs() + ms; },      // spin her fans up for a while
      // her charging straw: on = her hand pulls it from the clip to her mouth; off = puts it back. Seconds it takes.
      straw(on) { if (on && !prim.strawOn) { prim.strawOn = true; sAct = { name: "pull", t0: nowMs() }; return SACT.pull; }
        if (!on && prim.strawOn && sAct?.name !== "away") { prim.sipOn = false; sAct = { name: "away", t0: nowMs() }; return SACT.away; } return 0; },
      // something with it while it's out: fidget, bend, share_you, share_rock. Seconds it takes (0: not now).
      strawAct(name) { if (!prim.strawOn || !SACT[name] || name === "pull" || name === "away" || (sAct && sAct.name !== "fidget")) return 0;
        if (name === "share_rock" && !azOn()) return 0; prim.sipOn = false; sAct = { name, t0: nowMs() }; return SACT[name]; },
      sip(on) { prim.sipOn = !!on; },
      tremble(amount = 1, ms = 600) { prim.tremble = amount; prim.trembleUntil = nowMs() + ms; },
      yawn(seconds = 2.4) { prim.yawnDur = seconds; prim.yawnT = 0; },
      tilt(amount = 0.12, ms = 1500) { prim.tiltT = clamp(amount, -0.35, 0.35); prim.tiltUntil = nowMs() + ms; },          // radians; + = clockwise
      lean(amount = 1, ms = 1500) { prim.leanT = clamp(amount, -1.5, 1.5); prim.leanUntil = nowMs() + ms; },               // + toward you, - away
      converge(amount = 0) { prim.convT = clamp(amount, 0, 1); },
      ears(l = 0, r = 0, ms = 1500) { prim.earTL = clamp(l, -1, 1); prim.earTR = clamp(r, -1, 1); prim.earUntil = nowMs() + ms; },   // -1 drooped .. 1 perked
      earTwitch() { prim.earTw = 1; },
      beat(bpm, t0) { prim.beat = bpm ? { bpm, t0: t0 ?? nowMs() } : null; },
      level(v) { prim.level = v == null ? null : clamp(v, 0, 1); },
      puff(n = 1) { for (let i = 0; i < n; i++) prim.puffs.push({ life: -i * 0.15, x: rand(-0.1, 0.1), s: rand(0.7, 1.3) }); },
      hold(props, ms) { trans = { until: nowMs() + ms, props }; },
      shakeFace(ms = 300) { shakeUntil = nowMs() + ms; },
      state() { return { ...prim, puffs: prim.puffs.length, look: { x: look.x, y: look.y }, talking: st.talking, listening: !!st._listening, thinking: !!st._thinking, mood }; }
    },
    // Her pastimes on the face screen (see "her pastimes"). pastime(name?) plays one now (any of Face.pastimes; none
    // named: one she picks); seconds it takes, 0 when it can't be shown (the figure is up, or her screen is off).
    pastime(name) {
      if (figure() || paused) return 0;
      seasonNow.stale = true;
      if (!name) { const pool = Object.keys(VIG).filter(n => (n !== "rain" || seasonNow().rain) && n !== vLast[0]); name = pool[Math.floor(Math.random() * pool.length)]; }
      name = String(name).toLowerCase().replace(/[\s-]+/g, "_").replace(/^azazel_/, "");
      if (AZACT[name]) return Face.azazel(name);
      return VIG[name] ? startVig(name) : 0;
    },
    pastimes: Object.keys(VIG),
    // Something she does to the Asisel hologram: polish glare sing pay cards zoom pet present chalk emf talk. Seconds, or
    // 0 when he isn't showing.
    azazel(act) { act = String(act || "").toLowerCase().replace(/^azazel_/, ""); if (act === "reading") act = "cards";
      if (!AZACT[act] || !azOn() || paused) return 0; return startVig(act); },
    azazelActs: Object.keys(AZACT),
    // A hobby while it runs: hobby("ghost", true|false) holds the meter and scans the room through a ghost hunt
    // (hobby("ghost", "spike") for a spirit, though she also notices new finds in Hobbies.ghost herself);
    // hobby("tarot", "The Moon") turns that card over; hobby("compose") hums a tune with the notes rising; hobby("sigil").
    hobby(name, on = true) {
      if (figure() || paused) return 0;
      name = String(name || "").toLowerCase();
      if (name === "ghost" || name === "ghost_hunt") { if (on === "spike") { hob.ghost = true; spike(); return 1.5; } hob.ghost = !!on; if (!on) gz(0, 0, 10); return on ? 1 : 0; }
      if (name === "tarot") return startVig("tarot", typeof on === "string" ? { card: on } : {});
      if (name === "compose" || name === "sigil") return startVig(name);
      return 0;
    },
    get doing() { return vig ? vig.name : hob.ghost ? "ghost" : ""; },
    // what she did lately on the face screen, named the way the stick figure's pastimes are (for Asisel's diary)
    lately: () => vLast.filter(n => nowMs() - (vSince[n] || 0) < 86400000).map(n => AZACT[n] ? "azazel_" + (n === "cards" ? "reading" : n) : n),
    setLabel(text) { st.label = text || ""; },
    poke() { lastActivity = performance.now(); },
    moods: Object.keys(MOODS)
  };
  resize();
  requestAnimationFrame(frame);
})();
