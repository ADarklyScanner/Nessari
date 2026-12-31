package com.darkly.nessari;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Runs her offline brain (llama-server) as a child of this app, instead of as a child of Termux.
 *
 * Why it matters where it runs: Android gives the processor's fast cores to whatever is on the screen and keeps
 * everything in the background on the slow ones. Her face is this app; her brain used to live in Termux, which is
 * in the background whenever she is on the screen. So she thought at a third of her speed exactly when she was
 * in use, and Android could kill Termux, brain and all, when it wanted the memory.
 *
 * How it works: her server (still in Termux, still the one that decides) is asked every couple of seconds what
 * should be running. It answers with the brain's settings and the files it needs. This class fetches the files
 * from her server into this app's own storage (another app's files can't be read), starts the brain program that
 * robot-app packed into this app, keeps it running, and reports back: running or not, how often it has died,
 * which cores Android lets it use, the end of its log. The brain listens where it always did (127.0.0.1:8080),
 * so nothing else in her changes. If this app isn't there, her server starts the brain in Termux as before.
 *
 * Her offline hearing (whisper-server) runs the same way, for the same reason: in Termux every sentence she heard
 * was worked out on the slow cores, twelve seconds and more before she could even start on an answer. One of these
 * looks after each program; they differ only in a name ("brain", "hearing") and the program they start.
 *
 * Plain Java on purpose (no Android classes): the same file runs on a computer, against her real server and the
 * real programs, which is how it is tested.
 */
public final class BrainHost implements Runnable {
    static final String BRAIN = "libllama-server.so", HEARING = "libwhisper-server.so";       // (programs packed into an app have to be named like libraries)
    static BrainHost one, ears;
    // Her app that needs no Termux (app/solo) keeps every brain he gives it (there is no other copy on the phone), has
    // her server on a port of its own, and does her hearing another way (VoiceHost).
    static boolean keepAll;
    static String at = "http://127.0.0.1:3000";

    /** Started once per app process, from the window and from the keep-alive service, whichever comes first. */
    public static synchronized BrainHost start(File files, File cache, String libDir, String version) {
        if (one == null) {
            one = new BrainHost(files, cache, libDir, version, at);
            if (!keepAll) ears = new BrainHost(files, cache, libDir, version, at, "hearing", HEARING);
            for (BrainHost h : keepAll ? new BrainHost[] { one } : new BrainHost[] { one, ears }) {
                Thread t = new Thread(h, h.name + "-host");
                t.setDaemon(true);
                t.start();
            }
        }
        return one;
    }

    final File home, cache, models, saves, logFile, pidFile;
    final String libDir, version, server, name, program, word;
    Process proc;
    String runningKey = "", state = "idle", lastKeySeen = "";
    long startedAt, nextStartAt, lastRan, logSeen = -1;
    int exits, quick, lastExit = -1, pid;
    volatile String fetchName = "", fetchError = "";
    volatile long fetchGot, fetchOf;
    Thread fetcher;
    public volatile boolean stopping;
    public long patience = 60000;           // how long the brain is kept running with her server not answering
    long lastOk;

    public BrainHost(File files, File cache, String libDir, String version, String server) {
        this(files, cache, libDir, version, server, "brain", BRAIN);
    }

    /** name: what her server calls it ("brain", "hearing"), also its folder in this app's storage. program: its file in the app's library folder. */
    public BrainHost(File files, File cache, String libDir, String version, String server, String name, String program) {
        this.name = name;
        this.program = program;
        this.word = program.replaceAll("^lib|\\.so$", "");                // "llama-server": how a left-over one is recognised
        this.home = new File(files, name);
        this.cache = cache;
        this.models = new File(home, "models");
        this.saves = new File(home, "saves");
        this.logFile = new File(home, name + ".log");
        this.pidFile = new File(home, name + ".pid");
        this.libDir = libDir;
        this.version = version;
        this.server = server;
    }

    public void run() {
        models.mkdirs();
        saves.mkdirs();
        killLeftOver();
        lastOk = System.currentTimeMillis();
        while (!stopping) {
            // Her server not answering for a moment (it restarts on every update) changes nothing: the brain keeps
            // running. Gone for a minute (robot-stop), there is nobody left to think for, and the memory is given back.
            try { tick(); lastOk = System.currentTimeMillis(); }
            catch (Throwable t) { if (proc != null && !alive()) reap(); if (alive() && System.currentTimeMillis() - lastOk > patience) stop(); }
            try { Thread.sleep(proc == null || fetcher != null ? 1200 : 2500); } catch (InterruptedException e) { break; }
        }
        stop();
    }

    // ---------------- one look at what her server wants ----------------
    static final class Want {
        String key = "";
        boolean run, restart;
        List<String> args = new ArrayList<String>(), drop = new ArrayList<String>(), names = new ArrayList<String>();
        List<Long> sizes = new ArrayList<Long>();
    }

    static Want parse(String reply) {
        Want w = new Want();
        for (String line : reply.split("\n")) {
            int sp = line.indexOf(' ');
            String k = sp < 0 ? line : line.substring(0, sp), v = sp < 0 ? "" : line.substring(sp + 1);
            if (k.equals("key")) w.key = v;
            else if (k.equals("run")) w.run = v.equals("1");
            else if (k.equals("restart")) w.restart = v.equals("1");
            else if (k.equals("arg")) w.args.add(v);
            else if (k.equals("drop")) w.drop.add(v);
            else if (k.equals("file")) { int s2 = v.indexOf(' '); if (s2 > 0) { w.sizes.add(Long.valueOf(v.substring(0, s2))); w.names.add(v.substring(s2 + 1)); } }
        }
        return w;
    }

    void tick() throws IOException {
        if (proc != null && !alive()) reap();
        Want w = parse(post("/api/" + name + "/host", describe()));
        for (String d : w.drop) if (plain(d)) new File(saves, d).delete();
        if (!w.key.equals(lastKeySeen)) { lastKeySeen = w.key; quick = 0; nextStartAt = 0; }      // a new plan from her server: a clean slate

        // the files the brain needs, in this app's own storage
        boolean ready = true;
        for (int i = 0; i < w.names.size(); i++) {
            File f = new File(models, w.names.get(i));
            if (!plain(w.names.get(i))) { ready = false; continue; }
            if (!f.isFile() || f.length() != w.sizes.get(i).longValue()) { ready = false; fetch(w.names.get(i), w.sizes.get(i).longValue()); break; }
        }
        if (ready && !keepAll && !w.names.isEmpty() && fetcher == null) {                // a brain file he has replaced: its room back
            File[] all = models.listFiles();
            if (all != null) for (File f : all) if (!w.names.contains(f.getName())) f.delete();
        }

        boolean up = alive();
        if (!program()) { if (up) stop(); state = "no-program"; return; }
        if (!w.run || !ready) { if (up) stop(); state = ready ? "idle" : fetchError.length() > 0 ? "cant-fetch" : "fetching"; return; }
        if (up && (w.restart || !w.key.equals(runningKey))) { stop(); up = false; }
        if (!up && System.currentTimeMillis() >= nextStartAt) launch(w);
        else if (!up) state = "dead";
    }

    boolean program() { return new File(libDir, program).canExecute(); }
    boolean alive() { try { return proc != null && proc.isAlive(); } catch (Throwable t) { return false; } }
    static boolean plain(String name) { return name.length() > 0 && name.indexOf('/') < 0 && name.indexOf('\\') < 0 && !name.startsWith("."); }

    // ---------------- the brain program itself ----------------
    synchronized void launch(Want w) throws IOException {
        if (stopping) return;
        List<String> cmd = new ArrayList<String>();
        cmd.add(new File(libDir, program).getPath());
        for (String a : w.args) {
            if (a.startsWith("{file:") && a.endsWith("}")) a = new File(models, a.substring(6, a.length() - 1)).getPath();
            else if (a.equals("{saves}")) a = saves.getPath() + "/";
            cmd.add(a);
        }
        if (logFile.length() > 2 * 1024 * 1024) { logFile.delete(); logSeen = -1; }
        ProcessBuilder pb = new ProcessBuilder(cmd);
        pb.directory(home);
        Map<String, String> env = pb.environment();
        env.put("LD_LIBRARY_PATH", libDir);                                 // the libraries robot-app packed next to it
        env.put("HOME", home.getPath());
        env.put("TMPDIR", cache.getPath());
        pb.redirectErrorStream(true);
        pb.redirectOutput(ProcessBuilder.Redirect.appendTo(logFile));
        proc = pb.start();
        startedAt = System.currentTimeMillis();
        runningKey = w.key;
        pid = pidOf(proc);
        write(pidFile, String.valueOf(pid));
        state = "running";
    }

    /** It has stopped by itself. Counted, and how quickly: her server falls back to Termux when it keeps dying. */
    void reap() {
        try { lastExit = proc.exitValue(); } catch (Throwable t) { lastExit = -1; }
        lastRan = System.currentTimeMillis() - startedAt;
        exits++;
        quick = lastRan < 120000 ? quick + 1 : 0;
        proc = null; pid = 0; runningKey = "";
        pidFile.delete();
        nextStartAt = System.currentTimeMillis() + (quick >= 3 ? 30000 : 3000);
        state = "dead";
    }

    /** Stopped on purpose (new settings, or her server wants it off). Not counted as dying. */
    public synchronized void stop() {
        Process p = proc;
        if (p == null) return;
        try {
            p.destroy();
            for (int i = 0; i < 40 && p.isAlive(); i++) Thread.sleep(100);
            if (p.isAlive()) { p.destroyForcibly(); for (int i = 0; i < 20 && p.isAlive(); i++) Thread.sleep(100); }
        } catch (Throwable t) { }
        proc = null; pid = 0; runningKey = "";
        pidFile.delete();
        state = "idle";
    }

    /** A brain left running by an earlier run of this app (the app was killed, the brain wasn't) still holds the port. */
    void killLeftOver() {
        try {
            String old = read(pidFile).trim();
            if (old.matches("\\d+") && read(new File("/proc/" + old + "/cmdline")).contains(word)) {
                new ProcessBuilder("kill", old).start().waitFor();
                for (int i = 0; i < 30 && new File("/proc/" + old).exists(); i++) Thread.sleep(100);
                if (new File("/proc/" + old).exists()) new ProcessBuilder("kill", "-9", old).start().waitFor();
            }
        } catch (Throwable t) { }
        pidFile.delete();
    }

    static int pidOf(Process p) {
        try { Object v = Process.class.getMethod("pid").invoke(p); return ((Number) v).intValue(); } catch (Throwable t) { }
        try { String s = p.toString(); int i = s.indexOf("pid="); if (i >= 0) { int j = i + 4; while (j < s.length() && Character.isDigit(s.charAt(j))) j++; return Integer.parseInt(s.substring(i + 4, j)); } } catch (Throwable t) { }
        return 0;
    }

    // ---------------- fetching a brain file from her server ----------------
    void fetch(final String file, final long size) {
        if (fetcher != null && fetcher.isAlive()) return;
        fetcher = null;
        long room = models.getUsableSpace();
        if (room < size + 300L * 1024 * 1024) { fetchError = "no room: " + (room >> 20) + " MB free, " + (size >> 20) + " MB needed"; return; }
        fetchName = file; fetchOf = size; fetchGot = 0; fetchError = "";
        fetcher = new Thread(new Runnable() { public void run() {
            File part = new File(models, file + ".part");
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(server + "/api/" + name + "/file?name=" + URLEncoder.encode(file, "UTF-8")).openConnection();
                c.setConnectTimeout(4000); c.setReadTimeout(30000);
                if (c.getResponseCode() != 200) throw new IOException("her server said " + c.getResponseCode());
                InputStream in = c.getInputStream();
                OutputStream out = new FileOutputStream(part);
                byte[] buf = new byte[1 << 20];
                long got = 0;
                try { for (int n; (n = in.read(buf)) > 0; ) { out.write(buf, 0, n); got += n; fetchGot = got; } } finally { out.close(); in.close(); }
                if (got != size) throw new IOException("got " + got + " of " + size + " bytes");
                File done = new File(models, file);
                done.delete();
                if (!part.renameTo(done)) throw new IOException("couldn't put it in place");
            } catch (Throwable t) {
                part.delete();
                fetchError = String.valueOf(t.getMessage());
                try { Thread.sleep(5000); } catch (InterruptedException e) { }                  // (and then it is tried again)
            } finally { if (c != null) c.disconnect(); fetchName = ""; }
        } }, name + "-fetch");
        fetcher.setDaemon(true);
        fetcher.start();
    }

    // ---------------- what her server is told ----------------
    String describe() {
        if (fetcher != null && !fetcher.isAlive()) fetcher = null;
        StringBuilder b = new StringBuilder();
        line(b, "v", version);
        line(b, "program", program() ? String.valueOf(new File(libDir, program).length()) : "0");
        line(b, "state", state);
        line(b, "key", runningKey);
        line(b, "pid", String.valueOf(pid));
        line(b, "started", String.valueOf(startedAt));
        line(b, "exits", exits + " " + quick + " " + lastExit + " " + lastRan);
        if (fetchName.length() > 0) line(b, "fetch", fetchGot + " " + fetchOf + " " + fetchName);
        if (fetchError.length() > 0) line(b, "fetch-error", fetchError);
        line(b, "room", String.valueOf(models.getUsableSpace()));
        File[] ms = models.listFiles();
        if (ms != null) for (File f : ms) if (!f.getName().endsWith(".part")) line(b, "have", f.length() + " " + f.getName());
        File[] ss = saves.listFiles();
        if (ss != null) for (File f : ss) line(b, "save", f.length() + " " + f.lastModified() + " " + f.getName());
        // which of Android's groups this app and its brain are in, and the cores the brain may use right now
        line(b, "group-app", read(new File("/proc/self/cpuset")).trim());
        if (pid > 0) {
            line(b, "group-brain", read(new File("/proc/" + pid + "/cpuset")).trim());
            String st = read(new File("/proc/" + pid + "/status"));
            int i = st.indexOf("Cpus_allowed_list:");
            if (i >= 0) { int e = st.indexOf('\n', i); line(b, "cores-brain", st.substring(i + 18, e < 0 ? st.length() : e).trim()); }
        }
        long len = logFile.length();
        if (len != logSeen) { logSeen = len; try { line(b, "log", URLEncoder.encode(tail(logFile, 1500), "UTF-8")); } catch (Throwable t) { } }
        return b.toString();
    }

    static void line(StringBuilder b, String k, String v) { b.append(k).append(' ').append(v.replace('\n', ' ')).append('\n'); }

    String post(String path, String body) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(server + path).openConnection();
        try {
            c.setConnectTimeout(2500); c.setReadTimeout(8000);
            c.setRequestMethod("POST"); c.setDoOutput(true);
            c.setRequestProperty("content-type", "text/plain; charset=utf-8");
            OutputStream out = c.getOutputStream();
            out.write(body.getBytes("UTF-8"));
            out.close();
            if (c.getResponseCode() != 200) throw new IOException("her server said " + c.getResponseCode());
            return slurp(c.getInputStream());
        } finally { c.disconnect(); }
    }

    // ---------------- small file helpers ----------------
    static String slurp(InputStream in) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        try { for (int n; (n = in.read(buf)) > 0; ) o.write(buf, 0, n); } finally { in.close(); }
        return new String(o.toByteArray(), "UTF-8");
    }
    static String read(File f) { try { return slurp(new FileInputStream(f)).replace('\0', ' '); } catch (Throwable t) { return ""; } }
    static void write(File f, String s) { try { FileOutputStream o = new FileOutputStream(f); o.write(s.getBytes("UTF-8")); o.close(); } catch (Throwable t) { } }
    static String tail(File f, int n) {
        try {
            RandomAccessFile r = new RandomAccessFile(f, "r");
            try { long len = r.length(); r.seek(Math.max(0, len - n)); byte[] b = new byte[(int) Math.min(n, len)]; r.readFully(b); return new String(b, "UTF-8"); } finally { r.close(); }
        } catch (Throwable t) { return ""; }
    }
}
