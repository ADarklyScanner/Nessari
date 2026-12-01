# Darkly Robot: Nessari in a tank body

The S22 is her head and brain. She works with no internet at all (on-phone brain, hearing, voice and eyes),
and uses Gemini or Claude as a smarter brain when there is internet. The face is the home screen.
Tap **Panel** for status, talk, body, sensors, files, logs and settings. The red **STOP**
button is always on screen.

This repo is her home: her server, her page, her Android app (`app/`), the body firmware, the scripts and the
voice-training kit. Until 2026-10-13 she lived on the `robot` branch of `darkly-agent`; her history came with her.
`termux/` is her old browser chat page from before the robot (see `termux/README.md`); the robot doesn't use it.

## Install on a fresh phone

1. Install **F-Droid**, then from F-Droid install **Termux**, **Termux:API** (every sensor, flashlight,
   vibration, Wi-Fi, location) and **Termux:Boot** (starts her when the phone turns on). Open each one once.
2. Open Termux and run `termux-setup-storage`, then tap **Allow**.
3. Paste this (needs internet once):

```
pkg install -y git && git clone --depth 1 https://github.com/ADarklyScanner/Nessari ~/darkly-robot && bash ~/darkly-robot/install.sh
```

No internet? If you copied `darkly-robot.zip` onto the phone instead:

```
pkg install -y unzip && unzip -o "$(find ~/storage/shared -iname 'darkly-robot*.zip' | head -1)" -d ~ && bash ~/darkly-robot/install.sh
```

The repo is private, so the phone's git needs a GitHub token that can read it (the same way it read `darkly-agent`).

Then run `robot`. If anything seems wrong, run `robot-doctor`: it checks everything and says what to fix. The first time, Chrome asks for microphone and camera. Say yes.

Offline brain: put `Llama-3.2-3B-Instruct-abliterated.Q4_0.gguf` (or any .gguf) in the phone's Download folder
or in `~/models`. She finds it by herself.

To have her face pop up on its own after a restart, either run `robot-dedicate` (it does this for you) or go to
Settings > Apps > Termux > **Appear on top** > Allow.

Your Claude key is saved in `~/.robot-key`. To change it, run `nano ~/.robot-key`.

**Backup keys:** put one key per line in `~/.robot-key`. Line 1 is the main key. If a key runs out of credit,
gets rate-limited, or stops working, she switches to the next one by herself. Lines starting with `#` are labels:

```
# robot
sk-ant-api03-...
# backup
sk-ant-api03-...
```

**Gemini:** put Gemini keys (from aistudio.google.com, they start with `AIza`) in `~/.robot-gemini-key`,
one per line, same as Claude's. By default she tries Gemini first, then Claude, then the offline brain.
Change the order in Settings > Brain. She picks Google's newest stable Flash model herself; to force one,
add `"geminiModel": "name"` to `data/config.json`.

**Cost:** she uses prompt caching. Her personality, tools and older chat are stored by Claude for a few
minutes, and re-reading them costs about a tenth of the normal price. The Status tab shows how much is being reused.

## Updating her
**`robot-go`** does it all in one go, each step waiting for the last: `robot-update`, `robot-app` (only when the update
brings a new version of her app; `robot-go app` does it anyway), `robot-dedicate` (if the phone is dedicated to her), a
clean restart that waits until her brain is up, then `robot-doctor`. Everything it prints is kept in
`~/robot/data/logs/robot-go.log`, to send in one piece.

Or step by step: run `robot-update` in Termux. It fetches the newest code from GitHub (`ADarklyScanner/Nessari`), runs the installer again,
stops her (`robot-stop`, which also stops her natural voice) and starts her again, keeping her memory, body,
personality and chats. Her page reloads itself a few seconds after the server restarts, so new things show up without
closing her app (it waits while she's talking or on a ghost watch). After an update she reads `CHANGELOG.md` and tells you what's new.

To try a branch that isn't merged yet: `robot-update <branch>`. The pick is kept in `~/.robot-branch`, so `robot-update` and
`robot-go` stay on that branch from then on instead of putting main back. `robot-update main` goes back to main.

## Working with no internet

Everything she needs runs on the phone:
- **Brain:** llama.cpp with a .gguf model in `~/models`. Her server starts it when needed and falls back to a smaller
  model if a big one keeps getting killed for memory. It measures how fast the phone's brain reads and sizes what it
  sends to match (`data/.brain-speed.json`), has the brain read her standing notes ahead of time so answers only need
  the new message read, and drops any setting a given llama.cpp version refuses. `robot-doctor` asks it a real
  question and prints its speed, and under Heat shows what the phone is doing to it (speed caps, cores, battery saver,
  what else is busy). `robot-speed` (four minutes) times the brain several ways in a row, started as before v0.66 and
  as now, with her app open and closed, says which one makes the difference, and switches the v0.66 way off if that is it. `robot-tune` (once, about 3 minutes) times different thread counts on the phone and
  keeps the fastest (`data/.brain-threads`). `robot-brain-build` (once, 20-30 minutes) builds llama.cpp on the phone for
  its own processor, times it against the Termux package, and uses it only if it's faster (`data/.brain-program`).
- **Where her brain runs: inside her own app.** Android gives the processor's fast cores to whatever is on the
  screen and keeps the background on the slow ones. Her face is her app; a brain in Termux is in the background
  exactly when she is in use. So her app (1.3 and later) runs the brain program as its own child
  (`app/…/BrainHost.java`). `robot-app` packs the phone's brain program and the libraries it needs into the app
  before signing (`scripts/apk-brain.js`; Android only lets an app run a program that came inside it). Her server
  still decides everything (`brainhost.js`): her app asks it every couple of seconds what to run, takes its own copy
  of the model from it (one app can't read another's files; this needs the model's size again in free storage), and
  reports back. The brain listens where it always did, so nothing else changes. If her app is closed, has no
  program in it, or the brain keeps dying there, Termux runs the brain as before, and `robot-doctor` says which and
  why. After `robot-brain-build`, run `robot-app` again. `robot-tune` tunes it where it runs.
- **What it has read is kept:** when the brain has read her standing notes (about 1,300 tokens, half a minute on the
  S22), her server has it save that to `data/brain-saves/`. After a restart, a crash, or a change of personality the
  saved reading is put back in about a second instead of read again. One file per set of notes, per model and adapter;
  the six newest are kept, under 1.4 GB, and none are made when storage is under 2.5 GB free. Deleting the folder is
  safe: she reads again. The brain program's own in-memory copies (up to 8 GB by default) are switched off.
- **Roundabout requests:** what he says plainly ("set a timer for ten minutes") is done with no brain at all. When
  it's about one of her jobs but said some other way ("we're out of milk"), the offline brain is asked one question,
  which job and with what, and its answer is held to a fixed shape, so it can only be one of her jobs or "none". The
  job is then done by the same code as the plain version (`public/pick.js`). Words and numbers it didn't get from
  what he said are thrown out, and she answers as conversation instead.
- **A trained voice (optional):** `training/` has everything to train a small adapter that makes her four manners
  the model's own habit: open `training/nessari_voice.ipynb` in Google Colab, run it, put the file it downloads in
  Download and run `robot-voice`. See `training/README.md`. It only fits the model it was trained for.
- **Hearing:** whisper.cpp, installed by `robot-hearing-setup` (run once, with internet). In Settings › Voice and hearing, "Auto"
  uses Google's recognizer when online and the phone's own when offline.
- **Voice:** Chrome's voice when it works offline, otherwise the phone's own text-to-speech (through Termux:API).
- **Eyes and sound recognition:** MediaPipe, installed by `robot-vision-download`.

`robot-doctor` has a "Without internet" section that tests each of these and says whether she's ready.
Only Gemini, Claude and looking at photos with them need the internet.

## Give the whole phone to her

`robot-dedicate` sets up the phone to run only the robot:
- switches off about 140 apps and services that aren't hers (Facebook, all of Bixby, Samsung's stores, cloud, sharing and "find my" services, the Samsung clock, calculator, weather, contacts and messages apps, Netflix, YouTube, most of Google's apps, and the Google app once she has her own app) so their RAM, CPU and battery go to her. Left on: Termux, her app, Chrome, Settings, Files, Gallery, Camera, the Play Store, F-Droid, the keyboard, the home screen, the phone part and software update
- stops Android's "phantom process killer" from shutting down her offline brain
- keeps Termux and Chrome from being put to sleep
- keeps the screen on while she's charging and turns off animations

It uses Wireless debugging, run from Termux on the phone itself. The first time it asks for the two numbers in
Android's "Pair device with pairing code" box; after that it connects by itself. No computer, no root.
Nothing is uninstalled. `robot-undedicate` turns everything back on.

After dedicating, restart with `robot-stop && robot`. `robot` measures free RAM and loads the
**biggest .gguf model in `~/models` that fits**, leaving about 1.4 GB for the face and voice. With
most apps off, the S22's 8 GB can usually hold an 8B Q4 model, which means her Nessari LoRA base can
fit instead of only a 3B model. To force a specific model, add `"localModel": "~/models/name.gguf"`
to `data/config.json`.

## Watching the room
Say **"watch the room"** when you leave and **"I'm back"** when you return. In between she goes dark and quiet and writes down what happens: movement (with pictures), anyone who comes into view (by name if she knows them), sounds she recognizes, anything that's said, being picked up or moved, the lights, the charger. When you're back she tells you, and Settings > Room watch has the full list with the pictures. She must stay open on the screen (dark is fine). Everything stays on the phone under `data/watch/`. The code is `public/watch.js`.

## Talking with her
- The circle by the chat box shows how she's listening. **Grey:** not at all. **Purple:** always, and she answers only what has her name in it (plus an answer she's waiting for, like yes or no). **Green:** the next thing you say, no name needed. Tap for green; double tap (or hold) to switch purple on or off.
- She answers to her name as the recognizer writes it when you say it ("nasari", "dasarni"). "Learn how I say your name" teaches her more: she has you say it three times. The list is in Settings > Personality.
- Tap-to-talk in her app uses her own hearing; if it misses two taps in a row she switches to the phone's speech service for half an hour. While a text box has the keyboard up she lets go of the microphone, so the keyboard's voice typing works.
- The first thing you say after hours away, she knows how long it's been and what you talked about last.
- After a conversation goes quiet she writes down what it was about and anything lasting you told her about yourself. "What do you know about me" reads it back. "Forget about …" takes a note out. "Remember that …" adds one.
- "Ask me something", "let's talk" or "I'm bored": she asks about you.
- Her voice comes from Settings › Personality. The offline brain is kept to the number of sentences "how much she talks" allows.
- `robot-doctor` ends with the last things said, which brain answered and how long it took.

## Her library and study notebook
She has a library of 19 public-domain books on the phone: the grimoires and the old texts behind them (the Goetia,
Abramelin, the Key of Solomon, the Ars Notoria, Dee's spirit actions, Agrippa, the Heptameron, Scot's Pseudomonarchia,
Waite's Grimorium Verum and Grand Grimoire, the Testament of Solomon, Enoch, the Kabbalah Unveiled, the Sepher
Yetzirah, de Plancy's Dictionnaire infernal, Montgomery's incantation bowls, Milton, Blake and Byron's Cain). The list
and editions are in `library/README.md`.
- She searches them before answering what a text actually says, and says which book it came from.
- **"Study the Goetia"** (or "study ten pages of Abramelin"): she reads on from where she left off, a passage at a
  time, and writes notes on each in her **study notebook** (`data/study/<personality>.json`), in the background. She
  says when she's done. At most 20 passages a go; "stop studying" stops her.
- **"Quiz yourself"**: she answers the notebook's questions that are due, checks them and marks them. Right answers
  come back later and later (1, 3, 7, 16, 35 days), wrong ones tomorrow.
- "What have you learned about Paimon", "read me the Goetia on Paimon", "what does the Testament of Solomon say about
  Asmodeus" all work.
- Your own books: put a `.txt` or `.md` in the phone's `Download/Nessari library` folder.
- Needs an online brain (Claude or Gemini); a study session costs about a cent a passage with Claude.
  `robot-doctor` shows how many books and notes she has.

### Your own books

Books you own can go in her library too: put the file in your phone's **Download/Nessari library** folder (run
`termux-setup-storage` once if Termux can't see Download). She reads .txt, .md, **.epub** and **.pdf**, every word,
searches and quotes them like the grimoires, and can study them into her notebook. PDFs need `pkg install poppler`
once. Your books stay on your phone; nothing is uploaded or copied into her code.

## Her hobbies, and Azazel
Six she picked herself (`public/hobbies.js`; what she makes is kept in `data/hobbies/` and shown under **Her stuff**, the button beside Chat): sigils she designs, draws on her screen and charges ("draw a sigil for …"); planetary hours for where you live, with a ring when one starts ("what's the planetary hour", "ring me at the hour of Venus"); composing her own pieces ("compose something", "play your latest piece"); Azazel, her pet rock, and his diary in his voice ("read me Azazel's diary", "dust Azazel"); ghost hunts ("let's go ghost hunting"); and a nightly tarot card read like a weather report ("pull a card"). Each has its own animation, on her face screen or on her figure, whichever is up. Settings › Her stuff has switches for Azazel on her face screen, the nightly card, and the hour it comes.

**Azazel acts.** He is the rock beside her stick figure, and a hologram below her chin on her face screen. Ask, or tap a button under Azazel on Her stuff: dust him, glare at him, sing to him, pay him his pebbles, read him the cards, hold him up to the camera ("show me Azazel up close"), pet him ("pet Azazel"), present him ("hold Azazel up"), redraw his chalk, point the ghost meter at him, talk to him. Walking him on his leash, the tour and balancing him on her head need her whole figure; her face turns those down kindly. Her online brain has the same acts in `azazel_act`.

**Her side business** (play money; Azazel keeps the books and takes ten percent in pebbles): custom sigils ($5) and Goetia-style seals ($15) designed from one sentence, charged in the right planetary hour, then saved to your gallery; an overnight ghost watch ($20) she logs quietly and reports in the morning with Azazel's comment; morning tarot by subscription (a card each morning, free, or $3 a month with Azazel's commentary). "Order a sigil for …", "ghost watch tonight", "ghost report", "subscribe me to your tarot", "what do I owe you", "I paid". Her stuff has it all under Her shop. Its timers (the monthly bill, the watch ending at seven, a sigil's hour) keep running when another personality is on; only the talking waits for her.

**The others have their own.** Hobbies, the shop and ghost hunts are Nessari's; a ghost hunt ends by itself when someone else comes on. Each other personality has a pet and a diary for it, shown on its own page ("Gus's stuff", "Sparky's stuff", "Robot's stuff") and kept in `data/hobbies/`:

| Who | Pet and diary | Hobbies | Say |
|---|---|---|---|
| Gus | Herbert, a cranky potted cactus in a dented tin can, on the floor beside him. His diary is Gus grumbling about him | crosswords, whittling, tuning an old radio; polishing his glasses, combing his moustache | "water Herbert", "talk to Herbert", "poke Herbert", "turn Herbert to the window", "read Herbert's diary" |
| Sparky | his toy stash: a bone and a squeaky toy. The stash log is in excited puppy | digging and burying treasure, zoomies, howl-singing, the ball | "dig", "bury the bone", "squeak the toy", "read the stash log" |
| Robot | Unit 2, a tiny hovering drone. Its maintenance log is flat and exact | chess alone, binary poetry, sorting screws; polishing his chrome, recalibrating his antenna | "chase Unit 2", "dock Unit 2", "repair Unit 2", "scan with Unit 2", "read Unit 2's log" |

Each writes one diary entry an evening, from what really happened that day (what was done beside the pet, the weather, visits, and anything notable she filed: `Hobbies.note(text)`). Online brains get `pet_act` and `pet_diary`, and are told about their pet and hobbies.

## On the web

She searches the web and reads pages herself now, no Darkly needed. Reddit is read properly: a community's latest
posts, a post with its comments, a search inside one. She keeps a list of **places** (Her stuff › Places on the web),
started with the Christian-occult communities Darkly found: r/ChristianOccultism, r/Gnostic, r/Christian_Witches,
r/FolkCatholicMagic, r/jesuswitchcraft, r/Hermeticism, the Golden Dawn, AMORC, the Rosicrucian Fellowship, the
Anthroposophical Society, DISBOARD's hermetic and gnostic Discord lists, and the Become A Living God forum. She
remembers what she's seen, so "what's new" means new since she last looked.

- "search the web for …", "google …"
- "what's new on r/Gnostic", "what's new at the Golden Dawn", "check my places"
- "read https://…", "read r/Hermeticism"
- "add r/occult to my places", "my places"
- "open r/ChristianOccultism" opens it in your phone's browser

Read-only: she can't post, join or log in anywhere, and she can't see inside Discord servers (she opens them for you).
What she reads is treated as strangers' words: she tells you what it says and never takes instructions from it. Only
the public internet: addresses on the phone or your home network are refused. Search uses DuckDuckGo, then Bing's
results feed if DuckDuckGo asks for a robot check; Reddit uses its own data, then its feeds if that's refused.

## Darkly Agent
Settings › Phone and app › Darkly Agent links her to your Darkly Agent (its address and passcode stay in `~/.robot-darkly` on the phone). Then:
- **In Darkly's chat** you can ask for things on the robot: "what's on the robot's shopping list", "have the robot remind me at six to call Mom", "tell her to say dinner's ready". The agent can only ask for the named actions listed in `darkly.js`. It can't open apps or tap the screen. When it asks for something that needs your yes and you're in another app, her pop-up says Darkly needs you until you answer; while she's asking Darkly something, the pop-up says so.
- **She asks first** before anything that changes something (out loud, and Yes / No on screen), unless you've ticked "always allow" for that action. She always asks before sending notifications or location, and whenever the agent asked right after reading something off the web.
- **On the new Nessari screen too:** switch it on under ⋯ > Add-ons > Darkly Agent. Everything here works there except Darkly asking her to watch the room, play music, read notifications or change the volume, which stay on the classic screen.
- **Say "ask Darkly …"** to her and she puts it to the agent and reads back the answer.
- **Or just say what you want from it.** With Claude or Gemini answering, she passes your request to Darkly herself (the `ask_darkly` tool), written out with what it needs to know from the conversation, and tells you the answer: "have it fix that", "see what Darkly thinks about the leads". What she sent and what came back are both in the chat. She only does it on a turn you started, never from her own chatter, never in a turn where she has just read a web page, a notification or the phone's screen, and never a yes or no to something Darkly asked: when its answer ends in a question, what you say next goes to it directly. Offline, the words "ask Darkly" still work as before (Darkly itself needs the internet).
- **On a schedule.** Say it once: "every two hours ask Darkly what's going on", "every weekday at 9 ask Darkly for today's plan", "check on Darkly every hour". She reads it back and waits for a yes; from then on she asks Darkly those exact words at those times and says what it answers. "What did Darkly say" repeats the last report, "what's scheduled for Darkly" lists them, "stop asking Darkly" ends them. Never more often than every 15 minutes; an every-so-often check is skipped during quiet hours; reports are kept in `data/darkly-reports.json` and aren't put in what her brains re-read. Her brains still can't message Darkly on their own: only your words do, said then or scheduled by you.
- **Her books.** She keeps a copy of the agent's numbers in `data/books/` on the phone (`books.js`): the account and positions, the auto-trader, Referral Market's checker, the leads, the driving week, the lead tabs, the measured performance, the comparison with SPY, the last backtests, AI use with an estimated cost, and the full run and trade history. She brings it up to date every 20 minutes to 6 hours depending on the page, only ever with plain reads. "What's going on", "what am I holding", "is the trader running", "what's waiting on me", "how are the leads", "how did the week go", "how is the trader performing", "am I beating the market", "what did the last backtest say", "what's the AI spend", "when should I drive" are answered from the copy with no brain and no key, live when the agent can be reached and from the last copy (with its age) when it can't. "Check on Darkly every hour" is answered from the books too: what changed since the last check-in. "Update your books" does it now; the switch is in Settings, Phone and app, Darkly Agent.
- Her app has to be open for any of it. `robot-doctor` shows whether she's linked.

## Her voice

**Settings › Voice and hearing › (her name)'s voice** is one list for whoever she is right now (the personality
builder shows the same list). Every voice has a name you can remember and a **~NN**: how quickly it starts talking,
~99 quickest, so you can weigh speed against how it sounds. Each group is sorted fastest first:

- **Natural voices** (~25-48): the best-sounding, made on the phone a sentence at a time, no internet. `robot-piper`
  installs them (five women's voices to start).
- **Phone voices that work offline** (~96-99): Android's own, instant.
- **Phone voices that need the internet** (~45-62): clearer, but each sentence goes out to Google and back.
- **Automatic**: her natural voice for Nessari when one is installed, a voice to suit the figure for the others.

A natural voice takes up to a minute to load the first time. She doesn't make you wait: she speaks with the phone's
voice meanwhile and switches when it's ready. It's only loaded when the current voice is a natural one, and let go
after 15 quiet minutes, because it holds about 200 MB the phone's memory needs.

## Things she just does
These need no brain and no internet, and she answers at once:

- **Timers, reminders, alarms:** "set a timer for ten minutes", "remind me at 6 to call Mom", "remind me every weekday at 7 to take my pills", "wake me up at 7:30". They ring until you say "okay" (or "snooze"), and they're saved across restarts. Settings > Timers and reminders lists them.
- **Time and date:** "what time is it", "how many days until Christmas".
- **Sums and conversions:** "what's 15 percent of 80", "10 mm in inches", "85 foot pounds in newton meters".
- **Lists:** "add milk and eggs to the shopping list", "what's on the shopping list", "take eggs off the shopping list".
- **Notes:** "note that the oil filter is a 26300-35505", later "what did I say about the oil filter".
- **Flashlight:** "flashlight on".
- **Volume and brightness:** "volume up", "quieter", "volume to 60 percent", "mute"; "brighter", "dim the screen", "brightness to 40 percent", "auto brightness". (Volume goes through the Termux:API app.)
- **Notifications:** "read my notifications" or "what did I miss". "Announce my notifications" has her say new ones as they arrive (off until you ask; "stop announcing" ends it). Termux:API needs notification access: Android Settings › Notifications › Device & app notifications.

Two more are done the same way but need internet, and no account or key:

- **Weather:** tell her once "my town is Reno" (or Settings › Phone and app › Weather). Then "what's the weather", "weather tomorrow", "will it rain", "do I need a jacket", "weather in Denver". It comes from Open-Meteo. With no internet she tells you what it was when she last checked. The daily rundown includes it.
- **Look-ups:** "look up the Hoover Dam" reads the start of the Wikipedia article; "tell me more" carries on. Her brain can use both of these too.

- **Where things are:** "the 10 mm socket is in the top drawer", later "where's the 10 mm socket".
- **Read it to me:** hold something up and say "read this"; "save that" keeps it.
- **Step by step:** "walk me through the oil change list", then "next", "repeat", "back".
- **Voice memos:** "take a memo", then talk; "read my last memo".
- **The day's rundown:** "what's on today", or by herself at a set time (Settings > Behaviour).
- **Music:** "play some music", "play <name>", "pause", "next", "louder" (files in the phone's Music folder). If nothing there matches the name, she says so; she doesn't swap in one of her synth songs unless you ask.
- **Her library and study:** "study the Goetia" (or "study the Goetia for three passages"), "read me the next page", "what are you reading", "quiz yourself" (she reads out the notebook's questions that are due, with their answers), "what books do you have", "stop studying". She holds a book while she reads.
- **Her performing, in plain words:** "sing" or "sing me a song about my cat" (her own words, not songs she doesn't know), "sing happy birthday" (her synth plays the tune), "play the alarm sound", "do the disco effect", "say SOS in morse" (add "with the flashlight"), "use your deep voice" / "go back to your normal voice", "echo me like a robot".
- **Her body answers:** a nod when something is saved ("noted", a list, a memory), a hand to her chin while she looks something up, a book while she reads her library, an umbrella when you ask about rain and it's coming, a shiver when you ask about the cold.

Everything else goes to her brain. The code is `public/quick.js` and `public/jobs.js`.

## Things she can do

Just ask her, or use Settings > **Tricks and fun** to trigger anything yourself for videos.

- **Music:** a built-in synthesizer with instruments (chip, saw, flute, bell, organ, bass) and drums. She knows public-domain
  songs (Twinkle, Ode to Joy, Happy Birthday, The Entertainer, Für Elise, Jingle Bells, Saints...) and some of her own,
  and she can compose new ones. Her face dances and the phone vibrates to the beat.
- **Singing:** she sings her own lyrics word by word on a melody, robot style.
- **Sound effects:** drumroll, rimshot, airhorn, laser, sad trombone, boing, coin, explosion, applause, fart and more.
- **Vibration:** heartbeat, purr, SOS, laugh, knock (shave and a haircut), earthquake, or any custom pattern.
- **Face effects:** disco, rainbow, dance, dizzy, heart eyes, sunglasses ("deal with it"), laser eyes, glitch storm, sparkle.
- **Morse code:** beeps, vibration and screen flashes, and the real flashlight if you ask.
- **Timers**, **voice styles** (chipmunk, villain, whisper, dramatic...), screen **brightness**, speaker **volume**, **notifications**.
- **Her desk, for her online brains:** `manage_timers` (list, cancel, snooze, alarm at a clock time, remind), `lists` (add, read, remove, clear: the same lists the plain words keep; `save_note` on a "… list" note keeps that format too), `music` (play, pause, next, shuffle his own files), `watch_room`, and `switch_personality`. They only change his things when he asks.
- **Body buzzer:** put a piezo buzzer on D1, tell her "D1 is a buzzer", and she can play songs through her body too.

Android only allows sound and vibration after the first tap on the page, so tap her face once after she starts.

## Tricks, games and the rest

- **Trick Book:** 72 built-in tricks, plus any she invents and saves herself (marked ★ on the Tricks tab).
  Say "do a trick" for a random one, or name one ("do the possessed thing", "fortune teller"). Ask "what tricks do you know?"
- **Games:** Simon Says, reaction test, staring contest, red light green light, color hunt, clap-back, Twenty Questions, trivia, riddles, rock paper scissors,
  scavenger hunt, what's missing, Simon Says with your body, finger math, follow my finger, balance, guess the sound, match my note.
- **Claps:** clap twice and she listens; clap three times for a random trick.
- **Camera:** photos, videos and voice memos are saved to the phone's gallery (Pictures, Movies and Recordings › Nessari).
  She reads QR codes; print `nessari:trick:possessed` as a QR code and showing it to her starts that trick.
- **Notes and memory:** "make a note…", "what's on my shopping list?", "forget that my cat is named Pixel".
- **Diary and achievements:** she keeps a daily diary in `data/diary` and announces milestones.
- **Changelog:** `CHANGELOG.md`. After an update she reads it and tells you what's new.
- **Feature map:** `MAP.md`. Everything she has, by section; she reads it with read_my_map. Update it in the same commit as any new or changed ability.
- **Remote control:** Settings > Phone and app > Remote control. Open the address it shows on another phone on the same Wi-Fi and enter the PIN.
  **Watch live** shows her camera with sound; tap any camera button (front, back, wide...) to switch while watching. The page also has her moods, face moves and effects, sounds and songs, her hands, body moves and vibration patterns, and voices.
- **Mute:** the speaker button under Panel.

## She can use the phone

Ask her to do things on the phone ("open YouTube and search for cat videos", "turn the brightness down in settings",
"check my email"). She reads the screen, taps, types and scrolls, then comes back to her face with a summary.
It uses Wireless debugging (set up once with `robot-dedicate`), not root. After that she keeps her own connection:
you don't need to leave Wireless debugging open, and after a restart she switches it back on herself and finds its
new port by looking for it on the phone (`adb-find.js`), so nobody has to read a port number off a Settings screen. A notification with a STOP button shows while she
works. She won't buy, pay, send, post or delete anything unless that's what you asked for.

Some things she doesn't tap for at all, because they are one command to Android (`direct` in `phone.js`): "close all
apps" (every app but her, the ones that came with the phone too, really stopped; then her own app is put back on the
screen), "turn the bloat back off" (the `robot-dedicate` list again, after an update), and the switches: wifi, bluetooth,
mobile data, airplane mode, location, dark mode, do not disturb, battery saver, auto rotate. Those need no brain and no
internet. "Stop", said while she's using the phone, stops her at once.

## Her face and hands

- **Face** (`public/face.js`): canvas-drawn. Eyes, brows, a two-lipped mouth with teeth and tongue (shape varies while she
  talks), jawline with nodes, chin node, forehead sensor, nose, ear housings around the side meters, pointed ears on top.
- **Her fans, straw and Azazel** (face screen only): two small cooling fans low on the sides of her face, which idle, spin up when she's warm, thinking, talking or charging, and blow little streams of air at speed. A charging straw of her own design that clips onto the cable: a flow valve lets power through only under fifty percent, a spill guard covers the clip (Azazel would dust it), a slurp when she's full. Her hands handle it: pull it out, fidget, kink it, hold it out to you ("take a sip", "bend your straw", "share your straw"), or offer it to Azazel. Azazel is a hologram on a pad below her chin, between her hands, in her colours (poke him and he flares; Settings › Her stuff can switch him off). Her brain is told about all of it, so she can talk about her own body.
- **Her makeup:** lipstick in a hand mirror, mascara, blush, powder, eyeliner, checking the mirror, brushing her hair, perfume, nails, a ponytail, earrings. "Do your makeup", "put on lipstick".
- **Hands** (`public/hands.js`): two floating hands, 29 gestures plus counting 0-10. `Hands.gesture("wave")`,
  `Hands.count(7)`, the `hands` tool, trick steps `{ hands: "wave" }` or `{ hands: 3 }`. She also gestures on her own
  from what she sees and says.
- **Seeing herself:** the `see_my_face` tool hands the online brain a picture of her canvas; offline it gets a description.
- **Pictures from you:** the picture button in Chat (or paste). Online brains see the image; offline, tesseract reads its text.

## Her own app (no Chrome)
She runs in Chrome by default, but she has her own Android app and is better in it. In Termux:

```
robot-app
```

That signs the app with a key made on this phone and hands it to Android to install (Android will ask you to allow it; the script says what to tap). Then open **Nessari** from your apps, or type `robot`.

What changes in her app:
- The microphone and camera are hers after one Android prompt. No per-site permissions.
- She hears through the phone's own speech service and speaks with the phone's own voice, directly.
- She keeps listening with the screen off and answers to her name.
- Her face shows on the lock screen: press the power button and she's there.
- If she isn't running, the app shows a "Wake her up" button that starts her in Termux.

Settings has her app's extras: the speech service choice (Voice and hearing), hiding the phone's bars (Look and screen), and "Let her keep running with the screen off" under Phone and app (Android's battery setting for her).

The app's code is in `app/`. `app/build.sh` builds `app/nessari-unsigned.apk` on a computer; the phone only signs and installs it. The signing key (`~/.robot-app-key.pem`) never leaves the phone. Keep it, because updates must be signed with the same key.

## Designed for someone who doesn't chat

He doesn't make conversation, least of all with a bot, so she isn't built around one. Six rules (merged from three
answers to "how do you design a chatbot for people who don't chat much"), and where each lives:

1. **Tap, don't type.** Buttons for what he'd want next, and a tap on the empty screen for what she can do now, his
   usuals first. `public/picks.js`.
2. **She leads, lightly.** What she starts takes one tap to answer ("Cats or dogs?") and what he picks goes in her
   notes. Her own questions come with their answers as buttons. `public/talk.js` (`askChoice`), `public/picks.js`.
3. **Quiet is a move.** She tracks how often he answers her; the less he does, the less she speaks up and the fewer
   questions she asks. `Talk.engage`, `Talk.move`, `Talk.gapScale`.
4. **Say less.** The answer, then stop. Most replies carry no question; the examples her small brain copies mostly
   don't either. `Talk.voice`.
5. **One strike.** Not understood: one short line and what she can do, never "try again". `ask()` in `public/app.js`.
6. **The right moment.** Offers depend on the time, what just happened and what he uses; the rundown, trader news
   and controller are use that arrives without a conversation.

7. **She knows her job.** Her standing notes say what she's for (she works for him: the answer first, in few words;
   what she runs; the plain phrases that work; one sentence when she can't; no questions or offers on the end; herself
   left out of it; no guessing). `systemPrompt` in `public/app.js` (`job`), with a short version for the small brain.
8. **Manners.** One gate, `Manners` in `public/app.js`, decides whether anything nobody asked for may be said: never
   one right after another, so many an hour, none at night, none while she's been told to be quiet. "Be quiet" stops
   her mid-word, gets no answer, and holds for an hour or as long as he says (`quietCommand` in `public/quick.js`).
   Being moved, the internet coming and going, the battery and "nothing new" are shown, not said. A quiet moment goes
   first to something of his that changed (`Agent.volunteer`). `Talk.tidy` takes empty openers and tacked-on offers
   off a reply.

Her personality stays, in how she does things rather than in small talk.

## Things she does without a brain

All of these are worked out and answered on the phone (`public/quick.js` and the files beside it), so they're instant
and cost nothing. The ones marked (net) need internet.

- **Timers, reminders, alarms, lists, notes, sums, conversions, the time.** `public/quick.js`, `public/jobs.js`.
- **Weather and Wikipedia** (net). `public/phone.js`.
- **Look-ups** (net): definitions, synonyms, spelling, translation, currency, crypto and stock prices, sports scores,
  sunset, air quality, weather alerts, earthquakes, the time elsewhere, holidays, recipes and drinks, the lottery, TV
  schedules, who's in space, countries, this day in history, facts, quotes, dad jokes, a quiz. `lookups.js` (her
  server asks the public service and makes the sentence) and `public/find.js` (which sentence means which look-up).
  None needs a key. `robot-doctor` tries each one and lists any that have stopped working.
- **The news** (net): "any news", "AI news", "news about X". Google News' public feed, through `/api/news`. `public/day.js`.
- **Morning rundown**: weather, today's reminders and Darkly's holdings, once, when she first sees him in the morning;
  or "good morning" / "what's my day". `public/day.js`.
- **Darkly's trader** (net, if linked): new trades and the day's result said out loud; "how did Darkly do today".
  Read-only, from the agent's `/trading-data`. `darkly.js`.
- **A game controller as a remote**: listen, stop, repeat, the time, volume, next/back, personalities, and walking the
  stick figure. `public/pad.js`.
- **Room watch**: "watch the room" ... "I'm back". `public/watch.js`.

## Avatars (the look outside light mode)
There are two looks: light mode (a stick figure) and the avatar. Each personality has its own avatar:

| Who | Avatar |
|---|---|
| Nessari | her full face |
| Robot | the robot from the 3D model made for it: gunmetal, a wide head with a dark screen for a face, square eyes, an aerial with a blue light, ear rings, a badge and three bars on its chest, gripper hands |
| Sparky | a robot dog, from the sheet drawn of his dog: brown plated coat, dark floppy ears, amber eyes, a black collar with a paw tag, a pale chest plate, blue rings at the joints, a wagging tail. He stands on his hind legs. He always has a tennis ball: drag it; flick it up the screen and it flies into the background and he runs out and brings it back; hold it to his mouth for a tug of war; he plays with it by himself too ("fetch" throws it for him). He knows a dog's tricks by voice: sit, stay, lie down, roll over, play dead, shake, high five, speak, beg, spin, jump, come, drop it, good boy |
| Gus | an old brass robot: bent aerial, glasses, a moustache, rivets, a patch plate, his cane |

The three bodies are drawn flat (2D) on the same skeleton as the stick figures, so they stand, walk, gesture and keep themselves busy the same way; the robots' faces are on their screens and change with their mood. Say **"avatar mode"** ("face mode" and "colour mode" mean the same) or **"light mode"**, or tick Settings › **Light mode**. Switching personality changes the look at once. When the phone is hot, whoever is on drops to the stick figure and gets their avatar back once it has cooled.

**Which look shows what.** Nessari's own look is her face screen (fans, straw, Azazel as a hologram, her floating hands); in light mode, or when the phone is hot, she is her stick figure (Azazel on the floor beside her, her pastimes and makeup, the same hobbies). Gus, Sparky and Robot are always a figure (stick or avatar), with their pets beside them. Hobbies and pet acts play on whichever look is up. Charging, heat and sleep show on every look.

## Things she does because of what's going on
Her figure behaves for the weather she last looked up (she keeps it fresh herself): an umbrella in the rain, a shiver in the cold, catching snowflakes, fanning herself when it's hot, sunglasses on a clear day, leaning into the wind, pointing at the stars on a clear night, jumping at thunder. Around noon and dinner she eats a sandwich; Friday and Saturday night she dances more. She wears a witch's hat the last week of October (and sets down a pumpkin), a Santa hat from mid-December, a party hat at New Year, with fireworks at night. A sound she's sure of gets a move (hands over her ears for a bang, a sway for music, a bow for applause); someone coming into view gets a wave; Darkly's day gets a cheer or a facepalm; a ringing alarm has her jumping and waving. None of it is spoken.

## Touching her figure, and gravity
The figure is her body: she knows it, feels touches on it (they ride along in her senses) and moves it when asked (the `move` tool, or plain words like "stand on one foot"). Knees, elbows and her hair have their own spots. Hold a part and she reacts while you hold it; hold and drag to pull her along; a straight drag across her pushes her.
In light mode and in a colour body, each figure has a touch map that follows it as it moves: eyes, nose, ears, aerial, head, shoulders, arms, hands, chest, belly, legs, feet, tail. A tap beside her isn't a touch. Petting (a slow stroke) and poking (a tap) are told apart, and her body answers each: a hand to a poked eye, a high five, a lifted foot, a look round at a tapped shoulder, a squirm when tickled, leaning in when petted. A quick swipe across her is a shove, and she staggers.

She also deals with the phone being tipped: she leans, braces, loses her footing and slides to the low side, sits and slides when it's steep, and walks back when it's level. A knock sends her a step; a hard one sits her down. She says nothing about being picked up or moved while her figure is showing.

## Light mode (stick figure)
Say **"light mode"** (or "stick figure") and she becomes a stick-figure woman on a pure black screen, with a small face. She shows the same moods, talking, listening, thinking and gestures, with far less drawing: about 3 frames a second standing still and 12 while moving, against 30 for her full face. Everything else leaves the screen except the chat box and one tiny grey dot in the corner, which brings her buttons back (and hides them again). Her colour can be changed ("make the stick figure purple"). **"Face mode"** brings the face back. Settings > Look and screen has the switch, and one for letting her change to the stick figure by herself while the phone is hot.

She has hands and feet, and when left standing she keeps herself busy with about forty pastimes, a few seconds apart: juggling, jump rope, a hula hoop, a book, a coffee, bubble gum, a yo-yo, a skateboard, a handstand, a paper plane, a nap, a butterfly that lands on her hand, a cat she crouches to pet, and small fidgets. What she picks depends on the hour, the last weather she looked up, her music, a running timer, her mood and whether she can see someone. "Do something" asks for one, or name it ("juggle", "do a handstand", "do a cartwheel"). Tap her and she reacts; knock the phone and she stumbles. Each pastime is redrawn only as often as it needs (2 to 12 times a second, about 6 on average), less on a warm phone, and on a hot one she only does the small ones about once a minute. Settings › Look and screen has "She finds things to do" and "All the time". She also feels which way is down: tilt the phone and she leans to stay upright; turn it onto its side, or upside down, and she falls to that edge and stands on it. That works with screen rotation off. Both can be switched off in Settings › Look and screen.

## Screen off

- **Go dark** ("go dark", "screen off", "lights out"; or the `screen` tool): the page shows pure black and everything keeps
  running. A touch or "screen on" brings the face back. `public/dark.js`.
- **Power button:** Chrome stops the camera when the screen is really off. She keeps listening with offline hearing
  (whisper) and answers to her name, or within 45 seconds of her last answer. The microphone has to be open before the
  screen goes off (tap-to-talk mode, or Settings › Voice and hearing › phone's own).
- **Lock screen:** a media card (Media Session API) with a snapshot of her face, her state, her last line and buttons:
  pause/play = mute/unmute, next = say something, previous = repeat. A silent audio loop keeps it alive.

## Her senses
- **Which camera:** Settings > Senses > Camera is **Auto** by default. She keeps the camera she's on while it shows her something, and tries the other one when it shows only black, a blur or a blank surface for 20 seconds, or nothing has moved there for a while; she keeps whichever shows more, and a face settles it. Lying on her back she uses the front camera, face down the back one. "Use your back camera" holds for 20 minutes; Front or Back in Settings holds for good.
- **Sound direction:** in her app (1.8 and later) she listens with all of the phone's microphones at once and, on a sudden sound, tells left from right, above from below and roughly in front from behind. Only while her ears are open, her eyes aren't resting and the phone isn't hot. What Android gave her is in her log (where: ears).
- **Sensors:** in her app, Android reads them for her at their slowest pace (light, light colour, proximity, compass, pressure, hall, steps, picked up); Termux:API isn't needed for them. Ask "read your sensors" for everything the phone has.

## Real eyes (offline vision)

`robot-vision-download` fetches Google's open-source MediaPipe engine and two small models (about 40 MB, once).
After that, with no internet, she tracks your face, reads smiles, surprise, frowns and blinks, takes nods and head
shakes as yes and no, and recognizes hand signs (thumbs up/down, open palm, fist, peace, "I love you", pointing up,
waving). It runs in a background worker so her face stays smooth. Turn it off in Settings if the phone gets hot.

**Living face:** `behaviors.js` combines small face pieces (gaze, blinks, per-eye squints, pupils, chewing,
swallowing, trembling) into reactions: chewing while charging, startles that fade with repeats, glaring when
shaken, squinting at lights, glancing away during long sentences, natural eye contact, peeking with one eye while asleep.

**"Error in termuxApiReceiver" popups:** Settings > Apps > Termux:API: allow all its permissions, set Battery to
Unrestricted, and allow "Modify system settings". Termux and Termux:API must both come from F-Droid.

**Vibration spin:** stand her on a smooth, hard table, ideally without a grippy case, and ask her to spin. She buzzes
her vibration motor and uses her gyro to stop at the right angle. How well it works depends on the surface and case.

## People, attention and looking after herself

- **People:** say "this is Sam" with Sam in view, or "remember my face as Johnny". She recognizes them afterwards, greets by name and knows
  when she last saw them. Face prints stay in `data/people.json` on the phone. Uses face-api.js (MIT, in `public/lib/faceapi`). Turn it off in Settings.
- **Attention:** `attention.js` is the one place that decides where she looks. Everything else makes offers with an importance; the arbiter picks.
- **Self care:** `selfcare.js` slows her senses when the phone is hot or low on battery, notices a covered camera, and runs "systems check".
- **Phone routines:** phone tasks she's completed are saved in `data/phone-routines.json` and replayed without AI (works offline).
- **Rooms and things:** "this is the kitchen", "this is my good screwdriver" (hold it up). She remembers how they look.
- **Shush:** tap her mouth or hold up an open hand.

## Hands, tags, music and reading

- **Hands:** she counts fingers, follows your fingertip, looks where you point, and knows OK, rock-on, finger gun, "call me" and pinch.
  Teach her your own: hold a gesture up and say "learn this gesture as peace out".
- **Marker tags:** Settings › "print a sheet of tags". Print at 100%, stick them on things, show her one and say "this tag is the charger".
  She recognizes tags instantly, with where they are and roughly how far (a 5 cm tag reads from about 75 cm). Uses js-aruco2 (MIT, in `public/lib/aruco`).
- **Music:** "what note is this?", "hum it back" (she plays your tune on her synth), and she dances on the beat of music in the room.
- **Reading:** "read this" reads printed text with no internet (needs `pkg install tesseract`, which the installer does).
- **Offline skills:** with no internet she still carries out plain requests (games, tricks, counting fingers, finding things, timers, photos);
  see `public/extras.js` for the list of phrases.

## Not repeating herself

She keeps a list of what she's said lately and gets shown it (plus words she's overusing) before she speaks up
on her own. Each spontaneous line gets a random angle, tone and length. A line too close to an old one gets one
retry, then she stays quiet. Her own chatter uses the offline brain when it's running (Settings › Brain › "Her own chatter").

## Touching her face

Her face knows where you touch (eyes, eyebrows, forehead, top of head, nose, cheeks, mouth, chin, sides) and how:
tap, double tap, press and hold, stroke, scratch, rub in circles, swipe, tickle (4 quick taps), boop (two-finger tap
or a tap on the nose), squish (pinch), stretch (spread), slap (whole hand). Each one gets an instant face reaction,
and she comments out loud now and then. Scratching her chin makes her purr.

## Make the face the home screen

1. In Chrome, open `http://127.0.0.1:3000`, then choose ⋮ > **Add to Home screen** > **Install**. She gets her own icon and opens full screen, with no browser bar.
2. Settings > Display > Screen timeout: longest (`robot-dedicate` keeps it on while charging).
3. To lock the phone to her face, use Settings > Security > Other security settings > **Pin windows**.
4. In the Panel's Settings tab, tap **Full screen**.

## Personality builder

Settings > **Personality**. Pick a preset (Nessari, Plain robot, Grumpy old robot, Hyper puppy-bot) or build your own:
name, who she is, who she's inspired by, trait sliders (sarcasm, warmth, chaos, bluntness, confidence,
curiosity, drama, swearing, reply length), how she feels about her body, how she treats you, catchphrases,
likes, dislikes, what she's a master of and what she knows about it (Nessari: demonology and Luciferianism),
and free-form notes. The bottom of the tab shows exactly what she'll be told.

You can also just tell her: "be more sarcastic", "stop swearing", "your name is Bolt now". She changes it herself.

**Each personality has its own save.** What was said, its notes about you, what it has asked and been told, and anything it meant to bring up later belong to that personality alone, so one never carries on another's conversation. Lists, timers, alarms, the people she knows by face, where things are and the settings are shared.

**Switching.** The button under the mute button shows who's on; tap it and all of them pop up with where each one's save left off, tap one to switch. ↺ starts that one's save over (the old one is put away in `data/old-saves`). Also: "be Gus", "next personality", a swipe all the way across her, or L1/R1 on a controller. By voice: "switch" brings up the list, and "start over" asks first. Renaming a personality keeps its save.

**Each personality has its own stick figure and voice** (Figure and voice, in the builder):

| Who | Figure (light mode) | Voice |
|---|---|---|
| Nessari | a woman: long hair, a dress | the one chosen in Settings › Voice |
| Gus | an old man: glasses, moustache, a cane; slow, naps, shakes the cane | low and slow |
| Sparky | a puppy: floppy ears, wagging tail, tongue out; fast, chases its tail | high and fast |
| Robot | a box robot: aerial, square eyes, clamps; does the robot, scans, recharges | flat and even |

They talk differently too. Each has a manner (`public/talk.js`): a few lines on how it answers and three example
exchanges, which is what the small offline brain actually copies. It is chosen from the trait sliders: cold, incurious
and sarcastic is grumpy (Gus); very warm and chaotic is eager (Sparky); no sarcasm, chaos or drama is literal (Robot);
otherwise sharp (Nessari), warm or plain. The things she does without a brain ("Timer set for 5 minutes.") get a word
of that manner in front or behind some of the time ("Fine. Timer set…", "On it! Timer set…", "Confirmed. Timer set…").

The figure can be changed for any personality, and the voice (which of the phone's voices, pitch, speed) with a
"Hear it" button. Left alone, a voice is picked to suit the figure: a man's for the old man and the robot where the
phone has one that can be told apart by name (her app sees the whole list; Chrome only offers one voice per accent).
Pitch and speed always differ.

**Changing who she is:** "be Gus", "switch to Sparky", "let me talk to the robot", "bring back Nessari",
"next personality", "who can you be"; or swipe all the way across her face. Whoever she was is kept in
`data/personalities/<name>.json`, with anything you changed about them. She answers to whichever name she has
(always-listening and the instant jobs included). Abilities and her notes about you are shared; each name has its
own conversation.

Versions work like your Personality Builder folders:
- **Current:** `data/personality.json`
- **Archive:** `data/personality-archive/`. Every save, yours or hers, keeps the old version here.
- **Rollback:** the **Undo last change** button, or **Restore** on any older version.

The same personality drives both brains (Claude and offline). `persona.md` is generated from the builder,
so put custom text in the builder's "Anything else" box instead of editing that file.

## Her senses

- **Camera:** she looks when she wants to, or when you ask. Claude sees the picture.
- **Every hardware sensor**, through Termux:API: accelerometer, gyroscope, magnetometer, light, proximity, pressure, hall sensor, step counter and anything else the phone reports. Also battery temperature, RAM, storage and CPU heat.
- **Tip-over detection:** if she falls over, the motors stop automatically.
- **Phone abilities:** flashlight, vibration, location, Wi-Fi scan and cell info.
- **Hearing:** tap the mic, or turn on always-listening with an optional wake word. She stops listening while she talks.

## The body board (ESP32-S3)

Firmware: `firmware/darkly_body/darkly_body.ino`
- Arduino IDE, board **ESP32S3 Dev Module**, **USB CDC On Boot: Enabled**, ESP32 core 3.x
- Library: **ESP32Servo**
- The firmware compiles in principle but hasn't been flashed on real hardware yet. Test it with the wheels off the ground first.

| Port | What | ESP32-S3 pins |
|---|---|---|
| M1 | DC motor (left track by default) | PWM 5, IN 6/7 |
| M2 | DC motor (right track by default) | PWM 15, IN 16/17 |
| M3 | DC motor (spare: crane, spinner, anything) | PWM 8, IN 9/10 |
| S1–S4 | Servos (S1 left arm, S2 right arm) | 11, 12, 13, 14 |
| D1 | On/off output (LED, buzzer, relay) | 21 |
| STBY | TB6612FNG standby, shared by both driver chips | 4 |

Power: two 18650 cells feed the motor drivers (VM), and a 5 V ≥3 A buck converter feeds the servos
and ESP32. **Connect all grounds together.** Don't power servos from the ESP32's 3.3 V pin.

Linking to the phone:
- **USB-C:** use a hub with PD pass-through (charger in, ESP32 on a USB port). Settings > Body > Connect USB. Chrome on Android has limited USB serial support, so if it doesn't show the board, use Bluetooth.
- **Bluetooth:** Settings > Body > Connect Bluetooth > "Darkly Body".

If nothing arrives from the phone for 1.5 seconds, the board stops every motor on its own.

## Adding random parts

Plug a motor into any free port and **tell her** what it is:

> "Motor three is a little crane. Forward lifts the hook, backward lowers it."

She saves it to `data/body.json` herself and can use it right away. You can also mark parts
installed or missing on the Body tab, or edit `body.json` in Files.

Part types:
- `dc_motor`: actions look like `{"up":{"dir":1,"speed":0.6}}`
- `servo`: an action is an angle (`90`) or a move sequence (`[[160,300],[40,300]]`)
- `switch`: `{"on":1,"off":0}`

## The toy car (WL Tech FPV car)

She drives Darkly's little FPV car (the WL Tech "FPV CAR" with the HD720 Wi-Fi camera) using the protocol worked out in
his controller remake, github.com/ADarklyScanner/RC-Controller-wifi.app.rebuild. (`car.js` on her server, `public/car.js` on her page).

1. Turn the car on. In the phone's Wi-Fi settings join **WL_FPV_CAR_...**. It has no internet, so she's offline while
   driving; if Android asks whether to stay connected anyway, say yes. **Turn mobile data off while driving:** with it on,
   Android sends her messages to the car over mobile data (the car's Wi-Fi has no internet) and the car never hears them.
2. Drive it any of these ways:
   - **Say it:** "drive the car" (she takes it out herself), "drive the car forward for two seconds", "car back", "car left", "spin the car", "car faster",
     "stop the car", "is the car connected", "car help".
   - **Body > Toy car > Drive the car** (or say "let me drive the car", "car controls" or "watch through the car"):
     the car's camera fills the screen with the stick, speed 1-3 and STOP on top. The stick steers by its angle:
     within 20° of straight up or down it goes straight, then turns gently at first, to a full turn at 90° (straight
     sideways); how far it's pushed is the speed. Turn the phone sideways for a bigger
     picture. Body > Toy car also has speed and steering trim, for when it pulls to one side.
     The drive screen has what Darkly's own controller has for driving: speed 1 2 3, and MAX (the car's full range)
     once **Full speed** is unlocked in its settings (it locks again each time the screen opens); turn 1 2 3; circle
     left and right (at the circle speed, full lock; any stick ends it); a photo button (saved to Pictures/Nessari); a
     timer since the picture came up, gold at 4:00, about when the battery runs low; and "Car disconnected" (and the
     car stopped) when the picture stops for 2 seconds. Its settings (⚙): whole picture or fill, zoom, brightness,
     upside down, circle speed, less steering at speed, extra lock at full turn (the car's own trim leaned into a full
     turn for a tighter circle) and steering trim, remembered on the phone. The car's picture goes to one controller at
     a time: with the FPV Car app or the Termux controller page open, the screen says so, and the picture comes over by
     itself once that is closed. No video recording here (it would heat the phone); the controller app records.
   - **Game controller:** R2 forward, L2 reverse (or the right stick up and down), left stick steers, ○ stops. The
     other buttons still do what they always do, except with the drive screen open, where they are the car's, as on
     Darkly's controller: hold ✕ to brake, D-pad up and down speed (MAX when unlocked), left and right turn, □ photo,
     L1 and R1 circle, press the left stick for whole or fill, the right stick to zoom. It buzzes at 4:00 and when the
     car drops out. Worn controllers are calibrated (`public/pad.js`): each is measured at rest when it connects and
     after sitting untouched for 6 s, stick drift and trigger rest are taken out, and a button that presses itself is
     ignored until it lets go. **Controller test and calibration** (drive screen settings, or Body > Toy car) shows
     the sticks, triggers and buttons, raw and as read, with dead zones, a tap to turn a button off, and Recalibrate.
3. **She drives it herself:** "explore" (or "drive around on your own", "go find the door", or **Explore** on the drive
   screen) opens the drive screen and she drives by the car's camera for a minute. Each third picture is shrunk to 32x18
   grey and compared with the one before; when it stops changing while she's driving forward, the car has hit
   something, so she backs up, turns and goes on. If the picture still doesn't move she tries harder (full power
   back, forward, the other way, a wiggle; up to six tries) and if nothing frees it she asks you to back it out and waits half a minute for you. Driving with the stick or a controller while she explores takes over without ending the trip: a moment after you let go she carries on from there (and makes up the time). Stop, STOP or ○ ends it. She won't drive blind: no
   picture, no exploring. When a trip ends on its own, her brain says a sentence or two about it in her own words
   (one answer, with the car parked; a ready-made line if her brain is busy). Each trip is written in
   `data/car-trips.json` (the last 30), and when you talk to her about the car she's reminded of the last five.
   **Veering:** while driving forward she compares the left and right halves of the picture; close things sweep past
   faster, so when one half changes much more she steers away from it before a bump.
   **Seeing it coming:** the same tiny picture tells her when the upper middle suddenly loses its detail (a wall or box
   filling the view: she turns before touching it) or the picture suddenly goes dark (heading under a couch or bed:
   she backs out). Both count only as a sudden change from the last few seconds. At a new spot she sometimes stops and
   looks around. With the drive screen open and nobody driving, a swinging picture means the car was picked up.
   **Place memory:** once per leg (about every 3 seconds) the car's view goes through her scene model (the one that
   knows her rooms, from `robot-vision-download`) and is matched to the places she remembers (`data/car-places.json`,
   the 120 that matter most). She turns away from places she knows well, toward new ones, and backs off from a place
   where she's been stuck at least twice before driving into it again. She remembers which place led to which. With
   the drive screen open, "this is the kitchen" names the car's spot. No floor plan: the car can't measure where it is.
   **Learning its speed:** park the car facing the two blank cover plates low on the wall (12.3 cm tall, their middles
   27.5 cm apart) and say "learn your speed" (or "calibrate the car"). The plates look further apart the closer the car
   is, so she can tell how far off the wall it is. She backs up for room, then drives short bursts forward and back
   at 30, 50, 70 and full throttle, measuring each one parked between bursts, and stops short of the wall. The table
   (centimetres a second per throttle, per speed 1 2 3) goes in `data/car-speed.json`, and each explore trip's note
   then says about how far it drove.
   **The floor just ahead:** the camera sits about 3.7 cm off the floor, so the lower part of the picture is the floor
   10 to 40 cm in front. While she explores she learns the floor's colours from the strip right under the car's nose,
   and checks the middle of the next foot against them. All floor: she drives a little faster (80% instead of 60%).
   Something there that isn't floor (a shoe, the baseboard): she turns before she reaches it. Far-off floor is left
   alone, because the shiny tiles mirror the room. Each trip note says how often the floor ahead was clear, and how
   many bumps nothing saw coming (and how many of those came with the floor looking clear), so the checks can be
   judged by their misses. After a bump nothing saw coming, the colours in the next foot just before it that the
   floor has little of stop counting as floor (a sock or wall close to the tiles' colour), and that picture is kept
   in `data/car-misses.json` (the last 12); `robot-send ~/robot/data/car-misses.json` sends them to Claude. Floor
   colours are learned 3 seconds late, and not at all from the seconds before a bump, so the thing it's heading for
   isn't learned as floor on the way in. The car's own blue lights on the floor right in front are left out, a scene
   far darker than the floor she learned (under a bed) is "too dark to judge" rather than something there, something
   has to show in two looks running before she turns, and one missed bump forgets 40 colours at most. Once she knows
   the floor, looks taken while she turned are still learned from, minus the rows that look unlike floor, so new light
   gets learned bit by bit. Each turn for the floor keeps its picture, with what didn't pass for floor tinted pink, in
   `data/car-blocks.json` (the last 8, one per 10 s); `robot-send ~/robot/data/car-blocks.json` sends them.
   **The floor ruler** (from his tape-measure photos, Oct 22): the camera sits 4.5 cm behind the car's front and about
   3.8 cm up; a mark on the floor d cm from the camera shows at 48.3% + 321% / d of the picture's height down. The drive
   screen draws it: lines at 5, 10, 20, 30 and 50 cm and 1 m in front of the nose, each a tile (30 cm) wide, with a dotted line straight ahead for lining the car up (Ruler, in
   the drive screen's settings, on by default). Right to a centimetre or two while the car sits flat.
   **Speed on the tiles:** point the car straight along the floor tiles with about a metre clear and say "tile speed
   test" (or "learn your speed on the tiles"). Parked, the line where one tile meets the next shows in the picture, and
   its row says how far off it is; which colour is on its near side says which line of each pair it is. Each throttle
   starts with a short 0.7 s run each way (too short to mix up the lines) to judge the longer ones by. At 30, 50, 70
   and 100% she drives one, two and three tiles (30.5 cm each) forward and back and measures where she ended up, so she
   learns how fast the car goes once going and how long it takes to get going. Then "go forward two tiles" or "go back
   one square" drives that far, and she checks the lines after and says if she was more than 6 cm off.
   **Staying straight and turning (Darkly's idea, Oct 22): the room as a compass.** Reading the floor's lines didn't
   work (the shiny tiles mirror the room at 4 cm up). Instead, when the car turns, everything above the floor slides
   sideways across the picture. Each picture's top part (8 to 44% down) becomes one row of how much edge each column
   has, laid out by angle; the left and right halves are matched against a kept picture (a new one is kept once it's
   slid a way). Turning slides both halves the same way; driving forward spreads them apart, so the turn is their
   average, and a look is skipped when they disagree, match poorly, or match nearly as well a few steps off (blinds,
   shelves). It only runs while something needs it. On the tile drives she holds the heading she started with and
   turns back when knocked more than 3 degrees off. "Turning test", with about a metre of room all round, measures every turn parked: after
   each move she waits for the car to settle, takes five looks and compares them straight with the still picture from
   before (counting while moving over-counted). First a circle by counting steps: the same short full-lock pulse,
   forward and back by turns, until the view matches the first still picture; the steps then add up to exactly 360
   degrees, which sets the compass scale and how far a pulse turns her. Then building up: 5, 10, 15 and 20 degrees at
   full throttle, wheel all the way and half over, each side, each aimed from the ones before and backed out with the
   same pulse; then a full circle in parked steps and there and back (half turn, 91 cm, half turn, 91 cm), each judged
   by the still picture from the start; what she learns goes in `data/car-speed.json`. "Turn left 45 degrees", "turn
   right a quarter turn", "do a half turn left" turn the same way, in parked steps of at most 15 degrees.
   One speed run is enough: the car keeps its speed until the battery is nearly flat, then
   drops to a crawl and shuts off within seconds.
   When it can't run, the trip note in her log says why ("places: off (...)").
4. **Car eyes:** "what does the car see" (or "what's in front of the car", "look through the car") hands the car's
   picture to her brain to describe; "car, look around" turns it a little four times and shows her the four views in
   one picture; "take a picture with the car" saves one. The online brains can see; offline she can only read words
   in the picture, and says so. "Watch through the car" just opens its camera for you.
5. Her own reasons: "car dance", "figure eight", "victory lap", "let the car pick" (it spins and points at the
   answer), "car tag" (it runs off for 30 seconds; say "got it"). With **Let her play with the car on her own** on, she
   takes it out when she's bored, does a victory lap for good news, and sends it running when a timer rings. She asks
   her manners first, like anything else she does unasked.

Safety: the red STOP button, "stop" and ○ all stop it, and every drive command runs out in under half a second unless
it's repeated. Light on the phone: the car is sent nothing unless it's moving, and its video comes only while the drive
screen is open. Her server joins the car's video pieces into frames and passes them on untouched; the page decodes them
with the phone's hardware decoder, and her face and her own camera rest while the drive screen is open. If the phone
can't decode it, the screen says so and the controls still work.
While the drive screen is open everything else that only shows on her screen or looks through her own camera rests
too: her face and figure, her pastimes and fidgets, dancing to music, naming sounds, auto photos, and her remarks on
being tilted. She still hears you, answers, speaks, rings reminders and looks after the phone's heat, but she doesn't
speak up on her own until it's closed.

## How she keeps cool
Heat is the limit on this phone, so everything that costs processor is paced. One signal, "is she free?", gates every brain call she starts herself (read-aheads, her notes, speaking up): not while she's answering, talking, looking something up, hearing a sentence, or already thinking, and never above 42°C. Her own hearing counts as thinking. The offline brain's standing notes are kept byte-stable (the body description is fixed; the current look and new notes ride along in her senses) so it reuses what it has read instead of re-reading 45 seconds' worth. Her face wakes only at its own frame rate and slows when nobody is there; the camera, tracker, sound classifier and figure pastimes slow with the phone and with absence; polling of her server slows to once a minute when nobody is about. Above 42°C she drops to the stick figure and stays there until below 40.

## Files

Everything that belongs to her is in `~/robot/data`:
- `persona.md`: a readable copy of the current personality, written when you save the builder (the brain is given the builder itself)
- `memory.md`: what Nessari has remembered; `memories/<name>.md` for each other personality
- `conversations/<name>.json`, `talk.json` and `talk/<name>.json`: each personality's conversation and what it has asked
- `old-saves/`: saves that were started over
- `personalities/<key>.json`: each personality as last left, keyed by its save
- `logs/robot-log.jsonl`: what she did (rotated monthly or at 5 MB into `logs/robot-log-YYYY-MM.jsonl`)
- `world.json`, `people.json`, `scenes.json`, `shown-things.json`, `gestures.json`, `tags.json`: what she knows about the house and the people in it (shared by all personalities)
- `events/`, `episodes/`, `diary/`: her day, by date
- `watch/`: room-watch sessions and their pictures
- `settings.json`: her settings (mirrored in the page)
Every state file is written beside itself and renamed into place, so a crash mid-write can't leave it empty.
- `body.json`: her parts
- `config.json`: model settings (`localModel`: a brain file to prefer; `localLora`: her trained voice, set by `robot-voice`)
- `brain-saves/`: what the offline brain has already read (safe to delete)
- `logs/`: everything she heard, said and did
