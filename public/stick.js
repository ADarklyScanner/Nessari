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
  S.ink = c => { S.inkOver = c || null; wake(300); };         // a colour for a while, over the one he chose (dark.js: dark silver while she's dark)
  const ink = () => S.inkOver || COLORS[(typeof settings !== "undefined" && settings.lightColor) || "white"] || COLORS.white;
  S.color = name => {
    name = String(name || "").toLowerCase().replace("grey", "gray");
    if (!COLORS[name]) return `FAILED: no colour called "${name}". Choices: ${S.colors.join(", ")}.`;
    settings.lightColor = name; saveSettings(); const sel = document.querySelector("#setLightColor"); if (sel) sel.value = name;
    wake(300); return `Your stick figure is ${name} now.`;
  };
  // ---------- who it is: each personality has its own figure ----------
  // size: how big; head: how big the head is for the body; spine: how long the back is; ease: how quickly it moves
  // into a pose (the old man is slow, the robot snaps); slow: how long each move takes; rest: how it stands.
  const KINDS = {
    woman:  { size: 1,    head: 1,    spine: 4.2, ease: 0.38, slow: 1,    pace: 1,   rest: {} },
    oldman: { size: 0.97, head: 1,    spine: 3.8, ease: 0.26, slow: 1.3,  pace: 1.5, rest: { la: 16, ra: 30, rf: 6, squat: 0.04, lean: 3, head: 5 } },
    puppy:  { size: 0.8,  head: 1.2,  spine: 3.5, ease: 0.5,  slow: 0.85, pace: 0.8, rest: { la: 32, ra: 32, ll: 12, rl: 12 } },
    robot:  { size: 1,    head: 1,    spine: 4.2, ease: 0.6,  slow: 1,    pace: 1,   rest: { la: 12, lf: 0, ra: 12, rf: 0, ll: 6, rl: 6 } }
  };
  S.kinds = Object.keys(KINDS);
  // (S.kind, when set, wins: for trying one out. Otherwise it's whoever the personality says.)
  const kindName = () => { let k = S.kind; if (!k) { try { k = typeof figureOf === "function" ? figureOf() : ""; } catch { k = ""; } } return KINDS[k] ? k : "woman"; };
  S.who = kindName;
  // ---------- two ways of drawing it ----------
  // "stick": hairlines on black (light mode). "avatar": her robot body in colour, drawn to the proportions of the 3D
  // model he made of her: steel body, dark face screen, glowing eyes, chest bars and aerial. Same skeleton and the
  // same moves; only the drawing differs. Each personality has its own colour body (below) and moves it its own way.
  S.skin = "stick";
  // Each personality has its own avatar, the look it has outside light mode:
  //   Nessari  her full face (face.js). It isn't drawn here: for her this figure steps aside.
  //   Robot    the robot from the 3D model: gunmetal, blue lights, its face on its screen
  //   Sparky   a robot dog, from the sheet drawn of his dog: brown plated coat, dark floppy ears, amber eyes,
  //            a black collar with a paw tag, a cream chest plate, blue rings at the joints. It stands up on its
  //            hind legs, because every figure here shares one two-legged skeleton.
  //   Gus      an old brass robot: bent aerial, glasses, a moustache, rivets, his cane
  // (Nessari has no colour body here: her avatar is her face. Should one ever be drawn for her anyway, say for the
  // moment between a personality change and the switch to her face, it borrows the robot's.)
  const GLOW = { oldman: [255, 176, 64], puppy: [64, 160, 255], robot: [79, 180, 255] };
  const AVK = {}; for (const k in KINDS) if (k !== "woman") AVK[k] = { ...KINDS[k], head: k === "puppy" ? 1.08 : 1, spine: k === "puppy" ? 3.7 : 4.0, size: k === "puppy" ? 0.9 : Math.max(0.9, KINDS[k].size) };
  const PAL = {
    robot:  { edge: "#0d0f13", dark: "#2a2f37", mid: "#434a55", lite: "#77808c", shine: "#b4bcc8", screen: "#05070b" },
    oldman: { edge: "#120d07", dark: "#3a2d1c", mid: "#63502f", lite: "#9a7f4d", shine: "#d4b87c", screen: "#0a0805" },
    puppy:  { edge: "#140b05", dark: "#5c3519", mid: "#9a5c2d", lite: "#bd7a40", shine: "#e2a567", screen: "#0a0806" }
  };
  const INKY = "#15161a", CREAM = "#d9d3c5", AMBER = "#ffb23a";
  const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
  let cv = null, ctx = null, W = 0, H = 0, dpr = 1, timer = null, offX = 0, offY = 0;

  // ---------- what she is doing (fed by the hooks at the bottom) ----------
  const st = { mood: "calm", talking: false, listening: false, thinking: false, offline: false, kick: 0, lookX: 0, lookY: 0, lookUntil: 0 };
  let blinkAt = 0, blinkLen = 130, blinkNext = performance.now() + 2500, lastDraw = 0, activeUntil = 0;
  // What the face is showing that the figure shows too (fed by the hooks at the bottom, and by her mind): a show
  // effect and when it ends, the flash (morse, the reaction game), a lit-up spot (Simon), a held expression, a wink,
  // a second blink to come; and her body's own state: charging (and how full), how hot, asleep (and when she was
  // last half woken), and the beat of the music she can hear.
  const fx = { effect: "", effectUntil: 0, effectT0: 0, flash: false, hl: null, lid: 0, lidUntil: 0, blushUntil: 0, wink: 0, winkUntil: 0, blink2: 0,
    charging: false, level: null, chargeAt: 0, heat: 0, heatAt: 0, asleep: false, wokeAt: -1e9, beat: null };
  // the puppy's ball (its own section, further down): where it is (x across, y up, z into the background), who has it
  // ("" | "finger" | "mouth" | "tug"), the game being played with it, and how far into the background he is himself
  const BR = 0.55, ball = { x: 3.1, y: BR, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, held: "", still: true, trail: [], fx: 0, fy: 0, freeAt: 0, grabAt: 0, nearAt: 0 };
  let play = null, bmap = null, lastPhys = 0, ballLive = false, ballJoltAt = 0, follow = 0, running = false, floorShow = 0, tug = null;
  // How far back from the glass the figure is standing (any of them: walked there by a controller, or the puppy
  // after his ball; a pastime's own steps back are the pose's dz, on top), and where that put it when last drawn.
  let depth = 0, parked = false, zDog = 0, floorAt = 0;
  // The floor goes back from the glass: things further away are drawn smaller and higher up, toward a horizon.
  const DEEP = 26, NEAR = 10, HORIZON = 6.2, scaleAt = z => 1 / (1 + Math.max(0, z) / NEAR);
  const hasBall = () => !!S.on && kindName() === "puppy";

  // ---------- poses: angles in degrees, 0 = hanging straight down, positive = out to that side / forward ----------
  // la/ra: upper arm, lf/rf: forearm relative to the upper arm, ll/rl: legs, head: tilt, lean: body, hop: lift, bob: bounce
  // squat: 0 standing .. 1 sitting on the floor; dx: steps to the side; lfl/rfl: a foot lifted; spin: a turn on the
  // spot; roll: head over heels; mouth: held open (a yawn)
  const REST = { la: 20, lf: 4, ra: 20, rf: 4, ll: 9, rl: 9, head: 0, lean: 0, hop: 0, bob: 0, squat: 0, dx: 0, dz: 0, low: 0, lfl: 0, rfl: 0, spin: 0, roll: 0, mouth: 0, eyes: 0, bl: 0, br: 0, bk: 0 };   // bl/br: each eyebrow up (or down), bk: knit together
  // where her eyebrows sit for each mood: [her left up, her right up, knit together]
  const MOOD_BROW = { calm: [0, 0, 0], happy: [0.25, 0.25, -0.1], excited: [0.6, 0.6, -0.2], smug: [-0.05, 0.45, 0.15], annoyed: [-0.15, -0.15, 0.7], angry: [-0.25, -0.25, 1.1],
    sad: [0.15, 0.15, -0.9], sleepy: [-0.3, -0.3, -0.2], confused: [0.55, -0.15, 0.1], flirty: [0.5, 0.1, -0.1], bored: [-0.2, -0.2, 0], suspicious: [-0.2, 0.4, 0.45],
    grumpy: [-0.3, -0.3, 0.85], amused: [0.05, 0.5, 0], relieved: [0.35, 0.35, -0.45] };
  // Brow moments: a short lift or frown laid over the mood, started by what's going on (talking, a surprise, a question,
  // her own thoughts) and, now and then, by nothing at all. browNow(t) is what they add right now.
  let browLive = { l: 0, r: 0, k: 0, from: 0, until: 0 }, browNext = performance.now() + 6000, wasTalking = false, wasListening = false;
  const browMoment = (l, r, k, ms) => { browLive = { l, r, k, from: performance.now(), until: performance.now() + ms }; };
  S.brow = browMoment;
  function browNow(t) {
    if (st.talking && !wasTalking && Math.random() < 0.55) browMoment(0.6, 0.6, 0, 600);        // a lift as she starts to say something
    if (st.listening && !wasListening) browMoment(0.4, 0.4, 0, 900);                             // and as she starts to listen
    wasTalking = st.talking; wasListening = st.listening;
    if (t > browNext && !gest && !st.talking) {                                                  // now and then, on her own
      browNext = t + 7000 + Math.random() * 14000; const r = Math.random(), side = Math.random() < 0.5;
      if (r < 0.45) browMoment(side ? 0.9 : -0.15, side ? -0.15 : 0.9, 0.1, 1300); else if (r < 0.75) browMoment(0.8, 0.8, 0, 420); else browMoment(-0.2, -0.2, 0.8, 1100);
    }
    if (t > browLive.until) return { l: 0, r: 0, k: 0 };
    const e = Math.min(1, (t - browLive.from) / 120, (browLive.until - t) / 200);              // in quickly, out a little slower
    return { l: browLive.l * e, r: browLive.r * e, k: browLive.k * e };
  }
  const MOOD_POSE = {
    calm: {}, happy: { la: 22, ra: 22, bob: 0.25 }, excited: { la: 128, lf: 12, ra: 128, rf: 12, bob: 1 },
    smug: { la: 50, lf: -100, ra: 14, head: 7 }, annoyed: { la: 50, lf: -100, ra: 50, rf: -100, head: -5 },
    angry: { la: 52, lf: -105, ra: 52, rf: -105, lean: 4, head: 0 }, sad: { la: 5, lf: 2, ra: 5, rf: 2, head: 14, lean: 5 },
    sleepy: { la: 6, ra: 6, head: 18, lean: 3 }, confused: { la: 12, ra: 120, rf: 120, head: -12 },
    flirty: { la: 50, lf: -100, ra: 20, head: 9, lean: -3 }, bored: { la: 8, ra: 30, rf: 130, head: 10, lean: 4 },
    suspicious: { la: 25, lf: -120, ra: 25, rf: -120, head: -8, lean: -3 },
    grumpy: { la: 48, lf: -102, ra: 48, rf: -102, head: 9, lean: 4 }, amused: { la: 48, lf: -100, ra: 24, head: -7, bob: 0.2 },
    relieved: { la: 8, lf: 2, ra: 8, rf: 2, head: 8, lean: -2 }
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
  // (dz: back from the glass, into the background; she's drawn smaller and higher up the further back she is)
  const walkz = (from, to, base = {}) => { const f = [], n = Math.max(1, Math.round(Math.abs(to - from) / 1.5)); for (let i = 1; i <= n; i++) f.push([0.26, { ...base, dz: from + (to - from) * i / n, [i % 2 ? "lfl" : "rfl"]: 0.45, la: i % 2 ? 28 : 2, ra: i % 2 ? 2 : 28 }]); return f; };
  const crossed = { la: 50, lf: -100, ra: 50, rf: -100 }, sat = { squat: 1, ll: 40, rl: 40 }, out = { la: 150, ra: 150, ll: 26, rl: 26 };
  const IDLE = {
    stretch: [[0.5, { la: 165, ra: 165, lf: 10, rf: 10, hop: 0.25, lean: -3, head: -8 }], [1.2, { la: 172, ra: 172, hop: 0.3, head: -10 }], [0.5, { la: 120, ra: 120, lean: 6 }], [0.5, { la: 120, ra: 120, lean: -6 }], [0.4, {}]],
    yawn: [[0.4, { ra: 35, rf: 150, head: -10, mouth: 1 }], [1.4, { ra: 35, rf: 150, head: -12, mouth: 1 }], [0.3, {}]],
    look_around: [[0.3, { headX: -1 }], [0.9, { headX: -1, head: 5 }], [0.3, { headX: 1 }], [0.9, { headX: 1, head: -5 }], [0.3, {}]],
    tap_foot: [[0.3, crossed], ...rep(7, [0.17, { ...crossed, rfl: 0.28 }], [0.17, crossed]), [0.3, { ...crossed, head: 8 }]],
    sit: [[0.5, { ...sat, la: 25, ra: 25 }], [4, { ...sat, la: 30, lf: 20, ra: 30, rf: 20, head: 6 }], [1.2, { ...sat, la: 30, lf: 20, ra: 30, rf: 20, headX: -1 }], [3, { ...sat, la: 30, lf: 20, ra: 35, rf: 140, head: 10 }], [0.4, { squat: 0.35, la: 40, ra: 40 }], [0.3, {}]],
    pace: [...walk(0, -2.4), [0.7, { dx: -2.4, headX: -1, ra: 30, rf: 150 }], ...walk(-2.4, 2.4), [0.7, { dx: 2.4, headX: 1, head: 8 }], ...walk(2.4, 0), [0.3, {}]],
    wander: [...walkz(0, 12), [0.6, { dz: 12, headX: -1 }], [0.9, { dz: 12, headX: 1, head: 5 }], ...walk(0, 2.4, { dz: 12 }), [0.6, { dz: 12, dx: 2.4, headX: -1 }], ...walk(2.4, 0, { dz: 12 }), ...walkz(12, 0), [0.3, {}]],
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
  // ---------- bigger things to do, some with something in her hands ----------
  // { frames, prop: what is drawn with her (below), ms: how often she's redrawn while doing it, small: a few seconds
  //   of nothing much, calm: slow and still (reading, napping) }
  const glide = (from, to, base = {}, step = 0.16) => { const f = [], n = Math.max(1, Math.round(Math.abs(to - from) / 0.45)); for (let i = 1; i <= n; i++) f.push([step, { ...base, dx: from + (to - from) * i / n }]); return f; };
  const jug = { la: 30, lf: 40, ra: 30, rf: 40, head: 8 }, book = { ...sat, la: 38, lf: -95, ra: 38, rf: -95, head: 14 };
  const rope = { la: 42, lf: 30, ra: 42, rf: 30 }, hoop = { la: 125, ra: 125, lf: 15, rf: 15 }, board = { hop: 0.22, la: 62, ra: 62 }, akimbo = { la: 48, lf: -92, ra: 48, rf: -92 };
  const AZR = { squat: 0.75, lean: 12, ra: 30, rf: -4, head: 14, headX: 0.8 };            // knelt to Asisel, her hand on him
  const leash = (from, to) => { const f = [], n = Math.max(1, Math.round(Math.abs(to - from) / 0.55)), d = Math.sign(to - from); for (let i = 1; i <= n; i++) f.push([0.36, { dx: from + (to - from) * i / n, headX: i % 3 === 0 ? -d : d, lean: d * 4, [i % 2 ? "lfl" : "rfl"]: 0.4, la: i % 2 ? 30 : 4, ra: 38, rf: 14 }]); return f; };
  // the others' pastimes: the old man bending (not far) to Herbert, holding a can or a paper; the puppy down at his
  // stash or digging, holding a toy to his chest, nose to the floor; the robot crouched to his screws
  const GUS_CAN = { la: 35, lf: -25 }, GUS_BEND = { dx: -0.3, squat: 0.45, lean: -24, la: 28, lf: -4, head: 16, headX: -0.8 }, GUS_LOW = { ...GUS_BEND, squat: 0.62, la: 30 }, GUS_READ = { la: 40, lf: -70, head: 12 }, GUS_PAPER = { la: 50, lf: -60, ra: 50, rf: -60, head: 8 };
  const PUP_STASH = { dx: -1.2, squat: 0.9, lean: -30, la: 55, lf: -10, ra: 0, head: 22, headX: -1 }, PUP_HOLD = { dx: -0.6, la: 40, lf: -70, ra: 40, rf: -70, head: 6, headX: -0.4 }, PUP_DIG = { squat: 0.65, lean: 16, la: 40, ra: 40, head: 16, headX: 1 }, PUP_SNIFF = { squat: 0.5, head: 22, la: 40, ra: 40 };
  const BOT_SORT = { squat: 0.75, lean: 12, ra: 30, rf: -4, head: 14, headX: 0.8 };
  const zoom = (from, to) => { const f = [], n = Math.max(1, Math.round(Math.abs(to - from) / 0.6)), d = Math.sign(to - from); for (let i = 1; i <= n; i++) f.push([0.1, { dx: from + (to - from) * i / n, headX: d, lean: d * 14, hop: i % 2 ? 0.25 : 0, [i % 2 ? "lfl" : "rfl"]: 0.5, la: i % 2 ? 80 : 20, ra: i % 2 ? 20 : 80, mouth: 0.7 }]); return f; };   // flat out
  const trail = (from, to) => { const f = [], n = Math.max(1, Math.round(Math.abs(to - from) / 0.55)), d = Math.sign(to - from); for (let i = 1; i <= n; i++) f.push([0.32, { ...PUP_SNIFF, dx: from + (to - from) * i / n, lean: d * 18, headX: d, head: 22 + (i % 2) * 5, [i % 2 ? "lfl" : "rfl"]: 0.35 }]); return f; };   // nose down, following it
  const ACTS = {
    juggle: { prop: "juggle", ms: 90, frames: [[0.4, jug], ...rep(11, [0.27, { ...jug, rf: 30, lf: 48 }], [0.27, { ...jug, rf: 48, lf: 30 }]), [0.5, { la: 60, ra: 60, hop: 0.2 }], [0.3, {}]] },
    dribble: { prop: "dribble", ms: 90, frames: [[0.3, { ra: 38, rf: 55, head: 10, headX: 0.5 }], ...rep(11, [0.225, { ra: 38, rf: 72, head: 10, headX: 0.5 }], [0.225, { ra: 38, rf: 48, head: 10, headX: 0.5 }]), [0.3, {}]] },
    balloon: { prop: "balloon", ms: 120, frames: [[0.5, { ra: 95, rf: 55, head: -8 }], [2.5, { ra: 97, rf: 52, head: -10, lean: -2 }], [2.5, { ra: 93, rf: 58, head: -6, lean: 2 }], [0.3, { ra: 100, rf: 40, head: -14 }], [1.6, { ra: 60, rf: 60, head: -16 }], [0.8, { ra: 132, rf: 25, head: -14 }], [0.3, {}]] },
    jump_rope: { prop: "rope", ms: 80, frames: [[0.3, rope], ...rep(9, [0.2, { ...rope, hop: 0.38 }], [0.35, { ...rope, hop: 0 }]), [0.4, { la: 30, ra: 30, head: 8 }], [0.3, {}]] },
    hula: { prop: "hoop", ms: 90, frames: [[0.3, hoop], ...rep(8, [0.35, { ...hoop, lean: 5 }], [0.35, { ...hoop, lean: -5 }]), [0.3, {}]] },
    read: { prop: "book", ms: 300, calm: true, frames: [[0.6, book], [4, book], [0.4, { ...book, rf: -60 }], [4, book], [0.4, { ...book, rf: -60 }], [3.5, { ...book, head: 10, headX: 0.5 }], [0.5, { squat: 0.35, la: 40, ra: 40 }], [0.3, {}]] },
    nap: { prop: "zzz", ms: 450, calm: true, frames: [[0.7, { ...sat, la: 22, ra: 22, head: 12 }], [16, { ...sat, la: 24, lf: 14, ra: 24, rf: 14, head: 20, eyes: 1 }], [0.5, { ...sat, head: -6, la: 60, ra: 60 }], [0.5, { squat: 0.35 }], [0.3, {}]] },
    kickball: { prop: "ball", ms: 80, frames: [...rep(3, [0.5, { rfl: 0.5, rl: -12, headX: 0.5, head: 8 }], [0.2, { rfl: 0.4, rl: 36, headX: 1 }], [0.6, { headX: 1 }], [0.9, { headX: 1, head: 4 }], [0.2, { headX: 0.5 }]), [0.3, {}]] },
    bubblegum: { prop: "gum", ms: 110, frames: [[3.2, { head: -3 }], [0.15, { la: 62, ra: 62, hop: 0.3, head: -10 }], [0.7, { head: 8, ra: 120, rf: 120 }], [0.3, {}]] },
    draw_heart: { prop: "heart", ms: 90, frames: [[0.4, { ra: 118, rf: 18, headX: 1 }], ...rep(5, [0.25, { ra: 126, rf: 26, headX: 1 }], [0.25, { ra: 110, rf: 8, headX: 1 }]), [1.6, { ra: 40, rf: 20, headX: 0.5, hop: 0.15 }], [1.0, {}], [0.3, {}]] },
    butterfly: { prop: "butterfly", ms: 100, frames: [[3.4, { headX: 1, head: -6 }], [3.4, { headX: -1, head: -6 }], [1.8, { headX: 1, head: -8, ra: 138, rf: 12 }], [0.3, {}]] },
    cat: { prop: "cat", ms: 100, frames: [[2.6, { headX: -1, head: 6 }], [0.5, { squat: 0.55, la: 32, lf: -6, headX: -1, head: 12 }], ...rep(3, [0.45, { squat: 0.55, la: 40, lf: -14, headX: -1, head: 12 }], [0.45, { squat: 0.55, la: 28, lf: 2, headX: -1, head: 12 }]), [0.5, {}], [2.6, { headX: 1, ra: 100, rf: 40 }], [0.3, {}]] },
    plane: { prop: "plane", ms: 80, frames: [[0.5, { ra: 150, rf: -40, lean: -4 }], [0.3, { ra: 152, rf: -42, lean: -5 }], [0.25, { ra: 95, rf: 0, lean: 6 }], [1.7, { headX: 1, la: 120, lf: 110, head: -4 }], [0.4, {}]] },
    yoyo: { prop: "yoyo", ms: 90, frames: [[0.4, { ra: 72, rf: 18, head: 10, headX: 0.5 }], ...rep(6, [0.45, { ra: 72, rf: 28, head: 10, headX: 0.5 }], [0.45, { ra: 72, rf: 12, head: 10, headX: 0.5 }]), [0.3, {}]] },
    handstand: { ms: 80, frames: [[0.35, { la: 160, ra: 160 }], [0.5, { la: 172, ra: 172, roll: 180, ll: 6, rl: 6 }], ...rep(3, [0.4, { la: 172, ra: 172, roll: 180, ll: 24, rl: 2 }], [0.4, { la: 172, ra: 172, roll: 180, ll: 2, rl: 24 }]), [0.5, { la: 150, ra: 150, roll: 0 }], [0.3, { la: 40, ra: 40 }]] },
    skate: { prop: "board", ms: 80, frames: [[0.5, board], ...glide(0, 2.6, { ...board, lean: 6, headX: 1 }), [0.3, { ...board, dx: 2.6, headX: -1 }], ...glide(2.6, -2.6, { ...board, lean: -6, headX: -1 }), [0.3, { ...board, dx: -2.6, headX: 1 }], ...glide(-2.6, 0, { ...board, lean: 6, headX: 1 }), [0.4, { hop: 0.3 }], [0.3, {}]] },
    umbrella: { prop: "umbrella", ms: 110, frames: [[0.5, { ra: 10, rf: 165 }], [3.5, { ra: 10, rf: 165, head: -6 }], [0.6, { ra: 10, rf: 165, la: 70, lf: 20, head: -10 }], [3, { ra: 10, rf: 165 }], [0.4, {}]] },
    coffee: { prop: "cup", ms: 150, calm: true, frames: [[0.5, { ra: 40, rf: -70 }], [1.6, { ra: 40, rf: -70, head: 6 }], [0.5, { ra: 120, rf: 120, head: -6 }], [0.9, { ra: 120, rf: 120, head: -8 }], [0.5, { ra: 40, rf: -70 }], [1.8, { ra: 40, rf: -70, head: 4 }], [0.5, { ra: 120, rf: 120, head: -6 }], [0.9, { ra: 120, rf: 120, head: -8 }], [0.5, { ra: 40, rf: -70 }], [1.2, { ra: 40, rf: -70 }], [0.3, {}]] },
    sneeze: { prop: "achoo", ms: 80, small: true, frames: [[0.6, { head: -14, la: 30, ra: 30, lean: -3 }], [0.14, { head: 22, lean: 8, hop: 0.25, mouth: 1 }], [0.4, { head: 10 }], [0.6, { ra: 120, rf: 120 }], [0.3, {}]] },
    hum: { prop: "notes", ms: 130, small: true, frames: [...rep(4, [0.6, { lean: 3, head: 5, la: 26 }], [0.6, { lean: -3, head: -5, ra: 26 }]), [0.3, {}]] },
    // her hobbies (hobbies.js keeps what she makes; these are her doing them)
    sigil: { only: "woman", prop: "sigil", ms: 80, frames: [[0.5, { ra: 128, rf: 20, head: -8, headX: 0.5 }],
      ...rep(5, [0.32, { ra: 140, rf: 34, head: -8, headX: 0.5 }], [0.32, { ra: 118, rf: 8, head: -8, headX: 0.5 }]),
      [0.5, { la: 160, ra: 160, lf: 10, rf: 10, head: -10, mouth: 0.3 }], [1.6, { la: 165, ra: 165, lf: 5, rf: 5, head: -12, mouth: 0.4, hop: 0.1 }],
      [0.4, { la: 40, ra: 40, head: 4, headX: 0.5 }], [0.3, {}]] },                                                             // traces it in the air, then charges it, arms up
    compose: { only: "woman", prop: "score", ms: 110, calm: true, frames: [[0.5, { la: 40, lf: -70, ra: 40, rf: -60, head: 12 }],
      ...rep(6, [0.28, { la: 40, lf: -70, ra: 44, rf: -48, head: 12 }], [0.28, { la: 40, lf: -70, ra: 38, rf: -72, head: 12 }]),
      [0.4, { la: 40, lf: -70, ra: 40, rf: -60, head: 2, headX: 0.6, mouth: 0.3 }],
      ...rep(4, [0.35, { la: 40, lf: -70, ra: 132, rf: 30, head: -4, mouth: 0.35 }], [0.35, { la: 40, lf: -70, ra: 100, rf: 60, head: 4, mouth: 0.2 }]),       // writes, then conducts it
      [0.6, { la: 40, lf: -70, ra: 40, rf: -60, head: 10, mouth: 0.4 }], [0.3, {}]] },
    tarot: { only: "woman", prop: "cards", ms: 110, calm: true, frames: [[0.5, { la: 40, lf: -70, ra: 40, rf: -70, head: 10 }],
      ...rep(4, [0.2, { la: 44, lf: -62, ra: 36, rf: -78, head: 10 }], [0.2, { la: 36, lf: -78, ra: 44, rf: -62, head: 10 }]),
      [0.4, { la: 40, lf: -70, ra: 92, rf: 70, head: 2 }], [1.8, { la: 40, lf: -70, ra: 95, rf: 72, head: 6, eyes: 0.3, mouth: 0.25 }], [0.5, { ra: 40, rf: 30, headX: 0.6 }], [0.3, {}]] },   // shuffles, turns one over, reads it
    ghost_scan: { only: "woman", prop: "emf", ms: 100, calm: true, frames: [[0.5, { squat: 0.25, ra: 85, rf: 15, head: 4 }],
      [1.4, { squat: 0.25, ra: 88, rf: 18, headX: -1, head: 4 }], [1.4, { squat: 0.3, ra: 80, rf: 10, headX: 1, head: 6 }], [0.3, { squat: 0.3, ra: 92, rf: 20, eyes: 0, mouth: 0.6, hop: 0.15 }],
      [1.2, { squat: 0.25, ra: 88, rf: 18, headX: 1, head: 2 }], [0.3, {}]] },
    // Asisel, her pet rock, on the floor beside her (to her left on the screen, where her right hand reaches)
    azazel_pet: { only: "woman", ms: 110, calm: true, frames: [[0.5, { squat: 0.75, lean: 12, ra: 30, rf: -4, head: 14, headX: 0.8 }],
      ...rep(4, [0.4, { squat: 0.75, lean: 12, ra: 34, rf: 2, head: 14, headX: 0.8, mouth: 0.2 }], [0.4, { squat: 0.75, lean: 12, ra: 26, rf: -8, head: 14, headX: 0.8 }]), [0.4, {}]] },
    azazel_talk: { only: "woman", ms: 110, calm: true, frames: [[0.5, { squat: 0.75, lean: 10, head: 16, headX: 0.8 }],
      ...rep(5, [0.3, { squat: 0.75, lean: 10, head: 16, headX: 0.8, mouth: 0.6 }], [0.3, { squat: 0.75, lean: 10, head: 18, headX: 0.8, mouth: 0.1 }]),
      [1.0, { squat: 0.75, lean: 10, head: 10, headX: 0.8, la: 34, lf: -110, mouth: 0 }], [0.4, {}]] },                     // tells him things; he says nothing, as usual
    azazel_polish: { only: "woman", prop: "cloth", ms: 90, calm: true, frames: [[0.5, { squat: 0.75, lean: 12, ra: 30, rf: -4, head: 14, headX: 0.8 }],
      ...rep(6, [0.18, { squat: 0.75, lean: 12, ra: 36, rf: 6, head: 14, headX: 0.8 }], [0.18, { squat: 0.75, lean: 12, ra: 24, rf: -12, head: 14, headX: 0.8 }]), [0.5, { squat: 0.2, head: 6, headX: 0.8, mouth: 0.3 }], [1.4, { ...akimbo, head: 14, headX: 0.8, bk: 1, bl: -0.35, br: -0.35 }], [0.3, {}]] },   // dusting him (he hates it), then a glare for his ingratitude
    azazel_show: { only: "woman", prop: "azazel", ms: 110, calm: true, frames: [[0.5, { squat: 0.75, lean: 12, ra: 30, rf: -4, head: 14, headX: 0.8 }],
      [0.5, { ra: 120, rf: 30, head: -4 }], [1.8, { ra: 150, rf: 10, head: -10, mouth: 0.5, hop: 0.05 }], [0.8, { ra: 100, rf: 70, head: 4, headX: 0.5 }], [0.6, { squat: 0.75, lean: 12, ra: 30, rf: -4, head: 14, headX: 0.8 }], [0.3, {}]] },   // holds him up for the room to admire
    // more of him: walked on a leash, shown off (overhead, round the room, right up to the camera), balanced on her
    // head, and her business done with him (his cards read to him, his chalk redrawn, the ghost meter, his pebbles)
    azazel_leash: { only: "woman", prop: "az_leash", ms: 70, frames: [[0.5, AZR], [0.4, { ra: 35, rf: 15, headX: -1, head: 4 }], ...leash(0, -3.2),
      [0.6, { dx: -3.2, ra: 45, rf: 10, headX: 1, head: 8 }], [0.35, { dx: -3.2, ra: 62, rf: -25, lean: -8, headX: -1 }], [0.35, { dx: -3.2, ra: 40, rf: 12, lean: 0, headX: -1 }],
      [0.35, { dx: -3.2, ra: 62, rf: -25, lean: -8, headX: -1 }], [0.6, { dx: -3.2, ra: 40, rf: 12, headX: 1, head: 6, mouth: 0.45 }], ...leash(-3.2, 0), [0.5, { ra: 35, rf: 15, headX: 1, head: 6 }], [0.5, AZR], [0.3, {}]] },   // he does not walk; he is dragged
    azazel_zoom: { only: "woman", prop: "az_zoom", ms: 70, frames: [[0.5, AZR], [0.7, { la: 40, lf: -70, ra: 40, rf: -70, head: 8 }], [0.6, { la: 75, lf: -30, ra: 75, rf: -30, head: -2 }],
      [2.6, { la: 78, lf: -28, ra: 78, rf: -28, head: -2, mouth: 0.4 }], [0.6, { la: 40, lf: -70, ra: 40, rf: -70, head: 6 }], [0.7, AZR], [0.3, {}]] },     // right up to the camera, so you get a good look at him
    azazel_present: { only: "woman", prop: "az_present", ms: 90, frames: [[0.5, AZR], [0.6, { la: 120, lf: 30, ra: 120, rf: 30, head: -4 }], [2.2, { la: 168, lf: 4, ra: 168, rf: 4, head: -14, mouth: 0.5, hop: 0.05 }],
      [0.5, { la: 120, lf: 30, ra: 120, rf: 30 }], [0.6, AZR], [0.3, {}]] },                                                     // held up over her head, like a newborn king
    azazel_tour: { only: "woman", prop: "az_tour", ms: 90, frames: [[0.5, AZR], [0.6, { ra: 100, rf: 10, headX: 1 }], [1.3, { ra: 100, rf: 10, la: 118, lf: 0, headX: -1, mouth: 0.4 }],
      [1.3, { ra: 100, rf: 10, la: 60, lf: -20, headX: 1, mouth: 0.3, head: 4 }], [1.2, { ra: 128, rf: 70, head: 8, headX: 0.8, mouth: 0.5 }], [0.6, AZR], [0.3, {}]] },   // shows him the room, then whispers to him
    azazel_balance: { only: "woman", prop: "az_balance", ms: 70, frames: [[0.5, AZR], [0.6, { ra: 150, rf: 70, head: -4 }], [0.4, { la: 60, ra: 60, head: 0 }], [0.5, { la: 85, ra: 40, lean: 6, head: 4 }],
      [0.5, { la: 40, ra: 85, lean: -6, head: -4 }], [0.5, { la: 90, ra: 35, lean: 8, head: 5 }], [0.3, { la: 150, lf: 70, ra: 150, rf: 70, lean: 0, hop: 0.1 }], [0.6, { ra: 120, rf: 30, head: 4 }], [0.6, AZR], [0.3, {}]] },
    azazel_reading: { only: "woman", prop: "az_cards", ms: 110, calm: true, frames: [[0.5, AZR], ...rep(3, [0.5, { ...AZR, ra: 40, rf: 4 }], [0.5, AZR]),
      [2.4, { squat: 0.75, lean: 10, head: 16, headX: 0.8, mouth: 0.5, la: 34, lf: -110 }], [0.4, {}]] },                     // lays his three cards out in front of him and reads them to him
    azazel_chalk: { only: "woman", prop: "az_chalk", ms: 80, calm: true, frames: [[0.5, AZR], ...rep(7, [0.3, { ...AZR, ra: 24, rf: -14 }], [0.3, { ...AZR, ra: 36, rf: 6 }]), [0.6, { squat: 0.4, head: 10, headX: 0.8 }], [0.3, {}]] },   // his chalk, redrawn
    azazel_emf: { only: "woman", prop: "az_emf", ms: 80, frames: [[0.5, { squat: 0.6, lean: 10, ra: 45, rf: 10, head: 12, headX: 0.8 }], [1.5, { squat: 0.6, lean: 10, ra: 48, rf: 14, head: 12, headX: 0.8 }],
      [0.2, { squat: 0.2, lean: -8, ra: 70, rf: 30, hop: 0.25, eyes: 0, mouth: 0.6 }], [1.4, { squat: 0.3, lean: -4, ra: 40, rf: -60, head: 8, headX: 0.8 }], [0.3, {}]] },   // the ghost meter on him: it spikes; she always knew
    azazel_pay: { only: "woman", prop: "az_pebbles", ms: 90, calm: true, frames: [[0.5, AZR], ...rep(6, [0.3, { ...AZR, ra: 40, rf: 20 }], [0.3, { ...AZR, ra: 28, rf: -8, mouth: 0.3 }]), [0.8, { ...AZR, ra: 20, rf: -20, mouth: 0 }], [0.3, {}]] },   // his ten percent, in pebbles, counted out
    azazel_sing: { only: "woman", prop: "notes", ms: 110, calm: true, frames: [[0.5, { squat: 0.75, lean: 10, head: 16, headX: 0.8 }], ...rep(4, [0.5, { squat: 0.75, lean: 13, head: 14, headX: 0.8, mouth: 0.6 }], [0.5, { squat: 0.75, lean: 7, head: 18, headX: 0.8, mouth: 0.3 }]), [0.4, {}]] },
    azazel_nap: { only: "woman", prop: "zzz", ms: 400, calm: true, frames: [[0.6, { ...sat, ra: 30, rf: -4, head: 12, headX: 0.8 }], [9, { ...sat, ra: 30, rf: -4, lean: 6, head: 22, headX: 0.8, eyes: 1 }], [0.5, { ...sat, head: -6, la: 60, ra: 60 }], [0.5, { squat: 0.35 }], [0.3, {}]] },
    // her own list: her reflection at the screen's edge, a compact and a lipstick swipe (and a smug blink), lint off
    // her sleeve, a big yawn and stretch when he's ignored her a while, and glaring at Asisel
    reflection: { only: "woman", ms: 90, frames: [...walk(0, 3.2), [0.5, { dx: 3.2, headX: 1, head: -2 }], [0.6, { dx: 3.2, headX: 1, la: 122, lf: 112, head: -4 }], [0.5, { dx: 3.2, headX: 1, la: 126, lf: 120, ra: 122, rf: 112, head: -4 }],
      [0.4, { dx: 3.2, headX: 1, br: 1, bl: 0.2, mouth: 0.15 }], [0.5, { dx: 3.2, headX: 1, head: 6, eyes: 1, mouth: 0 }], [0.3, { dx: 3.2, headX: 1 }], ...walk(3.2, 0), [0.3, {}]] },
    compact_lip: { only: "woman", prop: "compact_lip", ms: 100, calm: true, frames: [[0.5, { la: 108, lf: 98, head: -3 }], [0.5, { la: 108, lf: 98, ra: 118, rf: 118, head: -4, mouth: 0.2 }],
      ...rep(2, [0.35, { la: 108, lf: 98, ra: 121, rf: 112, head: -4, mouth: 0.2 }], [0.35, { la: 108, lf: 98, ra: 115, rf: 124, head: -4, mouth: 0.2 }]), [0.4, { la: 108, lf: 98, ra: 40, rf: 20, head: -4, mouth: 0 }],
      [0.25, { la: 40, lf: -70, ra: 30, rf: 10, head: 6, br: 1, bl: 0.4 }], [0.6, { la: 40, lf: -70, ra: 30, rf: 10, head: 8, eyes: 1, br: 1, bl: 0.4 }], [0.5, { head: 4, br: 0.6 }], [0.3, {}]] },
    lint: { only: "woman", small: true, ms: 90, frames: [[0.4, { la: 62, lf: -64, ra: 48, rf: -96, head: 14, headX: -0.4 }], ...rep(2, [0.25, { la: 62, lf: -64, ra: 52, rf: -102, head: 14, headX: -0.4 }], [0.25, { la: 62, lf: -64, ra: 46, rf: -92, head: 14, headX: -0.4 }]),
      [0.35, { la: 62, lf: -64, ra: 50, rf: -100, head: 10, bk: 0.6 }], [0.2, { la: 30, ra: 100, rf: 40, head: 4, headX: 0.6 }], [0.4, { head: 2, mouth: 0.1 }], [0.3, {}]] },
    ignored: { only: "woman", frames: [[0.4, { ra: 35, rf: 150, head: -10, mouth: 1 }], [1.2, { ra: 35, rf: 150, head: -12, mouth: 1 }], [0.5, { la: 165, ra: 165, lf: 10, rf: 10, hop: 0.2, lean: -3, head: -8, mouth: 0.6 }],
      [1.0, { la: 172, ra: 172, hop: 0.25, head: -10 }], [0.5, { la: 120, ra: 120, lean: 6 }], [0.5, { la: 120, ra: 120, lean: -6 }], [0.4, { ...crossed, headX: -0.8, bk: 0.5 }], [0.9, { ...crossed, headX: -0.8, bk: 0.5, eyes: 0.3 }], [0.3, {}]] },
    azazel_glare: { only: "woman", calm: true, frames: [[0.4, { ...akimbo, head: 12, headX: 0.8 }], [1.8, { ...akimbo, head: 14, headX: 0.8, bk: 1, bl: -0.35, br: -0.35 }], [0.3, { ...akimbo, head: 8, headX: 0.8, bk: 1, bl: -0.35, br: 0.6 }], [0.9, { ...akimbo, head: 10, headX: 0.8, bk: 1, br: 0.6 }], [0.3, {}]] },
    // her makeup and her hair (hers alone): a hand mirror in one hand, the thing in the other. Hand to her mouth is
    // ra 120 / rf 120 (as with her coffee), to her cheek or ear ra 122 / rf 112 (as when she tucks her hair), to the
    // top of her head ra 150 / rf 70; the mirror is held up in front of her face with la 108 / lf 98, and things at her chest with 40 / -70 (as her cup).
    lipstick: { only: "woman", prop: "lipstick", ms: 110, calm: true, frames: [[0.5, { la: 108, lf: 98, head: -3 }], [0.5, { la: 108, lf: 98, ra: 118, rf: 118, head: -4, mouth: 0.25 }],
      ...rep(3, [0.35, { la: 108, lf: 98, ra: 121, rf: 112, head: -4, mouth: 0.25 }], [0.35, { la: 108, lf: 98, ra: 117, rf: 124, head: -4, mouth: 0.25 }]),
      [0.4, { la: 108, lf: 98, ra: 40, rf: 30, mouth: 0 }], [0.5, { la: 108, lf: 98, ra: 40, rf: 30, mouth: 0.15, head: 4 }], [0.6, { la: 108, lf: 98, ra: 40, rf: 30, mouth: 0.4, headX: 0.6 }],
      [0.35, { la: 60, lf: 20, ra: 120, rf: 120, mouth: 0.4 }], [0.4, { la: 40, ra: 150, rf: 10, mouth: 0.2, head: -4 }], [0.3, {}]] },                     // ...and blows a kiss
    mascara: { only: "woman", prop: "mascara", ms: 110, calm: true, frames: [[0.5, { la: 108, lf: 98, head: -6 }],
      ...rep(4, [0.3, { la: 108, lf: 98, ra: 128, rf: 132, head: -8, mouth: 0.55 }], [0.3, { la: 108, lf: 98, ra: 131, rf: 126, head: -8, mouth: 0.55 }]),   // mouth open, as everyone does
      [0.6, { la: 108, lf: 98, ra: 40, rf: 30, head: -2, eyes: 0.15 }], ...rep(2, [0.12, { la: 108, lf: 98, ra: 40, rf: 30, eyes: 1 }], [0.18, { la: 108, lf: 98, ra: 40, rf: 30 }]), [0.3, {}]] },
    blush: { only: "woman", prop: "brush", ms: 110, calm: true, frames: [[0.5, { la: 108, lf: 98, ra: 110, rf: 108, head: 4 }],
      ...rep(4, [0.25, { la: 108, lf: 98, ra: 116, rf: 104, head: 5 }], [0.25, { la: 108, lf: 98, ra: 120, rf: 114, head: 5 }]),
      [0.5, { la: 108, lf: 98, ra: 114, rf: 110, head: -5, headX: -0.5 }], ...rep(3, [0.25, { la: 108, lf: 98, ra: 118, rf: 104, head: -5, headX: -0.5 }], [0.25, { la: 108, lf: 98, ra: 122, rf: 114, head: -5, headX: -0.5 }]),
      [0.5, { la: 108, lf: 98, ra: 40, rf: 30, mouth: 0.3 }], [0.3, {}]] },
    powder: { only: "woman", prop: "compact", ms: 110, calm: true, frames: [[0.5, { la: 40, lf: -70, ra: 40, rf: -70, head: 8 }], [0.4, { la: 40, lf: -70, ra: 60, rf: -40, head: 8 }],
      ...rep(5, [0.22, { la: 40, lf: -70, ra: 118, rf: 106, head: -2 }], [0.22, { la: 40, lf: -70, ra: 122, rf: 114, head: -2 }]), [0.6, { la: 108, lf: 98, ra: 70, rf: 70, headX: 0.5 }], [0.3, {}]] },
    eyeliner: { only: "woman", prop: "liner", ms: 120, calm: true, frames: [[0.5, { la: 108, lf: 98, head: -4 }], [1.4, { la: 108, lf: 98, ra: 130, rf: 128, head: -5, eyes: 0.5 }],
      [0.4, { la: 108, lf: 98, ra: 40, rf: 30 }], [1.4, { la: 108, lf: 98, ra: 132, rf: 126, head: 5, eyes: 0.5 }], [0.6, { la: 108, lf: 98, ra: 40, rf: 30, headX: 0.5 }], [0.3, {}]] },
    mirror: { only: "woman", prop: "mirror", ms: 120, calm: true, small: true, frames: [[0.5, { la: 108, lf: 98 }], [1.0, { la: 108, lf: 98, headX: 0.6, head: 4 }], [1.0, { la: 108, lf: 98, headX: -0.6, head: -4 }],
      [0.4, { la: 108, lf: 98, ra: 122, rf: 112 }], [0.8, { la: 108, lf: 98, ra: 126, rf: 120, mouth: 0.3 }], [0.6, { la: 108, lf: 98, mouth: 0.5, head: 6 }], [0.3, {}]] },               // fixes a hair, likes what she sees
    hairbrush: { only: "woman", prop: "hairbrush", ms: 100, calm: true, frames: [[0.4, { ra: 150, rf: 70, head: 6 }],
      ...rep(4, [0.35, { ra: 152, rf: 72, head: 8 }], [0.45, { ra: 112, rf: 108, head: 10 }], [0.3, { ra: 70, rf: 60, head: 10 }]), [0.5, { ra: 40, rf: 30, head: -4, headX: 0.6 }], [0.3, {}]] },
    perfume: { only: "woman", prop: "perfume", ms: 100, calm: true, frames: [[0.5, { ra: 96, rf: 108, head: -6 }], [0.18, { ra: 98, rf: 112, head: -8 }], [0.5, { ra: 96, rf: 108, head: -8 }],
      [0.4, { ra: 96, rf: 100, head: 8 }], [0.18, { ra: 98, rf: 104, head: 10 }], [0.6, { ra: 96, rf: 100, head: 10 }], [0.6, { la: 70, lf: 70, ra: 40, rf: 30, head: -10, mouth: 0.4 }], [0.3, {}]] },  // a spritz each side, then a sniff of her wrist
    nails: { only: "woman", prop: "polish", ms: 110, calm: true, frames: [[0.5, { la: 40, lf: -70, ra: 40, rf: -70, head: 12 }],
      ...rep(5, [0.25, { la: 40, lf: -70, ra: 44, rf: -60, head: 12 }], [0.25, { la: 40, lf: -70, ra: 36, rf: -78, head: 12 }]),
      [0.5, { la: 118, lf: 120, ra: 30, rf: 20, mouth: 0.6, head: -2 }], [0.9, { la: 120, lf: 118, ra: 30, rf: 20, mouth: 0.7 }],                                                          // blows on them
      ...rep(3, [0.15, { la: 80, lf: 50, ra: 30, rf: 20 }], [0.15, { la: 80, lf: 90, ra: 30, rf: 20 }]), [0.6, { la: 70, lf: 110, ra: 30, rf: 20, headX: -0.6, mouth: 0.3 }], [0.3, {}]] },
    ponytail: { only: "woman", prop: "scrunchie", ms: 110, calm: true, frames: [[0.5, { la: 150, lf: 70, ra: 150, rf: 70, head: 8 }],
      ...rep(3, [0.3, { la: 152, lf: 76, ra: 148, rf: 64, head: 9 }], [0.3, { la: 148, lf: 64, ra: 152, rf: 76, head: 9 }]), [0.6, { la: 150, lf: 70, ra: 40, rf: 30, head: 4 }], [0.6, { headX: 0.7 }], [0.3, {}]] },
    earrings: { only: "woman", prop: "earring", ms: 120, calm: true, small: true, frames: [[0.4, { ra: 122, rf: 112, head: -8 }], [1.0, { ra: 126, rf: 118, head: -10 }],
      [0.4, { la: 122, lf: 112, head: 8 }], [1.0, { la: 126, lf: 118, head: 10 }], [0.6, { headX: 0.6, head: 4 }], [0.3, {}]] },
    // her eyebrows, on their own
    brow_raise: { small: true, frames: null }, brow_wiggle: { small: true, frames: null }, frown: { small: true, frames: null },
    // small ones, for in between
    neck: { small: true, frames: [[0.5, { head: 16 }], [0.7, { head: 16 }], [0.5, { head: -16 }], [0.7, { head: -16 }], [0.3, {}]] },
    hips: { small: true, frames: [[0.4, akimbo], [2.2, { ...akimbo, headX: 1 }], [1.4, { ...akimbo, headX: -1 }], [0.3, {}]] },
    rock: { small: true, frames: [...rep(4, [0.4, { hop: 0.12, lean: 2 }], [0.4, { lean: -2 }]), [0.3, {}]] },
    scratch: { small: true, frames: [[0.3, { ra: 128, rf: 105, head: 8 }], ...rep(4, [0.15, { ra: 131, rf: 112, head: 8 }], [0.15, { ra: 125, rf: 98, head: 8 }]), [0.3, {}]] },
    tuck: { only: "woman", small: true, frames: [[0.35, { la: 122, lf: 112, head: -5 }], [0.5, { la: 126, lf: 120, head: -5 }], [0.3, {}]] },
    shrug: { small: true, frames: GEST.shrug },
    wave_out: { small: true, frames: GEST.wave },
    // the old man's
    grumble: { only: "oldman", ms: 90, frames: [[0.35, { ra: 118, rf: 30, head: -6, lean: -3 }], ...rep(5, [0.17, { ra: 128, rf: 8, head: -6 }], [0.17, { ra: 110, rf: 48, head: -6 }]), [0.6, { ra: 60, rf: 20, head: 6 }], [0.3, {}]] },
    back_ache: { only: "oldman", small: true, frames: [[0.5, { la: 34, lf: -150, lean: -7, head: -12 }], [1.6, { la: 34, lf: -150, lean: -8, head: -14, mouth: 0.4 }], [0.5, {}]] },
    // the puppy's
    chase_tail: { only: "puppy", ms: 80, frames: [...[0, 1, 2, 3, 4, 5, 6, 7].map(i => [0.15, { spin: 90 * (i + 1), dx: Math.sin(i * 1.57) * 0.35, la: 55, ra: 55, hop: 0.1 }]), [0.5, { spin: 720, head: 10, la: 40, ra: 40 }], [0.3, { spin: 720 }]] },
    pant: { only: "puppy", small: true, frames: [[0.3, { la: 40, ra: 40, hop: 0.15, mouth: 0.5 }], ...rep(5, [0.16, { la: 44, ra: 44, hop: 0.2, mouth: 0.55 }], [0.16, { la: 40, ra: 40, mouth: 0.4 }]), [0.3, {}]] },
    beg: { only: "puppy", small: true, frames: [[0.3, { squat: 0.5, la: 60, lf: 110, ra: 60, rf: 110, head: -8 }], [1.6, { squat: 0.5, la: 62, lf: 112, ra: 62, rf: 112, head: -10 }], [0.3, {}]] },
    // the robot's
    robot_dance: { only: "robot", ms: 90, frames: [...rep(3, [0.4, { la: 90, lf: -90, ra: 90, rf: 90, headX: -1, lean: 4 }], [0.4, { la: 90, lf: 90, ra: 90, rf: -90, headX: 1, lean: -4 }]), [0.4, { la: 90, lf: 0, ra: 90, rf: 0 }], [0.3, {}]] },
    scan: { only: "robot", prop: "scan", ms: 100, small: true, frames: [[0.3, { headX: -1 }], [1.3, { headX: 1 }], [1.3, { headX: -1 }], [0.3, {}]] },
    recharge: { only: "robot", prop: "battery", ms: 500, calm: true, frames: [[0.6, { ...sat, la: 20, ra: 20 }], [9, { ...sat, la: 22, ra: 22, head: 8, eyes: 1 }], [0.4, { squat: 0.35 }], [0.3, {}]] },
    // ---- the old man's: Herbert (his cactus, on the floor to his right, where his free hand reaches), his pastimes ----
    herbert_water: { only: "oldman", prop: "h_water", ms: 100, calm: true, frames: [[0.6, { ...GUS_CAN, head: 10, headX: -0.8 }], [0.5, { ...GUS_CAN, lf: -40, head: 12, headX: -0.8, lean: -3 }],
      [3.2, { ...GUS_CAN, lf: -42, head: 14, headX: -0.8, lean: -4 }], [0.5, { ...GUS_CAN, head: 8, headX: -0.8 }], [1.2, { la: 16, head: 10, headX: -0.8, mouth: 0.2, bk: 0.4 }], [0.4, {}]] },   // waters him, then waits to be thanked. He isn't.
    herbert_talk: { only: "oldman", prop: "h_talk", ms: 110, calm: true, frames: [[0.6, { lean: -6, head: 14, headX: -1, la: 20 }],
      ...rep(4, [0.35, { lean: -6, head: 14, headX: -1, la: 68, lf: 62, mouth: 0.55, bk: 0.6 }], [0.35, { lean: -6, head: 16, headX: -1, la: 52, lf: 14, mouth: 0.1, bk: 0.6 }]),   // a finger wagged at him
      [1.0, { lean: -4, head: 10, headX: -1, la: 48, lf: -92, bk: 1, bl: -0.3, br: -0.3 }], [0.4, {}]] },                                                        // they glare at each other
    herbert_prick: { only: "oldman", prop: "h_prick", ms: 90, calm: true, frames: [[0.7, GUS_BEND], [0.6, { ...GUS_BEND, la: 30, lf: -18, head: 16 }],
      [0.12, { dx: -0.3, squat: 0.3, lean: -4, la: 110, lf: 110, hop: 0.25, mouth: 0.9, eyes: 1 }],                                                               // ow
      ...rep(4, [0.13, { dx: -0.3, squat: 0.15, la: 95, lf: 40, mouth: 0.6, head: -4 }], [0.13, { dx: -0.3, squat: 0.15, la: 105, lf: 95, mouth: 0.6, head: -4 }]),   // shakes it out
      [0.7, { dx: -0.3, la: 120, lf: 120, head: -6 }], [1.2, { dx: -0.3, la: 48, lf: -92, head: 12, headX: -0.8, bk: 1, bl: -0.3, br: -0.3 }], [0.5, {}]] },          // sucks his finger; a look for Herbert
    herbert_turn: { only: "oldman", prop: "h_turn", ms: 100, calm: true, frames: [[0.7, GUS_LOW], ...rep(4, [0.5, { ...GUS_LOW, la: 34, lf: -4 }], [0.5, { ...GUS_LOW, la: 26, lf: -20 }]),   // a quarter turn at a time, to the light
      [0.6, { squat: 0.15, head: 6, headX: -0.8, la: 20 }], [0.9, { la: 34, lf: -150, lean: -5, head: -4, headX: -0.8 }], [0.4, {}]] },                          // stands back, a hand to his back
    crossword: { only: "oldman", prop: "crossword", ms: 110, calm: true, frames: [[0.6, { ...GUS_READ, ra: 40, rf: -60 }], ...rep(3, [0.3, { ...GUS_READ, ra: 44, rf: -48 }], [0.3, { ...GUS_READ, ra: 38, rf: -72 }]),
      [0.5, { ...GUS_READ, ra: 128, rf: 105, head: 6 }], ...rep(3, [0.2, { ...GUS_READ, ra: 131, rf: 112, head: 6, bk: 0.6 }], [0.2, { ...GUS_READ, ra: 125, rf: 98, head: 6, bk: 0.6 }]),   // stuck: the pencil to his head
      [0.8, { ...GUS_READ, ra: 128, rf: 105, head: 2, headX: 0.5, eyes: 0.3 }], [0.3, { ...GUS_READ, ra: 40, rf: -60, bl: 0.6, br: 0.6 }],                        // ...got it
      ...rep(3, [0.3, { ...GUS_READ, ra: 44, rf: -48 }], [0.3, { ...GUS_READ, ra: 38, rf: -72 }]), [0.6, { ...GUS_READ, ra: 40, rf: -60, head: 4, mouth: 0.3 }], [0.4, {}]] },
    whittle: { only: "oldman", prop: "whittle", ms: 110, calm: true, frames: [[0.7, { ...sat, la: 38, lf: -95, ra: 40, rf: -90, head: 14 }],
      ...rep(7, [0.35, { ...sat, la: 38, lf: -95, ra: 36, rf: -104, head: 14 }], [0.25, { ...sat, la: 38, lf: -95, ra: 58, rf: -50, head: 14 }]),             // knife strokes, away from him
      [0.6, { ...sat, la: 72, lf: -40, ra: 40, rf: -90, head: 4, headX: -0.4 }], [0.8, { ...sat, la: 74, lf: -38, ra: 40, rf: -90, head: 2, headX: -0.4, mouth: 0.2 }],   // holds it up to look
      [0.5, { squat: 0.35, la: 40, ra: 40 }], [0.4, {}]] },
    radio: { only: "oldman", prop: "radio", ms: 110, calm: true, frames: [[0.6, { ...GUS_READ, ra: 42, rf: -58, head: 10 }],
      ...rep(4, [0.3, { ...GUS_READ, ra: 46, rf: -50, head: 10, headX: -0.3 }], [0.3, { ...GUS_READ, ra: 40, rf: -64, head: 10, headX: -0.3, bk: 0.5 }]),   // the knob: static
      [0.5, { ...GUS_READ, ra: 42, rf: -58, head: 4, bl: 0.6, br: 0.6 }],                                                                                    // there
      ...rep(4, [0.5, { ...GUS_READ, ra: 30, rf: 10, head: 8, lean: 3 }], [0.5, { ...GUS_READ, ra: 30, rf: 10, head: 2, lean: -3 }]), [0.4, {}]] },           // and his old song
    glasses_polish: { only: "oldman", prop: "specs", ms: 100, calm: true, frames: [[0.5, { ra: 40, rf: 30, head: -4, mouth: 0.7 }], [0.4, { ra: 150, rf: 105, head: -2 }],   // a huff on them
      ...rep(5, [0.2, { ra: 153, rf: 100, head: -2, eyes: 1 }], [0.2, { ra: 146, rf: 112, head: -2, eyes: 1 }]),
      [0.4, { ra: 152, rf: 98, head: 2 }], [0.6, { ra: 30, head: 4, headX: 0.4, br: 0.5 }], [0.4, {}]] },                                                    // pushed back up his nose
    moustache_comb: { only: "oldman", prop: "comb", ms: 100, calm: true, frames: [[0.5, { ra: 150, rf: 130, head: -4 }], ...rep(3, [0.25, { ra: 146, rf: 122, head: -4 }], [0.25, { ra: 154, rf: 138, head: -4 }]),
      [0.4, { la: 148, lf: 140, ra: 30, head: 4 }], ...rep(3, [0.25, { la: 144, lf: 134, ra: 30, head: 4 }], [0.25, { la: 152, lf: 146, ra: 30, head: 4 }]),
      [0.5, { la: 150, lf: 128, ra: 150, rf: 128, head: 0 }], [0.7, { head: -6, headX: 0.5, bl: 0.5, br: 0.5 }], [0.4, {}]] },                                // the ends twirled; admired
    knee_crack: { only: "oldman", prop: "crack", small: true, frames: [[0.5, { squat: 0.35, la: 40, lf: -40, ra: 30, head: 10 }], [0.15, { squat: 0.4, la: 40, lf: -40, head: 12, eyes: 1, mouth: 0.5 }],
      [0.5, { squat: 0.2, la: 34, lf: -150, lean: -6, head: -10, mouth: 0.4 }], [0.8, { la: 34, lf: -150, lean: -4, head: -6, bk: 0.8 }], [0.4, {}]] },
    newspaper_shake: { only: "oldman", prop: "paper", ms: 120, calm: true, frames: [[0.6, GUS_PAPER], [2.0, { ...GUS_PAPER, head: 10 }],
      [0.12, { ...GUS_PAPER, la: 58, lf: -50, ra: 58, rf: -50, hop: 0.1 }], [0.12, { ...GUS_PAPER, la: 46, lf: -66, ra: 46, rf: -66 }], [0.12, { ...GUS_PAPER, la: 58, lf: -50, ra: 58, rf: -50 }],   // the shake
      [0.2, { ...GUS_PAPER, head: 6, mouth: 0.3, bk: 0.6 }], [2.0, { ...GUS_PAPER, head: 10, bk: 0.3 }], [0.5, { la: 40, lf: -70, ra: 40, rf: -70, head: 6 }], [0.4, {}]] },   // harrumph
    // ---- the puppy's: his toy stash (on the floor to his right: a bone, a squeaky duck), and his own things ----
    stash_dig: { only: "puppy", prop: "s_dig", ms: 80, frames: [[0.4, PUP_STASH], ...rep(6, [0.14, { ...PUP_STASH, la: 40, lf: -20, ra: 10, rf: 10 }], [0.14, { ...PUP_STASH, la: 72, lf: 10, ra: -10, rf: -10 }]),
      [0.3, { dx: -1.1, squat: 0.2, lean: -4, la: 120, ra: 120, hop: 0.5, head: -10, headX: -1, mouth: 0.9 }], [1.2, { dx: -0.6, la: 60, ra: 60, head: -8, headX: -1, mouth: 0.6 }],   // toys!
      [0.5, { ...PUP_STASH, la: 50, ra: 0 }], [0.8, { ...PUP_STASH, lean: -32, la: 50, ra: 0, head: 26 }], [0.4, {}]] },                                     // nosed back into a pile
    stash_bury: { only: "puppy", prop: "s_bury", ms: 90, frames: [[0.4, PUP_STASH], ...rep(5, [0.22, { ...PUP_STASH, la: 42, lf: -20, ra: 8, rf: 6 }], [0.22, { ...PUP_STASH, la: 68, lf: 10, ra: -8, rf: -10 }]),
      ...rep(3, [0.2, { ...PUP_STASH, la: 78, lf: 30 }], [0.2, { ...PUP_STASH, la: 48, lf: 0 }]), [0.4, { dx: -0.6, squat: 0.2, head: -6, headX: -0.6, mouth: 0.6, hop: 0.2 }], [0.4, {}]] },   // patted flat
    stash_squeak: { only: "puppy", prop: "s_squeak", ms: 90, frames: [[0.4, PUP_STASH], [0.4, { ...PUP_HOLD, head: 10 }],
      [0.15, { ...PUP_HOLD, la: 32, lf: -86, ra: 32, rf: -86, mouth: 0.3 }], [0.5, { ...PUP_HOLD, head: -18, hop: 0.15 }], [0.15, { ...PUP_HOLD, la: 32, lf: -86, ra: 32, rf: -86, mouth: 0.3 }], [0.5, { ...PUP_HOLD, head: 18, hop: 0.15 }],
      [0.15, { ...PUP_HOLD, la: 32, lf: -86, ra: 32, rf: -86, mouth: 0.3 }], [0.5, { ...PUP_HOLD, head: -20, hop: 0.2, mouth: 0.7 }], [0.5, PUP_STASH], [0.4, {}]] },   // squeak; a head tilt each time
    dig: { only: "puppy", prop: "dig", ms: 80, frames: [[0.4, PUP_DIG], ...rep(8, [0.13, { ...PUP_DIG, la: 30, lf: -10, ra: 64, rf: 20 }], [0.13, { ...PUP_DIG, la: 64, lf: 20, ra: 30, rf: -10 }]),
      [0.6, { ...PUP_DIG, head: 24, la: 40, ra: 40 }], [0.4, { la: 50, ra: 50, hop: 0.3, head: -6, headX: 1, mouth: 0.6 }], [0.4, {}]] },
    zoomies: { only: "puppy", prop: "zoom", ms: 60, frames: [...zoom(0, 3.2), ...zoom(3.2, -3.2), ...zoom(-3.2, 3.2), ...zoom(3.2, 0), ...rep(3, [0.16, { la: 44, ra: 44, hop: 0.2, mouth: 0.6 }], [0.16, { la: 40, ra: 40, mouth: 0.5 }]), [0.3, {}]] },
    howl: { only: "puppy", prop: "howl", ms: 110, frames: [[0.5, { ...sat, la: 25, ra: 25, head: -4 }], [0.5, { ...sat, la: 25, ra: 25, head: -22, mouth: 0.5 }], [2.4, { ...sat, la: 25, ra: 25, head: -26, mouth: 1 }],
      [0.3, { ...sat, la: 25, ra: 25, head: -10, mouth: 0.2 }], [2.0, { ...sat, la: 25, ra: 25, head: -26, mouth: 1 }], [0.5, { ...sat, la: 25, ra: 25, head: 6 }], [0.4, { squat: 0.35 }], [0.3, {}]] },
    sniff: { only: "puppy", prop: "sniff", ms: 100, frames: [[0.4, { ...PUP_SNIFF, lean: -18, headX: -1 }], ...trail(0, -2.2), [0.7, { ...PUP_SNIFF, dx: -2.2, lean: -18, head: 26, headX: -1 }],
      ...trail(-2.2, 2.2), [0.7, { ...PUP_SNIFF, dx: 2.2, lean: 18, head: 26, headX: 1 }], ...trail(2.2, 0), [0.4, { head: -4, mouth: 0.4 }], [0.3, {}]] },   // nose along the floor, there and back
    sneeze_snort: { only: "puppy", prop: "snort", small: true, frames: [[0.5, { head: -12, mouth: 0.3 }], [0.12, { head: 20, hop: 0.3, mouth: 1, lean: 6 }], [0.3, { head: 8 }], [0.12, { head: 20, hop: 0.3, mouth: 1 }], [0.35, { head: 6 }],
      [0.12, { headX: -1 }], [0.12, { headX: 1 }], [0.12, { headX: -1 }], [0.12, { headX: 1 }], [0.3, { mouth: 0.5 }], [0.3, {}]] },
    // ---- the robot's: Unit 2 (his little drone, hovering to his left), and his own things ----
    unit2_chase: { only: "robot", prop: "u2_chase", ms: 60, frames: [[0.4, { headX: 1 }], [1.0, { headX: -1, head: -8 }], [0.9, { headX: 1, head: -12 }],
      [0.15, { ra: 150, rf: 10, headX: 1, head: -12 }], [0.2, { ra: 70, rf: 20, headX: 1, lean: 6 }],                        // a swat (missed)
      [0.8, { headX: -1, head: -6 }], [0.15, { la: 150, lf: 10, headX: -1 }], [0.2, { la: 70, lf: 20, headX: -1, lean: -6 }],   // and the other way (missed)
      [0.9, { headX: 0.5, head: -14 }], [0.6, { ...akimbo, headX: 1, head: 4 }], [0.3, {}]] },
    unit2_dock: { only: "robot", prop: "u2_dock", ms: 80, frames: [[0.4, { headX: 1 }], [1.2, { headX: 0.5, head: -8 }], [0.3, { head: 0, squat: 0.08 }],
      [1.5, { head: 2, la: 14, ra: 14 }], [1.5, { head: -2, la: 14, ra: 14 }], [0.4, { headX: 0.5, head: -6 }], [1.0, { headX: 1 }], [0.3, {}]] },   // it lands on his head; he keeps very still
    unit2_repair: { only: "robot", prop: "u2_repair", ms: 80, frames: [[0.5, { la: 40, lf: -70, ra: 30, headX: 0.6 }], [0.4, { la: 40, lf: -70, ra: 40, rf: -60, head: 12 }],
      ...rep(6, [0.22, { la: 40, lf: -70, ra: 44, rf: -48, head: 12 }], [0.22, { la: 40, lf: -70, ra: 38, rf: -66, head: 12 }]),       // the screwdriver
      [0.5, { la: 40, lf: -70, ra: 40, rf: -60, head: 6, headX: 0.4 }], [0.4, { la: 70, lf: 20, ra: 30, head: -4 }], [0.8, { headX: 1, head: -2 }], [0.3, {}]] },   // it blinks on; off it goes
    unit2_scan: { only: "robot", prop: "u2_scan", ms: 80, frames: [[0.4, { headX: 1 }], [2.0, { headX: 1, head: -4 }], [2.0, { headX: 1, head: 2 }],
      [0.4, { headX: 1, ra: 80, rf: 95, hop: 0.1 }], [0.8, { headX: 1, ra: 80, rf: 95 }], [0.3, {}]] },                                               // each scans the other: compatible
    chess: { only: "robot", prop: "chess", ms: 100, calm: true, frames: [[0.6, { head: 14 }], [1.2, { head: 16, ra: 30, rf: 150, bk: 0.4 }],
      [0.5, { head: 14, ra: 26, rf: -50 }], [0.6, { head: 14, ra: 30, rf: -58 }], [0.4, { head: 12 }],                                                 // his move
      [0.4, { head: 6, headX: -1 }], [1.4, { head: 16, la: 30, lf: 150, headX: -0.6, bk: 0.6 }],
      [0.5, { head: 14, la: 26, lf: -50, headX: -0.6 }], [0.6, { head: 14, la: 30, lf: -58, headX: -0.6 }], [0.4, { head: 12 }],                       // and his opponent's (also him)
      [0.8, { head: 10, headX: 1, bl: 0.6, br: 0.6, mouth: 0.3 }], [0.3, {}]] },
    binary_poem: { only: "robot", prop: "poem", ms: 100, calm: true, frames: [[0.5, { head: 14 }], [3.0, { head: 16 }], [0.5, { la: 50, lf: 40, head: 10 }], [0.5, { la: 100, lf: 40, head: -2 }],
      ...rep(3, [0.35, { la: 102, lf: 38, head: -4, mouth: 0.45 }], [0.35, { la: 100, lf: 40, head: -4, mouth: 0.1 }]),                               // reads it out
      [0.6, { la: 100, lf: 40, ra: 50, rf: -110, head: -8 }], [0.4, {}]] },                                                                             // moved by it
    screw_sort: { only: "robot", prop: "screws", ms: 90, calm: true, frames: [[0.5, BOT_SORT], ...rep(6, [0.35, { ...BOT_SORT, ra: 24, rf: -12 }], [0.35, { ...BOT_SORT, ra: 36, rf: 6 }]),
      [0.6, { squat: 0.4, head: 10, headX: 0.8 }], [0.3, {}]] },
    chrome_polish: { only: "robot", prop: "chrome", ms: 90, calm: true, frames: [[0.4, { ra: 40, rf: -100, head: 12 }], ...rep(5, [0.2, { ra: 44, rf: -108, head: 12 }], [0.2, { ra: 36, rf: -92, head: 12 }]),
      [0.4, { la: 34, lf: -118, ra: 44, rf: -112, head: 10, headX: -0.4 }], ...rep(4, [0.2, { la: 34, lf: -118, ra: 50, rf: -104, head: 10, headX: -0.4 }], [0.2, { la: 34, lf: -118, ra: 38, rf: -122, head: 10, headX: -0.4 }]),
      [0.4, { ra: 150, rf: 70, head: 6 }], ...rep(3, [0.2, { ra: 152, rf: 76, head: 6 }], [0.2, { ra: 148, rf: 64, head: 6 }]), [0.8, { head: -4, mouth: 0.2 }], [0.3, {}]] },   // chest, arm, head: gleaming
    antenna_tune: { only: "robot", prop: "antenna", ms: 90, frames: [[0.4, { ra: 160, rf: 40, head: 4 }], ...rep(4, [0.3, { ra: 162, rf: 46, head: 4 }], [0.3, { ra: 158, rf: 34, head: 4 }]),
      [0.4, { ra: 160, rf: 40, head: -4, bk: 0.5 }], ...rep(3, [0.3, { ra: 163, rf: 46, head: -4 }], [0.3, { ra: 157, rf: 32, head: -4 }]), [0.5, { ra: 80, rf: 95, hop: 0.1, head: -4 }], [0.8, { ra: 80, rf: 95, head: -6 }], [0.3, {}]] },
    defrag: { only: "robot", prop: "defrag", ms: 70, frames: [[0.3, { head: 4 }], ...[...Array(16)].flatMap((_, i) => [[0.12, { head: 6 - (i % 3) * 4, la: 22 + (i % 4) * 5, ra: 8, lean: 2, headX: (i % 5 - 2) * 0.2 }], [0.1, { head: -5, la: 8, ra: 24 + (i % 3) * 6, lean: -2 }]]),
      [0.25, { hop: 0.2, la: 50, ra: 50 }], [0.6, { head: -4, mouth: 0.2 }], [0.3, {}]] },                                                              // twitching while his insides are put in order
    // ---- charging (Stick.charging plays the figure's own one, over and over; each starts and ends at rest) ----
    charge_woman: { only: "woman", hidden: true, prop: "c_straw", ms: 110, calm: true, frames: [[0.5, { la: 120, lf: 120, head: -4 }], [1.5, { la: 120, lf: 120, head: -6, eyes: 0.3 }],
      [0.5, { la: 40, lf: 30, head: 2 }], [0.8, { la: 40, lf: 30, head: 6, mouth: 0.2, headX: -0.4 }], [0.5, { la: 120, lf: 120, head: -4 }], [1.8, { la: 120, lf: 120, head: -6, eyes: 0.3 }],
      [0.5, { la: 40, lf: 30, lean: 2, head: 4, mouth: 0.15 }], [0.8, { la: 30, head: 2, headX: -0.5, br: 0.4 }], [0.3, {}]] },                        // sips through her straw, clipped to the cable
    charge_oldman: { only: "oldman", hidden: true, prop: "c_tea", ms: 120, calm: true, frames: [[0.6, { la: 40, lf: -70, head: 6 }], [0.5, { la: 150, lf: 130, head: -6 }], [1.2, { la: 150, lf: 130, head: -8, eyes: 0.3 }],
      [0.5, { la: 40, lf: -70, head: -4 }], [1.2, { la: 40, lf: -70, head: -10, eyes: 1, mouth: 0.35, lean: -2 }], [0.5, { la: 150, lf: 130, head: -6 }], [1.2, { la: 150, lf: 130, head: -8, eyes: 0.3 }],
      [0.5, { la: 40, lf: -70, head: 4 }], [1.0, { la: 40, lf: -70, head: 8, mouth: 0.2 }], [0.4, {}]] },                                             // tea, off the mains: a sip, a sigh
    charge_puppy: { only: "puppy", hidden: true, prop: "c_bone", ms: 110, frames: [[0.5, { ...sat, la: 44, lf: 148, ra: 44, rf: 148, head: 10 }],
      ...rep(6, [0.4, { ...sat, la: 48, lf: 150, ra: 48, rf: 150, head: 12, mouth: 0.45 }], [0.4, { ...sat, la: 44, lf: 148, ra: 44, rf: 148, head: 10, mouth: 0.05 }]),
      [0.4, { ...sat, la: 40, lf: 60, ra: 40, rf: 60, head: -4, headX: -0.6 }], [0.8, { ...sat, la: 44, lf: 148, ra: 44, rf: 148, head: 10, mouth: 0.3 }], [0.4, { squat: 0.35 }], [0.3, {}]] },   // a bone, and the cable for a leash
    charge_robot: { only: "robot", hidden: true, prop: "c_plug", ms: 140, calm: true, frames: [[0.5, { head: 4 }], [0.15, { hop: 0.15, la: 30, ra: 30, mouth: 0.3 }],
      ...rep(3, [1.0, { lean: 2, head: 6, la: 14, ra: 14, mouth: 0.12 }], [1.0, { lean: -2, head: 4, la: 14, ra: 14 }]), [0.6, { head: -2, mouth: 0.2 }], [0.3, {}]] },   // plugged in at the back: a satisfied hum
    // a jolt to the phone, and being tapped
    stumble: { hidden: true, frames: [[0.12, { la: 110, ra: 95, lean: 9, lfl: 0.5 }], [0.2, { la: 95, ra: 112, lean: -8, rfl: 0.5 }], [0.25, { la: 80, ra: 80, lean: 4 }], [0.3, {}]] },
    giggle: { hidden: true, frames: [...rep(3, [0.12, { hop: 0.2, la: 45, ra: 45, head: 6 }], [0.12, { la: 40, ra: 40, head: -6 }]), [0.3, {}]] }
  };
  for (const [k, frames] of Object.entries(IDLE)) ACTS[k] = ACTS[k] || { frames, small: /yawn|look_around|watch|scuff|sway|tap_foot/.test(k) };
  // what's drawn with her: (the canvas, where her hands, head and feet are, seconds since she started)
  const PROPS = {
    // ---- her hobbies ----
    sigil(c, J, s) { const pts = S.sigilShape || DEF_SIGIL, k = Math.min(1, s / 3.2), u = J.u, cx = J.head.x + u * 2.2, cy = J.head.y - u * 1.4, R = u * 1.25;
      c.save(); c.strokeStyle = "#b98cff"; c.shadowColor = "#b98cff"; c.shadowBlur = u * (s > 3.7 && s < 5.4 ? 0.9 + 0.6 * Math.sin(s * 12) : 0.5); c.lineWidth = Math.max(1, u * 0.07);
      c.globalAlpha = s > 5.6 ? Math.max(0, 1 - (s - 5.6) / 0.6) : 1; const n = Math.max(2, Math.ceil(pts.length * k));
      c.beginPath(); c.arc(cx + pts[0][0] * R, cy + pts[0][1] * R, u * 0.12, 0, TAU); c.stroke();
      c.beginPath(); c.moveTo(cx + pts[0][0] * R, cy + pts[0][1] * R); for (let i = 1; i < n; i++) c.lineTo(cx + pts[i][0] * R, cy + pts[i][1] * R); c.stroke();
      c.restore(); },
    score(c, J, s) { const u = J.u, x = (J.lh.x + J.rh.x) / 2, y = Math.max(J.lh.y, J.rh.y) - u * 0.2;
      J.line({ x: x - u * 0.6, y: y - u * 0.45 }, { x: x + u * 0.6, y: y - u * 0.45 }, { x: x + u * 0.6, y: y + u * 0.35 }, { x: x - u * 0.6, y: y + u * 0.35 }, { x: x - u * 0.6, y: y - u * 0.45 });
      const k = Math.min(6, Math.floor(s / 0.55)); for (let i = 0; i < k; i++) J.dot(x - u * 0.45 + i * u * 0.18, y - u * 0.25 + ((i * 37) % 5) * u * 0.08, u * 0.045);
      if (s > 4.2 && s < 7.2) PROPS.notes(c, J, s); },
    cards(c, J, s) { const u = J.u, card = (x, y, face) => { J.line({ x: x - u * 0.24, y: y - u * 0.36 }, { x: x + u * 0.24, y: y - u * 0.36 }, { x: x + u * 0.24, y: y + u * 0.36 }, { x: x - u * 0.24, y: y + u * 0.36 }, { x: x - u * 0.24, y: y - u * 0.36 });
        if (face) { c.font = `${Math.round(u * 0.42)}px system-ui, sans-serif`; c.fillText(face, x, y + u * 0.15); } };
      for (let i = 0; i < 3; i++) card(J.lh.x + i * u * 0.05, J.lh.y - u * 0.1 - i * u * 0.05, "");
      if (s > 2.2) card(J.rh.x, J.rh.y - u * 0.3, S.tarotFace || "★"); },
    emf(c, J, s) { const u = J.u, x = J.rh.x, y = J.rh.y - u * 0.1;
      J.line({ x: x - u * 0.22, y: y + u * 0.45 }, { x: x - u * 0.22, y: y - u * 0.35 }, { x: x + u * 0.22, y: y - u * 0.35 }, { x: x + u * 0.22, y: y + u * 0.45 }, { x: x - u * 0.22, y: y + u * 0.45 });
      const lit = Math.max(1, Math.round(2 + 2 * Math.sin(s * 3.1) * Math.sin(s * 1.7) + (S.emfSpike && performance.now() - S.emfSpike < 1500 ? 3 : 0)));
      for (let i = 0; i < 5; i++) { c.globalAlpha = i < lit ? 1 : 0.2; c.fillStyle = i < 2 ? "#5f5" : i < 4 ? "#fd4" : "#f44"; J.dot(x, y + u * 0.3 - i * u * 0.13, u * 0.05); }
      c.globalAlpha = 1; c.fillStyle = J.ink; },
    cloth(c, J, s) { const u = J.u, x = J.rh.x, y = J.rh.y + u * 0.1; J.line({ x: x - u * 0.25, y: y - u * 0.1 }, { x: x + u * 0.25, y: y - u * 0.05 }, { x: x + u * 0.15, y: y + u * 0.2 }, { x: x - u * 0.2, y: y + u * 0.18 }, { x: x - u * 0.25, y: y - u * 0.1 });
      if (Math.sin(s * 9) > 0.6) { c.globalAlpha = 0.5; J.dot(x + u * 0.4, y - u * 0.3, u * 0.04); J.dot(x + u * 0.55, y - u * 0.1, u * 0.03); c.globalAlpha = 1; } },     // a little dust flying
    azazel(c, J, s) { if (s > 0.5 && s < 4.1) drawAsisel(c, J.rh.x, J.rh.y - J.u * 0.25, J.u * 0.75, J.line, false); },
    // ---- Asisel, carried about (the floor one isn't drawn while she has him: AZ_CARRY) ----
    az_leash(c, J, s) {
      const u = J.u, st = PROPS.az_leash, home = J.cx0 + u * 2.6, T = st.T || 1e9;
      if (s < st.s || st.x == null) { st.x = home; st.hx = J.rh.x; st.dir = -1; }
      const dt = Math.max(0, Math.min(0.1, s - (st.s || 0))); st.s = s;
      const v = J.rh.x - st.hx; st.hx = J.rh.x; if (Math.abs(v) > u * 0.01) st.dir = Math.sign(v);
      const want = s < 0.9 ? home : s > T - 0.9 ? home : J.rh.x - st.dir * u * 1.9, was = st.x;
      st.x += (want - st.x) * (1 - Math.exp(-dt * 3.2));
      const moving = Math.abs(st.x - was) > u * 0.004, y = J.ground - (moving ? Math.abs(Math.sin(s * 14)) * u * 0.05 : 0);
      azFelt(c, J); drawAsisel(c, st.x, y, u * 0.75, J.line, false);
      if (s > 0.5) { const tx = st.x, ty = y - u * 0.75; c.beginPath(); c.moveTo(J.rh.x, J.rh.y); c.quadraticCurveTo((J.rh.x + tx) / 2, Math.max(J.rh.y, ty) + u * 0.5, tx, ty); c.stroke(); J.dot(tx, ty, u * 0.06); }
      if (moving) { c.globalAlpha = 0.45; for (let i = 0; i < 3; i++) J.dot(st.x + st.dir * -u * (0.7 + i * 0.25), J.ground - u * (0.08 + ((s * 7 + i) % 1) * 0.25), u * 0.04); c.globalAlpha = 1; }
    },
    az_zoom(c, J, s) {
      const w = Math.sin(s * 2.1) * 0.12, keys = [[0, "floor", 0.75], [0.5, "rh", 0.75, 0, -0.55], [1.2, "both", 0.75, 0, -0.35], [1.8, "cam", 5.6, w, 0], [4.4, "cam", 6.2, w, 0.15], [5.0, "both", 0.75, 0, -0.35], [5.7, "rh", 0.75, 0, -0.55], [5.75, "floor", 0.75]];
      const p = azPath(c, J, s, keys);
      if (p.sc > J.u * 2) { const r = p.sc * 0.8; c.save(); c.lineWidth *= 2; for (const sd of [-1, 1]) { c.beginPath(); c.arc(p.x + sd * r * 0.98, p.y + r * 0.25, p.sc * 0.13, sd < 0 ? -0.6 : Math.PI - 0.6 + 1.2, sd < 0 ? 1.4 : Math.PI + 0.6 + 1.2 - 2); c.stroke(); } c.restore(); }   // her thumbs at his sides
    },
    az_present(c, J, s) {
      const p = azPath(c, J, s, [[0, "floor", 0.75], [0.5, "rh", 0.75, 0, -0.55], [1.1, "both", 0.75, 0, -0.55], [3.3, "both", 0.75, 0, -0.6], [3.8, "both", 0.75, 0, -0.55], [4.4, "rh", 0.75, 0, -0.55], [4.45, "floor", 0.75]]);
      if (s > 1.3 && s < 3.4) { c.save(); c.globalAlpha = 0.35 + 0.35 * Math.sin(s * 6); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + s * 0.4, r0 = p.sc * 1.0, r1 = p.sc * 1.5; J.line({ x: p.x + Math.cos(a) * r0, y: p.y + Math.sin(a) * r0 }, { x: p.x + Math.cos(a) * r1, y: p.y + Math.sin(a) * r1 }); } c.restore(); }
    },
    az_tour(c, J, s) { azPath(c, J, s, [[0, "floor", 0.75], [0.5, "rh", 0.75, 0, -0.55], [4.3, "rh", 0.75, 0, -0.55], [4.9, "rh", 0.75, 0, -0.55], [4.95, "floor", 0.75]]); },
    az_balance(c, J, s) { azPath(c, J, s, [[0, "floor", 0.75], [0.5, "rh", 0.75, 0, -0.55], [1.1, "head", 0.75, 0, -0.45], [3.0, "head", 0.75, 0, -0.45], [3.3, "both", 0.75, 0, -0.5], [3.9, "rh", 0.75, 0, -0.55], [4.5, "rh", 0.75, 0, -0.55], [4.55, "floor", 0.75]]); },
    // ---- with him, where he sits ----
    az_cards(c, J, s) { const u = J.u, x0 = J.cx0 + u * 1.25, y = J.ground - u * 0.3, faces = ["☽", S.tarotFace || "★", "⚡"];
      c.font = `${Math.round(u * 0.3)}px system-ui, sans-serif`;
      for (let i = 0; i < 3; i++) { if (s < 0.9 + i * 1.0) break; const x = x0 + i * u * 0.5; J.line({ x: x - u * 0.17, y: y - u * 0.26 }, { x: x + u * 0.17, y: y - u * 0.26 }, { x: x + u * 0.17, y: y + u * 0.26 }, { x: x - u * 0.17, y: y + u * 0.26 }, { x: x - u * 0.17, y: y - u * 0.26 }); if (s > 3.6) c.fillText(faces[i], x, y + u * 0.1); } },
    az_chalk(c, J, s) { const u = J.u, x = J.cx0 + u * 2.6, y = J.ground - u * 0.06, k = Math.min(1, Math.max(0, (s - 0.5) / 4.0));
      c.save(); c.strokeStyle = "#e8e8e8"; c.globalAlpha = 0.8; c.lineWidth = Math.max(1, u * 0.04);
      c.beginPath(); c.ellipse(x, y, u * 1.05, u * 0.2, 0, Math.PI * 0.5, Math.PI * 0.5 + k * Math.PI * 2); c.stroke();
      for (let i = 0; i < 5; i++) if (k > 0.2 + i * 0.16) { const a = i * 1.26 + 0.6; J.line({ x: x + Math.cos(a) * u * 1.05, y: y + Math.sin(a) * u * 0.2 - u * 0.08 }, { x: x + Math.cos(a) * u * 1.05, y: y + Math.sin(a) * u * 0.2 + u * 0.08 }); }
      c.restore(); },
    az_emf(c, J, s) { if (s > 1.95 && !PROPS.az_emf.hit) { PROPS.az_emf.hit = true; S.emfSpike = performance.now(); } if (s < 0.2) PROPS.az_emf.hit = false; PROPS.emf(c, J, s); },
    az_pebbles(c, J, s) { const u = J.u, x = J.cx0 + u * 1.55, n = Math.min(12, Math.floor(Math.max(0, s - 0.5) / 0.6) + 1), at = [[0, 0], [0.18, 0], [-0.18, 0], [0.09, -0.13], [-0.09, -0.13], [0.27, 0.0], [-0.27, 0], [0, -0.25], [0.18, -0.13], [-0.18, -0.13], [0.09, -0.36], [-0.09, -0.36]];
      for (let i = 0; i < n; i++) J.dot(x + at[i][0] * u, J.ground - u * 0.08 + at[i][1] * u, u * 0.08);
      if (Math.floor(s / 0.6) % 2 === 0 && s > 0.5 && s < 7.6) J.dot(J.rh.x, J.rh.y + u * 0.1, u * 0.08); },

    // ---- the old man's (Herbert himself is drawn on the floor by drawPets; these are what's in his hands) ----
    h_water(c, J, s) { const u = J.u, tip = seg(s, 0.6, 1.1) - seg(s, 4.3, 4.8), h = J.lh, a = -tip * 0.85, cs = Math.cos(a), sn = Math.sin(a);
      const P = (px, py) => ({ x: h.x + (px * cs - py * sn) * u, y: h.y + (px * sn + py * cs) * u });    // (the can's own frame: its handle in his hand, tipping about it)
      gusCane(c, J); c.save(); tint(c, "#9aa6b2");
      c.beginPath(); const b = [P(-0.42, 0.2), P(0.42, 0.2), P(0.36, 0.9), P(-0.36, 0.9)]; c.moveTo(b[0].x, b[0].y); for (const q of b) c.lineTo(q.x, q.y); c.closePath(); c.fillStyle = "#000"; c.fill(); c.stroke();
      J.line(P(-0.3, 0.2), P(-0.2, -0.05), P(0.2, -0.05), P(0.3, 0.2));                                     // the handle
      const sp = P(-1.05, 0.05); J.line(P(-0.38, 0.62), sp); J.line(P(-0.4, 0.42), P(-0.98, -0.02)); J.ring(sp.x, sp.y, u * 0.09); c.restore();
      if (tip > 0.5) { const top = J.ground - u * 1.95; for (let i = 0; i < 6; i++) { const ph = (s * 1.8 + i / 6) % 1, y = sp.y + ph * (top - sp.y + u * 0.6); if (y > sp.y) { c.globalAlpha = 0.8; J.line({ x: sp.x - u * 0.1 + i % 2 * u * 0.12, y }, { x: sp.x - u * 0.1 + i % 2 * u * 0.12, y: y + u * 0.18 }); } } c.globalAlpha = 1; } },
    h_talk(c, J, s) { gusCane(c, J); const u = J.u;
      if (s > 0.6 && s < 3.4 && Math.floor((s - 0.6) / 0.35) % 2 === 0) { const x = J.head.x - J.hr * 1.3, y = J.head.y + J.hr * 0.35; c.globalAlpha = 0.8;   // grumbling: a scribble of it
        J.line({ x, y }, { x: x - u * 0.15, y: y - u * 0.18 }, { x: x - u * 0.3, y }, { x: x - u * 0.45, y: y - u * 0.18 }, { x: x - u * 0.6, y }); c.globalAlpha = 1; } },
    h_prick(c, J, s) { gusCane(c, J); const u = J.u, h = J.lh;
      if (s > 1.3 && s < 1.9) { c.save(); c.font = `bold ${Math.round(u * 0.9)}px system-ui, sans-serif`; c.fillText("!", h.x - u * 0.5, h.y - u * 0.4); c.restore();
        for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; J.line({ x: h.x + Math.cos(a) * u * 0.3, y: h.y + Math.sin(a) * u * 0.3 }, { x: h.x + Math.cos(a) * u * 0.5, y: h.y + Math.sin(a) * u * 0.5 }); } }
      if (s > 1.42 && s < 2.46) { c.globalAlpha = 0.6; for (const sd of [-1, 1]) { c.beginPath(); c.arc(h.x, h.y, u * 0.55, sd < 0 ? Math.PI * 0.8 : -Math.PI * 0.2, sd < 0 ? Math.PI * 1.1 : Math.PI * 0.1); c.stroke(); } c.globalAlpha = 1; } },   // shaking it out
    h_turn(c, J, s) { gusCane(c, J); const u = J.u, k = Math.min(seg(s, 0, 0.6), 1 - seg(s, 5.6, 6.4)), x = J.cx0 - u * 6.6, y = J.ground - u * 5.8;     // the light, from the window
      c.save(); tint(c, "#ffe9a8"); c.globalAlpha = 0.35 * k; for (let i = 0; i < 4; i++) J.line({ x: x + i * u * 0.35, y }, { x: J.cx0 + PET_AT.oldman * u - u * 0.9 + i * u * 0.5, y: J.ground - u * 1.6 }); c.restore(); c.globalAlpha = 1; },
    crossword(c, J, s) { const u = J.u, h = J.lh, x = h.x + u * 0.55, y = h.y - u * 0.45, n = Math.floor(seg(s, 0.6, 2.4) * 6) + Math.floor(seg(s, 5.2, 7.0) * 6);
      gusCane(c, J, "lean");
      c.beginPath(); c.rect(x - u * 0.7, y - u * 0.55, u * 1.4, u * 1.1); c.fillStyle = "#000"; c.fill(); c.stroke();          // the folded paper, and its grid
      const g = u * 0.2, gx = x - g * 2, gy = y - g * 2.2;
      c.save(); c.lineWidth *= 0.6; for (let i = 0; i <= 4; i++) { J.line({ x: gx + i * g, y: gy }, { x: gx + i * g, y: gy + 4 * g }); J.line({ x: gx, y: gy + i * g }, { x: gx + 4 * g, y: gy + i * g }); } c.restore();
      for (const [i, j] of [[1, 0], [3, 2], [0, 3]]) c.fillRect(gx + i * g, gy + j * g, g, g);                                // (the black squares)
      for (let q = 0; q < n; q++) J.dot(gx + ((q * 3) % 4 + 0.5) * g, gy + (Math.floor(q / 4) % 4 + 0.5) * g, u * 0.035);      // his letters
      const r = J.rh; J.line({ x: r.x - u * 0.05, y: r.y + u * 0.1 }, { x: r.x + u * 0.25, y: r.y - u * 0.5 });                  // the pencil
      if (s > 2.9 && s < 4.9) { c.save(); c.font = `${Math.round(u * 0.8)}px system-ui, sans-serif`; c.globalAlpha = 0.8; c.fillText("?", J.head.x + J.hr * 1.4, J.head.y - J.hr * 1.0); c.restore(); }
      else if (s > 4.9 && s < 5.5) { c.save(); c.font = `bold ${Math.round(u * 0.8)}px system-ui, sans-serif`; c.fillText("!", J.head.x + J.hr * 1.4, J.head.y - J.hr * 1.0); c.restore(); } },
    whittle(c, J, s) { const u = J.u, h = J.lh, r = J.rh, done = Math.min(7, Math.floor(Math.max(0, s - 0.7 + 0.15) / 0.6)), len = u * (1.5 - done * 0.06), up = s > 4.9 && s < 6.6;
      gusCane(c, J, "floor");
      const d = up ? { x: 0.35, y: -1 } : { x: 1, y: -0.35 }, n = Math.hypot(d.x, d.y), e = { x: h.x + d.x / n * len, y: h.y + d.y / n * len };   // the stick, getting a point
      J.line({ x: h.x - d.x / n * u * 0.15, y: h.y - d.y / n * u * 0.15 }, e); J.line({ x: e.x - d.y / n * u * 0.06, y: e.y + d.x / n * u * 0.06 }, { x: e.x + d.x / n * u * 0.2, y: e.y + d.y / n * u * 0.2 });
      if (!up && s < 6.6) { J.line({ x: r.x - r.dx * u * 0.1, y: r.y - r.dy * u * 0.1 }, { x: r.x + r.dx * u * 0.25, y: r.y + r.dy * u * 0.25 }); c.save(); c.lineWidth *= 0.7; J.line({ x: r.x + r.dx * u * 0.25, y: r.y + r.dy * u * 0.25 }, { x: r.x + r.dx * u * 0.85 - r.dy * u * 0.08, y: r.y + r.dy * u * 0.85 + r.dx * u * 0.08 }); c.restore(); }
      const px = J.cx + u * 0.9, py = J.ground;                                                               // shavings: curling off, into a little heap
      for (let i = 0; i < 7; i++) { const t0 = 0.7 + i * 0.6 + 0.5, k = (s - t0) / 0.8; if (k < 0) break; const fx = px + rnd(i + 2) * u * 0.6 - u * 0.3, sx = lerp(h.x + u * 0.6, fx, Math.min(1, k)), sy = k < 1 ? lerp(h.y, py - u * 0.08, k * k) + Math.sin(k * 9) * u * 0.05 : py - u * 0.08 - rnd(i + 7) * u * 0.08;
        c.beginPath(); c.arc(sx, sy, u * 0.12, 0.3, Math.PI * 1.6); c.stroke(); } },
    radio(c, J, s) { const u = J.u, x = J.lh.x + u * 0.7, y = J.lh.y - u * 0.5, w = u * 1.7, h = u * 1.05;           // an old valve radio: a grille, a dial, a knob
      gusCane(c, J, "lean"); c.save(); tint(c, "#c9a46a");
      c.beginPath(); c.moveTo(x - w / 2, y + h / 2); c.lineTo(x - w / 2, y - h * 0.2); c.quadraticCurveTo(x - w / 2, y - h / 2, x, y - h / 2); c.quadraticCurveTo(x + w / 2, y - h / 2, x + w / 2, y - h * 0.2); c.lineTo(x + w / 2, y + h / 2); c.closePath(); c.fillStyle = "#000"; c.fill(); c.stroke();
      J.ring(x - w * 0.2, y + h * 0.05, h * 0.28); for (const k of [-0.15, 0, 0.15]) J.line({ x: x - w * 0.2 - h * 0.22, y: y + h * (0.05 + k) }, { x: x - w * 0.2 + h * 0.22, y: y + h * (0.05 + k) });
      c.strokeRect(x + w * 0.05, y - h * 0.12, w * 0.32, h * 0.22); const nd = x + w * 0.07 + w * 0.28 * seg(s, 0.6, 3.0); J.line({ x: nd, y: y - h * 0.1 }, { x: nd, y: y + h * 0.08 });
      J.ringFill(x + w * 0.3, y + h * 0.3, u * 0.12); c.restore();
      const ox = x - w / 2 - u * 0.6, oy = y - h * 0.2;
      if (s > 0.6 && s < 3.0) { c.globalAlpha = 0.7; for (let i = 0; i < 3; i++) { const yy = oy - i * u * 0.35 - (s * 2 % 1) * u * 0.2, f = Math.floor(s * 9 + i); J.line({ x: ox - u * 0.4, y: yy }, { x: ox - u * 0.2, y: yy - u * 0.15 * (f % 2 ? 1 : -1) }, { x: ox, y: yy }, { x: ox + u * 0.2, y: yy + u * 0.15 * (f % 2 ? 1 : -1) }, { x: ox + u * 0.4, y: yy }); } c.globalAlpha = 1; }   // static
      else if (s > 3.4 && s < 7.6) { c.font = `${Math.round(u * 0.75)}px system-ui, sans-serif`; for (let i = 0; i < 3; i++) { const ph = ((s - 3.4) / 2.2 + i / 3) % 1; c.globalAlpha = 1 - ph; c.fillText(i % 2 ? "♪" : "♫", ox - u * 0.5 + Math.sin(ph * 6 + i) * u * 0.3, oy - ph * u * 2.2); } c.globalAlpha = 1; } },
    specs(c, J, s) { const u = J.u, r = J.rh; gusCane(c, J, "lean");
      if (s < 0.6) { c.globalAlpha = 0.6 * (1 - s / 0.6); for (let i = 0; i < 2; i++) J.ring(J.head.x - J.hr * 0.2 + i * J.hr * 0.4, J.head.y - J.hr * 0.1 - s * u * 0.6, u * (0.15 + s * 0.3)); c.globalAlpha = 1; }   // a huff on them
      if (s > 0.4 && s < 3.0) { c.beginPath(); c.moveTo(r.x - u * 0.3, r.y - u * 0.15); c.lineTo(r.x + u * 0.2, r.y - u * 0.3); c.lineTo(r.x + u * 0.32, r.y + u * 0.2); c.lineTo(r.x - u * 0.1, r.y + u * 0.42); c.closePath(); c.fillStyle = "#000"; c.fill(); c.stroke(); c.fillStyle = J.ink; }   // the cloth
      if (s > 0.9 && s < 3.0) { const gx = r.x - u * 0.1, gy = r.y + u * 0.32; c.save(); c.lineWidth = Math.max(1, u * 0.06); for (const sd of [-1, 1]) { c.beginPath(); c.arc(gx + sd * u * 0.2, gy, u * 0.15, 0, Math.PI * 2); c.fillStyle = "#000"; c.fill(); c.stroke(); } J.line({ x: gx - u * 0.05, y: gy }, { x: gx + u * 0.05, y: gy }); c.fillStyle = J.ink; c.restore(); }   // the glasses, off and in his hand under the cloth
      if (s > 3.0 && s < 3.9) for (const sd of [-1, 1]) { const x = J.head.x + sd * J.hr * 0.38 + J.hr * 0.12, y = J.head.y - J.hr * 0.3, k = u * 0.16 * Math.sin((s - 3.0) / 0.9 * Math.PI); J.line({ x: x - k, y }, { x: x + k, y }); J.line({ x, y: y - k }, { x, y: y + k }); } },   // a gleam
    comb(c, J, s) { gusCane(c, J, "lean"); const u = J.u, h = s < 2.0 ? J.rh : s < 3.9 ? J.lh : null; if (!h) { if (s > 4.4 && s < 5.1) { const k = u * 0.18; J.line({ x: J.head.x - J.hr * 0.7 - k, y: J.head.y + J.hr * 0.4 }, { x: J.head.x - J.hr * 0.7 + k, y: J.head.y + J.hr * 0.4 }); J.line({ x: J.head.x - J.hr * 0.7, y: J.head.y + J.hr * 0.4 - k }, { x: J.head.x - J.hr * 0.7, y: J.head.y + J.hr * 0.4 + k }); } return; }
      const sd = h === J.rh ? -1 : 1; J.line({ x: h.x, y: h.y - u * 0.05 }, { x: h.x + sd * u * 0.55, y: h.y - u * 0.05 }); for (let i = 0; i < 6; i++) J.line({ x: h.x + sd * u * (0.08 + i * 0.09), y: h.y - u * 0.05 }, { x: h.x + sd * u * (0.08 + i * 0.09), y: h.y + u * 0.1 }); },
    crack(c, J, s) { if (s < 0.5 || s > 0.95) return; const u = J.u; c.save(); c.font = `bold ${Math.round(u * 0.5)}px system-ui, sans-serif`; tint(c, "#ffe14d");
      for (const [i, a] of J.ank.entries()) { const kx = (J.hip.x + a.x) / 2 + (i ? 1 : -1) * u * 0.9, ky = (J.hip.y + a.y) / 2; J.line({ x: kx - u * 0.2, y: ky - u * 0.2 }, { x: kx, y: ky - u * 0.05 }, { x: kx - u * 0.1, y: ky + u * 0.05 }, { x: kx + u * 0.15, y: ky + u * 0.25 }); }
      c.fillText("crk", J.cx + u * 2.0, J.hip.y + u * 0.6); c.restore(); },
    paper(c, J, s) { if (s < 0.3 || s > 5.3) return; const u = J.u, l = J.lh, r = J.rh, top = Math.min(l.y, r.y) - u * 1.9, bot = Math.max(l.y, r.y) + u * 0.4, x0 = Math.min(l.x, r.x) - u * 0.4, x1 = Math.max(l.x, r.x) + u * 0.4;
      gusCane(c, J, "lean");
      c.beginPath(); c.rect(x0, top, x1 - x0, bot - top); c.fillStyle = "#000"; c.fill(); c.stroke(); J.line({ x: (x0 + x1) / 2, y: top }, { x: (x0 + x1) / 2, y: bot });   // a broadsheet, with a fold down the middle
      c.save(); c.lineWidth *= 2; J.line({ x: x0 + u * 0.25, y: top + u * 0.35 }, { x: (x0 + x1) / 2 - u * 0.25, y: top + u * 0.35 }); c.restore();
      c.save(); c.lineWidth *= 0.6; c.globalAlpha = 0.7; for (const [a, b] of [[x0 + u * 0.25, (x0 + x1) / 2 - u * 0.2], [(x0 + x1) / 2 + u * 0.2, x1 - u * 0.25]]) for (let i = 0; i < 5; i++) { const y = top + u * (0.7 + i * 0.32); if (y < bot - u * 0.15) J.line({ x: a, y }, { x: b - (i % 3) * u * 0.15, y }); } c.restore();
      if (s > 2.6 && s < 3.0) { c.globalAlpha = 0.7; for (const [x, sd] of [[x0, -1], [x1, 1]]) for (let i = 0; i < 2; i++) J.line({ x: x + sd * u * (0.15 + i * 0.15), y: top + u * 0.2 }, { x: x + sd * u * (0.3 + i * 0.15), y: top + u * 0.45 }); c.globalAlpha = 1; }   // the rattle
      if (s > 2.96 && s < 3.5) { c.save(); c.globalAlpha = 1 - seg(s, 2.96, 3.5); c.font = `italic ${Math.round(u * 0.5)}px system-ui, sans-serif`; c.fillText("hmph", (x0 + x1) / 2, top - u * 0.4); c.restore(); } },
    c_tea(c, J, s) { const u = J.u, h = J.lh, x = h.x, up = h.y < J.head.y + J.hr * 2.2, y = h.y + (up ? u * 0.3 : -u * 0.15), sip = (s > 1.1 && s < 2.3) || (s > 4.5 && s < 5.7);   // a teacup on the end of a cable
      gusCane(c, J); const b = { x: J.cx0 - u * 3.6, y: J.ground };
      charger(c, J, b, { x: x - u * 0.05, y: y + u * 0.35 }, sip);
      c.beginPath(); c.moveTo(x - u * 0.38, y - u * 0.3); c.lineTo(x - u * 0.28, y + u * 0.3); c.lineTo(x + u * 0.28, y + u * 0.3); c.lineTo(x + u * 0.38, y - u * 0.3); c.closePath(); c.fillStyle = "#000"; c.fill(); c.stroke();
      c.beginPath(); c.arc(x + u * 0.42, y - u * 0.02, u * 0.14, -1.2, 1.2); c.stroke();
      if (!up) for (const o of [-0.1, 0.12]) { c.globalAlpha = 0.6; c.beginPath(); c.moveTo(x + o * u, y - u * 0.4); c.quadraticCurveTo(x + o * u + Math.sin(s * 3 + o * 20) * u * 0.16, y - u * 0.7, x + o * u, y - u * 0.95); c.stroke(); c.globalAlpha = 1; }
      if (s > 2.8 && s < 4.0) { const k = seg(s, 2.8, 4.0); c.globalAlpha = 0.6 * (1 - k); J.ring(J.head.x - J.hr * 0.6 - k * u * 0.8, J.head.y + J.hr * 0.5 - k * u * 0.4, u * (0.12 + k * 0.3)); c.globalAlpha = 1; } },   // ahh

    // ---- the puppy's ----
    s_squeak(c, J, s) { const u = J.u, home = { x: J.cx0 + PET_AT.puppy * u - u * 1.2, y: J.ground - u * 0.3 }, held = { x: (J.lh.x + J.rh.x) / 2, y: (J.lh.y + J.rh.y) / 2 - u * 0.1 };
      const k = ease3(seg(s, 0.4, 0.8)) * (1 - ease3(seg(s, 2.75, 3.2))); if (s < 0.4 || s > 3.2) return;
      const squeeze = [0.8, 1.45, 2.1].some(t0 => s > t0 && s < t0 + 0.15);
      drawDuck(c, lerp(home.x, held.x, k), lerp(home.y, held.y, k) + u * 0.3, u * (squeeze ? 0.7 : 0.8), 0, squeeze);
      for (const t0 of [0.8, 1.45, 2.1]) if (s > t0 && s < t0 + 0.45) { const a = seg(s, t0, t0 + 0.45); c.save(); c.globalAlpha = 1 - a; c.font = `italic ${Math.round(u * 0.55)}px system-ui, sans-serif`; c.fillText("squeak", held.x + u * (2.0 + a * 0.5), held.y - u * (1.2 + a * 0.7)); c.restore(); } },
    dig(c, J, s) { const u = J.u, x = J.cx + u * 1.9, g = J.ground, k = seg(s, 0.4, 2.5);
      c.beginPath(); c.ellipse(x, g - u * 0.02, u * (0.3 + 0.5 * k), u * (0.06 + 0.1 * k), 0, 0, TAU); c.fillStyle = "#000"; c.fill(); c.stroke();          // the hole
      c.save(); tint(c, "#8a5a30"); c.beginPath(); c.moveTo(x - u * 1.0, g); c.quadraticCurveTo(x - u * 1.6, g - u * (0.15 + 0.5 * k), x - u * 2.2, g); c.closePath(); c.fillStyle = "#000"; c.fill(); c.stroke(); c.restore();   // and the heap
      dirt(c, J, x, g, -1, s, s > 0.4 && s < 2.5); },
    zoom(c, J, s) { const u = J.u, st = PROPS.zoom; if (s < (st.s || 0) || st.x == null) st.x = J.cx; const v = J.cx - st.x; st.x = J.cx; st.s = s; if (Math.abs(v) < u * 0.01) return;   // speed lines, behind him
      c.globalAlpha = 0.6; for (let i = 0; i < 3; i++) { const y = J.hip.y - u * (1.5 + i * 1.2), x = J.cx - Math.sign(v) * u * (1.6 + i * 0.3); J.line({ x, y }, { x: x - Math.sign(v) * u * (1.4 - i * 0.3), y }); } c.globalAlpha = 1; },
    howl(c, J, s) { const on = (s > 1.0 && s < 3.4) || (s > 3.7 && s < 5.7); if (!on) return; const u = J.u, x = J.head.x + J.hr * 0.7, y = J.head.y - J.hr * 1.1;
      c.save(); c.globalAlpha = 0.55; for (let i = 1; i <= 3; i++) { c.beginPath(); c.arc(x - J.hr * 0.6, y + J.hr * 0.5, u * (0.4 + i * 0.4 + (s * 0.6 % 0.4)), -1.3, -0.3); c.stroke(); } c.restore();
      c.font = `${Math.round(u * 0.8)}px system-ui, sans-serif`; for (let i = 0; i < 2; i++) { const ph = (s / 1.6 + i / 2) % 1; c.globalAlpha = 1 - ph; c.fillText(i ? "♪" : "♫", x + ph * u * 1.2, y - ph * u * 2.2); } c.globalAlpha = 1; },
    sniff(c, J, s) { if (s < 0.4 || s > 9.4) return; const u = J.u, ph = (s * 3.2) % 1, sd = J.head.x < J.cx ? -1 : 1, x = J.head.x + sd * J.hr * 0.6, y = J.head.y + J.hr * 1.0; if (ph > 0.6) return;
      c.globalAlpha = 0.7 * (1 - ph / 0.6); for (const o of [-1, 1]) { c.beginPath(); c.arc(x + sd * u * (0.2 + ph * 0.5), y + o * u * 0.12, u * (0.08 + ph * 0.18), 0, TAU); c.stroke(); } c.globalAlpha = 1; },
    snort(c, J, s) { const u = J.u, x = J.head.x, y = J.head.y + J.hr * 0.4;
      for (const t0 of [0.5, 0.92]) { const k = (s - t0) / 0.35; if (k > 0 && k < 1) for (const a of [-0.6, -0.2, 0.2, 0.6]) J.line({ x: x + Math.sin(a) * u * (0.9 + k), y: y + Math.cos(a) * u * (0.9 + k) }, { x: x + Math.sin(a) * u * (1.3 + k * 1.2), y: y + Math.cos(a) * u * (1.3 + k * 1.2) }); }
      if (s > 1.39 && s < 1.9) { c.globalAlpha = 0.6; for (const sd of [-1, 1]) J.ring(x + sd * u * (0.9 + (s - 1.39) * 1.5), y + u * 0.2, u * 0.15); c.globalAlpha = 1; } },
    c_bone(c, J, s) { const u = J.u, m = { x: (J.lh.x + J.rh.x) / 2, y: (J.lh.y + J.rh.y) / 2 - u * 0.3 }, chew = s > 0.5 && s < 5.3 && Math.floor((s - 0.5) / 0.4) % 2 === 0;   // a bone to chew, the cable his leash
      charger(c, J, { x: J.cx0 - u * 1.7, y: J.ground }, { x: J.neck.x - u * 0.2, y: J.neck.y + u * 0.35 }, true);
      if (s > 0.2 && s < 6.6) drawBone(c, m.x, m.y, u * 1.2, chew ? -0.18 : -0.08); },

    // ---- the robot's (Unit 2 at home is drawn by drawPets; here he's carried off, or worked on) ----
    u2_chase(c, J, s) { const u = J.u, p = u2Path(J, s, [[0, 0, 0], [0.4, 0, 0], [1.2, -6.1, 2.8], [2.1, -0.3, 5.2], [2.35, -0.5, 5.2], [2.6, -2.3, 6.6], [3.3, -5.3, 4.8], [3.5, -5.4, 4.6], [3.7, -4.1, 1.2], [4.6, -1.1, 5.6], [5.3, 0, 0]]);
      drawUnit2(c, p.x, p.y, u * 0.95, { lx: p.vx, t: s * 1000, light: s > 2.3 && s < 3.8 ? "red" : "" }); },
    u2_dock(c, J, s) { const u = J.u, top = { x: J.head.x + J.hr * 0.5, y: J.head.y - J.hr * 0.92 - u * 0.42 }, home = u2Home(J), lift = { x: top.x, y: top.y - u * 1.4 };
      const p = s < 0.4 ? home : s < 1.4 ? lerpP(home, lift, ease3(seg(s, 0.4, 1.4))) : s < 1.7 ? lerpP(lift, top, ease3(seg(s, 1.4, 1.7))) : s < 4.9 ? top : s < 5.3 ? lerpP(top, lift, ease3(seg(s, 4.9, 5.3))) : lerpP(lift, home, ease3(seg(s, 5.3, 6.2)));
      const parked = s > 1.7 && s < 4.9; drawUnit2(c, p.x, p.y, u * 0.95, { t: s * 1000, still: parked, light: parked ? "green" : "", lx: parked ? 0 : -0.5 });
      if (parked && s < 2.4) { c.globalAlpha = 1 - seg(s, 1.7, 2.4); c.font = `${Math.round(u * 0.45)}px system-ui, sans-serif`; c.fillText("click", top.x + u * 0.9, top.y - u * 0.2); c.globalAlpha = 1; } },
    u2_repair(c, J, s) { const u = J.u, held = { x: J.lh.x + u * 0.45, y: J.lh.y - u * 0.45 }, home = u2Home(J), r = J.rh;
      const p = s < 0.5 ? lerpP(home, held, ease3(seg(s, 0, 0.5))) : s < 4.04 ? held : s < 4.44 ? lerpP(held, { x: held.x, y: held.y - u * 1.0 }, ease3(seg(s, 4.04, 4.44))) : lerpP({ x: held.x, y: held.y - u * 1.0 }, home, ease3(seg(s, 4.44, 5.2)));
      const dead = s > 0.6 && s < 3.54; drawUnit2(c, p.x, p.y, u * 0.95, { t: s * 1000, still: dead, light: dead ? "off" : s < 4.0 ? "green" : "", lx: 0.5 });
      if (s > 0.9 && s < 3.6) { const d = { x: p.x - r.x, y: p.y - r.y }, n = Math.hypot(d.x, d.y) || 1, e = { x: r.x + d.x / n * u * 0.7, y: r.y + d.y / n * u * 0.7 };   // the screwdriver, pointed at its insides
        c.save(); c.lineWidth *= 2.2; J.line({ x: r.x - d.x / n * u * 0.15, y: r.y - d.y / n * u * 0.15 }, { x: r.x + d.x / n * u * 0.25, y: r.y + d.y / n * u * 0.25 }); c.restore(); J.line({ x: r.x + d.x / n * u * 0.25, y: r.y + d.y / n * u * 0.25 }, e);
        if (Math.floor(s / 0.22) % 2) { c.save(); tint(c, "#ffe14d"); for (let i = 0; i < 4; i++) { const a = i * 1.6 + s * 7; J.line(e, { x: e.x + Math.cos(a) * u * 0.25, y: e.y + Math.sin(a) * u * 0.25 }); } c.restore(); } } },
    u2_scan(c, J, s) { const u = J.u, p = u2Home(J); c.save(); tint(c, "#4fb4ff");
      if (s > 0.4 && s < 2.4) { const k = Math.sin((s - 0.4) * 3) * u * 0.6; c.globalAlpha = 0.5; for (const d of [-0.25, 0, 0.25]) J.line({ x: J.head.x + J.hr * 0.6, y: J.head.y }, { x: p.x - u * 0.2, y: p.y + k + d * u }); }     // his look at it
      if (s > 2.4 && s < 4.4) { const y = lerp(J.head.y - J.hr, J.ground, (1 - Math.cos((s - 2.4) * Math.PI)) / 2); c.globalAlpha = 0.45; c.beginPath(); c.moveTo(p.x - u * 0.2, p.y - u * 0.05); c.lineTo(J.cx - u * 1.3, y); c.lineTo(J.cx + u * 1.3, y); c.closePath(); c.stroke(); c.globalAlpha = 0.9; J.line({ x: J.cx - u * 1.3, y }, { x: J.cx + u * 1.3, y }); }   // its look at him
      c.restore(); c.globalAlpha = 1;
      if (s > 4.4 && s < 5.6) { c.save(); tint(c, "#4dff88"); c.lineWidth *= 1.6; for (const [x, y] of [[J.head.x + J.hr * 1.4, J.head.y - J.hr * 1.2], [p.x, p.y - u * 1.0]]) J.line({ x: x - u * 0.2, y }, { x: x - u * 0.05, y: y + u * 0.15 }, { x: x + u * 0.25, y: y - u * 0.25 }); c.restore(); } },
    chess(c, J, s) { const u = J.u, x = J.cx, top = J.ground - u * 3.5, w = u * 1.6, sk = u * 0.5;                // a little chess table in front of him, and the board on it
      c.beginPath(); c.moveTo(x - w, top + sk / 2); c.lineTo(x - w + sk, top - sk / 2); c.lineTo(x + w + sk, top - sk / 2); c.lineTo(x + w, top + sk / 2); c.closePath(); c.fillStyle = "#000"; c.fill(); c.stroke();
      J.line({ x: x - w, y: top + sk / 2 }, { x: x - w, y: top + sk / 2 + u * 0.2 }, { x: x + w, y: top + sk / 2 + u * 0.2 }, { x: x + w, y: top + sk / 2 });
      c.save(); c.lineWidth *= 1.6; J.line({ x, y: top + sk / 2 + u * 0.2 }, { x, y: J.ground }); J.line({ x: x - u * 0.6, y: J.ground }, { x: x + u * 0.6, y: J.ground }); c.restore();
      const sq = (i, j) => ({ x: x - w + sk * (j + 0.5) / 2 + (i + 0.5) * w * 2 / 6, y: top + sk / 2 - sk * (j + 0.5) / 2 });     // (6 across, 2 deep: the near half, as he sees it)
      c.save(); c.globalAlpha = 0.35; for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2) { const q = sq(i, j); c.fillRect(q.x - w / 6 + u * 0.03, q.y - sk / 4 + u * 0.03, w / 3 - u * 0.06, sk / 2 - u * 0.06); } c.restore();
      const piece = (p, mine, king) => { if (mine) J.ringFill(p.x, p.y - u * 0.35, u * 0.11); else J.dot(p.x, p.y - u * 0.35, u * 0.11); J.line({ x: p.x - u * 0.1, y: p.y }, { x: p.x, y: p.y - u * 0.25 }, { x: p.x + u * 0.1, y: p.y }, { x: p.x - u * 0.1, y: p.y });
        if (king) J.line({ x: p.x, y: p.y - u * 0.47 }, { x: p.x, y: p.y - u * 0.7 }); };
      const mv = (from, to, hand, t0, t1) => s < t0 ? from : s > t1 ? to : { x: hand.x, y: Math.min(hand.y + u * 0.45, lerp(from.y, to.y, seg(s, t0, t1))) };
      piece(sq(1, 0), true, true); piece(sq(4, 1), false, true); piece(sq(0, 1), false);
      piece(mv(sq(2, 0), sq(3, 1), J.rh, 2.0, 2.85), true); piece(mv(sq(5, 1), sq(4, 0), J.lh, 5.3, 6.15), false);
      if ((s > 0.6 && s < 1.8) || (s > 3.7 && s < 5.1)) { c.save(); c.font = `${Math.round(u * 0.8)}px system-ui, sans-serif`; c.globalAlpha = 0.8; c.fillText(s < 2 ? "?" : "?!", J.head.x + (s < 2 ? 1 : -1) * J.hr * 1.5, J.head.y - J.hr * 1.1); c.restore(); } },
    poem(c, J, s) { const u = J.u, bits = "01101111011001000110010100100001", slot = { x: J.cx + u * 0.0, y: lerp(J.hip.y, J.neck.y, 0.55) }, g = J.ground, f = Math.round(u * 0.32);
      c.save(); c.font = `${f}px ui-monospace, monospace`; c.textAlign = "center"; c.lineWidth *= 0.8;
      if (s < 3.75) { const L = u * 7.5 * seg(s, 0.5, 3.5), dv = Math.min(L, g - slot.y - u * 0.15), along = Math.max(0, L - dv);   // printing: down his front, then along the floor
        J.line({ x: slot.x - u * 0.35, y: slot.y }, { x: slot.x + u * 0.35, y: slot.y });
        if (L > 0) { c.beginPath(); c.rect(slot.x - u * 0.2, slot.y, u * 0.4, dv); c.fillStyle = "#000"; c.fill(); c.stroke(); if (along > 0) { c.beginPath(); c.rect(slot.x + u * 0.2, g - u * 0.4, along, u * 0.38); c.fill(); c.stroke(); } c.fillStyle = J.ink;
          for (let i = 0; i * u * 0.36 < dv - u * 0.2; i++) c.fillText(bits[i % bits.length], slot.x, slot.y + u * (0.32 + i * 0.36));
          for (let i = 0; i * u * 0.3 < along - u * 0.2; i++) c.fillText(bits[(i + 7) % bits.length], slot.x + u * (0.38 + i * 0.3), g - u * 0.11); } }
      else { const h = J.lh, n = 10; c.beginPath(); c.rect(h.x - u * 0.2, h.y, u * 0.4, n * u * 0.36 + u * 0.1); c.fillStyle = "#000"; c.fill(); c.stroke(); c.fillStyle = J.ink;    // torn off, and held up to be read
        for (let i = 0; i < n; i++) c.fillText(bits[i], h.x, h.y + u * (0.32 + i * 0.36)); J.line({ x: slot.x - u * 0.35, y: slot.y }, { x: slot.x + u * 0.35, y: slot.y }); }
      c.restore(); },
    screws(c, J, s) { const u = J.u, x0 = J.cx0 + u * 2.1, g = J.ground, n = Math.min(6, Math.floor(Math.max(0, s - 0.5) / 0.7)), carry = s > 0.5 && s < 4.7 && ((s - 0.5) % 0.7) > 0.35;
      const screw = (x, y, a = 0) => { J.line({ x, y }, { x: x + Math.sin(a) * u * 0.22, y: y - Math.cos(a) * u * 0.22 }); J.line({ x: x + Math.sin(a) * u * 0.22 - u * 0.07, y: y - Math.cos(a) * u * 0.22 }, { x: x + Math.sin(a) * u * 0.22 + u * 0.07, y: y - Math.cos(a) * u * 0.22 }); };
      for (let i = 0; i < 9 - n - (carry ? 1 : 0); i++) screw(x0 + (rnd(i) - 0.5) * u * 0.6, g - rnd(i + 3) * u * 0.15, (rnd(i + 5) - 0.5) * 2.4);        // the muddle
      for (let i = 0; i < n; i++) { const pile = i % 3, k = Math.floor(i / 3); screw(x0 + u * (0.9 + pile * 0.55) + k * u * 0.1, g - k * u * 0.06); }       // sorted, by kind
      if (carry) screw(J.rh.x, J.rh.y + u * 0.25); },
    chrome(c, J, s) { const u = J.u, r = J.rh, star = (x, y, k) => { J.line({ x: x - k, y }, { x: x + k, y }); J.line({ x, y: y - k }, { x, y: y + k }); };
      if (s < 6.0) { c.beginPath(); c.moveTo(r.x - u * 0.3, r.y - u * 0.1); c.lineTo(r.x + u * 0.25, r.y - u * 0.25); c.lineTo(r.x + u * 0.3, r.y + u * 0.25); c.lineTo(r.x - u * 0.2, r.y + u * 0.35); c.closePath(); c.fillStyle = "#000"; c.fill(); c.stroke(); c.fillStyle = J.ink; }
      c.save(); tint(c, "#ffffff"); const tw = k => u * 0.18 * (0.6 + 0.4 * Math.sin(s * 8 + k));
      if (s > 2.4) star(J.cx + u * 0.5, lerp(J.hip.y, J.neck.y, 0.55), tw(0)); if (s > 4.4) star(J.lh.x - u * 0.3, J.lh.y - u * 0.5, tw(2)); if (s > 6.0) star(J.head.x + J.hr * 0.7, J.head.y - J.hr * 0.7, u * 0.3 * Math.sin(Math.min(1, (s - 6.0) / 0.8) * Math.PI) + tw(4) * 0.5); c.restore(); },
    antenna(c, J, s) { const u = J.u, x = J.head.x, y = J.head.y - J.hr * 1.55, clear = s > 5.0, k = clear ? 0 : s > 3.2 ? 0.4 : 1;   // the signal: crackly, then clean
      c.save(); tint(c, "#4fb4ff"); for (let i = 1; i <= 3; i++) { const r = u * (0.35 + i * 0.35 + (s * 0.8 % 0.35)), j = k * (rnd(Math.floor(s * 10) + i) - 0.5) * 0.9; c.globalAlpha = (clear ? 0.9 : 0.6) * (1 - i * 0.2);
        for (const a of [Math.PI + 0.45, -1.15]) { c.beginPath(); c.arc(x, y, r, a + j * 0.3, a + 0.7 + j * 0.3); c.stroke(); } }
      c.restore(); c.globalAlpha = 1; },
    defrag(c, J, s) { const u = J.u, x = J.head.x - u * 1.4, y = J.head.y - J.hr * 2.0, k = seg(s, 0.3, 3.8), n = 16;    // his insides, put in order
      c.save(); c.lineWidth *= 0.7; for (let i = 0; i < n; i++) { const used = rnd(i + 11) < 0.55, sorted = i < Math.round(n * 0.55 * k) || (used && rnd(i * 7 + Math.floor(s * 6)) > k); const bx = x + (i % 8) * u * 0.35, by = y + Math.floor(i / 8) * u * 0.35;
        c.strokeRect(bx, by, u * 0.28, u * 0.28); if (k >= 1 ? i < Math.round(n * 0.55) : sorted) c.fillRect(bx + u * 0.05, by + u * 0.05, u * 0.18, u * 0.18); } c.restore();
      if (s > 0.3 && s < 3.8 && Math.floor(s * 9) % 3 === 0) { c.save(); tint(c, "#ffe14d"); for (const sd of [-1, 1]) { const ex = J.head.x + sd * J.hr * 1.05, ey = J.head.y - J.hr * 0.2; J.line({ x: ex, y: ey }, { x: ex + sd * u * 0.25, y: ey - u * 0.2 }, { x: ex + sd * u * 0.2, y: ey - u * 0.05 }, { x: ex + sd * u * 0.45, y: ey - u * 0.25 }); } c.restore(); }
      if (s > 3.8 && s < 4.7) { c.save(); c.font = `${Math.round(u * 0.42)}px system-ui, sans-serif`; c.fillText("100%", x + u * 1.35, y - u * 0.25); c.restore(); } },
    c_plug(c, J, s) { const u = J.u, back = { x: J.cx - u * 1.0, y: lerp(J.hip.y, J.neck.y, 0.35) }, lvl = typeof S.chargeLevel === "number" ? clamp(S.chargeLevel, 0, 1) : 0.2 + 0.8 * seg(s, 0.65, 6.65);   // a cable into his back, the meter on his chest
      charger(c, J, { x: J.cx0 - u * 3.6, y: J.ground }, back, s > 0.5);
      const m = { x: J.cx + u * 0.15, y: lerp(J.hip.y, J.neck.y, 0.3) }, w = u * 1.1, h = u * 0.4, cells = 5;
      c.beginPath(); c.rect(m.x - w / 2, m.y - h / 2, w, h); c.fillStyle = "#000"; c.fill(); c.stroke(); c.fillStyle = J.ink; c.strokeRect(m.x + w / 2, m.y - h * 0.2, u * 0.08, h * 0.4);
      c.save(); tint(c, "#4dff88"); const lit = Math.ceil(lvl * cells), blink = Math.floor(s * 3) % 2; for (let i = 0; i < lit; i++) { if (i === lit - 1 && blink && lvl < 1) continue; c.fillRect(m.x - w / 2 + u * 0.06 + i * (w - u * 0.12) / cells, m.y - h / 2 + u * 0.07, (w - u * 0.12) / cells - u * 0.05, h - u * 0.14); } c.restore();
      if (s > 0.7 && s < 7.2) { c.globalAlpha = 0.5; for (let i = 0; i < 2; i++) { const yy = J.head.y + J.hr * 0.45, xx = J.head.x + J.hr * (1.2 + i * 0.45); c.beginPath(); c.moveTo(xx, yy - u * 0.25); c.quadraticCurveTo(xx + u * 0.15, yy - u * 0.12 + Math.sin(s * 4 + i) * u * 0.08, xx, yy); c.quadraticCurveTo(xx - u * 0.15, yy + u * 0.12, xx, yy + u * 0.25); c.stroke(); } c.globalAlpha = 1; } },   // mmm
    c_straw(c, J, s) { const u = J.u, clip = { x: J.cx0 - u * 2.3, y: J.ground - u * 4.2 }, sip = (s > 0.5 && s < 2.0) || (s > 3.8 && s < 5.6), mouth = { x: J.head.x, y: J.head.y + J.hr * 0.42 };   // her straw, clipped to the charging cable
      charger(c, J, { x: J.cx0 - u * 3.4, y: J.ground }, clip, sip);
      const r = J.lh, atMouth = Math.hypot(r.x - mouth.x, r.y - mouth.y) < u * 1.6, end = atMouth ? mouth : { x: r.x + u * 0.1, y: r.y - u * 0.6 };
      c.beginPath(); c.moveTo(clip.x, clip.y); c.quadraticCurveTo((clip.x + r.x) / 2, Math.max(clip.y, r.y) + u * 0.6, r.x, r.y); c.lineTo(end.x, end.y); c.stroke();
      if (sip && atMouth) { c.save(); tint(c, "#4dff88"); for (let i = 0; i < 3; i++) { const k = (s * 1.5 + i / 3) % 1, q = k < 0.6 ? { x: lerp(clip.x, r.x, k / 0.6), y: lerp(clip.y, r.y, k / 0.6) + Math.sin(k / 0.6 * Math.PI) * u * 0.45 } : { x: lerp(r.x, end.x, (k - 0.6) / 0.4), y: lerp(r.y, end.y, (k - 0.6) / 0.4) }; J.dot(q.x, q.y, u * 0.06); } c.restore(); } },
    // ---- her makeup ----
    mirror(c, J) { const u = J.u, x = J.lh.x, y = J.lh.y - u * 0.15; J.ringFill(x, y - u * 0.35, u * 0.42); J.line({ x, y: y + u * 0.07 }, { x, y: y + u * 0.45 });
      c.globalAlpha = 0.5; J.line({ x: x - u * 0.18, y: y - u * 0.5 }, { x: x - u * 0.05, y: y - u * 0.62 }); c.globalAlpha = 1; },
    lipstick(c, J, s) { const u = J.u; PROPS.mirror(c, J); if (s > 4.7) return;
      const x = J.rh.x, y = J.rh.y; J.line({ x: x - u * 0.09, y: y + u * 0.15 }, { x: x - u * 0.09, y: y - u * 0.25 }, { x: x + u * 0.09, y: y - u * 0.25 }, { x: x + u * 0.09, y: y + u * 0.15 }, { x: x - u * 0.09, y: y + u * 0.15 });
      J.dot(x, y - u * 0.36, u * 0.09);
      if (s > 5.8 && s < 7.5) { const k = (s - 5.8) / 1.7; c.globalAlpha = 1 - k; J.dot(J.rh.x + k * u * 2.2, J.rh.y - k * u * 1.2, u * 0.12); J.dot(J.rh.x + k * u * 2.2 + u * 0.14, J.rh.y - k * u * 1.2, u * 0.12); c.globalAlpha = 1; } },   // the kiss, flying off
    compact_lip(c, J, s) { PROPS.compact(c, J, s); if (s > 2.6) return; const u = J.u, x = J.rh.x, y = J.rh.y;
      if (s > 0.5) { J.line({ x: x - u * 0.08, y: y + u * 0.14 }, { x: x - u * 0.08, y: y - u * 0.22 }, { x: x + u * 0.08, y: y - u * 0.22 }, { x: x + u * 0.08, y: y + u * 0.14 }, { x: x - u * 0.08, y: y + u * 0.14 }); J.dot(x, y - u * 0.32, u * 0.08); } },
    mascara(c, J) { const u = J.u; PROPS.mirror(c, J); const x = J.rh.x, y = J.rh.y; J.line({ x, y: y + u * 0.35 }, { x, y: y - u * 0.3 });
      for (let i = 0; i < 4; i++) J.line({ x: x - u * 0.08, y: y - u * (0.12 + i * 0.06) }, { x: x + u * 0.08, y: y - u * (0.12 + i * 0.06) }); },
    brush(c, J) { const u = J.u; PROPS.mirror(c, J); const x = J.rh.x, y = J.rh.y; J.line({ x: x + u * 0.05, y: y + u * 0.45 }, { x: x - u * 0.05, y: y - u * 0.1 }); J.ring(x - u * 0.08, y - u * 0.26, u * 0.17); },
    compact(c, J) { const u = J.u, x = J.lh.x, y = J.lh.y - u * 0.05; J.ringFill(x, y, u * 0.34); J.line({ x: x - u * 0.34, y: y - u * 0.05 }, { x: x - u * 0.2, y: y - u * 0.55 }, { x: x + u * 0.25, y: y - u * 0.5 });
      J.ring(J.rh.x, J.rh.y - u * 0.1, u * 0.2); c.globalAlpha = 0.35; J.dot(J.rh.x + u * 0.25, J.rh.y - u * 0.3, u * 0.05); J.dot(J.rh.x - u * 0.2, J.rh.y - u * 0.4, u * 0.04); c.globalAlpha = 1; },
    liner(c, J) { const u = J.u; PROPS.mirror(c, J); J.line({ x: J.rh.x + u * 0.1, y: J.rh.y + u * 0.4 }, { x: J.rh.x - u * 0.06, y: J.rh.y - u * 0.3 }); },
    hairbrush(c, J) { const u = J.u, x = J.rh.x, y = J.rh.y; J.line({ x, y: y + u * 0.5 }, { x, y: y - u * 0.05 });
      J.line({ x: x - u * 0.16, y: y - u * 0.05 }, { x: x - u * 0.16, y: y - u * 0.55 }, { x: x + u * 0.16, y: y - u * 0.55 }, { x: x + u * 0.16, y: y - u * 0.05 }, { x: x - u * 0.16, y: y - u * 0.05 });
      for (let i = 0; i < 3; i++) J.line({ x: x - u * 0.24, y: y - u * (0.15 + i * 0.15) }, { x: x - u * 0.16, y: y - u * (0.15 + i * 0.15) }); },
    perfume(c, J, s) { const u = J.u, x = J.rh.x, y = J.rh.y; J.line({ x: x - u * 0.2, y: y + u * 0.25 }, { x: x - u * 0.2, y: y - u * 0.15 }, { x: x + u * 0.2, y: y - u * 0.15 }, { x: x + u * 0.2, y: y + u * 0.25 }, { x: x - u * 0.2, y: y + u * 0.25 });
      J.line({ x: x - u * 0.07, y: y - u * 0.15 }, { x: x - u * 0.07, y: y - u * 0.3 }, { x: x + u * 0.07, y: y - u * 0.3 }, { x: x + u * 0.07, y: y - u * 0.15 });
      for (const t0 of [0.5, 1.6]) { const k = (s - t0) / 0.7; if (k > 0 && k < 1) { c.globalAlpha = 1 - k; for (let i = 0; i < 5; i++) J.dot(x - u * (0.3 + k * 0.9) - (i % 2) * u * 0.1, y - u * 0.3 - (i - 2) * u * 0.12 * (0.5 + k), u * 0.04); c.globalAlpha = 1; } } },
    polish(c, J, s) { if (s > 3.2) return; const u = J.u, x = J.rh.x, y = J.rh.y; J.line({ x, y: y + u * 0.05 }, { x, y: y - u * 0.3 });
      J.line({ x: J.lh.x - u * 0.45, y: J.lh.y + u * 0.6 }, { x: J.lh.x - u * 0.45, y: J.lh.y + u * 0.25 }, { x: J.lh.x - u * 0.15, y: J.lh.y + u * 0.25 }, { x: J.lh.x - u * 0.15, y: J.lh.y + u * 0.6 }); },   // the brush, and the bottle beside her
    scrunchie(c, J, s) { if (s < 2.3) return; J.ring(J.head.x + J.hr * 0.95, J.head.y - J.hr * 0.25, J.u * 0.16); J.line({ x: J.head.x + J.hr * 1.1, y: J.head.y - J.hr * 0.2 }, { x: J.head.x + J.hr * 1.5, y: J.head.y + J.hr * 0.9 }); },   // the ponytail, tied
    earring(c, J, s) { const u = J.u, sides = s < 1.4 ? [1] : s < 2.9 ? [1, -1] : [1, -1]; for (const sd of sides) { const x = J.head.x - sd * J.hr * 0.98, y = J.head.y + J.hr * 0.15;
      J.line({ x, y }, { x, y: y + u * 0.2 }); J.dot(x, y + u * 0.27, u * 0.08); if (s > 3) { c.globalAlpha = 0.5 + 0.5 * Math.sin(s * 9 + sd); J.dot(x + u * 0.15, y + u * 0.1, u * 0.03); c.globalAlpha = 1; } } },
    juggle(c, J, s) { const T = 1.2; for (let i = 0; i < 3; i++) { const ph = (s / T + i / 3) % 1, up = ph < 0.5, a = up ? ph * 2 : (ph - 0.5) * 2, from = up ? J.rh : J.lh, to = up ? J.lh : J.rh, h = (up ? 2.3 : 1.4) * J.u;
      J.dot(lerp(from.x, to.x, a), lerp(from.y, to.y, a) - 4 * h * a * (1 - a) - J.u * 0.3, J.u * 0.2); } },
    dribble(c, J, s) { const top = J.rh.y + J.u * 0.5, bot = J.ground - J.u * 0.32, ph = Math.abs(Math.sin(Math.PI * s / 0.45)); J.ring(J.rh.x + J.u * 0.1, bot - (bot - top) * ph, J.u * 0.32); },
    balloon(c, J, s) { const u = J.u, free = Math.max(0, s - 5.8), x = J.rh.x + Math.sin(s * 1.3) * u * 0.35 + free * u * 0.5, y = J.rh.y - u * 2.5 + Math.sin(s * 2.1) * u * 0.12 - free * free * u * 2.6, bot = y + u * 1.05;
      c.beginPath(); c.ellipse(x, y, u * 0.85, u * 1.05, 0, 0, TAU); c.stroke();
      c.beginPath(); c.moveTo(x, bot); c.quadraticCurveTo(x + Math.sin(s * 3) * u * 0.3, bot + u, free ? x + u * 0.2 : J.rh.x, free ? bot + u * 2 : J.rh.y); c.stroke(); },
    rope(c, J, s) { const k = Math.cos(TAU * (s - 0.4) / 0.55 + Math.PI), hy = (J.lh.y + J.rh.y) / 2, top = J.head.y - J.hr - J.u * 0.9, bot = J.ground + J.u * 0.15;
      c.beginPath(); c.moveTo(J.lh.x, J.lh.y); c.quadraticCurveTo(J.cx, k > 0 ? hy - k * (hy - top) * 2 : hy - k * (bot - hy) * 2, J.rh.x, J.rh.y); c.stroke(); },
    hoop(c, J, s) { const a = TAU * s / 0.7; c.beginPath(); c.ellipse(J.hip.x + Math.sin(a) * J.u * 0.55, J.hip.y - J.u * 1.5 + Math.cos(a) * J.u * 0.1, J.u * 2.2, J.u * 0.5, Math.sin(a) * 0.12, 0, TAU); c.stroke(); },
    book(c, J) { const u = J.u, m = { x: (J.lh.x + J.rh.x) / 2, y: Math.max(J.lh.y, J.rh.y) + u * 0.15 };
      for (const sd of [-1, 1]) J.line(m, { x: m.x + sd * u * 1.05, y: m.y - u * 0.22 }, { x: m.x + sd * u * 1.05, y: m.y - u * 1.0 }, { x: m.x, y: m.y - u * 0.8 }, m); },
    zzz(c, J, s) { for (let i = 0; i < 3; i++) { const ph = (s / 3.2 + i / 3) % 1; c.globalAlpha = 1 - ph; c.font = `${Math.round(J.u * (0.6 + ph * 0.7))}px system-ui, sans-serif`; c.fillText("z", J.head.x + J.hr * (1.1 + ph * 1.1), J.head.y - J.hr * (0.8 + ph * 2.2)); } c.globalAlpha = 1; },
    ball(c, J, s) { const T = 2.4, ph = s % T, x0 = J.cx + J.u * 1.5, xw = J.LW - J.u * 0.5, r = J.u * 0.34; if (s > T * 3 + 0.1) return;
      J.ring(ph < 0.7 ? x0 : ph < 1.25 ? lerp(x0, xw, (ph - 0.7) / 0.55) : ph < 2.2 ? lerp(xw, x0, (ph - 1.25) / 0.95) : x0, J.ground - r, r); },
    gum(c, J, s) { const mx = J.head.x, my = J.head.y + J.hr * 0.42; if (s < 3.2) { const r = J.u * (0.1 + 0.8 * s / 3.2); J.ringFill(mx, my + r * 0.55, r); }
      else if (s < 3.5) for (let i = 0; i < 7; i++) { const a = i / 7 * TAU, k = 0.9 + (s - 3.2) * 3; J.line({ x: mx + Math.cos(a) * J.u * k, y: my + J.u * 0.5 + Math.sin(a) * J.u * k }, { x: mx + Math.cos(a) * J.u * (k + 0.35), y: my + J.u * 0.5 + Math.sin(a) * J.u * (k + 0.35) }); } },
    heart(c, J, s) { const cx = J.cx0 + J.u * 3.3, cy = J.head.y - J.u * 0.3, k = J.u * 0.085, n = Math.round(clamp((s - 0.4) / 2.5, 0, 1) * 40); if (n < 2) return;
      c.globalAlpha = s > 4.6 ? clamp(1 - (s - 4.6) / 1.2, 0, 1) : 1; c.beginPath();
      for (let i = 0; i <= n; i++) { const a = i / 40 * TAU, x = cx + 16 * Math.sin(a) ** 3 * k, y = cy - (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) * k; if (i) c.lineTo(x, y); else c.moveTo(x, y); }
      c.stroke(); c.globalAlpha = 1; },
    butterfly(c, J, s) { const x = J.cx0 + Math.sin(s * 0.92) * J.u * 3.4 + Math.sin(s * 2.3) * J.u * 0.5, y = J.head.y - J.u * 1.2 + Math.cos(s * 1.3) * J.u * 1.5, f = Math.abs(Math.sin(s * 9)) * 0.8 + 0.2, w = J.u * 0.42;
      for (const sd of [-1, 1]) J.line({ x, y }, { x: x + sd * w * f, y: y - w * 0.8 }, { x: x + sd * w * f * 0.75, y: y + w * 0.5 }, { x, y }); },
    cat(c, J, s) { const u = J.u, stay = J.cx0 - u * 3.3, x = s < 2.6 ? lerp(-u * 2, stay, s / 2.6) : s < 6.4 ? stay : lerp(stay, J.LW + u * 3, (s - 6.4) / 3), moving = s < 2.6 || s > 6.4, g = J.ground, by = g - u * 0.75, sw = moving ? Math.sin(s * 11) * u * 0.22 : 0;
      J.line({ x: x - u * 0.8, y: by }, { x: x + u * 0.8, y: by });
      for (const [lx, sg] of [[-0.7, 1], [-0.45, -1], [0.45, 1], [0.7, -1]]) J.line({ x: x + lx * u, y: by }, { x: x + lx * u + sw * sg, y: g });
      J.ringFill(x + u * 1.05, by - u * 0.25, u * 0.36);
      J.line({ x: x + u * 0.8, y: by - u * 0.5 }, { x: x + u * 0.84, y: by - u * 0.88 }, { x: x + u * 1.0, y: by - u * 0.6 }); J.line({ x: x + u * 1.1, y: by - u * 0.6 }, { x: x + u * 1.27, y: by - u * 0.88 }, { x: x + u * 1.31, y: by - u * 0.5 });
      c.beginPath(); c.moveTo(x - u * 0.8, by); c.quadraticCurveTo(x - u * 1.5, by - u * 0.2, x - u * 1.25 + Math.sin(s * 4) * u * 0.25, by - u * 1.0); c.stroke(); },
    plane(c, J, s) { const u = J.u, t0 = 1.05, p = s < t0 ? { x: J.rh.x, y: J.rh.y - u * 0.2 } : { x: J.cx0 + u * 1.6 + (s - t0) * u * 6.5, y: J.head.y - u * 0.8 + Math.sin((s - t0) * 2.4) * u * 0.7 - (s - t0) * u * 0.25 };
      J.line({ x: p.x - u * 0.6, y: p.y - u * 0.24 }, { x: p.x + u * 0.6, y: p.y }, { x: p.x - u * 0.6, y: p.y + u * 0.24 }, { x: p.x - u * 0.35, y: p.y }, { x: p.x - u * 0.6, y: p.y - u * 0.24 }); },
    yoyo(c, J, s) { const y = J.rh.y + J.u * 0.35 + J.u * 2.0 * Math.abs(Math.sin(Math.PI * (s - 0.4) / 0.9)); J.line(J.rh, { x: J.rh.x, y }); J.ringFill(J.rh.x, y + J.u * 0.26, J.u * 0.26); },
    board(c, J) { const u = J.u, y = J.ground - u * 0.27, x = J.cx; J.line({ x: x - u * 1.45, y: y - u * 0.1 }, { x: x - u * 1.2, y }, { x: x + u * 1.2, y }, { x: x + u * 1.45, y: y - u * 0.1 }); J.ring(x - u * 0.8, J.ground - u * 0.12, u * 0.12); J.ring(x + u * 0.8, J.ground - u * 0.12, u * 0.12); },
    umbrella(c, J, s) { const u = J.u, x = J.neck.x + u * 0.3, top = J.head.y - J.hr - u * 0.3, R = u * 2.7, cy = top;
      c.beginPath(); c.ellipse(x, cy, R, R * 0.6, 0, Math.PI, TAU); c.closePath(); c.stroke(); J.line({ x, y: cy }, J.rh);
      for (let i = 0; i < 16; i++) { const rx = J.cx0 + (((i * 0.618034) % 1) - 0.5) * 12 * u, y0 = top - 3 * u, ry = y0 + ((s * 7 * u + i * 137) % (J.ground - y0)); if (Math.abs(rx - x) < R && ry > top - R * 0.6) continue; J.line({ x: rx, y: ry }, { x: rx - u * 0.12, y: ry + u * 0.5 }); } },
    cup(c, J, s) { const u = J.u, x = J.rh.x, y = J.rh.y; J.line({ x: x - u * 0.28, y: y - u * 0.3 }, { x: x - u * 0.2, y: y + u * 0.25 }, { x: x + u * 0.2, y: y + u * 0.25 }, { x: x + u * 0.28, y: y - u * 0.3 }, { x: x - u * 0.28, y: y - u * 0.3 });
      if (y > J.head.y + J.hr) for (const o of [-0.1, 0.1]) { c.beginPath(); c.moveTo(x + o * u, y - u * 0.4); c.quadraticCurveTo(x + o * u + Math.sin(s * 3 + o * 20) * u * 0.18, y - u * 0.7, x + o * u, y - u * 1.0); c.stroke(); } },
    achoo(c, J, s) { if (s < 0.6 || s > 1.0) return; const x = J.head.x, y = J.head.y + J.hr * 0.5, k = (s - 0.6) / 0.4; for (const a of [-0.5, 0, 0.5]) J.line({ x: x + Math.sin(a) * J.u * (0.9 + k), y: y + Math.cos(a) * J.u * (0.9 + k) }, { x: x + Math.sin(a) * J.u * (1.3 + k * 1.4), y: y + Math.cos(a) * J.u * (1.3 + k * 1.4) }); },
    scan(c, J, s) { const a = Math.sin((s - 0.3) * TAU / 2.6 - Math.PI / 2) * 1.0, x = J.head.x, y = J.head.y; c.globalAlpha = 0.55;
      for (const d of [-0.12, 0, 0.12]) J.line({ x: x + Math.sin(a + d) * J.hr * 1.15, y: y + J.hr * 0.1 + Math.cos(a + d) * J.hr * 0.3 }, { x: x + Math.sin(a + d) * J.u * 5, y: y + J.hr * 0.1 + Math.cos(a + d) * J.u * 2.2 }); c.globalAlpha = 1; },
    battery(c, J, s) { const u = J.u, x = J.head.x + J.hr * 1.5, y = J.head.y - J.hr * 1.5, w = u * 1.5, h = u * 0.75, n = Math.min(4, Math.floor(s / 2.1) + 1);
      c.strokeRect(x, y, w, h); c.strokeRect(x + w, y + h * 0.3, u * 0.12, h * 0.4); for (let i = 0; i < n; i++) c.fillRect(x + u * 0.12 + i * (w - u * 0.12) / 4, y + u * 0.12, (w - u * 0.12) / 4 - u * 0.1, h - u * 0.24); },
    notes(c, J, s) { for (let i = 0; i < 3; i++) { const ph = (s / 2.4 + i / 3) % 1; c.globalAlpha = 1 - ph; c.font = `${Math.round(J.u * 0.85)}px system-ui, sans-serif`; c.fillText(i % 2 ? "♪" : "♫", J.head.x + J.hr * (1.2 + ph) + Math.sin(ph * 6) * J.u * 0.2, J.head.y - J.hr * (0.3 + ph * 2.4)); } c.globalAlpha = 1; }
  };
  // ---------- things she does because of what's going on ----------
  // Like the umbrella when it's raining. Each of these happens only when the world gives her a reason: the weather
  // (the last she looked up; she keeps it fresh herself), the hour, the date, the light in the room. None of it is
  // said out loud. S.now and S.weather can be set to pretend, for testing.
  let ctxAt = 0, ctxVal = {};
  const CTX = S.ctx = () => {
    const t = performance.now(); if (ctxAt && t - ctxAt < 30000 && !S.now && !S.weather) return ctxVal;
    ctxAt = t;
    const d = S.now || new Date(), h = d.getHours() + d.getMinutes() / 60, m = d.getMonth() + 1, day = d.getDate(), c = {}, dayTime = h >= 7 && h < 19;
    let w = S.weather || null; if (!w) try { w = JSON.parse(localStorage.getItem("nessariWeather") || "null"); } catch {}
    if (w && w.now && (S.weather || Date.now() - w.at < 3 * 3600000)) {
      const sky = String(w.now.sky || ""), F = v => w.unit === "°C" ? v * 9 / 5 + 32 : v, feels = F(w.now.feels ?? w.now.temp), mph = (w.now.wind || 0) / (w.wind === "km/h" ? 1.609 : 1);
      c.storm = /thunder/.test(sky); c.snow = /snow/.test(sky); c.rain = c.storm || /rain|drizzle|shower/.test(sky);
      c.cold = c.snow || feels <= 40; c.hot = feels >= 88; c.windy = mph >= 20;
      c.sunny = dayTime && /clear|sunny/.test(sky) && feels >= 60; c.starry = (h >= 20 || h < 5) && /clear/.test(sky);
    }
    c.halloween = m === 10 && day >= 25; c.xmas = m === 12 && day >= 15 && day <= 26; c.newyear = (m === 12 && day === 31) || (m === 1 && day === 1);
    c.fireworks = (c.newyear || (m === 7 && day === 4)) && (h >= 20 || h < 1);
    c.meal = (h >= 11.5 && h < 13.5) || (h >= 17.5 && h < 19.5);
    c.weekend = (d.getDay() === 5 || d.getDay() === 6) && h >= 18;
    let lux = null; try { lux = typeof light !== "undefined" ? light : null; } catch {}
    c.dark = lux != null && lux < 3 && !(h >= 23 || h < 6);       // (the lights are off but it isn't bedtime)
    c.wear = c.xmas ? "santa" : c.halloween ? "witch" : c.newyear ? "party" : "";
    return ctxVal = c;
  };
  const tint = (c, col) => { if (S.skin === "avatar") c.strokeStyle = c.fillStyle = col; };
  Object.assign(ACTS, {
    shiver: { prop: "breath", ms: 90, when: "cold", frames: [[0.3, { la: 38, lf: 140, ra: 38, rf: 140, squat: 0.08 }], ...rep(9, [0.09, { la: 38, lf: 140, ra: 38, rf: 140, squat: 0.08, lean: 2, head: 3 }], [0.09, { la: 40, lf: 138, ra: 36, rf: 142, squat: 0.08, lean: -2, head: -3 }]), [1.2, { la: 38, lf: 140, ra: 38, rf: 140, squat: 0.08 }], [0.3, {}]] },
    snow: { prop: "snow", ms: 110, when: "snow", frames: [[0.5, { ra: 95, rf: -20, head: -12 }], [3.5, { ra: 100, rf: -25, head: -14 }], [0.5, { ra: 60, rf: 100, head: 6 }], [1.5, { ra: 60, rf: 100, head: 6 }], [0.4, {}]] },
    fan: { prop: "sun", ms: 100, when: "hot", frames: [[0.3, { ra: 40, rf: 150, head: -6 }], ...wag({ ra: 40, rf: 150 }, 12, 16), [0.4, { ra: 70, rf: 120, head: 8 }], [0.6, { ra: 70, rf: 120, head: 8 }], [0.3, {}]] },
    shades: { prop: "shades", ms: 160, when: "sunny", frames: [[0.4, { ra: 48, rf: 160 }], [0.5, { ra: 48, rf: 160 }], [0.3, {}], [2.6, { la: 30, lf: 100, ra: 30, rf: 100, lean: -3 }], [0.5, { ra: 140, rf: 20 }], [0.3, {}]] },
    wind: { prop: "wind", ms: 90, when: "windy", frames: [[0.4, { lean: -9, la: 60, lf: 120, ra: 30, squat: 0.1 }], ...rep(5, [0.3, { lean: -12, la: 60, lf: 125, ra: 36, squat: 0.12, lfl: 0.2 }], [0.3, { lean: -8, la: 58, lf: 118, ra: 28, squat: 0.1 }]), [0.4, {}]] },
    stargaze: { prop: "stars", ms: 200, when: "starry", frames: [[0.6, { head: -16 }], [2.5, { head: -16 }], [0.5, { head: -16, ra: 150, rf: 5 }], [2.2, { head: -16, ra: 150, rf: 5 }], [0.5, {}]] },
    thunder: { prop: "bolt", ms: 90, when: "storm", frames: [[1.0, { head: -10 }], [0.1, { la: 100, ra: 100, hop: 0.9 }], [0.3, { la: 50, lf: 160, ra: 50, rf: 160, squat: 0.3 }], [1.6, { la: 50, lf: 160, ra: 50, rf: 160, squat: 0.3 }], [0.5, { head: -8 }], [0.3, {}]] },
    pumpkin: { prop: "pumpkin", ms: 150, when: "halloween", frames: [[0.5, { la: 50, lf: 60, ra: 50, rf: 60 }], [0.6, { la: 30, lf: 20, ra: 30, rf: 20, squat: 0.5 }], [0.4, {}], [2.5, { la: 28, ra: 28, head: 8 }], [0.5, { la: 150, ra: 150 }], [0.3, {}]] },
    fireworks: { prop: "fireworks", ms: 100, when: "fireworks", frames: [[0.5, { head: -16 }], [1.6, { head: -16 }], [0.3, { head: -16, la: 150, ra: 150, hop: 0.5 }], [0.3, { head: -16, la: 140, ra: 140 }], [1.6, { head: -16, ra: 150, rf: 5 }], [0.4, {}]] },
    lunch: { prop: "sandwich", ms: 150, when: "meal", frames: [[0.5, { ra: 45, rf: 120 }], ...rep(4, [0.35, { ra: 46, rf: 158, mouth: 0.8 }], [0.5, { ra: 45, rf: 120, mouth: 0.15 }]), [0.3, {}]] },
    lantern: { prop: "lantern", ms: 180, when: "dark", frames: [[0.5, { ra: 80, rf: 30 }], [1.4, { ra: 85, rf: 25, headX: 1 }], [1.4, { ra: 85, rf: 25, headX: -1 }], [1.0, { ra: 80, rf: 30 }], [0.4, {}]] },
    alarm: { hidden: true, frames: [...rep(6, [0.14, { la: 155, ra: 155, hop: 0.7 }], [0.14, { la: 140, ra: 140 }]), [0.2, {}]] }
  });
  const rnd = i => ((i * 0.618034) % 1);                   // (the same scatter every frame)
  Object.assign(PROPS, {
    breath(c, J, s) { for (let i = 0; i < 3; i++) { const ph = (s * 0.7 + i / 3) % 1; c.globalAlpha = 0.8 * (1 - ph); J.ring(J.head.x + J.hr * (0.7 + ph * 0.9), J.head.y + J.hr * 0.45 - ph * J.u * 0.7, J.u * (0.12 + 0.3 * ph)); } c.globalAlpha = 1; },
    snow(c, J, s) { const u = J.u, y0 = J.head.y - J.hr - 4 * u; for (let i = 0; i < 18; i++) { const x = J.cx0 + (rnd(i) - 0.5) * 13 * u + Math.sin(s * 1.3 + i) * u * 0.4, y = y0 + ((s * 1.6 * u + i * 97) % (J.ground - y0)); J.dot(x, y, u * 0.09); } },
    sun(c, J, s) { const u = J.u, x = J.cx0 + u * 3.6, y = J.head.y - J.hr - u * 2.2, r = u * 0.7; c.save(); tint(c, "#ffd23f"); J.ring(x, y, r);
      for (let i = 0; i < 8; i++) { const a = i / 8 * TAU + s * 0.4; J.line({ x: x + Math.cos(a) * r * 1.35, y: y + Math.sin(a) * r * 1.35 }, { x: x + Math.cos(a) * r * 1.85, y: y + Math.sin(a) * r * 1.85 }); } c.restore();
      for (const sd of [-1, 1]) { const ph = (s * 0.8 + (sd > 0 ? 0.5 : 0)) % 1; c.globalAlpha = 1 - ph; J.dot(J.head.x + sd * J.hr * 1.05, J.head.y - J.hr * 0.3 + ph * u * 0.9, u * 0.08); } c.globalAlpha = 1; },
    shades(c, J, s) { if (s < 0.9 || s > 4.4) return; const r = J.hr, y = J.head.y - r * 0.14, w = r * 0.42, h = r * 0.3; c.save(); if (S.skin === "avatar") c.strokeStyle = c.fillStyle = "#0b0b10";      // (dark lenses; on the stick figure, solid ones)
      for (const sd of [-1, 1]) { c.beginPath(); c.rect(J.head.x + sd * r * 0.42 - w / 2, y - h / 2, w, h); c.fill(); c.stroke(); }
      if (S.skin === "avatar") { c.strokeStyle = "#8f98a6"; for (const sd of [-1, 1]) J.line({ x: J.head.x + sd * r * 0.42 - w * 0.3, y: y - h * 0.2 }, { x: J.head.x + sd * r * 0.42 - w * 0.05, y: y - h * 0.2 }); c.strokeStyle = "#0b0b10"; }
      J.line({ x: J.head.x - r * 0.21, y: y - h * 0.3 }, { x: J.head.x + r * 0.21, y: y - h * 0.3 }); for (const sd of [-1, 1]) J.line({ x: J.head.x + sd * r * 0.63, y: y - h * 0.3 }, { x: J.head.x + sd * r * 0.98, y: y - h * 0.5 }); c.restore(); },
    wind(c, J, s) { const u = J.u, x0 = -2 * u, span = J.LW + 4 * u; c.globalAlpha = 0.7;
      for (let i = 0; i < 6; i++) { const x = x0 + ((s * (7 + i) * u + rnd(i) * span) % span), y = J.head.y - J.hr + i * u * 1.5, l = u * (1.4 + rnd(i + 3)); c.beginPath(); c.moveTo(x, y); c.lineTo(x + l, y); c.quadraticCurveTo(x + l + u * 0.5, y, x + l + u * 0.35, y - u * 0.3); c.stroke(); }
      c.globalAlpha = 1; c.save(); tint(c, "#c98a3c"); const lx = x0 + ((s * 6 * u) % span), ly = J.ground - u * 1.2 - Math.abs(Math.sin(s * 3)) * u * 2; c.beginPath(); c.ellipse(lx, ly, u * 0.3, u * 0.14, s * 5, 0, TAU); c.stroke(); c.restore(); },
    stars(c, J, s) { const u = J.u, top = J.head.y - J.hr - u * 0.6; c.save(); tint(c, "#ffe9a8");
      for (let i = 0; i < 9; i++) { const x = J.cx0 + (rnd(i) - 0.5) * 12 * u, y = top - rnd(i + 5) * u * 3.2, k = u * (0.1 + 0.12 * Math.abs(Math.sin(s * 1.7 + i * 2))); J.line({ x: x - k, y }, { x: x + k, y }); J.line({ x, y: y - k }, { x, y: y + k }); }
      const mx = J.cx0 + u * 3.8, my = top - u * 2.4; c.beginPath(); c.arc(mx, my, u * 0.7, 0.6, Math.PI * 1.6); c.stroke(); c.beginPath(); c.arc(mx + u * 0.34, my - u * 0.1, u * 0.56, 0.95, Math.PI * 1.42); c.stroke(); c.restore(); },
    bolt(c, J, s) { if (s < 1.0 || s > 1.3) return; const u = J.u, x = J.cx0 + u * 3.2, y = J.head.y - J.hr - u * 3.5; c.save(); tint(c, "#fff29a");
      if (s < 1.08) { c.globalAlpha = 0.16; c.fillRect(0, 0, J.LW, J.LH); c.globalAlpha = 1; }
      c.lineWidth *= 1.8; J.line({ x, y }, { x: x - u * 0.7, y: y + u * 2.2 }, { x: x + u * 0.2, y: y + u * 2.2 }, { x: x - u * 0.9, y: y + u * 5 }); c.restore(); },
    pumpkin(c, J, s) { if (s < 0.9) return; const u = J.u * 1.4, x = J.cx + J.u * 2.5, y = J.ground - u * 0.62; c.save(); tint(c, "#f08a1c"); c.fillStyle = "#000";
      c.beginPath(); c.ellipse(x, y, u * 0.82, u * 0.62, 0, 0, TAU); c.fill(); c.stroke(); c.beginPath(); c.ellipse(x, y, u * 0.4, u * 0.62, 0, 0, TAU); c.stroke(); J.line({ x, y: y - u * 0.62 }, { x: x + u * 0.12, y: y - u * 0.9 });
      tint(c, "#ffd23f"); c.globalAlpha = 0.75 + 0.25 * Math.sin(s * 9);
      for (const sd of [-1, 1]) J.line({ x: x + sd * u * 0.34, y: y - u * 0.02 }, { x: x + sd * u * 0.24, y: y - u * 0.26 }, { x: x + sd * u * 0.14, y: y - u * 0.02 }, { x: x + sd * u * 0.34, y: y - u * 0.02 });
      J.line({ x: x - u * 0.4, y: y + u * 0.18 }, { x: x - u * 0.2, y: y + u * 0.32 }, { x, y: y + u * 0.2 }, { x: x + u * 0.2, y: y + u * 0.32 }, { x: x + u * 0.4, y: y + u * 0.18 }); c.restore(); },
    fireworks(c, J, s) { const u = J.u, top = J.head.y - J.hr - u * 2.6, cols = ["#ff6b6b", "#6bc5ff", "#ffe066"];
      for (let b = 0; b < 3; b++) { const t0 = 0.5 + b * 1.25, k = (s - t0) / 1.4; if (k < 0 || k > 1) continue; const x = J.cx0 + (b - 1) * u * 3.2, y = top - (b % 2) * u * 1.2; c.save(); tint(c, cols[b]); c.globalAlpha = 1 - k;
        for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, r0 = u * (0.3 + 1.4 * k), r1 = u * (0.6 + 2.2 * k); J.line({ x: x + Math.cos(a) * r0, y: y + Math.sin(a) * r0 + k * k * u * 0.6 }, { x: x + Math.cos(a) * r1, y: y + Math.sin(a) * r1 + k * k * u * 0.6 }); } c.restore(); } },
    sandwich(c, J, s) { const u = J.u * 1.35, x = J.rh.x, y = J.rh.y - u * 0.25, n = Math.min(3, Math.floor(Math.max(0, s - 0.5) / 0.85)); c.save(); tint(c, "#d9a05b");
      const w = u * (0.7 - n * 0.14); if (w > u * 0.15) { c.strokeRect(x - u * 0.35, y - u * 0.2, w, u * 0.14); c.strokeRect(x - u * 0.35, y + u * 0.02, w, u * 0.14); J.line({ x: x - u * 0.35, y: y - u * 0.02 }, { x: x - u * 0.35 + w, y: y - u * 0.02 }); } c.restore(); },
    lantern(c, J, s) { const u = J.u, x = J.rh.x, y = J.rh.y + u * 0.75; c.save(); tint(c, "#ffcf6b"); c.globalAlpha = 0.1 + 0.04 * Math.sin(s * 7); c.beginPath(); c.arc(x, y, u * 2.1, 0, TAU); c.fill(); c.globalAlpha = 1;
      J.line(J.rh, { x, y: y - u * 0.38 }); c.strokeRect(x - u * 0.26, y - u * 0.38, u * 0.52, u * 0.7); J.dot(x, y, u * 0.12); c.restore(); }
  });
  // what she has on, for the season: drawn on her head all day, whatever else she's doing
  const HATS = {
    santa(c, r, col, ink) { c.beginPath(); c.moveTo(-r * 0.62, 0); c.quadraticCurveTo(-r * 0.25, -r * 1.05, r * 0.8, -r * 0.5); c.quadraticCurveTo(r * 0.3, -r * 0.55, r * 0.62, 0); c.closePath();
      c.fillStyle = col ? "#c8262c" : "#000"; c.fill(); c.strokeStyle = col ? "#5a0d10" : ink; c.stroke();
      c.fillStyle = col ? "#f4f4f4" : "#000"; c.strokeStyle = col ? "#9aa0a8" : ink; c.beginPath(); c.rect(-r * 0.72, -r * 0.14, r * 1.44, r * 0.24); c.fill(); c.stroke(); c.beginPath(); c.arc(r * 0.84, -r * 0.46, r * 0.16, 0, TAU); c.fill(); c.stroke(); },
    witch(c, r, col, ink) { c.fillStyle = col ? "#33204f" : "#000"; c.strokeStyle = col ? "#9a74d6" : ink;
      c.beginPath(); c.moveTo(-r * 0.5, -r * 0.04); c.quadraticCurveTo(-r * 0.1, -r * 0.9, r * 0.35, -r * 1.35); c.quadraticCurveTo(r * 0.2, -r * 0.7, r * 0.5, -r * 0.04); c.closePath(); c.fill(); c.stroke();
      c.beginPath(); c.ellipse(0, 0, r * 1.12, r * 0.15, 0, 0, TAU); c.fill(); c.stroke();
      c.strokeStyle = col ? "#f08a1c" : ink; c.beginPath(); c.moveTo(-r * 0.42, -r * 0.2); c.lineTo(r * 0.44, -r * 0.2); c.stroke(); },
    party(c, r, col, ink) { c.fillStyle = col ? "#2aa8e0" : "#000"; c.strokeStyle = col ? "#0d4a66" : ink;
      c.beginPath(); c.moveTo(-r * 0.4, 0); c.lineTo(0, -r * 1.15); c.lineTo(r * 0.4, 0); c.closePath(); c.fill(); c.stroke();
      c.strokeStyle = col ? "#ffe066" : ink; for (const k of [0.35, 0.68]) { c.beginPath(); c.moveTo(-r * 0.4 * (1 - k), -r * 1.15 * k); c.lineTo(r * 0.4 * (1 - k), -r * 1.15 * k + r * 0.12); c.stroke(); }
      c.fillStyle = col ? "#ffe066" : "#000"; c.beginPath(); c.arc(0, -r * 1.2, r * 0.12, 0, TAU); c.fill(); c.stroke(); }
  };
  // the puppy's ball games (see "the puppy's ball" below: these are played with the real ball, not a drawn prop)
  for (const k of ["nudge", "kick", "toss", "pounce", "bring"]) ACTS["ball_" + k] = { only: "puppy", play: k, frames: [[0.2, {}]] };
  Object.assign(GEST, Object.fromEntries(Object.entries(ACTS).filter(([k]) => !GEST[k]).map(([k, a]) => [k, a.frames])));
  S.idles = Object.keys(ACTS).filter(k => !ACTS[k].hidden);
  // her face and hand moves, by name, to the nearest thing a stick figure can do
  const AS = [[/wave|hello|bye|high_five|jazz/, "wave"], [/nod|yes/, "nod"], [/shake_head|^no$/, "shake"], [/shrug/, "shrug"], [/chin|think/, "think"],
    [/point_left/, "point_left"], [/point_up/, "point_up"], [/point|finger_gun|call_me/, "point"], [/thumbs_up|^ok$|peace|rock_on/, "thumbs_up"], [/thumbs_down/, "thumbs_down"],
    [/fist_pump|cheer|celebrat/, "cheer"], [/clap|drum/, "clap"], [/facepalm/, "facepalm"], [/cover|peekaboo/, "cover"], [/stop|fist_shake/, "stop"], [/salute/, "salute"],
    [/dance/, "dance"], [/wink_left/, "wink_l"], [/wink_right/, "wink_r"], [/double_blink/, "double_blink"], [/squint/, "squint"], [/eye_roll/, "eye_roll"], [/look_up/, "look_up"], [/look_down/, "look_down"],
    [/side_eye_left/, "side_eye_l"], [/side_eye_right/, "side_eye_r"], [/^wide$/, "wide"], [/reboot/, "reboot"], [/startle/, "startle"], [/blow_kiss/, "blow_kiss"], [/please/, "bow"],
    [/look_left/, "look_left"], [/look_right/, "look_right"], [/scan_room/, "look_around"]];
  const cur = { ...REST, headX: 0, tilt: 0, eyeX: 0, eyeY: 0 }, goal = { ...REST, headX: 0, tilt: 0, eyeX: 0, eyeY: 0 };
  let lookGoal = 0, lookAt = 0; const eyeGoal = { x: 0, y: 0 };
  let gest = null, shown = 0;                              // the gesture playing: { frames, i, until }, and fingers held up

  function target() {
    const m = MOOD_POSE[st.mood] || {};
    Object.assign(goal, REST, KINDS[kindName()].rest, { headX: 0 }, m);
    if (st.thinking && !gest) Object.assign(goal, { ra: 30, rf: 150, head: 9 });
    if (st.listening && !st.talking && !gest) Object.assign(goal, { head: (goal.head || 0) - 7, lean: (goal.lean || 0) - 2 });
    const now = performance.now();
    if (gest) Object.assign(goal, gest.frames[gest.i][1]);
    else if (held) Object.assign(goal, heldPose());
    else if (fx.asleep) Object.assign(goal, sleepPose(now));
    else if (st.talking && !steer && !steerZ) Object.assign(goal, talkPose(now));
    else if (fx.heat > 0.5) Object.assign(goal, heatPose(now));
    if (now < fx.lidUntil && !gest) goal.eyes = Math.max(goal.eyes || 0, fx.lid);          // a look held on her face (Face.prim.hold): lids part way down
    // walked by hand (a controller's stick): she steps that way, and stays where she's left until she does something else
    if ((steer || steerZ) && !gest) { const ph = Math.floor(performance.now() / 240) % 2; Object.assign(goal, { headX: Math.sign(steer), [ph ? "lfl" : "rfl"]: 0.45, la: ph ? 28 : 2, ra: ph ? 2 : 28 }); }
    // Gravity. The phone is tipped, so her floor is a slope, and she deals with it instead of talking about it:
    //   a little      she leans against it (below), arms a bit out
    //   more          arms right out and swaying, feet apart, knees bent
    //   more still    she can't hold it: windmilling arms, feet scrabbling, shuffling downhill
    //   against the side of the screen: one arm out to hold herself off it
    //   steeper yet   she sits down and slides
    // Level again, she walks back to the middle.
    const steep = Math.abs(tiltNow), dn = Math.sign(tiltNow);
    if (!gest && !steer && fl.from === fl.to) {
      const ph = Math.floor(performance.now() / (steep >= 26 ? 170 : 330)) % 2;
      if (steep >= 38) Object.assign(goal, { squat: 0.78, la: 96 + (ph ? 22 : -8), ra: 96 + (ph ? -8 : 22), ll: 26, rl: 26, head: -dn * 9, mouth: atWall ? 0 : 0.7 });
      else if (steep >= 16 && atWall) Object.assign(goal, { [dn > 0 ? "ra" : "la"]: 86, [dn > 0 ? "rf" : "lf"]: 0, [dn > 0 ? "la" : "ra"]: 48, lean: dn * 5, squat: 0.12, ll: 14, rl: 14 });
      else if (steep >= 26) Object.assign(goal, { la: ph ? 152 : 58, ra: ph ? 58 : 152, [ph ? "lfl" : "rfl"]: 0.5, lean: -dn * 8, squat: 0.16, head: -dn * 6, mouth: 0.5 });
      else if (steep >= 16) Object.assign(goal, { la: 74 + (ph ? 10 : -10), ra: 74 + (ph ? -10 : 10), ll: 17, rl: 17, squat: 0.1, lean: -dn * 3 });
      else if (steep >= 9) Object.assign(goal, { la: 42, ra: 42, ll: 13, rl: 13 });
      else if (offset && slid) { const ph2 = Math.floor(performance.now() / 240) % 2; Object.assign(goal, { headX: -Math.sign(offset), [ph2 ? "lfl" : "rfl"]: 0.45, la: ph2 ? 28 : 2, ra: ph2 ? 2 : 28 }); }   // walking back
    }
    goal.dx = (goal.dx || 0) + offset;
    // Her gaze drifts all the time. The figure follows it in half steps and at most once every four seconds,
    // so a wandering eye doesn't keep the whole figure redrawing.
    // Her eyes go where she's looking straight away (in quarter steps, so a jittering gaze doesn't keep her
    // redrawing); her head follows in half steps, a little over a second behind.
    const t = performance.now(), looking = t < st.lookUntil, lx = looking ? clamp(st.lookX, -1, 1) : 0, want = Math.round(lx * 2) / 2;
    if (want !== lookGoal && t - lookAt > 1200) { lookGoal = want; lookAt = t; }
    if (!gest && !fx.asleep) goal.headX = lookGoal;
    const ly = looking ? clamp(st.lookY || 0, -1, 1) : 0;
    if (Math.abs(lx - eyeGoal.x) > 0.2 || (!lx && eyeGoal.x)) eyeGoal.x = Math.round(lx * 4) / 4;      // (only when it has really moved on)
    if (Math.abs(ly - eyeGoal.y) > 0.2 || (!ly && eyeGoal.y)) eyeGoal.y = Math.round(ly * 4) / 4;
    goal.eyeX = eyeGoal.x; goal.eyeY = eyeGoal.y;
    if (gest) { const fr = gest.frames[gest.i][1]; if ("eyeX" in fr) goal.eyeX = fr.eyeX; if ("eyeY" in fr) goal.eyeY = fr.eyeY; }   // (an eye roll, a look up: her eyes, whatever she was looking at)
    if (hasBall() && !gest) ballPose();
    goal.tilt = tiltNow;                                    // she leans against the tilt of the phone, to stay upright
  }
  // Talking with her hands. While she talks (and isn't busy with anything else) her hands go with what she says: one
  // hand opened out, both, a hand to her chest, a little point, and her weight shifting from foot to foot now and
  // then. Each lasts a second or two and the next is never the same as the last, so it never settles into a loop;
  // a stressed word (a kick from her voice) flicks the forearm.
  const TALK = [{}, { ra: 52, rf: 74 }, { la: 52, lf: 74 }, { la: 44, lf: 66, ra: 44, rf: 66 }, { ra: 38, rf: 128 }, { ra: 72, rf: 40, head: -3 }, { la: 34, lf: 108, ra: 58, rf: 60 },
    { ra: 30, rf: 92 }, { la: 30, lf: 92 }, { la: 60, lf: 80, ra: 22, rf: 8, head: 3 }];
  const SHIFT = [{}, {}, { lean: 2, ll: 13, rl: 6, head: 3 }, { lean: -2, ll: 6, rl: 13, head: -3 }, { head: 5 }, { head: -4, headX: 0.2 }];
  let talkNow = { pose: {}, i: 0, j: 0, until: 0 };
  function talkPose(t) {
    if (t > talkNow.until) {
      let i = talkNow.i; while (i === talkNow.i) i = Math.floor(Math.random() * TALK.length);
      const j = Math.random() < 0.45 ? Math.floor(Math.random() * SHIFT.length) : 0;
      talkNow = { i, j, until: t + 900 + Math.random() * 1500, pose: { ...TALK[i], ...SHIFT[j] } };
      if (kindName() === "puppy") for (const k of ["lf", "rf"]) if (k in talkNow.pose) talkNow.pose[k] *= 0.6;   // (paws don't do much talking)
    }
    const p = { ...talkNow.pose };
    if (st.kick > 0.55) for (const k of ["rf", "lf"]) if (k in p) p[k] += 14;
    return p;
  }
  // Hot (Stick.heat over a half): every so often she fans herself with a hand for a few seconds; the sweat drops
  // are drawn with her face.
  function heatPose(t) {
    const ph = ((t - (fx.heatAt || 0)) % 15000) / 1000; if (ph > 3.4) return {};
    return { ra: 40, rf: 150 + (Math.floor(t / 180) % 2 ? 16 : -16), head: -5, mouth: 0.25 };
  }
  // Asleep (Stick.sleep): sat down with her head dropped (the puppy curled up on his side, the robot powered
  // down), breathing slowly. Half woken (a touch, a word): sat up, eyes half open, for twenty seconds, then down again.
  function sleepPose(t) {
    const k = kindName(), groggy = t - fx.wokeAt < 20000;
    if (groggy) return { ...sat, la: 30, lf: 20, ra: 30, rf: 20, head: 6, eyes: 0.42, mouth: 0 };
    if (k === "puppy") return { roll: 90, low: 4.6, la: 4, lf: 28, ra: 4, rf: 28, ll: 6, rl: 6, eyes: 1, head: 10 };      // (stretched out on his side, paws together)
    if (k === "robot") return { ...sat, la: 22, ra: 22, head: 10, eyes: 1 };
    return { ...sat, la: 24, lf: 14, ra: 24, rf: 14, head: 20, lean: 3, eyes: 1 };
  }
  let steer = 0, steerZ = 0, offset = 0, atWall = false, slid = false;     // slid: she's away from the middle because she slipped there (not because she was walked there)
  S.steer = (x, y = 0) => { steer = Math.abs(x) < 0.25 ? 0 : clamp(x, -1, 1); steerZ = Math.abs(y) < 0.25 ? 0 : clamp(y, -1, 1); if (steer || steerZ) wake(500); };   // (y: stick up is away, into the background)
  const endGest = () => { gest = null; for (const k of ["spin", "roll"]) cur[k] = ((cur[k] + 180) % 360 + 360) % 360 - 180; };   // (a full turn, or two, ends where it began)
  // what her body does when it's touched (see S.touched). _l and _r are sides of the screen.
  Object.assign(GEST, {
    ow_l: [[0.1, { la: 55, lf: 150, lean: 7, hop: 0.3, head: 10, eyes: 1 }], [0.9, { la: 55, lf: 150, lean: 5, head: 10, eyes: 1 }], [0.3, {}]],
    ow_r: [[0.1, { ra: 55, rf: 150, lean: -7, hop: 0.3, head: -10, eyes: 1 }], [0.9, { ra: 55, rf: 150, lean: -5, head: -10, eyes: 1 }], [0.3, {}]],
    high_l: [[0.14, { la: 150, lf: 8 }], [0.1, { la: 158, lf: 0, hop: 0.2 }], [0.5, { la: 150, lf: 8 }], [0.25, {}]],
    high_r: [[0.14, { ra: 150, rf: 8 }], [0.1, { ra: 158, rf: 0, hop: 0.2 }], [0.5, { ra: 150, rf: 8 }], [0.25, {}]],
    foot_l: [[0.12, { lfl: 1.0, la: 70, ra: 55, lean: 5 }], [0.55, { lfl: 1.0, la: 62, ra: 62, lean: 5 }], [0.25, {}]],
    foot_r: [[0.12, { rfl: 1.0, ra: 70, la: 55, lean: -5 }], [0.55, { rfl: 1.0, ra: 62, la: 62, lean: -5 }], [0.25, {}]],
    shove_l: [[0.12, { lean: -13, la: 60, ra: 108, rfl: 0.6, dx: -0.7 }], [0.2, { lean: 7, la: 104, ra: 70, lfl: 0.45, dx: -1.2 }], [0.25, { lean: -3, la: 75, ra: 75, dx: -1.2 }], [0.6, { dx: 0 }]],
    shove_r: [[0.12, { lean: 13, ra: 60, la: 108, lfl: 0.6, dx: 0.7 }], [0.2, { lean: -7, ra: 104, la: 70, rfl: 0.45, dx: 1.2 }], [0.25, { lean: 3, la: 75, ra: 75, dx: 1.2 }], [0.6, { dx: 0 }]],
    squash: [[0.12, { squat: 0.5, la: 70, ra: 70, head: 8 }], [0.4, { squat: 0.5, la: 70, ra: 70, head: 8 }], [0.15, { hop: 0.4 }], [0.25, {}]],
    petted: [[0.3, { head: 9, eyes: 1, squat: 0.06, lean: 2 }], ...rep(2, [0.4, { head: -6, eyes: 1, squat: 0.06, lean: -2 }], [0.4, { head: 9, eyes: 1, squat: 0.06, lean: 2 }]), [0.3, {}]],
    tickled: [...rep(5, [0.1, { hop: 0.25, la: 35, lf: 125, ra: 35, rf: 125, head: 7, lean: 4 }], [0.1, { la: 35, lf: 125, ra: 35, rf: 125, head: -7, lean: -4 }]), [0.3, {}]],
    // gravity: hitting the side of the screen, being knocked onto her bottom, being shaken silly
    thud: [[0.08, { squat: 0.3, la: 120, ra: 120, head: 12, eyes: 1 }], [0.25, { squat: 0.2, la: 70, ra: 70, eyes: 1 }], [0.2, {}]],
    knocked: [[0.12, { squat: 0.9, la: 130, ra: 130, lfl: 0.3, rfl: 0.3, head: -10, eyes: 1, mouth: 0.8 }], [0.7, { squat: 0.9, la: 62, ra: 62, ll: 24, rl: 24, head: 7, eyes: 1 }], [0.25, { squat: 0.9, la: 62, ra: 62, ll: 24, rl: 24, head: -7 }], [0.4, { squat: 0.4, la: 40, ra: 40 }], [0.3, {}]],
    dizzy: [...rep(3, [0.32, { lean: 9, head: -11, la: 55, ra: 30, eyes: 1, lfl: 0.15 }], [0.32, { lean: -9, head: 11, la: 30, ra: 55, eyes: 1, rfl: 0.15 }]), [0.3, { squat: 0.15 }], [0.3, {}]],
    boing: [[0.07, { head: 15 }], [0.08, { head: -13 }], [0.08, { head: 10 }], [0.08, { head: -7 }], [0.08, { head: 4 }], [0.2, {}]]
  });
  // The puppy's tricks, for when he's told. (Lying down is the figure turned on its side and lowered to the floor;
  // rolling over is that, turning about its own length, which in a flat drawing is getting thinner and wider again.)
  { const sitp = { ...sat, la: 30, ra: 30 }, lie = { roll: 90, low: 4.6, la: 46, lf: 30, ra: 8, rf: 24, ll: 10, rl: 4 }, up2 = [[0.3, { ...sat, la: 50, ra: 50 }], [0.3, {}]];
    Object.assign(GEST, {
      dog_sit: [[0.35, sitp], [4, { ...sitp, head: -7, mouth: 0.6 }], [0.3, {}]],
      dog_stay: [[0.35, sitp], [10, { ...sitp, head: -5 }], [0.3, { hop: 0.3, mouth: 0.8 }], [0.3, {}]],
      dog_down: [[0.3, { ...sat, lean: 16 }], [0.3, lie], [4.5, { ...lie, mouth: 0.5 }], ...up2],
      dog_roll: [[0.3, { ...sat, lean: 16 }], [0.3, lie], [0.25, { ...lie, spin: 90, dx: 0.5 }], [0.25, { ...lie, spin: 180, dx: 1 }], [0.25, { ...lie, spin: 270, dx: 1.5 }], [0.25, { ...lie, spin: 360, dx: 2 }], [0.4, { ...lie, spin: 360, dx: 2, mouth: 0.8 }], [0.3, { ...sat, dx: 2 }], [0.4, { dx: 0, hop: 0.2, mouth: 0.8 }], [0.3, {}]],
      dog_dead: [[0.15, { la: 130, ra: 130, head: -12, eyes: 1, mouth: 0.8, hop: 0.3 }], [0.3, { ...lie, la: 104, lf: 0, ll: 22, rl: 2, eyes: 1 }], [3.4, { ...lie, la: 104, lf: 0, ll: 22, rl: 2, eyes: 1, mouth: 0.9 }], [0.7, { ...lie, la: 60, head: 12 }], ...up2],
      dog_paw: [[0.25, { ra: 95, rf: 20, head: 6 }], ...rep(3, [0.2, { ra: 102, rf: 8, head: 6 }], [0.2, { ra: 86, rf: 32, head: 6 }]), [0.5, { ra: 95, rf: 20, mouth: 0.6 }], [0.3, {}]],
      dog_five: [[0.14, { ra: 150, rf: 8 }], [0.12, { ra: 158, rf: 0, hop: 0.25, mouth: 0.8 }], [0.7, { ra: 150, rf: 8, mouth: 0.6 }], [0.25, {}]],
      dog_speak: [...rep(3, [0.14, { mouth: 1, head: -10, hop: 0.18, la: 44, ra: 44 }], [0.16, { mouth: 0.1, head: 0, la: 40, ra: 40 }]), [0.3, {}]],
      dog_jump: [[0.15, { squat: 0.45, la: 50, ra: 50 }], [0.22, { hop: 1.1, la: 124, ra: 124, mouth: 0.8 }], [0.15, { squat: 0.3 }], [0.22, { hop: 0.9, la: 124, ra: 124, mouth: 0.8 }], [0.15, { squat: 0.25 }], [0.25, {}]],
      dog_good: [...rep(3, [0.17, { la: 150, ra: 150, hop: 0.45, mouth: 1 }], [0.17, { la: 120, ra: 120, mouth: 0.8 }]), ...rep(4, [0.16, { la: 44, ra: 44, hop: 0.2, mouth: 0.55, lean: 4 }], [0.16, { la: 40, ra: 40, mouth: 0.4, lean: -4 }]), [0.3, {}]]
    }); }
  // Standing on one foot when asked: held for a while, arms out, wobbling to keep her balance (the flamingo is
  // a pastime, over in three seconds).
  const bal = (side, s) => ({ [side === "l" ? "lfl" : "rfl"]: 1.7, la: s > 0 ? 100 : 74, ra: s > 0 ? 74 : 100, lean: s * 3 });
  // her eyebrows on their own: one up (skeptical), a wiggle, a flash, a frown
  GEST.brow_raise = [[0.15, { br: 0.9, bl: -0.15, head: -3 }], [1.3, { br: 1, bl: -0.2, head: -4, eyes: 0.15 }], [0.3, {}]];
  GEST.brow_raise_l = [[0.15, { bl: 0.9, br: -0.15, head: 3 }], [1.3, { bl: 1, br: -0.2, head: 4, eyes: 0.15 }], [0.3, {}]];
  GEST.brow_wiggle = [...rep(3, [0.14, { bl: 1, br: 1, mouth: 0.15 }], [0.14, { bl: -0.1, br: -0.1 }]), [0.3, {}]];
  GEST.brow_flash = [[0.12, { bl: 1, br: 1 }], [0.35, { bl: 1, br: 1 }], [0.25, {}]];
  GEST.frown = [[0.2, { bk: 1, bl: -0.3, br: -0.3, head: 4 }], [1.2, { bk: 1, bl: -0.3, br: -0.3, head: 5, mouth: 0 }], [0.3, {}]];
  // The face's little eye moves, done with her figure's eyes. (eyes: 1 shut, 0.1..0.5 lids part way down, below 0
  // wide open; eyeX/eyeY in a frame: where her eyes go, over where she'd otherwise be looking. A wink shuts one eye:
  // fx.wink, set as it starts.)
  Object.assign(GEST, {
    wink_l: [[0.12, { head: 5, bl: 0.5, br: -0.2, mouth: 0.15 }], [0.5, { head: 6, bl: 0.5, br: -0.25, mouth: 0.15 }], [0.3, {}]],
    wink_r: [[0.12, { head: -5, br: 0.5, bl: -0.2, mouth: 0.15 }], [0.5, { head: -6, br: 0.5, bl: -0.25, mouth: 0.15 }], [0.3, {}]],
    double_blink: [[0.7, {}]],
    squint: [[0.2, { eyes: 0.34, bk: 0.5, bl: -0.2, br: -0.2, head: 3 }], [1.3, { eyes: 0.36, bk: 0.55, bl: -0.2, br: -0.2, head: 4, headX: 0.1 }], [0.3, {}]],
    wide: [[0.12, { eyes: -0.5, bl: 1, br: 1, head: -3 }], [0.7, { eyes: -0.5, bl: 1, br: 1, head: -3 }], [0.3, {}]],
    reboot: [[0.1, { eyes: 1, head: 6 }], [0.55, { eyes: 1, head: 8, squat: 0.04, la: 14, ra: 14 }], [0.14, { eyes: -0.45, bl: 0.9, br: 0.9, head: -3 }], [0.45, { eyes: -0.3, bl: 0.6, br: 0.6 }], [0.3, {}]],
    eye_roll: [[0.18, { eyeX: -0.9, eyeY: -0.3, headX: -0.3, head: -3 }], [0.18, { eyeX: -0.45, eyeY: -1, head: -8, headX: -0.2 }], [0.18, { eyeX: 0.45, eyeY: -1, head: -8, headX: 0.2 }],
      [0.18, { eyeX: 0.9, eyeY: -0.3, headX: 0.35, head: -2 }], [0.6, { eyeX: 0, eyeY: 0, eyes: 0.3, head: 6, headX: 0.2, bl: -0.1, br: 0.35 }], [0.3, {}]],
    look_up: [[0.2, { eyeY: -1, head: -8 }], [1.1, { eyeY: -1, head: -9 }], [0.3, {}]],
    look_down: [[0.2, { eyeY: 1, head: 10 }], [1.1, { eyeY: 1, head: 11 }], [0.3, {}]],
    side_eye_l: [[0.2, { eyeX: -1, eyes: 0.36, headX: 0.35, bl: 0.5, br: -0.15 }], [2.0, { eyeX: -1, eyes: 0.38, headX: 0.35, bl: 0.5, br: -0.15, ...crossed }], [0.3, {}]],
    side_eye_r: [[0.2, { eyeX: 1, eyes: 0.36, headX: -0.35, br: 0.5, bl: -0.15 }], [2.0, { eyeX: 1, eyes: 0.38, headX: -0.35, br: 0.5, bl: -0.15, ...crossed }], [0.3, {}]],
    blow_kiss: [[0.3, { ra: 120, rf: 120, head: 4, mouth: 0.25 }], [0.35, { ra: 122, rf: 118, head: 5, eyes: 0.4 }], [0.25, { ra: 150, rf: 10, head: -4, hop: 0.1 }], [0.8, { ra: 148, rf: 12, head: -3, mouth: 0.15 }], [0.3, {}]],
    // her own body, felt or shown: a tap on the chest ("who, me?"), a puff of breath let out, a shiver, a
    // waking-up-sleepy (eyes rubbed, a yawn, a stretch that doesn't get far), and the dance-on-the-spot of a strobe
    chest: [[0.15, { ra: 26, rf: 128, head: 7, lean: -3, bl: 0.7, br: 0.7 }], [0.9, { ra: 26, rf: 130, head: 9, lean: -3, mouth: 0.3, bl: 0.6, br: 0.6 }], [0.3, {}]],
    exhale: [[0.25, { head: -5, la: 26, ra: 26, mouth: 0.1 }], [0.7, { head: 4, la: 14, ra: 14, mouth: 0.45, squat: 0.04 }], [0.3, {}]],
    tremble: [...rep(5, [0.08, { la: 34, lf: 130, ra: 34, rf: 130, lean: 1.5, head: 2, squat: 0.05 }], [0.08, { la: 36, lf: 128, ra: 32, rf: 132, lean: -1.5, head: -2, squat: 0.05 }]), [0.3, {}]],
    sleepy_wake: [[0.4, { ...sat, la: 60, lf: 140, ra: 60, rf: 140, head: 6, eyes: 1 }], ...rep(2, [0.25, { ...sat, la: 64, lf: 146, ra: 56, rf: 136, head: 6, eyes: 1 }], [0.25, { ...sat, la: 56, lf: 136, ra: 64, rf: 146, head: 6, eyes: 1 }]),
      [0.5, { ...sat, ra: 35, rf: 150, la: 30, head: -10, mouth: 1, eyes: 1 }], [1.0, { ...sat, ra: 35, rf: 150, la: 30, head: -12, mouth: 1, eyes: 1 }], [0.6, { ...sat, la: 120, ra: 120, lf: 20, rf: 20, head: -4, eyes: 0.45 }], [0.6, { ...sat, la: 30, ra: 30, lf: 20, rf: 20, head: 6, eyes: 0.4 }]],
    charge_sit: [[0.6, { ...sat, la: 25, ra: 25, head: 6 }], [0.8, { ...sat, la: 30, lf: 20, ra: 42, rf: -72, head: 12 }], [4.5, { ...sat, la: 30, lf: 20, ra: 42, rf: -72, head: 10, eyes: 0.3 }],
      [1.6, { ...sat, la: 30, lf: 20, ra: 42, rf: -72, head: 4, headX: 0.6 }], [3.5, { ...sat, la: 30, lf: 20, ra: 42, rf: -72, head: 14, eyes: 0.42 }], [0.5, { ...sat, head: -4, la: 40, ra: 40 }], [0.4, { squat: 0.35 }], [0.3, {}]],
    fan_self: [[0.3, { ra: 40, rf: 150, head: -6 }], ...wag({ ra: 40, rf: 150, head: -5 }, 10, 16), [0.4, { ra: 30, rf: 40, head: 4, mouth: 0.3 }], [0.3, {}]]
  });
  // the props that go with those (not pastimes, so kept apart from PROPS): the charging cable, puffs of breath
  const FXP = {
    cable(c, J, s) {                                        // from the wall socket at the screen's edge, along the floor, up to the plug at her chest
      const u = J.u, x0 = J.LW - u * 0.4, y0 = J.ground - u * 1.6, p = { x: J.rh.x + u * 0.1, y: J.rh.y - u * 0.15 }, y = J.ground - u * 0.05;
      c.save(); tint(c, "#9aa3ad");
      c.strokeRect(x0 - u * 0.1, y0 - u * 0.45, u * 0.5, u * 0.9);
      c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(x0 - u * 0.6, y, x0 - u * 1.8, y); c.lineTo(J.cx + u * 1.6, y); c.quadraticCurveTo(J.cx + u * 0.8, y, p.x, p.y); c.stroke();
      c.strokeRect(p.x - u * 0.13, p.y - u * 0.22, u * 0.26, u * 0.3);
      tint(c, "#ffd23f"); const k = (s * 0.6) % 1, q = { x: x0 - (x0 - J.cx - u * 1.6) * k, y }; c.globalAlpha = 0.9; J.dot(q.x, q.y - u * 0.02, u * 0.08);   // power, running along it
      c.restore(); c.globalAlpha = 1;
    },
    breath: PROPS.breath
  };
  // (a gesture played with one of those props: [prop, how often it's redrawn])
  const GEST_PROP = { charge_sit: ["cable", 200], exhale: ["breath", 90], tremble: ["breath", 90] };
  GEST.knee_l = [[0.06, { lfl: 0.35 }], [0.1, { lfl: 1.1, ll: 0, la: 30, mouth: 0.5 }], [0.18, { lfl: 0.2 }], [0.25, {}]];   // the knee-jerk: tap, kick
  GEST.knee_r = [[0.06, { rfl: 0.35 }], [0.1, { rfl: 1.1, rl: 0, ra: 30, mouth: 0.5 }], [0.18, { rfl: 0.2 }], [0.25, {}]];
  for (const side of ["l", "r"]) GEST["one_foot_" + side] = [[0.4, { ...bal(side, 0), la: 88, ra: 88 }], ...rep(6, [0.6, bal(side, 1)], [0.6, bal(side, -1)]), [0.3, { hop: 0.15 }], [0.3, {}]];

  // ---------- moving when asked ----------
  // The figure on the screen is her body, and he can ask her to use it ("stand on one foot", "wave", "bow"); her
  // online brain does it with the move tool, the plain words do it with no brain. With only her face on the screen
  // she steps out as her figure for it and goes back to her face a little after.
  const MOVE_WORDS = [
    [/\bright (?:foot|leg)\b/, /\b(?:stand|balance|hop)\b/, "one_foot_r"], [/\b(?:one|left) (?:foot|leg)\b|flamingo|\bbalance\b/, /\b(?:stand|balance|hop|flamingo)\b/, "one_foot_l"],
    [/\bright (?:foot|leg)\b/, null, "foot_r"], [/\b(?:left )?(?:foot|leg)\b/, /\b(?:lift|raise|pick up|show)\b/, "foot_l"],
[/(?:raise|lift|arch) (?:an |your |one )?(?:eye ?)?brows?|eyebrow up/, null, "brow_raise"], [/wiggle (?:your )?(?:eye ?)?brows|eyebrows? (?:wiggle|dance)/, null, "brow_wiggle"], [/\bfrown\b|furrow/, null, "frown"],
    [/\bwave\b/, null, "wave"], [/\bnod\b/, null, "nod"], [/\bshake (?:your )?head\b/, null, "shake"], [/\bshrug\b/, null, "shrug"], [/\bthink(?:ing)?\b/, null, "think"],
    [/\bpoint(?: up)\b/, null, "point_up"], [/\bpoint\b/, null, "point"], [/thumbs? down/, null, "thumbs_down"], [/thumbs? up/, null, "thumbs_up"], [/\bcheer\b|celebrate/, null, "cheer"],
    [/face ?palm/, null, "facepalm"], [/cover (?:your )?(?:eyes|face)/, null, "cover"], [/\bsalute\b/, null, "salute"], [/\bbow\b/, null, "bow"], [/\bdance\b/, null, "dance"],
    [/\bjump(?:ing)? jacks?\b/, null, "jacks"], [/\bstumble|trip\b/, null, "stumble"], [/\bgiggle|laugh\b/, null, "giggle"]];
  S.moveName = what => {
    const low = String(what || "").toLowerCase().replace(/_/g, " ").replace(/[^a-z' ]+/g, " ").replace(/\s+/g, " ").trim(), k = kindName();
    const ok = n => GEST[n] && (!ACTS[n]?.only || ACTS[n].only === k) && (!/^dog_/.test(n) || k === "puppy");
    const direct = low.replace(/ /g, "_"); if (ok(direct)) return direct;
    for (const [re, need, n] of MOVE_WORDS) if (re.test(low) && (!need || need.test(low)) && ok(n)) return n;
    if (k === "puppy") for (const [re, n] of [[/\bsit\b/, "dog_sit"], [/\bstay\b/, "dog_stay"], [/\b(?:lie|lay|get) down\b/, "dog_down"], [/roll ?over/, "dog_roll"], [/play dead/, "dog_dead"],
      [/\bpaw\b|shake hands/, "dog_paw"], [/high five/, "dog_five"], [/\bspeak\b|\bbark\b/, "dog_speak"], [/\bjump\b/, "dog_jump"], [/\bspin\b|chase (?:your )?tail/, "chase_tail"], [/\bbeg\b/, "beg"]]) if (re.test(low) && ok(n)) return n;
    const a = ASKED.find(([re]) => re.test(low)); if (a && ok(a[1])) return a[1];
    if (/make ?-?up|get ready|freshen up|primp|pretty yourself/.test(low)) { const m = ["lipstick", "mascara", "blush", "powder", "eyeliner", "mirror", "hairbrush", "perfume", "earrings"].filter(ok); if (m.length) return m[Math.floor(Math.random() * m.length)]; }
    return "";
  };
  S.moveList = () => { const k = kindName(); return [...new Set(["stand on one foot", "lift a foot", ...Object.keys(GEST).filter(n => !/^(?:one_foot|foot_|ow_|high_|look_|shove_|dog_|land|knocked|count|startle|squash|petted|tickled|boing|wink_|double_blink|side_eye_|wide|reboot|chest|exhale|tremble|sleepy_wake|charge_|fan_self)/.test(n) && (!ACTS[n]?.only || ACTS[n].only === k)).map(n => n.replace(/_/g, " "))])]; };
  let moveBack = 0;
  const FACE_DOES = { nod: F => F.gesture("nod"), shake: F => F.gesture("shake_head"), look_left: F => F.gesture("look_left"), look_right: F => F.gesture("look_right"),
    look_up: F => F.gesture("look_up"), look_down: F => F.gesture("look_down"), eye_roll: F => F.gesture("eye_roll"), squint: F => F.gesture("squint"),
    wink_l: F => F.gesture("wink_left"), wink_r: F => F.gesture("wink_right"), brow_flash: F => F.gesture("wide"), wide: F => F.gesture("wide"),
    brow_raise: (F, P) => P.hold({ browAsym: 0.75, browY: -0.25 }, 1600), brow_raise_l: (F, P) => P.hold({ browAsym: -0.75, browY: -0.25 }, 1600),
    frown: (F, P) => P.hold({ browA: 0.9, browY: 0.35, mouth: -0.25 }, 1500),
    brow_wiggle: (F, P) => { for (let i = 0; i < 6; i++) setTimeout(() => P.hold({ browY: i % 2 ? 0.1 : -0.9, mouth: 0.3 }, 200), i * 150); } };
  S.move = async what => {
    const name = S.moveName(what);
    if (!name) return `FAILED: "${what}" isn't a move you've learned yet. Moves you know: ${S.moveList().join(", ")}. Do the nearest one, or say you haven't learned that one yet.`;
    // With her face showing, what a face can do (a nod, a shake of the head, her eyebrows, a look) is done by the
    // face, where she is, instead of stepping out as her figure for it.
    const F = window.Face, P = F?.prim, onFace = !S.on && F && !window.Dark?.on && FACE_DOES[name];
    if (onFace) { try { FACE_DOES[name](F, P); } catch (e) { console.error(e); }
      return `Done: your face did it (${name.replace(/_/g, " ")}). Say it as something you did.`; }
    let stepped = false;
    if (!S.on) { S.show("stick", "to move"); stepped = true; await new Promise(r => setTimeout(r, 450)); }
    if (!S.on) return "FAILED: your figure couldn't come out just now.";
    if (play) endPlay(); if (gest) endGest();
    if (ACTS[name]?.play) startPlay(ACTS[name].play); else S.gesture(name);
    const secs = Math.round((GEST[name] || []).reduce((n, f) => n + f[0], 0) * (KINDS[kindName()].slow || 1));
    clearTimeout(moveBack);
    if (stepped) moveBack = setTimeout(() => { if (S.wanted() !== "stick" && S.look() === "stick") S.show(S.wanted(), "done moving"); }, (secs + 6) * 1000);
    const LABEL = { one_foot_l: "standing on your left foot", one_foot_r: "standing on your right foot", foot_l: "lifting your left foot", foot_r: "lifting your right foot" };
    return `Done: your body did it (${LABEL[name] || name.replace(/^dog_/, "").replace(/_/g, " ")}, about ${Math.max(1, secs)} seconds)${stepped ? "; you stepped out as your whole figure to do it" : ""}. Say it as something you did.`;
  };

  S.gesture = name => {
    if (!S.on) return;
    const frames = GEST[name] || ACTS[name]?.frames; if (!frames) return;
    if (play) endPlay();
    if (gest) endGest();
    const slow = KINDS[kindName()].slow;
    if (/^(?:startle|knocked|stumble|boing|land|alarm|knee_)/.test(name)) browMoment(1, 1, -0.2, 900);
    else if (/^(?:ow_|grumble|facepalm|shake|thumbs_down|back_ache)/.test(name)) browMoment(-0.3, -0.3, 1, 1200);
    else if (/^(?:think|scratch|ghost_scan)/.test(name)) browMoment(0.1, 0.4, 0.5, 1800);
    else if (/^(?:shrug|giggle|tickled|high_|cheer|wave)/.test(name)) browMoment(0.7, 0.7, 0, 800);
    else if (/^(?:mirror|azazel_talk|tarot|hips|lipstick)/.test(name)) browMoment(Math.random() < 0.5 ? 0.8 : -0.1, Math.random() < 0.5 ? 0.8 : -0.1, 0, 1600);
    else if (/^mascara/.test(name)) browMoment(1, 1, -0.3, 3200);                                // eyebrows up, mouth open
    else if (/^(?:wide|reboot|chest)/.test(name)) browMoment(0.8, 0.8, -0.1, 900);
    const now = performance.now(), ep = GEST_PROP[name] || [];
    if (/^wink_/.test(name)) { fx.wink = name === "wink_l" ? 1 : -1; fx.winkUntil = now + 480; }   // (her left eye is on the right of the screen, as on her face)
    if (name === "double_blink") { blinkAt = now; blinkLen = 130; fx.blink2 = now + 290; }
    gest = { frames, i: 0, until: now + frames[0][0] * 1000 * slow, name, t0: now, ms: ACTS[name]?.ms || ep[1] || 80, prop: ACTS[name]?.prop || ep[0] || "", slow, beat: ONBEAT.test(name) };
    if (gest.beat) gest.until = onBeat(now, frames[0][0] * 1000 * slow);
    wake(frames.reduce((a, f) => a + f[0], 0) * 1000 * slow + 600);
  };
  // Dancing in time. With a beat to go by (the face's, set by her ears in audiosmarts.js, or theirs directly), each
  // step of a dance, a sway or a hum ends on a beat (or a half beat, for slow music) instead of on its own clock.
  const ONBEAT = /^(?:dance|sway|hum|robot_dance|rock|hula)$/;
  const beatNow = () => { const b = fx.beat || window.AudioSmarts?.beat; return b && b.bpm > 30 && b.bpm < 260 ? b : null; };
  function onBeat(t, ms) {
    const b = beatNow(); if (!b) return t + ms;
    let unit = 60000 / b.bpm; if (unit > 450) unit /= 2;
    const t0 = b.t0 ?? 0, n = Math.max(1, Math.round(ms / unit));
    let at = t0 + Math.round((t + n * unit - t0) / unit) * unit;
    if (at < t + unit * 0.4) at += unit;
    return at;
  }

  // ---------- what the face shows, the figure shows ----------
  // Stick.effect(name, seconds): the face's show effects, on her body. The ones that are moves go on for as long as
  // the effect does (frame() starts each again as the last ends); the rest are drawn on and round her (drawFx).
  const EFFECT_GEST = { dance: () => kindName() === "robot" ? "robot_dance" : "dance", disco: () => kindName() === "robot" ? "robot_dance" : "dance", dizzy: () => "dizzy", strobe: () => "alarm" };
  S.effect = (name, seconds = 6) => {
    name = String(name || ""); const t = performance.now();
    if (!(+seconds > 0)) { if (fx.effect === name || !name) { fx.effect = ""; if (gest && gest.fx) endGest(); } return; }      // (seconds 0: stop it)
    fx.effect = name; fx.effectT0 = t; fx.effectUntil = t + Math.min(+seconds, 75) * 1000;
    if (!S.on || fx.asleep) return;
    const once = { heart_eyes: seconds >= 3 && !/^(?:robot|puppy)$/.test(kindName()) ? "draw_heart" : "blow_kiss", shades: "shades", glitch_storm: "tremble", sparkle: "giggle", rainbow: "cheer" }[name];
    if (once && GEST[once] && (!gest || gest.idle)) { if (play) endPlay(); S.gesture(once); if (gest) { gest.idle = true; gest.fx = true; } }
    if (EFFECT_GEST[name] && gest && gest.idle && !gest.fx) endGest();
    wake(900);
  };
  // Her mind tells the body what state it's in. (The calls come from mind.js, and are safe to make whether or not the
  // figure is up: the state is kept and shown when it is.)
  S.charging = (on, level) => {
    const was = fx.charging; fx.charging = !!on; if (level != null && isFinite(+level)) fx.level = clamp(+level > 1 ? +level / 100 : +level, 0, 1);
    if (on && !was) fx.chargeAt = performance.now() - 22000;        // (plugged in: her charging thing in a few seconds)
    if (!on && was && gest && /^charge_/.test(gest.name || "")) endGest();
    wake(500);
  };
  S.heat = level => { const v = clamp(+level || 0, 0, 1); if (Math.abs(v - fx.heat) < 0.02) return; if (v > 0.5 && fx.heat <= 0.5) fx.heatAt = performance.now(); fx.heat = v; wake(500); };
  S.sleep = on => {
    on = !!on; if (on === fx.asleep) return;
    fx.asleep = on; fx.wokeAt = -1e9;
    if (on) { if (gest) endGest(); if (play) endPlay(); }
    else if (S.on) { S.gesture(kindName() === "puppy" ? "dog_jump" : "stretch"); if (gest) gest.idle = true; }      // (up properly: a stretch)
    lastBusy = performance.now(); wake(1200);
  };
  S.asleep = () => fx.asleep;
  function wakeSleepy() {                                   // a touch or a word while she's asleep: up on one elbow, groggy
    if (!fx.asleep || !S.on) return "";
    const t = performance.now(), already = t - fx.wokeAt < 20000; fx.wokeAt = t;
    if (!already && kindName() !== "robot") { S.gesture("sleepy_wake"); if (gest) gest.idle = true; return "sleepy_wake"; }
    S.gesture("nod"); if (gest) gest.idle = true; return "nod";
  }

  // ---------- drawing ----------
  function size() {
    if (!cv) return;
    dpr = Math.min(3, window.devicePixelRatio || 1);       // hairlines want the screen's real pixels
    W = cv.clientWidth; H = cv.clientHeight;
    try { const r = cv.getBoundingClientRect(); offX = r.left; offY = r.top; } catch {}
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  }
  const rad = d => d * Math.PI / 180;

  // ---------- which way is down ----------
  // Four floors: the bottom edge of the screen, the right edge, the top, the left. The page itself never turns
  // (screen rotation can stay off); only she does. "Down" comes from the phone's tilt sensor, which her page
  // already reads to know when she's been tipped over.
  const DOWN = [0, 90, 180, -90], ROT = [0, -90, 180, 90];   // where down points on screen (0 = bottom edge), and how far her drawing is turned for it
  const fl = { from: 0, to: 0, t0: 0, dur: 620 };
  let tiltNow = 0, cand = -1, candSince = 0, flipped = false;
  const frameOf = i => {
    const side = i % 2 === 1, LW = side ? H : W, LH = side ? W : H;
    return { rot: ROT[i], LW, LH, gf: i === 0 ? 0.64 : i === 2 ? 0.9 : 0.93,           // (on the bottom edge she stands clear of her captions and the chat box)
      u: side ? Math.min(LW * 0.85 / 10.5, LH * 0.068) : Math.min(LW * 0.85, LH * 0.48) / 10.5 };
  };
  const turnTo = (a, b, k) => a + ((((b - a) % 360) + 540) % 360 - 180) * k;
  function floorNow(t) {
    const b = frameOf(fl.to); if (fl.from === fl.to) return b;
    const e = clamp((t - fl.t0) / fl.dur, 0, 1), k = e * e, a = frameOf(fl.from);          // she falls: slow, then fast
    if (e >= 1) { fl.from = fl.to; S.gesture(flipped ? "knocked" : "land"); flipped = false; return b; }
    return { rot: turnTo(a.rot, b.rot, k), LW: lerp(a.LW, b.LW, k), LH: lerp(a.LH, b.LH, k), gf: lerp(a.gf, b.gf, k), u: lerp(a.u, b.u, k) };
  }
  S.floor = () => ["bottom", "right", "top", "left"][fl.to];
  S.pose = () => ({ ...cur });                             // (for checking her from outside)
  function sense(t) {
    const off = typeof settings !== "undefined" && settings.lightTurn === false;
    let g = null; try { g = typeof grav !== "undefined" ? grav : null; } catch {}
    if (S.gravity) g = S.gravity;                          // (for testing without a phone)
    try {
      if (typeof motion !== "undefined" && motion && g) {
        const jx = motion.x - g.x, big = Math.hypot(jx, motion.y - g.y, motion.z - g.z);
        if (big > 6) { S.jolt = true; S.joltBig = Math.max(S.joltBig || 0, big); S.joltDir = fl.to === 0 && Math.abs(jx) > 2.5 ? -Math.sign(jx) : 0; }   // (she goes the way the phone was pushed out from under her)
      }
    } catch {}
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
        if (play) endPlay();
        depth = 0; parked = false; tug = null;
        if (ball.held !== "finger") Object.assign(ball, { held: "", x: (Math.random() - 0.5) * 3, y: 9, z: 0, vx: 0, vy: 0, vz: 0, still: false });   // (it falls to the new floor too)
        const q = fl.dur / 4000; flipped = Math.abs(fl.from - fl.to) === 2; offset = 0; atWall = false;
        gest = { frames: [[q, { la: 150, ra: 70, ll: 26, rl: 8, hop: 0.5, head: -8, mouth: 0.8 }], [q, { la: 70, ra: 150, ll: 8, rl: 26, hop: 0.5, head: 8, mouth: 0.8 }], [q, { la: 150, ra: 70, ll: 26, rl: 8, hop: 0.5, head: -8, mouth: 0.8 }], [q, { la: 110, ra: 110, ll: 20, rl: 20, hop: 0.3, mouth: 0.8 }]], i: 0, until: t + fl.dur / 4, name: "fall" };
        wake(fl.dur + 900);
        try { logEvent("auto", { detail: "stick figure: the " + S.floor() + " edge is her floor now" }); } catch {}
      }
    } else { cand = -1; if (tilt !== tiltNow) { tiltNow = tilt; wake(400); } }
  }

  // ---------- what's drawn on her face and round her ----------
  // On her face (drawn in the head's own frame, so it turns with her head): her mood (tears when she's sad, a blush
  // when she's happy, flirty or petted, steam when she's angry, sparkles when she's excited), sweat when she's hot,
  // a spot lit up for Simon, and the face's show effects that belong on a face (hearts for eyes, lasers, shades).
  // The stick figure gets them in her ink (light mode is one colour), the colour bodies in colour. Returns whether
  // anything there moves, so the clock knows to keep drawing a few frames a second.
  const HL_AT = { "left eye": [1, "eye"], "right eye": [-1, "eye"], nose: [0, 0.12], mouth: [0, 0.42], "left cheek": [0.66, 0.2], "right cheek": [-0.66, 0.2], forehead: [0, -0.7], chin: [0, 0.82] };
  function faceFx(c, F) {
    const { hr, u, t, AV, DOG, ink, gx } = F, m = st.mood, col = (a, b) => AV ? a : b || ink;
    const ex = hr * (DOG ? 0.46 : AV ? 0.52 : 0.38), ey = -hr * (DOG ? 0.1 : AV ? 0.18 : 0.12), er = hr * (DOG ? 0.26 : AV ? 0.18 : 0.17);
    const cheekX = hr * (DOG ? 0.62 : AV ? 0.72 : 0.6), cheekY = hr * (DOG ? 0.18 : AV ? 0.14 : 0.2);
    let moving = false;
    const drop = (x, y, r, fill) => { c.beginPath(); c.moveTo(x, y - r * 1.9); c.quadraticCurveTo(x + r * 1.1, y - r * 0.2, x, y + r); c.quadraticCurveTo(x - r * 1.1, y - r * 0.2, x, y - r * 1.9); c.closePath();
      if (AV) { c.fillStyle = fill; c.fill(); } else { c.fillStyle = "#000"; c.fill(); c.strokeStyle = ink; c.stroke(); } };
    c.save(); c.lineWidth = Math.max(0.9, u * (AV ? 0.06 : 0.035)); c.lineCap = "round";
    if (!fx.asleep) {
      if (m === "sad") for (const s of [-1, 1]) {           // tears: one at a time down each cheek
        const ph = ((t / 2600) + (s > 0 ? 0.45 : 0)) % 1; c.globalAlpha = ph < 0.8 ? 1 : (1 - ph) * 5;
        drop(gx + s * ex * 0.95, ey + er + ph * hr * 0.75, hr * 0.07, "#8fd0ff"); moving = true;
      }
      c.globalAlpha = 1;
      if (/happy|flirty/.test(m) || t < fx.blushUntil) for (const s of [-1, 1]) {      // a blush
        const x = gx + s * cheekX, y = cheekY;
        if (AV) { c.fillStyle = "rgba(255,110,150,0.42)"; c.beginPath(); c.ellipse(x, y, hr * 0.2, hr * 0.1, 0, 0, TAU); c.fill(); }
        else { c.strokeStyle = ink; for (const k of [-1, 0, 1]) { c.beginPath(); c.moveTo(x + k * hr * 0.09 - hr * 0.03, y + hr * 0.05); c.lineTo(x + k * hr * 0.09 + hr * 0.03, y - hr * 0.05); c.stroke(); } }
      }
      if (m === "angry") for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {     // steam, puffing out of the top of her head
        const ph = ((t / 1300) + i * 0.5 + (s > 0 ? 0.25 : 0)) % 1, x = s * hr * (0.85 + ph * 0.55), y = -hr * (0.85 + ph * 0.75);
        const r = hr * (0.07 + ph * 0.12); c.globalAlpha = 0.9 * (1 - ph); c.strokeStyle = col("#e9edf2"); c.fillStyle = AV ? "rgba(233,237,242,0.35)" : "#000";
        c.beginPath(); c.arc(x - r * 0.7, y + r * 0.2, r * 0.75, 0, TAU); c.arc(x, y - r * 0.35, r, 0, TAU); c.arc(x + r * 0.75, y + r * 0.2, r * 0.7, 0, TAU);   // (a little cloud: three puffs)
        c.fill(); for (const [dx, dy, k] of [[-0.7, 0.2, 0.75], [0, -0.35, 1], [0.75, 0.2, 0.7]]) { c.beginPath(); c.arc(x + dx * r, y + dy * r, k * r, 0, TAU); c.stroke(); } moving = true;
      }
      c.globalAlpha = 1;
      if (m === "excited") for (let i = 0; i < 4; i++) {   // sparkles, twinkling round her head
        const a = -2.4 + i * 1.6, k = Math.max(0, Math.sin(t / 380 + i * 1.9)), x = Math.cos(a) * hr * 1.45, y = Math.sin(a) * hr * 1.25 - hr * 0.2, r = hr * (0.05 + 0.13 * k);
        c.strokeStyle = col("#ffe27a"); c.globalAlpha = 0.35 + 0.65 * k; c.beginPath(); c.moveTo(x - r, y); c.lineTo(x + r, y); c.moveTo(x, y - r); c.lineTo(x, y + r); c.stroke(); moving = true;
      }
      c.globalAlpha = 1;
      if (fx.heat > 0.5) {                                  // hot: sweat, running down from her temple
        const side = hr * (DOG ? 1.0 : AV ? 1.12 : 0.98);
        for (let i = 0; i < (fx.heat > 0.8 ? 2 : 1); i++) { const ph = ((t / 1800) + i * 0.5) % 1; c.globalAlpha = ph < 0.75 ? 1 : (1 - ph) * 4; drop(side * (i ? -1 : 1), -hr * 0.5 + ph * hr * 0.7, hr * 0.1, "#9fdcff"); }
        c.globalAlpha = 1; moving = true;
      }
    }
    if (fx.hl && t < fx.hl.until) {                         // Simon Says: that spot lit up
      const p = HL_AT[fx.hl.zone]; if (p) { const x = p[1] === "eye" ? gx + p[0] * ex : p[0] * hr, y = p[1] === "eye" ? ey : p[1] * hr, k = clamp((fx.hl.until - t) / 150, 0, 1);
        c.globalCompositeOperation = "lighter"; const g = c.createRadialGradient(x, y, 0, x, y, hr * 0.42);
        g.addColorStop(0, `hsla(${fx.hl.hue},100%,62%,${0.95 * k})`); g.addColorStop(1, `hsla(${fx.hl.hue},100%,55%,0)`); c.fillStyle = g; c.beginPath(); c.arc(x, y, hr * 0.42, 0, TAU); c.fill();
        c.globalCompositeOperation = "source-over"; moving = true; }
    }
    const e = fx.effect, es = (t - fx.effectT0) / 1000;
    if (e === "heart_eyes") for (const s of [-1, 1]) {      // hearts for eyes, beating
      const x = gx + s * ex, r = er * (1.15 + 0.15 * Math.sin(t / 110)); c.fillStyle = "#ff3d8b"; c.strokeStyle = AV ? "#7a0d33" : ink;
      c.beginPath(); c.moveTo(x, ey + r * 0.6); c.bezierCurveTo(x - r * 1.5, ey - r * 0.4, x - r * 0.6, ey - r * 1.5, x, ey - r * 0.55); c.bezierCurveTo(x + r * 0.6, ey - r * 1.5, x + r * 1.5, ey - r * 0.4, x, ey + r * 0.6); c.fill(); c.stroke();
    }
    if (e === "laser_eyes") for (const s of [-1, 1]) {      // a red glow in each eye
      const x = gx + s * ex, k = 0.75 + 0.25 * Math.sin(t / 60 + s); c.globalCompositeOperation = "lighter";
      const g = c.createRadialGradient(x, ey, 0, x, ey, er * 2.4); g.addColorStop(0, `rgba(255,60,40,${k})`); g.addColorStop(0.35, `rgba(255,20,20,${0.5 * k})`); g.addColorStop(1, "rgba(255,0,0,0)");
      c.fillStyle = g; c.beginPath(); c.arc(x, ey, er * 2.4, 0, TAU); c.fill(); c.globalCompositeOperation = "source-over";
    }
    if (e === "shades" && es > 0.6) PROPS.shades(c, { head: { x: gx * 0.5, y: 0 }, hr, line: F.line }, 2);
    c.restore(); c.globalAlpha = 1; c.globalCompositeOperation = "source-over";
    return moving || !!e;
  }
  // Round her (drawn in her floor's frame): sparkles bursting, rainbow ones, disco lights, the z's of sleep, how full
  // she is while charging, and the flash.
  function bodyFx(c, J) {
    const { t, u, head, headAt, hr, hip, AV, ink, LW, ground } = J, e = fx.effect, es = (t - fx.effectT0) / 1000, mx = (head.x + hip.x) / 2, my = (head.y + hip.y) / 2;
    let moving = false;
    c.save(); c.lineCap = "round"; c.lineWidth = Math.max(0.9, u * (AV ? 0.07 : 0.04));
    if (e === "sparkle" || e === "rainbow") {                // a burst of sparkles, out from her and fading, again and again
      for (let i = 0; i < 14; i++) {
        const ph = (es / 1.4 + rnd(i + 2)) % 1, a = rnd(i) * TAU + i, d = u * (1.6 + 3.4 * ph), x = mx + Math.cos(a) * d * 0.8, y = my + Math.sin(a) * d, r = u * 0.24 * (1 - ph * 0.6);
        c.strokeStyle = e === "rainbow" ? `hsl(${(i * 26 + es * 120) % 360},95%,62%)` : AV ? "#ffe9a0" : ink; c.globalAlpha = 1 - ph;
        c.beginPath(); c.moveTo(x - r, y); c.lineTo(x + r, y); c.moveTo(x, y - r); c.lineTo(x, y + r); c.stroke();
      }
      if (e === "rainbow") { c.globalAlpha = 0.5; for (let i = 0; i < 6; i++) { c.strokeStyle = `hsl(${i * 50},95%,60%)`; c.lineWidth = u * 0.16; c.beginPath(); c.arc(mx, ground, u * (4.6 + i * 0.2), Math.PI, TAU); c.stroke(); } }
      moving = true;
    }
    if (e === "disco") {                                    // lights sweeping round the room, and over her
      c.globalCompositeOperation = "lighter";
      for (let i = 0; i < 4; i++) { const x = LW / 2 + Math.sin(es * (0.9 + i * 0.3) + i * 1.7) * LW * 0.42, y = ground - u * (1 + ((i * 2.3 + es * 0.7) % 7)), g = c.createRadialGradient(x, y, 0, x, y, u * 1.6);
        g.addColorStop(0, `hsla(${(i * 90 + es * 60) % 360},100%,60%,0.45)`); g.addColorStop(1, "hsla(0,0%,0%,0)"); c.fillStyle = g; c.beginPath(); c.arc(x, y, u * 1.6, 0, TAU); c.fill(); }
      c.globalCompositeOperation = "source-over"; moving = true;
    }
    if (fx.asleep && t - fx.wokeAt > 20000) {               // asleep: z's drifting up
      c.font = `${Math.round(u * 0.85)}px system-ui, sans-serif`; c.textAlign = "center"; c.fillStyle = AV ? "#cfe3ff" : ink;
      for (let i = 0; i < 3; i++) { const ph = (t / 3600 + i / 3) % 1; c.globalAlpha = Math.min(1, ph * 4) * (1 - ph); c.font = `${Math.round(u * (0.55 + ph * 0.7))}px system-ui, sans-serif`;
        c.fillText(i % 2 ? "Z" : "z", headAt.x + hr * (1.0 + ph * 1.1) + Math.sin(ph * 6 + i) * u * 0.2, headAt.y - hr * (0.5 + ph * 2.2)); }
      moving = moving || "slow";                            // (a night of it: they drift at a frame or so a second)
    }
    c.globalAlpha = 1;
    if (fx.charging && !(gest && /^charge_/.test(gest.name || ""))) {   // charging: a little battery with a bolt, filling up
      const w = u * 1.1, h = u * 0.55, x = head.x - hr * 1.9 - w, y = head.y - hr * 1.3, lv = fx.level == null ? 0.5 : fx.level, k = 0.8;   // (still: it's on for hours)
      c.strokeStyle = c.fillStyle = AV ? "#9fe870" : ink; c.lineWidth = Math.max(0.9, u * 0.05);
      c.strokeRect(x, y, w, h); c.fillRect(x + w, y + h * 0.3, u * 0.08, h * 0.4); c.globalAlpha = 0.35 + 0.4 * k; c.fillRect(x + u * 0.08, y + u * 0.08, (w - u * 0.16) * Math.max(0.06, lv), h - u * 0.16);
      c.globalAlpha = 1; c.fillStyle = AV ? "#ffe14d" : ink; c.strokeStyle = "#000"; c.beginPath(); c.moveTo(x + w * 0.56, y - h * 0.1); c.lineTo(x + w * 0.38, y + h * 0.55); c.lineTo(x + w * 0.52, y + h * 0.55); c.lineTo(x + w * 0.44, y + h * 1.1); c.lineTo(x + w * 0.66, y + h * 0.4); c.lineTo(x + w * 0.52, y + h * 0.4); c.closePath(); c.fill(); c.stroke();
    }
    if (fx.flash) {                                         // the flash: all of her lit up at once
      c.globalCompositeOperation = "lighter"; const R = u * 6.5, g = c.createRadialGradient(mx, my, u * 0.5, mx, my, R);
      g.addColorStop(0, AV ? "rgba(255,255,255,0.75)" : ink); g.addColorStop(1, "rgba(255,255,255,0)"); c.globalAlpha = AV ? 1 : 0.6; c.fillStyle = g; c.beginPath(); c.arc(mx, my, R, 0, TAU); c.fill();
      c.globalCompositeOperation = "source-over"; c.globalAlpha = 1;
    }
    c.restore();
    return moving;
  }
  // a glitch storm: bands of the picture torn sideways, with a coloured fringe (the screen's own pixels: after everything else)
  function glitch(c) {
    const w = cv.width, h = cv.height; c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i < 6; i++) { const y = Math.random() * h, bh = 4 + Math.random() * h * 0.05, dx = (Math.random() - 0.5) * w * 0.12; try { c.drawImage(cv, 0, y, w, bh, dx, y, w, bh); } catch {}
      c.globalAlpha = 0.35; c.fillStyle = Math.random() < 0.5 ? "#0ff" : "#f0f"; c.fillRect(0, y, w, Math.max(1, bh * 0.15)); c.globalAlpha = 1; }
    c.restore();
  }
  function draw(t) {
    S.frames++; lastDraw = t; drawnFlash = fx.flash;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
    const who = kindName(), AV = S.skin === "avatar", kn = AV ? "avatar" : who, K = AV ? AVK[who] || AVK.robot : KINDS[who];
    const STEEL = PAL[who] || PAL.robot, DOG = AV && who === "puppy", OLD = AV && who === "oldman";
    const specsOff = !!gest && gest.name === "glasses_polish" && (t - gest.t0) / 1000 > 0.9 && (t - gest.t0) / 1000 < 3.0;   // (Gus has them off to polish them)
    const f = floorNow(t), LW = f.LW, LH = f.LH, u = f.u * K.size;  // everything below is drawn as if her floor were at the bottom
    ctx.translate(W / 2, H / 2); ctx.rotate(rad(f.rot)); ctx.translate(-LW / 2, -LH / 2);
    const FM = ctx.getTransform();                          // the floor's own frame: the ball lives in it
    const bounce = cur.bob ? Math.abs(Math.sin(t / 260)) * cur.bob * u * 0.35 : 0;
    // (breathing: the colour bodies too, gently; slower and deeper asleep)
    const breathe = (AV ? Math.sin(t / 1900) * u * 0.06 : kn === "robot" ? 0 : Math.sin(t / 1700) * u * (kn === "woman" ? 0.08 : 0.05)) * (fx.asleep ? 1.7 : 1);
    const cx = LW / 2 + cur.dx * u + (fx.effect === "glitch_storm" ? (Math.random() - 0.5) * u * 0.6 : 0), ground = LH * f.gf;      // (a glitch storm: she jitters)
    const INK = ink(), THICK = Math.max(1, u * (AV ? 0.085 : 0.04));      // hairlines (bolder beside a colour body, so what it's holding can be seen)
    ctx.strokeStyle = ctx.fillStyle = INK; ctx.lineWidth = THICK; ctx.lineCap = ctx.lineJoin = "round";
    const pup = who === "puppy"; let ballDrawn = false;
    zDog = Math.max(0, depth + (cur.dz || 0));
    {
      const floorY = z => ground - HORIZON * u * (1 - scaleAt(z));
      if (floorShow > 0.02) {                               // the floor going back, shown only while something is out there
        for (const z of [0, 2.5, 6, 11, 18, 30, 60]) { ctx.globalAlpha = floorShow * (AV ? 0.5 : 0.3) * (0.25 + 0.75 * scaleAt(z)); ctx.strokeStyle = AV ? "#3b4a6a" : INK; ctx.lineWidth = Math.max(0.6, THICK * 0.5); ctx.beginPath(); ctx.moveTo(0, floorY(z)); ctx.lineTo(LW, floorY(z)); ctx.stroke(); }
        ctx.globalAlpha = 1; ctx.strokeStyle = INK; ctx.lineWidth = THICK;
      }
      if (pup && !ball.held && ball.z > zDog + 0.4) { paintBall(FM, LW, ground, u, AV, INK, THICK); ballDrawn = true; }      // the ball, when it's further away than he is
      if (zDog > 0.01) { const k = scaleAt(zDog); ctx.translate(LW / 2, floorY(zDog)); ctx.scale(k, k); ctx.translate(-LW / 2, -ground); }   // the figure, at its own distance
    }
    const line = (...p) => { ctx.beginPath(); ctx.moveTo(p[0].x, p[0].y); for (let i = 1; i < p.length; i++) ctx.lineTo(p[i].x, p[i].y); ctx.stroke(); };
    // Her touch map. As each part is drawn, where it ended up on the screen is noted (through whatever turn, lean,
    // tilt or fall is in force), so a finger lands on what it looks like it lands on, wherever she is and however
    // she's standing.
    const parts = [], mark = (n, p, r) => { const m = ctx.getTransform(); parts.push({ n, x: (m.a * p.x + m.c * p.y + m.e) / dpr + offX, y: (m.b * p.x + m.d * p.y + m.f) / dpr + offY, r: r * Math.hypot(m.a, m.b) / dpr }); };
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), hers = sd => sd < 0 ? "right " : "left ";     // (her right is the left of the screen)
    // the colour body's parts: a steel limb, a joint, a box with rounded corners, and its light
    const GL = GLOW[who] || GLOW.robot, glow = a => `rgba(${GL[0]},${GL[1]},${GL[2]},${a})`;
    const pen = () => { ctx.strokeStyle = ctx.fillStyle = INK; ctx.lineWidth = THICK; };
    const limb = (a, b, w) => {
      const dx = b.x - a.x, dy = b.y - a.y, n = Math.hypot(dx, dy) || 1, ox = -dy / n * w * 0.22, oy = dx / n * w * 0.22;
      for (const [c, lw, sx, sy] of [[STEEL.edge, w + u * 0.1, 0, 0], [STEEL.mid, w, 0, 0], [STEEL.shine, w * 0.22, ox, oy]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(a.x + sx, a.y + sy); ctx.lineTo(b.x + sx, b.y + sy); ctx.stroke(); }
      pen();
    };
    const joint = (p, r) => { ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fillStyle = STEEL.lite; ctx.fill(); ctx.strokeStyle = STEEL.edge; ctx.lineWidth = u * 0.07; ctx.stroke(); ctx.beginPath(); ctx.arc(p.x - r * 0.28, p.y - r * 0.28, r * 0.32, 0, TAU); ctx.fillStyle = STEEL.shine; ctx.fill(); pen(); };
    const ring = (p, r) => { ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fillStyle = INKY; ctx.fill(); ctx.strokeStyle = STEEL.edge; ctx.lineWidth = u * 0.06; ctx.stroke(); ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.62, 0, TAU); ctx.strokeStyle = glow(0.95); ctx.lineWidth = r * 0.24; ctx.stroke(); pen(); };
    const rbox = (x, y, w, h, r, fill, edge) => {
      ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
      ctx.fillStyle = fill; ctx.fill(); if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = u * 0.07; ctx.stroke(); }
    };
    const lamp = (x, y, w, h, a = 1) => { rbox(x - w * 0.3, y - h * 0.7, w * 1.6, h * 2.4, h * 0.6, glow(0.14 * a)); rbox(x, y, w, h, Math.min(w, h) * 0.25, glow(a)); };
    // On a tilted floor she stands the way a person does: feet where they are, the rest of her straight up and down.
    if (Math.abs(cur.tilt) > 0.3) { ctx.translate(cx, ground); ctx.rotate(rad(-cur.tilt * 0.85)); ctx.translate(-cx, -ground); }
    // a turn on the spot (she gets narrower, then wider again) and head over heels (about her middle)
    ctx.save();
    if (cur.low > 0.01) ctx.translate(0, cur.low * u);        // lying down: turned on its side (roll) it would hang in the air, so it's lowered to the floor
    if (Math.abs(cur.roll) > 0.5 || Math.abs(cur.spin) > 0.5) {
      const c = Math.cos(rad(cur.spin)), py = ground - u * 6;
      ctx.translate(cx, py); ctx.rotate(rad(cur.roll)); ctx.scale(Math.abs(c) < 0.08 ? 0.08 : c, 1); ctx.translate(-cx, -py);
    }
    // feet: where they are on the floor (or in the air), then hips as high as her legs allow
    const LEG = u * 1.84, lift = cur.hop * u * 1.2 + bounce;
    // (On a slope her body is upright but the floor isn't: each foot is put down where the floor actually is under it,
    // the downhill one lower, and her knees take up the difference.)
    const slopeK = Math.abs(cur.tilt) > 0.3 ? Math.tan(rad(cur.tilt * 0.85)) : 0;
    const feet = [-1, 1].map(side => { const x = cx + side * u * (0.55 + 0.045 * (side < 0 ? cur.ll : cur.rl)); return { side, x, y: ground + (x - cx) * slopeK - lift - (side < 0 ? cur.lfl : cur.rfl) * u }; });
    let hipY = ground - u * (4.4 - 3.1 * cur.squat) - lift;
    for (const ft of feet) { const dx = Math.abs(ft.x - (cx + ft.side * u * 0.55)), reach = Math.sqrt(Math.max(0, (LEG * 2 * 0.998) ** 2 - dx * dx)); hipY = Math.max(hipY, ft.y - reach - u * 0.75); }
    const hip = { x: cx, y: hipY };
    const lean = rad(cur.lean), up = { x: Math.sin(lean), y: -Math.cos(lean) };
    const neck = { x: hip.x + up.x * u * K.spine, y: hip.y + up.y * u * K.spine + breathe };
    const hr = u * 1.55 * K.head, head = { x: neck.x + up.x * hr + Math.sin(rad(cur.head)) * hr * 0.25 + cur.headX * u * 0.25, y: neck.y + up.y * hr };
    // an arm: from the shoulder, the upper arm at angle a (0 = hanging down her side, positive = out), then the forearm bent by b
    const arm = (from, side, a, b, len1, len2) => {
      const a1 = rad(a) * side - lean, j = { x: from.x + Math.sin(a1) * len1, y: from.y + Math.cos(a1) * len1 };
      const a2 = a1 + rad(b) * side, e = { x: j.x + Math.sin(a2) * len2, y: j.y + Math.cos(a2) * len2 };
      if (DOG) { limb(from, j, u * 0.7); limb(j, e, u * 0.56); joint(from, u * 0.58); ring(j, u * 0.32); }
      else if (AV) { limb(from, j, u * 0.44); limb(j, e, u * 0.38); joint(from, u * 0.4); joint(j, u * 0.27); }
      else line(from, j, e);
      if (kn === "robot") { ctx.beginPath(); ctx.rect(j.x - u * 0.11, j.y - u * 0.11, u * 0.22, u * 0.22); blank(); }   // (an elbow joint)
      mark(hers(side) + "arm", mid(from, j), u * 0.55); mark(hers(side) + "elbow", j, u * 0.42); mark(hers(side) + "arm", mid(j, e), u * 0.5);
      e.dx = Math.sin(a2); e.dy = Math.cos(a2); return e;                                  // (which way the forearm points, for what's in the hand)
    };
    const blank = () => { ctx.fillStyle = "#000"; ctx.fill(); ctx.stroke(); ctx.fillStyle = INK; };   // an outline nothing shows through
    const across = { x: -up.y, y: up.x };                 // sideways, at right angles to the spine
    const at = (along, side) => ({ x: hip.x + up.x * along + across.x * side, y: hip.y + up.y * along + across.y * side });
    const poly = (...p) => { ctx.beginPath(); ctx.moveTo(p[0].x, p[0].y); for (let i = 1; i < p.length; i++) ctx.lineTo(p[i].x, p[i].y); ctx.closePath(); blank(); };
    // the puppy's tail, behind everything: it wags while something is going on (and only then, so it costs no extra drawing)
    if (kn === "puppy") {
      const going = st.talking || st.listening || !!gest || ballLive || /happy|excited/.test(st.mood), a = rad(-38 + Math.sin(t / 75) * (going ? 26 : 6)), b = at(-u * 0.6, 0);
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.quadraticCurveTo(b.x - u * 1.1, b.y + u * 0.1, b.x + Math.sin(a) * u * 2.5, b.y - Math.cos(a) * u * 2.5); ctx.stroke();
    }
    // legs: hip to knee to ankle, the knee wherever it has to be for the foot to stay put; then the foot
    if (AV && Math.abs(cur.roll) < 20) {                   // its shadow, on the floor (which stays where it is when she leans against a tilt; not while she's head over heels or lying down)
      const k = clamp(1 - lift / (u * 5), 0.35, 1);
      ctx.save(); ctx.translate(cx, ground); ctx.rotate(rad(cur.tilt * 0.85));
      ctx.fillStyle = "rgba(70,84,110,0.3)"; ctx.beginPath(); ctx.ellipse(0, u * 0.12, u * 2.5 * k, u * 0.3 * k, 0, 0, TAU); ctx.fill(); ctx.restore(); ctx.fillStyle = INK;
    }
    if (DOG) {                                             // its tail: it wags while something is going on
      const going = st.talking || st.listening || !!gest || ballLive || /happy|excited/.test(st.mood), a = rad(-58 + Math.sin(t / 75) * (going ? 24 : 6)), b = at(-u * 0.2, 0);
      const tip = { x: b.x + Math.sin(a) * u * 3.4, y: b.y - Math.cos(a) * u * 3.4 }, c = { x: b.x - u * 2.0, y: b.y + u * 0.5 };
      ctx.lineCap = "round";
      for (const [col, lw] of [[STEEL.edge, u * 0.56], [STEEL.mid, u * 0.44], [glow(0.9), u * 0.1]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.quadraticCurveTo(c.x, c.y, tip.x, tip.y); ctx.stroke(); }
      pen();
    }
    const ank = [], tops = [];
    for (const ft of feet) {
      const h = { x: cx + ft.side * u * 0.55, y: hip.y + u * 0.75 }, vx = ft.x - h.x, vy = ft.y - h.y, n = Math.hypot(vx, vy) || 0.001, d = Math.min(n, LEG * 2 * 0.999);
      const ax = h.x + vx / n * d, ay = h.y + vy / n * d;  // (the ankle: short of the foot only if it's out of reach)
      const bend = Math.sqrt(Math.max(0, LEG * LEG - d * d / 4)), px = vy / n, py = -vx / n;
      const out = (px * ft.side - py * 0.3) >= (-px * ft.side + py * 0.3) ? 1 : -1;       // knees go outward (and up, when sitting)
      const knee = { x: (h.x + ax) / 2 + px * bend * out, y: (h.y + ay) / 2 + py * bend * out };
      ank.push({ x: ax, y: ay }); tops.push(h);
      mark(hers(ft.side) + "leg", mid(h, knee), u * 0.6); mark(hers(ft.side) + "knee", knee, u * 0.45); mark(hers(ft.side) + "leg", mid(knee, { x: ax, y: ay }), u * 0.55);
      mark(hers(ft.side) + "foot", { x: ax + ft.side * u * 0.3, y: ay - u * 0.2 }, u * 0.75);
      const air = (ft.side < 0 ? cur.lfl : cur.rfl) > 0.12 || cur.hop > 0.3;   // off the floor: toes hang (not on a skateboard)
      if (DOG) {                                           // plated hind legs, a ring of light at the knee, a black paw with pale toes
        const off = air ? u * 0.12 : 0;
        limb(h, knee, u * 0.84); limb(knee, { x: ax, y: ay - u * 0.5 }, u * 0.64); joint(h, u * 0.52); ring(knee, u * 0.34);
        ctx.save(); ctx.translate(ax, ay); if (!air) ctx.rotate(rad(cur.tilt * 0.85));       // (a foot on the floor lies flat on it, slope or not)
        rbox(Math.min(-ft.side * u * 0.45, ft.side * u * 1.0), -u * 0.58 + off, u * 1.45, u * 0.58, u * 0.27, INKY, STEEL.edge);
        rbox(Math.min(ft.side * u * 0.5, ft.side * u * 0.96), -u * 0.36 + off, u * 0.46, u * 0.3, u * 0.12, CREAM); ctx.restore(); pen();
      } else if (AV) {                                     // steel legs, a round knee, a block of a foot
        limb(h, knee, u * 0.52); limb(knee, { x: ax, y: ay - u * 0.5 }, u * 0.46); joint(knee, u * 0.3); joint({ x: ax, y: ay - u * 0.5 }, u * 0.22);
        ctx.save(); ctx.translate(ax, ay); if (!air) ctx.rotate(rad(cur.tilt * 0.85));       // (a foot on the floor lies flat on it, slope or not)
        rbox(Math.min(-ft.side * u * 0.42, ft.side * u * 0.95), -u * 0.5 + (air ? u * 0.12 : 0), u * 1.37, u * 0.5, u * 0.2, STEEL.lite, STEEL.edge);
        rbox(Math.min(-ft.side * u * 0.28, ft.side * u * 0.8), -u * 0.43 + (air ? u * 0.12 : 0), u * 1.08, u * 0.1, u * 0.05, STEEL.shine); ctx.restore(); pen();
      } else if (kn === "robot") {                         // a block for a foot, a square for a knee
        line(h, knee, { x: ax, y: ay });
        ctx.beginPath(); ctx.rect(knee.x - u * 0.11, knee.y - u * 0.11, u * 0.22, u * 0.22); blank();
        ctx.beginPath(); ctx.rect(Math.min(ax - ft.side * u * 0.18, ax + ft.side * u * 0.66), ay - u * 0.26, u * 0.84, u * 0.26); blank();
      } else line(h, knee, { x: ax, y: ay }, { x: ax + ft.side * u * (air ? 0.42 : 0.62), y: ay + (air ? u * 0.3 : 0) });
    }
    const top = u * (K.spine - 0.5);                       // how far up the spine the shoulders are
    mark("belly", at(u * 0.8, 0), u * 1.3); mark("chest", at(u * 2.7, 0), u * 1.35);
    if (who === "puppy") { mark("tail", at(u * 0.9, -u * 2.0), u * 0.8); mark("tail", at(u * 1.9, -u * 2.6), u * 0.7); }
    if (DOG) {                                             // haunches, a barrel of a body in plates, the pale chest plate with its light
      ctx.save(); ctx.translate(hip.x, hip.y); ctx.rotate(lean);
      const th = top + u * 0.5;
      rbox(-u * 1.1, -u * 1.0, u * 2.2, u * 1.45, u * 0.55, STEEL.dark, STEEL.edge);
      rbox(-u * 1.32, -th, u * 2.64, th - u * 0.5, u * 0.8, STEEL.mid, STEEL.edge);
      rbox(-u * 1.16, -th + u * 0.45, u * 0.22, th - u * 1.7, u * 0.11, STEEL.lite);
      ctx.strokeStyle = STEEL.dark; ctx.lineWidth = u * 0.06; ctx.beginPath(); ctx.moveTo(-u * 1.28, -th * 0.42); ctx.lineTo(u * 1.28, -th * 0.42); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-u * 0.72, -th + u * 0.7); ctx.lineTo(u * 0.72, -th + u * 0.7); ctx.lineTo(u * 0.56, -th + u * 1.7); ctx.lineTo(0, -th + u * 2.12); ctx.lineTo(-u * 0.56, -th + u * 1.7); ctx.closePath();
      ctx.fillStyle = CREAM; ctx.fill(); ctx.strokeStyle = STEEL.edge; ctx.lineWidth = u * 0.07; ctx.stroke();
      lamp(-u * 0.22, -th + u * 1.3, u * 0.44, u * 0.13, st.talking ? clamp(0.5 + st.kick, 0.4, 1) : st.thinking ? (Math.floor(t / 280) % 2 ? 1 : 0.3) : 0.85);
      ctx.restore(); pen();
    } else if (AV) {                                       // hips, then the chest: a steel box with a dark panel and three bars of light
      ctx.save(); ctx.translate(hip.x, hip.y); ctx.rotate(lean);          // (in here: across is x, up the spine is -y)
      const th = top + u * 0.5;
      rbox(-u * 1.2, -th, u * 2.4, th - u * 0.4, u * 0.3, STEEL.mid, STEEL.edge);
      rbox(-u * 1.07, -th + u * 0.14, u * 0.2, th - u * 0.7, u * 0.1, STEEL.lite);
      rbox(u * 0.92, -th + u * 0.2, u * 0.12, th - u * 0.85, u * 0.06, STEEL.dark);
      joint({ x: 0, y: -u * 0.12 }, u * 0.3);                             // (its waist: a ball, like its neck)
      rbox(-u * 1.3, u * 0.22, u * 2.6, u * 0.74, u * 0.22, STEEL.lite, STEEL.edge);   // (its hips: the legs come out from under this bar)
      rbox(-u * 1.16, u * 0.29, u * 2.32, u * 0.1, u * 0.05, STEEL.shine);
      if (OLD) {                                           // a patch plate bolted over an old dent, and rivets
        ctx.save(); ctx.translate(u * 0.42, -th + u * 2.3); ctx.rotate(0.14); rbox(-u * 0.5, -u * 0.38, u * 1.0, u * 0.76, u * 0.08, STEEL.lite, STEEL.edge);
        for (const [x, y] of [[-0.36, -0.25], [0.36, -0.25], [-0.36, 0.25], [0.36, 0.25]]) { ctx.beginPath(); ctx.arc(u * x, u * y, u * 0.06, 0, TAU); ctx.fillStyle = STEEL.dark; ctx.fill(); }
        ctx.restore();
        for (const x of [-0.98, 0.98]) for (const y of [0.3, 1.2, 2.1]) { ctx.beginPath(); ctx.arc(u * x, -th + u * y, u * 0.065, 0, TAU); ctx.fillStyle = STEEL.shine; ctx.fill(); }
      }
      // the badge on its chest: a light and three bars (they jump with her voice, and run while she thinks)
      const bx = -u * 0.72, by = -th + u * 0.62, lit = st.talking || st.listening;
      ctx.beginPath(); ctx.arc(bx + u * 0.17, by, u * 0.3, 0, TAU); ctx.fillStyle = glow(lit ? 0.22 : 0.12); ctx.fill();
      ctx.beginPath(); ctx.arc(bx + u * 0.17, by, u * 0.17, 0, TAU); ctx.fillStyle = glow(lit ? 1 : 0.8); ctx.fill();
      [0.78, 0.62, 0.46].forEach((w, i) => {
        const a = st.talking ? clamp(0.45 + st.kick * (1 - i * 0.22) + 0.18 * Math.sin(t / 90 + i * 2), 0.3, 1) : st.thinking ? (Math.floor(t / 280) % 3 === i ? 1 : 0.3) : 0.85;
        lamp(bx, by + u * (0.4 + i * 0.3), u * w, u * 0.13, a);
      });
      ctx.restore(); pen();
    } else if (kn === "woman") {                           // a dress from the waist to just past the hips, her legs coming out of its hem
      const waist = at(u * 2.3, 0);
      line(neck, waist); poly(waist, at(-u * 0.75, -u * 1.75), at(-u * 0.75, u * 1.75));
    } else if (kn === "robot") {                           // a box, with a dial and three vents
      poly(at(top, -u * 1.0), at(top, u * 1.0), at(-u * 0.75, u * 0.82), at(-u * 0.75, -u * 0.82));
      line(neck, at(top, 0));
      const dial = at(top - u * 1.0, -u * 0.4); ctx.beginPath(); ctx.arc(dial.x, dial.y, u * 0.26, 0, TAU); ctx.stroke(); line(dial, { x: dial.x + u * 0.16, y: dial.y - u * 0.16 });
      for (const d of [0.75, 1.0, 1.25]) line(at(top - u * d, u * 0.12), at(top - u * d, u * 0.62));
    } else {                                               // trousers: a spine down to the hips
      line(neck, { x: (tops[0].x + tops[1].x) / 2, y: tops[0].y }); line(tops[0], tops[1]);
      if (kn === "puppy") { const c = u * (K.spine - 0.12); line(at(c, -u * 0.36), at(c, u * 0.36)); const tag = at(c - u * 0.3, 0); ctx.beginPath(); ctx.arc(tag.x, tag.y, u * 0.13, 0, TAU); blank(); }   // a collar and its tag
    }
    const sh = { x: neck.x - up.x * u * 0.5, y: neck.y - up.y * u * 0.5 }, shw = u * (DOG ? 1.3 : AV ? 1.52 : kn === "robot" ? 1.0 : kn === "oldman" ? 0.5 : 0.4);
    const hand = p => {
      if (DOG) {                                           // a black paw with three pale toes
        ctx.beginPath(); ctx.arc(p.x, p.y, u * 0.4, 0, TAU); ctx.fillStyle = INKY; ctx.fill(); ctx.strokeStyle = STEEL.edge; ctx.lineWidth = u * 0.07; ctx.stroke();
        for (const k of [-1, 0, 1]) { ctx.beginPath(); ctx.arc(p.x + p.dx * u * 0.3 - p.dy * k * u * 0.24, p.y + p.dy * u * 0.3 + p.dx * k * u * 0.24, u * 0.12, 0, TAU); ctx.fillStyle = CREAM; ctx.fill(); }
        pen();
      } else if (AV) {                                     // a wrist ball and a two-pronged gripper, open the way the forearm points
        const px = -p.dy, py = p.dx, w = u * 0.3, l = u * 0.52;
        for (const [c, lw] of [[STEEL.edge, u * 0.3], [STEEL.lite, u * 0.19]]) {
          ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.lineCap = "round";
          for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.quadraticCurveTo(p.x + px * w * 1.5 * sd + p.dx * l * 0.35, p.y + py * w * 1.5 * sd + p.dy * l * 0.35, p.x + px * w * 0.55 * sd + p.dx * l, p.y + py * w * 0.55 * sd + p.dy * l); ctx.stroke(); }
        }
        joint(p, u * 0.25);
      }
      else if (kn === "robot") {                                // a clamp, open the way the forearm points
        const px = -p.dy, py = p.dx, w = u * 0.2, l = u * 0.34;
        line({ x: p.x - px * w + p.dx * l, y: p.y - py * w + p.dy * l }, { x: p.x - px * w, y: p.y - py * w }, { x: p.x + px * w, y: p.y + py * w }, { x: p.x + px * w + p.dx * l, y: p.y + py * w + p.dy * l });
      } else { ctx.beginPath(); ctx.arc(p.x, p.y, u * (kn === "puppy" ? 0.24 : 0.19), 0, TAU); blank(); }
    };
    const shL = { x: sh.x - across.x * shw, y: sh.y - across.y * shw }, shR = { x: sh.x + across.x * shw, y: sh.y + across.y * shw };
    if (kn !== "robot" && !AV) line(shL, shR);
    const lh = arm(shL, -1, cur.la, cur.lf, u * 2.1, u * 1.85);
    const rh = arm(shR, 1, cur.ra, cur.rf, u * 2.1, u * 1.85);
    mark("right shoulder", shL, u * 0.5); mark("left shoulder", shR, u * 0.5); mark("right hand", lh, u * 0.55); mark("left hand", rh, u * 0.55);
    // fingers held up when counting
    if (shown > 0 && gest && gest.frames === GEST.count) {
      ctx.lineWidth = Math.max(0.8, u * 0.03);
      for (let i = 0; i < shown; i++) { const a = -0.9 + (i + 0.5) * (1.8 / shown), ex = rh.x + Math.sin(a) * u * 0.9, ey = rh.y - Math.cos(a) * u * 0.9; line(rh, { x: ex, y: ey }); }
      ctx.lineWidth = THICK;
    }
    // The old man's cane. Hand down: he leans on it. Hand up: it hangs from his hand, or is shaken at you.
    if (OLD) { ctx.strokeStyle = STEEL.shine; ctx.lineWidth = u * 0.17; }
    if ((kn === "oldman" || OLD) && !(gest && gest.prop)) {
      const L = u * 4.35, hgt = ground - rh.y;
      if (hgt > u * 0.3 && hgt <= L * 1.2) { line(rh, { x: rh.x + Math.sqrt(Math.max(0, L * L - hgt * hgt)), y: ground }); ctx.beginPath(); ctx.arc(rh.x - u * 0.2, rh.y, u * 0.2, Math.PI, TAU); ctx.stroke(); }
      else if (gest && /grumble|^point|stop/.test(gest.name || "")) line(rh, { x: rh.x + rh.dx * L * 0.7, y: rh.y + rh.dy * L * 0.7 });
      else if (hgt > L * 1.2) { line(rh, { x: rh.x, y: rh.y + L * 0.75 }); ctx.beginPath(); ctx.arc(rh.x - u * 0.2, rh.y, u * 0.2, Math.PI, TAU); ctx.stroke(); }
    }
    if (OLD) pen();
    hand(lh); hand(rh);
    const tilt = rad(cur.head) * 0.6 + lean;
    // her long hair, drawn first so her head sits in front of it: over the top and down past her shoulders
    if (kn === "woman") {
      const tl = tilt, hx = (a, r) => ({ x: head.x + Math.sin(a + tl) * r, y: head.y - Math.cos(a + tl) * r });
      ctx.beginPath();
      const s0 = hx(-2.45, hr * 2.05), s1 = hx(2.45, hr * 2.05);
      ctx.moveTo(s0.x, s0.y);
      const c0 = hx(-1.75, hr * 1.5); ctx.quadraticCurveTo(c0.x, c0.y, hx(-1.25, hr * 1.2).x, hx(-1.25, hr * 1.2).y);
      ctx.arc(head.x, head.y, hr * 1.2, -Math.PI / 2 - 1.25 + tl, -Math.PI / 2 + 1.25 + tl);
      const c1 = hx(1.75, hr * 1.5); ctx.quadraticCurveTo(c1.x, c1.y, s1.x, s1.y);
      ctx.stroke();
      for (const sd of [-1, 1]) { mark("hair", hx(sd * 1.5, hr * 1.48), hr * 0.34); mark("hair", hx(sd * 1.95, hr * 1.65), hr * 0.45); mark("hair", hx(sd * 2.35, hr * 1.95), hr * 0.4); }
    }
    // head (from here on, drawn around its own middle and turned with its tilt)
    if (DOG) {
      ctx.save(); ctx.translate(neck.x, neck.y); ctx.rotate(lean);
      rbox(-u * 1.0, -u * 0.2, u * 2.0, u * 0.5, u * 0.22, INKY, STEEL.edge);
      for (const x of [-0.6, 0.38]) rbox(u * x, -u * 0.03, u * 0.22, u * 0.08, u * 0.04, glow(0.9));
      ctx.beginPath(); ctx.arc(0, u * 0.62, u * 0.3, 0, TAU); ctx.fillStyle = "#9da1a8"; ctx.fill(); ctx.strokeStyle = STEEL.edge; ctx.lineWidth = u * 0.06; ctx.stroke();
      ctx.fillStyle = INKY; ctx.beginPath(); ctx.arc(0, u * 0.68, u * 0.11, 0, TAU); ctx.fill(); for (const k of [-1, 0, 1]) { ctx.beginPath(); ctx.arc(k * u * 0.12, u * (0.5 + Math.abs(k) * 0.04), u * 0.05, 0, TAU); ctx.fill(); }
      ctx.restore(); pen();
    } else if (AV) joint(neck, u * 0.42);
    // What all three ways of drawing a face share: the eyebrows (browOf: how far up each is, and how knit), a wink,
    // lids part way down (eyes 0.1..0.5), eyes wide (eyes below 0).
    // Eyebrows, always there, and used: the mood sets where they sit (arched when happy, knit when annoyed, one up
    // when suspicious or smug, the inner ends up when sad); then whatever she's doing moves them: both up as she starts
    // talking or listening, a lift on the stressed words, knit while she thinks, up in surprise, one up at whatever
    // she doubts (browNow). The old man's are heavier and never quite relax.
    const live = browNow(t), mb = MOOD_BROW[st.mood] || [0, 0, 0];
    // (hers, as she wanted them: thin, sharply arched, her left one always a little higher, "the look of someone who
    // read the footnotes and found your mistake". Her left is on the right of the screen.)
    const browOf = s => ({ up: (s < 0 ? mb[0] + cur.bl + live.l : mb[1] + cur.br + live.r) + (st.talking ? 0.22 * st.kick : 0) + (st.listening && !st.talking ? 0.12 : 0) + (who === "oldman" ? -0.15 : 0) + (who === "woman" && s > 0 ? 0.22 : 0),
      knit: mb[2] + cur.bk + live.k + (st.thinking ? 0.55 : 0) + (who === "oldman" ? 0.3 : 0) });
    const winkS = t < fx.winkUntil ? fx.wink : 0, lidK = cur.eyes > 0.04 && cur.eyes <= 0.5 ? Math.min(0.85, cur.eyes * 1.7) : 0, wideK = 1 + Math.max(0, -cur.eyes) * 0.45;
    const shutAll = t - blinkAt < blinkLen || st.mood === "sleepy" || cur.mouth > 0.6 || cur.eyes > 0.5;
    ctx.save(); ctx.translate(head.x, head.y); ctx.rotate(tilt);
    const HM = ctx.getTransform();                          // (where her head really is, turned or rolled: for the z's of sleep)
    {
      const bot = AV && !DOG, wide = bot ? 1.25 : 1.1;      // (a robot's head is a wide box with its face on a screen)
      mark("head", { x: 0, y: 0 }, hr * wide); mark("top of your head", { x: 0, y: -hr * 0.72 }, hr * 0.5);
      for (const sd of [-1, 1]) {
        mark(hers(sd) + "eye", { x: sd * hr * (bot ? 0.52 : 0.42), y: -hr * 0.14 }, hr * 0.27);
        if (who === "puppy" || bot || kn === "robot") mark(hers(sd) + "ear", { x: sd * hr * (who === "puppy" ? 1.3 : bot ? 1.25 : 1.0), y: who === "puppy" ? hr * 0.1 : 0 }, hr * 0.4);
      }
      mark("nose", { x: 0, y: hr * (who === "puppy" ? 0.24 : AV && !DOG ? 0.1 : 0.15) }, hr * (who === "puppy" ? 0.2 : 0.16));   // (everyone has one to tap, for Simon Says)
      mark("mouth", { x: 0, y: hr * (who === "puppy" ? 0.62 : 0.42) }, hr * 0.22);
      if (bot || kn === "robot") mark("aerial", { x: 0, y: -hr * 1.45 }, hr * 0.42);
    }
    if (DOG) {                                             // a dog's head in plates: dark ears that hang, amber eyes, a dark muzzle, a black nose
      const m = st.mood, gx = cur.headX * hr * 0.2, gy = cur.eyeY * hr * 0.08, ox = (cur.eyeX - cur.headX * 0.5) * hr * 0.09;
      const flop = clamp(cur.hop * 0.9 + (m === "excited" ? 0.25 : 0) + (st.listening ? 0.25 : 0), 0, 1);
      for (const sd of [-1, 1]) {                          // (they lift when it listens or jumps)
        ctx.beginPath(); ctx.moveTo(sd * hr * 0.45, -hr * 0.88);
        ctx.quadraticCurveTo(sd * hr * (1.55 + 0.45 * flop), -hr * (1.05 + 0.35 * flop), sd * hr * (1.45 + 0.4 * flop), hr * (0.6 - 1.05 * flop));
        ctx.quadraticCurveTo(sd * hr * (1.05 + 0.2 * flop), hr * (0.62 - 0.6 * flop), sd * hr * 0.88, -hr * 0.2);
        ctx.closePath(); ctx.fillStyle = STEEL.dark; ctx.fill(); ctx.strokeStyle = STEEL.edge; ctx.lineWidth = u * 0.07; ctx.stroke();
      }
      ctx.beginPath(); ctx.ellipse(0, -hr * 0.05, hr * 1.02, hr * 0.96, 0, 0, TAU); ctx.fillStyle = STEEL.mid; ctx.fill(); ctx.strokeStyle = STEEL.edge; ctx.lineWidth = u * 0.07; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, -hr * 0.5, hr * 0.66, hr * 0.36, 0, 0, TAU); ctx.fillStyle = STEEL.lite; ctx.fill();
      ctx.strokeStyle = STEEL.dark; ctx.lineWidth = u * 0.05; ctx.beginPath(); ctx.moveTo(0, -hr * 0.98); ctx.lineTo(0, -hr * 0.32); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(gx, hr * 0.45, hr * 0.56, hr * 0.44, 0, 0, TAU); ctx.fillStyle = "#3d2515"; ctx.fill(); ctx.strokeStyle = STEEL.edge; ctx.lineWidth = u * 0.05; ctx.stroke();
      const ex = hr * 0.46, ey = -hr * 0.1 + gy, er = hr * 0.2 * (m === "excited" ? 1.15 : 1) * wideK;
      // its brows: short dark plates over the eyes, moved the way hers are
      const brow = (s, x) => { const { up, knit } = browOf(s), by = ey - er * 1.75 - clamp(up, -0.6, 1.3) * hr * 0.1, k = clamp(knit, -1, 1.2), half = er * 1.0;
        ctx.lineCap = "round"; for (const [c, lw] of [[STEEL.edge, er * 0.5], [STEEL.dark, er * 0.32]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x - s * half, by + k * hr * 0.07); ctx.lineTo(x + s * half, by - k * hr * 0.025); ctx.stroke(); } };
      for (const s of [-1, 1]) {
        const x = gx + s * ex, shut = shutAll || winkS === s;
        ctx.beginPath(); ctx.arc(x, ey, er * 1.3, 0, TAU); ctx.fillStyle = "#1c110a"; ctx.fill();
        brow(s, x);
        if (shut) { ctx.strokeStyle = AMBER; ctx.lineWidth = er * 0.3; ctx.lineCap = "round"; ctx.beginPath(); ctx.arc(x, ey - er * 0.35, er * 0.8, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke(); continue; }
        ctx.beginPath(); ctx.arc(x, ey, er * 1.05, 0, TAU); ctx.fillStyle = "rgba(255,178,58,0.25)"; ctx.fill();
        ctx.beginPath(); ctx.arc(x, ey, er * 0.78, 0, TAU); ctx.strokeStyle = AMBER; ctx.lineWidth = er * 0.34; ctx.stroke();
        ctx.beginPath(); ctx.arc(x + ox, ey, er * 0.5, 0, TAU); ctx.fillStyle = "#120b06"; ctx.fill();
        ctx.beginPath(); ctx.arc(x + ox - er * 0.18, ey - er * 0.2, er * 0.14, 0, TAU); ctx.fillStyle = "#fff3d6"; ctx.fill();
        const cut = { angry: 0.5, annoyed: 0.36, suspicious: 0.3, grumpy: 0.42 }[m] || 0, droop = m === "sad" ? 0.5 : 0, lid = Math.max(lidK * 0.8, m === "bored" ? 0.42 : m === "smug" && s > 0 ? 0.36 : m === "relieved" ? 0.38 : m === "amused" ? 0.24 : 0);
        if (cut || droop || lid) {                         // a lid of its own coat over part of the eye
          const T = ey - er * 1.4, L = x - er * 1.4, R = x + er * 1.4, inL = s > 0, hL = (inL ? Math.max(cut, lid) : Math.max(droop, lid)) * er * 2.8, hR = (inL ? Math.max(droop, lid) : Math.max(cut, lid)) * er * 2.8;
          ctx.beginPath(); ctx.moveTo(L, T); ctx.lineTo(R, T); ctx.lineTo(R, T + hR); ctx.lineTo(L, T + hL); ctx.closePath(); ctx.fillStyle = STEEL.mid; ctx.fill();
        }
      }
      ctx.beginPath(); ctx.ellipse(gx, hr * 0.26, hr * 0.21, hr * 0.15, 0, 0, TAU); ctx.fillStyle = "#0a0a0c"; ctx.fill();
      ctx.beginPath(); ctx.ellipse(gx - hr * 0.06, hr * 0.21, hr * 0.06, hr * 0.035, 0, 0, TAU); ctx.fillStyle = "#6a6d74"; ctx.fill();
      const open = Math.max(st.talking ? 0.25 + 0.75 * st.kick : 0, cur.mouth), pleased = /happy|excited|flirty/.test(m);
      const curve = { happy: 0.6, excited: 0.8, smug: 0.3, flirty: 0.4, calm: 0.2, annoyed: -0.2, angry: -0.4, sad: -0.5, grumpy: -0.35, amused: 0.45, relieved: 0.35 }[m] ?? 0.1;
      if (open > 0.05) {
        ctx.beginPath(); ctx.ellipse(gx, hr * 0.62, hr * 0.26 * (0.8 + 0.3 * open), hr * 0.24 * open, 0, 0, TAU); ctx.fillStyle = "#0a0a0c"; ctx.fill();
        ctx.beginPath(); ctx.ellipse(gx, hr * (0.62 + 0.1 * open), hr * 0.14, hr * 0.13 * open, 0, 0, TAU); ctx.fillStyle = "#e8708a"; ctx.fill();
      } else {
        if (pleased) rbox(gx - hr * 0.1, hr * 0.56, hr * 0.2, hr * 0.3, hr * 0.1, "#e8708a", STEEL.edge);     // its tongue, when it's pleased
        ctx.strokeStyle = "#0a0a0c"; ctx.lineWidth = hr * 0.055; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(gx, hr * 0.4); ctx.lineTo(gx, hr * 0.54); ctx.stroke();
        for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(gx, hr * 0.54); ctx.quadraticCurveTo(gx + sd * hr * 0.2, hr * (0.62 + curve * 0.1), gx + sd * hr * 0.36, hr * (0.55 - curve * 0.1)); ctx.stroke(); }
      }
      pen();
    } else if (AV) {                                       // a wide steel head: an aerial with a light, a disc for each ear, and a dark screen for a face
      const hw = hr * 1.2, hh = hr * 0.83, on = st.talking || st.listening || (st.thinking && Math.floor(t / 350) % 2);
      const bend = OLD ? hr * 0.3 : 0, tipY = -hh - hr * (OLD ? 0.36 : 0.42);      // (the old one's aerial got bent years ago)
      for (const [c, lw] of [[STEEL.edge, u * 0.2], [STEEL.lite, u * 0.1]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.lineJoin = "round"; ctx.beginPath(); ctx.moveTo(0, -hh); ctx.lineTo(0, -hh - hr * 0.2); ctx.lineTo(bend, tipY); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(bend * 1.25, tipY - hr * 0.16, hr * 0.38, 0, TAU); ctx.fillStyle = glow(on ? 0.26 : 0.12); ctx.fill();
      ctx.beginPath(); ctx.arc(bend * 1.25, tipY - hr * 0.16, hr * 0.2, 0, TAU); ctx.fillStyle = glow(on ? 1 : 0.7); ctx.fill();
      for (const sd of [-1, 1]) {
        const x = sd * (hw + hr * 0.02);
        ctx.beginPath(); ctx.arc(x, 0, hr * 0.36, 0, TAU); ctx.fillStyle = STEEL.lite; ctx.fill(); ctx.strokeStyle = STEEL.edge; ctx.lineWidth = u * 0.07; ctx.stroke();
        ctx.beginPath(); ctx.arc(x, 0, hr * 0.25, 0, TAU); ctx.fillStyle = glow(st.listening ? 1 : 0.6); ctx.fill();
        ctx.beginPath(); ctx.arc(x, 0, hr * 0.15, 0, TAU); ctx.fillStyle = STEEL.dark; ctx.fill();
      }
      rbox(-hw, -hh, hw * 2, hh * 2, hr * 0.3, STEEL.lite, STEEL.edge);
      rbox(-hw + hr * 0.14, -hh + hr * 0.035, hw * 2 - hr * 0.28, hr * 0.06, hr * 0.03, STEEL.shine);
      rbox(-hw + hr * 0.12, -hh + hr * 0.12, hw * 2 - hr * 0.24, hh * 2 - hr * 0.24, hr * 0.22, STEEL.screen, STEEL.edge);
      // its face is on the screen: square eyes that follow you and change shape with its mood, and a bar of a mouth
      const gx = cur.headX * hr * 0.2, gy = cur.eyeY * hr * 0.1, ox = (cur.eyeX - cur.headX * 0.5) * hr * 0.12, m = st.mood;
      const ex = hr * 0.52, ey = -hr * 0.18 + gy, es = hr * 0.32 * (m === "excited" ? 1.25 : 1) * wideK;
      for (const s of [-1, 1]) {
        const x = gx + ox + s * ex, big = m === "confused" ? (s > 0 ? 1.25 : 0.75) : 1, e = es * big, shut = shutAll || winkS === s;
        { const { up, knit } = browOf(s), k = clamp(knit, -1, 1.2), half = e * 0.55;      // its brows: bars of light over the eyes (over the glasses, on the old one)
          const by = ey - (OLD ? es * 0.92 + hr * 0.07 : e * 0.5 + hr * 0.13) - clamp(up, -0.6, 1.3) * hr * 0.08;
          ctx.lineCap = "round"; for (const [a, lw] of [[0.16, e * 0.4], [1, e * 0.15]]) { ctx.strokeStyle = glow(a); ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x - s * half, by + k * hr * 0.06); ctx.lineTo(x + s * half, by - k * hr * 0.025); ctx.stroke(); } }
        if (shut) lamp(x - e * 0.6, ey - e * 0.08, e * 1.2, e * 0.16);
        else if ((m === "confused" || st.thinking) && s > 0) { ctx.font = `bold ${Math.round(es * 1.9)}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = glow(1); ctx.fillText("?", x, ey + es * 0.08); ctx.textBaseline = "alphabetic"; }
        else if (/happy|excited|flirty/.test(m) && !(m === "flirty" && s < 0)) {     // pleased: two arches
          ctx.lineCap = "round"; ctx.strokeStyle = glow(0.16); ctx.lineWidth = e * 0.7; ctx.beginPath(); ctx.arc(x, ey + e * 0.25, e * 0.5, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
          ctx.strokeStyle = glow(1); ctx.lineWidth = e * 0.3; ctx.beginPath(); ctx.arc(x, ey + e * 0.25, e * 0.5, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
        } else {
          const cut = ({ angry: 0.55, annoyed: 0.38, suspicious: 0.3, grumpy: 0.44 }[m] || 0) + (OLD ? 0.18 : 0), droop = m === "sad" ? 0.45 : 0, lid = Math.max(lidK * 0.8, m === "bored" ? 0.45 : m === "smug" && s > 0 ? 0.4 : m === "suspicious" ? 0.25 : m === "relieved" ? 0.4 : m === "amused" ? 0.26 : 0);
          const L = x - e / 2, R = x + e / 2, T = ey - e / 2 + e * lid, B = ey + e / 2, inner = s < 0 ? R : L, outer = s < 0 ? L : R;
          rbox(L - e * 0.3, T - e * 0.3, e * 1.6, B - T + e * 0.6, e * 0.3, glow(0.14));
          ctx.beginPath(); ctx.moveTo(outer, T + e * droop); ctx.lineTo(inner, T + e * cut); ctx.lineTo(inner, B); ctx.lineTo(outer, B); ctx.closePath(); ctx.fillStyle = glow(1); ctx.fill();
          // a pupil in it, as the stick figure has: dark, going where it looks, bigger when it's excited
          const ps = e * (m === "excited" ? 0.5 : m === "sleepy" || m === "bored" ? 0.3 : 0.38), pcx = x + (cur.eyeX - cur.headX * 0.5) * e * 0.18, pcy = (T + B) / 2 + e * (cut + droop) * 0.25 + cur.eyeY * e * 0.15;
          ctx.save(); ctx.clip(); rbox(pcx - ps / 2, pcy - ps / 2, ps, ps, ps * 0.3, STEEL.screen); ctx.fillStyle = glow(0.9); ctx.fillRect(pcx - ps * 0.32, pcy - ps * 0.32, ps * 0.2, ps * 0.2); ctx.restore();
        }
      }
      const open = Math.max(st.talking ? 0.25 + 0.75 * st.kick : 0, cur.mouth), mw = hr * (OLD ? 0.26 : 0.4), my = hr * (OLD ? 0.5 : 0.36);
      if (OLD) {
        ctx.strokeStyle = STEEL.shine; ctx.lineWidth = hr * 0.045;
        if (!specsOff) { for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(gx + s * ex, ey, es * 0.92, 0, TAU); ctx.stroke(); }
          ctx.beginPath(); ctx.moveTo(gx - ex + es * 0.92, ey); ctx.lineTo(gx + ex - es * 0.92, ey); ctx.stroke(); }
        ctx.lineCap = "round"; ctx.strokeStyle = glow(0.95); ctx.lineWidth = hr * 0.15;                     // a walrus moustache: out from the middle and drooping
        for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(gx + s * hr * 0.05, hr * 0.2); ctx.quadraticCurveTo(gx + s * mw * 0.9, hr * 0.14, gx + s * mw * 1.5, hr * 0.5); ctx.stroke(); }
      }
      const curve = { happy: 0.5, excited: 0.7, smug: 0.3, flirty: 0.4, calm: 0, annoyed: -0.2, angry: -0.45, sad: -0.5, sleepy: 0, confused: 0, bored: 0, suspicious: -0.12, grumpy: -0.35, amused: 0.45, relieved: 0.3 }[m] ?? 0;
      if (open > 0.05) lamp(gx - mw * (0.7 + 0.3 * open), my - hr * 0.16 * open, mw * (1.4 + 0.6 * open), hr * (0.08 + 0.32 * open));
      else {
        ctx.lineCap = "round";
        for (const [a, lw] of [[0.16, hr * 0.2], [1, hr * 0.085]]) { ctx.strokeStyle = glow(a); ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(gx - mw, my - curve * hr * 0.1); ctx.quadraticCurveTo(gx + (m === "smug" || m === "flirty" || m === "amused" ? mw * 0.4 : 0), my + curve * hr * 0.36, gx + mw, my - curve * hr * 0.1); ctx.stroke(); }
      }
      pen();
    } else if (kn === "robot") {                           // a box with an aerial and two bolts for ears
      const a = hr * 0.92, r = hr * 0.22;
      line({ x: 0, y: -a }, { x: 0, y: -a - hr * 0.5 });
      ctx.beginPath(); ctx.arc(0, -a - hr * 0.63, hr * 0.13, 0, TAU);
      if (st.talking || st.listening || (st.thinking && Math.floor(t / 350) % 2)) ctx.fill(); else blank();      // (its light is on while it talks or listens)
      for (const sd of [-1, 1]) { ctx.beginPath(); ctx.rect(sd > 0 ? a : -a - hr * 0.16, -hr * 0.25, hr * 0.16, hr * 0.5); blank(); }
      ctx.beginPath(); ctx.moveTo(-a + r, -a); ctx.arcTo(a, -a, a, a, r); ctx.arcTo(a, a, -a, a, r); ctx.arcTo(-a, a, -a, -a, r); ctx.arcTo(-a, -a, a, -a, r); ctx.closePath(); blank();
    } else {
      if (kn === "puppy") {                                // floppy ears, which fly up when it jumps
        const flop = clamp(cur.hop * 0.9 + (st.mood === "excited" ? 0.25 : 0) + (st.listening ? 0.2 : 0), 0, 1);
        for (const sd of [-1, 1]) {
          ctx.beginPath(); ctx.moveTo(sd * hr * 0.62, -hr * 0.78);
          ctx.quadraticCurveTo(sd * hr * (1.55 + 0.5 * flop), -hr * (0.95 + 0.3 * flop), sd * hr * (1.32 + 0.45 * flop), hr * (0.62 - 1.0 * flop));
          ctx.quadraticCurveTo(sd * hr * (1.0 + 0.2 * flop), hr * (0.5 - 0.6 * flop), sd * hr * 0.97, -hr * 0.2);
          ctx.closePath(); blank();
        }
      }
      ctx.beginPath(); ctx.arc(0, 0, hr, 0, TAU); blank();
      if (kn === "oldman") for (const sd of [-1, 1]) for (const a of [1.7, 1.95, 2.2]) line({ x: sd * Math.sin(a) * hr, y: -Math.cos(a) * hr }, { x: sd * Math.sin(a) * hr * 1.24, y: -Math.cos(a) * hr * 1.24 });   // what's left of his hair
    }
    if (!AV) {
    const gx = cur.headX * hr * 0.28, gy = cur.eyeY * hr * 0.12, ox = (cur.eyeX - cur.headX * 0.5) * hr * 0.13;   // ox: the eyes, on top of where the head is turned
    const blink = shutAll;
    const ex = hr * 0.38, ey = -hr * 0.12 + gy, er = hr * (kn === "puppy" ? 0.125 : 0.1), FINE = Math.max(0.9, u * 0.035);
    ctx.lineWidth = FINE;
    if (kn === "puppy") { ctx.beginPath(); ctx.arc(gx - ex, ey, er * 2.7, 0, TAU); ctx.stroke(); }   // a patch round one eye
    for (const s of [-1, 1]) {
      const big = st.mood === "excited" ? 1.35 : 1;
      if (blink || winkS === s) { ctx.beginPath(); ctx.moveTo(gx + s * ex - er * 1.3, ey); ctx.lineTo(gx + s * ex + er * 1.3, ey); ctx.stroke(); }
      else {                                               // an eye with a pupil in it: the pupil goes where she looks, and opens up when she's excited
        const px = (cur.eyeX - cur.headX * 0.5) * er * 0.55, py = cur.eyeY * er * 0.45, R = er * 1.65 * wideK, pr = er * (st.mood === "excited" ? 0.95 : st.mood === "sleepy" ? 0.6 : 0.78);
        const x0 = gx + ox * 0.5 + s * ex;
        if (kn === "robot") { ctx.strokeRect(x0 - R, ey - R, R * 2, R * 2); ctx.fillRect(x0 + px - pr, ey + py - pr, pr * 2, pr * 2); }   // square eyes
        else { ctx.beginPath(); ctx.arc(x0, ey, R, 0, TAU); ctx.stroke(); ctx.beginPath(); ctx.arc(x0 + px, ey + py, pr * big * 0.9, 0, TAU); ctx.fill();
          ctx.save(); ctx.globalAlpha = 0.85; ctx.fillStyle = "#000"; ctx.beginPath(); ctx.arc(x0 + px - pr * 0.35, ey + py - pr * 0.35, pr * 0.28, 0, TAU); ctx.fill(); ctx.restore(); }   // (and a glint)
        if (lidK > 0.02) {                                 // lids part way down: black over the top of the eye, and the lid's edge across it
          const yL = ey - R + 2 * R * lidK, sq = kn === "robot", path = () => { ctx.beginPath(); if (sq) ctx.rect(x0 - R, ey - R, R * 2, R * 2); else ctx.arc(x0, ey, R, 0, TAU); };
          ctx.save(); path(); ctx.clip(); ctx.fillStyle = "#000"; ctx.fillRect(x0 - R - 2, ey - R - 2, R * 2 + 4, yL - ey + R + 2); ctx.restore();
          path(); ctx.stroke(); const hw = sq ? R : Math.sqrt(Math.max(0, R * R - (yL - ey) ** 2)); line({ x: x0 - hw, y: yL }, { x: x0 + hw, y: yL });
        }
      }
      { const { up, knit } = browOf(s);
        const bx = gx + ox * 0.5 + s * ex, by = ey - hr * (kn === "oldman" ? 0.34 : 0.3) - clamp(up, -0.6, 1.3) * hr * 0.13, half = er * (kn === "oldman" ? 2.2 : 1.75);
        const inY = by + clamp(knit, -1, 1.2) * hr * 0.075, outY = by - clamp(knit, -1, 1.2) * hr * 0.03, arch = hr * (0.035 + 0.03 * Math.max(0, up)) * (knit > 0.6 ? 0.3 : 1);
        ctx.lineWidth = FINE * (kn === "oldman" ? 2.4 : kn === "woman" ? 1 : 1.35); ctx.lineCap = "round"; ctx.lineJoin = "round";
        ctx.beginPath(); ctx.moveTo(bx - s * half, inY);
        if (kn === "woman") ctx.lineTo(bx + s * half * 0.3, Math.min(inY, outY) - arch * 1.9); else ctx.quadraticCurveTo(bx, Math.min(inY, outY) - arch, bx, Math.min(inY, outY) - arch);   // (hers peak sharply, two thirds out)
        ctx.lineTo(bx + s * half, outY + (kn === "woman" ? hr * 0.03 : 0)); ctx.stroke(); }
      ctx.lineWidth = FINE;
      if (kn === "oldman" && !specsOff) { ctx.beginPath(); ctx.arc(gx + s * ex, ey, er * 2.5, 0, TAU); ctx.stroke(); line({ x: gx + s * (ex + er * 2.5), y: ey }, { x: s * hr * 0.97, y: ey - hr * 0.08 }); }   // glasses
    }
    if (kn === "oldman" && !specsOff) line({ x: gx - ex + er * 2.5, y: ey }, { x: gx + ex - er * 2.5, y: ey });
    // mouth: a curve for the mood, opening with each word (or wide, for a yawn)
    const open = Math.max(st.talking ? 0.25 + 0.75 * st.kick : 0, cur.mouth), mw = hr * 0.42, my = hr * (kn === "oldman" ? 0.56 : kn === "puppy" ? 0.5 : 0.42);
    const curve = ({ happy: 0.5, excited: 0.7, smug: 0.3, flirty: 0.4, calm: 0.18, annoyed: -0.15, angry: -0.4, sad: -0.5, sleepy: 0, confused: -0.1, bored: -0.05, suspicious: -0.12, grumpy: -0.35, amused: 0.45, relieved: 0.3 }[st.mood] ?? 0.15) - (kn === "oldman" ? 0.3 : 0);
    if (kn === "robot") {                                  // a speaker grille: a slot that opens, with bars
      const h = open > 0.05 ? hr * (0.12 + 0.36 * open) : 0, c = curve * hr * 0.14;
      if (h) { ctx.beginPath(); ctx.rect(gx - mw, my - h / 2, mw * 2, h); blank(); for (const k of [-0.5, 0, 0.5]) line({ x: gx + k * mw, y: my - h / 2 }, { x: gx + k * mw, y: my + h / 2 }); }
      else line({ x: gx - mw, y: my - c }, { x: gx - mw * 0.55, y: my + c }, { x: gx + mw * 0.55, y: my + c }, { x: gx + mw, y: my - c });
    } else if (kn === "puppy") {                           // a nose, a dog's mouth under it, and its tongue out when it's pleased
      const ny = hr * 0.17;
      ctx.beginPath(); ctx.ellipse(gx, ny, hr * 0.14, hr * 0.1, 0, 0, TAU); ctx.fill();
      if (open > 0.05) { ctx.beginPath(); ctx.ellipse(gx, my + hr * 0.05, mw * (0.5 + 0.2 * open), hr * 0.28 * open, 0, 0, TAU); ctx.fill(); }
      else {
        line({ x: gx, y: ny }, { x: gx, y: my - hr * 0.06 });
        for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(gx, my - hr * 0.06); ctx.quadraticCurveTo(gx + sd * mw * 0.45, my + hr * (0.1 + curve * 0.2), gx + sd * mw * 0.95, my - hr * (0.08 + curve * 0.12)); ctx.stroke(); }
        if (/happy|excited|calm|smug|flirty|amused|relieved/.test(st.mood)) { ctx.beginPath(); ctx.ellipse(gx + hr * 0.06, my + hr * 0.04, hr * 0.11, hr * 0.24, 0, 0, Math.PI); blank(); }
      }
    } else {
      if (kn === "oldman") {                               // a moustache over it
        ctx.lineWidth = FINE * 2.4;
        for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(gx, hr * 0.3); ctx.quadraticCurveTo(gx + sd * mw * 0.55, hr * 0.24, gx + sd * mw * 1.15, hr * 0.44); ctx.stroke(); }
        ctx.lineWidth = FINE;
      }
      ctx.beginPath();
      if (open > 0.05) { ctx.ellipse(gx, my, mw * (0.55 + 0.2 * open), hr * 0.3 * open, 0, 0, TAU); ctx.fill(); }
      else { ctx.moveTo(gx - mw, my - curve * hr * 0.12); ctx.quadraticCurveTo(gx + (st.mood === "smug" || st.mood === "flirty" || st.mood === "amused" ? mw * 0.4 : 0), my + curve * hr * 0.42, gx + mw, my - curve * hr * 0.12 * (st.mood === "smug" ? 2.2 : 1)); ctx.stroke(); }
    }
    }
    let fxOn = false;                                       // (true: a few frames a second; "slow": about one)
    try { fxOn = faceFx(ctx, { hr, u, t, AV, DOG, ink: INK, gx: cur.headX * hr * (AV ? 0.2 : 0.28), line }); } catch (e) { console.error(e); }
    pen();
    { const hat = HATS[S.wear || CTX().wear];              // a hat for the season
      if (hat) { const bot = AV && !DOG; ctx.save(); ctx.translate(bot ? -hr * 0.6 : 0, bot ? -hr * 0.83 : -hr * 0.9); if (bot) ctx.rotate(-0.16); ctx.lineWidth = Math.max(1, hr * 0.05); ctx.lineJoin = "round"; hat(ctx, hr * (bot ? 0.8 : 1), AV, INK); ctx.restore(); pen(); } }
    ctx.restore();
    ctx.restore();                                         // (out of the turn and the roll: the signs below stay the right way up)
    S.at = fl.to === 0 && fl.from === 0 ? { x: cx, y: ground - u * 5, w: u * 2.8, h: u * 5.6 } : null;
    // Asisel, on the floor beside her (not while she's holding him up)
    if (kn === "woman" && !(typeof settings !== "undefined" && settings.azazel === false) && !(gest && gest.prop === "azazel" && (t - gest.t0) / 1000 > 0.5 && (t - gest.t0) / 1000 < 4.1) && !(gest && AZ_CARRY.has(gest.prop)) && fl.from === fl.to) {
      ctx.lineWidth = THICK; ctx.strokeStyle = INK; const az = drawAsisel(ctx, LW / 2 + u * 2.6, ground, u * 0.75, line);
      mark("Asisel", { x: az.x, y: az.y }, az.r);
    }
    drawPets(ctx, { who, cx0: LW / 2, ground, u, t, line, mark, g: gest && { prop: gest.prop, s: (t - gest.t0) / 1000 / (gest.slow || 1) }, ok: fl.from === fl.to });   // the others' pets: Herbert, the toy stash, Unit 2
    // whatever she has with her: a ball, a balloon, a book, a cat
    const PR = gest && gest.prop && (PROPS[gest.prop] || FXP[gest.prop]);
    if (PR) {
      const J = { lh, rh, head, hr, neck, hip, ank, cx, cx0: LW / 2, ground, u, LW, LH, line, ink: INK,
        ring: (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke(); },
        ringFill: (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = "#000"; ctx.fill(); ctx.stroke(); ctx.fillStyle = INK; },
        dot: (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); } };
      ctx.lineWidth = THICK; ctx.textAlign = "center";
      try { PR(ctx, J, (t - gest.t0) / 1000 / (gest.slow || 1)); } catch (e) { gest.prop = ""; console.error(e); }
      ctx.globalAlpha = 1; ctx.fillStyle = INK;
    }
    let headAt = head; try { headAt = ctx.getTransform().inverse().multiply(HM).transformPoint({ x: 0, y: 0 }); } catch {}
    try { const b = bodyFx(ctx, { t, u, head, headAt, hr, hip, AV, ink: INK, LW, ground }); fxOn = fxOn === true || b === true ? true : fxOn || b; } catch (e) { console.error(e); }
    overlayOn = fxOn === true ? 240 : fxOn ? 800 : 0; pen();
    // small signs: listening, thinking, sleeping, no brain
    ctx.lineWidth = Math.max(0.9, u * 0.035); ctx.font = `${Math.round(u * 0.95)}px system-ui, sans-serif`; ctx.textAlign = "center";
    if (st.listening && !st.talking) for (const k of [1, 2]) { ctx.globalAlpha = 0.25 + 0.3 * (1 + Math.sin(t / 300 - k)) / 2; ctx.beginPath(); ctx.arc(head.x + hr * 0.9, head.y, hr * (0.45 + 0.32 * k), -0.6, 0.6); ctx.stroke(); }
    ctx.globalAlpha = 1;
    if (st.thinking) for (let i = 0; i < 3; i++) { ctx.globalAlpha = (Math.floor(t / 350) % 3) >= i ? 1 : 0.2; ctx.beginPath(); ctx.arc(head.x + hr * (1.2 + i * 0.5), head.y - hr * (1.1 + i * 0.35), u * (0.1 + i * 0.05), 0, TAU); ctx.fill(); }
    ctx.globalAlpha = 1;
    if (st.mood === "sleepy" && !st.talking && !fx.asleep) ctx.fillText("z", head.x + hr * 1.3, head.y - hr * (1.0 + 0.3 * Math.sin(t / 900)));
    if (st.mood === "confused") ctx.fillText("?", head.x + hr * 1.35, head.y - hr * 1.0);
    // "no brain" only when there truly is none to answer with (her server has stopped, or there's neither an offline
    // brain nor a reachable online one). It used to show whenever her last line came from the offline brain, which,
    // since her own remarks come from it, was nearly always.
    S.parts = parts;
    if (pup) ballAfter(FM, LW, ground, u, parts, AV, INK, THICK, ballDrawn);
    else { bmap = null; S.ballAt = null; }
    let none = false; try { none = typeof status !== "undefined" && !status.local && !(status.online && (status.hasKey || status.geminiKeyCount > 0)); } catch {}
    if (none) { ctx.globalAlpha = 0.6; ctx.fillText("no brain", LW / 2, Math.min(LH - u * 0.4, ground + u * 1.3)); ctx.globalAlpha = 1; }
    if (fx.effect === "glitch_storm") glitch(ctx);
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
  let lastBusy = performance.now(), idleGap = 9000;
  const lately = [];                                       // the last few things she did, so she doesn't do them again straight away
  const doneAt = {};
  S.prefer = {};
  S.lately = () => lately.slice();                                       // when she last did each one: the longer ago, the likelier (so all of them come round, not the same few)
  // What she feels like doing depends on what's going on: the hour, the weather she last looked up, whether her
  // music is on, whether a timer is running, her mood.
  const raining = () => { try { const w = JSON.parse(localStorage.getItem("nessariWeather") || "null"); return !!w && Date.now() - w.at < 3 * 3600000 && /rain|drizzle|shower|thunder|snow/.test(w.now?.sky || ""); } catch { return false; } };
  const LIVELY = /juggle|dribble|jump_rope|hula|kickball|handstand|skate|jacks|cartwheel|twirl|dance|pace|wander/;
  // The old man won't do cartwheels and naps at any hour; the puppy can't sit still; the robot doesn't sneeze, yawn or drink coffee.
  const TASTE = {
    oldman: (n, lively) => /cartwheel|handstand|skate|jump_rope|hula|jacks|twirl|juggle|dribble|kickball|flamingo|dance|bubblegum|balloon/.test(n) ? 0 : /^herbert_/.test(n) ? 2.2 * 1.3
      : /nap|grumble|crossword|whittle|radio/.test(n) ? 3 : /yawn|read|sit|watch|coffee|neck|scratch|look_around|back_ache|tap_foot|hips|glasses_polish|moustache_comb|newspaper_shake|knee_crack/.test(n) ? 2.2 : lively ? 0.2 : 1,
    puppy: (n, lively) => /^ball_/.test(n) ? 4 : /^stash_/.test(n) ? 2.5 * 1.3 : /read|coffee|watch|neck|umbrella|hips|tap_foot/.test(n) ? 0.15 : lively || /butterfly|chase_tail|cat|plane|balloon|pant|beg|dig|zoomies|howl|sniff|sneeze_snort/.test(n) ? 2.5 : 1,
    robot: (n, lively) => /sneeze|yawn|coffee|bubblegum|nap|scratch|stretch|hum/.test(n) ? 0 : /^unit2_/.test(n) ? 2.5 * 1.3 : /robot_dance|scan|recharge/.test(n) ? 3.5
      : /chess|binary_poem|screw_sort|chrome_polish|antenna_tune|defrag/.test(n) ? 2.5 : /look_around|watch/.test(n) ? 2 : 1
  };
  function weightOf(name, smallOnly) {                   // smallOnly: true = the small things only; "calm" = small or calm (reading, a nap) ones
    const a = ACTS[name]; if (!a || a.hidden || lately.includes(name) || (smallOnly === true && !a.small)) return 0;
    const kn = kindName(); if (a.only && a.only !== kn) return 0;
    if (/^charge_/.test(name)) return 0;                    // (those come round on their own while she's charging: frame())
    if (a.play && (!hasBall() || !canPlay() || ball.held)) return 0;
    const h = new Date().getHours(), night = h >= 22 || h < 6, morning = h >= 6 && h < 10, lively = LIVELY.test(name);
    let w = 1;
    // Fair turns. She used to pick only from the small ones whenever the phone was warm (most of the time) or nobody
    // was about, so the same handful came round. Now everything is in, and what she did recently counts for less
    // until about ten minutes have gone by; something she hasn't done since she started counts for more.
    const ago = doneAt[name] ? (performance.now() - doneAt[name]) / 600000 : null;
    w *= ago == null ? 1.6 : Math.min(1, Math.max(0.06, ago));
    if (hot() && LIVELY.test(name)) w *= 0.4;
    if (fx.heat > 0.5) w *= LIVELY.test(name) ? 0.12 : a.calm || a.small ? 2 : 0.7;     // too hot (Stick.heat): the quiet ones              // (a hot phone: the big, busy ones less often, not never)
    if (aloneGap) w *= a.calm || a.small ? 1.8 : 0.6;
    { const quietFor = Date.now() - ((typeof lastTalk !== "undefined" && lastTalk) || window.lastTalk || Date.now());        // he's about but hasn't said anything in a while
      if (/^(ignored|yawn|stretch|tap_foot|lint)$/.test(name)) w *= quietFor > 20 * 60000 ? 4 : quietFor > 8 * 60000 ? 2 : name === "ignored" ? 0.3 : 1; }
    if (S.prefer[name]) w *= S.prefer[name];                // (hobbies.js: a ghost hunt has her scanning most of the time)
    if (/^azazel_/.test(name)) w *= 1.3;
    const cx = CTX();
    if (a.when) { if (!cx[a.when] || (a.when === "meal" && kn === "robot")) return 0; w *= a.when === "meal" ? 2.5 : 8; return w; }   // (only with a reason; and then often)
    if (TASTE[kn]) w *= TASTE[kn](name, lively);
    if (night) w *= /^(nap|recharge)$/.test(name) ? 7 : /yawn|read/.test(name) ? 3 : lively ? 0.25 : 1; else if (name === "nap" && kn !== "oldman") w *= 0.3;
    if (morning && /coffee|stretch/.test(name)) w *= 4;
    if (name === "umbrella") w *= cx.rain || raining() ? 8 : 0.2;
    if (a.play && (cx.rain || raining())) w *= 0.3;                                          // (not much ball in the rain: that's what the umbrella is for)
    if (cx.weekend && /dance|hula|twirl/.test(name)) w *= 3;                                // Friday and Saturday night
    if (cx.dark && lively) w *= 0.3;
    if (window.Jobs?.musicOn?.()) w *= /dance|hum|sway|hula/.test(name) ? 5 : 0.6;
    if (window.Quick?.reminders?.some(r => r.kind === "timer") && /watch|tap_foot/.test(name)) w *= 4;
    if (st.mood === "sad" || st.mood === "sleepy" || st.mood === "bored") w *= lively ? 0.2 : 1;
    if (st.mood === "excited" || st.mood === "happy") w *= lively ? 1.6 : 1;
    if (name === "wave_out") w *= (window.Vision?.faces || 0) > 0 ? 2 : 0.3;
    if (/pace|wander|cartwheel|skate|kickball|cat/.test(name) && Math.min(W, H) < 300) w = 0;       // (no room)
    return w;
  }
  // What her Asisel pastimes look like, for her brain (the names alone don't say: "azazel balance" ends with him
  // set down on the floor with a bump, and when he asked "did you just drop Asisel?" she didn't know, Oct 17).
  const AZ_WORDS = {
    azazel_pet: "you crouched and patted Asisel, your pet rock", azazel_talk: "you crouched and talked to Asisel",
    azazel_polish: "you polished Asisel with a cloth", azazel_show: "you crouched and held Asisel up to show him off",
    azazel_leash: "you walked Asisel on a leash (he doesn't walk, so you dragged him)", azazel_zoom: "you held Asisel right up to the camera",
    azazel_present: "you held Asisel up over your head like a newborn king", azazel_tour: "you showed Asisel round the room, then whispered to him",
    azazel_balance: "you balanced Asisel on your head, wobbling, caught him and put him down on the floor with a bump",
    azazel_reading: "you read the cards for Asisel", azazel_chalk: "you redrew Asisel's chalk circle", azazel_emf: "you pointed a ghost meter at Asisel",
    azazel_pay: "you paid Asisel in pebbles", azazel_sing: "you sang to Asisel", azazel_nap: "you napped beside Asisel", azazel_glare: "you had a glaring contest with Asisel, hands on hips"
  };
  // one of the things she does (a named one, or whatever she feels like now)
  S.idle = (name, smallOnly = false) => {
    if (!S.on) return "";
    if (name && ACTS[name]?.only && ACTS[name].only !== kindName()) return false;      // (someone else's: Gus doesn't do her lipstick)
    if (fx.asleep) return "";
    let pick = ACTS[name] ? name : "";
    if (!pick) {
      const pool = S.idles.map(n => [n, weightOf(n, smallOnly)]).filter(x => x[1] > 0); let r = Math.random() * pool.reduce((a, x) => a + x[1], 0);
      for (const [n, w] of pool) { r -= w; if (r <= 0) { pick = n; break; } }
      if (!pick) return "";
    }
    lately.push(pick); while (lately.length > 12) lately.shift(); doneAt[pick] = performance.now();
    try { window.Hobbies?.onPastime?.(pick); } catch {}
    try { window.Behaviors?.did?.("figure:" + pick, AZ_WORDS[pick] || ""); } catch {}   // (so she knows what she just did: mind.js)
    if (ACTS[pick].play) { startPlay(ACTS[pick].play); return pick; }
    S.gesture(pick); if (gest) gest.idle = true;
    return pick;
  };
  // how long she stands still before the next one
  const hot = () => !!(window.Power && Power.base >= 4), warm = () => window.Power?.level === "warm";
  // Nobody about (mind.js's presence score has been low for over five minutes): she waits six times longer between
  // pastimes and does only the small, calm ones. A figure performing for an empty room was heat for nothing.
  let aloneSince = 0, aloneGap = false;
  const alone = () => {
    const p = window.Mind?.presenceScore?.(); if (p == null) return false;
    if (p >= 0.5) { aloneSince = 0; return false; }
    if (!aloneSince) aloneSince = Date.now();
    return Date.now() - aloneSince > 5 * 60000;
  };
  const nextGap = () => {
    const busy = !(typeof settings !== "undefined" && settings.lightBusy === false);
    aloneGap = alone();
    // Almost always doing something: a second or three between things (you asked for it), longer on a warm or hot
    // phone, twice as long with nobody about. "She finds things to do" off in Settings brings back long pauses.
    return (aloneGap ? 2 : 1) * KINDS[kindName()].pace * (!busy ? 18000 + Math.random() * 34000 : hot() ? 4000 + Math.random() * 6000 : warm() ? 2000 + Math.random() * 3000 : 900 + Math.random() * 2100);
  };
  // ---------- being touched ----------
  // What a finger is on. Small things first (an eye, the nose, a hand), then limbs, then the head and the trunk.
  // Nothing under the finger: null, and the touch isn't for her.
  // It used to take the small things first, whatever else the finger was on, so anywhere near her head counted as
  // an eye. Now each part scores how far inside its own circle the finger is (0 at its middle, 1 at its edge), small
  // parts a little favoured, and the best score wins: an eye only when the finger is on the eye.
  const SMALL = new Set(["left eye", "right eye", "nose", "aerial", "mouth"]),
    MID = new Set(["left hand", "right hand", "left foot", "right foot", "left knee", "right knee", "left elbow", "right elbow", "tail", "left ear", "right ear", "hair", "left shoulder", "right shoulder"]);
  S.zoneAt = (x, y) => {
    const P = S.parts; if (!S.on || !P || !P.length) return null;
    let best = null, bs = Infinity;
    for (const p of P) {
      const small = SMALL.has(p.n), mid = MID.has(p.n), d = Math.hypot(x - p.x, y - p.y);
      if (d > p.r + (small ? 0 : mid ? 4 : 9)) continue;   // (a finger's slack on the big parts; none on an eye)
      const s = d / p.r * (small ? 0.42 : mid ? 0.72 : 1);
      if (s < bs) { bs = s; best = p.n; }
    }
    return best;
  };
  // What her body does. A poke in the eye: a hand goes to it and she leans away. A hand tapped: a high five. A foot:
  // she lifts it. A shoulder: she looks round. Petted: she leans into it. Tickled: she squirms. Pushed: she staggers
  // that way and catches herself. Each personality does the in-between ones its own way.
  const SOFT = { woman: "giggle", oldman: "grumble", puppy: "pant", robot: "nod" };

  // ---------- Asisel ----------
  // Her pet rock, always on the floor beside her, the way the puppy always has his ball. A river stone a little wider
  // than tall: basalt grey, a pale quartz vein across him like a lightning bolt, a dull red fleck near the top (his
  // third eye), rough on top and smooth below, and a shallow pit on one side that gives him a permanent skeptical
  // squint. He sits on a round base of black felt with a chalk sigil under it. A copper-wire crown for formal
  // occasions, a scrap of red cloth when he's in trouble (S.azazel, set by hobbies.js). He never moves.
  S.azazel = { crown: false, cloth: false };
  // Asisel moved along a path of places, for the acts where she carries him: keys are [second, where, size (×u),
  // dx, dy (×u)], where is "floor" (his spot), "rh"/"lh" (a hand), "both" (between her hands), "head" (on top of her
  // head) or "cam" (right up to the camera); smoothed between. His felt stays on the floor meanwhile.
  const AZ_CARRY = new Set(["az_leash", "az_zoom", "az_present", "az_tour", "az_balance"]);
  function azFelt(c, J) { const u = J.u, sc = u * 0.75; c.beginPath(); c.ellipse(J.cx0 + u * 2.6, J.ground - sc * 0.09, sc * 1.5 * 0.65, sc * 0.12, 0, 0, TAU); c.stroke(); }
  function azPath(c, J, s, keys) {
    let i = 0; while (i < keys.length - 1 && s >= keys[i + 1][0]) i++;
    const a = keys[i], b = keys[Math.min(i + 1, keys.length - 1)], u = J.u;
    const k = b[0] > a[0] ? Math.max(0, Math.min(1, (s - a[0]) / (b[0] - a[0]))) : 1, e = k * k * (3 - 2 * k);
    const P = ([, w, sc, dx = 0, dy = 0]) => { const p = w === "floor" ? { x: J.cx0 + u * 2.6, y: J.ground - u * 0.53 } : w === "lh" ? J.lh : w === "both" ? { x: (J.lh.x + J.rh.x) / 2, y: (J.lh.y + J.rh.y) / 2 }
      : w === "head" ? { x: J.head.x, y: J.head.y - J.hr } : w === "cam" ? { x: J.LW / 2, y: J.head.y + J.hr * 0.8 } : J.rh; return { x: p.x + dx * u, y: p.y + dy * u, sc: sc * u }; };
    if (a[1] === "floor" && (b[1] === "floor" || s >= b[0] || i === keys.length - 1 || k === 0) && (i === keys.length - 1 || s < a[0] + 0.001 || b === a)) { drawAsisel(c, J.cx0 + u * 2.6, J.ground, u * 0.75, J.line, true); return P(a); }
    const p = P(a), q = P(b), x = p.x + (q.x - p.x) * e, y = p.y + (q.y - p.y) * e, sc = p.sc + (q.sc - p.sc) * e;
    azFelt(c, J);
    const lw = c.lineWidth; c.lineWidth = lw * Math.max(1, Math.pow(sc / (u * 0.75), 0.7));
    drawAsisel(c, x, y + sc * 0.525, sc, J.line, false); c.lineWidth = lw;
    return { x, y, sc };
  }

  const DEF_SIGIL = [[-0.6, 0.5], [0.1, -0.7], [0.5, 0.2], [-0.3, -0.1], [0.6, -0.5], [0.2, 0.7]];
  function drawAsisel(c, x, ground, sc, line, onFloor = true) {
    const w = sc * 1.5, h = sc * 1.05, top = ground - h - (onFloor ? sc * 0.18 : 0);
    if (onFloor) { c.beginPath(); c.ellipse(x, ground - sc * 0.09, w * 0.65, sc * 0.12, 0, 0, TAU); c.stroke(); }          // the felt
    c.beginPath();                                          // rough on top, flat-ish below
    c.moveTo(x - w / 2, top + h * 0.75);
    c.quadraticCurveTo(x - w * 0.52, top + h * 0.2, x - w * 0.2, top + h * 0.06); c.lineTo(x - w * 0.05, top + h * 0.0); c.lineTo(x + w * 0.12, top + h * 0.05);
    c.quadraticCurveTo(x + w * 0.5, top + h * 0.1, x + w / 2, top + h * 0.7);
    c.quadraticCurveTo(x + w * 0.42, top + h, x, top + h); c.quadraticCurveTo(x - w * 0.45, top + h, x - w / 2, top + h * 0.75);
    c.closePath(); c.fillStyle = "#000"; c.fill(); c.stroke();
    c.save(); c.globalAlpha = 0.7;                           // the quartz vein, a lightning bolt across him
    line({ x: x - w * 0.36, y: top + h * 0.32 }, { x: x - w * 0.08, y: top + h * 0.5 }, { x: x - w * 0.14, y: top + h * 0.6 }, { x: x + w * 0.3, y: top + h * 0.84 }); c.restore();
    c.beginPath(); c.arc(x - w * 0.24, top + h * 0.36, sc * 0.11, Math.PI * 1.1, Math.PI * 1.9); c.stroke();               // the pit: a skeptical squint
    { const lw = c.lineWidth; c.lineWidth = lw * 2.6; c.lineCap = "round";                                                     // his eyebrows (she says he'd want them thick, heavy and uneven, like he's judging you)
      line({ x: x - w * 0.36, y: top + h * 0.19 }, { x: x - w * 0.13, y: top + h * 0.27 }); line({ x: x + w * 0.08, y: top + h * 0.33 }, { x: x + w * 0.32, y: top + h * 0.22 }); c.lineWidth = lw; }
    c.save(); c.fillStyle = "#c33"; c.beginPath(); c.arc(x + w * 0.04, top + h * 0.2, sc * 0.06, 0, TAU); c.fill(); c.restore();   // the red fleck, his third eye
    if (S.azazel.crown) line({ x: x - w * 0.2, y: top + h * 0.06 }, { x: x - w * 0.2, y: top - sc * 0.32 }, { x: x - w * 0.07, y: top - sc * 0.12 }, { x: x, y: top - sc * 0.38 }, { x: x + w * 0.07, y: top - sc * 0.12 }, { x: x + w * 0.2, y: top - sc * 0.32 }, { x: x + w * 0.2, y: top + h * 0.06 });
    if (S.azazel.cloth) { c.save(); c.strokeStyle = "#c33"; line({ x: x + w * 0.1, y: top + h * 0.05 }, { x: x + w * 0.52, y: top + h * 0.55 }, { x: x + w * 0.3, y: top + h * 0.75 }, { x: x + w * 0.1, y: top + h * 0.05 }); c.restore(); }
    return { x, y: top + h / 2, r: Math.max(w, h) * 0.6 };
  }
  // ---------- the others' pets ----------
  // Each of them has one, always on the floor beside them, the way she has Asisel:
  //   Gus     Herbert, a cranky potted cactus in a dented tin can: a few spines, one arm, heavy eyebrows, and a
  //           flower that opens on Sundays (and nods a little the rest of the week, as a bud). To his right.
  //   Sparky  his toy stash: a heap of dirt with his bone on it and a squeaky duck beside it (the duck tips over
  //           now and then). The bone, once buried, stays buried a while. To his right.
  //   Robot   Unit 2, a tiny drone the size of his fist: a dome, a lens, two rotors and a blinking beacon. It hovers
  //           to his left, bobbing. Some of his things take it off its spot (u2_*: drawn by those props instead).
  // Poked, each reacts (a "!", a squeak, a startled zip) and so does its owner: PET_ZONE.
  const PETS = { herbert: { poked: 0 }, stash: { poked: 0, buried: 0 }, unit2: { poked: 0 } };
  const PET_AT = { oldman: -3.0, puppy: -2.8, robot: 3.4 };                                    // where each sits (×u across from the middle)
  const PET_ZONE = { "Herbert": ["herbert", "grumble"], "toy stash": ["stash", "pant"], "Unit 2": ["unit2", "look_right"] };
  const U2_OFF = new Set(["u2_chase", "u2_dock", "u2_repair"]);
  S.pets = PETS;
  const seg = (s, a, b) => clamp((s - a) / (b - a), 0, 1), ease3 = k => k * k * (3 - 2 * k), lerpP = (a, b, k) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) });
  function petPoke(zone) { const z = PET_ZONE[zone]; if (!z) return ""; PETS[z[0]].poked = performance.now(); wake(1600); return z[1]; }
  function drawPets(c, o) {
    const p = PET_AT[o.who]; if (!o.ok || p == null) return;
    const { u, t, ground, line } = o, x = o.cx0 + p * u, g = o.g || {}, s = g.s || 0, pr = g.prop || "", now = performance.now();
    c.save(); c.lineCap = c.lineJoin = "round";
    if (o.who === "oldman") {
      const turn = pr === "h_turn" && s > 0.7 && s < 4.7 ? (Math.floor((s - 0.7) / 1.0) + ease3(seg((s - 0.7) % 1.0, 0, 0.5))) * Math.PI / 2 : 0;
      const r = drawHerbert(c, x, ground, u * 1.15, line, { t, turn, scowl: /h_water|h_talk/.test(pr) && s > 1.0 ? 1 : 0, smug: pr === "h_prick" && s > 1.3 && s < 4.4,
        wet: pr === "h_water" && s > 1.2 && s < 6.0, hmph: pr === "h_talk" && s > 3.4 && s < 4.4, poked: now - PETS.herbert.poked < 1500 });
      o.mark("Herbert", r, r.r);
    } else if (o.who === "puppy") {
      const st = PETS.stash; if (pr === "s_bury" && s > 2.6) st.buried = now; if (pr === "s_dig" && s > 2.1) st.buried = 0;
      const r = drawStash(c, x, ground, u * 1.05, line, { t, s, pr, buried: st.buried && now - st.buried < 15 * 60000, poked: now - st.poked < 1200 });
      o.mark("toy stash", r, r.r);
    } else if (o.who === "robot" && !U2_OFF.has(pr)) {
      const pk = now - PETS.unit2.poked, h = u2Home({ cx0: o.cx0, ground, u }), jx = pk < 700 ? Math.sin(pk / 40) * u * 0.25 * (1 - pk / 700) : 0;
      const r = drawUnit2(c, h.x + jx, h.y - (pk < 700 ? Math.sin(pk / 700 * Math.PI) * u * 0.5 : 0), u * 0.95, { t, lx: pr === "u2_scan" ? -1 : Math.sin(t / 2300) * 0.6, light: pk < 1200 ? "red" : "" });
      o.mark("Unit 2", r, r.r);
    }
    c.restore();
  }
  function drawHerbert(c, x, ground, sc, line, o = {}) {
    const AV = S.skin === "avatar", w = sc, h = sc * 0.95, top = ground - h, turn = o.turn || 0, cw = sc * 0.46, H = sc * 1.35, base = top + sc * 0.2, tip = base - H;
    const face = Math.cos(turn), fx = x + Math.sin(turn) * cw * 0.3, spine = o.poked ? 1.8 : 1, ink = c.strokeStyle, lw = c.lineWidth;
    const fill = () => { c.fillStyle = "#000"; c.fill(); c.stroke(); };
    if (AV) c.strokeStyle = "#62b86c";
    // his one arm (it goes round when the can is turned: behind him for half of it)
    const k = Math.cos(turn), armBack = Math.sin(turn) < 0, arm = () => { if (Math.abs(k) < 0.2) return; const y1 = base - H * 0.38, ox = x + k * cw * 0.4, ex = x + k * (cw / 2 + sc * 0.34), aw = sc * 0.2, L = sc * 0.42;
      c.beginPath(); c.moveTo(ox, y1); c.lineTo(ex, y1); c.lineTo(ex, y1 - L); c.lineTo(ex - k * aw * 0.15, y1 - L - aw * 0.35); c.lineTo(ex - k * aw * 0.5, y1 - L - aw * 0.45); c.lineTo(ex - k * aw * 0.85, y1 - L - aw * 0.35); c.lineTo(ex - k * aw, y1 - L); c.lineTo(ex - k * aw, y1 - aw); c.lineTo(ox, y1 - aw); fill();
      line({ x: ex, y: y1 - L * 0.6 }, { x: ex + k * sc * 0.1 * spine, y: y1 - L * 0.7 }); };
    if (armBack) arm();
    c.beginPath(); c.moveTo(x - cw / 2, base + sc * 0.1); c.lineTo(x - cw / 2, tip + cw / 2); c.arc(x, tip + cw / 2, cw / 2, Math.PI, TAU); c.lineTo(x + cw / 2, base + sc * 0.1); fill();
    if (!armBack) arm();
    c.save(); c.globalAlpha = 0.45; for (const a of [-0.9, 0.9]) { const q = Math.sin(turn + a); if (Math.cos(turn + a) > 0) line({ x: x + q * cw * 0.42, y: tip + cw * 0.5 }, { x: x + q * cw * 0.42, y: base }); } c.restore();   // his ribs
    for (const sd of [-1, 1]) for (const f of [0.3, 0.55, 0.8]) { const y = tip + H * f; line({ x: x + sd * cw / 2, y }, { x: x + sd * (cw / 2 + sc * 0.11 * spine), y: y - sc * 0.07 }); }   // spines
    if (face > 0.2) {                                       // a face: dots for eyes, heavy brows, a frown that never quite goes
      const ey = tip + H * 0.36, ex = cw * 0.18 * face, sq = o.scowl ? 1 : 0.4;
      for (const sd of [-1, 1]) { c.beginPath(); c.arc(fx + sd * ex, ey, sc * 0.045, 0, TAU); c.fillStyle = c.strokeStyle; c.fill(); }
      c.lineWidth = lw * 2.2;
      if (o.smug) { line({ x: fx - ex - sc * 0.08, y: ey - sc * 0.13 }, { x: fx - ex + sc * 0.07, y: ey - sc * 0.1 }); line({ x: fx + ex - sc * 0.07, y: ey - sc * 0.2 }, { x: fx + ex + sc * 0.08, y: ey - sc * 0.15 }); }
      else for (const sd of [-1, 1]) line({ x: fx + sd * (ex + sc * 0.08), y: ey - sc * (0.15 + 0.03 * sq) }, { x: fx + sd * (ex - sc * 0.07), y: ey - sc * (0.08 - 0.04 * sq) });
      c.lineWidth = lw; c.beginPath();
      if (o.smug) { c.moveTo(fx - sc * 0.07, ey + sc * 0.17); c.quadraticCurveTo(fx, ey + sc * 0.2, fx + sc * 0.09, ey + sc * 0.12); } else c.arc(fx, ey + sc * (0.25 + 0.02 * sq), sc * 0.08, Math.PI * 1.15, Math.PI * 1.85);
      c.stroke();
    }
    { const sway = Math.sin(t2(o) / 900) * sc * 0.05, fx2 = x + sway, fy = tip - sc * 0.04, open = S.herbertBloom ?? new Date().getDay() === 0;   // the flower: open on Sundays
      c.save(); c.strokeStyle = c.fillStyle = "#ff6fb5";
      if (open) { for (let i = 0; i < 5; i++) { const a = i / 5 * TAU - Math.PI / 2; c.beginPath(); c.ellipse(fx2 + Math.cos(a) * sc * 0.1, fy - sc * 0.08 + Math.sin(a) * sc * 0.1, sc * 0.08, sc * 0.045, a, 0, TAU); c.fillStyle = "#000"; c.fill(); c.stroke(); }
        c.beginPath(); c.arc(fx2, fy - sc * 0.08, sc * 0.04, 0, TAU); c.fillStyle = "#ffe14d"; c.fill(); }
      else { c.beginPath(); c.ellipse(fx2, fy - sc * 0.06, sc * 0.05, sc * 0.09, sway / sc, 0, TAU); c.fillStyle = "#000"; c.fill(); c.stroke(); }
      c.restore(); }
    if (o.wet) { c.save(); c.globalAlpha = 0.6; for (const [dx, f] of [[-0.3, 0.5], [0.25, 0.7], [0.05, 0.3]]) line({ x: x + dx * cw * 2, y: tip + H * f }, { x: x + dx * cw * 2, y: tip + H * f + sc * 0.08 }); c.restore(); }
    // his can: dented tin, two ridges, the rim (it's in front of him: drawn last)
    c.strokeStyle = AV ? "#a9b2bc" : ink;
    c.beginPath(); c.rect(x - w / 2, top, w, h); fill();
    c.beginPath(); c.ellipse(x, top, w / 2, sc * 0.08, 0, 0, TAU); c.stroke();
    for (const f of [0.4, 0.74]) line({ x: x - w / 2, y: top + h * f }, { x: x + w / 2, y: top + h * f });
    if (Math.cos(turn + 0.7) > -0.1) { const dx = x + Math.sin(turn + 0.7) * w * 0.34; line({ x: dx - sc * 0.13, y: top + h * 0.47 }, { x: dx, y: top + h * 0.62 }, { x: dx + sc * 0.11, y: top + h * 0.5 }); }   // the dent
    c.strokeStyle = ink;
    if (o.poked || o.hmph) { c.save(); c.font = `bold ${Math.round(sc * 0.55)}px system-ui, sans-serif`; c.textAlign = "center"; c.fillStyle = ink; c.fillText(o.poked ? "!" : "hmph", x + sc * 0.2, tip - sc * 0.35); c.restore(); }
    return { x, y: top - H * 0.35, r: sc * 1.15 };
  }
  const t2 = o => o.t || performance.now();
  function drawBone(c, x, y, len, ang) {
    const AV = S.skin === "avatar", r = len * 0.1; c.save(); c.translate(x, y); c.rotate(ang); if (AV) c.strokeStyle = "#e6dcc4";
    for (const ex of [-1, 1]) for (const ey of [-1, 1]) { c.beginPath(); c.arc(ex * len / 2, ey * r * 0.9, r, 0, TAU); c.fillStyle = "#000"; c.fill(); c.stroke(); }
    c.fillStyle = "#000"; c.fillRect(-len / 2, -r * 0.7, len, r * 1.4);
    c.beginPath(); c.moveTo(-len / 2 + r * 0.6, -r * 0.7); c.lineTo(len / 2 - r * 0.6, -r * 0.7); c.moveTo(-len / 2 + r * 0.6, r * 0.7); c.lineTo(len / 2 - r * 0.6, r * 0.7); c.stroke(); c.restore();
  }
  function drawDuck(c, x, y, sz, ang = 0, squash = false) {      // (y: where it sits)
    const AV = S.skin === "avatar"; c.save(); c.translate(x, y); c.rotate(ang); if (squash) c.scale(1.12, 0.85); if (AV) c.strokeStyle = "#ffd23f";
    c.beginPath(); c.ellipse(0, -sz * 0.2, sz * 0.32, sz * 0.2, 0, 0, TAU); c.fillStyle = "#000"; c.fill(); c.stroke();
    c.beginPath(); c.arc(sz * 0.2, -sz * 0.48, sz * 0.15, 0, TAU); c.fill(); c.stroke();
    c.beginPath(); c.arc(-sz * 0.02, -sz * 0.2, sz * 0.13, 0.2, Math.PI * 0.9); c.stroke();                                   // a wing
    if (AV) c.strokeStyle = "#ff9a3c"; c.beginPath(); c.moveTo(sz * 0.33, -sz * 0.52); c.lineTo(sz * 0.5, -sz * 0.46); c.lineTo(sz * 0.33, -sz * 0.41); c.stroke();
    c.beginPath(); c.arc(sz * 0.22, -sz * 0.52, sz * 0.025, 0, TAU); c.fillStyle = c.strokeStyle; c.fill(); c.restore();
  }
  function drawStash(c, x, ground, sc, line, o) {
    const AV = S.skin === "avatar", ink = c.strokeStyle, { s, pr } = o, bone0 = { x: x - sc * 0.08, y: ground - sc * 0.72, a: -0.3 }, duck0 = { x: x - sc * 1.15, y: ground, a: 0 };
    let bone = o.buried ? null : { ...bone0 }, duck = { ...duck0 }, mound = 0.8;
    // what's become of the pile, partway through one of his acts
    if (pr === "s_dig") {
      if (o.buried && s < 2.1) bone = null;
      const fly = (from, to, k, hgt) => ({ x: lerp(from.x, to.x, k), y: lerp(from.y, to.y, k) - Math.sin(k * Math.PI) * hgt, a: (from.a || 0) + k * 6 });
      const bTo = { x: x + sc * 2.3, y: ground - sc * 0.12, a: 0.1 }, dTo = { x: x - sc * 2.0, y: ground, a: 0 };
      if (s > 2.1) { const k1 = ease3(seg(s, 3.9, 4.8)); bone = s < 2.8 ? fly(bone0, bTo, seg(s, 2.1, 2.8), sc * 2.2) : { ...lerpP(bTo, bone0, k1), a: lerp(bTo.a + 6, bone0.a, k1) };
        duck = s < 2.75 ? fly(duck0, dTo, seg(s, 2.1, 2.75), sc * 1.6) : { ...lerpP(dTo, duck0, k1), a: 0 }; }
      mound = 0.8 - 0.25 * seg(s, 0.4, 2.1) + 0.25 * seg(s, 3.9, 4.8);
      if (s > 0.4 && s < 2.1) dirt(c, { u: sc }, x, ground - sc * 0.3, 1, s, true);
    } else if (pr === "s_bury") { const k = seg(s, 0.4, 2.6); if (bone && k > 0) bone = { ...bone0, y: bone0.y + k * sc * 0.45 }; mound = 0.8 + 0.15 * k; if (s > 0.4 && s < 2.6) dirt(c, { u: sc }, x + sc * 0.8, ground - sc * 0.1, -1, s, true); }
    else if (pr === "s_squeak" && s > 0.4 && s < 3.2) duck = null;
    else if (o.poked) duck.a = -0.3;
    else { const ph = (t2(o) / 1000) % 11; if (ph < 1.4) duck.a = -Math.sin(ph / 1.4 * Math.PI) * 0.9; }     // now and then the duck tips over (and rights itself)
    if (AV) c.strokeStyle = "#8a5a30";
    if (bone && pr === "s_bury") drawBone(c, bone.x, bone.y, sc * 1.0, bone.a);         // (going under: drawn first, so the dirt covers it)
    c.beginPath(); c.moveTo(x - sc * 0.85, ground); c.quadraticCurveTo(x - sc * 0.1, ground - sc * mound * 1.7, x + sc * 0.7, ground); c.closePath(); c.fillStyle = "#000"; c.fill(); c.stroke();
    c.fillStyle = c.strokeStyle; for (const [dx, dy] of [[-0.4, 0.12], [0.2, 0.18], [-0.05, 0.32]]) { c.beginPath(); c.arc(x + dx * sc, ground - dy * sc, sc * 0.03, 0, TAU); c.fill(); }
    if (o.buried && !(pr === "s_dig" && s > 1.2)) { for (const [dx, dy, r] of [[-0.12, 0.4, 0.06], [-0.24, 0.5, 0.03], [-0.12, 0.54, 0.03], [0, 0.5, 0.03]]) { c.beginPath(); c.arc(x + dx * sc, ground - dy * sc, sc * r, 0, TAU); c.fill(); } }   // a paw print where it went
    c.strokeStyle = ink;
    if (bone && pr !== "s_bury") drawBone(c, bone.x, bone.y, sc * 1.0, bone.a);
    if (duck) drawDuck(c, duck.x, duck.y, sc * 0.8, duck.a);
    if (o.poked) { c.save(); c.globalAlpha = 0.8; c.font = `italic ${Math.round(sc * 0.45)}px system-ui, sans-serif`; c.textAlign = "center"; c.fillStyle = ink; c.fillText("squeak", duck0.x + sc * 0.3, ground - sc * 1.0); c.restore(); }
    return { x: x + sc * 0.2, y: ground - sc * 0.4, r: sc * 1.2 };
  }
  // dirt thrown up by paws: specks in arcs, going `dir` (-1: to the left of the screen)
  function dirt(c, J, x, g, dir, s, on) { if (!on) return; const u = J.u; c.save(); c.globalAlpha = 0.8; tint(c, "#8a5a30");
    for (let i = 0; i < 7; i++) { const ph = (s * 2.6 + i / 7) % 1; c.beginPath(); c.arc(x + dir * ph * u * (1.6 + rnd(i) * 1.2), g - Math.sin(ph * Math.PI) * u * (0.9 + rnd(i + 4) * 0.9), u * 0.06, 0, TAU); c.fill(); } c.restore(); }
  const u2Home = J => ({ x: J.cx0 + J.u * PET_AT.robot, y: J.ground - J.u * 5.4 + Math.sin(performance.now() / 650) * J.u * 0.16 });
  function u2Path(J, s, keys) {                            // Unit 2 along a path of [second, dx, dy (×u, up)] from its spot, smoothed between
    let i = 0; while (i < keys.length - 1 && s >= keys[i + 1][0]) i++;
    const a = keys[i], b = keys[Math.min(i + 1, keys.length - 1)], k = b[0] > a[0] ? ease3(seg(s, a[0], b[0])) : 1, h = u2Home(J), u = J.u;
    return { x: h.x + lerp(a[1], b[1], k) * u, y: h.y - lerp(a[2], b[2], k) * u, vx: clamp((b[1] - a[1]) / 3, -1, 1) };
  }
  function drawUnit2(c, x, y, sc, o = {}) {
    const AV = S.skin === "avatar", ink = c.strokeStyle, t = t2(o), fill = () => { c.fillStyle = "#000"; c.fill(); c.stroke(); };
    c.save(); if (AV) c.strokeStyle = "#8f98a6";
    c.beginPath(); c.moveTo(x - sc * 0.22, y + sc * 0.16); c.lineTo(x - sc * 0.3, y + sc * 0.32); c.moveTo(x + sc * 0.22, y + sc * 0.16); c.lineTo(x + sc * 0.3, y + sc * 0.32); c.moveTo(x - sc * 0.4, y + sc * 0.32); c.lineTo(x + sc * 0.4, y + sc * 0.32); c.stroke();   // skids
    for (const sd of [-1, 1]) { const rx = x + sd * sc * 0.74, ry = y - sc * 0.26;
      c.beginPath(); c.moveTo(x + sd * sc * 0.36, y - sc * 0.06); c.lineTo(rx, ry + sc * 0.04); c.lineTo(rx, ry); c.stroke();
      c.save(); if (!o.still) c.globalAlpha = 0.75; const half = o.still ? sc * 0.26 : sc * 0.3 * (0.35 + 0.65 * Math.abs(Math.sin(t / 37 + sd))); c.beginPath(); c.moveTo(rx - half, ry); c.lineTo(rx + half, ry); c.stroke(); c.restore(); }   // rotors (a blur while it flies)
    c.beginPath(); c.arc(x, y, sc * 0.42, Math.PI, TAU); c.lineTo(x + sc * 0.42, y + sc * 0.16); c.lineTo(x - sc * 0.42, y + sc * 0.16); c.closePath(); fill();
    c.beginPath(); c.moveTo(x - sc * 0.42, y); c.lineTo(x + sc * 0.42, y); c.stroke();
    c.beginPath(); c.moveTo(x, y - sc * 0.42); c.lineTo(x, y - sc * 0.56); c.stroke();
    const lx = x + clamp(o.lx || 0, -1, 1) * sc * 0.2, on = o.light !== "off";
    c.beginPath(); c.arc(lx, y - sc * 0.15, sc * 0.12, 0, TAU); c.fillStyle = on ? (AV ? "#4fb4ff" : ink) : "#000"; c.fill(); c.stroke();     // its lens
    const blink = o.light === "red" || o.light === "green" || (on && Math.floor(t / 700) % 2 === 0);
    c.beginPath(); c.arc(x, y - sc * 0.62, sc * 0.07, 0, TAU); c.fillStyle = blink ? (o.light === "green" ? "#4dff88" : "#ff4d4d") : "#000"; c.fill(); c.stroke();   // its beacon
    c.restore();
    return { x, y, r: sc * 0.95 };
  }
  // A charging cable: up out of a socket on the floor to `to`, with a clip there and its valve dot (green while it's
  // flowing, and a few sparks going up it).
  function charger(c, J, from, to, flowing) {
    const u = J.u, ctl = { x: to.x, y: from.y - u * 0.2 }, B = k => ({ x: (1 - k) ** 2 * from.x + 2 * (1 - k) * k * ctl.x + k * k * to.x, y: (1 - k) ** 2 * from.y + 2 * (1 - k) * k * ctl.y + k * k * to.y });
    c.save(); c.strokeRect(from.x - u * 0.3, from.y - u * 0.4, u * 0.6, u * 0.4); J.dot(from.x - u * 0.1, from.y - u * 0.2, u * 0.04); J.dot(from.x + u * 0.1, from.y - u * 0.2, u * 0.04);   // the socket
    c.beginPath(); c.moveTo(from.x, from.y - u * 0.4); c.quadraticCurveTo(ctl.x, ctl.y - u * 0.4, to.x, to.y); c.stroke();
    c.beginPath(); c.rect(to.x - u * 0.13, to.y - u * 0.13, u * 0.26, u * 0.26); c.fillStyle = "#000"; c.fill(); c.stroke();
    c.beginPath(); c.arc(to.x, to.y, u * 0.07, 0, TAU); c.fillStyle = flowing ? "#4dff88" : "#2a5a3a"; c.fill();
    if (flowing) { c.fillStyle = S.skin === "avatar" ? "#4dff88" : J.ink; const n = performance.now() / 1000; for (let i = 0; i < 3; i++) { const q = B((n * 0.7 + i / 3) % 1); c.beginPath(); c.arc(q.x, q.y - u * 0.4 * (1 - ((n * 0.7 + i / 3) % 1)), u * 0.05, 0, TAU); c.fill(); } }
    c.restore();
  }
  // the old man's cane while his hands are busy: still in his free hand, leaning on him, or down on the floor
  function gusCane(c, J, how = "hand") {
    const u = J.u; c.save(); if (S.skin === "avatar") { c.strokeStyle = PAL.oldman.shine; c.lineWidth = u * 0.17; }
    const crook = (x, y, sd = 1) => { c.beginPath(); c.arc(x - sd * u * 0.2, y, u * 0.2, Math.PI, TAU); c.stroke(); };
    if (how === "hand") { const L = u * 4.35, h = J.ground - J.rh.y; if (h > u * 0.3 && h <= L * 1.2) { J.line(J.rh, { x: J.rh.x + Math.sqrt(Math.max(0, L * L - h * h)), y: J.ground }); crook(J.rh.x, J.rh.y); } }
    else if (how === "lean") { const b = { x: J.cx + u * 2.3, y: J.ground }, tp = { x: J.cx + u * 1.1, y: J.hip.y - u * 0.2 }; J.line(b, tp); crook(tp.x, tp.y); }
    else { J.line({ x: J.cx + u * 1.4, y: J.ground - u * 0.08 }, { x: J.cx + u * 5.4, y: J.ground - u * 0.08 }); c.beginPath(); c.arc(J.cx + u * 5.4, J.ground - u * 0.28, u * 0.2, Math.PI / 2, Math.PI * 1.5, true); c.stroke(); }
    c.restore();
  }
  // ---------- held and pulled ----------
  // A finger held on her: she does something with that part for as long as it stays (her hand holds the finger, a
  // held foot leaves her hopping on the other, a held head pushes her down a little, held hair tilts her head). Move
  // the finger while holding and she's pulled along the floor that way, leaning and stepping; let go and she's left
  // there, catching her balance, and walks back to the middle in her own time.
  let held = null;
  S.hold = zone => {
    if (!S.on || !zone || fl.from !== fl.to) return;
    if (gest && gest.idle) endGest(); if (play) endPlay();
    held = { zone, part: zone.replace(/^(?:left|right) /, ""), scr: /^right /.test(zone) ? "l" : /^left /.test(zone) ? "r" : "", x0: offset, pulled: 0, at: performance.now() };
    steer = 0; slid = false; wake(800);
  };
  S.pull = dxPx => {
    if (!held) return;
    const f0 = frameOf(fl.to), lim = Math.max(0, f0.LW / (2 * f0.u) - 1.8) / scaleAt(depth);
    const to = clamp(held.x0 + dxPx / (f0.u * scaleAt(depth)), -lim, lim);
    held.pulled = Math.abs(to - offset) > 0.01 ? Math.sign(to - offset) : held.pulled;
    offset = to; activeUntil = Math.max(activeUntil, performance.now() + 400); wake(400);
  };
  S.release = () => {
    if (!held) return;
    const was = held; held = null; slid = true;           // (left where she was pulled to; she walks back when she's ready)
    if (was.pulled) { S.gesture(was.pulled > 0 ? "shove_r" : "shove_l"); if (gest) { gest.idle = true; gest.stay = true; } }
    wake(700);
  };
  S.held = () => held && { ...held };
  function heldPose() {
    const h = held, s = h.scr || "l", A = s === "l" ? "la" : "ra", F = s === "l" ? "lf" : "rf", FL = s === "l" ? "lfl" : "rfl", O = s === "l" ? "ra" : "la";
    const ph = Math.floor(performance.now() / 200) % 2, pulled = h.pulled && performance.now() - h.at > 150;
    const steps = pulled ? { [ph ? "lfl" : "rfl"]: 0.5, lean: h.pulled * 7, headX: h.pulled } : {};
    switch (h.part) {
      case "hand": case "arm": case "elbow": return { [A]: 118, [F]: 6, head: -4, mouth: 0.3, ...steps };              // holding his finger
      case "foot": case "leg": case "knee": return { [FL]: 1.3, [O]: 100 + (ph ? 12 : -12), [A]: 60, mouth: 0.6, lean: pulled ? -h.pulled * 9 : (ph ? 3 : -3) };   // hopping on the other foot
      case "hair": return { head: s === "l" ? -12 : 12, [A]: 150, [F]: 70, mouth: 0.7, ...steps };                  // ow: a hand to her head
      case "head": case "top of your head": return { squat: 0.25, eyes: 0.6, head: 6, mouth: 0.2, ...steps };     // pushed down a little
      case "eye": return { la: 150, lf: 140, ra: 150, rf: 140, head: 8 };
      case "belly": case "chest": return { lean: ph ? 4 : -4, mouth: 0.8, la: 50, ra: 50, ...steps };             // squirming
      case "tail": return { head: 12, headX: s === "l" ? -1 : 1, mouth: 0.5, ...steps };
      default: return { mouth: 0.4, ...steps };
    }
  }
  S.touched = (kind, zone, extra = "") => {
    if (!S.on || !zone || fl.from !== fl.to) return;
    const scr = /^right /.test(zone) ? "l" : /^left /.test(zone) ? "r" : "", k = kindName(), part = zone.replace(/^(?:left|right) /, "");
    let g = "";
    if (kind === "hold") return;
    if (fx.asleep) return wakeSleepy();                     // asleep: whatever it was, it half wakes her
    if (kind === "swipe") g = extra === "left" ? "shove_l" : extra === "right" ? "shove_r" : extra === "up" ? "startle" : "squash";
    else if (kind === "slap") g = Math.random() < 0.5 ? "shove_l" : "shove_r";
    else if (kind === "tickle" || ((kind === "scratch" || kind === "rub") && /belly|chest|foot/.test(part))) g = k === "oldman" ? "grumble" : "tickled";
    else if (/stroke|rub|scratch/.test(kind)) g = part === "tail" ? "chase_tail" : "petted";
    else if (/squish|stretch|boop/.test(kind)) g = SOFT[k];
    else if (part === "eye") g = "ow_" + scr;
    else if (part === "nose" || part === "mouth") g = k === "puppy" ? "giggle" : "shake";
    else if (part === "aerial") g = "boing";
    else if (part === "hand") g = "high_" + scr;
    else if (zone === "Asisel") g = k === "woman" ? "look_right" : "startle";      // (a hand off her rock)
    else if (PET_ZONE[zone]) g = petPoke(zone);                       // (Herbert, the stash, Unit 2: each answers for itself, and so does its owner)
    else if (part === "knee") g = "knee_" + scr;                       // the knee-jerk
    else if (part === "elbow") g = scr === "l" ? "look_left" : "look_right";
    else if (part === "hair") g = GEST.tuck && k === "woman" ? "tuck" : "nod";
    else if (part === "foot" || part === "leg") g = "foot_" + scr;
    else if (part === "shoulder" || part === "arm" || part === "ear") g = scr === "l" ? "look_left" : "look_right";
    else if (part === "tail") g = "chase_tail";
    else if (part === "belly") g = k === "oldman" ? "grumble" : "tickled";
    else if (part === "chest") g = k === "puppy" ? "pant" : "chest";        // "who, me?", a hand to her chest
    else if (/head/.test(part)) g = kind === "double_tap" ? "boing" : "nod";
    else g = "startle";
    if (!GEST[g]) g = "startle";
    if (g === "petted") fx.blushUntil = performance.now() + 3500;
    S.gesture(g); if (gest) gest.idle = true;
    if ((kind === "swipe" && (extra.startsWith("left") || extra.startsWith("right"))) || kind === "slap") {
      const f0 = frameOf(fl.to), lim = Math.max(0, f0.LW / (2 * f0.u) - 1.8) / scaleAt(depth), dir = g === "shove_l" ? -1 : 1;
      offset = clamp(offset + dir * 1.6, -lim, lim); slid = true; if (gest) gest.stay = true;
    }
    return g;
  };
  // ---------- the puppy's ball ----------
  // Sparky always has a ball. It's a thing in his world, not a prop in his hand: it has weight, it bounces off the
  // floor and the sides of the screen, it rolls downhill when the phone is tipped and jumps when the phone is
  // knocked.
  //
  // His floor has depth. A phone screen is only a couple of dogs wide, so a throw has nowhere to go sideways; but
  // it can go away from you. Flick the ball up the screen and it flies into the background, getting smaller, and
  // he runs out after it (getting smaller too) and brings it back.
  //
  // A finger can pick the ball up and carry it about. He doesn't take it from you. Hold it to his mouth, though,
  // and he bites on: a tug of war. Yank it away, or pull it somewhere he can't follow, and it comes free; let go
  // and he's won it.
  //
  // Left alone, playing with it is some of what he finds to do.
  // Distances are in his own units: x across from the middle, y up from the floor, z back from the glass.
  // (the ball itself, `ball`, the game being played, `play`, and how far back he is, `depth`, are declared at the top)
  const canPlay = () => !st.talking && !steer && !steerZ && fl.from === fl.to && Math.abs(tiltNow) < 16;   // (thinking doesn't stop a game of fetch; having something to say does)
  const wallX = () => bmap ? Math.max(1, bmap.LW / (2 * bmap.u) - BR) : 6;                    // the side of the screen, at the glass
  const reach = (z = 0) => Math.max(0, wallX() / scaleAt(z) - 1.7);                             // how far across he can go for it, and still be all on the screen
  const between = (a, b) => a + Math.random() * (b - a);
  const awayFrom = () => Math.hypot(ball.x - offset, (ball.z - depth) / 1.6);                   // (a step back covers more ground than it looks)
  const endPlay = () => { play = null; follow = 0; running = false; if (ball.held === "mouth") { ball.held = ""; ball.vx = ball.vy = ball.vz = 0; ball.still = false; } };
  S.ball = () => ({ ...ball, trail: undefined, play: play ? play.name : "", step: play ? play.i : -1, at: offset, depth, tug: !!tug });   // (for looking at from outside)

  // ---- what he does with it: a short list of steps, played one after another ----
  //   { go: x, z }       run there            { chase: true }   run after the ball until he has it (or it's been too long)
  //   { pose, ms, on }   hold a pose that long; `on` happens as it starts
  const side = () => (Math.abs(ball.x) < 1 ? (Math.random() < 0.5 ? -1 : 1) : -Math.sign(ball.x));   // the way with more room
  const beside = dir => () => clamp(ball.x - dir * 1.15, -reach(ball.z), reach(ball.z));           // standing so that `dir` is the way the ball will go
  const atBall = () => ball.z, home = { go: 0, z: 0, speed: 3.5 };
  const crouch = { squat: 0.72, head: 14, la: 58, ra: 58, mouth: 1 }, joy = [{ la: 150, ra: 150, hop: 0.45, mouth: 1 }, { la: 120, ra: 120, mouth: 0.8 }];
  const putDown = () => [{ pose: { squat: 0.85, head: 16, la: 50, ra: 50, mouth: 1 }, ms: 380 },
    { pose: { squat: 0.6, head: 10, mouth: 0.6 }, ms: 160, on: () => { const d = offset > 0.5 ? -1 : offset < -0.5 ? 1 : Math.random() < 0.5 ? -1 : 1; Object.assign(ball, { held: "", vx: d * 2.2, vy: 0, vz: 0, still: false, freeAt: 0 }); } }];   // (it rolls clear of his feet)
  const carryHome = () => [{ go: 0, z: 0, speed: 6, carry: true }, ...putDown()];
  const pleased = () => [...[0, 1, 0, 1].map(i => ({ pose: joy[i], ms: 170 })), { pose: { ...sat, la: 30, ra: 30, head: -5, mouth: 0.7 }, ms: 1300, watch: true }];
  const retrieve = () => [{ chase: true }, ...carryHome(), ...pleased()];
  const PLAYS = {
    fetch: retrieve,
    come: () => [{ go: 0, z: 0, speed: 6.5 }, { pose: { la: 46, ra: 46, hop: 0.25, mouth: 0.8 }, ms: 180 }, { pose: { ...sat, la: 30, ra: 30, head: -6, mouth: 0.7 }, ms: 1400 }],
    bring: () => [{ chase: true }, ...carryHome(), ...[0, 1].map(i => ({ pose: joy[i], ms: 170 })), { pose: { squat: 0.5, la: 60, lf: 110, ra: 60, rf: 110, head: -10, mouth: 0.8 }, ms: 2400 }],   // "throw it?"
    // he won the tug of war: a shake of it, then it's brought to the middle and put down
    won: () => [...rep(4, { pose: { headX: -1, head: 10, hop: 0.15, mouth: 0.8, la: 44, ra: 44 }, ms: 110 }, { pose: { headX: 1, head: -10, mouth: 0.8, la: 44, ra: 44 }, ms: 110 }), ...carryHome(), ...pleased()],
    nudge: () => { const d = side(); return [{ go: beside(d), z: atBall, speed: 4 }, { pose: { ...crouch, lean: d * 6 }, ms: 320 },
      { pose: { squat: 0.6, head: 10, lean: d * 9 }, ms: 140, on: () => Object.assign(ball, { vx: d * between(5, 8), vy: 1.5, still: false }) },
      { chase: true, pounce: true, max: 4000 }, { pose: { squat: 0.8, la: 72, ra: 72, head: 12, mouth: 0.6 }, ms: 900, on: () => { ball.vx = ball.vz = 0; } }, home]; },
    kick: () => { const d = side(), k = d > 0 ? "r" : "l"; return [{ go: beside(d), z: atBall, speed: 4 }, { pose: { [k + "l"]: -24, la: 50, ra: 50 }, ms: 200 },
      { pose: { [k + "fl"]: 0.85, [k + "l"]: 34, la: 70, ra: 40, lean: -d * 4, hop: 0.12 }, ms: 220, on: () => Object.assign(ball, { vx: d * between(3, 8), vy: between(9, 13), vz: between(3, 13), still: false }) },
      { pose: { head: -6, la: 40, ra: 40, mouth: 0.6 }, ms: 1500, watch: true }, ...(Math.random() < 0.7 ? retrieve() : [home])]; },
    toss: () => [{ chase: true }, { go: 0, z: 0, speed: 5, carry: true }, { pose: { head: 6, mouth: 0.6 }, ms: 350 },
      { pose: { head: -18, hop: 0.35, la: 70, ra: 70, mouth: 1 }, ms: 200, on: () => Object.assign(ball, { held: "", vx: between(-1.2, 1.2), vy: between(15, 18), vz: 0, still: false, freeAt: 0 }) },
      ...retrieve()],
    pounce: () => { const d = Math.sign(ball.x - offset) || 1; return [{ go: () => clamp(ball.x - d * 2.3, -reach(ball.z), reach(ball.z)), z: atBall, speed: 3.5 },
      ...rep(4, { pose: { squat: 0.62, lean: 5, head: 10, la: 64, ra: 64 }, ms: 130 }, { pose: { squat: 0.62, lean: -5, head: 10, la: 64, ra: 64 }, ms: 130 }),
      { go: () => clamp(ball.x, -reach(ball.z), reach(ball.z)), z: atBall, speed: 11, leap: true }, { pose: { squat: 0.55, la: 80, ra: 80 }, ms: 160, on: () => Object.assign(ball, { vx: (Math.random() < 0.5 ? -1 : 1) * between(6, 10), vy: between(3, 6), still: false }) },
      { pose: { la: 104, ra: 104, eyes: 1, head: -6, mouth: 0.8 }, ms: 600, watch: true }, { pose: { head: 8 }, ms: 900, watch: true }, home]; }
  };
  function startPlay(name, told = false) {
    if (!hasBall() || !canPlay() || !PLAYS[name] || ball.held === "finger" || ball.held === "tug") return false;
    if (gest && gest.name === "dog_stay" && !told) return false;          // told to stay: he stays, whatever the ball does, until he's told otherwise
    if (gest) endGest();
    let steps = PLAYS[name]();
    if (!/fetch|bring|won|toss|come/.test(name) && ball.z > 3) steps = [{ chase: true }, ...carryHome(), ...steps];   // (it's a long way off: he has it back here first)
    play = { name, steps, i: -1, t0: 0, pose: null }; slid = false; parked = false; nextStep(performance.now()); wake(1200);
    return true;
  }
  function nextStep(t) {
    if (!play) return;
    if (++play.i >= play.steps.length) return endPlay();
    const s = play.steps[play.i]; play.t0 = t; play.pose = s.pose || null;
    try { s.on && s.on(); } catch (e) { console.error(e); }
  }
  // a run across the floor, sideways and back: -> true once he's there
  function runTo(toX, toZ, speed, dt) {
    const dx = toX - offset, dz = toZ - depth, d = Math.hypot(dx, dz / 1.6), stepLen = speed * (hot() ? 0.5 : 1) * dt;
    if (d <= Math.max(0.12, stepLen)) { offset = toX; depth = toZ; return true; }
    offset += dx / d * stepLen; depth = Math.max(0, depth + dz / d * stepLen * 1.6);
    running = true; follow = Math.abs(dx) > 0.4 ? Math.sign(dx) : 0;
    return false;
  }
  // one frame of a game
  function playFrame(t, dt) {
    const s = play.steps[play.i];
    follow = 0; running = false;
    if (s.chase) {
      const near = awayFrom(), n = bmap?.nose, loose = t - ball.freeAt > 450;      // (a ball just let go of gets its throw before he gets it)
      if (ball.held === "mouth") return nextStep(t);
      // it comes down past his nose: he jumps and has it
      if (!s.pounce && loose && n && near < 0.9 && ball.vy < -2 && ball.y > n.y - 1.4 && ball.y < n.y + 1.2) { ball.held = "mouth"; play.steps.splice(play.i + 1, 0, { pose: { hop: 0.7, head: -12, mouth: 1, la: 120, ra: 120 }, ms: 220 }); return nextStep(t); }
      // or it's on the floor within reach: down he goes for it (in a corner he leans for it)
      if (loose && near < (Math.abs(offset) >= reach(depth) - 0.05 ? 2.1 : 1.3) && ball.y < 1.5 && Math.abs(ball.vy) < 5) {
        if (s.pounce) return nextStep(t);
        play.steps.splice(play.i + 1, 0, { pose: { ...crouch, lean: Math.sign(ball.x - offset) * (near > 1.3 ? 12 : 5) }, ms: 260 }, { pose: { squat: 0.4, head: 6, mouth: 0.6 }, ms: 120, on: () => { ball.held = "mouth"; } });
        return nextStep(t);
      }
      if (t - play.t0 > (s.max || 12000)) return s.pounce ? nextStep(t) : endPlay();        // (it got away from him)
      runTo(clamp(ball.x, -reach(ball.z), reach(ball.z)), clamp(ball.z, 0, DEEP), 7.5, dt);
      play.pose = running ? null : { head: ball.y > 5 ? -10 : 4, mouth: 0.6 };
    } else if (s.go != null) {
      const to = typeof s.go === "function" ? s.go() : s.go, z = typeof s.z === "function" ? s.z() : s.z || 0;
      if (runTo(to, clamp(z, 0, DEEP), s.speed || 5, dt)) return nextStep(t);
      if (t - play.t0 > 9000) return nextStep(t);
      play.pose = s.leap ? { hop: 0.9, la: 130, ra: 130, squat: 0.2, mouth: 1 } : null;
    } else if (t - play.t0 >= s.ms * (hot() ? 1.5 : 1)) return nextStep(t);
  }
  // the tug of war, a frame of it: he has the ball in his teeth and your finger has the other side
  function tugFrame(t, dt) {
    const n = bmap.nose || { x: offset, y: 8.5 }, ex = ball.fx - n.x, ey = ball.fy - n.y;
    if (Math.abs(ex) > 0.35) tug.dir = -Math.sign(ex);                        // he pulls away from the finger
    const heave = 0.25 + 0.5 * (0.5 + 0.5 * Math.sin((t - tug.t0) / 150));    // and heaves on it, again and again
    const want = clamp(ball.fx + tug.dir * heave - (n.x - offset), -reach(), reach());
    offset += clamp(want - offset, -9 * dt, 9 * dt); slid = false;            // he's pulled along, as fast as he can scrabble
    tug.up = clamp((ball.fy - 8.6) / 2.2, -1, 1);                             // up on his toes for it, or down on his haunches
    tug.far = Math.hypot(ex, ey) > 2.7 ? tug.far + dt : 0;
    if (tug.far > 0.09 || !canPlay()) {                                       // yanked away, or pulled where he can't follow: it comes out
      const d = Math.sign(ex) || 1; tug = null;
      Object.assign(ball, { held: "finger", x: ball.fx, y: ball.fy, grabAt: t, nearAt: 0 });
      if (canPlay()) { S.gesture(d > 0 ? "shove_r" : "shove_l"); if (gest) gest.idle = true; }
    }
  }
  // the ball itself, and whatever he's doing about it: called every frame. -> true while any of it is moving
  function ballFrame(t, falling) {
    const dt = Math.min(0.1, Math.max(0, (t - (lastPhys || t)) / 1000)); lastPhys = t;
    if (!bmap) return false;
    let live = false;
    if (play && (!canPlay() || gest)) endPlay();
    if (ball.held === "tug") { if (!tug) ball.held = "finger"; else { follow = 0; running = false; tugFrame(t, dt); return true; } }
    if (play) playFrame(t, dt);
    else {
      follow = 0; running = false;
      if (!parked && (depth > 0.01 || Math.abs(offset) > reach() + 0.05)) { if (canPlay() && !gest) runTo(clamp(offset, -reach(), reach()), 0, 6, dt); else depth = Math.max(0, depth - 12 * dt); live = true; }   // out there with nothing to do: back he comes
      else if (ball.held === "finger" && canPlay() && !gest) {
        // you have it. He keeps near it and watches, and doesn't take it; hold it to his mouth and he bites on.
        const n = bmap.nose, near = n ? Math.hypot(ball.x - n.x, ball.y - n.y) : 9;
        if (near < 1.25 && t - ball.grabAt > 350) { if (!ball.nearAt) ball.nearAt = t; else if (t - ball.nearAt > 180) { ball.held = "tug"; ball.fx = ball.x; ball.fy = ball.y; tug = { t0: t, dir: Math.sign(offset - ball.x) || 1, far: 0, up: 0 }; return true; } }
        else ball.nearAt = 0;
        const to = clamp(ball.x, -reach(), reach()), d = to - offset;
        if (Math.abs(d) > 2.4) { offset += Math.sign(d) * Math.min(Math.abs(d) - 2, 6 * (hot() ? 0.5 : 1) * dt); follow = Math.sign(d); running = true; slid = false; }
      }
    }
    if (ball.held === "finger") return true;
    if (ball.held === "mouth") { if (!play) { ball.held = ""; ball.still = false; } else { ball.vx = ball.vy = ball.vz = 0; return true; } }   // (nothing holds it in his mouth but a game)
    const k = scaleAt(ball.z), wall = wallX() / k;
    if (ball.still) { if (Math.abs(tiltNow) >= 6 && !falling && Math.abs(ball.x) < wall - 0.01) ball.still = false; else return live || !!play; }
    const G = 30, slope = Math.sin(rad(tiltNow));
    ball.vy = clamp(ball.vy - G * dt, -45, 45); ball.vx = clamp(ball.vx, -45, 45);
    ball.x += ball.vx * dt; ball.y += ball.vy * dt; ball.z += ball.vz * dt;
    if (ball.y <= BR) { ball.y = BR; if (ball.vy < -3.5) { ball.vy = -ball.vy * 0.6; ball.vx *= 0.88; ball.vz *= 0.88; } else ball.vy = 0; }   // the floor
    const top = (bmap.ground / bmap.u - HORIZON * (1 - k)) / k - BR; if (ball.y > top && ball.vy > 0 && ball.z < 1) { ball.y = top; ball.vy = -ball.vy * 0.55; }   // the top of the screen (only up at the glass)
    const down = ball.y <= BR && ball.vy === 0;
    if (down) { const f = Math.exp(-1.4 * dt); ball.vx = (ball.vx + G * 0.45 * slope * dt) * f; ball.vz *= f; }                // it rolls downhill, and slows by itself
    if (Math.abs(ball.x) >= wall) {                                                                                           // the sides of the screen
      const into = Math.sign(ball.x) === Math.sign(slope) && Math.abs(slope) >= 0.1;                                          // (leaning on it, downhill: it settles there)
      ball.x = Math.sign(ball.x) * wall; ball.vx = Math.abs(ball.vx) < (down && into ? 2.2 : 0.6) ? 0 : -ball.vx * 0.68;
    }
    if (ball.z <= 0 && ball.vz <= 0) { ball.z = 0; ball.vz = Math.abs(ball.vz) < 0.8 ? 0 : -ball.vz * 0.5; }                    // the glass
    if (ball.z >= DEEP && ball.vz > 0) { ball.z = DEEP; ball.vz = -ball.vz * 0.35; }                                           // as far back as the floor goes
    ball.spin += ball.vx * dt / BR;
    if (down && Math.abs(ball.vx) < 0.15 && Math.abs(ball.vz) < 0.15 && (Math.abs(slope) < 0.1 || Math.abs(ball.x) >= wall - 0.01)) { ball.vx = ball.vz = 0; ball.still = true; }
    return true;
  }
  // his pose, as far as the ball has a say: a game's pose, running, tugging, and his eyes on it
  function ballPose() {
    const t = performance.now(), ph = Math.floor(t / 150) % 2;
    if (ball.held === "tug" && tug) {
      const q = Math.floor(t / 110) % 2, up = tug.up || 0;
      Object.assign(goal, { lean: tug.dir * 10, la: 36, lf: 34, ra: 36, rf: 34, mouth: 0.8, eyes: 0, headX: -tug.dir * 0.5, head: q ? 8 : -8, squat: up < 0 ? 0.15 + Math.min(0.75, -up * 0.75) : 0.22 * (1 - up), hop: up > 0 ? up * 0.5 : 0, [q ? "lfl" : "rfl"]: 0.22 });
      return;
    }
    if (play && play.pose) Object.assign(goal, play.pose);
    if (running) Object.assign(goal, { headX: follow, [ph ? "lfl" : "rfl"]: 0.5, la: ph ? 44 : 4, ra: ph ? 4 : 44, lean: follow * 4, hop: 0.08, mouth: 0.6 }, play?.steps[play.i]?.leap ? play.pose : {});
    if (ball.held === "mouth") goal.mouth = Math.max(goal.mouth || 0, 0.7);
    const watching = ball.held === "finger" || (!ball.still && !ball.held) || play?.steps[play.i]?.watch;
    if (!watching || running) return;
    const d = ball.x - offset, up = ball.y - (bmap?.nose?.y || 6);
    goal.headX = clamp(Math.round(d / 2.4 * 2) / 2, -1, 1); goal.eyeX = clamp(Math.round(d / 4 * 4) / 4, -1, 1); goal.eyeY = up > 1.5 ? -1 : up < -3 ? 1 : 0;
    if (up > 2.5) goal.head = Math.min(goal.head || 0, -9);
    if (ball.held === "finger" && !play) Object.assign(goal, { squat: 0.14, la: 52, ra: 52, mouth: 0.7, bob: 1 });        // "throw it!"
  }
  // The ball, painted. Where it is on the screen is noted, for a finger. (`at`: a place on the screen to paint it
  // instead of where its own x, y, z put it: in his mouth.)
  function paintBall(FM, LW, ground, u, AV, INK, THICK, at = null) {
    const k = at ? at.k : scaleAt(ball.z), gy = ground - HORIZON * u * (1 - k), r = BR * u * k;
    const bx = at ? at.x : LW / 2 + ball.x * u * k, by = at ? at.y : gy - ball.y * u * k;
    ctx.save(); ctx.setTransform(FM);
    if (AV && !at) { const h = clamp(1 - (ball.y - BR) / 9, 0.3, 1); ctx.fillStyle = "rgba(70,84,110,0.3)"; ctx.beginPath(); ctx.ellipse(bx, gy + u * 0.1 * k, r * 1.05 * h, r * 0.3 * h, 0, 0, TAU); ctx.fill(); }
    ctx.translate(bx, by); ctx.rotate(ball.spin);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU);
    if (AV) { const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r); g.addColorStop(0, "#eef77a"); g.addColorStop(0.6, "#c4dc34"); g.addColorStop(1, "#7f9a14"); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = "#3d4a0a"; ctx.lineWidth = u * 0.07 * k; ctx.stroke(); ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = u * 0.07 * k; }
    else { ctx.fillStyle = "#000"; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = Math.max(0.7, THICK * k); ctx.stroke(); }
    ctx.beginPath(); ctx.arc(-r * 1.05, 0, r * 0.95, -0.72, 0.72); ctx.stroke(); ctx.beginPath(); ctx.arc(r * 1.05, 0, r * 0.95, Math.PI - 0.72, Math.PI + 0.72); ctx.stroke();   // its seam
    ctx.restore(); ctx.strokeStyle = ctx.fillStyle = INK; ctx.lineWidth = THICK;
    const m = FM; S.ballAt = { x: (m.a * bx + m.c * by + m.e) / dpr + offX, y: (m.b * bx + m.d * by + m.f) / dpr + offY, r: r * Math.hypot(m.a, m.b) / dpr };
  }
  // after he's drawn: where his nose and mouth ended up (for catching, carrying and tugging), and the ball, if it
  // wasn't behind him
  function ballAfter(FM, LW, ground, u, parts, AV, INK, THICK, drawn) {
    const inv = FM.inverse(), px = (cx, cy) => new DOMPoint((cx - offX) * dpr, (cy - offY) * dpr).matrixTransform(inv);
    // a place on the screen, as a place on his floor at distance z (a finger is always at the glass)
    const toU = (cx, cy, z = 0) => { const p = px(cx, cy), k = scaleAt(z); return { x: (p.x - LW / 2) / (u * k), y: (ground - HORIZON * u * (1 - k) - p.y) / (u * k) }; };
    const nose = parts.find(p => p.n === "nose") || parts.find(p => p.n === "mouth"), mouth = parts.find(p => p.n === "mouth");
    bmap = { inv, LW, ground, u, toU, nose: nose ? toU(nose.x, nose.y, zDog) : null };
    if ((ball.held === "mouth" || ball.held === "tug") && mouth) {
      const p = px(mouth.x, mouth.y), k = scaleAt(zDog), w = toU(mouth.x, mouth.y, zDog);
      Object.assign(ball, { x: w.x, y: Math.max(BR, w.y - 0.15), z: zDog });
      return paintBall(FM, LW, ground, u, AV, INK, THICK, { x: p.x, y: p.y + BR * u * k * 0.25, k });
    }
    if (!drawn) paintBall(FM, LW, ground, u, AV, INK, THICK);
  }
  // ---- a finger on it (face.js asks, before it treats a touch as a touch on him) ----
  // (a fingertip is wide and lands a little off what it's aimed at, so a finger gets more room round the ball than a mouse does)
  S.ballGrab = (x, y, finger = false) => {
    const b = S.ballAt; if (!hasBall() || !b || !bmap || fl.from !== fl.to || ball.held === "finger" || ball.held === "tug") return false;
    const d = Math.hypot(x - b.x, y - b.y); if (d > (finger ? Math.max(b.r + 26, 44) : Math.max(b.r + 14, 28))) return false;
    if (d > b.r + (finger ? 14 : 2) && ball.held !== "mouth" && S.zoneAt(x, y)) return false;     // (beside the ball but on his foot: that's his foot)
    const p = bmap.toU(x, y), t = performance.now(), his = ball.held === "mouth" && depth < 0.3 && canPlay();
    play = null; follow = 0; running = false;
    if (his) { Object.assign(ball, { held: "tug", fx: p.x, fy: p.y, trail: [[t, p.x, p.y]] }); tug = { t0: t, dir: Math.sign(offset - p.x) || 1, far: 0, up: 0 }; }   // it's in his mouth: he doesn't just hand it over
    else Object.assign(ball, { held: "finger", x: p.x, y: Math.max(BR, p.y), z: 0, vx: 0, vy: 0, vz: 0, still: false, grabAt: t, nearAt: 0, trail: [[t, p.x, p.y]] });
    lastPhys = 0; wake(800);
    return true;
  };
  S.ballDrag = (x, y) => {
    if ((ball.held !== "finger" && ball.held !== "tug") || !bmap) return;
    const p = bmap.toU(x, y), t = performance.now(), wall = wallX();
    const fx = clamp(p.x, -wall, wall), fy = clamp(p.y, BR, bmap.ground / bmap.u - BR);
    if (ball.held === "tug") { ball.fx = fx; ball.fy = fy; } else { ball.x = fx; ball.y = fy; ball.z = 0; }
    ball.trail.push([t, fx, fy]); while (ball.trail.length > 2 && t - ball.trail[0][0] > 110) ball.trail.shift();
    wake(600);
  };
  S.ballDrop = () => {
    const t = performance.now();
    if (ball.held === "tug") { tug = null; ball.held = "mouth"; ball.trail = []; lastPhys = 0; wake(1500); if (!startPlay("won")) ball.held = ""; return; }   // you let go: it's his
    if (ball.held !== "finger") return;
    const tr = ball.trail, a = tr[0], b = tr[tr.length - 1], dt = (b[0] - a[0]) / 1000;
    const moving = dt > 0.015 && t - b[0] < 90;            // (a finger that stopped before it lifted just lets go)
    let vx = moving ? clamp((b[1] - a[1]) / dt, -40, 40) : 0, vy = moving ? clamp((b[2] - a[2]) / dt, -40, 40) : 0, vz = 0;
    if (vy > 5) { vz = vy * 0.9; vy = vy * 0.42 + 3; vx *= 0.7; }     // flicked up the screen: that's away from you, into the background
    Object.assign(ball, { held: "", still: false, vx, vy, vz, z: 0, trail: [], freeAt: t });
    lastPhys = 0; wake(1500);
    if (Math.hypot(vx, vy, vz) > 5 || Math.abs(ball.x - offset) > 2.2 || ball.y > 3.5) startPlay("fetch");
  };
  // "fetch", "play ball": thrown for him, out into the background
  S.throwBall = () => {
    if (!hasBall() || ball.held === "finger" || ball.held === "tug") return false;
    if (play) endPlay();
    if (!ball.held && (ball.z > 3 || !ball.still)) return startPlay("fetch", true) || true;          // it's already out there (or on its way): he's being sent for it
    const d = Math.random() < 0.5 ? -1 : 1;
    Object.assign(ball, { held: "", x: clamp(offset + d * 1.5, -wallX(), wallX()), y: 4.5, z: 0, vx: d * between(0.5, 3.5), vy: between(9, 12), vz: between(13, 21), still: false, freeAt: performance.now() }); lastPhys = 0; wake(1500);
    return startPlay("fetch", true) || true;
  };

  let joltAt = 0, joltN = 0, ringAt = 0, wasHeard = false, drawnFlash = false, overlayOn = 0;
  function frame() {
    const t = performance.now();
    if (document.hidden || window.Dark?.on || window.Car?.driving) return next(1500);   // nobody can see her (dark, or the drive screen is open): draw nothing
    sense(t);
    const falling = fl.from !== fl.to;
    if (gest && gest.idle && (st.talking || st.thinking)) endGest();      // she drops what she was doing when there's something to say
    if ((steer || steerZ) && gest && gest.idle) endGest();                 // being walked somewhere: she stops what she was doing
    if ((steer || steerZ) && !gest && !falling) {
      slid = false; if (steerZ) { depth = clamp(depth - steerZ * 0.5, 0, DEEP); parked = depth > 0; }                 // away from the glass, or back to it
      const f0 = frameOf(fl.to), lim = Math.max(0, f0.LW / (2 * f0.u) - 1.8) / scaleAt(depth); offset = clamp(offset + steer * 0.2, -lim, lim); activeUntil = Math.max(activeUntil, t + 300); lastBusy = t;
    }
    else if (!falling && !steer && Math.abs(tiltNow) >= 16) {                          // downhill she goes
      if (gest && gest.idle) endGest();
      const f0 = frameOf(fl.to), lim = Math.max(0, f0.LW / (2 * f0.u) - 1.8), a = Math.abs(tiltNow), was = atWall;
      offset = clamp(offset + Math.sign(tiltNow) * (a >= 38 ? 0.5 : a >= 26 ? 0.2 : 0.045), -lim, lim); slid = true;
      atWall = Math.abs(offset) >= lim - 0.01 && Math.sign(offset) === Math.sign(tiltNow);
      if (atWall && !was && a >= 26 && !gest) { S.gesture("thud"); if (gest) gest.idle = true; }
      if (!atWall) activeUntil = Math.max(activeUntil, t + 300);
      lastBusy = t;
    }
    else if (gest && offset && !gest.stay && !held) offset = Math.abs(offset) < 0.05 ? 0 : offset * 0.7;     // (her own pastimes happen in the middle, where their props are)
    else if (offset && slid && !steer && !falling) { offset = Math.abs(offset) < 0.14 ? 0 : offset - Math.sign(offset) * 0.14; if (!offset) slid = false; activeUntil = Math.max(activeUntil, t + 300); lastBusy = t; }   // level again: back to the middle, a step at a time
    if (gest && depth > 0 && !play) { depth = depth < 0.05 ? 0 : depth * 0.75; parked = false; }   // (and at the front)
    if (!depth) parked = false;
    { const out = zDog > 0.3 || depth > 0.3 || (hasBall() && ball.z > 0.6), now = out ? 1 : 0, dtf = Math.min(0.1, (t - (floorAt || t)) / 1000); floorAt = t;      // the floor's lines come and go with it
      if (floorShow !== now) { floorShow = Math.abs(now - floorShow) < 0.04 ? now : floorShow + (now - floorShow) * Math.min(1, 5 * dtf); activeUntil = Math.max(activeUntil, t + 200); } }
    if (Math.abs(tiltNow) < 16) atWall = false;
    if (gest && t >= gest.until) { if (++gest.i >= gest.frames.length) endGest(); else { const ms = gest.frames[gest.i][0] * 1000 * (gest.slow || 1); gest.until = gest.beat ? onBeat(t, ms) : t + ms; } }
    ballLive = hasBall() ? ballFrame(t, falling) : (play = null, false);
    // Left standing, she finds something to do: a few seconds' pause, then the next thing. A warm phone gets longer
    // pauses; a hot one only the small things, and rarely.
    // A show effect on her face (Face.effect) goes on with her body for as long as it lasts: a dance, again and again.
    if (fx.effect && t > fx.effectUntil) fx.effect = "";
    if (fx.effect && !falling && !held && !fx.asleep && (!gest || (gest.idle && !gest.fx)) && !st.talking) {
      const g = EFFECT_GEST[fx.effect]?.(); if (g && (GEST[g] || ACTS[g])) { if (play) endPlay(); S.gesture(g); if (gest) { gest.idle = true; gest.fx = true; } }
    }
    // Asleep: nothing to do but sleep. A word from him half wakes her (and a touch: S.touched).
    if (fx.asleep && st.listening && !wasHeard) wakeSleepy();
    wasHeard = st.listening;
    if (gest || st.talking || st.thinking || falling || ballLive || fx.asleep) lastBusy = t;
    // Charging: every so often she does her charging thing (each personality has its own; anyone without one sits
    // down with the cable), pastimes or no pastimes, and between times the usual ones.
    else if (fx.charging && t - fx.chargeAt > 25000 && t - lastBusy > 1500 && !st.listening && !held) {
      lastBusy = t; fx.chargeAt = t;
      const cn = "charge_" + kindName(); S.gesture((GEST[cn] || ACTS[cn]?.frames) ? cn : "charge_sit"); if (gest) gest.idle = true;
    }
    else if (t - lastBusy > idleGap && !st.listening && !(typeof settings !== "undefined" && settings.lightIdle === false)) {
      lastBusy = t; idleGap = nextGap();
      S.idle("");                                          // (what she picks leans to the calm ones when hot or alone: weightOf)
    }
    else if (aloneGap && (t - lastBusy) > 1000 && !alone()) { aloneGap = false; idleGap /= 6; }   // someone's back: don't make them wait out the long gap
    // the phone got a knock or a shake: she loses her footing for a moment
    // (a nudge sends her a step that way; a hard one sits her down; shaken again and again, she's dizzy)
    if (S.jolt && t - joltAt > 1400 && (!gest || gest.idle) && !falling) {
      joltN = t - joltAt < 5000 ? joltN + 1 : 1; joltAt = t;
      S.gesture(S.joltBig > 15 ? "knocked" : joltN >= 3 ? "dizzy" : S.joltDir < 0 ? "shove_l" : S.joltDir > 0 ? "shove_r" : "stumble");
      if (joltN >= 3) joltN = 0;
      if (gest) gest.idle = true;
    }
    if (S.jolt && hasBall() && !ball.held && t - ballJoltAt > 500) { ballJoltAt = t; ball.vy = Math.max(ball.vy, 6 + Math.min(10, (S.joltBig || 6) * 0.5)); ball.vx += (S.joltDir || (Math.random() - 0.5) * 2) * 4; ball.still = false; }   // (a knock makes it jump)
    S.jolt = false; S.joltBig = 0;
    if (window.Quick?.ringing && (!gest || gest.idle) && !falling && t - ringAt > 2000) { ringAt = t; S.gesture("alarm"); if (gest) gest.idle = true; }
    if (t >= blinkNext) { blinkAt = t; blinkLen = Math.random() < 0.25 ? 420 : 130; blinkNext = t + 2200 + Math.random() * 3800; wake(260); }
    if (fx.blink2 && t >= fx.blink2) { blinkAt = t; blinkLen = 130; fx.blink2 = 0; wake(260); }       // (the second of a double blink)
    target();
    let moving = false;
    let body = false;                                      // (her eyes and head turning alone don't need twelve frames a second)
    const ease = KINDS[kindName()].ease;
    for (const k in goal) { const d = goal[k] - cur[k]; if (Math.abs(d) > 0.02) { cur[k] += d * (k === "eyeX" || k === "eyeY" ? 0.6 : ease); moving = true; if (k !== "eyeX" && k !== "eyeY" && k !== "headX") body = true; } else cur[k] = goal[k]; }
    st.kick *= 0.62;
    const lively = moving || gest || falling || ballLive || st.talking || st.thinking || cur.bob > 0.01 || t < activeUntil || !!fx.effect || (fx.hl && t < fx.hl.until) || fx.flash !== drawnFlash;
    S.busy = moving ? "moving" : gest ? "gesture" : st.talking ? "talking" : st.thinking ? "thinking" : cur.bob > 0.01 ? "bouncing" : t < activeUntil ? "woken" : "";
    // (what's drawn about her face and over her: tears, steam, z's, sparkles and the rest want a few frames a second, not twelve)
    const due = lively || st.listening ? true : t - lastDraw > (overlayOn || 1800);
    if (due) draw(t);
    const eyesOnly = moving && !body && !gest && !falling && !st.talking && !st.thinking && cur.bob <= 0.01 && t >= activeUntil;
    // her own pastimes are drawn only as often as each needs (a nap twice a second, juggling eleven times), and less on a warm phone
    const own = gest && gest.idle && !st.talking && !st.thinking && !falling ? Math.round(gest.ms * (warm() ? 1.3 : 1)) : 0;
    next(ballLive && !hot() ? 40 : eyesOnly ? 180 : own ? own : lively ? 80 : st.listening ? 220 : overlayOn === 240 ? 240 : 320);   // (a ball in the air wants more frames than a pose does)          // 12 a second in motion, otherwise a slow heartbeat (which also notices the phone being turned)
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
    dot.onclick = () => { if (S.skin === "avatar") return; const show = !document.body.classList.contains("stick-ui"); document.body.classList.toggle("stick-ui", show); settings.lightUi = show; saveSettings(); };
    face.parentNode.appendChild(dot);
    addEventListener("resize", () => { if (S.on) { size(); wake(200); } });
  }
  let realPause = null, wantPaused = false;
  // Two looks. "stick": the hairline figure on black (light mode). "avatar": what each personality looks like in
  // colour. For Gus, Sparky and Robot that's this file's figure drawn as their own body. For Nessari it's her full
  // face, so for her this figure switches off and face.js draws.
  const hasFace = () => kindName() === "woman";
  S.look = () => S.on && S.skin === "stick" ? "stick" : "avatar";
  // what the settings ask for: light mode, or else the avatar
  S.wanted = () => typeof settings !== "undefined" && settings.light ? "stick" : "avatar";
  S.show = (look, why = "") => {
    if (look !== "stick") look = "avatar";                  // ("face mode" and "avatar mode" are the same thing)
    const face = look === "avatar" && hasFace(), on = !face, skin = look === "avatar" ? "avatar" : "stick";
    if (on === S.on && (!on || skin === S.skin)) return look === "stick" ? "You're already the stick figure." : face ? "Your face is already showing." : "You're already in your colour body.";
    ensureCanvas(); S.skin = skin;
    document.body.classList.toggle("avatar", on && skin === "avatar");
    if (on === S.on) {                                      // from one figure to the other: the same engine, drawn differently
      document.body.classList.toggle("stick-ui", skin === "avatar" || (typeof settings !== "undefined" && !!settings.lightUi));
      wake(700);
    } else run(on);
    try { logEvent("auto", { detail: (look === "stick" ? "light mode: stick figure" : face ? "her avatar: her full face" : "avatar: its own body, in colour") + (why ? " (" + why + ")" : "") }); } catch {}
    try { window.Behaviors?.did?.("look:" + (look === "stick" ? "stick figure" : face ? "just your face" : "your colour figure"), why); } catch {}
    return look === "stick" ? "You're a stick figure now: a white figure on a black screen, much less work for the phone. Everything else about you is the same."
      : face ? "Your face is back." : "You're in your own body now, in colour.";
  };
  // (what everything else calls: true is light mode, false is whatever she looks like outside it)
  S.set = (on, why = "") => S.show(on ? "stick" : "avatar", why);
  function run(on) {
    S.on = on;
    document.body.classList.toggle("stick", on);
    document.body.classList.toggle("stick-ui", on && (S.skin === "avatar" || (typeof settings !== "undefined" && !!settings.lightUi)));
    cv.style.display = on ? "block" : "none";
    if (on) {
      size();
      try { st.mood = (typeof mood !== "undefined" && mood) || st.mood; st.talking = typeof talking !== "undefined" && talking; } catch {}
      realPause?.(true);                                    // the full face stops drawing altogether
      Object.assign(cur, REST, { headX: 0, tilt: 0 }); lastBusy = performance.now(); wake(600);
    } else { clearTimeout(timer); timer = null; realPause?.(wantPaused); window.Face?.poke?.(); }
  }
  // her power care calls this: stick figure while the phone is hot, her face again once it has cooled
  let autoOn = false;
  S.auto = hot => {
    const allowed = typeof settings === "undefined" || settings.autoLight !== false;
    if (hot && allowed && S.look() !== "stick") { autoOn = true; S.show("stick", "the phone is hot"); }   // (from her face or from a colour body)
    else if (!hot && autoOn) { autoOn = false; if (S.wanted() !== "stick") S.show(S.wanted(), "the phone has cooled"); }
  };

  // ---------- listening in on the face and the hands ----------
  // A look her face holds for a moment (Face.prim.hold: the face's own numbers), as near as the figure gets: brows
  // up, down, knit, or one up; lids part way down or eyes wide; a blush.
  let primAt = 0;
  function holdLook(p, ms) {
    if (!S.on) return;
    const t = performance.now(), n = k => +p[k] || 0, a = n("browAsym");
    if (n("blush") > 0.3) fx.blushUntil = Math.max(fx.blushUntil, t + ms);
    if (p.open != null && n("open") < 0.5) { fx.lid = n("open") < 0.08 ? 1 : clamp(0.5 - n("open") * 0.6, 0.15, 0.48); fx.lidUntil = t + ms; }
    else if (n("open") > 0.92 && n("browY") < -0.5 && !gest) { S.gesture("wide"); if (gest) gest.idle = true; return; }
    if (n("browA") > 0.4) browMoment(-0.25, -0.25, Math.min(1.1, n("browA") * 1.2), ms);
    else if (n("browA") < -0.4) browMoment(0.25, 0.25, -0.9, ms);
    else if (Math.abs(a) > 0.25) browMoment(a < 0 ? -a * 1.1 : -0.1, a > 0 ? a * 1.1 : -0.1, 0.1, ms);
    else if (n("browY") < -0.3) browMoment(-n("browY") * 0.9, -n("browY") * 0.9, 0, ms);
    else if (n("browY") > 0.3) browMoment(-0.25, -0.25, 0.4, ms);
    wake(Math.min(ms, 3000) + 200);
  }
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
    wrap(F, "gesture", name => { const m = AS.find(([re]) => re.test(String(name))); if (m) S.gesture(m[1]); });
    // the show effects, the flash (morse, the reaction game) and a lit-up spot (Simon) are shown by the figure too
    wrap(F, "effect", (name, seconds) => S.effect(name, seconds));
    wrap(F, "flash", on => { if (!!on !== fx.flash) { fx.flash = !!on; wake(on ? 400 : 200); } });
    wrap(F, "highlightZone", (zone, ms = 500, hue = 50) => { fx.hl = { zone: String(zone || ""), until: performance.now() + ms, hue: +hue || 0 }; wake(ms + 150); });
    // and the face's own small primitives (behaviors.js): a yawn, a breath let out, a shiver, a held look, the beat
    const Pm = F.prim;
    if (Pm) {
      const free = (gap = 4000) => { const t = performance.now(); if (!S.on || fx.asleep || (gest && !gest.idle) || held || t - primAt < gap) return false; primAt = t; return true; };
      wrap(Pm, "yawn", () => { if (free(6000)) { S.gesture("yawn"); if (gest) gest.idle = true; } });
      wrap(Pm, "puff", () => { if (free()) { S.gesture("exhale"); if (gest) gest.idle = true; } });
      wrap(Pm, "tremble", (amount = 1) => { if (amount >= 0.5 && free(2500)) { S.gesture("tremble"); if (gest) gest.idle = true; } });
      wrap(Pm, "hold", (props, ms = 1000) => holdLook(props || {}, +ms || 1000));
      wrap(Pm, "squint", (l = 1, r = 1, ms = 1200) => { const v = Math.min(+l, +r); if (S.on && v < 0.8) { fx.lid = v < 0.1 ? 1 : clamp(0.5 - v * 0.45, 0.15, 0.48); fx.lidUntil = performance.now() + (+ms || 1200); wake(300); } });
      wrap(Pm, "beat", (bpm, t0) => { fx.beat = bpm ? { bpm: +bpm, t0: t0 ?? performance.now() } : null; });
      try { const b = Pm.state?.().beat; if (b) fx.beat = b; } catch {}
    }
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
  const ASKED = [[/robot/, "robot_dance"], [/tail/, "chase_tail"], [/cane|fist/, "grumble"], [/recharge/, "recharge"], [/scan/, "scan"], [/beg/, "beg"], [/cartwheel/, "cartwheel"], [/twirl|spin/, "twirl"], [/stretch/, "stretch"], [/nap|sleep/, "nap"], [/sit( down)?|take a seat/, "sit"], [/jumping jacks?/, "jacks"], [/jump rope|skip/, "jump_rope"], [/pace|walk around|go for a walk/, "pace"], [/yawn/, "yawn"], [/dance/, "dance"],
    [/lipstick|lip ?gloss/, "lipstick"], [/mascara/, "mascara"], [/blush/, "blush"], [/powder/, "powder"], [/eye ?liner/, "eyeliner"], [/mirror/, "mirror"],
    [/brush (your )?hair|hair ?brush/, "hairbrush"], [/perfume/, "perfume"], [/nails|nail polish/, "nails"], [/pony ?tail|tie (up )?your hair|hair up/, "ponytail"], [/earrings?/, "earrings"],
    [/stand on one (leg|foot)|flamingo/, "flamingo"], [/juggl/, "juggle"], [/dribble|bounce (a|the) ball/, "dribble"], [/balloon/, "balloon"], [/hula/, "hula"], [/read/, "read"], [/kick/, "kickball"], [/bubble/, "bubblegum"], [/heart/, "draw_heart"],
    [/yo-?yo/, "yoyo"], [/handstand/, "handstand"], [/skate/, "skate"], [/umbrella/, "umbrella"], [/coffee/, "coffee"], [/cat|kitty/, "cat"], [/plane/, "plane"], [/hum|whistle|sing to yourself/, "hum"]];
  // (the others' own: their pets and pastimes; after hers, so hers win a tie; S.moveName only offers each to its own kind)
  ASKED.push([/water (?:herbert|the cactus|your cactus)/, "herbert_water"], [/talk to herbert|tell herbert/, "herbert_talk"], [/turn herbert|herbert to the light/, "herbert_turn"], [/crossword/, "crossword"], [/whittl/, "whittle"], [/radio/, "radio"],
    [/(?:polish|clean) (?:your )?glasses/, "glasses_polish"], [/comb (?:your )?moustache|moustache/, "moustache_comb"], [/newspaper|the paper/, "newspaper_shake"], [/crack (?:your )?knees?/, "knee_crack"],
    [/bury (?:the |your )?bone/, "stash_bury"], [/squeak|duck/, "stash_squeak"], [/stash|toys/, "stash_dig"], [/\bdig\b/, "dig"], [/zoomies|run around/, "zoomies"], [/howl/, "howl"], [/sniff/, "sniff"],
    [/unit ?2|drone/, "unit2_chase"], [/chess/, "chess"], [/poem|poetry/, "binary_poem"], [/screws/, "screw_sort"], [/polish (?:your )?chrome|shine/, "chrome_polish"], [/antenna|aerial/, "antenna_tune"], [/defrag/, "defrag"]);
  const trick = g => () => { S.gesture(g); return ""; };
  const TRICKS = [
    [/^(?:sit|sit down|sit up|park it)$/, trick("dog_sit")], [/^(?:stay|sit and stay|sit stay|stay there|don'?t move)$/, trick("dog_stay")],
    [/^(?:(?:lie|lay|get) down|down)$/, trick("dog_down")], [/^roll ?over|^do a roll$/, trick("dog_roll")], [/^(?:play dead|bang|bang bang|dead dog|you'?re dead)$/, trick("dog_dead")],
    [/^(?:shake|shake hands|shake a paw|paw|(?:give|gimme) (?:me )?(?:your |a )?paw|(?:give|gimme) (?:me )?(?:your |the )?hand)$/, trick("dog_paw")], [/^(?:high five|(?:give|gimme) (?:me )?(?:a )?(?:high )?five|up top)$/, trick("dog_five")],
    [/^(?:speak|bark|use your voice)$/, () => { S.gesture("dog_speak"); return "Woof! Woof! Woof!"; }], [/^(?:beg|say please|sit pretty)$/, trick("beg")],
    [/^(?:spin|turn around|twirl|spin around|circle)$/, trick("chase_tail")], [/^(?:jump|hop|jump up)$/, trick("dog_jump")],
    [/^(?:good (?:boy|girl|dog|puppy|pup)|who'?s a good (?:boy|girl|dog)|well done|that'?s a good (?:boy|girl|dog)|atta ?boy)$/, trick("dog_good")], [/^wag(?: your tail)?$/, trick("pant")],
    [/^(?:come|come here|here boy|heel|come back|c'?mere)$/, () => { if (gest) endGest(); parked = false; startPlay("come", true); return ""; }],
    [/^(?:drop it|drop|drop the ball|leave it|let go|give it(?: here| to me| back)?|release)$/, () => { if (tug) { tug = null; Object.assign(ball, { held: "finger", x: ball.fx, y: ball.fy, grabAt: performance.now(), nearAt: 0 }); } else if (ball.held === "mouth") endPlay(); else S.gesture("nod"); return ""; }]
  ];
  S.tricks = TRICKS.length;
  const quick = () => { if (!window.Quick) return;
    // the two looks, switched at once (no brain involved)
    Quick.before.push(async (text, low) => {
      if (window.Dark?.on) return null;                    // ("show your face" with the screen dark means: screen on)
      const pre = "(?:(?:go|switch|change)(?: back)? (?:to|into) |be (?:in )?|use |turn on |show (?:me )?|bring back )(?:your |the )?";
      const to = new RegExp("^(?:" + pre + ")?(?:light mode|stick(?: figure| man)? mode|stick figure)$").test(low) ? "stick"
        : /^(?:avatar(?: mode)?|(?:face|colou?r(?:ed)?|body|robot) mode)$/.test(low) || new RegExp("^" + pre + "(?:avatar|face|colou?r(?:ed)? body|robot body)(?: mode)?$").test(low) ? "avatar" : "";
      if (!to) return null;
      settings.light = to === "stick"; saveSettings(); const box = document.querySelector("#setLight"); if (box) box.checked = settings.light;
      const was = S.look(); S.show(to, "asked");
      return was === to ? (to === "stick" ? "Already in light mode." : "Already showing.") : to === "stick" ? "Light mode." : "Avatar.";
    });
    Quick.before.push(async (text, low) => {
      if (!hasBall() || !/^(?:(?:go )?fetch|(?:go )?get (?:the|your) ball|(?:let'?s )?play (?:ball|fetch|catch)|where(?:'?s| is) (?:the|your) ball|catch|(?:go )?get it|go get (?:it|the ball|your ball)|ok(?:ay)? go|go on)$/.test(low)) return null;
      return S.throwBall() ? "Ball!" : null;
    });
    // the puppy's tricks: the plain words you'd say to a dog
    Quick.before.push(async (text, low) => {
      if (!hasBall()) return null;
      const said = low.replace(/^(?:(?:can|could|will|would) you |please |now |ok(?:ay)?,? |and |sparky,? )+/, "").trim(), bare = said.replace(/(?:,? (?:boy|girl|buddy|pup|puppy|sparky|please|for me|now|again))+$/, "").trim();
      const hit = TRICKS.find(([re]) => re.test(said)) || TRICKS.find(([re]) => re.test(bare)); if (!hit) return null;      // ("good boy" is a thing to say; "sit, boy" is "sit")
      const out = hit[1](); wake(800);
      return out || ["Woof!", "Arf!", "Ruff!"][Math.floor(Math.random() * 3)];
    });
    Quick.after.push(async (text, low) => {
    const said = ["Watch.", "Fine.", "Here goes.", "Like this?"][Math.floor(Math.random() * 4)];
    // "stand on one foot", "can you wave", "lift your right foot", "take a bow": her body, no brain needed
    const plain = low.replace(/^(?:(?:can|could|will|would) you |please |now |ok(?:ay)?,? |hey,? |nessari,? |go ahead and )+/, "").replace(/(?:,? (?:please|for me|now|again))+$/, "").trim();
    if (/^(?:stand|balance|hop|lift|raise|wave|nod|shake your head|shrug|point|give (?:me )?a thumbs|thumbs|do (?:a |the )?(?:dance|salute|bow|facepalm|jumping jacks)|salute|take a bow|bow|dance|cheer|facepalm|cover your|jumping jacks|do your (?:make ?-?up|nails|hair|lipstick|mascara)|put on (?:your |some )?(?:lipstick|mascara|make ?-?up|perfume|earrings|blush|powder|eyeliner)|brush your hair|paint your nails|tie (?:up )?your hair|fix your (?:hair|make ?-?up)|check yourself|freshen up)\b/.test(plain) && plain.split(" ").length <= 7) {
      const n = S.moveName(plain); if (n) { await S.move(plain); return said; }
    }
    if (!S.on) return null;
    if (/^(?:do something|show me something|entertain me|do a trick|what can you do with your body|amuse me)$/.test(low)) { S.idle(); return said; }
    const m = low.match(/^(?:do (?:a |an |some |the |your )?|go |have a |give me a |show me (?:a |your )?|take a |play with (?:a |the |your )?|blow a |draw (?:me )?a |throw a |ride (?:a |your )?|pet (?:a |the |your )?|get (?:a |your )?|can you )?(cartwheel|twirl|spin|stretch|nap|sit down|sit|take a seat|jumping jacks?|jump rope|skip rope|pace|walk around|go for a walk|yawn|dance|little dance|stand on one (?:leg|foot)|flamingo|juggle|juggling|dribble|bounce (?:a|the) ball|balloon|hula(?: hoop)?|read(?: a book)?|kick (?:a|the) ball|kickball|bubble(?: ?gum)?|heart|yo-?yo|handstand|skateboard|skate|umbrella|coffee|cat|kitty|paper (?:air)?plane|hum|whistle|the robot|robot dance|chase your tail|shake your cane|shake your fist|recharge|scan the room|beg)(?: for me| around| trick)?$/);
    if (!m) return null;
    S.idle(ASKED.find(([re]) => re.test(m[1]))[1]); return said;
  }); };
  let started = false;
  // Things that happen around her, answered with her body and no words: a sound she's sure of, someone coming
  // into view, the internet going, Darkly's day.
  let didAt = 0;
  const does = (g, gap = 12000) => { const t = performance.now(); if (!S.on || (gest && !gest.idle) || fl.from !== fl.to || t - didAt < gap || !GEST[g]) return false; didAt = t; S.gesture(g); if (gest) gest.idle = true; return true; };
  const heardAt = {};
  S.heard = (what, score = 1, run = 1) => {
    if (score < 0.7) return;
    const k = kindName(), once = /knock|doorbell|glass|sneez|bang|slam|thunder|applause|clap|laugh/.test(what);
    if (once ? run !== 1 : run < 3) return;                // (a sound that goes on: only once she's heard it a few times running)
    if (!once) { const last = heardAt[what] || 0; if (performance.now() - last < 60000) return; heardAt[what] = performance.now(); }   // (once a minute, not only at exactly the third hearing)
    return does(/bang|slam|glass|thunder|alarm|siren/.test(what) ? (k === "woman" ? (/thunder/.test(what) ? "look_up" : "frown") : "cover") : /music/.test(what) ? "sway" : /dog|bark/.test(what) ? (k === "puppy" ? "beg" : "look_around") : /knock|doorbell/.test(what) ? "look_left"
      : /applause|clap/.test(what) ? "bow" : /laugh/.test(what) ? "giggle" : /sneez/.test(what) ? "startle" : /ringing|crying|cat|meow/.test(what) ? "look_around" : "");
  };
  S.news = text => does(/: up \$|\bup \$/.test(text) ? "cheer" : /: down \$|\bdown \$/.test(text) ? "facepalm" : /bought|sold/.test(text) ? "thumbs_up" : "", 3000);
  S.shaken = () => { S.jolt = true; S.joltBig = Math.max(S.joltBig || 0, 8); wake(600); };
  S.refresh = () => { try { if (started && !autoOn) S.show(S.wanted(), "someone else now"); } catch {} wake(700); };   // (someone else now: draw them, in their own look)
  const start = () => {
    if (!hook()) return setTimeout(start, 200);
    quick();
    started = true;
    try { if (window.Mind?.isSleeping?.()) S.sleep(true); } catch {}      // (asleep already when the page loaded)
    const ears = () => { const V = window.Vision; if (!V?.on) return setTimeout(ears, 2000); V.on("sound", e => { try { S.heard(e.what, e.score, e.run); } catch {} }); V.on("arrive", () => does("wave", 60000)); };
    ears();
    addEventListener("offline", () => does(/robot/.test(kindName()) || (S.skin === "avatar" && kindName() !== "puppy") ? "boing" : "shrug", 5000));
    addEventListener("online", () => does("thumbs_up", 5000));
    S.show(S.wanted(), "set in Settings");
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", () => setTimeout(start, 0)); else setTimeout(start, 0);
})();
