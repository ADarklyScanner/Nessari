package com.darkly.nessari;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * A very small web server for this phone only (127.0.0.1): how her server reaches the parts of her that live in this
 * app's own code (her voice and hearing in VoiceHost, the phone's extras in PhoneHelper). One request, one answer,
 * the connection closed. Plain Java, so it is tested on a computer.
 */
final class MiniHttp implements Runnable {
    static final class Ask { String method = "", path = ""; final Map<String, String> head = new HashMap<String, String>(); byte[] body = new byte[0]; }
    static final class Answer {
        final int code; final String type; final byte[] body; String extra = "";
        Answer(int code, String type, byte[] body) { this.code = code; this.type = type; this.body = body; }
        static Answer json(int code, String s) { return new Answer(code, "application/json", utf8(s)); }
    }
    interface Handler { Answer handle(Ask a) throws Exception; }

    static final int LIMIT = 64 * 1024 * 1024;
    final int port; final String name; final Handler handler;
    volatile ServerSocket socket; volatile boolean stopping;

    MiniHttp(int port, String name, Handler handler) { this.port = port; this.name = name; this.handler = handler; }

    static MiniHttp start(int port, String name, Handler handler) {
        MiniHttp h = new MiniHttp(port, name, handler);
        Thread t = new Thread(h, name); t.setDaemon(true); t.start();
        return h;
    }

    public void run() {
        ExecutorService pool = Executors.newCachedThreadPool(new java.util.concurrent.ThreadFactory() {
            public Thread newThread(Runnable r) { Thread t = new Thread(r, name + "-ask"); t.setDaemon(true); return t; } });
        while (!stopping) {
            try {
                ServerSocket s = new ServerSocket();
                s.setReuseAddress(true);
                s.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), port), 32);
                socket = s;
                while (!stopping) { final Socket c = s.accept(); pool.execute(new Runnable() { public void run() { serve(c); } }); }
            } catch (IOException e) {                          // (the port is still taken by an earlier run of this app: tried again)
                if (stopping) return;
                try { Thread.sleep(2000); } catch (InterruptedException x) { return; }
            }
        }
    }

    void serve(Socket c) {
        try {
            c.setSoTimeout(30000);
            Ask a = read(c.getInputStream());
            Answer r;
            try { r = a == null ? Answer.json(400, "{\"error\":\"not a request\"}") : !hers(a.head.get("host"), a.head.get("origin"), c.getLocalPort()) ? Answer.json(403, "{\"error\":\"not from her\"}") : handler.handle(a); if (r == null) r = Answer.json(404, "{\"error\":\"no such thing\"}"); }
            catch (Throwable t) { r = Answer.json(500, "{\"error\":" + quote(String.valueOf(t.getMessage() == null ? t : t.getMessage())) + "}"); }
            OutputStream out = c.getOutputStream();
            out.write(utf8("HTTP/1.1 " + r.code + (r.code == 200 ? " OK" : " Error") + "\r\nContent-Type: " + r.type + "\r\nContent-Length: " + r.body.length + "\r\n" + r.extra + "Connection: close\r\n\r\n"));
            out.write(r.body); out.flush();
        } catch (Throwable t) { } finally { try { c.close(); } catch (IOException e) { } }
    }

    /** Asked for by this phone's own address, and by no web page: her server and her app send no Origin (guard.js). */
    static boolean hers(String host, String origin, int port) {
        return origin == null && host != null && (host.equalsIgnoreCase("127.0.0.1:" + port) || host.equalsIgnoreCase("localhost:" + port));
    }

    static Ask read(InputStream in) throws IOException {
        ByteArrayOutputStream h = new ByteArrayOutputStream();
        int last4 = 0;
        while (last4 != 0x0d0a0d0a) { int b = in.read(); if (b < 0 || h.size() > 65536) return null; h.write(b); last4 = (last4 << 8) | b; }
        String[] lines = new String(h.toByteArray(), "ISO-8859-1").split("\r\n");
        String[] first = lines[0].split(" ");
        if (first.length < 2) return null;
        Ask a = new Ask(); a.method = first[0]; a.path = first[1];
        for (int i = 1; i < lines.length; i++) { int k = lines[i].indexOf(':'); if (k > 0) a.head.put(lines[i].substring(0, k).trim().toLowerCase(java.util.Locale.ROOT), lines[i].substring(k + 1).trim()); }
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        if ("chunked".equalsIgnoreCase(a.head.get("transfer-encoding"))) {       // (how Node sends a form)
            for (;;) {
                int size = Integer.parseInt(line(in).split(";")[0].trim(), 16);
                if (size < 0 || body.size() + (long) size > LIMIT) throw new IOException("too big");
                if (size == 0) { while (line(in).length() > 0) { } break; }
                copy(in, body, size, buf); line(in);
            }
        } else {
            long n = a.head.containsKey("content-length") ? Long.parseLong(a.head.get("content-length")) : 0;
            if (n < 0 || n > LIMIT) throw new IOException("too big");
            copy(in, body, (int) n, buf);
        }
        a.body = body.toByteArray();
        return a;
    }
    static void copy(InputStream in, ByteArrayOutputStream out, int n, byte[] buf) throws IOException {
        while (n > 0) { int r = in.read(buf, 0, Math.min(n, buf.length)); if (r < 0) throw new IOException("it broke off"); out.write(buf, 0, r); n -= r; }
    }
    static String line(InputStream in) throws IOException {
        StringBuilder b = new StringBuilder();
        for (int c; (c = in.read()) >= 0 && c != '\n'; ) if (c != '\r') { b.append((char) c); if (b.length() > 4096) throw new IOException("bad line"); }
        return b.toString();
    }

    static byte[] utf8(String s) { try { return s.getBytes("UTF-8"); } catch (Exception e) { return new byte[0]; } }
    static String quote(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (char ch : s.toCharArray()) { if (ch == '"' || ch == '\\') b.append('\\').append(ch); else if (ch < 32) b.append(String.format("\\u%04x", (int) ch)); else b.append(ch); }
        return b.append('"').toString();
    }
    /** One value out of a flat JSON object: a string (unescaped), or a number or true/false as text. "" if it isn't there. */
    static String field(String json, String key) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\"" + key + "\"\\s*:\\s*(\"((?:[^\"\\\\]|\\\\.)*+)\"|[-+0-9.eE]+|true|false)").matcher(json);
        if (!m.find()) return "";
        if (m.group(2) == null) return m.group(1);
        String s = m.group(2); StringBuilder b = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch != '\\' || i + 1 >= s.length()) { b.append(ch); continue; }
            ch = s.charAt(++i);
            if (ch == 'n') b.append('\n'); else if (ch == 't') b.append('\t'); else if (ch == 'r') b.append('\r'); else if (ch == 'b' || ch == 'f') b.append(' ');
            else if (ch == 'u' && i + 4 <= s.length() - 1) { b.append((char) Integer.parseInt(s.substring(i + 1, i + 5), 16)); i += 4; }
            else b.append(ch);
        }
        return b.toString();
    }
}
