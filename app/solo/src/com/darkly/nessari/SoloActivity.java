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
    static final int REQ_BRAIN = 14, REQ_BOOK = 15, REQ_VOICE = 16, REQ_FOLDER = 17, REQ_LOOK = 18;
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
        if (code == REQ_LOOK) return;                                                          // (her page asks mayLook() itself)
        if (code == REQ_FOLDER) {
            if (result == RESULT_OK && data != null && data.getData() != null) {
                try { getContentResolver().takePersistableUriPermission(data.getData(), Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Exception e) { }
                search();
            }
            return;
        }
        if (code != REQ_BRAIN && code != REQ_BOOK && code != REQ_VOICE) { super.onActivityResult(code, result, data); return; }
        if (result == RESULT_OK && data != null && data.getData() != null) add(data.getData(), code);
    }

    void add(final Uri from, final int what) {
        final boolean brain = what == REQ_BRAIN, voice = what == REQ_VOICE;
        if (adding != null && adding.isAlive()) return;
        adds = 0;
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
            String wrong = copy(files, from, dir, file, of, brain || voice);
            if (wrong.length() == 0) addDone = file; else addError = wrong;
            tell();
        } }, "add-file");
        adding.start();
    }
    /** Copies one file into her app. Returns "" when it is in, or what went wrong. */
    static String copy(android.content.ContentResolver files, Uri from, File dir, String file, long of, boolean gguf) {
        File part = new File(dir, file + ".part");
        addName = file; addGot = 0; addOf = Math.max(0, of);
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
            if (gguf && !isGguf(part)) throw new IOException("It isn't a real .gguf file (it may be a half-finished download)");
            File done = new File(dir, file);
            if (!part.renameTo(done)) { done.delete(); if (!part.renameTo(done)) throw new IOException("couldn't put it in place"); }
            if (gguf && ServerHost.one != null) ServerHost.one.links();
            return "";
        } catch (Throwable t) { part.delete(); return String.valueOf(t.getMessage() == null ? t : t.getMessage()); }
    }
    // ---------------- finding her files on the phone ----------------
    // What she can use is .gguf: a whole brain, or the small voice layer that sits on one. Books are left out.
    static final class Find { Uri at; String name, as, where, kind; long size, when; }
    static final java.util.List<Find> found = new java.util.ArrayList<Find>();
    static volatile Thread searching;
    static volatile int adds, addAt;
    static final java.util.List<String> addedVoices = new java.util.ArrayList<String>(), addFails = new java.util.ArrayList<String>();
    static volatile int addedBrains;

    boolean mayLook() {
        if (android.os.Build.VERSION.SDK_INT >= 30) return android.os.Environment.isExternalStorageManager();
        return checkSelfPermission(android.Manifest.permission.READ_EXTERNAL_STORAGE) == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }
    void askToLook() {
        if (android.os.Build.VERSION.SDK_INT < 30) { requestPermissions(new String[] { android.Manifest.permission.READ_EXTERNAL_STORAGE }, REQ_LOOK); return; }
        try { startActivityForResult(new Intent(android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + getPackageName())), REQ_LOOK); }
        catch (Exception e) { try { startActivityForResult(new Intent(android.provider.Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION), REQ_LOOK); } catch (Exception f) { } }
    }
    /** Looks through the phone's shared storage, and any folder he has pointed her at (Termux keeps its files to itself). */
    synchronized void search() {
        if (searching != null && searching.isAlive()) return;
        final boolean all = mayLook();
        final android.content.ContentResolver files = getApplicationContext().getContentResolver();
        final File mine = new File(getFilesDir(), "brain/models");
        final java.util.List<File> roots = new java.util.ArrayList<File>();
        if (all) {
            roots.add(android.os.Environment.getExternalStorageDirectory());
            for (File d : getExternalFilesDirs(null)) {                                        // (an SD card, where there is one)
                if (d == null) continue;
                int cut = d.getPath().indexOf("/Android/");
                if (cut > 0 && !d.getPath().startsWith(roots.get(0).getPath())) roots.add(new File(d.getPath().substring(0, cut)));
            }
        }
        searching = new Thread(new Runnable() { public void run() {
            java.util.List<Find> got = new java.util.ArrayList<Find>();
            for (File r : roots) walk(files, r, 0, got);
            for (android.content.UriPermission p : files.getPersistedUriPermissions()) {
                Uri tree = p.getUri();
                if (!tree.getPath().startsWith("/tree/")) continue;
                try { walk(files, tree, android.provider.DocumentsContract.getTreeDocumentId(tree), 0, got, new int[] { 20000 }); } catch (Exception e) { }
            }
            java.util.List<Find> news = sift(mine, got);
            synchronized (found) { found.clear(); found.addAll(news); }
        } }, "find-files");
        searching.start();
    }
    static void walk(android.content.ContentResolver files, File dir, int deep, java.util.List<Find> got) {
        File[] in = dir.listFiles();
        if (in == null || deep > 12) return;
        for (File f : in) {
            if (f.isDirectory()) { if (!(dir.getName().equals("Android") && (f.getName().equals("data") || f.getName().equals("obb")))) walk(files, f, deep + 1, got); }
            else consider(files, got, Uri.fromFile(f), f.getName(), f.length(), f.lastModified(), dir.getName());
        }
    }
    static void walk(android.content.ContentResolver files, Uri tree, String id, int deep, java.util.List<Find> got, int[] left) {
        if (deep > 8) return;
        String[] ask = { "document_id", "_display_name", "mime_type", "_size", "last_modified" };
        try (Cursor c = files.query(android.provider.DocumentsContract.buildChildDocumentsUriUsingTree(tree, id), ask, null, null, null)) {
            while (c != null && c.moveToNext() && left[0]-- > 0) {
                if (android.provider.DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(2))) walk(files, tree, c.getString(0), deep + 1, got, left);
                else consider(files, got, android.provider.DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0)), c.getString(1), c.isNull(3) ? 0 : c.getLong(3), c.isNull(4) ? 0 : c.getLong(4), "a folder you chose");
            }
        } catch (Exception e) { }
    }
    static void consider(android.content.ContentResolver files, java.util.List<Find> got, Uri at, String name, long size, long when, String where) {
        String plain = plainName(name), low = plain.toLowerCase(java.util.Locale.ROOT);
        if (!low.endsWith(".gguf") || low.contains("mmproj") || low.matches(".*-\\d{5}-of-\\d{5}\\.gguf")) return;
        byte[] head = new byte[8192]; int n = 0;
        try (InputStream in = files.openInputStream(at)) { for (int r; in != null && n < head.length && (r = in.read(head, n, head.length - n)) > 0; ) n += r; } catch (Exception e) { return; }
        if (n < 24 || head[0] != 'G' || head[1] != 'G' || head[2] != 'U' || head[3] != 'F') return;
        // (a .gguf says what it is: "general.type", then 4 bytes of kind, 8 of length, and the word)
        String text = new String(head, 0, n, java.nio.charset.StandardCharsets.ISO_8859_1);
        int k = text.indexOf("general.type");
        boolean voice = low.matches(".*(lora|adapter).*") || k >= 0 && text.startsWith("adapter", k + 24);
        if (voice ? size > 2000L * 1024 * 1024 : size < 50L * 1024 * 1024) return;             // (the small ones left are test pieces, not brains)
        Find f = new Find(); f.at = at; f.name = plain; f.size = size; f.when = when; f.where = where; f.kind = voice ? "voice" : "brain";
        got.add(f);
    }
    /** Takes out what she has already and second copies, and gives each a name that writes over nothing. */
    static java.util.List<Find> sift(File mine, java.util.List<Find> got) {
        java.util.Set<String> have = new java.util.HashSet<String>(), taken = new java.util.HashSet<String>();
        File[] in = mine.listFiles();
        if (in != null) for (File f : in) { have.add(f.getName() + ":" + f.length()); taken.add(f.getName()); }
        java.util.List<Find> news = new java.util.ArrayList<Find>();
        for (Find f : got) {
            String as = f.name, stem = f.name.substring(0, f.name.length() - 5);
            if (f.kind.equals("voice") && !as.toLowerCase(java.util.Locale.ROOT).matches(".*(lora|adapter).*")) { stem += "-lora"; as = stem + ".gguf"; }
            if (!have.add(as + ":" + f.size)) continue;
            for (int i = 2; !taken.add(as); i++) as = stem + "-" + i + ".gguf";
            f.as = as; news.add(f);
        }
        // smallest brain first, and the newest voice layer last (the last one in is the one she uses)
        java.util.Collections.sort(news, new java.util.Comparator<Find>() { public int compare(Find a, Find b) {
            if (!a.kind.equals(b.kind)) return a.kind.compareTo(b.kind);
            return Long.compare(a.kind.equals("voice") ? a.when : a.size, a.kind.equals("voice") ? b.when : b.size);
        } });
        return news;
    }
    String findings() {
        boolean busy = searching != null && searching.isAlive();
        org.json.JSONArray list = new org.json.JSONArray();
        synchronized (found) { for (int i = 0; !busy && i < found.size(); i++) { Find f = found.get(i); list.put(obj("id", i, "name", f.as, "size", f.size, "kind", f.kind, "where", f.where)); } }
        File dir = getFilesDir();
        return obj("busy", busy, "list", list, "free", dir.getUsableSpace()).toString();
    }
    /** Puts the ticked ones in, one after another. One that fails doesn't stop the rest. */
    void addPicked(String ids) {
        if (adding != null && adding.isAlive()) return;
        final java.util.List<Find> take = new java.util.ArrayList<Find>();
        synchronized (found) {
            java.util.Set<String> want = new java.util.HashSet<String>(java.util.Arrays.asList(ids.split(",")));
            for (int i = 0; i < found.size(); i++) if (want.contains(String.valueOf(i))) take.add(found.get(i));
        }
        if (take.isEmpty()) return;
        adds = take.size(); addAt = 0; addedBrains = 0; addName = take.get(0).as; addGot = 0; addOf = take.get(0).size; addError = ""; addDone = "";
        synchronized (addFails) { addFails.clear(); addedVoices.clear(); }
        final File dir = new File(getFilesDir(), "brain/models");
        final android.content.ContentResolver files = getApplicationContext().getContentResolver();
        adding = new Thread(new Runnable() { public void run() {
            for (Find f : take) {
                addAt++;
                String wrong = copy(files, f.at, dir, f.as, f.size, true);
                synchronized (addFails) {
                    if (wrong.length() > 0) addFails.add(f.as + ": " + wrong);
                    else if (f.kind.equals("voice")) addedVoices.add(f.as); else addedBrains++;
                }
                tell();
            }
            addDone = adds + " files"; tell();
        } }, "add-files");
        adding.start();
    }
    static boolean isGguf(File f) throws IOException { try (FileInputStream i = new FileInputStream(f)) { return i.read() == 'G' && i.read() == 'G' && i.read() == 'U' && i.read() == 'F'; } }
    static String plainName(String s) { return (s == null ? "" : s).replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").replaceAll("^[.\\s]+", "").trim(); }
    static void tell() { SoloActivity a = now; if (a != null) a.js("added", state()); }
    static JSONObject state() {
        org.json.JSONArray fails, voices;
        synchronized (addFails) { fails = new org.json.JSONArray(addFails); voices = new org.json.JSONArray(addedVoices); }
        return obj("count", adds, "at", addAt, "brains", addedBrains, "voices", voices, "fails", fails, "name", addName, "got", addGot, "of", addOf, "error", addError, "done", addDone, "busy", addError.length() == 0 && addDone.length() == 0 && addName.length() > 0);
    }

    class SoloBridge extends Bridge {
        @JavascriptInterface public boolean solo() { return true; }
        @JavascriptInterface public String soloVersion() { return Solo.version(SoloActivity.this); }
        @JavascriptInterface public void addBrain() { ui.post(new Runnable() { public void run() { choose(REQ_BRAIN); } }); }
        @JavascriptInterface public void addVoice() { ui.post(new Runnable() { public void run() { choose(REQ_VOICE); } }); }
        @JavascriptInterface public void addBook() { ui.post(new Runnable() { public void run() { choose(REQ_BOOK); } }); }
        @JavascriptInterface public boolean mayLook() { return SoloActivity.this.mayLook(); }
        @JavascriptInterface public void askToLook() { ui.post(new Runnable() { public void run() { SoloActivity.this.askToLook(); } }); }
        @JavascriptInterface public void search() { SoloActivity.this.search(); }
        @JavascriptInterface public String findings() { return SoloActivity.this.findings(); }
        @JavascriptInterface public void addFound(final String ids) { ui.post(new Runnable() { public void run() { addPicked(ids); } }); }
        @JavascriptInterface public void addFolder() { ui.post(new Runnable() { public void run() {
            try { startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), REQ_FOLDER); } catch (Exception e) { }
        } }); }
        @JavascriptInterface public String adding() { return state().toString(); }
        /** For the waking-up page, when it takes too long: the last line her server wrote. */
        @JavascriptInterface public String whyNot() {
            String[] l = BrainHost.tail(new File(getFilesDir(), "her/robot/data/logs/server-app.log"), 1500).trim().split("\n");
            String s = l[l.length - 1]; return s.length() > 300 ? s.substring(0, 300) : s;
        }
    }
}
