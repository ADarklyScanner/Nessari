#!/data/data/com.termux/files/usr/bin/bash
# robot-go: everything after a change, in order, each step waiting for the one before.
#   1. robot-update     her newest code from GitHub (it restarts her too)
#   2. robot-app        only when the update brought a new version of her app (or: robot-go app, to do it anyway)
#   3. robot-dedicate   the phone given over to her again (it's quick when nothing's changed)
#   4. a clean restart  (robot-stop, robot), then a wait until her server answers and her offline brain is up
#   5. robot-doctor     the check-up
# Everything it prints is also kept in ~/robot/data/logs/robot-go.log, to send in one piece.
# The whole script is read before it runs (the braces), because step 1 replaces this very file.
{
DIR="$HOME/robot"; LOG="$DIR/data/logs/robot-go.log"
mkdir -p "$DIR/data/logs"; : > "$LOG"
say() { printf '\n\033[1m== %s ==\033[0m\n' "$*" | tee -a "$LOG"; }
step() { "$@" 2>&1 | tee -a "$LOG"; return "${PIPESTATUS[0]}"; }
START=$(date +%s)

# Each step opens her app at some point, and Android then slows Termux (in the background) almost to a stop, so
# robot-go only finished if Termux was brought back by hand. So while it runs, Termux is brought back to the front
# every 10 seconds (through her phone controls when they're connected, otherwise Termux asks for itself), and her
# app is opened again at the end.
CTL=$(timeout 20 node "$DIR/adb-find.js" 2>/dev/null)
front() {
  if [ -n "$CTL" ] && timeout 8 adb -s "$CTL" shell am start -n com.termux/com.termux.app.TermuxActivity >/dev/null 2>&1; then return 0; fi
  am start -n com.termux/com.termux.app.TermuxActivity >/dev/null 2>&1
}
( while sleep 10; do front; done ) & KEEPER=$!
trap 'kill $KEEPER 2>/dev/null' EXIT

say "1/5 Getting her newest version (robot-update)"
step bash "$DIR/robot-update.sh" || { echo "robot-update didn't finish (internet?). Stopping here; nothing else was changed." | tee -a "$LOG"; exit 1; }

# her app: the version this copy of her comes with, against the one robot-app last installed
WANT=$(cat "$DIR/app/version" 2>/dev/null); HAS=$(cat "$DIR/data/.app-version" 2>/dev/null)
if [ "$1" = "app" ] || { [ -f "$DIR/data/.app" ] && [ -n "$WANT" ] && [ "$WANT" != "$HAS" ]; }; then
  say "2/5 Installing her app ${WANT:+$WANT }(robot-app${HAS:+; she had $HAS})"
  step bash "$DIR/robot-app.sh" || echo "(robot-app didn't finish; carrying on, robot-doctor will say more)" | tee -a "$LOG"
else
  say "2/5 Her app is already $WANT: no robot-app needed"
fi

# A second brain to try (v2.07): Qwen 4B, fetched once, beside the one she has. Nothing switches until it's picked
# in her ⋯ panel. Here, before the restart, so the restart hands it to her app with the rest.
if [ ! -f "$HOME/models/Huihui-Qwen3.5-4B-abliterated.Q4_K_S.gguf" ]; then
  say "Getting Qwen 4B, the second brain to try (once, about 2.6 GB)"
  step bash "$DIR/robot-brains.sh" get qwen || echo "  (not this time; robot-go tries again next run, from where it stopped)" | tee -a "$LOG"
fi

say "3/5 Giving the phone to her (robot-dedicate)"
# Never stops to ask for a pairing code here: typing it means going to Settings, and with Termux in the background
# that long Android closes it, robot-go and all. Not connected? This step is skipped; the apps turned off before
# stay off. (robot-dedicate on its own still pairs.)
if [ -f "$DIR/data/.disabled-packages" ] || [ "$1" = "dedicate" ]; then
  step bash "$DIR/robot-dedicate.sh" </dev/null || echo "  (skipped: her phone controls aren't connected right now. What was turned off before stays off. To pair again, run robot-dedicate on its own.)" | tee -a "$LOG"
else echo "  (skipped: the phone isn't dedicated to her yet. Run robot-dedicate yourself once if you want that.)" | tee -a "$LOG"; fi

say "4/5 Restarting her"
step bash "$DIR/robot-stop.sh"; sleep 2; step bash "$DIR/robot.sh"
printf '  waiting for her' | tee -a "$LOG"
for i in $(seq 1 60); do                                   # up to three minutes: her brain can take a while to load
  S=$(curl -s -m 4 http://127.0.0.1:3000/api/status 2>/dev/null)
  if echo "$S" | grep -q '"local":true'; then printf ' ready (her brain is up)\n' | tee -a "$LOG"; break; fi
  [ "$i" = 60 ] && printf ' still loading after three minutes; checking her anyway\n' | tee -a "$LOG"
  printf '.'; sleep 3
done
# Right after a restart the brain that says "up" can be the old one, about to stop (her app lets it go within a
# minute), so the check-up's test question was cut off every time. Wait until a real question gets a real answer.
# But not when her brain runs inside her own app: with Termux on the screen, a question makes the brain work hard
# while her app is in the background, and Android closed Termux for the memory, robot-go and all (Oct 22, 03:14 and
# 03:16, right here; the check-up already skips its question for the same reason).
INAPP=$(curl -s -m 3 http://127.0.0.1:3000/api/brain/where 2>/dev/null | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const w=JSON.parse(d);if(w.active&&w.state==="running"&&!/top-app/.test(w.appGroup||""))console.log(1)}catch{}})' 2>/dev/null)
[ "$INAPP" = 1 ] && printf '  (her brain is inside her app: no test question with Termux on the screen, it could run the phone out of memory)\n' | tee -a "$LOG"
for i in 1 2 3 4 5 6; do
  [ "$INAPP" = 1 ] && break
  A=$(curl -s -m 60 -X POST -H "content-type: application/json" -d '{"test":true,"messages":[{"role":"user","content":"Say ok."}],"max_tokens":4}' http://127.0.0.1:3000/api/local 2>/dev/null)
  if echo "$A" | grep -q '"text"'; then printf '  her brain answers\n' | tee -a "$LOG"; break; fi
  [ "$i" = 6 ] && printf '  her brain still not answering; checking her anyway\n' | tee -a "$LOG"
  sleep 10
done
sleep 5                                                    # (a moment for her hearing and voice to settle)

say "5/5 Check-up (robot-doctor)"
step bash "$DIR/robot-doctor.sh"

kill $KEEPER 2>/dev/null
am start -n com.darkly.nessari/.MainActivity >/dev/null 2>&1 &              # (her face back on the screen; this line still prints below it)
echo | tee -a "$LOG"
echo "robot-go finished in $(( ($(date +%s) - START) / 60 )) min $(( ($(date +%s) - START) % 60 )) s." | tee -a "$LOG"
# sent to her repo (branch phone-logs), so he can just say it's done; and a copy where other apps can see it
bash "$DIR/robot-send.sh" "$LOG" || true
# (Files > Download > Nessari, to attach by hand if sending didn't work)
SHARED="$HOME/storage/shared/Download/Nessari"
if mkdir -p "$SHARED" 2>/dev/null && cp -f "$LOG" "$SHARED/robot-go.log" 2>/dev/null; then
  echo "The whole log is in your phone's Download/Nessari folder as robot-go.log, ready to attach. (Or: termux-share -a send $LOG)"
else
  echo "The whole log is in $LOG. To send it: termux-share -a send $LOG   (or run termux-setup-storage once, so robot-go can put a copy in Download)"
fi
exit 0
}
