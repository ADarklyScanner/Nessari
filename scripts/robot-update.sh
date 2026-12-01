#!/data/data/com.termux/files/usr/bin/bash
# Get the newest robot code from GitHub and restart her. Keeps her memory, body, personality and chat.
# robot-update <branch> switches to that branch and stays on it; robot-update main goes back.
# Her code lives in ADarklyScanner/Nessari (main). Until 2026-10-13 it was darkly-agent's robot branch,
# which is tried if Nessari can't be read (say, a token that only reaches darkly-agent).
# All of it is read before any of it runs: install.sh replaces this very file, and bash otherwise goes on
# reading the new one from where it was in the old (a one-off "syntax error near unexpected token" at the end).
{
SRC="$HOME/darkly-robot"
# Same owner and login as the address she was installed from, so a token in that address keeps working.
URL=$(git -C "$SRC" remote get-url origin 2>/dev/null)
BASE="${URL%/*}"; [ -n "$URL" ] && [ "$BASE" != "$URL" ] || BASE="https://github.com/ADarklyScanner"
NEW="$BASE/Nessari"; OLD="$BASE/darkly-agent"

got() { # repo branch
  if [ -d "$SRC/.git" ]; then
    git -C "$SRC" fetch --depth 1 "$1" "$2" && git -C "$SRC" reset --hard FETCH_HEAD && git -C "$SRC" remote set-url origin "$1"
  else
    rm -rf "$SRC" && git clone -b "$2" --depth 1 "$1" "$SRC"
  fi
}

# Which branch: main, unless he picked another one (robot-update <branch>; robot-update main goes back). The pick
# is kept in ~/.robot-branch, so robot-go and every later robot-update stay on it instead of putting main back.
BRF="$HOME/.robot-branch"
if [ -n "$1" ]; then
  if ! [[ "$1" =~ ^[A-Za-z0-9._/-]+$ ]]; then echo "That isn't a branch name: $1"; exit 1; fi
  if [ "$1" = main ]; then rm -f "$BRF"; else echo "$1" > "$BRF"; fi
fi
BR=$(head -1 "$BRF" 2>/dev/null | tr -d '[:space:]'); [[ "$BR" =~ ^[A-Za-z0-9._/-]+$ ]] || BR=main

if got "$NEW" "$BR"; then
  [ "$BR" = main ] || echo "(This is branch $BR, not main. robot-update main goes back to main.)"
elif [ "$BR" != main ] && got "$NEW" main; then
  echo "(Couldn't get branch $BR (it may have been merged), so this is main. robot-update main stops trying $BR.)"
elif got "$OLD" robot; then
  echo "(Couldn't read the Nessari repo, so this came from darkly-agent's robot branch, which isn't updated any more."
  echo " Give the phone's GitHub token access to ADarklyScanner/Nessari.)"
else
  echo "Couldn't reach GitHub. Is the internet on?"; exit 1
fi
bash "$SRC/install.sh" --quick && robot-stop; robot
# Her app isn't part of an update: say so when this copy brings a newer one than robot-app last put in.
# (robot-go installs it itself, so it isn't said there.)
WANT=$(cat "$HOME/robot/app/version" 2>/dev/null); HAS=$(cat "$HOME/robot/data/.app-version" 2>/dev/null)
if [ -z "$NESSARI_GO" ] && [ -f "$HOME/robot/data/.app" ] && [ -n "$WANT" ] && [ "$WANT" != "$HAS" ]; then
  echo; echo "Her app $WANT is new${HAS:+ (the one on the phone is $HAS)}. Put it in with: robot-app"
fi
exit
}
