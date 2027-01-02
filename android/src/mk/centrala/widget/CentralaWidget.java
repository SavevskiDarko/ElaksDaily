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
import android.os.SystemClock;
import android.widget.RemoteViews;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * The widget itself: what Android calls when it is added, stretched, due for a refresh, or its ↻ is tapped.
 * In the phone's list this is the medium one; the small and the big one (Size) are the same in everything else.
 */
public class CentralaWidget extends AppWidgetProvider {
  static final String AGAIN = "mk.centrala.widget.AGAIN", DUE = "mk.centrala.widget.DUE";
  /**
   * Who asks for the day. HAND: somebody in a window of this app. TAP: somebody on the widget's ↻. PHONE: Android, every
   * half hour. CLOCK: an alarm or a job of this app. While the phone sleeps or saves its battery, Android lets the app
   * online for HAND and for CLOCK, and not for TAP and PHONE. So only from the first two "no signal" is known to be true.
   */
  enum By { HAND, TAP, PHONE, CLOCK }

  static PendingIntent again(Context c) {
    return PendingIntent.getBroadcast(c, 0, new Intent(c, CentralaWidget.class).setAction(AGAIN), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }
  private static int[] ids(Context c, Size s) { return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, s.widget)); }
  /** how many there are on the home screen, of every size together */
  static int placed(Context c) { int n = 0; for (Size s : Size.values()) n += ids(c, s).length; return n; }

  @Override public void onReceive(Context c, Intent i) {
    boolean tap = AGAIN.equals(i.getAction());
    if (!tap && !DUE.equals(i.getAction())) { super.onReceive(c, i); return; }
    if (tap) draw(c, true);                      // the tap is answered at once; the day follows
    refreshNow(c, goAsync(), tap ? By.TAP : By.CLOCK);
  }
  // every half hour, after a restart, and when the widget is put on the home screen
  @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
    for (int id : ids) draw(c, m, Size.of(getClass()), id, false);     // what is kept, on the right day, before asking
    refreshNow(c, goAsync(), By.PHONE);
  }
  @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { draw(c, m, Size.of(getClass()), id, false); }
  // the last one of this size was taken away; there may be others
  @Override public void onDisabled(Context c) { if (placed(c) == 0 && !Ring.on(c) && !Waiting.any(c)) RefreshJob.none(c); }

  // Android gives a broadcast about ten seconds. A slow signal may need longer: then the answer
  // is drawn when it comes, or the next time there is a signal.
  static void refreshNow(Context c, PendingResult done, By by) {
    Context app = c.getApplicationContext();
    AtomicBoolean over = new AtomicBoolean();
    Runnable end = () -> { if (done != null && over.compareAndSet(false, true)) done.finish(); };
    new Handler(Looper.getMainLooper()).postDelayed(() -> {
      end.run();
      // the alarm after a tap comes in five seconds; Android 9 to 11 can keep it longer. The dots do not stay until then
      if (by == By.TAP && Store.how(app) == Net.ASKED) { Store.trouble(app, Net.FAILED); draw(app, false); }
    }, 8500);
    new Thread(() -> {
      try { after(app, by == By.PHONE ? refreshDue(app) : refresh(app, by), by); } finally { end.run(); }
    }).start();
  }
  /** how it went: again when there is a signal, or not. One that is planned already stays: it comes less and less often */
  static void after(Context c, int how, By by) {
    if (!again(c, how)) RefreshJob.done(c); else if (by != By.CLOCK || !RefreshJob.planned(c)) RefreshJob.whenOnline(c);
  }
  static boolean again(Context c, int how) { return how == Net.NO_SIGNAL || how == Net.FAILED || how != Net.OFF && Waiting.any(c); }

  /**
   * Every refresh plans the next one, as an alarm: after it Android lets the app online for some seconds, also when it
   * saves the battery. It wakes nothing. On a phone that sleeps it waits, and comes when somebody picks the phone up.
   */
  private static void next(Context c, By by, int how) {
    if (placed(c) > 0) in(c, how != Net.NO_SIGNAL ? 31 : by == By.CLOCK ? 10 : 0);      // 31: where the phone's own half hour works, that is enough
  }
  static void in(Context c, int minutes) {
    Ring.soft(c, SystemClock.elapsedRealtime() + minutes * 60_000L, PendingIntent.getBroadcast(c, 0, new Intent(c, CentralaWidget.class).setAction(DUE).addFlags(Intent.FLAG_RECEIVER_FOREGROUND), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
  }

  // Small, medium and big on one home screen are due together: one answer is enough for them all. Not one from
  // before this app was started, though: after an update Centrala has to hear which version it is now.
  private static boolean asked;
  private static synchronized int refreshDue(Context c) {
    if (!asked || !Store.fresh(c) || Waiting.any(c)) return refresh(c, By.PHONE);
    next(c, By.PHONE, Net.OK);                   // perhaps the first widget of this phone was just put down
    return Net.OK;
  }

  /** asks, keeps the answer and draws it; says how it went. What was added on this phone goes first, and has the day for an answer */
  static synchronized int refresh(Context c, By by) {
    asked = true;
    String key = Store.key(c);
    int how = Net.OK;
    if (!key.isEmpty()) {
      Net r = Waiting.send(c, key);
      if (r == null) r = Net.ask(key);
      if (!key.equals(Store.key(c))) return r.how;       // connected anew in the meantime: that answer counts
      how = r.how;
      if (how == Net.OK) Store.got(c, r.body); else if (how == Net.OFF) Store.off(c); else if (how != Net.NO_SIGNAL || by == By.HAND || by == By.CLOCK && Store.how(c) == Net.ASKED) Store.trouble(c, how); else if (by == By.TAP) Store.trouble(c, Net.ASKED);
      if (how == Net.OK || how == Net.OFF) Ring.take(c, Store.answer(c));      // with no signal the alarm goes by the times it has
      next(c, by, how);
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
