package com.darkly.nessari;

import android.app.KeyguardManager;
import android.app.WallpaperManager;
import android.app.role.RoleManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BlendMode;
import android.graphics.BlendModeColorFilter;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.AdaptiveIconDrawable;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.util.Base64;
import android.util.DisplayMetrics;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** (app 2.7) The phone as her: her colours, her wallpaper, her icon style, the phone settings that make her its
 *  assistant, voice, keyboard and notification reader, and a voice of her own for the things she reads out. */
final class Her {
    static final int DEEP = 0xff0b0812, DEEP2 = 0xff22163a, ACCENT = 0xffe07ae0, INK = 0xffefe6fa;
    static final String SERVER = "http://127.0.0.1:3000";

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("her", Context.MODE_PRIVATE); }
    /** His choices, with their defaults: reading callers and texts aloud yes, reading a text's words with the phone
     *  locked no, her wake screen no, message words in her panel with the phone locked no, her morning hello yes. */
    static boolean on(Context c, String k) {
        boolean def = "readCalls".equals(k) || "readTexts".equals(k) || "hello".equals(k);
        return prefs(c).getBoolean(k, def);
    }
    static final String[] CHOICES = { "readCalls", "readTexts", "readLocked", "wake", "showLocked", "hello" };

    static boolean locked(Context c) {
        try { return ((KeyguardManager) c.getSystemService(Context.KEYGUARD_SERVICE)).isKeyguardLocked(); } catch (Exception e) { return false; }
    }

    // ------------------------------------------------------------------ the phone's settings that make her its own

    static boolean assistant(Context c) {
        try {
            if (Build.VERSION.SDK_INT >= 29) return ((RoleManager) c.getSystemService(Context.ROLE_SERVICE)).isRoleHeld(RoleManager.ROLE_ASSISTANT);
            String a = Settings.Secure.getString(c.getContentResolver(), "assistant");
            return a != null && a.startsWith(c.getPackageName() + "/");
        } catch (Exception e) { return false; }
    }
    static boolean notes(Context c) {
        String l = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
        return l != null && l.contains(new ComponentName(c, Notes.class).flattenToString());
    }
    static boolean tts(Context c) { return c.getPackageName().equals(Settings.Secure.getString(c.getContentResolver(), "tts_default_synth")); }
    static boolean keysOn(Context c) {
        String l = Settings.Secure.getString(c.getContentResolver(), Settings.Secure.ENABLED_INPUT_METHODS);
        return l != null && l.contains(c.getPackageName() + "/");
    }
    static boolean keysChosen(Context c) {
        String d = Settings.Secure.getString(c.getContentResolver(), Settings.Secure.DEFAULT_INPUT_METHOD);
        return d != null && d.startsWith(c.getPackageName() + "/");
    }
    /** The settings page where he can make her one of these. Nothing changes until he does it there. */
    static void openSetting(Context c, String which) {
        String[] tries;
        if ("assistant".equals(which)) tries = new String[] { Settings.ACTION_VOICE_INPUT_SETTINGS, Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS };
        else if ("notes".equals(which)) tries = new String[] { Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS };
        else if ("tts".equals(which)) tries = new String[] { "com.android.settings.TTS_SETTINGS" };
        else if ("keys".equals(which)) tries = new String[] { Settings.ACTION_INPUT_METHOD_SETTINGS };
        else if ("lock".equals(which)) tries = new String[] { "com.samsung.android.settings.LockScreenSettings", Settings.ACTION_SECURITY_SETTINGS };
        else return;
        for (String a : tries) {
            try { c.startActivity(new Intent(a).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return; } catch (Exception e) { }
        }
        try { c.startActivity(new Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception e) { }
    }

    // ------------------------------------------------------------------ her wallpaper

    /** Her wallpaper: her deep violet, a soft glow of her pink, and one line from her. */
    /** Her display font (Darkly Exchange), for her name, titles and the wallpaper line only. Reading text stays plain. */
    static Typeface font(Context c, boolean bold) {
        try {
            int id = c.getResources().getIdentifier(bold ? "darkly_exchange_bold" : "darkly_exchange", "font", c.getPackageName());
            if (id != 0) { Typeface f = c.getResources().getFont(id); if (f != null) return f; }
        } catch (Throwable e) { }
        return Typeface.create(bold ? "sans-serif-medium" : "sans-serif-light", Typeface.NORMAL);
    }
    static Bitmap wallpaper(int w, int h, String line) { return wallpaper(w, h, line, null, null); }
    static Bitmap wallpaper(int w, int h, String line, Typeface face, Typeface faceBold) {
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(b);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setShader(new LinearGradient(0, 0, 0, h, DEEP, DEEP2, Shader.TileMode.CLAMP));
        cv.drawRect(0, 0, w, h, p);
        p.setShader(new RadialGradient(w * 0.5f, h * 0.38f, w * 0.55f, new int[] { 0x55e07ae0, 0x00e07ae0 }, null, Shader.TileMode.CLAMP));
        cv.drawRect(0, 0, w, h, p);
        p.setShader(new RadialGradient(w * 0.85f, h * 0.9f, w * 0.5f, new int[] { 0x33a070ff, 0x00a070ff }, null, Shader.TileMode.CLAMP));
        cv.drawRect(0, 0, w, h, p);
        if (line != null && line.trim().length() > 0) {
            TextPaint t = new TextPaint(Paint.ANTI_ALIAS_FLAG);
            t.setColor(INK); t.setTextSize(w * 0.056f); t.setTypeface(face != null ? face : Typeface.create("sans-serif-light", Typeface.NORMAL));
            t.setShadowLayer(w * 0.02f, 0, 0, 0x99e07ae0);
            int tw = (int) (w * 0.78f);
            StaticLayout sl = StaticLayout.Builder.obtain(line.trim(), 0, line.trim().length(), t, tw).setAlignment(Layout.Alignment.ALIGN_CENTER).setLineSpacing(0, 1.15f).build();
            cv.save(); cv.translate((w - tw) / 2f, h * 0.66f); sl.draw(cv); cv.restore();
            TextPaint n = new TextPaint(t); n.setTextSize(w * 0.032f); n.setColor(ACCENT); n.setLetterSpacing(0.3f); n.setShadowLayer(0, 0, 0, 0); if (faceBold != null) n.setTypeface(faceBold);
            float nw = n.measureText("NESSARI");
            cv.drawText("NESSARI", (w - nw) / 2f, h * 0.66f + sl.getHeight() + w * 0.08f, n);
        }
        return b;
    }
    /** Her wallpaper on the home screen and the lock screen. Only when he asks for it (her page asks first). */
    static String setWallpaper(Context c, String line) {
        try {
            DisplayMetrics m = c.getResources().getDisplayMetrics();
            int w = Math.min(m.widthPixels, m.heightPixels), h = Math.max(m.widthPixels, m.heightPixels);
            Bitmap b = wallpaper(w, h, line, font(c, false), font(c, true));
            WallpaperManager.getInstance(c).setBitmap(b, null, true, WallpaperManager.FLAG_SYSTEM | WallpaperManager.FLAG_LOCK);
            b.recycle();
            return "";
        } catch (Exception e) { return String.valueOf(e.getMessage()); }
    }

    // ------------------------------------------------------------------ one icon style

    /** Every app's icon drawn her way: the app's own one-colour shape (or its picture) on her round plate. */
    static String styledIcon(Context c, String pkg, String cls, int size) {
        try {
            Drawable d = c.getPackageManager().getActivityIcon(new ComponentName(pkg, cls));
            Bitmap b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            Canvas cv = new Canvas(b);
            Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
            p.setShader(new LinearGradient(0, 0, size, size, 0xff2a1c46, 0xff160e26, Shader.TileMode.CLAMP));
            cv.drawCircle(size / 2f, size / 2f, size / 2f - 1, p);
            p.setShader(null); p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(size / 40f); p.setColor(0x66e07ae0);
            cv.drawCircle(size / 2f, size / 2f, size / 2f - size / 40f, p);
            Drawable inner = null; boolean mono = false;
            if (d instanceof AdaptiveIconDrawable) {
                AdaptiveIconDrawable a = (AdaptiveIconDrawable) d;
                if (Build.VERSION.SDK_INT >= 33 && a.getMonochrome() != null) { inner = a.getMonochrome(); mono = true; }
                else inner = a.getForeground();
            }
            if (inner != null) {
                // an adaptive layer is drawn on 108 units with the shape in the middle 72: so it fills the plate
                int pad = (int) (-size * (mono ? 0.12f : 0.2f));
                inner = inner.mutate();
                inner.setBounds(pad, pad, size - pad, size - pad);
                if (mono && Build.VERSION.SDK_INT >= 29) inner.setColorFilter(new BlendModeColorFilter(INK, BlendMode.SRC_IN));
                inner.draw(cv);
            } else {
                int pad = (int) (size * 0.2f);
                d.setBounds(pad, pad, size - pad, size - pad); d.draw(cv);
            }
            return png(b);
        } catch (Exception e) { return ""; }
    }
    static String png(Bitmap b) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.PNG, 100, out); b.recycle();
        return "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
    }

    // ------------------------------------------------------------------ her server

    /** Bytes from her server on this phone (null when it isn't there). */
    static byte[] fetch(String method, String path, String type, byte[] body, int timeout) {
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(SERVER + path).openConnection();
            h.setRequestMethod(method); h.setConnectTimeout(3000); h.setReadTimeout(timeout);
            if (body != null) { h.setDoOutput(true); h.setRequestProperty("content-type", type); OutputStream o = h.getOutputStream(); o.write(body); o.close(); }
            if (h.getResponseCode() / 100 != 2) return null;
            InputStream in = h.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384]; int n; while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toByteArray();
        } catch (Exception e) { return null; } finally { if (h != null) h.disconnect(); }
    }
    static String post(String path, String json, int timeout) {
        byte[] b = fetch("POST", path, "application/json", json.getBytes(java.nio.charset.StandardCharsets.UTF_8), timeout);
        return b == null ? null : new String(b, java.nio.charset.StandardCharsets.UTF_8);
    }

    // ------------------------------------------------------------------ her voice, for what she reads out

    // Her own voice first (Voice.java, made on this phone). If that can't speak (no voice installed yet), the phone's
    // own voice, asked to speak on the phone itself: what she reads out of his notifications never goes anywhere.
    static TextToSpeech mine, other; static boolean mineUp, otherUp, mineBad;
    static final List<String> waiting = new ArrayList<>();
    static final Map<String, String> said = new HashMap<>();
    static int n;
    /** (2.9) Tells her server on this phone what she just read out (kind: call or text), so her chat knows she said it.
     *  It goes to 127.0.0.1 only: her server keeps it on the phone and never hands its words to an online brain. */
    static void heard(final String kind, final String line) {
        new Thread(new Runnable() { public void run() {
            try { post("/api/heard", new org.json.JSONObject().put("kind", kind).put("text", line).toString(), 5000); } catch (Exception e) { }
        } }).start();
    }
    static synchronized void speak(Context c, String text) {
        final Context a = c.getApplicationContext();
        if (mine == null && !mineBad) {
            mine = new TextToSpeech(a, new TextToSpeech.OnInitListener() { public void onInit(int s) {
                synchronized (Her.class) { if (s == TextToSpeech.SUCCESS) mineUp = true; else mineBad = true; flush(a); }
            } }, a.getPackageName());
            mine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                public void onStart(String id) { }
                public void onDone(String id) { synchronized (Her.class) { said.remove(id); } }
                @Deprecated public void onError(String id) { String t; synchronized (Her.class) { t = said.remove(id); } if (t != null) fallback(a, t); }
                public void onError(String id, int code) { onError(id); }
            });
        }
        waiting.add(text);
        flush(a);
    }
    static synchronized void flush(Context a) {
        if (mineBad) { for (String t : waiting) fallback(a, t); waiting.clear(); return; }
        if (!mineUp) return;
        for (String t : waiting) { String id = "her" + (++n); said.put(id, t); mine.speak(t, TextToSpeech.QUEUE_ADD, null, id); }
        waiting.clear();
    }
    static final List<String> otherWaiting = new ArrayList<>();
    static synchronized void fallback(Context a, String text) {
        otherWaiting.add(text);
        if (other == null) other = new TextToSpeech(a, new TextToSpeech.OnInitListener() { public void onInit(int s) {
            synchronized (Her.class) { otherUp = s == TextToSpeech.SUCCESS; sayOther(); }
        } });
        else sayOther();
    }
    static synchronized void sayOther() {
        if (!otherUp) return;
        Bundle b = new Bundle();
        b.putString(TextToSpeech.Engine.KEY_FEATURE_EMBEDDED_SYNTHESIS, "true");
        b.putString(TextToSpeech.Engine.KEY_FEATURE_NETWORK_SYNTHESIS, "false");
        for (String t : otherWaiting) other.speak(t, TextToSpeech.QUEUE_ADD, b, "phone" + (++n));
        otherWaiting.clear();
    }
}
