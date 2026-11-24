#!/data/data/com.termux/files/usr/bin/bash
# Install (or update) Nessari's own Android app, so she doesn't need Chrome.
#
# The app is a full-screen window onto her page that holds the microphone and camera permissions itself,
# keeps listening with the screen off, shows her face over the lock screen, and uses the phone's own voice
# and speech recognizer. It is published unsigned (the code is public, a signing key can't be); this signs
# it with a key made on this phone, then hands it to Android to install.
DIR="$HOME/robot"
IN="$DIR/app/nessari-unsigned.apk"
OUT="$DIR/data/Nessari.apk"
PKG=com.darkly.nessari
[ -f "$IN" ] || { echo "Her app isn't in this copy of her code yet. Run robot-update first."; exit 1; }

# Her offline brain runs inside her app (Android gives the fast cores to what's on the screen, and that's her).
# Android only lets an app run a program that came inside it, so the brain program this phone has is packed in
# here, before signing. If that can't be done the app is still installed, and her brain stays in Termux.
# Her offline hearing goes in the same way, for the same reason (in Termux each sentence took 12 seconds and more
# to turn into words). The one robot-hearing-setup built is used, as brain.sh does.
echo "1. Putting her brain, hearing and server into her app"
. "$DIR/brain-time.sh"
PROG="$(brain_program)"; WITH="$DIR/data/.Nessari-with-brain.apk"; NOTE="$DIR/data/.app-brain.json"; PACKED=""
WSRV="$(command -v whisper-server || true)"
[ -z "$WSRV" ] && [ -x "$HOME/whisper.cpp/build/bin/whisper-server" ] && WSRV="$HOME/whisper.cpp/build/bin/whisper-server"
HEAR=(); [ -n "$WSRV" ] && HEAR=(--hearing "$WSRV")
# And her server (v2.06): Termux's node and a copy of her code, so Android closing Termux no longer stops her.
NODE="$(command -v node || true)"; SRV=(); [ -n "$NODE" ] && SRV=(--server "$(readlink -f "$NODE")" --code "$DIR")
rm -f "$WITH" "$NOTE.new"
if [ -z "$PROG" ]; then
  echo "   No brain program on this phone yet (pkg install llama-cpp, or robot-brain-build). Her app goes in without one."
elif node "$DIR/apk-brain.js" "$IN" "$WITH" "$PROG" "${HEAR[@]}" "${SRV[@]}" --note "$NOTE.new" 2>&1 | sed 's/^/   /'; [ -s "$WITH" ]; then
  IN="$WITH"; PACKED=1
else
  echo "   Her app goes in without it, and her brain stays in Termux. (robot-brain-build makes a brain program that can be packed.)"
fi

echo "2. Signing her app with this phone's own key"
node "$DIR/apk-sign.js" "$IN" "$OUT" || exit 1
rm -f "$WITH"
[ -n "$PACKED" ] && mv -f "$NOTE.new" "$NOTE" || rm -f "$NOTE" "$NOTE.new"

# Let her app start her in Termux with one tap ("Wake her up"). Termux only takes commands from other apps
# when this is switched on, and then only from apps you have given the "run commands in Termux" permission.
mkdir -p "$HOME/.termux"; PROPS="$HOME/.termux/termux.properties"; touch "$PROPS"
if ! grep -q '^[[:space:]]*allow-external-apps[[:space:]]*=[[:space:]]*true' "$PROPS"; then
  sed -i '/^[[:space:]#]*allow-external-apps/d' "$PROPS"
  echo "allow-external-apps = true" >> "$PROPS"
  termux-reload-settings 2>/dev/null || true
  echo "   (Termux now accepts a \"start her\" from her app; the line added is in ~/.termux/termux.properties)"
fi
touch "$DIR/data/.app"                                  # "robot" opens her app from now on (and falls back to Chrome if it isn't there)

echo "3. Installing"
CTL=$(node "$DIR/adb-find.js" 2>/dev/null)             # her phone controls, however they're connected right now
ADB="adb -s $CTL"
if [ -n "$CTL" ]; then
  # Phone controls are connected: install it and switch on what she needs, with no tapping.
  RES=$($ADB install -r "$OUT" 2>&1)
  if echo "$RES" | grep -q Success; then
    for p in android.permission.RECORD_AUDIO android.permission.CAMERA android.permission.POST_NOTIFICATIONS com.termux.permission.RUN_COMMAND; do
      $ADB shell pm grant $PKG $p >/dev/null 2>&1
    done
    $ADB shell dumpsys deviceidle whitelist +$PKG >/dev/null 2>&1      # allowed to keep running with the screen off
    echo "   Installed, with microphone and camera switched on."
    cp -f "$DIR/app/version" "$DIR/data/.app-version" 2>/dev/null   # (robot-go reinstalls only when this copy of her brings a newer app)
    am start -n $PKG/.MainActivity >/dev/null 2>&1
    echo; echo "Done. She's in your apps as \"Nessari\". From now on \"robot\" opens her there instead of Chrome."
    [ -n "$PACKED" ] && echo "Her app now takes its own copy of her brain model if it doesn't have it yet (about a minute for a 2 GB one), then runs her brain and her hearing itself. robot-doctor says when it has."
    exit 0
  fi
  echo "   The quiet way didn't work ($(echo "$RES" | tail -1)). Trying Android's installer instead."
  if echo "$RES" | grep -q UPDATE_INCOMPATIBLE; then
    echo "   An older Nessari app signed with a different key is installed. Uninstall it (hold her icon > Uninstall), then run robot-app again."
    exit 1
  fi
fi

cp -f "$DIR/app/version" "$DIR/data/.app-version" 2>/dev/null   # (handed to Android's installer: counted as done, so robot-go doesn't ask every time)
cp "$OUT" /sdcard/Download/Nessari.apk 2>/dev/null && SAVED=1
termux-open "$OUT" 2>/dev/null || termux-open --content-type application/vnd.android.package-archive "$OUT" 2>/dev/null
cat <<MSG
   Android should now be asking whether to install Nessari. Tap Install.

   If it says something else:
   - "Termux isn't allowed to install unknown apps": tap Settings, switch on "Allow from this source", go back, tap Install.
   - "Blocked" by Auto Blocker (Samsung): Settings > Security and privacy > Auto Blocker > off, then run robot-app again.
     You can switch it back on afterwards.
   - A Play Protect warning about an unknown developer: tap "More details", then "Install anyway". (The developer is you.)
   - "App not installed": an older copy signed with a different key is in the way. Uninstall Nessari, run robot-app again.
MSG
[ -n "$SAVED" ] && echo "   Nothing appeared? Open the Files app > Downloads and tap Nessari.apk."
cat <<MSG

4. Open "Nessari" from your apps. The first time she asks for the microphone, camera and notifications:
   choose "While using the app" and "Allow". After that "robot" opens her there instead of Chrome.
MSG
