#!/data/data/com.termux/files/usr/bin/bash
# Undo robot-dedicate: turn every app back on and restore normal settings.
LIST="$HOME/robot/data/.disabled-packages"
S=$(node "$HOME/robot/adb-find.js" --no-fixed 2>/dev/null)
[ -n "$S" ] || { echo "Can't reach the phone's controls. Turn on Wi-Fi or the hotspot and Wireless debugging, then run robot-undedicate again."; exit 1; }
A() { adb -s "$S" shell "$@" 2>/dev/null; }
if [ -f "$LIST" ]; then
  while read -r p; do [ -n "$p" ] && A pm enable "$p" >/dev/null && echo "  on: $p"; done < "$LIST"
  rm -f "$LIST"
fi
A settings put global stay_on_while_plugged_in 0
A settings put global window_animation_scale 1
A settings put global transition_animation_scale 1
A settings put global animator_duration_scale 1
A device_config set_sync_disabled_for_tests none
A settings put global settings_enable_monitor_phantom_procs true
A setprop persist.adb.tcp.port ""
echo "Phone is back to normal."
