# %% [markdown]
# # Her voice, trained in
#
# This makes a small file (an "adapter", about 50 MB) that teaches her offline brain to sound like
# Nessari, Gus, Sparky and Robot by itself, instead of only because its notes tell it to.
#
# **How to run it**
# 1. Menu: **Runtime > Change runtime type > T4 GPU**. (The free one is enough.)
# 2. Menu: **Runtime > Run all**.
# 3. Keep this tab open. It takes about an hour: it downloads the model, has it write practice lines,
#    throws out the ones that break her rules, trains, and shows you how she sounds.
# 4. At the end it downloads **nessari-voice-lora.gguf**. Put that on her phone and run `robot-voice`.
#
# The adapter only fits the exact model it was trained on. `BASE` below has to be the model she runs.

# %%
# ---------- 1. Settings ----------
# The model she runs offline. The default is the one she is switching to.
#   Qwen 3.5 4B (the switch):    "huihui-ai/Huihui-Qwen3.5-4B-abliterated"
#   Llama 3.2 3B (what she has):  "huihui-ai/Llama-3.2-3B-Instruct-abliterated"
BASE = "huihui-ai/Huihui-Qwen3.5-4B-abliterated"
OUT_NAME = "nessari-voice-lora.gguf"     # keep "lora" in the name: that is how her phone tells it from a brain file

WRITE_MORE = True      # have the base model write extra practice lines (False: train on the hand-written ones only)
MAX_WRITTEN = 220      # at most this many of its own lines kept per personality
EPOCHS = 2             # times through the training set
RANK = 16              # size of the adapter. 8 is smaller and a little faster on the phone, 32 learns more
SEED = 7

# The version of the brain program (llama.cpp) her server was tested against. Its converter makes the phone file.
LLAMA_PIN = "2923cf2862ad0afa159444cf07fec7600d755fe1"

# %%
# ---------- 2. Setup ----------
import os, re, json, random, subprocess, sys, time

TEST = bool(os.environ.get("NESSARI_KIT_TEST"))     # (only for checking this notebook's plumbing on a computer with no GPU)

def sh(cmd):
    if subprocess.run(cmd, shell=True).returncode:
        raise SystemExit("This step failed: " + cmd)

if not TEST:
    sh("pip install -q -U transformers peft accelerate bitsandbytes safetensors sentencepiece protobuf")

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

if not torch.cuda.is_available() and not TEST:
    raise SystemExit("No GPU. Menu: Runtime > Change runtime type > T4 GPU, then Runtime > Run all.")
random.seed(SEED); torch.manual_seed(SEED)
print("GPU:", torch.cuda.get_device_name(0) if torch.cuda.is_available() else "none (test)")

# %%
# ---------- 3. What she is trained on ----------
# (This cell is filled in by training/build.js from gold.json, asks.txt and prompts.json.)
KIT = {}

# %%
# ---------- 4. Her rules, as checks ----------
# A practice line is only kept if it would pass as hers: starts with a mood, short, no assistant talk,
# no offers on the end, nothing copied from the hand-written lines, and in the manner of whoever is speaking.
MOODS = KIT["gold"]["moods"]
WHO = KIT["prompts"]["who"]                 # nessari, gus, sparky, robot
PEOPLE = list(WHO)
GOLD = KIT["gold"]["lines"]
ASKS = [a for a in KIT["asks"] if a not in {g["him"] for g in GOLD}]

MOOD_RE = re.compile(r"^\[mood:(" + "|".join(MOODS) + r")\]\s+(\S.*)$", re.S)
ASSISTANT = re.compile(r"\b(?:how (?:can|may) i (?:help|assist)|anything else|as an ai\b|i(?:'m| am) (?:just |only )?an? (?:ai|artificial intelligence|language model|virtual assistant|chatbot|program)|i(?:'m| am) here to (?:help|assist)|feel free to|let me know if|happy to (?:help|assist)|what can i (?:do|help)|i(?:'m| am) sorry,? but|i (?:cannot|can't) (?:assist|help) with)\b", re.I)
OPENER = re.compile(r"^(?:got it|sure(?: thing)?|of course|certainly|absolutely|no problem|great question|good question|you got it|okay,? so|well,)[!.,]", re.I)
OFFER = re.compile(r"(?:\b(?:do you |would you )?(?:want|need|like) (?:me to|anything|something|more|another|to (?:hear|know|see))\b[^.!?]*\?|\bwhat(?:'s| is) (?:on your mind|next|up)\b[^.!?]*\?|\bwhat about you\?|\bhow about you\?|\band you\?|\btell me (?:more|about it)\b[^.!?]*[.!?]?|\bwhat else\?)\s*$", re.I)
NOISE = re.compile(r"\b(?:beep|boop|bleep|bloop|bzzt|zzt|whirr+|human|user|assistant)\b|\*", re.I)

def sentences(text):
    return [s.strip() for s in re.findall(r"[^.!?…]+[.!?…]+[\"')\]]*|[^.!?…]+$", text) if s.strip()]

def tidy(raw, limit):
    """The first few sentences of what the model wrote, on one line, the way her page cuts a reply."""
    t = re.sub(r"<think>.*?</think>", " ", str(raw), flags=re.S).strip()
    t = t.split("\n\n")[0].replace("\n", " ")
    t = re.sub(r"\s+", " ", t).strip()
    m = MOOD_RE.match(t)
    if not m: return t
    return f"[mood:{m.group(1)}] " + " ".join(sentences(m.group(2))[:limit])

def norm(s):
    return re.sub(r"[^a-z0-9 ]", "", re.sub(r"\[[^\]]*\]", "", s.lower())).strip()

GOLD_SAID = {norm(g[w]) for g in GOLD for w in PEOPLE}
NOTES_SAID = {norm(m) for w in PEOPLE for m in re.findall(r"^You: (.*)$", WHO[w]["notes"], re.M)}

def why_not(who, him, reply):
    """'' when the line is good enough to learn from, otherwise the reason it isn't."""
    m = MOOD_RE.match(reply)
    if not m: return "no mood at the start"
    said = m.group(2).strip()
    words = said.split()
    if not 1 <= len(words) <= 34: return "too long"
    if "[" in said or "]" in said or "(" in said: return "brackets"
    if re.search(r"[^\x20-\x7e’“”…—é]", said): return "odd characters"
    if not re.search(r"[.!?…][\"']?$", said): return "cut off"
    if ASSISTANT.search(said) or OPENER.search(said): return "assistant talk"
    if NOISE.search(said): return "robot noises or labels"
    if OFFER.search(said): return "ends on an offer"
    if re.match(r"(?:he|him|his|the man|the guy)\b", said, re.I): return "talks about him, not to him"
    asked = norm(him)
    if len(asked.split()) >= 4 and asked in norm(said): return "repeats him"
    n = norm(reply)
    if n in GOLD_SAID or n in NOTES_SAID: return "copied a hand-written line"
    q = said.rstrip("\"'").endswith("?")
    if who in ("nessari", "gus") and q: return "ends on a question"
    if who == "sparky" and "!" not in said and m.group(1) not in ("sad", "sleepy"): return "not excited"
    if who in ("gus", "robot") and "!" in said: return "too excited"
    if who == "nessari" and said.count("!") > 1: return "too excited"
    if who == "robot" and re.search(r"\b(?:lol|haha|ugh|damn|hell)\b", said, re.I): return "not literal"
    if who == "gus" and m.group(1) in ("excited", "flirty"): return "wrong mood"
    if who == "robot" and m.group(1) in ("smug", "flirty", "angry", "annoyed"): return "wrong mood"
    return ""

# Every hand-written line has to pass its own checks (apart from being a hand-written line).
for g in GOLD:
    for w in PEOPLE:
        saved = set(GOLD_SAID); GOLD_SAID.clear()
        bad = why_not(w, g["him"], g[w]); GOLD_SAID.update(saved)
        assert not bad, f"gold line fails its own check ({bad}): {w}: {g[w]}"
print(len(GOLD) * len(PEOPLE), "hand-written lines,", len(ASKS), "things he might say")

# %%
# ---------- 5. What he says, the way it reaches her ----------
# Her page adds a short bracket to each thing he says (the time of day, how she's standing).
def hour_for(him):
    h = him.lower()
    if re.search(r"\b(?:morning|coffee|wake|woke|i'm up)\b", h): return random.choice([6, 7, 8, 9, 10])
    if re.search(r"\b(?:night|sleep|slept|bed|stayed up)\b", h): return random.choice([22, 23, 0, 1])
    if re.search(r"\b(?:dinner|home|long day|work|today|tonight|weekend)\b", h): return random.choice([17, 18, 19, 20, 21])
    return random.randrange(7, 24)

def senses(him, first=False):
    h, m = hour_for(him), random.randrange(60)
    tod = "the middle of the night" if h < 5 else "early morning" if h < 9 else "morning" if h < 12 else "afternoon" if h < 17 else "evening" if h < 22 else "late at night"
    bits = [tod, "upright"] + (["right now you look like just your face"] if first else []) + [f"time {(h % 12) or 12}:{m:02d} {'AM' if h < 12 else 'PM'}"]
    return "(Right now, don't repeat this: " + ", ".join(bits) + ")"

def heard(him, first=False):
    return him + "\n" + senses(him, first)

# Notes about him, so she also practices with a memory that isn't empty (and learns to leave it alone unless it fits).
MEMORIES = [
    "(nothing yet)",
    "(nothing yet)",
    "- He takes his coffee black.\n- He is building you a body with tank treads.\n- He works early most days.",
    "- He doesn't like small talk.\n- He fixes his own car.\n- He has a sister he calls on Sundays.\n- He hates being late.",
    "- He is building you a body.\n- He likes it quiet in the morning.",
    "- He stays up too late.\n- He likes burgers better than pizza.\n- He keeps the spare key under the mat.\n- He wants you to be useful, not chatty.",
]
def notes_for(who, short=False, memory=None):
    if short: return WHO[who]["short"]
    return WHO[who]["notes"].replace("## What you know and remember\n(nothing yet)", "## What you know and remember\n" + (memory or random.choice(MEMORIES)))

# %%
# ---------- 6. Load the model ----------
tok = AutoTokenizer.from_pretrained(BASE)
if tok.pad_token is None:
    tok.pad_token = "<|finetune_right_pad_id|>" if "<|finetune_right_pad_id|>" in tok.get_vocab() else tok.eos_token

if TEST:
    model = AutoModelForCausalLM.from_pretrained(BASE)
else:
    from transformers import BitsAndBytesConfig
    model = AutoModelForCausalLM.from_pretrained(BASE, device_map={"": 0}, quantization_config=BitsAndBytesConfig(
        load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_use_double_quant=True, bnb_4bit_compute_dtype=torch.float16))
model.config.use_cache = True
print("loaded", BASE)

def fmt(messages):
    """The chat as the model reads it, ending where her reply starts. (Qwen's thinking-out-loud is switched off:
    she answers straight away on the phone, so she is trained that way.)"""
    return tok.apply_chat_template(messages, tokenize=False, add_generation_prompt=True, enable_thinking=False)

# What the model writes when a reply is finished (differs per model family).
_probe = tok.apply_chat_template([{"role": "user", "content": "a"}, {"role": "assistant", "content": "ZZZQ"}], tokenize=False)
END = _probe[_probe.rindex("ZZZQ") + 4:].strip().split("\n")[0] or tok.eos_token
print("a finished reply ends with:", repr(END))

# %%
# ---------- 7. The base model writes more practice lines ----------
# It reads her real notes for one personality, a few hand-written exchanges as the chat so far, and one thing he
# might say. Whatever it answers goes through the checks above. Nothing here is taught to it yet: this only
# collects the answers where it already got her right, so training can make that the habit.
@torch.no_grad()
def answer(chats, limit, temperature=0.8, max_new=56):
    tok.padding_side = "left"
    enc = tok([fmt(c) for c in chats], return_tensors="pt", padding=True, add_special_tokens=False).to(model.device)
    out = model.generate(**enc, max_new_tokens=max_new, do_sample=True, temperature=temperature, top_p=0.9, pad_token_id=tok.pad_token_id)
    return [tidy(tok.decode(o[enc["input_ids"].shape[1]:], skip_special_tokens=True), limit) for o in out]

def warmup(who, k=4):
    chat = []
    for g in random.sample(GOLD, k):
        chat += [{"role": "user", "content": heard(g["him"], first=not chat)}, {"role": "assistant", "content": g[who]}]
    return chat

WRITTEN = {w: [] for w in PEOPLE}        # (him, her) pairs that passed
dropped = {}
if WRITE_MORE:
    BATCH = 2 if TEST else 12
    for who in PEOPLE:
        asks = ASKS[:4] if TEST else random.sample(ASKS, len(ASKS))
        seen, t0 = set(), time.time()
        for i in range(0, len(asks), BATCH):
            if len(WRITTEN[who]) >= MAX_WRITTEN: break
            part = asks[i:i + BATCH]
            chats = [[{"role": "system", "content": notes_for(who)}] + warmup(who) + [{"role": "user", "content": heard(a)}] for a in part]
            for him, her in zip(part, answer(chats, WHO[who]["sentences"])):
                bad = why_not(who, him, her) or ("said it already" if norm(her) in seen else "")
                if bad: dropped[bad] = dropped.get(bad, 0) + 1; continue
                seen.add(norm(her)); WRITTEN[who].append((him, her))
        print(f"{WHO[who]['name']}: kept {len(WRITTEN[who])} of {min(len(asks), i + BATCH)} ({time.time() - t0:.0f}s)")
    print("thrown out because:", dict(sorted(dropped.items(), key=lambda x: -x[1])))
    print("\nA few of the lines it kept. If these don't sound like them, set WRITE_MORE = False at the top and run all again.\n")
    for who in PEOPLE:
        for him, her in random.sample(WRITTEN[who], min(5, len(WRITTEN[who]))):
            print(f"  {WHO[who]['name']:8} | {him[:46]:46} | {her}")
    json.dump(WRITTEN, open("written.json", "w"), indent=1)

# %%
# ---------- 8. The training set ----------
# Each row is one exchange: her notes, sometimes a little chat before it, what he said, and her reply. She only
# learns the reply. Most rows use her real notes; some use a single line, so the voice doesn't depend on the notes.
def rows_for(who):
    pairs = [(g["him"], g[who], True) for g in GOLD] + [(him, her, False) for him, her in WRITTEN[who]]
    rows = []
    for him, her, gold in pairs:
        for copy in range(2 if gold else 1):                     # hand-written lines count double
            short = random.random() < (0.5 if copy else 0.3)
            chat = [{"role": "system", "content": notes_for(who, short)}]
            if random.random() < 0.35:                           # a little conversation before it
                for h2, r2, _ in random.sample(pairs, random.randint(1, 3)):
                    if h2 != him: chat += [{"role": "user", "content": heard(h2, first=len(chat) == 1)}, {"role": "assistant", "content": r2}]
            chat.append({"role": "user", "content": heard(him, first=len(chat) == 1)})
            rows.append((chat, her))
    return rows

def encode(chat, reply):
    head = tok(fmt(chat), add_special_tokens=False)["input_ids"]
    tail = tok(reply + END, add_special_tokens=False)["input_ids"]
    return {"input_ids": head + tail, "labels": [-100] * len(head) + tail}

ROWS = [r for who in PEOPLE for r in rows_for(who)]
random.shuffle(ROWS)
DATA = [e for e in (encode(c, r) for c, r in ROWS) if len(e["input_ids"]) <= 2000]
print(len(DATA), "training rows; longest is", max(len(e["input_ids"]) for e in DATA), "tokens")
print("\nOne row, as the model sees it:\n" + tok.decode(DATA[0]["input_ids"])[-700:])

# %%
# ---------- 9. Train ----------
import math
from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training

GPU = torch.cuda.is_available()
if GPU:
    try: model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True)
    except ValueError: model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=False)
model.config.use_cache = False
model = get_peft_model(model, LoraConfig(r=RANK, lora_alpha=RANK * 2, lora_dropout=0.05, bias="none", task_type="CAUSAL_LM",
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"], exclude_modules=r".*(?:visual|vision|audio).*"))
model.print_trainable_parameters()
params = [p for p in model.parameters() if p.requires_grad]

def collate(rows):
    n = max(len(r["input_ids"]) for r in rows)
    pad = lambda xs, v: torch.tensor([x + [v] * (n - len(x)) for x in xs], device=model.device)
    return {"input_ids": pad([r["input_ids"] for r in rows], tok.pad_token_id),
            "attention_mask": pad([[1] * len(r["input_ids"]) for r in rows], 0),
            "labels": pad([r["labels"] for r in rows], -100)}

def loss_of(rows):
    with torch.autocast("cuda", dtype=torch.float16, enabled=GPU):
        return model(**collate(rows)).loss

# Rows of about the same length go together. The longest batch is tried first: if it doesn't fit in the GPU's
# memory, the batches are made smaller (and more of them are added up per step, so the training is the same).
by_length = sorted(DATA, key=lambda r: -len(r["input_ids"]))
SIZE, EVERY = (2, 1) if TEST else (4, 2)
model.train()
while True:
    try:
        loss_of(by_length[:SIZE]).backward(); model.zero_grad(set_to_none=True); break
    except torch.cuda.OutOfMemoryError:
        model.zero_grad(set_to_none=True); torch.cuda.empty_cache()
        if SIZE == 1: raise SystemExit("Not enough GPU memory even one row at a time. Menu: Runtime > Change runtime type > T4 GPU.")
        SIZE //= 2; EVERY *= 2; print("smaller batches:", SIZE)
batches = [by_length[i:i + SIZE] for i in range(0, len(by_length), SIZE)]
if TEST: batches = batches[:6]

opt = torch.optim.AdamW(params, lr=2e-4, weight_decay=0.0)
steps = math.ceil(len(batches) * EPOCHS / EVERY)
warm = max(1, steps // 20)
sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1.0, (s + 1) / warm) * (0.1 + 0.9 * 0.5 * (1 + math.cos(math.pi * min(1.0, s / steps)))))
scaler = torch.amp.GradScaler("cuda", enabled=GPU)
t0, seen, run, first = time.time(), 0, None, None
for epoch in range(EPOCHS):
    random.shuffle(batches)
    for n, rows in enumerate(batches):
        loss = loss_of(rows)
        scaler.scale(loss / EVERY).backward()
        if (n + 1) % EVERY == 0 or n == len(batches) - 1:
            scaler.unscale_(opt); torch.nn.utils.clip_grad_norm_(params, 1.0)
            scaler.step(opt); scaler.update(); opt.zero_grad(set_to_none=True); sched.step()
        seen += 1; run = loss.item() if run is None else 0.95 * run + 0.05 * loss.item(); first = first or run
        if seen % 20 == 0 or seen == len(batches) * EPOCHS:
            left = (time.time() - t0) / seen * (len(batches) * EPOCHS - seen)
            print(f"round {epoch + 1}/{EPOCHS}  batch {n + 1}/{len(batches)}  loss {run:.3f}  about {left / 60:.0f} min left")
model.save_pretrained("adapter")
print(f"trained. Loss went from {first:.2f} to {run:.2f} (lower is better; it should have dropped).")

# %%
# ---------- 10. Listen to her ----------
# With only a one-line note each, so what you read here is the adapter talking, not her notes.
model.config.use_cache = True; model.eval()
TRY = ["I'm back.", "I think I broke it.", "What's the capital of Peru?", "Get me a beer.", "Are you bored?", "I had a rough day."]
for who in PEOPLE:
    said = answer([[{"role": "system", "content": notes_for(who, short=True)}, {"role": "user", "content": heard(t)}] for t in (TRY[:2] if TEST else TRY)], WHO[who]["sentences"], temperature=0.7)
    print("\n" + WHO[who]["name"])
    for t, s in zip(TRY, said): print(f"   {t:30} {s}")

# %%
# ---------- 11. Make the file for her phone ----------
LLAMA = os.environ.get("NESSARI_KIT_LLAMA") or "llama.cpp"
if not os.path.isdir(LLAMA):
    sh(f"git init -q {LLAMA} && cd {LLAMA} && git remote add origin https://github.com/ggml-org/llama.cpp && git fetch -q --depth 1 origin {LLAMA_PIN} && git checkout -q FETCH_HEAD")
if not TEST: sh(f"pip install -q ./{LLAMA}/gguf-py")
where = f"--base {BASE}" if os.path.isdir(BASE) else f"--base-model-id {BASE}"
sh(f"{sys.executable} {LLAMA}/convert_lora_to_gguf.py {where} --outtype f16 --outfile {OUT_NAME} adapter")
print(f"\n{OUT_NAME}: {os.path.getsize(OUT_NAME) / 1e6:.0f} MB")
try:
    from google.colab import files
    files.download(OUT_NAME)
    print("Downloading. On her phone: put it in Download, then run  robot-voice")
except Exception:
    print("Saved here:", os.path.abspath(OUT_NAME))
