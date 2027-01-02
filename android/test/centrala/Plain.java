package org.chromium.webapk.centrala_test;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.os.Bundle;
import android.widget.RemoteViews;

/** The simplest widget there is, of another app: to see what the phone does to every widget, and what only to ours. */
public class Plain extends AppWidgetProvider {
  @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
    for (int id : ids) { RemoteViews v = new RemoteViews(c.getPackageName(), android.R.layout.simple_list_item_1); v.setTextViewText(android.R.id.text1, "plain one"); m.updateAppWidget(id, v); }
  }
  public static class Pin extends Activity {
    @Override protected void onResume() { super.onResume(); getSystemService(AppWidgetManager.class).requestPinAppWidget(new ComponentName(this, Plain.class), null, null); }
  }
}
