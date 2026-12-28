package com.darkly.nessari;

import android.content.Context;

import java.io.File;

/**
 * What makes Nessari Solo whole: her server, brain, voice, hearing and the phone's extras, all started from this app.
 *
 * Her first app (com.darkly.nessari) may be running on the same phone, so every port here is a hundred up from its
 * own: her page 3100 (3000 there), the phone's extras 3102 (3002), brain 8180 (8080), hearing 8181 (8081), voice 5690
 * (5590). There is no 3101: the door Termux uses on 3001 has nobody to open it for here.
 */
final class Solo {
    static final int PAGE = 3100, HELPER = 3102, BRAIN = 8180, HEARING = 8181, VOICE = 5690;
    static boolean started;

    static synchronized void start(Context any) {
        if (started) return;
        started = true;
        Context c = any.getApplicationContext();
        String lib = c.getApplicationInfo().nativeLibraryDir;
        File[] half = new File(c.getFilesDir(), "brain/models").listFiles();
        if (half != null) for (File f : half) if (f.getName().endsWith(".part")) f.delete();      // (a brain that was being copied in when the app was closed)
        BrainHost.keepAll = true;
        BrainHost.at = "http://127.0.0.1:" + PAGE;
        java.util.Map<String, String> e = ServerHost.EXTRA;
        e.put("NESSARI_SOLO", "1");
        e.put("PORT", String.valueOf(PAGE));
        e.put("NESSARI_HELPER_PORT", String.valueOf(HELPER));
        e.put("NESSARI_BRAIN_PORT", String.valueOf(BRAIN));
        e.put("NESSARI_HEARING_PORT", String.valueOf(HEARING));
        e.put("PIPER_PORT", String.valueOf(VOICE));
        e.put("TESSDATA_PREFIX", new File(c.getFilesDir(), "her/robot/public/vendor/tessdata").getPath());      // (what her text reader reads with)
        e.put("KMP_AFFINITY", "disabled");      // (her text reader's threads: placed by Android, not by it)
        try { PhoneHelper.start(c, HELPER); } catch (Throwable t) { }
        try { VoiceHost.start(lib, new File(c.getFilesDir(), "voice"), VOICE, HEARING); } catch (Throwable t) { }
        try { ServerHost.start(c.getFilesDir(), c.getCacheDir(), lib); } catch (Throwable t) { }
        try { BrainHost.start(c.getFilesDir(), c.getCacheDir(), lib, version(c)); } catch (Throwable t) { }
    }

    static String version(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName; } catch (Exception e) { return "?"; }
    }
}
