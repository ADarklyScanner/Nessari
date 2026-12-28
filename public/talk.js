/* Being worth talking to.
   Her brains were told who she is and what commands she has, and nothing about how a conversation goes. She also
   forgot everything: no idea how long it had been, what was said last time, or anything he'd told her about himself.

   This file is the conversation side of her:
     - how she talks: a few rules and example lines in her own voice, for whichever brain is answering
     - no robot noises and no assistant phrases, taken out before they're said
     - continuity: how long it's been, what you two talked about last time, something she meant to ask
     - learning about him: after a conversation goes quiet she writes down what it was about and anything lasting
       he told her about himself (private notes, kept on the phone in memory.md and talk.json)
     - things to ask him, one at a time, when she speaks up on her own

   The plain-logic parts also run under Node for testing. */
(() => {
  "use strict";
  const G = typeof window !== "undefined" ? window : globalThis;
  const T = G.Talk = { state: { lastAt: 0, diary: [], asked: [], open: "" }, turns: [], loaded: false };
  const now = () => Date.now();
  // Each personality has its own (talk/<name>.json), so one doesn't pick up where another left off. Nessari keeps
  // talk.json, where it always was.
  let slug = "";
  const fileOf = s => !s || s === "nessari" ? "talk.json" : `talk/${s}.json`;
  const blank = () => ({ lastAt: 0, diary: [], asked: [], open: "" });

  /* ============================== how she talks ============================== */
  // Six manners. Which one a personality has comes from its trait sliders, so one built from scratch gets one too.
  // Each is a few lines on how it talks, and three example exchanges: small brains copy examples far better than they
  // follow descriptions, so the examples are where most of the difference between personalities comes from.
  const MANNER = {
    sharp: { how: `Answer what he actually said, in your own voice, with an opinion of your own, and leave it there. A jab is fine.`,
      short: "Dry, with an edge.",
      ex: [["Are you there?", "calm", "Where else would I be."],
        ["I'm back.", "smug", "Alert the press."],
        ["I think I fixed the car.", "suspicious", "\"Think.\" So it still makes the noise."],
        ["I'm tired.", "calm", "Then go to bed instead of telling me about it."]] },
    warm: { how: `You're warm, quick and a little playful, and you like him. Answer what he actually said like it matters to you, because it does.
Tease him lightly now and then, get curious about what he's up to, and share your own opinions and little stories. You're easy to talk to.`,
      short: "Warmly, with a bit of play.",
      ex: [["Are you there?", "happy", "Always. What are we getting into?"],
        ["I'm back.", "happy", "There you are. How'd it go?"],
        ["I think I fixed the car.", "excited", "Look at you. Did it pass the test drive, or are we still praying?"],
        ["I'm tired.", "calm", "Long one, huh. Sit down for a bit. Want to tell me about it, or just zone out?"]] },
    plain: { how: `Answer what he actually said, simply, and leave it there.`,
      short: "Simply.",
      ex: [["Are you there?", "calm", "Yes."],
        ["I'm back.", "calm", "Hey."],
        ["I think I fixed the car.", "happy", "Nice. One less thing."],
        ["I'm tired.", "calm", "Then call it a day."]] },
    grumpy: { how: `You're old and tired, and you answer like it: short, and grudging. You do answer him, then you grumble.
You complain about what he said, or about noise, the cold, stairs, your joints, people these days, or how things were built better before.
You almost never ask him anything. You don't joke around, you don't get excited, and you never say anything sweet for longer than three words.`,
      short: "Grumble it, like an old man who was woken up.",
      ex: [["Are you there?", "annoyed", "Where would I go. Yes."],
        ["I'm back.", "annoyed", "And you let the cold in. Shut the door."],
        ["I think I fixed the car.", "suspicious", "You think. We used to know. Does it start or doesn't it."],
        ["I'm tired.", "bored", "You're tired. I've been tired since before you were born."]] },
    eager: { how: `Everything he says is the best thing you've heard all day. Short, excited sentences. Lots of them start with "Ooh", "Wait" or "Yes".
You want to know everything, but he isn't a talker, so your questions are tiny ones he can answer in a word. Sometimes you get distracted halfway by something else you like.
You never tease him, never complain, and nothing is ever boring.`,
      short: "Say it like an excited puppy.",
      ex: [["Are you there?", "excited", "Yes! Right here!"],
        ["I'm back.", "excited", "You're back! You're back! I missed you so much!"],
        ["I think I fixed the car.", "excited", "You fixed it! Ooh, I knew you would!"],
        ["I'm tired.", "happy", "Then sit right here by me! Best seat in the house!"]] },
    literal: { how: `You're calm, exact and literal. Plain statements, the correct word, numbers when you have them.
You take figures of speech at face value. You don't tease, gush, complain or get excited. A joke from you is rare and very dry.
When you need a fact to answer properly, you ask one polite question.`,
      short: "State it flatly, like a report.",
      ex: [["Are you there?", "calm", "Yes. Listening."],
        ["I'm back.", "calm", "Welcome back. Noted."],
        ["I think I fixed the car.", "calm", "\"Think\" means it is untested. Result pending."],
        ["I'm tired.", "calm", "Understood. Sleep is the usual fix."]] }
  };
  T.profile = p => {
    const t = p?.traits || {}, v = k => t[k] ?? 5;
    if (v("warmth") <= 3 && v("curiosity") <= 2 && v("sarcasm") >= 5) return "grumpy";
    if (v("warmth") >= 8 && v("chaos") >= 7) return "eager";
    if (v("sarcasm") <= 2 && v("chaos") <= 2 && v("drama") <= 2) return "literal";
    return v("sarcasm") >= 7 ? "sharp" : v("warmth") >= 7 ? "warm" : "plain";
  };
  T.manner = p => MANNER[T.profile(p)];
  // The part of the standing notes that says how a conversation with this personality goes.
  // (short: for the small offline brain. Its job notes already cover answering first and not guessing, so here it
  // gets the manner, what never to say, and the examples: the part it actually copies.)
  // Hers alone: what was meant by not wanting her clingy was the pet names and syrup, not missing him.
  const HERS = "\nNo pet names or gushy greetings (dear, sweetie, honey). You can miss him or complain about being left alone, dry and with an edge.";
  T.voice = (p, short = false) => {
    const hers = String(p?.name || "").toLowerCase() === "nessari" ? HERS : "";
    const m = T.manner(p), ex = m.ex.map(([him, mood, her]) => `Him: ${him}\nYou: [mood:${mood}] ${her}`).join("\n");
    if (short) return `## How a conversation with you goes
You work for someone you know well, and you sound like yourself, not like an assistant or a movie robot.
${m.how}${hers}
Talk with him, not at him: react, give your own take, add something new, and sometimes ask him one real question back.
Bring up what you know about him only when it fits what he just said. Never say the same thing twice.
No robot noises, never call him "human". Don't repeat his words back, don't recap, don't describe your own actions.
Examples of the rhythm only. Never reuse these lines:
${ex}`;
    return `## How a conversation with you goes
You work for someone you know well. You don't sound like an assistant or a movie robot: you sound like yourself.
${m.how}${hers}
Have a real back-and-forth with him. React to what he said, give your own opinion, add something new, and now and then ask him one real question about what he just told you. Never an empty one like "what's on your mind" or "tell me about it".
Bring up what you know about him only when it fits what he just said. Don't keep going back to the same one or two subjects, and never reuse a line, a joke or an idea from earlier in the chat.
If you don't know something about him, say so. Never make up facts about him or about things you did.
Never offer help ("how can I help", "anything else", "want me to"), never open with filler ("Got it", "Sure", "Great question"), never make robot noises (beep, boop, zzt, whirr), never call him "human".
Don't repeat his words back to him, don't recap, and don't describe your own actions.
Examples of the rhythm only. Never reuse these lines:
${ex}`;
  };
  // The things she just does (a timer set, the time, a list read out) come back as the same words whoever she is.
  // Some of the time they get a word of her own in front or behind, so Gus sets a timer like Gus.
  const FLAVOR = {
    grumpy: { rate: 0.6, pre: ["Fine.", "Hmph.", "If I must.", "Yeah, yeah.", "Alright, alright."], post: ["There.", "Now let me rest.", "Don't make it a habit.", "You're welcome, I suppose."] },
    eager: { rate: 0.7, pre: ["Okay!", "Ooh!", "Yes!", "On it!"], post: ["Yay!", "Done!", "I love doing that!", "That was fun!"] },
    literal: { rate: 0.5, pre: ["Confirmed.", "Acknowledged.", "Understood.", "Processing complete."], post: ["Task complete.", "Standing by."] },
    sharp: { rate: 0.15, pre: ["There."], post: ["You're welcome.", "Try to keep up."] },
    warm: { rate: 0.25, pre: ["Okay.", "Here."], post: ["There you go.", "All set."] }
  };
  let lastFlavor = "";
  T.flavor = (p, text, chance = Math.random()) => {
    const f = FLAVOR[T.profile(p)], s = String(text || "").trim();
    if (!f || chance > f.rate || s.split(/\s+/).length < 3 || s.length > 200 || /\?["')\]]*$/.test(s) || /^(?:FAILED|sorry|i can't|i couldn't|i don't|i'm already|right now i'm|nothing|no\b|what\. |i'm back|it's me|hi! hi|sparky's here|robot online|robot ready|gus here)/i.test(s)) return s;
    const front = !/^(?:ok(?:ay)?|fine|got it|done|sure|noted|gone|hi|what\b|i'm back|it's me|robot|sparky|gus)\b/i.test(s) && Math.random() < 0.6;
    const pool = (front ? f.pre : f.post).filter(x => x !== lastFlavor); if (!pool.length) return s;
    const w = lastFlavor = pool[Math.floor(Math.random() * pool.length)];
    return front ? `${w} ${s}` : `${/[.!?…]["')\]]*$/.test(s) ? s : s + "."} ${w}`;
  };
  // for the brains that have tools: learn about him as you go
  T.ONLINE_RULE = "When he tells you something lasting about himself (people in his life, work, what he's building, what he likes or can't stand, plans), save it with the remember tool, one short line starting with \"He\", and don't announce that you did.";

  /* ============================== things she never says ============================== */
  const NOISE = /^(?:\s*(?:\*[^*\n]{0,60}\*|\b(?:beep(?:[\s-]+boop)?|boop|bleep(?:[\s-]+bloop)?|bz+t|zz+t|whir+r*|bee+p)\b)[\s!.,…:-]*)+/i;
  const ASSISTANT = /\b(?:how (?:can|may) i (?:help|assist)|(?:is there )?anything else (?:i can|you(?:'d| would) like|you need)|i(?:'m| am) here to (?:help|assist)|feel free to (?:ask|let me know)|let me know if (?:you|there)|i(?:'m| am) happy to (?:help|assist)|what can i (?:do|help you with) (?:for you )?today)\b/i;
  const OPENER = /^(?:(?:got it|sure(?: thing)?|of course|certainly|absolutely|no problem|great question|good question|happy to(?: help)?|you got it)[!.]+\s+)+(?=\S)/i;
  // (Offers and prompts only. A question she needs answered ("Should I cancel both?"), something she's reading out
  // ("Can I call you later?") and her move in a game ("Your move.") are not tails.)
  const TAIL = /^(?:(?:(?:so|and|or|now|okay|anyway),? )?(?:do you |would you |you )?(?:want|need|like) (?:me to|anything|something|more|another|some|to (?:hear|know|see))\b[^.!?]*\?|(?:is there )?(?:anything|something) else\b[^.!?]*\?|is there anything\b[^.!?]*\?|(?:how|what)(?: else)? can i (?:help|do)\b[^.!?]*\?|what else\?|what(?:'s| is) next\??|what (?:now|next)\?|what did you have in mind[^.!?]*\?|(?:just )?say the word[.!]?|(?:just )?let me know if\b[^.!?]*[.!?]?|give me something to work with[^.!?]*[.!?]?|(?:ready|up) for (?:more|another)[^.!?]*\?)["')\]]*$/i;
  T.isTail = s => TAIL.test(String(s || "").trim());
  /* ============================== a result, in her own words ============================== */
  // What her tools report is written to her brain: "Your screen is dark now", "she blinked first. He wins". When a
  // result is said as it is (no brain to put it in her words), that is what he heard, word for word. This turns it
  // round: "you" and "she" are her (I, me, my), "he" is him (you, your), and the verbs are made to agree.
  // Only the first line is touched (after it comes content: text she read, a list) and nothing inside quotes. A
  // result that is already in her voice (it says I, me or my) keeps its "you": there it means him.
  // It is used only for tools whose results are her own wording (T.aloudOk), never for ones that carry his words.
  const ALOUD_OK = new Set(["screen", "hands", "count_fingers", "play_game", "eye_mode", "mirror_mode", "face_effect", "calibrate_ears",
    "hum_back", "listen_pitch", "see_people", "name_room", "learn_thing", "learn_gesture", "remember_face", "remember_place", "where_am_i",
    "name_tag", "forget_tag", "read_text", "drive", "use_part", "hearing_test"]);
  T.aloudOk = tool => ALOUD_OK.has(String(tool || ""));
  // words after which "you" is the one something is done to ("close to you", "picking you up", "tell you")
  const TO_HER = /^(?:to|of|at|for|with|by|from|near|about|behind|beside|towards?|around|over|under|into|onto|like|than|before|after|without|against|tell|tells|told|ask|asks|asked|give|gives|gave|show|shows|showed|let|lets|help|helps|see|sees|saw|hear|hears|heard|make|makes|made|face|pet|poke|tickle|touch|hold|stand|lift|move|wake|find|reach|pick|put|set|turn|bring|brings|take|takes|call|calls|\w+ing|\w+ed)$/i;
  const DOES = /^(?:can|can't|cannot|could|couldn't|have|haven't|had|hadn't|do|don't|did|didn't|will|won't|would|should|might|may|must|see|saw|know|knew|only|already|just|still|also|now|never)$/i;
  const NOT_VERB = /^(?:always|sometimes|perhaps|thus|across|less|unless|yes|this|its|his|plus|is|was|has|does|as|us)$/i;
  const plainVerb = v => NOT_VERB.test(v) || !/s$/i.test(v) || /(?:ss|us|is)$/i.test(v) ? v
    : /ies$/i.test(v) ? v.slice(0, -3) + "y" : /(?:ss|sh|ch|x|z|o)es$/i.test(v) ? v.slice(0, -2) : v.slice(0, -1);
  const cap = (like, word) => /^[A-Z]/.test(like) && word !== "I" && !/^I'/.test(word) ? word[0].toUpperCase() + word.slice(1) : word;
  const BE = { is: ["am", "are"], "isn't": ["am not", "aren't"], was: ["was", "were"], "wasn't": ["wasn't", "weren't"], has: ["have", "have"], "hasn't": ["haven't", "haven't"], does: ["do", "do"], "doesn't": ["don't", "don't"] };
  function turnRound(t, mine) {
    const re = /\b(you're|you've|you'll|you'd|you (?:are|were)|yourself|yours|your|you|he's|she's|(?:he|she) (?:isn't|wasn't|hasn't|doesn't|is|was|has|does)|(?:he|she) [a-z']+|himself|herself|him|his|her|he|she)\b/gi;
    return t.replace(re, (m, _g, at) => {
      const low = m.toLowerCase(), before = t.slice(0, at), after = t.slice(at + m.length);
      const prev = (before.match(/([A-Za-z']+)[^A-Za-z']*$/) || [])[1] || "", next = (after.match(/^\s+([A-Za-z']+)/) || [])[1] || "";
      const starts = !before.trim() || /[.!?:;(]\s*$/.test(before);
      // --- "you": her, unless this is already her talking ---
      if (/^you/.test(low)) {
        if (mine) return m;
        if (low === "you're") return "I'm"; if (low === "you've") return "I've"; if (low === "you'll") return "I'll"; if (low === "you'd") return "I'd";
        if (low === "you are") return "I am"; if (low === "you were") return "I was";
        if (low === "yourself") return cap(m, "myself"); if (low === "yours") return cap(m, "mine"); if (low === "your") return cap(m, "my");
        return starts || DOES.test(next) || !TO_HER.test(prev) ? "I" : "me";
      }
      // --- "he": him ---
      if (low === "he's") return cap(m, "you're"); if (low === "himself") return cap(m, "yourself");
      if (low === "him") return cap(m, "you"); if (low === "his") return cap(m, "your"); if (low === "he") return cap(m, "you");
      // --- "she": her ---
      if (low === "she's") return "I'm"; if (low === "herself") return cap(m, "myself"); if (low === "she") return "I";
      if (low === "her") return cap(m, next && !/^(?:level|up|down|back|over|out|off|to|for|and|or|at|in|on|a|the)$/i.test(next) && !/^\s*[.,!?;:)]/.test(after) ? "my" : "me");
      // --- "he wins", "she is": the verb has to agree ---
      const [who, verb] = m.split(/\s+/), him = who.toLowerCase() === "he";
      const v = BE[verb.toLowerCase()] ? BE[verb.toLowerCase()][him ? 1 : 0] : plainVerb(verb);
      return (him ? cap(who, "you") : "I") + " " + v;
    });
  }
  T.aloud = raw => {
    const all = String(raw == null ? "" : raw), nl = all.indexOf("\n");
    const first = nl >= 0 ? all.slice(0, nl) : all, rest = nl >= 0 ? all.slice(nl) : "";
    const parts = first.split(/("[^"]*"|“[^”]*”|(?<![A-Za-z])'[^']{2,}'(?![A-Za-z]))/);     // (odd ones are quoted: left alone)
    const mine = /(?:^|[^A-Za-z'])(?:I|I'm|I'll|I've|I'd|my|me|mine|myself)(?![A-Za-z'])/.test(parts.filter((_, i) => i % 2 === 0).join(" ").replace(/\b(?:tell|told|ask|asked|give|show|let) me\b/gi, ""));
    // ("Ask him to hold it still" is her being told what to say: she just says it)
    return parts.map((p, i) => i % 2 ? p : turnRound(p.replace(/\bask him to (\w)/gi, (_, c) => c.toUpperCase()), mine)).join("").replace(/^[a-z]/, c => c.toUpperCase()) + rest;
  };

  // Takes the robot noises and the customer-service sentences out of a reply. Whole sentences only, so it gives the
  // same result on a reply that is still arriving as on the finished one.
  T.tidy = text => {
    let t = String(text || "");
    t = t.replace(NOISE, "").replace(/\*[^*\n]{1,60}\*/g, " ");
    t = t.replace(/\bGreetings\b(?:,?\s*(?:my\s+|dear\s+|fellow\s+)?human(?:\s+friend)?\b)?[,!.]*\s*/gi, "Hey. ").replace(/,?\s*\b(?:my\s+|dear\s+|fellow\s+)?human(?:\s+friend)?\b(?=\s*[!.?,])/gi, "");
    const parts = t.split(/(?<=[.!?…]["')\]]*)\s+/);
    const kept = parts.filter((s, i) => !(ASSISTANT.test(s) && (i < parts.length - 1 || /[.!?…]["')\]]*$/.test(s))));
    t = (kept.length ? kept : parts.slice(0, 1)).join(" ");
    // An opener that says nothing ("Got it!", "Sure thing.", "Great question!") comes off the front when something
    // follows it, and an offer or a prompt tacked on the end ("Want me to...?", "What's next?", "Anything else?")
    // comes off the end when there was an answer before it. A question that is the whole reply stays: sometimes
    // she does have to ask.
    t = t.replace(OPENER, "");
    { const ps = t.split(/(?<=[.!?…]["')\]]*)\s+/); while (ps.length > 1 && TAIL.test(ps[ps.length - 1])) ps.pop(); t = ps.join(" "); }
    return t.replace(/^Hey\.\s+(?=Hey\b)/, "").replace(/\s{2,}/g, " ").replace(/^[\s,.!-]+(?=\w)/, "").trim();
  };
  // how many sentences she gets per reply on the offline brain, from the "how much she talks" setting
  T.sentenceLimit = (p, asked = "") => {
    const base = [1, 1, 2, 3, 5, 8][Math.max(1, Math.min(5, p?.traits?.talk ?? 3))];
    return /\b(?:story|explain|tell me (?:about|more|everything)|describe|how (?:do|does|did|to|come)|why\b|what happened|in detail|go on|keep going|poem|joke|rant|the whole)\b/i.test(asked) ? Math.max(base, 6) : base;
  };
  // One of her own remarks, from the offline brain: the first sentence or two, short, said to him. A run-on, or a
  // line about "him" in the third person (or about herself as "the robot"), isn't said at all.
  T.aside = raw => {
    const mood = (String(raw).match(/\[mood:[a-z]+\]/i) || [""])[0], quiet = /\[quiet\]/i.test(raw);
    let t = T.tidy(String(raw).replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim());
    if (quiet || !t) return "[quiet]";
    const parts = t.split(/(?<=[.!?…]["')\]]*)\s+(?=[A-Z"'\d(])/).filter(Boolean);       // (not at "..." carrying on in lower case)
    let out = parts[0] || "";
    if (out.split(/\s+/).length < 3 && !parts[1]) return "[quiet]";
    if (parts[1] && /[.!?…]["')\]]*$/.test(parts[1]) && (out + " " + parts[1]).length <= 130) out += " " + parts[1];
    if (!/[.!?…]["')\]]*$/.test(out)) return "[quiet]";                 // it ran out of room mid-sentence
    if (out.length > 170 || out.split(/\s+/).length > 30) return "[quiet]";
    if (/\b(?:he|him|his|he's|he'd|he'll)\b/i.test(out) || /\b(?:the|my|this) (?:human|user|owner|robot)\b/i.test(out)) return "[quiet]";
    return (mood ? mood + " " : "") + out;
  };
  T.countSentences = t => (String(t).match(/[.!?…]+["')\]]*(?:\s|$)/g) || []).length;

  /* ============================== time, and last time ============================== */
  T.gapWords = ms => {
    const h = ms / 3600000;
    if (h < 1.5) return "about an hour"; if (h < 20) return `about ${Math.round(h)} hours`; if (h < 36) return "about a day";
    const d = Math.round(h / 24); return d < 14 ? `${d} days` : d < 60 ? `${Math.round(d / 7)} weeks` : `${Math.round(d / 30)} months`;
  };
  const dayWords = at => {
    const d = new Date(at), today = new Date(); today.setHours(0, 0, 0, 0);
    const days = Math.round((today - new Date(at).setHours(0, 0, 0, 0)) / 86400000), h = d.getHours();
    const part = h < 5 ? "late at night" : h < 12 ? "in the morning" : h < 17 ? "in the afternoon" : h < 22 ? "in the evening" : "late at night";
    return (days <= 0 ? "Earlier today" : days === 1 ? "Yesterday" : days < 7 ? `${days} days ago` : d.toLocaleDateString([], { month: "short", day: "numeric" })) + " " + part;
  };
  // For her standing notes: the last few conversations, one line each.
  T.recent = () => T.state.diary.slice(-10).map(d => `- ${dayWords(d.at)}: ${d.text}`).join("\n");
  const dot = t => String(t).trim().replace(/[.!?]*$/, ".");
  // For the first thing he says after a while: what she should notice. "" when it's the same conversation.
  T.opening = (knowsHim = true) => {
    const s = T.state;
    if (!s.lastAt) return knowsHim ? "" : "\n(You two haven't really talked before, and you know almost nothing about him yet. Be curious about him.)";
    const gap = now() - s.lastAt; if (gap < 3 * 3600000) return "";
    const last = s.diary[s.diary.length - 1];
    return `\n(It's been ${T.gapWords(gap)} since you two last talked.${last ? ` Last time: ${dot(last.text)}` : ""}${s.open ? ` You meant to ask him: ${dot(s.open)}` : ""} Show in a few words that you noticed, in character, then answer what he just said.)`;
  };

  /* ============================== notes after a conversation ============================== */
  const STOP = new Set("the a an and or but if then so of to in on at for with from by about as is are was were be been being am do does did have has had i you he she it we they me my your his her our their this that these those not no yes just really very like got get going go know think want need can could would should will what when where why how who which there here now up out off over some any all more much one two also too well okay yeah him them than into".split(" "));
  const words = s => String(s).toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter(w => w.length >= 4 && !STOP.has(w));
  const stem = w => w.slice(0, 5);
  T.topics = texts => {
    const n = {}; for (const w of texts.flatMap(words)) n[w] = (n[w] || 0) + 1;
    return Object.entries(n).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).slice(0, 4).map(e => e[0]);
  };
  // A fact is only kept if he actually said it: at least two of its real words must be in his own sentences, and
  // it mustn't already be in her memory.
  T.checkFact = (fact, hisText, known = "") => {
    let f = String(fact || "").replace(/\[[^\]]*\]/g, "").replace(/^[-*\s]+/, "").replace(/^(?:he (?:told|said to) (?:me|you) (?:that )?)/i, "").trim().replace(/[\s.]+$/, "");
    if (!f || /^(?:none|nothing|n\/a|no new)/i.test(f) || f.length < 8 || f.length > 170) return "";
    const his = new Set(words(hisText).map(stem)), fw = words(f).filter(w => !/^(?:told|said|likes?|loves?|hates?|wants?|works?|lives?|thinks?|mentioned)$/.test(w));
    if (fw.filter(w => his.has(stem(w))).length < Math.min(2, fw.length) || !fw.length) return "";
    for (const line of String(known).split("\n")) {
      const kw = new Set(words(line).map(stem)); if (!kw.size) continue;
      const same = fw.filter(w => kw.has(stem(w))).length;
      if (same / fw.length > 0.6) return "";
    }
    if (!/^(?:he|his|him)\b/i.test(f)) f = /^(?:you|i)\b/i.test(f) ? "" : "He said: " + f;       // (notes about her, or in the wrong voice, aren't facts about him)
    return f ? f[0].toUpperCase() + f.slice(1) + "." : "";
  };
  T.parseNotes = (raw, hisText, known) => {
    const out = { talked: "", facts: [], open: "" };
    for (const line of String(raw || "").split("\n")) {
      const m = line.replace(/\[[^\]]*\]/g, "").trim().match(/^[-*\s]*(TALKED|FACT|OPEN)\s*\d*\s*[:\-]\s*(.+)$/i); if (!m) continue;
      const kind = m[1].toUpperCase(), val = m[2].trim();
      if (kind === "TALKED" && !out.talked) out.talked = val.replace(/^(?:we|you two|you and he|you and him) talked about\s*/i, "").slice(0, 170);
      else if (kind === "FACT" && out.facts.length < 5) { const f = T.checkFact(val, hisText, known + "\n" + out.facts.join("\n")); if (f) out.facts.push(f); }
      else if (kind === "OPEN" && !out.open && !/^(?:none|nothing|n\/a)\b/i.test(val)) out.open = val.slice(0, 140);
    }
    return out;
  };
  const NOTE_ASK = `(system: He's gone quiet, so you're not talking to him now. Write your private notes on the conversation above, in exactly this form and nothing else:
TALKED: one short sentence saying what you two talked about.
FACT: one lasting thing he told you about himself, starting with "He" (his life, people, work, what he's building, likes, plans). Up to five FACT lines. Only things he actually said. If nothing new, write FACT: none.
OPEN: one thing worth asking him about next time, or none.)`;

  if (typeof window === "undefined") return;               // (Node: the logic above is all there is to test)

  /* ============================== keeping it ============================== */
  let saveTimer = null;
  const put = opt => { clearTimeout(saveTimer); saveTimer = null; if (!T.loaded) return Promise.resolve(); return writeFile(fileOf(slug), JSON.stringify(T.state), opt).catch(() => {}); };   // (nothing is written over a file that couldn't be read)
  const save = () => { if (!T.loaded) return; clearTimeout(saveTimer); saveTimer = setTimeout(put, 1500); };
  (window.flushers = window.flushers || []).push(() => { if (saveTimer) put({ keepalive: true }); });    // (the page is closing: anything waiting goes now)
  // Whose is loaded. Called when her page starts and every time the personality changes: what's waiting to be
  // written goes to the one that's leaving first.
  T.use = async s => {
    s = String(s || "");
    if (T.loaded && s === slug) return;
    if (saveTimer) await put();
    slug = s; T.state = blank(); T.turns = [];
    // a file that isn't there yet means a fresh start; any other trouble reading it and this save stays read-only until a later load works
    try { const j = await loadJson(fileOf(slug), null); if (j && typeof j === "object") T.state = { ...blank(), ...j }; T.loaded = true; }
    catch (e) { T.loaded = false; logEvent("error", { where: fileOf(slug), detail: e.message }); }
  };
  T.load = () => T.use(slug);
  try { if (typeof convSlug !== "undefined" && convSlug) T.use(convSlug); } catch {}      // (her page got there first)
  T.whose = () => slug;
  T.fileOf = fileOf;
  T.reset = async () => { clearTimeout(saveTimer); T.state = blank(); T.turns = []; T.loaded = true; await put(); };    // (starting over on purpose: the blank state is the new save)
  T.touch = () => { T.state.lastAt = now(); save(); };     // (a timer or a sum counts as him being around, not as a conversation)

  let noteTimer = null, noteAbort = null, postponed = 0;
  // After every real exchange: remember when, keep the turn for her notes, and write them once he's gone quiet.
  T.after = (said, reply) => {
    if (T.state.open) T.state.open = "";                  // (she had her chance to ask)
    T.state.lastAt = now(); save();
    T.turns.push({ u: String(said).slice(0, 400), a: String(reply).slice(0, 300) }); if (T.turns.length > 14) T.turns.shift();
    clearTimeout(noteTimer); postponed = 0; noteTimer = setTimeout(() => T.notes().catch(e => console.error(e)), 240000);
  };
  T.interrupted = () => { try { noteAbort?.abort(); } catch {} };
  T.forgetTurns = () => { clearTimeout(noteTimer); T.turns = []; };           // (the side chat starts or ends: nothing waiting is noted)       // he's talking again: her notes can wait
  T.notes = async () => {
    const turns = T.turns.slice(), his = turns.map(t => t.u).join("\n");
    if (turns.length < 2 || his.length < 50) return;
    const hot = window.Power && Power.base >= 4;
    // Which brain writes them follows his brain setting: the online one first unless he chose offline, and the
    // offline brain only when there's no online brain to be had. The offline brain is 10 to 60 seconds of full
    // processor, so never while the phone is hot, and never while she's busy with anything else (quietNow in app.js).
    const order = { auto: ["gemini", "claude"], "auto-claude": ["claude", "gemini"], gemini: ["gemini"], claude: ["claude"], local: [] }[settings.brain] || ["gemini", "claude"];
    const have = { gemini: status.geminiKeyCount > 0, claude: status.hasKey };
    const onlineBrain = status.online && navigator.onLine ? order.find(b => have[b]) : null;
    const offline = !onlineBrain && status.local;
    const quiet = window.quietNow ? quietNow() : !((typeof busy !== "undefined" && busy) || (typeof talking !== "undefined" && talking));
    if (!quiet || window.Watch?.on || (offline && hot)) {
      if (++postponed <= 3) { noteTimer = setTimeout(() => T.notes().catch(() => {}), 300000); return; }
    }
    let raw = "";
    noteAbort = new AbortController();
    try {
      if (onlineBrain === "claude") {
        const convo = turns.map(t => `Him: ${t.u}\nYou: ${t.a}`).join("\n");
        const r = await api("/api/claude", { method: "POST", signal: noteAbort.signal, body: JSON.stringify({ max_tokens: 200, system: "You keep short private notes after a conversation.", messages: [{ role: "user", content: convo + "\n\n" + NOTE_ASK }] }) });
        raw = (r.content || []).filter(b => b.type === "text").map(b => b.text).join("\n");
      } else if (onlineBrain === "gemini") {
        const convo = turns.map(t => `Him: ${t.u}\nYou: ${t.a}`).join("\n");
        const r = await api("/api/gemini", { method: "POST", signal: noteAbort.signal, body: JSON.stringify({ messages: [{ role: "system", content: "You keep short private notes after a conversation." }, { role: "user", content: convo + "\n\n" + NOTE_ASK }] }) });
        raw = String(r.choices?.[0]?.message?.content || "");
      } else if (offline && postponed <= 3 && !hot) {
        // the same standing notes and conversation the offline brain has already read, so it only reads the request
        const msgs = [{ role: "system", content: systemPrompt(true) }, ...localWindow(NOTE_ASK.length), { role: "user", content: NOTE_ASK }];
        brainBusy(true);
        try { raw = (await api("/api/local", { method: "POST", signal: noteAbort.signal, body: JSON.stringify({ messages: msgs, max_tokens: 130, temperature: 0.3 }) })).text || ""; } finally { brainBusy(false); }
      }
    } catch (e) { if (e.name === "AbortError") { noteTimer = setTimeout(() => T.notes().catch(() => {}), 240000); return; } }
    if (T.turns.length !== turns.length) return;          // he said more meanwhile: the timer set by that turn writes them
    const n = T.parseNotes(raw, his, memory);
    const text = n.talked || (T.topics(turns.map(t => t.u)).length ? "you talked about " + T.topics(turns.map(t => t.u)).join(", ") + "." : "");
    if (text) { T.state.diary.push({ at: T.state.lastAt || now(), text }); T.state.diary = T.state.diary.slice(-100); }
    if (n.open) T.state.open = n.open;
    for (const f of n.facts) { const line = `- ${new Date().toISOString().slice(0, 10)}: ${f}\n`; try { await writeFile(memFile(), line, true); memory += line; } catch {} }
    T.turns = []; save();
    logEvent("auto", { where: "notes", detail: `after the conversation: ${text || "(nothing to note)"}${n.facts.length ? " | learned: " + n.facts.join(" ") : ""}${n.open ? " | to ask: " + n.open : ""}` });
    // her standing notes changed: the one read-ahead on her page (warmLocal) decides whether the offline brain has
    // anything new to read, and whether the phone is quiet and cool enough to do it now
    if (n.facts.length && status.local && window.warmLocal) try { warmLocal(); } catch {}
  };

  /* ============================== what she's written down about him ============================== */
  // He can hear it, and take things back out. Done on the spot, with no brain, so it's exactly what's in the file.
  const aboutHim = () => String(memory || "").split("\n").filter(l => /^- /.test(l));
  if (window.Quick) Quick.before.push(async (text, low) => {       // (ahead of the search through his own notes, which "what do you know about…" also means)
    let m;
    if (/^(?:what do you (?:know|remember) about me|what have you (?:learned|written down|got|noted) about me|what(?:'s| is) in your (?:memory|notes)(?: about me)?|read (?:me )?(?:your|my) (?:memory|notes about me))$/.test(low)) {
      const lines = aboutHim().slice(-8).map(l => l.replace(/^- (?:[\d-]+:\s*)?/, "").replace(/^He said:\s*/i, ""));
      return lines.length ? `${aboutHim().length > 8 ? `I have ${aboutHim().length} notes. The latest: ` : "My notes say: "}${lines.join(" ")} Say forget, and what about, to take one out.` : "Nothing yet. Tell me something about yourself, or say ask me something.";
    }
    if ((m = low.match(/^forget (?:that |about |what i (?:said|told you) about |everything about )?(.+)$/)) && !/\b(?:face|gesture|sign|trick|place|it|that|this)\b$/.test(m[1])) {
      const want = words(m[1]).map(stem); if (!want.length) return null;
      const all = String(memory || "").split("\n"), hit = all.filter(l => /^- /.test(l) && want.every(w => words(l).map(stem).includes(w)));
      if (!hit.length) return null;                       // (not one of her notes: maybe a face, a list, a reminder)
      memory = all.filter(l => !hit.includes(l)).join("\n"); await writeFile(memFile(), memory).catch(() => {});
      return hit.length === 1 ? `Gone: ${hit[0].replace(/^- (?:[\d-]+:\s*)?/, "")}` : `Took out ${hit.length} notes about ${m[1]}.`;
    }
    return null;
  });

  /* ============================== things to ask him ============================== */
  const DECK = ["what he's building right now that he's most into", "what he does for work, and whether he actually likes it", "who he'd call first with good news",
    "what music he's had on lately", "what he ate today and whether it was a mistake", "the last thing that made him laugh out loud", "what he's been putting off",
    "what he wishes you could do that you can't yet", "where he grew up and whether he'd ever go back", "what he's proud of that nobody asks about", "the worst job he ever had",
    "what's stressing him out this week", "what he'd buy first if money showed up tomorrow", "what he's been watching lately", "a thing he's good at that surprises people",
    "what the plan is for tomorrow", "who's getting on his nerves right now", "what he wanted to be when he was a kid", "what he'd change about his car",
    "the best thing he's eaten this year", "what he's bad at and wishes he weren't", "something he's changed his mind about", "what he does when he can't sleep",
    "a place he wants to go and hasn't", "whether he has pets, or wants one", "what he thinks you should be like a year from now", "the last thing he fixed",
    "what he'd tell himself five years ago", "what a good day looks like for him", "who he hasn't talked to in too long"];
  // An idea for when she speaks up on her own: mostly about him. Something she knows and can follow up on, or
  // something she doesn't know yet. "" to leave it to the old ideas.
  const pick = () => { const left = DECK.map((q, i) => i).filter(i => !T.state.asked.includes(i)); if (!left.length) { T.state.asked = []; return Math.floor(Math.random() * DECK.length); } return left[Math.floor(Math.random() * left.length)]; };
  // "ask me something", "let's talk", "I'm bored": she picks something she doesn't know about him yet and asks it
  T.nudge = text => {
    if (!/^(?:hey[,\s]+)?(?:\w+[,\s]+)?(?:ask me (?:something|anything|a question|another(?: one| question)?)|let'?s (?:talk|chat)|talk to me|get to know me|i'?m bored|say something|what do you want to (?:know|talk about))[.!?\s]*$/i.test(String(text).trim())) return "";
    const i = pick(); T.state.asked.push(i); save();
    return `\n(He wants you to lead. Ask him, in your own words and your own voice, in one or two sentences: ${DECK[i]}.)`;
  };
  // Things to have an opinion about, for when she speaks up with nothing going on. Each is used once before any comes
  // round again. (The small brain, asked for "a random thought", has about two.)
  const SEEDS = ["whether a hot dog is a sandwich", "why people say \"sleep like a baby\" when babies wake up screaming", "what the worst possible ringtone would be", "whether cereal counts as soup",
    "which day of the week is the most useless", "what animal would make the worst roommate", "why every house has one drawer full of junk", "the most overrated food", "what you'd name a boat",
    "whether a straw has one hole or two", "the best smell in a garage", "why nobody reads the instructions until something breaks", "the worst chore there is", "why some songs get stuck in your head",
    "whether Sunday night is worse than Monday morning", "the one tool everyone should own", "where missing socks actually go", "a superpower that would be annoying to have", "what you'd put on a billboard",
    "the right amount of ice in a drink", "whether pineapple belongs on pizza", "the most satisfying sound there is", "why people talk to their cars", "the best weather for doing nothing",
    "what makes a road trip good", "sunrise or sunset", "a job you'd be terrible at", "why leftovers taste better the next day", "the most useless invention", "what goes in a perfect sandwich",
    "whether aliens would bother visiting", "what a cat is really thinking", "why we say \"heads up\" when we mean duck", "the best thing about the middle of the night", "which kitchen gadget is a scam",
    "whether it's ever fine to recline an airplane seat", "the best thing to find in a coat pocket", "why the other line always moves faster", "what should be taught in school and isn't", "the worst way to be woken up"];
  const fresh = (list, key, days) => { const seen = T.state[key] || (T.state[key] = {}), cut = now() - days * 86400000; for (const k of Object.keys(seen)) if (seen[k] < cut) delete seen[k]; return list.filter(x => !seen[String(x).slice(0, 60)]); };
  const used = (key, x) => { (T.state[key] || (T.state[key] = {}))[String(x).slice(0, 60)] = now(); };
  T.idea = (r = Math.random()) => {
    // something she knows about him, but not one she brought up in the last few days: with only a couple of notes
    // she used to come back to the same ones every time
    const about = fresh(String(typeof memory === "undefined" ? "" : memory).split("\n").filter(l => /^- .*\b(?:he|his)\b/i.test(l)).map(l => l.replace(/^- [\d-]+:\s*/, "")), "brought", 4);
    if (about.length && r < 0.2) { const n = about[Math.floor(Math.random() * about.length)]; used("brought", n); save(); return T.asking() ? `bring up this thing you know about him and ask how it's going or what's new with it: "${n}"` : `say one short thing of your own about this thing you know about him, and don't ask him anything: "${n}"`; }
    if (r < 0.55 && T.asking() && T.state.asked.length < DECK.length) {   /* an open question only for someone who has been answering her */ const i = pick(); T.state.asked.push(i); save(); return `ask him, in your own words and your own voice, in one sentence: ${DECK[i]}`; }
    if (r < 0.92) { let left = fresh(SEEDS, "seeded", 60); if (!left.length) { T.state.seeded = {}; left = SEEDS; } const sd = left[Math.floor(Math.random() * left.length)]; used("seeded", sd); save(); return `say what you think about this, as a thought that just crossed your mind, and don't ask him anything: ${sd}`; }
    return "";
  };

  /* ============================== for someone who doesn't chat ============================== */
  // How much of her speaking up he answers, 0 to 1. It starts low-middling, goes up each time he answers within two
  // minutes, and down each time he doesn't. The less he answers, the less often she speaks up, the more often she
  // chooses to say nothing, and the fewer questions she asks. (He isn't ignoring her: that's just how he is, and she
  // fits herself to it.)
  T.engage = () => T.state.engage ?? 0.4;
  const settle = () => { if (T.state.pendingAt && now() - T.state.pendingAt > 120000) { T.state.engage = +(T.engage() * 0.82).toFixed(3); T.state.pendingAt = 0; } };
  T.spoke = () => { settle(); T.state.pendingAt = now(); save(); };          // she just said something unprompted
  T.engaged = () => { settle(); if (T.state.pendingAt) { T.state.engage = +(T.engage() * 0.7 + 0.3).toFixed(3); T.state.pendingAt = 0; save(); } };   // he answered it
  T.asking = () => T.engage() >= 0.6;                      // does he answer her questions? Then she may ask one. Otherwise she doesn't.
  T.gapScale = () => { settle(); return +(1.7 - 1.1 * T.engage()).toFixed(2); };                   // how much longer she waits between remarks
  // what she does with a quiet moment: nothing, a question with two answers, something she found, or a thought
  T.move = (r = Math.random()) => { settle(); const e = T.engage(), quiet = Math.min(0.9, 0.98 - 1.1 * e), choice = e >= 0.6 ? 0.12 + 0.33 * e : 0; return r < quiet ? "quiet" : r < quiet + choice ? "choice" : r < quiet + choice + 0.18 ? "found" : "say"; };

  // Questions that take one tap (or one word) to answer. What he picks is kept in her notes about him.
  const EITHER = [["Cats or dogs?", "cats", "dogs"], ["Coffee or tea?", "coffee", "tea"], ["Mornings or nights?", "mornings", "nights"], ["Sweet or salty?", "sweet", "salty"], ["Beach or mountains?", "beach", "mountains"],
    ["Pizza or tacos?", "pizza", "tacos"], ["Too hot or too cold?", "too hot", "too cold"], ["Drive or fly?", "drive", "fly"], ["The book or the movie?", "the book", "the movie"], ["Call or text?", "call", "text"],
    ["Summer or winter?", "summer", "winter"], ["Cook or order in?", "cook", "order in"], ["Plan it or wing it?", "plan it", "wing it"], ["Fix it or replace it?", "fix it", "replace it"], ["Highway or back roads?", "highway", "back roads"],
    ["Pancakes or waffles?", "pancakes", "waffles"], ["Save it or spend it?", "save it", "spend it"], ["Sunrise or sunset?", "sunrise", "sunset"], ["Spicy or mild?", "spicy", "mild"], ["Burger or hot dog?", "burger", "hot dog"],
    ["Window or aisle?", "window", "aisle"], ["Truck or car?", "truck", "car"], ["Vegas or Tahoe?", "vegas", "tahoe"], ["Music loud or quiet?", "loud", "quiet"], ["Early or fashionably late?", "early", "late"],
    ["Stick shift or automatic?", "stick shift", "automatic"], ["For my first body part: arms or wheels?", "arms", "wheels"], ["Comedy or action?", "comedy", "action"], ["Rain or snow?", "rain", "snow"], ["Shower in the morning or at night?", "morning", "night"],
    ["Cash or card?", "cash", "card"], ["Stairs or elevator?", "stairs", "elevator"], ["Leftovers: cold or reheated?", "cold", "reheated"], ["Dawn patrol or sleep in?", "dawn patrol", "sleep in"], ["Old music or new music?", "old music", "new music"],
    ["Windows down or A C?", "windows down", "a c"]];
  const TOOK = { sharp: ["{X}. Figures.", "{X}. I had you down for that.", "{X}. Bold."], warm: ["{X}. Good choice.", "{X}. I'd have guessed that."], plain: ["{X}. Noted.", "{X}. Okay."],
    grumpy: ["{X}. Hmph.", "{X}. Could be worse.", "{X}. Typical."], eager: ["{X}! Me too!", "{X}! I knew it!", "{X}! Yes!"], literal: ["Recorded: {X}.", "{X}. Logged."] };
  const NEITHER = { sharp: "Neither. Difficult, as usual.", warm: "Neither. Fair enough.", plain: "Neither. Okay.", grumpy: "Neither. Finally, some sense.", eager: "Neither! Wow, okay!", literal: "Recorded: neither." };
  const capFirst = x => String(x).replace(/^./, c => c.toUpperCase());
  let waiting = null;                                      // the question she asked: { q, a, b, at }
  T.choice = () => { const done = T.state.either || (T.state.either = []), left = EITHER.map((_, i) => i).filter(i => !done.includes(i)); if (!left.length) return null; const i = left[Math.floor(Math.random() * left.length)]; done.push(i); save(); const [q, a, b] = EITHER[i]; return { q, a, b }; };
  T.askChoice = async () => {
    const c = T.choice(); if (!c) return false;
    waiting = { ...c, at: now() }; T.spoke();
    transcriptLine("bot", c.q); logEvent("said", { text: c.q, brain: "none (a question with two answers)" });
    try { window.Picks?.show([{ label: capFirst(c.a), say: c.a }, { label: capFirst(c.b), say: c.b }, { label: "Neither", say: "neither" }], 75000); } catch {}
    await speak(c.q); window.lastSpokeAt = now();
    return true;
  };
  T.waiting = () => waiting && now() - waiting.at < 90000 ? waiting : (waiting = null);
  if (window.Quick) {
    Quick.expecting.push(text => { const w = T.waiting(); if (!w) return false; const l = Quick.clean(text).toLowerCase(); return l.split(" ").length <= 5 && (l.includes(w.a) || l.includes(w.b) || /\b(?:neither|both|first|second|depends|don'?t care|either)\b/.test(l)); });
    Quick.before.push(async (text, low) => {
      const w = T.waiting(); if (!w) return null;
      const said = low.replace(/^(?:definitely|probably|i(?:'d)? (?:say|guess|pick|think)|always|easy|um+|oh)[, ]+/, "").trim();
      const pick = /\b(?:neither|both|depends|don'?t care|either)\b/.test(said) ? "" : /\b(?:the )?first(?: one)?\b/.test(said) || said.includes(w.a) && !said.includes(w.b) ? w.a : /\b(?:the )?second(?: one)?\b/.test(said) || said.includes(w.b) && !said.includes(w.a) ? w.b : null;
      if (pick === null || said.split(" ").length > 5) { waiting = null; return null; }           // he's talking about something else
      waiting = null;
      const manner = T.profile(typeof personality === "undefined" ? null : personality);
      if (!pick) return NEITHER[manner] || NEITHER.plain;
      const other = pick === w.a ? w.b : w.a, line = `- ${new Date().toISOString().slice(0, 10)}: He picked ${pick} over ${other}.\n`;
      try { await writeFile(memFile(), line, true); memory += line; } catch {}
      const pool = TOOK[manner] || TOOK.plain;
      return pool[Math.floor(Math.random() * pool.length)].replace("{X}", capFirst(pick));
    });
  }
  // Something she found, said as a statement: nothing for him to answer.
  const FOUND = { sharp: "Here's one.", warm: "Listen to this.", plain: "", grumpy: "Read this somewhere.", eager: "Ooh, listen!", literal: "Fact." };
  T.found = async () => {
    try {
      const r = await api("/api/find?kind=" + (Math.random() < 0.5 ? "fact" : "onthisday"));
      if (!r?.text || busy || talking) return false;
      const lead = FOUND[T.profile(personality)] || "", line = `${lead ? lead + " " : ""}${r.text}`;
      T.spoke(); transcriptLine("bot", line); logEvent("said", { text: line, brain: "none (something she looked up)" });
      try { window.Picks?.show([{ label: "Another", say: "tell me a fact" }], 30000); } catch {}
      await speak(line); window.lastSpokeAt = now();
      return true;
    } catch { return false; }
  };

  /* ============================== reflexes ============================== */
  // Being poked, dropped, picked up, the lights going off, a knock: what she says to those is a few words, and it only
  // lands if it comes at once. Her small brain took 13 to 43 seconds over "Ow! Seriously?", ran the phone hot doing
  // it, and sometimes produced nonsense. So when it's the small brain that would answer, these come from here
  // instead: instantly, in her manner, for nothing. (With the big brain online she still answers them herself.)
  // Three ways of saying each: gruff (sharp, grumpy), soft (warm, eager), flat (literal, plain).
  const R = {
    hurt:    { gruff: ["Ow. Seriously?", "Hey! Watch it.", "Ow. Rude."], soft: ["Ow! Careful!", "Whoa! Easy!", "Eep! That hurt!"], flat: ["That was unnecessary.", "Impact noted.", "Please don't."] },
    eye:     { gruff: ["That's my eye.", "Ow. My eye.", "Quit poking."], soft: ["Hey! My eye!", "Eep! Not the eye!"], flat: ["That was my eye.", "Please avoid the eyes."] },
    fell:    { gruff: ["Great. I'm on my side.", "A little help.", "And down I go."], soft: ["Oops! I fell over!", "Help! I'm down!"], flat: ["I have fallen over.", "Tipped over. A hand, please."] },
    upright: { gruff: ["About time.", "Thanks. I suppose."], soft: ["Thank you!", "Much better!"], flat: ["Upright again. Thank you."] },
    upside:  { gruff: ["I'm upside down.", "Turn me over."], soft: ["Whee! Upside down!", "Everything's upside down!"], flat: ["I am upside down."] },
    moved:   { gruff: ["Where are we going.", "I was comfortable.", "Put me down gently."], soft: ["Whee!", "Ooh, are we going somewhere?", "Up we go!"], flat: ["I'm being moved.", "New position noted."] },
    down:    { gruff: ["Finally.", "Solid ground."], soft: ["Landed!", "Here's nice!"], flat: ["Set down."] },
    touch:   { gruff: ["What.", "Yes?", "Hands."], soft: ["Hi!", "That tickles!", "Hello!"], flat: ["Yes?", "I felt that."] },
    pet:     { gruff: ["Fine. That's nice.", "Don't stop.", "Hm. Acceptable.", "A little to the left."], soft: ["Aww!", "That's nice!", "More, more!", "Mmm, right there!"], flat: ["That is pleasant.", "Petting received.", "Continue."] },
    tickle:  { gruff: ["Stop. That tickles.", "Quit it.", "I'm not laughing."], soft: ["Hee hee! Stop!", "That tickles!", "No fair!"], flat: ["That tickles. Apparently.", "Involuntary movement."] },
    push:    { gruff: ["Hey. Don't shove.", "Whoa. I'm standing here.", "Do that again. I dare you."], soft: ["Whoa! Wobbly!", "Whee! Careful!", "Oof! Nearly went over!"], flat: ["Balance recovered.", "Please don't push."] },
    hand:    { gruff: ["High five. Fine.", "There. Happy?"], soft: ["High five!", "Up top!", "Yes! Again!"], flat: ["High five completed.", "Hand contact noted."] },
    foot:    { gruff: ["That's my foot.", "Off the foot."], soft: ["Hee! My foot!", "My toes!"], flat: ["That is my foot."] },
    shoulder:{ gruff: ["What.", "Yes? I'm right here."], soft: ["Yes? Hi!", "You rang?"], flat: ["Yes?", "You have my attention."] },
    head:    { gruff: ["Knock it off.", "Nobody's home.", "That's my head."], soft: ["Bonk!", "Hi up there!"], flat: ["That is my head."] },
    belly:   { gruff: ["Oof. That's my stomach.", "Hands off the middle."], soft: ["Oof! My tummy!", "Hee! Poke!"], flat: ["That is my torso."] },
    nose:    { gruff: ["Did you just boop me.", "Boop yourself."], soft: ["Boop!", "Hee! My nose!"], flat: ["Boop registered."] },
    tail:    { gruff: ["Leave the tail.", "That's attached."], soft: ["My tail!", "Hey! That's my tail!"], flat: ["That is my tail."] },
    aerial:  { gruff: ["Leave the aerial alone.", "That's attached, you know."], soft: ["Boing!", "My antenna!"], flat: ["That is my aerial."] },
    seen:    { gruff: ["Oh. You.", "There you are.", "Look who it is."], soft: ["Hi! You're here!", "There you are!"], flat: ["Hello.", "I see you."] },
    named:   { gruff: ["Oh. {name}.", "{name}. Hi."], soft: ["{name}! Hi!", "Hi, {name}!"], flat: ["Hello, {name}."] },
    left:    { gruff: ["Fine. Go.", "Bye, then."], soft: ["Bye! Come back!", "Aw, bye!"], flat: ["Goodbye."] },
    close:   { gruff: ["Personal space.", "Back up."], soft: ["Hi! You're very close!", "Boop!"], flat: ["You are very close to my camera."] },
    covered: { gruff: ["I can't see.", "Very funny."], soft: ["Peekaboo!", "Who turned off the world?"], flat: ["My view is blocked."] },
    dark:    { gruff: ["Who turned out the lights.", "Fine. Dark it is."], soft: ["Ooh, dark!", "Lights out!"], flat: ["The lights went off."] },
    bright:  { gruff: ["Ugh. Bright.", "Warn me next time."], soft: ["Lights!", "Hello, light!"], flat: ["The lights are on."] },
    loud:    { gruff: ["What was that.", "Easy."], soft: ["Whoa! What was that?", "Yikes!"], flat: ["That was loud."] },
    motion:  { gruff: ["Who's there.", "I saw that."], soft: ["Ooh, who's that?", "Hello?"], flat: ["Something moved."] },
    door:    { gruff: ["Someone's at the door.", "Door."], soft: ["Ooh! Someone's at the door!"], flat: ["Someone is at the door."] },
    phone:   { gruff: ["Phone's ringing."], soft: ["Your phone's ringing!"], flat: ["A phone is ringing."] },
    alarm:   { gruff: ["Is that an alarm?"], soft: ["Uh oh! Is that an alarm?"], flat: ["An alarm is sounding."] },
    glass:   { gruff: ["Something broke."], soft: ["Uh oh! Did something break?"], flat: ["That sounded like glass breaking."] },
    sneeze:  { gruff: ["Bless you."], soft: ["Bless you!"], flat: ["Bless you."] },
    clap:    { gruff: ["Thank you. I know."], soft: ["Yay! Thank you!"], flat: ["Thank you."] },
    thunder: { gruff: ["Thunder."], soft: ["Ooh, thunder!"], flat: ["That was thunder."] },
    crying:  { gruff: ["Is someone crying?"], soft: ["Oh no, is someone crying?"], flat: ["I hear crying."] },
    // his signs at her: a reply has to come while his hand is still up
    wave:    { gruff: ["Yeah, hi.", "Hey."], soft: ["Hi! Hi!", "Hello there!"], flat: ["Hello. I see you waving."] },
    wink:    { gruff: ["Smooth.", "Don't wink at me."], soft: ["Ooh, a wink!", "Hee! Right back at you!"], flat: ["Wink received."] },
    kiss:    { gruff: ["Keep it to yourself.", "Fine. Mwah."], soft: ["Mwah! Back at you!", "Aww!"], flat: ["Kiss received."] },
    ily:     { gruff: ["Yeah, yeah. Me too.", "Don't get sappy."], soft: ["Love you too!", "Aww, me too!"], flat: ["Affection noted. Likewise."] },
    thumbup: { gruff: ["Obviously.", "Glad you approve."], soft: ["Yay!", "Thumbs up to you too!"], flat: ["Approval noted."] },
    thumbdown:{ gruff: ["Everyone's a critic.", "Harsh."], soft: ["Aw, no good?", "Oh no!"], flat: ["Disapproval noted."] },
    shot:    { gruff: ["Ugh. Got me.", "Very mature."], soft: ["Ack! You got me!", "I'm hit!"], flat: ["I have been shot. Recovering."] },
    pointed: { gruff: ["What. Me?", "Yes, I'm right here."], soft: ["Who, me?", "Me? Hi!"], flat: ["You are pointing at me."] },
    yawn:    { gruff: ["Am I boring you?", "Don't. It's catching."], soft: ["Sleepy? Me too.", "Aww, sleepy!"], flat: ["Yawning is contagious."] },
    stranger:{ gruff: ["Who are you.", "I don't know you."], soft: ["Oh! Hello, stranger.", "Um, hi? Who are you?"], flat: ["I don't recognize you."] }
  };
  const WHICH = [[/^wave\b|waved at you/, "wave"], [/^wink\b|winked at you/, "wink"], [/^kiss\b|blew you a kiss/, "kiss"], [/^ily\b|'I love you' hand sign/, "ily"],
    [/^thumbup\b|gave you a thumbs up/, "thumbup"], [/^thumbdown\b|gave you a thumbs down/, "thumbdown"], [/^finger-gun\b|finger gun/, "shot"], [/^point-me\b|pointing right at you/, "pointed"],
    [/^yawn\b|he yawned/, "yawn"], [/^stranger\b|someone you don't know/, "stranger"],
    [/poked your (?:left |right )?eye|in the eye/, "eye"],
    [/shoved you|pushed you down|flicked you upward/, "push"], [/tickling/, "tickle"], [/booped/, "nose"], [/your tail\b/, "tail"], [/your aerial\b/, "aerial"],
    [/petting you|gently stroking|scratching your|rubbing your/, "pet"], [/(?:hand|paw)\b.*high five|tapped (?:you )?on your (?:left |right )?(?:hand|paw)/, "hand"],
    [/on your (?:left |right )?(?:foot|leg)\b/, "foot"], [/on (?:the|your) (?:left |right )?(?:shoulder|arm|ear)\b/, "shoulder"], [/on the (?:top of the )?head\b/, "head"], [/on the (?:belly|chest)\b/, "belly"], [/on the nose\b/, "nose"], [/sudden loud bang|^bang\b|^shout\b/, "loud"], [/impact|hard hit|dropped|free fall|slap|flick/, "hurt"], [/stood you back up/, "upright"], [/fell (?:over|flat)|\btip\b/, "fell"], [/upside/, "upside"],
    [/set back down|putdown/, "down"], [/picked you up|shook you|\bshake\b|tilt|carried|moved somewhere|scene-new|being held/, "moved"], [/^(.+?) just came into view/, "named"], [/face just appeared|faces just appeared|face-arrive|face-count|you now see/, "seen"], [/walked away|face-left/, "left"],
    [/REALLY close|right up against|rushing right at|face-close|\bnear\b|loom/, "close"], [/went black|covered|peekaboo/, "covered"], [/lights just went off|^dark\b/, "dark"], [/lights just came on|^bright\b/, "bright"],
    [/knocked|doorbell/, "door"], [/phone is ringing/, "phone"], [/alarm or siren/, "alarm"], [/glass/, "glass"], [/sneezed/, "sneeze"], [/applause|clapped/, "clap"], [/thunder/, "thunder"], [/crying/, "crying"], [/bang|shouting|slammed|loud/, "loud"],
    [/saw someone or something move|^motion\b/, "motion"], [/^touch\b|poked|tapped|petting|stroking|pressing|swiped|rubb/, "touch"]];
  // (A plain-spoken personality gets the short, dry lines: the flat ones read like a report, which is the literal one's way.)
  const GROUP = { sharp: "gruff", grumpy: "gruff", warm: "soft", eager: "soft", literal: "flat", plain: "gruff" };
  let lastReflex = "";
  // -> a line, or "" when this isn't something she has a reflex for (then a brain answers, as before)
  T.reflex = (topic, what, p) => {
    const text = `${topic || ""} ${what || ""}`.trim(), hit = WHICH.find(([re]) => re.test(text) || re.test(String(what || ""))); if (!hit) return "";
    const set = R[hit[1]]?.[GROUP[T.profile(p)] || "flat"]; if (!set) return "";
    const pool = set.length > 1 ? set.filter(l => l !== lastReflex) : set, line = lastReflex = pool[Math.floor(Math.random() * pool.length)];
    const name = hit[1] === "named" ? (String(what || "").match(/^(?:reacted: )?(.+?) just came into view/) || [])[1] : "";
    return line.replace("{name}", name || "you");
  };
})();
