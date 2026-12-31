# Nessari

A robot companion that runs on an Android phone, online or off.

**Install:** get `nessari-solo.apk` from [Releases](https://github.com/ADarklyScanner/Nessari/releases), then in her settings: Offline brain > Find files for her.

**Or with Termux** (also install Termux:API and Termux:Boot, from F-Droid), then run `robot`:

```
pkg install -y git && git clone --depth 1 https://github.com/ADarklyScanner/Nessari ~/darkly-robot && bash ~/darkly-robot/install.sh
```

**Update:** Check for update in Settings (Termux: `robot-go`). Never uninstall to fix an update; it wipes her memory.

**Problems (Termux):** run `robot-doctor`.

More: [features](MAP.md) · [how she works](HOW-SHE-WORKS.md)
