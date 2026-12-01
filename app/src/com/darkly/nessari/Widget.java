package com.darkly.nessari;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

/** (app 2.7) Her widget: her name and the line she's on ("Listening", "Waiting on you: …"), the same as her
 *  notification. A tap brings her up; the mic asks her something over whatever is open. */
public class Widget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { draw(c, m, ids, KeepAlive.shown); }

    static void update(Context c, String line) {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            int[] ids = m.getAppWidgetIds(new ComponentName(c, Widget.class));
            if (ids != null && ids.length > 0) draw(c, m, ids, line);
        } catch (Exception e) { }
    }
    static int id(Context c, String type, String name) { return c.getResources().getIdentifier(name, type, c.getPackageName()); }
    static void draw(Context c, AppWidgetManager m, int[] ids, String line) {
        RemoteViews v = new RemoteViews(c.getPackageName(), id(c, "layout", "widget"));
        v.setTextViewText(id(c, "id", "line"), line == null || line.isEmpty() ? "Listening" : line);
        v.setOnClickPendingIntent(id(c, "id", "whole"), PendingIntent.getActivity(c, 10, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        v.setOnClickPendingIntent(id(c, "id", "ask"), PendingIntent.getActivity(c, 11, new Intent(c, Listen.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        for (int i : ids) m.updateAppWidget(i, v);
    }
}
