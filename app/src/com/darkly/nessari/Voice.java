package com.darkly.nessari;

import android.media.AudioFormat;
import android.speech.tts.SynthesisCallback;
import android.speech.tts.SynthesisRequest;
import android.speech.tts.TextToSpeech;
import android.speech.tts.TextToSpeechService;
import org.json.JSONObject;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;

/** (app 2.7) Her voice as the phone's voice: a text-to-speech engine that any app (and Android itself) can use, once he
 *  picks "Nessari" in Settings > Text-to-speech. The words go to her server on this phone, which makes them with her
 *  Piper voice; nothing leaves the phone. English only, like her voices. */
public class Voice extends TextToSpeechService {
    volatile boolean stopped;
    String[] lang = { "eng", "USA", "" };

    @Override protected int onIsLanguageAvailable(String l, String country, String variant) {
        if (l == null || !(l.equalsIgnoreCase("eng") || l.equalsIgnoreCase("en"))) return TextToSpeech.LANG_NOT_SUPPORTED;
        return country == null || country.isEmpty() ? TextToSpeech.LANG_AVAILABLE : TextToSpeech.LANG_COUNTRY_AVAILABLE;
    }
    @Override protected String[] onGetLanguage() { return lang; }
    @Override protected int onLoadLanguage(String l, String country, String variant) {
        int r = onIsLanguageAvailable(l, country, variant);
        if (r >= 0) lang = new String[] { "eng", country == null ? "" : country, "" };
        return r;
    }
    @Override protected void onStop() { stopped = true; }

    @Override protected void onSynthesizeText(SynthesisRequest req, SynthesisCallback cb) {
        stopped = false;
        String text = req.getCharSequenceText() == null ? req.getText() : req.getCharSequenceText().toString();
        if (text == null || text.trim().isEmpty()) { cb.start(22050, AudioFormat.ENCODING_PCM_16BIT, 1); cb.done(); return; }
        byte[] wav;
        try {
            JSONObject o = new JSONObject();
            o.put("text", text);
            o.put("rate", Math.max(0.5, Math.min(2.5, req.getSpeechRate() / 100.0)));
            String v = Her.prefs(this).getString("ttsVoice", "");
            if (!v.isEmpty()) o.put("voice", v);
            wav = Her.fetch("POST", "/api/tts", "application/json", o.toString().getBytes(StandardCharsets.UTF_8), 60000);
        } catch (Exception e) { wav = null; }
        if (stopped) { cb.error(TextToSpeech.ERROR_SERVICE); return; }
        int[] fmt = wav == null ? null : wavInfo(wav);
        if (fmt == null) { cb.error(wav == null ? TextToSpeech.ERROR_NETWORK : TextToSpeech.ERROR_OUTPUT); return; }
        if (cb.start(fmt[0], AudioFormat.ENCODING_PCM_16BIT, fmt[1]) != TextToSpeech.SUCCESS) return;
        int max = cb.getMaxBufferSize(), at = fmt[2], end = Math.min(wav.length, fmt[2] + fmt[3]);
        while (at < end && !stopped) {
            int len = Math.min(max, end - at);
            if (cb.audioAvailable(wav, at, len) != TextToSpeech.SUCCESS) return;
            at += len;
        }
        if (stopped) cb.error(TextToSpeech.ERROR_SERVICE); else cb.done();
    }

    /** A 16-bit PCM WAV's {sample rate, channels, where the samples start, how many bytes}; null if it isn't one. */
    static int[] wavInfo(byte[] w) {
        if (w.length < 44 || w[0] != 'R' || w[1] != 'I' || w[2] != 'F' || w[3] != 'F') return null;
        ByteBuffer b = ByteBuffer.wrap(w).order(ByteOrder.LITTLE_ENDIAN);
        int rate = 0, ch = 0, bits = 0, at = 12;
        while (at + 8 <= w.length) {
            String id = new String(w, at, 4, StandardCharsets.US_ASCII); int size = b.getInt(at + 4);
            if (id.equals("fmt ")) { ch = b.getShort(at + 10); rate = b.getInt(at + 12); bits = b.getShort(at + 22); }
            else if (id.equals("data")) { if (rate == 0 || bits != 16) return null; return new int[] { rate, ch, at + 8, Math.max(0, Math.min(size, w.length - at - 8)) }; }
            at += 8 + size + (size & 1);
        }
        return null;
    }
}
