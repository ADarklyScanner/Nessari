package com.darkly.nessari;

import android.content.Intent;
import android.service.quicksettings.TileService;

/** (2.3) Her second Quick Settings tile, "Ask Nessari": pull down from the top of the screen over any app and tap it
 *  to say one command (Listen.java). The app in front stays where it was. */
public class ListenTile extends TileService {
    @Override public void onStartListening() {
        android.service.quicksettings.Tile t = getQsTile();
        if (t == null) return;
        t.setState(android.service.quicksettings.Tile.STATE_INACTIVE);
        t.setLabel("Ask Nessari");
        t.updateTile();
    }
    @Override public void onClick() {
        Intent i = new Intent(this, Listen.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try { startActivityAndCollapse(i); } catch (Exception e) { try { startActivity(i); } catch (Exception e2) { } }
    }
}
