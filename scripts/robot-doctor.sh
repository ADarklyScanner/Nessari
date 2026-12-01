#!/data/data/com.termux/files/usr/bin/bash
# robot-doctor: checks every part of Nessari and says in plain words what's wrong and how to fix it.
# Keys are never printed in full.
G="\e[32m"; R="\e[31m"; Y="\e[33m"; N="\e[0m"
ok()   { echo -e "${G}✔${N} $1"; }
bad()  { echo -e "${R}✘ $1${N}"; [ -n "$2" ] && echo -e "   → $2"; PROBLEMS=$((PROBLEMS+1)); }
warn() { echo -e "${Y}! $1${N}"; [ -n "$2" ] && echo -e "   → $2"; }
mask() { local k="$1"; echo "${k:0:14}…${k: -4}"; }
PROBLEMS=0
# (a phone-controls link that has gone stale makes adb wait forever, and the whole check-up with it (Oct 22):
# every adb call gets 15 seconds)
adb() { local a; a=$(type -P adb) || return 127; timeout 15 "$a" "$@"; }
DIR="$HOME/robot"
echo "== Nessari check-up =="

# --- install ---
[ -d "$DIR" ] && ok "Installed in ~/robot" || bad "Not installed" "Run the install command again."
BR=$(head -1 "$HOME/.robot-branch" 2>/dev/null | tr -d '[:space:]'); [ -n "$BR" ] || BR=main
echo "   code: branch $BR, $(git -C "$HOME/darkly-robot" log --oneline -1 2>/dev/null | cut -c1-70) (robot-branch says what else could change it)"
command -v node >/dev/null && ok "Node $(node -v)" || bad "Node is missing" "pkg install nodejs-lts"

# --- server ---
# Her server inside her app (v2.06): its logs and files are copied back here first, so this check-up reads the
# ones she is writing now.
HAND=$(timeout 10 node "$DIR/robot-hand.js" info 2>/dev/null)
[ -n "$HAND" ] && timeout 60 node "$DIR/robot-hand.js" snapshot >/dev/null 2>&1
if curl -s -m 5 -o /dev/null http://127.0.0.1:3000/api/status 2>/dev/null; then
  if echo "$HAND" | grep -q '"live":true'; then ok "Brain server is running inside her app (Android closing Termux doesn't stop her)"
  else ok "Brain server is running (in Termux)"; fi
else
  bad "Brain server isn't running" "Type: robot"
fi
if [ -n "$HAND" ] && echo "$HAND" | grep -q '"live":true'; then
  if curl -s -m 3 http://127.0.0.1:3002/status 2>/dev/null | grep -q '"ok":true'; then ok "Termux's helper is up (her Piper voice, torch and phone controls)"
  else warn "Termux's helper isn't running, so her Piper voice, torch and phone controls wait" "Type: robot (she keeps talking meanwhile, in the phone's own voice)"; fi
  tail -n 3 "$DIR/data/logs/server-app.log" 2>/dev/null | grep -q "couldn't be started\|stopped (code" && warn "Her server inside her app has stopped by itself lately" "The last lines of data/logs/server-app.log say why (robot-send sends them)"
elif grep -q '"server"' "$DIR/data/.app-brain.json" 2>/dev/null && [ -f "$DIR/data/.app" ]; then
  warn "Her app has her server in it, but she runs in Termux right now" "Type: robot (it hands her over to her app)"
fi

# --- can she work with NO internet? brain, ears, voice ---
echo "-- Without internet --"
# Darkly's other phone (friend.js): when its brain is on and she is on its Wi-Fi, it answers in place of hers
curl -s -m 4 http://127.0.0.1:3000/api/status 2>/dev/null | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const f=JSON.parse(d).friendBrain;if(f)console.log(`  \u2714 Darkly'"'"'s other phone is thinking for her: ${f.model} at ${f.url} (her own brain rests meanwhile)`)}catch{}})' 2>/dev/null
OFFLINE_OK=1
# Checked by asking it, not by looking for the program's name (which isn't reliable on every Termux version).
BH=$(curl -s -m 4 -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/health 2>/dev/null)
BPID="$(cat "$DIR/data/.brain-pid" 2>/dev/null)"
if [ "$BH" = 200 ]; then
  # a real question, through her server (the same path she uses), long enough to time how fast the brain reads
  T0=$(date +%s)
  # her usual speed, as her server had it before this test (the test itself moves it)
  UR=$(grep -o '"read":[0-9]*' "$DIR/data/.brain-speed.json" 2>/dev/null | head -1 | cut -d: -f2); UW=$(grep -o '"write":[0-9]*' "$DIR/data/.brain-speed.json" 2>/dev/null | head -1 | cut -d: -f2)
  # Her brain inside her own app, with Termux on the screen instead of her: Android may close her app for the memory
  # the moment the brain works hard, brain and all (every "won't answer" on Oct 15, 20:33-22:02 Pacific, was this
  # test, asked 8-12 s into a check-up). It answered its health check above; the test question waits for her face.
  SPARE=$(curl -s -m 3 http://127.0.0.1:3000/api/brain/where 2>/dev/null | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const w=JSON.parse(d);if(w.active&&w.state==="running"&&!/top-app/.test(w.appGroup||""))console.log(1)}catch{}})' 2>/dev/null)
  if [ "$SPARE" = 1 ]; then OUT='{"text":"(no test question: her app is off the screen)","timings":{}}'
  else OUT=$(curl -s -m 200 http://127.0.0.1:3000/api/local -H 'content-type: application/json' \
    -d '{"messages":[{"role":"system","content":"Check-up '"$T0"'. This is a speed test of a small language model running on a phone. It is not a conversation and there is no character to play. The text below is long enough to time how fast the model reads: a kettle boils water, a clock tells the time, a lamp gives light, a door opens and closes, a road goes from one town to the next, and rain falls from clouds. Answer the question in one short plain sentence."},{"role":"user","content":"What do people use an umbrella for?"}],"max_tokens":32,"test":true}'); fi
  T=$(( $(date +%s) - T0 ))
  RES=$(printf '%s' "$OUT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s),t=j.timings||{};if(j.text&&j.text.trim())console.log(["OK",j.text.replace(/\s+/g," ").trim().slice(0,70),Math.round(t.read>=50?(t.readPerSec||0):0),Math.round(t.writePerSec||0)].join("\t"));else console.log("ERR\t"+String(j.error||s).slice(0,220))}catch{console.log("ERR\t"+(s.slice(0,220)||"no reply from her server"))}})' 2>/dev/null)
  if [ "$(printf '%s' "$RES" | cut -f1)" = OK ]; then
    if [ "$SPARE" = 1 ]; then ok "Offline brain is up inside her own app (no test question with Termux on the screen: Android could close her app for the memory, brain and all)"
    else ok "Offline brain answers a test question (${T}s; a speed test, not her voice): $(printf '%s' "$RES" | cut -f2)"; fi
    RS=$(printf '%s' "$RES" | cut -f3); WS=$(printf '%s' "$RES" | cut -f4)
    # A check-up right after another finds the test question still in the brain's memory, so there is nothing to
    # read and no reading speed to time. Then the speed her server last measured is shown instead.
    WHEN=""
    if [ "${RS:-0}" -le 0 ] && [ -f "$DIR/data/.brain-speed.json" ]; then
      RS=$(grep -o '"read":[0-9]*' "$DIR/data/.brain-speed.json" | head -1 | cut -d: -f2); W2=$(grep -o '"write":[0-9]*' "$DIR/data/.brain-speed.json" | head -1 | cut -d: -f2)
      [ "${WS:-0}" -gt 0 ] || WS=$W2; WHEN=", measured earlier"
    fi
    [ -f "$DIR/data/.brain-model" ] && echo "   model: $(basename "$(cat "$DIR/data/.brain-model")")"
    # where it runs: inside her own app (fast cores while she's on the screen) or in Termux (brainhost.js)
    HOSTED=""
    WHERE=$(curl -s -m 3 http://127.0.0.1:3000/api/brain/where 2>/dev/null | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const w=JSON.parse(d),g=s=>String(s||"").replace(/^\//,"")||"none";
      if(!w.seen)console.log("TERMUX\tin Termux (her app has not asked to run it: it is older than 1.3, or closed)");
      else if(w.active&&w.state==="running")console.log(`APP\tinside her own app${w.cores?`. Right now, with Termux on the screen, Android has it in its "${g(w.group)}" group, cores ${w.cores}`:""}\t${w.saves}\t${w.savesMB}\t${w.keeps?1:0}\t${w.lora}`);
      else if(w.active)console.log(`APP\tinside her own app, starting (${w.state})\t${w.saves}\t${w.savesMB}\t${w.keeps?1:0}\t${w.lora}`);
      else if(!w.fresh)console.log("TERMUX\tin Termux (her app is not answering: closed, or not started yet)");
      else if(!w.program)console.log("NOPROG\tin Termux: her app has no brain program in it");
      else if(w.fetch)console.log(`TERMUX\tin Termux for now: her app is taking its own copy of ${w.fetch.name} (${Math.round(w.fetch.got*100/Math.max(1,w.fetch.of))}% done)`);
      else if(w.fetchError)console.log(`FAIL\tin Termux: her app could not take its copy of the model (${w.fetchError}; it has ${w.roomMB} MB of room)`);
      else if(w.fallback)console.log(`FAIL\tin Termux: it kept dying inside her app (${w.fallback})`);
      else console.log(`TERMUX\tin Termux (her app is ${w.state})`)}catch{}})' 2>/dev/null)
    case "$(printf '%s' "$WHERE" | cut -f1)" in
      APP) HOSTED=1; echo "   where it runs: $(printf '%s' "$WHERE" | cut -f2)"
           grep -h 'inside her app, Android lets her brain use cores' "$DIR/data/logs/robot-log.jsonl" 2>/dev/null | tail -3 | sed 's/.*"t":"\([^"]*\)".*"detail":"inside her app, \(.*\)"}$/     \1 \2/; s/\\"/"/g' | cut -c1-200;;
      NOPROG) warn "Her brain runs $(printf '%s' "$WHERE" | cut -f2)" "Run robot-app: it packs the brain program into her app, so her brain gets the fast cores while she is on the screen.";;
      FAIL) warn "Her brain runs $(printf '%s' "$WHERE" | cut -f2)" "The end of what it said is in ~/robot/data/logs/brain-app.log. Send me that line.";;
      TERMUX) echo "   where it runs: $(printf '%s' "$WHERE" | cut -f2)";;
    esac
    TUNED=$(grep -h '"detail":"tuned' "$DIR/data/logs/robot-log.jsonl" 2>/dev/null | tail -1 | sed 's/.*"t":"\([^"]*\)".*"detail":"\([^"]*\)".*/\1 \2/' | cut -c1-220)
    [ -n "$TUNED" ] && echo "   last tuning: $TUNED"
    # her trained voice (robot-voice): set in her settings, and is the brain actually running with it?
    VOICE="$(grep -o '"localLora"[^,}]*' "$DIR/data/config.json" 2>/dev/null | sed 's/.*: *"\(.*\)"/\1/')"; VOICE="${VOICE/#\~/$HOME}"
    if [ -n "$VOICE" ]; then
      if [ -n "$HOSTED" ] && [ -n "$(printf '%s' "$WHERE" | cut -f6)" ]; then echo "   voice: trained adapter in use ($(printf '%s' "$WHERE" | cut -f6))"
      elif [ -n "$BPID" ] && tr '\0' ' ' < "/proc/$BPID/cmdline" 2>/dev/null | grep -q -- "--lora "; then echo "   voice: trained adapter in use ($(basename "$VOICE"))"
      elif [ ! -f "$VOICE" ]; then warn "Her trained voice is set but the file is gone: $VOICE" "Put it back and run robot-voice, or take it off: robot-voice off"
      elif grep -q "won't start with the personality adapter" "$DIR/data/logs/llama.log" 2>/dev/null; then warn "Her brain wouldn't start with her trained voice, so it's running without it" "The adapter only fits the model it was trained on. Train it for $(basename "$(cat "$DIR/data/.brain-model" 2>/dev/null)"), or take it off: robot-voice off"
      else warn "Her trained voice is set but her brain started without it" "Restart her: robot-stop; robot"; fi
    fi
    # what the brain has already read, kept on storage so it doesn't have to read it again (see brain-loop.sh)
    SAVES="$DIR/data/brain-saves"
    if [ -n "$HOSTED" ] && [ "$(printf '%s' "$WHERE" | cut -f5)" = 1 ]; then
      NS=$(printf '%s' "$WHERE" | cut -f3)
      if [ "${NS:-0}" -gt 0 ]; then echo "   saved readings: $NS ($(printf '%s' "$WHERE" | cut -f4) MB, kept by her app): notes she has read before are put back instead of read again"
      else echo "   saved readings: none yet (the first one is kept after her next offline answer)"; fi
    elif [ -n "$BPID" ] && tr '\0' ' ' < "/proc/$BPID/cmdline" 2>/dev/null | grep -q -- "--slot-save-path"; then
      NS=$(ls "$SAVES"/notes-*.bin 2>/dev/null | wc -l)
      if [ "$NS" -gt 0 ]; then echo "   saved readings: $NS ($(du -sm "$SAVES" 2>/dev/null | cut -f1) MB): notes she has read before are put back instead of read again"
      else echo "   saved readings: none yet (the first one is kept after her next offline answer)"; fi
    elif [ -f "$DIR/data/.brain-plain" ]; then echo "   saved readings: switched off by robot-speed, which found her brain slower with them on this phone (robot-speed --undo turns them back on)"
    else echo "   saved readings: not on yet. Restart her once (robot-stop; robot). If it still says this, this brain program is too old to keep them."; fi
    if [ "${RS:-0}" -gt 0 ]; then
      echo "   speed, measured just now with Termux on the screen: reads $RS and writes $WS tokens a second (a token is about three quarters of a word$WHEN)"
      # That is her best case: Android gives whatever is on the screen the fast cores. In real use her page is on the
      # screen and her brain is in the background. Her server measures that itself, on her own answers.
      [ "${UR:-0}" -gt 0 ] && [ -z "$WHEN" ] && echo "   speed in real use (her page on the screen), as her server last measured it: reads $UR and writes ${UW:-?}"
      if [ -z "$WHEN" ] && { [ "${UR:-0}" -gt 0 ] && [ $((RS * 10)) -lt $((UR * 7)) ] || [ "${UW:-0}" -gt 0 ] && [ $((${WS:-0} * 10)) -lt $((UW * 7)) ]; }; then
        warn "Even with Termux on the screen that's slower than her real-use speed (reads ${UR:-?}, writes ${UW:-?})" "The usual reasons: she was started less than a minute ago, the phone is warm (see Heat below), or something else is using the processor. If it stays slow, run robot-speed: it times her brain several ways in four minutes and says which it is."
      fi
      if [ -f "$DIR/data/.brain-threads" ]; then echo "   threads (set by robot-tune): $(cut -d' ' -f1 "$DIR/data/.brain-threads") to write, $(cut -d' ' -f2 "$DIR/data/.brain-threads") to read"
      elif [ "$RS" -lt 20 ]; then warn "It reads slowly, so there's a pause before each offline answer" "Run robot-tune once (about 3 minutes): it finds the fastest setting for this phone. She already sends the brain less to read when it's slow."; fi
    fi
    if [ -x "$(cat "$DIR/data/.brain-program" 2>/dev/null)" ]; then echo "   program: built on this phone (robot-brain-build)"
    else echo "   program: ready-made from Termux$( [ "${RS:-0}" -lt 20 ] && echo ". robot-brain-build can make one for this phone's processor, which can be a good deal faster (20-30 minutes, once)")"; fi
  else
    OFFLINE_OK=0; bad "Offline brain is running but won't answer: $(printf '%s' "$RES" | cut -f2)" "Send me that line and the lines below."
    grep '"local brain"' "$DIR/data/logs/"*.jsonl 2>/dev/null | tail -3 | cut -c1-260 | sed 's/^/     /'
    [ -f "$DIR/data/logs/llama.log" ] && tail -6 "$DIR/data/logs/llama.log" | sed 's/^/     /' | cut -c1-200
    echo "   where her brain has been running lately (her app or Termux):"
    grep -h '"kind":"brain"' "$DIR/data/logs/robot-log.jsonl" 2>/dev/null | grep -E 'Termux|her own app|stopped answering|starting it' | tail -6 | sed 's/.*"t":"\([^"]*\)".*"detail":"\([^"]*\)".*/     \1 \2/' | cut -c1-220
  fi
elif [ "$BH" = 503 ]; then
  OFFLINE_OK=0; warn "Offline brain is still loading the model" "Give it a minute and run robot-doctor again. If it never gets ready: robot-stop; robot"
elif { [ -n "$BPID" ] && [ -r "/proc/$BPID/cmdline" ]; } || pgrep -f "llama-server .*--port 8080" >/dev/null; then
  OFFLINE_OK=0; warn "Offline brain has started but isn't answering yet" "Give it a minute and run robot-doctor again. If it never gets ready: robot-stop; robot"
else
  OFFLINE_OK=0
  if command -v llama-server >/dev/null || [ -x "$HOME/llama.cpp/build/bin/llama-server" ]; then
    MODELS=$(find "$HOME/models" "$HOME/storage/shared/Download" -maxdepth 2 -name '*.gguf' 2>/dev/null | grep -vi lora | head -5)
    [ -z "$MODELS" ] && bad "No offline brain model found" "Put a .gguf file (like Llama-3.2-3B-Instruct-abliterated.Q4_0.gguf) in Download, then: robot-stop; robot" \
                     || bad "Offline brain isn't running" "robot-stop; robot   (the reason is at the end of ~/robot/data/logs/llama.log; if it keeps dying, the phone is short on memory: run robot-dedicate)"
    [ -f "$DIR/data/logs/llama.log" ] && grep -v "^$" "$DIR/data/logs/llama.log" | tail -8 | sed 's/^/     /' | cut -c1-200
  else bad "Offline brain program not installed" "pkg install llama-cpp"; fi
fi
# --- offline brain choice (v2.09) ---
# Which offline brain he picked under ⋯ > Offline brain (v2.07), the one actually running, and the last time a pick
# wouldn't run and she went back to the one before. So a robot-send says which brain she was on.
BRAINS=$(curl -s -m 4 http://127.0.0.1:3000/api/brain/models 2>/dev/null | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const b=JSON.parse(d),n=x=>(b.list.find(m=>m.name===x)||{}).label||x;
  const others=b.list.filter(m=>m.name!==b.picked).map(m=>m.label).join(", ");
  console.log([n(b.picked),b.running?n(b.running):"",b.list.length,others,b.copying?`${n(b.copying.name)}\t${Math.round(b.copying.got*100/Math.max(1,b.copying.of))}`:"\t"].join("\t"))}catch{}})' 2>/dev/null)
if [ -n "$BRAINS" ]; then
  PICKED=$(printf '%s' "$BRAINS" | cut -f1); RUNNING=$(printf '%s' "$BRAINS" | cut -f2); COUNT=$(printf '%s' "$BRAINS" | cut -f3)
  OTHERS=$(printf '%s' "$BRAINS" | cut -f4); COPYING=$(printf '%s' "$BRAINS" | cut -f5); COPIED=$(printf '%s' "$BRAINS" | cut -f6)
  if [ "${COUNT:-0}" -ge 2 ]; then echo "   offline brain: $PICKED, picked under ⋯ ($OTHERS also on this phone)"
  elif [ -n "$PICKED" ]; then echo "   offline brain: $PICKED (the only one on this phone)"; fi
  if [ -n "$COPYING" ]; then echo "   her app is still getting $COPYING ready: ${COPIED}% copied"
  elif [ -n "$PICKED" ] && [ -n "$RUNNING" ] && [ "$PICKED" != "$RUNNING" ]; then
    warn "You picked $PICKED, but her brain is still running $RUNNING" "It moves over by itself within a few minutes. If it hasn't, type: robot-stop; robot"
  fi
fi
if [ -s "$DIR/data/.brain-choice-note" ]; then
  echo "   last switch back ($(date -r "$DIR/data/.brain-choice-note" '+%b %-d, %H:%M' 2>/dev/null)): $(head -c 200 "$DIR/data/.brain-choice-note")"
fi
# --- end offline brain choice ---
HHOSTED=""
if curl -s -m 3 -o /dev/null http://127.0.0.1:8081/health; then ok "Offline hearing is running (she understands speech with no internet)"
  # where it runs: inside her own app (fast cores while she's on the screen) or in Termux (hearhost.js)
  HWHERE=$(curl -s -m 3 http://127.0.0.1:3000/api/hearing/where 2>/dev/null | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const w=JSON.parse(d),g=s=>String(s||"").replace(/^\//,"")||"none";
      if(!w.seen)console.log("TERMUX\tin Termux (her app has not asked to run it: it is older than 1.4, or closed)");
      else if(w.active&&w.state==="running")console.log(`APP\tinside her own app${w.cores?`. Right now, with Termux on the screen, Android has it in its "${g(w.group)}" group, cores ${w.cores}`:""}`);
      else if(w.active)console.log(`APP\tinside her own app, starting (${w.state})`);
      else if(!w.fresh)console.log("TERMUX\tin Termux (her app is not answering: closed, or not started yet)");
      else if(!w.program)console.log("NOPROG\tin Termux: her app has no hearing program in it");
      else if(w.fetch)console.log(`TERMUX\tin Termux for now: her app is taking its own copy of ${w.fetch.name}`);
      else if(w.fetchError)console.log(`FAIL\tin Termux: her app could not take its copy of the hearing model (${w.fetchError})`);
      else if(w.fallback)console.log(`FAIL\tin Termux: it kept dying inside her app (${w.fallback})`);
      else console.log(`TERMUX\tin Termux (her app is ${w.state})`)}catch{}})' 2>/dev/null)
  case "$(printf '%s' "$HWHERE" | cut -f1)" in
    APP) HHOSTED=1; echo "   where it runs: $(printf '%s' "$HWHERE" | cut -f2)";;
    NOPROG) warn "Her hearing runs $(printf '%s' "$HWHERE" | cut -f2)" "Run robot-app: it packs her hearing program into her app, so sentences are turned into words on the fast cores (in Termux each one takes 12 seconds and more).";;
    FAIL) warn "Her hearing runs $(printf '%s' "$HWHERE" | cut -f2)" "The end of what it said is in ~/robot/data/logs/hearing-app.log. Send me that.";;
    TERMUX) echo "   where it runs: $(printf '%s' "$HWHERE" | cut -f2)";;
  esac
  # how long the last sentences took to turn into words (her page notes it for every clip). Inside her app, only the
  # ones heard since it started there: the ones before were timed in Termux and say nothing about now.
  HTIMES=$(awk -v hosted="$HHOSTED" 'hosted != "" && /"kind":"hearing"/ && /running inside her own app/ {n = 0; next} /"where":"ears"/ && /clip of [0-9.]*s .* in [0-9]* ms/ {a[++n] = $0} END {for (i = (n > 6 ? n - 5 : 1); i <= n; i++) print a[i]}' "$DIR/data/logs/robot-log.jsonl" 2>/dev/null | grep -o 'clip of [0-9.]*s .* in [0-9]* ms' | sed 's/clip of \([0-9.]*\)s .* in \([0-9]*\) ms/\1 \2/' | awk '{printf "%s%.1fs for %ss of sound", (NR>1?", ":""), $2/1000, $1; if ($2 > 6000) slow++} END {if (NR) printf "\t%d\t%d", slow, NR}')
  if [ -n "$HTIMES" ]; then
    echo "   the last sentences took, to turn into words: $(printf '%s' "$HTIMES" | cut -f1)"
    if [ "$(printf '%s' "$HTIMES" | cut -f2)" -ge 3 ] && [ -z "$HHOSTED" ]; then warn "She takes a long time to work out what was said" "That wait comes before every answer. Her hearing is on the slow cores in Termux; robot-app moves it into her app."
    elif [ "$(printf '%s' "$HTIMES" | cut -f2)" -ge 3 ]; then warn "She still takes a long time to work out what was said, inside her app" "Send me this line and everything under Heat: a hot phone runs at half speed, and that would be why."; fi
  elif [ -n "$HHOSTED" ]; then echo "   nothing heard since it moved into her app yet. Say a sentence or two to her, then run robot-doctor again: this line then shows how long each took to turn into words."
  fi
elif { command -v whisper-server >/dev/null || [ -x "$HOME/whisper.cpp/build/bin/whisper-server" ]; } && ls "$HOME"/models/ggml-*.bin >/dev/null 2>&1; then
  warn "Offline hearing is installed but not running" "robot-stop; robot"
else OFFLINE_OK=0; bad "No offline hearing: without internet she can't hear you (typing still works)" "With internet on, run once: robot-hearing-setup"; fi
if [ -n "$(timeout 20 termux-tts-engines 2>/dev/null | tr -d '[:space:][]')" ]; then ok "Phone's own voice is available (backup when Chrome's voice needs internet)"
elif [ -f "$DIR/data/.app" ]; then echo "  (Her phone voice goes through her app; the backup through Termux didn't answer and isn't needed. Her natural voice, if installed, is checked below.)"
else warn "Couldn't check the phone's own voice" "Settings > General management > Text-to-speech: make sure the voice data is downloaded."; fi
[ "$OFFLINE_OK" = 1 ] && echo -e "${G}   She can work with no internet.${N}" || echo -e "${R}   She can NOT fully work without internet yet (see ✘ above).${N}"
FREE=$(awk '/MemAvailable/ {printf "%d", $2/1024}' /proc/meminfo)
if [ "$FREE" -gt 2500 ]; then ok "Free memory: ${FREE} MB"
elif [ -s "$DIR/data/.disabled-packages" ] && [ "$FREE" -gt 900 ]; then echo "  Free memory: ${FREE} MB with her brain loaded (it holds about 2 GB). robot-dedicate has already been run, so this is what this phone has left."
else warn "Free memory is low: ${FREE} MB" "$([ -s "$DIR/data/.disabled-packages" ] && echo "robot-dedicate has been run already. Close what's open (say \"close all apps\"), or restart the phone." || echo "robot-dedicate turns off apps she doesn't need.")"; fi

# --- Termux add-ons ---
if timeout 6 termux-battery-status >/dev/null 2>&1; then ok "Termux:API works (sensors, flashlight, vibration)"
else bad "Termux:API isn't answering" "Install Termux:API from F-Droid, open it once, and run: pkg install termux-api"; fi
if command -v adb >/dev/null && adb devices 2>/dev/null | grep -q "device$"; then
  SRC_T=$(adb shell pm list packages -i com.termux 2>/dev/null | grep "package:com.termux " | sed 's/.*installer=//')
  SRC_A=$(adb shell pm list packages -i com.termux.api 2>/dev/null | grep "package:com.termux.api " | sed 's/.*installer=//')
  if [ -n "$SRC_T" ] && [ -n "$SRC_A" ] && [ "$SRC_T" != "$SRC_A" ]; then
    bad "Termux ($SRC_T) and Termux:API ($SRC_A) came from different stores" "That causes 'Error in termuxApiReceiver' popups. Uninstall Termux:API and reinstall it from the same place as Termux (F-Droid)."
  fi
fi
echo "   (If 'Error in termuxApiReceiver' pops up: Settings > Apps > Termux:API > Permissions: allow everything it asks for,"
echo "    Battery > Unrestricted, and 'Modify system settings' > Allow. Termux and Termux:API must both come from F-Droid.)"
[ -f "$HOME/.termux/boot/start-robot" ] && ok "Starts on boot (needs the Termux:Boot app opened once)" \
  || warn "Not set to start on boot" "Run robot-update to recreate it, and install Termux:Boot from F-Droid."
if [ -w "$HOME/storage/shared" ]; then ok "Can save photos and videos to the gallery"
else bad "No storage permission" "Run termux-setup-storage and tap Allow."; fi

V="$DIR/public/vendor/mediapipe"
if [ -s "$V/vision_bundle.mjs" ] && [ -s "$V/face_landmarker.task" ] && [ -s "$V/gesture_recognizer.task" ]; then ok "Vision engine installed (faces, expressions, hand gestures)"
else warn "Vision engine not downloaded" "With internet on: robot-vision-download"; fi

command -v tesseract >/dev/null && ok "Offline text reader installed (she can read labels and signs with no internet)" \
  || warn "Offline text reader not installed" "pkg install tesseract"
[ -s "$DIR/public/vendor/mediapipe-text/universal_sentence_encoder.tflite" ] && ok "Memory-by-meaning model installed" \
  || warn "Memory-by-meaning model not downloaded (she still finds memories by their words)" "With internet on: robot-vision-download"
NPIPER=$(ls "$HOME/models/piper/"*.onnx 2>/dev/null | wc -l)
if [ "$NPIPER" -gt 0 ]; then
  echo "  (testing her natural voice: this can take up to a minute and a half, let it finish)"
  if curl -s -m 90 -o /dev/null -w "%{http_code}" -X POST -H "content-type: application/json" -d '{"text":"Testing."}' "http://127.0.0.1:${PORT:-3000}/api/tts" | grep -q 200; then ok "Her natural voice (Piper): $NPIPER voices, and it speaks"
  else warn "Her natural voice (Piper): $NPIPER voices, but it didn't answer" "Run robot-piper again (it reinstalls what's missing and tests it)"; fi
else echo "  (Her natural voice isn't installed: robot-piper. Optional; she uses the phone's voices meanwhile.)"; fi
[ "$NPIPER" -gt 0 ] && tail -n 6000 "$DIR/data/logs/robot-log.jsonl" 2>/dev/null | grep '"piper voice"' | tail -3 | cut -c1-200 | sed 's/^/     /'
MINE="$HOME/storage/shared/Download/Nessari library"
NBOOKS=$(ls "$DIR/library/"*.txt "$DIR/data/library/"*.txt "$DIR/data/library/"*.md "$DIR/data/library/"*.epub "$DIR/data/library/"*.pdf "$MINE/"*.txt "$MINE/"*.md "$MINE/"*.epub "$MINE/"*.pdf 2>/dev/null | wc -l)
NOWN=$(ls "$MINE/"*.txt "$MINE/"*.md "$MINE/"*.epub "$MINE/"*.pdf "$DIR/data/library/"*.epub "$DIR/data/library/"*.pdf 2>/dev/null | wc -l)
[ "$NOWN" -gt 0 ] && echo "  (your own books in it: $NOWN)"
ls "$MINE/"*.pdf "$DIR/data/library/"*.pdf >/dev/null 2>&1 && ! command -v pdftotext >/dev/null && warn "She can't read your PDF books yet" "In Termux: pkg install poppler"
NNOTES=$(cat "$DIR/data/study/"*.json 2>/dev/null | grep -o '"note":' | wc -l)
[ "$NBOOKS" -gt 0 ] && ok "Her library: $NBOOKS books; her study notebooks: $NNOTES notes" \
  || warn "Her library is empty" "Run robot-update: the books come with her code"
# Connected the way she does it herself (adb-find.js): what's already up, her fixed port, then Wireless debugging found by looking.
PCTL=$(node "$DIR/adb-find.js" 2>/dev/null); PCTL_RC=$?
if [ -n "$PCTL" ]; then
  [ "$PCTL" = "127.0.0.1:5555" ] && ok "Phone controls connected, on her fixed port (she can open apps and tap)" \
    || ok "Phone controls connected, through Wireless debugging on port ${PCTL##*:} (she can open apps and tap)"
  [ -f "$DIR/data/.no-fixed-port" ] && echo "   (the fixed port didn't come up on this phone, so she finds Wireless debugging's port herself each time; robot-dedicate tries the fixed port again)"
elif [ "$PCTL_RC" = 2 ]; then warn "Wireless debugging is on, but she isn't paired with it" "Run robot-dedicate: one code to type."
else warn "Phone controls not connected (needed for 'use the phone' tasks)" "She gets them back by herself when Wi-Fi or the hotspot is on. Never paired, or it stays like this: run robot-dedicate."; fi

# --- keys ---
echo "-- Online brains --"
CLAUDE=$(grep -E '^sk-ant-' "$HOME/.robot-key" 2>/dev/null)
if [ -z "$CLAUDE" ]; then warn "No Claude key" "nano ~/.robot-key and paste it (starts with sk-ant-)"; fi
KN=0; for K in $CLAUDE; do KN=$((KN+1))
  OUT=$(curl -s -m 20 https://api.anthropic.com/v1/messages -H "x-api-key: $K" -H "anthropic-version: 2023-06-01" -H "content-type: application/json" \
    -d '{"model":"claude-haiku-4-5-20251001","max_tokens":5,"messages":[{"role":"user","content":"hi"}]}')
  if echo "$OUT" | grep -q '"text"'; then ok "Claude key #$KN $(mask "$K") works"
  elif echo "$OUT" | grep -qi 'credit'; then bad "Claude key #$KN $(mask "$K"): no credit" "Use a key from the Console organization that has credit, or add credit."
  elif echo "$OUT" | grep -qi 'authentication\|invalid x-api-key'; then bad "Claude key #$KN $(mask "$K"): invalid" "Make a new key in the Console and replace it in ~/.robot-key"
  elif [ -z "$OUT" ]; then warn "Claude key #$KN: no answer" "Is the internet on?"
  else warn "Claude key #$KN: $(echo "$OUT" | head -c 160)"; fi
done
GEM=$(grep -E '^[A-Za-z0-9_.-]{30,}$' "$HOME/.robot-gemini-key" 2>/dev/null)
KN=0; for K in $GEM; do KN=$((KN+1))
  CODE=$(curl -s -m 15 -o /dev/null -w '%{http_code}' -H "x-goog-api-key: $K" "https://generativelanguage.googleapis.com/v1beta/models")
  case "$CODE" in
    200) ok "Gemini key #$KN $(mask "$K") works";;
    400|401|403) bad "Gemini key #$KN $(mask "$K") is invalid" "Make a new one at aistudio.google.com";;
    000) warn "Gemini key #$KN: no answer" "Is the internet on?";;
    *) warn "Gemini key #$KN: answered $CODE";;
  esac
done
[ -z "$GEM" ] && echo "  (no Gemini key; optional)"

# --- heat: what is working right now ---
# Three seconds of each of her programs' processor time. With nobody talking to her, the brain and the hearing
# should read 0%: anything else is heat for nothing.
# Look-ups: each public service she asks, tried once (they change without notice)
if curl -s -m 4 -o /dev/null https://www.google.com/generate_204 2>/dev/null; then
  curl -s -m 30 "http://127.0.0.1:3000/api/find?check=1" 2>/dev/null | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const r=JSON.parse(d);const n=r.ok.length+r.bad.length;if(!r.bad.length)console.log(`  \u2714 Look-ups: all ${n} work`+(r.skipped.length?` (${r.skipped.join(", ")} need "my town is ...")`:""));else{console.log(`  ! Look-ups: ${r.ok.length} of ${n} work. Not working:`);for(const b of r.bad)console.log(`      ${b.kind}: ${b.why}`);}}catch{console.log("  (could not check the look-ups)");}})'
fi
# Darkly Agent: is she linked to it, and can she reach it
DK=$(curl -s -m 5 http://127.0.0.1:3000/api/darkly/status 2>/dev/null)
if echo "$DK" | grep -q '"configured":true'; then
  DH=$(echo "$DK" | sed -n 's/.*"host":"\([^"]*\)".*/\1/p')
  if echo "$DK" | grep -q '"connected":true'; then ok "Darkly Agent: linked to $DH"
  else warn "Darkly Agent: set up for $DH but not reachable" "$(echo "$DK" | sed -n 's/.*"lastError":"\([^"]*\)".*/\1/p')"; fi
  # her books: the copy of the agent's numbers she keeps on this phone (how old each page is; none of what's in them)
  curl -s -m 5 http://127.0.0.1:3000/api/darkly/books 2>/dev/null | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const r=JSON.parse(d),now=Date.now(),age=t=>!t?"never":(m=>m<90?m+"m":m<2880?Math.round(m/60)+"h":Math.round(m/1440)+"d")(Math.round((now-t)/60000)),mb=b=>b>1048576?(b/1048576).toFixed(1)+" MB":Math.max(0,Math.round(b/1024))+" KB";if(r.error)return console.log("  her books: "+r.error);console.log("  her books: "+(r.on?"":"switched off; ")+(r.syncedAt?"brought up to date "+age(r.syncedAt)+" ago":"nothing copied yet")+"; "+r.files+" files, "+mb(r.bytes)+(r.lastError?"; last try failed: "+r.lastError:""));console.log("    "+Object.entries(r.sheets||{}).map(([k,v])=>k+" "+age(v.at)+(v.error?" (failed: "+v.error.slice(0,60)+")":"")).join(", "));const h=Object.entries(r.history||{}).filter(([k,v])=>v.at||v.skipped);if(h.length||r.historyError)console.log("    history: "+h.map(([k,v])=>k.replace("history-","")+" "+mb(v.bytes)+(v.of&&v.bytes<v.of?" of "+mb(v.of):"")+(v.skipped?" (skipped: "+v.skipped+")":"")).join(", ")+(r.historyError?" (failed: "+r.historyError.slice(0,80)+")":""));}catch{}})' 2>/dev/null
else echo "  (Darkly Agent not linked; optional. Settings > Phone > Darkly Agent)"; fi
echo "-- Heat --"
BATT=$(timeout 6 termux-battery-status 2>/dev/null)
BT=$(echo "$BATT" | grep -o '"temperature": *[0-9.]*' | grep -o '[0-9.]*$')
# On the charger or not: the phone's power saving only bites off the charger, so her brain's speed depends on it.
PLUG=$(echo "$BATT" | grep -o '"plugged": *"[A-Z_]*"' | grep -o '[A-Z_]*"$' | tr -d '"'); PCT=$(echo "$BATT" | grep -o '"percentage": *[0-9]*' | grep -o '[0-9]*$')
case "$PLUG" in UNPLUGGED) ONCHG="off the charger";; "") ONCHG="";; *) ONCHG="on the charger";; esac
[ -n "$BT" ] && echo "  battery temperature: ${BT}°C (she eases off at 39, more at 42 and 45)${ONCHG:+; $ONCHG}${PCT:+, at $PCT%}"
HZ=$(getconf CLK_TCK 2>/dev/null || echo 100)
jiff() { [ -n "$1" ] && awk '{print $14+$15}' "/proc/$1/stat" 2>/dev/null; }
PB=$(pgrep -f "llama-server .*--port 8080" | head -1); PW=$(pgrep -f "whisper-server .*--port 8081" | head -1); PS=$(pgrep -f "node $DIR/server.js" | head -1)
B0=$(jiff "$PB"); W0=$(jiff "$PW"); S0=$(jiff "$PS"); sleep 3
pct() { if [ -n "$1" ] && [ -n "$2" ]; then echo "$(( ($2 - $1) * 100 / (3 * HZ) ))%"; else echo "not running"; fi; }
echo "  right now, of one processor core: offline brain $([ -n "$HOSTED" ] && echo "(inside her app, counted with her app below)" || pct "$B0" "$(jiff "$PB")"), offline hearing $([ -n "$HHOSTED" ] && echo "(inside her app too)" || pct "$W0" "$(jiff "$PW")"), her server $(echo "$HAND" | grep -q '"live":true' && echo "(inside her app too)" || pct "$S0" "$(jiff "$PS")")"
curl -s -m 4 http://127.0.0.1:3000/api/status 2>/dev/null | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const w=JSON.parse(d).brainWork;if(w)console.log(`  the brain worked ${w.seconds}s of the last ${w.minutes} min (${w.warms} read-aheads, ${w.answers} answers)`)}catch{}})' 2>/dev/null
# Why a brain is slow on a phone that isn't busy. Three things do it, and they look alike from the outside:
#   heat: Android caps how fast the fast cores may run, and says so (its heat warning)
#   a power-saving setting (the battery saver, or Samsung's lighter performance profile): every group of cores is
#     capped to about 70%, hot or cold, with no heat warning. On his phone at 28.7 C: 76%, 75% and 72%, warning "none".
#   Android parking the fast cores, or keeping her brain off them
# Everything is read first (from the phone itself; through her phone controls where Termux may not look), then said.
CPUQ='for p in /sys/devices/system/cpu/cpufreq/policy*; do echo "cores $(cat $p/related_cpus) $(cat $p/scaling_max_freq) $(cat $p/cpuinfo_max_freq)"; done 2>/dev/null'
CAPS=$(sh -c "$CPUQ" 2>/dev/null | grep -E ' [0-9]+ [0-9]+$')
[ -z "$CAPS" ] && [ -n "$PCTL" ] && CAPS=$(adb -s "$PCTL" shell "$CPUQ" 2>/dev/null | tr -d '\r' | grep -E ' [0-9]+ [0-9]+$')
TS=""; LP=""
if [ -n "$PCTL" ]; then
  TS=$(adb -s "$PCTL" shell dumpsys thermalservice 2>/dev/null | tr -d '\r' | grep -m1 -i 'Thermal Status' | grep -o '[0-9]*$')
  LP=$(adb -s "$PCTL" shell settings get global low_power 2>/dev/null | tr -d '\r ')
fi
# Cool: no heat warning from Android and a battery under 34 C. (A Samsung starts holding the processor back for heat
# before Android raises its warning, so "no warning" alone doesn't mean it isn't heat.)
COOL=""; { [ "$TS" = 0 ] || [ -z "$TS" ]; } && { [ -n "$BT" ] && [ "${BT%.*}" -lt 34 ] || { [ -z "$BT" ] && [ "$TS" = 0 ]; }; } && COOL=1
if [ -n "$CAPS" ]; then
  # one line per group of cores: "cores 4 5 6 1766400 2496000" -> which cores, how fast they may go now, their top speed
  LINE=$(echo "$CAPS" | awk '{n=NF; now=$(n-1); top=$n; c=""; for(i=2;i<=n-2;i++) c=c (c?",":"") $i; printf "%scores %s at %d%% of %d MHz", (NR>1?"; ":""), c, (top>0?now*100/top:0), top/1000}')
  LOW=$(echo "$CAPS" | awk '{n=NF; if ($n>0 && $(n-1)*100/$n < 90) print "x"}' | head -1)
  # the fast cores: every group whose top speed is well above the slowest group's
  FASTS=$(echo "$CAPS" | awk '{n=NF; t[NR]=$n; l[NR]=$0; if (!m || $n<m) m=$n} END {for (i=1;i<=NR;i++) if (t[i] > m*1.2) {k=split(l[i], w, " "); for (j=2;j<=k-2;j++) printf "%s ", w[j]}}')
  echo "  processor speed the phone allows right now: $LINE"
else echo "  (couldn't read how fast the phone lets its processor run)"; LOW=""; FASTS=""; fi
case "$TS" in 0) echo "  Android's own heat warning: none";; 1) echo "  Android's own heat warning: light (it has started slowing things down)";; 2) echo "  Android's own heat warning: moderate (it is slowing the processor down)";;
  [3-6]) warn "Android's own heat warning: severe (level $TS)" "Give the phone a rest: screen dark, off the charger, somewhere cooler.";; esac
[ "$LP" = 0 ] && echo "  the phone's battery saver: off"
if [ "$LP" = 1 ]; then
  warn "The phone's battery saver is ON: it slows the processor on purpose, her brain with it" "Tell her \"turn off battery saver\" (or Settings > Battery > Power saving), then run robot-doctor again. robot-dedicate also switches it off."
elif [ -n "$LOW" ] && [ -n "$COOL" ]; then
  warn "The phone is holding its processor back and it isn't hot (battery ${BT:-?}°C, no heat warning): that's a power-saving setting, not heat" "$([ "$LP" = 0 ] && echo "The battery saver is off, so look at Samsung's own: open Settings and search for \"Performance profile\" (set it to Standard) and for \"Power saving\" (off)." || echo "Tell her \"turn off battery saver\". If that changes nothing: open Settings, search for \"Performance profile\" and set it to Standard.") Then run robot-doctor again: the line above should read 100%."
elif [ -n "$LOW" ] && [ "${TS:-0}" -ge 2 ]; then
  # Android itself says it is hot: at that level a Samsung caps every group of cores, the slow ones too. Nothing else needs explaining.
  warn "The phone is hot${BT:+ (battery ${BT}°C)} and is holding its processor back because of it" "Her brain and hearing run at about that share of their speed until it cools: screen dark (\"go dark\"), off the charger for a while, out of a case, or a fan on it. Timing her (robot-tune, this check-up) heats it too."
elif [ -n "$LOW" ]; then
  warn "The phone is warm${BT:+ (battery ${BT}°C)} and is holding its processor back" "Samsung starts easing off before Android raises its own heat warning, and the figures above move as the phone warms and cools. (A power-saving setting looks different: every group held at one figure, about 70 to 76%, on a cold phone too.) The speed comes back when the phone cools: screen dark (\"go dark\"), off the charger for a while, out of a case, or a fan on it."
fi
if [ -n "$PB" ]; then
  MAY=$(grep -i '^Cpus_allowed_list' "/proc/$PB/status" 2>/dev/null | awk '{print $2}')
  if [ -n "$MAY" ]; then
    # how many of the fast cores are among the ones the brain may use right now?  ("0-4,6" -> 0 1 2 3 4 6)
    NF_ALL=$(echo $FASTS | wc -w); NF_OK=0
    for f in $FASTS; do echo "$MAY" | tr ',' '\n' | awk -F- -v f="$f" '{a=$1; b=(NF>1?$2:$1); if (f+0>=a+0 && f+0<=b+0) hit=1} END {exit hit?0:1}' && NF_OK=$((NF_OK+1)); done
    if [ "$NF_ALL" -gt 0 ] && [ "$NF_OK" = 0 ]; then warn "Android is keeping her brain off all the fast cores (it may use cores $MAY; the fast ones are $(echo $FASTS | tr ' ' ','))" "Try this: with Termux on the screen, run robot-stop; robot and then robot-doctor again. Send me this line either way."
    elif [ "$NF_ALL" -gt 0 ]; then echo "  her brain may use cores $MAY: $NF_OK of this phone's $NF_ALL fast cores ($(echo $FASTS | tr ' ' ','))$([ "$NF_OK" -lt "$NF_ALL" ] && echo ". The phone has the others parked, which it does when it's saving power or shedding heat.")"
    else echo "  her brain may use cores: $MAY"; fi
  fi
fi
# Android sorts every program into a group and gives each group a set of cores. Which group her brain is in, what
# each group gets, and what a program started through her phone controls would get: this is what decides her speed.
MYGROUP=$([ -n "$PB" ] && cat "/proc/$PB/cpuset" 2>/dev/null)
GQ='for g in top-app foreground background system-background restricted; do c=$(cat /dev/cpuset/$g/cpus 2>/dev/null); [ -n "$c" ] && printf "%s %s; " "$g" "$c"; done'
GROUPS_=$(sh -c "$GQ" 2>/dev/null); [ -z "$GROUPS_" ] && [ -n "$PCTL" ] && GROUPS_=$(adb -s "$PCTL" shell "$GQ" 2>/dev/null | tr -d '\r')
[ -n "$GROUPS_" ] && echo "  Android's groups and the cores each gets: $GROUPS_"
[ "$MYGROUP" = / ] && MYGROUP="/none (all cores)"
[ -n "$MYGROUP" ] && echo "  her brain is in the \"${MYGROUP#/}\" group right now (Termux is on the screen)$([ -s "$DIR/data/.brain-cores" ] && echo "; with her page on the screen: cores $(cut -d' ' -f1 "$DIR/data/.brain-cores"), group \"$(cut -d' ' -f5 "$DIR/data/.brain-cores" | sed 's|^/||')\"")"
if [ -n "$PCTL" ]; then
  # Android keeps a record of why it last ended each app. For Termux (her server, and her brain when it runs there):
  EXITS=$(adb -s "$PCTL" shell dumpsys activity exit-info com.termux 2>/dev/null | tr -d '\r' | awk '/timestamp=/ {if (l != "") print l; l = $0; next} l != "" {if ($0 ~ /ApplicationExitInfo|^[ \t]*$/) {print l; l = ""} else l = l " " $0} END {if (l != "") print l}' | head -4 | sed -E 's/[ \t]+/ /g; s/.*timestamp=([^ ]+ [^ ]+) .*process=([^ ]+) reason=[0-9]+ \(([^)]*)\) subreason=[0-9]+ \(([^)]*)\) status=([0-9-]+).*importance=([0-9]+).*description=(.*) state=.*/\1 \2: \3 (\4), status \5, importance \6, said: \7/; s/^ //' | cut -c1-230)
  [ -n "$EXITS" ] && { echo "  the last times Android ended Termux, and why:"; echo "$EXITS" | sed 's/^/     /'; }
  VIA=$(adb -s "$PCTL" shell 'echo "cores $(grep Cpus_allowed_list /proc/self/status | cut -f2), group $(cat /proc/self/cpuset)"' 2>/dev/null | tr -d '\r')
  [ -n "$VIA" ] && echo "  a program started through her phone controls gets: $VIA"
  # every power, heat and speed setting the phone keeps, as it is now (for working out what changed)
  PWR=$(for ns in global system secure; do adb -s "$PCTL" shell settings list $ns 2>/dev/null | tr -d '\r' | grep -i -E 'low_power|power|psm_|pms_|saving|perf|thermal|heat|speed|cpu_|processing|restrict|adaptive_battery|protect_battery|game_' | grep -v -i 'key\|token\|account\|password\|=$' | sed "s/^/$ns:/"; done | head -40 | tr '\n' ' ')
  [ -n "$PWR" ] && echo "  the phone's power settings: $PWR"
  # what on the whole phone is using the processor (her brain, hearing and server are counted above; this is everything else too)
  BUSY=$(adb -s "$PCTL" shell top -b -q -n 2 -d 2 -m 5000 -o %CPU,ARGS -s 1 2>/dev/null | tr -d '\r' | awk '$1+0 >= 0 && NF >= 2 {p=$1; $1=""; sub(/^ +/, ""); sub(/:.*/, ""); sub(/^com\.darkly\.nessari$/, "her app (her face, eyes and ears)"); v[$0]=p+0} END {for (k in v) if (v[k] >= 8) printf "%d\t%s\n", v[k], k}' | sort -rn | head -5 | awk -F'\t' '{printf "%s%s %d%%", (NR>1?", ":""), substr($2, 1, 44), $1}')
  [ -n "$BUSY" ] && echo "  busiest on the phone right now (of one core): $BUSY"
fi

LOG="$DIR/data/logs/robot-log.jsonl"
CORELINE=$(grep -h 'lets her brain use cores' "$LOG" 2>/dev/null | tail -1 | sed 's/.*"t":"\([^"]*\)".*"detail":"\(.*\)"}$/\2 (noted \1)/; s/\\"/"/g' | cut -c1-230)
[ -n "$CORELINE" ] && echo "  her server's last note on cores: $CORELINE"
# Her eyes: the camera is the hottest thing she runs, so it is opened small and switched off when nobody is about
# (public/app.js, Eyes). What it has been doing, and what her server measured with her eyes open and resting.
if grep -q '"where":"eyes"' "$LOG" 2>/dev/null; then
  echo "  her eyes, most recent last:"
  grep -h '"where":"eyes"' "$LOG" | tail -4 | sed 's/.*"t":"\([^"]*\)".*"detail":"\(.*\)"}$/     \1 \2/; s/\\"/"/g' | cut -c1-200
fi
# The toy car (car.js, public/car.js): is the phone on its Wi-Fi now, and what it did lately.
CAR=$(curl -s -m 3 http://127.0.0.1:3000/api/car/status 2>/dev/null)
if [ -n "$CAR" ] && grep -q '"where":"car"' "$LOG" 2>/dev/null || echo "$CAR" | grep -q '"wifi":true'; then
  echo "  the toy car right now: $(echo "$CAR" | grep -q '"answered":true' && echo connected || (echo "$CAR" | grep -q '"wifi":true' && echo "on its Wi-Fi, not answering" || echo "not on its Wi-Fi"))"
  # (turns for the floor and hand driving come in dozens and pushed everything else out, Oct 22: they're counted and
  #  the last few shown; the tile speed test has its own list)
  CN=$(grep -h '"where":"car"' "$LOG" 2>/dev/null)
  echo "$CN" | grep -v 'driven by hand for\|something on the floor about\|"tile speed:' | tail -50 | sed 's/.*"t":"\([^"]*\)".*"detail":"\(.*\)"}$/     \1 \2/; s/\\"/"/g' | cut -c1-600
  # (hand drives that the speed bubble or the helpers stepped in on: the last few, with their counts)
  HD=$(echo "$CN" | grep 'driven by hand for' | grep 'speed bubble\|helpers' | tail -6)
  [ -n "$HD" ] && { echo "    hand drives the speed bubble or helpers stepped in on, most recent last:"; echo "$HD" | sed 's/.*"t":"\([^"]*\)".*"detail":"\(.*\)"}$/     \1 \2/; s/\\"/"/g' | cut -c1-600; }
  FT=$(echo "$CN" | tail -300 | grep -c 'something on the floor about')
  if [ "$FT" -gt 0 ]; then echo "    turns for something on the floor, in her last 300 car notes: $FT; the last 8:"
    echo "$CN" | grep 'something on the floor about' | tail -8 | sed 's/.*"t":"\([^"]*\)".*"detail":"\(.*\)"}$/     \1 \2/; s/\\"/"/g' | cut -c1-200; fi
  if echo "$CN" | grep -q '"tile speed:'; then echo "    the tile speed test, most recent last:"
    echo "$CN" | grep '"tile speed:' | tail -40 | sed 's/.*"t":"\([^"]*\)".*"detail":"\(.*\)"}$/     \1 \2/; s/\\"/"/g' | cut -c1-600; fi
fi
if grep -q '"kind":"heat"' "$LOG" 2>/dev/null; then
  echo "  what was using the processor, as her server measured it (of one core):"
  for k in "her eyes open" "her eyes resting"; do grep -h '"kind":"heat"' "$LOG" | grep "$k" | tail -1 | sed 's/.*"t":"\([^"]*\)".*"detail":"\(.*\)"}$/     \1 \2/; s/\\"/"/g' | cut -c1-700; done
fi
# Memory running short (server.js reads it every 30 seconds and notes what was holding it, before Android ends Termux)
if grep -q '"kind":"memory"' "$LOG" 2>/dev/null; then
  echo "  memory running short, most recent last:"
  grep -h '"kind":"memory"' "$LOG" | tail -3 | sed 's/.*"t":"\([^"]*\)".*"detail":"\(.*\)"}$/     \1 \2/; s/\\"/"/g' | cut -c1-400
fi
SPEEDLINE=$(grep -h '"detail":"robot-speed:' "$LOG" 2>/dev/null | tail -1 | sed 's/.*"t":"\([^"]*\)".*"detail":"\([^"]*\)".*/\1 \2/' | cut -c1-260)
[ -n "$SPEEDLINE" ] && echo "  last robot-speed: $SPEEDLINE"
if grep -q '"kind":"phone"' "$LOG" 2>/dev/null; then
  echo "-- What she did on the phone, most recent last --"
  grep -h '"kind":"phone"' "$LOG" | tail -8 | sed 's/.*"t":"\([^"]*\)".*"detail":"\(.*\)"}$/  \1 \2/' | cut -c1-230
fi

# --- her own app ---
if [ -f "$DIR/data/.app" ]; then
  APPLINE=$(grep -h 'running in her own app' "$LOG" 2>/dev/null | tail -1 | sed 's/.*"detail":"\([^"]*\)".*/\1/' | cut -c1-320)
  HAS=$(echo "$APPLINE" | sed -n 's/.*her own app \([0-9][0-9.]*\).*/\1/p'); WANT=$(cat "$DIR/app/version" 2>/dev/null)
  if [ -n "$HAS" ] && [ -n "$WANT" ] && [ "$HAS" != "$WANT" ]; then warn "Her app is version $HAS; this copy of her comes with $WANT" "Run: robot-app"; fi
  if [ -n "$APPLINE" ]; then ok "Her app: $APPLINE"; else warn "Her app is set up but she hasn't been opened in it yet" "Open Nessari from your apps, or type: robot"; fi
else
  echo "  (her own app isn't installed; robot-app installs it, so she doesn't need Chrome)"
fi

# --- saves: each personality's own conversation and notes ---
if command -v node >/dev/null 2>&1 && [ -d "$DIR/data" ]; then
  SAVES=$(cd "$DIR/data" && node -e '
    const fs = require("fs"), rd = f => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };
    const slug = n => String(n || "default").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "default";   // (the same way her page works it out: saveKeyOf)
    let who = ""; try { const p = JSON.parse(rd("personality.json")); who = p.save || slug(p.name); } catch {}
    const keys = new Set(["nessari"]); try { for (const f of fs.readdirSync("conversations")) if (f.endsWith(".json")) keys.add(f.slice(0, -5)); } catch {}
    for (const k of keys) {
      let said = 0; try { said = JSON.parse(rd("conversations/" + k + ".json") || "[]").filter(m => !m.auto).length; } catch {}
      const notes = rd(k === "nessari" ? "memory.md" : "memories/" + k + ".md").split("\n").filter(l => l.trim().startsWith("- ")).length;
      console.log("  " + k + (k === who ? " (on now)" : "") + ": " + said + " lines said, " + notes + " notes");
    }' 2>/dev/null)
  if [ -n "$SAVES" ]; then echo "-- Saves --"; echo "$SAVES"; fi
fi

# --- recent errors ---
LOG="$DIR/data/logs/robot-log.jsonl"
# what her ears have been doing lately (for when she won't listen)
if [ -f "$LOG" ]; then
  HL=$(grep -h '"where":"hearing"\|"where":"offline hearing"\|"where":"ears"\|stopped listening\|"kind":"heard"' "$LOG" | tail -8 | cut -c1-420)
  if [ -n "$HL" ]; then echo "-- Her ears, most recent last --"; echo "$HL" | sed 's/^/  /'; fi
  # her senses (v1.25+): what Android gave her app's microphones, her own camera picks, magnets and the like
  SL=$(grep -h '"detail":"sound direction\|"detail":"camera: \|"where":"senses"' "$LOG" | tail -8 | cut -c1-420)
  if [ -n "$SL" ]; then echo "-- Her senses, most recent last --"; echo "$SL" | sed 's/^/  /'; fi
fi
# the last things said between them (for when she isn't worth talking to: what he said, what she said, which brain, how long)
if [ -f "$LOG" ]; then
  TALK=$(grep -h '"kind":"heard"\|"kind":"said"\|"where":"notes"' "$LOG" | tail -10 | node -e '
    let s = ""; process.stdin.on("data", d => s += d).on("end", () => { for (const l of s.split("\n")) { try { const j = JSON.parse(l);
      if (j.kind === "heard") console.log("  him: " + String(j.text).slice(0, 150));
      else if (j.kind === "said") console.log("  her (" + String(j.brain || "?").replace("nessari-", "") + ", " + (j.seconds ?? "?") + "s): " + String(j.text).slice(0, 230));
      else console.log("  notes: " + String(j.detail).slice(0, 260)); } catch {} } });' 2>/dev/null)
  if [ -n "$TALK" ]; then echo "-- What was said, most recent last --"; echo "$TALK"; fi
fi
# her manners: how much of what she said in the last day nobody asked for, and how she's set
if [ -f "$LOG" ]; then
  tail -4000 "$LOG" | grep '"kind":"heard"\|"kind":"said"\|asked to be quiet\|free to speak up' | SETTINGS="$DIR/data/settings.json" node -e '
    let s = ""; process.stdin.on("data", d => s += d).on("end", () => { const day = Date.now() - 86400000; let heardAt = 0, asked = 0, own = 0, quiet = 0, quietAt = 0; const kinds = {};
      for (const l of s.split("\n")) { try { const j = JSON.parse(l), t = Date.parse(j.t); if (!(t > day)) continue;
        if (j.kind === "heard") heardAt = t; else if (j.kind === "said") { if (t - heardAt < 180000 || /did it herself/.test(j.brain || "")) asked++; else { own++; const k = String(j.brain || "?").replace(/^none \((.*)\)$/, "$1").replace("nessari-", ""); kinds[k] = (kinds[k] || 0) + 1; } }
        else if (/asked to be quiet/.test(j.detail || "")) { if (t - quietAt > 5000) quiet++; quietAt = t; } } catch {} }
      let set = {}; try { set = JSON.parse(require("fs").readFileSync(process.env.SETTINGS, "utf8")); } catch {}
      const left = Math.round(((set.quietUntil || 0) - Date.now()) / 60000);
      console.log("-- Her manners, last 24 hours --");
      console.log("  answers to him: " + asked + "; said without being asked: " + own + (own ? " (" + Object.entries(kinds).map(([k, n]) => n + " " + k).join(", ") + ")" : "") + (quiet ? "; told to be quiet " + quiet + " time" + (quiet === 1 ? "" : "s") : ""));
      console.log("  speaks up on her own: " + (set.auto || "normal") + "; reacts to things: " + (set.react === false ? "off" : "on") + "; quiet hours: " + (set.night === false ? "off" : "on") + (left > 0 ? "; being quiet for another " + left + " min" : "")); });' 2>/dev/null
fi
if [ -f "$LOG" ]; then
  ERRS=$(tail -300 "$LOG" | grep '"kind":"error"' | tail -3)
  [ -n "$ERRS" ] && { echo "-- Last errors she logged --"; echo "$ERRS" | sed 's/^/  /' | cut -c1-220; }
fi

echo
[ "$PROBLEMS" -eq 0 ] && echo -e "${G}All good.${N}" || echo -e "${R}$PROBLEMS problem(s) above.${N} Fix the first one first; the rest are often caused by it."
