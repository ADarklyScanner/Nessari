// Her phone senses through her own app (app 1.8 and later: Senses.java). Without her app, or with an older one,
// nothing here runs and she reads her sensors through Termux:API as before.
//   Sensors: read by Android itself at their slowest pace, instead of a Termux program started for each reading.
//     New for her: the colour of the light (warm lamp or daylight, where the phone has that sensor), a magnet or
//     iron brought up to her (the compass sensor), and being picked up or carried (Android's own motion trigger,
//     which costs nothing until it fires). Proximity now arrives the moment it changes.
//   Sound direction: all of the phone's microphones, opened by her app (audiosmarts.js turns them into a direction).
//     Only while her ears are already open, her eyes aren't resting and the phone isn't hot, so it never runs alone.
//     If her own ears go silent while it runs (Android giving the microphone to only one of them), it stops itself
//     for half an hour.
//   Everything is switched off a minute after her page leaves the screen.
(() => {
  "use strict";
  const A = window.NessariApp;
  const S = window.PhoneSenses = { ok: !!(A && typeof A.sensorValues === "function"), sensing: false, dirOn: false, list: null, mics: null, cameras: null };
  if (!S.ok) return;
  const parse = f => { try { return JSON.parse(f()); } catch { return null; } };
  S.list = parse(() => A.sensorList()) || [];
  S.mics = parse(() => A.mics()) || [];
  S.cameras = parse(() => A.cameras()) || [];

  S.values = () => {
    const o = parse(() => A.sensorValues()) || {}, out = {};
    for (const [k, v] of Object.entries(o)) if (v && v.ageMs < 10 * 60000) out[k] = v.v;
    return out;
  };

  const told = {};
  const once = (k, ms) => { if (Date.now() - (told[k] || 0) < ms) return false; told[k] = Date.now(); return true; };
  S.onEvent = ev => {
    if (ev.t === "near") {                                          // straight away, not at the next sensor reading
      if (typeof hw !== "undefined" && hw) { hw.sensors = { ...(hw.sensors || {}), proximity: [ev.near ? 0 : 5] }; try { sensorEvents(); } catch {} }
      return;
    }
    if (ev.t === "moved") {
      if (window.Car?.driving || !once("moved", 120000)) return;
      window.Mind?.event("moved", "the phone's motion sensor says you were just picked up, carried or moved", { source: "FELT", salience: 0.3 });
      return;
    }
    if (ev.t === "magnet") {
      if (!once("magnet", 60000)) return;
      try { logEvent("auto", { where: "senses", detail: `magnetic field ${ev.uT} µT (usually ${ev.usual})` }); } catch {}
      window.Mind?.event("magnet", `something magnetic or made of iron came right up to you (the phone's compass sensor jumped to ${ev.uT} microtesla, from its usual ${ev.usual})`, { source: "FELT", salience: 0.35 });
    }
  };

  // ---- what's on, and when ----
  // On Oct 16 (Android 16) the first way her app opened the microphones took the microphone away from her own ears:
  // they went silent, then stopped. Now, when that happens, her app crosses that way off (soundDirectionBad) and the
  // next try, two minutes later, uses the next way. Once every way has been crossed off, she stops trying until her
  // app is updated, and her log and check-up say so.
  let hiddenAt = 0, earsQuietSince = 0, dirBlockedUntil = 0, dirStartedAt = 0, dirStrikes = 0;
  S.dirGaveUp = false;
  function earsHurt(how) {
    if (!S.dirOn) return;
    earsQuietSince = 0; dirStrikes++;
    const way = window.AudioSmarts?.native?.how || "the way her app was trying";
    const canNext = typeof A.soundDirectionBad === "function" && dirStrikes < 8;
    S.dirOn = false;
    try { canNext ? A.soundDirectionBad() : A.soundDirection(false); } catch {}
    dirBlockedUntil = Date.now() + (canNext ? 2 : 30) * 60000;
    try { logEvent("error", { where: "ears", detail: `sound direction: her own ears ${how} while her app listened with all the microphones (${way}); ${canNext ? "that way is crossed off, the next one is tried in 2 minutes" : "off for 30 minutes"}` }); } catch {}
  }
  S.earsBlock = d => {                                              // each block of her own ears (tricks.js): gone silent?
    if (!S.dirOn) { earsQuietSince = 0; return; }
    let any = false; for (let i = 0; i < d.length; i += 16) if (d[i] !== 0) { any = true; break; }
    if (any) { earsQuietSince = 0; return; }
    earsQuietSince = earsQuietSince || Date.now();
    if (Date.now() - earsQuietSince > 3000 && Date.now() - dirStartedAt < 10 * 60000 + 3000) earsHurt("went silent");
  };
  S.earsLost = () => { if (Date.now() - dirStartedAt < 10 * 60000 + 3000) earsHurt("stopped"); };   // (tricks.js: the microphone ended by itself)
  S.dirStatus = ev => {
    if (ev.t === "status" && /^every way/.test(ev.how || "")) { S.dirGaveUp = true; S.dirOn = false; try { A.soundDirection(false); } catch {} }
  };
  function setDir(on) {
    if (on === S.dirOn) return;
    S.dirOn = on; if (on) dirStartedAt = Date.now();
    try { A.soundDirection(on); } catch {}
  }
  function tick() {
    const t = Date.now();
    if (document.hidden) hiddenAt = hiddenAt || t; else hiddenAt = 0;
    const sense = !hiddenAt || t - hiddenAt < 60000;
    if (sense !== S.sensing) { S.sensing = sense; try { A.sensorsOn(sense); } catch {} }
    const hot = (window.Power?.base || 1) >= 4;
    const earsOpen = !!window.Tricks?.earsRunning?.();
    const restingEyes = window.Eyes?.resting && !window.Eyes?.peeking;
    setDir(settings.soundDir !== false && !S.dirGaveUp && sense && !document.hidden && earsOpen && !restingEyes && !hot && !window.Car?.driving && t > dirBlockedUntil);
  }
  setInterval(() => { try { tick(); } catch (e) { console.error(e); } }, 5000);
  setTimeout(tick, 3000);

  // ---- what she has, for her full sensor report and "what senses do you have?" ----
  const NAMES = { accelerometer: "motion (accelerometer)", gyroscope: "turning (gyroscope)", magnetic_field: "compass (magnetometer)", light: "light",
    proximity: "something near her face (proximity)", pressure: "air pressure", gravity: "which way is down", linear_acceleration: "movement without gravity",
    rotation_vector: "which way she faces", step_counter: "steps", step_detector: "each step", significant_motion: "being picked up or moved",
    ambient_temperature: "room temperature", relative_humidity: "humidity", heart_rate: "heart rate", hinge_angle: "hinge" };
  S.report = () => {
    const v = S.values(), lines = [];
    const kinds = [...new Set(S.list.map(s => s.kind))];
    lines.push(`Her app sees ${S.list.length} sensors (${kinds.length} kinds): ${kinds.map(k => NAMES[k] || (/cct|colou?r/i.test(k) ? "light colour" : k.replace(/_/g, " "))).join(", ")}`);
    const ct = v["color temperature"]; if (ct?.[0] > 500 && ct[0] < 20000) lines.push(`Light colour ${Math.round(ct[0])} K (${ct[0] < 3500 ? "warm, lamp light" : ct[0] < 5500 ? "neutral" : "cool, daylight or a screen"})`);
    const m = v.magnetic_field; if (m) lines.push(`Magnetic field ${Math.round(Math.hypot(...m))} µT`);
    if (S.mics.length) lines.push(`Microphones: ${S.mics.length} (${S.mics.map(x => x.desc || x.where).join(", ")})`);
    const back = S.cameras.filter(c => c.facing === "back"), front = S.cameras.filter(c => c.facing === "front");
    if (S.cameras.length) lines.push(`Cameras Android lists: ${front.length} front, ${back.length} back${back.some(c => c.lenses?.length) ? ` (the back one joins ${Math.max(...back.map(c => c.lenses?.length || 0))} lenses)` : ""}`);
    return lines.join("\n");
  };
})();
