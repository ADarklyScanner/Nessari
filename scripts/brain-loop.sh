#!/data/data/com.termux/files/usr/bin/bash
# Runs the offline brain and keeps it running.
# Picks the biggest model that fits in free RAM. If a model keeps dying right after it starts
# (usually Android killing it for using too much memory), it moves down to the next smaller one.
DIR="$HOME/robot"
LLAMA="$(command -v llama-server || true)"
[ -z "$LLAMA" ] && [ -x "$HOME/llama.cpp/build/bin/llama-server" ] && LLAMA="$HOME/llama.cpp/build/bin/llama-server"
# robot-brain-build may have made a faster program for this phone's own processor; use it if it's there.
OWN="$(cat "$DIR/data/.brain-program" 2>/dev/null)"
[ -n "$OWN" ] && [ -x "$OWN" ] && LLAMA="$OWN"
[ -z "$LLAMA" ] && { echo "$(date) no llama-server program found (pkg install llama-cpp)"; exit 1; }

# Only one of these at a time, and never a second brain on top of one that's already answering.
# (Checked by the port and by saved process numbers, not by program name: some Termux versions run programs under another name.)
# alive FILE WORD: is the process whose number is saved in FILE still running, and is it really ours (WORD in its command line)?
alive() { local p; p="$(cat "$1" 2>/dev/null)"; [ -n "$p" ] && [ -r "/proc/$p/cmdline" ] && tr '\0' ' ' < "/proc/$p/cmdline" | grep -q "$2"; }
if alive "$DIR/data/.brain-loop-pid" brain-loop && [ "$(cat "$DIR/data/.brain-loop-pid")" != "$$" ]; then exit 0; fi
if [ -n "$(curl -s -m 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/health 2>/dev/null | grep -v '^000$')" ]; then
  echo "$(date) an offline brain is already running on port 8080; leaving it alone"; exit 0
fi
[ -n "$(find "$DIR/data/.brain-host" -mmin -1 2>/dev/null)" ] && { echo "$(date) her own app is running the brain; nothing to do here"; exit 0; }
echo $$ > "$DIR/data/.brain-loop-pid"
CHILD=""
trap '[ -n "$CHILD" ] && kill "$CHILD" 2>/dev/null; rm -f "$DIR/data/.brain-pid" "$DIR/data/.brain-loop-pid"; exit 0' TERM INT
HELP="$("$LLAMA" --help 2>&1)"
has() { printf '%s' "$HELP" | grep -q -- "$1"; }
# One conversation at a time: the brain then keeps what it has already read (her notes) and only reads what's new.
# Thread counts: robot-tune measures what's fastest on this phone and saves it; 4 until then.
THREADS=4; BATCH=""
if [ -f "$DIR/data/.brain-threads" ]; then
  read -r T TB _ < "$DIR/data/.brain-threads"
  case "$T" in [1-9]|1[0-6]) THREADS=$T;; esac
  case "$TB" in [1-9]|1[0-6]) BATCH=$TB;; esac
fi
OPTS=(--host 127.0.0.1 --port 8080 -t "$THREADS" -c 4096)
[ -n "$BATCH" ] && has "--threads-batch" && OPTS+=(--threads-batch "$BATCH")
has "--parallel" && OPTS+=(--parallel 1)
# Less memory for the same brain (the same as leanOpts in brainhost.js): 256 tokens read at a step instead of 512.
# About 125 MB less, so Android has less reason to end Termux.
has "--ubatch-size" && OPTS+=(-ub 256)
has "--cache-reuse" && OPTS+=(--cache-reuse 256)
# A place to keep what it has read (her standing notes), so a restart or a change of personality puts that back
# from a file in about a second instead of reading it all again. Her server asks for the saves and the loads.
# (data/.brain-plain: robot-speed timed both ways on this phone and found this way the slower one, so it's left off.)
PLAIN=""; [ -f "$DIR/data/.brain-plain" ] && PLAIN=1
mkdir -p "$DIR/data/brain-saves"
[ -z "$PLAIN" ] && has "--slot-save-path" && OPTS+=(--slot-save-path "$DIR/data/brain-saves/")
# Newer versions of the brain program also keep copies of what they've read in memory, up to 8 GB of it by
# default. On a phone that is memory her face and hearing need, and Android kills the brain for taking it.
# The files above do the same job from storage, so the in-memory copies are switched off.
[ -z "$PLAIN" ] && has "--cache-ram" && OPTS+=(--cache-ram 0)
# Don't spin while waiting for work: she shares the processor with her own face, and a brain that spins fights it.
has "--poll <" && OPTS+=(--poll 0)

cfg() { grep -o "\"$1\"[^,}]*" "$DIR/data/config.json" 2>/dev/null | sed 's/.*: *"\(.*\)"/\1/'; }

# A brain file sitting in Download loads and runs slowly (Android's shared storage is slow). Move it in once.
for f in "$HOME"/storage/shared/Download/*.gguf; do
  [ -f "$f" ] || continue
  case "$f" in *mmproj*|*[-_./][Ll][Oo][Rr][Aa][-_.]*|[Ll][Oo][Rr][Aa][-_.]*|*adapter*) continue;; esac
  echo "Moving $(basename "$f") into Termux so it runs fast (one time)..."
  mv "$f" "$HOME/models/" 2>/dev/null
done

# Candidates: the one named in config.json first, then every .gguf, biggest first.
candidates() {
  local named; named="$(cfg localModel)"; named="${named/#\~/$HOME}"
  [ -f "$named" ] && echo "$named"
  find "$HOME/models" "$HOME/llama.cpp/models" -maxdepth 2 -name '*.gguf' -size +50M 2>/dev/null \
    | grep -v -i -E 'mmproj|adapter|(^|[-_./])lora([-_.]|$)' | while read -r f; do echo "$(stat -c %s "$f") $f"; done | sort -rn | cut -d' ' -f2-
}

LORA="$(cfg localLora)"; LORA="${LORA/#\~/$HOME}"
TRIED=0
# Order to try them in: the ones that look like they fit (biggest first), then the rest (smallest first).
# "Free memory" on Android is an underestimate (it gives memory back from idle apps when asked), so nothing is
# ruled out: a model that really doesn't fit gets killed quickly and the loop moves on to the next one.
ordered() {
  local free_kb named; free_kb=$(awk '/MemAvailable/ {print $2}' /proc/meminfo)
  named="$(cfg localModel)"; named="${named/#\~/$HOME}"
  local fits=() rest=()
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    if [ "$f" = "$named" ] || [ "$(stat -c %s "$f")" -le $(( free_kb * 1024 - 600*1024*1024 )) ]; then fits+=("$f"); else rest+=("$f"); fi
  done < <(candidates | awk '!seen[$0]++')
  printf '%s\n' "${fits[@]}"
  for (( i=${#rest[@]}-1; i>=0; i-- )); do printf '%s\n' "${rest[$i]}"; done
}
while IFS= read -r MODEL; do
  [ -n "$MODEL" ] || continue
  [ -f "$DIR/data/.stopping" ] && exit 0
  TRIED=$((TRIED+1))
  EXTRA=()
  # The personality adapter only works with the base model it was trained on: use it with the first (biggest) model only.
  if [ -n "$LORA" ] && [ -f "$LORA" ] && [ "$TRIED" = 1 ]; then EXTRA=(--lora "$LORA"); fi
  # Qwen (v2.07): its own chat format from the model file, and no thinking out loud (the same as brainhost.js).
  QWEN=(); case "$(basename "$MODEL")" in *[Qq][Ww][Ee][Nn]*) has "--jinja" && QWEN=(--jinja) && has "--reasoning-budget" && QWEN+=(--reasoning-budget 0);; esac
  QUICK=0
  while true; do
    echo "$(date) starting offline brain: $(basename "$MODEL")"
    echo "$MODEL" > "$DIR/data/.brain-model"
    START=$(date +%s)
    "$LLAMA" -m "$MODEL" "${EXTRA[@]}" "${QWEN[@]}" "${OPTS[@]}" &
    CHILD=$!; echo "$CHILD" > "$DIR/data/.brain-pid"
    wait "$CHILD"; CODE=$?
    CHILD=""; rm -f "$DIR/data/.brain-pid"
    [ -f "$DIR/data/.stopping" ] && exit 0
    RAN=$(( $(date +%s) - START ))
    echo "$(date) offline brain stopped after ${RAN}s (code $CODE)"
    if [ "$RAN" -lt 120 ]; then QUICK=$((QUICK+1)); else QUICK=0; fi
    if [ "$QUICK" -ge 2 ] && [ "${#EXTRA[@]}" -gt 0 ]; then
      echo "$(date) it won't start with the personality adapter (wrong base model?); trying without it"; EXTRA=(); QUICK=0; continue
    fi
    if [ "$QUICK" -ge 2 ]; then
      echo "$(date) $(basename "$MODEL") keeps dying right away; trying a smaller model"
      # The one he picked in ⋯ (v2.07): back to the one before it, and the same note her app would show.
      PREV="$(cat "$DIR/data/.brain-choice-prev" 2>/dev/null)"; NAMED="$(cfg localModel)"; NAMED="${NAMED/#\~/$HOME}"
      if [ "$MODEL" = "$NAMED" ] && [ -f "$PREV" ] && [ "$PREV" != "$MODEL" ]; then
        node -e 'const fs=require("fs"),[f,v]=process.argv.slice(1);let c={};try{c=JSON.parse(fs.readFileSync(f,"utf8"))}catch{}c.localModel=v;fs.writeFileSync(f,JSON.stringify(c,null,2)+"\n")' "$DIR/data/config.json" "$PREV"
        rm -f "$DIR/data/.brain-choice-prev"
        echo "The brain you picked wouldn't run on this phone, so she's back on the one before" > "$DIR/data/.brain-choice-note"
        exec bash "$0"
      fi
      break
    fi
    sleep 5
  done
done < <(ordered)
rm -f "$DIR/data/.brain-loop-pid"
[ "$TRIED" = 0 ] && { echo "$(date) no offline brain model found. Put a .gguf file in Download or ~/models (a 3B Q4 model fits on any phone)."; exit 1; }
echo "$(date) no offline brain model could run. Put a .gguf in ~/models (a 3B Q4 model fits on any phone)."
