#!/data/data/com.termux/files/usr/bin/bash
# Her Update button (v2.10). "check" says whether GitHub has newer code: new | current | offline.
# With nothing after it: robot-update, then robot-app if this update brought a newer app.
# The braces make bash read it all first, because updating replaces this very file.
{
DIR="$HOME/robot"; SRC="$HOME/darkly-robot"
if [ "$1" = "check" ]; then
  [ -d "$SRC/.git" ] || { echo new; exit 0; }          # (installed from a zip: just update)
  THERE=$(GIT_TERMINAL_PROMPT=0 timeout 20 git -C "$SRC" ls-remote origin refs/heads/main 2>/dev/null | cut -f1)
  if [ -z "$THERE" ]; then echo offline
  elif [ "$THERE" = "$(git -C "$SRC" rev-parse HEAD 2>/dev/null)" ]; then echo current
  else echo new; fi
  exit 0
fi
bash "$DIR/robot-update.sh"
WANT=$(cat "$DIR/app/version" 2>/dev/null); HAS=$(cat "$DIR/data/.app-version" 2>/dev/null)
[ -f "$DIR/data/.app" ] && [ -n "$WANT" ] && [ "$WANT" != "$HAS" ] && bash "$DIR/robot-app.sh"
exit 0
}
