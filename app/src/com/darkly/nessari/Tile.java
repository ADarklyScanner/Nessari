package com.darkly.nessari;

import android.content.Intent;
import android.service.quicksettings.TileService;

/** (2.1) Her Quick Settings tile. Pull down from the top of the screen (on the lock screen too) and tap it: her face
 *  comes up, over the lock screen if the phone is locked (her window may show there), without unlocking it. */
public class Tile extends TileService {
    @Override public void onStartListening() {
        android.service.quicksettings.Tile t = getQsTile();
        if (t == null) return;
        t.setState(android.service.quicksettings.Tile.STATE_INACTIVE);
        t.setLabel("Nessari");
        t.updateTile();
    }
    @Override public void onClick() {
        Intent i = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        try { startActivityAndCollapse(i); } catch (Exception e) { try { startActivity(i); } catch (Exception e2) { } }
    }
}
