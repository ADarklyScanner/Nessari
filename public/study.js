// Her library and her study notebook, as tools for her online brains (Claude, Gemini).
//
// - The library is public-domain books kept on the phone (library.js on her server: search and read, no network).
// - The notebook is what she has learned from them, one file per personality (data/study/<save>.json), so it lasts
//   past a restart: notes with a topic and where they came from, each with a question and answer she is quizzed on.
//   Cards come up again on a widening schedule (1, 3, 7, 16, 35 days) while she gets them right; a miss sends a card
//   back to the start.
// - A study session ("study the Goetia") reads the book from where she left off, a passage at a time, and has her
//   online brain write each passage's notes; it runs in the background and says when it's done.
// - What's in the notebook is summed up in her standing notes (context()), so she knows to look there.
(function () {
  const INTERVALS = [0, 1, 3, 7, 16, 35], DAY = 86400000, MAX_SESSION = 20;
  let nb = null, nbKey = "", libCount = 0, running = null, summary = "";

  const fileFor = () => `study/${saveKeyOf(personality)}.json`;
  async function notebook() {
    const k = fileFor();
    if (nb && nbKey === k) return nb;
    const n = await loadJson(k, null);                  // (a file that won't read throws: nothing is saved over it)
    nb = n && typeof n === "object" ? n : {}; nbKey = k;
    Object.defineProperty(nb, "_key", { value: k });     // (its own file, kept with it: a session still running after a switch saves to the right one)
    nb.cards = Array.isArray(nb.cards) ? nb.cards : []; nb.marks = nb.marks || {}; nb.sessions = Array.isArray(nb.sessions) ? nb.sessions : [];
    sum(); return nb;
  }
  async function save(n = nb) { if (n === nb) sum(); await writeFile(n._key, JSON.stringify(n, null, 1)); }
  function sum() {
    if (!nb) return (summary = "");
    const topics = {}; for (const c of nb.cards) topics[c.topic] = (topics[c.topic] || 0) + 1;
    const top = Object.entries(topics).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t, n]) => `${t} (${n})`).join(", ");
    const due = nb.cards.filter(c => c.due <= Date.now()).length;
    const marks = Object.entries(nb.marks).map(([b, at]) => `${b} at ${at}`).join(", ");
    summary = nb.cards.length ? `${nb.cards.length} notes so far${top ? ": " + top : ""}. ${due} due for a quiz.${marks ? " Where you are in each book: " + marks + "." : ""}` : "Empty so far.";
  }
  const lib = async (path, q) => api(`/api/library${path}?` + new URLSearchParams(Object.fromEntries(Object.entries(q || {}).filter(([, v]) => v !== undefined && v !== ""))));

  // Standing notes for the online brains (not the offline one: it has no tools for this).
  function context() {
    if (!nb || nbKey !== fileFor()) { notebook().catch(() => {}); }
    if (!libCount) lib("").then(r => { libCount = (r.books || []).length; }).catch(() => {});
    if (!libCount && !(nb && nb.cards.length)) return "";
    return `## Your library and study notebook
Your library is ${libCount || "a set of"} books kept on the phone: public-domain grimoires and the old texts behind them, plus any of his own books he's put in it (library_list names them). His own books are his copies: read and quote them to him freely, word for word when he asks, but never paste whole chapters anywhere else. When he asks what a text actually says, or for a name, rank, seal, hour or ritual detail, search it (library_search) before you answer and say which book it's from. Your notebook is what you've learned from them: ${summary || "loading"} Write to it whenever you learn something worth keeping (study_note). When he tells you to study a book, use study_book; to test yourself, study_quiz.`;
  }

  // ---- what she learns from a passage, written by whichever online brain is on (Gemini or Claude, in her order) ----
  async function noteTaker(passage, meta) {
    const p = personality || {};
    const sys = `You take study notes for ${p.name || "Nessari"}${p.mastery ? ", a master of " + p.mastery : ""}, from a public-domain book they are reading. ` +
      `Write up to 5 notes on what this passage actually says that is worth knowing: names, ranks, numbers of legions, offices, seals described, hours, materials, words of a conjuration, claims, and who says them. ` +
      `Only what is in the passage; no outside knowledge, no opinions. Skip title pages, indexes, publishers' notices and scanning garbage: for a passage with nothing worth keeping, answer []. ` +
      `Each note: {"topic": a short heading such as "Goetia: Paimon", "note": one or two plain sentences, "question": a question it answers, "answer": the short answer}. Answer with the JSON array only.`;
    const user = `Book: ${meta.title}${meta.author ? " (" + meta.author + ", " + meta.year + ")" : ""}${meta.lang && !/^English/.test(meta.lang) ? " — in " + meta.lang + "; write the notes in English" : ""}\nPassage ${meta.at} of ${meta.of}:\n\n${passage}`;
    const order = ({ auto: ["gemini", "claude"], "auto-claude": ["claude", "gemini"], gemini: ["gemini"], claude: ["claude"], local: [] }[settings.brain] || ["gemini", "claude"])   // (local: offline first, no online brain unless he turns one on)
      .filter(b => b === "claude" ? status.hasKey : status.geminiKeyCount > 0);
    if (!order.length) throw new Error("no online brain (needs a Claude or Gemini key, and internet)");
    let text = "", err = null;
    for (const b of order) {
      try {
        if (b === "claude") { const r = await api("/api/claude", { method: "POST", body: JSON.stringify({ system: sys, messages: [{ role: "user", content: user }], max_tokens: 1200 }) }); text = (r.content || []).filter(x => x.type === "text").map(x => x.text).join(""); }
        else { const r = await api("/api/gemini", { method: "POST", body: JSON.stringify({ messages: [{ role: "system", content: sys }, { role: "user", content: user }], max_tokens: 1200 }) }); text = r.choices?.[0]?.message?.content || ""; }
        break;
      } catch (e) { err = e; }
    }
    if (!text && err) throw err;
    const a = text.indexOf("["), z = text.lastIndexOf("]");
    let list = []; try { list = a >= 0 && z > a ? JSON.parse(text.slice(a, z + 1)) : []; } catch {}
    return (Array.isArray(list) ? list : []).filter(n => n && n.note).slice(0, 5)
      .map(n => ({ topic: String(n.topic || meta.title).slice(0, 80), note: String(n.note).slice(0, 600), q: String(n.question || "").slice(0, 300), a: String(n.answer || n.note).slice(0, 400) }));
  }

  function addCard(nbk, { topic, note, source, q, a }) {
    const id = (nbk.cards.reduce((m, c) => Math.max(m, c.id), 0) || 0) + 1;
    const card = { id, topic: String(topic || "general").slice(0, 80), note: String(note).slice(0, 1000), source: source || "", q: q || "", a: a || note, added: Date.now(), box: 0, due: Date.now() + DAY, right: 0, wrong: 0 };
    nbk.cards.push(card); return card;
  }

  async function session(bookName, count) {
    if (running) return `Already studying ${running.title} (${running.done} of ${running.n} passages done). "Stop studying" ends it.`;
    const n = Math.max(1, Math.min(MAX_SESSION, Math.floor(Number(count) || 5)));
    const nbk = await notebook();
    const first = await lib("/read", { book: bookName, at: 0, n: 1 });
    if (first.error) return "FAILED: " + first.error;
    let at = Math.min(nbk.marks[first.book] || 0, first.of - 1);
    if ((nbk.marks[first.book] || 0) >= first.of) return `You've already read all of ${first.title}. study_quiz tests you on it; library_read with at=0 starts it again.`;
    nbk.last = first.book;
    const run = running = { book: first.book, title: first.title, n, done: 0, notes: 0, stop: false, started: Date.now(), from: at };
    (async () => {
      let why = "";
      try {
        for (let i = 0; i < n && !run.stop; i++) {
          const r = await lib("/read", { book: run.book, at, n: 1 });
          const notes = await noteTaker(r.text, r);
          for (const x of notes) addCard(nbk, { ...x, source: `${r.book}:${r.at}` });
          run.done++; run.notes += notes.length;
          nbk.marks[r.book] = r.next ?? r.of;
          await save(nbk);
          if (r.next == null) { why = "end of the book"; break; }
          at = r.next;
        }
      } catch (e) { why = "stopped: " + e.message; logEvent("error", { where: "study", detail: e.message }); }
      nbk.sessions.push({ book: run.book, from: run.from, passages: run.done, notes: run.notes, at: Date.now() });
      nbk.sessions = nbk.sessions.slice(-50);
      await save(nbk).catch(() => {});
      running = null;
      const line = `Studied ${run.done} passage${run.done === 1 ? "" : "s"} of ${run.title}: ${run.notes} note${run.notes === 1 ? "" : "s"}${why ? ", " + why : ""}.`;
      logEvent("auto", { where: "study", detail: line });
      transcriptLine("bot", line);
      if (Manners.ok("react")) { Manners.note(); speak(line); }
    })();
    return `Started studying ${first.title} from passage ${at} of ${first.of}, ${n} passages. You'll say when it's done; it runs while you talk.`;
  }

  const TOOLS = [
    { name: "library_list", description: "List the books in your library (public-domain grimoires and old texts kept on the phone), with how far you've read each.", input_schema: { type: "object", properties: {} } },
    { name: "library_search", description: "Search your library for what the books actually say (names, ranks, seals, hours, rituals, quotes). Gives the best passages with the book and passage number. Search before answering a question about what a text says.",
      input_schema: { type: "object", properties: { query: { type: "string", description: "a few key words, e.g. 'Paimon offering' or 'Asmodeus ring'" }, book: { type: "string", description: "optional: one book, by name (e.g. 'goetia', 'abramelin')" } }, required: ["query"] } },
    { name: "library_read", description: "Read a passage of a book in your library (about a page). With no 'at', carries on from where you left off in that book.",
      input_schema: { type: "object", properties: { book: { type: "string" }, at: { type: "number", description: "passage number, from library_search or library_list" }, count: { type: "number", description: "1 to 3 passages" } }, required: ["book"] } },
    { name: "study_note", description: "Write something you've learned in your study notebook, so you keep it past a restart. Give a question it answers, for quizzing yourself later.",
      input_schema: { type: "object", properties: { topic: { type: "string", description: "short heading, e.g. 'Goetia: Paimon'" }, note: { type: "string" }, source: { type: "string", description: "book and passage, e.g. 'goetia:13'" }, question: { type: "string" }, answer: { type: "string" } }, required: ["topic", "note"] } },
    { name: "study_notes", description: "Read your study notebook: everything on a topic, or notes matching some words.",
      input_schema: { type: "object", properties: { topic: { type: "string" }, search: { type: "string" } } } },
    { name: "study_book", description: "Study a book from your library in the background when he tells you to: you read it passage by passage from where you left off and write notes on each. 5 passages unless he says more (at most 20).",
      input_schema: { type: "object", properties: { book: { type: "string" }, passages: { type: "number" } }, required: ["book"] } },
    { name: "study_stop", description: "Stop a study session that's running.", input_schema: { type: "object", properties: {} } },
    { name: "study_quiz", description: "Quiz yourself: the questions from your notebook that are due. Answer each yourself first, then study_check it.",
      input_schema: { type: "object", properties: { topic: { type: "string" }, count: { type: "number" } } } },
    { name: "study_check", description: "See the notebook's answer to a quiz question (after you've answered it yourself), then mark it with study_mark.",
      input_schema: { type: "object", properties: { id: { type: "number" } }, required: ["id"] } },
    { name: "study_mark", description: "Mark a quiz question right or wrong. Right ones come back later and later; wrong ones come back tomorrow.",
      input_schema: { type: "object", properties: { id: { type: "number" }, right: { type: "boolean" } }, required: ["id", "right"] } }
  ];
  const NAMES = new Set(TOOLS.map(t => t.name));
  const when = t => { const d = Math.round((t - Date.now()) / DAY); return d <= 0 ? "now" : d === 1 ? "tomorrow" : `in ${d} days`; };
  const line = c => `#${c.id} [${c.topic}] ${c.note}${c.source ? " (" + c.source + ")" : ""}`;

  async function run(name, input) {
    const nbk = await notebook();
    if (name === "library_list") {
      const r = await lib("");
      if (!r.books?.length) return "Your library is empty." + (r.problems?.length ? " Couldn't read: " + r.problems.join("; ") : "");
      const trouble = r.problems?.length ? "\nCouldn't read: " + r.problems.join("; ") : "";
      return r.books.map(b => `${b.id}: ${b.title}${b.author ? ", " + b.author : ""}${b.year ? " (" + b.year + ")" : ""}${b.lang && !/^English$/.test(b.lang) ? " [" + b.lang + "]" : ""}; ${b.passages} passages${nbk.marks[b.id] ? ", read to " + Math.min(nbk.marks[b.id], b.passages) : ""}`).join("\n") + trouble;
    }
    if (name === "library_search") {
      const r = await lib("/search", { q: input.query, book: input.book, n: 5 });
      if (r.error) return "FAILED: " + r.error;
      if (!r.results.length) return `Nothing in the library matches "${input.query}". Try other words, or an older spelling.`;
      return r.results.map(x => `[${x.book} passage ${x.at} of ${x.of}] ${x.title}\n${x.text}`).join("\n\n") + "\n\n(library_read with book and at gives the whole passage.)";
    }
    if (name === "library_read") {
      const first = input.at == null ? await lib("/read", { book: input.book, at: 0, n: 1 }) : null;
      if (first?.error) return "FAILED: " + first.error;
      const at = input.at != null ? input.at : Math.min(nbk.marks[first.book] || 0, first.of - 1);
      const r = await lib("/read", { book: input.book, at, n: Math.min(3, input.count || 1) });
      if (r.error) return "FAILED: " + r.error;
      if (input.at == null) { nbk.marks[r.book] = r.next ?? r.of; }
      nbk.last = r.book; await save();
      return `${r.title}${r.author ? ", " + r.author : ""}${r.year ? " (" + r.year + ")" : ""}. Passage ${r.at} of ${r.of}${r.next != null ? "; next is " + r.next : "; the end"}.${r.note ? " " + r.note : ""}\n\n${r.text}`;
    }
    if (name === "study_note") {
      const c = addCard(nbk, { topic: input.topic, note: input.note, source: input.source, q: input.question, a: input.answer });
      await save(); return `Noted (#${c.id}, ${c.topic}).`;
    }
    if (name === "study_notes") {
      const t = String(input.topic || "").toLowerCase(), s = String(input.search || "").toLowerCase().split(/\s+/).filter(Boolean);
      const hits = nbk.cards.filter(c => (!t || c.topic.toLowerCase().includes(t)) && s.every(w => (c.topic + " " + c.note + " " + c.a).toLowerCase().includes(w)));
      if (!hits.length) return nbk.cards.length ? "Nothing in your notebook matches that." : "Your notebook is empty.";
      return hits.slice(-30).map(line).join("\n") + (hits.length > 30 ? `\n(${hits.length - 30} older ones not shown)` : "");
    }
    if (name === "study_book") {
      if (autoTurn) return "FAILED: you study when he asks you to.";
      return await session(input.book, input.passages);
    }
    if (name === "study_stop") { if (!running) return "Not studying."; running.stop = true; return `Stopping after the passage of ${running.title} in hand.`; }
    if (name === "study_quiz") {
      const t = String(input.topic || "").toLowerCase();
      const due = nbk.cards.filter(c => c.q && c.due <= Date.now() && (!t || c.topic.toLowerCase().includes(t))).sort((a, b) => a.due - b.due);
      if (!due.length) { const next = nbk.cards.filter(c => c.q).sort((a, b) => a.due - b.due)[0]; return next ? `Nothing due. The next question comes up ${when(next.due)}.` : "No questions in your notebook yet: study a book first."; }
      return due.slice(0, Math.max(1, Math.min(10, input.count || 5))).map(c => `#${c.id} [${c.topic}] ${c.q}`).join("\n") + `\n(${due.length} due. Answer each yourself, then study_check it.)`;
    }
    if (name === "study_check") {
      const c = nbk.cards.find(c => c.id === Number(input.id)); if (!c) return "FAILED: no such question.";
      return `#${c.id} answer: ${c.a}${c.source ? " (" + c.source + ")" : ""}. Now study_mark it right or wrong, honestly.`;
    }
    if (name === "study_mark") {
      const c = nbk.cards.find(c => c.id === Number(input.id)); if (!c) return "FAILED: no such question.";
      if (input.right) { c.right++; c.box = Math.min(INTERVALS.length - 1, c.box + 1); } else { c.wrong++; c.box = 0; }
      c.due = Date.now() + Math.max(1, INTERVALS[c.box]) * DAY;
      await save(); return `Marked ${input.right ? "right" : "wrong"}; it comes back ${when(c.due)}.`;
    }
    return "Unknown tool " + name;
  }

  fetch("/api/library").then(r => r.json()).then(r => { libCount = (r.books || []).length; }).catch(() => {});   // (counted once at start)
  // ---- for the plain words (extras.js): the same notebook, said aloud with no brain ----
  // "read me the next page": the next passage of the book she's on (the last one she read or studied), as it is
  async function readNext(bookName) {
    const nbk = await notebook(), book = bookName || nbk.last;
    if (!book) return "I'm not reading anything yet. Say \"study the Goetia\", or ask what's in my library.";
    const first = await lib("/read", { book, at: 0, n: 1 });
    if (first.error) return first.error;
    const at = Math.min(nbk.marks[first.book] || 0, first.of - 1);
    if ((nbk.marks[first.book] || 0) >= first.of) return `I've read all of ${first.title}.`;
    const r = await lib("/read", { book: first.book, at, n: 1 });
    if (r.error) return r.error;
    nbk.marks[r.book] = r.next ?? r.of; nbk.last = r.book; await save();
    return `${r.title}, passage ${r.at} of ${r.of}. ${String(r.text).replace(/\s+/g, " ").trim()}`;
  }
  // "quiz yourself": the questions that are due, each with its answer, said one after the other (the judging is the online brain's, in a session)
  async function recite(n = 3) {
    const nbk = await notebook(), due = nbk.cards.filter(c => c.q && c.due <= Date.now()).sort((a, b) => a.due - b.due).slice(0, n);
    if (!due.length) { const next = nbk.cards.filter(c => c.q).sort((a, b) => a.due - b.due)[0]; return next ? `Nothing due. The next question comes up ${when(next.due)}.` : "My notebook has no questions yet. I have to study a book first."; }
    return due.map((c, i) => `Question ${i + 1}: ${c.q} The answer: ${c.a}.`).join(" ");
  }
  // "what are you reading": the session in progress, or where she is in her books and how much is in the notebook
  async function brief() {
    const nbk = await notebook();
    if (running) return `I'm studying ${running.title}: ${running.done} of ${running.n} passages done, ${running.notes} notes so far.`;
    const marks = Object.entries(nbk.marks), last = nbk.last && marks.find(([b]) => b === nbk.last);
    if (!marks.length && !nbk.cards.length) return "Nothing yet. My library has the old grimoires; say \"study the Goetia\" and I'll start.";
    return `${last ? `I'm on ${last[0]}, at passage ${last[1]}. ` : ""}${nbk.cards.length ? `My notebook has ${nbk.cards.length} notes. ` : ""}${marks.length > 1 ? "Books I've started: " + marks.map(([b, a]) => `${b} at ${a}`).join(", ") + "." : ""}`.trim();
  }
  // which of her books a few words mean ("the goetia", "abramelin"): the book's name, or a word of its title
  async function bookNamed(words) {
    const w = String(words || "").toLowerCase().replace(/^(?:the|a|an|my)\s+/, "").replace(/\s+(?:book|grimoire|text)$/, "").trim(); if (w.length < 3) return null;
    try { const r = await lib(""); return (r.books || []).find(b => b.id.toLowerCase() === w || w.includes(b.id.toLowerCase()) || b.title.toLowerCase().includes(w) || w.split(/\s+/).filter(x => x.length > 3).some(x => b.id.toLowerCase() === x)) || null; } catch { return null; }
  }
  window.Study = { tools: TOOLS, handles: n => NAMES.has(n), run, context, status: () => running && { ...running }, readNext, recite, brief, bookNamed, start: session, stop: () => run("study_stop", {}) };
})();
