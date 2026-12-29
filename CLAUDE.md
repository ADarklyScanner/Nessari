# Read this before changing her

Nessari's owner switches between accounts, so whoever reads this may know nothing about earlier work. This file, CHANGELOG.md, MAP.md and HOW-SHE-WORKS.md are how you catch up.

- Keep what works. Don't remove or rewrite a working part of her unless he asks. If you won't do something, say exactly what, and leave the rest alone.
- Never have him uninstall to fix an update: that wipes what she knows (backups are off in the manifest).
- To undo a bad update, put the last good code back and release it with a HIGHER version and versionCode, so it installs over her. A lower one won't install.
- A release: CHANGELOG.md entry, package.json version, app/solo/version, both versions in app/solo/AndroidManifest.xml, `npm test`, merge to main. The `solo` workflow builds it.
- Don't hold finished work unmerged for him to check. He checks by using her.
