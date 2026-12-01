package com.darkly.nessari;

import android.Manifest;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.BatteryManager;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.util.Base64;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Arrays;
import java.util.Set;

/**
 * Nessari's own app. Her page (served by her server in Termux, on this same phone) fills the screen, and this
 * app holds the Android permissions itself, so there is no browser in between to ask, block or throttle.
 *
 * What the page gets that a browser would not give it:
 *   - the microphone and camera without a per-site permission, and still after the screen goes off
 *   - the phone's own speech recognizer and voice (a WebView has no Web Speech of its own)
 *   - her face over the lock screen, the screen kept on, the backlight dimmed
 *   - starting her in Termux with one tap
 * The page reaches all of this through window.NessariApp (see public/native.js).
 */
public class MainActivity extends Activity {
    static final String HOME = "http://127.0.0.1:3000/";
    static final String VERSION = "2.8";
    static volatile MainActivity live;          // (app 2.7: so her notification reader and morning hello can reach her page)
    static final String TERMUX_RUN = "com.termux.permission.RUN_COMMAND";
    static final int REQ_PERMS = 1, REQ_FILE = 2, REQ_TERMUX = 3;

    final Handler ui = new Handler(Looper.getMainLooper());
    WebView web;
    AudioManager audio;
    SharedPreferences prefs;
    boolean waiting, atHome, gone, probing, asking;
    long askedAt, voiceRebuiltAt, aliveAt, loudUntil;
    boolean segmented, segHeard; int segDeaf;      // one long listen that reports each sentence as it ends (Android 13+), instead of a new listen every couple of seconds

    PermissionRequest webAsk;
    GeolocationPermissions.Callback geoCb;
    String geoOrigin;
    ValueCallback<Uri[]> fileCb;

    TextToSpeech tts;
    boolean ttsReady, ttsFailed;
    final ArrayList<Object[]> ttsWaiting = new ArrayList<Object[]>();
    Set<Voice> voiceSet;
    String voiceNow = "";

    Senses senses;

    SpeechRecognizer sr;
    String srName = "";            // which service the current recognizer is
    String srWant = "";            // the page's choice ("" = pick for me)
    int srPick, srFails;           // which of the candidates is in use, and hard failures in a row
    boolean srLive, muted;

    // (2.2) while her own screen is in front, her pop-up leaves "working" to her face (Pip.java)
    @Override protected void onResume() { super.onResume(); Pip.herScreen = true; Pip.again(); js("locked", obj("locked", Her.locked(this))); }
    @Override protected void onPause() { Pip.herScreen = false; Pip.again(); super.onPause(); }
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // her offline brain runs as a child of this app from here on (see BrainHost): on the fast cores while she is on the screen
        try { BrainHost.start(getFilesDir(), getCacheDir(), getApplicationInfo().nativeLibraryDir, VERSION); } catch (Throwable t) { }
        // and her server too, once robot-app has packed it in (see ServerHost): Android closing Termux no longer takes it along
        try { ServerHost.start(getFilesDir(), getCacheDir(), getApplicationInfo().nativeLibraryDir); } catch (Throwable t) { }
        sayFrom(getIntent());
        live = this;
        Notes.changed = new Runnable() { public void run() { js("notes", new JSONObject()); } };
        wakeFrom(getIntent());
        Window w = getWindow();
        w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        else w.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        w.setStatusBarColor(Color.BLACK);
        w.setNavigationBarColor(Color.BLACK);
        sixtyHertz(w);
        audio = (AudioManager) getSystemService(AUDIO_SERVICE);
        prefs = getSharedPreferences("nessari", MODE_PRIVATE);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        if (prefs.getBoolean("hushed", false)) {              // she was killed while the listening beep was muted: put the sound back
            for (int st : BEEP_STREAMS) { try { audio.adjustStreamVolume(st, AudioManager.ADJUST_UNMUTE, 0); } catch (Exception e) { } }
            prefs.edit().remove("hushed").apply();
        }
        srPick = prefs.getInt("srPick", 0);
        senses = new Senses(getApplicationContext(), audio, prefs, new Senses.Out() { public void send(String fn, JSONObject o) { js(fn, o); } });
        WebView.setWebContentsDebuggingEnabled(true);
        makeWeb();
        startVoice();
        firstAsk();
        keepAlive();
        if (prefs.getBoolean("fullscreen", true)) fullscreen(true);
    }

    /** The S22 redraws its screen up to 120 times a second. Her face draws at 30 at most, so the extra refreshes only
     *  cost processor time and heat (the screen's compositor was at half a core with her eyes resting). Asks Android
     *  for the screen's 60 Hz mode while she is on it; the rest of the phone is left as it was. */
    void sixtyHertz(Window w) {
        try {
            android.view.Display d = getWindowManager().getDefaultDisplay();
            android.view.Display.Mode now = d.getMode(), best = null;
            for (android.view.Display.Mode m : d.getSupportedModes()) {
                if (m.getPhysicalWidth() != now.getPhysicalWidth() || m.getPhysicalHeight() != now.getPhysicalHeight()) continue;
                if (m.getRefreshRate() < 59f) continue;
                if (best == null || m.getRefreshRate() < best.getRefreshRate()) best = m;
            }
            WindowManager.LayoutParams lp = w.getAttributes();
            if (best != null) lp.preferredDisplayModeId = best.getModeId();
            lp.preferredRefreshRate = best != null ? best.getRefreshRate() : 60f;
            w.setAttributes(lp);
        } catch (Throwable t) { }
    }

    // ------------------------------------------------------------------ her page

    void makeWeb() {
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);      // she may speak and play sounds without being touched first
        s.setGeolocationEnabled(true);
        s.setAllowFileAccess(false);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        s.setUserAgentString(s.getUserAgentString() + " NessariApp/" + VERSION);
        web.addJavascriptInterface(new Bridge(), "NessariApp");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        setContentView(web);
        atHome = false; waiting = false;
        open();
    }

    /** Load her page if her server answers; otherwise show the "asleep" page and keep trying. */
    void open() {
        if (probing) return;
        probing = true;
        new Thread(new Runnable() { public void run() {
            final boolean up = serverUp();
            ui.post(new Runnable() { public void run() {
                probing = false;
                if (gone || web == null) return;
                if (up) { waiting = false; atHome = true; web.loadUrl(HOME); }
                else {
                    if (!waiting) { waiting = true; atHome = false; web.loadDataWithBaseURL("http://asleep.invalid/", ASLEEP, "text/html", "utf-8", null); }
                    ui.postDelayed(new Runnable() { public void run() { if (waiting) open(); } }, 1500);
                }
            } });
        } }).start();
    }

    static boolean serverUp() {
        Socket s = new Socket();
        try { s.connect(new InetSocketAddress("127.0.0.1", 3000), 700); return true; }
        catch (Exception e) { return false; }
        finally { try { s.close(); } catch (Exception e) { } }
    }

    static boolean local(Uri u) {
        String h = u == null ? null : u.getHost();
        return h != null && (h.equals("127.0.0.1") || h.equals("localhost"));
    }

    class Client extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (!r.isForMainFrame() || local(r.getUrl())) return false;
            try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception e) { }   // anything that isn't her opens outside
            return true;
        }
        @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (r.isForMainFrame() && local(r.getUrl())) open();          // her server isn't up (yet): wait for it
        }
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            // Android threw the page away (out of memory, usually while the brain was thinking): start it again.
            try { ((ViewGroup) v.getParent()).removeView(v); v.destroy(); } catch (Exception e) { }
            web = null;
            makeWeb();
            return true;
        }
    }

    class Chrome extends WebChromeClient {
        @Override public void onPermissionRequest(final PermissionRequest req) {
            ui.post(new Runnable() { public void run() { pageAsks(req); } });
        }
        @Override public void onPermissionRequestCanceled(PermissionRequest req) { if (webAsk == req) webAsk = null; }
        @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
            if (has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION)) { cb.invoke(origin, true, false); return; }
            if (asking) { cb.invoke(origin, false, false); return; }
            geoCb = cb; geoOrigin = origin;
            ask(new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION });
        }
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (fileCb != null) fileCb.onReceiveValue(null);
            fileCb = cb;
            try { startActivityForResult(p.createIntent(), REQ_FILE); }
            catch (Exception e) { fileCb = null; cb.onReceiveValue(null); }
            return true;
        }
        @Override public Bitmap getDefaultVideoPoster() { return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888); }
    }

    // ------------------------------------------------------------------ permissions

    boolean has(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }

    /** The page wants the microphone or camera: ask Android once, then say yes for good. */
    void pageAsks(PermissionRequest req) {
        if (!local(req.getOrigin())) { req.deny(); return; }
        ArrayList<String> need = new ArrayList<String>();
        for (String r : req.getResources()) {
            if (r.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE) && !has(Manifest.permission.RECORD_AUDIO)) need.add(Manifest.permission.RECORD_AUDIO);
            if (r.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE) && !has(Manifest.permission.CAMERA)) need.add(Manifest.permission.CAMERA);
        }
        if (need.isEmpty()) { pageGets(req); return; }
        if (webAsk != null) { try { webAsk.deny(); } catch (Exception e) { } }
        webAsk = req;
        ask(need.toArray(new String[0]));                  // (if a question is already open, at first start, the page gets its answer when that one is answered)
    }

    void pageGets(PermissionRequest req) {
        ArrayList<String> ok = new ArrayList<String>();
        for (String r : req.getResources()) {
            if (r.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE) && has(Manifest.permission.RECORD_AUDIO)) ok.add(r);
            if (r.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE) && has(Manifest.permission.CAMERA)) ok.add(r);
        }
        try { if (ok.isEmpty()) req.deny(); else req.grant(ok.toArray(new String[0])); } catch (Exception e) { }
    }

    void ask(String[] list) {
        if (asking) return;                                // Android takes one question at a time
        asking = true; askedAt = SystemClock.elapsedRealtime();
        requestPermissions(list, REQ_PERMS);
    }

    /** At start: the microphone, camera and notification questions in one go. */
    void firstAsk() {
        ArrayList<String> need = new ArrayList<String>();
        for (String p : new String[] { Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA })
            if (!has(p) && !prefs.getBoolean("blocked:" + p, false)) need.add(p);
        if (Build.VERSION.SDK_INT >= 33 && !has(Manifest.permission.POST_NOTIFICATIONS) && !prefs.getBoolean("askedNotify", false)) {
            need.add(Manifest.permission.POST_NOTIFICATIONS);
            prefs.edit().putBoolean("askedNotify", true).apply();
        }
        if (!need.isEmpty()) ask(need.toArray(new String[0]));
    }

    /** "granted", "prompt" (Android will ask), or "denied" (refused for good: only the Settings app can change it). */
    String state(String p) {
        if (has(p)) return "granted";
        return prefs.getBoolean("blocked:" + p, false) ? "denied" : "prompt";
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        if (code == REQ_TERMUX) { if (has(TERMUX_RUN)) startHer(); else note("Android didn't let me start her. Open Termux and type: robot"); return; }
        // Refused at once, with no question shown and none allowed: Android has it blocked. (A refusal after a
        // question, a dismissed question, or "only this time" running out all still allow asking again.)
        boolean instant = SystemClock.elapsedRealtime() - askedAt < 400;
        SharedPreferences.Editor ed = prefs.edit();
        for (int i = 0; i < names.length && i < results.length; i++) {
            boolean blocked = results[i] != PackageManager.PERMISSION_GRANTED && instant && !shouldShowRequestPermissionRationale(names[i]);
            if (blocked) ed.putBoolean("blocked:" + names[i], true); else ed.remove("blocked:" + names[i]);
        }
        ed.apply();
        asking = false;
        if (webAsk != null) { pageGets(webAsk); webAsk = null; }
        if (geoCb != null) {
            geoCb.invoke(geoOrigin, has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION), false);
            geoCb = null;
        }
        keepAlive();
        js("perms", new JSONObject());
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code == REQ_FILE && fileCb != null) { fileCb.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data)); fileCb = null; }
    }

    void keepAlive() {
        // (started the plain way while she is on screen: if Android refuses the notification, nothing crashes)
        try { startService(new Intent(this, KeepAlive.class)); }
        catch (Exception e) { try { startForegroundService(new Intent(this, KeepAlive.class)); } catch (Exception e2) { } }
    }

    // ------------------------------------------------------------------ talking to the page

    void js(final String fn, final JSONObject o) {
        ui.post(new Runnable() { public void run() {
            if (web == null || !atHome) return;
            web.evaluateJavascript("window.NessariNative&&NessariNative." + fn + "&&NessariNative." + fn + "(" + o.toString() + ")", null);
        } });
    }

    static JSONObject obj(Object... kv) {
        JSONObject o = new JSONObject();
        try { for (int i = 0; i + 1 < kv.length; i += 2) o.put(String.valueOf(kv[i]), kv[i + 1]); } catch (Exception e) { }
        return o;
    }

    /** A line on the "asleep" page. */
    void note(final String text) {
        ui.post(new Runnable() { public void run() {
            if (web != null && waiting) web.evaluateJavascript("window.note&&note(" + JSONObject.quote(text) + ")", null);
        } });
    }

    // ------------------------------------------------------------------ her voice

    void startVoice() {
        tts = new TextToSpeech(getApplicationContext(), new TextToSpeech.OnInitListener() { public void onInit(final int status) {
            ui.post(new Runnable() { public void run() { voiceReady(status == TextToSpeech.SUCCESS); } });
        } });
    }

    void voiceReady(boolean ok) {
        ttsReady = ok; ttsFailed = !ok;
        if (ok) {
            try { tts.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()); } catch (Exception e) { }
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String id) { js("tts", obj("t", "start", "id", id)); }
                @Override public void onDone(String id) { js("tts", obj("t", "end", "id", id)); }
                @Override public void onError(String id) { js("tts", obj("t", "error", "id", id, "error", "synthesis-failed")); }
                @Override public void onError(String id, int code) {
                    String why = code == TextToSpeech.ERROR_NETWORK || code == TextToSpeech.ERROR_NETWORK_TIMEOUT ? "network"
                        : code == TextToSpeech.ERROR_NOT_INSTALLED_YET ? "voice-unavailable" : "synthesis-failed";
                    js("tts", obj("t", "error", "id", id, "error", why, "code", code));
                }
                @Override public void onStop(String id, boolean interrupted) { js("tts", obj("t", "error", "id", id, "error", interrupted ? "interrupted" : "canceled")); }
                @Override public void onRangeStart(String id, int start, int end, int frame) { js("tts", obj("t", "boundary", "id", id, "i", start)); }
            });
        }
        ArrayList<Object[]> q = new ArrayList<Object[]>(ttsWaiting);
        ttsWaiting.clear();
        for (Object[] a : q) say((String) a[0], (String) a[1], (Float) a[2], (Float) a[3], (Float) a[4], (String) a[5]);
        js("tts", obj("t", ok ? "ready" : "failed"));
    }

    static float clamp(float v, float lo, float hi) { return v != v ? lo : Math.max(lo, Math.min(hi, v)); }

    void say(String id, String text, float rate, float pitch, float volume, String voice) {
        loudUntil = SystemClock.elapsedRealtime() + 1500; unhush.run();      // her voice: the sound comes back first
        if (ttsFailed) { js("tts", obj("t", "error", "id", id, "error", "synthesis-unavailable")); return; }
        if (!ttsReady) { ttsWaiting.add(new Object[] { id, text, rate, pitch, volume, voice }); return; }
        try {
            if (voice == null) voice = "";
            if (!voice.equals(voiceNow)) {
                Voice pick = null;
                if (voice.length() > 0) for (Voice v : voices()) if (v.getName().equals(voice)) { pick = v; break; }
                if (pick == null) pick = tts.getDefaultVoice();
                if (pick != null) tts.setVoice(pick);
                voiceNow = voice;
            }
            tts.setSpeechRate(clamp(rate, 0.1f, 4f));
            tts.setPitch(clamp(pitch, 0.1f, 2.5f));
            Bundle p = new Bundle();
            p.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, clamp(volume, 0f, 1f));
            if (tts.speak(text, TextToSpeech.QUEUE_ADD, p, id) == TextToSpeech.SUCCESS) return;
        } catch (Exception e) { }
        // The voice engine didn't take it (it was updated or killed): connect to it again and say it then. Not more than once a minute.
        if (SystemClock.elapsedRealtime() - voiceRebuiltAt > 60000 || voiceRebuiltAt == 0) {
            voiceRebuiltAt = SystemClock.elapsedRealtime();
            try { tts.shutdown(); } catch (Exception e) { }
            ttsReady = false; voiceSet = null; voiceNow = "";
            ttsWaiting.add(new Object[] { id, text, rate, pitch, volume, voice });
            startVoice();
        } else js("tts", obj("t", "error", "id", id, "error", "synthesis-failed"));
    }

    Set<Voice> voices() {
        if (voiceSet == null || voiceSet.isEmpty()) { try { voiceSet = tts.getVoices(); } catch (Exception e) { } }
        if (voiceSet == null) voiceSet = new java.util.HashSet<Voice>();
        return voiceSet;
    }

    // ------------------------------------------------------------------ her ears (the phone's own speech recognizer)

    /** The speech services on this phone, best first: Google's speech service, the Google app, then whatever Android defaults to. */
    List<String> recognizers() {
        ArrayList<String> out = new ArrayList<String>();
        try {
            List<ResolveInfo> all = getPackageManager().queryIntentServices(new Intent("android.speech.RecognitionService"), 0);
            String[] like = { "com.google.android.tts", "com.google.android.googlequicksearchbox" };
            for (String pkg : like) for (ResolveInfo r : all) if (r.serviceInfo != null && pkg.equals(r.serviceInfo.packageName)) out.add(new ComponentName(r.serviceInfo.packageName, r.serviceInfo.name).flattenToShortString());
            for (ResolveInfo r : all) if (r.serviceInfo != null) { String c = new ComponentName(r.serviceInfo.packageName, r.serviceInfo.name).flattenToShortString(); if (!out.contains(c)) out.add(c); }
        } catch (Exception e) { }
        if (Build.VERSION.SDK_INT >= 31) { try { if (SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) out.add("on-device"); } catch (Throwable e) { } }
        out.add("default");
        return out;
    }

    void dropRecognizer() {
        if (sr != null) { try { sr.cancel(); } catch (Exception e) { } try { sr.destroy(); } catch (Exception e) { } }
        sr = null; srLive = false;
        ui.removeCallbacks(noAnswer);
    }

    void hear(String lang, boolean partial, boolean offline, boolean quiet, String want) { hear(lang, partial, offline, quiet, want, false); }
    void hear(String lang, boolean partial, boolean offline, boolean quiet, String want, boolean keepOn) {
        if (!has(Manifest.permission.RECORD_AUDIO)) {
            if (!"denied".equals(state(Manifest.permission.RECORD_AUDIO))) ask(new String[] { Manifest.permission.RECORD_AUDIO });
            heard(obj("t", "error", "error", "not-allowed", "mine", true)); heard(obj("t", "end")); return;
        }
        if (want == null) want = "";
        if (!want.equals(srWant)) { srWant = want; srFails = 0; }
        // A new recognizer for every listen: reusing one after it has finished (or been cancelled) left some
        // services silent, with no answer at all.
        dropRecognizer();
        try {
            {
                List<String> all = recognizers();
                String name = srWant.length() > 0 && all.contains(srWant) ? srWant : all.get(srPick % all.size());
                if (name.equals("on-device") && Build.VERSION.SDK_INT >= 31) sr = SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
                else if (name.equals("default")) {
                    if (!SpeechRecognizer.isRecognitionAvailable(this)) { heard(obj("t", "error", "error", "service-not-allowed", "service", name)); heard(obj("t", "end")); srPick++; return; }
                    sr = SpeechRecognizer.createSpeechRecognizer(this);
                }
                else sr = SpeechRecognizer.createSpeechRecognizer(this, ComponentName.unflattenFromString(name));
                srName = name;
                sr.setRecognitionListener(new Ears());
            }
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang == null || lang.length() == 0 ? "en-US" : lang);
            i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, partial);
            i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
            if (Build.VERSION.SDK_INT >= 33) i.putStringArrayListExtra("android.speech.extra.BIASING_STRINGS", new ArrayList<String>(Arrays.asList("Nessari", "Hey Nessari")));   // (2.5) lean toward her name, not "nasari"
            if (offline) i.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
            // Listening all the time: ask for one long listen that hands over each sentence as it ends, rather than a
            // new listen (and a new beep) every couple of seconds. Not every service can; one that can't is noted and
            // asked the ordinary way from then on.
            segmented = keepOn && Build.VERSION.SDK_INT >= 33 && !prefs.getBoolean("noSeg:" + srName, false);
            segHeard = false; segDeaf = 0;
            if (segmented) {
                i.putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS);
                i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1200);
                i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1200);
            }
            if (quiet) hush(); else unhush.run();
            srLive = true;
            sr.startListening(i);
            ui.removeCallbacks(noAnswer);
            ui.postDelayed(noAnswer, 6000);
        } catch (Throwable e) {
            dropRecognizer(); srPick++;
            heard(obj("t", "error", "error", "service-not-allowed", "service", srName, "detail", String.valueOf(e.getMessage()))); heard(obj("t", "end"));
        }
    }

    void heard(JSONObject o) { js("sr", o); }

    void noLongListens(String why) {
        if (!srLive) return;
        prefs.edit().putBoolean("noSeg:" + srName, true).apply();
        String was = srName;
        dropRecognizer(); unhushSoon();
        heard(obj("t", "note", "text", "the speech service " + was + " doesn't do long listens (" + why + "); using short ones"));
        heard(obj("t", "error", "error", "aborted", "code", -2, "service", was)); heard(obj("t", "end"));
    }

    /** The speech service was asked to listen and said nothing back at all: drop it, and after two in a row try the next one. */
    final Runnable noAnswer = new Runnable() { public void run() {
        if (!srLive) return;
        String was = srName;
        dropRecognizer(); unhush.run();
        if (++srFails >= 2 && srWant.length() == 0) { srFails = 0; srPick++; prefs.edit().putInt("srPick", srPick).apply(); }
        heard(obj("t", "note", "text", "the speech service " + was + " didn't answer; starting it again"));
        heard(obj("t", "error", "error", "aborted", "code", -1, "service", was));
        heard(obj("t", "end"));
    } };

    /**
     * Some speech services beep every time they start listening and again when they stop, and when she is
     * listening all the time that is a beep every couple of seconds. So the phone's sounds are muted for as long
     * as she is listening, and come back the moment she has something to say or play (or stops listening).
     * (This used to skip the muting whenever "music was playing", and her own page counts as playing: it never muted.)
     */
    static final int[] BEEP_STREAMS = { AudioManager.STREAM_MUSIC, AudioManager.STREAM_SYSTEM, AudioManager.STREAM_NOTIFICATION };
    final Runnable unhush = new Runnable() { public void run() {
        ui.removeCallbacks(this);
        if (!muted) return;
        muted = false;
        for (int st : BEEP_STREAMS) { try { audio.adjustStreamVolume(st, AudioManager.ADJUST_UNMUTE, 0); } catch (Exception e) { } }
        prefs.edit().remove("hushed").apply();
    } };
    void hush() {
        ui.removeCallbacks(unhush);
        if (muted || SystemClock.elapsedRealtime() < loudUntil || (tts != null && tts.isSpeaking())) return;
        prefs.edit().putBoolean("hushed", true).commit();     // written first: if she is killed while it's muted, the next start undoes it
        muted = true;
        for (int st : BEEP_STREAMS) { try { audio.adjustStreamVolume(st, AudioManager.ADJUST_MUTE, 0); } catch (Exception e) { } }
    }
    /** A listen just ended. Another usually starts within a fraction of a second, so the sound stays off across the gap. */
    void unhushSoon() { ui.removeCallbacks(unhush); ui.postDelayed(unhush, 900); }

    class Ears implements RecognitionListener {
        @Override public void onReadyForSpeech(Bundle b) { ui.removeCallbacks(noAnswer); aliveAt = SystemClock.elapsedRealtime(); heard(obj("t", "start", "service", srName)); }
        @Override public void onBeginningOfSpeech() { heard(obj("t", "speechstart")); }
        @Override public void onRmsChanged(float db) {      // proof of life every few seconds, so a long quiet listen isn't taken for a dead one
            long t = SystemClock.elapsedRealtime();
            if (t - aliveAt > 4000) { aliveAt = t; heard(obj("t", "alive")); }
        }
        @Override public void onBufferReceived(byte[] b) { }
        @Override public void onEndOfSpeech() {
            heard(obj("t", "speechend"));
            // In a long listen every stretch of speech should produce words. If speech keeps ending with nothing to
            // show for it, this service doesn't really do long listens: stop asking it to.
            if (segmented && !segHeard && ++segDeaf >= 3) noLongListens("it heard speech three times and reported nothing");
        }
        @Override public void onSegmentResults(Bundle b) {
            if (!srLive) return;
            srFails = 0; segHeard = true; segDeaf = 0; aliveAt = SystemClock.elapsedRealtime();
            ArrayList<String> l = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            float[] c = b == null ? null : b.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES);
            if (l != null && !l.isEmpty() && l.get(0) != null && l.get(0).trim().length() > 0)
                heard(obj("t", "result", "text", l.get(0), "conf", (double) (c != null && c.length > 0 ? c[0] : 0f), "service", srName, "more", true));
        }
        @Override public void onEndOfSegmentedSession() {
            if (!srLive) return;
            ui.removeCallbacks(noAnswer);
            srLive = false; unhushSoon();
            heard(obj("t", "end"));
        }
        @Override public void onEvent(int type, Bundle b) { }
        @Override public void onPartialResults(Bundle b) {
            ArrayList<String> l = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (l != null && !l.isEmpty() && l.get(0) != null && l.get(0).trim().length() > 0) { segHeard = true; segDeaf = 0; heard(obj("t", "partial", "text", l.get(0))); }
        }
        @Override public void onResults(Bundle b) {
            if (!srLive) return;                              // (some services report the end of one listen twice)
            ui.removeCallbacks(noAnswer);
            srLive = false; srFails = 0; unhushSoon();
            ArrayList<String> l = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            float[] c = b == null ? null : b.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES);
            if (l == null || l.isEmpty() || l.get(0) == null || l.get(0).trim().length() == 0) heard(obj("t", "error", "error", "no-speech", "code", 7));
            else heard(obj("t", "result", "text", l.get(0), "conf", (double) (c != null && c.length > 0 ? c[0] : 0f), "alts", new JSONArray(l), "service", srName));
            heard(obj("t", "end"));
        }
        @Override public void onError(int code) {
            if (!srLive) return;
            ui.removeCallbacks(noAnswer);
            srLive = false; unhushSoon();
            String why;
            switch (code) {
                case SpeechRecognizer.ERROR_NO_MATCH: case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: why = "no-speech"; break;
                case SpeechRecognizer.ERROR_AUDIO: why = "audio-capture"; break;
                case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: why = "not-allowed"; break;
                case SpeechRecognizer.ERROR_NETWORK: case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: case SpeechRecognizer.ERROR_SERVER: why = "network"; break;
                case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: case SpeechRecognizer.ERROR_CLIENT: why = "aborted"; break;
                case 12: case 13: why = "language-not-supported"; break;
                default: why = "service-not-allowed";
            }
            boolean hard = !why.equals("no-speech") && !why.equals("network");
            if (why.equals("no-speech")) srFails = 0;
            if (hard && segmented && !segHeard) {             // refused the long listen itself, not a real failure: ask the ordinary way
                prefs.edit().putBoolean("noSeg:" + srName, true).apply();
                dropRecognizer();
                heard(obj("t", "note", "text", "the speech service " + srName + " doesn't do long listens (code " + code + "); using short ones"));
                heard(obj("t", "error", "error", "aborted", "code", code, "service", srName)); heard(obj("t", "end"));
                return;
            }
            if (hard) {
                // A service that keeps failing: start fresh, and after two failures in a row try the next service on the phone.
                dropRecognizer();
                if (++srFails >= 2 && srWant.length() == 0) { srFails = 0; srPick++; prefs.edit().putInt("srPick", srPick).apply(); }
            }
            heard(obj("t", "error", "error", why, "code", code, "service", srName));
            heard(obj("t", "end"));
        }
    }

    // ------------------------------------------------------------------ the screen

    void fullscreen(boolean on) {
        prefs.edit().putBoolean("fullscreen", on).apply();
        if (Build.VERSION.SDK_INT < 30) return;
        try {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c == null) return;
            // the notification bar only (on by default): it comes down for a moment when he pulls it, and goes again.
            // The buttons along the bottom stay.
            if (on) { c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); c.hide(WindowInsets.Type.statusBars()); }
            else c.show(WindowInsets.Type.statusBars());
        } catch (Throwable e) { }
    }

    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus && prefs.getBoolean("fullscreen", true)) fullscreen(true);
    }

    /** Back with nothing left to close: she goes to the background, unless she is the phone's home screen (2.1),
     *  where there is nothing behind her to go back to. */
    void leave() { if (!isDefaultHome()) moveTaskToBack(true); }

    /** (2.1) Is she the phone's home screen right now (picked by him in Android's home screen choice)? */
    boolean isDefaultHome() {
        try {
            ResolveInfo r = getPackageManager().resolveActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), PackageManager.MATCH_DEFAULT_ONLY);
            return r != null && r.activityInfo != null && getPackageName().equals(r.activityInfo.packageName);
        } catch (Exception e) { return false; }
    }

    /** (2.1) Home pressed while she is up: her page closes her app drawer and anything else open (NessariNative.home). */
    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        if (i != null && i.hasCategory(Intent.CATEGORY_HOME)) js("home", new JSONObject());
        sayFrom(i);
        wakeFrom(i);
    }
    /** (2.7) Her wake screen: brought up over the lock screen when it turned on (KeepAlive). Her page shows her face and
     *  the time, and no message words while the phone is locked. The lock itself is Android's, and stays. */
    void wakeFrom(Intent i) {
        if (i == null || !i.getBooleanExtra("wake", false)) return;
        i.removeExtra("wake");
        js("wake", obj("locked", Her.locked(this)));
    }

    /** (2.3) Something he said to "Ask Nessari" that wasn't one of the phone's own things (Listen.java): her page answers
     *  it as if he'd said it to her. Her page may still be starting, so it is handed over once she's ready for it. */
    void sayFrom(Intent i) {
        final String text = i == null ? null : i.getStringExtra("say");
        if (text == null || text.trim().length() == 0) return;
        i.removeExtra("say");
        final long until = System.currentTimeMillis() + 60000;
        ui.post(new Runnable() { public void run() {
            final Runnable again = this;
            if (System.currentTimeMillis() > until) return;
            if (web == null || !atHome) { ui.postDelayed(again, 700); return; }
            web.evaluateJavascript("(window.NessariNative&&NessariNative.say&&NessariNative.say(" + obj("text", text).toString() + "))?1:0", new ValueCallback<String>() {
                public void onReceiveValue(String v) { if (!"1".equals(v)) ui.postDelayed(again, 700); }
            });
        } });
    }

    @Override public void onBackPressed() {
        if (web == null || !atHome) { leave(); return; }
        // on one of her other pages (the tag sheet, the remote): Back returns to her face
        String at = web.getUrl();
        if (at != null && !at.equals(HOME) && web.canGoBack()) { web.goBack(); return; }
        // Let her page close whatever is open first; with nothing open, Back just puts her in the background (still running).
        web.evaluateJavascript("(window.NessariNative&&NessariNative.back&&NessariNative.back())?1:0", new ValueCallback<String>() {
            public void onReceiveValue(String v) { if (!"1".equals(v)) leave(); }
        });
    }

    // ------------------------------------------------------------------ starting her

    void startHer() {
        if (!has(TERMUX_RUN)) {
            try { requestPermissions(new String[] { TERMUX_RUN }, REQ_TERMUX); } catch (Exception e) { note("Open Termux and type: robot"); }
            return;
        }
        try {
            Intent i = new Intent();
            i.setClassName("com.termux", "com.termux.app.RunCommandService");
            i.setAction("com.termux.RUN_COMMAND");
            i.putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/robot");
            i.putExtra("com.termux.RUN_COMMAND_ARGUMENTS", new String[] { "--from-app" });
            i.putExtra("com.termux.RUN_COMMAND_WORKDIR", "/data/data/com.termux/files/home");
            i.putExtra("com.termux.RUN_COMMAND_BACKGROUND", true);
            if (startForegroundService(i) == null) { note("This Termux can't be started from another app. Open Termux and type: robot"); return; }
            note("Waking her up. The first few seconds are her brain loading.");
        } catch (Exception e) { note("Couldn't reach Termux (" + e.getMessage() + "). Open Termux and type: robot"); }
    }

    void openTermux() {
        try {
            Intent i = getPackageManager().getLaunchIntentForPackage("com.termux");
            if (i == null) { note("Termux isn't installed on this phone."); return; }
            startActivity(i);
        } catch (Exception e) { note("Couldn't open Termux: " + e.getMessage()); }
    }

    // ------------------------------------------------------------------ what her page can call

    class Bridge {
        @JavascriptInterface public String info() {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            return obj("version", VERSION, "sdk", Build.VERSION.SDK_INT, "phone", Build.MANUFACTURER + " " + Build.MODEL,
                "mic", state(Manifest.permission.RECORD_AUDIO), "cam", state(Manifest.permission.CAMERA),
                "voice", ttsReady ? "ready" : ttsFailed ? "failed" : "starting",
                "recognizers", new JSONArray(recognizers()), "recognizer", srName,
                "unrestricted", pm != null && pm.isIgnoringBatteryOptimizations(getPackageName()),
                "fullscreen", prefs.getBoolean("fullscreen", true)).toString();
        }
        @JavascriptInterface public String perm(String what) {
            return state("cam".equals(what) ? Manifest.permission.CAMERA : Manifest.permission.RECORD_AUDIO);
        }
        @JavascriptInterface public void askPerms(final boolean mic, final boolean cam) {
            ui.post(new Runnable() { public void run() {
                ArrayList<String> need = new ArrayList<String>();
                if (mic && !has(Manifest.permission.RECORD_AUDIO)) need.add(Manifest.permission.RECORD_AUDIO);
                if (cam && !has(Manifest.permission.CAMERA)) need.add(Manifest.permission.CAMERA);
                if (need.isEmpty() || asking) js("perms", new JSONObject()); else ask(need.toArray(new String[0]));   // (asks even if marked blocked: he may have changed it in Settings)
            } });
        }
        @JavascriptInterface public void openSettings() {
            ui.post(new Runnable() { public void run() {
                try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (Exception e) { }
            } });
        }
        @JavascriptInterface public void askBattery() {
            ui.post(new Runnable() { public void run() {
                try { startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))); }
                catch (Exception e) { try { startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); } catch (Exception e2) { } }
            } });
        }

        @JavascriptInterface public void speak(final String id, final String text, final float rate, final float pitch, final float volume, final String voice) {
            ui.post(new Runnable() { public void run() { say(id, text, rate, pitch, volume, voice); } });
        }
        @JavascriptInterface public void stopSpeaking() {
            ui.post(new Runnable() { public void run() { ttsWaiting.clear(); try { if (tts != null) tts.stop(); } catch (Exception e) { } } });
        }
        @JavascriptInterface public String voices() {
            JSONArray a = new JSONArray();
            if (!ttsReady) return a.toString();
            try {
                Voice def = tts.getDefaultVoice();
                for (Voice v : MainActivity.this.voices()) {
                    Set<String> f = v.getFeatures();
                    if (f != null && f.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                    Locale l = v.getLocale();
                    a.put(obj("name", v.getName(), "lang", l == null ? "" : l.toLanguageTag(), "local", !v.isNetworkConnectionRequired(),
                        "quality", v.getQuality(), "def", def != null && def.getName().equals(v.getName())));
                }
            } catch (Exception e) { }
            return a.toString();
        }

        @JavascriptInterface public void listen(final String lang, final boolean partial, final boolean offline, final boolean quiet, final String service) {
            ui.post(new Runnable() { public void run() { hear(lang, partial, offline, quiet, service); } });
        }
        /** Listening all the time: one long listen where the phone can do it. (A separate name so an older page still works.) */
        @JavascriptInterface public void listenOn(final String lang, final boolean partial, final boolean offline, final boolean quiet, final String service) {
            ui.post(new Runnable() { public void run() { hear(lang, partial, offline, quiet, service, true); } });
        }
        /** Her page is about to play a sound of its own: give the phone its sound back, and leave it on for a few seconds. */
        @JavascriptInterface public void unmute() {
            ui.post(new Runnable() { public void run() { loudUntil = SystemClock.elapsedRealtime() + 4000; unhush.run(); } });
        }
        @JavascriptInterface public void stopListening() {
            ui.post(new Runnable() { public void run() { try { if (sr != null && srLive) sr.stopListening(); } catch (Exception e) { } } });
        }
        @JavascriptInterface public void cancelListening() {
            ui.post(new Runnable() { public void run() {
                boolean was = srLive;
                dropRecognizer(); unhush.run();
                if (was) heard(obj("t", "end", "aborted", true));
            } });
        }

        /** Battery level, its temperature and Android's own "how hot is the phone" verdict. Costs nothing to read. */
        @JavascriptInterface public String battery() {
            try {
                Intent b = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                int level = b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), scale = b.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
                int thermal = 0;
                if (Build.VERSION.SDK_INT >= 29) { PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE); if (pm != null) thermal = pm.getCurrentThermalStatus(); }
                return obj("level", Math.round(level * 100f / Math.max(1, scale)), "temp", b.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) / 10.0,
                    "charging", b.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0, "thermal", thermal).toString();
            } catch (Exception e) { return "{}"; }
        }

        @JavascriptInterface public void brightness(final float v) {
            ui.post(new Runnable() { public void run() {
                WindowManager.LayoutParams p = getWindow().getAttributes();
                p.screenBrightness = v < 0 ? WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE : clamp(v, 0.004f, 1f);
                getWindow().setAttributes(p);
            } });
        }
        @JavascriptInterface public void keepScreenOn(final boolean on) {
            ui.post(new Runnable() { public void run() {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } });
        }
        @JavascriptInterface public void fullscreen(final boolean on) {
            ui.post(new Runnable() { public void run() { MainActivity.this.fullscreen(on); } });
        }

        // ---- (2.1) her home screen: the apps on the phone, opening them, and being picked as the home screen ----
        @JavascriptInterface public String apps() {
            JSONArray a = new JSONArray();
            try {
                PackageManager pm = getPackageManager();
                List<ResolveInfo> l = pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0);
                for (ResolveInfo r : l) {
                    if (r.activityInfo == null || getPackageName().equals(r.activityInfo.packageName)) continue;
                    JSONObject o = new JSONObject();
                    o.put("pkg", r.activityInfo.packageName);
                    o.put("cls", r.activityInfo.name);
                    o.put("label", String.valueOf(r.loadLabel(pm)));
                    a.put(o);
                }
            } catch (Exception e) { }
            return a.toString();
        }
        @JavascriptInterface public String appIcon(String pkg, String cls) {
            try {
                Drawable d = getPackageManager().getActivityIcon(new ComponentName(pkg, cls));
                Bitmap b = Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888);
                d.setBounds(0, 0, 96, 96); d.draw(new Canvas(b));
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                b.compress(Bitmap.CompressFormat.PNG, 100, out); b.recycle();
                return "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
            } catch (Exception e) { return ""; }
        }
        @JavascriptInterface public void openApp(final String pkg, final String cls) {
            ui.post(new Runnable() { public void run() {
                try {
                    Intent i = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setComponent(new ComponentName(pkg, cls))
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
                    startActivity(i);
                } catch (Exception e) { js("appFailed", info(pkg, e)); }
            } });
        }
        @JavascriptInterface public void appSettings(final String pkg) {
            ui.post(new Runnable() { public void run() {
                try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception e) { }
            } });
        }
        @JavascriptInterface public boolean isHome() { return isDefaultHome(); }
        @JavascriptInterface public void chooseHome() {
            ui.post(new Runnable() { public void run() {
                try { startActivity(new Intent(Settings.ACTION_HOME_SETTINGS)); }
                catch (Exception e) { try { startActivity(new Intent(Settings.ACTION_SETTINGS)); } catch (Exception e2) { } }
            } });
        }
        // (2.2) her pop-up over other apps (Pip.java) needs "Appear on top", which only he can switch on
        @JavascriptInterface public boolean pipAllowed() { return Pip.allowed(MainActivity.this); }
        @JavascriptInterface public void allowPip() {
            ui.post(new Runnable() { public void run() {
                try { startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName()))); }
                catch (Exception e) { try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (Exception e2) { } }
            } });
        }
        JSONObject info(String pkg, Exception e) { JSONObject o = new JSONObject(); try { o.put("pkg", pkg); o.put("error", String.valueOf(e.getMessage())); } catch (Exception x) { } return o; }

        // (2.7) the phone as her: see Her.java, Notes.java
        @JavascriptInterface public String her() {
            JSONObject o = new JSONObject();
            try {
                Context c = MainActivity.this;
                o.put("assistant", Her.assistant(c)); o.put("notes", Her.notes(c)); o.put("notesLive", Notes.live != null);
                o.put("tts", Her.tts(c)); o.put("keysOn", Her.keysOn(c)); o.put("keys", Her.keysChosen(c)); o.put("locked", Her.locked(c));
                o.put("home", isDefaultHome()); o.put("pip", Pip.allowed(c));
                for (String k : Her.CHOICES) o.put(k, Her.on(c, k));
            } catch (Exception e) { }
            return o.toString();
        }
        @JavascriptInterface public void openSetting(final String which) { ui.post(new Runnable() { public void run() { Her.openSetting(MainActivity.this, which); } }); }
        @JavascriptInterface public void choose(String k, boolean on) { if (Arrays.asList(Her.CHOICES).contains(k)) Her.prefs(MainActivity.this).edit().putBoolean(k, on).apply(); }
        @JavascriptInterface public void ttsVoice(String name) { Her.prefs(MainActivity.this).edit().putString("ttsVoice", name == null ? "" : name).apply(); }
        @JavascriptInterface public boolean locked() { return Her.locked(MainActivity.this); }
        @JavascriptInterface public String notes() { return Notes.list(MainActivity.this, Her.locked(MainActivity.this) && !Her.on(MainActivity.this, "showLocked")); }
        @JavascriptInterface public boolean openNote(String key) { return !Her.locked(MainActivity.this) && Notes.open(key); }
        @JavascriptInterface public boolean dismissNote(String key) { return Notes.dismiss(key); }
        /** Her wallpaper on the home and lock screens, with one line from her. Her page asks him first. */
        @JavascriptInterface public String wallpaper(String line) { return Her.setWallpaper(MainActivity.this, line); }
        @JavascriptInterface public String appIconStyled(String pkg, String cls) { return Her.styledIcon(MainActivity.this, pkg, cls, 120); }
        /** Opens a place, a search or a page in one of her apps (Maps, Browser), or whatever opens it if that app is gone. */
        @JavascriptInterface public void view(final String uri, final String pkg) {
            ui.post(new Runnable() { public void run() {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(uri)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (pkg != null && !pkg.isEmpty()) try { startActivity(new Intent(i).setPackage(pkg)); return; } catch (Exception e) { }
                try { startActivity(i); } catch (Exception e) { js("appFailed", info(pkg, e)); }
            } });
        }
        /** A web search in one of her apps (the Browser). */
        @JavascriptInterface public void search(final String words, final String pkg) {
            ui.post(new Runnable() { public void run() {
                Intent i = new Intent(Intent.ACTION_WEB_SEARCH).putExtra(android.app.SearchManager.QUERY, words).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (pkg != null && !pkg.isEmpty()) try { startActivity(new Intent(i).setPackage(pkg)); return; } catch (Exception e) { }
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://duckduckgo.com/?q=" + Uri.encode(words))).setPackage(pkg == null || pkg.isEmpty() ? null : pkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
                catch (Exception e) { try { startActivity(i); } catch (Exception e2) { js("appFailed", info(pkg, e2)); } }
            } });
        }
        @JavascriptInterface public void openPkg(final String pkg) {
            ui.post(new Runnable() { public void run() {
                try { Intent i = getPackageManager().getLaunchIntentForPackage(pkg); if (i == null) throw new Exception("not installed"); startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
                catch (Exception e) { js("appFailed", info(pkg, e)); }
            } });
        }
        @JavascriptInterface public String label(String pkg) { return Notes.label(MainActivity.this, pkg); }
        @JavascriptInterface public String pkgIcon(String pkg) {
            try { Intent i = getPackageManager().getLaunchIntentForPackage(pkg); if (i == null || i.getComponent() == null) return ""; return Her.styledIcon(MainActivity.this, pkg, i.getComponent().getClassName(), 120); } catch (Exception e) { return ""; }
        }
        @JavascriptInterface public void startHer() { ui.post(new Runnable() { public void run() { MainActivity.this.startHer(); } }); }
        @JavascriptInterface public void openTermux() { ui.post(new Runnable() { public void run() { MainActivity.this.openTermux(); } }); }
        // her senses (Senses.java)
        @JavascriptInterface public String sensorList() { return senses.list(); }
        @JavascriptInterface public void sensorsOn(boolean on) { senses.on(on); }
        @JavascriptInterface public String sensorValues() { return senses.values(); }
        @JavascriptInterface public String cameras() { return senses.cameras(); }
        @JavascriptInterface public String mics() { return senses.mics(); }
        @JavascriptInterface public void soundDirection(boolean on) { senses.direction(on); }
        @JavascriptInterface public String soundDirectionStatus() { return senses.directionStatus(); }
        @JavascriptInterface public void soundDirectionBad() { senses.directionBad(); }
    }

    @Override protected void onDestroy() {
        gone = true;
        if (live == this) { live = null; Notes.changed = null; }
        unhush.run();
        dropRecognizer();
        try { senses.on(false); senses.direction(false); } catch (Exception e) { }
        try { if (tts != null) tts.shutdown(); } catch (Exception e) { }
        try { if (web != null) web.destroy(); } catch (Exception e) { }
        web = null;
        if (isFinishing()) { try { stopService(new Intent(this, KeepAlive.class)); } catch (Exception e) { } }
        super.onDestroy();
    }

    static final String ASLEEP =
        "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>"
        + "<style>html,body{height:100%;margin:0;background:#000;color:#9fe;font:17px/1.5 sans-serif}"
        + "body{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px;box-sizing:border-box}"
        + "h1{font-size:26px;margin:0 0 6px;color:#5ff}p{margin:6px 0;opacity:.8;max-width:30em}"
        + "button{margin:14px 6px 0;padding:14px 22px;font-size:17px;border-radius:14px;border:1px solid #5ff;background:#022;color:#5ff}"
        + "#n{min-height:3em;margin-top:18px;color:#fd8}code{background:#122;padding:2px 6px;border-radius:6px}"
        + ".dot{width:14px;height:14px;border-radius:50%;background:#5ff;margin-bottom:22px;animation:b 2.4s ease-in-out infinite}"
        + "@keyframes b{0%,100%{opacity:.15}50%{opacity:1}}</style>"
        + "<div class=dot></div><h1>Nessari is asleep</h1>"
        + "<p>She starts from Termux on this phone. I open her face the moment she answers.</p>"
        + "<div><button onclick='NessariApp.startHer()'>Wake her up</button><button onclick='NessariApp.openTermux()'>Open Termux</button></div>"
        + "<p id=n></p><p>Or open Termux yourself and type <code>robot</code></p>"
        // (2.1) as the phone's home screen she must never leave him without his apps: they're here even while she sleeps
        + "<div><button onclick='apps()'>Apps</button></div><div id=a></div>"
        + "<style>#a{max-height:45vh;overflow:auto;width:100%;max-width:30em}#a button{display:block;width:100%;margin:6px 0;text-align:left}</style>"
        + "<script>function note(t){document.getElementById('n').textContent=t}"
        + "function apps(){var d=document.getElementById('a');d.innerHTML='';var l=[];try{l=JSON.parse(NessariApp.apps())}catch(e){}"
        + "l.sort(function(x,y){return x.label.localeCompare(y.label)});l.forEach(function(x){var b=document.createElement('button');"
        + "b.textContent=x.label;b.onclick=function(){NessariApp.openApp(x.pkg,x.cls)};d.appendChild(b)})}</script>";
}
