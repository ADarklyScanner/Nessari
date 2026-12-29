package com.darkly.nessari;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.webkit.JavascriptInterface;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/** Nessari Solo's window: her first app's, on her own ports, and with a way to hand her files (a brain, a book). */
public class SoloActivity extends MainActivity {
    static final int REQ_BRAIN = 14, REQ_BOOK = 15, REQ_VOICE = 16;
    static volatile SoloActivity now;
    // the file being copied in, if any (kept outside the window: the copy carries on while the window is rebuilt)
    static volatile String addName = "", addError = "", addDone = "";
    static volatile long addGot, addOf;
    static volatile Thread adding;

    @Override protected void onCreate(Bundle saved) {
        PORT = Solo.PAGE; HOME = "http://127.0.0.1:" + Solo.PAGE + "/";
        now = this;
        super.onCreate(saved);
    }
    @Override protected void onDestroy() { if (now == this) now = null; super.onDestroy(); }
    @Override void startHosts() { Solo.start(this); }
    @Override Class<?> keeper() { return SoloKeepAlive.class; }
    @Override Bridge bridge() { return new SoloBridge(); }
    @Override void startHer() { Solo.start(this); note("She starts by herself. Give her a few seconds."); }
    @Override void openTermux() { note("This Nessari doesn't use Termux."); }
    @Override String asleep() {
        return ASLEEP.substring(0, ASLEEP.indexOf("<h1>"))
            + "<h1>Nessari is waking up</h1><p>The first time takes up to a minute: she is unpacking.</p><p id=n></p>"
            + "<script>function note(t){document.getElementById('n').textContent=t}"
            + "setTimeout(function(){var t='';try{t=NessariApp.whyNot()}catch(e){}note(t?'Still trying. The last thing she wrote: '+t:'Still trying.')},45000)</script>";
    }

    // ---------------- handing her a file ----------------
    void choose(int what) {
        if (adding != null && adding.isAlive()) { js("added", state()); return; }
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");                                    // (Android has no kind of its own for a .gguf, so every file is shown and hers is checked after)
        try { startActivityForResult(i, what); } catch (Exception e) { addError = "This phone has no file picker."; js("added", state()); }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code != REQ_BRAIN && code != REQ_BOOK && code != REQ_VOICE) { super.onActivityResult(code, result, data); return; }
        if (result == RESULT_OK && data != null && data.getData() != null) add(data.getData(), code);
    }

    void add(final Uri from, final int what) {
        final boolean brain = what == REQ_BRAIN, voice = what == REQ_VOICE;
        if (adding != null && adding.isAlive()) return;
        String name = ""; long size = -1;
        try (Cursor c = getContentResolver().query(from, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
            if (c != null && c.moveToFirst()) { name = c.getString(0); if (!c.isNull(1)) size = c.getLong(1); }
        } catch (Exception e) { }
        String plain = plainName(name);
        // (a voice layer is told from a whole brain by "lora" in its name, so it gets one if it came without)
        if (voice && plain.toLowerCase(java.util.Locale.ROOT).endsWith(".gguf") && !plain.toLowerCase(java.util.Locale.ROOT).matches(".*(lora|adapter).*")) plain = plain.substring(0, plain.length() - 5) + "-lora.gguf";
        final String file = plain;
        final long of = size;
        addName = file; addGot = 0; addOf = Math.max(0, size); addError = ""; addDone = "";
        if (brain && !file.toLowerCase(java.util.Locale.ROOT).endsWith(".gguf")) { addError = "That isn't a brain file. Pick one that ends in .gguf."; js("added", state()); return; }
        if (brain && (file.toLowerCase(java.util.Locale.ROOT).matches(".*(mmproj|adapter|(^|[-_.])lora([-_.]|$)).*") || size >= 0 && size < 50L * 1024 * 1024)) { addError = "That .gguf is an add-on or a piece of a brain, not a whole one."; js("added", state()); return; }      // (the same rule her server goes by: brainhost.js)
        if (voice && (!file.toLowerCase(java.util.Locale.ROOT).endsWith(".gguf") || size > 2000L * 1024 * 1024)) { addError = "That isn't a voice layer. It's the small .gguf with lora in its name."; js("added", state()); return; }
        if (!brain && !voice && !file.toLowerCase(java.util.Locale.ROOT).matches(".*\\.(txt|md|epub|pdf)")) { addError = "I can read .txt, .md, .epub and .pdf books."; js("added", state()); return; }
        final File dir = new File(getFilesDir(), brain || voice ? "brain/models" : "her/robot/data/library");
        final android.content.ContentResolver files = getApplicationContext().getContentResolver();
        adding = new Thread(new Runnable() { public void run() {
            File part = new File(dir, file + ".part");
            try {
                dir.mkdirs();
                long room = dir.getUsableSpace();
                if (of > 0 && room < of + 300L * 1024 * 1024) throw new IOException("There isn't room: it needs " + (of >> 20) + " MB, and " + (room >> 20) + " MB is free");
                InputStream in = files.openInputStream(from);
                if (in == null) throw new IOException("Android wouldn't open it");
                long said = 0;
                try (InputStream i = in; OutputStream out = new FileOutputStream(part)) {
                    byte[] buf = new byte[1 << 20];
                    for (int n; (n = i.read(buf)) > 0; ) {
                        out.write(buf, 0, n); addGot += n;
                        if (System.currentTimeMillis() - said > 500) { said = System.currentTimeMillis(); tell(); }
                    }
                }
                if (of > 0 && part.length() != of) throw new IOException("only " + (part.length() >> 20) + " of " + (of >> 20) + " MB came through");
                if ((brain || voice) && !isGguf(part)) throw new IOException("It isn't a real .gguf file (it may be a half-finished download)");
                File done = new File(dir, file);
                if (!part.renameTo(done)) { done.delete(); if (!part.renameTo(done)) throw new IOException("couldn't put it in place"); }
                if ((brain || voice) && ServerHost.one != null) ServerHost.one.links();
                addDone = file;
            } catch (Throwable t) { part.delete(); addError = String.valueOf(t.getMessage() == null ? t : t.getMessage()); }
            tell();
        } }, "add-file");
        adding.start();
    }
    static boolean isGguf(File f) throws IOException { try (FileInputStream i = new FileInputStream(f)) { return i.read() == 'G' && i.read() == 'G' && i.read() == 'U' && i.read() == 'F'; } }
    static String plainName(String s) { return (s == null ? "" : s).replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").replaceAll("^[.\\s]+", "").trim(); }
    static void tell() { SoloActivity a = now; if (a != null) a.js("added", state()); }
    static JSONObject state() {
        return obj("name", addName, "got", addGot, "of", addOf, "error", addError, "done", addDone, "busy", addError.length() == 0 && addDone.length() == 0 && addName.length() > 0);
    }

    class SoloBridge extends Bridge {
        @JavascriptInterface public boolean solo() { return true; }
        @JavascriptInterface public String soloVersion() { return Solo.version(SoloActivity.this); }
        @JavascriptInterface public void addBrain() { ui.post(new Runnable() { public void run() { choose(REQ_BRAIN); } }); }
        @JavascriptInterface public void addVoice() { ui.post(new Runnable() { public void run() { choose(REQ_VOICE); } }); }
        @JavascriptInterface public void addBook() { ui.post(new Runnable() { public void run() { choose(REQ_BOOK); } }); }
        @JavascriptInterface public String adding() { return state().toString(); }
        /** For the waking-up page, when it takes too long: the last line her server wrote. */
        @JavascriptInterface public String whyNot() {
            String[] l = BrainHost.tail(new File(getFilesDir(), "her/robot/data/logs/server-app.log"), 1500).trim().split("\n");
            String s = l[l.length - 1]; return s.length() > 300 ? s.substring(0, 300) : s;
        }
    }
}
