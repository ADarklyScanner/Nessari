#!/data/data/com.termux/files/usr/bin/bash
# Finds out what is slowing her offline brain, by timing it several ways one after another, in the same few
# minutes and at the same temperature, so the only thing that differs between two runs is the thing being tested:
#   - started the way it was before v0.66, and the way v0.66 starts it (a place to keep what it has read, and no
#     copies kept in memory)
#   - with her app running, and with her app closed (her face, eyes and ears take processor too)
# Takes about four minutes. Her brain is paused while it runs and comes back by itself. Run it from Termux, with
# Termux on the screen, the same way robot-doctor is run, so the numbers compare with the check-up's.
#   robot-speed           test, and if the v0.66 way of starting is clearly the slower one, switch it off
#   robot-speed --look    test only, change nothing
#   robot-speed --undo    use the v0.66 way of starting again
DIR="$HOME/robot"; D="$DIR/data"; APP=com.darkly.nessari
. "$DIR/brain-time.sh"
if [ "$1" = "--undo" ]; then
  rm -f "$D/.brain-plain"; echo "Her brain will be started the v0.66 way again (it keeps what it has read). Restart her: robot-stop; robot"; exit 0
fi
LLAMA="$(brain_program)"
[ -z "$LLAMA" ] && { echo "No offline brain program found (pkg install llama-cpp)."; exit 1; }
MODEL="$(cat "$D/.brain-model" 2>/dev/null)"
[ -f "$MODEL" ] || MODEL="$(find "$HOME/models" -maxdepth 2 -name '*.gguf' -size +50M 2>/dev/null | grep -v -i 'mmproj\|lora\|adapter' | head -1)"
[ -f "$MODEL" ] || { echo "No offline brain model found in ~/models."; exit 1; }
T=4; TB=""
if [ -f "$D/.brain-threads" ]; then read -r A B _ < "$D/.brain-threads"; case "$A" in [1-9]|1[0-6]) T=$A;; esac; case "$B" in [1-9]|1[0-6]) TB=$B;; esac; fi
HELP="$("$LLAMA" --help 2>&1)"
NEW=(); mkdir -p "$D/brain-saves"
printf '%s' "$HELP" | grep -q -- "--slot-save-path" && NEW+=(--slot-save-path "$D/brain-saves/")
printf '%s' "$HELP" | grep -q -- "--cache-ram" && NEW+=(--cache-ram 0)
temp() { termux-battery-status 2>/dev/null | grep -o '"temperature": *[0-9.]*' | grep -o '[0-9.]*$'; }
plugged() { case "$(termux-battery-status 2>/dev/null | grep -o '"plugged": *"[A-Z_]*"' | grep -o '[A-Z_]*"$' | tr -d '"')" in UNPLUGGED) echo "off the charger";; "") ;; *) echo "on the charger";; esac; }
# how fast the phone lets its fastest cores run right now, as a percent of their top speed ("" if it can't be read)
caps() {
  local q='for p in /sys/devices/system/cpu/cpufreq/policy*; do echo "$(cat $p/scaling_max_freq) $(cat $p/cpuinfo_max_freq)"; done 2>/dev/null' out
  out=$(sh -c "$q" 2>/dev/null | grep -E '^[0-9]+ [0-9]+$'); [ -z "$out" ] && [ -n "$PCTL" ] && out=$(adb -s "$PCTL" shell "$q" 2>/dev/null | tr -d '\r' | grep -E '^[0-9]+ [0-9]+$')
  echo "$out" | awk '$2 > m {m = $2; p = $1 * 100 / $2} END {if (m) printf "%d", p}'
}
PCTL=$(node "$DIR/adb-find.js" 2>/dev/null)
say() { local rw="$1"; echo "reads ${rw% *}, writes ${rw#* } tokens a second$( c=$(caps); [ -n "$c" ] && echo "   (fast cores allowed $c% of top speed, battery $(temp)°C)" )"; }
# the same settings her brain loop uses, so "the old way" here is how she really ran before v0.66
SAME=(-c 4096); printf '%s' "$HELP" | grep -q -- "--cache-reuse" && SAME+=(--cache-reuse 256)
printf '%s' "$HELP" | grep -q -- "--ubatch-size" && SAME+=(-ub 256)
if printf '%s' "$HELP" | grep -q -- "--flash-attn.*auto"; then SAME+=(-fa on -ctk q8_0 -ctv q8_0); elif printf '%s' "$HELP" | grep -q -- "--flash-attn"; then SAME+=(-fa -ctk q8_0 -ctv q8_0); fi
run() { time_brain "$LLAMA" "$MODEL" "$T" "$TB" "${SAME[@]}" "$@"; }
USUAL_R=$(grep -o '"read":[0-9]*' "$D/.brain-speed.json" 2>/dev/null | head -1 | cut -d: -f2); USUAL_W=$(grep -o '"write":[0-9]*' "$D/.brain-speed.json" 2>/dev/null | head -1 | cut -d: -f2)
# more than a fifth faster? (smaller differences than that come and go between two identical runs)
clearly() { node -e "process.exit(+process.argv[1] > +process.argv[2] * 1.2 ? 0 : 1)" "$1" "$2"; }

echo "== What is slowing her brain? $(basename "$MODEL"), $T threads. About four minutes. =="
echo "Leave Termux on the screen until it says it's finished."
P=$(plugged); [ -n "$P" ] && echo "She is $P. (The phone's power saving only bites off the charger, so compare runs made the same way.)"
SAVER=""; [ -n "$PCTL" ] && SAVER=$(adb -s "$PCTL" shell settings get global low_power 2>/dev/null | tr -d '\r ')
[ "$SAVER" = 1 ] && echo "NOTE: the phone's battery saver is ON. It slows the processor on purpose, so every run below is slowed by it. Tell her \"turn off battery saver\" and run this again to see her real speed."
[ -n "$USUAL_R" ] && echo "In normal use just now, her server measured: reads $USUAL_R, writes ${USUAL_W:-?} tokens a second."
[ "${#NEW[@]}" = 0 ] && echo "(This brain program has neither of the v0.66 options, so there is no \"v0.66 way\" to compare on this phone.)"
trap 'resume_brain; exit 1' INT TERM
pause_brain

printf '1. started the old way:              '; R1=$(run); say "$R1"; sleep 3
if [ "${#NEW[@]}" -gt 0 ]; then
  printf '2. started the v0.66 way:            '; R2=$(run "${NEW[@]}"); say "$R2"; sleep 3
  printf '3. the old way again:                '; R3=$(run); say "$R3"; sleep 3
else R2="$R1"; R3="$R1"; fi
R4=""
if [ -n "$PCTL" ] && adb -s "$PCTL" shell pm path $APP 2>/dev/null | grep -q package:; then
  adb -s "$PCTL" shell am force-stop $APP >/dev/null 2>&1; sleep 4
  printf '4. the old way, with her app closed: '; R4=$(run); say "$R4"
  adb -s "$PCTL" shell am start -n $APP/.MainActivity >/dev/null 2>&1; sleep 2
  adb -s "$PCTL" shell am start -n com.termux/.app.TermuxActivity >/dev/null 2>&1      # (and Termux back in front, for the result)
else echo "4. (skipped: her app can only be closed for the test when her phone controls are connected)"; fi

r() { echo "${1% *}"; }; w() { echo "${1#* }"; }
echo
VERDICT=""
if [ "$R1" = "0 0" ] || [ "$R3" = "0 0" ]; then
  echo "A run didn't finish, so there's nothing to compare. The reason is at the end of ~/robot/data/logs/tune.log."
  VERDICT="a run didn't finish"
else
  if [ "${#NEW[@]}" -gt 0 ] && [ "$R2" != "0 0" ]; then
    if { clearly "$(r "$R1")" "$(r "$R2")" && clearly "$(r "$R3")" "$(r "$R2")"; } || { clearly "$(w "$R1")" "$(w "$R2")" && clearly "$(w "$R3")" "$(w "$R2")"; }; then
      VERDICT="the v0.66 way of starting is slower"
      echo "The v0.66 way of starting her brain IS slower on this phone: both old-way runs beat it by more than a fifth."
      if [ "$1" = "--look" ]; then echo "Nothing was changed (--look). robot-speed without it switches the v0.66 way off."
      else touch "$D/.brain-plain"; echo "It's switched off now: her brain starts the old way from here on. (She won't keep what she has read until this is sorted out. robot-speed --undo turns it back on.)"; fi
    else
      echo "The v0.66 way of starting her brain makes no real difference: old way $(r "$R1") and $(r "$R3"), v0.66 way $(r "$R2") (reading)."
    fi
  fi
  if [ -n "$R4" ] && [ "$R4" != "0 0" ]; then
    if { clearly "$(r "$R4")" "$(r "$R1")" && clearly "$(r "$R4")" "$(r "$R3")"; } || { clearly "$(w "$R4")" "$(w "$R1")" && clearly "$(w "$R4")" "$(w "$R3")"; }; then
      VERDICT="${VERDICT:+$VERDICT; }her app takes the processor from her brain"
      echo "Her own app is taking the processor from her brain: with it closed she reads $(r "$R4") and writes $(w "$R4"), against $(r "$R3") and $(w "$R3") with it open."
    else
      echo "Closing her app makes no real difference."
    fi
  fi
  if [ -z "$VERDICT" ] && [ "$SAVER" = 1 ]; then VERDICT="the phone's battery saver is on"; echo "The phone's battery saver is on, and that slows the processor on purpose. Tell her \"turn off battery saver\", then run robot-doctor."; fi
  if [ -z "$VERDICT" ]; then
    C=$(caps)
    if [ -n "$C" ] && [ "$C" -lt 90 ]; then VERDICT="the phone is holding its processor back"; echo "What is different is the phone: it is letting its fast cores run at only $C% of their top speed right now (battery $(temp)°C). If the phone isn't hot, that is a power-saving setting: robot-doctor says which, under Heat."
    elif [ -n "$USUAL_R" ] && [ "$USUAL_R" -gt 0 ] && clearly "$(r "$R1")" "$((USUAL_R * 5 / 4))" && clearly "$(r "$R3")" "$((USUAL_R * 5 / 4))"; then
      VERDICT="fast in every test, slow only in normal use"; echo "Every run here was well faster than she is in normal use (reads $USUAL_R). So what slows her is something that is only there while she is running normally, not how she's started, her app or the phone. Send me everything above."
    else VERDICT="no difference found"; echo "Nothing tested made a difference${C:+, and the phone says its fast cores may run at $C% of top speed}. Send me everything above."; fi
  fi
fi
echo "{\"t\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\",\"kind\":\"brain\",\"detail\":\"robot-speed: old way $R1 and $R3, v0.66 way $R2, app closed ${R4:-not tried} (reads writes); $VERDICT\"}" >> "$D/logs/robot-log.jsonl"
resume_brain
echo "Finished. Her brain is starting again."
exit 0
