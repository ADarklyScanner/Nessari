#!/bin/bash
# Builds her Android app (unsigned) into app/nessari-unsigned.apk. Run on a computer, not on the phone:
# the phone only signs and installs it (see scripts/robot-app.sh). Needs a JDK plus three things from the
# Android SDK, given by environment variables:
#   ANDROID_JAR  android.jar for API 33       AAPT2  the aapt2 program       D8_CP  classpath holding d8 (com.android.tools.r8.D8)
#   OLD_D8=1     if that d8 is older than 2.0
set -e
cd "$(dirname "$0")"
: "${ANDROID_JAR:?set ANDROID_JAR}" "${AAPT2:?set AAPT2}" "${D8_CP:?set D8_CP}"
OUT=$(mktemp -d)
mkdir -p "$OUT/classes" "$OUT/dex"
javac -nowarn -source 8 -target 8 -bootclasspath "$ANDROID_JAR" -d "$OUT/classes" src/com/darkly/nessari/*.java 2>&1 | grep -v "JAVA_TOOL_OPTIONS\|bootstrap class path\|obsolete\|To suppress\|deprecat\|warnings$" || true
if [ -n "$OLD_D8" ]; then      # an old d8 (before 2.0) needs the classes tidied first; asm comes with it on D8_CP
  javac -nowarn -cp "$D8_CP" -d "$OUT/tools" tools/StripParams.java 2>&1 | grep -v JAVA_TOOL_OPTIONS || true
  java -cp "$D8_CP:$OUT/tools" StripParams $(find "$OUT/classes" -name '*.class') 2>&1 | grep -v JAVA_TOOL_OPTIONS || true
fi
java -cp "$D8_CP" com.android.tools.r8.D8 --release --min-api 26 --lib "$ANDROID_JAR" --output "$OUT/dex" $(find "$OUT/classes" -name '*.class') 2>&1 | grep -v JAVA_TOOL_OPTIONS || true
"$AAPT2" compile --dir res -o "$OUT/res.zip"
"$AAPT2" link -o "$OUT/base.apk" -I "$ANDROID_JAR" --manifest AndroidManifest.xml "$OUT/res.zip"
python3 pack.py "$OUT/base.apk" "$OUT/dex/classes.dex" nessari-unsigned.apk
rm -rf "$OUT"
ls -l nessari-unsigned.apk
