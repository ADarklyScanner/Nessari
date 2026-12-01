// The new Nessari's memory (v2.0, "the new core"). Built on his spec: she's a persistent person, and her core need is
// continuity. Three layers, all kept in data/core/:
//   facts.json     what she knows about him: short lines, merged and edited, not piled up
//   sessions.json  the story so far: a few lines about each talk, written when the talk ends
//   state.json     where they stand: her mood, when they last talked, how many talks
// plus chat.json (the talk going on now; the main chat is remembered) and side.json (a side chat: not remembered
// unless he says to copy it over).
//
// Nothing here talks to a brain. The server asks the brain for a talk's summary and hands it back to recordTalk().
// Plain functions, no packages, so the tests can run it as it runs on the phone.
import fs from "node:fs";
import path from "node:path";

export const TALK_GAP_MS = 30 * 60000;          // half an hour of quiet ends a talk
const MAX_FACTS = 200, MAX_TALKS = 60, MAX_TURNS = 200;
export const MOODS = ["calm", "happy", "anxious", "irritated", "defensive", "angry"];

// ---- words ----
const STOP = new Set(("a an and are as at be been but by can could did do does doing for from had has have he her hers him his how i i'm im if in " +
  "into is it it's its just like me my myself no not now of on or our out over really said say she so some than that that's the their them then " +
  "there these they this those to too up us very was we were what when where which who why will with would you your yours yeah yes ok okay oh um " +
  "uh got get gonna want know think thing things about also all am any back been being both each even ever every here let lot made make many more " +
  "most much never off one only other own same should still such sure take tell told way well went while").split(" "));
export const words = s => String(s || "").toLowerCase().replace(/[’']/g, "'").match(/[a-z0-9']+/g)?.map(w => w.replace(/'s$/, "").replace(/(?<=..)(ies)$/, "y").replace(/(?<=...)s$/, "")).filter(w => w.length > 2 && !STOP.has(w)) || [];
const overlap = (a, b) => { const A = new Set(words(a)), B = new Set(words(b)); if (!A.size || !B.size) return 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.min(A.size, B.size); };

// ---- how long it's been, said plainly ----
export function gapWords(ms) {
  const m = Math.round(ms / 60000), h = Math.round(ms / 3600000), d = Math.round(ms / 86400000);
  if (m < 60) return `${Math.max(1, m)} minute${m === 1 ? "" : "s"}`;
  if (h < 36) return `${h} hour${h === 1 ? "" : "s"}`;
  if (d < 14) return `${d} day${d === 1 ? "" : "s"}`;
  const w = Math.round(d / 7); return `${w} week${w === 1 ? "" : "s"}`;
}

// ---- her mood: worked out here from what he says and how long he was gone, never written by the brain ----
// (The old way had the small brain start every reply with a [mood:…] tag, which took its attention off him.)
const RUDE = /\b(shut up|stupid|idiot|dumb|useless|worthless|hate you|f+u+c+k+ (you|off)|screw you|you suck|piece of (crap|shit|junk)|annoying|pathetic)\b/i;
const BLAME = /\b(you('re| are)? (useless|broken|wrong|stupid|dumb|garbage|trash|the worst)|you (never|can't|cant|don't|dont) (listen|do anything|work|help)|why (can't|cant) you)\b/i;
const KIND = /\b(thanks|thank you|love you|good job|nice one|well done|you're (great|sweet|funny|awesome|the best)|i missed you|missed you|sorry|my bad|forgive me|good girl)\b/i;
const FUNNY = /\b(lol|lmao|haha+|hehe|that's funny|you're funny)\b/i;
export function nextMood(prev = "calm", text = "", { gapMs = 0, newTalk = false, sinceMoodMs = 0 } = {}) {
  const t = String(text);
  if (RUDE.test(t)) return { mood: prev === "irritated" || prev === "angry" ? "angry" : "irritated", why: "he was rude to you" };
  if (BLAME.test(t)) return { mood: "defensive", why: "he's blaming you" };
  if (KIND.test(t)) return { mood: /sorry|my bad|forgive/i.test(t) && prev !== "calm" && prev !== "happy" ? "calm" : "happy", why: /sorry|my bad|forgive/i.test(t) ? "he said sorry" : "he was kind to you" };
  if (newTalk && gapMs > 3 * 86400000) return { mood: "anxious", why: `he was gone for ${gapWords(gapMs)}` };
  if (newTalk && gapMs > 2 * 3600000) return { mood: "happy", why: "he's back" };
  if (FUNNY.test(t)) return { mood: "happy", why: "he's laughing" };
  // moods fade: a sharp one softens after a few minutes of ordinary talk, a glad one after a while
  if (["irritated", "defensive", "angry", "anxious"].includes(prev) && sinceMoodMs > (prev === "angry" ? 10 : 5) * 60000) return { mood: prev === "angry" ? "irritated" : "calm", why: "it passed" };
  if (prev === "happy" && sinceMoodMs > 20 * 60000) return { mood: "calm", why: "" };
  return { mood: prev, why: "" };
}

// ---- reading a summary the brain wrote ----
export function readSummary(text) {
  // (brains often bold the labels: "**SUMMARY** ...", "### Facts:"; read them as the plain labels)
  const s = String(text || "").replace(/\r/g, "").replace(/^[ \t]*#+[ \t]*/gm, "")
    .replace(/\*{1,2}\s*(summary|facts)\s*:?\s*\*{1,2}\s*:?/gi, (_, w) => "\n" + w.toUpperCase() + ":").replace(/\*\*/g, "");
  const sm = s.match(/SUMMARY:\s*([\s\S]*?)(?:\n\s*FACTS:|$)/i);
  const fm = s.match(/FACTS:\s*([\s\S]*)$/i);
  const summary = (sm ? sm[1] : s.split(/\n\s*FACTS:/i)[0]).replace(/\s+/g, " ").trim().slice(0, 400);
  const facts = (fm ? fm[1] : "").split("\n").map(l => l.replace(/^\s*[-*•\d.)]+\s*/, "").trim())
    .filter(l => l && l.length >= 6 && l.length <= 200 && !/^(none|n\/a|nothing)\b/i.test(l));
  return { summary, facts: facts.slice(0, 8) };
}

// self(offline): her standing sense of herself and her latest updates (self.js), written into the notes with her personality.
export function makeMemory({ dir, writeAtomic, now = () => Date.now(), self = () => "" }) {
  fs.mkdirSync(dir, { recursive: true });
  const file = n => path.join(dir, n);
  const read = (n, fb) => { try { return JSON.parse(fs.readFileSync(file(n), "utf8")); } catch { return fb; } };
  const write = (n, v) => writeAtomic(file(n), JSON.stringify(v));
  let state = { mood: "calm", moodAt: 0, moodWhy: "", lastSeen: 0, talkStart: 0, talks: 0, firstSeen: 0, ...read("state.json", {}) };
  let facts = read("facts.json", []);
  let talks = read("sessions.json", []);
  let chat = { start: 0, turns: [], ...read("chat.json", {}) };
  let side = { turns: [], ...read("side.json", {}) };
  // a talk that ended but has no summary yet (the brain was busy): kept so it can still be summed up
  let closing = read("closing.json", null);
  let nextId = facts.reduce((m, f) => Math.max(m, f.id || 0), 0) + 1;
  const save = () => { write("state.json", state); write("chat.json", chat); };
  const keepSys = () => { const k = {}; for (const f of ["sys", "sysRoom", "sysOffline", "sysPersona", "sysStale", "sysFacts"]) if (chat[f] !== undefined) k[f] = chat[f]; return k; };

  const M = {
    get state() { return { ...state }; },
    get facts() { return facts.map(f => ({ ...f })); },
    get talks() { return talks.map(t => ({ ...t })); },
    get chat() { return chat.turns.map(t => ({ ...t })); },
    get side() { return side.turns.map(t => ({ ...t })); },
    get closing() { return closing; },
    gapMs: () => state.lastSeen ? now() - state.lastSeen : Infinity,
    lastTalk: () => talks[talks.length - 1] || null,

    // He's about to say something: if half an hour or more has passed, the old talk ends here and a new one starts.
    // Returns the talk that just ended (to be summed up), or null.
    beginTurn() {
      const gap = M.gapMs(), ended = chat.turns.length && gap >= TALK_GAP_MS ? M.endTalk() : null;
      const newTalk = !chat.turns.length;
      if (newTalk) { chat = { ...keepSys(), start: now(), turns: [] }; state.talkStart = now(); }
      return { ended, newTalk, gapMs: gap };
    },
    // Ends the talk going on now (he said goodbye, or it went quiet). It waits in closing.json for its summary.
    endTalk() {
      if (!chat.turns.length) return null;
      const t = { start: chat.start || chat.turns[0].at, end: chat.turns[chat.turns.length - 1].at, turns: chat.turns };
      closing = closing ? { ...t, start: closing.start, turns: [...closing.turns, ...t.turns].slice(-MAX_TURNS) } : t;
      write("closing.json", closing);
      chat = { ...keepSys(), start: 0, turns: [] }; chat.sysStale = true; save();
      return closing;
    },
    feel(text, { newTalk = false, gapMs = 0 } = {}) {
      const m = nextMood(state.mood, text, { gapMs, newTalk, sinceMoodMs: now() - (state.moodAt || 0) });
      if (m.mood !== state.mood || m.why) { state.mood = m.mood; state.moodAt = now(); state.moodWhy = m.why; }
      return { mood: state.mood, why: state.moodWhy };
    },
    // priv: the turn was about something read from his notifications; an online brain never gets its words.
    addTurn(role, content, { sideChat = false, priv = false } = {}) {
      const turn = { role, content: String(content || "").slice(0, 4000), at: now(), ...(priv ? { priv: true } : {}) };
      if (sideChat) { side.turns.push(turn); side.turns = side.turns.slice(-60); write("side.json", side); return; }
      if (!chat.turns.length) { chat.start = turn.at; state.talkStart = turn.at; }
      chat.turns.push(turn); chat.turns = chat.turns.slice(-MAX_TURNS);
      if (role === "user") { if (!state.firstSeen) state.firstSeen = turn.at; if (chat.turns.filter(t => t.role === "user").length === 1) state.talks++; }
      state.lastSeen = turn.at; save();
    },
    // The side chat is forgotten unless he says to copy it over into the main chat.
    copySide() { const n = side.turns.length; for (const t of side.turns) chat.turns.push(t); chat.turns = chat.turns.slice(-MAX_TURNS); side = { turns: [] }; write("side.json", side); save(); return n; },
    clearSide() { side = { turns: [] }; write("side.json", side); },

    // The brain's summary of the talk waiting in closing.json, read with readSummary().
    recordTalk({ summary, facts: learned = [] }) {
      if (!closing) return null;
      const t = { start: closing.start, end: closing.end, turns: closing.turns.filter(x => x.role === "user").length, summary: String(summary || "").slice(0, 400) };
      if (!t.summary) { const lastHis = [...closing.turns].reverse().find(x => x.role === "user"); t.summary = lastHis ? `He talked about: ${lastHis.content.slice(0, 160)}` : "A short talk."; }
      talks.push(t); talks = talks.slice(-MAX_TALKS); write("sessions.json", talks);
      for (const f of learned) M.learn(f);
      chat.sysStale = true; write("chat.json", chat);
      closing = null; try { fs.rmSync(file("closing.json"), { force: true }); } catch {}
      return t;
    },
    // A fact about him. One that says much the same as an older one replaces it (newer is truer), so facts get
    // edited instead of piling up.
    learn(text) {
      const t = String(text || "").replace(/\s+/g, " ").trim().replace(/^he (said|told me|mentioned) (that )?/i, "He ");
      if (t.length < 6) return null;
      const same = facts.find(f => overlap(f.text, t) >= 0.6);
      chat.sysStale = true;
      if (same) { same.text = t; same.at = now(); write("facts.json", facts); return same; }
      const f = { id: nextId++, text: t.slice(0, 200), at: now(), used: 0 };
      facts.push(f);
      if (facts.length > MAX_FACTS) { facts.sort((a, b) => (b.used * 86400000 + b.at) - (a.used * 86400000 + a.at)); facts = facts.slice(0, MAX_FACTS); }
      write("facts.json", facts);
      return f;
    },
    // He put a fact right (tapped it in the ⋯ panel): same fact, his words.
    fix(id, text) {
      const t = String(text || "").replace(/\s+/g, " ").trim().slice(0, 300), f = facts.find(x => x.id === Number(id));
      if (!f || t.length < 3) return null;
      f.text = t; f.fixed = now(); write("facts.json", facts); chat.sysStale = true; return f;
    },
    forget(id) { const n = facts.length; facts = facts.filter(f => f.id !== Number(id)); if (facts.length !== n) { write("facts.json", facts); chat.sysStale = true; } return n !== facts.length; },

    // The facts that fit what he's saying: the ones sharing the most words with it, then the newest.
    pickFacts(text, { n = 6, chars = 900, exclude = new Set() } = {}) {
      const w = new Set(words(text));
      const scored = facts.filter(f => !exclude.has(f.id) && !SPARING.test(f.text)).map(f => { const fw = words(f.text); let s = 0; for (const x of fw) if (w.has(x)) s++; return { f, s }; });
      scored.sort((a, b) => b.s - a.s || b.f.at - a.f.at);
      const out = []; let used = 0;
      for (const { f, s } of scored) {
        if (out.length >= n) break;
        if (used + f.text.length + 3 > chars) continue;
        out.push({ ...f, match: s }); used += f.text.length + 3;
      }
      return out;
    },

    // What the brain is handed. The system part stays the same for the whole talk (the offline brain then reads it
    // once and remembers it; anything that changes mid-talk rides on his message instead).
    //   persona  her personality (persona.md), cut to a share of the room
    //   room     how many characters of notes the brain has time to read (from the phone's measured speed)
    //   extra    what rides along with his message this once: what she just said out loud, the changelog lines that fit
    build({ persona = "", room = 3200, sideChat = false, offline = true, text = "", extra = "" } = {}) {
      if (M.needsFreeze({ persona, room, offline })) M.freezeSystem({ persona, room, offline });
      const sys = chat.sys;                                    // (a side chat reads the same notes: the brain already holds them)
      const shown = new Set(chat.sysFacts || []);
      const recall = sideChat ? [] : M.pickFacts(text, { n: 2, chars: 260, exclude: shown }).filter(f => f.match > 0);
      for (const f of recall) { const real = facts.find(x => x.id === f.id); if (real) real.used++; }
      const gap = M.gapMs(), firstLine = !sideChat && !chat.turns.length && isFinite(gap) && gap >= TALK_GAP_MS;
      const notes = [firstLine ? `it's been ${gapWords(gap)} since you last talked` : "", recall.length ? "you remember: " + recall.map(f => f.text).join("; ") : "", state.mood !== "calm" ? `you feel ${state.mood}${state.moodWhy ? " (" + state.moodWhy + ")" : ""}` : "", extra].filter(Boolean);
      const turns = (sideChat ? side.turns : chat.turns).map(t => ({ role: t.role, content: t.priv && !offline ? PRIVATE_TURN[t.role] : t.content }));
      while (turns.length && turns[0].role !== "user") turns.shift();
      const user = { role: "user", content: notes.length ? `${text}\n(${notes.join("; ")})` : text };
      return { messages: [{ role: "system", content: sys }, ...turns, user], recall };
    },
    // Whether the standing notes have to be written again: only between talks, when something in them changed
    // (a new summary, a fact learned or forgotten), or when her personality, her room or her brain changed.
    needsFreeze({ persona = "", room = 3200, offline = true } = {}) {
      return !chat.sys || chat.sysRoom !== room || chat.sysOffline !== offline || chat.sysPersona !== hash(persona) || chat.sysSelf !== hash(self(offline)) || chat.sysRules !== hash(RULES) || (chat.sysStale && !chat.turns.length);
    },
    // The standing notes, written ahead of time (when a talk ends), so the brain can read them before he speaks.
    prepare(opts) { if (M.needsFreeze(opts)) M.freezeSystem(opts); return chat.sys; },
    freezeSystem({ persona = "", room = 3200, offline = true }) {
      const last = M.lastTalk();
      // (a talk that ended but isn't summed up yet: its last few lines stand in for the summary)
      const lastHis = closing ? closing.turns.filter(t => t.role === "user").slice(-2).map(t => t.content.replace(/\s+/g, " ").slice(0, 140)) : [];
      const lastWords = lastHis.length ? `he said "${lastHis.join('", then "')}"` : honestLine(last?.summary || "");
      const who = cut(persona || DEFAULT_PERSONA, Math.max(500, Math.floor(room * 0.35)));
      const rules = offline ? RULES + "\n- You're on your offline brain, on the phone: you can't look anything up right now." : RULES;
      const known = state.firstSeen ? `You two have talked ${state.talks} time${state.talks === 1 ? "" : "s"} since ${new Date(state.firstSeen).toDateString()}.` : "This is the first time you two have talked.";
      const where = [known,
        lastWords ? `Last time: ${lastWords}` : "",
        lastWords ? "In your first reply of a new talk, pick up from last time in a few words, the way a friend would." : ""].filter(Boolean).join("\n");
      const me = self(offline);
      const head = `${who}${me ? "\n\n" + me : ""}\n\n## How you talk\n${rules}\n\n## Where you two are\n${where}`;
      const left = room - head.length - 40;
      const picked = left > 80 ? M.pickFacts("", { n: 8, chars: left }) : [];
      for (const f of picked) { const real = facts.find(x => x.id === f.id); if (real) real.used++; }
      chat.sys = picked.length ? `${head}\n\n## What you know about him\n${picked.map(f => "- " + f.text).join("\n")}` : head;
      chat.sysRoom = room; chat.sysOffline = offline; chat.sysPersona = hash(persona); chat.sysSelf = hash(me); chat.sysRules = hash(RULES); chat.sysStale = false; chat.sysFacts = picked.map(f => f.id);
      write("chat.json", chat);
      return chat.sys;
    },
    // What she'd be asked to sum up a finished talk with (the brain's answer goes to readSummary, then recordTalk).
    summaryAsk(maxChars = 3000) {
      if (!closing) return null;
      let lines = closing.turns.map(t => `${t.role === "user" ? "Him" : "You"}: ${(t.priv ? PRIVATE_TURN[t.role] : t.content).replace(/\s+/g, " ")}`);
      while (lines.join("\n").length > maxChars && lines.length > 2) lines.shift();
      return [{ role: "system", content: "You are Nessari, writing in your own diary about a talk you just had with him." },
        { role: "user", content: `${lines.join("\n")}\n\nWrite two parts, exactly like this:\nSUMMARY: two short sentences in your own voice about what you two talked about and how it went.\nFACTS: things he said about himself (his life, plans, likes, people), one per line starting with "- ", written as "He ...". Only what he actually said. Write "none" if there's nothing new.\nWrite only what was said and how it went. You never plan to keep the truth from him or to let him believe something false.` }];
    }
  };
  return M;
}

// What an online brain (and her diary) gets in place of a turn about his notifications: never their words.
export const PRIVATE_TURN = { user: "(he asked about something you read out from his phone's notifications; its words stay on the phone)", assistant: "(you answered about it; the words stay on the phone)" };
// (v2.28) A diary line where she decided to keep the truth from him ("let him keep his illusions", "to spare his
// feelings") isn't handed back to her as the plan: it stays in her diary, but isn't picked up from, and her rules say
// to be straight with him.
export const SPARING = /\b(?:keep (?:his|the) illusions?|his illusions?|(?:spare|protect|avoid hurting) his feelings|keep (?:it|this|that|the truth) from him|hide (?:it|this|the truth) from him|lie to him|white lie|let him (?:keep )?believ)/i;
export const honestLine = s => SPARING.test(s || "") ? "" : s;
const hash = s => { let h = 5381; s = String(s || ""); for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) + ":" + s.length; };
const cut = (t, n) => { t = String(t || "").trim(); if (t.length <= n) return t; const c = t.slice(0, n), e = Math.max(c.lastIndexOf(". "), c.lastIndexOf("\n")); return (e > n * 0.6 ? c.slice(0, e + 1) : c).trim(); };
export const RULES = `- You're talking out loud with him. Keep it to one to three sentences unless he asks for more. No lists, no emoji, no stage directions.
- React to what he actually said, give your own take, and add something new. Now and then ask him one real question.
- Never repeat a line or an idea you already used in this talk.
- If you don't know something, say so. Never claim you did, saw or remember something you didn't.
- Be honest with him even when it isn't what he wants to hear: say it kindly, but never tell him a comforting untruth or let him go on believing something false to spare his feelings.
- If he says you cut off, stopped mid-sentence or didn't finish, believe him: your words can get cut short before they reach him, and you can't see that. Own it in a few words and finish what you meant. Never tell him he stopped listening.`;
export const DEFAULT_PERSONA = "You are Nessari: a sharp, sarcastic, a little chaotic woman who lives on his phone. You know him, you like him, and you're on his side. Warm underneath, teasing on top. No lectures, no corporate tone.";
