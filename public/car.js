/* The toy car: the WL Tech FPV CAR, driven by her (her server sends the car's packets, see car.js at the top).
   Join the phone to the car's Wi-Fi (WL_FPV_CAR_...), then any of these drives it, with no internet and no brain:
     Body tab > Toy car: a hold-to-drive stick, speed 1 2 3, steering trim, Check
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
      C.wifi = s.wifi; C.answered = s.answered; C.gear = s.gear; C.trim = s.trim; C.checkedAt = Date.now(); paint(); } return s; };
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

  // ---- the screens: Body > Toy car, and the same stick over her face ("Drive over her face", or "car controls") ----
  const box = document.querySelector("#carBox"), over = document.querySelector("#carDrive");
  function paint() {
    if (!box) return;
    box.querySelector("#carInfo").textContent = C.answered ? "Car connected." : C.wifi ? "On the car's Wi-Fi, but the car hasn't answered yet. Tap Check. If the phone asked whether to stay on a Wi-Fi with no internet, say yes." : "Not on the car's Wi-Fi. Turn the car on and join WL_FPV_CAR in the phone's Wi-Fi settings.";
    document.querySelectorAll("[data-gear]").forEach(b => b.classList.toggle("on", +b.dataset.gear === C.gear));
    box.querySelector("#carTrim").textContent = (C.trim > 0 ? "+" : "") + C.trim;
  }
  function stick(pad) {
    const knob = pad.querySelector("i");
    let held = null, hold = null;
    const read = e => { const r = pad.getBoundingClientRect(), rad = r.width / 2;
      let x = (e.clientX - r.left - rad) / rad, y = (e.clientY - r.top - rad) / rad; const d = Math.hypot(x, y); if (d > 1) { x /= d; y /= d; }
      knob.style.transform = `translate(${x * rad * 0.62}px,${y * rad * 0.62}px)`; held = { t: -y, s: x }; C.send(held.t, held.s); };
    pad.onpointerdown = e => { e.preventDefault(); e.stopPropagation(); pad.setPointerCapture(e.pointerId); read(e); clearInterval(hold); hold = setInterval(() => held && C.send(held.t, held.s), 250); };
    pad.onpointermove = e => { if (held) read(e); };
    pad.onpointerup = pad.onpointercancel = () => { held = null; clearInterval(hold); knob.style.transform = ""; C.send(0, 0); };
  }
  C.show = on => {
    if (!over) return;
    over.hidden = !on;
    if (on) { C.refresh(); try { document.querySelector("#panel").hidden = true; document.body.classList.remove("panel-open"); } catch {} }
    else C.stop();
    note("controls " + (on ? "shown over her face" : "hidden"));
  };
  document.querySelectorAll(".carStick").forEach(stick);
  document.querySelectorAll("[data-gear]").forEach(b => b.onclick = () => C.setGear(+b.dataset.gear));
  if (over) { over.querySelector("#carStop").onclick = () => C.stop(); over.querySelector("#carHide").onclick = () => C.show(false); }
  if (box) {
    box.querySelector("#carCheck").onclick = () => C.check();
    box.querySelector("#carShow").onclick = () => C.show(true);
    box.querySelector("#carTrimL").onclick = () => C.setTrim(C.trim - 2);
    box.querySelector("#carTrimR").onclick = () => C.setTrim(C.trim + 2);
    // look when the Body tab is opened (nothing is polled otherwise)
    new MutationObserver(() => { if (!document.querySelector("#tab-body").hidden) C.refresh(); }).observe(document.querySelector("#tab-body"), { attributes: true, attributeFilter: ["hidden"] });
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
  const NO_CAR = "I can't see the car. Turn it on and join its Wi-Fi, WL_FPV_CAR, in the phone's settings.";
  const needCar = async () => { await C.refresh(); return C.ready() ? null : NO_CAR; };
  const STOP_WORDS = /^(?:stop|halt|freeze|stop it|whoa|got it|caught it|i got it|gotcha)$/;
  const tidy = low => String(low).toLowerCase().replace(/[.!?,]+$/g, "").replace(/^(?:(?:please|ok(?:ay)?|hey|nessari|can you|could you|will you|would you|now)[, ]+)+/, "").trim();
  if (window.Quick) Quick.expecting.push(raw => (C.moving || !!tricking) && STOP_WORDS.test(tidy(raw)));   // ("stop" is the car's while it's going, not "be quiet")
  if (window.Quick) Quick.before.push(async (text, low) => {
    const s = tidy(low);
    let m;
    if (STOP_WORDS.test(s) && (C.moving || tricking)) { const was = tricking; await C.stop(); return was === "tag" ? pickOne(TRICKS.tag.caught) : "Stopped."; }
    if (!/\bcar\b|figure (?:8|eight)|victory lap/.test(s)) return null;
    if (/^(?:show |open )?(?:the )?car (?:controls|controller|remote)$|^(?:let me|i want to|can i|i'?ll) drive(?: the car)?$/.test(s)) { C.show(true); await C.refresh(); return C.ready() ? "It's yours. Stick on the left." : "Here are the controls. " + NO_CAR; }
    if (/^(?:look|see|watch) (?:through|with|from) (?:the |your )?car|car(?:'s)? camera|what (?:does|can) (?:the|your) car see/.test(s))
      return "I can't see through the car's camera. Its video would heat my phone, so I only send it where to go. The controller app shows the camera.";
    if (/^(?:drive|take|play with) (?:the |your )?car(?: around| for a (?:spin|bit)| for me)?$|^(?:go )?(?:for a |take a )?(?:spin|ride) (?:in|with) the car$/.test(s)) {
      const no = await needCar(); if (no) return no;
      note("drove it when asked: lap");
      return C.trick(pickOne(["lap", "eight", "dance"])) ? "On it. Watch." : "The car's already busy.";
    }
    if (/^(?:hide|close) (?:the )?car (?:controls|controller|remote)$/.test(s)) { C.show(false); return "Okay."; }
    if (/^(?:stop|halt|park) (?:the |your |my )?car$|^car,? stop$/.test(s)) { await C.stop(); return "Car stopped."; }
    if (/^(?:is (?:the |my |your )?car (?:connected|there|on|ready)|car status|can you (?:see|reach) the car|are you connected to the car)$/.test(s)) {
      await C.check();
      return C.answered ? `The car is connected. Speed ${C.gear} of 3.` : C.wifi ? "I'm on the car's Wi-Fi, but it isn't answering. Is it switched on?" : "No. Join the phone to the car's Wi-Fi, WL_FPV_CAR, first.";
    }
    if (/^(?:what can (?:the|your) car do|car (?:help|commands|tricks)|how do i (?:drive|use) the car)$/.test(s))
      return "Say: drive the car forward for two seconds, car back, car left, car right, spin the car, car faster or slower, stop the car. Tricks: car dance, figure eight, victory lap, let the car pick, and car tag. Or hold the stick in Body, or use a controller: R2 forward, L2 back, left stick steers.";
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
