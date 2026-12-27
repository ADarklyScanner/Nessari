#!/data/data/com.termux/files/usr/bin/bash
# Finds how many processor threads make THIS phone's offline brain fastest, and saves the answer.
# Phones have a mix of fast and slow cores, so the best number can't be guessed; this tries several and times each.
# Takes about three minutes. Her offline brain is paused while it runs and comes back by itself.
#   robot-tune          test now (best done with her page on the screen: that's how she's really used)
#   robot-tune --here   don't wait for you to switch to her page
DIR="$HOME/robot"; D="$DIR/data"
. "$DIR/brain-time.sh"

# Her brain runs inside her own app when it can (it gets the fast cores there while she is on the screen). Then it
# is tuned there too: her server has her app start the brain with each number of threads in turn and times it.
if [ -n "$(find "$D/.brain-host" -mmin -1 2>/dev/null)" ]; then
  echo "== Tuning her brain where it runs: inside her own app =="
  if [ "$1" != "--here" ]; then
    echo "Switch to her page now and leave it on the screen: that is when her brain gets the fast cores."
    echo "It starts in 12 seconds and takes about four minutes. She'll say when it's done; then come back here."
    sleep 14
  fi
  OUT=$(curl -s -m 900 -X POST http://127.0.0.1:3000/api/brain/tune)
  printf '%s' "$OUT" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{let r;try{r=JSON.parse(d)}catch{console.log("Her server didn\x27t answer. If Termux was closed while this ran, look for \"tuned inside her app\" in robot-doctor.");process.exit(1)}
    for(const x of r.rows||[])console.log(x.read?`  ${x.threads} threads: reads ${x.read}, writes ${x.write} tokens a second   (cores ${x.cores||"?"}, group ${String(x.group||"?").replace(/^\//,"")||"none"})`:`  ${x.threads} threads: that run didn\x27t finish`);
    if(r.error){console.log("Nothing was changed: "+r.error+".");process.exit(1)}
    console.log(`Chosen: ${r.read.threads} threads for reading (${r.read.read} a second), ${r.write.threads} for writing (${r.write.write} a second): the fewest that come within 10% of the fastest.`);
    console.log("Saved; her app is starting her brain again with it.")})'
  [ "$1" != "--here" ] && curl -s -m 20 -o /dev/null http://127.0.0.1:3000/api/say -H 'content-type: application/json' -d '{"text":"Brain tuning is done."}' 2>/dev/null
  exit 0
fi
LLAMA="$(brain_program)"
[ -z "$LLAMA" ] && { echo "No offline brain program found (pkg install llama-cpp)."; exit 1; }
MODEL="$(cat "$D/.brain-model" 2>/dev/null)"
[ -f "$MODEL" ] || MODEL="$(find "$HOME/models" -maxdepth 2 -name '*.gguf' -size +50M 2>/dev/null | grep -v -i -E 'mmproj|adapter|(^|[-_./])lora([-_.]|$)' | head -1)"
[ -f "$MODEL" ] || { echo "No offline brain model found in ~/models."; exit 1; }
CORES=$(nproc --all 2>/dev/null || nproc 2>/dev/null || echo 8)
LIST=""; for t in 4 2 3 5 6 8; do [ "$t" -le "$CORES" ] && LIST="$LIST $t"; done
echo "== Tuning the offline brain: $(basename "$MODEL"), $CORES cores =="
touch "$D/.tuning"                                   # her page sees this and makes room for the brain, as it does whenever the brain is working
if [ "$1" != "--here" ]; then
  echo "Switch to her page now and leave it on the screen. The test starts in 12 seconds and takes about 3 minutes."
  echo "She'll say when it's done; then come back here for the result."
  sleep 14
fi
trap 'resume_brain; exit 1' INT TERM
pause_brain

BEST_T=4; BEST_TB=4; BEST_R=0; BEST_W=0; BASE_R=0; BASE_W=0; RESULTS=""; USED=""
for T in $LIST; do
  RW=$(time_brain "$LLAMA" "$MODEL" "$T" "")
  [ -z "$USED" ] && USED="$(cores_now)"            # read during the test, while her page (not Termux) is on the screen
  [ -z "$GROUP_USED" ] && GROUP_USED="$(cat /proc/self/cpuset 2>/dev/null)"
  R=${RW% *}; W=${RW#* }
  if [ "$RW" = "0 0" ]; then echo "  $T threads: that run didn't finish (skipped)"; sleep 3; continue; fi
  echo "  $T threads: reads $R, writes $W tokens a second"
  RESULTS="$RESULTS $T:$R/$W"
  [ "$T" = 4 ] && { BASE_R=$R; BASE_W=$W; }
  # reading and writing can each have their own best number
  faster "$R" "$BEST_R" && { BEST_R=$R; BEST_TB=$T; }
  faster "$W" "$BEST_W" && { BEST_W=$W; BEST_T=$T; }
  sleep 3                                            # a breather, so heat from one run doesn't hurt the next
done

# The fewest threads that get within 10% of the best. A couple of tokens a second isn't worth taking every core:
# her face and eyes need some too, and the brain slows badly when it has to fight them for cores.
PICK=$(node -e 'const r=process.argv[1].trim().split(/\s+/).filter(Boolean).map(x=>{const [t,v]=x.split(":"),[rd,wr]=v.split("/");return{t:+t,rd:+rd,wr:+wr}}).sort((a,b)=>a.t-b.t);if(!r.length){console.log("");process.exit()}const bR=Math.max(...r.map(x=>x.rd)),bW=Math.max(...r.map(x=>x.wr));const tb=r.find(x=>x.rd>=bR*0.9),t=r.find(x=>x.wr>=bW*0.9);console.log([t.t,tb.t,tb.rd,t.wr].join(" "))' "$RESULTS")
[ -n "$PICK" ] && read -r BEST_T BEST_TB BEST_R BEST_W <<< "$PICK"

echo "Cores Android let the brain use during the test: $USED"
# (for working out how to get her onto the fast cores: which of Android's groups she was in, what each group gets,
# and what a program started through her phone controls would get)
echo "Android's group for her during the test: ${GROUP_USED:-?}"
PCTL=$(node "$DIR/adb-find.js" 2>/dev/null)
if [ -n "$PCTL" ]; then
  echo "Android's groups and their cores: $(adb -s "$PCTL" shell 'for g in top-app foreground background system-background restricted; do c=$(cat /dev/cpuset/$g/cpus 2>/dev/null); [ -n "$c" ] && printf "%s %s; " "$g" "$c"; done' 2>/dev/null | tr -d '\r')"
  echo "A program started through her phone controls gets: $(adb -s "$PCTL" shell 'echo "cores $(grep Cpus_allowed_list /proc/self/status | cut -f2), group $(cat /proc/self/cpuset)"' 2>/dev/null | tr -d '\r')"
  [ "$(adb -s "$PCTL" shell settings get global low_power 2>/dev/null | tr -d '\r ')" = 1 ] && echo "NOTE: the phone's power saving is ON. Off the charger it caps the processor, and these numbers with it."
fi
echo "Battery: $(termux-battery-status 2>/dev/null | grep -o '"plugged": *"[A-Z_]*"\|"temperature": *[0-9.]*' | tr '\n' ' ')"
if [ "$BEST_R" = 0 ]; then
  echo "No test finished, so nothing was changed."
else
  echo "$BEST_T $BEST_TB $(basename "$MODEL")" > "$D/.brain-threads"
  rm -f "$D/.brain-speed.json"                       # measured again with the new setting
  echo "Chosen: $BEST_TB threads for reading ($BEST_R a second), $BEST_T for writing ($BEST_W a second): the fewest that come within 10% of the fastest."
  [ "$BASE_R" != 0 ] && echo "With 4 threads it was: reads $BASE_R, writes $BASE_W."
  echo "Saved; her brain is restarting with it."
  echo "{\"t\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\",\"kind\":\"brain\",\"detail\":\"tuned: $BEST_TB threads to read ($BEST_R/s), $BEST_T to write ($BEST_W/s); tried$RESULTS\"}" >> "$D/logs/robot-log.jsonl"
fi
resume_brain
[ "$1" != "--here" ] && curl -s -m 20 -o /dev/null http://127.0.0.1:3000/api/say -H 'content-type: application/json' -d '{"text":"Brain tuning is done."}' 2>/dev/null
exit 0
