/* Picking a job with the offline brain.

   The things she just does (quick.js, jobs.js, phone.js) are recognized by their wording: "set a timer for ten
   minutes" is a timer, "I need about ten minutes on the eggs, can you keep track" is not, and used to go to the
   offline brain, which can only talk. So offline, anything not said the expected way got a chat answer and
   nothing done.

   Here the offline brain is asked one narrow thing: is this one of her jobs, and if so which, with the words
   that fill it in. Its answer is held to a fixed shape (JSON, with the job chosen from a short list), so even a
   small brain can't wander. What comes back is turned into the plain sentence the job already understands and
   handed to it. Nothing new does the work: the same timer, list and note code runs either way.

   Kept cheap and safe:
   - Only sentences that mention one of the jobs' subjects get asked about (Pick.gate). Plain talk never does.
   - Only the jobs for those subjects are offered, so the question is short to read.
   - What the brain fills in has to come from what he said: a length of time or a thing he never mentioned is
     thrown out, and the sentence goes to her as talk like before.

   Pick.gate(text)   -> the subjects it touches ([] = just talk, don't ask)
   Pick.ask(text, subjects) -> { content, grammar, jobs }: the question for the brain and the shape of its answer
   Pick.phrase(reply, text, jobs) -> the plain sentence to hand to her jobs, or null
   All of it is plain logic and runs under Node for testing. */
(() => {
  "use strict";
  const G = typeof window !== "undefined" ? window : globalThis;
  const P = G.Pick = {};

  // ---- which subjects a sentence touches ----
  const NUM = "(?:\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|forty[- ]five|fifty|sixty|ninety|half an?|a couple(?: of)?|a few|several)";
  const GATES = {
    clock: new RegExp(`\\b(?:timers?|alarms?|remind(?:er|ers|ing)?|wake me|get me up|snooze|count ?down|keep track of (?:the )?time|time me|let me know (?:in|when|at)|tell me (?:in|when it'?s)|ping me|nudge me|don'?t let me forget)\\b|\\b(?:in|for|about|give (?:me|it)|need|takes?) (?:about |another |like |roughly )?${NUM} (?:more )?(?:sec(?:ond)?s?|min(?:ute)?s?|hours?)\\b`, "i"),
    lists: /\blists?\b|\b(?:shopping|grocer(?:y|ies)|to-?do|parts|packing)\b|\b(?:we(?:'re| are)|i(?:'m| am)) (?:out of|running low on|almost out of)\b|\b(?:pick up|buy|get) (?:some |more )?\w+ (?:at|from) the (?:store|shop)\b/i,
    notes: /\b(?:notes?|write (?:that|this|it) down|jot|remember (?:that|this|where)|make a note|for (?:later|the record|future reference))\b|\bwhere\b|\bi (?:just )?(?:put|left|keep|kept|stashed|hid|stuck|parked)\b|\b(?:goes|lives?|belongs?|is kept) (?:in|on|under|behind)\b|\bhave you seen\b|\bcan'?t find\b/i,
    sound: /\b(?:volume|loud(?:er|ly)?|quiet(?:er|ly)?|mute|speak up|hear you|turn (?:it|that|yourself) (?:up|down)|too (?:loud|quiet)|bright(?:er|ness)?|dim(?:mer)?|too (?:bright|dark)|flash ?light|torch|some light|a light)\b/i,
    music: /\b(?:music|songs?|tunes?|play(?:ing|list)?|pause|skip|put on (?:some|something))\b/i,
    phone: /\b(?:wi-?fi|bluetooth|airplane mode|flight mode|mobile data|cellular data|location|gps|dark mode|night mode|do not disturb|battery saver|power saving|auto[- ]?rotat\w*|background apps?|(?:all|other|open|running) (?:the |my )?apps)\b/i
  };
  P.gate = text => {
    const t = String(text || "");
    if (t.length < 6 || t.length > 260 || t.split(/\s+/).length < 2) return [];
    return Object.keys(GATES).filter(k => GATES[k].test(t));
  };

  // ---- the jobs: how each is described to the brain, which fields it fills, and the sentence it becomes ----
  // (the descriptions are short on purpose: every word of them is read by a slow brain before it can answer)
  const JOBS = {
    // clock
    timer:        { of: "clock", fields: ["when", "what"], say: 'count down. when = the length ("10 minutes"); what = its name or "".' },
    alarm:        { of: "clock", fields: ["when"], say: 'wake him. when = the time ("7:30 am").' },
    reminder:     { of: "clock", fields: ["what", "when"], say: 'what = the thing to remember; when = the time as he said it ("in 20 minutes", "at 6 pm"), or "".' },
    cancel:       { of: "clock", fields: ["what"], say: 'stop a timer, alarm or reminder. what = which one, or "".' },
    time_left:    { of: "clock", fields: [], say: "time left on a timer." },
    // lists
    list_add:     { of: "lists", fields: ["what", "list"], say: 'what = the things to add; list = which list ("shopping").' },
    list_read:    { of: "lists", fields: ["list"], say: "read out a list." },
    list_remove:  { of: "lists", fields: ["what", "list"], say: "take things off a list." },
    // notes and where things are
    note:         { of: "notes", fields: ["what"], say: "write something down. what = what to write." },
    find_note:    { of: "notes", fields: ["what"], say: "look in his notes. what = the subject." },
    put:          { of: "notes", fields: ["what", "where"], say: 'he says where a thing is kept. what = the thing; where = the place ("in the top drawer").' },
    where:        { of: "notes", fields: ["what"], say: "he asks where a thing is. what = the thing." },
    // sound, screen, light
    volume_up:    { of: "sound", fields: [], say: "your voice louder." },
    volume_down:  { of: "sound", fields: [], say: "your voice quieter." },
    mute:         { of: "sound", fields: [], say: "no sound." },
    volume_set:   { of: "sound", fields: ["number"], say: "volume to number (0-100)." },
    brighter:     { of: "sound", fields: [], say: "screen brighter." },
    dimmer:       { of: "sound", fields: [], say: "screen dimmer." },
    brightness_set: { of: "sound", fields: ["number"], say: "brightness to number (0-100)." },
    light_on:     { of: "sound", fields: [], say: "flashlight on." },
    light_off:    { of: "sound", fields: [], say: "flashlight off." },
    // music
    music_play:   { of: "music", fields: ["what"], say: 'play his music. what = a song or artist he named, or "".' },
    music_pause:  { of: "music", fields: [], say: "pause." },
    music_resume: { of: "music", fields: [], say: "carry on playing." },
    music_next:   { of: "music", fields: [], say: "next song." },
    music_back:   { of: "music", fields: [], say: "previous song." },
    music_stop:   { of: "music", fields: [], say: "music off." },
    // the phone
    switch_on:    { of: "phone", fields: ["what"], say: "turn on what: wifi, bluetooth, mobile data, airplane mode, location, dark mode, do not disturb, battery saver or auto rotate." },
    switch_off:   { of: "phone", fields: ["what"], say: "turn one of those off." },
    close_apps:   { of: "phone", fields: [], say: "close the other apps." }
  };
  // The shape of the reply, as a grammar the brain program holds it to: {"do":<one of the jobs>,<the fields>}.
  // Written out by hand and kept plain (letters, digits and everyday punctuation only, fields in a fixed order),
  // so it is the same on every version of the brain program and nothing odd can be written into a field.
  const FIELD = { what: "s70", when: "s40", list: "s24", where: "s50", number: "int" };
  const RULES = [
    "ch ::= [a-zA-Z0-9 ,.:'/&%+-]",
    ...[24, 40, 50, 70].map(n => `s${n} ::= "\\"" ch{0,${n}} "\\""`),
    'int ::= "100" | [1-9] [0-9] | [0-9]'
  ];
  const lit = t => '"' + t.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
  const grammarFor = (jobs, fields) => [
    "root ::= " + [lit('{"do":') + " job", ...fields.map(f => lit(`,"${f}":`) + " " + FIELD[f]), lit("}")].join(" "),
    "job ::= " + [...jobs, "none"].map(j => lit(`"${j}"`)).join(" | "),
    ...RULES
  ].join("\n");
  P.jobs = JOBS;

  P.ask = (text, subjects) => {
    const jobs = Object.keys(JOBS).filter(j => subjects.includes(JOBS[j].of));
    const fields = [...new Set(jobs.flatMap(j => JOBS[j].fields))];
    const said = String(text).replace(/\s+/g, " ").replace(/"/g, "'").trim().slice(0, 260);
    const content = [
      "(Not part of your conversation. A program reads this reply: JSON only.)",
      `He said: "${said}"`,
      '"do" = what he wants done right now:',
      ...jobs.map(j => `${j}: ${JOBS[j].say}`),
      "none: anything else, or he is only talking about it.",
      'Copy his own words into the fields. A field that doesn\'t apply is "" (or 0).'
    ].join("\n");
    return { content, jobs, grammar: grammarFor(jobs, fields) };
  };

  // ---- from the brain's reply to the plain sentence her jobs understand ----
  const norm = s => (G.Quick?.digits ? G.Quick.digits(String(s)) : String(s)).toLowerCase().replace(/[^a-z0-9: ]+/g, " ").replace(/\s+/g, " ").trim();
  const STOP = new Set("a an the my our your his to of for and or in on at it that this some any please me i you is are be do can could would will with about from up down off into onto".split(" "));
  const words = s => norm(s).split(" ").filter(w => w && !STOP.has(w));
  // Did this come from what he said? Every number must be his, and most of the words that carry meaning.
  function fromHim(value, said, { need = 0.6 } = {}) {
    const v = words(value), h = new Set(words(said));
    if (!v.length) return false;
    const stem = w => w.replace(/(?:ies|es|s|ing|ed)$/, "");
    const hs = new Set([...h].map(stem));
    if (v.filter(w => /\d/.test(w)).some(w => !h.has(w))) return false;
    return v.filter(w => h.has(w) || hs.has(stem(w))).length / v.length >= need;
  }
  const clip = (s, n = 70) => String(s ?? "").replace(/\s+/g, " ").replace(/^[\s"'.,:;-]+|[\s"'.,:;-]+$/g, "").slice(0, n);
  const SWITCHES = ["wifi", "bluetooth", "mobile data", "airplane mode", "location", "dark mode", "do not disturb", "battery saver", "auto rotate"];
  const PLACE = /^(?:in|on|under|behind|inside|next to|beside|by|at|above|below|near|on top of|in front of|underneath)\b/i;

  P.phrase = (reply, said, jobs) => {
    let j = null;
    const m = String(reply || "").match(/\{[\s\S]*\}/);
    if (!m) return null;
    try { j = JSON.parse(m[0]); } catch { return null; }
    const job = String(j?.do || ""); if (!JOBS[job] || (jobs && !jobs.includes(job))) return null;
    const what = clip(j.what), when = clip(j.when, 40), where = clip(j.where, 50), n = Number(j.number);
    let list = clip(j.list, 24).toLowerCase().replace(/\s*\blist$/, "").replace(/^(?:the|my|our)\s+/, "");
    const his = v => fromHim(v, said);
    const level = () => Number.isFinite(n) && n >= 0 && n <= 100 && new RegExp(`\\b${n}\\b`).test(norm(said));
    switch (job) {
      case "timer": {
        if (!when || !his(when) || !(G.Quick?.duration ? G.Quick.duration(when) : /\d/.test(norm(when)))) return null;
        const name = what && his(what) && !/^(?:timer|time|it|this|that)$/i.test(what) ? what.replace(/\s*\btimer$/i, "") + " " : "";
        return `set ${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}timer for ${when}`;
      }
      case "alarm": return when && his(when) ? `set an alarm for ${when.replace(/^(?:for|at)\s+/i, "")}` : null;
      case "reminder": {
        if (!what || !his(what)) return null;
        const thing = what.replace(/^(?:to|about|that)\s+/i, "");
        if (!when) return `remind me to ${thing}`;                       // (she asks "When?" and takes his next answer)
        if (!his(when)) return null;
        const w = /^(?:in|at|on|every|tomorrow|tonight|today|this|next|around|noon|midnight)\b/i.test(when) ? when : (G.Quick?.duration?.(when) ? "in " : "at ") + when;
        return `remind me ${w} to ${thing}`;
      }
      case "cancel": return what && his(what) ? `cancel the ${what.replace(/^(?:the|my)\s+/i, "")}` : "cancel that";
      case "time_left": return "how long is left";
      case "list_add": return what && his(what) ? `add ${what} to the ${list && his(list) ? list : "shopping"} list` : null;
      case "list_read": return list && his(list) ? `what's on the ${list} list` : null;
      case "list_remove": return what && his(what) && list && his(list) ? `remove ${what} from the ${list} list` : null;
      case "note": return what && his(what) ? `note that ${what}` : null;
      case "find_note": return what && his(what) ? `what did I say about ${what}` : null;
      case "put": return what && where && his(what) && his(where) ? `the ${what.replace(/^(?:the|my)\s+/i, "")} is ${PLACE.test(where) ? where : "in " + where}` : null;
      case "where": return what && his(what) ? `where is the ${what.replace(/^(?:the|my)\s+/i, "")}` : null;
      case "volume_up": return "volume up";
      case "volume_down": return "volume down";
      case "mute": return "mute";
      case "volume_set": return level() ? `volume to ${n} percent` : null;
      case "brighter": return "brighter";
      case "dimmer": return "dimmer";
      case "brightness_set": return level() ? `brightness to ${n} percent` : null;
      case "light_on": return "flashlight on";
      case "light_off": return "flashlight off";
      case "music_play": return what && his(what) ? `play ${what}` : "play some music";
      case "music_pause": return "pause the music";
      case "music_resume": return "resume";
      case "music_next": return "next song";
      case "music_back": return "previous song";
      case "music_stop": return "stop the music";
      case "switch_on": case "switch_off": {
        const w = norm(what).replace(/^wi fi$/, "wifi"), s = SWITCHES.find(x => x === w) || SWITCHES.find(x => w.includes(x) || x.includes(w) && w.length > 3);
        return s && (his(s) || his(what)) ? `turn ${job === "switch_on" ? "on" : "off"} ${s}` : null;
      }
      case "close_apps": return "close all apps";
    }
    return null;
  };
})();
