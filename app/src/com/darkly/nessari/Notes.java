package com.darkly.nessari;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.HashMap;
import java.util.Map;

/** (app 2.7) Her notification panel and her reading of callers and texts. Android lets her see notifications only
 *  after he switches her on in Settings > Notification access. Everything here stays on the phone: the panel is her
 *  own page, and what she reads out is spoken on the phone (Her.speak). Calls and texts are read only with the ringer
 *  on and Do not disturb off; a text's words are read with the phone locked only if he chose that. */
public class Notes extends NotificationListenerService {
    static volatile Notes live;
    static volatile Runnable changed;          // (her page, when it's up)
    static final Map<String, String> read = new HashMap<>();   // what was last read for each notification (updates aren't read twice)

    @Override public void onListenerConnected() { live = this; tell(); }
    @Override public void onListenerDisconnected() { live = null; tell(); }
    @Override public void onNotificationPosted(StatusBarNotification s) { tell(); try { readOut(s); } catch (Exception e) { } }
    @Override public void onNotificationRemoved(StatusBarNotification s) { synchronized (read) { read.remove(s.getKey()); } tell(); }
    static void tell() { Runnable r = changed; if (r != null) try { r.run(); } catch (Exception e) { } }

    static String str(Bundle x, String k) { CharSequence c = x == null ? null : x.getCharSequence(k); return c == null ? "" : c.toString().trim(); }
    static String label(Context c, String pkg) {
        try { PackageManager pm = c.getPackageManager(); return String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0))); } catch (Exception e) { return pkg; }
    }
    static boolean isMessage(Notification n) {
        return Notification.CATEGORY_MESSAGE.equals(n.category) || (n.extras != null && n.extras.containsKey(Notification.EXTRA_MESSAGES));
    }
    /** The newest message's words (a chat app's notification can hold a whole conversation). */
    static String newest(Notification n) {
        try {
            Parcelable[] m = n.extras.getParcelableArray(Notification.EXTRA_MESSAGES);
            if (m != null && m.length > 0) { Bundle last = (Bundle) m[m.length - 1]; CharSequence t = last.getCharSequence("text"); if (t != null) return t.toString().trim(); }
        } catch (Exception e) { }
        return str(n.extras, Notification.EXTRA_TEXT);
    }

    void readOut(StatusBarNotification s) {
        Notification n = s.getNotification();
        if (n == null || getPackageName().equals(s.getPackageName()) || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
        if (am.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) return;
        if (getCurrentInterruptionFilter() > NotificationListenerService.INTERRUPTION_FILTER_ALL) return;
        String who = str(n.extras, Notification.EXTRA_TITLE), line, kind;
        if (Notification.CATEGORY_CALL.equals(n.category)) {
            if (!Her.on(this, "readCalls") || who.isEmpty() || (n.flags & Notification.FLAG_ONGOING_EVENT) == 0 || n.fullScreenIntent == null) return;
            line = "Call from " + who + "."; kind = "call";
        } else if (isMessage(n)) {
            if (!Her.on(this, "readTexts") || who.isEmpty()) return;
            String words = newest(n);
            line = !words.isEmpty() && (!Her.locked(this) || Her.on(this, "readLocked")) ? who + " says: " + clip(words, 240) : "A message from " + who + "."; kind = "text";
        } else return;
        synchronized (read) { if (line.equals(read.get(s.getKey()))) return; read.put(s.getKey(), line); }
        Her.speak(this, line);
        Her.heard(kind, line);
    }
    static String clip(String s, int max) { return s.length() <= max ? s : s.substring(0, max) + "…"; }

    /** What's in the notification shade, newest first. hide: titles only, no words (phone locked). */
    static String list(Context c, boolean hide) {
        JSONArray a = new JSONArray();
        Notes me = live;
        if (me == null) return a.toString();
        try {
            StatusBarNotification[] all = me.getActiveNotifications();
            java.util.Arrays.sort(all, new java.util.Comparator<StatusBarNotification>() { public int compare(StatusBarNotification x, StatusBarNotification y) { return Long.compare(y.getPostTime(), x.getPostTime()); } });
            for (StatusBarNotification s : all) {
                Notification n = s.getNotification();
                if (n == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) continue;
                String title = str(n.extras, Notification.EXTRA_TITLE), text = isMessage(n) ? newest(n) : str(n.extras, Notification.EXTRA_TEXT);
                if (title.isEmpty() && text.isEmpty()) continue;
                JSONObject o = new JSONObject();
                String app = "";
                try { android.content.pm.ApplicationInfo ai = n.extras.getParcelable("android.appInfo"); if (ai != null) app = String.valueOf(c.getPackageManager().getApplicationLabel(ai)); } catch (Exception e) { }
                o.put("key", s.getKey()); o.put("pkg", s.getPackageName()); o.put("app", app.isEmpty() ? label(c, s.getPackageName()) : app);
                o.put("title", hide && isMessage(n) ? "" : title); o.put("text", hide ? "" : clip(text, 400));
                o.put("at", s.getPostTime()); o.put("clear", s.isClearable()); o.put("mine", c.getPackageName().equals(s.getPackageName()));
                a.put(o);
            }
        } catch (Exception e) { }
        return a.toString();
    }
    static StatusBarNotification find(String key) {
        Notes me = live; if (me == null) return null;
        try { for (StatusBarNotification s : me.getActiveNotifications()) if (s.getKey().equals(key)) return s; } catch (Exception e) { }
        return null;
    }
    /** Opens what a notification points at (as tapping it in the shade would). */
    static boolean open(String key) {
        StatusBarNotification s = find(key);
        PendingIntent p = s == null ? null : s.getNotification().contentIntent;
        if (p == null) return false;
        try { p.send(); } catch (Exception e) { return false; }
        if ((s.getNotification().flags & Notification.FLAG_AUTO_CANCEL) != 0) try { live.cancelNotification(key); } catch (Exception e) { }
        return true;
    }
    static boolean dismiss(String key) {
        Notes me = live; if (me == null) return false;
        try { me.cancelNotification(key); return true; } catch (Exception e) { return false; }
    }
}
