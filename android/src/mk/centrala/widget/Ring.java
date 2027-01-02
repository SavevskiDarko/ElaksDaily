package mk.centrala.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.UserManager;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The whole-screen alarm: what rings, when, and how far it has got. What rings is decided on the server; the times
 * are kept here, so that it rings with no signal too, and after a restart before the phone has been unlocked: that
 * is why they have a file of their own, which the phone can read while it is still locked.
 */
final class Ring {
  static final long MINUTE = 60_000, LASTS = MINUTE, AGAIN = 5 * MINUTE, LATER = 10 * MINUTE;
  static final int TIMES = 3;                    // with nobody there it rings three times; then it is missed
  private static final long LOOK = 30 * MINUTE, BEFORE = 2 * MINUTE;
  private static final String TEST = "test";

  /** one thing that rings */
  static final class Item {
    final JSONObject from;                       // as the server told it
    final String id, key, what, go, act, actGo, tick;      // tick: its button ticks the task, as the circle on the widget does; else it opens actGo
    final List<String> under = new ArrayList<>();
    final LocalDateTime at, on;                  // when it first rings, and when the thing itself is
    int n;                                       // how many times it has rung
    long next;                                   // when it rings next; 0: no more
    boolean up;                                  // ringing now

    Item(JSONObject j, JSONObject state) throws JSONException {
      from = j;
      id = j.getString("id");
      key = id + "@" + j.getString("at");
      at = LocalDateTime.parse(j.getString("at"));
      on = LocalDateTime.parse(j.getString("on"));
      what = j.optString("a");
      JSONArray s = j.optJSONArray("s");
      for (int i = 0; s != null && i < s.length(); i++) under.add(s.optString(i));
      go = j.optString("go");
      JSONObject b = j.getJSONObject("act");
      act = b.optString("b");
      actGo = b.optString("go");
      tick = b.optString("tick");
      JSONObject t = state.optJSONObject(key);
      n = t == null ? 0 : t.optInt("n");
      next = t == null || !t.has("next") ? millis(at) : t.optLong("next");      // by its own clock: in another time zone that is another moment
      up = t != null && t.optBoolean("up");
    }
    JSONObject state() throws JSONException {
      JSONObject t = new JSONObject().put("n", n).put("up", up);
      return next == millis(at) ? t : t.put("next", next);
    }
    boolean test() { return TEST.equals(id); }
    boolean ahead(long now) { return millis(on) > now + 5 * MINUTE; }
  }
  static long millis(LocalDateTime t) { return t.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli(); }
  static LocalDateTime time(long ms) { return LocalDateTime.ofInstant(Instant.ofEpochMilli(ms), ZoneId.systemDefault()); }
  private static long now() { return System.currentTimeMillis(); }

  // ---- the file
  private static SharedPreferences file(Context c) { return c.createDeviceProtectedStorageContext().getSharedPreferences("ring", Context.MODE_PRIVATE); }
  /** since it was switched on the phone has been unlocked: the key and the day can be read */
  static boolean unlocked(Context c) { return c.getSystemService(UserManager.class).isUserUnlocked(); }
  static boolean on(Context c) { return file(c).getBoolean("on", false); }
  static String lang(Context c) { return file(c).getString("lang", ""); }
  private static List<Item> items(Context c) {
    List<Item> l = new ArrayList<>();
    try { l = read(new JSONArray(file(c).getString("list", "[]")), new JSONObject(file(c).getString("state", "{}"))); } catch (JSONException e) { /* then nothing is kept */ }
    return l;
  }
  private static List<Item> read(JSONArray a, JSONObject state) {
    List<Item> l = new ArrayList<>();
    for (int i = 0; i < a.length(); i++) try { l.add(new Item(a.getJSONObject(i), state)); } catch (JSONException | DateTimeException e) { /* not one this version understands */ }
    return l;
  }
  private static void save(Context c, List<Item> l) {
    JSONArray a = new JSONArray();
    JSONObject state = new JSONObject();
    try { for (Item i : l) { a.put(i.from); state.put(i.key, i.state()); } } catch (JSONException e) { /* only numbers and words go in */ }
    file(c).edit().putString("list", a.toString()).putString("state", state.toString()).apply();
  }

  /** Centrala has answered: this is what rings from now on. Null: this phone is not connected any more. */
  static void take(Context c, JSONObject answer) {
    JSONObject a = answer == null ? null : answer.optJSONObject("alarm");
    synchronized (Ring.class) {
      long now = now();
      List<Item> old = items(c), l = read(a == null || a.optJSONArray("ring") == null ? new JSONArray() : a.optJSONArray("ring"), new JSONObject());
      for (Item i : l) {
        Item o = find(old, i.key);
        if (o != null) { i.n = o.n; i.next = o.next; i.up = o.up; }
        else if (i.next < now - MINUTE) i.next = 0;      // only heard of now, and its time is over: somebody has just written it down
      }
      for (Item o : old) if (o.test() && o.next > 0) l.add(o);
      JSONObject q = a == null ? null : a.optJSONObject("quiet");
      file(c).edit().putBoolean("on", a != null).putString("lang", Store.lang(c)).putString("quiet", q == null ? "" : q.toString()).apply();
      save(c, l);
      Banner.tidy(c, a != null, l);
      if (ringing(l) < ringing(old)) { if (ringing(l) > 0) Banner.again(c); else RingService.stop(c); }      // done or called off on another phone, just now
    }
    plan(c);
  }
  private static Item find(List<Item> l, String key) { for (Item i : l) if (i.key.equals(key)) return i; return null; }
  private static int ringing(List<Item> l) { int n = 0; for (Item i : l) if (i.up) n++; return n; }

  // ---- when
  private static PendingIntent wake(Context c, String what) {
    return PendingIntent.getBroadcast(c, 0, new Intent(c, RingReceiver.class).setAction(what).addFlags(Intent.FLAG_RECEIVER_FOREGROUND), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }
  /**
   * Sets the phone's alarm clock for what rings next. And a look at the server: two minutes before, so that what was
   * done or called off in the meantime stays silent, and every half hour of the day, so that what is new is known.
   */
  static synchronized void plan(Context c) {
    AlarmManager m = c.getSystemService(AlarmManager.class);
    long now = now(), next = next(c), look = now + LOOK;
    PendingIntent ring = wake(c, RingReceiver.RING), see = wake(c, RingReceiver.LOOK);
    if (next == Long.MAX_VALUE) m.cancel(ring);
    else set(m, Math.max(next, now), ring, PendingIntent.getActivity(c, 1, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE));
    if (!on(c)) { m.cancel(see); return; }
    int hour = time(look).getHour();
    if (hour >= 23 || hour < 5) look = millis((hour < 5 ? time(look).toLocalDate() : time(look).toLocalDate().plusDays(1)).atTime(5, 0));      // the night is for sleeping
    if (next != Long.MAX_VALUE && next - BEFORE > now + 20_000) look = Math.min(look, next - BEFORE);
    set(m, look, see, null);
  }
  private static void set(AlarmManager m, long at, PendingIntent p, PendingIntent shows) {
    try {
      if (shows == null) m.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p); else m.setAlarmClock(new AlarmManager.AlarmClockInfo(at, shows), p);
    } catch (SecurityException e) { m.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p); }      // not allowed on the minute: about then. The page says so
  }
  /** a time that wakes nothing: on a phone that sleeps it waits until that is awake again */
  static void soft(Context c, long at, PendingIntent p) {
    AlarmManager m = c.getSystemService(AlarmManager.class);
    try { m.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME, at, p); } catch (SecurityException e) { m.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME, at, p); }
  }
  private static long next(Context c) { long t = Long.MAX_VALUE; for (Item i : items(c)) if (i.next > 0 && !Ticks.has(c, i)) t = Math.min(t, i.next); return t; }
  /** what rings next, for the page; null when nothing does */
  static Item soonest(Context c) { Item s = null; for (Item i : items(c)) if (i.next > 0 && !i.test() && !Ticks.has(c, i) && (s == null || i.next < s.next)) s = i; return s; }
  /** everything that is ringing now */
  static List<Item> up(Context c) { List<Item> l = items(c); l.removeIf((i) -> !i.up); return l; }

  private static boolean quiet(Context c, long ms) {
    try {
      JSONObject q = new JSONObject(file(c).getString("quiet", ""));
      String t = Render.clock(time(ms)), from = q.getString("from"), to = q.getString("to");
      return from.compareTo(to) < 0 ? t.compareTo(from) >= 0 && t.compareTo(to) < 0 : t.compareTo(from) >= 0 || t.compareTo(to) < 0;
    } catch (JSONException e) { return false; }   // none
  }

  // ---- how it goes
  /**
   * The time has come: what is due starts to ring. It gets its next time at once, so that it rings again even if the
   * phone stops this app in the middle of it. Says whether anything rings.
   */
  static synchronized boolean begin(Context c) {
    long now = now();
    boolean any = false;
    List<Item> l = items(c), missed = new ArrayList<>();
    for (Item i : l) {
      if (!RingService.on) i.up = false;                                       // the phone was switched off while it rang
      if (i.next == 0 || i.next > now + 900 || Ticks.has(c, i)) continue;
      boolean late = now - i.next > LATER && !i.ahead(now);                  // the phone was off all this time
      if (i.n >= TIMES || late) { if (!i.test() && now - i.next < 12 * 60 * MINUTE) missed.add(i); i.up = false; i.next = 0; continue; }
      i.up = any = true;
      i.n = quiet(c, now + AGAIN) ? TIMES : i.n + 1;                           // quiet hours begin: this was the last time
      i.next = now + (i.n < TIMES ? AGAIN : LASTS + 15_000);
    }
    save(c, l);
    for (Item i : missed) Banner.missed(c, i);
    plan(c);
    return any;
  }
  /** a minute has passed and nobody touched it */
  static synchronized void end(Context c) {
    List<Item> l = items(c);
    for (Item i : l) if (i.up) {
      i.up = false;
      if (i.n < TIMES) Banner.waiting(c, i); else { i.next = 0; if (!i.test()) Banner.missed(c, i); }
    }
    save(c, l);
    plan(c);
  }
  /** Done: the task is ticked, and Centrala stays closed. Undo stands in a notification for a while, and on the widget */
  static void done(Context c, Item i, BroadcastReceiver.PendingResult p) {
    Ticks.set(c, i, true);
    stop(c, i.key);
    Banner.clear(c, i.key);                      // one missed yesterday is not in the list any more
    Banner.done(c, i);
    CentralaWidget.ticked(c, p);
  }
  static void undo(Context c, Item i, BroadcastReceiver.PendingResult p) {
    Ticks.set(c, i, false);
    Banner.undone(c, i.key);
    CentralaWidget.ticked(c, p);
  }
  /** Ticked on this phone: that it rings is over. Taken back: it rings again, if its time is still to come */
  static synchronized void ticked(Context c, String go, String tick, boolean done) {
    List<Item> l = items(c);
    int was = ringing(l);
    for (Item i : l) if (i.go.equals(go) && i.tick.equals(tick)) {
      if (done) Banner.clear(c, i.key); else Banner.undone(c, i.key);
      if (done ? i.up || i.n > 0 : i.next < now()) { i.up = false; i.next = 0; }
    }
    save(c, l);
    if (ringing(l) < was) { if (ringing(l) > 0) Banner.again(c); else RingService.stop(c); }
    plan(c);
  }
  /** Stop: it does not ring again. Without a key: everything that is ringing now. */
  static void stop(Context c, String key) { answer(c, key, false); }
  /** In 10 min */
  static void later(Context c, String key) { answer(c, key, true); }
  private static synchronized void answer(Context c, String key, boolean later) {
    List<Item> l = items(c);
    for (Item i : l) if (key == null ? i.up : i.key.equals(key)) {
      i.up = false;
      i.n = i.test() ? TIMES - 1 : 0;
      i.next = later ? now() + LATER : 0;
      if (later) Banner.waiting(c, i); else Banner.clear(c, i.key);
    }
    save(c, l);
    if (ringing(l) == 0) RingService.stop(c);
    plan(c);
  }
  /** Try it now: once, in ten seconds, so that there is time to lock the phone */
  static synchronized void test(Context c) {
    try {
      long at = now() + 10_000;
      LocalDateTime t = time(at);
      JSONObject j = new JSONObject().put("id", TEST).put("at", t.toString()).put("on", t.toString()).put("a", Say.t(c, "This is how it rings", "Вака ѕвони"))
          .put("s", new JSONArray().put(Say.t(c, "A test of the alarm", "Проба на алармот"))).put("go", "").put("act", new JSONObject().put("b", Say.t(c, "✓ OK", "✓ Во ред")).put("go", ""));
      List<Item> l = items(c);
      l.removeIf(Item::test);
      Item i = new Item(j, new JSONObject());
      i.n = TIMES - 1;
      l.add(i);
      save(c, l);
    } catch (JSONException e) { return; }
    plan(c);
  }

  /** "in 1 hour", "now", "5 min ago" */
  static String left(Context c, Item i) {
    long m = Math.round((millis(i.on) - now()) / (double) MINUTE), a = Math.abs(m), h = a / 60, r = a % 60;
    if (i.test()) return "";
    if (m == 0) return Say.t(c, "now", "сега");
    String en = (h == 0 ? "" : h + (h == 1 ? " hour" : " hours")) + (h > 0 && r > 0 ? " " : "") + (r == 0 ? "" : r + " min");
    String mk = (h == 0 ? "" : h + (h == 1 ? " час" : " часа")) + (h > 0 && r > 0 ? " " : "") + (r == 0 ? "" : r + " мин.");
    return m > 0 ? Say.t(c, "in " + en, "за " + mk) : Say.t(c, en + " ago", "пред " + mk);
  }
  /** "today at 10:00", "tomorrow at 07:30" */
  static String when(Context c, long ms) {
    LocalDateTime t = time(ms);
    LocalDate on = t.toLocalDate(), today = time(now()).toLocalDate();
    String d = on.equals(today) ? Say.t(c, "today", "денес") : on.equals(today.plusDays(1)) ? Say.t(c, "tomorrow", "утре") : Render.day(c, on);
    return d + Say.t(c, " at ", " во ") + Render.clock(t);
  }
}
