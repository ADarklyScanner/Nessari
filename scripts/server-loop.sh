#!/data/data/com.termux/files/usr/bin/bash
# Keeps her brain server alive: if it ever crashes, it starts again 2 seconds later.
DIR="$HOME/robot"
LOG="$DIR/data/logs/server.log"
while true; do
  # (a log over 5 MB is set aside as server.log.1, one previous kept; the server's output is reopened on the fresh file each start)
  [ -n "$(find "$LOG" -size +5M 2>/dev/null)" ] && mv -f "$LOG" "$LOG.1"
  node "$DIR/server.js" >> "$LOG" 2>&1
  echo "$(date) server stopped (code $?), restarting" >> "$LOG"
  [ -f "$DIR/data/.stopping" ] && break
  sleep 2
done
