# Nessari's old chat page (Termux)

Moved here from the darkly-agent repo on 2026-10-09 so Nessari's files
are kept apart from Darkly's. These are the old browser chat page and its
installer, from before the robot app:

- `index.html` — the chat page llama-server serves from `~/chatbot`.
- `install.sh` — downloads the page and the offline model, and makes the
  `nessari` start command. It now downloads the page from this repo.

This repo is private, so `install.sh` can only fetch the page with a
GitHub token. The robot (the rest of this repo, installed to `~/robot`
on the phone) does not use these files.

Moved here from the sb1-jr7psd47 repo on 2026-10-14, for the same old
chat page (they work on `~/chatbot` and llama-server, not the robot):

- `start_nessari.sh` — one tap: starts llama-server if needed and opens
  her in Firefox Focus. Install as a Termux:Widget shortcut (see its header).
- `repair_nessari.py` — repairs a broken Nessari preset in
  `~/chatbot/index.html`, keeping recovery copies first.
- `diagnose_nessari.py` — finds out why her replies hang; run it while
  `chat` is running and paste the output back.
- `nessari_depth.txt` — an optional, longer personality add-on (looks,
  how she talks, moods) to paste after her preset text.
