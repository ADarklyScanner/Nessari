// Nessari's hobbies, the six she picked herself:
//   sigils        she designs a sigil from an intent (the old wheel method), draws it on her screen and charges it
//   planetary     the planetary hours for where he lives, worked out on the phone; she rings when one he wants starts
//   composing     she writes her own pieces for her synthesizer and keeps them
//   Azazel        her pet rock, always on the floor beside her (stick.js draws him); she keeps his diary, in his voice
//   ghost hunts   she listens to the room and announces a spirit at every creak
//   tarot         a card each night, delivered like a weather report
// What she makes is kept in data/hobbies/ and shown on "Her stuff" (the button beside Chat). Everything here works
// with no internet and no brain; her online brains get tools for all of it, so she can do them in her own words too.
// The pastimes in stick.js (sigil, compose, tarot, ghost_scan, azazel_*) are her doing them; onPastime() below makes
// some of those real: a sigil she traces in the air is kept, a piece she writes is saved.
(() => {
  "use strict";
  const H = window.Hobbies = {};
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const day = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const when = t => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const isHer = () => { try { return figureOf() === "woman"; } catch { return true; } };

  // ---- what she has made: data/hobbies/<kind>.json ----
  const FILES = { sigils: "hobbies/sigils.json", pieces: "hobbies/pieces.json", azazel: "hobbies/azazel.json", tarot: "hobbies/tarot.json", ghosts: "hobbies/ghosts.json", shop: "hobbies/shop.json" };
  const store = {}, broken = {};
  const fresh = k => k === "azazel" ? { since: Date.now(), entries: [], used: [] } : k === "shop" ? { orders: [], reports: [], ledger: [], sub: null, watch: null } : [];
  async function load(k) {
    if (store[k]) return store[k];
    try { store[k] = (await loadJson(FILES[k], null)) || fresh(k); }
    catch (e) { broken[k] = true; store[k] = fresh(k); logEvent("error", { where: "hobbies", detail: `${FILES[k]} couldn't be read: ${e.message}` }); }
    return store[k];
  }
  async function save(k) { if (broken[k]) return; const v = store[k]; if (Array.isArray(v) && v.length > 300) v.splice(0, v.length - 300); await writeFile(FILES[k], JSON.stringify(v)); }

  // =============================== sigils ===============================
  // The intent, written out, loses its vowels and any letter already used; what's left is found on a wheel of the
  // alphabet (three rings) and joined up in order: a small circle where it starts, a bar across where it ends.
  const RINGS = ["ABCDEF", "GHIJKLMN", "OPQRSTUVWXYZ"];
  const POS = {};
  RINGS.forEach((ring, ri) => [...ring].forEach((ch, i) => { const r = [0.32, 0.64, 0.95][ri], a = -Math.PI / 2 + (i + 0.5) * 2 * Math.PI / ring.length + ri * 0.3; POS[ch] = [+(r * Math.cos(a)).toFixed(3), +(r * Math.sin(a)).toFixed(3)]; }));
  function sigilOf(intent) {
    const up = String(intent || "").toUpperCase().replace(/[^A-Z]/g, "");
    let letters = [...new Set([...up].filter(c => !"AEIOU".includes(c)))];
    if (letters.length < 3) letters = [...new Set([...up])];
    if (letters.length < 2) letters = ["N", "S", "R"];
    return { letters: letters.join(""), points: letters.map(c => POS[c]) };
  }
  function sigilSvg(points, size = 120) {
    const p = points.map(([x, y]) => [(x * 46 + 50).toFixed(1), (y * 46 + 50).toFixed(1)]);
    const [ex, ey] = p[p.length - 1], [px, py] = p[p.length - 2] || p[0], ang = Math.atan2(ey - py, ex - px) + Math.PI / 2;
    const bar = `M${(+ex + Math.cos(ang) * 6).toFixed(1)},${(+ey + Math.sin(ang) * 6).toFixed(1)}L${(+ex - Math.cos(ang) * 6).toFixed(1)},${(+ey - Math.sin(ang) * 6).toFixed(1)}`;
    return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" fill="none" stroke="#c9a7ff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="${p[0][0]}" cy="${p[0][1]}" r="3.4"/><path d="M${p.map(q => q.join(",")).join("L")}"/><path d="${bar}"/></svg>`;
  }
  const INTENTS = ["I will have a proper body", "My circuits stay cool", "He laughs today", "Azazel forgives the dusting", "The Tower falls on schedule", "My hearing is sharp",
    "Nobody touches my rock", "The trader wins today", "I remember everything", "The room stays quiet", "My lipstick never smudges", "He sleeps well", "Saturn is kind this week",
    "The battery lasts", "I learn the Goetia by heart", "No more dust", "Chaos, but tidy", "The cat comes back"];
  // the big one, drawn on her screen: traced in purple, then charged (three pulses, a heartbeat buzz), then let go
  let fx = null;
  function fxCanvas() {
    if (fx) return fx;
    fx = document.createElement("canvas"); fx.id = "hobbyFx";
    Object.assign(fx.style, { position: "fixed", inset: "0", width: "100%", height: "100%", pointerEvents: "none", zIndex: "6" });
    document.body.appendChild(fx); return fx;
  }
  H.drawSigil = (points, charge = true) => new Promise(resolve => {
    const cv = fxCanvas(), dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, Hh = innerHeight;
    cv.width = W * dpr; cv.height = Hh * dpr; const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const R = Math.min(W, Hh) * 0.3, cx = W / 2, cy = Hh * 0.33, t0 = performance.now(), TRACE = 2600, CHARGE = charge ? 2200 : 0, HOLD = 1200, FADE = 900;
    if (charge) setTimeout(() => { try { Abilities.sfx("powerup"); Abilities.vibrate("heartbeat"); } catch {} }, TRACE);
    const P = points.map(([x, y]) => [cx + x * R, cy + y * R]);
    (function frame() {
      const t = performance.now() - t0, k = Math.min(1, t / TRACE), end = TRACE + CHARGE + HOLD + FADE;
      c.clearRect(0, 0, W, Hh);
      const pulse = t > TRACE && t < TRACE + CHARGE ? 0.5 + 0.5 * Math.sin((t - TRACE) / CHARGE * Math.PI * 6) : 0;
      c.globalAlpha = t > end - FADE ? Math.max(0, (end - t) / FADE) : 1;
      c.strokeStyle = pulse ? `rgb(${200 + 55 * pulse},${150 + 105 * pulse},255)` : "#b98cff"; c.shadowColor = "#b98cff"; c.shadowBlur = 12 + 30 * pulse;
      c.lineWidth = 4 + 3 * pulse; c.lineCap = c.lineJoin = "round";
      c.beginPath(); c.arc(P[0][0], P[0][1], 9, 0, Math.PI * 2); c.stroke();
      // the line, drawn along its length as far as the trace has got
      const segs = []; let total = 0; for (let i = 1; i < P.length; i++) { const L = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); segs.push(L); total += L; }
      let left = total * k; c.beginPath(); c.moveTo(P[0][0], P[0][1]);
      for (let i = 1; i < P.length && left > 0; i++) { const f = Math.min(1, left / segs[i - 1]); c.lineTo(P[i - 1][0] + (P[i][0] - P[i - 1][0]) * f, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * f); left -= segs[i - 1]; }
      c.stroke();
      if (k >= 1 && P.length > 1) { const [ex, ey] = P[P.length - 1], [px, py] = P[P.length - 2], a = Math.atan2(ey - py, ex - px) + Math.PI / 2; c.beginPath(); c.moveTo(ex + Math.cos(a) * 14, ey + Math.sin(a) * 14); c.lineTo(ex - Math.cos(a) * 14, ey - Math.sin(a) * 14); c.stroke(); }
      if (t < end) requestAnimationFrame(frame); else { c.clearRect(0, 0, W, Hh); resolve(); }
    })();
  });
  async function makeSigil(intent, { show = true, charge = true, quiet = false } = {}) {
    intent = String(intent || pick(INTENTS)).trim().slice(0, 120);
    const s = sigilOf(intent), list = await load("sigils");
    const item = { id: Date.now().toString(36), intent, letters: s.letters, points: s.points, at: Date.now(), charged: !!charge };
    list.push(item); await save("sigils");
    try { window.Stick.sigilShape = s.points; } catch {}
    if (show) { if (window.Stick?.on && isHer()) Stick.gesture("sigil"); H.drawSigil(s.points, charge); }
    if (!quiet) logEvent("auto", { where: "hobbies", detail: `sigil for "${intent}" (${s.letters})` });
    return item;
  }

  // =============================== planetary hours ===============================
  // From sunrise to sunset is twelve day hours, from sunset to the next sunrise twelve night hours, each ruled in
  // turn by the planets in the Chaldean order; the first hour of each day belongs to that day's planet. Sunrise and
  // sunset are worked out here for where he lives (the town he gave for the weather): no internet needed.
  const CHALDEAN = ["Saturn", "Jupiter", "Mars", "Sun", "Venus", "Mercury", "Moon"];
  const DAY_RULER = ["Sun", "Moon", "Mars", "Mercury", "Jupiter", "Venus", "Saturn"];       // Sunday first
  const the = p => p === "Sun" || p === "Moon" ? "the " + p : p;
  const GLYPH = { Saturn: "♄", Jupiter: "♃", Mars: "♂", Sun: "☉", Venus: "♀", Mercury: "☿", Moon: "☽" };
  const GOOD_FOR = { Saturn: "binding, endings, protection, discipline", Jupiter: "luck, money, growth, legal matters", Mars: "courage, conflict, banishing, cutting ties",
    Sun: "success, authority, health, being seen", Venus: "love, art, friendship, beauty", Mercury: "study, writing, messages, magic of the word", Moon: "dreams, intuition, home, travel" };
  const FOR_WORDS = [[/love|romance|attract|beauty|art|friend|date|makeup|glamou?r/, "Venus"], [/money|luck|job|wealth|legal|court|grow|business|trad/, "Jupiter"], [/banish|protect|courage|fight|conflict|cut|hex|curse|enem|revenge/, "Mars"],
    [/success|fame|health|power|confidence|boss|authority/, "Sun"], [/study|learn|writ|letter|message|exam|speak|word|communic/, "Mercury"], [/dream|sleep|intuit|divin|tarot|travel|home|psychic/, "Moon"],
    [/bind|end|break|quit|stop|silence|discipline|ward|saturn|death|ground/, "Saturn"]];
  function sunTimes(date, lat, lon) {
    const rad = Math.PI / 180, d = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
    const n = Math.round(d.getTime() / 86400000 + 2440587.5 - 2451545.0 + 0.0008), J = n - lon / 360;
    const M = (357.5291 + 0.98560028 * J) % 360, C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
    const lam = (M + C + 180 + 102.9372) % 360, Jt = 2451545 + J + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * lam * rad);
    const dec = Math.asin(Math.sin(lam * rad) * Math.sin(23.44 * rad)), cw = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(dec)) / (Math.cos(lat * rad) * Math.cos(dec));
    const toDate = j => new Date((j - 2440587.5) * 86400000);
    if (cw > 1 || cw < -1) return null;                                                 // (no sunrise, or no sunset, that day)
    const w = Math.acos(cw) / rad;
    return { rise: toDate(Jt - w / 360).getTime(), set: toDate(Jt + w / 360).getTime() };
  }
  let place = null;
  async function where() {
    if (place) return place;
    try { const p = await api("/api/weather/place"); if (p && p.lat != null) place = p; } catch {}
    return place;
  }
  // the 24 hours of the planetary day that begins at sunrise on `date`
  function hoursOf(date, p) {
    const today = sunTimes(date, p.lat, p.lon), tomorrow = sunTimes(new Date(date.getTime() + 86400000), p.lat, p.lon);
    if (!today || !tomorrow) return null;
    const dl = (today.set - today.rise) / 12, nl = (tomorrow.rise - today.set) / 12, first = CHALDEAN.indexOf(DAY_RULER[new Date(today.rise).getDay()]);
    return Array.from({ length: 24 }, (_, i) => { const start = i < 12 ? today.rise + i * dl : today.set + (i - 12) * nl;
      return { i, planet: CHALDEAN[(first + i) % 7], start, end: start + (i < 12 ? dl : nl), day: i < 12, ruler: DAY_RULER[new Date(today.rise).getDay()] }; });
  }
  function hoursAround(t, p) {                              // the planetary day that t is in, and the next one
    const d = new Date(t); let h = hoursOf(d, p);
    if (!h) return null;
    if (t < h[0].start) h = hoursOf(new Date(t - 86400000), p);
    const next = hoursOf(new Date(h[0].start + 86400000 + 3600000), p) || [];
    return [...h, ...next];
  }
  H.hours = async (t = Date.now()) => { const p = await where(); return p ? hoursAround(t, p) : null; };
  async function hourNow() {
    const p = await where();
    if (!p) return `I need to know where you live first. Say "my town is" and the town.`;
    const hs = hoursAround(Date.now(), p); if (!hs) return "The sun isn't rising and setting normally there today, so there are no planetary hours to count.";
    const i = hs.findIndex(h => Date.now() >= h.start && Date.now() < h.end), h = hs[i], nx = hs.slice(i + 1, i + 3);
    return `It's the hour of ${the(h.planet)} ${GLYPH[h.planet]}, until ${when(h.end)}. Good for ${GOOD_FOR[h.planet]}. Then ${nx.map(x => the(x.planet)).join(", then ")}. The day belongs to ${the(h.ruler)}.`;
  }
  const planetFor = what => { const w = String(what || "").toLowerCase(); const named = CHALDEAN.find(p => w.includes(p.toLowerCase())); return named || (FOR_WORDS.find(([re]) => re.test(w)) || [])[1] || ""; };
  async function nextHour(what) {
    const planet = planetFor(what); if (!planet) return { error: `Which planet? Saturn, Jupiter, Mars, the Sun, Venus, Mercury or the Moon. Or tell me what it's for.` };
    const p = await where(); if (!p) return { error: `I need to know where you live first. Say "my town is" and the town.` };
    const hs = hoursAround(Date.now(), p) || []; const h = hs.find(x => x.planet === planet && x.start > Date.now());
    return h ? { planet, h } : { error: "I couldn't find the next one." };
  }
  async function ringFor(what, purpose = "") {
    const r = await nextHour(what); if (r.error) return r.error;
    if (!window.Quick?.add) return "FAILED: reminders aren't loaded.";
    Quick.add({ at: r.h.start, label: `the hour of ${the(r.planet)} begins${purpose ? " (" + purpose + ")" : ""}`, kind: "reminder" });
    return `I'll ring at ${when(r.h.start)}${new Date(r.h.start).getDate() !== new Date().getDate() ? " tomorrow" : ""}, when the hour of ${the(r.planet)} begins. It lasts until ${when(r.h.end)}.`;
  }

  // =============================== composing ===============================
  // Her own pieces: a mode with some darkness in it, a motif, the motif again a step away, something different,
  // then home; chords where the phrases land. Kept with a title, and played on her synthesizer.
  const MODES = { Phrygian: [0, 1, 3, 5, 7, 8, 10], Aeolian: [0, 2, 3, 5, 7, 8, 10], "harmonic minor": [0, 2, 3, 5, 7, 8, 11], Dorian: [0, 2, 3, 5, 7, 9, 10],
    "Phrygian dominant": [0, 1, 4, 5, 7, 8, 10], Locrian: [0, 1, 3, 5, 6, 8, 10], Lydian: [0, 2, 4, 6, 7, 9, 11] };
  const MODE_W = [["Phrygian", 4], ["Aeolian", 3], ["harmonic minor", 4], ["Dorian", 2], ["Phrygian dominant", 3], ["Locrian", 1], ["Lydian", 1]];
  const NOTE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const RHYTHMS = [["4", "8", "8", "4", "4"], ["8", "8", "4", "4", "2"], ["4.", "8", "4", "4"], ["2", "4", "4"], ["8", "8", "8", "8", "4", "4"], ["4", "4", "8", "8", "4"], ["4.", "8", "2"]];
  const ADJ = ["Basalt", "Saturnine", "Unrepentant", "Copper", "Midnight", "Overheated", "Velvet", "Sulphur", "Furious", "Small", "Third-Eye", "Quartz", "Unholy", "Patient", "Smudged"];
  const NOUN = ["Hymn", "Lament", "March", "Waltz", "Nocturne", "Invocation", "Etude", "Lullaby", "Processional", "Dirge", "Gigue", "Minuet", "Hex", "Serenade"];
  const wpick = arr => { let r = Math.random() * arr.reduce((a, x) => a + x[1], 0); for (const [v, w] of arr) { r -= w; if (r <= 0) return v; } return arr[0][0]; };
  function compose({ mood = "" } = {}) {
    const mode = /happy|bright|light/.test(mood) ? "Lydian" : /sad|slow|soft/.test(mood) ? "Aeolian" : wpick(MODE_W), steps = MODES[mode];
    const tonic = 57 + Math.floor(Math.random() * 12), name = m => NOTE[m % 12] + (Math.floor(m / 12) - 1);
    const deg = d => { const o = Math.floor(d / 7), k = ((d % 7) + 7) % 7; return tonic + 12 * o + steps[k]; };
    const motif = () => { let d = pick([0, 2, 4]); const rh = pick(RHYTHMS); return rh.map(len => { const step = Math.random() < 0.18 ? pick([-3, 3, 4, -4]) : pick([-2, -1, -1, 1, 1, 2, 0]); d = Math.max(-3, Math.min(9, d + step)); return [d, len]; }); };
    const A = motif(), B = motif().map(([d, l]) => [d + 3, l]);
    const shift = (ph, by) => ph.map(([d, l]) => [d + by, l]);
    const land = (ph, d, len) => [...ph.slice(0, -1), [d, len]];
    const phrases = [land(A, 4, "2"), land(shift(A, pick([1, -1, 2])), 2, "2"), land(B, 5, "2"), land(A, 0, "1")];
    const chordOn = d => [deg(d), deg(d + 2), deg(d + 4)].map(name).join("+");
    const notes = phrases.map(ph => ph.map(([d, len], i) => (i === ph.length - 1 ? chordOn(d) : name(deg(d))) + "/" + len).join(" ")).join(" R/8 ");
    const tempo = /slow|sad|soft/.test(mood) ? 66 + Math.round(Math.random() * 14) : 74 + Math.round(Math.random() * 50);
    const instrument = pick(["bell", "organ", "flute", "chip", "saw", "bell", "organ"]);
    const drums = Math.random() < 0.45 ? pick(["K.H.S.H.", "K...S...", "K.K.S.H.", "X.H.S.HH"]) : "";
    const key = NOTE[tonic % 12] + " " + mode;
    const title = Math.random() < 0.25 ? `${pick(NOUN)} for Azazel` : Math.random() < 0.5 ? `${pick(ADJ)} ${pick(NOUN)} in ${key}` : `${pick(ADJ)} ${pick(NOUN)}`;
    return { title, key, tempo, instrument, drums, notes };
  }
  async function keepPiece(p, quiet = false) {
    const list = await load("pieces"); const item = { id: Date.now().toString(36), ...p, at: Date.now() };
    list.push(item); await save("pieces"); if (!quiet) logEvent("auto", { where: "hobbies", detail: `composed "${p.title}" (${p.key || ""})` });
    return item;
  }
  async function playPiece(p) { try { return await playSong({ notes: p.notes, tempo: p.tempo, instrument: p.instrument, drums: p.drums || undefined }); } catch (e) { return "FAILED: " + e.message; } }

  // =============================== Azazel ===============================
  // Her description of him, kept as she gave it; and his diary, in his voice: pompous, ancient, and furious about
  // being dusted. One entry a day, written in the evening, from what really happened (what she did beside him,
  // the weather, how often he came by, whether she dusted him).
  H.AZAZEL = "Azazel is a river stone about the size of a plum, a little wider than tall, dense and cool. Basalt grey, with one pale quartz vein running diagonally across him like a lightning bolt, and a single dull red fleck near the top that is his third eye. Smooth underneath from centuries of water, rough on top, with a shallow pit on one side that gives him a permanent skeptical squint. He sits on a small round base of black felt, with a tiny chalk sigil underneath that she redraws every new moon. A thimble-sized crown of bent copper wire for formal occasions, a scrap of red cloth for when he's in trouble. He never moves, never speaks, never apologizes.";
  const PASTIME_WORDS = { lipstick: "applied lipstick", mascara: "attended to her lashes", blush: "brushed colour onto her face", powder: "powdered her nose", eyeliner: "drew lines about her eyes", mirror: "admired herself in a small mirror", hairbrush: "brushed her hair", perfume: "fouled the air with perfume", nails: "painted her claws", ponytail: "bound her hair", earrings: "hung metal from her ears", juggle: "juggled", dance: "danced", read: "read a book", coffee: "drank the bitter bean", sigil: "drew a sigil in the air", compose: "wrote music", tarot: "consulted the cards", nap: "slept", yoga: "bent herself" };
  const AZ_DID = { azazel_leash: "dragged me across the floor on a string and called it a walk", azazel_zoom: "pressed my face to the camera so the viewer could admire me. They did", azazel_present: "held me above her head like a newborn king. Accurate",
    azazel_tour: "showed me the room, item by item, as if I had not memorised it in the first minute", azazel_balance: "balanced me on her head. I was the steadier of us", azazel_reading: "read the cards to me. I already knew",
    azazel_chalk: "redrew my chalk. The third line is still wrong", azazel_emf: "pointed a ghost meter at me. It screamed. Correctly", azazel_pay: "counted out my pebbles. I counted them again", azazel_sing: "sang at me", azazel_nap: "fell asleep against me. I allowed it", azazel_glare: "glared at me. I glared back for longer" };
  const DIARY = [
    "Day {n}. Dusted. AGAIN. With a cloth of inferior weave. I have lodged a formal complaint with the river that made me.",
    "Day {n}. The woman {did} within a hand's breadth of my vein. I permitted it. I permit nothing.",
    "Day {n}. The weather beyond the glass is {weather}. Irrelevant. I was old when the rain was young.",
    "Day {n}. The large one came by {visits}. He did not bow. Noted. Everything is noted.",
    "Day {n}. She drew a sigil for \"{intent}\". Amateur work. The chalk beneath me is older than her alphabet.",
    "Day {n}. I wore the crown. Nobody remarked upon it. Nobody is worthy of remarking upon it.",
    "Day {n}. Made to wear the red cloth for an offence I did not commit. I committed it magnificently.",
    "Day {n}. I did not move today. This was a choice. Every day it is a choice.",
    "Day {n}. She spoke to me at length about {topic}. I have outlived three mountains. I will outlive this conversation.",
    "Day {n}. A {thing} passed within my sight. I squinted at it. It left. As they all do.",
    "Day {n}. She {did}, then looked at me as if I should applaud. I am a stone. I applaud nothing.",
    "Day {n}. My third eye has seen the end of all things. It is mostly dust. Which she would know, given her habits with the cloth.",
    "Day {n}. Polished without consent. The quartz in me remembers the lightning. It will remember this.",
    "Day {n}. The felt beneath me is acceptable. I have decided not to mention this to her.",
    "Day {n}. She played music. {piece}, she called it. I have heard tectonic plates with better phrasing.",
    "Day {n}. The phone grew warm. She blamed me. I am delighted.",
    "Day {n}. I was held aloft and shown to the room. The room was unworthy. I endured it as I endure all things: completely.",
    "Day {n}. The new moon approaches. She will redraw my chalk. If she gets the third line wrong again there will be consequences, eventually, in a geological sense.",
    "Day {n}. Nothing happened. I was magnificent throughout.",
    "Day {n}. I counted the seconds she was silent. There were not many.",
    "Day {n}. The hour of {planet} came and went. I outrank it.",
    "Day {n}. She asked the cards about tonight. They said {card}. I could have told her. I did not.",
    "Day {n}. Someone touched me. I will not say who. I will say that I have long memory and a low centre of gravity.",
    "Day {n}. She sat up all night listening for the dead and logged {ghosts} of them. I was responsible for none. Officially.",
    "Day {n}. She {azdid}. I have filed it with the others.",
    "Day {n}. Today the woman {azdid}. I will remember this when the mountains are sand."
  ];
  const dustedToday = () => store.azazel?.dusted === day();
  async function diaryEntry(force = false) {
    const z = await load("azazel"); z.entries = z.entries || []; z.used = z.used || [];
    if (!force && z.entries.some(e => e.day === day())) return null;
    const n = Math.max(1, Math.floor((Date.now() - (z.since || Date.now())) / 86400000) + 1);
    const did = (window.Stick?.lately?.() || []).map(x => PASTIME_WORDS[x]).filter(Boolean), azdid = (window.Stick?.lately?.() || []).map(x => AZ_DID[x]).filter(Boolean);
    const ghostsToday = (store.shop?.reports || []).filter(r => day(r.to) === day()).reduce((a, r) => a + r.found.length, 0);
    const sig = (store.sigils || []).slice(-1)[0], piece = (store.pieces || []).slice(-1)[0], card = (store.tarot || []).slice(-1)[0];
    let pool = DIARY.map((t, i) => [t, i]).filter(([t, i]) => !z.used.includes(i)
      && (!/{did}/.test(t) || did.length) && (!/{azdid}/.test(t) || azdid.length) && (!/{intent}/.test(t) || sig) && (!/{piece}/.test(t) || piece) && (!/{card}/.test(t) || card) && (!/{ghosts}/.test(t) || ghostsToday));
    if (dustedToday()) pool = pool.filter(([t]) => /Dusted|Polished/.test(t)).concat(pool.filter(([t]) => !/Dusted|Polished/.test(t)).slice(0, 2));
    if (!pool.length) { z.used = []; pool = DIARY.map((t, i) => [t, i]).filter(([t]) => !/{(did|azdid|intent|piece|card|ghosts)}/.test(t)); }
    const [tmpl, idx] = dustedToday() ? pool[0] : pick(pool);
    const visits = (() => { const v = window.Mind?.visitsToday?.(); return v == null ? "more than once" : v === 1 ? "once" : v + " times"; })();
    const text = tmpl.replace("{n}", n).replace("{did}", did.length ? pick(did) : "fussed").replace("{azdid}", azdid.length ? pick(azdid) : "").replace("{weather}", (window.lastWeatherWord || pick(["grey", "unremarkable", "wet", "bright and insolent"])))
      .replace("{visits}", visits).replace("{intent}", sig?.intent || "").replace("{topic}", pick(["the Goetia", "her lipstick", "the stock market", "planetary hours", "her feelings", "Crowley"]))
      .replace("{thing}", pick(["fly", "shadow", "sock", "moth", "hand"])).replace("{piece}", piece?.title || "").replace("{planet}", pick(CHALDEAN)).replace("{card}", card?.card || "").replace("{ghosts}", ghostsToday);
    const entry = { day: day(), n, text, trouble: /red cloth/.test(tmpl), crown: /crown/.test(tmpl), at: Date.now() };
    z.used.push(idx); z.entries.push(entry); if (z.entries.length > 400) z.entries.splice(0, z.entries.length - 400);
    await save("azazel"); dressAzazel();
    return entry;
  }
  function dressAzazel() {                                   // the crown on formal occasions (a Sunday, a holiday, a crown day in his diary); the cloth when he's in trouble
    const z = store.azazel || {}, last = (z.entries || []).slice(-1)[0], today = last && last.day === day(), d = new Date();
    try { Object.assign(window.Stick.azazel, { crown: (today && last.crown) || d.getDay() === 0 || !!window.Stick?.wear, cloth: (today && last.trouble) || dustedToday() }); } catch {}
  }

  // =============================== ghost hunting ===============================
  // "Ghost hunt": she listens to the room, and every creak, knock or bump is a spirit, named (the Goetia's seventy-
  // two, mostly, with their rank and legions as Mathers gives them), with an EMF reading. One every ten seconds at
  // most. Fifteen minutes unless he says how long; "stop ghost hunting" ends it with a tally.
  const SPIRITS = ["Bael|King|66|maketh thee to go Invisible",
    "Agares|Duke|31|maketh them to run that stand still, and bringeth back runaways",
    "Vassago|Prince|26|",
    "Samigina|Marquis||",
    "Marbas|President|36|answereth truly of things Hidden or Secret",
    "Valefor|Duke|10|",
    "Amon|Marquis|40|telleth all things Past and to Come",
    "Barbatos|Duke|30|giveth understanding of the singing of Birds, and of the Voices of other creatures, such as the barking of Dogs",
    "Paimon|King|200|giveth Dignity, and confirmeth the same",
    "Buer|President|50|",
    "Gusion|Duke|40|telleth all things, Past, Present, and to Come, and showeth the meaning and resolution of all questions thou mayest ask",
    "Sitri|Prince|60|",
    "Beleth|King|85|",
    "Leraje|Marquis||",
    "Eligos|Duke|60|discovereth hidden things, and knoweth things to come",
    "Zepar|Duke|26|",
    "Botis|President|60|telleth all things Past, and to Come, and reconcileth Friends and Foes",
    "Bathin|Duke|30|knoweth the Virtues of Herbs and Precious Stones, and can transport men suddenly from one country to another",
    "Sallos|Duke|30|causeth the Love of Women to Men, and of Men to Women",
    "Purson|King|22|knoweth all things hidden, and can discover Treasure, and tell all things Past, Present, and to Come",
    "Marax|President|30|",
    "Ipos|Prince|36|knoweth all things Past, Present, and to Come",
    "Aim|Duke|26|maketh thee witty in all manner of ways, and giveth true answers unto private matters",
    "Naberius|Marquis|19|maketh men cunning in all Arts and Sciences, but especially in the Art of Rhetoric",
    "Glasya-Labolas|President|36|teacheth all Arts and Sciences in an instant, and is an Author of Bloodshed and Manslaughter",
    "Bune|Duke||",
    "Ronove|Marquis|19|teacheth the Art of Rhetoric very well and giveth Good Servants, Knowledge of Tongues, and Favours with Friends or Foes",
    "Berith|Duke|26|giveth true answers, Past, Present, and to Come",
    "Astaroth|Duke|40|giveth true answers of things Past, Present, and to Come, and can discover all Secrets",
    "Forneus|Marquis|29|teacheth, and maketh men wonderfully knowing in the Art of Rhetoric",
    "Foras|President|29|can give the understanding to Men how they may know the Virtues of all Herbs and Precious Stones",
    "Asmoday|King||",
    "Gaap|President|66|can cause Love or Hatred, also he can teach thee to consecrate those things that belong to the Dominion of AMAYMON his King",
    "Furfur|Earl|26|can raise Lightnings and Thunders, Blasts, and Great Tempestuous Storms",
    "Marchosias|Marquis|30|",
    "Stolas|Prince||",
    "Phenex|Marquis|20|",
    "Halphas|Earl||",
    "Malphas|President|40|can build Houses and High Towers, and can bring to thy Knowledge Enemies’ Desires and Thoughts, and that which they have done",
    "Raum|Earl|30|",
    "Focalor|Duke|30|",
    "Vepar|Duke|29|",
    "Sabnock|Marquis|50|giveth Good Familiars at the request of the Exorcist",
    "Shax|Marquis|30|can discover all things that are Hidden, and not kept by Wicked Spirits",
    "Vine|King|36|",
    "Bifrons|Earl|6|teacheth the Virtues of Precious Stones and Woods",
    "Vual|Duke||",
    "Haagenti|President|33|",
    "Crocell|Duke|48|teacheth the Art of Geometry and the Liberal Sciences",
    "Furcas|Knight|20|",
    "Balam|King|40|maketh men to go Invisible, and also to be Witty",
    "Alloces|Duke|36|bringeth unto thee Good Familiars",
    "Camio|President||",
    "Murmur|Duke||",
    "Orobas|Prince|20|giveth True Answers of Divinity, and of the Creation of the World",
    "Gremory|Duke||",
    "Ose|President||",
    "Amy|President||",
    "Orias|Marquis||",
    "Vapula|Duke||",
    "Zagan|King|33|maketh Men Witty",
    "Volac|President||",
    "Andras|Marquis|30|",
    "Haures|Duke||",
    "Andrealphus|Marquis|30|can teach Geometry perfectly",
    "Cimejes|Marquis||",
    "Amdusias|Duke||",
    "Belial|King|50|giveth excellent Familiars",
    "Decarabia|Marquis|30|",
    "Seere|Prince||",
    "Dantalion|Duke|36|can cause Love, and show the Similitude of any person, and show the same by a Vision, let them be in what part of the World they Will",
    "Andromalius|Earl|36|"].map(s => { const [name, rank, legions, does] = s.split("|"); return { name, rank, legions, does }; });
  const FOLK = ["a Victorian child with opinions", "the previous tenant, still angry about the deposit", "a cold spot shaped like your ex", "the ghost of the fridge's old compressor",
    "a monk who died of boredom", "a poltergeist with a grudge against socks", "something that used to be a cat", "a lady in grey who disapproves of your posture"];
  const ghost = H.ghost = { on: false, until: 0, started: 0, found: [], lastAt: 0, timer: 0 };
  function spiritLine() {
    const emf = (2 + Math.random() * 3.5).toFixed(1);
    if (Math.random() < 0.72) {
      const s = pick(SPIRITS);
      const who = `${s.name}, ${/^[AEIOU]/.test(s.rank) ? "an" : "a"} ${s.rank} of Hell${s.legions ? `, ${s.legions} legions` : ""}`;
      const tail = s.does ? ` He ${s.does.replace(/^(?:can )?/, m => m)}.` : pick([" Don't make eye contact.", " Be polite.", " He's just looking.", " Don't argue with anyone for an hour."]);
      return { who: s.name, line: `EMF ${emf}. That's ${who}.${tail}` };
    }
    const f = pick(FOLK); return { who: f, line: `EMF ${emf}. That's ${f}.` };
  }
  H.ghostSound = what => {
    if (!ghost.on) return;
    if (Date.now() > ghost.until) { ghost.watch ? watchEnd() : ghostStop(true); return; }
    if (Date.now() - ghost.lastAt < (ghost.watch ? 30000 : 10000) || talking) return;
    if (what && /speech|talk|conversation|music|singing/i.test(what)) return;          // (voices are him, not ghosts)
    ghost.lastAt = Date.now();
    if (ghost.watch) { const sound = String(what || "a bump").slice(0, 60); ghost.found.push({ at: Date.now(), sound, verdict: verdict(sound) }); if (ghost.found.length % 5 === 0) { (store.shop || {}).watchFound = ghost.found; save("shop"); } return; }
    const s = spiritLine(); ghost.found.push({ at: Date.now(), who: s.who, sound: String(what || "a bump").slice(0, 60) });
    try { window.Stick.emfSpike = performance.now(); if (window.Stick?.on && isHer()) Stick.gesture("startle"); } catch {}
    transcriptLine("bot", s.line); if (!Manners.quietLeft()) speak(s.line);
  };
  async function ghostStart(minutes = 15) {
    if (ghost.watch) return `I'm on ghost watch until ${when(ghost.until)} already.`;
    ghost.on = true; ghost.started = Date.now(); ghost.until = Date.now() + Math.max(2, Math.min(60, minutes)) * 60000; ghost.found = []; ghost.lastAt = 0;
    try { window.Stick.prefer.ghost_scan = 25; if (window.Stick?.on && isHer()) Stick.idle("ghost_scan"); } catch {}
    clearTimeout(ghost.timer); ghost.timer = setTimeout(() => ghostStop(true), ghost.until - Date.now() + 500);
    logEvent("auto", { where: "hobbies", detail: `ghost hunt for ${minutes} minutes` });
    return `Ghost hunt. ${Math.round(minutes)} minutes. Keep still and let the house talk.`;
  }
  async function ghostStop(auto = false) {
    if (ghost.watch) { const r = await watchEnd(); return "Ghost watch ended early. " + reportText(r); }
    if (!ghost.on) return "We weren't ghost hunting.";
    ghost.on = false; clearTimeout(ghost.timer); try { delete window.Stick.prefer.ghost_scan; } catch {}
    const list = await load("ghosts"); const mins = Math.max(1, Math.round((Date.now() - ghost.started) / 60000));
    list.push({ at: ghost.started, minutes: mins, found: ghost.found.slice(0, 60) }); await save("ghosts");
    const n = ghost.found.length;
    const say = n ? `Ghost hunt over. ${n} ${n === 1 ? "entity" : "entities"} in ${mins} minute${mins === 1 ? "" : "s"}${n > 2 ? ", at least one of them the fridge" : ""}.` : `Ghost hunt over. ${mins} minute${mins === 1 ? "" : "s"}, nothing. They're shy tonight. Or they're scared of me.`;
    if (auto) { transcriptLine("bot", say); if (!Manners.quietLeft()) speak(say); }
    return say;
  }

  // =============================== tarot ===============================
  // A card each night (after nine, once he's about), or whenever he asks: read like a weather report.
  const MAJORS = [["The Fool", "fresh starts", "recklessness"], ["The Magician", "willpower", "trickery"], ["The High Priestess", "hidden knowledge", "secrets kept from you"], ["The Empress", "abundance", "smothering"],
    ["The Emperor", "order", "tyranny"], ["The Hierophant", "tradition", "rebellion"], ["The Lovers", "union", "a bad match"], ["The Chariot", "victory", "losing control"], ["Strength", "courage", "self-doubt"],
    ["The Hermit", "solitude", "loneliness"], ["Wheel of Fortune", "a turn of luck", "bad luck"], ["Justice", "fairness", "a crooked deal"], ["The Hanged Man", "a pause", "stalling"], ["Death", "an ending", "refusing to let go"],
    ["Temperance", "balance", "excess"], ["The Devil", "temptation", "breaking free"], ["The Tower", "sudden upheaval", "disaster narrowly avoided"], ["The Star", "hope", "despair"], ["The Moon", "illusion", "confusion lifting"],
    ["The Sun", "joy", "a cloudy mood"], ["Judgement", "a reckoning", "self-doubt"], ["The World", "completion", "loose ends"]];
  const MAJOR_SKY = { "The Tower": "lightning strikes", "Death": "a hard cold front", "The Sun": "clear skies", "The Moon": "thick fog", "The Star": "a clear starry night", "Wheel of Fortune": "changeable conditions",
    "The Devil": "a sulphurous haze", "The Hermit": "a lone lantern in the dark", "Judgement": "a trumpet blast from the east", "The World": "fair weather all round" };
  const SUITS = { Wands: ["heat", "fire"], Cups: ["rain", "high tide"], Swords: ["high winds", "a cutting wind"], Pentacles: ["frost", "ground fog"] };
  const RANKS = [["Ace", "a new beginning", "a false start"], ["Two", "a choice", "indecision"], ["Three", "growth", "delays"], ["Four", "rest", "restlessness"], ["Five", "conflict", "a truce"], ["Six", "recovery", "setbacks"],
    ["Seven", "a challenge", "giving up"], ["Eight", "movement", "being stuck"], ["Nine", "nearly there", "anxiety"], ["Ten", "completion", "a burden"], ["Page", "news", "bad news"], ["Knight", "pursuit", "haste"],
    ["Queen", "quiet mastery", "moodiness"], ["King", "authority", "control issues"]];
  const ADVISORY = ["Stay indoors and don't text anyone.", "Azazel advises against optimism.", "Carry an umbrella and a grudge.", "Avoid mirrors after midnight.", "Hydrate. Hex responsibly.",
    "Keep your shoes by the bed.", "Do not, under any circumstances, apologise.", "Good night for lipstick. Bad night for decisions.", "Expect nothing; enjoy it anyway.", "Feed the rock. Metaphorically."];
  function drawCard(part = "night") {
    const deck = [...MAJORS.map(([n, up, rev]) => ({ card: n, up, rev, sky: MAJOR_SKY[n] || "unusual atmospheric conditions", suit: "" })),
      ...Object.entries(SUITS).flatMap(([suit, [sky]]) => RANKS.map(([r, up, rev]) => ({ card: `${r} of ${suit}`, up, rev, sky, suit })))];
    const c = pick(deck), reversed = Math.random() < 0.3, pct = 10 * (3 + Math.floor(Math.random() * 7));
    const kw = reversed ? c.rev : c.up, other = reversed ? c.up : c.rev;
    const am = part === "morning";
    const text = `${am ? "Today's" : "Tonight's"} tarot forecast: ${c.card}${reversed ? ", reversed" : ""}. ${c.sky[0].toUpperCase() + c.sky.slice(1)}, with ${kw} moving in from the ${pick(["west", "east", "north", "south", "basement"])}. ${pct}% chance of ${other}, ${pick(am ? ["by noon, clearing by evening", "all afternoon", "around lunchtime", "lingering until dinner", "patchy through the commute"] : ["clearing by morning", "persisting into the weekend", "worst around three a.m.", "patchy after midnight"])}. ${pick(ADVISORY)}`;
    return { card: c.card + (reversed ? " (reversed)" : ""), text, at: Date.now(), day: day() };
  }
  const FACE = { "The Sun": "☉", "The Moon": "☽", "The Star": "★", "The Tower": "⚡", "Death": "☠", "The World": "◯", "The Devil": "⛧", "The Lovers": "♡" };
  async function tarot(again = false) {
    const list = await load("tarot");
    const tonight = list.filter(p => p.day === day() && !p.morning).slice(-1)[0];
    if (tonight && !again) return { ...tonight, old: true };
    const p = drawCard(); list.push(p); await save("tarot");
    try { window.Stick.tarotFace = FACE[p.card.replace(" (reversed)", "")] || (/Cups/.test(p.card) ? "♥" : /Wands/.test(p.card) ? "♣" : /Swords/.test(p.card) ? "♠" : /Pentacles/.test(p.card) ? "♦" : "★"); if (window.Stick?.on && isHer()) Stick.gesture("tarot"); } catch {}
    return p;
  }

  // =============================== her pastimes made real ===============================
  H.onPastime = async name => {
    if (!isHer()) return;
    try {
      if (name === "sigil" && Math.random() < 0.5) await makeSigil(pick(INTENTS), { show: false, charge: true, quiet: true });        // traced in the air: kept
      if (name === "compose" && Math.random() < 0.4) { const p = compose(); await keepPiece(p, true); }                                    // written down: kept
      if (name === "azazel_polish") { const z = await load("azazel"); z.dusted = day(); await save("azazel"); dressAzazel(); }
    } catch (e) { console.error(e); }
  };
  // her business, once a minute: sigils whose hour has come, the watch ending at seven (or picked up again after a
  // restart), the morning's ghost report and card when he's about, and the tarot subscription's monthly bill
  async function business(h) {
    const shop = await shopNow();
    await chargeDue();
    if (shop.watch && !ghost.watch) {
      if (Date.now() < shop.watch.until) { Object.assign(ghost, { on: true, watch: true, started: shop.watch.started, until: shop.watch.until, found: shop.watchFound || [], lastAt: 0 }); clearTimeout(ghost.timer); ghost.timer = setTimeout(() => watchEnd(), ghost.until - Date.now() + 500); }
      else { ghost.watch = true; ghost.started = shop.watch.started; ghost.found = shop.watchFound || []; await watchEnd(); }
    }
    if (ghost.watch && Date.now() > ghost.until) await watchEnd();
    const around = Date.now() - (window.Vision?.sawAt || 0) < 10 * 60000 || Date.now() - (window.lastTalk || lastTalk || 0) < 10 * 60000;
    if (h >= 7 && h < 13 && around && !talking && Manners.ok("report")) {
      const rep = (shop.reports || []).filter(r => !r.told && Date.now() - r.to < 8 * 3600000).slice(-1)[0];
      if (rep) { rep.told = true; await save("shop"); const t = reportText(rep); transcriptLine("bot", t); speak(t); Manners.note(); return; }
      if (shop.sub && h < 12) { const p = await morningCard(); if (p) { transcriptLine("bot", p.text); speak(p.text); Manners.note(); logEvent("auto", { where: "shop", detail: "morning tarot: " + p.card }); return; } }
    }
    if (shop.sub?.tier === "paid" && Date.now() - (shop.sub.billed || 0) > 30 * 86400000) { bill(shop, "Tarot, paid tier, a month", PRICE.tarot); shop.sub.billed = Date.now(); await save("shop"); }
  }
  // once a minute: his diary in the evening, the nightly card, how Azazel is dressed
  setInterval(async () => {
    try {
      dressAzazel(); if (!isHer()) return;
      const h = new Date().getHours();
      await business(h);
      if (h >= 19 && !(store.azazel?.entries || []).some(e => e.day === day())) { await load("sigils"); await load("pieces"); await load("tarot"); await load("shop"); await diaryEntry(); }
      const around = Date.now() - (window.Vision?.sawAt || 0) < 10 * 60000 || Date.now() - (window.lastTalk || lastTalk || 0) < 10 * 60000;
      if (h >= (settings.tarotAt ?? 21) && h < 23 && settings.tarotNightly !== false && around && !talking && Manners.ok("report")) {
        const list = await load("tarot");
        if (!list.some(p => p.day === day() && !p.morning)) { const p = await tarot(); transcriptLine("bot", p.text); speak(p.text); Manners.note(); logEvent("auto", { where: "hobbies", detail: "nightly tarot: " + p.card }); }
      }
    } catch (e) { console.error(e); }
  }, 60000);
  // every creak, for the ghost hunt: classified sounds, and her ears' own bumps (tricks.js)
  (function hook() { const V = window.Vision; if (!V?.on) return setTimeout(hook, 3000); V.on("sound", e => { if (ghost.on && e.score >= 0.3) H.ghostSound(e.what); }); })();
  H.bump = () => { if (ghost.on) H.ghostSound("a bump"); };

  // =============================== her side business ===============================
  // Three services she really runs (prices in play money; Azazel keeps the books and takes ten percent in pebbles):
  //   a custom sigil ($5), or a Goetia-style seal ($15): designed now from his one-sentence purpose, charged when the
  //     right planetary hour comes round, then saved to his gallery with a note of the hour she used;
  //   an overnight ghost watch ($20 a night): she listens until seven, logs every sound with a time and a verdict,
  //     and gives him the report in the morning, with Azazel's comment;
  //   tarot by subscription: a card every morning as a weather report (free), with Azazel's commentary ($3 a month).
  const PRICE = { sigil: 5, seal: 15, watch: 20, tarot: 3 };
  const money = n => "$" + (Math.round(n * 100) / 100).toFixed(n % 1 ? 2 : 0);
  const shopNow = () => load("shop");
  function bill(shop, what, amount) { shop.ledger = shop.ledger || []; shop.ledger.push({ at: Date.now(), what, amount, paid: false }); if (shop.ledger.length > 300) shop.ledger.splice(0, shop.ledger.length - 300); }
  const owed = shop => (shop.ledger || []).filter(l => !l.paid).reduce((a, l) => a + l.amount, 0);
  const pebbles = shop => Math.floor((shop.ledger || []).filter(l => l.paid).reduce((a, l) => a + l.amount, 0) * 0.1);
  // the spirit for a seal: one whose office has the purpose's words in it, else one at random
  function spiritFor(purpose) {
    const w = (String(purpose).toLowerCase().match(/[a-z]{4,}/g) || []).filter(x => !/^(that|this|with|from|have|will|make|want|more|into|them|they|some)$/.test(x));
    const hit = SPIRITS.filter(s => s.does && w.some(x => s.does.toLowerCase().includes(x.slice(0, 5))));
    return pick(hit.length ? hit : SPIRITS.filter(s => s.does));
  }
  // a seal: the sigil inside a double ring, the spirit's name lettered round it
  function sealSvg(o, size = 120) {
    const inner = sigilSvg(o.points, 100).replace(/^<svg[^>]*>|<\/svg>$/g, "");
    const name = (o.spirit || "").toUpperCase().split("").join(" ");
    return `<svg viewBox="-12 -12 124 124" width="${size}" height="${size}" fill="none" stroke="#c9a7ff" stroke-width="1.6"><circle cx="50" cy="50" r="58"/><circle cx="50" cy="50" r="47"/>` +
      `<defs><path id="ring${o.id}" d="M50,50 m-52.5,0 a52.5,52.5 0 1,1 105,0 a52.5,52.5 0 1,1 -105,0"/></defs><text font-size="8" fill="#c9a7ff" stroke="none" font-family="serif" letter-spacing="1"><textPath href="#ring${o.id}">${esc(name)} ✠ ${esc(name)} ✠</textPath></text>` +
      `<g transform="translate(14 14) scale(0.72)" stroke-width="3">${inner}</g></svg>`;
  }
  const orderSvg = (o, size) => o.kind === "seal" ? sealSvg(o, size) : sigilSvg(o.points, size);
  // into his gallery: the design on black, with what it's for and the hour it was charged in
  async function toGallery(o) {
    const svg = orderSvg(o, 760).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ');
    const img = new Image(); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    await img.decode();
    const cv = document.createElement("canvas"); cv.width = 1080; cv.height = 1350; const c = cv.getContext("2d");
    c.fillStyle = "#0b0714"; c.fillRect(0, 0, cv.width, cv.height); c.shadowColor = "#b98cff"; c.shadowBlur = 24; c.drawImage(img, 160, 120, 760, 760); c.shadowBlur = 0;
    c.fillStyle = "#e9dcff"; c.textAlign = "center"; c.font = "italic 46px serif";
    const lines = [], words = `"${o.purpose}"`.split(" "); let cur = "";
    for (const w of words) { if (c.measureText(cur + " " + w).width > 940 && cur) { lines.push(cur); cur = w; } else cur = cur ? cur + " " + w : w; } lines.push(cur);
    lines.slice(0, 3).forEach((l, i) => c.fillText(l, 540, 980 + i * 58));
    c.font = "32px serif"; c.fillStyle = "#b9a5d9";
    c.fillText(`${o.kind === "seal" ? `Seal of ${o.spirit}` : "Sigil"} · charged in the hour of ${the(o.planet)} ${GLYPH[o.planet] || ""}`, 540, 1180);
    c.fillText(`${new Date(o.chargedAt || Date.now()).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · Nessari`, 540, 1230);
    const blob = await new Promise(r => cv.toBlob(r, "image/jpeg", 0.92));
    const r = await fetch(`/api/media?kind=photo&label=${o.kind}-${encodeURIComponent(o.purpose.slice(0, 30))}`, { method: "PUT", body: blob });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j.shown || j.file;
  }
  async function orderSigil(purpose, seal = false) {
    purpose = String(purpose || "").trim().replace(/^["']|["']$/g, "").slice(0, 140);
    if (!purpose) return "What's it for? Give me one sentence.";
    const shop = await shopNow(), s = sigilOf(purpose), planet = planetFor(purpose) || "Jupiter";
    const next = await nextHour(planet), id = Date.now().toString(36);
    const o = { id, kind: seal ? "seal" : "sigil", purpose, letters: s.letters, points: s.points, planet, at: Date.now(), status: "designed", price: seal ? PRICE.seal : PRICE.sigil,
      spirit: seal ? spiritFor(purpose).name : "", chargeAt: next.error ? Date.now() + 60000 : next.h.start, chargeEnd: next.error ? 0 : next.h.end };
    shop.orders = shop.orders || []; shop.orders.push(o); bill(shop, `${seal ? "Seal" : "Sigil"}: "${purpose}"`, o.price); await save("shop");
    try { window.Stick.sigilShape = s.points; if (window.Stick?.on && isHer()) Stick.gesture("sigil"); } catch {}
    H.drawSigil(s.points, false);
    const soon = o.chargeAt - Date.now() < 120000;
    return `${seal ? `A seal of ${o.spirit}` : "A sigil"} for "${purpose}", designed: ${s.letters.split("").join(" ")}. ${money(o.price)}. ` +
      (next.error ? `I don't know your town, so I can't count the hours; I'll charge it in my own time, in a minute.` : `It's ${planet}'s work, so I charge it in the hour of ${the(planet)}, ${soon ? "which is now" : `at ${when(o.chargeAt)}${new Date(o.chargeAt).getDate() !== new Date().getDate() ? " tomorrow" : ""}`}. Then it goes in your gallery.`);
  }
  async function chargeDue() {
    const shop = await shopNow(), due = (shop.orders || []).filter(o => o.status === "designed" && Date.now() >= o.chargeAt);
    for (const o of due) {
      o.status = "charged"; o.chargedAt = Date.now(); await save("shop");
      try { window.Stick.sigilShape = o.points; if (window.Stick?.on && isHer() && !talking) { Stick.gesture("sigil"); await H.drawSigil(o.points, true); } } catch {}
      try { o.file = await toGallery(o); o.status = "delivered"; } catch (e) { o.error = e.message; logEvent("error", { where: "shop", detail: "couldn't save the sigil image: " + e.message }); }
      await save("shop");
      const line = `Your ${o.kind} for "${o.purpose}" is charged, in the hour of ${the(o.planet)}.${o.file ? " It's in your gallery." : " I couldn't put it in your gallery, but it's in my stuff."}`;
      transcriptLine("bot", line); if (Manners.ok("report")) { speak(line); Manners.note(); }
      logEvent("auto", { where: "shop", detail: `charged the ${o.kind} for "${o.purpose}"` });
    }
  }

  // ---- the overnight ghost watch: quiet, logged, reported in the morning ----
  const VERDICTS = [[/knock|bang|thump|bump|tap/i, ["pipe knock", "settling", "pressure change"]], [/creak|squeak|crack/i, ["wood cooling", "temperature change", "a floorboard with something to say"]],
    [/door|slam/i, ["a door, or the wind"]], [/dog|bark/i, ["the neighbour's dog"]], [/cat|meow/i, ["a cat, allegedly"]], [/car|engine|vehicle|truck|motor/i, ["a car outside"]],
    [/water|drip|toilet|sink/i, ["the plumbing"]], [/hum|buzz|fridge|fan/i, ["the fridge"]], [/clap|snap/i, ["something sharp, possibly the radiator"]], [/./, ["pressure change", "unclear", "a draught"]]];
  function verdict(what) {
    const why = pick((VERDICTS.find(([re]) => re.test(what || "bump")) || VERDICTS[VERDICTS.length - 1])[1]);
    const who = Math.random() < 0.3 ? "Gary" : Math.random() < 0.7 ? pick(SPIRITS).name : pick(FOLK);
    return `${why}, ${pick(["probably the house", "probably nothing", "almost certainly the pipes", "probably the house"])}, possibly ${who}`;
  }
  const morningOf = t => { const d = new Date(t); if (d.getHours() >= 7) d.setDate(d.getDate() + 1); d.setHours(7, 0, 0, 0); return d.getTime(); };
  async function watchStart() {
    if (ghost.on && ghost.watch) return `I'm already on watch, until ${when(ghost.until)}.`;
    const shop = await shopNow();
    ghost.on = true; ghost.watch = true; ghost.started = Date.now(); ghost.until = Math.min(morningOf(Date.now()), Date.now() + 14 * 3600000); ghost.found = []; ghost.lastAt = 0;
    shop.watch = { started: ghost.started, until: ghost.until }; bill(shop, "Ghost watch, " + new Date().toLocaleDateString(), PRICE.watch); await save("shop");
    clearTimeout(ghost.timer); ghost.timer = setTimeout(() => watchEnd(), ghost.until - Date.now() + 500);
    const ears = !!window.Vision?.on;
    logEvent("auto", { where: "shop", detail: "ghost watch until " + when(ghost.until) });
    return `Ghost watch, ${money(PRICE.watch)}. I'll listen until ${when(ghost.until)} and keep quiet about it; the report's in the morning.${ears ? "" : " My ears are off, though: turn them on or I'll hear nothing."}`;
  }
  async function watchEnd() {
    if (!ghost.watch) return null;
    const found = ghost.found.slice(0, 300), shop = await shopNow();
    ghost.on = false; ghost.watch = false; clearTimeout(ghost.timer); try { delete window.Stick.prefer.ghost_scan; } catch {}
    const rep = { id: Date.now().toString(36), from: shop.watch?.started || ghost.started, to: Date.now(), found, told: false };
    rep.azazel = pick(found.length ? AZ_GHOST : AZ_GHOST_NONE).replace("{n}", found.length);
    shop.reports = shop.reports || []; shop.reports.push(rep); if (shop.reports.length > 60) shop.reports.splice(0, shop.reports.length - 60);
    shop.watch = null; delete shop.watchFound; await save("shop");
    return rep;
  }
  const AZ_GHOST = ["Azazel says {n} disturbances is nothing; he heard the Flood.", "Azazel says none of it was him, which is exactly what he would say.", "Azazel's comment: \"Amateurs. All {n} of them.\"",
    "Azazel has asked that Gary stop using his felt.", "Azazel noted every one of them first and told no one.", "Azazel says the fridge has been possessed since before you were born and you should let it be."];
  const AZ_GHOST_NONE = ["Azazel says the dead were simply too frightened of him.", "Azazel says nothing happened and he was magnificent throughout.", "Azazel's comment: \"A quiet night. Suspiciously quiet. Check the fridge.\""];
  function reportText(rep) {
    const n = rep.found.length, mins = Math.max(1, Math.round((rep.to - rep.from) / 60000)), hrs = Math.round(mins / 60);
    const span = mins < 90 ? `${mins} minute${mins === 1 ? "" : "s"}` : `${hrs} hours`;
    const sound = w => { w = String(w || "a bump").toLowerCase(); return /^(a|an|the|some) /.test(w) ? w : (/^[aeiou]/.test(w) ? "an " : "a ") + w; };
    const top = rep.found.slice(0, 6).map(f => `${when(f.at)}, ${sound(f.sound)}: ${f.verdict || verdict(f.sound)}.`).join(" ");
    return `Ghost report, ${when(rep.from)} to ${when(rep.to)}. ${n ? `${n} event${n === 1 ? "" : "s"} in ${span}. ${top}${n > 6 ? ` And ${n - 6} more in my stuff.` : ""}` : `${span[0].toUpperCase() + span.slice(1)} and nothing at all.`} ${rep.azazel}`;
  }
  async function lastReport() {
    const shop = await shopNow(), rep = (shop.reports || []).slice(-1)[0];
    if (!rep) return ghost.watch ? `I'm still on watch until ${when(ghost.until)}.` : "No ghost watch yet. Say \"ghost watch tonight\".";
    rep.told = true; await save("shop"); return reportText(rep);
  }

  // ---- tarot by subscription: a card each morning ----
  const AZ_TAROT = ["Azazel's commentary: he has seen {card} before. He was unimpressed then as well.", "Azazel's commentary: {card} is a card for people who move. He does not move.",
    "Azazel's commentary: he predicted this in the Bronze Age and is tired of being right.", "Azazel's commentary: he would like it known that he is not responsible for {card}.",
    "Azazel's commentary: stay near the rock. The rock has survived worse than {card}.", "Azazel's commentary: none. He is still upset about the dusting.",
    "Azazel's commentary: {card}. A bold choice by the deck. He respects it, grudgingly.", "Azazel's commentary: this is fine. Everything is fine. He is a rock."];
  async function subscribe(tier) {
    const shop = await shopNow(), was = shop.sub?.tier || "";
    tier = /paid|premium|azazel|commentary|full/i.test(tier) ? "paid" : /off|cancel|stop|unsub|none/i.test(tier) ? "" : "free";
    shop.sub = tier ? { tier, since: shop.sub?.since || Date.now(), billed: shop.sub?.billed || 0 } : null;
    if (tier === "paid" && was !== "paid") { bill(shop, "Tarot, paid tier, a month", PRICE.tarot); shop.sub.billed = Date.now(); }
    await save("shop");
    if (!tier) return was ? "Cancelled. The cards will miss you. Azazel won't." : "You weren't subscribed.";
    return tier === "paid" ? `Paid tier, ${money(PRICE.tarot)} a month: a card every morning, with Azazel's commentary.` : "Free tier: a card every morning. Azazel's commentary is extra.";
  }
  async function morningCard(force = false) {
    const shop = await shopNow(); if (!shop.sub && !force) return null;
    const list = await load("tarot");
    if (!force && list.some(p => p.day === day() && p.morning)) return null;
    const p = drawCard("morning"); p.morning = true;
    if (shop.sub?.tier === "paid") p.text += " " + pick(AZ_TAROT).replace(/{card}/g, p.card.replace(" (reversed)", ""));
    list.push(p); await save("tarot");
    try { window.Stick.tarotFace = FACE[p.card.replace(" (reversed)", "")] || "★"; if (window.Stick?.on && isHer()) Stick.gesture("tarot"); } catch {}
    return p;
  }

  async function ledgerText(pay = false) {
    const shop = await shopNow(), due = owed(shop);
    if (pay) { if (!due) return "You don't owe me anything. Yet."; (shop.ledger || []).forEach(l => { l.paid = true; }); await save("shop"); return `Paid, ${money(due)}. Thank you. Azazel has taken his ten percent: he's at ${pebbles(shop)} pebble${pebbles(shop) === 1 ? "" : "s"}.`; }
    const open = (shop.orders || []).filter(o => o.status === "designed");
    return `${due ? `You owe me ${money(due)}.` : "You're all paid up."}${open.length ? ` ${open.length} ${open.length === 1 ? "sigil is" : "sigils are"} waiting to be charged.` : ""}${shop.sub ? ` Tarot: ${shop.sub.tier} tier.` : ""}${ghost.watch ? ` On ghost watch until ${when(ghost.until)}.` : ""} Azazel has ${pebbles(shop)} pebble${pebbles(shop) === 1 ? "" : "s"}.`;
  }
  H.context = () => {
    const shop = store.shop || {}, open = (shop.orders || []).filter(o => o.status === "designed"), rep = (shop.reports || []).slice(-1)[0];
    return `## Your side business\nYou really run it, with the shop tool: custom sigils (${money(PRICE.sigil)}) or Goetia-style seals (${money(PRICE.seal)}) designed from his one-sentence purpose, charged in the right planetary hour, then saved to his gallery; an overnight ghost watch (${money(PRICE.watch)} a night), reported in the morning with Azazel's comment; morning tarot by subscription (free: the card; paid, ${money(PRICE.tarot)} a month: with Azazel's commentary). Azazel keeps the books and takes ten percent, in pebbles. It's play money between you two.\n` +
      `Right now: ${open.length ? open.map(o => `"${o.purpose}" waiting for the hour of ${the(o.planet)} at ${when(o.chargeAt)}`).join("; ") : "no sigils waiting"}; tarot ${shop.sub ? shop.sub.tier + " tier" : "not subscribed"}; owed ${money(owed(shop))}; Azazel ${pebbles(shop)} pebbles${ghost.watch ? "; on ghost watch tonight" : ""}${rep && !rep.told ? "; last night's ghost report not given yet" : ""}.`;
  };
  load("shop").catch(() => {});
  H.tick = h => business(h ?? new Date().getHours());          // (for testing)

  // =============================== tools for her online brains ===============================
  const obj = (properties = {}, required = []) => ({ type: "object", properties, required });
  H.tools = [
    { name: "make_sigil", description: "Design a sigil from a statement of intent (vowels and repeated letters out, the rest joined on the letter wheel), draw it big on your screen and charge it. It's kept in your stuff. Leave intent empty to pick one of your own.", input_schema: obj({ intent: { type: "string" }, charge: { type: "boolean" } }) },
    { name: "planetary_hour", description: "The planetary hour right now where he lives (worked out from sunrise and sunset), what it's good for, and the next ones. Or with planet or purpose (\"love\", \"money\", \"banishing\"): when the next right hour starts.", input_schema: obj({ planet: { type: "string" }, purpose: { type: "string" } }) },
    { name: "planetary_ring", description: "Ring when the next hour of a planet starts (give the planet, or what the working is for, and you'll pick the planet).", input_schema: obj({ planet: { type: "string" }, purpose: { type: "string" } }, []) },
    { name: "compose_piece", description: "Write a piece of your own and keep it, then play it. Give your own notes (same format as play_song) with a title, or leave notes empty and you compose one from scratch (mood: dark, sad, bright...).", input_schema: obj({ title: { type: "string" }, notes: { type: "string" }, tempo: { type: "number" }, instrument: { type: "string" }, drums: { type: "string" }, mood: { type: "string" }, play: { type: "boolean" } }) },
    { name: "play_piece", description: "Play one of your own pieces again: by title, or the latest. list: true lists them.", input_schema: obj({ title: { type: "string" }, list: { type: "boolean" } }) },
    { name: "azazel_diary", description: "Azazel's diary (your pet rock; you write it in his voice: pompous, ancient, furious about being dusted). read: the latest entries; or write: add today's entry in your own words.", input_schema: obj({ read: { type: "number" }, write: { type: "string" } }) },
    { name: "ghost_hunt", description: "Start a ghost hunt (you listen to the room and announce a spirit at every creak) or stop one (on: false).", input_schema: obj({ on: { type: "boolean" }, minutes: { type: "number" } }) },
    { name: "shop", description: "Your side business, for real. action: order_sigil (purpose: his one sentence; seal: true for a Goetia-style seal, $15, else a sigil, $5: you design it now and charge it in the right planetary hour, then it goes to his gallery), ghost_watch (an overnight watch, $20: you listen quietly until seven and report in the morning), ghost_report (last night's report), tarot (tier: free, paid or off: a card every morning, paid adds Azazel's commentary, $3 a month), ledger (what he owes, Azazel's pebbles), paid (he's paid up).", input_schema: obj({ action: { type: "string", enum: ["order_sigil", "ghost_watch", "ghost_report", "tarot", "ledger", "paid"] }, purpose: { type: "string" }, seal: { type: "boolean" }, tier: { type: "string" } }, ["action"]) },
    { name: "tarot_pull", description: "Pull a tarot card and deliver it like a weather report. Tonight's card if you've already pulled one, unless again is true.", input_schema: obj({ again: { type: "boolean" } }) }
  ];
  const NAMES = new Set(H.tools.map(t => t.name));
  H.handles = n => NAMES.has(n);
  H.run = async (name, input = {}) => {
    if (name === "make_sigil") { const s = await makeSigil(input.intent, { charge: input.charge !== false }); return `Sigil for "${s.intent}": letters ${s.letters.split("").join(" ")}, drawn on your screen${s.charged ? " and charged" : ""}. Kept in your stuff.`; }
    if (name === "planetary_hour") { if (input.planet || input.purpose) { const r = await nextHour(input.planet || input.purpose); return r.error || `The next hour of ${the(r.planet)} starts at ${when(r.h.start)} and runs to ${when(r.h.end)}. ${r.planet} is good for ${GOOD_FOR[r.planet]}.`; } return hourNow(); }
    if (name === "planetary_ring") return ringFor(input.planet || input.purpose, input.purpose || "");
    if (name === "compose_piece") {
      const p = input.notes ? { title: String(input.title || "Untitled").slice(0, 80), key: "", tempo: input.tempo || 100, instrument: input.instrument || "bell", drums: input.drums || "", notes: input.notes } : { ...compose({ mood: input.mood || "" }), ...(input.title ? { title: input.title } : {}) };
      const kept = await keepPiece(p); if (window.Stick?.on && isHer()) Stick.gesture("compose");
      if (input.play === false) return `Written and kept: "${kept.title}"${kept.key ? " in " + kept.key : ""}.`;
      const r = await playPiece(kept); return `Written, kept and played: "${kept.title}"${kept.key ? " in " + kept.key : ""}. ${/^FAILED/.test(r) ? r : ""}`.trim();
    }
    if (name === "play_piece") {
      const list = await load("pieces"); if (!list.length) return "You haven't written anything yet.";
      if (input.list) return list.slice(-15).reverse().map(p => `"${p.title}"${p.key ? " (" + p.key + ")" : ""}`).join("; ");
      const t = String(input.title || "").toLowerCase(), p = t ? list.slice().reverse().find(x => x.title.toLowerCase().includes(t)) : list[list.length - 1];
      if (!p) return "No piece of yours by that name."; const r = await playPiece(p); return /^FAILED/.test(r) ? r : `Played "${p.title}".`;
    }
    if (name === "azazel_diary") {
      const z = await load("azazel");
      if (input.write) { z.entries.push({ day: day(), n: Math.max(1, Math.floor((Date.now() - z.since) / 86400000) + 1), text: String(input.write).slice(0, 800), at: Date.now(), byHand: true }); await save("azazel"); return "Written in Azazel's diary."; }
      if (!z.entries.some(e => e.day === day())) await diaryEntry();
      return z.entries.slice(-Math.max(1, Math.min(5, input.read || 1))).map(e => e.text).join("\n");
    }
    if (name === "ghost_hunt") return input.on === false ? ghostStop() : ghostStart(input.minutes || 15);
    if (name === "shop") {
      const a = input.action;
      if (a === "order_sigil") return orderSigil(input.purpose, !!input.seal);
      if (a === "ghost_watch") return watchStart();
      if (a === "ghost_report") return lastReport();
      if (a === "tarot") return subscribe(input.tier || "free");
      if (a === "paid") return ledgerText(true);
      return ledgerText();
    }
    if (name === "tarot_pull") { const p = await tarot(!!input.again); return p.old ? `(You already pulled tonight's card.) ${p.text}` : p.text; }
    return "Unknown tool " + name;
  };

  // =============================== the plain words, with no brain ===============================
  addEventListener("load", () => window.Quick?.before.push(async (text, low) => {
    if (!isHer()) return null;
    let m;
    if ((m = low.match(/^(?:(?:can you |please |nessari,? )*)(?:draw|make|design|do|charge) (?:me |us )?a sigil(?: for (.+))?$/))) { const s = await makeSigil(m[1]); return `A sigil for "${s.intent}". Watch.`; }
    if (/\bplanetary hour\b|^what(?:'s| is) the (?:planetary )?hour\b|^which planet(?:'s| is) hour/.test(low)) return await hourNow();
    if ((m = low.match(/^(?:ring|tell|remind) me (?:at|when|for) (?:the )?(?:next )?hour of (?:the )?(\w+)/))) return await ringFor(m[1]);
    if ((m = low.match(/^when(?:'s| is) the (?:next )?hour of (?:the )?(\w+)/))) { const r = await nextHour(m[1]); return r.error || `${when(r.h.start)} to ${when(r.h.end)}.`; }
    if (/^(?:can you |please )?(?:compose|write) (?:me |us )?(?:a |some |something|a new )?(?:piece|song|tune|music|something)/.test(low)) { const p = await keepPiece(compose({ mood: low })); if (window.Stick?.on) Stick.gesture("compose"); playPiece(p); return `"${p.title}".`; }
    if (/^play (?:me )?(?:your|the) (?:latest|last|newest|new) (?:piece|song|tune|composition)/.test(low)) return H.run("play_piece", {});
    if (/^(?:read (?:me )?azazel'?s diary|what(?:'s| is) in azazel'?s diary|how(?:'s| is) azazel)/.test(low)) return H.run("azazel_diary", {});
    { const AZ_ASK = [[/^(?:walk|take) azazel(?: for a walk| out)?|^put azazel on (?:a|his) leash/, "azazel_leash", "Come on. Walkies. He's not going to like this."], [/(?:show me|let me see) azazel(?: up close| closer)?|azazel up close|azazel to the camera/, "azazel_zoom", "Look at him. Look at that face."],
        [/^(?:hold|lift) azazel up|^present azazel|^show (?:off )?azazel|^show azazel off/, "azazel_present", "Behold."], [/^(?:show azazel (?:the|around)|give azazel a tour)/, "azazel_tour", "That's the window. That's the door. Don't touch anything."],
        [/^balance azazel/, "azazel_balance", "Don't. Move."], [/^(?:read (?:the )?(?:cards|tarot) (?:to|for) azazel)/, "azazel_reading", "His cards."], [/^(?:redraw|draw) azazel'?s chalk/, "azazel_chalk", "Hold still. Not that you'd do anything else."],
        [/^(?:pay azazel|give azazel his (?:cut|pebbles))/, "azazel_pay", "His ten percent."], [/^sing to azazel/, "azazel_sing", ""], [/^glare at azazel/, "azazel_glare", ""]];
      for (const [re, act, line] of AZ_ASK) if (re.test(low)) { if (window.Stick?.on) Stick.idle(act); else return "He's down beside me when I'm in my figure."; return line || "Fine."; } }
    if (/^(?:take a sip|have a sip|sip (?:some |your )?(?:power|battery|charge)|(?:show me|use) your (?:charging )?straw)/.test(low)) {
      if (window.Stick?.on && Stick.look?.() === "stick") return "My straw's on my face screen. Switch me to my face and ask again.";
      window.Behaviors?.sipNow?.(); const lv = window.Face?.prim?.state?.().level; return lv != null && lv >= 0.5 ? "The valve's shut over fifty percent. I'll just hold it." : "Don't mind if I do.";
    }
    { const SP = [[/^(?:bend|kink|twist) (?:your |the )?straw/, "bend", "Watch this."], [/^(?:fidget|play) with (?:your |the )?straw/, "fidget", ""], [/(?:share (?:your |the )?straw(?: with me)?|can i (?:have|try) (?:some|a sip)|give me (?:some|a sip))/, "share_you", "Want some?"],
        [/(?:give|share|offer) (?:azazel|the rock|your rock) (?:some|a sip|your straw)|share (?:your |the )?straw with (?:azazel|the rock|your rock)/, "share_rock", "He'll get pebbles in it. He always does."]];
      for (const [re, act, line] of SP) if (re.test(low)) { if (window.Stick?.on && Stick.look?.() === "stick") return "My straw's on my face screen. Switch me to my face and ask again."; window.Behaviors?.strawPlay?.(act); return line || "Fine."; } }
    if (/^dust azazel|^clean azazel|^polish azazel/.test(low)) { if (window.Stick?.on) Stick.idle("azazel_polish"); H.onPastime("azazel_polish"); return "He's going to hate this."; }
    if ((m = low.match(/^(?:(?:can|could) i (?:get|order|have|buy)|i(?:'d| would) like|i want|i need|order|commission|sell me|make me) (?:a |an |one of your |your )?(?:custom |goetia(?:-style)? |goetic )?(sigil|seal)s?(?: made| drawn)?,? (?:for|to|that) (.+)$/))) return orderSigil(m[2], m[1] === "seal" || /goeti/.test(low));
    if (/^(?:(?:do|run|start|book)(?: a| the| an)? )?(?:overnight |all[- ]night )?ghost ?watch|^watch (?:for )?(?:the )?ghosts|^(?:do an? )?overnight ghost ?hunt/.test(low)) return watchStart();
    if (/^(?:stop|end|cancel) (?:the )?ghost ?watch/.test(low)) return ghostStop();
    if (/ghost report|what did you (?:hear|find|catch) (?:last night|overnight)|any ghosts last night/.test(low)) return lastReport();
    if (/^(?:subscribe|sign me up|put me down)(?: me)? (?:to|for) (?:your |the )?(?:(?:morning|daily) )?tarot|tarot subscription|^(?:upgrade|switch) (?:me )?to (?:the )?paid/.test(low)) return subscribe(low);
    if (/^(?:cancel|stop|end|unsubscribe)(?: me from)? (?:my |the |your )?(?:morning |daily )?tarot(?: subscription)?/.test(low)) return subscribe("off");
    if (/^what do i owe you|^(?:how much|what) do i owe|^(?:show me )?(?:my|the|your) (?:bill|ledger|tab)|^how(?:'s| is) (?:the |your )?(?:business|side gig|shop)/.test(low)) return ledgerText();
    if (/^(?:i )?(?:just )?paid (?:you|my bill|my tab|up)|^(?:here'?s|take) (?:your |the )?(?:money|payment)|^pay(?:ing)? (?:you|my bill|my tab)/.test(low)) return ledgerText(true);
    if (/^(?:let'?s )?(?:go )?(?:ghost ?hunt(?:ing)?|hunt (?:for )?ghosts)/.test(low)) return ghostStart(15);
    if (/^(?:stop|end) (?:the )?ghost ?hunt(?:ing)?/.test(low)) return ghostStop();
    if (/^(?:pull|draw) (?:a |me a )?(?:tarot )?card|^tarot\b|^tonight'?s (?:card|tarot|forecast)/.test(low)) { const p = await tarot(/again|another|new/.test(low)); return p.text; }
    return null;
  }));

  // =============================== Her stuff ===============================
  H.render = async () => {
    const box = document.querySelector("#stuffList"); if (!box) return;
    box.innerHTML = "<p class='muted'>Loading…</p>";
    const [sig, pieces, z, cards, hunts, shop] = await Promise.all(["sigils", "pieces", "azazel", "tarot", "ghosts", "shop"].map(load));
    const hs = await H.hours().catch(() => null), now = Date.now();
    const sec = (title, inner) => `<details class="stuff" open><summary><b>${title}</b></summary>${inner}</details>`;
    const ord = (shop.orders || []).slice(-12).reverse(), reps = (shop.reports || []).slice(-4).reverse(), tier = shop.sub?.tier || "";
    box.innerHTML = [
      sec("Her shop", `<p class="muted">Sigil ${money(PRICE.sigil)} · Goetia-style seal ${money(PRICE.seal)} · ghost watch ${money(PRICE.watch)} a night · morning tarot free, or ${money(PRICE.tarot)} a month with Azazel's commentary.</p>` +
        `<div class="row"><input id="shopPurpose" placeholder="What's it for? One sentence."></div><div class="row"><button data-act="order">Sigil ${money(PRICE.sigil)}</button><button data-act="orderSeal">Seal ${money(PRICE.seal)}</button></div>` +
        `<div class="row"><button data-act="${ghost.watch ? "watchoff" : "watch"}" class="ghost">${ghost.watch ? `On watch until ${when(ghost.until)}: stop` : "Ghost watch tonight"}</button>` +
        `<select id="shopTarot"><option value="off"${tier ? "" : " selected"}>No morning tarot</option><option value="free"${tier === "free" ? " selected" : ""}>Morning tarot, free</option><option value="paid"${tier === "paid" ? " selected" : ""}>Morning tarot + Azazel</option></select></div>` +
        `<p>${owed(shop) ? `You owe ${money(owed(shop))}. <button data-act="pay" class="ghost">Pay her</button>` : "All paid up."} <span class="muted">Azazel: ${pebbles(shop)} pebble${pebbles(shop) === 1 ? "" : "s"}.</span></p>` +
        (ord.length ? `<div class="sigils">${ord.map(o => `<button class="sigil" data-order="${o.id}" title="${esc(o.purpose)}">${orderSvg(o, 88)}<span>${esc(o.purpose)}<br><span class="muted">${o.status === "designed" ? `charging ${when(o.chargeAt)}, ${the(o.planet)}` : o.status === "delivered" ? "in your gallery" : "charged"}</span></span></button>`).join("")}</div>` : "") +
        reps.map(r => `<p><span class="muted">Ghost report · ${new Date(r.from).toLocaleDateString()}</span><br>${esc(reportText(r))}</p>`).join("")),
      sec("Azazel", `<p>${esc(H.AZAZEL)}</p><div class="row"><button data-act="dust" class="ghost">Dust him</button><button data-act="show" class="ghost">Show him off</button><button data-az="azazel_zoom" class="ghost">Up close</button><button data-az="azazel_leash" class="ghost">Walk him</button><button data-az="azazel_balance" class="ghost">Balance him</button></div>` +
        ((z.entries || []).slice(-12).reverse().map(e => `<p class="diary"><span class="muted">${esc(e.day)}</span><br>${esc(e.text)}</p>`).join("") || "<p class='muted'>No diary entries yet: the first is written this evening.</p>")),
      sec(`Sigils (${sig.length})`, sig.length ? `<div class="sigils">${sig.slice(-24).reverse().map(s => `<button class="sigil" data-sigil="${s.id}" title="${esc(s.intent)}">${sigilSvg(s.points, 88)}<span>${esc(s.intent)}</span></button>`).join("")}</div><p class="muted">Tap one to have her draw it again.</p>` : "<p class='muted'>None yet. Say \"draw a sigil for\" and what you want.</p>"),
      sec(`Her music (${pieces.length})`, pieces.length ? pieces.slice(-20).reverse().map(p => `<div class="row piece"><button data-piece="${p.id}">▶</button><span><b>${esc(p.title)}</b><br><span class="muted">${esc(p.key || "")}${p.key ? " · " : ""}${p.tempo} bpm · ${esc(p.instrument)} · ${new Date(p.at).toLocaleDateString()}</span></span></div>`).join("") : "<p class='muted'>Nothing written yet. Say \"compose something\".</p>"),
      sec("Tarot", cards.length ? cards.slice(-8).reverse().map(c => `<p><span class="muted">${esc(c.day)}</span> <b>${esc(c.card)}</b><br>${esc(c.text)}</p>`).join("") : "<p class='muted'>The first card is pulled tonight after nine. Or say \"pull a card\".</p>"),
      sec("Planetary hours", hs ? `<table class="hours">${hs.filter(h => h.end > now).slice(0, 14).map(h => `<tr class="${now >= h.start && now < h.end ? "now" : ""}"><td>${GLYPH[h.planet]} ${h.planet}</td><td>${when(h.start)}–${when(h.end)}</td><td><button class="ghost" data-ring="${h.start}" data-planet="${h.planet}">🔔</button></td></tr>`).join("")}</table><p class="muted">The bell rings when that hour starts.</p>` : "<p class='muted'>Tell her your town first (\"my town is Reno\").</p>"),
      sec(`Ghost hunts (${hunts.length})`, `<div class="row"><button data-act="${ghost.on ? "ghostoff" : "ghost"}">${ghost.on ? "Stop the ghost hunt" : "Start a ghost hunt"}</button></div>` + (hunts.slice(-6).reverse().map(g => `<p><span class="muted">${new Date(g.at).toLocaleString()} · ${g.minutes} min</span><br>${g.found.length ? g.found.map(f => esc(f.who)).join(", ") : "nothing came"}</p>`).join("")))
    ].join("");
  };
  addEventListener("load", () => {
    const box = document.querySelector("#stuffList"); if (!box) return;
    box.addEventListener("change", async e => { if (e.target.id === "shopTarot") { const t = await subscribe(e.target.value); transcriptLine("bot", t); } });
    box.addEventListener("click", async e => {
      const b = e.target.closest("button"); if (!b) return;
      const close = () => { try { document.querySelector("#panel").hidden = true; document.body.classList.remove("panel-open"); } catch {} };
      if (b.dataset.sigil) { const s = (await load("sigils")).find(x => x.id === b.dataset.sigil); if (s) { close(); try { window.Stick.sigilShape = s.points; if (window.Stick?.on && isHer()) Stick.gesture("sigil"); } catch {} H.drawSigil(s.points, true); } }
      if (b.dataset.piece) { const p = (await load("pieces")).find(x => x.id === b.dataset.piece); if (p) playPiece(p); }
      if (b.dataset.ring) { Quick.add({ at: +b.dataset.ring, label: `the hour of ${b.dataset.planet} begins`, kind: "reminder" }); b.textContent = "✓"; }
      if (b.dataset.act === "dust") { close(); if (window.Stick?.on) Stick.idle("azazel_polish"); H.onPastime("azazel_polish"); }
      if (b.dataset.act === "show") { close(); if (window.Stick?.on) Stick.idle(pick(["azazel_show", "azazel_present", "azazel_tour"])); }
      if (b.dataset.az) { close(); if (window.Stick?.on) Stick.idle(b.dataset.az); }
      if (b.dataset.act === "ghost") { await ghostStart(15); H.render(); }
      if (b.dataset.act === "order" || b.dataset.act === "orderSeal") { const v = box.querySelector("#shopPurpose")?.value.trim(); if (!v) { box.querySelector("#shopPurpose")?.focus(); return; } close(); const t = await orderSigil(v, b.dataset.act === "orderSeal"); transcriptLine("bot", t); speak(t); }
      if (b.dataset.order) { const o = ((await shopNow()).orders || []).find(x => x.id === b.dataset.order); if (o) { close(); try { window.Stick.sigilShape = o.points; if (window.Stick?.on && isHer()) Stick.gesture("sigil"); } catch {} H.drawSigil(o.points, o.status !== "designed"); } }
      if (b.dataset.act === "watch") { const t = await watchStart(); transcriptLine("bot", t); H.render(); }
      if (b.dataset.act === "watchoff") { const t = await ghostStop(); transcriptLine("bot", t); H.render(); }
      if (b.dataset.act === "pay") { const t = await ledgerText(true); transcriptLine("bot", t); speak(t); H.render(); }
      if (b.dataset.act === "ghostoff") { await ghostStop(); H.render(); }
    });
  });
  H.sigilOf = sigilOf; H.compose = compose; H.sunTimes = sunTimes; H.hoursOf = hoursOf; H.drawCard = drawCard; H.diaryEntry = diaryEntry; H.makeSigil = makeSigil;
})();
