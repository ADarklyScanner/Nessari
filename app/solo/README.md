# Nessari Solo

Her whole self in one Android app: server, offline brain, natural voice, hearing, eyes and text reader. No Termux.
It is `com.darkly.nessari.solo`, so it installs beside her first app (`com.darkly.nessari`) and shares nothing with it.

| | her first app | Nessari Solo |
|---|---|---|
| her page | 3000 | 3100 |
| door for Termux | 3001 | none |
| the phone's extras | 3002 (Termux) | 3102 (`PhoneHelper.java`) |
| offline brain | 8080 | 8180 |
| hearing | 8081 | 8181 (`VoiceHost.java`) |
| natural voice | 5590 | 5690 (`VoiceHost.java`) |

## How it is put together

- `src/…/SoloActivity.java`: her window, and handing her a file (Android's own picker, then a copy into `files/brain/models` or her library). The rest is her first app's `MainActivity`, with four methods that differ.
- `src/…/Solo.java`: starts everything, and the ports.
- `src/…/VoiceHost.java`: voice and hearing with sherpa-onnx, answering the way her Piper voice and whisper-server do, so her server needs nothing new. Plain Java: it runs on a computer with sherpa-onnx's Linux library.
- `src/…/PhoneHelper.java`: torch, vibration, volume, battery, notifications, location, gallery, done by the app. Phone controls (adb) and other apps' notifications need Termux, so she doesn't have them here.
- `/solo.js` and `/public/solo.js`: her server's and her page's side. Everywhere else they do nothing.
- The server is the same code as everywhere, started with `NESSARI_SOLO=1`.

**The voice** is Supertonic 3, one of the voices PocketPal has. Kokoro (PocketPal has that too) was tried and is about five times slower at the same quality setting, and with sherpa-onnx 2 it leaves out words it doesn't know, "Nessari" among them.

## Building and releasing

`node app/solo/build.mjs` fetches every piece, compiles, packs, and checks that every library each program needs is in the app. Node, llama.cpp, tesseract and poppler come from packages.termux.dev (the newest, checked against Termux's list); everything else is pinned by its SHA-256. The result is about 340 MB and is never committed.

GitHub does this by itself (`.github/workflows/solo.yml`) whenever `version` changes on main, or by hand from Actions > solo > Run workflow. For a new version raise three things: `version`, and `versionName` and `versionCode` in `AndroidManifest.xml`.

## The signing key

Android installs an update over the app on the phone only if both are signed with the same key. The key is **not** in this repository and never should be. It lives in two places: the repository secret `NESSARI_SOLO_KEY` (the whole key file, both parts), and the owner's own backup. GitHub never shows a secret again, so the backup matters: without the key, updating means uninstalling.

`cert.sha256` is the public fingerprint of that key. A build signed with anything else is not released.
