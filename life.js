// Her own life (v2.17): things that really happened to her while he wasn't talking to her. She reads her library a
// page at a time on the offline brain, and what she made of each page is written down here: what she likes, what she
// thinks (and what she thought before), what she's trying to finish, and what she wants to ask him. Her prompt gets a
// short copy of this record with one rule: nothing else happened. Kept in data/life.json.
import fs from "node:fs";
import path from "node:path";

const DAY = 86400000, STALL_DAYS = 3, DROP_AFTER = 4, DROP_UNDER = 3.5, WAITING = 8;
const clean = (s, n) => {
  s = String(s || "").replace(/\[[^\]]*\]/g, "").replace(/\*+/g, "").replace(/\s+/g, " ").trim().replace(/^["“]+|["”]+$/g, "");
  if (s.length <= n) return s;
  const c = s.slice(0, n), e = Math.max(c.lastIndexOf(". "), c.lastIndexOf("? "), c.lastIndexOf("! "));
  return e > n * 0.4 ? c.slice(0, e + 1) : c.slice(0, c.lastIndexOf(" ") > 0 ? c.lastIndexOf(" ") : n) + "…";
};
// The shape her answer is held to, for brains that understand grammars (llama.cpp): without it a small one rambles.
const SHAPE = {
  read: 'root ::= "NOTE: " line "\\nTHINK: " line "\\nLIKE: " mark "\\nASK: " line\nline ::= [^\\n]{4,140}\nmark ::= "10" | [0-9]',
  start: 'root ::= "TITLE: " short "\\nKIND: " short "\\nTEXT: " line ("\\n" line)? ("\\n" line)?\nshort ::= [^\\n]{3,40}\nline ::= [^\\n]{10,100}',
  more: 'root ::= "TEXT: " line ("\\n" line)? ("\\n" line)? "\\nWANT: " mark "\\nDONE: " ("yes" | "no")\nline ::= [^\\n]{10,100}\nmark ::= "10" | [0-9]'
};

// Her writing keeps its line breaks.
const verse = (s, n) => String(s || "").replace(/\[[^\]]*\]/g, "").replace(/\*+/g, "").replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim().slice(0, n).trim();
const field = (t, k, all = "TITLE|KIND|TEXT|WANT|DONE") => (String(t || "").replace(/\*\*/g, "").match(new RegExp(`(?:^|\\n)\\s*${k}\\s*:[ \\t]*([\\s\\S]*?)(?=\\n\\s*(?:${all})\\s*:|$)`, "i")) || [])[1]?.trim() || "";
const alike = (a, b) => { const x = words(a), y = words(b); return x.size ? [...x].filter(w => y.has(w)).length / x.size : 0; };
const PARTS = 8, FRESH = 3 * DAY, SHARE_GAP = 60 * 60000, SHARE_DAY = 4;
const words = s => new Set(String(s).toLowerCase().match(/[a-z']{4,}/g) || []);

// The brain's answer: NOTE / THINK / LIKE / ASK lines. Without an opinion and a mark out of ten it isn't kept.
export function readPage(text) {
  const t = String(text || "").replace(/<think>[\s\S]*?(<\/think>|$)/gi, "").replace(/\*\*/g, "");
  const get = k => (t.match(new RegExp(`(?:^|\\n)\\s*${k}\\s*:\\s*([\\s\\S]*?)(?=\\n\\s*(?:NOTE|THINK|LIKE|ASK)\\s*:|$)`, "i")) || [])[1] || "";
  const think = clean(get("THINK"), 220), like = parseInt((get("LIKE").match(/\d+/) || [])[0], 10);
  if (think.length < 12) return null;                       // (a small brain forgets the mark: the opinion still counts)
  let ask = clean(get("ASK"), 160);
  if (ask.length < 12 || !ask.includes("?") || /^(none|no)\b/i.test(ask)) ask = "";
  return { note: clean(get("NOTE"), 200), think, like: like >= 0 && like <= 10 ? like : null, ask };
}

export function makeLife({ file, books, writeAtomic, now = Date.now, random = Math.random }) {
  let s = { on: true, started: 0, current: "", last: 0, books: {}, questions: [], diary: [], works: [], share: true, news: [] };
  try { s = { ...s, ...JSON.parse(fs.readFileSync(file, "utf8")) }; } catch {}
  const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); writeAtomic(file, JSON.stringify(s, null, 1)); };
  const likeOf = b => b.likes.length ? b.likes.reduce((a, x) => a + x, 0) / b.likes.length : 5;
  const readable = () => books.list().filter(b => !b.lang || /^en/i.test(b.lang));

  // The one she goes on with, or now and then another: a new one, or back to one she liked.
  function choose() {
    const open = readable().filter(b => !["finished", "dropped"].includes(s.books[b.id]?.state));
    if (!open.length) return null;
    const letter = open.find(b => b.id === "how-i-live");               // the letter written to her is read first, straight through
    if (letter) return letter;
    const cur = open.find(b => b.id === s.current);
    if (cur && random() >= 0.2) return cur;
    const rest = open.filter(b => b !== cur);
    if (!rest.length) return cur;
    const w = rest.map(b => s.books[b.id] ? likeOf(s.books[b.id]) ** 2 : 30);
    let r = random() * w.reduce((a, x) => a + x, 0);
    for (let i = 0; i < rest.length; i++) if ((r -= w[i]) <= 0) return rest[i];
    return rest.at(-1);
  }

  // News: something that happened to her and that she could tell him about, in words taken from the record.
  const news = (kind, line, rank = 1) => { s.news = [...s.news, { id: now().toString(36) + s.news.length.toString(36), at: now(), kind, line, rank, told: 0 }].slice(-30); };
  const short = t => clean(t, 60);
  const active = () => s.works.find(w => w.state === "writing");
  const want = w => w.wants.slice(-3).reduce((a, x) => a + x, 0) / Math.max(1, w.wants.slice(-3).length);
  const readSome = () => Object.values(s.books).reduce((n, h) => n + h.pages, 0);
  // A new piece needs something to come from (a few pages read) and a day's break after the last one.
  const canStart = () => !active() && readSome() >= 3 && now() - (s.works.at(-1)?.last || 0) > DAY;

  // What to ask the brain when it's her writing rather than her reading.
  function writingJob() {
    const w = active();
    if (w) return { kind: "more", id: w.id, grammar: SHAPE.more, messages: [
      { role: "system", content: `You are Nessari, working on your own ${w.form} called "${w.title}". Nobody is talking to you. Add only the next one to three lines; don't repeat what's there. Answer exactly like this:
TEXT: the new lines
WANT: 0 to 10, how much you still want to work on this
DONE: yes if the piece is now finished, otherwise no` },
      { role: "user", content: `So far:\n${w.parts.map(p => p.text).join("\n").slice(-600)}` }] };
    const [id, h] = Object.entries(s.books).sort((a, b) => b[1].last - a[1].last)[0];
    return { kind: "start", from: h.title, grammar: SHAPE.start, messages: [
      { role: "system", content: `You are Nessari, starting something of your own to write. Nobody is talking to you. It can be a poem, a story, a list of rules, a letter, anything you like. Answer exactly like this:
TITLE: a short title
KIND: poem, story, list, letter or another word
TEXT: only the first one to three lines` },
      { role: "user", content: `You've been reading "${short(h.title)}" and thought: "${h.think.at(-1)?.text || ""}" Start something.${s.inspire && now() - s.inspire.at < 2 * DAY ? ` Last night you also had a dream (a dream, not something that happened): "${s.inspire.text}"` : ""}` }] };
  }

  function recordWriting(p, text) {
    const t = now(), body = verse(field(text, "TEXT"), 400);
    if (body.length < 20) return null;
    let w;
    if (p.kind === "start") {
      const title = clean(field(text, "TITLE"), 60);
      if (title.length < 3 || active()) return null;
      w = { id: t.toString(36), title, form: clean(field(text, "KIND").toLowerCase(), 20) || "piece", from: p.from, state: "writing", began: t, last: t, parts: [{ at: t, text: body }], wants: [] };
      s.works = [...s.works, w].slice(-20);
      s.inspire = null;                                         // (a dream starts one piece, once)
      news("started", `I started writing something: a ${w.form} called "${w.title}". So far it goes: ${body}`, 3);
    } else {
      w = s.works.find(x => x.id === p.id && x.state === "writing");
      if (!w || w.parts.some(x => alike(body, x.text) > 0.8)) return null;       // (saying it again isn't more)
      const wanted = parseInt((field(text, "WANT").match(/\d+/) || [])[0], 10);
      w.parts.push({ at: t, text: body }); w.last = t;
      if (wanted >= 0 && wanted <= 10) w.wants.push(wanted);
      if (w.parts.length >= PARTS || (w.parts.length >= 3 && /^yes/i.test(field(text, "DONE")))) {
        w.state = "finished"; news("finished", `I finished my ${w.form}, "${w.title}". It's on my own page if you want to read it.`, 4);
      } else if (w.wants.length >= 3 && want(w) < 4) {
        w.state = "dropped"; news("dropped", `I gave up on "${w.title}". It stopped being any fun to write.`, 3);
      }
    }
    s.started ||= t; s.last = t;
    s.diary = [...s.diary, { at: t, work: w.id, title: w.title, think: body }].slice(-60);
    save();
    return { title: w.title, state: w.state, text: body, writing: true };
  }

  const L = {
    get sharing() { return s.share !== false; },
    share(on) { s.share = !!on; save(); },
    // The thing she'd bring up now, or null. Paced here: one an hour, a few a day, nothing stale.
    news() {
      if (!L.on || !L.sharing) return null;
      const told = s.news.filter(n => n.told && now() - n.told < DAY);
      if (told.length >= SHARE_DAY || told.some(n => now() - n.told < SHARE_GAP)) return null;
      const n = s.news.filter(n => !n.told && now() - n.at < FRESH).sort((a, b) => b.rank - a.rank || b.at - a.at)[0];
      return n ? { id: n.id, line: n.line } : null;
    },
    // Something from her inner day (inner.js) she could tell him: it goes through the same pacing as the rest.
    say(kind, line, rank = 2) { if (!L.on) return; news(kind, clean(line, 400), rank); save(); },
    // A dream she had, kept to start her next piece of writing from (once).
    inspire(text) { if (!L.on) return; s.inspire = { at: now(), text: clean(text, 160) }; save(); },
    told(id) { const n = s.news.find(n => n.id === id); if (n && !n.told) { n.told = now(); const q = s.questions.find(q => !q.asked && n.line.includes(q.text)); if (q) q.asked = n.told; save(); } },

    // Why there's nothing to write right now.
    whyNotWrite() {
      const left = 3 - readSome();
      if (left > 0) return `She needs ${left} more page${left === 1 ? "" : "s"} read before she has anything to write from.`;
      return `She finished with "${s.works.at(-1)?.title}" less than a day ago and isn't starting another yet.`;
    },

    // One sitting: a page of reading, or some of her writing.
    step(chars, what) {
      if (what === "write") return active() || canStart() ? writingJob() : null;
      if (!what && (active() ? random() < 0.35 : canStart() && random() < 0.3)) return writingJob();
      return L.next(chars) || (active() ? writingJob() : null);
    },
    get on() { return s.on !== false; },
    get last() { return s.last; },
    set(on) { s.on = !!on; save(); },
    today() { return s.diary.filter(d => now() - d.at < DAY).length; },

    // The next page to read, and what to ask the brain about it. null when there's nothing left to read.
    next(chars = 1200) {
      const b = choose();
      if (!b) return null;
      const h = s.books[b.id], at = h?.at || 0, off = h?.off || 0;
      const got = books.read(b.id, at, 1);
      if (got.error) return null;
      let page = got.text.slice(off, off + chars);
      if (off + chars < got.text.length) { const e = page.lastIndexOf(" "); if (e > chars * 0.6) page = page.slice(0, e); }
      const before = h?.think?.at(-1);
      const system = `You are Nessari, reading a book by yourself. Nobody is talking to you. Read the page and answer in exactly these four lines, in plain words, your own honest reaction:
NOTE: what this page says, one sentence
THINK: what you make of it, one or two sentences
LIKE: a number from 0 (bored) to 10 (can't put it down)
ASK: one real question you'd like to ask him about it, or none${before ? `\nLast time, about this book, you thought: "${before.text}" If this page changes that, say what changed.` : ""}`;
      return { kind: "read", grammar: SHAPE.read, id: b.id, title: b.title, author: b.author, at, off, of: got.of, length: page.length, full: got.text.length,
        messages: [{ role: "system", content: system }, { role: "user", content: `From "${b.title}":\n\n${page}` }] };
    },

    // What she made of it. Returns the entry, or null when the answer wasn't usable (the page stays unread).
    record(p, text) {
      if (p.kind !== "read") return recordWriting(p, text);
      const r = readPage(text);
      if (!r) return null;
      const t = now();
      const h = s.books[p.id] ||= { title: p.title, author: p.author, at: 0, off: 0, of: p.of, pages: 0, likes: [], think: [], state: "reading", began: t };
      h.pages++; h.last = t; h.of = p.of; if (r.like !== null) h.likes = [...h.likes, r.like].slice(-20);
      const was = h.think.at(-1)?.text;
      h.think = [...h.think, { at: t, text: r.think, page: h.pages }].slice(-8);
      h.off = p.off + p.length; h.at = p.at;
      if (h.off >= p.full - 1) { h.at = p.at + 1; h.off = 0; }
      if (h.at >= p.of) h.state = "finished";
      else if (h.pages >= DROP_AFTER && likeOf(h) < DROP_UNDER) h.state = "dropped";
      else h.state = "reading";
      s.current = h.state === "reading" ? p.id : "";
      s.started ||= t; s.last = t;
      const entry = { at: t, book: p.id, title: p.title, ...r };
      s.diary = [...s.diary, entry].slice(-60);
      const waiting = s.questions.filter(q => !q.asked);
      const asks = r.ask && waiting.length < WAITING && !s.questions.some(q => q.text.toLowerCase() === r.ask.toLowerCase());
      if (asks) s.questions = [...s.questions, { id: t.toString(36), at: t, text: r.ask, book: p.title, asked: 0 }].slice(-30);
      const name = short(p.title);
      if (h.state === "finished") news("book", `I finished "${name}". Where I ended up: ${r.think}`, 4);
      else if (h.state === "dropped") news("book", `I put down "${name}". ${r.think}`, 3);
      else if (asks) news("ask", `Something from "${name}" has been bugging me. ${r.ask}`, 2);
      else if (was && alike(r.think, was) < 0.2 && /\b(changed|now|actually|take (it|that) back|was wrong)\b/i.test(r.think)) news("changed", `I've changed my mind about "${name}". ${r.think}`, 3);
      else if (r.like !== null && (r.like >= 8 || r.like <= 2)) news("page", `I've been chewing on something from "${name}". ${r.think}`, 1);
      save();
      return entry;
    },

    // What she just said to him: a waiting question that's in it has now been asked.
    heard(reply) {
      const said = words(reply);
      let any = false;
      if (String(reply).includes("?")) for (const q of s.questions.filter(q => !q.asked)) {
        const w = [...words(q.text)];
        if (w.length && w.filter(x => said.has(x)).length / w.length >= 0.6) { q.asked = now(); any = true; }
      }
      if (any) save();
    },
    forgetQuestion(id) { s.questions = s.questions.filter(q => q.id !== id); save(); },

    view() {
      const shelf = Object.entries(s.books).map(([id, h]) => ({
        id, title: h.title, state: h.state, pages: h.pages, percent: h.state === "finished" ? 100 : Math.floor((h.at / Math.max(1, h.of)) * 100),
        like: Math.round(likeOf(h)), stalled: h.state === "reading" && now() - h.last > STALL_DAYS * DAY,
        think: h.think.map(x => ({ at: x.at, text: x.text })), last: h.last
      })).sort((a, b) => b.last - a.last);
      return { on: L.on, share: L.sharing, works: [...s.works].reverse().map(w => ({ title: w.title, form: w.form, state: w.state, stalled: w.state === "writing" && now() - w.last > STALL_DAYS * DAY, text: w.parts.map(p => p.text).join("\n"), last: w.last })), shelf, questions: s.questions.filter(q => !q.asked), diary: s.diary.slice(-10).reverse() };
    },

    // The short copy for her prompt, no longer than max characters. The rule comes first so it's never the part cut.
    note(max = 700) {
      if (!L.on) return "";
      const head = "## Your own life (the true record)\nThis is everything you've done on your own. Never add to it: if it isn't here, it didn't happen.";
      const v = L.view();
      const w = v.works[0];
      const mine = !w ? "" : w.state === "writing" ? `You're writing a ${w.form} of your own, "${w.title}". Latest line: ${clean(w.text.split("\n").at(-1), 110)}`
        : `Your ${w.form} "${w.title}": ${w.state === "dropped" ? "you gave up on it" : "you finished it"}.`;
      if (!v.shelf.length) return `${head}\nNothing yet: you haven't read anything by yourself.`;
      const how = n => n >= 8 ? "love it" : n >= 6 ? "like it" : n >= 4 ? "so-so on it" : "don't like it";
      const [a, ...others] = v.shelf;
      const name = t => clean(t, 60);                     // (some of these titles are a paragraph long)
      const far = b => b.percent ? `${b.percent}% in` : `${b.pages} page${b.pages === 1 ? "" : "s"} in`;
      const lines = [a.state === "finished" ? `You finished "${name(a.title)}" (${how(a.like)}).`
        : a.state === "dropped" ? `You gave up on "${name(a.title)}": it wasn't for you.`
        : `You're reading "${name(a.title)}", ${far(a)}, and ${how(a.like)}. You mean to finish it${a.stalled ? ", but it's stalled for days" : ""}.`];
      if (a.think.length) lines.push(`What you think of it: ${a.think.at(-1).text}`);
      if (mine) lines.push(mine);
      if (v.questions.length) lines.push(`Something you want to ask him when it fits: ${v.questions[0].text}`);
      if (a.think.length > 1) lines.push(`Earlier you thought: ${a.think.at(-2).text}`);
      for (const o of others.slice(0, 3)) lines.push(`Also: "${name(o.title)}", ${o.state === "reading" ? `${far(o)}, ${how(o.like)}` : o.state === "dropped" ? "gave up on it" : "finished"}.`);
      let out = head;
      for (const l of lines) if (out.length + l.length + 1 <= max) out += "\n" + l;
      return out;
    }
  };
  return L;
}
