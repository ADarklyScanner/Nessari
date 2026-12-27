#!/data/data/com.termux/files/usr/bin/bash
# robot-brains (v2.07): the offline brains on this phone, for the switch in her ⋯ panel (Offline brain).
#   robot-brains            which brain models are here, and which one she uses
#   robot-brains get qwen   download Qwen 4B (about 2.6 GB, once; a stopped download carries on where it left off)
# Downloading one changes nothing by itself: she stays on the brain she has until it's picked in ⋯.
DIR="$HOME/robot"; MODELS="$HOME/models"; CFG="$DIR/data/config.json"
mkdir -p "$MODELS"

# The planned Qwen: the 4B her voice training is set up for (training/README.md), in a 4-bit file (Q4_K_S, the
# smallest of the usual ones that keeps her sharp: about 0.6 GB more than the Llama 3B she has).
QWEN_NAME="Huihui-Qwen3.5-4B-abliterated.Q4_K_S.gguf"
QWEN_URL="https://huggingface.co/mradermacher/Huihui-Qwen3.5-4B-abliterated-GGUF/resolve/main/$QWEN_NAME"
QWEN_MB=2560

cfg() { grep -o "\"$1\"[^,}]*" "$CFG" 2>/dev/null | sed 's/.*: *"\(.*\)"/\1/'; }
set_model() {
  node -e 'const fs=require("fs"),[f,v]=process.argv.slice(1);let c={};try{c=JSON.parse(fs.readFileSync(f,"utf8"))}catch{}c.localModel=v;fs.writeFileSync(f,JSON.stringify(c,null,2)+"\n")' "$CFG" "$1"
}
mb() { echo $(( $(stat -c %s "$1" 2>/dev/null || echo 0) / 1048576 )); }

if [ "$1" != "get" ]; then
  NOW="$(cfg localModel)"; [ -n "$NOW" ] || NOW="$(cat "$DIR/data/.brain-model" 2>/dev/null)"
  echo "Brains on this phone (pick one in her ⋯ panel, under Offline brain):"
  found=0
  for f in "$MODELS"/*.gguf; do
    [ -f "$f" ] || continue
    case "$f" in *mmproj*|*[-_./][Ll][Oo][Rr][Aa][-_.]*|[Ll][Oo][Rr][Aa][-_.]*|*adapter*) continue;; esac
    found=1; mark="  "; [ "$f" = "${NOW/#\~/$HOME}" ] && mark="* "
    echo "  $mark$(basename "$f")  ($(mb "$f") MB)"
  done
  [ "$found" = 1 ] || echo "  (none in ~/models)"
  [ -f "$MODELS/$QWEN_NAME" ] || echo "Qwen 4B isn't here yet:  robot-brains get qwen"
  exit 0
fi

[ "$2" = "qwen" ] || { echo "robot-brains get qwen   (the only one it knows how to get)"; exit 1; }
FILE="$MODELS/$QWEN_NAME"
if [ -f "$FILE" ]; then echo "Qwen 4B is already here ($(mb "$FILE") MB). Pick it in her ⋯ panel, under Offline brain."; exit 0; fi

# Room first: the file, and 1 GB to spare so the phone isn't left full.
FREE_MB=$(df -m "$MODELS" 2>/dev/null | awk 'NR==2 {print $4}')
HAVE_MB=$(mb "$FILE.part")
if [ -n "$FREE_MB" ] && [ "$FREE_MB" -lt $(( QWEN_MB - HAVE_MB + 1024 )) ]; then
  echo "Not enough room for Qwen 4B: it needs about $(( QWEN_MB - HAVE_MB + 1024 )) MB free and this phone has $FREE_MB MB."
  exit 1
fi

# Before anything else, the brain she uses now is written down as the one she uses, so a second brain on the phone
# can't take its place by itself (Termux would otherwise start the biggest one it finds).
if [ -z "$(cfg localModel)" ]; then
  NOW="$(cat "$DIR/data/.brain-model" 2>/dev/null)"
  [ -f "$NOW" ] || NOW="$(ls -S "$MODELS"/*.gguf 2>/dev/null | grep -v -i -E 'mmproj|adapter|(^|[-_./])lora([-_.]|$)|qwen' | head -1)"
  [ -f "$NOW" ] && set_model "$NOW"
fi

echo "Downloading Qwen 4B (about $QWEN_MB MB${HAVE_MB:+, $HAVE_MB MB already here}). This can take a while; if it stops, robot-go carries on from where it left off next time."
if ! curl -fL --retry 3 --retry-delay 5 -C - --progress-bar -o "$FILE.part" "$QWEN_URL"; then
  echo "The download stopped ($(mb "$FILE.part") MB of about $QWEN_MB). Nothing else was changed."
  exit 1
fi
# A real brain file: it starts with GGUF and is about the size it should be.
if [ "$(head -c 4 "$FILE.part")" != "GGUF" ] || [ "$(mb "$FILE.part")" -lt $(( QWEN_MB * 9 / 10 )) ]; then
  echo "What came down isn't a whole brain file ($(mb "$FILE.part") MB), so it was thrown away."
  rm -f "$FILE.part"; exit 1
fi
mv "$FILE.part" "$FILE"
echo "Qwen 4B is here ($(mb "$FILE") MB). She stays on her brain until you pick Qwen 4B in her ⋯ panel, under Offline brain."
