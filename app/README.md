# Nessari's Android app

A full-screen WebView onto her page (`http://127.0.0.1:3000`, served by her server in Termux on the same phone), plus a bridge (`window.NessariApp`) that gives the page the phone's own speech recognizer and voice, Android's permissions, the lock screen and the backlight. The page's side of the bridge is `public/native.js`.

- `src/com/darkly/nessari/MainActivity.java`: the window, the permissions, the bridge.
- `src/com/darkly/nessari/KeepAlive.java`: the foreground service that keeps her running with the screen off.
- `build.sh`: builds `nessari-unsigned.apk` (needs a JDK, `android.jar` for API 33, `aapt2`, and `d8`). The build is repeatable: the same source gives the same file.
- `nessari-unsigned.apk`: the built app, unsigned. `robot-app` on the phone signs it (`scripts/apk-sign.js`, APK Signature Scheme v2, key made and kept on the phone) and installs it.

No signing key is, or should ever be, in this repository.
