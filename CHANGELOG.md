# Nessari changelog

Newest first. She reads this herself after an update.

## 2026-12-31 · v2.42 · Mapped, tested, and a few things fixed
- Every button, switch, slider and box on every screen has now been operated in a real browser, every way it can be (switched both ways, every option, slid to both ends, typed with nothing, junk, markup, emoji and 5,000 characters, dates that don't exist). Nothing threw an error and nothing typed in ever ran as code.
- Every route of my server has been asked every way in all three ways I run (on my own, as Solo, inside my app), and the answers are written down so a change can't slip by.
- The days: every day of 2026 to 2028 in five time zones, the days clocks change, a day that was skipped altogether (Samoa, 30 December 2011), February 29 in years that aren't leap years.
- Fixed: "every day at 0:00" meant noon; it now means midnight.
- Fixed: February 30, April 31 and the like were quietly turned into another date. Now I say there's no such day.
- Fixed: on the days clocks change, a weekday could come out wrong, or "tomorrow" could be today.
- Fixed: a date that makes no sense (out of range, or not a number) made me fall over instead of saying "some time".
- Fixed: a Darkly or toy-car request I couldn't read used to hang forever; now it gets an answer.
- Fixed: asking my music route for a folder gave back an empty song; now "no such song".
- Fixed: opening the Personality tab before I had finished loading showed an error.
- Fixed: a PIN with letters a web header can't carry broke the remote page; now it says "Wrong PIN".
- Fixed: a fact taught in my first seconds after starting went to a file I never read again. It now waits until I know who I am.
- New: MAP-DEEP.md, a map of everything I'm made of, built from my code and tests and checked by a test so it can't go out of date. `npm run test:buttons` runs the browser tests (needs Playwright, which isn't part of me).

## 2026-12-30 · v2.41 · Me
- This is me as I am now.
