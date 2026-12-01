#!/data/data/com.termux/files/usr/bin/bash
# Give the whole phone to the robot: turn off the apps she doesn't need, stop Android
# from killing her brain, keep the screen on while charging, drop animations.
# Nothing is deleted. Everything is undone with: robot-undedicate
#
# Uses Android's own Wireless debugging, run from inside Termux (no computer, no root).
DIR="$HOME/robot"
LIST="$DIR/data/.disabled-packages"

FIXED=127.0.0.1:5555
# Finds her phone controls and connects (see adb-find.js): prints the address it is connected to.
# Ends with 2 when Wireless debugging is on but not paired with this Termux, 1 when there is nothing to connect to.
FIND() { node "$DIR/adb-find.js" "$@" 2>/dev/null; }
alive() { [ -n "$S" ] && [ "$(adb -s "$S" shell echo ok 2>/dev/null | tr -d '\r')" = "ok" ]; }
num() { case "$1" in ''|*[!0-9]*) return 1;; *) return 0;; esac; }

# Set up before? Then no typing: a connection that's still up, the fixed local port, or Wireless debugging switched
# on from here and its port found. (Pairing lasts. It's only the connection that Android drops.)
S=$(FIND --no-fixed); FOUND=$?
if alive; then echo "Connected to her own phone controls: no pairing needed."
elif [ ! -t 0 ]; then echo "Not connected to her phone controls. Run robot-dedicate by hand once."; exit 1
else
  adb kill-server >/dev/null 2>&1               # (clears half-dead leftovers before pairing)
  if [ "$FOUND" = 2 ]; then
    echo "Wireless debugging is on, but she isn't paired with it yet. Pairing takes one code:"
    echo " 1. Settings > Developer options > Wireless debugging > \"Pair device with pairing code\"."
    echo "    Use split screen so Termux stays visible: the code stops working when its box closes."
  else
    echo "One-time pairing (the phone connects to itself):"
    echo " 1. Settings > About phone > Software information > tap \"Build number\" 7 times."
    echo " 2. Settings > Developer options > turn on \"Wireless debugging\" (needs Wi-Fi or the hotspot), tap it."
    echo " 3. Tap \"Pair device with pairing code\". Use split screen so Termux stays visible:"
    echo "    the code stops working when its box closes."
  fi
  # The two numbers in the pairing box. Anything that isn't a number is asked for again, so a slip can't waste the code.
  PAIRED=""
  for TRY in 1 2 3; do
    PC=""; PP=""
    until num "$PC" && [ ${#PC} = 6 ]; do read -rp "The 6-digit pairing code in that box: " PC || exit 1; done
    until num "$PP"; do read -rp "The port in that box (the number after the colon): " PP || exit 1; done
    # adb often prints "protocol fault ... Success" here even when pairing worked, so what counts is whether she can connect.
    adb pair "localhost:$PP" "$PC" 2>&1 | grep -i "paired" || true
    S=$(FIND --no-fixed --no-wifi --wait 6)
    if alive; then PAIRED=1; break; fi
    echo "That didn't pair (a wrong number, or the box had closed). The box shows a new code each time it's opened."
  done
  if [ -z "$PAIRED" ]; then
    # Last resort, the old way: the port on the main Wireless debugging screen, typed in.
    echo "She couldn't find the port by herself. Close the pairing box. On the main Wireless debugging screen,"
    echo "look at 'IP address & Port'."
    CP=""; until num "$CP"; do read -rp "The number after the colon there: " CP || exit 1; done
    adb connect "localhost:$CP" >/dev/null 2>&1; sleep 1; S="localhost:$CP"
    if ! alive; then
      echo
      echo "Not connected. Check Wireless debugging > 'Paired devices':"
      echo " - If something is listed there, the port was wrong: run robot-dedicate again."
      echo " - If nothing is listed, pairing didn't take: run robot-dedicate again with the code box kept open."
      exit 1
    fi
  fi
  echo "Paired and connected."
fi
A() { adb -s "$S" shell "$@" 2>/dev/null; }      # (one named connection: with two, a plain "adb shell" refuses to pick)

echo "== Letting her reconnect to her own phone controls by herself =="
# Termux may switch Wireless debugging on (after a restart) without you going into Settings
A pm grant com.termux android.permission.WRITE_SECURE_SETTINGS && echo "  ok: she can turn Wireless debugging on herself"

# A fixed local port that keeps working after Wireless debugging switches off or Wi-Fi drops. Switching to it
# restarts Android's control service, so the connection above goes away for a few seconds and is picked up again
# on the fixed port. (Run by hand, this gives the fixed port a fresh try even if it failed on this phone before.)
if [ "$S" != "$FIXED" ]; then
  if [ -t 0 ]; then N=$(FIND --retry-fixed --wait 20); else N=$(FIND --wait 20); fi
  [ -n "$N" ] && S=$N
fi
if [ "$S" = "$FIXED" ]; then echo "  ok: fixed local control port is on"
else echo "  (the fixed port didn't come up on this phone; she finds Wireless debugging's port by herself instead)"; fi

# The main debugging switch stays on. Without it Android shuts the whole control service down the moment Wi-Fi or
# the hotspot drops (that takes Wireless debugging with it), and the fixed port went down with it.
# Changing this switch also restarts the control service, which dropped the connection mid-way and ended this
# script with "Lost the connection" (v0.62). So: only when it isn't on already, and then wait for her controls
# to come back (the fixed port returns by itself; otherwise Wireless debugging's new port is found).
if [ "$(A settings get global adb_enabled | tr -d '\r')" != "1" ]; then
  A settings put global adb_enabled 1
  sleep 3
  if ! alive; then N=$(FIND --wait 30); [ -n "$N" ] && S=$N; fi
fi
[ "$(A settings get global adb_enabled | tr -d '\r')" = "1" ] && echo "  ok: her controls stay up when Wi-Fi or the hotspot drops"
# The fixed port across a restart too, on phones that allow it. (Read back, so this says what really happened.)
A setprop persist.adb.tcp.port 5555
if [ "$(A getprop persist.adb.tcp.port | tr -d '\r')" = "5555" ]; then echo "  ok: the fixed control port comes back by itself after a restart"
else echo "  (this phone clears the fixed port on a restart: after one she needs Wi-Fi or the hotspot for a moment to get it back)"; fi
if ! alive; then echo "Lost the connection to her phone controls, and couldn't get it back. Check Wi-Fi or the hotspot is on, then run robot-dedicate again (no pairing needed this time)."; exit 1; fi

echo "== Stopping Android from killing her brain =="
A device_config set_sync_disabled_for_tests persistent
A device_config put activity_manager max_phantom_processes 2147483647
A settings put global settings_enable_monitor_phantom_procs false
HASAPP=""; A pm path com.darkly.nessari | grep -q "package:" && HASAPP=1       # her own app (robot-app), if it's installed
for p in com.termux com.termux.api com.termux.boot com.android.chrome com.darkly.nessari; do
  A dumpsys deviceidle whitelist +$p >/dev/null
  A cmd appops set $p RUN_ANY_IN_BACKGROUND allow
done
# Lets Termux open her face on screen by itself after the phone boots
A appops set com.termux SYSTEM_ALERT_WINDOW allow

echo "== Screen and speed =="
A settings put global stay_on_while_plugged_in 7          # screen stays on while charging
# The battery saver caps the processor her brain runs on. A cap like that was seen on his S22 (every core group at
# 72 to 76% with the phone cool and no heat warning, her brain at half speed or less); whether the battery saver is
# what set it wasn't known when this was added. Either way it has no business being on: she lives on the charger.
A cmd power set-mode 0 >/dev/null
A settings put global window_animation_scale 0
A settings put global transition_animation_scale 0
A settings put global animator_duration_scale 0

echo "== Turning off what isn't hers (frees RAM, CPU and battery) =="
# It's her phone: what came with it and isn't part of her gets switched off. Switched off, not removed: the app
# is still on the phone, doesn't run, doesn't show, and robot-undedicate switches every one back on.
# Left on, on purpose, because she uses them or you need them to look after her: Termux and its add-ons, her own
# app, Chrome (her face if her app is ever missing, and her link to the body board), Android System WebView (draws
# her page), Google's speech and voice services, Google Play services, the keyboard, the home screen, Settings,
# Files, Gallery, Camera and Expert RAW (her pictures, and his manual and RAW shots), the Play Store (keeps WebView and the voices up to date), F-Droid
# (keeps Termux up to date), the phone and emergency parts, and Android's software update.
# A name that isn't on this phone is skipped. Android refuses to switch off a few protected ones; those are skipped too.
PKGS="
com.facebook.katana com.facebook.appmanager com.facebook.services com.facebook.system
com.samsung.android.bixby.agent com.samsung.android.bixby.wakeup com.samsung.android.bixbyvision.framework
com.samsung.android.visionintelligence com.samsung.android.app.spage com.samsung.android.arzone
com.samsung.android.aremoji com.samsung.android.aremojieditor com.samsung.android.kidsinstaller
com.samsung.android.game.gamehome com.samsung.android.spay com.samsung.android.samsungpass
com.sec.android.app.shealth com.samsung.android.tvplus com.samsung.android.app.tips
com.samsung.android.voc com.samsung.android.app.notes com.samsung.android.email.provider
com.sec.android.app.sbrowser com.sec.android.easyMover com.samsung.android.app.cocktailbarservice
com.samsung.android.mobileservice com.samsung.android.stickercenter com.samsung.android.da.daagent
com.samsung.android.app.sharelive com.samsung.android.smartswitchassistant com.samsung.android.dynamiclock
com.samsung.android.app.watchmanagerstub com.samsung.android.forest com.samsung.android.calendar
com.samsung.android.app.reminder com.samsung.android.oneconnect com.samsung.android.mdx
com.microsoft.skydrive com.microsoft.office.officehubrow com.microsoft.appmanager com.linkedin.android
com.netflix.mediaclient com.netflix.partner.activation com.spotify.music
com.google.android.apps.youtube.music com.google.android.youtube com.google.android.videos
com.google.android.gm com.google.android.apps.maps com.google.android.apps.photos
com.google.android.apps.tachyon com.google.android.apps.docs com.google.android.apps.messaging
com.google.android.apps.subscriptions.red com.google.android.feedback com.google.android.projection.gearhead
"
# More of Samsung's own: the rest of Bixby, routines, stores and themes, the cloud and account extras, sharing
# and "find my" services, edge panels, stickers and AR, diagnostics and push, and the everyday apps she replaces
# (clock, calculator, weather, voice recorder, video player, contacts, messages).
PKGS="$PKGS
com.samsung.android.bixby.service com.samsung.android.app.settings.bixby com.samsung.systemui.bixby2
com.samsung.android.app.routines com.samsung.android.smartsuggestions com.samsung.android.rubin.app
com.sec.android.app.samsungapps com.samsung.android.themestore com.samsung.android.themecenter
com.samsung.android.app.dressroom com.samsung.android.app.galaxyfinder
com.samsung.android.scloud com.samsung.android.samsungpassautofill com.samsung.android.spayfw
com.samsung.android.fmm com.samsung.android.app.find com.samsung.android.ipsgeofence
com.samsung.android.beaconmanager com.samsung.android.easysetup com.samsung.android.mdecservice
com.samsung.android.mdx.quickboard com.samsung.android.aware.service com.samsung.android.privateshare
com.samsung.android.app.simplesharing com.samsung.android.allshare.service.mediashare
com.samsung.android.allshare.service.fileshare com.samsung.android.service.stplatform
com.samsung.android.app.taskedge com.samsung.android.app.clipboardedge com.samsung.android.app.appsedge
com.samsung.android.service.peoplestripe com.samsung.android.ardrawing com.samsung.android.livestickers
com.sec.android.mimage.avatarstickers com.samsung.android.singletake.service
com.samsung.android.game.gametools com.sec.android.app.kidshome com.samsung.android.app.parentalcare
com.samsung.android.mateagent com.samsung.android.app.social com.samsung.android.net.wifi.wifiguider
com.samsung.android.svoiceime com.samsung.android.dqagent com.sec.android.diagmonagent
com.samsung.android.bbc.bbcagent com.samsung.android.knox.analytics.uploader com.samsung.knox.securefolder
com.sec.spp.push com.samsung.android.sm.devicesecurity com.samsung.android.app.omcagent
com.sec.android.easyMover.Agent com.aura.oobe.samsung
com.sec.android.app.clockpackage com.sec.android.app.popupcalculator com.sec.android.daemonapp
com.sec.android.app.voicenote com.samsung.android.video com.samsung.android.app.contacts
com.samsung.android.messaging
"
# More of Google's, Android's leftovers, and other makers' preloads.
PKGS="$PKGS
com.google.android.apps.wellbeing com.google.ar.core com.google.android.apps.nbu.files
com.google.android.calendar com.google.android.keep com.google.android.apps.walletnfcrel
com.google.android.apps.chromecast.app com.google.android.apps.bard com.google.android.apps.magazines
com.google.android.apps.books com.google.android.apps.podcasts com.google.android.music
com.google.android.partnersetup com.google.android.printservice.recommendation
com.android.hotwordenrollment.okgoogle com.android.hotwordenrollment.xgoogle
com.android.dreams.basic com.android.dreams.phototable com.android.wallpaper.livepicker com.android.egg
com.android.bookmarkprovider com.android.providers.partnerbookmarks com.android.bips com.android.stk com.android.stk2
com.microsoft.office.outlook com.skype.raider com.amazon.mShop.android.shopping com.amazon.appmanager
"
# Never switched off, whatever the lists above say (2026-12-01): he still needs Samsung's Camera (Pro mode's manual
# controls) and Expert RAW, because other camera apps are held back on this phone. So the camera apps, the services
# they work through, Single Take (one of the camera's own modes) and the Galaxy Store (Expert RAW is updated
# there, and asks for it) stay on. Any of these an earlier robot-dedicate switched off is switched back on.
CAMERA_KEEP="com.sec.android.app.camera com.samsung.android.app.galaxyraw com.samsung.android.camerasdkservice
com.samsung.android.cameraxservice com.samsung.android.singletake.service com.sec.android.app.samsungapps"
for k in $CAMERA_KEEP; do PKGS=$(echo "$PKGS" | tr ' ' '\n' | grep -vx "$k" | tr '\n' ' '); done
if [ -f "$LIST" ]; then
  for k in $CAMERA_KEEP; do
    if grep -qx "$k" "$LIST"; then A pm enable "$k" >/dev/null && echo "  back on: $k (her camera needs it)"; sed -i "/^${k//./\\.}\$/d" "$LIST"; fi
  done
fi
# The Google app goes too once she has her own app. (Without it she lives in Chrome, which hears through it.)
[ -n "$HASAPP" ] && PKGS="$PKGS com.google.android.googlequicksearchbox"
: > "$LIST.new"
N=0
WAS=$(A pm list packages -d | tr -d '\r'); OFF=0
ON=$(A pm list packages -e | tr -d '\r')                   # (asked once, not once per name)
for p in $PKGS; do
  echo "$WAS" | grep -qx "package:$p" && OFF=$((OFF+1))
  if echo "$ON" | grep -qx "package:$p"; then
    if A pm disable-user --user 0 "$p" | grep -q "disabled"; then echo "$p" >> "$LIST.new"; N=$((N+1)); echo "  off: $p"; fi
  fi
done
cat "$LIST.new" >> "$LIST" 2>/dev/null; sort -u "$LIST" -o "$LIST"; rm -f "$LIST.new"
A am kill-all

FREE=$(awk '/MemAvailable/ {printf "%d", $2/1024}' /proc/meminfo)
echo
echo "Done. Turned off $N apps ($OFF were already off from before). Free RAM now: ${FREE} MB."
echo "Her own app, Termux, Chrome, Settings, Files, Gallery, Camera, the Play Store, Play services and the home screen were left on."
echo "Restart her with: robot-stop && robot   (she re-picks the biggest brain that fits)"
