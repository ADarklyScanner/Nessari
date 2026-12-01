package com.darkly.nessari;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;

/** (app 2.7) "Ask Nessari" in the menu that comes up when he selects text in any app. He can add a question, or just
 *  ask; her page then answers it as if he'd said it, with the words he selected. */
public class Ask extends Activity {
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Intent in = getIntent();
        CharSequence cs = in == null ? null : in.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
        final String text = cs == null ? "" : cs.toString().trim();
        if (text.isEmpty()) { finish(); return; }
        Sheet s = new Sheet(this, "Ask Nessari");
        s.quote(text);
        final EditText q = new EditText(this);
        q.setHint("What about it? (or just ask)"); q.setHintTextColor(0x88efe6fa); q.setTextColor(Her.INK); q.setSingleLine(true);
        q.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES); q.setImeOptions(EditorInfo.IME_ACTION_SEND);
        s.box.addView(q);
        final Runnable go = new Runnable() { public void run() {
            String ask = q.getText().toString().trim();
            String say = ask.isEmpty() ? "Tell me about this: " + Sheet.quoted(text) : ask.replaceAll("[?.!:\\s]+$", "") + ": " + Sheet.quoted(text);
            startActivity(new Intent(Ask.this, MainActivity.class).putExtra("say", say).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            finish();
        } };
        q.setOnEditorActionListener(new android.widget.TextView.OnEditorActionListener() {
            public boolean onEditorAction(android.widget.TextView v, int id, android.view.KeyEvent e) { go.run(); return true; }
        });
        s.button("Ask her", true, new View.OnClickListener() { public void onClick(View v) { go.run(); } });
        s.button("Cancel", false, new View.OnClickListener() { public void onClick(View v) { finish(); } });
    }
}
