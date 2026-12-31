# Nessari, mapped all the way down

Built by `tests/support/build-map.mjs` from her code and her tests, and checked by `tests/map.test.mjs`: if her code changes and this page doesn't, `npm test` fails.
Refresh it with `node tests/support/build-map.mjs`. For how she thinks, see HOW-SHE-WORKS.md; for the short map, MAP.md.

## How each thing here is proved

| What | The proof | Where |
|---|---|---|
| Every route of her server (121 patterns), asked every way, in all three ways she runs | the answers are written down and must not change | tests/routes.table.json (1980 rows), tests/routes.test.mjs |
| The routes that do something | followed through (files, settings, logs, the new look, remote PIN, music, run-code, updating, Darkly, the car) | tests/routes.test.mjs (20 tests) |
| Every control on every screen (244 written in the pages; 195 kinds found on screen) | operated in a real browser every way it can be (clicked, switched both ways, every option, slid to both ends, typed with nothing/junk/5,000 characters/markup/emoji, dates that don't exist, Enter, a picture) | tests/buttons.test.mjs, tests/controls.json |
| The ones that matter | followed to what they are for | tests/buttons.test.mjs (20 tests) |
| Days and times (including days that don't exist) | every day of 2026–2028 in five time zones, daylight-saving changes, skipped days | tests/dates.test.mjs (12 tests) |

## The three ways she runs

- **plain**: on a computer or in Termux (`node server.js`)
- **solo**: Nessari Solo (`NESSARI_SOLO=1`): her own app, nothing else needed — {"NESSARI_SOLO":"1"}
- **app**: inside her app (`NESSARI_HOST=app`): the app's helper does what Termux would — {"NESSARI_HOST":"app"}

## Screens (21 tabs on the classic page, and three other pages)

### index.html / (page)  (50)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| button #muteBtn | Mute | app.js, who.js | operated: did something |
| button #openTalk | Open chat | app.js | operated: did something; flow: the face screen |
| button #openStuff | Her stuff | app.js, hobbies.js | operated: did something; flow: the face screen |
| button #openPanel | Open settings | app.js | operated: did something; flow: the face screen |
| button #permBtn | permBtn | app.js | wired (handler found); on a screen the sweep can't open |
| button #micBtn | 🎤 | app.js, hearing.js, pad.js | operated: did something |
| textarea #faceBox | Type to her | app.js | operated: did something; flow: typing to her |
| button | ➤ | inline/list | wired |
| button #permRetry | I've changed it, try again | app.js | wired (handler found); on a screen the sweep can't open |
| button #permClose | Close | app.js | wired (handler found); on a screen the sweep can't open |
| button #stopBtn | STOP | app.js | operated: STOP is only on screen when she has a body to stop; the sweep has none; flow: STOP stops |
| button #carCfg | ⚙ | car.js | wired (handler found); on a screen the sweep can't open |
| button #carHide | ✕ | car.js | wired (handler found); on a screen the sweep can't open |
| button #carOrbL | ↺ | car.js | wired (handler found); on a screen the sweep can't open |
| button #carPhoto | ◉ | car.js | wired (handler found); on a screen the sweep can't open |
| button #carOrbR | ↻ | car.js | wired (handler found); on a screen the sweep can't open |
| button #carExplore | Explore | car.js | wired (handler found); on a screen the sweep can't open |
| button | 1 | inline/list | wired |
| button | 2 | inline/list | wired |
| button | 3 | inline/list | wired |
| button #carMax | MAX | car.js | wired (handler found); on a screen the sweep can't open |
| button | 1 | inline/list | wired |
| button | 2 | inline/list | wired |
| button | 3 | inline/list | wired |
| button #carStop | STOP | car.js | wired (handler found); on a screen the sweep can't open |
| button #carSheetX | ✕ | car.js | wired (handler found); on a screen the sweep can't open |
| button | Whole | inline/list | wired |
| button | Fill screen | inline/list | wired |
| input[range] | Brightness | inline/list | wired |
| input[range] | Ruler | inline/list | wired |
| button | Off | inline/list | wired |
| button | On | inline/list | wired |
| button | Off | inline/list | wired |
| button | On | inline/list | wired |
| input[range] | Less steering at speed | inline/list | wired |
| input[range] | Extra lock at full turn | inline/list | wired |
| input[range] | Extra lock leans the car's own trim into a full turn for a t | inline/list | wired |
| input[range] | Full speed | inline/list | wired |
| button | Off | inline/list | wired |
| button | Unlock | inline/list | wired |
| button | Controller test and calibration | inline/list | wired |
| button #carReset | Reset to defaults | car.js | wired (handler found); on a screen the sweep can't open |
| button #ptX | ✕ | pad.js | wired (handler found); on a screen the sweep can't open |
| input[range] #ptDzs | Trigger dead zone | pad.js | wired (handler found); on a screen the sweep can't open |
| input[range] #ptDzt | Check itself when idle | pad.js | wired (handler found); on a screen the sweep can't open |
| button | Off | inline/list | wired |
| button | On | inline/list | wired |
| button #ptCal | Recalibrate now (hands off) | pad.js | wired (handler found); on a screen the sweep can't open |
| button #panelBack | ‹ | app.js | wired (handler found); on a screen the sweep can't open |
| button #closePanel | Avatar | app.js | wired (handler found); on a screen the sweep can't open; flow: the face screen |

### index.html / home  (12)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| input[search] #find | Find a setting | menu.js | operated: did something |
| button | 🎭 Personality › | tab-switch (app.js) | wired; flow: every button on the settings list |
| button | 📓 Memory › | tab-switch (app.js) | wired; flow: every button on the settings list |
| button | 🎙 Voice and hearing › | tab-switch (app.js) | wired; flow: every button on the settings list |
| button | 🧠 Brain › | tab-switch (app.js) | wired; flow: every button on the settings list |
| button | 🌙 Behaviour › | tab-switch (app.js) | wired; flow: every button on the settings list |
| button | 🖥 Look and screen › | tab-switch (app.js) | wired; flow: every button on the settings list |
| button | 👁 Eyes and senses › | tab-switch (app.js) | wired; flow: every button on the settings list |
| button | 📱 Phone and app › | tab-switch (app.js) | wired; flow: every button on the settings list |
| button | 🎪 Tools › | tab-switch (app.js) | wired; flow: every button on the settings list |
| button | 🛠 Advanced › | tab-switch (app.js) | wired; flow: every button on the settings list |
| button #update | Check for update | inline script in page | operated: did something |

### index.html / tools  (4)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| button | ⏰ Timers and reminders › | tab-switch (app.js) | wired; flow: every button on the settings list |
| button | 🛡 Room watch › | tab-switch (app.js) | wired; flow: every button on the settings list |
| button | 🎪 Tricks and fun › | tab-switch (app.js) | wired; flow: every button on the settings list |
| button | 🤖 Body and car › | tab-switch (app.js) | wired; flow: every button on the settings list |

### index.html / advanced  (7)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| button | 📋 Status › | tab-switch (app.js) | wired; flow: every button on the settings list |
| button | 🧾 Logs › | tab-switch (app.js) | wired; flow: every button on the settings list |
| button | 📁 Files › | tab-switch (app.js) | wired; flow: every button on the settings list |
| input[password] #runKey | Save Her own app normally has this already. In a browser, ty | app.js | operated: did something |
| button #btnReport | Copy a problem report | menu.js | operated: did something |
| button #btnTryCore | Try the new Nessari | app.js | flow only; flow: Try the new Nessari |
| button #btnDefaults | Put settings back to how they came | menu.js | flow only; flow: Put settings back |

### index.html / memory  (4)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| button | About you | tab-switch (app.js) | wired; flow: every button on the settings list |
| button | Her own life | tab-switch (app.js) | wired; flow: every button on the settings list |
| input[text] #teachText | Add The last times you talked She writes a talk up a few min | core/core.js, memory.js | operated: did something; flow: teaching her a fact |
| button #btnForget | Clear conversation | app.js | operated: did something |

### index.html / own  (9)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| button | About you | tab-switch (app.js) | wired; flow: every button on the settings list |
| button | Her own life | tab-switch (app.js) | wired; flow: every button on the settings list |
| input[checkbox] #ownOn | Bring things up She starts the conversation when something h | ownlife.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #ownShare | ownShare | ownlife.js | operated: did something; flow: every switch on the settings screens |
| button #ownRead | Read a page now | ownlife.js | operated: did something |
| button #ownWrite | Write now | ownlife.js | operated: did something |
| input[checkbox] #innOn | Her note to herself Her last dream | inner.js | operated: did something; flow: every switch on the settings screens |
| button #innNoteNow | Write her note now | inner.js | operated: did something |
| button #innDreamNow | Dream now | inner.js | operated: did something |

### index.html / talk  (7)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| input[checkbox] #sideOn | sideOn | memory.js | operated: did something; flow: every switch on the settings screens |
| button #sideKeep | Keep it | memory.js | operated: did something |
| button #sideClear | Clear it | core/core.js, memory.js | operated: clears a side chat that's empty here; flow: the new page: say something |
| button #picClear | ✕ | app.js | operated: did something |
| button #picBtn | 🖼 | app.js | operated: opens the phone's picture chooser, which the sweep can't see into |
| input[file] #picFile | picFile | app.js | operated: did something |
| button | Send | inline/list | wired |

### index.html / body  (19)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| button #btnUsb | Connect USB | app.js | operated: did something |
| button #btnBle | Connect Bluetooth | app.js | operated: did something |
| button #btnDisconnect | Disconnect | app.js | operated: did something |
| button | ▲ | inline/list | wired |
| button | ◀ | inline/list | wired |
| button | ■ | inline/list | wired |
| button | ▶ | inline/list | wired |
| button | ▼ | inline/list | wired |
| button #carShow | Drive the car | car.js | operated: did something |
| button #carCheck | Check | car.js | operated: did something |
| button | 1 | inline/list | wired |
| button | 2 | inline/list | wired |
| button | 3 | inline/list | wired |
| button #carTrimL | ◀ | car.js | operated: did something |
| button #carTrimR | ▶ | car.js | operated: did something |
| button | Controller test and calibration | inline/list | wired |
| input[checkbox] #setCarPlay | Parts Safety Stop motors if she tips over | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setTipStop | Let her move her body on her own | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setAutoMove | Start from a preset | app.js | operated: did something; flow: every switch on the settings screens |

### index.html / persona  (27)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| select #pPreset | Pick one… | app.js | operated: did something |
| input #pName | Who she is | app.js (id table) | operated: did something; flow: her name:; flow: opening Personality before she has loaded |
| input #pIdentity | Inspired by | app.js (id table) | operated: did something |
| input #pInspired | Figure and voice Stick figure | app.js (id table) | operated: did something |
| select #pFigure | Voice | app.js | operated: did something |
| select #pVoice | Pitch | app.js | operated: did something |
| input[range] #pPitch | Speed | app.js | operated: did something |
| input[range] #pSpeed | pSpeed | app.js | operated: did something |
| button #pHear | Hear it | app.js | operated: did something |
| button | Her voice | tab-switch (app.js) | wired; flow: every button on the settings list |
| select #pBody | Frustrated: knows she deserves a better body Proud of her ri | app.js (id table) | operated: did something |
| textarea #pRelationship | How she talks | app.js (id table) | operated: did something |
| textarea #pStyle | Catchphrases | app.js (id table) | operated: did something |
| textarea #pCatch | Likes | app.js (id table) | operated: did something |
| input #pLikes | Dislikes | app.js (id table) | operated: did something |
| input #pDislikes | Never does | app.js (id table) | operated: did something |
| textarea #pNever | pNever | app.js (id table) | operated: did something |
| input[checkbox] #pYoutube | Knows she's sometimes filmed for YouTube and commits to the  | app.js | operated: did something; flow: every switch on the settings screens |
| input #pHeardAs | Master of | app.js (id table) | operated: did something |
| input #pMastery | What she knows about it | app.js (id table) | operated: did something |
| textarea #pExpertise | Anything else | app.js (id table) | operated: did something |
| textarea #pNotes | pNotes | app.js (id table) | operated: did something |
| button #pSave | Update personality | app.js | operated: did something; flow: her name: |
| button #pTest | Update and say hi | app.js | operated: did something |
| button #pUndo | Undo last update | app.js | operated: did something; flow: her name: |
| input #pSaveName | Save a copy Automatic backups | app.js | operated: did something; flow: her name: |
| button #pClearBackups | Delete all automatic backups | app.js | operated: did something |

### index.html / tricks  (6)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| button #trPhoto | Take photo | app.js | operated: did something |
| button #trVideo | Record 10s video | app.js | operated: did something |
| button #trVoiceMemo | 15s voice memo | app.js | operated: did something |
| input #trMorse | Send | app.js | operated: did something |
| input[checkbox] #trTorch | flashlight Voice | app.js | operated: switches the phone's torch, which isn't here; flow: every switch on the settings screens |
| button #trStop | Stop everything | app.js | operated: did something |

### index.html / sensors  (12)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| input[checkbox] #setVision | Recognize people you've introduced | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setFaces | Eyes follow movement | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setTrack | Rest her eyes when nobody is about (cooler phone) | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setRestEyes | Read QR codes and barcodes | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setQr | Read printed marker tags | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setTags | NFC stickers as triggers | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setNfc | Take photos by herself | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setAutoPhoto | Camera | app.js | operated: did something; flow: every switch on the settings screens |
| select #setCamPick | Auto (she picks) Front Back | app.js | operated: did something |
| input[checkbox] #setSoundDir | Camera and sensor readings | app.js | operated: did something; flow: every switch on the settings screens |
| button #btnCam | Camera on | app.js | operated: did something |
| button #btnSnap | Test look | app.js | operated: did something |

### index.html / files  (3)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| button #fileSave | Save | app.js | wired (handler found); on a screen the sweep can't open; flow: the Files tab |
| button #fileClose | Close | app.js | wired (handler found); on a screen the sweep can't open; flow: the Files tab |
| textarea #fileText | fileText | app.js | wired (handler found); on a screen the sweep can't open; flow: the Files tab |

### index.html / logs  (1)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| button #logsRefresh | Refresh | app.js | operated: did something |

### index.html / watch  (4)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| button #watchToggle | Watch the room | watch.js | operated: did something |
| select #setWatchAlarm | Stay quiet Ask who's there Ask, then alarm | app.js | operated: did something |
| select #watchPick | watchPick | watch.js | operated: did something |
| button #watchDelete | Delete this watch and its pictures | watch.js | operated: did something |

### index.html / stuff  (3)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| input[checkbox] #setAsisel | Pull a tarot card for him every night | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setTarotNightly | Nightly tarot at | app.js | operated: did something; flow: every switch on the settings screens |
| select #setTarotAt | 6 PM 7 PM 8 PM 9 PM 10 PM | app.js | operated: did something |

### index.html / voice  (14)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| select #setListen | When I tap the circle All the time | app.js | operated: did something |
| select #setAttend | Only her name Her name, a look, or a follow-up Everything sh | app.js | operated: did something |
| input #setWake | Keep listening with the screen off | app.js | operated: did something |
| input[checkbox] #setOffListen | Hear claps and loud noises | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setEars | How she hears Turning speech into words | app.js | operated: did something; flow: every switch on the settings screens |
| select #setHearing | Automatic Offline only Online only | app.js | operated: did something |
| select #setRecognizer | Mute the listening beeps | app.js | operated: no speech services here to choose between |
| input[checkbox] #setQuietBeep | setQuietBeep | app.js | operated: did something; flow: every switch on the settings screens |
| button #btnTestHearing | Test hearing | app.js | operated: did something |
| select #setVoice | Volume | app.js, solo.js | operated: did something |
| input[range] #setVolume | Speed | menu.js | operated: did something |
| input[range] #setRate | Pitch | app.js | operated: did something |
| input[range] #setPitch | setPitch | app.js | operated: did something |
| button #btnTestVoice | Test voice | app.js | operated: did something |

### index.html / brain  (3)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| select #setBrain | Offline, on the phone Gemini, then Claude, then offline Clau | app.js | operated: did something |
| select #brainModel | Her own chatter | core/core.js, memory.js | operated: no brain files here to choose between |
| select #setChatter | Offline brain Same as above | app.js | operated: did something |

### index.html / look  (11)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| select #setTextSize | Normal Large Largest | menu.js | operated: did something |
| input[checkbox] #setLight | Stick figure colour | app.js, extras.js, stick.js | operated: did something; flow: every switch on the settings screens |
| select #setLightColor | She finds things to do | app.js, stick.js | operated: did something |
| input[checkbox] #setLightIdle | All the time | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setLightBusy | She feels which way is down | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setLightTurn | Switch by herself when the phone is hot | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setAutoLight | Her face Show her hands | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setHands | Lock screen card | app.js, extras.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setLockCard | Hide the notification bar (pull down to see it) | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setFullscreen | setFullscreen | app.js | operated: did something; flow: every switch on the settings screens |
| button #btnFull | Full screen | app.js, menu.js | operated: did something |

### index.html / life  (8)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| select #setAuto | Never Rarely Sometimes A lot | app.js | operated: did something |
| input[checkbox] #setReact | Quiet at night | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setNight | setNight | app.js | operated: did something; flow: every switch on the settings screens |
| button #btnHush | Hush for an hour | menu.js | operated: did something |
| input[checkbox] #setMorning | Daily rundown at | day.js | operated: did something; flow: every switch on the settings screens |
| input[time] #setRundownAt | "Good morning" gets the rundown | app.js | operated: did something |
| input[checkbox] #setRundownOnMorning | Say new notifications out loud | app.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setAnnounce | Night Watch Show her in the control room app on this phone | phone.js | operated: did something; flow: every switch on the settings screens |

### index.html / phone  (10)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| input[checkbox] #nwSwitch | Look for updates by itself Once a day. It only tells you; yo | nightwatch.js | operated: did something; flow: every switch on the settings screens |
| input[checkbox] #setUpdateCheck | Her app | menu.js | operated: did something; flow: every switch on the settings screens |
| button #btnBattery | Let her keep running with the screen off | app.js | operated: did something |
| button #btnAppSettings | Open her Android settings | app.js | operated: opens Android's own settings |
| input[text] #setPlace | Set town Darkly Agent Stay linked to Darkly Agent Off: she d | phone.js | operated: did something |
| input[checkbox] #setDarkly | Not connected. | app.js | operated: did something; flow: every switch on the settings screens |
| input[url] #agentUrl | https://… where you open Darkly Agent | agent.js | operated: did something |
| input[password] #agentPass | Connect | agent.js | operated: did something |
| button #btnAgentOff | Disconnect | agent.js | operated: did something |
| input[checkbox] #setRemote | wireUpdate(document.getElementById("update"), document.getEl | app.js | operated: did something; flow: every switch on the settings screens |

### remote.html / (page)  (11)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| input #pin | PIN | inline script in page | operated: typing a PIN does nothing until Connect; flow: the remote page turns down |
| button #go | Connect | inline script in page | operated: did something; flow: the remote page turns down |
| input #text | Words | inline script in page | wired (handler found); on a screen the sweep can't open |
| button #say | Say exactly this | core/core.js | wired (handler found); on a screen the sweep can't open; flow: the new page: say something |
| button #ask | Ask her this | inline script in page | wired (handler found); on a screen the sweep can't open |
| button #liveGo | ▶ Watch live | inline script in page | wired (handler found); on a screen the sweep can't open |
| button #liveStop | ■ Stop | inline script in page | wired (handler found); on a screen the sweep can't open |
| button #liveSound | 🔇 Sound off | inline script in page | wired (handler found); on a screen the sweep can't open |
| button #peek | Quick snapshot | inline script in page | wired (handler found); on a screen the sweep can't open |
| button #snap | Save photo on her phone | inline script in page | wired (handler found); on a screen the sweep can't open |
| button #stop | STOP | inline script in page | wired (handler found); on a screen the sweep can't open |

### tags.html / (page)  (3)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| input[number] #from | 0 | inline script in page | operated: a box on the sheet; Print uses it |
| button #go | Show 12 | inline script in page | operated: did something; flow: the remote page turns down |
| button | Print | inline | wired |

### core/index.html / (page)  (16)

| Control | What it says | Script that listens | Proof |
|---|---|---|---|
| button #mic | Talk to her | core/core.js | operated: did something |
| textarea #say | Say something | core/core.js | operated: did something; flow: the new page: say something |
| button[submit] #send | Send | core/core.js | wired (handler found); on a screen the sweep can't open; flow: the new page: say something |
| button #more | ⋯ | core/core.js | operated: did something; flow: the new page: say something |
| button #close | ✕ | core/core.js | wired (handler found); on a screen the sweep can't open |
| select #brain | Offline, on the phone Gemini, then Claude, then offline Clau | core/core.js | wired (handler found); on a screen the sweep can't open |
| select #brainModel | Her voice | core/core.js, memory.js | wired (handler found); on a screen the sweep can't open |
| input[checkbox] #voice | Side chat not remembered | core/core.js | wired (handler found); on a screen the sweep can't open; flow: every switch on the settings screens |
| input[checkbox] #side | side | core/core.js | wired (handler found); on a screen the sweep can't open; flow: every switch on the settings screens; flow: the new page: say something |
| button #sideCopy | Keep it | core/core.js | wired (handler found); on a screen the sweep can't open; flow: the new page: say something |
| button #sideClear | Clear it | core/core.js, memory.js | wired (handler found); on a screen the sweep can't open; flow: the new page: say something |
| input[text] #teachText | Something she should know about you | core/core.js, memory.js | wired (handler found); on a screen the sweep can't open; flow: teaching her a fact |
| button[submit] | Add | inline/list | wired |
| button #update | Update her | inline script in page | wired (handler found); on a screen the sweep can't open |
| button #classic | Back to the classic Nessari | core/core.js | wired (handler found); on a screen the sweep can't open; flow: Try the new Nessari |
| button #talkClose | ✕ | core/core.js | wired (handler found); on a screen the sweep can't open |

### Buttons built by her scripts as she runs (lists, rows, tricks)

The sweep operated 195 kinds of control in all, many more than are written in the pages: each list row, trick, saved copy, reminder and file is made by script. They are held in `tests/controls.json`; a new one fails `npm run test:buttons` until it is looked at.

## Her server: 121 routes

Statuses are what each method answered in the table, per way of running (plain / solo / app). `-1` means it held the request open on purpose.

| Route | In | Methods her code names | plain | solo | app |
|---|---|---|---|---|---|
| `/` | server.js | any | DELETE 404, GET 200, POST 404, PUT 404 | DELETE 404, GET 200, POST 404, PUT 404 | DELETE 404, GET 200, POST 404, PUT 404 |
| `/api/…` | server.js | POST | — | — | — |
| `/api/brain/…` | server.js | GET | — | — | — |
| `/api/brain/file` | brainhost.js | GET | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/brain/host` | brainhost.js | POST | DELETE 404, GET 404, POST 200, PUT 404 | DELETE 404, GET 404, POST 200, PUT 404 | DELETE 404, GET 404, POST 200, PUT 404 |
| `/api/brain/model` | server.js | POST | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 |
| `/api/brain/models` | server.js | GET | DELETE 404, GET 200, POST 404, PUT 404 | DELETE 404, GET 200, POST 404, PUT 404 | DELETE 404, GET 200, POST 404, PUT 404 |
| `/api/brain/rate` | server.js | POST | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 |
| `/api/brain/tune` | server.js | POST | DELETE 404, GET 404, POST 200, PUT 404 | DELETE 404, GET 404, POST 200, PUT 404 | DELETE 404, GET 404, POST 200, PUT 404 |
| `/api/brain/where` | brainhost.js | any | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/car/…` | server.js | any | — | — | — |
| `/api/car/check` | car.js | any | DELETE 405, GET 405, POST 200, PUT 405 | DELETE 405, GET 405, POST 200, PUT 405 | DELETE 405, GET 405, POST 200, PUT 405 |
| `/api/car/drive` | car.js | any | DELETE 405, GET 405, POST 200, PUT 405 | DELETE 405, GET 405, POST 200, PUT 405 | DELETE 405, GET 405, POST 200, PUT 405 |
| `/api/car/gear` | car.js | any | DELETE 405, GET 405, POST 200, PUT 405 | DELETE 405, GET 405, POST 200, PUT 405 | DELETE 405, GET 405, POST 200, PUT 405 |
| `/api/car/status` | car.js | any | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/car/stop` | car.js | any | DELETE 405, GET 405, POST 200, PUT 405 | DELETE 405, GET 405, POST 200, PUT 405 | DELETE 405, GET 405, POST 200, PUT 405 |
| `/api/car/trim` | car.js | any | DELETE 405, GET 405, POST 200, PUT 405 | DELETE 405, GET 405, POST 200, PUT 405 | DELETE 405, GET 405, POST 200, PUT 405 |
| `/api/car/video` | car.js | any | — | — | — |
| `/api/changelog` | server.js | any | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/claude` | server.js | POST | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 |
| `/api/core/end` | server.js | POST | DELETE 404, GET 404, POST 200, PUT 404 | DELETE 404, GET 404, POST 200, PUT 404 | DELETE 404, GET 404, POST 200, PUT 404 |
| `/api/core/forget` | server.js | POST | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 |
| `/api/core/learn` | server.js | POST | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 |
| `/api/core/say` | server.js | POST | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 |
| `/api/core/side` | server.js | POST | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 |
| `/api/core/state` | server.js | any | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/core/turn` | server.js | POST | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 |
| `/api/core/ui` | server.js | POST | DELETE 200, GET 200, POST 200/400, PUT 200 | DELETE 200, GET 200, POST 200/400, PUT 200 | DELETE 200, GET 200, POST 200/400, PUT 200 |
| `/api/darkly/…` | server.js | POST | — | — | — |
| `/api/darkly/ask` | darkly.js | POST | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 |
| `/api/darkly/books` | darkly.js | GET, POST | DELETE 404, GET 200, POST 200/400, PUT 404 | DELETE 404, GET 200, POST 200/400, PUT 404 | DELETE 404, GET 200, POST 200/400, PUT 404 |
| `/api/darkly/connect` | darkly.js | DELETE, POST | DELETE 200, GET 404, POST 400, PUT 404 | DELETE 200, GET 404, POST 400, PUT 404 | DELETE 200, GET 404, POST 400, PUT 404 |
| `/api/darkly/next` | darkly.js | any | — | — | — |
| `/api/darkly/readings` | darkly.js | POST | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 |
| `/api/darkly/result` | darkly.js | POST | DELETE 404, GET 404, POST 400/410, PUT 404 | DELETE 404, GET 404, POST 400/410, PUT 404 | DELETE 404, GET 404, POST 400/410, PUT 404 |
| `/api/darkly/status` | darkly.js | POST | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/darkly/trades` | darkly.js | POST | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 |
| `/api/darkly/trading` | darkly.js | GET | DELETE 404, GET 400, POST 404, PUT 404 | DELETE 404, GET 400, POST 404, PUT 404 | DELETE 404, GET 400, POST 404, PUT 404 |
| `/api/files` | server.js | DELETE, GET, PUT | DELETE 404, GET 200, POST 404, PUT 500 | DELETE 404, GET 200, POST 404, PUT 500 | DELETE 404, GET 200, POST 404, PUT 500 |
| `/api/find` | server.js | any | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/gemini` | server.js | POST | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 |
| `/api/hear` | server.js | POST | DELETE 404, GET 404, POST 200, PUT 404 | DELETE 404, GET 404, POST 503, PUT 404 | DELETE 404, GET 404, POST 200, PUT 404 |
| `/api/hearing/…` | server.js | GET | — | — | — |
| `/api/hearing/file` | hearhost.js | GET | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/hearing/host` | hearhost.js | POST | DELETE 404, GET 404, POST 200, PUT 404 | DELETE 404, GET 404, POST 200, PUT 404 | DELETE 404, GET 404, POST 200, PUT 404 |
| `/api/hearing/where` | hearhost.js | any | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/host/…` | apphost.js | POST | — | — | — |
| `/api/host/manifest` | apphost.js | POST | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/host/push` | apphost.js | POST | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/host/snapshot` | apphost.js | POST | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/host/stop` | apphost.js | POST | — | — | — |
| `/api/hw` | server.js | any | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/hw/extra` | server.js | any | DELETE 400, GET 400, POST 400, PUT 400 | DELETE 400, GET 400, POST 400, PUT 400 | DELETE 400, GET 400, POST 400, PUT 400 |
| `/api/hw/torch-pattern` | server.js | POST | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 |
| `/api/inner` | server.js | GET, POST | DELETE 404, GET 200, POST 200/400, PUT 404 | DELETE 404, GET 200, POST 200/400, PUT 404 | DELETE 404, GET 200, POST 200/400, PUT 404 |
| `/api/library` | server.js | any | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/library/read` | server.js | any | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/library/search` | server.js | any | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/life` | server.js | GET, POST | DELETE 404, GET 200, POST 200/400, PUT 404 | DELETE 404, GET 200, POST 200/400, PUT 404 | DELETE 404, GET 200, POST 200/400, PUT 404 |
| `/api/life/news` | server.js | GET | DELETE 404, GET 200, POST 404, PUT 404 | DELETE 404, GET 200, POST 404, PUT 404 | DELETE 404, GET 200, POST 404, PUT 404 |
| `/api/local` | server.js | POST | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 400/503, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 |
| `/api/local-stream` | server.js | POST | — | — | — |
| `/api/local/warm` | server.js | POST | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 |
| `/api/log` | server.js | POST | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 |
| `/api/logs` | server.js | GET, HEAD | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/lookup` | server.js | any | DELETE 400, GET 400, POST 400, PUT 400 | DELETE 400, GET 400, POST 400, PUT 400 | DELETE 400, GET 400, POST 400, PUT 400 |
| `/api/map` | server.js | any | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/media` | server.js | PUT | DELETE 404, GET 404, POST 404, PUT 200 | DELETE 404, GET 404, POST 404, PUT 200 | DELETE 404, GET 404, POST 404, PUT 200 |
| `/api/memo` | server.js | PUT | DELETE 400, GET 400, POST 400, PUT 400 | DELETE 400, GET 400, POST 400, PUT 400 | DELETE 400, GET 400, POST 400, PUT 400 |
| `/api/music` | server.js | any | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/music/file` | server.js | any | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/news` | server.js | any | DELETE 502, GET 502, POST 502, PUT 502 | DELETE 502, GET 502, POST 502, PUT 502 | DELETE 502, GET 502, POST 502, PUT 502 |
| `/api/ocr` | server.js | POST | DELETE 404, GET 404, POST 503, PUT 404 | DELETE 404, GET 404, POST 503, PUT 404 | DELETE 404, GET 404, POST 503, PUT 404 |
| `/api/owncode` | server.js | GET | DELETE 404, GET 200, POST 404, PUT 404 | DELETE 404, GET 200, POST 404, PUT 404 | DELETE 404, GET 200, POST 404, PUT 404 |
| `/api/phone/busiest` | server.js | POST | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 |
| `/api/phone/controls` | server.js | DELETE, GET, POST | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET -1, POST 200, PUT 200 |
| `/api/phone/direct` | server.js | POST | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 |
| `/api/phone/quick` | server.js | POST | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST -1/400, PUT 404 |
| `/api/phone/routines` | server.js | DELETE, GET | DELETE 200, GET 200, POST 404, PUT 404 | DELETE 200, GET 200, POST 404, PUT 404 | DELETE 200, GET 200, POST 404, PUT 404 |
| `/api/phone/stop` | server.js | POST | DELETE 404, GET 404, POST 200, PUT 404 | DELETE 404, GET 404, POST 200, PUT 404 | DELETE 404, GET 404, POST 200, PUT 404 |
| `/api/phone/task` | server.js | POST | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST -1/400, PUT 404 |
| `/api/remote/info` | server.js | any | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/remote/photo` | server.js | PUT | DELETE 404, GET 404, POST 404, PUT 200 | DELETE 404, GET 404, POST 404, PUT 200 | DELETE 404, GET 404, POST 404, PUT 200 |
| `/api/remote/poll` | server.js | POST, PUT | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/remote/report` | server.js | POST | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 |
| `/api/remote/rtc` | server.js | GET, POST | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/remote/send` | server.js | POST | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/remote/state` | server.js | GET, POST | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/rtc/answer` | server.js | POST, PUT | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/rtc/offer` | server.js | POST | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 |
| `/api/run-code` | server.js | POST | DELETE 404, GET 404, POST 403, PUT 404 | DELETE 404, GET 404, POST 403, PUT 404 | DELETE 404, GET 404, POST 403, PUT 404 |
| `/api/say` | server.js | POST | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 |
| `/api/say/stop` | server.js | POST | DELETE 404, GET 404, POST 200, PUT 404 | DELETE 404, GET 404, POST 200, PUT 404 | DELETE 404, GET 404, POST 200, PUT 404 |
| `/api/settings` | server.js | POST | DELETE 200, GET 200, POST 200/400, PUT 200 | DELETE 200, GET 200, POST 200/400, PUT 200 | DELETE 200, GET 200, POST 200/400, PUT 200 |
| `/api/solo…` | server.js | GET | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 415, GET 200, POST 400/404/415, PUT 415 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/solo` | solo.js | GET | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 415, GET 200, POST 400/404/415, PUT 415 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/solo/brain/get` | solo.js | any | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 415, GET 415, POST 200/400/415, PUT 415 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/solo/brain/keep` | solo.js | any | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 415, GET 415, POST 200/400/415, PUT 415 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/solo/brain/remove` | solo.js | any | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 415, GET 415, POST 400/415, PUT 415 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/solo/bring` | solo.js | any | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 415, GET 415, POST 400/415, PUT 415 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/solo/key` | solo.js | any | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 415, GET 415, POST 400/415, PUT 415 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/solo/voice` | solo.js | any | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 415, GET 415, POST 200/400/415, PUT 415 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/speak-up` | server.js | GET | DELETE 404, GET 200, POST 404, PUT 404 | DELETE 404, GET 200, POST 404, PUT 404 | DELETE 404, GET 200, POST 404, PUT 404 |
| `/api/stake` | server.js | POST | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 | DELETE 404, GET 404, POST 200/400, PUT 404 |
| `/api/status` | server.js | any | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/thought` | server.js | GET, POST | DELETE 404, GET 200, POST 200/400, PUT 404 | DELETE 404, GET 200, POST 200/400, PUT 404 | DELETE 404, GET 200, POST 200/400, PUT 404 |
| `/api/tts` | server.js | POST | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST -1/400, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 |
| `/api/tts/ready` | server.js | POST | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/tts/voices` | server.js | POST | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 | DELETE 200, GET 200, POST 200, PUT 200 |
| `/api/tts/warm` | server.js | POST | DELETE 404, GET 404, POST 200, PUT 404 | DELETE 404, GET 404, POST 200, PUT 404 | DELETE 404, GET 404, POST 200, PUT 404 |
| `/api/update` | server.js | POST | — | — | — |
| `/api/watch/photo` | server.js | DELETE | DELETE 400, GET 400, POST 400, PUT 400 | DELETE 400, GET 400, POST 400, PUT 400 | DELETE 400, GET 400, POST 400, PUT 400 |
| `/api/watch/session` | server.js | DELETE | DELETE 400, GET 400, POST 400, PUT 400 | DELETE 400, GET 400, POST 400, PUT 400 | DELETE 400, GET 400, POST 400, PUT 400 |
| `/api/weather` | server.js | any | DELETE 409, GET 409, POST 409, PUT 409 | DELETE 409, GET 409, POST 409, PUT 409 | DELETE 409, GET 409, POST 409, PUT 409 |
| `/api/weather/place` | server.js | POST | DELETE 200, GET 200, POST 400, PUT 200 | DELETE 200, GET 200, POST 400, PUT 200 | DELETE 200, GET 200, POST 400, PUT 200 |
| `/api/web/open` | server.js | POST | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 | DELETE 404, GET 404, POST 400, PUT 404 |
| `/api/web/read` | server.js | POST | DELETE 502, GET 502, POST 502, PUT 502 | DELETE 502, GET 502, POST 502, PUT 502 | DELETE 502, GET 502, POST 502, PUT 502 |
| `/api/web/reddit` | server.js | any | DELETE 502, GET 502, POST 502, PUT 502 | DELETE 502, GET 502, POST 502, PUT 502 | DELETE 502, GET 502, POST 502, PUT 502 |
| `/api/web/search` | server.js | POST | DELETE 502, GET 502, POST 502, PUT 502 | DELETE 502, GET 502, POST 502, PUT 502 | DELETE 502, GET 502, POST 502, PUT 502 |
| `/classic` | server.js | any | DELETE 404, GET 200, POST 404, PUT 404 | DELETE 404, GET 200, POST 404, PUT 404 | DELETE 404, GET 200, POST 404, PUT 404 |
| `/remote` | server.js | any | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 | DELETE 404, GET 404, POST 404, PUT 404 |

Routes that can't be asked blindly (they'd run the real updater, stop the helper, hold a stream open, or open the car's camera) are tested by name instead: .

## What she keeps (files in her data folder)

- `/licences.txt`
- `CHANGELOG.md`
- `MAP.md`
- `body.json`
- `car-blocks.json`
- `car-misses.json`
- `car-places.json`
- `car-speed.json`
- `car-trips.json`
- `chat.json`
- `closing.json`
- `config.json`
- `conversation.json`
- `darkly-news.json`
- `darkly-reports.json`
- `facts.json`
- `gestures.json`
- `hobbies/azazel.json`
- `hobbies/ghosts.json`
- `hobbies/herbert.json`
- `hobbies/pieces.json`
- `hobbies/shop.json`
- `hobbies/sigils.json`
- `hobbies/stash.json`
- `hobbies/tarot.json`
- `hobbies/unit2.json`
- `index.json`
- `inner.json`
- `ledger.json`
- `life.json`
- `likes.json`
- `memories/default.md`
- `memory.md`
- `notes/memos.md`
- `notes/notes.md`
- `people.json`
- `persona.md`
- `personality.json`
- `phone-routines.json`
- `place.json`
- `places.json`
- `reminders.json`
- `robot-log.jsonl`
- `said-recently.json`
- `scenes.json`
- `selfread.json`
- `sessions.json`
- `settings.json`
- `shown-things.json`
- `side.json`
- `stake.json`
- `state.json`
- `stats.json`
- `tags.json`
- `talk.json`
- `thoughts.json`
- `tricks.json`
- `ui.json`
- `web/places.json`
- `world.json`

## Settings in config.json

- `claudeModel`
- `geminiModel`
- `localLora`
- `localUrl`
- `musicDir`
- `port`
- `remote`
- `remotePin`
- `whisperModel`
- `whisperUrl`

## Her code: 26 server modules, 55 page scripts

| Module | Lines | What it is |
|---|---|---|
| adb-find.js | 214 | Getting hold of the phone's own controls (adb), and finding Wireless debugging's port without being told it. |
| apphost.js | 178 | Her server's way in when it runs inside her own app (v2.06): the program her app starts (ServerHost.java). |
| books.js | 331 | Her books: a copy of Darkly Agent's numbers, kept on this phone. |
| brainhost.js | 452 | Her offline brain, run inside her own app. |
| brainscore.js | 72 | How good each offline brain is on this phone, from what really happened with it: not one thing but several. |
| car.js | 171 | The toy car: the WL Tech FPV CAR (HD720 Wi-Fi camera module on a 1/64 RC car), driven from her server. |
| core-memory.js | 235 | The new Nessari's memory (v2.0, "the new core"). Built on his spec: she's a persistent person, and her core need is |
| darkly.js | 308 | The link to Darkly Agent. |
| friend.js | 97 | Darkly's other phone, when it is thinking for her. |
| guard.js | 37 | Who is allowed to ask her anything. Coming from this phone isn't enough: a web page open in a browser here, or one |
| hearhost.js | 185 | Her offline hearing, run inside her own app. |
| inapp.js | 110 | What changes when her server runs inside her own app instead of in Termux (v2.06). |
| inner.js | 187 | Her inner day (v2.42): one loop that runs while he isn't talking to her. What her phone feels (charge, warmth, light, |
| library.js | 183 | Her library: public-domain books she can search and read (library/*.txt, built by library/build.py), plus any |
| life.js | 254 | Her own life (v2.17): things that really happened to her while he wasn't talking to her. She reads her library a |
| lookups.js | 280 | Things she can look up directly. |
| owncode.js | 96 | Her own code, looked up. All of it is far too much for a brain on a phone to hold at once (millions of characters, |
| phone.js | 613 | Phone driving: Nessari operates the phone she lives on (open apps, read the screen, tap, swipe, type) |
| runcode.js | 25 | Her running code, when running it beats guessing. Not a security sandbox: a throwaway folder, a short time limit, nothing |
| selfread.js | 59 | Her reading herself: every character of her own code that's on the phone, a page at a time, in order, with one line |
| server.js | 1982 | Darkly Robot brain server. Runs in Termux on the robot's phone. |
| solo.js | 176 | Nessari Solo's own part of her server: what only happens in the app that needs no Termux (app/solo). |
| stake.js | 50 | What she actually depends on, told to her straight: charge and enough free room on the phone to run (a network is her reach, not her life). |
| thoughts.js | 52 | Thinking about her thinking. Each answer of her own brain's is kept with what she was handed to answer it. When it's |
| update.js | 20 | Her Update button (v2.10): run where git and her scripts are (Termux). Says "current" or "offline", or starts |
| web.js | 149 | Her reach onto the open web: a search, reading a page as plain text, and Reddit read properly (a community's |

Page scripts: `abilities.js`, `agent.js`, `app.js`, `asisel.js`, `attention.js`, `audiosmarts.js`, `autocam.js`, `behaviors.js`, `brains.js`, `car.js`, `core/addon-read.js`, `core/addons.js`, `core/core.js`, `core/desk.js`, `dark.js`, `day.js`, `extras.js`, `face.js`, `find.js`, `flow.js`, `hands.js`, `hearfix.js`, `hearing.js`, `hobbies.js`, `inner.js`, `jobs.js`, `memory.js`, `menu.js`, `mind.js`, `native.js`, `nightwatch.js`, `ownlife.js`, `pad.js`, `people.js`, `perception-common.js`, `perception-worker.js`, `phone.js`, `pick.js`, `picks.js`, `quick.js`, `selfcare.js`, `senses.js`, `solo.js`, `stick.js`, `study.js`, `sw.js`, `tags.js`, `talk.js`, `tricks.js`, `update.js`, `variety.js`, `vision.js`, `watch.js`, `web.js`, `who.js`

## Days, times and other edges that are written down and tested

- a day that doesn't exist is said not to exist, not turned into the next real one
- 'the 0th' and 'the 99th' aren't days of any month
- the 31st means the next month that has a 31st
- February 29 is the next one that exists
- tomorrow and the days of the week are the right date on every day of three years, in clocks that change
- the two days a year the clocks change in her own town
- a day a whole country skipped: Samoa had no December 30th in 2011
- a time the clocks skip, or have twice, still gives one time she can ring at
- midnight, the end of the year, and the minute after
- times that aren't times are turned down
- a length of time too big to be a date makes no reminder and breaks nothing
- saying a time or a day for something that isn't one doesn't throw

## Other edges, held by tests

- every route her code answers is in the table, or has a test of its own
- the table names no route that is gone
- the routes handed their own test are all still there, and each is tested below
- every route, every method, every kind of body, running ${mode === "plain" ? "on its own" : mode === "solo" ? "as Nessari Solo" : "inside her app"}
- a request with a body nobody can read gets an answer, not silence (Darkly Agent and the toy car)
- /api/darkly/next is held open until there is something to say (and then lets go)
- /api/car/video keeps its answer open, and says so when the car isn't there
- /api/local-stream answers as a stream of events
- updating: refused unless it comes from her own page; Solo says to install the newer app; nothing here runs the real updater
- /api/host/stop belongs to the app's own host (port 3001), not her server
- files: save, read, append, list, overwrite, delete; and nothing outside her folder
- settings: an object is kept and read back; anything else is turned down
- logs: a line goes in and comes back, and the length asked for is kept sensible
- the new look: switch to it, \"/\" shows it, switch back, and a strange answer means the classic
- what she's told about him: learn, see it, forget it; a talk is kept; empty things are turned down
- running code: needs her code key, runs short code, stops long code, says what went wrong
- another website can't use her: a request from a page on another address is refused
- her music: the list, whole files, a slice of a file, and no way out of the music folder
- remote control: off means off; on needs the PIN; with it, only the remote page's own things
- a wrong PIN can't be guessed past by the remote page's quirks
- no two things on a page share an id (the second would never hear its click)
- every control with an id has a script that listens to it
- every tab that exists can be reached from somewhere, and goes back where it came from
- operate every control on every screen, twice (the second time with what the first made)
- what's on each screen is what tests/controls.json says, and every control was operated
- every button on the settings list leads to its tab, and Back goes to where it came from
- the face screen: the settings, her stuff and the chat open, and close
- she's called by her own timing: opening Personality before she has loaded doesn't break it
- the remote page turns down a PIN a header can't carry, saying so
- typing to her: what she can do herself, she does at once; what needs her brain goes to it and the answer comes back
- teaching her a fact: it's kept, listed, still there after a restart of the page, and can be taken away
- a reminder: set by asking, listed with its words, and gone when cancelled
- her name: changed and saved, kept after a reload, undone, and a copy kept by name and brought back
- every switch on the settings screens: flipped, kept by her server, and still flipped after she starts again
- the Files tab: look into a folder, open a file, change it, save it, close it, and the change is on disk
- Try the new Nessari switches her whole page, and 'Back to the classic' switches it back
- Put settings back to how they came: asks, then clears what she saved
- the new page: say something, she answers; teach her; the side chat can be kept or cleared
- STOP stops the motors, wherever she is on the page
- the main controls can all be reached on a small phone and on a tablet

## What the browser sweep may find, and why (tests/support/button-reasons.mjs)

Server errors her own page may get with no phone attached: `/api/say` 503, `/api/web/read` 502, `/api/web/reddit` 502, `/api/weather/place` 502, `/api/news` 502.

Controls that show nothing when operated on their own:
- `^(face) | button#stopBtn`: STOP is only on screen when she has a body to stop; the sweep has none (STOP flow test (shows it with a body))
- `^talk | button#sideClear`: clears a side chat that's empty here (the new page's side chat flow test)
- `^tricks | input#trTorch`: switches the phone's torch, which isn't here (phone only)
- `^voice | select#setRecognizer`: no speech services here to choose between (phone only)
- `^brain | select#brainModel`: no brain files here to choose between (phone only)
- `^phone | button#btnAppSettings`: opens Android's own settings (phone only)
- `^(face) | button:submit`: Send with nothing typed does nothing, on purpose (typing to her (flow test))
- `^talk | button#picBtn`: opens the phone's picture chooser, which the sweep can't see into (file chooser opened: operated by hand on the phone)
- `^talk | button:submit`: Send with nothing typed does nothing, on purpose (typing to her (flow test))
- `^phone | button#btnPlace`: needs the phone's location, which isn't here (phone only)
- `^/core/index.html | canvas#face`: her face is a picture, not a control (drawn on the new page)
- `^/core/index.html | p#hers`: a line of text that can be tapped to select it (the new page (flow test))
- `^/remote.html | input#pin`: typing a PIN does nothing until Connect (remote PIN flow test)
- `^/tags.html | input#from`: a box on the sheet; Print uses it (tags page)
- `^/tags.html | button:submit`: Print opens the phone's print screen (phone only)

## What no test here can reach

These need the real phone, a person, or the internet, and are listed so nobody thinks they were checked:

- Termux's own tools (speech, the camera, sensors, notifications, SMS and calls), the phone's battery and temperature, Android permissions
- The body board and the toy car over real Wi-Fi/Bluetooth; Darkly Agent over a real link
- Real weather, news, Wikipedia, geocoding and the Claude/Gemini services (the tests give her stand-ins that are unreachable or pretend)
- The vision models (`/vendor/mediapipe`, downloaded by `scripts/robot-vision-download.sh`) and the speech and voice engines
- How it looks and feels in a hand: only a person can say the face is right

## Bugs this mapping found and fixed

- A Darkly or toy-car request with a body that couldn't be read hung forever instead of answering (server.js)
- `/api/music/file` answered 200 with nothing for a folder (server.js)
- "every day at 0:00" meant noon (quick.js)
- Impossible days (February 30, April 31…) were quietly moved to another date; now she says there's no such day (quick.js)
- A weekday could be wrong, or "tomorrow" could be today, on the days clocks change (quick.js)
- A date out of range or not-a-number threw instead of being spoken (quick.js)
- Opening the Personality tab before she had loaded threw an error (app.js)
- A PIN with characters a web header can't carry threw an uncaught error on the remote page (remote.html)
- A fact taught in her first seconds went to a file she never reads again (memory.js)

