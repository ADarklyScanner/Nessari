#!/data/data/com.termux/files/usr/bin/bash
# Start the robot: offline brain (biggest model that fits in RAM) + server + face.
DIR="$HOME/robot"
LOGS="$DIR/data/logs"
mkdir -p "$LOGS"
termux-wake-lock 2>/dev/null || true

# ---------- offline brain + offline hearing (see brain.sh; the server also restarts them if they stop) ----------
rm -f "$DIR/data/.stopping"
bash "$DIR/brain.sh" --boot

# ---------- phone controls: reconnect quietly in the background (see phone.js) ----------
# Right after the phone starts, Wi-Fi often isn't up yet, and one try gave up for good. Four tries over three minutes;
# the first that works ends it. (Not more: on a network Android hasn't been told to trust, each try shows its
# "Allow wireless debugging on this network?" box.)
# adb-find.js does each try: the fixed port, then Wireless debugging (switched on, its port found), then onto the fixed port.
( for WAIT in 5 25 60 90; do
    node "$DIR/adb-find.js" && break
    sleep "$WAIT"
  done ) >/dev/null 2>&1 &

# ---------- server + face ----------
rm -f "$DIR/data/.stopping"
if pgrep -f "node $DIR/server.js" >/dev/null; then
  echo "Brain server already running."
else
  # runs inside a loop that restarts it if it ever crashes
  # (a log over 5 MB is set aside as server.log.1, one previous kept, so the live one stays small)
  [ -n "$(find "$LOGS/server.log" -size +5M 2>/dev/null)" ] && mv -f "$LOGS/server.log" "$LOGS/server.log.1"
  nohup bash "$DIR/server-loop.sh" >> "$LOGS/server.log" 2>&1 &
  sleep 2
fi
# Open her face: in her own app if it's installed (robot-app), otherwise in Chrome. A fresh Galaxy defaults to
# Samsung Internet, which doesn't have the speech and Bluetooth features she needs, so Chrome is named.
opened=""
[ "$1" = "--from-app" ] && opened=app                 # her app started us and is already showing
if [ -z "$opened" ] && [ -f "$DIR/data/.app" ]; then
  out=$(am start -n com.darkly.nessari/.MainActivity 2>&1)
  echo "$out" | grep -qi "error\|exception\|does not exist" || opened=app
fi
[ -n "$opened" ] || am start -n com.android.chrome/com.google.android.apps.chrome.Main -a android.intent.action.VIEW -d "http://127.0.0.1:3000" >/dev/null 2>&1 \
  || termux-open-url "http://127.0.0.1:3000" 2>/dev/null \
  || am start -a android.intent.action.VIEW -d "http://127.0.0.1:3000" >/dev/null 2>&1
echo "She's up. Face: http://127.0.0.1:3000"
