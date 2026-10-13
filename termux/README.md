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
