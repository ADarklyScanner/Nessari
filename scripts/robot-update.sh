#!/data/data/com.termux/files/usr/bin/bash
# Get the newest robot code from GitHub and restart her. Keeps her memory, body, personality and chat.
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

if got "$NEW" main; then :
elif got "$OLD" robot; then
  echo "(Couldn't read the Nessari repo, so this came from darkly-agent's robot branch, which isn't updated any more."
  echo " Give the phone's GitHub token access to ADarklyScanner/Nessari.)"
else
  echo "Couldn't reach GitHub. Is the internet on?"; exit 1
fi
bash "$SRC/install.sh" --quick && robot-stop; robot
exit
}
