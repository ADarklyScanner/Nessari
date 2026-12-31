/* Looking things up directly.
   A word's meaning, a currency or coin or stock price, a score, the next holiday, sunset, the air, earthquakes,
   the time in Tokyo, a recipe, the lottery numbers, when a show is next on, a translation, a quiz question...
   Each comes from a public service through her own server (lookups.js): no brain, no account, no key. She works
   out which one a sentence is asking for here, and says the answer. All of them need internet.
   "What can you look up" lists them. Her online brain can use every one as a tool, too. */
(() => {
  "use strict";
  const Q = window.Quick; if (!Q) return;
  const F = window.Find = {};
  const now = () => Date.now();
  const LANG = "spanish|french|german|italian|portuguese|japanese|chinese|mandarin|korean|russian|arabic|hindi|tagalog|filipino|vietnamese|dutch|swedish|polish|greek|turkish|hebrew|thai|latin|irish|hawaiian|ukrainian";
  const MONEY = "(?:us |american |canadian |australian |mexican |swiss |british |new zealand |philippine )?(?:dollars?|bucks?|usd|euros?|eur|pounds?(?: sterling)?|gbp|yen|jpy|pesos?|mxn|cad|aud|rupees?|inr|yuan|rmb|francs?|chf|won|krw|baht|reais|kron[ao]r?)";
  const COIN = "bitcoin|btc|ethereum|eth|ether|dogecoin|doge|solana|xrp|ripple|cardano|litecoin|monero|shiba inu|chainlink|polkadot|avalanche";
  const LEAGUE = "nfl|nba|mlb|nhl|mls|wnba|ufc|college football|college basketball|premier league|football|basketball|baseball|hockey|soccer";
  let last = null, quiz = null;                            // the rest of the last answer ("tell me more"); a question waiting for his answer

  // -> text to say; null when it found nothing and `quiet` (so the sentence goes on to her brain instead)
  async function get(kind, q = "", quiet = false) {
    try {
      const r = await api(`/api/find?kind=${kind}&q=${encodeURIComponent(q)}`);
      last = r.more || r.steps ? { ...r, kind, at: now() } : null;
      return r;
    } catch (e) {
      if (quiet && !/reach|internet/i.test(e.message)) return null;
      return { text: navigator.onLine === false ? "I can't look that up without internet." : e.message };
    }
  }
  const say = async (kind, q, quiet) => { const r = await get(kind, q, quiet); return r ? r.text : null; };
  F.get = get; F.hasMore = () => !!(last && last.more && now() - last.at < 120000);

  // "tell me more" after an answer that had more to it; "save it" after a recipe
  const MORE = /^(?:more|tell me more|go on|keep going|continue|what else|how do (?:i|you) make it|how(?:'s| is) it made|the steps|read (?:me )?(?:the rest|more|the steps))$/;
  const SAVE = /^(?:save (?:it|that|this)(?: (?:as|to) a list)?|make (?:it|that) a list|keep (?:it|that))$/;
  Q.expecting.push(text => { const l = Q.clean(text).toLowerCase(); return (!!last && now() - last.at < 120000 && (MORE.test(l) || (last.steps && SAVE.test(l)))) || (!!quiz && now() - quiz.at < 90000); });
  Q.before.push(async (text, low) => {
    if (quiz && now() - quiz.at < 90000) {                 // his answer to a quiz question
      const q = quiz, a = low.replace(/^(?:is it|it'?s|i think(?: it'?s)?|the answer is|i(?:'ll)? (?:say|guess)|maybe|final answer)\s+/, "").replace(/^(?:the |an? )/, "").trim();
      if (/^(?:skip|pass|i don'?t know|no idea|give up|i give up|what is it|tell me|stop|never ?mind)$/.test(a)) { quiz = null; return `It was ${q.letter}: ${q.answer}.`; }
      const pick = /^[abcd]$/.test(a) ? q.options["abcd".indexOf(a)] : q.options.find(o => o.toLowerCase().replace(/^(?:the |an? )/, "") === a) || (a.length > 2 ? q.options.find(o => o.toLowerCase().includes(a)) : null);
      if (pick) { quiz = null; return pick === q.answer ? `Right. ${q.answer}.` : `No. It was ${q.letter}: ${q.answer}.`; }
      if (a.split(" ").length > 5) { quiz = null; return null; }      // he's moved on to something else
      return "A, B, C or D?";
    }
    if (last && now() - last.at < 120000) {
      if (MORE.test(low) && last.more) { const m = last.more; last = last.steps ? { ...last, more: "", at: now() } : null; return m; }
      if (last.steps && SAVE.test(low)) {
        const name = String(last.name || "recipe").toLowerCase().replace(/[^a-z0-9 ]/g, "").trim() || "recipe";
        await Q.lists.write(name, last.steps); await Q.lists.write(name + " shopping", last.ingredients || []);
        last = null; return `Saved. Say "walk me through the ${name} list" to cook it step by step. What you need is on the ${name} shopping list.`;
      }
    }
    return null;
  });

  Q.after.push(async (text, low) => {
    let m;
    if (/^(?:what can you look up|what (?:things )?can you (?:find|check|search)(?: for me)?|what do you know how to look up)$/.test(low))
      return "With internet I can look up: the weather, the news, a word's meaning, Wikipedia, sports scores, stock, coin and currency prices, the lottery numbers, a recipe or a drink, when a show is next on, the time in another city, sunset, air quality, weather alerts, earthquakes, the next holiday, who's in space, a country, a translation, what happened on this day, and I can give you a fact, a quote, a dad joke or a quiz question.";
    if (/^(?:check|test) (?:your |the |all (?:the |your )?)?look[- ]?ups$/.test(low)) {
      try { const r = await api("/api/find?check=1"); return r.bad.length ? `${r.ok.length} of ${r.ok.length + r.bad.length} look-ups work. Not working: ${r.bad.map(b => b.kind).join(", ")}.` : `All ${r.ok.length} look-ups work.${r.skipped.length ? " Sunset, air and alerts need your town first." : ""}`; }
      catch (e) { return "I couldn't check them: " + e.message; }
    }
    // words
    if ((m = low.match(/^(?:how do you spell|spell(?: the word)?) ([a-z' -]{2,30})$/))) return `${m[1]}: ${m[1].replace(/[^a-z]/g, "").toUpperCase().split("").join(", ")}.`;
    if ((m = low.match(/^(?:define|definition of|meaning of|what(?:'s| is) the (?:meaning|definition) of) (?:the word )?([a-z' -]{2,30})$/)) || (m = low.match(/^what does (?:the word )?([a-z'-]{2,30}) mean$/))) return say("define", m[1]);
    if ((m = low.match(/^(?:what(?:'s| is) )?(?:another|a different|a better) word for ([a-z' -]{2,30})$/)) || (m = low.match(/^(?:synonyms?|other words) (?:for|of) ([a-z' -]{2,30})$/))) return say("synonyms", m[1]);
    if ((m = low.match(/^(?:what|which words?) rhymes? with ([a-z'-]{2,24})$/)) || (m = low.match(/^(?:a |give me a )?(?:rhymes?|word that rhymes) (?:for|with) ([a-z'-]{2,24})$/))) return say("rhymes", m[1]);
    if ((m = low.match(new RegExp(`^(?:how do (?:you|i) say|what(?:'s| is)) (.{1,120}?) in (${LANG})$`))) || (m = low.match(new RegExp(`^(?:translate|say) (.{1,120}?) (?:to|into|in) (${LANG})$`)))) return say("translate", `${m[1].replace(/^["']|["']$/g, "")}|${m[2]}`);
    // money
    if ((m = low.match(new RegExp(`^(?:how much is |what(?:'s| is) |convert )?(?:a |an |one )?\\$?([\\d,.]+)? ?(${MONEY}) (?:in|to|into|worth in) (${MONEY})$`)))) return say("money", `${(m[1] || "1").replace(/,/g, "")}|${m[2]}|${m[3]}`);
    if ((m = low.match(new RegExp(`^(?:what(?:'s| is) |how(?:'s| is) |how much is |check )?(?:the )?(?:price of |value of )?(?:a |one )?(${COIN})(?:'s)?(?: at| price| doing| worth| today| right now| now| trading at)*$`)))) return say("crypto", m[1]);
    if (/^how(?:'s| is| are| did) (?:the )?(?:stock )?markets?(?: doing| do| today| look(?:ing)?)*$/.test(low)) return say("stock", "the s&p");
    if ((m = low.match(/^how(?:'s| is| did) the (s&p|s and p|dow|nasdaq)(?: 500)?(?: doing| do| today)*$/))) return say("stock", m[1] === "s and p" || m[1] === "s&p" ? "the s&p" : m[1]);
    if ((m = low.match(/^(?:what(?:'s| is) |how(?:'s| is) |how much is |check )?(?:the )?(?:(?:stock |share )?price (?:of|for|on) |quote (?:for|on) )?(.{1,30}?)(?:'s)? (?:stock|shares?|stock price|share price)(?: at| doing| today| trading at| right now| worth)*$/))) return say("stock", m[1], true);
    // sport
    if ((m = low.match(new RegExp(`^(?:what(?:'s| is|'re| are| were) )?(?:the |any |today'?s |tonight'?s |last night'?s )?(${LEAGUE}) (?:scores?|games?|results|schedule)(?: today| tonight| this week| on)?$`)))) return say("scores", m[1]);
    if ((m = low.match(/^did (?:the )?(.{2,30}?) (?:win|lose|play)(?: (?:today|tonight|last night|yesterday|this week|their game))?$/)) || (m = low.match(/^(?:what(?:'s| is| was) )?the (.{2,30}?) (?:score|game)(?: (?:today|tonight|last night))?$/))
      || (m = low.match(/^(?:when|who|what time) do (?:the )?(.{2,30}?) play(?: (?:next|today|tonight|this week))?$/)) || (m = low.match(/^when(?:'s| is) the (?:next )?(.{2,30}?) game$/)) || (m = low.match(/^how did the (.{2,30}?) do(?: (?:today|tonight|last night|yesterday))?$/))) return say("scores", "|" + m[1], true);
    // here and now
    if (/^(?:(?:any|were there any|was there an?|did you feel (?:that|an?)|have there been any|is there an?) )?(?:recent )?earthquakes?(?: (?:today|lately|recently|near (?:me|here|us)|around here|nearby))*$|^was that an earthquake$/.test(low)) return say("quakes");
    if (/^(?:when|what time)(?:'s| is| does| did| was)? (?:the )?sun ?(?:set|rise|down|up)s?(?: today| tonight| tomorrow)?$|^(?:when|what time) (?:does|did|will) the sun (?:set|rise|go down|come up)(?: today| tonight| tomorrow)?$|^(?:sunset|sunrise)(?: time)?(?: today| tonight)?$|^when does it get (?:dark|light)(?: out)?(?: today| tonight)?$/.test(low)) return say("sun");
    if (/^(?:how(?:'s| is) |what(?:'s| is) )?the air(?: quality)?(?: (?:like|today|outside|right now))*$|^air quality(?: today)?$|^is (?:it|the air) (?:smoky|smokey|bad)(?: outside| out| today)*$/.test(low)) return say("air");
    if (/^(?:(?:are there |is there |do we have )?any )?(?:weather |storm |wind |flood |fire |red flag )?(?:alerts?|warnings?|advisor(?:y|ies))(?: today| right now| out| for (?:today|here|us))?$/.test(low)) return say("alerts");
    if ((m = low.match(/^what time is it in (.{2,40})$/)) || (m = low.match(/^(?:what(?:'s| is) the )?time in (.{2,40})$/))) return say("timein", m[1].replace(/ (?:right )?now$/, ""));
    if (/^(?:when(?:'s| is) |what(?:'s| is) )?the next (?:public |federal |bank |day off|long weekend)? ?holiday$|^is (?:today|tomorrow|monday|friday) a holiday$/.test(low)) return say("holiday");
    if (/^(?:what happened )?(?:on )?this day in history$|^what happened (?:on this day|today in history)$|^today in history$/.test(low)) return say("onthisday");
    if (/^(?:who(?:'s| is)|how many (?:people|astronauts) (?:are|is)) (?:up )?in space(?: right now| now)?$/.test(low)) return say("space");
    if ((m = low.match(/^(?:what (?:are|were) |did i win |check |read me )?(?:the |last night'?s |tonight'?s |latest |winning )*(powerball|mega ?millions)(?: winning)?(?: numbers?| results?| drawing)?(?: (?:last night|today|tonight))?$/))) return say("lottery", m[1]);
    // food and drink, and what's on
    if ((m = low.match(/^(?:what(?:'s| is)|what goes) in an? (.{2,40}?)(?: cocktail| drink)?$/))) return say("drink", m[1], true);
    if ((m = low.match(/^(?:give me |find me |get me |look up |i need |what(?:'s| is) )?(?:a |the |an )?(?:good )?recipe for (.{2,50})$/))) return say("recipe", m[1].replace(/^(?:an? |some )/, ""));
    if ((m = low.match(/^how (?:do (?:i|you)|to) (?:make|cook|bake|mix) (?:an? |some |the )?(.{2,40})$/))) { const dish = m[1]; return (await say("recipe", dish, true)) || say("drink", dish, true); }
    if ((m = low.match(/^when(?:'s| is| does) (?:the )?(?:next|new) (?:episode|season) of (.{2,50}?)(?: (?:come out|on|air|start|out))*$/)) || (m = low.match(/^when does (.{2,50}?) come back(?: on)?$/)) || (m = low.match(/^is there a new (.{2,50}?) (?:episode )?(?:this week|tonight)$/))) return say("show", m[1].replace(/ episode$/, ""), true);
    // places
    if ((m = low.match(/^what(?:'s| is) the capital of (.{2,40})$/)) || (m = low.match(/^(?:what(?:'s| is) the population of|how many people (?:live|are) in) (.{2,40})$/))) return say("country", m[1].replace(/^the /, ""), true);
    // for fun
    if (/^(?:tell me |give me |got |hit me with )?(?:a |an |any |another |one more )?(?:dad|corny|bad|cheesy) jokes?$/.test(low)) return say("joke");
    if (/^(?:tell me |give me )?(?:a |an |another |one more )?(?:random |fun |interesting |useless |weird )?fact$|^tell me something (?:i don'?t know|interesting|random|weird)$/.test(low)) return say("fact");
    if (/^(?:give me |tell me |read me )?(?:a |an |another )?(?:inspirational |motivational |good |random |famous )?quote(?: of the day)?$/.test(low)) return say("quote");
    if (/^(?:quiz me|test me|trivia|(?:ask|give) me (?:a |another )?(?:trivia|quiz)(?: question)?|(?:a |another )?trivia question|another (?:one|question)|next question)$/.test(low)) {
      if (/^another|^next/.test(low) && !F.quizzed) return null;
      const r = await get("trivia"); if (r.answer) { quiz = { ...r, at: now() }; F.quizzed = true; }
      return r.text;
    }
    return null;
  });
  // for her online brain
  F.tool = async (input = {}) => { try { const r = await api(`/api/find?kind=${encodeURIComponent(input.kind || "")}&q=${encodeURIComponent(input.query || "")}`); return `${r.text}${r.more ? " " + r.more : ""} (from ${r.source || "a public service"})`; } catch (e) { return "FAILED: " + e.message; } };
})();
