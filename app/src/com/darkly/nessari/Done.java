package com.darkly.nessari;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** (2.4) "☑ Done" on her needs-you notification (when pop-ups over other apps aren't allowed): the same as ticking
 *  the pop-up's box. Her server tells whoever asked. */
public class Done extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        final long id = i.getLongExtra("id", 0);
        try { ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).cancel(7); } catch (Throwable t) { }
        if (id == 0) return;
        final PendingResult later = goAsync();
        new Thread(new Runnable() { public void run() { try { Pip.done(id, "done"); } finally { later.finish(); } } }).start();
    }
}
