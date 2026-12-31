# Nessari
A phone robot: a Galaxy S22 is her head and brain, with a face, voice, eyes, ears, an offline brain, and a tank body on the way.
_Updated: 2026-12-31_
_The deepest map, built from her code and tests and kept honest by a test: `MAP-DEEP.md` (every screen, control, route, file and edge)._

## Face and screens
- **Face** `public/face.js` : her home screen, drawn live: eyes, brows, a talking mouth with teeth and tongue, nose, ears, jaw nodes
  - **Fans** : two cooling fans low on her face; spin up when she is warm, thinking, talking or charging
  - **Charging straw** : her own design, clipped to the cable; sips power under 50%, slurps when full
  - **Asisel hologram** : her pet rock on a projector below her chin; poke him and he flares
  - **Floating hands** `public/hands.js` : 29 gestures plus counting 0 to 10
  - **Makeup and pastimes** : lipstick, mascara, blush, perfume, nails, tarot, sigils, humming, holiday hats
  - **Touch** : knows where and how you touch (tap, stroke, scratch, tickle, boop, pinch, slap) and reacts
- **Chips** : brain, body, phone controls (tap to recheck) and battery, at the top
- **Brain marks** : the offline brain list says works, crashed or not tried for each file
- **Asisel** : her pet rock, in his aquarium under her chin; answers in the Tide pool creature's words (public/asisel.js) when talked to, tapped or mentioned
- **Top row on the face** : the brain's name and the battery, then icons: who she is, sound, Chat, Her stuff, Settings
- **Talk circle** : the mic button; tap for one sentence (green), double tap or hold for always listening (purple, name needed)
- **Type box** : type to her instead of talking
- **Suggestion buttons** `public/picks.js` : one-tap offers for what you might want next; tap an empty spot to see them
- **STOP button** : red, always on screen; stops every motor
- **Night Watch** `public/nightwatch.js` : the switch in Phone and app; she shows as a light in the Night Watch app
- **Light mode (stick figure)** `public/stick.js` : a stick figure on black; far less drawing, cooler phone
  - **Pastimes** : about forty (juggling, yo-yo, skateboard, handstand, a nap, a cat to pet)
  - **Touch map** : head, arms, hands, belly, feet; petting and poking get different reactions
- **Avatars** : the colour look for each personality (Nessari's face; Robot, Sparky the robot dog, Gus the brass robot)
- **Go dark** `public/dark.js` : a dim silver stick figure on black; everything keeps running; a touch brings it back
- **Lock screen card** : her face, mood and last line on the lock screen, with play, next and previous buttons
- **Remote page** `/remote` : open from another phone on the same Wi-Fi, with a PIN
  - **Watch live** : her camera with sound; switch cameras while watching
  - **Make her talk** : "Say exactly this" or "Ask her this"
  - **Buttons** : tricks, moods, face moves, effects, sounds, songs, hands, body moves, vibration, voices

## Panel tabs
- **Settings list** : find a setting by name; Personality, Memory, Voice and hearing, Brain, Behaviour / Look and screen, Eyes and senses, Phone and app / Tools, Advanced; Check for update and the version at the bottom. "Avatar" closes it. Chat and Her stuff open from the buttons on her face
  - **Memory** : two sides, About you and Her own life; Clear conversation
  - **Behaviour** : talks on her own, reacts, quiet at night, Hush for an hour; morning and daily rundown, notifications out loud
  - **Tools** : Timers and reminders, Room watch, Tricks and fun, Body and car
  - **Advanced** : Status, Logs, Files, copy a problem report, try the new Nessari, put settings back to how they came
  - **Also** : text size (Look and screen), voice volume (Voice and hearing), look for updates by itself (Phone and app)
- **Chat** : the conversation, with a picture button to send her a photo or screenshot
- **Her stuff** : her sigils, music, tarot, Asisel and the shop
  - **Places on the web** : her saved sites, with Open and What's new buttons
  - **Her hobbies switches** : Asisel on her face, the nightly tarot card, and its hour
- **Status** : brains, hearing, voice, battery, heat, memory, cache reuse, and the body inventory
- **Timers and reminders** : every timer, alarm and reminder, with cancel
- **Room watch** : start a watch, pick what happens if someone is there, browse past watches and pictures, delete one
- **Personality** : the personality builder
  - **Presets** : Nessari, Plain robot, Grumpy old robot (Gus), Hyper puppy-bot (Sparky)
  - **Figure and voice** : stick figure, voice, pitch, speed, Hear it
  - **Traits** : sliders for sarcasm, warmth, chaos, bluntness, confidence, curiosity, drama, swearing, reply length
  - **Who she is** : name, identity, inspiration, body feelings, catchphrases, likes, mastery, notes
  - **Saves and backups** : save a copy, undo, restore an older version
  - **What she'll be told** : the exact text her brain receives
- **Voice and hearing** : how she listens and speaks
  - **When she listens** : on tap, or all the time
  - **What she answers** : only her name; name, a look or a follow-up; or everything
  - **Speech to words** : automatic, offline only, or online only; Test hearing
  - **Her voice** : one list of named voices with a speed score (~99 fastest); volume, speed, pitch, Test voice
- **Brain** : which brain answers (Gemini first, Claude first, one only, or offline only), and which one does her own chatter
- **Look and screen** : light mode, stick figure colour, pastimes, gravity, switch when hot, hands, lock screen card, hide the notification bar, full screen
- **Eyes and senses** : faces and hand signs, recognizing people, eyes follow movement, resting eyes, QR codes, marker tags, NFC, photos by herself, camera Auto / Front / Back, hear which way sounds come from
  - **Camera and sensor readings** : live camera, Test look, and every sensor's numbers
- **Her own life** : read and write while charging (on/off), bring things up (on/off), read a page or write now, her writing, what she wants to ask you, her books and what she thinks of them
- **Behaviour** : how often she talks on her own, react to things, quiet at night, Hush for an hour, morning and daily rundown, notifications out loud
- **Find files for her** (Nessari Solo) : brains and voice layers found on the phone or in a chosen folder, added in one tap
- **Tricks and fun** : buttons for videos: trick book, photo, 10s video, 15s memo, face moves, songs, sounds, effects, vibration, Morse, voice styles, Stop everything
- **Body** : connect USB or Bluetooth, hold-to-drive pad, parts list, safety switches (stop if tipped, move on her own)
  - **Toy car** : the WL Tech FPV car: connected or not, Drive the car, Check, speed 1 2 3, steering trim, play with the car on her own (off)
- **Phone and app** : look for updates by itself, her app's battery setting, your town for weather, Darkly Agent link, remote control
- **Files** : browse and edit her data files
- **Logs** : what she heard, said and did

## What she can do (tools)
### Plain words, no brain needed
- **Timers and alarms** : "set a timer for ten minutes", "wake me up at 7:30"; rings until "okay" or "snooze"
- **Reminders** : "remind me at 6 to call Mom", "remind me every weekday at 7 to take my pills"
- **Time and dates** : "what time is it", "how many days until Christmas"; her brains get the day, time and time zone with every message
- **Sums and conversions** : "15 percent of 80", "10 mm in inches"
- **Lists** : "add milk to the shopping list", "what's on the shopping list", "take eggs off"
- **Notes** : "note that the oil filter is a 26300-35505", "what did I say about the oil filter"
- **Where things are** : "the socket is in the top drawer", "where's the socket"
- **Step by step** : "walk me through the oil change list", then "next", "repeat", "back"
- **Voice memos** : "take a memo", "read my last memo"
- **Flashlight, volume, brightness** : "flashlight on", "quieter", "dim the screen"
- **Notifications** : "read my notifications", "what did I miss", "announce my notifications"
- **Music files** : "play some music", "play (name)", "pause", "next"
- **What's new** : "what's new", "what can you do now"
- **Hearing corrections** : "when you hear grok, I mean Groq", "what words do you correct", "forget the correction for grok"
- **Roundabout requests** `public/pick.js` : "we're out of milk" is matched to a job by the offline brain, held to a fixed shape
### Look-ups (need internet, no key)
- **Weather** : "what's the weather", "will it rain", "weather in Denver"; set your town once
- **Wikipedia** : "look up the Hoover Dam", then "tell me more"
- **find** `lookups.js` : definitions, synonyms, rhymes, currency, crypto, stocks, scores, earthquakes, jokes, facts, quotes, this day in history, holidays, sunset, air quality, alerts, time elsewhere, recipes, drinks, lottery, TV, who's in space, translation, countries
- **news** : "any news", "AI news", "news about Reno"
- **Morning rundown** `public/day.js` : weather, reminders and Darkly's holdings; "good morning", "what's my day"
### Web and Reddit
- **web_search** : "search the web for …", "google …"
- **read_page** : "read https://…"
- **reddit** : "what's new on r/Gnostic", "read r/Hermeticism"
- **places** : "check my places", "add r/occult to my places", "my places"
- **open_site** : "open r/ChristianOccultism" opens it in the phone's browser
### Using the phone
- **use_phone** : "open YouTube and search for cat videos", "check my email"; reads, taps, types, scrolls, then reports
- **open_app** : opens an app instantly
- **phone_key** : home, back, recents, volume, play/pause
- **read_phone_screen** : reads the app behind her face
- **Direct switches** : wifi, bluetooth, mobile data, airplane mode, location, dark mode, do not disturb, battery saver, auto rotate
- **Close all apps** : "close all apps", then puts her back on screen
- **Turn the bloat back off** : re-applies the robot-dedicate list
- **phone_routines** : finished phone tasks are saved and replayed with no AI; forget_phone_routine clears one
- **phone** : flashlight, location, Wi-Fi, nearby networks, cell towers, brightness, volume, notification, toast
### Camera and seeing
- **take_photo, record_video, record_voice** : saved to the gallery under Nessari
- **switch_camera** : "switch cameras", "use your back camera" (held 20 min), "pick your camera yourself" (auto); front, back, the other one or auto
- **look** : takes a photo and sees it (online brains)
- **see_my_face** : a picture of her own screen
- **read_text** : "read this"; reads printed text offline
- **scan_code** : reads a QR code or barcode
- **see_people, see_objects** : who and what is in view, offline
- **count_fingers** : fingers, hand signs and pointing
- **learn_gesture** : "learn this gesture as peace out"; can start a trick
- **see_tags, name_tag** : "this tag is the charger"
- **mirror_mode** : copies your expression
### People, places and memory
- **remember_face** : "this is Sam", "remember my face as Johnny"
- **who_is_here, list_people, note_about_person, forget_face** : who she knows and what she knows about them
- **name_room, which_room** : "this is the kitchen"
- **learn_thing** : "this is my good screwdriver" (hold it up)
- **remember_place, where_am_i** : named places by location
- **remember, read_memory, forget_memory** : "remember that …", "what do you know about me", "forget about …"
- **save_note, list_notes, read_note, delete_note** : notes and lists
- **Open loops** : things she meant to bring up later (when you're back, when internet returns)
### Her desk
- **manage_timers** : list, cancel, snooze, alarms, reminders
- **lists** : add, read, remove, clear
- **music** : play, pause, next, shuffle your own files
- **watch_room** : "watch the room" … "I'm back"
- **switch_personality** : "be Gus", "bring back Nessari", "who can you be"
### Performing
- **play_song** : synth songs (Twinkle, Ode to Joy, The Entertainer, Für Elise…) or her own notes; face dances
- **sing** : "sing me a song about my cat"; her own words on a melody
- **sound_effect** : drumroll, rimshot, airhorn, laser, sad trombone, boing, coin, explosion, applause and more
- **vibrate** : heartbeat, purr, SOS, laugh, knock, earthquake, or a custom pattern
- **face_effect** : disco, rainbow, dance, dizzy, heart eyes, shades, laser eyes, glitch storm, sparkle, strobe
- **face_gesture** : wink, eye roll, side eye, startle, reboot, nod, shake head
- **morse** : "say SOS in morse", "with the flashlight"
- **voice_style** : normal, chipmunk, deep, whisper, dramatic, fast, slow, villain, excited, anime ("use your anime voice")
- **echo** : "echo me like a robot"; chipmunk, deep, reverse, robot, fast, slow
- **listen_pitch, hum_back** : "what note is this", "hum it back"
- **hands** : any gesture or a number on her fingers
- **move** : "stand on one foot", "wave", "bow", "do a handstand"
### Tricks and games
- **do_trick** : "do a trick", "do the possessed thing", "fortune teller"; 72 built in
- **list_tricks, save_trick, forget_trick** : she can invent and save her own (marked ★)
- **play_game** : rock paper scissors, Simon Says, reaction test, staring contest, red light green light, colour hunt, clap-back, scavenger hunt, what's missing, body Simon Says, finger math, follow my finger, balance, guess the sound, match my note
- **Claps** : two claps and she listens; three for a random trick
- **QR triggers** : a printed `nessari:trick:possessed` code starts that trick
- **vibro_spin** : "spin"; turns on a smooth table with the vibration motor
### Library and study
- **library_list, library_search, library_read** : 19 public-domain grimoires and old texts, plus your own books
- **Your own books** : .txt, .md, .epub, .pdf in Download/Nessari library
- **study_book** : "study the Goetia"; notes on each passage, in the background
- **study_quiz, study_check, study_mark** : "quiz yourself"; spaced repetition
- **study_note, study_notes** : "what have you learned about Paimon"
### Hobbies and Asisel
- **make_sigil** : "draw a sigil for …"
- **planetary_hour, planetary_ring** : "what's the planetary hour", "ring me at the hour of Venus"
- **compose_piece, play_piece** : "compose something", "play your latest piece"
- **tarot_pull** : "pull a card"; a nightly card too
- **ghost_hunt** : "let's go ghost hunting"
- **azazel_act** : "dust Asisel", "glare at Asisel", "pay Asisel", "show me Asisel up close", "pet Asisel"
- **azazel_diary** : "read me Asisel's diary"
- **shop** : her play-money side business: sigils, seals, overnight ghost watch, tarot subscription; "what do I owe you", "I paid"
- **pet_act, pet_diary** : the others' pets: Gus's cactus Herbert, Sparky's toy stash, Robot's drone Unit 2
- **Straw** : "take a sip", "bend your straw", "share your straw", "give Asisel some"
### Darkly Agent
- **ask_darkly** : "ask Darkly …", or just say what you want from it; she asks first before anything that changes something
- **Scheduled asks** : "every two hours ask Darkly what's going on", "what did Darkly say", "stop asking Darkly"
- **Her books** `books.js` : "what am I holding", "is the trader running", "how are the leads", "am I beating the market", "what's the AI spend", "update your books"
### Herself
- **self_check** : "systems check", "are you okay"
- **hearing_test, calibrate_ears** : tests her microphone and sound direction
- **read_sensors** : every sensor reading
- **read_diary, write_diary** : her daily diary and achievements
- **read_changelog** : what changed in her
- **tweak_personality** : "be more sarcastic", "stop swearing", "your name is Bolt now"

## Brains and voice
- **Gemini** : online brain, tried first by default; picks Google's newest stable Flash model
- **Claude** : online brain; backup keys switch over by themselves; prompt caching keeps cost down
- **Offline brain** `brainhost.js` : llama.cpp with a .gguf model, no internet
  - **Runs inside her app** `BrainHost.java` : gets the phone's fast cores; Termux runs it if the app can't
  - **Rests while the car is driven** (v1.70) : after 20 s of the car's picture her app lets the brain go (about 1.2 GB back; Android kept ending Termux for memory) and Termux keeps out; back 10 s after the picture stops. A question for it wakes it for 3 minutes.
  - **Biggest model that fits** : chosen from free RAM; steps down if a model keeps dying
  - **Saved readings** `data/brain-saves/` : her standing notes reload in a second after a restart
  - **Trained voice** `training/` : an optional adapter for her manner, added with robot-voice
  - **Darkly's other phone** `friend.js` : when its llama-server is on and she is on its hotspot, it answers instead of hers; looked for once a minute, nothing to set up (that server needs --host 0.0.0.0); "friendBrainUrl" in config.json for another address, "off" to stop
- **Brain order** : set in Settings, Brain
- **Hearing** : Google's recognizer online, whisper.cpp offline, or the phone's speech service in her app
  - **Hearing fixes** `public/hearfix.js` : words her hearing gets wrong are put right
- **Voices** : natural Piper voices (best, offline), offline phone voices (instant), online phone voices
- **Personalities** : Nessari, Gus, Sparky, Robot, or your own; each has its own conversation, figure, voice and manner
  - **Switching** : "be Gus", "next personality", a swipe across her, or L1/R1 on a controller
- **Manners** `public/talk.js` : say less, one strike, no unasked talk at night or after "be quiet"
- **Not repeating herself** `public/variety.js` : her own lines are checked against what she said lately

## Body
- **Body board** `firmware/darkly_body` : ESP32-S3 over USB-C or Bluetooth ("Darkly Body") (not finished: never flashed on real hardware)
  - **M1, M2** : left and right tank tracks
  - **M3** : spare motor (crane, spinner, anything)
  - **S1 to S4** : servos; S1 and S2 are the arms
  - **D1** : on/off output (light, relay, or a buzzer that plays songs)
  - **Watchdog** : stops every motor if the phone goes quiet for 1.5 seconds
- **drive** : "drive forward for two seconds"
- **use_part** : "lift the crane"
- **update_part** : "motor three is a little crane; forward lifts the hook"
- **update_tracks** : mark tracks installed, flip a backwards side
- **Tip-over stop** : motors stop if she falls over
- **Move on her own** : a switch in Body (off)
- **Toy car** `car.js`, `public/car.js` : drives the WL Tech FPV car over its own Wi-Fi (WL_FPV_CAR, no internet), from Darkly's controller remake (RC-Controller-wifi.app.rebuild.)
  - **Drive screen** : the car's camera full screen (`/api/car/video`, decoded on the phone's hardware), with a stick (steers by angle: straight within 20°, gentle at first, full turn at 90°), speed 1 2 3, STOP, connection state and close on top; her face and camera rest while it's open, and so do her figure, pastimes, fidgets, sound naming, auto photos, tilt remarks and speaking up on her own (talking to her, reminders and heat care carry on); "let me drive the car", "car controls" or "watch through the car" opens it
    - **Speed and turn** : speed 1 2 3, MAX (full range) once Full speed is unlocked (locks again each time the screen opens); turn 1 2 3
    - **Circle left / right** : drives round at the circle speed, full lock; any stick, STOP or ○ ends it
    - **Photo** : saves the car's picture to Pictures/Nessari
    - **Connected timer** : time since the picture came up, gold at 4:00; "Car disconnected" and the car stopped when the picture stops for 2 s
    - **Drive settings (⚙)** : whole or fill, zoom, brightness, flip; circle speed, less steering at speed, extra lock at full turn, steering trim, Full speed; remembered on the phone
    - **Controller test and calibration** : also in Body > Toy car; see Game controller
    - **Picture busy** : when the FPV Car app or the Termux controller holds the car's picture, it says so and takes it once they close
  - **Game controller** : on the car's Wi-Fi, R2 forward, L2 reverse (or the right stick), left stick steers, ○ stops; with the drive screen open every button is the car's: hold ✕ brake, D-pad speed and turn, □ photo, L1/R1 circle, L3 fit, R3 zoom, buzzes at 4:00 and when the car drops out
    - **Calibration for worn controllers** `public/pad.js` : each controller measured at rest on connecting, on Recalibrate and after 6 s untouched; stick drift and trigger rest taken out, dead zones, self-pressing buttons ignored until released 1.5 s; for everything the controller does, remembered per controller
    - **Controller test** : sticks, triggers and buttons raw and as read; tap a button to turn it off; stick and trigger dead zones, idle check, Recalibrate (3 s hands off); the car gets nothing while it's open; Options closes it
  - **Plain words** : "drive the car" (she takes it out herself), "drive the car forward for two seconds", "car left", "spin the car", "car faster", "stop the car", "is the car connected", "car help"
  - **Explore** : "explore", "drive around on your own", "go find the door", or the Explore button on the drive screen: she drives by the car's camera for a minute, backs up and turns when the picture freezes (a bump), tries harder when stuck and asks you to back it out after six failed tries; the stick or a controller takes over while you drive and she carries on a moment after you let go; stop, STOP or ○ ends it. At the end her brain says a line about the trip (one answer, car parked; a ready-made line when it would be her offline brain with the drive screen open, to spare memory, or when her brain says nothing)
  - **Car eyes** : "what does the car see" (her brain describes the car's picture), "car, look around" (four views in one picture), "take a picture with the car"; online brains see, offline reads words only
  - **Veering** : while exploring, steers away from the half of the picture that changes much more (something close)
  - **Seeing it coming** : turns when a wall suddenly fills the view, backs out when it suddenly goes dark (under furniture); pauses to look around at new spots; says so when the car is picked up
  - **Place memory** `data/car-places.json` : each view matched to remembered places by her scene model; seeks new places, avoids known trap spots, remembers which led to which; "this is the kitchen" names a spot (drive screen open)
  - **Learn its speed** : "learn your speed" or "calibrate the car", parked facing the two wall plates: she measures how far off the wall it is by the plates' gap in the picture, drives bursts forward and back at 30/50/70/100% (stopping short of the wall) and keeps cm a second per throttle, per speed, in `data/car-speed.json`; explore trip notes then give the distance driven
  - **Ruler** : lines over the drive screen's picture at 5, 10, 20, 30, 50 cm and 1 m in front of the car, a tile (30 cm) wide, curved the way the lens bends the floor (lens measured from Darkly's chart photos, Oct 22), with a dotted line straight ahead; a switch in the drive screen's settings (on)
  - **Tile speed test** : "tile speed test" or "learn your speed on the tiles", pointed along the tiles: drives 1, 2 and 3 tiles (30.5 cm) forward and back at 30/50/70/100%, measures each by the nearest tile line in the picture, keeps cm a second and the start-up delay per throttle in `data/car-speed.json`; holds its starting heading by the room compass and turns back when knocked over 3° off
  - **Room compass** : while a test or turn needs it, the room above the floor sliding sideways in the picture gives the turn in degrees (left/right halves matched against a kept picture; forward spread and repeating patterns rejected)
  - **Turning test** : "turning test" / "learn how to turn": every turn measured parked (settle, five looks against the still picture from before); a circle by counting full-lock steps until the start view returns (sets the compass scale and pulse rate), then 100% throttle, wheel 100/50%, each side, 5/10/15/20° aimed from the ones before, each backed out; then a full circle in parked steps and there-and-back (180°, 91 cm, 180°, 91 cm) judged against the start picture; notes start "ladder: rung N"; keeps degrees a second and the delay in `data/car-speed.json` (turn)
  - **Turn by degrees** : "turn left 45 degrees", "turn right a quarter turn", "do a half turn left", "car turn around": parked steps from the packet table (at most 4 packets, about 20°), each looked at by the room compass
  - **Go to a spot** : "go to a spot 1 meter ahead and 50 cm left" or "go forward 1 meter then right 20 cm" (cm, m, feet, inches; any order); "car come back" / "bring the car back" drives back to the start and faces the way it started; "car, start here" makes this the start. She keeps a running position (cm right, cm ahead, heading) from parked turns and 50 cm straight legs at 70% that hold their heading; a new start after 10 minutes still
  - **Speed bubble** : on by default while she's driven forward by hand or goes to a spot. The floor check's distance to the nearest thing ahead caps forward speed (full at 40 cm clear, none inside 2 cm, by the stopping distance and a 0.35 s delay); a sudden thing ahead at speed brakes with reverse, full reverse (MAX) when it's already inside about 8 cm. Careful (as if 20 cm) before the floor is learned or when too dark. "speed bubble off/on". Counts go in the hand-driving log line.
    Hand driving (v1.70) is never slowed: only a floor block seen in two looks within 40 cm, or a wall, counts, and it brakes only when that is inside its stopping distance (1 cm + 0.25 s of travel + braking at 220 cm/s²; full reverse within 5 cm); no forward with the nose within 2 cm. Self-driving keeps the careful cap.
  - **Kick start** : on by default. A drive under 70% from a stop (or changing direction) first gets 120 ms at full throttle, then the asked speed, so slow speeds start. "kick start off/on".
  - **Smart hand driving** : four switches; since v1.70 only stuck stop is on by default, the others start off once ("stuck stop / corner limit / side nudge / straight hold on/off"). Stuck stop: throttle on, picture still for 1 s, stops pushing that way until the stick is let go or reversed. Corner limit: full lock caps forward at 75%. Side nudge: straight forward, steers away from the busier half of the picture (half of explore's veer). Straight hold: stick in the straight window, the room compass holds the heading (compass runs only then). Counts in the hand-driving log line.
  - **Reverse limit and auto trim** : hand reverse capped at 70%, off by default since v1.70 ("reverse limit off/on"). Auto trim: after a drive with 2.5 s+ of straight hold steering one way (average 0.08+), the car trim moves 2 steps that way; if the next drive is worse it undoes it and flips the direction it assumes ("auto trim off/on"). Explore also uses the speed bubble and corner limit; going to a spot also stops when stuck.
  - **Follow and seek** : "follow the (red/green/blue) laser", "follow the (colour) tape/line", "stay between the (colour) lines" / "drive the track", "find the light", "find the darkest spot" / "car, hide", "follow the wall on the left/right". A 96x54 picture ~8/s only while running; floor points by the lens; pure-pursuit steering (44 cm tightest turn); speed bubble and corner limit (tape modes stop only for a wall). Laser waits up to 20 s for a lost dot, and waits (not quits) when the bubble blocks it; tape gives up after 3 s lost.
  - **Racing** : "the start line is (colour)", "the lines are (colour)". "race mode" / "time my laps" times his laps (start line crossings, 3 s apart); "your turn" / "do N laps" she drives between the lines at her learned speed (+5% after a clean lap, -10% after losing the lines, 45-100%). "best times", "race mode off". Kept in car-speed.json (race.best, race.t, last 30 laps).
  - **Picture freeze** : the speed bubble keeps its last reading through a picture gap under 1.2 s; longer, it drives as if something were 15 cm ahead.
  - **Tap to go** : double-tap the floor in the drive-screen picture; the lens turns the point into cm right/ahead and she goes there with Go to a spot (8 cm to 3 m). A stick touch stops it.
  - **Go N tiles** : "go forward two tiles", "go back one square" (1 to 5): drives that far by the learned speed, then checks the tile lines and says if it was more than 6 cm off
  - **Floor just ahead** : while exploring, the floor 10 to 40 cm in front is checked against floor colours learned under the car's nose: clear means 80% throttle instead of 60%, something on it means turn before reaching it; trip notes count bumps nothing saw coming; after one, its colours stop counting as floor and the picture from just before goes in data/car-misses.json; its own blue lights are ignored, too-dark scenes aren't judged, a turn needs two looks running, and each turn's picture (not-floor tinted pink) goes in data/car-blocks.json
  - **Trip diary** `data/car-trips.json` : the last 30 explore trips (length, bumps, hard escapes, rescues); the last five are added to her notes when he talks about the car
  - **Car tricks** : "car dance", "figure eight", "victory lap", "let the car pick" (spins and points), "car tag" (it runs for 30 s, say "got it")
  - **Plays on her own** : with the Body switch on: a trick when she's bored, a victory lap for your good news, it runs off when a timer rings
  - **STOP** : the red STOP button, "stop", and ○ stop the car; every command runs out in under half a second unless repeated
  - **In her log** : connected or not, driven by hand and how long, tricks; robot-doctor shows the last few

## Phone and sensors
- **Camera** : front, back and wide; she looks when she wants or when asked
- **Picks her own camera** `public/autocam.js` : keeps the side that shows more (light, contrast, focus, movement, a face, how the phone lies); tries the other at most every 3 min, less when warm
- **Offline vision** `public/vision.js` : MediaPipe face tracking, smiles, frowns, blinks, nods as yes, head shakes as no, hand signs; hand signs, body and object finding only with the extraSight setting on (off: spares memory); scene memory always
- **Face recognition** `public/people.js` : people you introduce, kept only on the phone
- **Marker tags** `public/tags.js` : recognized instantly, with distance
- **QR codes and barcodes** : read on sight
- **NFC stickers** : stickers as triggers (off by default)
- **Photos by herself** : (off by default)
- **Hearing sounds** `public/audiosmarts.js` : claps, bangs, music, applause, sirens; dances on the beat
- **Sound direction** `public/audiosmarts.js`, `app/.../Senses.java` : all the phone's microphones through her app; left/right, above/below, roughly front/behind on a sudden sound
- **Motion and other sensors** `public/senses.js`, `app/.../Senses.java` : accelerometer, gyro, magnetometer, light, light colour, proximity, pressure, hall, steps, picked up, magnet near; read by her app straight from Android (Termux:API without her app); battery, heat, RAM
- **Location, Wi-Fi, cell** : where she is and what's around
- **Game controller** `public/pad.js` : a Bluetooth gamepad as her remote (listen, stop, repeat, time, volume, personalities, walk the figure)

## On her own (behaviors)
- **Speaks up** : now and then, less when you don't answer; never at night or after "be quiet"
- **Living face** `public/behaviors.js` : blinks, gaze, squints, chewing while charging, startles, eye contact
- **Attention** `public/attention.js` : one place decides where she looks
- **Greets you** : waves when you come in, by name if she knows you; a wary look for strangers
- **Morning rundown** : once, when she first sees you in the morning
- **Remembers the conversation** : after a quiet spell she writes down what it was about and what you told her
- **Knows what she said herself** : every line she says on her own (reflexes like "Bye, then.", alarms, tarot, car remarks, trader news, notifications she read out) goes into her chat, with why she said it
- **Knows what she did herself** : her pastimes, face effects, hands, look changes, camera switches and car tricks go to her brain (`Mind.doings`), so "what was that animation?" gets an answer
- **Weather and calendar** : umbrella, shiver, sunglasses; witch's hat in late October, Santa hat, party hat; a sandwich at noon
- **Gestures from words** : a salute for "aye aye", a clap for "bravo", thumbs down for "nope"
- **Her inner day** `inner.js`, `public/inner.js` (v2.42): what her phone feels (charge, heat, light, being carried) moves four drives (curious, wants him, wants quiet, needs rest), worked out by rules; the drives choose what she does alone (a page, a look at her own thinking, a note to herself, a dream) and the log says why
  - **Note to herself** : when enough has happened she writes a few lines (where she was, what she wants next) and reads it first next talk
  - **Dreams** : when she's tired and has had a full day, pieces of it are mixed into a dream; kept as a dream, told to him as one, and it can start her next piece of writing
  - **Her own life > Her inner day** : the switch (off puts her back to a page every twenty minutes or her own code), her drives, her last note and dream, and buttons to write a note or dream now
- **Keeping cool** `public/selfcare.js` : slows her senses when hot or low on battery; stick figure above 42°C
- **Nightly tarot** : a card at the hour set in Her stuff
- **Pet diaries** : one entry each evening, from what really happened
- **Announcements** : new notifications out loud (off until you ask)
- **Darkly checks** : her books refreshed every 20 minutes to 6 hours when linked
- **After an update** : reads her changelog and mentions the most useful new thing

## Commands and install
- **Install** `install.sh` : F-Droid, Termux, Termux:API, Termux:Boot, then one paste in Termux
- **robot** `robot` : starts her: brain, server and face
- **robot-stop** `robot-stop` : shuts her down, natural voice too
- **robot-update** `robot-update` : newest code from GitHub; keeps memory, body, personality and chats
- **robot-go** `robot-go` : update, her app if it changed, dedicate, restart, check-up, in order; log kept
- **robot-doctor** `robot-doctor` : checks everything, says what to fix, tests every look-up, shows the last things said and her senses (microphones given to her app, camera picks); no brain test question while her brain is in her app and Termux is on the screen
- **robot-controls** `robot-controls` : are her phone controls on right now
- **robot-app** `robot-app` : signs and installs her Android app on the phone
- **robot-dedicate** `robot-dedicate` : turns off about 140 apps she doesn't need, keeps her awake
- **robot-undedicate** `robot-undedicate` : turns it all back on
- **robot-hearing-setup** `robot-hearing-setup` : installs offline hearing (once, needs internet)
- **robot-vision-download** `robot-vision-download` : installs offline vision (once, about 40 MB)
- **robot-piper** `robot-piper` : installs her natural voices (about 320 MB)
- **robot-voice** `robot-voice` : uses or removes her trained voice adapter
- **robot-tune** `robot-tune` : finds the fastest thread count for her brain (about 3 minutes)
- **robot-speed** `robot-speed` : finds what is slowing her brain (about 4 minutes)
- **robot-brain-build** `robot-brain-build` : builds her brain for this phone's processor, keeps it if faster (20 to 30 minutes)
- **robot-send** `robot-send` : sends a check-up or log to her private repo for reading
- **Old chat page** `termux/` : her browser chat page from before the robot; not used

## Android app
- **Nessari app** `app/` : her own full-screen app instead of Chrome; version 1.7
- **Permissions** : microphone, camera and location granted once, no browser prompts
- **Phone's own hearing and voice** : the speech service and voice, directly
- **Screen-off listening** `KeepAlive.java` : keeps running and answers to her name with the screen off
- **Lock screen** : her face shows when you press the power button
- **Wake her up** : a button that starts her in Termux if she isn't running
- **Runs her brain** `BrainHost.java` : the offline brain and offline hearing run inside the app for speed
- **Battery setting** : "Let her keep running with the screen off" in Phone and app
- **Signed on the phone** : the signing key is made and kept on the phone
