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
  P.press = i => { P.presses++; try { const r = DO[i]?.(); if (r?.catch) r.catch(() => {}); } catch (e) { try { logEvent("error", { where: "controller", detail: e.message }); } catch {} } };
  function tick() {
    const list = pads(), g = list[0];
    if (!g) { if (P.connected) lost(); return; }
    if (document.hidden) return;
    const down = g.buttons.map(b => !!(b && (b.pressed || b.value > 0.5)));
    const carOwns = !!window.Car?.driving;                  // (the drive screen is open: the buttons are the car's)
    for (let i = 0; i < down.length; i++) if (down[i] && !was[i] && !carOwns) P.press(i);
    was = down;
    if (window.Car?.pad?.(g)) return;                       // on the toy car's Wi-Fi the sticks and triggers drive the car (car.js)
    const x = g.axes?.[0] || 0, y = g.axes?.[1] || 0;      // (the left stick: across, and up for away into the background)
    if (Math.abs(x) > 0.3 || Math.abs(y) > 0.3) { steering = true; window.Stick?.steer?.(Math.abs(x) > 0.3 ? x : 0, Math.abs(y) > 0.3 ? y : 0); } else if (steering) { steering = false; window.Stick?.steer?.(0, 0); }
    // a ringing timer buzzes in his hands
    if (window.Quick?.ringing && Date.now() - buzzAt > 1300) { buzzAt = Date.now(); try { g.vibrationActuator?.playEffect?.("dual-rumble", { duration: 500, strongMagnitude: 0.9, weakMagnitude: 0.6 })?.catch?.(() => {}); } catch {} }
  }
  function found(g) {
    if (!P.connected) {
      P.connected = true; P.id = String(g?.id || "controller").replace(/\s*\(.*$/, "").slice(0, 40);
      try { logEvent("auto", { detail: "controller connected: " + P.id + (g?.mapping === "standard" ? "" : " (the phone doesn't say which button is which, so they may be mixed up)") }); transcriptLine("act", `Controller connected (${P.id}). ✕ listen · ○ stop · □ again · △ time · D-pad volume, next, back · R1/L1 who she is · Options always listening`); } catch {}
      try { window.Abilities?.sfx?.("beep"); } catch {}
    }
    was = (g?.buttons || []).map(b => !!(b && b.pressed));     // (the press that woke it isn't acted on)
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
