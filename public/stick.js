/* Light mode: Nessari as a stick figure.
   A white stick figure on a black screen, with a tiny face. It shows the same things her full face does
   (mood, talking, listening, thinking, gestures) with a couple of dozen lines instead of a whole rendered face,
   and it only redraws when something is moving: about twelve frames a second while she talks or gestures,
   and one frame every couple of seconds while she is just standing there. The full face is paused meanwhile.

   Nothing else in her code changes: this listens in on what the face and hands are told to do
   (Face.setMood, setTalking, kick, setState, gesture, lookAt; Hands.gesture, count) and acts it out.

   Stick.set(true|false)   switch (also settings.light, Settings > Look and screen, or say "light mode" / "face mode")
   Stick.auto(hot)         called by her power care: stick figure while the phone is hot, face back when it's cool */
(() => {
  "use strict";
  const S = window.Stick = { on: false, forced: false, frames: 0 };
  // her colour (Settings, or "make the stick figure purple"). Dimmer colours light fewer of the screen's pixels as brightly.
  const COLORS = { white: "#ffffff", gray: "#8a8a8a", dim: "#4a4a4a", purple: "#b06cff", pink: "#ff6fb5", red: "#ff4d4d", orange: "#ff9a3c", yellow: "#ffe14d", green: "#4dff88", cyan: "#4de1ff", blue: "#5a8cff" };
  S.colors = Object.keys(COLORS);
  const ink = () => COLORS[(typeof settings !== "undefined" && settings.lightColor) || "white"] || COLORS.white;
  S.color = name => {
    name = String(name || "").toLowerCase().replace("grey", "gray");
    if (!COLORS[name]) return `FAILED: no colour called "${name}". Choices: ${S.colors.join(", ")}.`;
    settings.lightColor = name; saveSettings(); const sel = document.querySelector("#setLightColor"); if (sel) sel.value = name;
    wake(300); return `Your stick figure is ${name} now.`;
  };
  const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
  let cv = null, ctx = null, W = 0, H = 0, dpr = 1, timer = null;

  // ---------- what she is doing (fed by the hooks at the bottom) ----------
  const st = { mood: "calm", talking: false, listening: false, thinking: false, offline: false, kick: 0, lookX: 0, lookY: 0, lookUntil: 0 };
  let blinkAt = 0, blinkNext = performance.now() + 2500, lastDraw = 0, activeUntil = 0;

  // ---------- poses: angles in degrees, 0 = hanging straight down, positive = out to that side / forward ----------
  // la/ra: upper arm, lf/rf: forearm relative to the upper arm, ll/rl: legs, head: tilt, lean: body, hop: lift, bob: bounce
  const REST = { la: 12, lf: 8, ra: 12, rf: 8, ll: 9, rl: 9, head: 0, lean: 0, hop: 0, bob: 0 };
  const MOOD_POSE = {
    calm: {}, happy: { la: 22, ra: 22, bob: 0.25 }, excited: { la: 128, lf: 12, ra: 128, rf: 12, bob: 1 },
    smug: { la: 50, lf: -100, ra: 14, head: 7 }, annoyed: { la: 50, lf: -100, ra: 50, rf: -100, head: -5 },
    angry: { la: 52, lf: -105, ra: 52, rf: -105, lean: 4, head: 0 }, sad: { la: 5, lf: 2, ra: 5, rf: 2, head: 14, lean: 5 },
    sleepy: { la: 6, ra: 6, head: 18, lean: 3 }, confused: { la: 12, ra: 120, rf: 120, head: -12 },
    flirty: { la: 50, lf: -100, ra: 20, head: 9, lean: -3 }, bored: { la: 8, ra: 30, rf: 130, head: 10, lean: 4 },
    suspicious: { la: 25, lf: -120, ra: 25, rf: -120, head: -8, lean: -3 }
  };
  // gestures: frames of [seconds, pose changes]; the figure eases from one to the next, then back to her mood's pose
  const wag = (base, n, swing) => { const f = []; for (let i = 0; i < n; i++) f.push([0.22, { ...base, rf: base.rf + (i % 2 ? swing : -swing) }]); return f; };
  const GEST = {
    wave: [[0.3, { ra: 132, rf: 25 }], ...wag({ ra: 132, rf: 25 }, 6, 28)],
    nod: [[0.16, { head: 16 }], [0.16, { head: -4 }], [0.16, { head: 16 }], [0.16, { head: 0 }]],
    shake: [[0.14, { lean: 0, headX: -1 }], [0.14, { headX: 1 }], [0.14, { headX: -1 }], [0.14, { headX: 1 }], [0.14, { headX: 0 }]],
    shrug: [[0.3, { la: 55, lf: 70, ra: 55, rf: 70, hop: 0.25, head: 8 }], [0.9, { la: 55, lf: 70, ra: 55, rf: 70, hop: 0.25, head: 8 }]],
    think: [[0.35, { ra: 30, rf: 150, head: 9 }], [1.6, { ra: 30, rf: 150, head: 9 }]],
    point: [[0.3, { ra: 95, rf: 0 }], [1.0, { ra: 95, rf: 0 }]],
    point_left: [[0.3, { la: 95, lf: 0 }], [1.0, { la: 95, lf: 0 }]],
    point_up: [[0.3, { ra: 172, rf: 0 }], [1.0, { ra: 172, rf: 0 }]],
    thumbs_up: [[0.3, { ra: 80, rf: 95, hop: 0.2 }], [1.1, { ra: 80, rf: 95 }]],
    thumbs_down: [[0.3, { ra: 40, rf: -20, head: 8 }], [1.0, { ra: 40, rf: -20, head: 8 }]],
    cheer: [[0.25, { la: 160, ra: 160, hop: 1 }], [0.25, { la: 150, ra: 150, hop: 0 }], [0.25, { la: 160, ra: 160, hop: 1 }], [0.25, { la: 150, ra: 150, hop: 0 }]],
    clap: (() => { const a = { la: 40, lf: 150, ra: 40, rf: 150 }, b = { la: 40, lf: 175, ra: 40, rf: 175 }; return [[0.2, a], [0.12, b], [0.12, a], [0.12, b], [0.12, a], [0.12, b], [0.12, a], [0.12, b]]; })(),
    facepalm: [[0.3, { ra: 45, rf: 165, head: 16 }], [1.3, { ra: 45, rf: 165, head: 16 }]],
    cover: [[0.3, { la: 50, lf: 160, ra: 50, rf: 160 }], [1.2, { la: 50, lf: 160, ra: 50, rf: 160 }]],
    stop: [[0.25, { ra: 100, rf: 70 }], [1.0, { ra: 100, rf: 70 }]],
    salute: [[0.25, { ra: 70, rf: 150 }], [0.9, { ra: 70, rf: 150 }]],
    dance: [[0.25, { la: 120, ra: 40, lean: 8, ll: 20, hop: 0.5 }], [0.25, { la: 40, ra: 120, lean: -8, rl: 20, hop: 0 }], [0.25, { la: 120, ra: 40, lean: 8, ll: 20, hop: 0.5 }], [0.25, { la: 40, ra: 120, lean: -8, rl: 20, hop: 0 }], [0.25, { la: 150, ra: 150, hop: 1 }], [0.25, { hop: 0 }]],
    startle: [[0.1, { la: 100, ra: 100, hop: 0.8, lean: -6 }], [0.5, { la: 60, ra: 60 }]],
    bow: [[0.4, { lean: 38, head: 20 }], [0.6, { lean: 38, head: 20 }]],
    look_left: [[0.2, { headX: -1 }], [0.7, { headX: -1 }]], look_right: [[0.2, { headX: 1 }], [0.7, { headX: 1 }]],
    count: [[0.3, { ra: 150, rf: 15 }], [1.8, { ra: 150, rf: 15 }]]
  };
  // her face and hand moves, by name, to the nearest thing a stick figure can do
  const AS = [[/wave|hello|bye|high_five|jazz/, "wave"], [/nod|yes/, "nod"], [/shake_head|^no$/, "shake"], [/shrug/, "shrug"], [/chin|think/, "think"],
    [/point_left/, "point_left"], [/point_up/, "point_up"], [/point|finger_gun|call_me/, "point"], [/thumbs_up|^ok$|peace|rock_on/, "thumbs_up"], [/thumbs_down/, "thumbs_down"],
    [/fist_pump|cheer|celebrat/, "cheer"], [/clap|drum/, "clap"], [/facepalm/, "facepalm"], [/cover|peekaboo/, "cover"], [/stop|fist_shake/, "stop"], [/salute/, "salute"],
    [/dance/, "dance"], [/startle|reboot|wide/, "startle"], [/please|blow_kiss/, "bow"], [/look_left|side_eye_left/, "look_left"], [/look_right|side_eye_right/, "look_right"], [/scan_room/, "shake"]];
  const cur = { ...REST, headX: 0 }, goal = { ...REST, headX: 0 };
  let lookGoal = 0, lookAt = 0;
  let gest = null, shown = 0;                              // the gesture playing: { frames, i, until }, and fingers held up

  function target() {
    const m = MOOD_POSE[st.mood] || {};
    Object.assign(goal, REST, { headX: 0 }, m);
    if (st.thinking && !gest) Object.assign(goal, { ra: 30, rf: 150, head: 9 });
    if (st.listening && !st.talking && !gest) Object.assign(goal, { head: (goal.head || 0) - 7, lean: (goal.lean || 0) - 2 });
    if (gest) Object.assign(goal, gest.frames[gest.i][1]);
    // Her gaze drifts all the time. The figure follows it in half steps and at most once every four seconds,
    // so a wandering eye doesn't keep the whole figure redrawing.
    const t = performance.now(), want = t < st.lookUntil ? Math.round(clamp(st.lookX, -1, 1) * 2) / 2 : 0;
    if (want !== lookGoal && t - lookAt > 4000) { lookGoal = want; lookAt = t; }
    if (!gest) goal.headX = lookGoal;
  }
  S.gesture = name => {
    if (!S.on) return;
    const frames = GEST[name]; if (!frames) return;
    gest = { frames, i: 0, until: performance.now() + frames[0][0] * 1000 };
    wake(frames.reduce((a, f) => a + f[0], 0) * 1000 + 600);
  };

  // ---------- drawing ----------
  function size() {
    if (!cv) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);       // a stick figure doesn't need more
    W = cv.clientWidth; H = cv.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  }
  const rad = d => d * Math.PI / 180;
  function draw(t) {
    S.frames++; lastDraw = t;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
    const u = Math.min(W * 0.85, H * 0.48) / 10.5;         // one unit: the figure is about 7 wide and 12 tall, kept clear of her captions
    const bounce = cur.bob ? Math.abs(Math.sin(t / 260)) * cur.bob * u * 0.35 : 0;
    const breathe = Math.sin(t / 1700) * u * 0.05;
    const cx = W / 2, ground = H * 0.64, hip = { x: cx, y: ground - u * 4.4 - cur.hop * u * 1.2 - bounce };
    const lean = rad(cur.lean), up = { x: Math.sin(lean), y: -Math.cos(lean) };
    const neck = { x: hip.x + up.x * u * 4.2, y: hip.y + up.y * u * 4.2 + breathe };
    const hr = u * 1.55, head = { x: neck.x + up.x * hr + Math.sin(rad(cur.head)) * hr * 0.25 + cur.headX * u * 0.25, y: neck.y + up.y * hr };
    const INK = ink(), THICK = Math.max(1.5, u * 0.075);   // thin lines: a drawing, not a road sign
    ctx.strokeStyle = ctx.fillStyle = INK; ctx.lineWidth = THICK; ctx.lineCap = ctx.lineJoin = "round";
    const line = (...p) => { ctx.beginPath(); ctx.moveTo(p[0].x, p[0].y); for (let i = 1; i < p.length; i++) ctx.lineTo(p[i].x, p[i].y); ctx.stroke(); };
    // a limb: from a joint, a first part at angle a (0 = straight down, positive = outward on that side), then a second bent by b
    const limb = (from, side, a, b, len1, len2) => {
      const a1 = rad(a) * side + lean, j = { x: from.x + Math.sin(a1) * len1, y: from.y + Math.cos(a1) * len1 };
      const a2 = a1 + rad(b) * side, e = { x: j.x + Math.sin(a2) * len2, y: j.y + Math.cos(a2) * len2 };
      line(from, j, e); return e;
    };
    // She's a she: a dress from the waist to just past the hips, with her legs coming out of its hem.
    const across = { x: -up.y, y: up.x };                 // sideways, at right angles to her spine
    const at = (along, side) => ({ x: hip.x + up.x * along + across.x * side, y: hip.y + up.y * along + across.y * side });
    const waist = at(u * 2.3, 0), hemL = at(-u * 0.75, -u * 1.75), hemR = at(-u * 0.75, u * 1.75);
    line(neck, waist);
    ctx.beginPath(); ctx.moveTo(waist.x, waist.y); ctx.lineTo(hemL.x, hemL.y); ctx.lineTo(hemR.x, hemR.y); ctx.closePath(); ctx.stroke();
    const sh = { x: neck.x - up.x * u * 0.5, y: neck.y - up.y * u * 0.5 };
    limb(sh, -1, cur.la, cur.lf, u * 2.1, u * 2.0);
    const rh = limb(sh, 1, cur.ra, cur.rf, u * 2.1, u * 2.0);
    // legs end on the ground unless she's hopping
    const foot = (side, a) => limb(at(-u * 0.75, side * u * 0.55), side, a, -a * 0.5, u * 1.9, u * 1.9);
    foot(-1, cur.ll * 0.6); foot(1, cur.rl * 0.6);
    // fingers held up when she counts
    if (shown > 0 && gest && gest.frames === GEST.count) {
      ctx.lineWidth = Math.max(1.2, u * 0.055);
      for (let i = 0; i < shown; i++) { const a = -0.9 + (i + 0.5) * (1.8 / shown), ex = rh.x + Math.sin(a) * u * 0.9, ey = rh.y - Math.cos(a) * u * 0.9; line(rh, { x: ex, y: ey }); }
      ctx.lineWidth = THICK;
    }
    // long hair, drawn first so her head sits in front of it: over the top and down past her shoulders
    {
      const tl = rad(cur.head) * 0.6 + lean, hx = (a, r) => ({ x: head.x + Math.sin(a + tl) * r, y: head.y - Math.cos(a + tl) * r });
      ctx.beginPath();
      const s0 = hx(-2.45, hr * 2.05), s1 = hx(2.45, hr * 2.05);
      ctx.moveTo(s0.x, s0.y);
      const c0 = hx(-1.75, hr * 1.5); ctx.quadraticCurveTo(c0.x, c0.y, hx(-1.25, hr * 1.2).x, hx(-1.25, hr * 1.2).y);
      ctx.arc(head.x, head.y, hr * 1.2, -Math.PI / 2 - 1.25 + tl, -Math.PI / 2 + 1.25 + tl);
      const c1 = hx(1.75, hr * 1.5); ctx.quadraticCurveTo(c1.x, c1.y, s1.x, s1.y);
      ctx.stroke();
    }
    // head
    ctx.beginPath(); ctx.arc(head.x, head.y, hr, 0, TAU); ctx.fillStyle = "#000"; ctx.fill(); ctx.stroke(); ctx.fillStyle = INK;
    const tilt = rad(cur.head) * 0.6 + lean;
    ctx.save(); ctx.translate(head.x, head.y); ctx.rotate(tilt);
    const gx = cur.headX * hr * 0.28, gy = clamp(st.lookY, -1, 1) * hr * 0.12 * (t < st.lookUntil ? 1 : 0);
    const blink = t - blinkAt < 130 || st.mood === "sleepy";
    const ex = hr * 0.38, ey = -hr * 0.12 + gy, er = hr * 0.11;
    ctx.lineWidth = Math.max(1.3, u * 0.065);
    for (const s of [-1, 1]) {
      if (blink) { ctx.beginPath(); ctx.moveTo(gx + s * ex - er * 1.3, ey); ctx.lineTo(gx + s * ex + er * 1.3, ey); ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(gx + s * ex, ey, st.mood === "excited" ? er * 1.35 : er, 0, TAU); ctx.fill(); }
      // brows carry most of the mood
      const b = { angry: 0.45, annoyed: 0.3, suspicious: 0.22, sad: -0.4, confused: s > 0 ? -0.35 : 0.2, smug: s > 0 ? -0.3 : 0, flirty: s > 0 ? -0.3 : 0 }[st.mood];
      if (b !== undefined) { const bx = gx + s * ex, by = ey - hr * 0.3; ctx.beginPath(); ctx.moveTo(bx - s * er * 1.7, by + b * hr * 0.2); ctx.lineTo(bx + s * er * 1.7, by - b * hr * 0.2); ctx.stroke(); }
    }
    // mouth: a curve for the mood, opening with each word while she talks
    const open = st.talking ? 0.25 + 0.75 * st.kick : 0, mw = hr * 0.42, my = hr * 0.42;
    const curve = { happy: 0.5, excited: 0.7, smug: 0.3, flirty: 0.4, calm: 0.18, annoyed: -0.15, angry: -0.4, sad: -0.5, sleepy: 0, confused: -0.1, bored: -0.05, suspicious: -0.12 }[st.mood] ?? 0.15;
    ctx.beginPath();
    if (open > 0.05) { ctx.ellipse(gx, my, mw * (0.55 + 0.2 * open), hr * 0.3 * open, 0, 0, TAU); ctx.fill(); }
    else { ctx.moveTo(gx - mw, my - curve * hr * 0.12); ctx.quadraticCurveTo(gx + (st.mood === "smug" || st.mood === "flirty" ? mw * 0.4 : 0), my + curve * hr * 0.42, gx + mw, my - curve * hr * 0.12 * (st.mood === "smug" ? 2.2 : 1)); ctx.stroke(); }
    ctx.restore();
    // small signs: listening, thinking, sleeping, no brain
    ctx.lineWidth = Math.max(1.2, u * 0.055); ctx.font = `${Math.round(u * 0.95)}px system-ui, sans-serif`; ctx.textAlign = "center";
    if (st.listening && !st.talking) for (const k of [1, 2]) { ctx.globalAlpha = 0.25 + 0.3 * (1 + Math.sin(t / 300 - k)) / 2; ctx.beginPath(); ctx.arc(head.x + hr * 0.9, head.y, hr * (0.45 + 0.32 * k), -0.6, 0.6); ctx.stroke(); }
    ctx.globalAlpha = 1;
    if (st.thinking) for (let i = 0; i < 3; i++) { ctx.globalAlpha = (Math.floor(t / 350) % 3) >= i ? 1 : 0.2; ctx.beginPath(); ctx.arc(head.x + hr * (1.2 + i * 0.5), head.y - hr * (1.1 + i * 0.35), u * (0.1 + i * 0.05), 0, TAU); ctx.fill(); }
    ctx.globalAlpha = 1;
    if (st.mood === "sleepy" && !st.talking) ctx.fillText("z", head.x + hr * 1.3, head.y - hr * (1.0 + 0.3 * Math.sin(t / 900)));
    if (st.mood === "confused") ctx.fillText("?", head.x + hr * 1.35, head.y - hr * 1.0);
    if (st.offline) { ctx.globalAlpha = 0.6; ctx.fillText("no brain", cx, ground + u * 1.3); ctx.globalAlpha = 1; }
  }

  // ---------- the clock: fast only while something moves ----------
  // One timer, ever. Something happening while she's on her slow heartbeat brings the next frame forward.
  let inStep = false, slowWait = false;
  function wake(ms = 900) {
    activeUntil = Math.max(activeUntil, performance.now() + ms);
    if (!S.on || inStep) return;
    if (timer && !slowWait) return;
    clearTimeout(timer); timer = null; step();
  }
  const next = ms => { slowWait = ms > 100; timer = setTimeout(step, ms); };
  function step() {
    timer = null;
    if (!S.on) return;
    inStep = true; try { frame(); } finally { inStep = false; }
  }
  function frame() {
    const t = performance.now();
    if (document.hidden || window.Dark?.on) return next(1500);   // nobody can see her: draw nothing
    if (gest && t >= gest.until) { if (++gest.i >= gest.frames.length) gest = null; else gest.until = t + gest.frames[gest.i][0] * 1000; }
    if (t >= blinkNext) { blinkAt = t; blinkNext = t + 2200 + Math.random() * 3800; wake(260); }
    target();
    let moving = false;
    for (const k in goal) { const d = goal[k] - cur[k]; if (Math.abs(d) > 0.02) { cur[k] += d * 0.38; moving = true; } else cur[k] = goal[k]; }
    st.kick *= 0.62;
    const lively = moving || gest || st.talking || st.thinking || cur.bob > 0.01 || t < activeUntil;
    S.busy = moving ? "moving" : gest ? "gesture" : st.talking ? "talking" : st.thinking ? "thinking" : cur.bob > 0.01 ? "bouncing" : t < activeUntil ? "woken" : "";
    const due = lively || st.listening ? true : t - lastDraw > 1800;
    if (due) draw(t);
    next(lively ? 80 : st.listening ? 220 : 600);          // 12 a second in motion, otherwise a slow heartbeat
  }

  // ---------- on and off ----------
  function ensureCanvas() {
    if (cv) return;
    cv = document.createElement("canvas"); cv.id = "stick";
    // over the (paused) face, under her buttons and captions; touches fall through to the face, so petting still works
    cv.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:none;z-index:0;pointer-events:none;background:#000";
    const face = document.getElementById("face"); face.parentNode.insertBefore(cv, face.nextSibling);
    ctx = cv.getContext("2d", { alpha: false });
    // the one thing left on screen besides her and the chat box: a tiny grey dot that brings the rest back (and hides it again)
    const dot = document.createElement("button"); dot.id = "stickDot"; dot.setAttribute("aria-label", "Show or hide her buttons");
    dot.onclick = () => { const show = !document.body.classList.contains("stick-ui"); document.body.classList.toggle("stick-ui", show); settings.lightUi = show; saveSettings(); };
    face.parentNode.appendChild(dot);
    addEventListener("resize", () => { if (S.on) { size(); wake(200); } });
  }
  let realPause = null, wantPaused = false;
  S.set = (on, why = "") => {
    on = !!on;
    if (on === S.on) return on ? "You're already the stick figure." : "Your full face is already showing.";
    ensureCanvas(); S.on = on;
    document.body.classList.toggle("stick", on);
    document.body.classList.toggle("stick-ui", on && typeof settings !== "undefined" && !!settings.lightUi);
    cv.style.display = on ? "block" : "none";
    if (on) {
      size();
      try { st.mood = (typeof mood !== "undefined" && mood) || st.mood; st.talking = typeof talking !== "undefined" && talking; } catch {}
      realPause?.(true);                                    // the full face stops drawing altogether
      Object.assign(cur, REST, { headX: 0 }); wake(600);
    } else { clearTimeout(timer); timer = null; realPause?.(wantPaused); window.Face?.poke?.(); }
    try { logEvent("auto", { detail: (on ? "light mode: stick figure" : "full face back") + (why ? " (" + why + ")" : "") }); } catch {}
    return on ? "You're a stick figure now: a white figure on a black screen, much less work for the phone. Everything else about you is the same." : "Your full face is back.";
  };
  // her power care calls this: stick figure while the phone is hot, her face again once it has cooled
  let autoOn = false;
  S.auto = hot => {
    const allowed = typeof settings === "undefined" || settings.autoLight !== false;
    if (hot && allowed && !S.on) { autoOn = true; S.set(true, "the phone is hot"); }
    else if (!hot && autoOn) { autoOn = false; if (S.on && !(typeof settings !== "undefined" && settings.light)) S.set(false, "the phone has cooled"); }
  };

  // ---------- listening in on the face and the hands ----------
  function hook() {
    const F = window.Face; if (!F || F._stick) return !!F;
    F._stick = true;
    const wrap = (obj, name, fn) => { const orig = obj[name]; if (typeof orig !== "function") return; obj[name] = function (...a) { try { fn(...a); } catch (e) { console.error(e); } return orig.apply(this, a); }; };
    // (only a real change brings a frame forward: these are called over and over with the same value)
    wrap(F, "setMood", m => { if (MOOD_POSE[m] && m !== st.mood) { st.mood = m; wake(900); } });
    wrap(F, "setTalking", on => { if (!!on !== st.talking) { st.talking = !!on; wake(400); } });
    wrap(F, "kick", () => { st.kick = 1; });
    wrap(F, "setState", (name, on) => { if (!(name in st) || st[name] === !!on) return; st[name] = !!on; wake(500); });
    wrap(F, "lookAt", (x, y, ms = 700) => { st.lookX = x; st.lookY = y; st.lookUntil = performance.now() + ms; });   // (picked up on her next frame; never worth a frame of its own)
    wrap(F, "gesture", name => { const m = AS.find(([re]) => re.test(String(name))); if (m) S.gesture(m[1]); });   // (winks and eye rolls have no stick-figure version)
    // while the stick figure is up the full face stays paused, whoever asks (dark mode un-pauses it on waking)
    realPause = F.pause.bind(F);
    F.pause = on => { wantPaused = !!on; realPause(wantPaused || S.on); };
    const Hn = window.Hands;
    if (Hn) {
      wrap(Hn, "gesture", name => { const m = AS.find(([re]) => re.test(String(name))); S.gesture(m ? m[1] : "wave"); });
      wrap(Hn, "count", n => { shown = clamp(Math.round(+n) || 0, 0, 10); S.gesture("count"); });
    }
    return true;
  }
  const start = () => {
    if (!hook()) return setTimeout(start, 200);
    if (typeof settings !== "undefined" && settings.light) S.set(true, "set in Settings");
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", () => setTimeout(start, 0)); else setTimeout(start, 0);
})();
