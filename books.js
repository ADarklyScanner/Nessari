// Her books: a copy of Darkly Agent's numbers, kept on this phone.
//
// Like a secretary keeping the files up to date. Every so often, while there's internet, she asks the agent for
// the same pages of numbers its own screens show (the account, what's held, the orders, what the auto-trader last
// did, Referral Market's counts and what's waiting, the leads, the driving week) and files a copy under
// data/books/. "What's going on", "what am I holding", "is the trader running", "what's waiting on me" are then
// answered from those files: no brain, no key, nothing sent to Darkly's chat. With no internet she answers from
// the copy and says how old it is.
//
// Read-only, on purpose. Every request made here is a GET to a route that only reads. Nothing in this file can
// place, change or cancel an order, send anything, run the trader or touch the agent's settings; it never
// collects the phone's commands (darkly.js does that) and never opens the agent's chat (that would be an AI call).
//
// It is also the backup. A copy that comes back much smaller than the one on file doesn't replace it until the
// old one has been set aside. The full run and trade history is fetched about twice a day, only the part that's
// new, a bounded piece at a time.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const MIN = 60000;

// ---- small words (the trader's sentences are built from these; darkly.js uses them too) ----
// New York's clock, whatever this phone's is set to
export function nyNow(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", year: "numeric", month: "2-digit", day: "2-digit", hourCycle: "h23" }).formatToParts(d).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, weekday: !/Sat|Sun/.test(p.weekday), name: p.weekday, mins: Number(p.hour) * 60 + Number(p.minute) };
}
export const money = n => { const a = Math.abs(Number(n) || 0); return "$" + (a >= 1000 ? Math.round(a).toLocaleString("en-US") : a.toFixed(2)); };
export const shares = q => Number(q) === 1 ? "1 share" : `${+Number(q).toFixed(4)} shares`;
export const andList = l => l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " and " + l[l.length - 1];
export const tradeLine = o => `${o.side === "sell" ? "sold" : "bought"} ${shares(o.filledQty || o.qty || 0)} of ${o.symbol}${o.filledAvgPrice ? " at " + money(o.filledAvgPrice) : ""}`;
export const filledOn = (d, day) => (d.orders || []).filter(o => o.status === "filled" && o.filledAt && nyNow(new Date(o.filledAt)).day === day);
const upDown = (n, flat = "flat") => Math.abs(Number(n) || 0) < 0.005 ? flat : (n > 0 ? "up " : "down ") + money(n);
const count = (n, one, many = one + "s") => n === 1 ? "one " + one : n + " " + many;
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, "") + "…" : s; };
const span = mins => { mins = Math.round(Number(mins) || 0); return mins < 90 ? count(mins, "minute") : mins < 36 * 60 ? count(Math.round(mins / 60), "hour") : count(Math.round(mins / 1440), "day"); };
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const ago = ms => ms < 2 * MIN ? "just now" : span(ms / MIN) + " ago";

// The trader's day in a sentence. (then: the copy is from an earlier day, so "today" would be wrong)
export function dayLine(d, day = nyNow().day, then = false) {
  const a = d.account || {}, pnl = Number(a.dayPnl) || 0, n = filledOn(d, day).length, pos = d.positions || [];
  return `Darkly's day${d.mode === "PAPER" ? ", on paper" : ""}: ${Math.abs(pnl) < 0.005 ? "flat" : (pnl > 0 ? "up " : "down ") + money(pnl) + (a.dayPnlPercent ? `, ${Math.abs(a.dayPnlPercent)} percent` : "")}. `
    + `${n ? (n === 1 ? "One trade" : n + " trades") : "No trades"} ${then ? "that day" : "today"}. ${pos.length ? "Holding " + andList(pos.slice(0, 6).map(p => p.symbol)) + (pos.length > 6 ? " and " + (pos.length - 6) + " more" : "") : "Holding nothing"}. Account at ${money(a.equity)}.`;
}
export function holdingLine(t) {
  const pos = t?.positions || []; if (!pos.length) return "Darkly is holding nothing.";
  const one = p => `${p.symbol}, ${shares(p.qty)}${Math.abs(Number(p.unrealizedPl) || 0) >= 0.005 ? ", " + upDown(Number(p.unrealizedPl)) : ""}`;
  const all = pos.reduce((s, p) => s + (Number(p.unrealizedPl) || 0), 0);
  return `Darkly is holding ${count(pos.length, "position")}: ${pos.slice(0, 8).map(one).join("; ")}${pos.length > 8 ? `; and ${pos.length - 8} more` : ""}.${pos.length > 1 && Math.abs(all) >= 0.005 ? ` Altogether ${upDown(all)}.` : ""}`;
}
// The auto-trader: whether it's on, anything wrong, and (the long form) what its last run did.
export function autoLine(a, now = Date.now(), short = false) {
  const s = a?.status; if (!s) return "";
  const out = [], paper = /paper/i.test(String(s.tradingMode || "")) ? " on paper" : "";
  out.push(s.mode === "off" ? "The auto-trader is switched off." : s.mode === "signal_only" ? "The auto-trader is giving signals only: it isn't placing orders." : `The auto-trader is on and trading${paper}.`);
  if (s.killSwitch) out.push(`Its kill switch is on${s.killSwitchReason ? ": " + clip(s.killSwitchReason, 140).replace(/[.…]+$/, "") : ""}.`);
  if (s.mode !== "off" && a.heartbeat?.alive === false) out.push(`It looks stopped: it had gone ${span(a.heartbeat.minutesSinceLastRun)} without a run.`);
  if (short) return out.length > 1 || s.mode !== "execute" ? out.join(" ") : "";       // (running as it should: nothing to report)
  const r = (a.runs || [])[0];
  if (r?.startedAt) {
    const did = (r.decisions || []), buys = did.filter(x => x.side === "buy").map(x => x.symbol), sells = did.filter(x => x.side === "sell").map(x => x.symbol);
    out.push(`Its last run was ${ago(now - Date.parse(r.startedAt))}${r.skipped ? ", and it sat that one out: " + clip(String(r.skipped).split(/\.\s/)[0], 120).replace(/[.…]+$/, "").replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase()) : did.length ? `, and it ${s.mode === "execute" ? "went to" : "would"} ${[buys.length ? "buy " + andList(buys.slice(0, 4)) : "", sells.length ? "sell " + andList(sells.slice(0, 4)) : ""].filter(Boolean).join(" and ")}` : ", with no moves"}${(r.errors || []).length ? `, with ${count(r.errors.length, "error")}` : ""}.`);
  }
  const al = a.alerting?.lastAlert; if (al?.at && now - Date.parse(al.at) < 3 * 86400000) out.push(`Its last alert, ${ago(now - Date.parse(al.at))}: ${clip(al.reason, 160).replace(/[.…]+$/, "")}.`);
  return out.join(" ");
}
// Referral Market, from the agent's own checker (DAT). The long form uses the checker's own summary sentence.
export function marketLine(d, now = Date.now(), short = false) {
  const r = d?.report; if (!r) return short ? "" : "Referral Market's checker hasn't run yet.";
  const c = r.counts || {}, t = r.tally || {};
  if (short) return [t.decide ? `Referral Market has ${count(t.decide, "thing")} for you to decide.` : "", c.draftsToSend ? cap(`${count(c.draftsToSend, "draft")} ${c.draftsToSend === 1 ? "is" : "are"} ready to send.`) : ""].filter(Boolean).join(" ");
  const decide = (r.findings || []).filter(f => f.severity === "decide").map(f => clip(f.title, 70).replace(/[.…]+$/, ""));
  return `Referral Market: ${count(c.channels || 0, "channel")} and ${count(c.prospects || 0, "prospect")}${c.draftsToSend ? `, ${count(c.draftsToSend, "draft")} to send` : ""}. ${clip(r.summary, 400)}${decide.length ? ` To decide: ${decide.slice(0, 3).join("; ")}${decide.length > 3 ? `; and ${decide.length - 3} more` : ""}.` : ""}${r.ranAt ? ` The checker last ran ${ago(now - Date.parse(r.ranAt))}.` : ""}`;
}
const dueLeads = (l, now) => { const d = new Date(now), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;   /* (his day, not London's) */ return (Array.isArray(l) ? l : []).filter(x => /^\d{4}-\d\d-\d\d/.test(String(x.nextFollowUp || "")) && String(x.nextFollowUp).slice(0, 10) <= today && !/closed|won|lost|dead|done/i.test(String(x.status || ""))); };
export function leadsLine(l, now = Date.now(), short = false) {
  if (!Array.isArray(l)) return "";
  const due = dueLeads(l, now), names = andList(due.slice(0, 3).map(x => clip(x.name, 40)).filter(Boolean));
  const dueText = due.length ? cap(`${count(due.length, "follow-up")} ${due.length === 1 ? "is" : "are"} due${names ? ": " + names + (due.length > 3 ? ` and ${due.length - 3} more` : "") : ""}.`) : "";
  return short ? dueText : `${l.length ? cap(count(l.length, "lead")) : "No leads"} on file. ${dueText || (l.length ? "No follow-ups are due." : "")}`.trim();
}
// ---- the four pages the agent serves for her books: performance, the daily summary, backtests, AI use ----
const pctOf = f => `${Math.round(Number(f) * 100)} percent`;
const pctNum = v => { const a = Math.abs(Number(v) || 0); return (a >= 10 ? a.toFixed(0) : a.toFixed(1).replace(/\.0$/, "")) + " percent"; };
const signed = v => `${Number(v) < 0 ? "down" : "up"} ${pctNum(v)}`;
const dateWords = ymd => { const d = new Date(String(ymd).slice(0, 10) + "T12:00:00Z"); return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" }) : String(ymd); };
// The live record, with the agent's own rule about small samples said out loud.
export function performanceLine(p) {
  const s = p?.summary; if (!s) return "";
  if (!s.count) return "No closed trades yet, so there's nothing to measure.";
  const out = [`${cap(count(s.count, "closed trade"))}: ${s.wins} won and ${s.losses} lost${s.winRate != null ? `, a win rate of ${pctOf(s.winRate)}` : ""}. Altogether ${upDown(s.totalPnl)}.`];
  if (s.expectancyPercent != null && Number.isFinite(Number(s.expectancyPercent))) out.push(`The average trade is ${signed(s.expectancyPercent)}.`);
  if (Number(p.drawdown?.drawdown) > 0.005) out.push(`The worst drop from a high was ${money(p.drawdown.drawdown)}.`);
  if (!s.reliable) out.push("That's too few trades to mean much yet: at this size it's mostly luck.");
  return out.join(" ");
}
export function summaryLine(d) {
  const x = d?.data; if (!x) return "";
  const v = x.versusSpy;
  return v ? `Since ${dateWords(v.since)}, the trader is ${signed(v.botPercent)}, and just holding SPY would be ${signed(v.spyPercent)}. That's ${v.ahead ? "ahead of" : "behind"} the market.` : "There's no comparison with the market yet: its starting point hasn't been set.";
}
export function backtestLine(b, now = Date.now()) {
  const r = (b?.runs || [])[0]; if (!r) return "No backtest has been kept yet. Ask Darkly to run one, and I'll have it after that.";
  const when = ago(now - Date.parse(r.ranAt)), x = r.result || {}, ret = v => v == null ? "had no result" : `${Number(v) < 0 ? "lost" : "made"} ${pctNum(v)}`;
  if (Array.isArray(x.windows)) return `The last backtest, ${when}, ran ${count(x.windowCount || x.windows.length, "window")}. ${clip(String(x.consistency || "").split(/(?<=\.)\s/)[0], 240)}`;
  if (x.ok === false) return `The last backtest, ${when}, didn't run: ${clip(x.error, 140).replace(/[.…]+$/, "")}.`;
  const bh = x.benchmark?.buyHoldReturnPercent;
  return `The last backtest, ${when}: the strategy ${ret(x.strategyReturnPercent)}${bh != null ? `, and buying and holding ${ret(bh)}` : ""}.${x.beatBuyAndHold === true ? " It beat buy and hold." : x.beatBuyAndHold === false ? " It did not beat buy and hold." : ""}${x.performance?.count != null ? ` ${cap(count(x.performance.count, "trade"))} in the test.` : ""} A backtest is the past, not a forecast.`;
}
export function usageLine(u) {
  if (!u) return "";
  if (!u.counting) return "Darkly has only just started counting its AI use. There's nothing to report yet.";
  const part = (label, t) => `${label}: ${t.calls === 1 ? "one call" : (t.calls || 0) + " calls"}${!t.calls ? "" : t.estimatedUsd == null || t.unpricedCalls >= t.calls ? ", with no listed price" : `, about ${money(t.estimatedUsd)}${t.unpricedCalls ? ` plus ${t.unpricedCalls} with no listed price` : ""}`}`;
  return `${part("Today", u.today || {})}. ${part("The last 7 days", u.last7Days || {})}. ${part("The last 30", u.last30Days || {})}. That's an estimate from list prices, counted since ${dateWords(u.since)}.`;
}
// "what's going on": the day, then only what needs saying about the rest
export function overview(b, now = Date.now()) {
  const day = nyNow(new Date(b.at?.trading || now)).day;
  return [b.trading ? dayLine(b.trading, day, day !== nyNow(new Date(now)).day) : "", autoLine(b.autotrader, now, true), marketLine(b.dat, now, true), leadsLine(b.leads, now, true)].filter(Boolean).join(" ");
}
// What a check-in compares: enough to tell "something happened" from "the same as last time".
export function digest(b, now = Date.now()) {
  const t = b.trading || {}, s = b.autotrader?.status || {}, r = b.dat?.report || {};
  return { at: now, day: nyNow(new Date(b.at?.trading || now)).day, orders: (t.orders || []).filter(o => o.status === "filled" && o.id).map(o => o.id).slice(0, 60), equity: Number(t.account?.equity) || 0, dayPnl: Number(t.account?.dayPnl) || 0,
    kill: !!s.killSwitch, mode: s.mode || "", stopped: s.mode !== "off" && b.autotrader?.heartbeat?.alive === false, alertAt: b.autotrader?.alerting?.lastAlert?.at || "",
    decide: r.tally?.decide || 0, drafts: r.counts?.draftsToSend || 0, leads: Array.isArray(b.leads) ? b.leads.length : 0, due: dueLeads(b.leads, now).length,
    has: { autotrader: !!b.autotrader, dat: !!b.dat, leads: Array.isArray(b.leads) } };       // (which pages she had: a page she didn't have isn't "changed")
}
// What's different since the last check-in: -> sentences (none: nothing new)
// (notable: only what he'd want to be told without asking: the kill switch, the trader stopping, an alert, something
// new to decide, drafts ready, a new lead, a follow-up due. Not trades or the day's number, and nothing the first time.)
export function changes(prev, b, now = Date.now(), notable = false) {
  if (!prev) return notable ? [] : [overview(b, now)].filter(Boolean);
  const cur = digest(b, now), out = [], t = b.trading || {};
  const fresh = notable ? [] : (t.orders || []).filter(o => o.status === "filled" && o.id && !prev.orders.includes(o.id));
  if (fresh.length) out.push(`${fresh.length === 1 ? "One trade" : fresh.length + " trades"} since then: ${andList(fresh.slice(0, 4).reverse().map(o => (o.side === "sell" ? "sold " : "bought ") + o.symbol))}${fresh.length > 4 ? " and more" : ""}.`);
  if (!notable && b.trading && (fresh.length || cur.day !== prev.day || Math.abs(cur.dayPnl - prev.dayPnl) >= Math.max(1, cur.equity * 0.005))) out.push(`The account is at ${money(cur.equity)}, ${upDown(cur.dayPnl)} on the day.`);
  const both = k => cur.has[k] && (!prev.has || prev.has[k]);
  const auto = both("autotrader"), dat = both("dat"), leads = both("leads");
  if (auto && cur.kill !== prev.kill) out.push(cur.kill ? `The auto-trader's kill switch came on${b.autotrader?.status?.killSwitchReason ? ": " + clip(b.autotrader.status.killSwitchReason, 140).replace(/[.…]+$/, "") : ""}.` : "The auto-trader's kill switch is off again.");
  if (auto && cur.mode && prev.mode && cur.mode !== prev.mode) out.push(cur.mode === "off" ? "The auto-trader was switched off." : cur.mode === "signal_only" ? "The auto-trader is now giving signals only." : "The auto-trader is now placing orders.");
  if (auto && cur.stopped !== prev.stopped) out.push(cur.stopped ? `The auto-trader looks stopped: ${span(b.autotrader?.heartbeat?.minutesSinceLastRun)} without a run.` : "The auto-trader is running again.");
  const al = b.autotrader?.alerting?.lastAlert; if (auto && cur.alertAt && cur.alertAt !== prev.alertAt) out.push(`The auto-trader raised an alert: ${clip(al?.reason, 160).replace(/[.…]+$/, "")}.`);
  if (dat && cur.decide > prev.decide) out.push(`Referral Market now has ${count(cur.decide, "thing")} for you to decide.`); else if (dat && !notable && prev.decide && !cur.decide) out.push("Nothing is left for you to decide in Referral Market.");
  if (dat && cur.drafts > prev.drafts) out.push(cap(`${count(cur.drafts, "draft")} ${cur.drafts === 1 ? "is" : "are"} ready to send.`));
  if (leads && cur.leads > prev.leads) out.push(cap(`${count(cur.leads - prev.leads, "new lead")} came in.`));
  if (leads && cur.due > prev.due) out.push(leadsLine(b.leads, now, true));
  return out.filter(Boolean);
}
// A week from the ledger she keeps (one row per New York day): "this" or "last"
export function weekLine(L, now = Date.now(), which = "this") {
  const days = []; let d = new Date(now - (which === "last" ? 7 : 0) * 86400000);
  for (let i = 0; i < 8 && nyNow(d).name !== "Mon"; i++) d = new Date(d.getTime() - 86400000);
  for (let i = 0; i < 5; i++) { const k = nyNow(new Date(d.getTime() + i * 86400000)); if (L?.[k.day] && Number.isFinite(L[k.day].dayPnl)) days.push({ ...L[k.day], name: ({ Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday" })[k.name] || k.name }); }
  if (!days.length) return which === "last" ? "I don't have last week in my books." : "I don't have anything for this week in my books yet.";
  const net = days.reduce((s, x) => s + x.dayPnl, 0), trades = days.reduce((s, x) => s + (x.trades || 0), 0), last = days[days.length - 1];
  return `${which === "last" ? "Last week" : "This week so far"}${last.mode === "PAPER" ? ", on paper" : ""}: ${days.map(x => `${x.name} ${upDown(x.dayPnl)}`).join(", ")}. Net ${upDown(net)}${trades ? `, ${count(trades, "trade")}` : ", no trades"}. Account at ${money(last.equity)}.`;
}

// ---- what's kept, and how often it's brought up to date (minutes) ----
export const SHEETS = [
  { name: "trading", path: "/trading-data", every: 20 },          // the account, positions, the latest orders, the last run
  { name: "autotrader", path: "/autotrader-data", every: 20 },    // on or off, kill switch, heartbeat, the last runs, alerts
  { name: "dat", path: "/dat-data", every: 30 },                  // Referral Market: counts, tiers, what's waiting
  { name: "leads", path: "/leads", every: 60 },
  { name: "driver", path: "/driver-app/data", every: 180 },       // the driving week
  { name: "research", path: "/research-data", every: 360, ms: 60000 },  // the lead tabs themselves (the big one)
  { name: "performance", path: "/performance-data", every: 60 },  // the live record, measured (an agent without these four pages just says so: each fails on its own)
  { name: "summary", path: "/daily-summary-data", every: 60 },    // the after-close summary's figures: the trader against SPY
  { name: "backtests", path: "/backtest-data", every: 360 },      // the last backtests the chat ran
  { name: "usage", path: "/usage-data", every: 60 }               // AI calls and tokens, with an estimated cost
];
const HISTORY = [{ name: "history-runs", file: "runs", ext: "jsonl", grows: true }, { name: "history-trades", file: "trades", ext: "json" }, { name: "history-state", file: "state", ext: "json" }];
const HISTORY_EVERY = 12 * 60, PIECE = (Number(process.env.ROBOT_BOOKS_PIECE_MB) || 16) * 1048576, MOST = (Number(process.env.ROBOT_BOOKS_MAX_MB) || 400) * 1048576;
const GONE = /Couldn't reach|took too long|refused the passcode|isn't connected/;

export function makeBooks({ dir, call, raw, log = () => {}, writeAtomic = (f, s) => fs.writeFileSync(f, s) }) {
  const file = n => path.join(dir, n), size = f => { try { return fs.statSync(f).size; } catch { return 0; } };
  const today = () => new Date().toISOString().slice(0, 10);
  let ix = null; const memo = new Map();
  const index = () => {
    if (!ix) { try { ix = JSON.parse(fs.readFileSync(file("index.json"), "utf8")); } catch { ix = {}; } ix = { syncedAt: 0, triedAt: 0, lastError: "", fails: 0, sheets: {}, history: {}, told: null, ...ix }; }
    return ix;
  };
  const saveIndex = () => { try { fs.mkdirSync(dir, { recursive: true }); writeAtomic(file("index.json"), JSON.stringify(index(), null, 1)); } catch (e) { log({ kind: "error", where: "books", detail: "couldn't save the index: " + e.message }); } };
  // The copy on file is about to be replaced by something much smaller (the agent lost its data, or sent half a
  // page): keep the old one beside it first. At most three of these per page.
  function aside(f, name, ext) {
    try {
      const to = file(`${name}.before-${today()}.${ext}`); if (!fs.existsSync(to)) fs.copyFileSync(f, to);
      const old = fs.readdirSync(dir).filter(x => x.startsWith(name + ".before-")).sort(); for (const x of old.slice(0, -3)) fs.rmSync(file(x), { force: true });
      log({ kind: "auto", where: "books", detail: `${name} came back much smaller than her copy, so the old copy was kept beside it` });
    } catch {}
  }
  function keep(name, data, at = Date.now()) {
    const e = index().sheets[name] ||= {}, j = JSON.stringify(data), h = crypto.createHash("sha1").update(j).digest("hex"), f = file(name + ".json");
    if (h !== e.hash || !fs.existsSync(f)) {
      fs.mkdirSync(dir, { recursive: true });
      if (e.bytes > 2000 && j.length < e.bytes / 2 && fs.existsSync(f)) aside(f, name, "json");
      writeAtomic(f, j); e.hash = h; e.bytes = j.length; e.changedAt = at; memo.delete(name);
    }
    e.at = at; e.error = "";
  }
  function read(name) {
    const e = index().sheets[name]; if (!e?.at) return null;
    const m = memo.get(name); if (m && m.hash === e.hash) return m.data;
    try { const data = JSON.parse(fs.readFileSync(file(name + ".json"), "utf8")); if (name !== "research") memo.set(name, { hash: e.hash, data }); return data; } catch { return null; }
  }
  // one row a day: what the account and the lead counts were, so "how did the week go" still has an answer later
  let ledgerAt = 0, ledgerDay = "";
  function ledger(force = false) {
    try {
      const nowDay = nyNow().day; if (!force && nowDay === ledgerDay && Date.now() - ledgerAt < 30 * MIN) return;   // (the day's row is rewritten twice an hour at most)
      ledgerAt = Date.now(); ledgerDay = nowDay;
      const t = read("trading"), d = read("dat"), l = read("leads"); if (!t && !d) return;
      let L; try { L = JSON.parse(fs.readFileSync(file("ledger.json"), "utf8")); } catch { L = {}; }
      const day = nyNow(new Date(index().sheets.trading?.at || Date.now())).day, row = { ...(L[day] || {}) }, num = v => Number.isFinite(Number(v)) ? Number(v) : null;
      if (t?.account) Object.assign(row, { equity: num(t.account.equity), dayPnl: num(t.account.dayPnl), dayPnlPercent: num(t.account.dayPnlPercent), trades: filledOn(t, day).length, holding: (t.positions || []).map(p => p.symbol), mode: t.mode });
      if (d?.report?.counts) Object.assign(row, { channels: d.report.counts.channels, prospects: d.report.counts.prospects, drafts: d.report.counts.draftsToSend, decide: d.report.tally?.decide });
      if (Array.isArray(l)) row.leads = l.length;
      if (JSON.stringify(row) === JSON.stringify(L[day])) return;
      L[day] = row; const keys = Object.keys(L).sort(); for (const k of keys.slice(0, Math.max(0, keys.length - 800))) delete L[k];
      writeAtomic(file("ledger.json"), JSON.stringify(L));
    } catch (e) { log({ kind: "error", where: "books", detail: "the ledger: " + e.message }); }
  }
  const readLedger = () => { try { return JSON.parse(fs.readFileSync(file("ledger.json"), "utf8")); } catch { return {}; } };
  // (darkly.js already fetches the trading page while the market is open, for her trade news: that copy is filed too)
  function filed(name, data) { try { keep(name, data); index().syncedAt = Date.now(); index().lastError = ""; index().fails = 0; ledger(); saveIndex(); } catch (e) { log({ kind: "error", where: "books", detail: e.message }); } }

  // The whole history, a piece at a time: every run the trader ever made (it only grows, so only the new end is
  // fetched), the trade log and the trader's saved state.
  async function history(force) {
    const x = index(), h = x.history, now = Date.now();
    if (!force && !h.behind && now - (h.at || 0) < HISTORY_EVERY * MIN) return;
    h.behind = false;
    for (const part of HISTORY) {
      const meta = await call(`/export-history?file=${part.file}&meta=1`); if (!meta?.exists) continue;
      const f = file(`${part.name}.${part.ext}`), e = h[part.name] ||= {}; let have = size(f);
      fs.mkdirSync(dir, { recursive: true });
      if (part.grows) {
        if (meta.bytes < have) { aside(f, part.name, part.ext); fs.rmSync(f, { force: true }); have = 0; }      // (it started over on the agent)
        if (meta.bytes === have) { e.at = now; e.bytes = have; continue; }
        if (meta.bytes > MOST) { e.skipped = `the archive is ${Math.round(meta.bytes / 1048576)} MB, over her limit`; continue; }
        const { res, stop } = await raw(`/export-history?file=${part.file}&offset=${have}`, { ms: 180000 });
        try {
          if (res.headers.get("x-restarted") === "1" && have) { aside(f, part.name, part.ext); fs.rmSync(f, { force: true }); have = 0; }
          let got = 0; for await (const chunk of res.body) { fs.appendFileSync(f, chunk); got += chunk.length; if (got >= PIECE) break; }
          have += got;
        } finally { stop(); }
        if (have < meta.bytes) h.behind = true;                 // (the rest next time)
        e.at = now; e.bytes = have; e.of = meta.bytes; delete e.skipped;
      } else {
        if (meta.bytes === e.of && have) { e.at = now; continue; }
        const { res, stop } = await raw(`/export-history?file=${part.file}`, { ms: 120000 });
        let text; try { text = await res.text(); } finally { stop(); }
        if (have > 2000 && text.length < have / 2) aside(f, part.name, part.ext);
        writeAtomic(f, text); e.at = now; e.bytes = text.length; e.of = meta.bytes;
      }
    }
    h.at = now;
  }

  // Bring the books up to date: whatever is due (or everything, when he asks). One at a time, never two rounds at once.
  let running = null;
  const sync = (opt = {}) => running || (running = round(opt).finally(() => { running = null; }));
  async function round({ force = false, only = null, older = 0 } = {}) {
    const x = index(), now = Date.now(), got = [], failed = []; let gone = "";
    if (!force && !only && x.lastError && now - x.triedAt < Math.min(30, 5 * x.fails) * MIN) return { got, failed, error: x.lastError };   // (not every five minutes while there's no internet)
    x.triedAt = now;
    for (const s of SHEETS) {
      if (only && !only.includes(s.name)) continue;
      const e = x.sheets[s.name] ||= {};
      if (only ? now - (e.at || 0) < older : !force && (now - (e.at || 0) < s.every * MIN - 30000 || e.error && now - (e.triedAt || 0) < Math.min(s.every, 30) * MIN)) continue;
      try { keep(s.name, await call(s.path, { ms: only ? 9000 : s.ms || 25000 })); got.push(s.name); }
      catch (err) { e.error = err.message; e.triedAt = now; failed.push(s.name); if (GONE.test(err.message)) { gone = err.message; break; } }
    }
    if (!gone && !only && raw) try { await history(force); } catch (err) { x.history.error = err.message; if (GONE.test(err.message)) gone = err.message; }
    if (got.length) { x.syncedAt = Date.now(); ledger(force); }
    if (gone) { if (gone !== x.lastError) log({ kind: "auto", where: "books", detail: "her books couldn't be brought up to date: " + gone }); x.fails = Math.min(6, (x.fails || 0) + 1); } else x.fails = 0;
    x.lastError = gone;
    if (got.length && !only) log({ kind: "auto", where: "books", detail: `her books were brought up to date: ${got.join(", ")}${failed.length ? "; not " + failed.join(", ") : ""}` });
    saveIndex();
    return { got, failed, error: gone };
  }

  const NEEDS = { overview: ["trading", "autotrader", "dat", "leads"], changes: ["trading", "autotrader", "dat", "leads"], trader: ["trading"], holding: ["trading"], auto: ["autotrader"], market: ["dat"], leads: ["leads"], driver: ["driver"], week: ["trading"], lastweek: [], notable: ["autotrader", "dat", "leads"], performance: ["performance"], summary: ["summary"], backtests: ["backtests"], usage: ["usage"] };
  // One answer, from the books. (fresh: try first to bring the pages it needs up to date, briefly; if that
  // doesn't work, the copy on file is the answer and `error` says why it's old)
  async function say(what, { fresh = true, now = Date.now() } = {}) {
    const needs = NEEDS[what]; if (!needs) return { error: "She doesn't keep that." };
    let error = "";                                           // (a check-in always looks; a question re-uses a copy a few minutes old)
    if (fresh && needs.length) try { error = (await round({ only: needs, older: what === "changes" ? 0 : what === "notable" ? 20 * MIN : 3 * MIN })).error; } catch (e) { error = e.message; }
    const x = index(), b = { at: {} }; for (const n of needs) { b[n] = read(n); b.at[n] = x.sheets[n]?.at || 0; }
    const had = needs.filter(n => b[n]), at = had.length ? Math.min(...had.map(n => b.at[n])) : 0;
    const out = { what, at, error, syncedAt: x.syncedAt };
    if (needs.length && !had.length) return { ...out, text: "", empty: true };
    const snapDay = nyNow(new Date(b.at.trading || now)).day, then = snapDay !== nyNow(new Date(now)).day;
    if (what === "overview") {
      // He's been told what the overview covers (the kill switch, the trader stopped, things to decide, drafts,
      // follow-ups due), so none of that is news to volunteer later. What it doesn't mention (an alert, a new lead,
      // the trader's mode) stays as it was last told.
      out.text = overview(b, now);
      const d = digest(b, Date.now()), old = x.toldNotable;
      if (old) { if (old.has?.leads !== false) d.leads = old.leads; if (old.has?.autotrader !== false) { d.alertAt = old.alertAt; d.mode = old.mode; } }
      x.toldNotable = d; saveIndex();
    }
    else if (what === "trader") out.text = dayLine(b.trading, snapDay, then);
    else if (what === "holding") out.text = holdingLine(b.trading);
    else if (what === "auto") out.text = autoLine(b.autotrader, now);
    else if (what === "market") out.text = marketLine(b.dat, now);
    else if (what === "leads") out.text = leadsLine(b.leads, now);
    else if (what === "performance") out.text = performanceLine(b.performance);
    else if (what === "summary") out.text = summaryLine(b.summary);
    else if (what === "backtests") out.text = backtestLine(b.backtests, now);
    else if (what === "usage") out.text = usageLine(b.usage);
    else if (what === "week" || what === "lastweek") { if (what === "week") ledger(true); out.text = weekLine(readLedger(), now, what === "week" ? "this" : "last"); out.at = x.syncedAt; }
    else if (what === "driver") { const v = b.driver || {}; out.driver = { blocks: (v.blocks || []).map(k => ({ startIso: k.startIso, endIso: k.endIso, coreStartIso: k.coreStartIso, coreEndIso: k.coreEndIso, rating: k.rating, level: k.level })), daysOff: v.daysOff || [], researched: !!v.researched }; out.text = ""; }
    else if (what === "changes") { const lines = changes(x.told, b, now); out.since = x.told?.at || 0; out.text = lines.join(" "); x.told = digest(b, Date.now()); x.toldNotable = x.told; saveIndex(); }
    else if (what === "notable") { const lines = changes(x.toldNotable, b, now, true); out.since = x.toldNotable?.at || 0; out.text = lines.join(" "); x.toldNotable = digest(b, Date.now()); saveIndex(); }
    return out;
  }
  function status() {
    const x = index(); let files = 0, bytes = 0; try { for (const f of fs.readdirSync(dir)) { files++; bytes += size(file(f)); } } catch {}
    return { syncedAt: x.syncedAt, triedAt: x.triedAt, lastError: x.lastError, files, bytes, sheets: Object.fromEntries(SHEETS.map(s => [s.name, { at: x.sheets[s.name]?.at || 0, bytes: x.sheets[s.name]?.bytes || 0, error: x.sheets[s.name]?.error || "" }])),
      history: Object.fromEntries(HISTORY.map(p => [p.name, { at: x.history[p.name]?.at || 0, bytes: x.history[p.name]?.bytes || 0, of: x.history[p.name]?.of || 0, skipped: x.history[p.name]?.skipped || "" }])), historyError: x.history.error || "" };
  }
  return { sync, say, keep, filed, read, status, index, readLedger };
}
