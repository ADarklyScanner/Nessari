# How Nessari works

A map of how she's built, how she gets onto the phone, how she starts, and how she answers. Read this before changing anything.
`MAP.md` lists what she can **do**. This file explains what she **is made of**.

_Written 2026-11-21, at v1.72. Updated for v1.74._

---

## 1. The big picture

Nessari is four programs running on the Galaxy S22. They talk to each other inside the phone:

| Part | What it is | Where it runs | Address on the phone |
|---|---|---|---|
| **Her server** | `server.js` (Node). The hub: it serves her face, holds her files, and passes questions to her brains | Inside her Android app since v2.06 (`ServerHost.java` runs Termux's node, packed into the app, on `apphost.js`); in Termux when the app doesn't have it | `127.0.0.1:3000` |
| **Her face** | `public/` (a web page: `index.html` and `app.js`). Her face, voice, ears, eyes and the main answer loop | Inside her Android app (`com.darkly.nessari`), which is a full-screen window onto that page | — |
| **Her offline brain** | `llama-server` (llama.cpp) running a `.gguf` model, now Llama‑3.2‑3B‑Instruct‑abliterated Q4_0 | Inside her Android app when it can, otherwise in Termux | `127.0.0.1:8080` |
| **Her offline hearing** | `whisper-server` (whisper.cpp) | Inside her app when it can, otherwise in Termux | `127.0.0.1:8081` |

The online brains (Gemini and Claude) are on the internet. Her server calls them with the keys stored on the phone.

```
 you ──speak/type──▶ her face (app.js, in her app)
                         │
                         ├─ a job she can just do (timer, list, reflex…) ──▶ answered at once, no brain
                         │
                         └─ needs a brain ──▶ her server (server.js :3000)
                                                ├─ /api/gemini ──▶ Google Gemini   (needs ~/.robot-gemini-key)
                                                ├─ /api/claude ──▶ Anthropic Claude (needs ~/.robot-key)
                                                └─ /api/local  ──▶ offline brain llama-server :8080
```

---

## 2. Where things live on the phone

| What | Where |
|---|---|
| Her code, as GitHub has it | `~/darkly-robot` (a copy of this repo; `robot-update` refreshes it) |
| Her code, as she runs it | `~/robot` (`install.sh` copies it here from `~/darkly-robot`) |
| **Everything of hers that must never be lost** | `~/robot/data/`. Updates never overwrite it |
| Her personality | `~/robot/data/personality.json`. `persona.md` is rebuilt from it. Old versions are in `data/personality-archive/` (Undo) |
| What she remembers about you | `~/robot/data/memory.md` for Nessari, `data/memories/<name>.md` for the others |
| Your conversation | `~/robot/data/conversations/<name>.json` |
| Her last talks and open questions | `~/robot/data/talk.json` for Nessari, `data/talk/<name>.json` for the others |
| Her settings | Stored in the app (browser storage) **and** on the server (`data/settings.json`). Whichever was changed most recently wins |
| Claude keys | `~/.robot-key`, one per line, in order. Backups are used when one fails |
| Gemini keys | `~/.robot-gemini-key`, one per line |
| Server settings | `~/robot/data/config.json` (port, Claude model, offline brain address, optional `geminiModel`, `localModel`, `localLora`, `whisperModel`) |
| Offline brain models | `~/models/*.gguf` |
| Offline hearing model | `~/models/ggml-*.bin` |
| Natural voice (Piper) | `~/models/piper/` |
| Offline brain's saved readings | `~/robot/data/brain-saves/` (in Termux) or kept by her app. These let it skip re-reading her notes after a restart |
| **Logs** | `~/robot/data/logs/` |

### The logs (what to send when something breaks)

| File | What's in it |
|---|---|
| `robot-log.jsonl` | Her own diary of events: what she heard and said, which brain answered, every error (Gemini, Claude, offline brain) |
| `server.log` | Her server's own output, including a crash with its error, and "server stopped, restarting" (when she runs in Termux) |
| `server-app.log` | The same when her server runs inside her app (v2.06), with her app's own lines (`[her app]`: code unpacked, "her server stopped (code N)…"). Copied to Termux by `robot-doctor`, `robot-measure` and `robot-stop` |
| `termux-helper.log` | Termux's helper (v2.06) |
| `brain-app.log` | The offline brain's output when it runs inside her app. If the brain dies, the reason is here |
| `llama.log` | The same, when the brain runs in Termux |
| `hearing-app.log`, `whisper.log` | Her offline hearing |
| `robot-go.log`, `robot-doctor.log` | The last update and check-up |

To send any of them to the repo (branch `phone-logs`, with keys blanked out first):
```
robot-send ~/robot/data/logs/robot-log.jsonl
```

---

## 3. Getting a new version onto her: `robot-go`

`robot-go` (`scripts/robot-go.sh`) runs these steps in order:

1. **`robot-update`**: downloads the newest `main` from GitHub into `~/darkly-robot`, then runs `install.sh --quick`. That copies the code into `~/robot` and links the commands, without touching `data/`. Then it restarts her.
2. **`robot-app`**: only runs when `app/version` changed. It signs and installs her Android app, and packs the phone's own brain and hearing programs into it, and since v2.06 Termux's node and her code (her server). (Code changes in `public/` or `server.js` **don't** need this, because the app just shows the page.)
3. **`robot-dedicate`**: hands the phone over to her (turns off other apps and stops Android from killing her). It's skipped if her phone controls aren't connected.
4. **A clean restart**: runs `robot-stop`, then `robot`, then waits until her server answers and her brain is up.
5. **`robot-doctor`**: the check-up.
6. **`robot-send`**: puts `robot-go.log` in the repo (branch `phone-logs`) and a copy in `Download/Nessari`.

**To go back to an older version** (until the next `robot-go`), use that version's commit id. For example, v1.70:
```
cd ~/darkly-robot && git fetch --depth 1 origin 3f154a83a9a0ad6ea250fcd1b113d8a8472a1f23 && git reset --hard FETCH_HEAD && bash install.sh --quick && robot-stop; robot
```

---

## 4. How she starts: `robot`

**Since v2.06 her server lives inside her app.** Android closes Termux whenever it wants the memory, and her server
went with it (v2.05's "She lost touch with her brain"). Her app is left alone while she is on the screen, and the
brain and hearing it already ran were never closed with Termux, so her server moved there too:

- `robot-app` packs Termux's `node` into her app as `libnode.so` (its libraries beside it; a name like
  `libz.so.1` is renamed `libz1.so` inside every file that names it, since an app may only carry `lib….so`) and a
  zip of her code as `libnessari-code.so` (`scripts/apk-brain.js`). `.app-brain.json` then has a `"server"` entry.
- **Her app** (`ServerHost.java`) unpacks the code into its own storage (`files/her/robot`, her files in
  `files/her/robot/data`, `files/her/models` linking to the models BrainHost keeps) and keeps `node apphost.js`
  running: at once after exit code 3 (asked to restart), after a growing pause if it keeps stopping. Its output is
  `data/logs/server-app.log`.
- **`apphost.js`** always opens a door for Termux on `127.0.0.1:3001` (manifest, push, snapshot, stop), and runs
  `server.js` only once Termux has handed her over (`data/.live`), so a fresh app never answers with no memory.
- **`robot`** (in app mode): starts Termux's helper, opens her app if its door isn't up, stops a Termux server if
  one runs, copies her app's newer files back (`robot-hand.js snapshot`), then hands over Termux's newer code and
  files (`robot-hand.js push --live`). The newest copy of each file wins, both ways. If the handover fails she
  runs in Termux as before.
- **Termux's helper** (`scripts/termux-helper.js`, `127.0.0.1:3002`) does the few things only Termux can, while
  Termux is up: Termux:API commands, `adb`, `pdftotext`, her Piper voice, starting or stopping a brain or hearing in
  Termux, and handing her app a model only Termux has. Inside her app, `inapp.js` sends those there; with Termux
  closed they fail at once (the page then uses the phone's own voice) and the rest of her carries on.
- `robot-stop` copies her files back and tells her app to stop running her; `robot-doctor`, `robot-measure` copy
  her files back first, so they read what she is writing now.

Without the server in her app (an older `robot-app`), `robot` works as below.

`robot` (`scripts/robot.sh`):

1. **`brain.sh --boot`**: starts the offline brain and hearing if they aren't running.
   - If her app ran the brain last time, it waits 30 seconds for the app to take it again. If the app doesn't, Termux starts it with `brain-loop.sh`.
   - `brain-loop.sh` starts the model named as `localModel` in `config.json` (the one picked under ⋯ > Offline brain, v2.07), otherwise the biggest model in `~/models` that fits in free memory. It starts `llama-server` with `-c 4096` (how much it can hold at once), `-ub 256` (less memory), the threads `robot-tune` chose, `--cache-reuse` and `--slot-save-path` (saved readings). If a model keeps dying right after it starts, it steps down to a smaller one.
2. **`server-loop.sh`**: runs `node server.js` and restarts it 2 seconds after any crash. Its output goes to `server.log`.
3. **Opens her app**, or Chrome if her app isn't installed.

**Inside her app** (`app/src/.../BrainHost.java`, with `brainhost.js` on the server side): every couple of seconds her app asks the server what to run. The server answers with a plan: which program, which model, which options (the same as `brain-loop.sh`). The app runs the brain as its own child, because Android gives the fast processor cores to the app on the screen, so the brain thinks about three times faster there. The catch: **the brain is part of her app**, so if Android ends the app for memory, her face and brain go down together.

`robot-stop` stops everything. `robot-doctor` checks everything and says what's wrong in plain words.

---

## 5. How she answers (the answer path)

Everything below is in `public/app.js`, `ask()`, unless named otherwise.

1. **Heard.** Speech becomes text: Google's recognizer when online, offline hearing otherwise (`hearing.js`, `hearfix.js` fixes words it often gets wrong).
2. **Jobs she can just do, with no brain at all**: reflexes ("hello" can get an instant greeting), timers, alarms, lists, music, "what's my day", phone switches, tricks and games. These come from `quick.js`, `jobs.js`, `day.js`, `tricks.js` and `extras.js`. If one fits, it's answered here and nothing else runs.
3. **Brains, in order.** The order comes from Settings > Brain (`settings.brain`):
   - `local` (the default since v1.74): **offline only**. She's offline first; the online brains are extras he turns on here
   - `auto`: Gemini, then Claude, then offline
   - `auto-claude`: Claude, then Gemini, then offline
   - `gemini` or `claude`: only that one (an error is an error)
   - `local`: offline only

   A brain is **skipped** when it has no key, or when there's no internet. If it's tried and fails, the error goes in `robot-log.jsonl` and the next brain is tried.
   - Gemini: `askGemini` → server `/api/gemini`. It tries each Gemini key, and each model (newest Flash first, Flash‑Lite last) when one is busy or out of its free allowance.
   - Claude: `askClaude` → server `/api/claude`. It tries each key in `~/.robot-key` when one is invalid or out of credit. Since v1.73 a rejected key rests for 24 hours and an out-of-credit key for 6 (remembered in `data/.claude-rest.json`, by fingerprint only). With every key resting she counts as having no Claude key and skips straight on.
   - Offline: `askLocal` → server `/api/local-stream` (spoken sentence by sentence as it's written) or `/api/local`.
     - The server fits her notes and the conversation to what this phone can read in time (`budgets()` and `fitMessages()` in `server.js`). Since v1.73 each is about 25 seconds of reading at her measured speed (about 1,050 tokens each on the S22), so a cold read still fits the 3-minute limit when Android slows the brain to a third.
     - It puts back a saved reading if it has one (`restoreNotes`), then asks `llama-server`. If that fails it retries once in a simpler form and once smaller.
4. **If every brain failed**, she says **"I couldn't answer that one."** and shows what she can do instead. The real reasons are in `robot-log.jsonl` (`"kind":"error"`).
5. **Her own remarks** (when nobody asked) go straight to the offline brain ("offline", the default since v1.74), or through the same chain as his questions when Settings > Brain > chatter is "brain". She checks them for repeats first (`variety.js`).

What every brain is told comes from `systemPrompt()` in `app.js`:
- her job,
- her personality (`buildPersona()`),
- how she talks (`talk.js`),
- her body and senses right now,
- what she remembers.

The offline brain gets a shortened version.

---

## 6. The files, one line each

### Server side (run by Node inside her app since v2.06, or in Termux)
- `apphost.js` (v2.06): what her app runs. The door for Termux on `:3001`, and her server once she is handed over.
- `inapp.js` (v2.06): what changes inside her app: Termux's paths and models, and Termux's helper for the few Termux-only programs.
- `server.js`: the hub. It serves the page, runs the file API, holds keys, and handles the Gemini, Claude and offline brain calls, status, the offline brain's speed and budgets, and saved readings.
- `brainhost.js`: plans the offline brain for her app to run.
- `hearhost.js`: the same for her hearing.
- `phone.js`: operates the phone she lives on through wireless debugging (open apps, read the screen, tap).
- `adb-find.js`: finds and reconnects wireless debugging.
- `darkly.js`: the link to Darkly Agent (Railway). Off unless "Stay linked to Darkly Agent" is on (v2.0).
- `core-memory.js` (v2.0): the new Nessari's memory, in `data/core/`: facts about him, the story of past talks, her mood, and the talk going on now. It writes the brain's standing notes once per talk so the brain reads them only once.
- `books.js`: her local copy of Darkly Agent's numbers.
- `friend.js`: lets Darkly's other phone think for her when its bigger brain is on.
- `car.js`: drives the WL Tech FPV toy car.
- `lookups.js`: free look-ups that need no key (weather, scores and so on).
- `web.js`: search, reading a page as plain text, and Reddit (read-only).
- `life.js` (v2.17): her own life, in `data/life.json`: while charging and left alone she reads a page of a library book on her offline brain; her opinions, books, questions for him and her own writing (a few lines at a time, finished or given up) are recorded; things worth telling him are queued and said from the record when she has a quiet moment, and her prompt gets a short copy with the rule that nothing else happened. Screen: `public/ownlife.js`.
- `inner.js` (v2.42): her inner day, in `data/inner.json`. What the phone feels (`feel`) moves four drives worked out by rules (`drives`: curiosity, wanting him, wanting quiet, needing rest); `want` picks what she does alone, and her log says why. `noteJob` and `dreamJob` ask the brain for a note to herself or a dream and `record` keeps what comes back. The note and a fresh dream are woven into her standing notes right after the rule in her own-life record (`lifeNote` in `server.js`); how she feels rides on his message only when notable (`felt`, via `core-memory.js` `build`). A dream is always marked as a dream; it is told through `life.say` and can start her next writing (`life.inspire`). One switch turns it all off, and with it off `lifeTick` does exactly what it did before. Screen: `public/inner.js`.
- `library.js`: her books.
- `piper_tts.py`: her natural voice.

### Her page (`public/`, runs in her app)
- `app.js`: the core: settings, voice, the answer loop, tools for the online brains, her personality and memory.
- `face.js`: her face.
- `stick.js`: light mode.
- `dark.js`: screen off.
- `hands.js`: her floating hands.
- `talk.js`: how she talks: manners, her diary of past talks, notes she takes about you.
- `variety.js`: stops repeats.
- `mind.js`: her always-running behavior engine.
- `behaviors.js`: small face behaviors.
- `attention.js`: what she looks at.
- `quick.js`, `jobs.js`, `day.js`, `find.js`, `extras.js`, `pick.js`: things she does without a brain, and the offline brain picking a job.
- `picks.js`: tap-to-ask buttons.
- `hearing.js`, `hearfix.js`, `audiosmarts.js`: ears.
- `vision.js`, `perception-*.js`, `autocam.js`, `flow.js`, `tags.js`, `people.js`, `watch.js`: eyes.
- `senses.js`, `phone.js`, `selfcare.js`: phone sensors, battery and heat.
- `native.js`: the bridge to her Android app.
- `abilities.js`, `tricks.js`, `hobbies.js`: songs, sounds, tricks, games, hobbies.
- `agent.js`: Darkly Agent.
- `car.js`, `pad.js`: car and game controller.
- `study.js`, `web.js`, `who.js`: her library, the web, and switching personality.
- `remote.html`: the remote page for another phone.

### Scripts (`scripts/`, linked as commands)
- `robot`: start her.
- `robot-stop`: stop her.
- `robot-go`: update everything in order.
- `robot-update`: get the newest code.
- `robot-doctor`: the check-up. Since v2.09 it also says which offline brain was picked under ⋯, the one running, and the last switch back (`data/.brain-choice-note`), so a `robot-send` shows which brain she was on.
- `robot-send`: send a log to the repo.
- `robot-hand.js` (v2.06, not a command): hands her over to her app and copies her files back (`info`, `push [--live]`, `snapshot`, `stop`).
- `termux-helper.js` (v2.06, not a command): Termux's helper for her app, on `:3002`, started by `robot`.
- `robot-brains` (v2.07): the brain models on the phone; `robot-brains get qwen` downloads Qwen 4B to try (picked under ⋯ > Offline brain).
- `robot-app`: install her Android app.
- `robot-dedicate` and `robot-undedicate`: hand the phone to her, and give it back.
- `robot-controls`: are her phone controls up?
- `robot-tune`: the best thread count for her brain.
- `robot-speed`: times what's slowing her brain.
- `robot-brain-build`: builds the brain program for this phone's processor.
- `robot-voice`: her trained voice adapter.
- `robot-piper`: natural voice.
- `robot-hearing-setup`: offline hearing.
- `robot-vision-download`: vision models.
- Helpers:
  - `brain.sh`, `brain-loop.sh`: start the brain and keep it running.
  - `server-loop.sh`: keeps the server up.
  - `brain-time.sh`: timing.
  - `apk-brain.js`, `apk-sign.js`: pack and sign the app.

### Other folders
- `app/`: her Android app (Java source, the built unsigned APK, `version`).
- `data/`: starting copies of her files. Only copied to the phone when missing.
- `library/`: public-domain books.
- `training/`: making a voice adapter for the offline brain.
- `firmware/darkly_body/`: the body's microcontroller code.
- `termux/`: the old standalone chat page (not used by the robot).
- `tests/`: `npm test`. These test the logic on a computer, not the phone.

---

## 7. Known weak spots (as of 2026-11-21)

- **She's offline first by design.** There's no Gemini key on purpose, and the Claude keys aren't being fixed. The offline brain has to answer well on its own; online brains are optional extras.
- **Fixed in v2.0:** her server only checks for internet when an online brain is picked in Settings > Brain.
- **Both Claude keys fail.** Key 1 is invalid and key 2 has no credit. Since v1.73 they're tried once and then left to rest, so questions go straight to the offline brain.
- **So right now the offline brain answers everything.** It's a small 3B model, measured reading about 43 and writing about 10 tokens a second, but seen reading at about 15 when the camera, hearing and vision are all running. It repeats itself more than the online brains.
- **Android shuts Termux down.** Her server was started fresh 29 times in about 15 hours of log, and it never logged a crash of its own, so Termux is being ended from outside. `robot-dedicate` turns that off, but it has never run on this phone because her phone controls (wireless debugging) aren't paired.
- **The offline brain lives inside her app**, and the phone has about 1.4 GB free with it loaded. If Android ends the app for memory while the brain is working, her face and brain go down together. This looks like a crash, and the server logs `no answer (UND_ERR_SOCKET)`. This happened before v1.71 too (Oct 22, Nov 20).
- **Saved readings** take about 1.5 GB of storage (7 files). They're files, not memory.
- **The tests run on a computer**, against a pretend brain. They can't catch memory or Android problems, so a real run on the phone (`robot-go`, then `robot-doctor`) is the real test.

## 8. The new Nessari (v2.0, built next to the classic one)

- **Which page opens:** `data/ui.json` says `classic` or `core`. `/` opens that one; `/classic` always opens the classic page. Switched by "Try the new Nessari" (Settings > Brain) and "Back to the classic Nessari" (under ⋯ on the new page).
- **The page:** `public/core/` (`index.html`, `core.js`, `core.css`): a canvas face that follows her mood, her last line, tap-to-talk (hearing stays on the phone, `/api/hear`), and a type box. Her voice is Piper when installed, otherwise the phone's.
- **Long answers (v2.01):** an answer that runs out of room (the brain says `finish_reason: length`) is cut back to its last whole sentence on the server, so the screen, her voice and her memory all get the same ending. On the page a long answer shrinks her face and scrolls; tapping it opens the whole talk; she reads the whole answer aloud, a sentence at a time as it's written (only the first two before v2.04), and tapping her face stops her. If the answer's connection breaks before any words come (her server restarting), the page waits for `/api/status` to answer again (up to 90 s) and asks once more (if it's still gone after the first look, the page calls `NessariApp.startHer()`, once, which runs `robot --from-app` in Termux: Android closing Termux for memory takes the server and its restart loop with it, v2.05); after some words, it keeps them and says she lost her train of thought (v2.04). On the server, `send()` never writes a second status on an answer that's already streaming: it ends it with a `{done, error}` event, and an unhandled rejection is logged instead of ending the server.
- **Desk jobs (v2.02):** the new page loads the classic `quick.js` as it is, with `abilities.js` for the alarm sound and `public/core/desk.js` giving it the helpers the classic page has (file reads and writes, her voice and words through `window.Core`). In `talk()`, `Quick.handle` gets first say; if it answers, no brain is asked and `POST /api/core/turn` keeps both lines in the talk. Timers live in the same `reminders.json` and notes in `notes/`, so either page rings them. The page strips the same `[mood:…]` tags the server does before speaking, so what she says lines up with her final answer.
- **Add-ons (v2.03):** `public/core/addons.js` holds the list and the switches under ⋯ > Add-ons, saved as `settings.addons`. An add-on's own file (`public/core/addon-<id>.js`) is only loaded once it's on; its jobs go into `Quick.after` and check `Addons.on(id)` each time. When one is off and he asks for it (its `asks` pattern), she says where to switch it on. First add-on: Reading (`addon-read.js`), one back-camera still to `/api/ocr`, camera closed straight after.
- **Chat box (v2.08):** every typing box (`#say` on the new screen, `#faceBox` and `#typeBox` on the classic one) is a one-row `<textarea>` with `enterkeyhint="enter"`, so Enter adds a line. Each grows with the text to about five lines, then scrolls. On the new screen a round send arrow (`#send`, the form's submit button) takes ⋯'s place while the box has text; the classic boxes keep their Send buttons. Ctrl+Enter (or Cmd+Enter) also sends, for a plugged-in keyboard. His line breaks reach her brain as typed and show in the chat views (`white-space:pre-line`).
- **Offline brain choice (v2.07):** ⋯ > Offline brain lists the brain models on the phone (`GET /api/brain/models`, from `brainhost.js` `brains()`; shown once there are two). Picking one (`POST /api/brain/model`, `pick()`) writes it into `config.json` as `localModel`, which both her app's plan and Termux's `brain-loop.sh` read, and keeps the one before in `data/.brain-choice-prev`. Her app takes its own copy of the new model through Termux's helper if it hasn't one, then restarts the brain on it; the line under the choice shows the copy's progress and when she's ready. If the picked brain keeps dying, her app (or `brain-loop.sh`) puts the one before back, and `data/.brain-choice-note` says why for 10 minutes. A Qwen model is started with `--jinja --reasoning-budget 0` (its own chat format, no thinking out loud); `/api/core/say` also drops anything between `<think>` and `</think>`. `robot-brains get qwen` (run once by `robot-go`) downloads Qwen 4B (`Huihui-Qwen3.5-4B-abliterated.Q4_K_S.gguf`, about 2.6 GB) into `~/models` and first writes the current brain as `localModel`, so nothing switches by itself.
- **Talking:** `POST /api/core/say` streams her answer word by word. Online only if an online brain is picked and the internet is there; otherwise the offline brain, with notes sized to the phone's measured reading speed.
- **Memory:** `core-memory.js`. A talk ends after 30 minutes of quiet; the offline brain writes a short diary entry and pulls out facts when it's idle. Mood is worked out from what he says, by rules, not by the brain.
- **Speed:** her standing notes stay word for word the same between talks unless something in them changes, and are read ahead between talks (and saved to disk), so a hello costs only his words. How long it's been rides on his first line instead.
- **Measuring:** `robot-measure` (scripts/robot-measure.sh) prints free memory, restarts in the last day, the typical time to her first word for each page, and a live timed hello; then sends it with `robot-send`.
- **Not there yet:** desk jobs (timers, notes, camera). Those stay in the classic page for now.
