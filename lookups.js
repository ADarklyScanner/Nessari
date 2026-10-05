// Things she can look up directly.
//
// Each of these asks a public service that needs no account and no key, takes the one or two facts wanted out of
// the answer, and puts them in a sentence she can say. No brain is involved, so they're quick, they cost nothing,
// and they come out the same every time. They all need internet.
//
//   find(kind, query, ctx) -> { text, more?, source }      (throws an Error whose message she can say)
//   ctx: { place: { lat, lon, name } | null }               where he lives, for the ones that are about "here"
//
// Her page (public/find.js) decides which kind a sentence is asking for; her online brain can call any of them as a tool.
// ROBOT_FIND_BASE (tests only) sends every request to a stand-in server instead of the real services.

const UA = { "user-agent": "NessariRobot/1.0 (personal robot)", accept: "application/json" };
const via = url => process.env.ROBOT_FIND_BASE ? `${process.env.ROBOT_FIND_BASE}/${url.replace(/^https?:\/\//, "")}` : url;
async function get(url, opts = {}) {
  try { return await get1(url, opts); }
  catch (e) { if (e.name !== "AbortError" || opts.once) throw e; return get1(url, opts); }      // slow the first time: one more try
}
async function get1(url, { text = false, ms = 9000, headers = {} } = {}) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(via(url), { signal: ctl.signal, headers: { ...UA, ...headers } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("answered " + r.status);
    return text ? await r.text() : await r.json();
  } finally { clearTimeout(t); }
}
const enc = encodeURIComponent;
const andList = l => l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " and " + l[l.length - 1];
const usd = n => { n = Number(n); const a = Math.abs(n); return "$" + (a >= 1000 ? Math.round(a).toLocaleString("en-US") : a >= 1 ? a.toFixed(2) : a.toPrecision(3)); };
const nth = d => d + (d % 10 === 1 && d !== 11 ? "st" : d % 10 === 2 && d !== 12 ? "nd" : d % 10 === 3 && d !== 13 ? "rd" : "th");
const dayWords = (y, m, d) => { const x = new Date(y, m - 1, d); return `${x.toLocaleDateString("en-US", { weekday: "long" })}, ${x.toLocaleDateString("en-US", { month: "long" })} ${nth(d)}`; };
const isoDay = s => { const m = String(s).match(/^(\d{4})-(\d\d)-(\d\d)/); return m ? dayWords(+m[1], +m[2], +m[3]) : String(s); };
const clock = (h, m) => `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
const unhtml = s => String(s || "").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;|&rsquo;|&lsquo;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&[a-z]+;/g, "").replace(/<[^>]+>/g, "");
const cap = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const need = (q, what) => { q = String(q || "").trim(); if (!q) throw new Error(what); return q; };
const here = ctx => { if (!ctx?.place?.lat) throw new Error("I don't know where we are. Tell me once: \"my town is Reno\"."); return ctx.place; };
const km = (a, b, c, d) => { const r = x => x * Math.PI / 180, h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };

const MONEY = { usd: "US dollars", eur: "euros", gbp: "British pounds", jpy: "yen", mxn: "Mexican pesos", cad: "Canadian dollars", aud: "Australian dollars", inr: "rupees", cny: "yuan", chf: "Swiss francs", krw: "won", php: "Philippine pesos", brl: "reais", sek: "kronor", nzd: "New Zealand dollars", thb: "baht", vnd: "dong" };
const MONEY_WORDS = [[/^(?:us )?(?:dollars?|bucks?|usd)$|^american dollars?$|^\$$/, "usd"], [/euros?|eur/, "eur"], [/pounds?|gbp|sterling|quid/, "gbp"], [/yen|jpy/, "jpy"], [/mexican|pesos?|mxn/, "mxn"], [/canadian|cad/, "cad"], [/australian|aud/, "aud"],
  [/rupees?|inr/, "inr"], [/yuan|rmb|cny|renminbi/, "cny"], [/francs?|chf/, "chf"], [/won|krw/, "krw"], [/philippine|php/, "php"], [/reais|real|brl/, "brl"], [/kron[ao]r?|sek/, "sek"], [/new zealand|nzd|kiwi/, "nzd"], [/baht|thb/, "thb"], [/dong|vnd/, "vnd"]];
export const currency = w => { w = String(w || "").toLowerCase().trim(); return (MONEY_WORDS.find(([re]) => re.test(w)) || [])[1] || (/^[a-z]{3}$/.test(w) ? w : ""); };
const COINS = { btc: "bitcoin", bitcoin: "bitcoin", eth: "ethereum", ethereum: "ethereum", ether: "ethereum", doge: "dogecoin", dogecoin: "dogecoin", sol: "solana", solana: "solana", xrp: "ripple", ripple: "ripple", ada: "cardano", cardano: "cardano", ltc: "litecoin", litecoin: "litecoin", bnb: "binancecoin", shib: "shiba-inu", "shiba inu": "shiba-inu", link: "chainlink", chainlink: "chainlink", avax: "avalanche-2", avalanche: "avalanche-2", matic: "matic-network", polygon: "matic-network", dot: "polkadot", polkadot: "polkadot", monero: "monero", xmr: "monero", tether: "tether", usdt: "tether" };
const TICKERS = { apple: "AAPL", tesla: "TSLA", nvidia: "NVDA", amd: "AMD", microsoft: "MSFT", amazon: "AMZN", google: "GOOGL", alphabet: "GOOGL", meta: "META", facebook: "META", netflix: "NFLX", intel: "INTC", ford: "F", gm: "GM", "general motors": "GM", disney: "DIS", "coca cola": "KO", coke: "KO", pepsi: "PEP", walmart: "WMT", costco: "COST", boeing: "BA", nike: "NKE", starbucks: "SBUX", mcdonalds: "MCD", "mcdonald's": "MCD", paypal: "PYPL", uber: "UBER", lyft: "LYFT", palantir: "PLTR", gamestop: "GME", amc: "AMC", rivian: "RIVN", lucid: "LCID", exxon: "XOM", chevron: "CVX", "home depot": "HD", target: "TGT", visa: "V", mastercard: "MA", "jp morgan": "JPM", jpmorgan: "JPM", "bank of america": "BAC", "wells fargo": "WFC", "at&t": "T", verizon: "VZ", "t-mobile": "TMUS", oracle: "ORCL", ibm: "IBM", cisco: "CSCO", qualcomm: "QCOM", broadcom: "AVGO", micron: "MU", salesforce: "CRM", adobe: "ADBE", shopify: "SHOP", spotify: "SPOT", airbnb: "ABNB", coinbase: "COIN", robinhood: "HOOD", "the s&p": "SPY", "s&p 500": "SPY", "the nasdaq": "QQQ", nasdaq: "QQQ", "the dow": "DIA", dow: "DIA" };
const LEAGUES = { nfl: "football/nfl", football: "football/nfl", nba: "basketball/nba", basketball: "basketball/nba", mlb: "baseball/mlb", baseball: "baseball/mlb", nhl: "hockey/nhl", hockey: "hockey/nhl", "college football": "football/college-football", ncaaf: "football/college-football", "college basketball": "basketball/mens-college-basketball", mls: "soccer/usa.1", soccer: "soccer/usa.1", wnba: "basketball/wnba", ufc: "mma/ufc", "premier league": "soccer/eng.1" };
const LANGS = { spanish: "es", french: "fr", german: "de", italian: "it", portuguese: "pt", japanese: "ja", chinese: "zh-CN", mandarin: "zh-CN", korean: "ko", russian: "ru", arabic: "ar", hindi: "hi", tagalog: "tl", filipino: "tl", vietnamese: "vi", dutch: "nl", swedish: "sv", polish: "pl", greek: "el", turkish: "tr", hebrew: "he", thai: "th", latin: "la", irish: "ga", hawaiian: "haw", ukrainian: "uk" };

function gameLine(e) {
  const c = e.competitions?.[0], t = c?.competitors || []; if (t.length < 2) return e.name || "";
  const home = t.find(x => x.homeAway === "home") || t[0], away = t.find(x => x !== home), nm = x => x.team?.shortDisplayName || x.team?.displayName || x.team?.abbreviation || "?";
  const st = e.status?.type || {};
  if (st.state === "pre") { const d = new Date(e.date); return `${nm(away)} at ${nm(home)}, ${d.toLocaleDateString("en-US", { weekday: "long" })} at ${clock(d.getHours(), d.getMinutes())}`; }
  const [a, b] = Number(away.score) >= Number(home.score) ? [away, home] : [home, away];
  return `${nm(a)} ${a.score}, ${nm(b)} ${b.score}${st.completed ? ", final" : st.shortDetail ? ", " + String(st.shortDetail).replace(/ - /, " in the ") : ""}`;
}

const DO = {
  async define(q) {
    const w = need(q, "Define what?").split(/\s+/)[0].replace(/[^a-z'-]/gi, "");
    const j = await get(`https://api.dictionaryapi.dev/api/v2/entries/en/${enc(w)}`, { ms: 6000, once: true }).catch(() => undefined);
    const ms = (j?.[0]?.meanings || []).filter(m => m.definitions?.[0]?.definition);
    if (!ms.length) {                                      // (that dictionary is slow some days: a second one)
      const d = await get(`https://api.datamuse.com/words?sp=${enc(w)}&md=d&max=1`), defs = (d?.[0]?.word || "").toLowerCase() === w.toLowerCase() ? d[0].defs || [] : [];
      if (!defs.length) throw new Error(`I couldn't find "${w}" in the dictionary.`);
      const part = { n: "noun", v: "verb", adj: "adjective", adv: "adverb" }, say = x => { const [pos, def] = String(x).split("\t"); return `${part[pos] ? (/^a/.test(part[pos]) ? "as an " : "as a ") + part[pos] + ", " : ""}${String(def || pos).replace(/\.$/, "")}`; };
      return { text: `${cap(w)}: ${say(defs[0])}.${defs[1] ? " Also, " + say(defs[1]) + "." : ""}`, source: "Datamuse" };
    }
    const line = m => `${m.partOfSpeech ? (/^[aeiou]/i.test(m.partOfSpeech) ? "as an " : "as a ") + m.partOfSpeech + ", " : ""}${String(m.definitions[0].definition).replace(/\.$/, "")}`;
    const ex = ms.map(m => m.definitions.find(d => d.example)?.example).find(Boolean), syn = [...new Set(ms.flatMap(m => [...(m.synonyms || []), ...m.definitions.flatMap(d => d.synonyms || [])]))].slice(0, 5);
    return { text: `${cap(w)}: ${line(ms[0])}.${ms[1] ? " Also, " + line(ms[1]) + "." : ""}`, more: [ex ? `For example: ${ex}` : "", syn.length ? `Similar words: ${andList(syn)}.` : ""].filter(Boolean).join(" ") || "", source: "the Free Dictionary" };
  },
  async synonyms(q) {
    const w = need(q, "Another word for what?").replace(/[^a-z' -]/gi, "").trim();
    const j = await get(`https://api.datamuse.com/words?rel_syn=${enc(w)}&max=8`), syn = (Array.isArray(j) ? j : []).map(x => x.word).filter(Boolean).slice(0, 7);
    if (!syn.length) throw new Error(`I don't have other words for "${w}".`);
    return { text: `Other words for ${w}: ${andList(syn)}.`, source: "Datamuse" };
  },
  async rhymes(q) {
    const w = need(q, "Rhymes with what?").split(/\s+/).pop().replace(/[^a-z'-]/gi, "");
    const j = await get(`https://api.datamuse.com/words?rel_rhy=${enc(w)}&max=10`), r = (Array.isArray(j) ? j : []).map(x => x.word).filter(x => x && !/ /.test(x) && x.toLowerCase() !== w.toLowerCase()).slice(0, 8);
    if (!r.length) throw new Error(`Nothing rhymes with ${w} that I can find.`);
    return { text: `Rhymes with ${w}: ${andList(r)}.`, source: "Datamuse" };
  },
  // "100|usd|eur"
  async money(q) {
    const [amt, from, to] = String(q).split("|"), a = Number(amt) || 1, f = currency(from) || "usd", t = currency(to) || (f === "usd" ? "eur" : "usd");
    const j = await get(`https://open.er-api.com/v6/latest/${f.toUpperCase()}`), rate = j?.rates?.[t.toUpperCase()];
    if (!rate) throw new Error("I don't have a rate for that.");
    const out = a * rate;
    return { text: `${a.toLocaleString("en-US")} ${MONEY[f] || f.toUpperCase()} is ${out >= 100 ? Math.round(out).toLocaleString("en-US") : out.toFixed(2)} ${MONEY[t] || t.toUpperCase()}.`, source: "open.er-api.com" };
  },
  async crypto(q) {
    const w = need(q, "Which coin?").toLowerCase().replace(/[^a-z0-9 -]/g, "").trim(), id = COINS[w] || w.replace(/ /g, "-");
    const j = await get(`https://api.coingecko.com/api/v3/simple/price?ids=${enc(id)}&vs_currencies=usd&include_24hr_change=true`), c = j?.[id];
    if (!c?.usd) throw new Error(`I couldn't find a price for ${w}.`);
    const ch = Number(c.usd_24h_change);
    return { text: `${cap(id.replace(/-\d+$/, "").replace(/-/g, " "))} is at ${usd(c.usd)}${isFinite(ch) ? `, ${ch >= 0 ? "up" : "down"} ${Math.abs(ch).toFixed(1)} percent in the last day` : ""}.`, source: "CoinGecko" };
  },
  // Three sources in turn (they come and go): CNBC's quote feed, Yahoo's chart feed, Stooq's. If none answers, why
  // each didn't is kept, so the doctor's check shows it.
  async stock(q) {
    const w = need(q, "Which stock?").toLowerCase().replace(/\b(?:stock|shares?|inc|corp|company)\b/g, "").replace(/[^a-z0-9&' .-]/g, "").trim();
    const BROWSER = { "user-agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36", accept: "application/json,text/plain,*/*" };
    let sym = TICKERS[w] || (/^[a-z.]{1,5}$/.test(w) ? w.toUpperCase() : ""), name = TICKERS[w] ? cap(w) : "";
    if (!sym) {
      const f = await get(`https://query2.finance.yahoo.com/v1/finance/search?q=${enc(w)}&quotesCount=3&newsCount=0`, { headers: BROWSER, once: true }).catch(() => null);
      const hit = (f?.quotes || []).find(x => x.symbol && /EQUITY|ETF|INDEX/i.test(x.quoteType || "EQUITY")); if (hit) { sym = String(hit.symbol).toUpperCase(); name = hit.shortname || hit.longname || cap(w); }
    }
    if (!sym) throw new Error(`I don't know the ticker for ${w}. Say its symbol, like A A P L.`);
    const said = `${name ? name + ", " : ""}${sym.replace(/[^A-Z]/g, "").split("").join(" ")}`, why = [];
    const line = (price, pct, tail) => `${said}: ${usd(price)}${isFinite(pct) && Math.abs(pct) >= 0.05 ? `, ${pct >= 0 ? "up" : "down"} ${Math.abs(pct).toFixed(1)} percent ${tail}` : ""}.`;
    try {
      const c = await get(`https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${enc(sym)}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1`, { headers: BROWSER, once: true });
      const fq = c?.FormattedQuoteResult?.FormattedQuote, x = Array.isArray(fq) ? fq[0] : fq, last = Number(String(x?.last ?? "").replace(/[^0-9.-]/g, ""));
      if (last) return { text: line(last, Number(String(x.change_pct ?? "").replace(/[^0-9.+-]/g, "")), "on the day"), source: "CNBC" };
      why.push("cnbc: " + (c ? "no price in " + JSON.stringify(c).slice(0, 60) : "nothing"));
    } catch (e) { why.push("cnbc: " + e.message); }
    try {
      const y = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${enc(sym)}?interval=1d&range=1d`, { headers: BROWSER, once: true }), m = y?.chart?.result?.[0]?.meta;
      if (m?.regularMarketPrice) { const prev = Number(m.chartPreviousClose ?? m.previousClose); return { text: line(m.regularMarketPrice, prev ? (m.regularMarketPrice - prev) / prev * 100 : NaN, "on the day"), source: "Yahoo Finance" }; }
      why.push("yahoo: " + (y ? "no price" : "nothing"));
    } catch (e) { why.push("yahoo: " + e.message); }
    try {
      const csv = await get(`https://stooq.com/q/l/?s=${enc(sym.toLowerCase())}.us&f=sd2t2ohlcv&h&e=csv`, { text: true, once: true });
      const row = String(csv || "").trim().split(/\r?\n/)[1]?.split(","), close = Number(row?.[6]), open = Number(row?.[3]);
      if (isFinite(close) && close) return { text: line(close, open ? (close - open) / open * 100 : NaN, "since the open") + ` That's the last price from ${row[1]}, a little delayed.`, source: "Stooq" };
      why.push("stooq: " + String(csv || "nothing").trim().split(/\r?\n/).slice(0, 2).join(" / ").slice(0, 60));
    } catch (e) { why.push("stooq: " + e.message); }
    const err = new Error(`I couldn't get a price for ${sym}.`); err.detail = "stock " + sym + ": " + why.join("; "); throw err;
  },
  // "nfl" or "nfl|raiders" or "|raiders" (every league is tried for the team)
  async scores(q) {
    let [lg, team] = String(q || "").toLowerCase().split("|").map(s => s.trim());
    const tries = LEAGUES[lg] ? [LEAGUES[lg]] : team ? ["football/nfl", "basketball/nba", "baseball/mlb", "hockey/nhl", "football/college-football"] : ["football/nfl"];
    for (const path of tries) {
      const j = await get(`https://site.api.espn.com/apis/site/v2/sports/${path}/scoreboard`).catch(() => null), ev = j?.events || [];
      if (team) {
        const e = ev.find(x => (x.competitions?.[0]?.competitors || []).some(c => [c.team?.displayName, c.team?.shortDisplayName, c.team?.name, c.team?.location, c.team?.abbreviation].some(n => n && String(n).toLowerCase() === team) || String(c.team?.displayName || "").toLowerCase().includes(team)));
        if (e) return { text: cap(gameLine(e)) + ".", source: "ESPN" };
      } else if (ev.length) {
        return { text: `${ev.length === 1 ? "One game" : ev.length + " games"} on the board: ${ev.slice(0, 5).map(gameLine).join(". ")}.${ev.length > 5 ? ` And ${ev.length - 5} more.` : ""}`, more: ev.length > 5 ? ev.slice(5, 12).map(gameLine).join(". ") + "." : "", source: "ESPN" };
      }
    }
    throw new Error(team ? `I don't see a ${team} game on this week's boards.` : "There are no games on the board right now.");
  },
  async quakes(q, ctx) {
    const p = ctx?.place?.lat ? ctx.place : null;
    const j = await get(`https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/${p ? "2.5" : "4.5"}_day.geojson`);
    let f = (j?.features || []).map(x => ({ mag: x.properties?.mag, place: x.properties?.place, at: x.properties?.time, lon: x.geometry?.coordinates?.[0], lat: x.geometry?.coordinates?.[1] })).filter(x => x.mag != null);
    if (p) f = f.map(x => ({ ...x, km: km(p.lat, p.lon, x.lat, x.lon) })).filter(x => x.km <= 500);
    const where = p ? ` within 300 miles of ${String(p.name || "here").split(",")[0]}` : " in the world";
    if (!f.length) return { text: `No earthquakes over magnitude ${p ? "2.5" : "4.5"}${where} in the last day.`, source: "USGS" };
    const big = f.slice().sort((a, b) => b.mag - a.mag)[0], d = new Date(big.at);
    return { text: `${f.length === 1 ? "One earthquake" : f.length + " earthquakes"} over ${p ? "2.5" : "4.5"}${where} in the last day. The biggest was magnitude ${Number(big.mag).toFixed(1)}, ${big.place}, at ${clock(d.getHours(), d.getMinutes())}.`, source: "USGS" };
  },
  async joke() { const j = await get("https://icanhazdadjoke.com/"); if (!j?.joke) throw new Error("No joke came back."); return { text: String(j.joke).replace(/\s+/g, " ").trim(), source: "icanhazdadjoke" }; },
  async fact() { const j = await get("https://uselessfacts.jsph.pl/api/v2/facts/random?language=en"); if (!j?.text) throw new Error("No fact came back."); return { text: String(j.text).replace(/`/g, "'").trim(), source: "uselessfacts" }; },
  async quote() { const j = await get("https://zenquotes.io/api/random"), x = j?.[0]; if (!x?.q) throw new Error("No quote came back."); return { text: `"${String(x.q).trim()}" ${x.a ? "That's " + x.a + "." : ""}`.trim(), source: "ZenQuotes" }; },
  async onthisday() {
    const d = new Date(), j = await get(`https://en.wikipedia.org/api/rest_v1/feed/onthisday/events/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`);
    const ev = (j?.events || []).filter(e => e.text && e.year && String(e.text).length < 220); if (!ev.length) throw new Error("Nothing came back for today.");
    const pick = ev.sort(() => Math.random() - 0.5).slice(0, 2).sort((a, b) => a.year - b.year);
    return { text: `On this day in ${pick[0].year}: ${String(pick[0].text).replace(/\.$/, "")}.${pick[1] ? ` And in ${pick[1].year}: ${String(pick[1].text).replace(/\.$/, "")}.` : ""}`, source: "Wikipedia" };
  },
  async holiday() {
    const j = await get("https://date.nager.at/api/v3/NextPublicHolidays/US"), h = (j || []).find(x => x.global !== false) || j?.[0]; if (!h?.date) throw new Error("I couldn't get the holidays.");
    const [y, m, d] = h.date.split("-").map(Number), days = Math.round((new Date(y, m - 1, d) - new Date().setHours(0, 0, 0, 0)) / 86400000);
    return { text: `The next holiday is ${h.name || h.localName}, on ${dayWords(y, m, d)}${days === 0 ? ", which is today" : days === 1 ? ", which is tomorrow" : `, in ${days} days`}.`, source: "Nager.Date" };
  },
  async sun(q, ctx) {
    const p = here(ctx), j = await get(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&daily=sunrise,sunset&timezone=auto&forecast_days=2`), d = j?.daily;
    const hm = s => { const m = String(s || "").match(/T(\d\d):(\d\d)/); return m ? clock(+m[1], +m[2]) : ""; };
    if (!hm(d?.sunset?.[0])) throw new Error("I couldn't get the sun's times.");
    return { text: `In ${String(p.name || "town").split(",")[0]}, the sun came up at ${hm(d.sunrise[0])} and sets at ${hm(d.sunset[0])} today. Tomorrow it rises at ${hm(d.sunrise[1])}.`, source: "Open-Meteo" };
  },
  async air(q, ctx) {
    const p = here(ctx), j = await get(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${p.lat}&longitude=${p.lon}&current=us_aqi&timezone=auto`), a = j?.current?.us_aqi;
    if (a == null) throw new Error("I couldn't get the air quality.");
    return { text: `The air quality in ${String(p.name || "town").split(",")[0]} is ${Math.round(a)}: ${a <= 50 ? "good" : a <= 100 ? "moderate" : a <= 150 ? "unhealthy if you're sensitive" : a <= 200 ? "unhealthy" : a <= 300 ? "very unhealthy" : "hazardous"}.`, source: "Open-Meteo" };
  },
  async alerts(q, ctx) {
    const p = here(ctx), j = await get(`https://api.weather.gov/alerts/active?point=${Number(p.lat).toFixed(4)},${Number(p.lon).toFixed(4)}`, { headers: { accept: "application/geo+json" } });
    const a = (j?.features || []).map(f => f.properties).filter(x => x?.event), town = String(p.name || "here").split(",")[0];
    if (!j) throw new Error("The weather service has no alerts for places outside the US.");
    return { text: a.length ? `${a.length === 1 ? "One weather alert" : a.length + " weather alerts"} for ${town}: ${a.slice(0, 3).map(x => String(x.headline || x.event).replace(/ by NWS.*$/, "")).join(". ")}.` : `No weather alerts for ${town}.`, source: "the National Weather Service" };
  },
  async timein(q) {
    const name = need(q, "What time where?"), j = await get(`https://geocoding-api.open-meteo.com/v1/search?name=${enc(name)}&count=1&language=en&format=json`), g = j?.results?.[0];
    if (!g?.timezone) throw new Error(`I couldn't find a place called ${name}.`);
    const f = new Intl.DateTimeFormat("en-US", { timeZone: g.timezone, hour: "numeric", minute: "2-digit", weekday: "long" }).formatToParts(new Date()), v = t => f.find(x => x.type === t)?.value;
    return { text: `It's ${v("hour")}:${v("minute")} ${v("dayPeriod")} on ${v("weekday")} in ${g.name}${g.country && g.country !== g.name ? ", " + g.country : ""}.`, source: "Open-Meteo" };
  },
  async recipe(q) {
    const dish = need(q, "A recipe for what?"), j = await get(`https://www.themealdb.com/api/json/v1/1/search.php?s=${enc(dish)}`), m = j?.meals?.[0];
    if (!m) throw new Error(`I couldn't find a recipe for ${dish}.`);
    const ing = []; for (let i = 1; i <= 20; i++) { const n = String(m["strIngredient" + i] || "").trim(), a = String(m["strMeasure" + i] || "").trim(); if (n) ing.push(`${a ? a + " " : ""}${n}`.toLowerCase()); }
    return { text: `${m.strMeal}. You need: ${andList(ing.slice(0, 14))}${ing.length > 14 ? ", and " + (ing.length - 14) + " more things" : ""}. Say tell me more for how to make it.`, more: String(m.strInstructions || "").replace(/\s+/g, " ").replace(/\bSTEP \d+\b:?/gi, "").trim().slice(0, 1400), steps: String(m.strInstructions || "").split(/\r?\n+|(?<=\.)\s+(?=[A-Z])/).map(s => s.replace(/^\s*(?:step\s*)?\d+[.):]?\s*/i, "").trim()).filter(s => s.length > 8).slice(0, 25), ingredients: ing, name: m.strMeal, source: "TheMealDB" };
  },
  async drink(q) {
    const name = need(q, "Which drink?"), j = await get(`https://www.thecocktaildb.com/api/json/v1/1/search.php?s=${enc(name)}`), m = j?.drinks?.[0];
    if (!m) throw new Error(`I couldn't find a drink called ${name}.`);
    const ing = []; for (let i = 1; i <= 15; i++) { const n = String(m["strIngredient" + i] || "").trim(), a = String(m["strMeasure" + i] || "").trim(); if (n) ing.push(`${a ? a + " " : ""}${n}`.toLowerCase()); }
    return { text: `${m.strDrink}: ${andList(ing)}. ${String(m.strInstructions || "").replace(/\s+/g, " ").trim()}`, source: "TheCocktailDB" };
  },
  async lottery(q) {
    const mega = /mega/i.test(q), j = await get(`https://data.ny.gov/resource/${mega ? "5xaw-6ayf" : "d6yy-54nr"}.json?$limit=1&$order=draw_date%20DESC`), d = j?.[0];
    if (!d?.winning_numbers) throw new Error("I couldn't get the numbers.");
    const nums = String(d.winning_numbers).trim().split(/\s+/).map(Number), ball = mega ? Number(d.mega_ball) : nums.pop();
    return { text: `${mega ? "Mega Millions" : "Powerball"}, ${isoDay(d.draw_date)}: ${nums.join(", ")}, and the ${mega ? "Mega Ball" : "Powerball"} is ${ball}.${d.multiplier ? ` ${mega ? "Megaplier" : "Power Play"} ${Number(d.multiplier)} times.` : ""}`, source: "New York's open data" };
  },
  async show(q) {
    const name = need(q, "Which show?"), j = await get(`https://api.tvmaze.com/singlesearch/shows?q=${enc(name)}&embed=nextepisode`);
    if (!j?.name) throw new Error(`I couldn't find a show called ${name}.`);
    const n = j._embedded?.nextepisode;
    return { text: n?.airdate ? `The next ${j.name} is on ${isoDay(n.airdate)}: season ${n.season}, episode ${n.number}${n.name && !/^Episode \d+$/i.test(n.name) ? `, "${n.name}"` : ""}.` : /ended/i.test(j.status || "") ? `${j.name} has ended. There are no new episodes coming.` : `No new episode of ${j.name} has a date yet.`, source: "TVmaze" };
  },
  async space() {
    const j = await get("http://api.open-notify.org/astros.json"), p = j?.people || []; if (!p.length) throw new Error("I couldn't get who's up there.");
    const by = {}; for (const x of p) by[x.craft] = (by[x.craft] || 0) + 1;
    return { text: `There are ${p.length} people in space right now: ${andList(Object.entries(by).map(([c, n]) => `${n} on ${/^iss$/i.test(c) ? "the Space Station" : c}`))}.`, more: `They are ${andList(p.map(x => x.name))}.`, source: "Open Notify" };
  },
  // "good morning|spanish"
  async translate(q) {
    const [text, lang] = String(q).split("|"), code = LANGS[String(lang || "").toLowerCase().trim()]; need(text, "Say what?");
    if (!code) throw new Error(`I can't do ${lang || "that language"}. I know ${andList(Object.keys(LANGS).slice(0, 8))} and a few more.`);
    const j = await get(`https://api.mymemory.translated.net/get?q=${enc(text.trim().slice(0, 300))}&langpair=en|${code}`), out = unhtml(j?.responseData?.translatedText);
    if (!out || /MYMEMORY WARNING|INVALID/i.test(out)) throw new Error("The translator didn't answer.");
    return { text: `In ${cap(lang.trim())}: ${out}`, source: "MyMemory" };
  },
  async country(q) {
    const name = need(q, "Which country?").toLowerCase().replace(/^the /, "").trim();
    const j = await get("https://api.worldbank.org/v2/country?format=json&per_page=400"), list = (Array.isArray(j) && Array.isArray(j[1]) ? j[1] : []).filter(c => c.capitalCity);
    const AKA = { usa: "united states", us: "united states", america: "united states", uk: "united kingdom", britain: "united kingdom", england: "united kingdom", russia: "russian federation", "south korea": "korea, rep.", korea: "korea, rep.", "north korea": "korea, dem. people's rep.", egypt: "egypt, arab rep.", iran: "iran, islamic rep.", turkey: "turkiye", vietnam: "viet nam", venezuela: "venezuela, rb", syria: "syrian arab republic", bahamas: "bahamas, the", laos: "lao pdr" };
    const want = AKA[name] || name, c = list.find(x => String(x.name).toLowerCase() === want) || list.find(x => String(x.name).toLowerCase().startsWith(want + ",")) || list.find(x => String(x.name).toLowerCase().includes(want));
    if (!c) { const err = new Error(`I couldn't find a country called ${name}.`); if (!list.length) err.detail = "country: the list came back as " + JSON.stringify(j).slice(0, 80); throw err; }
    const p = await get(`https://api.worldbank.org/v2/country/${enc(c.id)}/indicator/SP.POP.TOTL?format=json&mrnev=1`).catch(() => null), n = Number(p?.[1]?.[0]?.value);
    const pop = !n ? "" : n >= 1e9 ? (n / 1e9).toFixed(1) + " billion" : n >= 1e6 ? Math.round(n / 1e6) + " million" : Math.round(n).toLocaleString("en-US");
    const nice = AKA[name] && name.length > 3 ? name.replace(/\b[a-z]/g, x => x.toUpperCase()) : String(c.name).replace(/^(.+?), (?:Rep\.|The|RB|Arab Rep\.|Islamic Rep\.)$/i, "$1");
    return { text: `${nice}: the capital is ${c.capitalCity}${pop ? `, and about ${pop} people live there` : ""}. It's in ${String(c.region?.value || "").replace(/ \(.*$/, "").replace(/&/g, "and") || "the world"}.`, source: "the World Bank" };
  },
  // a quiz question: the page asks it and checks his answer
  async trivia() {
    const j = await get("https://opentdb.com/api.php?amount=1&type=multiple"), t = j?.results?.[0]; if (!t?.question) throw new Error("No question came back.");
    const right = unhtml(t.correct_answer), opts = [right, ...t.incorrect_answers.map(unhtml)].sort(() => Math.random() - 0.5), L = ["A", "B", "C", "D"];
    return { text: `${unhtml(t.question)} ${opts.map((o, i) => `${L[i]}: ${o}`).join(". ")}.`, answer: right, letter: L[opts.indexOf(right)], options: opts, source: "Open Trivia DB" };
  }
};

// what each one is, for her online brain's tool
export const KINDS = {
  define: "a word's meaning (query: the word)", synonyms: "other words for a word (query: the word)", rhymes: "words that rhyme with a word (query: the word)", money: "currency conversion (query: amount|from|to, e.g. 100|usd|eur)",
  crypto: "a coin's price (query: bitcoin, ethereum, ...)", stock: "a US stock's last price (query: ticker or company name)", scores: "sports scores and schedules (query: league, or league|team, or |team)",
  quakes: "recent earthquakes near him (no query)", joke: "a joke (no query)", fact: "a random fact (no query)", quote: "a quotation (no query)", onthisday: "what happened on this date in history (no query)",
  holiday: "the next US public holiday (no query)", sun: "sunrise and sunset where he lives (no query)", air: "air quality where he lives (no query)", alerts: "active weather alerts where he lives (no query)",
  timein: "the time in another city (query: the city)", recipe: "a recipe with ingredients and steps (query: the dish)", drink: "how to make a cocktail (query: its name)", lottery: "latest Powerball or Mega Millions numbers (query: powerball or mega)",
  show: "when a TV show's next episode airs (query: the show)", space: "who is in space right now (no query)", translate: "translate English into another language (query: text|language)", country: "a country's capital, population, language and money (query: the country)"
};
// Try every one once (the doctor does this, and "check your look-ups"), so a service that has changed or gone shows up.
const SAMPLES = { define: "hello", money: "1|usd|eur", crypto: "bitcoin", stock: "aapl", scores: "nfl", quakes: "", joke: "", fact: "", quote: "", onthisday: "", holiday: "", sun: "", air: "", alerts: "", timein: "tokyo", recipe: "pancakes", drink: "margarita", lottery: "powerball", show: "the simpsons", space: "", translate: "hello|spanish", country: "japan", trivia: "", synonyms: "happy", rhymes: "cat" };
export async function check(ctx = {}) {
  const ok = [], bad = [], skipped = [];
  const one = async ([kind, q]) => {
    if (/^(?:sun|air|alerts)$/.test(kind) && !ctx?.place?.lat) return skipped.push(kind);
    try { const r = await find(kind, q, ctx); if (r?.text) ok.push(kind); else bad.push({ kind, why: "nothing came back" }); }
    catch (e) { if (kind === "scores" && /no games on the board/.test(e.message)) ok.push(kind); else bad.push({ kind, why: (e.detail || e.message).slice(0, 260) }); }
  };
  const all = Object.entries(SAMPLES); for (let i = 0; i < all.length; i += 6) await Promise.all(all.slice(i, i + 6).map(one));   // (six at a time: two that use the same service don't land on it together)
  return { ok: ok.sort(), bad: bad.sort((a, b) => a.kind.localeCompare(b.kind)), skipped };
}
export async function find(kind, q = "", ctx = {}) {
  const fn = DO[kind]; if (!fn) throw new Error("I don't have a way to look that up.");
  try { return await fn(String(q || ""), ctx); }
  catch (e) {
    if (e.name === "AbortError" || /fetch failed|ENOTFOUND|ECONN|EAI_AGAIN|answered \d/i.test(String(e.message) + String(e.cause?.code || ""))) { const err = new Error("I couldn't reach the place I get that from."); err.detail = `${kind}: ${e.message}`; throw err; }
    throw e;
  }
}
