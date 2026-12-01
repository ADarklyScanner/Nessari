package com.darkly.nessari;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;

/** (app 2.7) Nessari in the share sheet. Words or a link: ask her about it, or put it on the trip that's on.
 *  A picture: put it on the trip (she can't look at a shared picture from here yet). Nothing is sent anywhere else. */
public class Share extends Activity {
    final Handler ui = new Handler(Looper.getMainLooper());

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Intent in = getIntent();
        if (in == null || !Intent.ACTION_SEND.equals(in.getAction())) { finish(); return; }
        String type = in.getType() == null ? "" : in.getType();
        if (type.startsWith("image/")) { picture((Uri) in.getParcelableExtra(Intent.EXTRA_STREAM)); return; }
        CharSequence cs = in.getCharSequenceExtra(Intent.EXTRA_TEXT);
        String subject = in.getStringExtra(Intent.EXTRA_SUBJECT);
        final String text = ((subject != null && !subject.trim().isEmpty() && (cs == null || !cs.toString().contains(subject)) ? subject.trim() + "\n" : "") + (cs == null ? "" : cs.toString())).trim();
        if (text.isEmpty()) { Sheet.toast(this, "There was nothing in that to share."); finish(); return; }
        Sheet s = new Sheet(this, "Share with Nessari");
        s.quote(text);
        s.button("Ask her about it", true, new View.OnClickListener() { public void onClick(View v) {
            startActivity(new Intent(Share.this, MainActivity.class).putExtra("say", "Tell me about this: " + Sheet.quoted(text)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            finish();
        } });
        s.button("Put it on the trip", false, new View.OnClickListener() { public void onClick(View v) {
            new Thread(new Runnable() { public void run() {
                String r = null;
                try { r = Her.post("/api/trips/add", new JSONObject().put("kind", "note").put("text", text).toString(), 8000); } catch (Exception e) { }
                done(answer(r, "Put on the trip."));
            } }).start();
        } });
        s.button("Cancel", false, new View.OnClickListener() { public void onClick(View v) { finish(); } });
    }

    void picture(final Uri uri) {
        if (uri == null) { Sheet.toast(this, "There was no picture in that."); finish(); return; }
        Sheet s = new Sheet(this, "Share with Nessari");
        s.box.addView(s.text("Put this picture on the trip that's on? (She can't look at a shared picture from here yet.)", 15));
        s.button("Put it on the trip", true, new View.OnClickListener() { public void onClick(View v) {
            new Thread(new Runnable() { public void run() {
                String r = null;
                try {
                    InputStream is = getContentResolver().openInputStream(uri);
                    ByteArrayOutputStream raw = new ByteArrayOutputStream(); byte[] buf = new byte[65536]; int n;
                    while ((n = is.read(buf)) > 0 && raw.size() < 25 * 1024 * 1024) raw.write(buf, 0, n);
                    is.close();
                    byte[] jpg = raw.toByteArray();
                    if (jpg.length < 2 || (jpg[0] & 0xff) != 0xff || (jpg[1] & 0xff) != 0xd8) {      // (her trips keep photos as JPEG)
                        Bitmap bm = BitmapFactory.decodeByteArray(jpg, 0, jpg.length);
                        if (bm == null) { done("That picture couldn't be opened."); return; }
                        ByteArrayOutputStream out = new ByteArrayOutputStream(); bm.compress(Bitmap.CompressFormat.JPEG, 92, out); bm.recycle(); jpg = out.toByteArray();
                    }
                    byte[] b = Her.fetch("PUT", "/api/trips/photo", "image/jpeg", jpg, 20000);
                    r = b == null ? null : new String(b, "UTF-8");
                } catch (Exception e) { }
                done(answer(r, "Put on the trip."));
            } }).start();
        } });
        s.button("Cancel", false, new View.OnClickListener() { public void onClick(View v) { finish(); } });
    }

    static String answer(String r, String ok) {
        if (r == null) return "Nessari isn't running, so it couldn't be saved.";
        try { JSONObject j = new JSONObject(r); if (j.optBoolean("none")) return "No trip is on. Say \"start a trip\" to her first."; if (j.has("error")) return j.optString("error"); } catch (Exception e) { }
        return ok;
    }
    void done(final String said) { ui.post(new Runnable() { public void run() { Sheet.toast(Share.this, said); finish(); } }); }
}
