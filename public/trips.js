/* His field companion (v2.13), on both her screens. With no signal at all:
     "start a trip called Red Rock"      a new trip (one at a time)
     "note the trail forks here"         while a trip is on, a note goes on the trip, with where he was
     "mark this spot as the camp"        the place he's standing, on the trip
     "take a photo (of the arch)"        a photo from the back camera, on the trip, with where he was
     "where am I"                        the phone's GPS, in numbers (no map or place names offline)
     "how's the trip going", "read my trip", "list my trips", "end the trip"
   Her server keeps the trip (trips.js); this file only hears the words, asks the phone where it is and takes the
   photo. A note answers at once; where he was is added a few seconds later, when the GPS has it. */
(() => {
  "use strict";
  const G = window;
  if (!G.Quick?.before) return;
  async function req(path, body, method) {
    const r = await fetch(path, body === undefined ? { method: method || "GET" } : { method: method || "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
    return j;
  }
  let cur = null, said = "";                                       // the trip that's on (null: none), and how it's going in words
  async function trip() { const j = await req("/api/trips"); cur = j.active; said = j.said || ""; return cur; }

  // ---- where he is: the phone's GPS, which needs no signal ----
  function locate(ms = 20000) {
    return new Promise(resolve => {
      if (!navigator.geolocation) return resolve(null);
      const t = setTimeout(() => resolve(null), ms + 500);
      navigator.geolocation.getCurrentPosition(
        p => { clearTimeout(t); resolve({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, at: p.timestamp || Date.now() }); },
        () => { clearTimeout(t); resolve(null); },
        { enableHighAccuracy: true, maximumAge: 30000, timeout: ms });
    });
  }
  const placeLater = (at, found) => found.then(loc => loc && req("/api/trips/place", { at, loc }).catch(() => {}));

  // ---- a photo from the back camera ----
  async function frame() {
    let v, own = null;
    if (typeof G.camSharp === "function" && document.getElementById("cam")) {           // the classic screen: her eyes are already open
      await G.camSharp(); v = document.getElementById("cam");
    } else {
      own = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      v = document.createElement("video"); v.muted = true; v.playsInline = true; v.srcObject = own; await v.play().catch(() => {});
      await new Promise(r => setTimeout(r, 900));                                         // (a moment for the light to settle)
    }
    try {
      for (let i = 0; i < 30 && !v.videoWidth; i++) await new Promise(r => setTimeout(r, 100));
      if (!v.videoWidth) throw new Error("the camera gave no picture");
      const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext("2d").drawImage(v, 0, 0);
      return await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error("the picture didn't save")), "image/jpeg", 0.92));
    } finally { own?.getTracks().forEach(t => t.stop()); }
  }
  async function photo(text) {
    const found = locate(15000);
    let blob; try { blob = await frame(); } catch (e) { return `I couldn't take the photo: ${e.message || e}.`; }
    const loc = await Promise.race([found, new Promise(r => setTimeout(() => r(null), 1500))]);
    const q = new URLSearchParams({ text: text || "" });
    if (loc) for (const k of ["lat", "lon", "acc"]) q.set(k, loc[k]);
    if (loc) q.set("locAt", loc.at);
    const r = await fetch("/api/trips/photo?" + q, { method: "PUT", body: blob });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return `I couldn't save the photo: ${j.error || r.status}.`;
    if (!loc) placeLater(j.entry.at, found);
    return `Photo saved to ${j.trip.name}.`;
  }

  const fmt = l => `${Math.abs(l.lat).toFixed(5)}° ${l.lat >= 0 ? "north" : "south"}, ${Math.abs(l.lon).toFixed(5)}° ${l.lon >= 0 ? "east" : "west"}`;
  const NOTE = /^(?:note|make a note|take a note|log|trip note|add to (?:the|my) trip|write down|jot down|write this down|note down)(?: that| this| of)?[:,\s]+(.+)$/i;

  Quick.before.push(async (text, low) => {
    let m;
    // macro burst (v2.18): Open Camera for close-ups; its shots go into the project's folder when he leaves it
    if ((m = low.match(/^(?:start |open |do )?(?:a )?macro(?: burst| mode| shots?| photos?| session)(?: (?:for|on|into|of) (?:the |my )?(.{2,40}?))?[.!]?$/)))
      return (await req("/api/macro/start", { project: m[1] || "" })).said;
    if (/^(?:file|save|put away|sort)(?: (?:the|my))? (?:macro )?(?:shots|photos|pictures)(?: away)?[.!]?$/.test(low)) return (await req("/api/macro/file", {})).said;
    if ((m = text.match(/^(?:start|begin|new)(?: a)?(?: new)? trip(?:(?: called| named| to| for|:)\s*(.+))?$/i))) {
      const r = await req("/api/trips/start", { name: (m[1] || "").replace(/[.!]+$/, "") });
      cur = r.trip;
      if (r.already) return `${r.trip.name} is still on. Say "end the trip" first.`;
      placeLater(r.trip.entries[0].at, locate());
      return `Trip started: ${r.trip.name}. Notes, photos and spots go on it until you say "end the trip".`;
    }
    if (/^(?:end|stop|finish|close)(?: the| my| this)? trip$/.test(low)) {
      const r = await req("/api/trips/end", {});
      cur = null;
      return r.none ? "No trip is on." : `Trip ended. ${r.said}`;
    }
    if (/^(?:where am i|where are we|what are my coordinates|my (?:location|coordinates|gps))\??$/.test(low)) {
      const loc = await locate();
      return loc ? `You're at ${fmt(loc)}, give or take ${Math.round(loc.acc)} metres.` : "The phone couldn't get a GPS fix. Out in the open it usually can in under a minute.";
    }
    if (/^(?:list|show)(?: me)? (?:my|the|all)(?: my)? trips$|^what trips (?:do i have|have i (?:done|taken))\??$/.test(low)) {
      const { trips } = await req("/api/trips");
      if (!trips.length) return "You haven't started any trips yet.";
      return "Your trips: " + trips.slice(0, 8).map(t => t.name + (t.ended ? "" : " (on now)")).join(", ") + ".";
    }
    // the rest only mean something while a trip is on
    const isSpot = (m = low.match(/^(?:mark|save|pin|remember)(?: this| the| my)? (?:spot|place|location)(?:(?: as| called| named|:)\s*(.+))?$|^drop a pin(?: here)?(?:(?: as| for| called)\s*(.+))?$/));
    const isPhoto = !isSpot && (m = text.match(/^(?:take|snap|grab)(?: a| another)? (?:photo|picture|pic|shot)(?: of (.+?))?[.!]?$/i));
    const isNote = !isSpot && !isPhoto && (m = text.match(NOTE));
    const isRead = /^(?:how(?:'s| is) (?:the|my|this) trip(?: going)?|trip (?:summary|so far)|read(?: me)? (?:my |the )?trip(?: log| notes)?|what's on (?:the|my) trip)\??$/.test(low);
    if (!isSpot && !isPhoto && !isNote && !isRead) return null;
    const t = await trip();
    if (!t) return isRead || /^(?:log|trip note|add to)/i.test(text) ? 'No trip is on. Say "start a trip called" and its name.' : null;   // (a plain note or photo: her usual way)
    if (isRead) {
      const notes = t.entries.filter(e => e.kind === "note").slice(-3).map(e => e.text.replace(/[.!?]+$/, ""));
      return said + (notes.length ? " Last notes: " + notes.join(". ") + "." : "");
    }
    if (isPhoto) return photo(m[1]);
    const found = locate();
    const r = await req("/api/trips/add", isSpot ? { kind: "spot", text: (m[1] || m[2] || "").replace(/[.!]+$/, "") } : { kind: "note", text: m[1] });
    if (r.none) return 'No trip is on. Say "start a trip called" and its name.';
    placeLater(r.entry.at, found);
    return isSpot ? "Spot marked." : "On the trip.";
  });

  G.Trips = { trip, locate };
})();
