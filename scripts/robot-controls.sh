#!/data/data/com.termux/files/usr/bin/bash
# robot-controls: are her phone controls (open apps, tap, switches) up right now? One line, and what to do if not.
DIR="$HOME/robot"
S=$(timeout 30 node "$DIR/adb-find.js" 2>/dev/null); RC=$?
if [ -n "$S" ]; then
  [ "$S" = "127.0.0.1:5555" ] && echo -e "\e[32m✔\e[0m Her phone controls are on (her fixed port)." || echo -e "\e[32m✔\e[0m Her phone controls are on (Wireless debugging, port ${S##*:})."
elif [ "$RC" = 2 ]; then
  echo -e "\e[31m✘\e[0m Her phone controls are off: Wireless debugging is on, but she isn't paired with it. Run robot-dedicate (one code to type)."; exit 1
else
  echo -e "\e[31m✘\e[0m Her phone controls are off. Turn on Wi-Fi or the hotspot for a moment and run robot-controls again. Still off: run robot-dedicate."; exit 1
fi
