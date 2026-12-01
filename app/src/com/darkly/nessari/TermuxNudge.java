package com.darkly.nessari;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Termux's helper, started again when it's gone (app 2.5). Her server runs inside this app, and the few things only
 * Termux has (her phone controls, her Piper voice, the Termux:API extras) are asked of a small helper in Termux
 * (scripts/termux-helper.js). When Android closed Termux, those stayed gone until he opened Termux himself: after a
 * restart her phone controls never came back. Now, while her server is up and the helper isn't, this asks Termux
 * to run the helper again, in the background (Termux's own "run a command" door, which robot-app allowed). At most
 * once every ten minutes, and not at all if Termux isn't there or hasn't allowed it.
 */
public class TermuxNudge implements Runnable {
    static TermuxNudge one;
    static final String TERMUX = "com.termux", RUN = "com.termux.permission.RUN_COMMAND";
    static final String NODE = "/data/data/com.termux/files/usr/bin/node", HELPER = "/data/data/com.termux/files/home/robot/termux-helper.js";
    final Context ctx;
    long askedAt = 0;
    int misses = 0;

    static synchronized void start(Context c) {
        if (one != null) return;
        one = new TermuxNudge(c.getApplicationContext());
        Thread t = new Thread(one, "termux-nudge");
        t.setDaemon(true);
        t.start();
    }
    TermuxNudge(Context c) { ctx = c; }

    static boolean answers(String url) {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(1500); c.setReadTimeout(2500);
            int code = c.getResponseCode(); c.disconnect();
            return code > 0;
        } catch (Throwable t) { return false; }
    }
    /** Should it ask now? Her server is up (inside this app), the helper hasn't answered twice running, and ten minutes have passed. */
    static boolean due(boolean server, boolean helper, int misses, long since) { return server && !helper && misses >= 2 && since >= 10 * 60 * 1000L; }

    public void run() {
        try { Thread.sleep(45000); } catch (InterruptedException e) { return; }        // (let her server and Termux start first)
        for (;;) {
            boolean server = answers("http://127.0.0.1:3000/api/status"), helper = answers("http://127.0.0.1:3002/status");
            misses = helper ? 0 : misses + 1;
            if (due(server, helper, misses, System.currentTimeMillis() - askedAt)) { askedAt = System.currentTimeMillis(); ask(); }
            try { Thread.sleep(60000); } catch (InterruptedException e) { return; }
        }
    }
    void ask() {
        try {
            if (ctx.checkSelfPermission(RUN) != PackageManager.PERMISSION_GRANTED) return;
            ctx.getPackageManager().getPackageInfo(TERMUX, 0);
            Intent i = new Intent();
            i.setClassName(TERMUX, "com.termux.app.RunCommandService");
            i.setAction("com.termux.RUN_COMMAND");
            i.putExtra("com.termux.RUN_COMMAND_PATH", NODE);
            i.putExtra("com.termux.RUN_COMMAND_ARGUMENTS", new String[] { HELPER });
            i.putExtra("com.termux.RUN_COMMAND_WORKDIR", "/data/data/com.termux/files/home/robot");
            i.putExtra("com.termux.RUN_COMMAND_BACKGROUND", true);
            ctx.startForegroundService(i);
        } catch (Throwable t) { }
    }
}
