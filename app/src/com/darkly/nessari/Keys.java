package com.darkly.nessari;

import android.content.Intent;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.inputmethodservice.InputMethodService;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONObject;
import java.util.ArrayList;

/** (app 2.7) Her voice typing: a keyboard that listens. Turn it on in Settings > Keyboard list, then pick it from the
 *  keyboard button whenever he'd rather talk than type. It listens as soon as it opens; what it hears goes through her
 *  fixes (her name, and the words her hearing gets wrong) and is typed where the cursor is. The keyboard button goes
 *  back to his own keyboard (FUTO). It types; it never sends anything by itself. */
public class Keys extends InputMethodService {
    final Handler ui = new Handler(Looper.getMainLooper());
    SpeechRecognizer sr; boolean live;
    TextView said; Button mic;

    @Override public View onCreateInputView() {
        float dp = getResources().getDisplayMetrics().density;
        LinearLayout root = new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Her.DEEP); root.setPadding((int) (10 * dp), (int) (8 * dp), (int) (10 * dp), (int) (10 * dp));
        said = new TextView(this); said.setTextColor(Her.INK); said.setTextSize(16); said.setGravity(Gravity.CENTER);
        said.setMinHeight((int) (48 * dp)); said.setText("Listening…");
        root.addView(said, new LinearLayout.LayoutParams(-1, -2));
        LinearLayout row = new LinearLayout(this); row.setGravity(Gravity.CENTER);
        row.addView(key("⌨", "Back to my keyboard", new View.OnClickListener() { public void onClick(View v) { back(); } }), weight(dp));
        mic = key("🎤", "Listen", new View.OnClickListener() { public void onClick(View v) { if (live) stop(); else listen(); } });
        row.addView(mic, weight(dp));
        Button del = key("⌫", "Delete", new View.OnClickListener() { public void onClick(View v) { InputConnection ic = getCurrentInputConnection(); if (ic != null) sendDownUpKeyEvents(KeyEvent.KEYCODE_DEL); } });
        del.setOnLongClickListener(new View.OnLongClickListener() { public boolean onLongClick(View v) { deleteWord(); return true; } });
        row.addView(del, weight(dp));
        row.addView(key("⏎", "Enter", new View.OnClickListener() { public void onClick(View v) { enter(); } }), weight(dp));
        root.addView(row, new LinearLayout.LayoutParams(-1, (int) (56 * dp)));
        return root;
    }
    LinearLayout.LayoutParams weight(float dp) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, -1, 1); p.setMargins((int) (4 * dp), 0, (int) (4 * dp), 0); return p; }
    Button key(String face, String what, View.OnClickListener on) {
        Button b = new Button(this); b.setText(face); b.setTextSize(20); b.setTextColor(Her.INK); b.setContentDescription(what); b.setAllCaps(false);
        GradientDrawable g = new GradientDrawable(); g.setColor(0xff22163a); g.setCornerRadius(18 * getResources().getDisplayMetrics().density); g.setStroke(2, 0x66e07ae0);
        b.setBackground(g); b.setOnClickListener(on); return b;
    }

    @Override public void onStartInputView(EditorInfo info, boolean restarting) { super.onStartInputView(info, restarting); listen(); }
    @Override public void onFinishInputView(boolean finishing) { stop(); super.onFinishInputView(finishing); }
    @Override public void onDestroy() { stop(); try { if (sr != null) sr.destroy(); } catch (Exception e) { } sr = null; super.onDestroy(); }

    void listen() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) { show("This phone has no speech recognizer to listen with."); return; }
        if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) { show("Open Nessari once and allow the microphone, then I can listen here."); return; }
        try {
            if (sr == null) { sr = SpeechRecognizer.createSpeechRecognizer(this); sr.setRecognitionListener(heard); }
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
            ArrayList<String> bias = new ArrayList<>(); bias.add("Nessari");
            i.putStringArrayListExtra("android.speech.extra.BIASING_STRINGS", bias);
            sr.startListening(i); live = true; show("Listening…"); if (mic != null) mic.setText("■");
        } catch (Exception e) { live = false; show("I couldn't start listening: " + e.getMessage()); }
    }
    void stop() { live = false; try { if (sr != null) sr.cancel(); } catch (Exception e) { } if (mic != null) mic.setText("🎤"); }
    void show(String s) { if (said != null) said.setText(s); }

    final RecognitionListener heard = new RecognitionListener() {
        public void onReadyForSpeech(Bundle b) { } public void onBeginningOfSpeech() { } public void onRmsChanged(float r) { }
        public void onBufferReceived(byte[] b) { } public void onEndOfSpeech() { } public void onEvent(int t, Bundle b) { }
        public void onPartialResults(Bundle b) { ArrayList<String> r = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION); if (r != null && !r.isEmpty()) show(r.get(0)); }
        public void onError(int e) {
            live = false; if (mic != null) mic.setText("🎤");
            show(e == SpeechRecognizer.ERROR_NO_MATCH || e == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ? "Didn't catch that. Tap 🎤 to try again." : "Listening stopped. Tap 🎤 to try again.");
        }
        public void onResults(Bundle b) {
            live = false; if (mic != null) mic.setText("🎤");
            ArrayList<String> r = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (r == null || r.isEmpty() || r.get(0).trim().isEmpty()) { show("Didn't catch that. Tap 🎤 to try again."); return; }
            final String raw = r.get(0).trim();
            show(raw);
            new Thread(new Runnable() { public void run() {
                String text = raw;
                try { String j = Her.post("/api/hearfix", new JSONObject().put("text", raw).toString(), 2500); if (j != null) { String t = new JSONObject(j).optString("text", ""); if (!t.trim().isEmpty()) text = t.trim(); } } catch (Exception e) { }
                final String done = text;
                ui.post(new Runnable() { public void run() { type(done); show("Typed. Tap 🎤 for more."); } });
            } }).start();
        }
    };

    /** Types it where the cursor is, with a space before it and a capital at the start of a sentence. */
    void type(String text) {
        InputConnection ic = getCurrentInputConnection(); if (ic == null) return;
        if (text.equalsIgnoreCase("new line") || text.equalsIgnoreCase("next line")) { ic.commitText("\n", 1); return; }
        text = text.replaceAll("(?i)\\s*\\bnew line\\b\\s*", "\n");
        CharSequence before = ic.getTextBeforeCursor(2, 0);
        String b = before == null ? "" : before.toString();
        boolean start = b.trim().isEmpty() || b.trim().matches(".*[.!?]$") || b.endsWith("\n");
        if (start && text.length() > 0) text = Character.toUpperCase(text.charAt(0)) + text.substring(1);
        if (b.length() > 0 && !Character.isWhitespace(b.charAt(b.length() - 1)) && !text.startsWith("\n")) text = " " + text;
        ic.commitText(text, 1);
    }
    void deleteWord() {
        InputConnection ic = getCurrentInputConnection(); if (ic == null) return;
        CharSequence before = ic.getTextBeforeCursor(64, 0); if (before == null || before.length() == 0) return;
        String b = before.toString(); int i = b.length();
        while (i > 0 && Character.isWhitespace(b.charAt(i - 1))) i--;
        while (i > 0 && !Character.isWhitespace(b.charAt(i - 1))) i--;
        ic.deleteSurroundingText(b.length() - i, 0);
    }
    void enter() {
        InputConnection ic = getCurrentInputConnection(); if (ic == null) return;
        EditorInfo e = getCurrentInputEditorInfo();
        int action = e == null ? EditorInfo.IME_ACTION_NONE : e.imeOptions & EditorInfo.IME_MASK_ACTION;
        boolean multi = e != null && (e.inputType & EditorInfo.TYPE_TEXT_FLAG_MULTI_LINE) != 0;
        if (!multi && action != EditorInfo.IME_ACTION_NONE && action != EditorInfo.IME_ACTION_UNSPECIFIED && (e.imeOptions & EditorInfo.IME_FLAG_NO_ENTER_ACTION) == 0) ic.performEditorAction(action);
        else sendDownUpKeyEvents(KeyEvent.KEYCODE_ENTER);
    }
    void back() {
        stop();
        try {
            if (Build.VERSION.SDK_INT >= 28 && switchToPreviousInputMethod()) return;
        } catch (Exception e) { }
        try { ((InputMethodManager) getSystemService(INPUT_METHOD_SERVICE)).showInputMethodPicker(); } catch (Exception e) { }
    }
}
