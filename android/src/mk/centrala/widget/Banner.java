package mk.centrala.widget;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.service.notification.StatusBarNotification;
import android.text.SpannableString;
import android.text.style.ForegroundColorSpan;
import java.util.List;

/**
 * The alarm as the phone's own notification. While it rings, the phone makes of it the whole screen when it is
 * locked, and a banner at the top when it is in use. Afterwards it says that it rings again, or that it was missed.
 */
final class Banner {
  static final int RINGING = 1, AFTER = 2, DONE = 3;
  static final String LOUD = "ring", CALM = "after";
  private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

  private static NotificationManager man(Context c) { return c.getSystemService(NotificationManager.class); }
  /** The sound is RingService's own: one the phone makes for a notification is cut off by the next notification. */
  static String channel(Context c, boolean loud) {
    NotificationChannel h = new NotificationChannel(loud ? LOUD : CALM, loud ? Say.t(c, "Alarm", "Аларм") : Say.t(c, "Missed alarms", "Пропуштени аларми"),
        loud ? NotificationManager.IMPORTANCE_HIGH : NotificationManager.IMPORTANCE_DEFAULT);
    h.setSound(null, null);
    h.enableVibration(false);
    h.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
    man(c).createNotificationChannel(h);         // there already: then only its name changes, with the language
    return h.getId();
  }
  private static Notification.Builder base(Context c, boolean loud) {
    return new Notification.Builder(c, channel(c, loud)).setSmallIcon(R.drawable.ic_bell).setColor(c.getColor(R.color.navy)).setVisibility(Notification.VISIBILITY_PUBLIC);
  }

  // ---- what its buttons do. Without a key: everything that is ringing
  private static Intent about(Context c, Class<?> to, String what, String key, String go) {
    // two that differ only in their extras are one and the same to Android: a tap would do what the button next to it does
    return new Intent(c, to).setAction(what).setData(Uri.parse("ring:" + Uri.encode(key == null ? "" : key) + "#" + Uri.encode(go))).putExtra("key", key).putExtra("go", go);
  }
  private static PendingIntent tell(Context c, String what, String key) { return PendingIntent.getBroadcast(c, 0, about(c, RingReceiver.class, what, key, "").addFlags(Intent.FLAG_RECEIVER_FOREGROUND), FLAGS); }
  /** ticks its task, or takes that back. It has all of it along: one from yesterday is not in the phone's list any more */
  private static PendingIntent tick(Context c, String what, Ring.Item i) {
    return PendingIntent.getBroadcast(c, 0, about(c, RingReceiver.class, what, i.key, "").putExtra("item", i.from.toString()).addFlags(Intent.FLAG_RECEIVER_FOREGROUND), FLAGS);
  }
  /** opens it in Centrala; answered: and the alarm is over */
  private static PendingIntent open(Context c, String go, String key, boolean answered) {
    if (go.isEmpty()) return tell(c, RingReceiver.STOP, key);
    return PendingIntent.getActivity(c, 0, about(c, OpenActivity.class, answered ? RingReceiver.STOP : RingReceiver.LOOK, key, go), FLAGS);
  }
  private static Notification.Action button(CharSequence s, PendingIntent p) { return new Notification.Action.Builder((Icon) null, s, p).build(); }
  // the phone fills a button of an alarm with the colour its words have
  private static CharSequence amber(Context c, String s) {
    SpannableString t = new SpannableString(s);
    t.setSpan(new ForegroundColorSpan(c.getColor(R.color.amber)), 0, s.length(), 0);
    return t;
  }

  static String line(Ring.Item i) { return Render.clock(i.on) + " " + i.what; }
  private static String dots(String... parts) {
    StringBuilder b = new StringBuilder();
    for (String p : parts) if (!p.isEmpty()) b.append(b.length() > 0 ? " · " : "").append(p);
    return b.toString();
  }
  private static String last(List<String> l) { return l.isEmpty() ? "" : l.get(l.size() - 1); }

  static Notification ringing(Context c, List<Ring.Item> up) {
    PendingIntent whole = PendingIntent.getActivity(c, 2, new Intent(c, RingActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION), FLAGS);
    Notification.Builder b = base(c, true).setCategory(Notification.CATEGORY_ALARM).setOngoing(true).setShowWhen(false)
        .setContentIntent(whole).setFullScreenIntent(whole, true).setDeleteIntent(tell(c, RingReceiver.STOP, null));
    Newer.atOnce(b);
    if (up.isEmpty()) return b.setContentTitle(Say.t(c, "Alarm", "Аларм")).build();
    Ring.Item i = up.get(0);
    boolean one = up.size() == 1;
    String left = Ring.left(c, i);
    StringBuilder more = new StringBuilder(), all = new StringBuilder(i.what.length() > 30 ? i.what : "");
    for (String s : i.under) all.append(all.length() > 0 ? "\n" : "").append(s);
    for (Ring.Item o : up) if (o != i) { more.append(more.length() > 0 ? " · " : "").append(line(o)); all.append("\n").append(line(o)); }
    return b.setContentTitle(line(i)).setContentText(one ? dots(left, last(i.under)) : more)
        .setStyle(new Notification.BigTextStyle().bigText(one && !left.isEmpty() ? left + "\n" + all : all))
        .addAction(button(amber(c, one ? i.act : Say.t(c, "Open", "Отвори")), one && !i.tick.isEmpty() ? tick(c, RingReceiver.DONE, i) : open(c, one ? i.actGo : "?go=today", null, true)))
        .addAction(button(later(c), tell(c, RingReceiver.LATER, null)))
        .addAction(button(stop(c), tell(c, RingReceiver.STOP, null))).build();
  }
  static String later(Context c) { return Say.t(c, "In 10 min", "За 10 мин"); }
  static String stop(Context c) { return Say.t(c, "Stop", "Стоп"); }

  static void waiting(Context c, Ring.Item i) { after(c, i, Say.t(c, "Rings again at ", "Ќе заѕвони пак во ") + Render.clock(Ring.time(i.next)), true); }
  static void missed(Context c, Ring.Item i) { after(c, i, Say.t(c, "Missed alarm", "Пропуштен аларм"), false); }
  private static void after(Context c, Ring.Item i, String how, boolean again) {
    Notification.Builder b = base(c, false).setContentTitle(line(i)).setContentText(dots(how, last(i.under))).setAutoCancel(!again).setShowWhen(!again).setWhen(Ring.millis(i.on))
        .setContentIntent(open(c, i.go, i.key, !again || i.n > 0));          // looked at, so known: only what was put off by hand still rings
    if (again || !i.actGo.equals(i.go)) b.addAction(button(i.act, i.tick.isEmpty() ? open(c, i.actGo, i.key, true) : tick(c, RingReceiver.DONE, i)));
    if (again) b.addAction(button(stop(c), tell(c, RingReceiver.STOP, i.key)));
    man(c).notify(i.key, AFTER, b.build());
  }
  static void clear(Context c, String key) { man(c).cancel(key, AFTER); }
  /** ticked on the alarm: it says so for as long as the widget does, and can be taken back */
  static void done(Context c, Ring.Item i) {
    man(c).notify(i.key, DONE, base(c, false).setContentTitle(line(i)).setContentText(Say.t(c, "✓ Done", "✓ Готово")).setAutoCancel(true).setShowWhen(false).setTimeoutAfter(Ticks.STAYS)
        .setContentIntent(open(c, i.go, i.key, false)).addAction(button(Say.t(c, "Undo", "Врати"), tick(c, RingReceiver.UNDO, i))).build());
  }
  static void undone(Context c, String key) { man(c).cancel(key, DONE); }
  /** what rings has changed while it rings */
  static void again(Context c) { man(c).notify(RINGING, ringing(c, Ring.up(c))); RingActivity.again(); }
  static void gone(Context c) { man(c).cancel(RINGING); }

  /** Takes away what is no longer there: done on another phone, called off, moved. One from yesterday stays until it is answered. */
  static void tidy(Context c, boolean on, List<Ring.Item> l) {
    if (!on) { man(c).cancelAll(); return; }
    String today = Ring.time(System.currentTimeMillis()).toLocalDate().toString();
    for (StatusBarNotification n : man(c).getActiveNotifications()) {
      String key = n.getTag();
      if (n.getId() != AFTER || key == null || key.startsWith("stay:")) continue;                 // a guest's hour is over by itself
      boolean there = key.substring(key.indexOf('@') + 1).compareTo(today) < 0;
      for (Ring.Item i : l) there |= i.key.equals(key);
      if (!there) clear(c, key);
    }
  }
}
