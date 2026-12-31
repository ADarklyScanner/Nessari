#!/data/data/com.termux/files/usr/bin/bash
touch "$HOME/robot/data/.stopping"          # tells the restart loops not to bring her back
# Her server inside her app (v2.06): what she saved there is copied back here first, then her app stops running
# her (its door for Termux stays open, for the next robot). Her app lets her brain and hearing go a minute later.
if node "$HOME/robot/robot-hand.js" info >/dev/null 2>&1; then
  node "$HOME/robot/robot-hand.js" snapshot >/dev/null 2>&1
  node "$HOME/robot/robot-hand.js" stop
fi
pkill -f "robot/termux-helper.js"
pkill -f "robot/server-loop.sh"
pkill -f "node $HOME/robot/server.js" && echo "Server stopped."
# By saved process number first, then by name: on some Termux versions the program's name isn't what you'd expect.
D="$HOME/robot/data"
pkill -f "robot/brain-loop.sh"
B=0
for f in "$D/.brain-loop-pid" "$D/.brain-pid"; do
  P="$(cat "$f" 2>/dev/null)"
  [ -n "$P" ] && cat "/proc/$P/cmdline" 2>/dev/null | tr '\0' ' ' | grep -q "brain-loop\|llama" && kill "$P" 2>/dev/null && B=1
  rm -f "$f"
done
pkill -f "llama-server .*--port 8080" && B=1
[ "$B" = 1 ] && echo "Offline brain stopped."
pkill -f "whisper-server .*--port 8081" && echo "Offline hearing stopped."
pkill -f "piper_tts.py" && echo "Natural voice stopped."          # (the server stops it too; this is for one left behind by a crash)
# (what her own app runs for her, her brain and her hearing, it stops itself once her server has been gone a minute)
[ -n "$(find "$D/.brain-host" "$D/.hearing-host" -mmin -2 2>/dev/null)" ] && echo "Her brain and hearing inside her app stop by themselves within a minute."
sleep 1
termux-wake-unlock 2>/dev/null || true
