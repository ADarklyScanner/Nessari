package com.darkly.nessari;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.IBinder;
import android.os.PowerManager;

/** Keeps her app alive, and allowed to use the microphone and camera, while the screen is off or another app is in front. */
public class KeepAlive extends Service {
    PowerManager.WakeLock awake;
    @Override public void onCreate() {
        super.onCreate();
        hosts();
        // keep the processor awake with the screen off, so she can still hear and think
        try {
            awake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "nessari:awake");
            awake.setReferenceCounted(false);
            awake.acquire();
        } catch (Exception e) { }
    }
    void hosts() { startHosts(this); }
    Class<?> window() { return MainActivity.class; }
    static void startHosts(android.content.Context c) {
        // her offline brain runs as a child of this app (see BrainHost): on the fast cores while she is on the screen
        try { BrainHost.start(c.getFilesDir(), c.getCacheDir(), c.getApplicationInfo().nativeLibraryDir, MainActivity.VERSION); } catch (Throwable t) { }
        // and her server too, once robot-app has packed it in (see ServerHost): Android closing Termux no longer takes it along
        try { ServerHost.start(c.getFilesDir(), c.getCacheDir(), c.getApplicationInfo().nativeLibraryDir); } catch (Throwable t) { }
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
    @Override public void onDestroy() { try { if (awake != null) awake.release(); } catch (Exception e) { } super.onDestroy(); }
    @Override public IBinder onBind(Intent intent) { return null; }
}
