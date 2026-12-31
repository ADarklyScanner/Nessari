/* Things she just does.
   Timers, reminders and alarms; the time and date; sums; unit conversions; lists; notes and finding them again;
   the flashlight. None of these need a brain: they are recognized here and done on the spot, so they work with
   no internet, answer at once, and cost the phone nothing. Anything this doesn't recognize goes to her brain as
   before.

   Quick.handle(text) -> the sentence she says back, or null if it isn't one of these.
   The parts that are plain logic (understanding times, sums, units) also run under Node for testing. */
(() => {
  "use strict";
  const G = typeof window !== "undefined" ? window : globalThis;
  // Other files add jobs of their own (jobs.js): "before" ones get first say (a walkthrough waiting for "next", a
  // memo waiting to be spoken), "after" ones are tried when nothing built in matched. "expecting" says whether a
  // sentence is an answer she's waiting for, so it counts as said to her without her name.
  const Q = G.Quick = { reminders: [], ringing: null, before: [], after: [], expecting: [], capturing: [] };
  Q.expects = text => Q.expecting.some(f => { try { return f(text); } catch { return false; } });
  Q.wantsAll = () => Q.capturing.some(f => { try { return f(); } catch { return false; } });
  const pad = n => String(n).padStart(2, "0");

  // ============================== numbers said as words ==============================
  const ONES = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
    fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
  const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  // "twenty five" -> "25", "a hundred and five" -> "105", "three point five" -> "3.5"
  Q.digits = text => {
    const words = String(text).split(/(\s+|-)/), out = [];
    let i = 0;
    const isNum = w => w in ONES || w in TENS || w === "hundred" || w === "thousand";
    while (i < words.length) {
      const w = words[i].toLowerCase();
      const startsNumber = isNum(w) || ((w === "a" || w === "an") && /^(hundred|thousand)$/i.test(words[i + 2] || ""));
      if (!startsNumber) { out.push(words[i]); i++; continue; }
      let total = 0, cur = 0, used = 0, j = i, any = false;
      while (j < words.length) {
        const x = words[j].toLowerCase();
        if (/^(\s+|-)$/.test(words[j])) { j++; continue; }
        if (x in ONES) { cur += ONES[x]; } else if (x in TENS) { cur += TENS[x]; }
        else if ((x === "a" || x === "an") && !any) { cur = 1; }
        else if (x === "hundred") { cur = (cur || 1) * 100; } else if (x === "thousand") { total += (cur || 1) * 1000; cur = 0; }
        else if (x === "and" && any && isNum((words[j + 2] || "").toLowerCase())) { j++; continue; }
        else break;
        any = true; j++; used = j;
      }
      let s = String(total + cur);
      // "three point five"
      const rest = words.slice(used).join("");
      const pt = rest.match(/^\s+point((?:\s+(?:zero|oh|one|two|three|four|five|six|seven|eight|nine))+)/i);
      if (pt) { s += "." + pt[1].trim().split(/\s+/).map(d => d.toLowerCase() === "oh" ? 0 : ONES[d.toLowerCase()]).join(""); used += pt[0].split(/(\s+|-)/).length - 1; }
      out.push(s); i = used;
    }
    return out.join("");
  };

  // ============================== how long, and when ==============================
  const UNIT_S = { s: 1, sec: 1, secs: 1, second: 1, seconds: 1, m: 60, min: 60, mins: 60, minute: 60, minutes: 60, h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600,
    day: 86400, days: 86400, week: 604800, weeks: 604800 };
  const DUR = "(?:(\\d+(?:\\.\\d+)?)\\s*(?:and a half\\s*)?|(half an?|an?|a couple(?: of)?|a few)\\s+)(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|s|m|h)\\b(\\s+and a half)?";
  // "10 minutes", "an hour and a half", "2 hours 15 minutes", "half an hour", "90 seconds" -> seconds (0 if none), plus what it matched
  Q.duration = text => {
    const t = Q.digits(text).toLowerCase(), re = new RegExp(DUR, "g");
    let m, total = 0, first = -1, last = -1;
    while ((m = re.exec(t))) {
      if (first >= 0 && !/^[\s,]*(?:and\s+)?$/.test(t.slice(last, m.index))) break;       // only pieces that sit together
      let n = m[1] != null ? +m[1] : /half/.test(m[2]) ? 0.5 : /couple/.test(m[2]) ? 2 : /few/.test(m[2]) ? 3 : 1;
      if (/and a half/.test(m[0])) n += 0.5;
      total += n * UNIT_S[m[3]];
      if (first < 0) first = m.index; last = m.index + m[0].length;
    }
    return total ? { seconds: Math.round(total), text: t.slice(first, last), from: first, to: last } : null;
  };
  // the same sentence with numbers as digits and "6 p.m." / "6 o'clock" written plainly (doing it twice changes nothing,
  // so the positions Q.when reports line up with a sentence that has already been through here)
  Q.norm = text => Q.digits(text).replace(/\bp\.\s?m\b\.?/gi, "pm").replace(/\ba\.\s?m\b\.?/gi, "am").replace(/\s*o'?clock/gi, "");
  const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  /* When does he mean? Returns { at (ms), repeat, from, to } where from..to is the part of the text that said when.
     "in 20 minutes", "at 6", "at 6:30 pm", "tomorrow at 9", "tonight", "on friday at 3pm", "every day at 8 am", "at noon" */
  Q.when = (text, now = Date.now()) => {
    const t = Q.norm(text).toLowerCase();
    let m = t.match(new RegExp("\\b(?:in|for)\\s+(?:about\\s+)?(" + DUR + ")"));
    if (m) { const d = Q.duration(t.slice(m.index)); if (d) { const at = now + d.seconds * 1000; if (!Number.isFinite(at) || Math.abs(at) > 8.64e15) return null;   // (too far off to be a date at all)
      return { at, repeat: "", from: m.index, to: m.index + m[0].indexOf(m[1]) + d.to - d.from }; } }
    const n0 = new Date(now);
    const TIME = "(?:at\\s+|around\\s+)?(?:(noon|midday|midnight)|(half past|quarter past|quarter to)\\s+(\\d{1,2})|(\\d{1,2})(?:[:.](\\d\\d))?\\s*(am|pm)?)";
    const DAY = "(?:(today|tonight|tomorrow|this morning|this afternoon|this evening)(?:\\s+(morning|afternoon|evening|night))?|(?:on\\s+|next\\s+|this\\s+)?(" + DAYS.join("|") + "))";
    const EVERY = "(every day|daily|every morning|every night|every evening|every weekday|every (?:" + DAYS.join("|") + "))";
    let repeat = "", from = t.length, to = 0;
    const span = (i, len) => { from = Math.min(from, i); to = Math.max(to, i + len); };
    const ev = t.match(new RegExp("\\b" + EVERY + "\\b"));
    if (ev) { repeat = ev[1] === "daily" || /every (day|morning|night|evening)/.test(ev[1]) ? "daily" : ev[1] === "every weekday" ? "weekdays" : ev[1].replace("every ", ""); span(ev.index, ev[0].length); }
    const dm = t.match(new RegExp("\\b" + DAY + "\\b"));
    // a clock time needs "at", am/pm, a colon, or a day word next to it: a bare number isn't a time ("add 2 eggs")
    let tm = null; const re = new RegExp("\\b" + TIME + "(?![\\d%])", "g"); let c;
    while ((c = re.exec(t))) {
      const said = c[0]; if (!said.trim()) { re.lastIndex++; continue; }
      const clear = c[1] || c[2] || c[5] != null || c[6] || /^(at|around)\s/.test(said);
      const nearDay = dm && (Math.abs(c.index - (dm.index + dm[0].length)) <= 4 || Math.abs(dm.index - (c.index + said.length)) <= 4);
      const nearEvery = ev && Math.abs(c.index - (ev.index + ev[0].length)) <= 4;
      if (clear || nearDay || nearEvery) { tm = c; break; }
    }
    if (!tm && !dm && !ev) return null;
    let h = null, min = 0, ampm = "";
    if (tm) {
      span(tm.index, tm[0].length);
      if (tm[1]) { h = tm[1] === "midnight" ? 0 : 12; ampm = "fixed"; }
      else if (tm[2]) { h = +tm[3]; min = tm[2] === "half past" ? 30 : tm[2] === "quarter past" ? 15 : -15; if (min < 0) { h -= 1; min = 45; } }
      else { h = +tm[4]; min = +(tm[5] || 0); ampm = tm[6] || ""; if (h === 0 && !ampm) ampm = "fixed"; }   // (0:00 is midnight, not "the next 12 o'clock")
      if (h > 23 || min > 59) return null;
    }
    const part = dm ? (dm[2] || (/(morning|afternoon|evening|tonight)/.exec(dm[1] || "") || [])[1] || "") : (ev && /(morning|night|evening)/.exec(ev[1]) || [])[1] || "";
    if (dm) span(dm.index, dm[0].length);
    const d = new Date(n0); d.setSeconds(0, 0);
    let dayFixed = false;
    if (dm) {
      if (dm[1] && /tomorrow/.test(dm[1])) { d.setDate(d.getDate() + 1); dayFixed = true; }
      else if (dm[3]) { const want = DAYS.indexOf(dm[3]); let add = (want - d.getDay() + 7) % 7; if (add === 0 && h == null) add = 7; d.setDate(d.getDate() + add); dayFixed = add > 0; if (!add) dayFixed = false; }
      else dayFixed = false;
    }
    if (h == null) { h = part === "morning" ? 9 : part === "afternoon" ? 15 : part === "evening" ? 18 : part === "night" || part === "tonight" ? 20 : 9; ampm = "fixed"; }
    else if (ampm === "pm" && h < 12) h += 12;
    else if (ampm === "am" && h === 12) h = 0;
    else if (!ampm && h <= 12) {
      if (/afternoon|evening|night|tonight/.test(part)) { if (h < 12) h += 12; }
      else if (part !== "morning") {
        // no am or pm said: the next time the clock shows that hour
        const a = new Date(d); a.setHours(h % 12, min); const b = new Date(d); b.setHours(h % 12 + 12, min);
        if (dayFixed || repeat) h = h % 12 < 5 ? h % 12 + 12 : h % 12;  // "tomorrow at 3" means the afternoon; "tomorrow at 9" and "every day at 7" the morning
        else h = a.getTime() > now ? h % 12 : b.getTime() > now ? h % 12 + 12 : h % 12;
      } else if (h === 12) h = 0;
    }
    d.setHours(h, min);
    if (d.getTime() <= now + 20000) {                                       // already past: the next one
      if (dm && dm[3]) d.setDate(d.getDate() + 7); else d.setDate(d.getDate() + 1);
    }
    if (repeat) while (!Q.repeatsOn(repeat, d)) d.setDate(d.getDate() + 1);
    return { at: d.getTime(), repeat, from, to };
  };
  Q.repeatsOn = (repeat, d) => repeat === "daily" || (repeat === "weekdays" ? d.getDay() >= 1 && d.getDay() <= 5 : DAYS[d.getDay()] === repeat);
  // (repeat "every:120" is every 120 minutes from when it was set; the rest are days at a clock time)
  const everyMin = r => { const m = /^every:(\d+)$/.exec(r.repeat || ""); return m ? Math.max(1, +m[1]) : 0; };
  Q.nextAfter = (r, now = Date.now()) => { const n = everyMin(r); if (n) { let at = r.at; do at += n * 60000; while (at <= now); return at; } const d = new Date(r.at); do d.setDate(d.getDate() + 1); while (d.getTime() <= now || !Q.repeatsOn(r.repeat, d)); return d.getTime(); };

  // ---- saying times and lengths of time ----
  const isDate = ms => Number.isFinite(+ms) && Math.abs(+ms) <= 8.64e15;      // (a number that can be a date at all)
  Q.clock = ms => { if (!isDate(ms)) return "some time"; const d = new Date(ms); let h = d.getHours(); const ap = h < 12 ? "AM" : "PM"; h = h % 12 || 12; return d.getMinutes() ? `${h}:${pad(d.getMinutes())} ${ap}` : `${h} ${ap}`; };
  const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
  Q.dateWords = (ms, withYear = false) => { if (!isDate(ms)) return "some day"; const d = new Date(ms); return `${DAYS[d.getDay()][0].toUpperCase() + DAYS[d.getDay()].slice(1)}, ${MONTHS[d.getMonth()][0].toUpperCase() + MONTHS[d.getMonth()].slice(1)} ${ordinal(d.getDate())}${withYear ? " " + d.getFullYear() : ""}`; };
  Q.span = s => {
    s = Math.max(0, Math.round(s));
    if (s < 90 && s !== 60) return s + (s === 1 ? " second" : " seconds");
    const dys = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.round(s % 3600 / 60), parts = [];
    if (dys) parts.push(dys + (dys === 1 ? " day" : " days"));
    if (h) parts.push(h + (h === 1 ? " hour" : " hours"));
    if (m && !dys) parts.push(m + (m === 1 ? " minute" : " minutes"));
    return parts.join(" and ") || "less than a minute";
  };
  Q.whenWords = (ms, now = Date.now()) => {
    if (!isDate(ms)) return "at some point";
    const d = new Date(ms), n = new Date(now), days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(n).setHours(0, 0, 0, 0)) / 86400000);
    const day = days === 0 ? "today" : days === 1 ? "tomorrow" : days < 7 ? "on " + DAYS[d.getDay()][0].toUpperCase() + DAYS[d.getDay()].slice(1) : "on " + Q.dateWords(ms);
    return `${day} at ${Q.clock(ms)}`;
  };

  // ============================== sums ==============================
  // "17 times 23", "15 percent of 80", "square root of 144", "2 to the power of 10", "(3 + 4) * 5" -> a number, or null
  Q.calc = text => {
    let s = " " + Q.digits(text).toLowerCase() + " ";
    s = s.replace(/[?!]/g, " ").replace(/(\d),(\d{3})/g, "$1$2").replace(/\$/g, "")
      .replace(/\bsquare root of\b|\bthe square root of\b/g, " sqrt ").replace(/\bsquared\b/g, " ^ 2 ").replace(/\bcubed\b/g, " ^ 3 ")
      .replace(/\bto the power of\b|\bto the\b(?=\s*\d)/g, " ^ ").replace(/\bplus\b|\band\b(?=\s*\d)/g, " + ").replace(/\bminus\b|\bless\b|\btake away\b/g, " - ")
      .replace(/\btimes\b|\bmultiplied by\b|(?<=\d)\s*x\s*(?=\d)|×/g, " * ").replace(/\bdivided by\b|\bover\b|÷/g, " / ")
      .replace(/(\d+(?:\.\d+)?)\s*(?:percent|%)\s*(?:of|off)\b/g, " ($1 / 100) * ").replace(/(\d+(?:\.\d+)?)\s*(?:percent|%)/g, " ($1 / 100) ");
    const toks = s.match(/\d+(?:\.\d+)?|\.\d+|sqrt|[-+*/^()]/g);
    if (!toks || toks.join("").length !== s.replace(/\s+/g, "").length) return null;       // something in there isn't arithmetic
    if (!toks.some(t => /^(sqrt|[-+*/^])$/.test(t)) || !toks.some(t => /\d/.test(t))) return null;
    let i = 0;
    const peek = () => toks[i], eat = () => toks[i++];
    const atom = () => {
      const t = eat();
      if (t === "(") { const v = expr(); if (eat() !== ")") throw 0; return v; }
      if (t === "sqrt") return Math.sqrt(unary());
      if (t === undefined || !/^[\d.]/.test(t)) throw 0;
      return parseFloat(t);
    };
    const unary = () => peek() === "-" ? (eat(), -unary()) : peek() === "+" ? (eat(), unary()) : power();
    const power = () => { const b = atom(); return peek() === "^" ? (eat(), Math.pow(b, unary())) : b; };
    const term = () => { let v = unary(); while (peek() === "*" || peek() === "/") v = eat() === "*" ? v * unary() : v / unary(); return v; };
    const expr = () => { let v = term(); while (peek() === "+" || peek() === "-") v = eat() === "+" ? v + term() : v - term(); return v; };
    try { const v = expr(); return i === toks.length && Number.isFinite(v) ? v : null; } catch { return null; }
  };
  Q.num = v => { const a = Math.abs(v); const s = a >= 1e15 || (a && a < 1e-6) ? v.toExponential(4) : String(+v.toFixed(a >= 100 ? 2 : a >= 1 ? 3 : 5)); return s.replace(/\B(?=(\d{3})+(?!\d))/g, (m, _, off, str) => str.indexOf(".") >= 0 && off > str.indexOf(".") ? "" : ","); };

  // ============================== units ==============================
  // each unit: [what kind, how many base units it is, what to call it, other names]
  const U = [
    ["length", 0.001, "millimeters", "mm|millimeter|millimeters|millimetre|millimetres|mil|mils"], ["length", 0.01, "centimeters", "cm|centimeter|centimeters|centimetre|centimetres"],
    ["length", 1, "meters", "m|meter|meters|metre|metres"], ["length", 1000, "kilometers", "km|kilometer|kilometers|kilometre|kilometres|klick|klicks"],
    ["length", 0.0254, "inches", "in|inch|inches|\""], ["length", 0.3048, "feet", "ft|foot|feet|'"], ["length", 0.9144, "yards", "yd|yard|yards"], ["length", 1609.344, "miles", "mi|mile|miles"],
    ["weight", 0.001, "grams", "g|gram|grams"], ["weight", 1, "kilograms", "kg|kilo|kilos|kilogram|kilograms"], ["weight", 0.000001, "milligrams", "mg|milligram|milligrams"],
    ["weight", 0.028349523, "ounces", "oz|ounce|ounces"], ["weight", 0.45359237, "pounds", "lb|lbs|pound|pounds"], ["weight", 907.18474, "tons", "ton|tons"],
    ["volume", 0.001, "milliliters", "ml|milliliter|milliliters|millilitre|millilitres|cc|ccs"], ["volume", 1, "liters", "l|liter|liters|litre|litres"],
    ["volume", 0.00492892, "teaspoons", "tsp|teaspoon|teaspoons"], ["volume", 0.0147868, "tablespoons", "tbsp|tablespoon|tablespoons"], ["volume", 0.0295735, "fluid ounces", "fl oz|fluid ounce|fluid ounces"],
    ["volume", 0.236588, "cups", "cup|cups"], ["volume", 0.473176, "pints", "pt|pint|pints"], ["volume", 0.946353, "quarts", "qt|quart|quarts"], ["volume", 3.78541, "gallons", "gal|gallon|gallons"],
    ["speed", 0.44704, "miles an hour", "mph|miles per hour|miles an hour"], ["speed", 0.277778, "kilometers an hour", "kph|kmh|km/h|kilometers per hour|kilometers an hour|kilometres per hour"],
    ["speed", 1, "meters a second", "m/s|meters per second|metres per second"], ["speed", 0.514444, "knots", "knot|knots"],
    ["pressure", 6.894757, "psi", "psi|pounds per square inch"], ["pressure", 100, "bar", "bar|bars"], ["pressure", 1, "kilopascals", "kpa|kilopascal|kilopascals"],
    ["torque", 1.3558179, "foot-pounds", "ft-lb|ft-lbs|ft lb|ft lbs|foot pound|foot pounds|foot-pound|foot-pounds|pound feet|pound-feet|lb-ft|lb ft"],
    ["torque", 0.1129848, "inch-pounds", "in-lb|in-lbs|in lb|in lbs|inch pound|inch pounds|inch-pound|inch-pounds"], ["torque", 1, "newton meters", "nm|n-m|newton meter|newton meters|newton-meters|newton metre|newton metres"],
    ["power", 0.7457, "horsepower", "hp|horsepower|horse power"], ["power", 1, "kilowatts", "kw|kilowatt|kilowatts"],
    ["time", 1, "seconds", "second|seconds|sec|secs"], ["time", 60, "minutes", "minute|minutes|min|mins"], ["time", 3600, "hours", "hour|hours|hr|hrs"], ["time", 86400, "days", "day|days"], ["time", 604800, "weeks", "week|weeks"],
    ["temp", 0, "degrees Celsius", "c|celsius|centigrade|degrees c|degrees celsius|degrees centigrade"], ["temp", 0, "degrees Fahrenheit", "f|fahrenheit|degrees f|degrees fahrenheit"]
  ].map(([kind, f, say, names]) => ({ kind, f, say, names: names.split("|") }));
  const unitOf = name => { name = String(name).toLowerCase().trim().replace(/\.$/, ""); return U.find(u => u.names.includes(name)) || U.find(u => u.names.includes(name.replace(/s$/, ""))); };
  const UNAMES = U.flatMap(u => u.names).sort((a, b) => b.length - a.length).map(n => n.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|");
  const fraction = inches => {                                                // 0.394 -> "just over 3/8"
    const whole = Math.floor(inches), sixteenths = Math.round((inches - whole) * 16);
    if (inches > 24 || sixteenths === 0 || sixteenths === 16) return "";
    let n = sixteenths, d = 16; while (n % 2 === 0) { n /= 2; d /= 2; }
    const exact = whole + sixteenths / 16, off = inches - exact;
    return ` (${Math.abs(off) < 0.004 ? "" : off > 0 ? "just over " : "just under "}${whole ? whole + " and " : ""}${n}/${d} of an inch)`;
  };
  Q.convert = text => {
    const t = Q.digits(text).toLowerCase().replace(/[?!]/g, "").replace(/(\d),(\d{3})/g, "$1$2").replace(/°/g, " degrees ");
    const NUM = "(-?\\d+(?:\\.\\d+)?)";
    let m = t.match(new RegExp(NUM + "\\s*(" + UNAMES + ")\\s+(?:in|to|into|as|is how many|equals how many|are how many)\\s+(" + UNAMES + ")\\b")), v, a, b;
    if (m) { v = +m[1]; a = unitOf(m[2]); b = unitOf(m[3]); }
    else if ((m = t.match(new RegExp("how many\\s+(" + UNAMES + ")\\s+(?:are |is )?(?:there )?(?:in|to|per)\\s+(?:" + NUM + "|an?)?\\s*(" + UNAMES + ")\\b")))) { v = m[2] != null ? +m[2] : 1; a = unitOf(m[3]); b = unitOf(m[1]); }
    else return null;
    if (!a || !b || a.kind !== b.kind || a === b) return null;
    let out;
    if (a.kind === "temp") out = /Fahrenheit/.test(a.say) ? (v - 32) * 5 / 9 : v * 9 / 5 + 32;
    else out = v * a.f / b.f;
    const one = n => n === 1;
    const ONE = { inches: "inch", feet: "foot", "miles an hour": "mile an hour", "kilometers an hour": "kilometer an hour", "meters a second": "meter a second", horsepower: "horsepower", psi: "psi", bar: "bar",
      "degrees Celsius": "degree Celsius", "degrees Fahrenheit": "degree Fahrenheit" };
    const name = (u, n) => one(n) ? ONE[u.say] || u.say.replace(/s$/, "") : u.say;
    return `${Q.num(v)} ${name(a, v)} is ${Q.num(out)} ${name(b, +Q.num(out).replace(/,/g, ""))}${b.say === "inches" ? fraction(out) : ""}.`;
  };

  // everything below needs her page (her files, her voice): under Node only the logic above exists
  if (typeof document === "undefined") return;

  // ============================== timers, reminders, alarms ==============================
  const FILE = "reminders.json";
  let armed = null, loaded = false, pending = null;
  const save = () => loaded ? writeFile(FILE, JSON.stringify(Q.reminders, null, 1)).catch(() => {}) : Promise.resolve();   // (never saved over a file that couldn't be read)
  const yours = s => String(s).replace(/\bmy\b/gi, "your").replace(/\bi'm\b/gi, "you're").replace(/\bi am\b/gi, "you are").replace(/\bmyself\b/gi, "yourself").replace(/\bme\b/gi, "you").replace(/\bi\b/g, "you");
  Q.add = ({ at, label = "", kind = "timer", repeat = "" }) => {
    const r = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), at, label: String(label).slice(0, 120), kind, repeat, made: Date.now() };
    if (kind === "timer") r.secs = Math.round((at - r.made) / 1000);
    Q.reminders.push(r); Q.reminders.sort((a, b) => a.at - b.at); save(); arm(); return r;
  };
  Q.remove = r => { const i = Q.reminders.indexOf(r); if (i >= 0) Q.reminders.splice(i, 1); if (Q.ringing === r) Q.ringing = null; save(); arm(); };
  function arm() {
    clearTimeout(armed);
    const next = Q.reminders.find(r => !r.rang);
    if (next) armed = setTimeout(tick, Math.max(200, Math.min(next.at - Date.now(), 60000)));
    try { renderReminders(); } catch {}
  }
  function tick() {
    const due = Q.reminders.find(r => !r.rang && r.at <= Date.now());
    if (due) ring(due); else arm();
  }
  const line = r => r.kind === "timer" ? `Time's up${r.label && r.label !== "timer" ? ": " + r.label : ""}.` : r.kind === "alarm" ? `It's ${Q.clock(r.at)}.${r.label ? " " + yours(r.label) + "." : " Time to get up."}` : `Reminder: ${yours(r.label) || "you asked me to remind you about something"}.`;
  // A scheduled job (agent.js: "every two hours ask Darkly ...") doesn't ring: it's done, and the next one is set.
  Q.jobs = {};
  async function ring(r) {
    if (Q.jobs[r.kind]) { r.rang = 1; const job = Q.jobs[r.kind]; done(r); try { await job(r); } catch (e) { try { logEvent("error", { where: "scheduled " + r.kind, detail: e.message }); } catch {} } return arm(); }
    r.rang = (r.rang || 0) + 1; Q.ringing = r;
    try { window.Dark?.on && Dark.wake("an alarm"); } catch {}
    try { Face.effect("strobe", 3); Abilities.vibrate("alarm"); await Abilities.sfx("alarm"); } catch {}
    for (let i = 0; i < 20 && typeof talking !== "undefined" && talking; i++) await sleep(500);
    if (Q.ringing !== r) return arm();
    const text = line(r);
    try { transcriptLine("bot", text); logEvent("auto", { detail: "rang: " + text }); await speak(text); window.lastSpokeAt = Date.now(); } catch {}
    // it keeps at it until he says something (or it's been five times): a timer nobody heard is no use
    const limit = r.kind === "alarm" ? 8 : 4;
    if (Q.ringing === r && r.rang < limit) setTimeout(() => { if (Q.ringing === r) ring(r); }, 45000);
    else if (Q.ringing === r) done(r);
    arm();
  }
  // A tap anywhere on her stops whatever is ringing, whatever she did or didn't hear.
  if (typeof document !== "undefined") document.addEventListener("pointerdown", () => {
    const r = Q.ringing; if (!r) return;
    done(r); try { speechSynthesis.cancel(); transcriptLine("bot", "Okay."); } catch {}
  }, true);
  function done(r) {
    if (Q.ringing === r) Q.ringing = null;
    if (r.repeat) { r.at = Q.nextAfter(r); delete r.rang; Q.reminders.sort((a, b) => a.at - b.at); save(); arm(); }
    else Q.remove(r);
  }
  // "okay", "okay thanks", "stop", "got it", "I'm up", "all right all right": a few words, all of them that sort of word
  const ACK = new Set("ok okay stop got it thanks thank you i heard alright all right enough quiet shut up dismiss i'm im yes yep yeah done cancel fine nessari that hey the timer alarm off turn please cool great good".split(" "));
  const CORE = /\b(?:ok|okay|stop|got it|thanks|thank you|alright|all right|enough|quiet|shut up|dismiss|i'?m up|yes|yep|yeah|done|cancel|fine|off|snooze)\b/;
  Q.isAck = text => {
    const low = String(text).toLowerCase().replace(/[^a-z' ]+/g, " ").trim(), words = low.split(/\s+/).filter(Boolean);
    const mine = new Set(who().split(/[| ]/));
    if (new RegExp("^(?:hey |ok(?:ay)? )?(?:(?:" + who() + ") )?snooze\\b").test(low)) return true;
    if (words.length > 0 && words.length <= 6 && CORE.test(low) && words.every(w => ACK.has(w) || mine.has(w))) return true;
    // While something is ringing he shouldn't have to find the right words: "shut that one off", "turn off the one
    // minute timer", "make it stop", "that's enough". (Still not any sentence at all, so the TV doesn't answer for him.)
    return !!Q.ringing && words.length <= 10 && STOP_IT.test(low);
  };
  const STOP_IT = /\b(?:off|stop|stopped|quiet|enough|silence|hush|shush|shut|cancel|dismiss|kill|end it|knock it|cut it|i hear you|i heard you|heard you|i know|go away)\b/;
  const OFF_VERB = "cancel|stop|delete|clear|remove|kill|end|silence|dismiss|turn off|shut off|switch off|shut down|get rid of|never ?mind|forget(?: about)?";
  const secsOf = r => r.secs || Math.round((r.at - (r.made || r.at)) / 1000);
  // "cancel the timer", "turn off the one minute timer", "shut the pizza timer off", "turn that off" -> what she says, or null
  function cancelJob(low) {
    let m, kind = "", label = "", all = false;
    if ((m = low.match(new RegExp(`^(?:${OFF_VERB})\\s+(all|every|the|my|that|this)?\\s*(?:of )?(?:the |my )?(.*?)\\s*(timers?|reminders?|alarms?)$`)))) { all = /all|every/.test(m[1] || "") || /s$/.test(m[3]); label = m[2]; kind = m[3]; }
    else if ((m = low.match(/^(?:turn|shut|switch|cut)\s+(all |every |the |my |that |this )?(?:of )?(?:the |my )?(.*?)\s*(timers?|reminders?|alarms?)\s+off$/))) { all = /all|every/.test(m[1] || "") || /s$/.test(m[3]); label = m[2]; kind = m[3]; }
    else if (/^(?:(?:turn|shut|switch|cut) (?:it|that|this|that one|this one|them) off|(?:turn|shut|switch) off (?:it|that|this|that one|this one)|(?:cancel|stop|kill|end|delete) (?:it|that|this|that one|this one)|never ?mind(?: that| it)?|forget (?:it|that))$/.test(low)) {
      // no word for what: the thing he set in the last few minutes, or the only timer there is
      const fresh = Q.reminders.filter(r => Date.now() - (r.made || 0) < 180000).sort((a, b) => b.made - a.made)[0], timers = Q.reminders.filter(r => r.kind === "timer");
      const one = fresh || (timers.length === 1 ? timers[0] : null);
      if (!one) return null;
      Q.remove(one); return `Cancelled ${said(one)}.`;
    } else return null;
    kind = kind.replace(/s$/, ""); label = label.replace(/-/g, " ").replace(/\b(?:one|ones|first|last|other)$/, "").trim();
    const ofKind = Q.reminders.filter(r => r.kind === kind);
    if (!ofKind.length) return `There's no ${kind} set.`;
    let pick = ofKind;
    if (label && !all) {
      const d = Q.duration(label) || Q.duration(label + "s");               // "the one minute timer", "the 10 minute timer"
      pick = ofKind.filter(r => (r.label || "").toLowerCase().includes(label) || d && Math.abs(secsOf(r) - d.seconds) <= 1);
      if (!pick.length) {                                                    // no such name: with only one, that's the one he means
        if (ofKind.length > 1) return `Which one? You have ${ofKind.map(describe).join("; ")}.`;
        pick = ofKind;
      }
    }
    if (!all) pick = [pick[0]];
    pick.forEach(Q.remove);
    return pick.length === 1 ? `Cancelled ${said(pick[0])}.` : `Cancelled ${pick.length} ${kind}s.`;
  }
  const said = r => r.kind === "alarm" ? "the alarm" : r.kind === "timer" ? "the " + (r.label && r.label !== "timer" ? r.label + " " : "") + "timer" : "the reminder" + (r.label ? ": " + yours(r.label) : "");
  // "cancel the timer" needs no name in front of it when there is one to cancel
  Q.expecting.push(text => { const low = clean(text).toLowerCase(); return Q.reminders.length > 0 && /\b(?:timers?|alarms?|reminders?)\b/.test(low) && new RegExp(`^(?:${OFF_VERB}|turn|shut|switch)\\b`).test(low); });
  async function loadReminders() {
    // no file yet is fine (nothing set); any other trouble reading it and she tries again later rather than start from empty
    try { const j = await loadJson(FILE, []); if (Array.isArray(j)) Q.reminders = j.filter(r => r && r.at); }
    catch (e) { loaded = false; logEvent("error", { where: FILE, detail: e.message }); return; }
    loaded = true;
    // what came due while she was off: said once, then cleared (repeating ones move on to their next time)
    const missed = Q.reminders.filter(r => r.at < Date.now() - 90000);
    for (const r of missed) { if (r.repeat) { r.at = Q.nextAfter(r); delete r.rang; } else Q.reminders.splice(Q.reminders.indexOf(r), 1); }
    Q.reminders.forEach(r => delete r.rang); Q.reminders.sort((a, b) => a.at - b.at);
    if (missed.length) {
      save();
      const text = `While I was off, ${missed.length === 1 ? "this came due" : "these came due"}: ${missed.map(r => (r.kind === "timer" ? "the " + (r.label && r.label !== "timer" ? r.label + " " : "") + "timer" : yours(r.label) || "an alarm") + " (" + Q.whenWords(r.at) + ")").join("; ")}.`;
      setTimeout(async () => { try { transcriptLine("bot", text); await speak(text); } catch {} }, 8000);
    }
    arm();
  }
  const everyWords = r => { const n = everyMin(r); return n ? (n % 60 ? `every ${n} minutes` : n === 60 ? "every hour" : `every ${n / 60} hours`) : r.repeat === "daily" ? "every day" : r.repeat === "weekdays" ? "every weekday" : r.repeat ? "every " + r.repeat : ""; };
  Q.everyWords = everyWords;
  const describe = r => r.kind === "darkly" ? `${r.label === window.Agent?.STATUS_Q ? "checking on Darkly" : `asking Darkly "${r.label}"`} ${everyWords(r) || Q.whenWords(r.at)}${r.repeat ? ", next " + Q.whenWords(r.at) : ""}` : `${r.kind === "timer" ? (r.label && r.label !== "timer" ? r.label + " timer" : "a timer") + ", " + Q.span((r.at - Date.now()) / 1000) + " left" : (r.kind === "alarm" ? "an alarm" : `"${r.label}"`) + " " + Q.whenWords(r.at) + (r.repeat ? `, ${r.repeat === "daily" ? "every day" : r.repeat === "weekdays" ? "every weekday" : "every " + r.repeat}` : "")}`;

  // the list on the Settings > Reminders page
  function renderReminders() {
    const box = document.querySelector("#remList"); if (!box) return;
    box.innerHTML = Q.reminders.length ? "" : "<p class='muted'>Nothing set.</p>";
    for (const r of Q.reminders) {
      const d = document.createElement("div"); d.className = "part";
      d.innerHTML = "<div></div><div class='acts'><button class='ghost danger'>Delete</button></div>";
      d.firstChild.textContent = describe(r);
      d.querySelector("button").onclick = () => Q.remove(r);
      box.append(d);
    }
  }
  Q.render = renderReminders;

  // ============================== lists and notes ==============================
  const listFile = name => `notes/${slugOf(name.replace(/\blist\b/gi, "").trim() || "to do")}-list.md`;
  const listName = name => (name.replace(/\blist\b/gi, "").replace(/\b(the|my|our)\b/gi, "").trim() || "to-do").replace(/^to ?do$/i, "to-do");
  const readList = async name => { try { return (await readFile(listFile(name))).split("\n").filter(l => !/^#/.test(l)).map(l => l.replace(/^[-*]\s*/, "").trim()).filter(Boolean); } catch { return []; } };      // (a "# heading" line isn't an item: save_note used to put one at the top)
  const nod = () => { try { G.Extras?.body?.("nod"); } catch {} };                  // (her body says "kept" with no words)
  const writeList = (name, items) => writeFile(listFile(name), items.map(i => "- " + i).join("\n") + (items.length ? "\n" : ""));
  const splitItems = s => s.split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).map(x => x.trim().replace(/^(?:some|a|an|the)\s+/i, "").replace(/[.!?]+$/, "")).filter(Boolean);
  const sayList = items => items.length <= 1 ? items.join("") : items.slice(0, -1).join(", ") + " and " + items[items.length - 1];
  const STOP = new Set("the a an and or of to in on at for is was it my me i you your about what did say said that this with have had do does note notes find".split(" "));
  async function findNotes(query) {
    const words = query.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(w => w.length > 1 && !STOP.has(w));
    if (!words.length) return [];
    const files = [[window.memFile ? memFile() : "memory.md", "my memory"]];
    try { for (const it of (await api("/api/files?path=notes")).items || []) if (!it.dir && it.name.endsWith(".md")) files.push(["notes/" + it.name, /-list\.md$/.test(it.name) ? "your " + it.name.replace(/-list\.md$/, "").replace(/-/g, " ") + " list" : "your note \"" + it.name.replace(/\.md$/, "").replace(/-/g, " ") + "\""]); } catch {}
    const hits = [];
    for (const [path, where] of files) {
      let text = ""; try { text = await readFile(path); } catch { continue; }
      for (const raw of text.split("\n")) {
        const l = raw.replace(/^[-*#\s]+/, "").trim(); if (l.length < 3) continue;
        const low = l.toLowerCase(), score = words.filter(w => low.includes(w)).length;
        if (score >= Math.min(words.length, 2) || (words.length === 1 && score === 1)) hits.push({ score, where, line: l.replace(/^\[?\d{4}-\d\d-\d\d[^\]]*\]?\s*/, "") });
      }
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, 3);
  }

  // ============================== recognizing what he asked ==============================
  // what she's called: Nessari, and whoever she is at the moment (Gus, Sparky, Robot, or a name he gave her)
  const who = () => { let n = ""; try { n = String(personality?.name || ""); } catch {} return [...new Set(["nessari", n.toLowerCase().replace(/[^a-z0-9 ]+/g, "").trim()])].filter(Boolean).join("|"); };
  Q.who = who;
  const clean = text => { const N = who(); return String(text).trim().replace(/^(?:(?:hey|ok(?:ay)?|yo|so|um+|uh+)[,\s]+)*/i, "").replace(new RegExp("^(?:" + N + ")[,.!?\\s]+", "i"), "")
    .replace(/^(?:please|can you|could you|would you|will you|i need you to|i want you to|go ahead and)\s+/i, "").replace(new RegExp("[,\\s]*(?:please|(?<!\\b(?:the|a|an|your|my|to|of|is|be|become|back|out|named|called)[,\\s]+)(?:" + N + ")|for me|thanks|thank you)[.!?\\s]*$", "i"), "").replace(/[.!?\s]+$/, "").trim(); };

  // ---- "be quiet" ----
  // Told to be quiet, she is: she stops what she's saying, says nothing back, and volunteers nothing for an hour
  // (or for as long as he says). Timers, reminders and alarms he set still ring, and she still answers him.
  // "You can talk again" ends it. It used to go to a brain, which answered out loud.
  const QUIET = "(?:shut up|shut the (?:hell|heck|fuck) up|shut it|be quiet|quiet|quiet down|keep quiet|stay quiet|hush|shush|shh+|zip it|pipe down|enough|that'?s enough|stop talking|stop yapping|no more talking|no talking|silence|not now|leave me alone|go away|you'?re (?:being )?annoying|stop bothering me|give it a rest|don'?t talk|do not talk)";
  const QUIET_FOR = "(?: (?:for (?:the next )?(?:(?:\\d+(?:\\.\\d+)?|an?|half an?|a half|a couple(?: of)?|a few) )?(?:and a half )?(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)(?: and a half)?|for (?:a while|a bit|a little(?: while| bit)?|a minute|a sec(?:ond)?|a moment|now)|(?:for )?the rest of (?:the )?(?:day|night|evening|afternoon|morning)|tonight|today|(?:until|till) [a-z0-9:' ]{1,30}|a while|a bit|a minute|a sec(?:ond)?))?";
  const QUIET_RE = new RegExp("^(" + QUIET + ")" + QUIET_FOR + "$");
  const TALK_AGAIN = /^(?:you can (?:talk|speak)(?: again| now)?|talk again|you can speak up(?: again)?|speak up again|quiet time(?:'s| is) over|stop being quiet|you don'?t have to be quiet(?: anymore| any more)?|(?:it'?s )?(?:okay |ok |fine )?to talk(?: again| now)?|you may (?:talk|speak)(?: again| now)?)$/;
  const WHY_QUIET = /^(?:are you being quiet|why (?:are you )?(?:so |being )?quiet|how long are you quiet(?: for)?|why aren'?t you talking)$/;
  // What he said, with the politeness off both ends. ("not now" keeps its "now".)
  const quietWords = low => Q.digits(String(low).replace(/\b([ap])\.\s?m\b\.?/g, "$1m").replace(/\b(until|till) (.+)$/, (m, u, r) => u + " " + r.replace(/[a-z]+/g, w => Q.digits(w)))).replace(/[.!?,\s]+$/, "").replace(/^(?:(?:please|just|ok(?:ay)?|hey|oh|now|would you|will you|can you|could you)[, ]+)+/, "")
    .replace(/[, ]+(?:please|already|will you|would you|ok(?:ay)?)$/, "").replace(/(?<!^not|\bfor)[, ]+(?:right )?now$/, "").trim();
  const sevenTomorrow = () => { const t = new Date(); t.setHours(t.getHours() >= 7 ? 31 : 7, 0, 0, 0); return Math.max(60, (t - Date.now()) / 60000); };
  function quietMinutes(rest) {
    if (!rest) return 60;
    if (/^(?:for a (?:minute|sec(?:ond)?|moment)|a minute|a sec(?:ond)?)$/.test(rest)) return 10;      // (a figure of speech, not sixty seconds)
    const d = rest.match(/^for (?:the next )?(?:(\d+(?:\.\d+)?|an?|half an?|a half|a couple(?: of)?|a few) )?(and a half )?(seconds?|secs?|minutes?|mins?|hours?|hrs?)( and a half)?$/);
    if (d) {
      let n = !d[1] || /^an?$/.test(d[1]) ? 1 : /half/.test(d[1]) ? 0.5 : /couple/.test(d[1]) ? 2 : /few/.test(d[1]) ? 3 : +d[1];
      if (d[2] || d[4]) n += 0.5;
      return Math.max(1, n * (/^h/.test(d[3]) ? 60 : /^s/.test(d[3]) ? 1 / 60 : 1));
    }
    const u = rest.match(/^(?:until|till) (.+)$/);
    if (u) {
      const part = (u[1].match(/ (?:this |in the |at )?(morning|afternoon|evening|tonight|night)$/) || [])[1];
      const c = u[1].replace(/ (?:this |in the |at )?(?:morning|afternoon|evening|tonight|night)$/, "").match(/^(?:(\d{1,2})(?:[:. ]?(\d\d))?(?: ?o'?clock)? ?(am|pm|a m|p m)?|(noon|midnight))$/);
      if (c && part && !c[3] && !c[4]) c[3] = part === "morning" ? "am" : "pm";
      if (c) {
        const now = new Date(), at = h => { const t = new Date(now); t.setHours(h, +(c[2] || 0), 0, 0); if (t <= now) t.setDate(t.getDate() + 1); return t; };
        let t;
        if (c[4]) t = at(c[4] === "noon" ? 12 : 0);
        else { const h = +c[1] % 12; if (+c[1] > 23) return 60; t = c[3] ? at(h + (/^p/.test(c[3]) ? 12 : 0)) : +c[1] > 12 ? at(+c[1]) : [at(h), at(h + 12)].sort((x, y) => x - y)[0]; }
        return Math.max(1, (t - now) / 60000);
      }
      return sevenTomorrow();                                         // ("until I say", "until tomorrow", "until later": seven tomorrow morning at the latest)
    }
    if (/^(?:(?:for )?the rest of|tonight|today)/.test(rest)) return sevenTomorrow();
    return 60;
  }
  const speakingNow = () => { try { return typeof talking !== "undefined" && talking; } catch { return false; } };
  // Said without her name while she's talking or just after, it's still meant for her. So is "you can talk again"
  // while she's being quiet.
  const quietExpected = text => {
    const M = G.Manners; if (!M) return false;
    const s = quietWords(clean(text).toLowerCase());
    if (M.quietLeft() && TALK_AGAIN.test(s)) return true;
    return (speakingNow() || Date.now() - (G.lastSpokeAt || 0) < 30000) && QUIET_RE.test(s) && !Q.ringing;
  };
  Q.expecting.push(quietExpected);
  function quietCommand(low, raw) {
    const M = G.Manners; if (!M) return null;
    // Something else is waiting on his next words (her "loud or quiet?", a walkthrough's "enough", a memo he's
    // dictating, a yes-or-no for Darkly, his music): those words are for that, not for this.
    if (Q.wantsAll() || Q.expecting.some(f => { try { return f !== quietExpected && f(raw); } catch { return false; } })) return null;
    const s = quietWords(low);
    { const w = G.Talk?.waiting?.(); if (w && (s.includes(w.a) || s.includes(w.b))) return null; }      // (one of the two answers she offered: "loud or quiet?")
    // "Not now" and "enough" are also answers. Said to a question she just asked, or in a conversation with Darkly
    // that's still open, they're that. ("Be quiet" and "shut up" are never an answer.)
    if (/^(?:not now|enough|that'?s enough)$/.test(s)) {
      let asked = false; try { asked = typeof convo !== "undefined" && convo.open && convo.asked && Date.now() - (G.lastSpokeAt || 0) < 45000; } catch {}
      if (asked || Date.now() < (G.Agent?.thread?.until || 0)) return null;
    }
    if (TALK_AGAIN.test(s)) { if (!M.quietLeft()) return null; M.quiet(0); try { G.scheduleAuto?.(); } catch {} return "Okay."; }
    if (WHY_QUIET.test(s)) return M.quietLeft() ? `Quiet until ${Q.clock(Date.now() + M.quietLeft())}, like you said.` : null;
    if (/^(?:(?:you can|you may|you'?re allowed to|go ahead and) talk about yourself(?: again)?|tell me when (?:something happens to you|you fall(?: over)?))$/.test(s)) { G.setSelfTalk?.(true); return "Okay. I'll say when something happens to me."; }
    if (/^(?:stop talking about yourself|don'?t talk about yourself|do not talk about yourself|quit talking about yourself|leave yourself out of it)$/.test(s)) { G.setSelfTalk?.(false); return "Okay."; }
    const m = s.match(QUIET_RE); if (!m) return null;
    if (Q.ringing) return null;                                       // (said at a ringing alarm, it means the alarm: that's handled below)
    const rest = s.slice(m[1].length).trim();
    if (/^(?:quiet|enough|silence)$/.test(m[1]) && /^(?:today|tonight)$/.test(rest)) return null;      // ("quiet today" is a remark, not an order)
    const mins = quietMinutes(rest);
    try { G.shush?.("he said: " + s); } catch {}
    M.quiet(mins, s);
    return "[quiet]";
  }
  // ---- the phone itself, at once ----
  // Closing what's in the background, switching the bloat back off, and the phone's own switches: one command each
  // to Android (phone.js), so no brain, no internet and no tapping. Only ever from something he said.
  const SWITCH = "(?:the |my )?(wi-?fi|wi fi|bluetooth|mobile data|cellular data|data|airplane mode|flight mode|location|gps|dark mode|dark theme|night mode|do not disturb|dnd|battery saver|power saving(?: mode)?|auto[- ]?rotate|auto rotation|screen rotation|rotation)";
  async function phoneDirect(low) {
    const s = low.replace(/[.!?]+$/, "").replace(/^(.{8,}?)[.!?]+\s+\1$/, "$1")                 // (said twice because nothing happened the first time: once is enough)
      .replace(/^(?:(?:please|can you|could you|would you|just|go ahead and)[, ]+)+/, "").replace(/[, ]+(?:please|for me|now)$/g, "").trim();
    let body = null, m;
    // (He said "Shut off all apps" and "Clean up the phone and get rid of all the stuff you don't need": neither was
    // one of the ways of saying it she knew, so both went the long way round through a brain.)
    if (/^(?:close|kill|clear|shut(?: down| off)?|turn off|stop|quit|end|exit)(?: out| down)? (?:(?:all|every|the|my|your|of|other|unused|open|running|background)\s+)*(?:apps?|recents|recent apps)(?: (?:(?:that are|that's|running|open|left) )*in the background)?$/.test(s) || /^(?:close|shut(?: down| off)?|kill) everything(?: in the background)?$/.test(s) || /^free (?:up )?(?:some |more )?(?:ram|memory|space in memory)$/.test(s)
      || /^clean (?:up )?(?:the |my |your |this )?(?:phone|background|memory)(?: up)?(?: and (?:get rid of|close|clear|kill|shut)\b.{0,60})?$/.test(s) || /^get rid of (?:all )?(?:of )?(?:the |that )?(?:stuff|apps?|things|junk|crap) (?:(?:that )?(?:you|we|i) don'?t need|in the background|that'?s open)$/.test(s)) body = { do: "close_apps" };
    else if (/^(?:turn|switch) (?:off )?(?:the |all the )?(?:bloat(?:ware)?|junk apps?)(?: back)?(?: off)?(?: again)?$/.test(s) || /^(?:debloat|trim) (?:the |my )?phone(?: again)?$/.test(s)) body = { do: "trim" };
    else if ((m = s.match(new RegExp("^(?:turn|switch|put) (on|off) " + SWITCH + "$")))) body = { do: "set", what: m[2], to: m[1] };
    else if ((m = s.match(new RegExp("^(?:turn|switch|put) " + SWITCH + " (on|off)$")))) body = { do: "set", what: m[1], to: m[2] };
    else if ((m = s.match(new RegExp("^" + SWITCH + " (on|off)$")))) body = { do: "set", what: m[1], to: m[2] };
    else if ((m = s.match(new RegExp("^(enable|disable) " + SWITCH + "$")))) body = { do: "set", what: m[2], to: m[1] === "enable" ? "on" : "off" };
    if (!body || typeof fetch === "undefined" || !G.document) return null;
    try {
      const r = await (await fetch("/api/phone/direct", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
      const t = String(r.result || "");
      return /^FAILED: /.test(t) ? t.replace(/^FAILED: /, "").replace(/^./, c => c.toUpperCase()) : t || null;
    } catch { return "I couldn't reach my own phone controls."; }
  }
  Q.handle = async raw => {
    if (!loaded) await loadReminders();
    const text = clean(raw), low = text.toLowerCase(), now = Date.now();
    let m;
    { const q = quietCommand(low, raw); if (q) return q; }
    for (const job of Q.before) { const r = await job(text, low, raw); if (r) return r; }

    // ---- he's answering her "When?" ----
    if (pending && now < pending.until) {
      const w = Q.when(/^(?:in|at|on|every|tomorrow|tonight|today|this|next|around|noon|midnight)\b/i.test(low) || Q.duration(low) == null ? Q.norm(text) : "in " + Q.norm(text), now);
      if (w) { const label = pending.label; pending = null; const r = Q.add({ at: w.at, label, kind: "reminder", repeat: w.repeat }); return `Okay, ${Q.whenWords(r.at)}: ${yours(label)}.`; }
      if (/^(?:never ?mind|forget it|cancel|no|nothing)$/.test(low)) { pending = null; return "Okay, forgotten."; }
    } else pending = null;

    // ---- something is ringing ----
    if (Q.ringing) {
      const r = Q.ringing;
      if ((m = low.match(/^snooze(?: (?:it|that))?(?: for)? ?(.*)$/))) {
        const d = Q.duration(m[1] || "") || { seconds: 300 };
        Q.ringing = null; r.at = now + d.seconds * 1000; delete r.rang; r.repeat = ""; Q.reminders.sort((a, b) => a.at - b.at); save(); arm();
        return `Snoozed for ${Q.span(d.seconds)}.`;
      }
      if (Q.isAck(raw)) { done(r); return r.kind === "timer" ? "Okay." : "Got it."; }
    }
    { const c = cancelJob(low); if (c) return c; }
    const undoing = new RegExp(`^(?:${OFF_VERB}|turn|shut|switch|cut|no more|don'?t|do not|not)\\b|\\boff$`).test(low);

    // ---- timers ----
    if ((m = low.match(/^(?:set|start|make|create|put|give me)?\s*(?:a |an |another |the )?(?:(.+?)\s+)?timer\b\s*(?:for|of|to)?\s*(.*)$/)) && !undoing && (Q.duration(m[2]) || Q.duration(m[1] || ""))) {
      const inFront = !Q.duration(m[2]) && Q.duration(m[1] || "");          // "a 10 minute timer"
      const d = Q.duration(m[2]) || inFront;
      let label = inFront ? "" : (m[1] || "").replace(/^(?:a|an|the|new|another)\s+/, "");
      const after = !inFront ? Q.digits(m[2]).toLowerCase().replace(d.text, "").replace(/^\s*(?:for|called|named|to)?\s*(?:the|my)?\s*/, "").replace(/\bminute\b|\bhour\b/g, "").trim() : "";
      if (after && !Q.duration(after)) label = after;
      const r = Q.add({ at: now + d.seconds * 1000, label: label || "timer", kind: "timer" });
      return `${label ? label[0].toUpperCase() + label.slice(1) + " timer" : "Timer"} set for ${Q.span(d.seconds)}.`;
    }
    // ---- alarms ----
    if ((m = low.match(/^(?:set (?:an? |the |my )?alarm|wake me(?: up)?|get me up)\b\s*(?:for|at|in)?\s*(.+)$/))) {
      const w = Q.when(/^(in|at|for)\b/.test(m[1]) || /\bin \d|tomorrow|every|tonight/.test(m[1]) ? m[1] : "at " + m[1], now) || Q.when(m[1], now);
      if (w) { const r = Q.add({ at: w.at, kind: "alarm", repeat: w.repeat }); return `Alarm set for ${Q.whenWords(r.at)}${w.repeat ? ", " + (w.repeat === "daily" ? "every day" : w.repeat === "weekdays" ? "every weekday" : "every " + w.repeat) : ""}.`; }
    }
    // ---- reminders ----
    if ((m = low.match(/^(?:set (?:a |me a )?reminder|remind me|don'?t let me forget|reminder)\b[\s,:]*(.*)$/)) && m[1]) {
      const body = Q.norm(text.slice(text.length - m[1].length)), w = Q.when(body, now);
      if (w) {
        const label = (body.slice(0, w.from) + " " + body.slice(w.to)).replace(/\s+/g, " ").trim().replace(/^(?:to|about|that|of|for)\s+/i, "").replace(/\s+(?:at|on|in)$/i, "").replace(/[.!?,]+$/, "");
        const r = Q.add({ at: w.at, label, kind: "reminder", repeat: w.repeat });
        return `Okay. ${w.repeat ? (w.repeat === "daily" ? "Every day" : w.repeat === "weekdays" ? "Every weekday" : "Every " + w.repeat[0].toUpperCase() + w.repeat.slice(1)) + " at " + Q.clock(r.at) : Q.whenWords(r.at)[0].toUpperCase() + Q.whenWords(r.at).slice(1)}${now + 86400000 > r.at && !w.repeat ? " (" + Q.span((r.at - now) / 1000) + " from now)" : ""}${label ? ": " + yours(label) : ""}.`;
      }
      // no time given: ask, and take his next answer ("at 6", "in an hour", "tomorrow morning") as the time
      pending = { label: body.replace(/^(?:to|about|that|of|for)\s+/i, "").replace(/[.!?,]+$/, ""), until: now + 60000 };
      return "When?";
    }
    // ---- asking about, and cancelling, timers and reminders ----
    if (/^(?:how (?:long|much time)(?: is| do i have| have i got)? (?:left|remaining|to go)|how (?:long|much time)'?s left|what'?s left on the timer)/.test(low)) {
      const ts = Q.reminders.filter(r => r.kind === "timer");
      return ts.length ? ts.map(r => `${Q.span((r.at - now) / 1000)} left${r.label && r.label !== "timer" ? " on " + r.label : ""}`).join("; ") + "." : "There's no timer running.";
    }
    if (/^(?:what(?:'s| is| are)?|list|show|tell me|do i have|any|read)(?: me)?(?: all)?(?: of)?(?: my| the| any)? ?(?:timers?|reminders?|alarms?)(?: (?:set|do i have|are there|running|going))?$/.test(low)) {
      return Q.reminders.length ? `You have ${Q.reminders.length === 1 ? "one thing" : Q.reminders.length + " things"} set: ${Q.reminders.map(describe).join("; ")}.` : "Nothing is set.";
    }

    // ---- the time and the date ----
    if (/^(?:what(?:'s| is)? ?(?:the )?time(?: is it)?(?: now| right now)?|what time is it(?: now| right now)?|(?:do you (?:have|know) |got )the time|time)$/.test(low)) return `It's ${Q.clock(now)}.`;
    if (/^(?:what(?:'s| is)? ?(?:the |today'?s )?date(?: today| is it)?|what day is it(?: today)?|what(?:'s| is) today(?:'s date)?|what day of the week is it)$/.test(low)) return `${Q.dateWords(now, true)}.`;
    if ((m = low.match(/^how (?:many days|long) (?:until|till|til|to|before|is it (?:until|till|to))\s+(.+)$/))) {
      const target = dayNamed(m[1], now);
      if (target?.noSuchDay) return `There's no ${target.noSuchDay}.`;
      if (target) { const days = Math.round((target - new Date(now).setHours(0, 0, 0, 0)) / 86400000); return days === 0 ? "That's today." : days === 1 ? "That's tomorrow." : `${days} days, ${Q.dateWords(target)}.`; }
    }
    if ((m = low.match(/^what day (?:of the week )?(?:is|was|will)(?: it)?(?: be)?(?: on)?\s+(.+)$/))) {
      const target = dayNamed(m[1], now, true); if (target?.noSuchDay) return `There's no ${target.noSuchDay}.`; if (target) return `${Q.dateWords(target, true)}.`;
    }

    // ---- sums and conversions ----
    const conv = Q.convert(low); if (conv) return conv;
    if ((m = low.match(/^(?:what(?:'s| is)|how much is|calculate|work out|figure out)?\s*(?:a |an )?(\d+(?:\.\d+)?)\s*(?:percent|%) tip (?:on|for|of)\s*\$?(\d+(?:\.\d+)?)/))) {
      const tip = +m[2] * +m[1] / 100; return `A ${m[1]} percent tip on $${(+m[2]).toFixed(2)} is $${tip.toFixed(2)}, so $${(+m[2] + tip).toFixed(2)} in all.`;
    }
    if ((m = low.match(/^(?:what(?:'s| is| does)|how much is|calculate|work out|figure out|compute)\s+(.+?)(?: equal| come to| make)?$/)) || (m = low.match(/^((?:[\d(.]|sqrt|square root|the square root)[\s\S]*)$/))) {
      const v = Q.calc(m[1]); if (v !== null) return `${Q.num(v)}.`;
    }

    // ---- lists ----
    if ((m = text.match(/^(?:add|put)\s+(.+?)\s+(?:to|on|onto|in)\s+(?:the|my|our)\s+(.+?\s+list|list)$/i))) {
      const items = splitItems(m[1]), cur = await readList(m[2]), added = items.filter(i => !cur.some(c => c.toLowerCase() === i.toLowerCase()));
      await writeList(m[2], [...cur, ...added]); if (added.length) nod();
      return added.length ? `Added ${sayList(added)} to the ${listName(m[2])} list.` : `${items.length > 1 ? "Those are" : "That's"} already on the ${listName(m[2])} list.`;
    }
    if ((m = low.match(/^(?:what(?:'s| is)(?: on| in)?|read(?: me| out)?|tell me|show me)\s+(?:what(?:'s| is) on\s+)?(?:the|my|our)\s+(.+?\s+list|list)$/))) {
      const cur = await readList(m[1]);
      return cur.length ? `The ${listName(m[1])} list has ${cur.length === 1 ? "one thing" : cur.length + " things"}: ${sayList(cur)}.` : `The ${listName(m[1])} list is empty.`;
    }
    if ((m = text.match(/^(?:remove|take|cross|delete|scratch)\s+(?:off\s+)?(.+?)\s+(?:off|from|off of)\s+(?:the|my|our)\s+(.+?\s+list|list)$/i))) {
      const items = splitItems(m[1]).map(x => x.toLowerCase()), cur = await readList(m[2]), kept = cur.filter(c => !items.some(i => c.toLowerCase() === i || c.toLowerCase().includes(i)));
      if (kept.length === cur.length) return `I don't see ${sayList(splitItems(m[1]))} on the ${listName(m[2])} list.`;
      await writeList(m[2], kept); return `Removed. ${kept.length ? kept.length + " left" : "The " + listName(m[2]) + " list is empty now"}.`;
    }
    if ((m = low.match(/^(?:clear|empty|wipe|erase)\s+(?:the|my|our)\s+(.+?\s+list|list)$/))) { await writeList(m[1], []); return `The ${listName(m[1])} list is empty now.`; }
    if (/^what lists (?:do i have|are there|have i got)$|^(?:list|show|what are)(?: me)?(?: all)? (?:my|the) lists$/.test(low)) {
      let names = []; try { names = ((await api("/api/files?path=notes")).items || []).filter(i => /-list\.md$/.test(i.name)).map(i => i.name.replace(/-list\.md$/, "").replace(/-/g, " ")); } catch {}
      return names.length ? `You have ${names.length === 1 ? "one list" : names.length + " lists"}: ${sayList(names)}.` : "You don't have any lists yet. Say \"add milk to the shopping list\" to start one.";
    }
    // ---- notes, and finding things again ----
    if ((m = text.match(/^(?:note|make a note|take a note|write down|jot down|write this down|note down)(?: that| this| of)?[:,\s]+(.+)$/i))) {
      const d = new Date(now), stampDay = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      await writeFile("notes/notes.md", `- [${stampDay}] ${m[1].trim()}\n`, true); nod();
      return "Noted.";
    }
    if ((m = low.match(/^(?:what did i (?:say|tell you|note|write)(?: down)? about|what do (?:you|i) (?:know|have)(?: written)?(?: down)? about|find (?:my |the )?notes? (?:about|on|for)|search (?:my )?notes for|look up my notes? (?:about|on))\s+(.+)$/))) {
      const hits = await findNotes(m[1]);
      return hits.length ? hits.map(h => `From ${h.where}: ${h.line}`).join(" … ") : `I don't have anything written down about ${m[1]}.`;
    }

    // ---- the flashlight ----
    if ((m = low.match(/^(?:turn |switch |put )?(?:the |your |my )?(?:flashlight|torch|flash light)\s+(on|off)$/)) || (m = low.match(/^(?:turn|switch|put)\s+(on|off)\s+(?:the |your |my )?(?:flashlight|torch|flash light)$/))) {
      try { await api("/api/hw/extra?what=torch_" + m[1]); return m[1] === "on" ? "Light's on." : "Light's off."; } catch { return "I couldn't reach the flashlight. It needs the Termux:API app."; }
    }

    // ---- what can you do ----
    if (/^(?:what can you (?:do|help (?:me )?with)|what do you do|what are you good for|help|what are your (?:skills|abilities))$/.test(low))
      return Q.helpText || "Right away, with or without internet: timers, reminders and alarms; the time and date; sums and unit conversions; lists, and walking you through one step by step; notes and voice memos, and finding them again; where you left things; reading out whatever you hold up; your music; a rundown of your day; the flashlight, the volume and the screen's brightness; reading the phone's notifications; and watching the room while you're out. With internet, the weather, and looking things up. And you can just talk to me.";
    { const r = await phoneDirect(low); if (r) return r; }
    for (const job of Q.after) { const r = await job(text, low, raw); if (r) return r; }
    return null;
  };
  Q.clean = clean; Q.lists = { read: readList, write: writeList, name: listName, say: sayList }; Q.yours = yours;

  // "christmas", "friday", "october 31st", "the 15th", "tomorrow" -> midnight of that day (the next one coming), or null.
  // A day that is on no calendar ("february 30", "the 99th") comes back as { noSuchDay: "February 30" }, so she can say so
  // instead of handing back the next real one. February 29 is the next one that exists (a year divisible by 4, except
  // those by 100 that aren't by 400). Days are counted on the calendar, not in lumps of 24 hours: some days have 23 or 25.
  const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];             // (February at its longest)
  function dayNamed(s, now, pastOk = false) {
    s = Q.digits(s).toLowerCase().replace(/[?.!]/g, "").replace(/\b(\d+)(?:st|nd|rd|th)\b/g, "$1").trim();
    const today = new Date(now); today.setHours(0, 0, 0, 0);
    const ahead = n => { const d = new Date(today); d.setDate(d.getDate() + n); return d.getTime(); };
    const special = { christmas: [11, 25], "christmas day": [11, 25], "christmas eve": [11, 24], halloween: [9, 31], "new year": [0, 1], "new years": [0, 1], "new year's": [0, 1], "new year's day": [0, 1], "valentine's day": [1, 14], "valentines day": [1, 14], "the fourth of july": [6, 4], "fourth of july": [6, 4], "july 4": [6, 4] }[s];
    let mo = null, day = null, m, theN = false;
    if (s === "today") return today.getTime();
    if (s === "tomorrow") return ahead(1);
    if (DAYS.includes(s.replace(/^next |^this /, ""))) { const want = DAYS.indexOf(s.replace(/^next |^this /, "")); const add = (want - today.getDay() + 7) % 7 || 7; return ahead(add); }
    if (special) [mo, day] = special;
    else if ((m = s.match(new RegExp("^(?:the )?(" + MONTHS.join("|") + ") (?:the )?(\\d{1,2})$")))) { mo = MONTHS.indexOf(m[1]); day = +m[2]; }
    else if ((m = s.match(new RegExp("^(?:the )?(\\d{1,2}) (?:of )?(" + MONTHS.join("|") + ")$")))) { mo = MONTHS.indexOf(m[2]); day = +m[1]; }
    else if ((m = s.match(/^the (\d{1,2})$/))) { day = +m[1]; theN = true; }
    if (day == null) return null;
    if (theN) {
      if (day < 1 || day > 31) return { noSuchDay: `${ordinal(day)} day in any month` };
      // the next month (this one if it hasn't gone by) that has such a day
      for (let k = 0; k < 14; k++) {
        const first = new Date(today.getFullYear(), today.getMonth() + k, 1), c = new Date(first.getFullYear(), first.getMonth(), day);
        if (c.getMonth() === first.getMonth() && c.getTime() >= today.getTime()) return c.getTime();
      }
      return null;
    }
    if (day < 1 || day > DAYS_IN[mo]) return { noSuchDay: `${MONTHS[mo][0].toUpperCase() + MONTHS[mo].slice(1)} ${day}` };
    const make = y => { const c = new Date(y, mo, day); return c.getMonth() === mo ? c : null; };      // (null in a year with no February 29)
    let y = today.getFullYear(), d = make(y);
    if (!d || (!pastOk && d.getTime() < today.getTime())) for (let k = 1; k <= 8 && (!d || d.getTime() < today.getTime() && !pastOk || !d); k++) d = make(y + k);
    return d ? d.getTime() : null;
  }

  setTimeout(() => loadReminders().catch(() => {}), 1500);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && loaded) tick(); });
})();
