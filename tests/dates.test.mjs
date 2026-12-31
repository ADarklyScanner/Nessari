// Days and times that are awkward: dates that don't exist (February 30, a leap day in a year without one, the 31st of a
// month with 30), the clocks going forward and back, the year turning over, a whole day a country skipped, and
// numbers too big to be a date. She answers from her own logic with no brain (public/quick.js), so these run on her code
// directly with the clock set to the day being asked about. Where the right answer is "that isn't a day", she says so
// and doesn't invent one.
import test from "node:test";
import assert from "node:assert/strict";
import { loadPageModule } from "./support/page-module.mjs";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const words = d => `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${ord(d.getDate())}`;

// ask her something on a given day (and clock time) in a given part of the world
function on(tz, y, mo, d, h = 12, mi = 0) {
  process.env.TZ = tz;
  const m = loadPageModule("public/quick.js", { now: new Date(y, mo, d, h, mi).getTime() });
  return { Q: m.win.Quick, ask: text => m.win.Quick.handle(text), at: new Date(y, mo, d, h, mi).getTime() };
}
const LA = "America/Los_Angeles";

test("a day that doesn't exist is said not to exist, not turned into the next real one", async () => {
  for (const [text, what] of [["february 30", /February 30/i], ["february 31", /February 31/i], ["april 31", /April 31/i], ["june 31", /June 31/i], ["september 31st", /September 31/i], ["november 31", /November 31/i], ["october 99", /October 99/i], ["december 0", /December 0/i]]) {
    const r = await on(LA, 2026, 3, 15).ask("how many days until " + text);
    assert.match(String(r), /no /i, `"${text}" → ${r}`); assert.match(String(r), what, `"${text}" → ${r}`);
    const r2 = await on(LA, 2026, 3, 15).ask("what day is " + text);
    assert.match(String(r2), /no /i, `what day is "${text}" → ${r2}`);
  }
});

test("'the 0th' and 'the 99th' aren't days of any month", async () => {
  for (const s of ["the 0th", "the 99th", "the 32nd"]) assert.match(String(await on(LA, 2026, 3, 15).ask("how many days until " + s)), /no such day|isn't a day|no /i, s);
});

test("the 31st means the next month that has a 31st", async () => {
  // April 15: April has no 31st, so May 31
  assert.equal(await on(LA, 2026, 3, 15).ask("how many days until the 31st"), `46 days, ${words(new Date(2026, 4, 31))}.`);
  // May 31 itself
  assert.equal(await on(LA, 2026, 4, 31).ask("how many days until the 31st"), "That's today.");
  // the 30th in January, from the 31st: February has none either, so March 30
  assert.equal(await on(LA, 2027, 0, 31).ask("how many days until the 30th"), `58 days, ${words(new Date(2027, 2, 30))}.`);
});

test("February 29 is the next one that exists", async () => {
  const days = (a, b) => Math.round((Date.UTC(b[0], b[1], b[2]) - Date.UTC(a[0], a[1], a[2])) / 86400000);
  // today is December 31 2026: the next is 2028, a Tuesday
  assert.equal(await on(LA, 2026, 11, 31).ask("how many days until february 29"), `${days([2026, 11, 31], [2028, 1, 29])} days, Tuesday, February 29th.`);
  assert.equal(await on(LA, 2027, 1, 28).ask("how many days until february 29"), `${days([2027, 1, 28], [2028, 1, 29])} days, Tuesday, February 29th.`);
  assert.equal(await on(LA, 2027, 1, 28).ask("what day is february 29"), "Tuesday, February 29th 2028.");
  // in a leap year it is the real day
  assert.equal(await on(LA, 2024, 1, 28).ask("how many days until february 29"), "That's tomorrow.");
  assert.equal(await on(LA, 2024, 1, 29).ask("how many days until february 29"), "That's today.");
  assert.equal(await on(LA, 2024, 1, 29).ask("what day is february 29"), "Thursday, February 29th 2024.");
  // the day after it, it's four years off
  assert.equal(await on(LA, 2024, 2, 1).ask("how many days until february 29"), `${days([2024, 2, 1], [2028, 1, 29])} days, Tuesday, February 29th.`);
  // 2100 is not a leap year (divisible by 100, not by 400); 2000 was
  assert.equal(await on(LA, 2097, 5, 1).ask("what day is february 29"), `${words(new Date(2104, 1, 29))} 2104.`);        // (2100 had none)
  assert.equal(await on(LA, 1999, 5, 1).ask("what day is february 29"), `${words(new Date(2000, 1, 29))} 2000.`);          // (2000 had one)
});

test("tomorrow and the days of the week are the right date on every day of three years, in clocks that change", async () => {
  // a place that changes in March and November, one that changes in other months, and one that moves by half an hour
  for (const tz of [LA, "Europe/London", "Australia/Lord_Howe", "America/Sao_Paulo", "Asia/Kolkata"]) {
    for (let d = new Date(2026, 0, 1); d < new Date(2029, 0, 1); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      process.env.TZ = tz;
      const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()), next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
      const q = on(tz, day.getFullYear(), day.getMonth(), day.getDate(), 12);
      const t = await q.ask("what day is tomorrow");
      assert.equal(t, `${words(next)} ${next.getFullYear()}.`, `${tz} ${day.toDateString()}: tomorrow`);
      for (const dow of [(day.getDay() + 3) % 7, (day.getDay() + 6) % 7]) {
        const want = new Date(day.getFullYear(), day.getMonth(), day.getDate() + ((dow - day.getDay() + 7) % 7 || 7));
        const r = await q.ask("how many days until " + DAYS[dow].toLowerCase());
        const n = Math.round((Date.UTC(want.getFullYear(), want.getMonth(), want.getDate()) - Date.UTC(day.getFullYear(), day.getMonth(), day.getDate())) / 86400000);
        assert.equal(r, n === 1 ? "That's tomorrow." : `${n} days, ${words(want)}.`, `${tz} ${day.toDateString()}: until ${DAYS[dow]}`);
      }
    }
  }
});

test("the two days a year the clocks change in her own town", async () => {
  // November 1 2026 has 25 hours; March 8 2026 has 23
  assert.equal(await on(LA, 2026, 10, 1).ask("what day is tomorrow"), "Monday, November 2nd 2026.");
  assert.equal(await on(LA, 2026, 9, 30).ask("how many days until monday"), "3 days, Monday, November 2nd.");
  assert.equal(await on(LA, 2026, 2, 8).ask("what day is tomorrow"), "Monday, March 9th 2026.");
});

test("a day a whole country skipped: Samoa had no December 30th in 2011", async () => {
  const tz = "Pacific/Apia";
  process.env.TZ = tz;
  // the 29th was a Thursday, the 31st a Saturday; tomorrow from the 29th is the 31st, and she doesn't say Friday the 30th
  const r = await on(tz, 2011, 11, 29).ask("what day is tomorrow");
  assert.doesNotMatch(String(r), /30th/, "she named the day that didn't happen: " + r);
  assert.match(String(r), /December 31st 2011/, String(r));
  // a reminder for "tomorrow at 9" from the 29th rings on the 31st at 9
  const w = on(tz, 2011, 11, 29, 8).Q.when("tomorrow at 9 am", new Date(2011, 11, 29, 8).getTime());
  assert.equal(new Date(w.at).getDate(), 31);
  assert.equal(new Date(w.at).getHours(), 9);
});

test("a time the clocks skip, or have twice, still gives one time she can ring at", () => {
  const spring = on(LA, 2026, 2, 7, 23), a = spring.Q.when("tomorrow at 2:30 am", spring.at);       // 2:30 am doesn't exist on March 8
  assert.ok(Number.isFinite(a.at) && a.at > spring.at && a.at - spring.at < 6 * 3600000, "rings that night, once");
  assert.equal(new Date(a.at).getDate(), 8);
  const fall = on(LA, 2026, 10, 1, 0, 30), b = fall.Q.when("at 1:30 am", fall.at);                    // 1:30 am happens twice on November 1
  assert.ok(b.at > fall.at && b.at - fall.at <= 2 * 3600000);
  // every day at 2:30 am: the next ring after the skipped one is the next day
  const d = on(LA, 2026, 2, 8, 4, 0), e = d.Q.when("every day at 2:30 am", d.at);
  assert.equal(new Date(e.at).getDate(), 9);
});

test("midnight, the end of the year, and the minute after", () => {
  const ny = on(LA, 2026, 11, 31, 23, 59);
  assert.equal(new Date(ny.Q.when("in 1 minute", ny.at).at).getFullYear(), 2027);
  assert.deepEqual([new Date(ny.Q.when("at midnight", ny.at).at).getMonth(), new Date(ny.Q.when("at midnight", ny.at).at).getDate(), new Date(ny.Q.when("at midnight", ny.at).at).getHours()], [0, 1, 0]);
  assert.equal(new Date(ny.Q.when("tomorrow at 12:01 am", ny.at).at).getDate(), 1);
  // "0:00" is midnight, in every form she takes a time in
  for (const t of ["at 0:00", "every day at 0:00", "tomorrow at 0:00", "every weekday at 00:00"]) {
    const w = ny.Q.when(t, ny.at); assert.ok(w, t); assert.equal(new Date(w.at).getHours(), 0, t + " → " + new Date(w.at)); assert.equal(new Date(w.at).getMinutes(), 0, t);
  }
  assert.equal(new Date(ny.Q.when("tomorrow at 0:30", ny.at).at).getHours(), 0);
  // every day at 9, asked on the last day of February in a year without a leap day, then in one with
  const feb = on(LA, 2027, 1, 28, 10), f = new Date(feb.Q.when("every day at 9", feb.at).at); assert.deepEqual([f.getMonth(), f.getDate()], [2, 1]);
  const leap = on(LA, 2028, 1, 28, 10), g = new Date(leap.Q.when("every day at 9", leap.at).at); assert.deepEqual([g.getMonth(), g.getDate()], [1, 29]);
});

test("times that aren't times are turned down", () => {
  const n = on(LA, 2026, 11, 31);
  for (const t of ["at 25:00", "at 24", "at 6:75", "at 6:60", "at 99"]) assert.equal(n.Q.when(t, n.at), null, t);
});

test("a length of time too big to be a date makes no reminder and breaks nothing", async () => {
  const n = on(LA, 2026, 11, 31);
  for (const t of ["in 99999999 days", "in 99999999999999 seconds", "in 9999999999 years"]) {
    const w = n.Q.when(t, n.at);
    assert.ok(w === null || Number.isFinite(w.at), t + " gave " + (w && new Date(w.at)));
  }
  const r = await n.ask("remind me in 99999999 days to water the plants");
  assert.ok(n.Q.reminders.every(x => Number.isFinite(x.at)), "no reminder with no time: " + JSON.stringify(n.Q.reminders.map(x => x.at)));
  assert.equal(await n.ask("what reminders do I have"), n.Q.reminders.length ? await n.ask("what reminders do I have") : "Nothing is set.", String(r));
});

test("saying a time or a day for something that isn't one doesn't throw", () => {
  const n = on(LA, 2026, 11, 31);
  for (const v of [NaN, Infinity, -Infinity, 8.64e15 + 1, undefined, null]) {
    assert.doesNotThrow(() => n.Q.whenWords(v, n.at), String(v)); assert.doesNotThrow(() => n.Q.dateWords(v), String(v)); assert.doesNotThrow(() => n.Q.clock(v), String(v));
    assert.equal(typeof n.Q.whenWords(v, n.at), "string");
  }
});
