# Nessari

Nessari is an offline chat companion that runs on an Android phone. Her "brain" is a local
Llama model served by `llama-server` (llama.cpp) inside Termux, and you talk to her through a
chat page in Chrome. Nothing leaves the phone once the model is downloaded.

## What's in this repo

| Path | What it is |
| --- | --- |
| `termux/index.html` | Nessari's chat page. `llama-server` serves it from `~/chatbot`. |
| `termux/install.sh` | Downloads the chat page and the model, and makes the `nessari` start command. |
| `app/` | An Android WebView app. **Right now it is the Lottery Frequency Picker** (`com.darkly.lotteryfrequency`), not Nessari. |

Not in the repo yet: the robot (`~/robot` on the phone), which replaced the chat page.

## Getting started (Termux)

You need [Termux](https://termux.dev) and llama.cpp built at `~/llama.cpp/build/bin/llama-server`.

The repo is private, so the installer's download of `index.html` needs a GitHub token. Without one,
copy `termux/index.html` to `~/chatbot/index.html` yourself before running it.

```sh
bash install.sh        # fast 3B brain (about 1.9 GB)
bash install.sh big    # also downloads the smart 8B brain (about 4.7 GB) and switches to it
```

Then open http://127.0.0.1:8080 in Chrome and keep Termux open.

## Features

- Runs fully offline after setup.
- Two brains: Llama 3.2 3B (fast) and Llama 3.1 8B (smarter). The choice is remembered in `~/.nessari_brain`.
- `nessari`, `nessari big`, `nessari small` start her and switch brains.
- The installer backs up the old chat page to `~/chatbot/index.backup.html` and resumes broken downloads.
- Holds a Termux wake lock so the phone doesn't sleep mid-reply.

## Build (Android app)

Open the repo in Android Studio and build the `app` module (compileSdk 35, minSdk 26).
The repo has no Gradle wrapper or top-level `build.gradle`, so the Android Gradle plugin version
comes from Android Studio; add a wrapper before building from the command line.
