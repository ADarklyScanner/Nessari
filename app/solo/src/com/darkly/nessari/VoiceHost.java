package com.darkly.nessari;

import com.k2fsa.sherpa.onnx.*;

import java.io.File;
import java.util.Arrays;

/**
 * Her natural voice and her offline hearing, inside this app (sherpa-onnx).
 *
 * The voice is Supertonic 3, one of the voices PocketPal has: made on the phone, no internet, and it reads letters
 * rather than looking words up, so it can say any name. (Kokoro was tried too: about eight times slower, and with
 * this library it leaves out every word that isn't in its list, "Nessari" and "Azazel" among them.)
 * The hearing is Whisper base.en, the model she already used, with a small speech detector in front of it.
 *
 * Both answer on this phone only, the way her Piper voice and whisper-server do, so her server needs nothing new:
 *   voice    GET /voices   POST /tts {"text","voice","rate","shift","calm"} -> audio/wav
 *   hearing  GET /health   POST /inference (a form with the sound in "file") -> {"text"}
 * Each is loaded when first wanted and let go after a quarter of an hour of nobody using it.
 *
 * Plain Java (no Android classes): it is tested on a computer with the same library and the same models.
 */
public final class VoiceHost {
    // Her voices, the first one hers unless he picks another. The names are PocketPal's for the same ten.
    static final String[] VOICES = { "en_US-emily", "en_US-sarah", "en_US-lily", "en_US-jessica", "en_US-olivia", "en_US-alex", "en_US-james", "en_US-robert", "en_US-sam", "en_US-daniel" };
    static final int[] SPEAKER = { 4, 0, 1, 2, 3, 5, 6, 7, 8, 9 };
    static final int STEPS = 8;                          // (how often a sentence is gone over: 5 is quicker, 12 hardly better)
    static final long IDLE = 15 * 60000;

    static VoiceHost one;
    public static synchronized VoiceHost start(String libDir, File links, int voicePort, int hearingPort) {
        if (one == null) one = new VoiceHost(libDir, links, voicePort, hearingPort);
        return one;
    }

    final String dir; final File links;
    final Object mouth = new Object(), ears = new Object();
    OfflineTts tts; OfflineRecognizer rec; Vad vad;
    volatile long spokeAt, heardAt;
    volatile double lastMade, lastLong; volatile String error = "";

    VoiceHost(String libDir, File links, int voicePort, int hearingPort) {
        dir = libDir; this.links = links;
        MiniHttp.start(voicePort, "voice", new MiniHttp.Handler() { public MiniHttp.Answer handle(MiniHttp.Ask a) throws Exception { return voice(a); } });
        MiniHttp.start(hearingPort, "hearing", new MiniHttp.Handler() { public MiniHttp.Answer handle(MiniHttp.Ask a) throws Exception { return hearing(a); } });
        Thread t = new Thread(new Runnable() { public void run() { for (;;) { try { Thread.sleep(60000); } catch (InterruptedException e) { return; } rest(IDLE); } } }, "voice-rest");
        t.setDaemon(true); t.start();
    }

    /** Lets go of what hasn't been used for this long (about 250 MB each). */
    void rest(long idle) {
        long now = System.currentTimeMillis();
        synchronized (mouth) { if (tts != null && now - spokeAt > idle) { tts.release(); tts = null; } }
        synchronized (ears) { if (rec != null && now - heardAt > idle) { rec.release(); rec = null; if (vad != null) { vad.release(); vad = null; } } }
    }

    static boolean loaded;
    static synchronized void library(String dir) {
        if (loaded) return;
        LibraryLoader.setAutoLoadEnabled(false);
        System.load(new File(dir, "libonnxruntime.so").getPath());
        System.load(new File(dir, "libsherpa-onnx-jni.so").getPath());
        loaded = true;
    }
    // The models came in with this app, named like libraries, so Android puts them on storage once, as they are. The
    // speech library goes by a file's ending, and ends the whole program over one it doesn't like: so it is given a
    // link with the right name, and nothing is handed to it that isn't there.
    String file(String name) throws java.io.IOException {
        File f = new File(dir, "lib" + name.substring(0, name.indexOf('.')) + ".so"), link = new File(links, name);
        if (!f.isFile() || f.length() == 0) throw new java.io.IOException("this copy of her app is missing " + name);
        links.mkdirs();
        if (!link.exists() || !link.getCanonicalPath().equals(f.getCanonicalPath())) {      // (the app's folder has a new name after each install)
            link.delete();
            java.nio.file.Files.createSymbolicLink(link.toPath(), f.toPath());
        }
        return link.getPath();
    }

    // ---------------- her voice ----------------
    MiniHttp.Answer voice(MiniHttp.Ask a) throws Exception {
        if (a.path.equals("/voices")) {
            StringBuilder b = new StringBuilder("{\"voices\":[");
            for (int i = 0; i < VOICES.length; i++) b.append(i > 0 ? "," : "").append('"').append(VOICES[i]).append('"');
            return MiniHttp.Answer.json(200, b + "],\"loaded\":" + (tts != null) + ",\"made\":" + r2(lastMade) + ",\"long\":" + r2(lastLong) + ",\"error\":" + MiniHttp.quote(error) + "}");
        }
        if (a.path.equals("/rest") && a.method.equals("POST")) { rest(60000); return MiniHttp.Answer.json(200, "{\"ok\":true}"); }      // (the phone is short of memory: what hasn't been used for a minute goes)
        if (!a.path.equals("/tts") || !a.method.equals("POST")) return null;
        String j = new String(a.body, "UTF-8");
        String text = readable(MiniHttp.field(j, "text"));
        if (text.length() == 0) return new MiniHttp.Answer(200, "audio/wav", wav(new float[2205], 22050));       // (nothing in it to say aloud: a short silence)
        try {
            Object[] out = speak(text, MiniHttp.field(j, "voice"), num(MiniHttp.field(j, "rate"), 1), num(MiniHttp.field(j, "shift"), 1), MiniHttp.field(j, "calm").equals("true"));
            error = "";
            return new MiniHttp.Answer(200, "audio/wav", wav((float[]) out[0], (Integer) out[1]));
        } catch (Throwable t) { error = String.valueOf(t.getMessage() == null ? t : t.getMessage()); throw new Exception(error); }
    }
    static double r2(double v) { return Math.round(v * 100) / 100.0; }
    static float num(String s, float otherwise) { try { float v = Float.parseFloat(s); return v > 0 && v < 100 ? v : otherwise; } catch (Exception e) { return otherwise; } }

    Object[] speak(String text, String voice, float rate, float shift, boolean calm) throws java.io.IOException {
        int who = Arrays.asList(VOICES).indexOf(voice);
        if (who < 0) who = 0;
        // shift moves the pitch the clean way, as her Piper voice does: spoken shift times as long, then played back that much quicker
        shift = Math.max(0.8f, Math.min(1.25f, shift)); rate = Math.max(0.5f, Math.min(2f, rate)) * (calm ? 0.96f : 1f);
        synchronized (mouth) {
            library(dir);
            if (tts == null) {
                OfflineTtsSupertonicModelConfig m = OfflineTtsSupertonicModelConfig.builder()
                    .setDurationPredictor(file("voice-duration.onnx")).setTextEncoder(file("voice-text.onnx")).setVectorEstimator(file("voice-vector.onnx")).setVocoder(file("voice-vocoder.onnx"))
                    .setTtsJson(file("voice-json.json")).setUnicodeIndexer(file("voice-letters.bin")).setVoiceStyle(file("voice-styles.bin")).build();
                tts = new OfflineTts(OfflineTtsConfig.builder().setModel(OfflineTtsModelConfig.builder().setSupertonic(m).setNumThreads(3).setDebug(false).build()).build());
            }
            GenerationConfig g = new GenerationConfig();
            g.setSid(SPEAKER[who]); g.setSpeed(rate / shift); g.setNumSteps(STEPS); g.setSilenceScale(0.2f);
            java.util.HashMap<String, String> more = new java.util.HashMap<String, String>(); more.put("lang", "en"); g.setExtra(more);
            long t0 = System.nanoTime();
            GeneratedAudio out = tts.generateWithConfig(text, g);
            spokeAt = System.currentTimeMillis();
            float[] x = out.getSamples(); int hz = out.getSampleRate();
            if (x.length < 100) throw new IllegalStateException("the voice made no sound");
            lastMade = (System.nanoTime() - t0) / 1e9; lastLong = x.length / (double) hz;
            if (Math.abs(shift - 1) > 0.005f) x = stretch(x, (int) (x.length / shift));
            float top = 0.01f; for (float v : x) top = Math.max(top, Math.abs(v));
            for (int i = 0; i < x.length; i++) x[i] = x[i] / top * 0.9f;                    // a steady, full loudness
            return new Object[] { x, hz };
        }
    }
    static float[] stretch(float[] x, int n) {
        float[] y = new float[Math.max(1, n)];
        for (int i = 0; i < y.length; i++) { double at = i * (x.length - 1.0) / Math.max(1, y.length - 1); int k = (int) at; float f = (float) (at - k); y[i] = x[k] * (1 - f) + x[Math.min(x.length - 1, k + 1)] * f; }
        return y;
    }
    /** What can be said out loud: no emoji or markdown, at least one letter or digit. */
    static String readable(String s) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < s.length() && b.length() < 2000; ) {
            int c = s.codePointAt(i); i += Character.charCount(c);
            int k = Character.getType(c);
            if (c > 0xffff || k == Character.OTHER_SYMBOL || k == Character.MODIFIER_SYMBOL && c > 127 || k == Character.FORMAT || k == Character.NON_SPACING_MARK && c >= 0xfe00 || "*_#`~|<>[]{}\\".indexOf(c) >= 0) b.append(' ');
            else if (c == 0x2019 || c == 0x2018) b.append('\''); else if (c == 0x201c || c == 0x201d) b.append('"'); else if (c == 0x2026) b.append("..."); else if (c == 0x2014) b.append(", ");
            else b.appendCodePoint(c);
        }
        String t = b.toString().replaceAll("\\s+", " ").trim();
        for (int i = 0; i < t.length(); i++) if (Character.isLetterOrDigit(t.charAt(i))) return t;
        return "";
    }

    // ---------------- her hearing ----------------
    MiniHttp.Answer hearing(MiniHttp.Ask a) throws Exception {
        if (a.path.equals("/health")) return MiniHttp.Answer.json(200, "{\"status\":\"ok\"}");
        if (!a.path.equals("/inference") || !a.method.equals("POST")) return null;
        byte[] sound = part(a.body, "file");
        if (sound == null) return MiniHttp.Answer.json(400, "{\"error\":\"no sound in it\"}");
        return MiniHttp.Answer.json(200, "{\"text\":" + MiniHttp.quote(hear(samples(sound))) + "}");
    }
    String hear(float[] x) throws java.io.IOException {
        if (x.length < 1600) return "";
        synchronized (ears) {
            library(dir);
            if (rec == null) {
                OfflineWhisperModelConfig w = OfflineWhisperModelConfig.builder().setEncoder(file("ears-encoder.onnx")).setDecoder(file("ears-decoder.onnx")).setLanguage("en").setTask("transcribe").build();
                rec = new OfflineRecognizer(OfflineRecognizerConfig.builder().setOfflineModelConfig(
                    OfflineModelConfig.builder().setWhisper(w).setTokens(file("ears-tokens.txt")).setNumThreads(4).setDebug(false).build()).setDecodingMethod("greedy_search").build());
            }
            if (vad == null) vad = new Vad(VadModelConfig.builder().setSampleRate(16000).setNumThreads(1).setDebug(false).setSileroVadModelConfig(
                SileroVadModelConfig.builder().setModel(file("ears-speech.onnx")).setThreshold(0.35f).setMinSilenceDuration(0.5f).setMinSpeechDuration(0.15f).setWindowSize(512).build()).build());
            heardAt = System.currentTimeMillis();
            // Is anyone speaking at all? (A knock or a fan handed to Whisper comes back as invented words.) Only asked
            // yes or no: the sound itself is kept whole, so no soft first word is trimmed off.
            vad.reset();
            boolean speech = false;
            float[] w = new float[512];
            for (int i = 0; i < x.length && !speech; i += 512) { Arrays.fill(w, 0); System.arraycopy(x, i, w, 0, Math.min(512, x.length - i)); vad.acceptWaveform(w); speech = vad.isSpeechDetected(); }
            if (!speech) return "";
            StringBuilder b = new StringBuilder();
            for (int from = 0; from < x.length; ) {               // Whisper takes half a minute at most: a long memo goes in pieces, cut where it is quietest
                int to = x.length - from <= 28 * 16000 ? x.length : quietest(x, from + 18 * 16000, from + 28 * 16000);
                OfflineStream s = rec.createStream();
                try { s.acceptWaveform(Arrays.copyOfRange(x, from, to), 16000); rec.decode(s); b.append(' ').append(rec.getResult(s).getText()); } finally { s.release(); }
                from = to;
            }
            heardAt = System.currentTimeMillis();
            return b.toString().trim();
        }
    }
    static int quietest(float[] x, int lo, int hi) {
        int best = hi, win = 4800; double low = Double.MAX_VALUE;
        for (int i = lo; i + win <= hi; i += 800) { double e = 0; for (int k = i; k < i + win; k++) e += x[k] * x[k]; if (e < low) { low = e; best = i + win / 2; } }
        return best;
    }

    // ---------------- sound files and forms ----------------
    static byte[] wav(float[] x, int hz) {
        byte[] b = new byte[44 + x.length * 2];
        put(b, 0, "RIFF"); le(b, 4, 36 + x.length * 2, 4); put(b, 8, "WAVEfmt "); le(b, 16, 16, 4); le(b, 20, 1, 2); le(b, 22, 1, 2); le(b, 24, hz, 4); le(b, 28, hz * 2, 4); le(b, 32, 2, 2); le(b, 34, 16, 2); put(b, 36, "data"); le(b, 40, x.length * 2, 4);
        for (int i = 0; i < x.length; i++) le(b, 44 + i * 2, Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 2);
        return b;
    }
    static void put(byte[] b, int at, String s) { for (int i = 0; i < s.length(); i++) b[at + i] = (byte) s.charAt(i); }
    static void le(byte[] b, int at, int v, int n) { for (int i = 0; i < n; i++) b[at + i] = (byte) (v >> (8 * i)); }
    static int le(byte[] b, int at, int n) { int v = 0; for (int i = 0; i < n; i++) v |= (b[at + i] & 255) << (8 * i); return v; }
    /** A 16-bit sound file as one channel at 16 kHz. */
    static float[] samples(byte[] b) {
        if (b.length < 44 || b[0] != 'R' || b[8] != 'W') throw new IllegalArgumentException("not a sound file she can read");
        int ch = 1, hz = 16000, bits = 16;
        for (int at = 12; at + 8 <= b.length; ) {
            String id = "" + (char) b[at] + (char) b[at + 1] + (char) b[at + 2] + (char) b[at + 3]; int n = le(b, at + 4, 4); at += 8;
            if (id.equals("fmt ") && at + 16 <= b.length) { ch = Math.max(1, le(b, at + 2, 2)); hz = le(b, at + 4, 4); bits = le(b, at + 14, 2); }
            if (id.equals("data")) {
                if (bits != 16 || hz < 4000) throw new IllegalArgumentException("not a sound file she can read");
                if (n < 0 || n > b.length - at) n = b.length - at;
                float[] x = new float[n / 2 / ch];
                for (int i = 0; i < x.length; i++) { float v = 0; for (int c = 0; c < ch; c++) v += (short) le(b, at + (i * ch + c) * 2, 2) / 32768f; x[i] = v / ch; }
                return hz == 16000 ? x : stretch(x, (int) ((long) x.length * 16000 / hz));
            }
            if (n < 0) break;
            at += n + (n & 1);
        }
        throw new IllegalArgumentException("no sound in that file");
    }
    /** The bytes of one field of a form (multipart/form-data). */
    static byte[] part(byte[] b, String name) {
        int e = find(b, new byte[] { 13, 10 }, 0); if (e < 0) return null;
        byte[] edge = new byte[e + 2]; edge[0] = 13; edge[1] = 10; System.arraycopy(b, 0, edge, 2, e);      // CR LF --boundary
        for (int at = e + 2; ; ) {
            int h = find(b, new byte[] { 13, 10, 13, 10 }, at); if (h < 0) return null;
            int end = find(b, edge, h + 2); if (end < 0) return null;
            String head; try { head = new String(b, at, h - at, "UTF-8"); } catch (Exception x) { return null; }
            if (head.contains("name=\"" + name + "\"")) return Arrays.copyOfRange(b, h + 4, Math.max(h + 4, end));
            at = end + edge.length + 2;
        }
    }
    static int find(byte[] b, byte[] what, int from) {
        outer: for (int i = from; i + what.length <= b.length; i++) { for (int k = 0; k < what.length; k++) if (b[i + k] != what[k]) continue outer; return i; }
        return -1;
    }
}
