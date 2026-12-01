/* The phone she lives in, and the world outside the window.
   Like quick.js and jobs.js these are done on the spot, with no brain:

     volume          "volume up", "quieter", "volume to 60 percent", "mute", "full volume", "how loud are you"
     brightness      "brighter", "dim the screen", "brightness to 40 percent", "auto brightness"
     notifications   "read my notifications", "what did I miss"; "announce my notifications" / "stop announcing"
     weather         "what's the weather", "weather tomorrow", "will it rain", "weather in Denver", "my town is Reno"
     look-ups        "look up the Hoover Dam", then "tell me more"

   Volume, brightness and notifications are the phone's own and need no internet (they go through the Termux:API
   app). Weather and look-ups are the two things here that do need internet: with none, she says so, and for the
   weather tells him what it was the last time she could check. */
(() => {
  "use strict";
  const Q = window.Quick; if (!Q) return;
  const P = window.Phone = {};
  const now = () => Date.now();
  const clampN = (v, a, b) => Math.min(b, Math.max(a, v));
  const hw = (what, more = "") => api("/api/hw/extra?what=" + what + more);
  const NEEDS = "It needs the Termux:API app.";
  // "60 percent", "60%", "6" (out of ten), "sixty" -> a number 0..100, or null
  const percent = s => {
    const m = Q.digits(String(s)).match(/(\d+(?:\.\d+)?)\s*(%|percent)?/); if (!m) return null;
    const n = Number(m[1]);
    return clampN(Math.round(!m[2] && n <= 10 ? n * 10 : n), 0, 100);
  };

  /* ============================== volume ============================== */
  async function volume() {                                // -> { now, max } of the stream her voice and music use
    const list = (await hw("volumes")).result;
    const s = (Array.isArray(list) ? list : []).find(x => x.stream === "music");
    if (!s || !s.max_volume) throw new Error("no volume");
    return { now: s.volume, max: s.max_volume };
  }
  P.volume = async (to, by) => {                           // to: percent, or by: +/- percent
    const v = await volume();
    const want = to != null ? to : Math.round(v.now / v.max * 100) + by;
    let step = Math.round(clampN(want, 0, 100) / 100 * v.max);
    if (by && step === v.now) step = clampN(v.now + Math.sign(by), 0, v.max);   // a nudge always moves at least one notch
    await hw("volume", "&value=" + step);
    return Math.round(step / v.max * 100);
  };
  Q.after.push(async (text, low) => {
    let m, to = null, by = 0;
    if (/^(?:volume up|louder|(?:a (?:little|bit) )?louder|turn (?:it|the volume|the sound|yourself) up|turn up(?: the volume| the sound)?|speak up|(?:you'?re|you are|that'?s|it'?s) too quiet|i can'?t hear you)$/.test(low)) by = 20;
    else if (/^(?:volume down|quieter|(?:a (?:little|bit) )?quieter|turn (?:it|the volume|the sound|yourself) down|turn down(?: the volume| the sound)?|not so loud|(?:you'?re|you are|that'?s|it'?s) too loud)$/.test(low)) by = -20;
    else if (/^(?:mute|mute (?:yourself|the (?:volume|sound))|volume off|sound off)$/.test(low)) to = 0;
    else if (/^(?:(?:max|full|maximum) volume|volume (?:all the way )?(?:up )?to (?:the )?(?:max|full|maximum)|as loud as you can)$/.test(low)) to = 100;
    else if (/^(?:half volume|volume (?:to |at )?half(?:way)?)$/.test(low)) to = 50;
    else if ((m = low.match(/^(?:set |turn |put )?(?:the |your )?(?:volume|sound)(?: level)? (?:to|at|up to|down to) (.+)$/)) || (m = low.match(/^volume (\S+(?: percent)?)$/))) { to = percent(m[1]); if (to == null) return null; }
    else if (/^(?:what(?:'s| is) (?:the|your) volume(?: at)?|how loud are you|what volume are you (?:at|on))$/.test(low)) {
      try { const v = await volume(); return `Volume is at ${Math.round(v.now / v.max * 100)} percent.`; } catch { return "I can't read the volume. " + NEEDS; }
    }
    else return null;
    try {
      let pct = await P.volume(to, by);
      if (to != null && to > 0 && to < 100 && pct > 0 && pct < 100) pct = to;    // (the phone has 15 notches; say the number he asked for)
      return pct === 0 ? "Muted. Say volume up, or use the buttons, to hear me again." : pct >= 100 ? "That's as loud as the phone goes." : `Volume at ${pct} percent.`;
    } catch { return "I couldn't change the volume. " + NEEDS + " The buttons on the side work too."; }
  });

  /* ============================== brightness ============================== */
  // In her own app she sets her own window's brightness (no permission needed). In a browser it is the phone's
  // setting, through Termux:API. Never so dim he can't see to undo it: going dark is the "go dark" / light mode job.
  P.brightness = async pct => {
    if (pct === "auto") { settings.bright = null; saveSettings(); if (window.NessariNative) NessariNative.brightness(-1); else await hw("brightness", "&value=auto"); return "auto"; }
    pct = clampN(Math.round(pct), 8, 100);
    if (window.NessariNative) NessariNative.brightness(pct / 100); else { await hw("brightness", "&value=" + Math.round(pct / 100 * 255)); window.brightnessSet = true; }
    settings.bright = pct; saveSettings();
    return pct;
  };
  Q.after.push(async (text, low) => {
    let m, to = null;
    const was = settings.bright || 50;
    if (/^(?:brighter|brightness up|(?:turn|bring) (?:the |your )?(?:screen |brightness )up|turn up the brightness|(?:the |your )?screen(?:'s| is) too (?:dark|dim)|(?:it'?s|you'?re) too (?:dark|dim))$/.test(low)) to = was + 25;
    else if (/^(?:dimmer|brightness down|dim (?:the |your )?screen|dim (?:it|yourself)|(?:turn|bring) (?:the |your )?(?:screen |brightness )down|turn down the brightness|(?:the |your )?screen(?:'s| is) too bright|(?:it'?s|you'?re) too bright)$/.test(low)) to = was - 25;
    else if (/^(?:full|max|maximum) brightness$/.test(low)) to = 100;
    else if (/^(?:auto(?:matic)? brightness|brightness (?:to |on )?auto(?:matic)?|normal brightness)$/.test(low)) to = "auto";
    else if ((m = low.match(/^(?:set |turn |put )?(?:the |your )?(?:screen )?brightness (?:to|at|up to|down to) (.+)$/))) { to = percent(m[1]); if (to == null) return null; }
    else return null;
    try {
      const got = await P.brightness(to);
      return got === "auto" ? "Brightness is back on automatic." : got >= 100 ? "As bright as I go." : got <= 8 ? "That's as dim as I'll go and still be seen. Say go dark for a black screen." : `Brightness at ${got} percent.`;
    } catch { return "I couldn't change the brightness. In Android Settings, Apps, Termux:API, allow Modify system settings."; }
  });
  if (settings.bright && window.NessariNative) try { NessariNative.brightness(settings.bright / 100); } catch {}   // (the app forgets it when it restarts)

  /* ============================== notifications ============================== */
  const APPS = { "com.google.android.apps.messaging": "Messages", "com.samsung.android.messaging": "Messages", "com.google.android.gm": "Gmail", "com.whatsapp": "WhatsApp",
    "com.facebook.orca": "Messenger", "com.facebook.katana": "Facebook", "com.instagram.android": "Instagram", "com.snapchat.android": "Snapchat", "org.telegram.messenger": "Telegram",
    "com.discord": "Discord", "com.google.android.calendar": "Calendar", "com.samsung.android.calendar": "Calendar", "com.android.vending": "Play Store", "com.google.android.dialer": "Phone",
    "com.samsung.android.dialer": "Phone", "com.samsung.android.incallui": "Phone", "com.zhiliaoapp.musically": "TikTok", "com.twitter.android": "X", "com.reddit.frontpage": "Reddit",
    "com.amazon.mShop.android.shopping": "Amazon", "com.microsoft.office.outlook": "Outlook", "com.google.android.apps.maps": "Maps", "org.thoughtcrime.securesms": "Signal",
    "com.github.android": "GitHub", "com.google.android.youtube": "YouTube", "com.cashapp": "Cash App", "com.venmo": "Venmo", "com.paypal.android.p2pmobile": "PayPal" };
  // not worth saying out loud: herself, Termux, Android's own housekeeping, and whatever is playing
  const SKIP = /^(?:com\.termux|com\.darkly\.nessari|android$|com\.android\.(?:systemui|providers|settings|shell|bluetooth)|com\.samsung\.android\.(?:lool|sm|scloud|game|app\.smartcapture|mdx|bixby|spay|forest)|com\.sec\.android|com\.google\.android\.(?:gms|googlequicksearchbox|apps\.wellbeing|as\b|setupwizard)|com\.spotify|com\.google\.android\.apps\.youtube\.music|com\.sec\.android\.app\.music)/;
  const appName = pkg => APPS[pkg] || (String(pkg || "").split(".").filter(s => !/^(?:com|org|net|io|android|app|apps|google|samsung|mobile|client)$/.test(s)).pop() || "an app").replace(/^./, c => c.toUpperCase());
  const tidy = s => String(s || "").replace(/\s+/g, " ").replace(/https?:\/\/\S+/g, "a link").trim();
  // (app 2.7) her own app's notification access first (Notes.java: no Termux needed), else Termux:API's
  const fromApp = () => { const A = window.NessariApp; try { if (!A?.her || !JSON.parse(A.her()).notesLive) return null;
    return JSON.parse(A.notes()).filter(n => !n.mine).map(n => ({ packageName: n.pkg, title: n.title, content: n.text, key: n.key })); } catch { return null; } };
  async function notes() {
    const list = fromApp() || (await hw("notifications")).result;
    return (Array.isArray(list) ? list : []).filter(n => !SKIP.test(n.packageName || "") && (tidy(n.title) || tidy(n.content)) && !/\d+\s?%|downloading|uploading|is running|running in the background|charging|usb/i.test((n.title || "") + " " + (n.content || "")))
      .map(n => ({ app: appName(n.packageName), title: tidy(n.title).slice(0, 80), text: tidy(n.content).slice(0, 160), sig: [n.key || n.id, n.title, n.content].join("|") }));
  }
  const line = n => `${n.app}: ${[n.title, n.text].filter(Boolean).join(". ")}`.replace(/\.{2,}/g, ".");
  const tally = list => { const by = {}; for (const n of list) by[n.app] = (by[n.app] || 0) + 1; return Object.entries(by).sort((a, b) => b[1] - a[1]).map(([a, c]) => `${c} from ${a}`).join(", "); };
  const ALLOW = "To let me see them: Android Settings, Notifications, Device and app notifications, then allow Termux:API.";
  P.readNotes = async () => {
    let list; try { list = await notes(); } catch { return "I can't see the phone's notifications. " + ALLOW; }
    for (const n of list) seen.add(n.sig);
    if (!list.length) return "Nothing waiting on the phone.";
    const first = list.slice(0, 5).map(line).join(" … ");
    return list.length === 1 ? first : `${list.length} notifications. ${first}${list.length > 5 ? ` … and ${list.length - 5} more: ${tally(list.slice(5))}.` : ""}`;
  };
  // Saying them as they arrive. Off unless he turns it on: whoever is in the room hears them.
  const seen = new Set(); let primed = false, lastSaid = {}, failed = 0;
  async function announce() {
    if (!settings.announce || document.hidden && !window.NessariNative) return;
    if (window.Manners && !Manners.ok("report")) return;                // (told to be quiet, or night: they keep)
    if (window.Watch?.on || Q.ringing || window.Power?.level === "critical") return;        // (kept for when he's back: nothing is marked as seen)
    if ((typeof talking !== "undefined" && talking) || (typeof busy !== "undefined" && busy) || window.Jobs?.musicOn?.()) return;
    let list; try { list = await notes(); failed = 0; } catch { if (++failed === 3) logEvent("auto", { where: "notifications", detail: "can't see the phone's notifications (Termux:API needs notification access)" }); return; }
    const fresh = list.filter(n => !seen.has(n.sig));
    for (const n of list) seen.add(n.sig);
    if (seen.size > 600) { const keep = new Set(list.map(n => n.sig)); for (const s of seen) if (!keep.has(s)) seen.delete(s); }
    if (!primed) { primed = true; return; }                // what was already there when she started isn't news
    const t = now(), say = fresh.filter(n => t - (lastSaid[n.app] || 0) > 20000);
    if (!say.length) return;
    for (const n of say) lastSaid[n.app] = t;
    const text = say.length > 3 ? `${say.length} new notifications: ${tally(say)}.` : say.map(line).join(" … ");
    // (shown and said in full; her chat keeps only which apps they came from, so what's in his messages isn't sent on
    // with every turn, but she knows she read them out)
    transcriptLine("bot", text, { keep: false }); window.keepOwnLine?.(`I read out ${say.length === 1 ? "a new notification" : say.length + " new notifications"} (${tally(say)}).`, "his phone got notifications and you read them out on your own");
    try { await speak(text); window.lastSpokeAt = now(); window.Manners?.note(); } catch {}
  }
  setInterval(() => { announce().catch(() => {}); }, 40000);
  P.announce = announce;
  Q.after.push(async (text, low) => {
    if (/^(?:read (?:me )?(?:out )?(?:my |the )?notifications(?: out)?|(?:do i have |are there |any )(?:any )?(?:new )?notifications|what(?:'s| is| are) (?:my|the) notifications|check (?:my |the )?notifications|what did i miss|what(?:'s| is) on my phone|did (?:anyone|anybody) (?:text|message) me)$/.test(low)) return P.readNotes();
    if (/^(?:announce|read out|tell me|say) (?:my |the |new )?notifications(?: (?:as|when) they (?:come in|arrive))?$|^(?:tell|let) me (?:know )?when (?:i get |there(?:'s| is) )?(?:a |new )?(?:notifications?|messages?)(?: comes? in| arrives?)?$|^(?:start|turn on) (?:announcing|notification announc\w+)(?: (?:my |the )?notifications)?$/.test(low)) {
      try { await notes(); } catch { return "I can't see the phone's notifications yet. " + ALLOW; }
      settings.announce = true; saveSettings(); primed = false; announce().catch(() => {}); sync();
      return "Okay. I'll say new notifications out loud as they come in. Say stop announcing to end it.";
    }
    if (/^(?:stop|quit|don'?t|do not|no more|turn off) (?:announcing|reading|saying|telling me)(?: (?:out )?(?:my |the )?notifications)?$|^(?:stop|turn off) (?:the )?notification announc\w+$/.test(low)) {
      const was = settings.announce; settings.announce = false; saveSettings(); sync();
      return was ? "Okay, I'll keep them to myself." : "I wasn't announcing them.";
    }
    return null;
  });

  /* ============================== weather ============================== */
  const WKEY = "nessariWeather";
  const usUnits = () => /-(US|LR|MM)$/i.test(navigator.language || "en-US") ? 1 : 0;
  const cached = () => { try { return JSON.parse(localStorage.getItem(WKEY) || "null"); } catch { return null; } };
  // -> { w, stale } (stale: the last one she got, when there's no internet now), or throws an Error to say out loud
  P.weather = async (place = "", ms = 9000) => {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
    try {
      const w = await api(`/api/weather?us=${usUnits()}${place ? "&place=" + encodeURIComponent(place) : ""}`, { signal: ctl.signal });
      w.at = now();
      if (!place) try { localStorage.setItem(WKEY, JSON.stringify(w)); } catch {}
      return { w };
    } catch (e) {
      if (/don't know where|couldn't find a place/.test(e.message)) throw e;
      const old = !place && cached();
      if (old && now() - old.at < 12 * 3600000) return { w: old, stale: true };
      throw new Error(navigator.onLine === false ? "I can't get the weather without internet." : "I couldn't reach the weather service just now.");
    } finally { clearTimeout(timer); }
  };
  // Her figure behaves for the weather (an umbrella in the rain, a shiver in the cold), so once she's been told where
  // she is she keeps it fresh herself: one small request when it's over an hour and a half old, only with internet.
  const freshen = () => { const c = cached(); if (c && navigator.onLine !== false && !document.hidden && now() - c.at > 90 * 60000) P.weather().catch(() => {}); };
  setInterval(freshen, 20 * 60000); setTimeout(freshen, 45000);
  const rainy = d => d.rain != null && d.rain >= 20 || /rain|drizzle|snow|thunder|shower/.test(d.sky);
  const rainWords = d => d.rain == null ? "" : d.rain < 10 ? ", no rain expected" : `, ${d.rain} percent chance of ${/snow/.test(d.sky) ? "snow" : "rain"}`;
  const where = w => w.place && w.place !== "here" ? ` in ${w.place.split(",")[0]}` : "";
  const NOW_SKY = { rain: "raining", "heavy rain": "raining hard", drizzle: "drizzling", snow: "snowing", "heavy snow": "snowing hard", "rain showers": "showery", "snow showers": "snowing on and off", thunderstorms: "stormy", unsettled: "unsettled" };
  P.weatherNow = w => `It's ${w.now.temp} and ${NOW_SKY[w.now.sky] || w.now.sky}${where(w)}${Math.abs(w.now.feels - w.now.temp) >= 4 ? `, feels like ${w.now.feels}` : ""}.` +
    (w.days?.[0] ? ` Today's high is ${w.days[0].hi}, low ${w.days[0].lo}${rainWords(w.days[0])}.` : "");
  P.weatherDay = (w, i) => { const d = w.days?.[i]; return d ? `${i === 1 ? "Tomorrow" : i === 0 ? "Today" : "The day after"}${where(w)}: ${d.sky}, high ${d.hi}, low ${d.lo}${rainWords(d)}.` : "I don't have that day's forecast."; };
  const aged = (r, text) => r.stale ? `I can't reach the weather right now. As of ${Q.clock(r.w.at)}: ${text}` : text;
  Q.after.push(async (text, low) => {
    let m;
    // where he is, said once
    if ((m = text.match(/^(?:my (?:town|city|home ?town) is|(?:set|change) (?:my |the )?(?:town|city|weather (?:place|town|city|location)) to|use (.+) for (?:the )?weather$|i live in|we live in)\s*(.*)$/i))) {
      const name = (m[1] || m[2] || "").replace(/^(?:the (?:town|city) of)\s+/i, "").trim();
      if (!name || name.split(/\s+/).length > 5 || /^(?:an?|the|my|your|this|that|here|there|it|no|not|so|very|too)\b/i.test(name) || /\b(?:trouble|love|pain|bed|kitchen|car|mood|middle|hurry|way|room|bathroom|garage|shower)\b/i.test(name)) return null;
      try { const p = await api("/api/weather/place", { method: "POST", body: JSON.stringify({ name }) }); try { localStorage.removeItem(WKEY); } catch {} sync(); return `Got it: ${p.name}. That's where I'll check the weather.`; }
      catch (e) { return /couldn't find/.test(e.message) ? e.message : `I couldn't look up ${name} without internet. Tell me again when we're online.`; }
    }
    let day = 0, place = "", kind = "", rightNow = false, feel = "";
    const tail = "(?:\\s+(?:like|outside|out there|out|right now|now|going to be|gonna be|looking like|looking|look like))*";
    if ((m = low.match(new RegExp(`^(?:what(?:'s| is)|how(?:'s| is)|tell me|give me|check)?\\s*(?:the |today'?s |tomorrow'?s )?(?:weather|forecast|weather forecast|temperature(?: outside)?)${tail}(?:\\s+(?:for |on )?(today|tonight|tomorrow))?${tail}(?:\\s+(?:in|for|at)\\s+(.+?))?(?:\\s+(today|tonight|tomorrow))?$`)))) {
      kind = "weather"; day = /tomorrow/.test(m[0].replace(m[2] || "", "")) ? 1 : 0; place = m[2] || "";
    } else if ((m = low.match(/^how (hot|cold|warm|cool|nice) is it(?: outside| out| out there| today| right now)*(?:\s+in\s+(.+))?$/))) { kind = "weather"; place = m[2] || ""; feel = m[1]; }
    else if ((m = low.match(/^(?:is it (?:going to|gonna)|will it|is it supposed to|(?:do you think )?it(?:'s| is) going to) (rain|snow|storm)(?:ing)?( today| tonight| tomorrow)?(?:\s+in\s+(.+))?$/)) || (m = low.match(/^is it (rain|snow|storm)ing(?: outside| out| right now| now)*()(?:\s+in\s+(.+))?$/)) && (rightNow = true)) { kind = m[1]; day = /tomorrow/.test(m[2] || "") ? 1 : 0; place = m[3] || ""; }
    else if ((m = low.match(/^(?:do|will|should) i (?:need|take|bring|wear)(?: to (?:take|bring|wear))? (?:an? |my )?(umbrella|rain ?coat|jacket|coat|sweater|hoodie|shorts|sunscreen)( today| tonight| tomorrow)?$/))) { kind = m[1]; day = /tomorrow/.test(m[2] || "") ? 1 : 0; }
    else return null;
    place = place.replace(/\s+(?:today|tonight|tomorrow|right now)$/, "").trim();
    let r; try { r = await P.weather(place); } catch (e) { return e.message; }
    const w = r.w, d = w.days?.[day];
    // her body answers the weather he asked about: an umbrella for rain, a shiver for cold (extras.js: Extras.body)
    const bodyFor = what => { try { window.Extras?.body?.(what); } catch {} };
    const coldAt = w.unit === "°F" ? 45 : 7;
    if (kind === "weather") { if (feel === "cold" && !day && w.now.feels <= coldAt + 8) bodyFor("shiver"); return aged(r, day ? P.weatherDay(w, 1) : P.weatherNow(w)); }
    if (rightNow) { const yes = new RegExp(kind === "storm" ? "thunder" : kind === "rain" ? "rain|drizzle" : "snow").test(w.now.sky); if (yes) bodyFor(kind === "snow" ? "shiver" : "umbrella"); return aged(r, `${yes ? "Yes." : "No."} ${P.weatherNow(w)}`); }
    if (!d) return "I don't have that day's forecast.";
    const dayWord = day ? "tomorrow" : "today";
    if (/rain|snow|storm|umbrella|rain ?coat/.test(kind)) {
      const yes = rainy(d); if (yes) bodyFor(kind === "snow" ? "shiver" : "umbrella");
      return aged(r, `${yes ? (/umbrella|coat/.test(kind) ? "Yes, take it." : "Probably.") : (/umbrella|coat/.test(kind) ? "No need." : "It doesn't look like it.")} ${cap(dayWord)}${where(w)}: ${d.sky}${rainWords(d)}.`);
    }
    const cold = w.unit === "°F" ? 60 : 16, hot = w.unit === "°F" ? 78 : 26, lowT = day ? d.lo : Math.min(w.now.feels, d.lo + 8), hiT = d.hi;
    if (/shorts|sunscreen/.test(kind)) return aged(r, `${hiT >= hot && !rainy(d) ? "Yes." : hiT >= hot ? "Warm enough, but wet." : "A bit cool for that."} High of ${hiT} ${dayWord}, ${d.sky}.`);
    if (lowT < cold && /coat|jacket|sweater|hoodie/.test(kind)) bodyFor("shiver");
    return aged(r, `${lowT < cold ? "Yes, take one." : "You'll be fine without."} ${cap(dayWord)}: high ${hiT}, low ${d.lo}, ${d.sky}.`);
  });
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  // the day's rundown says the weather too, when she has a place and can get it quickly
  if (window.Jobs?.rundown) {
    const plain = Jobs.rundown;
    Jobs.rundown = async greet => {
      const [text, r] = await Promise.all([plain(greet), P.weather("", 4000).catch(() => null)]);
      return r && !r.stale ? `${text} Outside: ${P.weatherNow(r.w)}` : text;
    };
  }

  /* ============================== look-ups ============================== */
  let more = null;                                         // the rest of the last thing she looked up
  // into sentences, without breaking at "U.S." or "Dr." (a piece that short, or ending in an initial, belongs to the next)
  const sentences = s => {
    const bits = String(s).replace(/\s*\([^)]*\)/g, "").split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/).map(x => x.trim()).filter(Boolean), out = [];
    let hold = "";
    for (const b of bits) { hold = hold ? hold + " " + b : b; if (hold.length >= 40 && !/(?:\b[A-Z]|\b(?:Dr|Mr|Mrs|Ms|St|Jr|Sr|vs|etc|No))\.$/.test(hold)) { out.push(hold); hold = ""; } }
    if (hold) out.push(hold);
    return out;
  };
  P.lookup = async q => {
    const r = await api("/api/lookup?q=" + encodeURIComponent(q));
    return r;
  };
  const MORE = /^(?:more|tell me more|go on|keep going|continue|what else|and\??|read (?:me )?(?:the rest|more))$/;
  Q.expecting.push(text => !!more && now() - more.at < 90000 && MORE.test(Q.clean(text).toLowerCase()));
  Q.after.push(async (text, low) => {
    if (more && now() - more.at < 90000 && MORE.test(low)) {
      const next = more.rest.splice(0, 3).join(" "); more.at = now();
      if (!more.rest.length) more = null;
      return next || "That's all it says.";
    }
    const m = text.match(/^(?:look up|search (?:wikipedia |the (?:web|internet) |online |google )?for|google|wikipedia|what does wikipedia say about|look on wikipedia for)\s+(.+)$/i) || text.match(/^look (.+?) up$/i);
    if (!m) return null;
    const q = m[1].replace(/^(?:who|what) (?:is|was|are|were)\s+/i, "").replace(/\s+(?:on|in) (?:wikipedia|the (?:web|internet))$/i, "").trim();
    if (!q || /^(?:at|to|there|here|and|over|high|a bit|a little|for a|from|now|please|again|my|your|our|his|her|this|that|it)\b/i.test(q)) return null;   // "look up at me" is about her eyes
    let r; try { r = await P.lookup(q); } catch (e) { return /couldn't find/.test(e.message) ? e.message : navigator.onLine === false ? "I can't look things up without internet." : "I couldn't reach Wikipedia just now."; }
    if (r.kind === "disambiguation") { more = null; return `${r.title} could mean a few things. Tell me which one you mean.`; }
    const all = sentences(r.text), first = all.splice(0, 2).join(" ");
    more = all.length ? { rest: all, at: now() } : null;
    return `${first.toLowerCase().startsWith(String(r.title).toLowerCase()) ? "" : r.title + ": "}${first}${more ? " … Say tell me more for the rest." : ""}`;
  });

  /* ============================== what she can see and hear, said plainly ============================== */
  // Straight from her eyes, with no brain in between: a way for him to check what she is actually seeing.
  const mine = s => String(s).replace(/\bYou see\b/g, "I see").replace(/\bto your (left|right)\b/g, "to my $1").replace(/\bin front of you\b/g, "in front of me").replace(/\blooking right at you\b/g, "looking right at me")
    .replace(/\bYour camera eyes are off[^.]*\./, "My camera eyes are switched off. It's in Settings, Senses.").replace(/\bVision isn't running\b/, "My eyes aren't running").replace(/\s*Blinks counted so far: \d+\./, "").trim();
  Q.after.push(async (text, lowClean, raw) => {
    const low = String(raw).toLowerCase().replace(new RegExp("^(?:hey[,\\s]+)?(?:" + (window.Quick?.who?.() || "nessari") + ")[,.!?\\s]+"), "").replace(/[.!?\s]+$/, "").trim();   // (as he said it: "can you…" is the question here, not politeness)
    // ("what do you see" stays with her brain: online it takes a picture and describes the whole scene)
    if (/^(?:can you see me|do you see me|where am i|are you looking at me|can you see (?:my face|anyone|anybody)|do you see (?:anyone|anybody|a face|my face)|where(?:'s| is) my face)$/.test(low))
      return window.Vision?.describe ? mine(Vision.describe()) : "My eyes aren't running.";
    if (/^(?:can you (?:tell|hear) where (?:a |the )?(?:sounds?|noises?|voices?|i am|that) (?:comes?|came|is|are)(?: from)?|where did that (?:sound|noise) come from|how many (?:microphones|mics|ears) (?:do you have|have you got))$/.test(low)) {
      const ok = window.AudioSmarts?.stereo?.ok, N = window.AudioSmarts?.native;
      if (N?.channels >= 3 && N.pos.filter(Boolean).length >= 3) return `Yes, roughly. My app listens with all ${N.channels} of the phone's microphones at once, so on a sudden sound I can tell left from right, above from below, and more or less in front from behind.`;
      if (N?.channels >= 2) return `Roughly. My app gets ${N.channels} of the phone's microphones, so I can tell which end of the phone a sound came from.`;
      if (window.PhoneSenses?.mics?.length > 1 && ok !== true) return `Not yet. The phone has ${PhoneSenses.mics.length} microphones, but ${N ? "Android gave my app only one of them (" + N.how + ")" : "my app hasn't opened them yet"}.`;
      return ok === true ? "Only roughly. I have two microphones, at the top and bottom of the phone, so I can tell above from below, not left from right." : ok === false ? "No. The phone only gives me one microphone, so I hear what was said but not where it came from." : "I don't know yet. I need to hear a few sounds first to tell whether I have one microphone or two.";
    }
    return null;
  });

  /* ============================== her brain can use these too ============================== */
  P.tool = async (name, input = {}) => {
    try {
      if (name === "weather") { const r = await P.weather(String(input.place || "")); const w = r.w;
        return `${r.stale ? "(No internet now. This is from " + Q.clock(w.at) + ".) " : ""}${P.weatherNow(w)} ${w.days.slice(1).map((d, i) => P.weatherDay(w, i + 1)).join(" ")} (Temperatures in ${w.unit}.)`; }
      if (name === "look_up") { const r = await P.lookup(String(input.query || "")); return `Wikipedia, "${r.title}": ${String(r.text).slice(0, 1200)}`; }
    } catch (e) { return "FAILED: " + e.message; }
    return "FAILED: unknown";
  };

  /* ============================== the settings page ============================== */
  function sync() {
    const a = document.querySelector("#setAnnounce"); if (a) a.checked = !!settings.announce;
    const p = document.querySelector("#weatherPlace");
    if (p) fetch("/api/weather/place").then(r => r.ok ? r.json() : null).then(j => { p.textContent = j?.name ? `Checking the weather for ${j.name}.` : "No town set: she uses the phone's location if it will give one."; }).catch(() => {});
  }
  P.sync = sync;
  const btn = document.querySelector("#btnPlace"), box = document.querySelector("#setPlace");
  if (btn && box) btn.onclick = async () => {
    const name = box.value.trim(); if (!name) return;
    btn.disabled = true;
    try { await api("/api/weather/place", { method: "POST", body: JSON.stringify({ name }) }); box.value = ""; try { localStorage.removeItem(WKEY); } catch {} }
    catch (e) { const p = document.querySelector("#weatherPlace"); if (p) p.textContent = e.message; btn.disabled = false; return; }
    btn.disabled = false; sync();
  };
  const an = document.querySelector("#setAnnounce");
  if (an) an.onchange = () => { settings.announce = an.checked; saveSettings(); primed = false; if (an.checked) announce().catch(() => {}); };
  sync();
})();
