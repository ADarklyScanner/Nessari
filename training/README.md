# Training her voice

Her offline brain sounds like Nessari, Gus, Sparky or Robot because its notes tell it to, every time. This folder
trains a small add-on file (an "adapter", about 50 MB) that makes those four manners the model's own habit.

**What it gets you**
- She stays in character over a long chat instead of drifting back to sounding like an assistant.
- The mood at the start of every reply, short answers, no "how can I help", without the notes having to insist.
- Later, her notes can be cut down, and shorter notes mean a shorter wait before her first answer.

**What it doesn't**
- It doesn't make her smarter or teach her facts. Same brain, better manners.
- It fits one model only. An adapter trained for Qwen does nothing for Llama; her brain refuses to load it, and
  she carries on without it.

## Which model

The notebook is set to **Qwen 3.5 4B** (`huihui-ai/Huihui-Qwen3.5-4B-abliterated`), the one she is switching to.
Train it when she switches. To try it on the brain she has today instead, change the `BASE` line at the top of the
notebook to `huihui-ai/Llama-3.2-3B-Instruct-abliterated` (her current file is most likely made from that one;
`robot-voice` tells you if it isn't a match).

## Doing it

You need a Google account. A computer is easier than a phone for this part, because the tab has to stay open for
about an hour.

1. Go to colab.research.google.com. **File > Open notebook > GitHub**, tick **Include private repositories**, sign in,
   pick `ADarklyScanner/darkly-agent`, branch `robot`, and open `training/nessari_voice.ipynb`.
   (Or download that file from GitHub and use **File > Upload notebook**.)
2. **Runtime > Change runtime type > T4 GPU.** The free one is enough.
3. **Runtime > Run all.** Leave the tab open.
4. Partway through it prints a sample of the practice lines it kept, and near the end, six replies from each of
   the four with the adapter on. Read them. If they don't sound right, don't use the file.
5. It downloads `nessari-voice-lora.gguf`. Get it into the phone's Download folder.
6. In Termux: `robot-voice`, then `robot-stop; robot`. `robot-doctor` says "voice: trained adapter in use".

To take it off: `robot-voice off`, then `robot-stop; robot`.

## What's in here

- `gold.json`: 188 hand-written replies, 47 things he says, each answered by all four. This is what she is
  really learning from. **The best thing you can add is your own**: things you actually say to her, with the answer
  you wish she'd given, in each voice. Every reply starts with a mood, like `[mood:calm]`.
- `asks.txt`: about 250 more things he might say. The notebook has the model answer each one as each personality,
  with her real notes and a few of the hand-written lines to copy the rhythm from, and keeps only the answers that
  pass her rules (mood first, short, no assistant talk, no offers, no questions from Nessari or Gus, nothing copied).
  So it learns from its own best tries, with the hand-written lines counted double.
- `prompts.json`: what her offline brain is given to read for each personality, copied out of her page.
- `notebook.py`: the steps. `build.js` puts all of the above into `nessari_voice.ipynb`.

After changing `gold.json` or `asks.txt`, run `node training/build.js` and use the new notebook. It refuses to
build if a reply has no mood or a personality is missing one.

## What has been tested, and what hasn't

Tested here: the notebook's checks against lines that should and shouldn't pass, every hand-written line against
those checks, how the training rows are put together, and the phone side with the real brain program and a
stand-in adapter (`robot-voice` picks it up, refuses a whole model and an adapter made for another kind of brain,
the brain starts with it, and falls back to running without it when the file is bad).

**Not run: the training itself.** There was no GPU and no way to download a model where this was written, so
steps 6 to 11 of the notebook (load, write practice lines, train, convert) have never been executed. They use the
ordinary tools for this and the converter that ships with her brain program, which has Qwen 3.5 adapters built in,
but expect the first run to need a fix or two. If a step stops, send me the last lines it printed.

Two things to know about Qwen:
- It is trained with Qwen's thinking-out-loud switched off, so she answers straight away. Her server has to switch
  it off the same way when her brain is changed to Qwen. That is part of the switch and isn't done yet.
- Whether a T4 has room for batches of four at this size is a guess. If it doesn't, the notebook makes them smaller
  by itself and carries on.
