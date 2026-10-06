#!/data/data/com.termux/files/usr/bin/bash
# Her trained voice: the small adapter file made by training/nessari_voice.ipynb (see training/README.md).
#   robot-voice          use the newest adapter found in Download or ~/models
#   robot-voice FILE     use that file
#   robot-voice off      take it off again (her brain as it comes)
# The adapter only fits the model it was trained on. This checks that before switching it on.
DIR="$HOME/robot"; CFG="$DIR/data/config.json"; MODELS="$HOME/models"
mkdir -p "$MODELS"

# set_cfg VALUE: writes "localLora" into her settings ("" takes it out). Nothing else in the file is touched.
set_cfg() {
  node -e '
    const fs = require("fs"), [file, value] = process.argv.slice(1);
    let c = {}; try { c = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
    if (value) c.localLora = value; else delete c.localLora;
    fs.writeFileSync(file, JSON.stringify(c, null, 2) + "\n");
  ' "$CFG" "$1"
}
# kind FILE: what a .gguf file is. Prints "adapter qwen35", "model llama", or nothing if it can't tell.
kind() {
  node -e '
    const fs = require("fs"), fd = fs.openSync(process.argv[1], "r"), b = Buffer.alloc(1 << 16);
    const n = fs.readSync(fd, b, 0, b.length, 0); if (b.toString("latin1", 0, 4) !== "GGUF") process.exit(0);
    const str = key => { const i = b.indexOf(key); if (i < 0 || i + key.length + 12 > n || b.readUInt32LE(i + key.length) !== 8) return "";
      const len = Number(b.readBigUInt64LE(i + key.length + 4)); return b.toString("utf8", i + key.length + 12, i + key.length + 12 + Math.min(len, 64)); };
    console.log((str("general.type") === "adapter" ? "adapter" : "model") + " " + str("general.architecture"));
  ' "$1" 2>/dev/null
}

if [ "$1" = "off" ]; then
  set_cfg ""
  echo "Her trained voice is off. Restart her so it takes effect:  robot-stop; robot"
  exit 0
fi

FILE="$1"
if [ -z "$FILE" ]; then
  FILE="$(ls -t "$HOME"/storage/shared/Download/*.gguf "$MODELS"/*.gguf 2>/dev/null | grep -i 'lora\|adapter' | head -1)"
  [ -n "$FILE" ] || { echo "No adapter file found. Put the .gguf from the training notebook in Download (its name has \"lora\" in it), then run robot-voice again."; exit 1; }
fi
FILE="${FILE/#\~/$HOME}"
[ -f "$FILE" ] || { echo "There's no file at $FILE"; exit 1; }

set -- $(kind "$FILE"); WHAT="$1"; ARCH="$2"
if [ "$WHAT" != "adapter" ]; then
  echo "$(basename "$FILE") is ${WHAT:+a whole brain model, }not a voice adapter. The adapter is the small file the training notebook downloads at the end."
  exit 1
fi

# What she runs now (the brain file the loop last started), to compare.
NOW="$(cat "$DIR/data/.brain-model" 2>/dev/null)"
if [ -f "$NOW" ]; then
  set -- $(kind "$NOW"); HAVE="$2"
  if [ -n "$ARCH" ] && [ -n "$HAVE" ] && [ "$ARCH" != "$HAVE" ]; then
    echo "This adapter was trained for a different kind of brain ($ARCH) than the one she runs ($HAVE: $(basename "$NOW"))."
    echo "It can't be used with this one. Train it again with BASE set to her model, or switch her model first."
    exit 1
  fi
fi

# Keep it with her brain files: Android's shared storage is slow, and Download gets cleaned out.
case "$FILE" in "$MODELS"/*) ;; *) cp "$FILE" "$MODELS/" && FILE="$MODELS/$(basename "$FILE")" || { echo "Couldn't copy it into $MODELS"; exit 1; } ;; esac
case "$(basename "$FILE")" in *[Ll][Oo][Rr][Aa]*|*adapter*) ;; *) mv "$FILE" "${FILE%.gguf}-lora.gguf" && FILE="${FILE%.gguf}-lora.gguf" ;; esac   # (the name is how the brain loop tells it from a model)
set_cfg "$FILE"
echo "Her trained voice is set: $(basename "$FILE") ($(( $(stat -c %s "$FILE") / 1048576 )) MB${ARCH:+, for $ARCH})."
echo "Restart her so it takes effect:  robot-stop; robot"
echo "Then robot-doctor says whether her brain started with it. To take it off:  robot-voice off"
