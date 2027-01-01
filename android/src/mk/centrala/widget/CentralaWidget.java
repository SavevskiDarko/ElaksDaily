package mk.centrala.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.widget.RemoteViews;
import java.util.concurrent.atomic.AtomicBoolean;

/** The widget itself: what Android calls when it is added, stretched, due for a refresh, or its ↻ is tapped. */
public class CentralaWidget extends AppWidgetProvider {
  static final String AGAIN = "mk.centrala.widget.AGAIN";

  static PendingIntent again(Context c) {
    return PendingIntent.getBroadcast(c, 0, new Intent(c, CentralaWidget.class).setAction(AGAIN), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }
  static int[] ids(Context c) { return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, CentralaWidget.class)); }

  @Override public void onReceive(Context c, Intent i) {
    if (!AGAIN.equals(i.getAction())) { super.onReceive(c, i); return; }
    draw(c, true);                               // the tap is answered at once; the day follows
    refreshNow(c, goAsync());
  }
  // every half hour, after a restart, and when the widget is put on the home screen
  @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
    for (int id : ids) draw(c, m, id, false);    // what is kept, on the right day, before asking
    refreshNow(c, goAsync());
  }
  @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { draw(c, m, id, false); }
  @Override public void onDisabled(Context c) { RefreshJob.none(c); }

  // Android gives a broadcast about ten seconds. A slow signal may need longer: then the answer
  // is drawn when it comes, or the next time there is a signal.
  private static void refreshNow(Context c, PendingResult done) {
    Context app = c.getApplicationContext();
    AtomicBoolean over = new AtomicBoolean();
    Runnable end = () -> { if (done != null && over.compareAndSet(false, true)) done.finish(); };
    new Handler(Looper.getMainLooper()).postDelayed(end, 8500);
    new Thread(() -> {
      try { int how = refresh(app); if (how == Net.NO_SIGNAL || how == Net.FAILED) RefreshJob.whenOnline(app); } finally { end.run(); }
    }).start();
  }

  /** asks, keeps the answer and draws it; says how it went */
  static synchronized int refresh(Context c) {
    String key = Store.key(c);
    int how = Net.OK;
    if (!key.isEmpty()) {
      Net r = Net.ask(key);
      if (!key.equals(Store.key(c))) return r.how;       // connected anew in the meantime: that answer counts
      how = r.how;
      if (how == Net.OK) Store.got(c, r.body); else if (how == Net.OFF) Store.off(c); else Store.trouble(c, how);
    }
    draw(c, false);
    return how;
  }

  static void draw(Context c, boolean busy) { AppWidgetManager m = AppWidgetManager.getInstance(c); for (int id : ids(c)) draw(c, m, id, busy); }
  private static void draw(Context c, AppWidgetManager m, int id, boolean busy) {
    Bundle o = m.getAppWidgetOptions(id);
    int w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
    int lw = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH), lh = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT);
    if (w <= 0 || h <= 0) { w = 340; h = 190; lw = lh = 0; }           // a home screen that does not say: as it is first placed
    Render r = new Render(c, busy);
    RemoteViews v = r.size(w, h);
    // upright it is the narrow and high one of its two sizes; held sideways, the other
    m.updateAppWidget(id, lw > 0 && lh > 0 && (lw != w || lh != h) ? new RemoteViews(r.size(lw, lh), v) : v);
  }
}
