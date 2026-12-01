package com.darkly.nessari;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.CallLog;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.text.DateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Arrays;
import org.json.JSONObject;

/**
 * (2.3) "Ask Nessari": one spoken command from any screen, without leaving the app that's in front.
 *
 * Opened by her second Quick Settings tile, by the "Ask Nessari" icon (which Samsung's side key can open on a double
 * press), or as the phone's assistant. A small card at the bottom of the screen listens once, with the phone's own
 * recognizer (on the phone itself when Android has one, so it works with no signal). Her server works out what it
 * was (hands.js); this does it: the flashlight, the volume, the battery, the time, opening an app, and calling back
 * his last missed call. A call is only ever placed after his yes, said or tapped, every time. Anything else goes to
 * her: she comes up and answers it the usual way.
 */
public class Listen extends Activity implements RecognitionListener {
    static final int REQ_LOG = 31, REQ_CALL = 32;
    final Handler ui = new Handler(Looper.getMainLooper());
    SpeechRecognizer rec;
    boolean onDevice, ttsReady, confirming, done;
    TextToSpeech tts;
    TextView words;
    LinearLayout buttons;
    String callNumber, callName;
    JSONObject pending;
    Boolean torchOn;
    String torchId;
    CameraManager.TorchCallback torchWatch;

    int dp(float v) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics())); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        FrameLayout root = new FrameLayout(this);
        root.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { finishNow(); } });   // (a tap above the card: never mind)
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(18), dp(14), dp(18), dp(14));
        GradientDrawable bg = new GradientDrawable(); bg.setCornerRadius(dp(22)); bg.setColor(Color.parseColor("#F21C1428")); bg.setStroke(dp(1), Color.parseColor("#55E07AE0"));
        card.setBackground(bg); card.setElevation(dp(8)); card.setClickable(true);
        TextView who = new TextView(this); who.setText("Nessari"); who.setTextColor(Color.parseColor("#E07AE0")); who.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        words = new TextView(this); words.setTextColor(Color.parseColor("#EFE6FA")); words.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17); words.setPadding(0, dp(4), 0, 0);
        buttons = new LinearLayout(this); buttons.setOrientation(LinearLayout.HORIZONTAL); buttons.setGravity(Gravity.END); buttons.setVisibility(View.GONE);
        card.addView(who); card.addView(words); card.addView(buttons);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM);
        lp.setMargins(dp(12), 0, dp(12), dp(28));
        root.addView(card, lp);
        setContentView(root);

        tts = new TextToSpeech(getApplicationContext(), new TextToSpeech.OnInitListener() { public void onInit(int s) { ttsReady = s == TextToSpeech.SUCCESS; } });
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            public void onStart(String id) { }
            public void onDone(String id) { ui.post(new Runnable() { public void run() { afterSpeaking(); } }); }
            public void onError(String id) { ui.post(new Runnable() { public void run() { afterSpeaking(); } }); }
        });
        watchTorch();
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            show("I need the microphone. Open me once and allow it, then try again.");
            ui.postDelayed(new Runnable() { public void run() { finishNow(); } }, 3500);
            return;
        }
        listen();
    }

    // ---------------- hearing ----------------
    void listen() {
        stopRec();
        show(confirming ? "Say yes to call, or no." : "Listening…");
        try {
            onDevice = Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(this) && !triedCloud;
            rec = onDevice ? SpeechRecognizer.createOnDeviceSpeechRecognizer(this) : SpeechRecognizer.createSpeechRecognizer(this);
            rec.setRecognitionListener(this);
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag());
            i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            i.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
            i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            if (Build.VERSION.SDK_INT >= 33) i.putStringArrayListExtra("android.speech.extra.BIASING_STRINGS", new ArrayList<String>(Arrays.asList("Nessari", "Hey Nessari")));   // (2.5) lean toward her name, not "nasari"
            rec.startListening(i);
        } catch (Throwable t) { say("The phone's speech recognizer wouldn't start."); }
    }
    boolean triedCloud;
    void stopRec() { if (rec != null) { try { rec.cancel(); rec.destroy(); } catch (Throwable t) { } rec = null; } }

    public void onReadyForSpeech(Bundle p) { }
    public void onBeginningOfSpeech() { }
    public void onRmsChanged(float r) { }
    public void onBufferReceived(byte[] b) { }
    public void onEndOfSpeech() { }
    public void onEvent(int t, Bundle p) { }
    public void onPartialResults(Bundle r) { String t = first(r); if (t.length() > 0) show(t + "…"); }
    public void onResults(Bundle r) {
        String t = first(r);
        if (confirming) { answer(t); return; }
        if (t.length() == 0) { say("I didn't catch that."); return; }
        show(t);
        ask(t);
    }
    public void onError(int e) {
        // The phone's own recognizer has no words for this language yet: try Android's usual one (it may need a signal).
        if (onDevice && !triedCloud && (e == 12 || e == 13 || e == SpeechRecognizer.ERROR_CLIENT || e == 10)) { triedCloud = true; listen(); return; }
        if (confirming) { answer(""); return; }
        if (e == SpeechRecognizer.ERROR_NO_MATCH || e == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) say("I didn't catch that.");
        else if (e == SpeechRecognizer.ERROR_NETWORK || e == SpeechRecognizer.ERROR_NETWORK_TIMEOUT) say("I can't hear words without a signal on this phone yet. In Settings, download the offline speech language.");
        else say("The speech recognizer stopped (" + e + ").");
    }
    static String first(Bundle r) {
        ArrayList<String> l = r == null ? null : r.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return l == null || l.isEmpty() || l.get(0) == null ? "" : l.get(0).trim();
    }

    // ---------------- what it was: her server knows ----------------
    void ask(final String text) {
        new Thread(new Runnable() { public void run() {
            JSONObject a;
            try { a = new JSONObject(Pip.http("POST", "http://127.0.0.1:3000/api/hands", MainActivity.obj("text", text).toString(), 15000)); }
            catch (Throwable t) { a = MainActivity.obj("act", "her", "text", text); }        // (her server isn't up: she'll take it when she is)
            final JSONObject j = a;
            ui.post(new Runnable() { public void run() { act(j, text); } });
        } }).start();
    }
    void act(JSONObject a, String text) {
        String what = a.optString("act");
        try {
            if (what.equals("said")) say(a.optString("said", "Done."));
            else if (what.equals("torch")) torch(a.isNull("on") ? null : a.optBoolean("on"));
            else if (what.equals("volume")) volume(a.optString("dir"));
            else if (what.equals("battery")) battery();
            else if (what.equals("time")) say("It's " + DateFormat.getTimeInstance(DateFormat.SHORT).format(new Date()) + ".");
            else if (what.equals("home")) { startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); finishNow(); }
            else if (what.equals("open")) { if (!open(a.optString("app"))) her(a.optString("text", text)); }
            else if (what.equals("missed_who") || what.equals("call_missed") || what.equals("call_last")) calls(a);
            else if (what.equals("none")) say("I didn't catch that.");
            else her(a.optString("text", text));
        } catch (Throwable t) { say("That didn't work: " + t.getMessage()); }
    }

    // ---------------- the phone's own things ----------------
    void watchTorch() {
        try {
            CameraManager cm = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
            for (String id : cm.getCameraIdList()) {
                CameraCharacteristics c = cm.getCameraCharacteristics(id);
                Boolean f = c.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                Integer facing = c.get(CameraCharacteristics.LENS_FACING);
                if (Boolean.TRUE.equals(f) && facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) { torchId = id; break; }
            }
            torchWatch = new CameraManager.TorchCallback() {
                @Override public void onTorchModeChanged(String id, boolean on) { if (id.equals(torchId)) torchOn = on; }
            };
            cm.registerTorchCallback(torchWatch, ui);
        } catch (Throwable t) { }
    }
    void torch(Boolean on) throws Exception {
        if (torchId == null) { say("This phone has no flashlight I can reach."); return; }
        boolean to = on != null ? on : !(torchOn != null && torchOn);
        ((CameraManager) getSystemService(Context.CAMERA_SERVICE)).setTorchMode(torchId, to);
        say(to ? "Flashlight on." : "Flashlight off.");
    }
    void volume(String dir) {
        AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        int how = dir.equals("up") ? AudioManager.ADJUST_RAISE : dir.equals("down") ? AudioManager.ADJUST_LOWER : dir.equals("mute") ? AudioManager.ADJUST_MUTE : AudioManager.ADJUST_UNMUTE;
        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, how, AudioManager.FLAG_SHOW_UI);
        if (dir.equals("mute")) { show("Muted."); ui.postDelayed(new Runnable() { public void run() { finishNow(); } }, 1200); return; }
        say(dir.equals("unmute") ? "Sound's back on." : dir.equals("up") ? "Louder." : "Quieter.");
    }
    void battery() {
        BatteryManager bm = (BatteryManager) getSystemService(Context.BATTERY_SERVICE);
        int pct = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
        say("The battery is at " + pct + " percent" + (bm.isCharging() ? ", and charging." : "."));
    }
    boolean open(String name) {
        String q = norm(name);
        if (q.length() == 0) return false;
        PackageManager pm = getPackageManager();
        List<ResolveInfo> all = pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0);
        ResolveInfo exact = null, starts = null; int startsCount = 0;
        for (ResolveInfo r : all) {
            String l = norm(String.valueOf(r.loadLabel(pm)));
            if (l.equals(q)) { exact = r; break; }
            if (l.startsWith(q)) { starts = r; startsCount++; }
        }
        ResolveInfo r = exact != null ? exact : startsCount == 1 ? starts : null;
        if (r == null) return false;
        Intent i = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setClassName(r.activityInfo.packageName, r.activityInfo.name)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        startActivity(i);
        show("Opening " + r.loadLabel(pm) + ".");
        ui.postDelayed(new Runnable() { public void run() { finishNow(); } }, 700);
        return true;
    }
    static String norm(String s) { return s.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ").trim(); }

    // ---------------- calls: only ever after his yes ----------------
    void calls(JSONObject a) {
        if (checkSelfPermission(Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED) {
            pending = a; show("Android will ask whether I may see your call log.");
            requestPermissions(new String[] { Manifest.permission.READ_CALL_LOG }, REQ_LOG);
            return;
        }
        String kind = a.optString("act");
        int type = kind.equals("call_last") ? CallLog.Calls.OUTGOING_TYPE : CallLog.Calls.MISSED_TYPE;
        Cursor c = null;
        try {
            c = getContentResolver().query(CallLog.Calls.CONTENT_URI, new String[] { CallLog.Calls.NUMBER, CallLog.Calls.CACHED_NAME, CallLog.Calls.DATE },
                CallLog.Calls.TYPE + "=?", new String[] { String.valueOf(type) }, CallLog.Calls.DATE + " DESC");
            if (c == null || !c.moveToFirst()) { say(type == CallLog.Calls.MISSED_TYPE ? "You have no missed calls." : "You haven't called anyone yet."); return; }
            callNumber = c.getString(0); callName = c.getString(1);
            long when = c.getLong(2);
            if (callNumber == null || callNumber.trim().length() == 0) { say("That call came from a hidden number, so I can't call it back."); return; }
            String who = callName != null && callName.trim().length() > 0 ? callName : spaced(callNumber);
            String at = DateFormat.getTimeInstance(DateFormat.SHORT).format(new Date(when));
            if (kind.equals("missed_who")) { say("Your last missed call was from " + who + ", at " + at + "."); return; }
            confirming = true;
            showButtons();
            say((kind.equals("call_last") ? "Call " : "Call back ") + who + "?");      // then it listens for his yes (afterSpeaking)
        } finally { if (c != null) c.close(); }
    }
    static String spaced(String n) { return n.replaceAll("(\\d)", "$1 ").trim(); }      // (read out a digit at a time)
    void showButtons() {
        buttons.removeAllViews(); buttons.setVisibility(View.VISIBLE);
        Button no = new Button(this); no.setText("Cancel"); no.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { answer("no"); } });
        Button yes = new Button(this); yes.setText("Call"); yes.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { answer("yes"); } });
        buttons.addView(no); buttons.addView(yes);
    }
    void answer(String t) {
        if (!confirming) return;
        confirming = false; stopRec(); buttons.setVisibility(View.GONE);
        String s = norm(t);
        if (s.matches("(yes|yeah|yep|yup|sure|ok|okay|call|call (them|him|her|it)|do it|go ahead|please)( please)?")) placeCall();
        else say("Okay, not calling.");
    }
    void placeCall() {
        if (checkSelfPermission(Manifest.permission.CALL_PHONE) != PackageManager.PERMISSION_GRANTED) {
            show("Android will ask whether I may place calls.");
            requestPermissions(new String[] { Manifest.permission.CALL_PHONE }, REQ_CALL);
            return;
        }
        startActivity(new Intent(Intent.ACTION_CALL, Uri.parse("tel:" + Uri.encode(callNumber))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        finishNow();
    }
    @Override public void onRequestPermissionsResult(int req, String[] perms, int[] got) {
        boolean ok = got.length > 0 && got[0] == PackageManager.PERMISSION_GRANTED;
        if (req == REQ_LOG) { if (ok && pending != null) calls(pending); else say("Without your call log I can't tell who called."); pending = null; }
        if (req == REQ_CALL) {
            if (ok) placeCall();
            else {                                                         // (no: the phone app opens with the number in, and he presses call)
                startActivity(new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + Uri.encode(callNumber))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                finishNow();
            }
        }
    }

    // ---------------- anything else: she answers it ----------------
    void her(String text) {
        startActivity(new Intent(this, MainActivity.class).putExtra("say", text).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        finishNow();
    }

    // ---------------- the card and her voice ----------------
    void show(String t) { words.setText(t); }
    void say(String t) {
        show(t);
        if (ttsReady) { tts.speak(t, TextToSpeech.QUEUE_FLUSH, null, "n" + System.nanoTime()); return; }
        ui.postDelayed(new Runnable() { public void run() { afterSpeaking(); } }, confirming ? 600 : 2600);
    }
    void afterSpeaking() {
        if (done) return;
        if (confirming) listen();                                          // (his yes or no)
        else ui.postDelayed(new Runnable() { public void run() { finishNow(); } }, 700);
    }
    void finishNow() { if (done) return; done = true; stopRec(); finish(); }
    @Override protected void onPause() { super.onPause(); if (isFinishing()) stopRec(); }
    @Override protected void onDestroy() {
        super.onDestroy(); stopRec();
        try { tts.stop(); tts.shutdown(); } catch (Throwable t) { }
        try { if (torchWatch != null) ((CameraManager) getSystemService(Context.CAMERA_SERVICE)).unregisterTorchCallback(torchWatch); } catch (Throwable t) { }
    }
}
