package com.darkly.nessari;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Runs her server (node, apphost.js) as a child of this app, instead of in Termux (v2.06).
 *
 * Android closes Termux whenever it wants the memory, and her server went with it: in the middle of an answer she
 * "lost touch with her brain", and until Termux was started again nobody was there to answer at all. Her brain and
 * her hearing already ran here (BrainHost), and they were never closed with Termux. Now her server does too.
 *
 * robot-app packs Termux's node into this app (libnode.so, its libraries beside it) and a copy of her code
 * (libnessari-code.so, a zip). This unpacks the code into this app's storage the first time, and again after each
 * new app, then keeps node running it: started again at once when it asks to be (exit 3: Termux handed over newer
 * code or files), and after a pause when it stops by itself. It keeps Termux's layout: HOME/robot (her code),
 * HOME/robot/data (her files), HOME/models (links to the brain and hearing models BrainHost already keeps).
 *
 * apphost.js always opens a small door for Termux on 127.0.0.1:3001; her server itself (:3000) runs only after
 * Termux has handed her over (robot, robot-go). Without libnode.so in the app (an older robot-app, or a node that
 * couldn't be packed) none of this runs, and her server stays in Termux as before.
 *
 * Plain Java on purpose (no Android classes), like BrainHost: it is tested on a computer.
 */
public final class ServerHost implements Runnable {
    static final String NODE = "libnode.so", CODE = "libnessari-code.so";
    static ServerHost one;
    static final java.util.HashMap<String, String> EXTRA = new java.util.HashMap<String, String>();      // more for her server's environment (her app that needs no Termux: its ports)

    /** Started once per app process, from the window and from the keep-alive service, whichever comes first. */
    public static synchronized ServerHost start(File files, File cache, String libDir) {
        if (one == null && new File(libDir, NODE).isFile()) {
            one = new ServerHost(files, cache, libDir);
            Thread t = new Thread(one, "server-host");
            t.setDaemon(true);
            t.start();
        }
        return one;
    }

    final File files, cache, home, robot, data, logs, log, models, pidFile;
    final String libDir;
    Process proc;
    public volatile boolean stopping;
    public int exits, quick;
    public long startedAt;

    public ServerHost(File files, File cache, String libDir) {
        this.files = files;
        this.cache = cache;
        this.libDir = libDir;
        this.home = new File(files, "her");
        this.robot = new File(home, "robot");
        this.data = new File(robot, "data");
        this.logs = new File(data, "logs");
        this.log = new File(logs, "server-app.log");
        this.models = new File(home, "models");
        this.pidFile = new File(home, "server.pid");
    }

    public void run() {
        killLeftOver();
        while (!stopping) {
            long wait = 2000;
            try {
                prepare();
                startedAt = System.currentTimeMillis();
                proc = launch();
                write(pidFile, String.valueOf(BrainHost.pidOf(proc)));
                // While it runs: the links to her models kept up to date (BrainHost takes its copies as she needs them).
                while (!proc.waitFor(20, TimeUnit.SECONDS)) { if (stopping) break; links(); }
                if (stopping) break;
                int code = proc.exitValue();
                long ran = System.currentTimeMillis() - startedAt;
                exits++;
                if (code == 3) { wait = 300; quick = 0; }                                // asked to start again (handed newer code or files)
                else if (ran < 15000) { quick++; wait = Math.min(60000, 2000L << Math.min(quick, 5)); }      // it keeps stopping straight away: a longer pause each time
                else { quick = 0; wait = 2000; }
                note("her server stopped (code " + code + ") after " + (ran / 1000) + " s; starting it again in " + (wait / 1000.0) + " s");
            } catch (Throwable t) {
                note("her server couldn't be started: " + t);
                quick++; wait = Math.min(60000, 2000L << Math.min(quick, 5));
            } finally { proc = null; }
            try { Thread.sleep(wait); } catch (InterruptedException e) { break; }
        }
        stop();
    }

    Process launch() throws IOException {
        if (log.length() > 5L * 1024 * 1024) { File old = new File(logs, "server-app.log.1"); old.delete(); log.renameTo(old); }
        ProcessBuilder pb = new ProcessBuilder(new File(libDir, NODE).getPath(), new File(robot, "apphost.js").getPath());
        pb.directory(robot);
        Map<String, String> env = pb.environment();
        env.put("HOME", home.getPath());
        env.put("ROBOT_DATA", data.getPath());
        env.put("NESSARI_HOST", "app");
        env.put("NESSARI_LIB", libDir);
        env.put("LD_LIBRARY_PATH", libDir);
        env.put("TMPDIR", cache.getPath());
        env.put("PATH", "/system/bin:/system/xbin");
        env.put("SSL_CERT_DIR", "/system/etc/security/cacerts");          // (Android's own list of who to trust online, for the online brains he may choose)
        env.putAll(EXTRA);
        pb.redirectErrorStream(true);
        pb.redirectOutput(ProcessBuilder.Redirect.appendTo(log));
        return pb.start();
    }

    public synchronized void stop() {
        stopping = true;
        Process p = proc;
        if (p == null) return;
        try {
            p.destroy();
            for (int i = 0; i < 30 && p.isAlive(); i++) Thread.sleep(100);
            if (p.isAlive()) p.destroyForcibly();
        } catch (Throwable t) { }
        pidFile.delete();
    }

    /** One left from before this app's process was last killed still holds the ports: it goes first. */
    void killLeftOver() {
        String old = read(pidFile).trim();
        if (old.isEmpty()) return;
        try {
            if (read(new File("/proc/" + old + "/cmdline")).contains("apphost.js")) {
                new ProcessBuilder("kill", old).start().waitFor();
                Thread.sleep(1500);
                if (new File("/proc/" + old).exists()) new ProcessBuilder("kill", "-9", old).start().waitFor();
            }
        } catch (Throwable t) { }
        pidFile.delete();
    }

    // ---------------- her code, and the links to her models ----------------
    void prepare() throws IOException {
        logs.mkdirs();
        models.mkdirs();
        File zip = new File(libDir, CODE), stamp = new File(robot, ".packed-code");
        String mark = zip.isFile() ? zip.length() + " " + zip.lastModified() : "";
        if (!new File(robot, "apphost.js").isFile() || (!mark.isEmpty() && !mark.equals(read(stamp).trim()))) {
            if (!zip.isFile()) throw new IOException("her app has no copy of her code in it (run robot-app again)");
            int n = unzip(zip, robot);
            write(stamp, mark);
            note("her code unpacked from her app (" + n + " files)");
        }
        links();
    }

    /** Unpacks her code. Only plain paths inside her folder; her files (data/) are never touched. */
    static int unzip(File zip, File into) throws IOException {
        int n = 0;
        String base = into.getCanonicalPath() + File.separator;
        ZipInputStream z = new ZipInputStream(new FileInputStream(zip));
        try {
            byte[] buf = new byte[65536];
            for (ZipEntry e; (e = z.getNextEntry()) != null; ) {
                String name = e.getName();
                if (e.isDirectory() || name.startsWith("data/") || name.contains("..")) continue;
                File f = new File(into, name);
                if (!f.getCanonicalPath().startsWith(base)) continue;
                f.getParentFile().mkdirs();
                File tmp = new File(f.getParentFile(), "." + f.getName() + ".tmp");
                OutputStream out = new FileOutputStream(tmp);
                try { for (int r; (r = z.read(buf)) > 0; ) out.write(buf, 0, r); } finally { out.close(); }
                if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f); }
                n++;
            }
        } finally { z.close(); }
        return n;
    }

    /** HOME/models holds a link to each model BrainHost keeps for her brain and her hearing (her server reads them there). */
    void links() {
        for (String kind : new String[] { "brain", "hearing" }) {
            File[] list = new File(new File(files, kind), "models").listFiles();
            if (list == null) continue;
            for (File m : list) {
                if (!m.isFile() || m.getName().startsWith(".") || m.getName().endsWith(".part")) continue;
                File link = new File(models, m.getName());
                if (link.exists()) continue;
                try { java.nio.file.Files.createSymbolicLink(link.toPath(), m.toPath()); } catch (Throwable t) { }
            }
        }
        File[] mine = models.listFiles();
        if (mine != null) for (File l : mine) { if (!l.exists()) l.delete(); }        // (a link whose model was dropped)
    }

    void note(String s) {
        try { logs.mkdirs(); OutputStream o = new FileOutputStream(log, true); try { o.write(("[her app] " + new java.util.Date() + " " + s + "\n").getBytes("UTF-8")); } finally { o.close(); } } catch (Throwable t) { }
    }
    static String read(File f) {
        try { InputStream in = new FileInputStream(f); try { byte[] b = new byte[(int) Math.min(f.length() > 0 ? f.length() : 4096, 65536)]; int n = in.read(b); return n > 0 ? new String(b, 0, n, "UTF-8") : ""; } finally { in.close(); } }
        catch (Throwable t) { return ""; }
    }
    static void write(File f, String s) {
        try { f.getParentFile().mkdirs(); OutputStream o = new FileOutputStream(f); try { o.write(s.getBytes("UTF-8")); } finally { o.close(); } } catch (Throwable t) { }
    }
}
