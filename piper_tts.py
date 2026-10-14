#!/usr/bin/env python3
"""Her Piper voice: natural, offline text-to-speech on the phone.

Piper's own program is built for desktop Linux, so this does what it does with what Termux has: espeak-ng turns the
words into IPA phonemes, the voice's own table turns those into numbers, and onnxruntime runs the voice (a Piper
.onnx model) to make the sound. It keeps the voice loaded and answers on 127.0.0.1:5590, so each sentence is only
the speaking, not the loading:
    POST /tts   {"text": "...", "voice": "en_US-lessac-medium", "rate": 1.0}   ->  audio/wav
    GET  /voices                                                              ->  the voices in ~/models/piper
Voices live in ~/models/piper as NAME.onnx and NAME.onnx.json (robot-voice-setup downloads them).
Needs: pkg install python python-numpy python-onnxruntime espeak
"""
import io, json, os, re, subprocess, sys, threading, wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import onnxruntime as ort

VOICES = os.environ.get("PIPER_VOICES", os.path.expanduser("~/models/piper"))
PORT = int(os.environ.get("PIPER_PORT", "5590"))
ESPEAK = os.environ.get("ESPEAK", "espeak-ng")
_loaded, _lock = {}, threading.Lock()


def voices():
    try: return sorted(f[:-5] for f in os.listdir(VOICES) if f.endswith(".onnx") and os.path.exists(os.path.join(VOICES, f + ".json")))
    except OSError: return []


def load(name):
    with _lock:
        if name not in _loaded:
            path = os.path.join(VOICES, name + ".onnx")
            cfg = json.load(open(path + ".json", encoding="utf-8"))
            so = ort.SessionOptions(); so.intra_op_num_threads = int(os.environ.get("PIPER_THREADS", "2"))
            _loaded[name] = (ort.InferenceSession(path, sess_options=so, providers=["CPUExecutionProvider"]), cfg)
        return _loaded[name]


# A clause and the punctuation that ends it: Piper's voices were trained with the punctuation kept in the phonemes
# (it changes the pause and the tune), and espeak drops it, so it is put back here.
CLAUSE = re.compile(r"([.,!?;:\u2014\u2013]+)(?=\s|$)")                              # (punctuation that ends a clause: not the colon in 7:45)
TIES = dict.fromkeys(map(ord, "‍‌͜͡"), None)


def phonemes(text, lang):
    out, bits = [], CLAUSE.split(text.replace("\u2014", ";").replace("\u2013", ";"))
    for words, punct in zip(bits[0::2], bits[1::2] + [""]):
        if not words.strip(): continue
        r = subprocess.run([ESPEAK, "-q", "--ipa", "-v", lang, words.strip()], capture_output=True, text=True, timeout=20)
        ph = " ".join(r.stdout.split()).translate(TIES)
        if ph: out.append(ph + (punct[:1] if punct else ""))
    return " ".join(out)


def ids_of(ph, idmap):
    pad = idmap["_"][0]; ids = [idmap["^"][0], pad]
    for ch in ph:
        if ch in idmap: ids += [idmap[ch][0], pad]
    return ids + [idmap["$"][0]]


# One sentence at a time, as Piper does it (each with its own start and end), a short pause between.
SENTENCE = re.compile(r"[^.!?]+[.!?]*")


def sentences_ids(text, cfg):
    lang = cfg.get("espeak", {}).get("voice", "en-us")
    return [ids_of(ph, cfg["phoneme_id_map"]) for ph in (phonemes(s, lang) for s in SENTENCE.findall(text)) if ph.strip()]


def speak(text, name, rate=1.0, shift=1.0, calm=False):
    # shift moves the pitch the clean way: spoken shift times as long, then played back at 1/shift speed, so the length
    # comes out the same and nothing is stretched. calm: a steadier, smoother delivery (less wobble in tone and timing).
    sess, cfg = load(name)
    inf = cfg.get("inference", {})
    shift = max(0.8, min(1.25, float(shift or 1.0)))
    scales = np.array([inf.get("noise_scale", 0.667) * (0.8 if calm else 1), inf.get("length_scale", 1.0) / max(0.5, min(2.0, rate)) * shift, inf.get("noise_w", 0.8) * (0.75 if calm else 1)], dtype=np.float32)
    gap = np.zeros(int(cfg["audio"]["sample_rate"] * 0.18), dtype=np.float32)
    parts = []
    for ids in sentences_ids(text, cfg):
        feed = {"input": np.array([ids], dtype=np.int64), "input_lengths": np.array([len(ids)], dtype=np.int64), "scales": scales}
        if "sid" in [i.name for i in sess.get_inputs()]: feed["sid"] = np.array([0], dtype=np.int64)
        parts += [sess.run(None, feed)[0].squeeze().astype(np.float32), gap]
    audio = np.concatenate(parts[:-1]) if parts else np.zeros(1, dtype=np.float32)
    if abs(shift - 1.0) > 0.005 and len(audio) > 2:            # play it back at 1/shift speed: pitch times shift, length back to normal
        n = int(len(audio) / shift)
        audio = np.interp(np.linspace(0, len(audio) - 1, n), np.arange(len(audio)), audio).astype(np.float32)
    audio = audio / max(0.01, float(np.abs(audio).max())) * 0.9                       # a steady, full loudness
    pcm = (audio * 32767).astype(np.int16)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(cfg["audio"]["sample_rate"]); w.writeframes(pcm.tobytes())
    return buf.getvalue()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _send(self, code, body, kind="application/json"):
        self.send_response(code); self.send_header("Content-Type", kind); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        if self.path.startswith("/voices"): return self._send(200, json.dumps({"voices": voices()}).encode())
        self._send(404, b'{"error":"no such page"}')
    def do_POST(self):
        if not self.path.startswith("/tts"): return self._send(404, b'{"error":"no such page"}')
        try:
            req = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0) or 0)) or b"{}")
            text = str(req.get("text", "")).strip()[:2000]
            name = req.get("voice") or (voices() or [None])[0]
            if not text: return self._send(400, b'{"error":"nothing to say"}')
            if not name or name not in voices(): return self._send(404, json.dumps({"error": "no Piper voice: run robot-voice-setup"}).encode())
            self._send(200, speak(text, name, float(req.get("rate", 1.0) or 1.0), float(req.get("shift", 1.0) or 1.0), bool(req.get("calm"))), "audio/wav")
        except Exception as e:
            self._send(500, json.dumps({"error": str(e)[:300]}).encode())


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--say":                                  # (a test from the command line: piper_tts.py --say "hello" > out.wav)
        sys.stdout.buffer.write(speak(" ".join(sys.argv[2:]) or "Hello.", os.environ.get("PIPER_VOICE") or voices()[0])); sys.exit(0)
    print(f"Piper voice on http://127.0.0.1:{PORT} ({len(voices())} voices in {VOICES})", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
