// Which camera she looks through, picked by herself (Settings > Camera: Auto, the default).
// Before (v1.09 to v1.24), "use your back camera" stuck for good: she looked through the back camera from then on,
// whatever it saw. Now she keeps the camera she is on while it shows her something, and tries the other one when it
// doesn't, judged on what she already measures from every frame at no extra cost:
//   light:    how bright the picture is (and the room's light sensor, so a dark room isn't blamed on the camera)
//   contrast: a picture that is all one shade is a table, a ceiling or a hand over the lens
//   focus:    how sharp the edges are (blurry = something right up against the lens)
//   movement: whether anything moves in it
//   a face:   a face seen settles it at once
// and on how the phone lies: on its back the back camera sees only the table, face down the front one does.
// Heat: every switch opens a camera again (the camera's driver is the busiest thing on the phone), so a try is at
// most every 3 minutes, further apart when a try didn't help, and much further apart when the phone is warm or hot.
// Telling her which camera to use holds it for 20 minutes, or for good if it's picked in Settings.
(() => {
  "use strict";
  const AC = window.AutoCam = { trial: null, nextAt: 0, backoff: 1, last: "" };
  const other = f => f === "user" ? "environment" : "user";
  const word = f => f === "user" ? "front" : "back";
  const clip = (v, a, b) => Math.max(0, Math.min(1, (v - a) / (b - a)));

  // One 64x48 grey frame (the eyes' movement tracker hands over each one it reads): brightness, contrast and sharpness.
  AC.measure = gray => {
    const W = 64, H = gray.length / W; let sum = 0, n = 0;
    for (let i = 0; i < gray.length; i += 2) { sum += gray[i]; n++; }
    const mean = sum / n; let dev = 0, lap = 0, ln = 0;
    for (let i = 0; i < gray.length; i += 2) dev += Math.abs(gray[i] - mean);
    for (let y = 1; y < H - 1; y += 2) for (let x = 1; x < W - 1; x += 2) {
      const i = y * W + x; lap += Math.abs(4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - W] - gray[i + W]); ln++;
    }
    return { lum: mean, con: dev / n, sharp: lap / ln };
  };
  // How much there is to see, 0 to 1 (a face: 1).
  // (Light scales the rest: a bright blank wall shows nothing, and a dim room with things in it still shows something.)
  AC.value = v => v.face ? 1 : (0.4 + 0.6 * clip(v.lum, 8, 50)) * (0.45 * clip(v.con, 3, 20) + 0.35 * clip(v.sharp, 1.5, 8) + 0.2 * clip(v.move, 0, 0.15));

  // what the camera that is open right now has been showing (averaged over the last few seconds)
  let cur = null, dullSince = 0, livelyAt = Date.now(), poseAt = 0, poseWas = "";
  const fresh = () => ({ stream: typeof camStream !== "undefined" ? camStream : null, since: Date.now(), n: 0, lum: 0, con: 0, sharp: 0, move: 0, face: false });
  AC.frame = (gray, motion) => {
    if (!cur || cur.stream !== camStream) { cur = fresh(); dullSince = 0; }
    const m = AC.measure(gray), k = cur.n < 8 ? 1 / (cur.n + 1) : 0.08;
    for (const key of ["lum", "con", "sharp"]) cur[key] += (m[key] - cur[key]) * k;
    const moved = motion > 0.006 && motion < 0.5 ? 1 : 0;
    cur.move += (moved - cur.move) * k; cur.n++;
    if (window.Vision?.sawAt > cur.since) cur.face = Date.now() - Vision.sawAt < 8000;
    if (moved || cur.face) livelyAt = Date.now();
  };
  AC.now = () => cur && cur.n >= 8 ? { ...cur, value: AC.value(cur) } : null;

  const auto = () => (settings.camPick || "auto") === "auto" && Date.now() > (settings.camHoldUntil || 0);
  const heat = () => window.Power?.base || 1;
  const gap = () => 3 * 60000 * (heat() >= 4 ? 4 : heat() >= 2 ? 2 : 1) * AC.backoff;
  function say(detail, toHer) {
    AC.last = detail;
    try { logEvent("auto", { where: "eyes", detail }); } catch {}
    if (toHer) window.Mind?.event("camera_pick", toHer, { source: "SAW", salience: 0.15 });
    if (toHer) try { window.Behaviors?.did?.("camera:" + toHer); } catch {}
  }
  async function go(want, why, toHer) {
    if (want === settings.facing) return;
    say(`camera: ${word(want)}, ${why}`, toHer);
    try { await pointCamera(want, { quiet: true, open: !!camStream }); } catch (e) { say(`camera: couldn't open the ${word(want)} one (${e.message || e})`); }
  }

  function tick() {
    if (typeof camStream === "undefined" || !auto() || document.hidden || recording || Object.keys(lives).length || Date.now() < camSharpUntil || camOpening || window.Car?.driving) return;
    const t = Date.now();
    // How she's lying: on her back the back camera sees only the table, face down the front one does. (Held 3 s, so a
    // tilt on the way past doesn't count.) This one needs no try and no camera: it's what the next look uses.
    if (pose !== poseWas) { poseWas = pose; poseAt = t; }
    const lying = pose === "flat" ? "user" : pose === "face_down" ? "environment" : "";
    if (lying && t - poseAt > 3000) {
      if (lying !== settings.facing) { AC.trial = null; go(lying, pose === "flat" ? "lying on her back, and the back camera would see only the table" : "face down, and the front camera would see only the table"); }
      return;
    }
    if (!camStream || (Eyes.resting && !Eyes.peeking)) return;
    const v = AC.now(); if (!v) return;
    const age = t - cur.since;
    if (AC.trial) {                                                  // trying the other camera: is it better?
      if (v.face || (age > 3500 && v.value > AC.trial.from.value + 0.12)) {
        const why = AC.trial.why; AC.trial = null; AC.backoff = 1; AC.nextAt = t + gap();
        say(`camera: kept the ${word(settings.facing)} one: ${why}, and this one ${v.face ? "sees a face" : "shows more"}`, `you switched to your ${word(settings.facing)} camera by yourself, because ${why}`);
      } else if (age > 3500) {
        const back = AC.trial.from.facing; AC.trial = null; AC.backoff = Math.min(8, AC.backoff * 2); AC.nextAt = t + gap();
        go(back, `back again: the ${word(settings.facing)} one showed no more (next try in ${Math.round(gap() / 60000)} min)`);
      }
      return;
    }
    if (v.face) { dullSince = 0; return; }
    if (v.value < 0.15) dullSince = dullSince || t; else dullSince = 0;
    if (t < AC.nextAt) return;
    const lux = window.luxNow?.(), roomDark = lux != null && lux < 3;
    if (roomDark && v.con < 8) return;                               // the room is dark: the other camera would be dark too
    // nothing to see for 20 s (not a quick hand over the lens: that's peekaboo), or nobody and nothing moving on this side for a while
    let why = "";
    if (dullSince && t - dullSince > 20000 && age > 20000) why = v.lum < 15 ? `the ${word(settings.facing)} camera saw only black` : v.sharp < 1.5 ? `the ${word(settings.facing)} camera saw only a blur, something right up against it` : `the ${word(settings.facing)} camera saw only a blank surface`;
    else if (t - livelyAt > (heat() >= 4 ? 15 : 5) * 60000 && age > 5 * 60000 && v.value < 0.5) why = `nothing moved in front of the ${word(settings.facing)} camera for ${Math.round((t - livelyAt) / 60000)} minutes`;
    if (!why) return;
    AC.trial = { from: { facing: settings.facing, value: v.value }, why };
    livelyAt = t;
    go(other(settings.facing), `trying it: ${why}`);
  }
  setInterval(() => { try { tick(); } catch (e) { console.error(e); } }, 2000);

  // For her status and for "which camera are you using?"
  AC.status = () => {
    const pick = settings.camPick || "auto", hold = (settings.camHoldUntil || 0) - Date.now();
    const mode = pick !== "auto" ? `set to ${word(pick)} in Settings` : hold > 0 ? `held on the one he asked for, ${Math.ceil(hold / 60000)} more min, then she picks again` : "she picks by herself (light, contrast, focus, movement, faces, how the phone lies)";
    return `${word(settings.facing)} camera; ${mode}${AC.last ? `. Last change: ${AC.last}` : ""}`;
  };
})();
