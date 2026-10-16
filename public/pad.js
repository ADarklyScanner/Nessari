/* A game controller as her remote.
   Pair a PlayStation controller (or any Bluetooth gamepad) with the phone, press a button, and it works her without
   touching the screen, for when his hands are busy or he's across the room.

     ✕ (bottom)      listen to the next thing I say (the green circle); twice quickly: always listening on or off
     ○ (right)       stop: a ringing timer, whatever she's saying, or listening
     □ (left)        say that again
     △ (top)         what time is it
     D-pad up/down   louder / quieter
     D-pad right/left  next / back: the next step of a list she's walking him through, or the next song
     R1 / L1         the next / previous personality
     Options         always listening on or off
     Share, or pressing the right stick   the stick figure does something
     Left stick      walks the stick figure left and right
     On the toy car's Wi-Fi: R2 forward, L2 reverse (or the right stick), the left stick steers, ○ stops it (car.js)
     With the car's drive screen open every button is the car's instead: hold ✕ brake, D-pad speed and turn, □ photo,
     L1 / R1 circle, pressing the sticks fit and zoom (car.js, C.pad)

   A ringing timer buzzes the controller, where the phone lets a page do that.
   Worn controllers: each one is measured at rest (on connecting, from Recalibrate, and by itself after 6 s untouched,
   at most every 30 s), and everything below reads it through that: stick drift and triggers that never rest at 0 are
   taken out, dead zones are applied, and a button that presses itself is ignored until it has let go for 1.5 s.
   Remembered per controller on this phone. Controller test (the drive screen's settings, or Body > Toy car) shows it.

   The buttons are read twelve times a second, and only while a controller is connected. */
(() => {
  "use strict";
  const P = window.Pad = { connected: false, id: "", presses: 0 };
  const HELP = "Cross: listen to the next thing you say. Circle: stop. Square: say that again. Triangle: the time. D-pad up and down: volume. D-pad right and left: next and back. R1 and L1: change who I am. Options: always listening on or off. The left stick walks the stick figure. On the toy car's Wi-Fi, R2 drives forward, L2 backs up, and the left stick steers. With the drive screen open, every button drives the car: hold cross to brake, the D-pad changes speed and turn, square takes a photo, L1 and R1 circle.";
  let timer = null, was = [], buzzAt = 0, steering = false;
  const pads = () => { try { return [...(navigator.getGamepads?.() || [])].filter(Boolean); } catch { return []; } };
  const say = async text => { try { transcriptLine("bot", text); await speak(text); window.lastSpokeAt = Date.now(); } catch {} };
  const DO = {
    0: () => document.querySelector("#micBtn").onclick(),
    1: () => { if (window.Quick?.ringing) return ask("stop"); if (talking) return window.shush?.("the controller"); if (listening || window.Hearing?.active) stopListening(); },
    2: () => { const t = document.querySelector("#said").textContent.trim(); if (t && !talking) speak(t); },
    3: () => ask("what time is it"),
    4: () => window.Tricks?.cyclePersona(-1), 5: () => window.Tricks?.cyclePersona(1),
    8: () => window.Stick?.idle(), 11: () => window.Stick?.idle(),
    9: () => setAlwaysListening(settings.listen !== "always"),
    12: () => window.Phone?.volume(null, 10), 13: () => window.Phone?.volume(null, -10),
    14: () => { if (window.Quick?.expects("back")) ask("back"); }, 15: () => { if (window.Quick?.expects("next")) ask("next"); }
  };
  // ---- calibration for worn controllers ----
  const CALDEF = { dzs: 0.15, dzt: 0.12, auto: 1, rest: [0, 0, 0, 0], trest: [0, 0], stuck: [], off: [] };
  let calAll = {}; try { calAll = JSON.parse(localStorage.getItem("nessariPadCal") || "{}"); } catch {}
  let cal = { ...CALDEF }, calId = null, calLast = null, calSteadyAt = 0, calDoneAt = 0, counting = 0, lastRaw = null;
  const calRel = {};
  const rawVal = (g, i) => +(g.buttons[i]?.value || 0) || 0;
  function calFor(g) { const id = g.id || "controller"; if (calId !== id) { calId = id; cal = { ...CALDEF, ...(calAll[id] || {}) }; calDoneAt = 0; } return cal; }
  function calSave() { if (calId === null) return; calAll[calId] = cal; try { localStorage.setItem("nessariPadCal", JSON.stringify(calAll)); } catch {} }
  // full (connecting, Recalibrate): anything held counts as stuck. The idle check never takes a fully pressed trigger
  // for stuck, so holding R2 steady down a straight never switches the throttle off.
  function calibrate(g, full) {
    const c = calFor(g);
    c.rest = [0, 1, 2, 3].map(i => { const v = +(g.axes[i] || 0); return Math.abs(v) < (full ? 0.6 : 0.35) ? +v.toFixed(3) : (c.rest[i] || 0); });
    c.trest = [6, 7].map((i, k) => { const v = rawVal(g, i); return v < 0.9 ? +v.toFixed(3) : (c.trest[k] || 0); });
    const st = []; g.buttons.forEach((b, i) => { const v = rawVal(g, i); if (i === 6 || i === 7 ? full && v >= 0.9 : v > 0.5) st.push(i); });
    c.stuck = full ? st : [...new Set([...c.stuck, ...st])];
    calDoneAt = Date.now(); calSave(); testNote();
    if (st.length) try { logEvent("auto", { where: "controller", detail: "pressing by itself, ignored until it lets go: " + st.map(i => NAMES[i] || i).join(", ") }); } catch {}
  }
  function calWatch(g) {
    const now = Date.now(), snap = [...[0, 1, 2, 3].map(i => +(g.axes[i] || 0)), ...g.buttons.map((b, i) => rawVal(g, i))];
    if (!calLast || snap.length !== calLast.length || snap.some((v, i) => Math.abs(v - calLast[i]) > 0.03)) { calLast = snap; calSteadyAt = now; return; }
    if (cal.auto && !counting && now - calSteadyAt > 6000 && now - calDoneAt > 30000) calibrate(g, false);
  }
  function calApply(g) {
    const c = calFor(g), now = Date.now();
    if (c.stuck.length) {
      const keep = c.stuck.filter(i => { if (rawVal(g, i) > 0.1) { delete calRel[i]; return true; } calRel[i] ||= now; return now - calRel[i] < 1500; });
      if (keep.length !== c.stuck.length) { c.stuck = keep; calSave(); testNote(); }
    }
    const ign = i => c.stuck.includes(i) || c.off.includes(i);
    const axes = [0, 1, 2, 3].map(i => { const v = +(g.axes[i] || 0) - (c.rest[i] || 0), a = Math.abs(v); return a <= c.dzs ? 0 : Math.sign(v) * Math.min(1, (a - c.dzs) / (1 - c.dzs)); });
    const buttons = g.buttons.map((b, i) => {
      if (ign(i)) return { value: 0, pressed: false };
      if (i === 6 || i === 7) { const d = Math.min(0.9, (c.trest[i - 6] || 0) + c.dzt), v = rawVal(g, i), o = v <= d ? 0 : Math.min(1, (v - d) / (1 - d)); return { value: o, pressed: o > 0.5 }; }
      return { value: rawVal(g, i), pressed: !!b?.pressed };
    });
    return { id: g.id, index: g.index, mapping: g.mapping, buttons, axes };
  }
  P.calibrated = g => calApply(g);              // (tests)

  // ---- the controller test screen: draws only while it's open ----
  const NAMES = ["✕", "○", "□", "△", "L1", "R1", "L2", "R2", "Share", "Options", "L3", "R3", "↑", "↓", "←", "→", "PS"];
  const $p = q => document.querySelector(q), scr = $p("#padTest");
  const testOn = () => !!scr && !scr.hidden;
  function testNote() {
    const el = $p("#ptInfo"); if (!el) return;
    if (calId === null) { el.textContent = "No controller yet. Connect one and press any button."; return; }
    const ig = [...new Set([...cal.stuck, ...cal.off])].map(i => NAMES[i] || "button " + i);
    el.textContent = `Controller: ${calId}. ${ig.length ? "Ignored now: " + ig.join(", ") + "." : "Nothing ignored."}${calDoneAt ? " Last measured " + new Date(calDoneAt).toLocaleTimeString() + "." : ""}`;
  }
  function testSync() {
    for (const [id, k] of [["#ptDzs", "dzs"], ["#ptDzt", "dzt"]]) { const i = $p(id); i.value = cal[k]; i.nextElementSibling.textContent = Math.round(cal[k] * 100) + "%"; }
    scr.querySelectorAll("#ptAuto button").forEach(b => b.classList.toggle("on", +b.dataset.v === +cal.auto));
    testNote();
  }
  function stickDraw(cv, rx, ry, ox, oy, rest) {
    const g = cv.getContext("2d"), W = cv.width, R = W / 2 - 6, C = W / 2;
    g.clearRect(0, 0, W, W); g.strokeStyle = "#33204a"; g.lineWidth = 2; g.beginPath(); g.arc(C, C, R, 0, 7); g.stroke();
    g.fillStyle = "rgba(191,64,191,.2)"; g.beginPath(); g.arc(C + rest[0] * R, C + rest[1] * R, Math.max(2, cal.dzs * R), 0, 7); g.fill();
    g.fillStyle = "#9a86b3"; g.beginPath(); g.arc(C + rx * R, C + ry * R, 6, 0, 7); g.fill();
    g.fillStyle = "#e07ae0"; g.beginPath(); g.arc(C + ox * R, C + oy * R, 7, 0, 7); g.fill();
  }
  function testDraw(raw, g) {
    const bs = scr.querySelectorAll("#ptBtns button");
    NAMES.forEach((n, i) => { const b = bs[i]; if (!b) return; b.classList.toggle("on", rawVal(raw, i) > 0.5); b.classList.toggle("ign", cal.stuck.includes(i) || cal.off.includes(i)); });
    const a = k => +(raw.axes[k] || 0);
    stickDraw($p("#ptL"), a(0), a(1), g.axes[0], g.axes[1], [cal.rest[0], cal.rest[1]]);
    stickDraw($p("#ptR"), a(2), a(3), g.axes[2], g.axes[3], [cal.rest[2], cal.rest[3]]);
    [6, 7].forEach(i => { const el = $p(i === 6 ? "#ptL2" : "#ptR2"), o = g.buttons[i]?.value || 0, d = Math.min(0.9, (cal.trest[i - 6] || 0) + cal.dzt);
      el.querySelector("b").style.width = rawVal(raw, i) * 100 + "%"; el.querySelector("s").style.width = o * 100 + "%"; el.querySelector("u").style.left = d * 100 + "%";
      el.nextElementSibling.textContent = Math.round(o * 100) + "%"; });
  }
  P.openTest = () => {
    if (!scr) return;
    try { if (window.Car?.moving) window.Car.stop(); } catch {}       // the car gets nothing while this is open
    scr.hidden = false; testSync();
    const g = pads()[0]; if (g) { const out = calApply(g); testDraw(g, out); }
  };
  P.closeTest = () => { if (!scr) return; scr.hidden = true; counting = 0; $p("#ptCal").textContent = "Recalibrate now (hands off)"; };
  if (scr) {
    const box = $p("#ptBtns");
    NAMES.forEach((n, i) => { const b = document.createElement("button"); b.textContent = n;
      b.onclick = () => { if (calId === null) return; cal.off = cal.off.includes(i) ? cal.off.filter(x => x !== i) : [...cal.off, i]; calSave(); testNote(); b.classList.toggle("ign", cal.stuck.includes(i) || cal.off.includes(i)); };
      box.appendChild(b); });
    $p("#ptDzs").oninput = e => { cal.dzs = +e.target.value; calSave(); testSync(); };
    $p("#ptDzt").oninput = e => { cal.dzt = +e.target.value; calSave(); testSync(); };
    scr.querySelectorAll("#ptAuto button").forEach(b => b.onclick = () => { cal.auto = +b.dataset.v; calSave(); testSync(); });
    $p("#ptX").onclick = P.closeTest;
    $p("#ptCal").onclick = () => {
      if (counting) return; if (!pads()[0]) return testNote();
      const btn = $p("#ptCal"); counting = 3; btn.textContent = "Hands off… 3";
      const step = () => { if (!testOn()) { counting = 0; return; }
        if (--counting > 0) { btn.textContent = "Hands off… " + counting; return setTimeout(step, 1000); }
        const g = pads()[0]; if (g) calibrate(g, true); btn.textContent = "Done. Recalibrate again";
        try { g?.vibrationActuator?.playEffect?.("dual-rumble", { duration: 150, strongMagnitude: 0.4, weakMagnitude: 0.25 })?.catch?.(() => {}); } catch {} };
      setTimeout(step, 1000);
    };
    document.querySelectorAll("[data-pad-test]").forEach(b => b.onclick = () => P.openTest());
  }

  P.press = i => { P.presses++; try { const r = DO[i]?.(); if (r?.catch) r.catch(() => {}); } catch (e) { try { logEvent("error", { where: "controller", detail: e.message }); } catch {} } };
  function tick() {
    const raw = pads()[0];
    if (!raw) { if (P.connected) lost(); return; }
    if (document.hidden) return;
    lastRaw = raw; calWatch(raw);
    const g = calApply(raw);                                 // (drift, dead zones and self-pressing buttons taken out)
    const down = g.buttons.map(b => !!(b && (b.pressed || b.value > 0.5)));
    if (testOn()) { testDraw(raw, g); if (down[9] && !was[9]) P.closeTest(); was = down; return; }   // (Options closes it; nothing else acts)
    const carOwns = !!window.Car?.driving;                  // (the drive screen is open: the buttons are the car's)
    for (let i = 0; i < down.length; i++) if (down[i] && !was[i] && !carOwns) P.press(i);
    was = down;
    if (window.Car?.pad?.(g)) return;                       // on the toy car's Wi-Fi the sticks and triggers drive the car (car.js)
    const x = g.axes?.[0] || 0, y = g.axes?.[1] || 0;      // (the left stick: across, and up for away into the background)
    if (Math.abs(x) > 0.3 || Math.abs(y) > 0.3) { steering = true; window.Stick?.steer?.(Math.abs(x) > 0.3 ? x : 0, Math.abs(y) > 0.3 ? y : 0); } else if (steering) { steering = false; window.Stick?.steer?.(0, 0); }
    // a ringing timer buzzes in his hands
    if (window.Quick?.ringing && Date.now() - buzzAt > 1300) { buzzAt = Date.now(); try { raw.vibrationActuator?.playEffect?.("dual-rumble", { duration: 500, strongMagnitude: 0.9, weakMagnitude: 0.6 })?.catch?.(() => {}); } catch {} }
  }
  function found(g) {
    if (!P.connected) {
      P.connected = true; P.id = String(g?.id || "controller").replace(/\s*\(.*$/, "").slice(0, 40);
      try { logEvent("auto", { detail: "controller connected: " + P.id + (g?.mapping === "standard" ? "" : " (the phone doesn't say which button is which, so they may be mixed up)") }); transcriptLine("act", `Controller connected (${P.id}). ✕ listen · ○ stop · □ again · △ time · D-pad volume, next, back · R1/L1 who she is · Options always listening`); } catch {}
      try { window.Abilities?.sfx?.("beep"); } catch {}
    }
    if (g?.buttons) { calibrate(g, true); was = calApply(g).buttons.map(b => b.pressed); }   // measured at rest as it connects; (the press that woke it isn't acted on)
    else was = [];
    if (!timer) timer = setInterval(tick, 80);
  }
  function lost() {
    P.connected = false; clearInterval(timer); timer = null; was = []; if (steering) { steering = false; window.Stick?.steer?.(0); }
    try { logEvent("auto", { detail: "controller disconnected" }); } catch {}
  }
  addEventListener("gamepadconnected", e => found(e.gamepad));
  addEventListener("gamepaddisconnected", () => { if (!pads().length) lost(); });
  // (one that was already paired shows up on the first press, or is there when the page opens)
  const look = () => { const g = pads()[0]; if (g) found(g); };
  setTimeout(look, 3000); addEventListener("pointerdown", () => setTimeout(look, 500), { once: true });

  if (window.Quick) Quick.before.push(async (text, low) => {
    if (/^(?:what do the (?:controller )?buttons do|controller (?:help|buttons)|how (?:do i|does) (?:use )?the controller(?: work)?|is (?:the|my|a) controller connected)$/.test(low))
      return P.connected ? `${P.id} is connected. ${HELP}` : `No controller yet. Pair one in the phone's Bluetooth settings, then press any button. ${HELP}`;
    return null;
  });
})();
