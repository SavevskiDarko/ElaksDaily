package mk.centrala.widget;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Tasks ticked on the widget or on the alarm. Each tick is kept here before it is sent, so with no signal it is not
 * lost, and the widget shows it at once. The line stays for some minutes with its ✓: one more tap takes it back.
 * They have a file of their own, which can be read before the phone is first unlocked: the alarm rings then too.
 */
final class Ticks {
  static final long STAYS = 5 * Ring.MINUTE;
  private static final int TWICE = 700;          // ms: the second of two quick taps is no answer to the first
  // Of each: go and tick, as the line has them; on, the day it is done on; done, or taken back; at, when that was
  // tapped; row, day and place, where its line stood; who it is from; tried, the server may have it already; sent, it
  // has it; known, and the day this phone has from it is from after that
  private static SharedPreferences file(Context c) { return c.createDeviceProtectedStorageContext().getSharedPreferences("ticks", Context.MODE_PRIVATE); }
  private static List<JSONObject> list(Context c) {
    List<JSONObject> l = new ArrayList<>();
    try { JSONArray a = new JSONArray(file(c).getString("list", "[]")); for (int i = 0; i < a.length(); i++) l.add(a.getJSONObject(i)); } catch (JSONException e) { /* then there are none */ }
    return l;
  }
  private static void keep(Context c, List<JSONObject> l) {
    l.removeIf((t) -> !news(t) && !(t.optBoolean("done") && recent(t)));
    file(c).edit().putString("list", new JSONArray(l).toString()).apply();
  }
  private static boolean same(JSONObject a, String go, String tick) { return go.equals(a.optString("go")) && tick.equals(a.optString("tick")); }
  private static JSONObject of(List<JSONObject> l, String go, String tick) { for (JSONObject t : l) if (same(t, go, tick)) return t; return null; }
  private static boolean recent(JSONObject t) { return Math.abs(System.currentTimeMillis() - t.optLong("at")) < STAYS; }
  /** the day this phone has is from before this tick. Later Centrala's word counts: it can be undone there as well */
  private static boolean news(JSONObject t) { return !t.has("known"); }

  // ---- ticked, and taken back
  /** the circle on a line of the widget, or its ✓; false: nothing has changed */
  static boolean tap(Context c, Intent i) {
    try { return set(c, new JSONObject(i.getStringExtra("row")), i.getStringExtra("day"), i.getIntExtra("place", 0), i.getBooleanExtra("done", true)); } catch (JSONException e) { return false; }
  }
  /** on the alarm, or on what is left of it */
  static void set(Context c, Ring.Item i, boolean done) {
    JSONArray days = null;
    if (Ring.unlocked(c)) { JSONObject a = Store.answer(c); days = a == null ? null : a.optJSONArray("days"); }
    try {
      for (int d = 0; days != null && d < days.length(); d++) {
        JSONArray l = days.getJSONObject(d).getJSONArray("list");
        int n = where(l, i.go, i.tick);
        if (n >= 0) { set(c, l.getJSONObject(n), days.getJSONObject(d).getString("date"), n, done); return; }
      }
      set(c, new JSONObject().put("go", i.go).put("tick", i.tick), "", 0, done);      // not in the widget's day: then only ticked
    } catch (JSONException e) { /* only words go in */ }
  }
  private static boolean set(Context c, JSONObject row, String day, int place, boolean done) throws JSONException {
    String go = row.getString("go"), tick = row.getString("tick");
    synchronized (Ticks.class) {
      List<JSONObject> l = list(c);
      JSONObject t = of(l, go, tick), a = Ring.unlocked(c) ? Store.answer(c) : null;
      long now = System.currentTimeMillis();
      if (t != null && (t.optBoolean("done") == done ? news(t) : !done && now - t.optLong("at") >= 0 && now - t.optLong("at") < TWICE)) return false;
      if (t == null) {
        t = new JSONObject().put("go", go).put("tick", tick).put("who", a == null ? "" : a.optString("who"));
        if (!done) t.put("tried", true);         // it was sent some minutes ago, and is not kept here any more
        l.add(t);
      }
      if (!t.has("on") || done) {
        t.put("on", row.optString("on", tick.equals("once") ? LocalDate.now().toString() : tick));
        for (String k : new String[] { "done", "on", "waits" }) row.remove(k);
        if (row.has("a")) t.put("row", row).put("day", day).put("place", place);
      }
      t.put("done", done).put("at", now).remove("sent");
      t.remove("known");
      if (!done && !t.optBoolean("tried")) l.remove(t);      // nobody has heard of it yet
      keep(c, l);
    }
    Ring.ticked(c, go, tick, done);
    return true;
  }
  /** it was ticked here, and Centrala's last answer does not say so yet: it must not ring */
  static synchronized boolean has(Context c, Ring.Item i) { JSONObject t = i.tick.isEmpty() ? null : of(list(c), i.go, i.tick); return t != null && t.optBoolean("done") && news(t); }
  /** is there something to send */
  static synchronized boolean any(Context c) { for (JSONObject t : list(c)) if (!t.has("sent")) return true; return false; }
  /** the day has come, asked for after all that was sent */
  static synchronized void known(Context c) {
    List<JSONObject> l = list(c);
    try { for (JSONObject t : l) if (t.has("sent")) t.put("known", true); } catch (JSONException e) { /* only a word goes in */ }
    keep(c, l);
  }
  /** ↻ was tapped: what Centrala has goes from the widget at once */
  static synchronized void seen(Context c) {
    List<JSONObject> l = list(c);
    try { for (JSONObject t : l) if (t.has("sent")) t.put("at", 0); } catch (JSONException e) { /* only a number goes in */ }
    keep(c, l);
  }
  /** the phone is connected for this person from now on */
  static synchronized void only(Context c, String who) { List<JSONObject> l = list(c); l.removeIf((t) -> !t.optString("who").isEmpty() && !who.equals(t.optString("who"))); keep(c, l); }
  static synchronized void forget(Context c) { file(c).edit().clear().apply(); }

  // ---- to the server
  private static synchronized JSONObject next(Context c) throws JSONException {
    List<JSONObject> l = list(c);
    for (JSONObject t : l) if (!t.has("sent")) { t.put("tried", true); keep(c, l); return t; }
    return null;
  }
  private static synchronized void sent(Context c, JSONObject t, boolean no) throws JSONException {
    List<JSONObject> l = list(c);
    JSONObject w = of(l, t.optString("go"), t.optString("tick"));
    if (w == null || w.optBoolean("done") != t.optBoolean("done")) return;      // tapped again in the meantime: that is sent next
    if (no) l.remove(w); else w.put("sent", true);
    keep(c, l);
  }
  /** sends what waits; the answer, or null, is as in Waiting.send. Never on the main thread */
  static Net send(Context c, String key) {
    Net last = null;
    try {
      for (JSONObject t; (t = next(c)) != null; ) {
        Net r = Net.tick(key, t);
        if (r.how == Net.NO_SIGNAL || r.how == Net.OFF) return r;
        if (r.how != Net.OK && r.how != Net.REFUSED) return null;
        sent(c, t, r.how == Net.REFUSED);
        last = r.how == Net.OK ? r : null;
      }
    } catch (JSONException e) { return null; }
    return last;
  }

  // ---- in the widget
  private static int where(JSONArray l, String go, String tick) { for (int i = 0; i < l.length(); i++) if (same(l.optJSONObject(i), go, tick)) return i; return -1; }
  /** puts the ticks into that day: a line just ticked has its ✓ and counts no more, one ticked a while ago is gone */
  static void show(Context c, JSONObject day) {
    List<JSONObject> l;
    synchronized (Ticks.class) { l = list(c); }
    try {
      for (JSONObject t : l) {
        JSONArray lines = day.getJSONArray("list");
        int at = where(lines, t.getString("go"), t.getString("tick"));
        boolean news = news(t), here = t.has("row") && day.optString("date").equals(t.optString("day"));
        if (at >= 0 && t.optBoolean("done") && news) {
          JSONObject x = lines.getJSONObject(at);
          lines.remove(at);
          count(c, day, x, -1);
          if (here && recent(t)) put(day, done(x, t), at);
        } else if (at < 0 && here && (t.optBoolean("done") ? recent(t) : news)) {
          JSONObject x = new JSONObject(t.getString("row"));
          if (!t.optBoolean("done")) count(c, day, x, 1);
          put(day, t.optBoolean("done") ? done(x, t) : x, t.optInt("place"));
        }
      }
    } catch (JSONException | NumberFormatException e) { /* not a day this version understands: then as it was answered */ }
  }
  private static JSONObject done(JSONObject x, JSONObject t) throws JSONException { return x.put("done", true).put("on", t.optString("on")).put("waits", !t.has("sent")); }
  private static void put(JSONObject day, JSONObject x, int at) throws JSONException {
    JSONArray was = day.getJSONArray("list"), is = new JSONArray();
    for (int i = 0; i < was.length(); i++) { if (i == at) is.put(x); is.put(was.get(i)); }
    if (at >= was.length()) is.put(x);
    day.put("list", is);
  }
  // in the numbers it is one of today's, or one of the late ones
  private static void count(Context c, JSONObject day, JSONObject x, int by) throws JSONException {
    for (JSONObject n : new JSONObject[] { day.getJSONObject("all"), day.getJSONArray("tiles").getJSONObject(0) }) {
      if (!x.optBoolean("late")) { n.put("n", String.valueOf(Math.max(0, Integer.parseInt(n.getString("n")) + by))); continue; }
      String s = n.optString("late");
      int late = (s.isEmpty() ? 0 : Integer.parseInt(s.split(" ")[0])) + by;
      n.put("late", late <= 0 ? "" : late + " " + Say.t(c, "late", late % 10 == 1 && late % 100 != 11 ? "доцни" : "доцнат"));
    }
    day.put("total", day.optInt("total") + by);
  }
}
