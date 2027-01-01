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

/**
 * The widget itself: what Android calls when it is added, stretched, due for a refresh, or its ↻ is tapped.
 * In the phone's list this is the medium one; the small and the big one (Size) are the same in everything else.
 */
public class CentralaWidget extends AppWidgetProvider {
  static final String AGAIN = "mk.centrala.widget.AGAIN";

  static PendingIntent again(Context c) {
    return PendingIntent.getBroadcast(c, 0, new Intent(c, CentralaWidget.class).setAction(AGAIN), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }
  private static int[] ids(Context c, Size s) { return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, s.widget)); }
  /** how many there are on the home screen, of every size together */
  static int placed(Context c) { int n = 0; for (Size s : Size.values()) n += ids(c, s).length; return n; }

  @Override public void onReceive(Context c, Intent i) {
    if (!AGAIN.equals(i.getAction())) { super.onReceive(c, i); return; }
    draw(c, true);                               // the tap is answered at once; the day follows
    refreshNow(c, goAsync(), false);
  }
  // every half hour, after a restart, and when the widget is put on the home screen
  @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
    for (int id : ids) draw(c, m, Size.of(getClass()), id, false);     // what is kept, on the right day, before asking
    refreshNow(c, goAsync(), true);
  }
  @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { draw(c, m, Size.of(getClass()), id, false); }
  // the last one of this size was taken away; there may be others
  @Override public void onDisabled(Context c) { if (placed(c) == 0 && !Ring.on(c) && !Waiting.any(c)) RefreshJob.none(c); }

  // Android gives a broadcast about ten seconds. A slow signal may need longer: then the answer
  // is drawn when it comes, or the next time there is a signal.
  static void refreshNow(Context c, PendingResult done, boolean due) {
    Context app = c.getApplicationContext();
    AtomicBoolean over = new AtomicBoolean();
    Runnable end = () -> { if (done != null && over.compareAndSet(false, true)) done.finish(); };
    new Handler(Looper.getMainLooper()).postDelayed(end, 8500);
    new Thread(() -> {
      try { after(app, due ? refreshDue(app) : refresh(app)); } finally { end.run(); }
    }).start();
  }
  /** how it went: again when there is a signal, or not */
  static void after(Context c, int how) {
    if (how == Net.NO_SIGNAL || how == Net.FAILED || how != Net.OFF && Waiting.any(c)) RefreshJob.whenOnline(c); else RefreshJob.done(c);
  }

  // Small, medium and big on one home screen are due together: one answer is enough for them all. Not one from
  // before this app was started, though: after an update Centrala has to hear which version it is now.
  private static boolean asked;
  private static synchronized int refreshDue(Context c) { return asked && Store.fresh(c) && !Waiting.any(c) ? Net.OK : refresh(c); }

  /** asks, keeps the answer and draws it; says how it went. What was added on this phone goes first, and has the day for an answer */
  static synchronized int refresh(Context c) {
    asked = true;
    String key = Store.key(c);
    int how = Net.OK;
    if (!key.isEmpty()) {
      Net r = Waiting.send(c, key);
      if (r == null) r = Net.ask(key);
      if (!key.equals(Store.key(c))) return r.how;       // connected anew in the meantime: that answer counts
      how = r.how;
      if (how == Net.OK) Store.got(c, r.body); else if (how == Net.OFF) Store.off(c); else Store.trouble(c, how);
      if (how == Net.OK || how == Net.OFF) Ring.take(c, Store.answer(c));      // with no signal the alarm goes by the times it has
    }
    draw(c, false);
    return how;
  }

  static void draw(Context c, boolean busy) { AppWidgetManager m = AppWidgetManager.getInstance(c); for (Size s : Size.values()) for (int id : ids(c, s)) draw(c, m, s, id, busy); }
  private static void draw(Context c, AppWidgetManager m, Size s, int id, boolean busy) {
    Bundle o = m.getAppWidgetOptions(id);
    int w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
    int lw = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH), lh = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT);
    if (w <= 0 || h <= 0) { w = s.w; h = s.h; lw = lh = 0; }           // a home screen that does not say: as it is first placed
    Render r = new Render(c, busy);
    RemoteViews v = r.size(w, h);
    // upright it is the narrow and high one of its two sizes; held sideways, the other
    m.updateAppWidget(id, lw > 0 && lh > 0 && (lw != w || lh != h) ? new RemoteViews(r.size(lw, lh), v) : v);
  }
}
