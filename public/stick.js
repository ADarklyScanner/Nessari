/* Light mode: Nessari as a stick figure.
   A white stick figure on a black screen, with a tiny face. It shows the same things her full face does
   (mood, talking, listening, thinking, gestures) with a couple of dozen lines instead of a whole rendered face,
   and it only redraws when something is moving: about twelve frames a second while she talks or gestures,
   and one frame every couple of seconds while she is just standing there. The full face is paused meanwhile.

   Nothing else in her code changes: this listens in on what the face and hands are told to do
   (Face.setMood, setTalking, kick, setState, gesture, lookAt; Hands.gesture, count) and acts it out.

   She has hands and feet, fidgets when she's been standing a while (stretches, sits down, paces, does a
   cartwheel), and feels which way is down: tilt the phone and she leans to stay upright, turn it onto its side
   and she falls to that edge, which becomes her floor. That needs no screen rotation; it reads the phone's tilt.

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
  // squat: 0 standing .. 1 sitting on the floor; dx: steps to the side; lfl/rfl: a foot lifted; spin: a turn on the
  // spot; roll: head over heels; mouth: held open (a yawn)
  const REST = { la: 20, lf: 4, ra: 20, rf: 4, ll: 9, rl: 9, head: 0, lean: 0, hop: 0, bob: 0, squat: 0, dx: 0, lfl: 0, rfl: 0, spin: 0, roll: 0, mouth: 0 };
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
    count: [[0.3, { ra: 150, rf: 15 }], [1.8, { ra: 150, rf: 15 }]],
    // landing after the floor moved: knees, arms out, up again
    land: [[0.12, { squat: 0.45, la: 70, ra: 70, head: 8 }], [0.25, { squat: 0.15, la: 40, ra: 40 }], [0.2, {}]]
  };
  // ---------- what she does when she's been standing around ----------
  const rep = (n, ...fr) => { const f = []; for (let i = 0; i < n; i++) f.push(...fr); return f; };
  const walk = (from, to, base = {}) => { const f = [], n = Math.max(1, Math.round(Math.abs(to - from) / 0.7)); for (let i = 1; i <= n; i++) f.push([0.26, { ...base, dx: from + (to - from) * i / n, headX: Math.sign(to - from), [i % 2 ? "lfl" : "rfl"]: 0.45, la: i % 2 ? 28 : 2, ra: i % 2 ? 2 : 28 }]); return f; };
  const crossed = { la: 50, lf: -100, ra: 50, rf: -100 }, sat = { squat: 1, ll: 40, rl: 40 }, out = { la: 150, ra: 150, ll: 26, rl: 26 };
  const IDLE = {
    stretch: [[0.5, { la: 165, ra: 165, lf: 10, rf: 10, hop: 0.25, lean: -3, head: -8 }], [1.2, { la: 172, ra: 172, hop: 0.3, head: -10 }], [0.5, { la: 120, ra: 120, lean: 6 }], [0.5, { la: 120, ra: 120, lean: -6 }], [0.4, {}]],
    yawn: [[0.4, { ra: 35, rf: 150, head: -10, mouth: 1 }], [1.4, { ra: 35, rf: 150, head: -12, mouth: 1 }], [0.3, {}]],
    look_around: [[0.3, { headX: -1 }], [0.9, { headX: -1, head: 5 }], [0.3, { headX: 1 }], [0.9, { headX: 1, head: -5 }], [0.3, {}]],
    tap_foot: [[0.3, crossed], ...rep(7, [0.17, { ...crossed, rfl: 0.28 }], [0.17, crossed]), [0.3, { ...crossed, head: 8 }]],
    sit: [[0.5, { ...sat, la: 25, ra: 25 }], [4, { ...sat, la: 30, lf: 20, ra: 30, rf: 20, head: 6 }], [1.2, { ...sat, la: 30, lf: 20, ra: 30, rf: 20, headX: -1 }], [3, { ...sat, la: 30, lf: 20, ra: 35, rf: 140, head: 10 }], [0.4, { squat: 0.35, la: 40, ra: 40 }], [0.3, {}]],
    pace: [...walk(0, -2.4), [0.7, { dx: -2.4, headX: -1, ra: 30, rf: 150 }], ...walk(-2.4, 2.4), [0.7, { dx: 2.4, headX: 1, head: 8 }], ...walk(2.4, 0), [0.3, {}]],
    jacks: [...rep(4, [0.22, { ...out, hop: 0.5 }], [0.22, { la: 8, ra: 8, ll: 3, rl: 3 }]), [0.3, {}]],
    twirl: [[0.22, { la: 80, ra: 80, spin: 90, hop: 0.15 }], [0.22, { la: 85, ra: 85, spin: 180, hop: 0.15 }], [0.22, { la: 85, ra: 85, spin: 270, hop: 0.15 }], [0.22, { la: 80, ra: 80, spin: 360 }], [0.5, { spin: 360, la: 60, ra: 20, head: 8 }]],
    cartwheel: [[0.3, out], [0.26, { ...out, roll: 120, dx: 0.8 }], [0.26, { ...out, roll: 240, dx: 1.6 }], [0.26, { ...out, roll: 360, dx: 2.4 }], [0.5, { roll: 360, dx: 2.4, la: 150, ra: 150, hop: 0.2 }],
      [0.26, { ...out, roll: 240, dx: 1.6 }], [0.26, { ...out, roll: 120, dx: 0.8 }], [0.26, { ...out, roll: 0, dx: 0 }], [0.4, { la: 40, ra: 40 }]],
    watch: [[0.3, { la: 55, lf: -110, head: 14, headX: -0.5 }], [1.5, { la: 55, lf: -110, head: 14, headX: -0.5 }], [0.3, {}]],
    flamingo: [[0.4, { lfl: 1.7, la: 85, ra: 85 }], ...rep(2, [0.5, { lfl: 1.7, la: 98, ra: 72, lean: 4 }], [0.5, { lfl: 1.7, la: 72, ra: 98, lean: -4 }]), [0.3, { hop: 0.2 }], [0.3, {}]],
    scuff: [...rep(2, [0.25, { rfl: 0.25, rl: -8, head: 10 }], [0.2, { rfl: 0.4, rl: 34, head: 10 }], [0.25, { head: 10 }]), [0.3, {}]],
    sway: [...rep(3, [0.5, { lean: 5, la: 20, ra: 6, head: 4 }], [0.5, { lean: -5, la: 6, ra: 20, head: -4 }]), [0.3, {}]],
    dance: GEST.dance
  };
  Object.assign(GEST, Object.fromEntries(Object.entries(IDLE).filter(([k]) => !GEST[k])));
  S.idles = Object.keys(IDLE);
  // her face and hand moves, by name, to the nearest thing a stick figure can do
  const AS = [[/wave|hello|bye|high_five|jazz/, "wave"], [/nod|yes/, "nod"], [/shake_head|^no$/, "shake"], [/shrug/, "shrug"], [/chin|think/, "think"],
    [/point_left/, "point_left"], [/point_up/, "point_up"], [/point|finger_gun|call_me/, "point"], [/thumbs_up|^ok$|peace|rock_on/, "thumbs_up"], [/thumbs_down/, "thumbs_down"],
    [/fist_pump|cheer|celebrat/, "cheer"], [/clap|drum/, "clap"], [/facepalm/, "facepalm"], [/cover|peekaboo/, "cover"], [/stop|fist_shake/, "stop"], [/salute/, "salute"],
    [/dance/, "dance"], [/startle|reboot|wide/, "startle"], [/please|blow_kiss/, "bow"], [/look_left|side_eye_left/, "look_left"], [/look_right|side_eye_right/, "look_right"], [/scan_room/, "shake"]];
  const cur = { ...REST, headX: 0, tilt: 0, eyeX: 0, eyeY: 0 }, goal = { ...REST, headX: 0, tilt: 0, eyeX: 0, eyeY: 0 };
  let lookGoal = 0, lookAt = 0; const eyeGoal = { x: 0, y: 0 };
  let gest = null, shown = 0;                              // the gesture playing: { frames, i, until }, and fingers held up

  function target() {
    const m = MOOD_POSE[st.mood] || {};
    Object.assign(goal, REST, { headX: 0 }, m);
    if (st.thinking && !gest) Object.assign(goal, { ra: 30, rf: 150, head: 9 });
    if (st.listening && !st.talking && !gest) Object.assign(goal, { head: (goal.head || 0) - 7, lean: (goal.lean || 0) - 2 });
    if (gest) Object.assign(goal, gest.frames[gest.i][1]);
    // Her gaze drifts all the time. The figure follows it in half steps and at most once every four seconds,
    // so a wandering eye doesn't keep the whole figure redrawing.
    // Her eyes go where she's looking straight away (in quarter steps, so a jittering gaze doesn't keep her
    // redrawing); her head follows in half steps, a little over a second behind.
    const t = performance.now(), looking = t < st.lookUntil, lx = looking ? clamp(st.lookX, -1, 1) : 0, want = Math.round(lx * 2) / 2;
    if (want !== lookGoal && t - lookAt > 1200) { lookGoal = want; lookAt = t; }
    if (!gest) goal.headX = lookGoal;
    const ly = looking ? clamp(st.lookY || 0, -1, 1) : 0;
    if (Math.abs(lx - eyeGoal.x) > 0.2 || (!lx && eyeGoal.x)) eyeGoal.x = Math.round(lx * 4) / 4;      // (only when it has really moved on)
    if (Math.abs(ly - eyeGoal.y) > 0.2 || (!ly && eyeGoal.y)) eyeGoal.y = Math.round(ly * 4) / 4;
    goal.eyeX = eyeGoal.x; goal.eyeY = eyeGoal.y;
    goal.tilt = tiltNow;                                    // she leans against the tilt of the phone, to stay upright
  }
  const endGest = () => { gest = null; for (const k of ["spin", "roll"]) if (cur[k] > 180) cur[k] -= 360; };   // (a full turn ends where it began)
  S.gesture = name => {
    if (!S.on) return;
    const frames = GEST[name]; if (!frames) return;
    if (gest) endGest();
    gest = { frames, i: 0, until: performance.now() + frames[0][0] * 1000, name };
    wake(frames.reduce((a, f) => a + f[0], 0) * 1000 + 600);
  };

  // ---------- drawing ----------
  function size() {
    if (!cv) return;
    dpr = Math.min(3, window.devicePixelRatio || 1);       // hairlines want the screen's real pixels
    W = cv.clientWidth; H = cv.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  }
  const rad = d => d * Math.PI / 180;

  // ---------- which way is down ----------
  // Four floors: the bottom edge of the screen, the right edge, the top, the left. The page itself never turns
  // (screen rotation can stay off); only she does. "Down" comes from the phone's tilt sensor, which her page
  // already reads to know when she's been tipped over.
  const DOWN = [0, 90, 180, -90], ROT = [0, -90, 180, 90];   // where down points on screen (0 = bottom edge), and how far her drawing is turned for it
  const fl = { from: 0, to: 0, t0: 0, dur: 620 };
  let tiltNow = 0, cand = -1, candSince = 0;
  const frameOf = i => {
    const side = i % 2 === 1, LW = side ? H : W, LH = side ? W : H;
    return { rot: ROT[i], LW, LH, gf: i === 0 ? 0.64 : i === 2 ? 0.9 : 0.93,           // (on the bottom edge she stands clear of her captions and the chat box)
      u: side ? Math.min(LW * 0.85 / 10.5, LH * 0.068) : Math.min(LW * 0.85, LH * 0.48) / 10.5 };
  };
  const turnTo = (a, b, k) => a + ((((b - a) % 360) + 540) % 360 - 180) * k;
  function floorNow(t) {
    const b = frameOf(fl.to); if (fl.from === fl.to) return b;
    const e = clamp((t - fl.t0) / fl.dur, 0, 1), k = e * e, a = frameOf(fl.from);          // she falls: slow, then fast
    if (e >= 1) { fl.from = fl.to; S.gesture("land"); return b; }
    return { rot: turnTo(a.rot, b.rot, k), LW: lerp(a.LW, b.LW, k), LH: lerp(a.LH, b.LH, k), gf: lerp(a.gf, b.gf, k), u: lerp(a.u, b.u, k) };
  }
  S.floor = () => ["bottom", "right", "top", "left"][fl.to];
  S.pose = () => ({ ...cur });                             // (for checking her from outside)
  function sense(t) {
    const off = typeof settings !== "undefined" && settings.lightTurn === false;
    let g = null; try { g = typeof grav !== "undefined" ? grav : null; } catch {}
    if (S.gravity) g = S.gravity;                          // (for testing without a phone)
    let want = fl.to, tilt = tiltNow;
    if (off || !g || (screen.orientation?.angle || 0) !== 0) { want = 0; tilt = 0; }       // (if the phone turns the page itself, the bottom of the page is already down)
    else {
      const dx = -g.x, dy = g.y;                           // down, in screen directions: the sensor reports which way is up
      if (Math.hypot(dx, dy) <= 3.2) tilt = 0;
      else {                      // lying flat there is no down on the screen: she stays where she is
        const th = Math.atan2(dx, dy) * 180 / Math.PI, d = ((th - DOWN[fl.to]) % 360 + 540) % 360 - 180;
        if (Math.abs(d) > 52) want = ((Math.round(th / 90) % 4) + 4) % 4;                 // past halfway to another edge
        else tilt = Math.abs(d) < 4 ? 0 : Math.abs(d - tiltNow) > 2.5 ? Math.round(d) : tiltNow;   // (a stand that isn't quite level, and the sensor's jitter, don't move her)
      }
    }
    if (want !== fl.to) {
      if (cand !== want) { cand = want; candSince = t; }
      else if (t - candSince > 300 && fl.from === fl.to) {                                 // held, not a jolt
        fl.from = fl.to; fl.to = want; fl.t0 = t; cand = -1; tiltNow = 0;
        if (gest) endGest();
        gest = { frames: [[fl.dur / 1000, { la: 125, ra: 125, ll: 24, rl: 24, hop: 0.5, head: -8 }]], i: 0, until: t + fl.dur, name: "fall" };
        wake(fl.dur + 900);
        try { logEvent("auto", { detail: "stick figure: the " + S.floor() + " edge is her floor now" }); } catch {}
      }
    } else { cand = -1; if (tilt !== tiltNow) { tiltNow = tilt; wake(400); } }
  }

  function draw(t) {
    S.frames++; lastDraw = t;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
    const f = floorNow(t), LW = f.LW, LH = f.LH, u = f.u;  // everything below is drawn as if her floor were at the bottom
    ctx.translate(W / 2, H / 2); ctx.rotate(rad(f.rot)); ctx.translate(-LW / 2, -LH / 2);
    const bounce = cur.bob ? Math.abs(Math.sin(t / 260)) * cur.bob * u * 0.35 : 0;
    const breathe = Math.sin(t / 1700) * u * 0.05;
    const cx = LW / 2 + cur.dx * u, ground = LH * f.gf;
    const INK = ink(), THICK = Math.max(1, u * 0.04);      // hairlines
    ctx.strokeStyle = ctx.fillStyle = INK; ctx.lineWidth = THICK; ctx.lineCap = ctx.lineJoin = "round";
    const line = (...p) => { ctx.beginPath(); ctx.moveTo(p[0].x, p[0].y); for (let i = 1; i < p.length; i++) ctx.lineTo(p[i].x, p[i].y); ctx.stroke(); };
    // On a tilted floor she stands the way a person does: feet where they are, the rest of her straight up and down.
    if (Math.abs(cur.tilt) > 0.3) { ctx.translate(cx, ground); ctx.rotate(rad(-cur.tilt * 0.85)); ctx.translate(-cx, -ground); }
    // a turn on the spot (she gets narrower, then wider again) and head over heels (about her middle)
    ctx.save();
    if (Math.abs(cur.roll) > 0.5 || Math.abs(cur.spin) > 0.5) {
      const c = Math.cos(rad(cur.spin)), py = ground - u * 6;
      ctx.translate(cx, py); ctx.rotate(rad(cur.roll)); ctx.scale(Math.abs(c) < 0.08 ? 0.08 : c, 1); ctx.translate(-cx, -py);
    }
    // feet: where they are on the floor (or in the air), then hips as high as her legs allow
    const LEG = u * 1.84, lift = cur.hop * u * 1.2 + bounce;
    const feet = [-1, 1].map(side => ({ side, x: cx + side * u * (0.55 + 0.045 * (side < 0 ? cur.ll : cur.rl)), y: ground - lift - (side < 0 ? cur.lfl : cur.rfl) * u }));
    let hipY = ground - u * (4.4 - 3.1 * cur.squat) - lift;
    for (const ft of feet) { const dx = Math.abs(ft.x - (cx + ft.side * u * 0.55)), reach = Math.sqrt(Math.max(0, (LEG * 2 * 0.998) ** 2 - dx * dx)); hipY = Math.max(hipY, ft.y - reach - u * 0.75); }
    const hip = { x: cx, y: hipY };
    const lean = rad(cur.lean), up = { x: Math.sin(lean), y: -Math.cos(lean) };
    const neck = { x: hip.x + up.x * u * 4.2, y: hip.y + up.y * u * 4.2 + breathe };
    const hr = u * 1.55, head = { x: neck.x + up.x * hr + Math.sin(rad(cur.head)) * hr * 0.25 + cur.headX * u * 0.25, y: neck.y + up.y * hr };
    // an arm: from the shoulder, the upper arm at angle a (0 = hanging down her side, positive = out), then the forearm bent by b
    const arm = (from, side, a, b, len1, len2) => {
      const a1 = rad(a) * side - lean, j = { x: from.x + Math.sin(a1) * len1, y: from.y + Math.cos(a1) * len1 };
      const a2 = a1 + rad(b) * side, e = { x: j.x + Math.sin(a2) * len2, y: j.y + Math.cos(a2) * len2 };
      line(from, j, e); return e;
    };
    // She's a she: a dress from the waist to just past the hips, with her legs coming out of its hem.
    const across = { x: -up.y, y: up.x };                 // sideways, at right angles to her spine
    const at = (along, side) => ({ x: hip.x + up.x * along + across.x * side, y: hip.y + up.y * along + across.y * side });
    const waist = at(u * 2.3, 0), hemL = at(-u * 0.75, -u * 1.75), hemR = at(-u * 0.75, u * 1.75);
    // legs: hip to knee to ankle, the knee wherever it has to be for the foot to stay put; then the foot
    for (const ft of feet) {
      const h = { x: cx + ft.side * u * 0.55, y: hip.y + u * 0.75 }, vx = ft.x - h.x, vy = ft.y - h.y, n = Math.hypot(vx, vy) || 0.001, d = Math.min(n, LEG * 2 * 0.999);
      const ax = h.x + vx / n * d, ay = h.y + vy / n * d;  // (the ankle: short of the foot only if it's out of reach)
      const bend = Math.sqrt(Math.max(0, LEG * LEG - d * d / 4)), px = vy / n, py = -vx / n;
      const out = (px * ft.side - py * 0.3) >= (-px * ft.side + py * 0.3) ? 1 : -1;       // knees go outward (and up, when she sits)
      const knee = { x: (h.x + ax) / 2 + px * bend * out, y: (h.y + ay) / 2 + py * bend * out };
      const air = ground - ay > u * 0.12;                  // off the floor: toes hang
      line(h, knee, { x: ax, y: ay }, { x: ax + ft.side * u * (air ? 0.42 : 0.62), y: ay + (air ? u * 0.3 : 0) });
    }
    line(neck, waist);
    ctx.beginPath(); ctx.moveTo(waist.x, waist.y); ctx.lineTo(hemL.x, hemL.y); ctx.lineTo(hemR.x, hemR.y); ctx.closePath(); ctx.fillStyle = "#000"; ctx.fill(); ctx.stroke(); ctx.fillStyle = INK;
    const sh = { x: neck.x - up.x * u * 0.5, y: neck.y - up.y * u * 0.5 };
    const hand = p => { ctx.beginPath(); ctx.arc(p.x, p.y, u * 0.19, 0, TAU); ctx.fillStyle = "#000"; ctx.fill(); ctx.stroke(); ctx.fillStyle = INK; };
    const shL = { x: sh.x - across.x * u * 0.4, y: sh.y - across.y * u * 0.4 }, shR = { x: sh.x + across.x * u * 0.4, y: sh.y + across.y * u * 0.4 };
    line(shL, shR);
    const lh = arm(shL, -1, cur.la, cur.lf, u * 2.1, u * 1.85);
    const rh = arm(shR, 1, cur.ra, cur.rf, u * 2.1, u * 1.85);
    // fingers held up when she counts
    if (shown > 0 && gest && gest.frames === GEST.count) {
      ctx.lineWidth = Math.max(0.8, u * 0.03);
      for (let i = 0; i < shown; i++) { const a = -0.9 + (i + 0.5) * (1.8 / shown), ex = rh.x + Math.sin(a) * u * 0.9, ey = rh.y - Math.cos(a) * u * 0.9; line(rh, { x: ex, y: ey }); }
      ctx.lineWidth = THICK;
    }
    hand(lh); hand(rh);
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
    const gx = cur.headX * hr * 0.28, gy = cur.eyeY * hr * 0.12, ox = (cur.eyeX - cur.headX * 0.5) * hr * 0.13;   // ox: her eyes, on top of where her head is turned
    const blink = t - blinkAt < 130 || st.mood === "sleepy" || cur.mouth > 0.6;
    const ex = hr * 0.38, ey = -hr * 0.12 + gy, er = hr * 0.1;
    ctx.lineWidth = Math.max(0.9, u * 0.035);
    for (const s of [-1, 1]) {
      if (blink) { ctx.beginPath(); ctx.moveTo(gx + s * ex - er * 1.3, ey); ctx.lineTo(gx + s * ex + er * 1.3, ey); ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(gx + ox + s * ex, ey, st.mood === "excited" ? er * 1.35 : er, 0, TAU); ctx.fill(); }
      // brows carry most of the mood
      const b = { angry: 0.45, annoyed: 0.3, suspicious: 0.22, sad: -0.4, confused: s > 0 ? -0.35 : 0.2, smug: s > 0 ? -0.3 : 0, flirty: s > 0 ? -0.3 : 0 }[st.mood];
      if (b !== undefined) { const bx = gx + s * ex, by = ey - hr * 0.3; ctx.beginPath(); ctx.moveTo(bx - s * er * 1.7, by + b * hr * 0.2); ctx.lineTo(bx + s * er * 1.7, by - b * hr * 0.2); ctx.stroke(); }
    }
    // mouth: a curve for the mood, opening with each word while she talks (or wide, for a yawn)
    const open = Math.max(st.talking ? 0.25 + 0.75 * st.kick : 0, cur.mouth), mw = hr * 0.42, my = hr * 0.42;
    const curve = { happy: 0.5, excited: 0.7, smug: 0.3, flirty: 0.4, calm: 0.18, annoyed: -0.15, angry: -0.4, sad: -0.5, sleepy: 0, confused: -0.1, bored: -0.05, suspicious: -0.12 }[st.mood] ?? 0.15;
    ctx.beginPath();
    if (open > 0.05) { ctx.ellipse(gx, my, mw * (0.55 + 0.2 * open), hr * 0.3 * open, 0, 0, TAU); ctx.fill(); }
    else { ctx.moveTo(gx - mw, my - curve * hr * 0.12); ctx.quadraticCurveTo(gx + (st.mood === "smug" || st.mood === "flirty" ? mw * 0.4 : 0), my + curve * hr * 0.42, gx + mw, my - curve * hr * 0.12 * (st.mood === "smug" ? 2.2 : 1)); ctx.stroke(); }
    ctx.restore();
    ctx.restore();                                         // (out of the turn and the roll: the signs below stay the right way up)
    // small signs: listening, thinking, sleeping, no brain
    ctx.lineWidth = Math.max(0.9, u * 0.035); ctx.font = `${Math.round(u * 0.95)}px system-ui, sans-serif`; ctx.textAlign = "center";
    if (st.listening && !st.talking) for (const k of [1, 2]) { ctx.globalAlpha = 0.25 + 0.3 * (1 + Math.sin(t / 300 - k)) / 2; ctx.beginPath(); ctx.arc(head.x + hr * 0.9, head.y, hr * (0.45 + 0.32 * k), -0.6, 0.6); ctx.stroke(); }
    ctx.globalAlpha = 1;
    if (st.thinking) for (let i = 0; i < 3; i++) { ctx.globalAlpha = (Math.floor(t / 350) % 3) >= i ? 1 : 0.2; ctx.beginPath(); ctx.arc(head.x + hr * (1.2 + i * 0.5), head.y - hr * (1.1 + i * 0.35), u * (0.1 + i * 0.05), 0, TAU); ctx.fill(); }
    ctx.globalAlpha = 1;
    if (st.mood === "sleepy" && !st.talking) ctx.fillText("z", head.x + hr * 1.3, head.y - hr * (1.0 + 0.3 * Math.sin(t / 900)));
    if (st.mood === "confused") ctx.fillText("?", head.x + hr * 1.35, head.y - hr * 1.0);
    // "no brain" only when there truly is none to answer with (her server has stopped, or there's neither an offline
    // brain nor a reachable online one). It used to show whenever her last line came from the offline brain, which,
    // since her own remarks come from it, was nearly always.
    let none = false; try { none = typeof status !== "undefined" && !status.local && !(status.online && (status.hasKey || status.geminiKeyCount > 0)); } catch {}
    if (none) { ctx.globalAlpha = 0.6; ctx.fillText("no brain", LW / 2, Math.min(LH - u * 0.4, ground + u * 1.3)); ctx.globalAlpha = 1; }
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
  let lastBusy = performance.now(), idleGap = 26000, lastIdle = "";
  // one of her fidgets (a named one, or whichever she feels like that she didn't just do)
  S.idle = name => {
    if (!S.on) return "";
    const pool = S.idles.filter(n => n !== lastIdle && !(st.mood === "sad" && /jacks|cartwheel|twirl|dance/.test(n)) && !(fl.to !== 0 && /pace|cartwheel/.test(n) && Math.min(W, H) < 300));
    const pick = IDLE[name] ? name : pool[Math.floor(Math.random() * pool.length)];
    lastIdle = pick; S.gesture(pick); if (gest) gest.idle = true;
    return pick;
  };
  function frame() {
    const t = performance.now();
    if (document.hidden || window.Dark?.on) return next(1500);   // nobody can see her: draw nothing
    sense(t);
    const falling = fl.from !== fl.to;
    if (gest && gest.idle && (st.talking || st.thinking)) endGest();      // she drops what she was doing when there's something to say
    if (gest && t >= gest.until) { if (++gest.i >= gest.frames.length) endGest(); else gest.until = t + gest.frames[gest.i][0] * 1000; }
    // Left standing for a while, she finds something to do. Rarely when the phone is hot.
    if (gest || st.talking || st.thinking || falling) lastBusy = t;
    else if (t - lastBusy > idleGap && !st.listening && !(typeof settings !== "undefined" && settings.lightIdle === false)) {
      lastBusy = t; idleGap = 18000 + Math.random() * 34000;
      if (!(window.Power && Power.base >= 4 && Math.random() < 0.7)) S.idle();
    }
    if (t >= blinkNext) { blinkAt = t; blinkNext = t + 2200 + Math.random() * 3800; wake(260); }
    target();
    let moving = false;
    let body = false;                                      // (her eyes and head turning alone don't need twelve frames a second)
    for (const k in goal) { const d = goal[k] - cur[k]; if (Math.abs(d) > 0.02) { cur[k] += d * (k === "eyeX" || k === "eyeY" ? 0.6 : 0.38); moving = true; if (k !== "eyeX" && k !== "eyeY" && k !== "headX") body = true; } else cur[k] = goal[k]; }
    st.kick *= 0.62;
    const lively = moving || gest || falling || st.talking || st.thinking || cur.bob > 0.01 || t < activeUntil;
    S.busy = moving ? "moving" : gest ? "gesture" : st.talking ? "talking" : st.thinking ? "thinking" : cur.bob > 0.01 ? "bouncing" : t < activeUntil ? "woken" : "";
    const due = lively || st.listening ? true : t - lastDraw > 1800;
    if (due) draw(t);
    const eyesOnly = moving && !body && !gest && !falling && !st.talking && !st.thinking && cur.bob <= 0.01 && t >= activeUntil;
    next(eyesOnly ? 180 : lively ? 80 : st.listening ? 220 : 320);          // 12 a second in motion, otherwise a slow heartbeat (which also notices the phone being turned)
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
      Object.assign(cur, REST, { headX: 0, tilt: 0 }); lastBusy = performance.now(); wake(600);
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
  // "do a cartwheel", "sit down", "stretch": done on the spot while she's the stick figure
  const ASKED = [[/cartwheel/, "cartwheel"], [/twirl|spin/, "twirl"], [/stretch/, "stretch"], [/sit( down)?|take a seat/, "sit"], [/jumping jacks?/, "jacks"], [/pace|walk around|go for a walk/, "pace"], [/yawn/, "yawn"], [/dance/, "dance"], [/stand on one (leg|foot)|flamingo/, "flamingo"]];
  const quick = () => { if (!window.Quick) return; Quick.after.push(async (text, low) => {
    if (!S.on) return null;
    const m = low.match(/^(?:do (?:a |an |some |the )?|go |have a |give me a |show me a )?(cartwheel|twirl|spin|stretch|sit down|sit|take a seat|jumping jacks?|pace|walk around|go for a walk|yawn|dance|little dance|stand on one (?:leg|foot)|flamingo)(?: for me| around)?$/);
    if (!m) return null;
    S.idle(ASKED.find(([re]) => re.test(m[1]))[1]); return ["Watch.", "Fine.", "Here goes.", "Like this?"][Math.floor(Math.random() * 4)];
  }); };
  const start = () => {
    if (!hook()) return setTimeout(start, 200);
    quick();
    if (typeof settings !== "undefined" && settings.light) S.set(true, "set in Settings");
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", () => setTimeout(start, 0)); else setTimeout(start, 0);
})();
