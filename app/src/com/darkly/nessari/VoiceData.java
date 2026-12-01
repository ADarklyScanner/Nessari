package com.darkly.nessari;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import java.util.ArrayList;

/** (app 2.7) What Android asks a voice engine before listing it: which languages it has, and a line to try it with. */
public class VoiceData extends Activity {
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Intent i = getIntent(), r = new Intent();
        if (i != null && TextToSpeech.Engine.ACTION_GET_SAMPLE_TEXT.equals(i.getAction())) {
            r.putExtra("sampleText", "Hi, it's Nessari. This is how I sound.");
            setResult(TextToSpeech.LANG_AVAILABLE, r);
        } else {
            ArrayList<String> have = new ArrayList<>(); have.add("eng-USA");
            r.putStringArrayListExtra(TextToSpeech.Engine.EXTRA_AVAILABLE_VOICES, have);
            r.putStringArrayListExtra(TextToSpeech.Engine.EXTRA_UNAVAILABLE_VOICES, new ArrayList<String>());
            setResult(TextToSpeech.Engine.CHECK_VOICE_DATA_PASS, r);
        }
        finish();
    }
}
