package com.darkly.nessari;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.IntentFilter;
import android.content.Intent;
import android.os.IBinder;
import android.os.PowerManager;

/** Keeps her app alive, and allowed to use the microphone and camera, while the screen is off or another app is in front. */
public class KeepAlive extends Service {
    PowerManager.WakeLock awake;
    @Override public void onCreate() {
        super.onCreate();
        try { BrainHost.start(getFilesDir(), getCacheDir(), getApplicationInfo().nativeLibraryDir, MainActivity.VERSION); } catch (Throwable t) { }
        try { ServerHost.start(getFilesDir(), getCacheDir(), getApplicationInfo().nativeLibraryDir); } catch (Throwable t) { }
        try { Pip.start(this); } catch (Throwable t) { }                       // (the pop-up over other apps: app 2.2)
        try { TermuxNudge.start(this); } catch (Throwable t) { }               // (Termux's helper, started again when it's gone: app 2.5)
        // (app 2.7) the phone waking and unlocking: her wake screen, and her morning hello
        try {
            IntentFilter f = new IntentFilter(Intent.ACTION_USER_PRESENT); f.addAction(Intent.ACTION_SCREEN_ON);
            registerReceiver(woke, f);
        } catch (Exception e) { }
        // keep the processor awake with the screen off, so she can still hear and think
        try {
            awake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "nessari:awake");
            awake.setReferenceCounted(false);
            awake.acquire();
        } catch (Exception e) { }
    }
    final BroadcastReceiver woke = new BroadcastReceiver() { @Override public void onReceive(final Context c, Intent i) {
        // His wake screen (if he chose it): she comes up over the lock screen when the screen turns on. The lock stays:
        // she never unlocks the phone or gets him past it, and her page shows no message words while it's locked.
        if (Intent.ACTION_SCREEN_ON.equals(i.getAction())) {
            if (Her.on(c, "wake") && Her.locked(c)) try { startActivity(new Intent(c, MainActivity.class).putExtra("wake", true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception e) { }
            return;
        }
        // The first unlock of the morning: a few words from her (her server decides whether it's the first, and whether
        // he wants it). Spoken in her voice; her page shows it too when she's up.
        if (!Her.on(c, "hello")) return;
        new Thread(new Runnable() { public void run() {
            String r = Her.post("/api/hello/pickup", "{}", 15000), line = "";
            try { line = new org.json.JSONObject(r).optString("line", ""); } catch (Exception e) { }
            if (line.isEmpty()) return;
            Her.speak(c, line);
            MainActivity m = MainActivity.live;
            if (m != null) m.js("hello", MainActivity.obj("text", line));
        } }).start();
    } };
    /** Called again each time a permission is granted, so the microphone and camera stay hers in the background. */
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        try { startForeground(1, card(this, shown)); } catch (Exception e) { }
        return START_NOT_STICKY;
    }
    // Her ongoing notification is one short line saying what's going on (app 2.5): "Looking at the screen",
    // "Waiting on you: …", "Thinking", "Listening". Her server works the line out (busy.js); Pip passes it on.
    static volatile String shown = "Listening";
    static Notification card(Context c, String line) {
        NotificationManager nm = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE);
        NotificationChannel ch = new NotificationChannel("awake", "What Nessari is doing", NotificationManager.IMPORTANCE_LOW);
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Builder(c, "awake")
            .setContentTitle(line == null || line.isEmpty() ? "Listening" : line)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setShowWhen(false).setOnlyAlertOnce(true)
            .setContentIntent(open).setOngoing(true).build();
    }
    /** A new line, if it changed. */
    static void say(Context c, String line) {
        if (line == null || line.isEmpty() || line.equals(shown)) return;
        shown = line;
        try { ((NotificationManager) c.getSystemService(NOTIFICATION_SERVICE)).notify(1, card(c, line)); } catch (Exception e) { }
        Widget.update(c, line);
    }
    @Override public void onTaskRemoved(Intent root) { stopSelf(); }          // swiped away: nothing left to keep alive
    @Override public void onDestroy() { try { unregisterReceiver(woke); } catch (Exception e) { } try { if (awake != null) awake.release(); } catch (Exception e) { } super.onDestroy(); }
    @Override public IBinder onBind(Intent intent) { return null; }
}
