#!/data/data/com.termux/files/usr/bin/bash
# Her natural voice (Piper): installs what it needs and downloads women's voices into ~/models/piper.
#   robot-piper            the programs, and five voices (about 320 MB)
#   robot-piper all        three more
#   robot-piper NAME       one voice by its Piper name, e.g. en_US-amy-medium (any of rhasspy/piper-voices)
# Safe to run again: anything already there is kept. Nessari uses it as soon as a voice is in (Settings > Voice and
# hearing chooses which, or puts everyone back on the phone's voices).
DIR="$HOME/models/piper"; mkdir -p "$DIR"
BASE="https://huggingface.co/rhasspy/piper-voices/resolve/main"
DEFAULT="en_US-lessac-medium en_US-hfc_female-medium en_US-kristin-medium en_GB-jenny_dioco-medium en_GB-cori-medium"
MORE="en_US-amy-medium en_GB-alba-medium en_US-ljspeech-medium"

echo "== The programs (Python, onnxruntime, espeak) =="
export DEBIAN_FRONTEND=noninteractive
pkg install -y -o Dpkg::Options::=--force-confold python python-numpy python-onnxruntime espeak >/dev/null 2>&1 \
  || pkg install -y python python-numpy python-onnxruntime espeak \
  || { echo "Couldn't install them. Is the internet on? Try: pkg update, then robot-piper again."; exit 1; }
command -v espeak-ng >/dev/null || { echo "espeak-ng isn't there after installing espeak. Try: pkg reinstall espeak"; exit 1; }
python -c "import onnxruntime, numpy" 2>/dev/null || { echo "Python can't load onnxruntime. Try: pkg reinstall python-onnxruntime"; exit 1; }

case "$1" in
  "") WANT="$DEFAULT" ;;
  all) WANT="$DEFAULT $MORE" ;;
  *) WANT="$*" ;;
esac
path_of() { # en_US-lessac-medium -> en/en_US/lessac/medium/en_US-lessac-medium
  local n="$1" lc="${1%%-*}" rest="${1#*-}"; local speaker="${rest%-*}" q="${rest##*-}"
  echo "${lc%%_*}/$lc/$speaker/$q/$n"
}
echo "== Voices, into $DIR =="
for v in $WANT; do
  if [ -s "$DIR/$v.onnx" ] && [ -s "$DIR/$v.onnx.json" ]; then echo "  already have $v"; continue; fi
  p=$(path_of "$v"); echo "  $v ..."
  curl -fsSL "$BASE/$p.onnx.json" -o "$DIR/$v.onnx.json.part" && curl -fL -C - "$BASE/$p.onnx" -o "$DIR/$v.onnx.part" --progress-bar \
    && mv "$DIR/$v.onnx.part" "$DIR/$v.onnx" && mv "$DIR/$v.onnx.json.part" "$DIR/$v.onnx.json" \
    || { echo "  couldn't get $v (check the name, or the internet)"; rm -f "$DIR/$v.onnx.json.part"; }
done

echo "== A test =="
SRC="$HOME/robot/piper_tts.py"; [ -f "$SRC" ] || SRC="$(dirname "$0")/piper_tts.py"
if PIPER_VOICES="$DIR" python "$SRC" --say "Hello. This is my new voice." > "$DIR/.test.wav" 2>"$DIR/.test.err" && [ -s "$DIR/.test.wav" ]; then
  echo "  made a test sentence: $(ls -la "$DIR/.test.wav" | awk '{print $5}') bytes"
  command -v termux-media-player >/dev/null && termux-media-player play "$DIR/.test.wav" >/dev/null 2>&1
else echo "  the test failed:"; tail -3 "$DIR/.test.err"; exit 1; fi

echo
echo "Done: $(ls "$DIR"/*.onnx 2>/dev/null | wc -l) natural voices. Nessari speaks with one from now on (Settings > Voice and hearing to pick)."
