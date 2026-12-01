package com.darkly.nessari;

import android.app.Activity;
import android.content.Context;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** (app 2.7) The small card in her colours that "Ask Nessari" (text you select) and sharing to her open. */
final class Sheet {
    final Activity a; final LinearLayout box; final float dp;
    Sheet(Activity a, String title) {
        this.a = a; dp = a.getResources().getDisplayMetrics().density;
        box = new LinearLayout(a); box.setOrientation(LinearLayout.VERTICAL);
        int p = (int) (18 * dp); box.setPadding(p, p, p, p);
        GradientDrawable g = new GradientDrawable(); g.setColor(Her.DEEP); g.setCornerRadius(22 * dp); g.setStroke((int) dp, 0x55e07ae0);
        box.setBackground(g); box.setMinimumWidth((int) (300 * dp));
        TextView t = text(title, 19); t.setTextColor(Her.ACCENT); t.setTypeface(Her.font(a, true)); box.addView(t);
        a.setContentView(box);
    }
    TextView text(String s, int size) { TextView t = new TextView(a); t.setText(s); t.setTextSize(size); t.setTextColor(Her.INK); t.setPadding(0, (int) (6 * dp), 0, (int) (6 * dp)); return t; }
    TextView quote(String s) {
        TextView t = text(s.length() > 300 ? s.substring(0, 300) + "…" : s, 15); t.setTextColor(0xccefe6fa);
        GradientDrawable g = new GradientDrawable(); g.setColor(0xff1a1230); g.setCornerRadius(12 * dp); t.setBackground(g);
        int p = (int) (10 * dp); t.setPadding(p, p, p, p); box.addView(t); return t;
    }
    Button button(String s, boolean main, View.OnClickListener on) {
        Button b = new Button(a); b.setText(s); b.setAllCaps(false); b.setTextSize(16); b.setTextColor(main ? Her.DEEP : Her.INK);
        GradientDrawable g = new GradientDrawable(); g.setColor(main ? Her.ACCENT : 0xff22163a); g.setCornerRadius(16 * dp); b.setBackground(g);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, (int) (48 * dp)); lp.topMargin = (int) (10 * dp);
        b.setOnClickListener(on); box.addView(b, lp); return b;
    }
    static void toast(Context c, String s) { android.widget.Toast.makeText(c, s, android.widget.Toast.LENGTH_LONG).show(); }
    static String quoted(String s) { s = s.trim(); return "\"" + (s.length() > 4000 ? s.substring(0, 4000) + "…" : s) + "\""; }
}
