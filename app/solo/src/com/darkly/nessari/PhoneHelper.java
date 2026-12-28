package com.darkly.nessari;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.AudioManager;
import android.net.Uri;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.BatteryManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.MediaStore;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * The phone's extras (torch, vibration, volume, notifications, where she is), done by this app itself.
 *
 * Her server asks for them by the names Termux:API gave them ("termux-torch on"), through a helper on this phone; in
 * her first app that helper is in Termux (scripts/termux-helper.js), and here it is this class, speaking the same way.
 * What only Termux can do (the phone controls over adb, other apps' notifications) answers that it can't.
 */
final class PhoneHelper {
    static final class Cant extends Exception { Cant(String why) { super(why); } }
    final Context c; final Handler ui = new Handler(Looper.getMainLooper());
    PhoneHelper(Context c) { this.c = c; }

    static void start(Context c, int port) {
        final PhoneHelper h = new PhoneHelper(c);
        MiniHttp.start(port, "phone-helper", new MiniHttp.Handler() { public MiniHttp.Answer handle(MiniHttp.Ask a) throws Exception { return h.handle(a); } });
    }

    MiniHttp.Answer handle(MiniHttp.Ask a) throws Exception {
        if (a.path.equals("/status")) return MiniHttp.Answer.json(200, "{\"ok\":true,\"brain\":false,\"hearing\":false}");
        if (!a.path.equals("/run") || !a.method.equals("POST")) return null;
        String kind = a.head.get("content-type");
        if (kind == null || !kind.startsWith("application/json")) return MiniHttp.Answer.json(415, "{\"error\":\"not from her\"}");      // (a web page elsewhere can't send this kind without asking first)
        JSONObject j = new JSONObject(new String(a.body, "UTF-8"));
        ArrayList<String> args = new ArrayList<String>();
        JSONArray l = j.optJSONArray("args");
        for (int i = 0; l != null && i < l.length(); i++) args.add(l.getString(i));
        String out = "", why = "";
        try { out = run(j.optString("cmd"), args); }
        catch (Throwable t) { why = String.valueOf(t.getMessage() == null ? t : t.getMessage()).replaceAll("[^\\x20-\\x7e]", " "); if (why.length() > 300) why = why.substring(0, 300); }
        MiniHttp.Answer r = new MiniHttp.Answer(200, "application/octet-stream", MiniHttp.utf8(out));
        r.extra = "x-code: " + (why.length() > 0 ? 1 : 0) + "\r\n" + (why.length() > 0 ? "x-error: " + why + "\r\n" : "");
        return r;
    }

    static String after(List<String> args, String flag, String otherwise) { int i = args.indexOf(flag); return i >= 0 && i + 1 < args.size() ? args.get(i + 1) : otherwise; }
    boolean may(String p) { return c.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }

    String run(String cmd, final List<String> args) throws Exception {
        if (cmd.equals("termux-torch")) {
            CameraManager cm = (CameraManager) c.getSystemService(Context.CAMERA_SERVICE);
            for (String id : cm.getCameraIdList())
                if (Boolean.TRUE.equals(cm.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE))) { cm.setTorchMode(id, args.contains("on")); return ""; }
            throw new Cant("this phone has no flashlight");
        }
        if (cmd.equals("termux-vibrate")) {
            ((Vibrator) c.getSystemService(Context.VIBRATOR_SERVICE)).vibrate(VibrationEffect.createOneShot(Math.max(1, Math.min(5000, Long.parseLong(after(args, "-d", "300")))), VibrationEffect.DEFAULT_AMPLITUDE));
            return "";
        }
        if (cmd.equals("termux-toast")) { final String t = args.isEmpty() ? "" : args.get(args.size() - 1); ui.post(new Runnable() { public void run() { Toast.makeText(c, t, Toast.LENGTH_LONG).show(); } }); return ""; }
        if (cmd.equals("termux-volume")) return volume(args);
        if (cmd.equals("termux-battery-status")) {
            Intent b = c.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            int plug = b.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0), st = b.getIntExtra(BatteryManager.EXTRA_STATUS, 0);
            return new JSONObject().put("percentage", Math.round(b.getIntExtra(BatteryManager.EXTRA_LEVEL, 0) * 100f / Math.max(1, b.getIntExtra(BatteryManager.EXTRA_SCALE, 100))))
                .put("plugged", plug == 0 ? "UNPLUGGED" : plug == BatteryManager.BATTERY_PLUGGED_AC ? "PLUGGED_AC" : plug == BatteryManager.BATTERY_PLUGGED_USB ? "PLUGGED_USB" : "PLUGGED_WIRELESS")
                .put("status", st == BatteryManager.BATTERY_STATUS_CHARGING ? "CHARGING" : st == BatteryManager.BATTERY_STATUS_FULL ? "FULL" : st == BatteryManager.BATTERY_STATUS_NOT_CHARGING ? "NOT_CHARGING" : "DISCHARGING")
                .put("temperature", b.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) / 10.0).toString();
        }
        if (cmd.equals("termux-notification")) {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            nm.createNotificationChannel(new NotificationChannel("her", "From Nessari", NotificationManager.IMPORTANCE_DEFAULT));
            if (!nm.areNotificationsEnabled()) throw new Cant("permission: notifications are off for this app");
            nm.notify(after(args, "--id", "nessari"), 2, new Notification.Builder(c, "her").setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle(after(args, "--title", "Nessari")).setContentText(after(args, "--content", "")).setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(c, 0, new Intent(c, SoloActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build());
            return "";
        }
        if (cmd.equals("termux-notification-remove")) { ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).cancel(args.isEmpty() ? "nessari" : args.get(0), 2); return ""; }
        if (cmd.equals("termux-open-url")) { c.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(args.get(0))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return ""; }
        if (cmd.equals("termux-brightness")) {                // (her own screen's, while she is on it: the whole phone's needs a special permission)
            final SoloActivity a = SoloActivity.now; if (a == null) throw new Cant("her screen isn't open");
            final float v = args.isEmpty() || args.get(0).equals("auto") ? -1 : Float.parseFloat(args.get(0)) / 255f;
            ui.post(new Runnable() { public void run() { a.new Bridge().brightness(v); } });
            return "";
        }
        if (cmd.equals("termux-location")) return where(after(args, "-r", "once").equals("last"));
        if (cmd.equals("termux-wifi-connectioninfo")) {
            WifiInfo w = ((WifiManager) c.getSystemService(Context.WIFI_SERVICE)).getConnectionInfo(); int ip = w.getIpAddress();
            return new JSONObject().put("ssid", String.valueOf(w.getSSID()).replaceAll("^\"|\"$", "")).put("rssi", w.getRssi()).put("link_speed_mbps", w.getLinkSpeed()).put("frequency_mhz", w.getFrequency())
                .put("ip", (ip & 255) + "." + (ip >> 8 & 255) + "." + (ip >> 16 & 255) + "." + (ip >>> 24)).put("supplicant_state", String.valueOf(w.getSupplicantState())).toString();
        }
        if (cmd.equals("termux-media-scan")) { for (String f : args) gallery(new File(f)); return ""; }
        throw new Cant("this Nessari can't do that without Termux (" + cmd + ")");
    }

    static final String[] STREAMS = { "music", "ring", "notification", "alarm", "system", "call" };
    static final int[] STREAM_IDS = { AudioManager.STREAM_MUSIC, AudioManager.STREAM_RING, AudioManager.STREAM_NOTIFICATION, AudioManager.STREAM_ALARM, AudioManager.STREAM_SYSTEM, AudioManager.STREAM_VOICE_CALL };
    String volume(List<String> args) throws Exception {
        AudioManager am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        if (args.size() >= 2) {
            for (int i = 0; i < STREAMS.length; i++) if (STREAMS[i].equals(args.get(0))) { am.setStreamVolume(STREAM_IDS[i], Math.max(0, Math.min(am.getStreamMaxVolume(STREAM_IDS[i]), Integer.parseInt(args.get(1)))), 0); return ""; }
            throw new Cant("no volume called " + args.get(0));
        }
        JSONArray a = new JSONArray();
        for (int i = 0; i < STREAMS.length; i++) a.put(new JSONObject().put("stream", STREAMS[i]).put("volume", am.getStreamVolume(STREAM_IDS[i])).put("max_volume", am.getStreamMaxVolume(STREAM_IDS[i])));
        return a.toString();
    }

    String where(boolean last) throws Exception {
        if (!may(Manifest.permission.ACCESS_COARSE_LOCATION) && !may(Manifest.permission.ACCESS_FINE_LOCATION)) throw new Cant("permission: location isn't allowed for this app");
        final LocationManager lm = (LocationManager) c.getSystemService(Context.LOCATION_SERVICE);
        final Location[] got = new Location[1];
        for (String p : lm.getProviders(true)) { try { Location l = lm.getLastKnownLocation(p); if (l != null && (got[0] == null || l.getTime() > got[0].getTime())) got[0] = l; } catch (SecurityException e) { } }
        if (!last && (got[0] == null || System.currentTimeMillis() - got[0].getTime() > 5 * 60000)) {
            final CountDownLatch done = new CountDownLatch(1);
            final LocationListener hear = new LocationListener() {
                public void onLocationChanged(Location l) { got[0] = l; done.countDown(); }
                public void onStatusChanged(String p, int s, Bundle b) { } public void onProviderEnabled(String p) { } public void onProviderDisabled(String p) { } };
            try {
                for (String p : new String[] { LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER })
                    try { if (lm.isProviderEnabled(p)) lm.requestLocationUpdates(p, 0, 0, hear, Looper.getMainLooper()); } catch (Exception e) { }
                done.await(15, TimeUnit.SECONDS);
            } finally { lm.removeUpdates(hear); }
        }
        Location l = got[0]; if (l == null) throw new Cant("the phone doesn't know where it is (is Location on?)");
        return new JSONObject().put("latitude", l.getLatitude()).put("longitude", l.getLongitude()).put("accuracy", l.getAccuracy()).put("altitude", l.getAltitude()).put("speed", l.getSpeed()).put("bearing", l.getBearing()).put("provider", l.getProvider()).toString();
    }

    /** A photo, video or memo of hers, copied into the phone's gallery (her own files can't be seen by other apps). */
    void gallery(File f) throws Exception {
        String n = f.getName().toLowerCase(Locale.ROOT), dir = f.getParentFile().getName();
        boolean pic = n.endsWith(".jpg") || n.endsWith(".png"), voice = dir.equals("voice");
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, f.getName());
        v.put(MediaStore.MediaColumns.MIME_TYPE, n.endsWith(".png") ? "image/png" : pic ? "image/jpeg" : voice ? "audio/webm" : "video/webm");
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, (pic ? "Pictures" : voice ? "Music" : "Movies") + "/Nessari Solo");
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri to = c.getContentResolver().insert(pic ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI : voice ? MediaStore.Audio.Media.EXTERNAL_CONTENT_URI : MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v);
        if (to == null) throw new Cant("the gallery didn't take it");
        try (InputStream in = new FileInputStream(f); OutputStream out = c.getContentResolver().openOutputStream(to)) { byte[] b = new byte[65536]; for (int r; (r = in.read(b)) > 0; ) out.write(b, 0, r); }
        catch (Exception e) { c.getContentResolver().delete(to, null, null); throw e; }
        v.clear(); v.put(MediaStore.MediaColumns.IS_PENDING, 0); c.getContentResolver().update(to, v, null, null);
    }
}
