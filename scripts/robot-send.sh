#!/data/data/com.termux/files/usr/bin/bash
# robot-send: put a log in her (private) repo, on its own branch "phone-logs", where it can be read without copying
# it off the phone. Her code's branch is never touched, so robot-update doesn't see these.
#   robot-send            a fresh check-up (robot-doctor), sent
#   robot-send FILE       that file, sent (robot-go sends its own log this way)
# Before anything leaves the phone, whole keys and tokens are blanked out (the check-up only shows their ends anyway).
# It uses the GitHub login robot-update already has; if that login can only read, it says so and keeps the file here.
SRC="$HOME/darkly-robot"; DIR="$HOME/robot"
URL=$(git -C "$SRC" remote get-url origin 2>/dev/null)
[ -n "$URL" ] || { echo "robot-send: I can't find her repo's address (run robot-update once first)."; exit 1; }
STAMP=$(date +%Y-%m-%d_%H-%M-%S)

if [ -n "$1" ]; then IN="$1"; KIND=$(basename "$1" .log)
else IN="$DIR/data/logs/robot-doctor.log"; KIND=robot-doctor; echo "Running her check-up (a few minutes at most)..."
  # shown as it goes, so a slow step is visible; and never more than 6 minutes: whatever it found by then is sent
  timeout 360 bash "$DIR/robot-doctor.sh" 2>&1 | tee "$IN"
  [ "${PIPESTATUS[0]}" = 124 ] && { echo "(the check-up took too long and was cut off here; sending what it found)" | tee -a "$IN"; }
fi
[ -s "$IN" ] || { echo "robot-send: $IN is empty or missing."; exit 1; }

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
# the branch as it is now (if there is one), or a new branch with nothing else on it
if git clone -q --depth 1 -b phone-logs "$URL" "$WORK/logs" 2>/dev/null; then :
else git init -q "$WORK/logs" && git -C "$WORK/logs" checkout -q --orphan phone-logs && git -C "$WORK/logs" remote add origin "$URL"; fi
cd "$WORK/logs" || exit 1
# blank out whole secrets: API keys, GitHub tokens, Google keys, bearer tokens
sed -E 's/(sk-ant-[A-Za-z0-9_-]{6})[A-Za-z0-9_-]{12,}/\1[hidden]/g; s/(gh[pousr]_|github_pat_)[A-Za-z0-9_]{12,}/\1[hidden]/g; s/AIza[0-9A-Za-z_-]{20,}/AIza[hidden]/g; s/AQ\.[0-9A-Za-z_.-]{20,}/AQ.[hidden]/g; s/([Bb]earer )[A-Za-z0-9._-]{16,}/\1[hidden]/g; s#(https?://)[^/@ ]+:[^/@ ]+@#\1[hidden]@#g' "$IN" > "$KIND-$STAMP.log"
cp -f "$KIND-$STAMP.log" "latest-$KIND.log"
ls -1t *-20*.log 2>/dev/null | tail -n +31 | xargs -r rm -f            # (the last 30 kept; git keeps the rest)
printf "# Logs from Nessari's phone\n\nSent by robot-send and robot-go. Newest: latest-robot-go.log and latest-robot-doctor.log.\nKeys and tokens are blanked out before they're sent.\n" > README.md
git add -A
git -c user.name="Nessari's phone" -c user.email="nessari@phone.local" commit -q -m "$KIND $STAMP" || { echo "Nothing new to send."; exit 0; }
if git push -q origin phone-logs 2>"$WORK/err"; then
  echo "Sent: $KIND-$STAMP.log is in her repo (branch phone-logs). You can just say it's sent."
else
  echo "Couldn't send it: $(tail -1 "$WORK/err" | sed 's#//[^@]*@#//#')"
  echo "  (The phone's GitHub login may only be allowed to read. Give its token 'Contents: read and write' on Nessari, or send the file by hand: termux-share -a send $IN)"
  exit 1
fi
