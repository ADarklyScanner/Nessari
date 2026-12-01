package com.darkly.nessari;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.AlphaAnimation;
import android.view.animation.Animation;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/**
 * The pop-up over other apps (app 2.2): a small pill at the top of the screen whenever she's doing something (her
 * brain thinking, Claude using the phone through the link, a phone job), gone a moment after it's done; and an amber
 * one, with a close button, when she or Claude needs him to do something only he can do. It stays until he closes it
 * or whoever asked says it's done.
 *
 * Her server says what to show (busy.js, /api/busy, a long look that answers when something changes). Over other
 * apps it needs "Appear on top" (Settings > Apps > Nessari); until he allows that, a need is a notification that
 * pops up, and work is a short note at the bottom of the screen.
 */
public class Pip implements Runnable {
    static Pip one;
    static volatile boolean herScreen;                     // her own screen is in front: it shows her thinking itself

    final Context ctx;
    final Handler ui = new Handler(Looper.getMainLooper());
    final String server = "http://127.0.0.1:3000";
    long gen = -1, needShown = 0, lastToast = 0;
    String toasted = "";
    JSONObject state;
    WindowManager wm;
    LinearLayout pill;
    View dot;
    TextView words, close;
    WindowManager.LayoutParams lp;
    boolean added, isNeed;

    static synchronized void start(Context c) {
        if (one != null) return;
        one = new Pip(c.getApplicationContext());
        Thread t = new Thread(one, "pip");
        t.setDaemon(true);
        t.start();
    }
    /** Her screen came or went: show again what's up. */
    static void again() { final Pip p = one; if (p != null) p.ui.post(new Runnable() { public void run() { p.show(p.state); } }); }
    static boolean allowed(Context c) { try { return Settings.canDrawOverlays(c); } catch (Throwable t) { return false; } }

    Pip(Context c) { ctx = c; }

    public void run() {
        for (;;) {
            try {
                String how = allowed(ctx) ? "overlay" : "note";
                final JSONObject j = new JSONObject(http("GET", server + "/api/busy?gen=" + gen + "&shown=" + how, null, 35000));
                gen = j.optLong("gen", -1);
                ui.post(new Runnable() { public void run() { show(j); } });
            } catch (Throwable e) {                                   // her server isn't up (yet): nothing to show
                gen = -1;
                ui.post(new Runnable() { public void run() { show(null); } });
                try { Thread.sleep(5000); } catch (InterruptedException x) { return; }
            }
        }
    }

    // ---------------- what to show ----------------
    final Runnable hide = new Runnable() { public void run() { remove(); } };
    void show(JSONObject s) {
        state = s;
        JSONObject need = s == null ? null : s.optJSONObject("need"), work = s == null ? null : s.optJSONObject("work");
        ui.removeCallbacks(hide);
        if (need != null) {
            long id = need.optLong("id");
            String text = need.optString("from", "Nessari") + " needs you: " + need.optString("words");
            if (id != needShown) { needShown = id; buzz(); if (!allowed(ctx)) note(text); }
            if (allowed(ctx)) put(text, true, id); else remove();
            return;
        }
        if (needShown != 0) { needShown = 0; unnote(); }
        if (work != null && !herScreen) {
            String text = work.optString("words", "Working") + (work.optInt("more") > 0 ? " (+" + work.optInt("more") + ")" : "");
            if (allowed(ctx)) put(text, false, 0);
            else if (!text.equals(toasted) && System.currentTimeMillis() - lastToast > 4000) {     // (no pop-up allowed: a short note)
                toasted = text; lastToast = System.currentTimeMillis();
                try { Toast.makeText(ctx, text, Toast.LENGTH_SHORT).show(); } catch (Throwable t) { }
            }
            return;
        }
        toasted = "";
        if (added && !isNeed) ui.postDelayed(hide, 1200);              // (a moment after it's done, so a quick one is still seen)
        else remove();
    }

    // ---------------- the pill ----------------
    int dp(float v) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, ctx.getResources().getDisplayMetrics())); }
    void build() {
        wm = (WindowManager) ctx.getSystemService(Context.WINDOW_SERVICE);
        pill = new LinearLayout(ctx);
        pill.setOrientation(LinearLayout.HORIZONTAL);
        pill.setGravity(Gravity.CENTER_VERTICAL);
        pill.setPadding(dp(12), dp(7), dp(8), dp(7));
        pill.setElevation(dp(6));
        dot = new View(ctx);
        GradientDrawable d = new GradientDrawable(); d.setShape(GradientDrawable.OVAL); d.setColor(Color.parseColor("#E07AE0"));
        dot.setBackground(d);
        LinearLayout.LayoutParams dl = new LinearLayout.LayoutParams(dp(8), dp(8)); dl.rightMargin = dp(8);
        pill.addView(dot, dl);
        words = new TextView(ctx);
        words.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        words.setMaxLines(2); words.setEllipsize(TextUtils.TruncateAt.END);
        words.setMaxWidth(Math.round(ctx.getResources().getDisplayMetrics().widthPixels * 0.72f));
        pill.addView(words);
        close = new TextView(ctx);
        close.setText("✕"); close.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        close.setPadding(dp(12), dp(2), dp(6), dp(2));
        close.setContentDescription("Close");
        pill.addView(close);
        lp = new WindowManager.LayoutParams(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, 0, PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        lp.y = dp(34);
    }
    void put(String text, boolean need, final long id) {
        try {
            if (pill == null) build();
            isNeed = need;
            words.setText(text);
            GradientDrawable bg = new GradientDrawable();
            bg.setCornerRadius(dp(18));
            bg.setColor(need ? Color.parseColor("#FFC94D") : Color.parseColor("#E61C1428"));
            if (!need) bg.setStroke(dp(1), Color.parseColor("#55E07AE0"));
            pill.setBackground(bg);
            words.setTextColor(need ? Color.parseColor("#1A1200") : Color.parseColor("#EFE6FA"));
            close.setTextColor(Color.parseColor("#1A1200"));
            close.setVisibility(need ? View.VISIBLE : View.GONE);
            dot.setVisibility(need ? View.GONE : View.VISIBLE);
            if (!need && dot.getAnimation() == null) {
                AlphaAnimation a = new AlphaAnimation(1f, 0.25f); a.setDuration(700); a.setRepeatMode(Animation.REVERSE); a.setRepeatCount(Animation.INFINITE);
                dot.startAnimation(a);
            } else if (need) dot.clearAnimation();
            close.setOnClickListener(need ? new View.OnClickListener() { public void onClick(View v) { remove(); cleared(id); } } : null);
            // Working: taps go straight through it to the app underneath (Claude may be tapping there). Needs you: its close button works.
            lp.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | (need ? 0 : WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE);
            if (added) wm.updateViewLayout(pill, lp); else { wm.addView(pill, lp); added = true; }
        } catch (Throwable t) { added = false; }
    }
    void remove() {
        if (!added) return;
        try { dot.clearAnimation(); wm.removeView(pill); } catch (Throwable t) { }
        added = false; isNeed = false;
    }
    void cleared(final long id) {
        needShown = 0;
        new Thread(new Runnable() { public void run() { try { http("POST", server + "/api/busy/done", "{\"id\":" + id + "}", 8000); } catch (Throwable t) { } } }).start();
    }

    // ---------------- without "Appear on top": a notification that pops up ----------------
    void note(String text) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            NotificationChannel ch = new NotificationChannel("needs", "When she needs you", NotificationManager.IMPORTANCE_HIGH);
            nm.createNotificationChannel(ch);
            PendingIntent open = PendingIntent.getActivity(ctx, 2, new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            Notification n = new Notification.Builder(ctx, "needs").setContentTitle("Nessari: you're needed").setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text)).setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentIntent(open).setAutoCancel(true).build();
            nm.notify(7, n);
        } catch (Throwable t) { }
    }
    void unnote() { try { ((NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE)).cancel(7); } catch (Throwable t) { } }
    void buzz() {
        try { ((Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE)).vibrate(VibrationEffect.createWaveform(new long[] { 0, 60, 90, 60 }, -1)); } catch (Throwable t) { }
    }

    static String http(String method, String url, String body, int timeout) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setRequestMethod(method); c.setConnectTimeout(4000); c.setReadTimeout(timeout);
            if (body != null) {
                c.setDoOutput(true); c.setRequestProperty("content-type", "application/json");
                OutputStream o = c.getOutputStream(); o.write(body.getBytes("UTF-8")); o.close();
            }
            if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
            InputStream in = c.getInputStream(); ByteArrayOutputStream b = new ByteArrayOutputStream(); byte[] buf = new byte[4096];
            for (int n; (n = in.read(buf)) > 0; ) b.write(buf, 0, n);
            return b.toString("UTF-8");
        } finally { c.disconnect(); }
    }
}
