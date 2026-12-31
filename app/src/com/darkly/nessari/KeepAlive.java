package com.darkly.nessari;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.IBinder;
import android.os.PowerManager;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/** Keeps her app alive, and allowed to use the microphone and camera, while the screen is off or another app is in front. */
public class KeepAlive extends Service {
    PowerManager.WakeLock awake;
    Thread speaksUp;
    volatile boolean running;
    @Override public void onCreate() {
        super.onCreate();
        hosts();
        // keep the processor awake with the screen off, so she can still hear and think
        try {
            awake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "nessari:awake");
            awake.setReferenceCounted(false);
            awake.acquire();
        } catch (Exception e) { }
        startSpeakingUp();
    }
    void hosts() { startHosts(this); }
    Class<?> window() { return MainActivity.class; }
    static void startHosts(android.content.Context c) {
        // her offline brain runs as a child of this app (see BrainHost): on the fast cores while she is on the screen
        try { BrainHost.start(c.getFilesDir(), c.getCacheDir(), c.getApplicationInfo().nativeLibraryDir, MainActivity.VERSION); } catch (Throwable t) { }
        // and her server too, once robot-app has packed it in (see ServerHost): Android closing Termux no longer takes it along
        try { ServerHost.start(c.getFilesDir(), c.getCacheDir(), c.getApplicationInfo().nativeLibraryDir); } catch (Throwable t) { }
    }

    /**
     * Bounded initiative (while nobody has the app open): her server (server.js, running here whether the screen is
     * on or not) is asked every ten minutes whether there is a real reason to say something — an actual bit of her
     * own life, or a real reason she might stop running — never on an ordinary healthy tick. Her server already
     * paces this (life.news(): one an hour, a few a day; not twice in twenty minutes) and stays quiet, with a plain
     * "nothing to say" answer, the rest of the time: this loop only shows what that answer already decided.
     */
    void startSpeakingUp() {
        if (speaksUp != null) return;
        running = true;
        speaksUp = new Thread(new Runnable() { public void run() {
            while (running) {
                try { Thread.sleep(10 * 60000); } catch (InterruptedException e) { break; }
                if (!running) break;
                try { ask(); } catch (Throwable t) { }
            }
        } }, "nessari-speaks-up");
        speaksUp.setDaemon(true);
        speaksUp.start();
    }
    void ask() throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:3000/api/speak-up").openConnection();
        c.setConnectTimeout(5000); c.setReadTimeout(8000);
        StringBuilder out = new StringBuilder();
        BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"));
        for (String line; (line = r.readLine()) != null; ) out.append(line);
        r.close(); c.disconnect();
        JSONObject j = new JSONObject(out.toString());
        String text = j.optString("text", "");
        if (text.length() > 0) tell(j.optString("title", "Nessari"), text);
    }
    void tell(final String title, final String text) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            NotificationChannel ch = new NotificationChannel("says", "Something Nessari wants to say", NotificationManager.IMPORTANCE_DEFAULT);
            nm.createNotificationChannel(ch);
            PendingIntent open = PendingIntent.getActivity(this, 1, new Intent(this, window()), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            Notification n = new Notification.Builder(this, "says")
                .setContentTitle(title).setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text))
                .setSmallIcon(android.R.drawable.ic_btn_speak_now).setAutoCancel(true).setContentIntent(open).build();
            nm.notify(2, n);
        } catch (Exception e) { }
    }

    /** Called again each time a permission is granted, so the microphone and camera stay hers in the background. */
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            NotificationChannel ch = new NotificationChannel("awake", "Nessari is awake", NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
            PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, window()), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            Notification n = new Notification.Builder(this, "awake")
                .setContentTitle("Nessari is awake")
                .setContentText("Listening for her name. Tap to see her.")
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentIntent(open).setOngoing(true).build();
            startForeground(1, n);
        } catch (Exception e) { }
        return START_NOT_STICKY;
    }
    @Override public void onTaskRemoved(Intent root) { stopSelf(); }          // swiped away: nothing left to keep alive
    @Override public void onDestroy() {
        running = false;
        if (speaksUp != null) speaksUp.interrupt();
        try { if (awake != null) awake.release(); } catch (Exception e) { }
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
