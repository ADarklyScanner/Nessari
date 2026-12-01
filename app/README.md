# Nessari's Android app

A full-screen WebView onto her page (`http://127.0.0.1:3000`, served by her server, which runs inside this app since 2.0, or in Termux), plus a bridge (`window.NessariApp`) that gives the page the phone's own speech recognizer and voice, Android's permissions, the lock screen and the backlight. The page's side of the bridge is `public/native.js`.

- `src/com/darkly/nessari/MainActivity.java`: the window, the permissions, the bridge.
- `src/com/darkly/nessari/KeepAlive.java`: the foreground service that keeps her running with the screen off.
- `src/com/darkly/nessari/BrainHost.java`: runs her offline brain (llama-server) as a child of this app, so Android gives it the fast cores while she is on the screen. Her server (`brainhost.js`) says what to run; the brain program itself is not in this repository's app file: `robot-app` packs the phone's own into the app (`scripts/apk-brain.js`) before signing, and her hearing program with it. Plain Java, so it is tested on a computer against the real server and brain program. The same class runs her offline hearing (whisper-server, `hearhost.js` on the server side): one of them per program, differing only in a name and the program file.
- `src/com/darkly/nessari/ServerHost.java` (app 2.0, Nessari v2.06): runs her server itself, so Android closing Termux no longer takes it along. `robot-app` packs Termux's node (`libnode.so`, its libraries renamed to `lib….so` where they carry a version) and a zip of her code (`libnessari-code.so`); this unpacks the code into the app's storage and keeps `node apphost.js` running. Plain Java too: `tests/inapp-phone.test.mjs` runs it on a computer with Termux's side (`robot-hand.js`, `termux-helper.js`).
- `src/com/darkly/nessari/Tile.java` (app 2.1): the Quick Settings tile that brings her up. App 2.1 also offers her as a home screen (the HOME filter in the manifest) and gives the page the phone's apps (`apps`, `appIcon`, `openApp`, `appSettings`, `isHome`, `chooseHome`), used by `public/home.js`.
- `src/com/darkly/nessari/Pip.java` (app 2.2): the pop-up over other apps while she's working, and when she or Claude needs him (`busy.js` on the server says what). Since 2.4 it also shows her news (the evening recap) as a notification, and a needs-you pop-up has a box he ticks when he has done it (or "Done" on the notification, `Done.java`), which tells whoever asked. Needs "Appear on top" (`pipAllowed`, `allowPip`); without it, a notification.
- `src/com/darkly/nessari/TermuxNudge.java` (app 2.6): starts Termux's helper again (`scripts/termux-helper.js`, through Termux's run-a-command door) when her server is up in the app and the helper has stopped answering, at most every ten minutes, so her phone controls, Piper voice and Termux:API extras come back without anyone opening Termux. `KeepAlive.java`'s notification is one short line from `busy.js` (`line`): "Looking at the screen", "Waiting on you: …", "Listening". Her recognizers (`Listen.java`, `MainActivity.hear`) lean toward her name on Android 13 and newer. `Pip.java` sends the app's own version with each look (`&app=`), so the link's status says which app is really on the phone.
- `src/com/darkly/nessari/Listen.java` and `ListenTile.java` (app 2.3): "Ask Nessari", one spoken command over whatever app is in front (its own icon, a second Quick Settings tile, and the phone's assist button). `hands.js` on the server works out what it was; the flashlight, volume, battery, time, opening an app and calling back the last missed call (after his yes, every time) are done here; anything else is handed to her page (`NessariNative.say`).
- `build.sh`: builds `nessari-unsigned.apk` (needs a JDK, `android.jar` for API 33, `aapt2`, and `d8`). The build is repeatable: the same source gives the same file.
- `nessari-unsigned.apk`: the built app, unsigned. `robot-app` on the phone signs it (`scripts/apk-sign.js`, APK Signature Scheme v2, key made and kept on the phone) and installs it.

No signing key is, or should ever be, in this repository.

## Building it without the Android SDK

`build.sh` needs three things from the SDK. All three can be had from public repositories with nothing but `git`
(a shallow, sparse checkout of just these paths), which is how the app in this repository was built:

- `ANDROID_JAR`: `android-33/android.jar` from `Sable/android-platforms`
- `AAPT2`: `brut.apktool/apktool-lib/src/main/resources/prebuilt/linux/aapt2` from `iBotPeaches/Apktool`
- `D8_CP`: from `facebook/buck`, under `third-party/java/`: `d8/d8.jar`, `guava/guava-23.3-jre.jar`,
  `fastutil/fastutil-7.2.0.jar`, `gson/gson-2.8.2.jar`, `jopt-simple/jopt-simple-4.6.jar` and the `asm/asm*-7.1.jar`
  files, joined with `:`. That d8 is an old one, so set `OLD_D8=1`.

The check that the tools are right: building the unchanged source gives the same file, byte for byte.
