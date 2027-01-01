package mk.centrala.widget;

import android.content.Context;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Tasks added in the small window that Centrala does not have yet. Each is kept here before it is sent, so with no
 * signal it is not lost, and it is in the widget at once. Each has a number of its own: sent twice, it is still one task.
 */
final class Waiting {
  // Of each: n, title, ctx, day, time and star, as the server takes them. And for the phone only: who it is from,
  // undo (to be taken back), tried (the server may have it already), no (the server does not want it)
  private static List<JSONObject> list(Context c) {
    List<JSONObject> l = new ArrayList<>();
    try { JSONArray a = new JSONArray(Store.waiting(c)); for (int i = 0; i < a.length(); i++) l.add(a.getJSONObject(i)); } catch (JSONException e) { /* then none waits */ }
    return l;
  }
  private static void keep(Context c, List<JSONObject> l) { Store.waiting(c, new JSONArray(l).toString()); }
  private static void set(JSONObject t, String what) { try { t.put(what, true); } catch (JSONException e) { /* only words go in */ } }
  private static JSONObject of(List<JSONObject> l, String n) { for (JSONObject t : l) if (n.equals(t.optString("n"))) return t; return null; }

  static synchronized JSONObject add(Context c, String title, String ctx, String day, String time, boolean star) {
    JSONObject t = new JSONObject(), a = Store.answer(c);
    try { t.put("n", UUID.randomUUID().toString()).put("title", title).put("ctx", ctx).put("day", day).put("time", time == null ? "" : time).put("star", star).put("who", a == null ? "" : a.optString("who")); } catch (JSONException e) { /* only words go in */ }
    List<JSONObject> l = list(c);
    l.add(t);
    keep(c, l);
    return t;
  }
  /** takes it back: here, when it was never sent; otherwise that is sent after it */
  static synchronized void back(Context c, JSONObject t) {
    List<JSONObject> l = list(c);
    JSONObject w = of(l, t.optString("n"));
    if (w != null && (!w.optBoolean("tried") || w.optBoolean("no"))) l.remove(w);
    else if (w != null) set(w, "undo");
    else { set(t, "undo"); l.add(t); }
    keep(c, l);
  }
  /** null: Centrala has it */
  static synchronized JSONObject find(Context c, String n) { JSONObject t = of(list(c), n); return t == null || t.optBoolean("undo") ? null : t; }
  /** is there something to send */
  static synchronized boolean any(Context c) { for (JSONObject t : list(c)) if (!t.optBoolean("no")) return true; return false; }
  /** how many tasks Centrala does not have yet */
  static synchronized int count(Context c) { int n = 0; for (JSONObject t : list(c)) if (!t.optBoolean("undo")) n++; return n; }
  /** the phone is connected for this person from now on: what somebody else has added is not theirs */
  static synchronized void only(Context c, String who) { List<JSONObject> l = list(c); l.removeIf((t) -> !t.optString("who").isEmpty() && !who.equals(t.optString("who"))); keep(c, l); }

  // ---- to the server
  private static synchronized JSONObject next(Context c) {
    List<JSONObject> l = list(c);
    for (JSONObject t : l) if (!t.optBoolean("no")) { set(t, "tried"); keep(c, l); return t; }
    return null;
  }
  private static synchronized void sent(Context c, JSONObject t, boolean no) {
    List<JSONObject> l = list(c);
    JSONObject w = of(l, t.optString("n"));
    if (w == null || w.optBoolean("undo") != t.optBoolean("undo")) return;      // taken back in the meantime: that is sent next
    if (no && !w.optBoolean("undo")) set(w, "no"); else l.remove(w);
    keep(c, l);
  }
  /**
   * Sends what waits, in its order. The answer to the last one is the day, with all of them in it. Null: there was
   * nothing to send, or the server could not take it now, and the day is still to be asked for. Never on the main thread.
   */
  static Net send(Context c, String key) {
    Net last = null;
    for (JSONObject t; (t = next(c)) != null; ) {
      Net r = Net.send(key, t);
      if (r.how == Net.NO_SIGNAL || r.how == Net.OFF) return r;
      if (r.how != Net.OK && r.how != Net.REFUSED) return null;
      sent(c, t, r.how == Net.REFUSED);
      last = r.how == Net.OK ? r : null;
    }
    return last;
  }

  // ---- in the widget
  /** puts them into that day as it was last answered, and takes out what was taken back */
  static void show(Context c, JSONObject day) {
    List<JSONObject> l;
    synchronized (Waiting.class) { l = list(c); }
    if (l.isEmpty()) return;
    try {
      int n = 0;
      for (JSONObject t : l) {
        boolean here = day.optString("date").equals(t.optString("day"));
        if (t.optBoolean("undo")) { if (here && out(day, t)) n--; }
        else if (here || t.optBoolean("no")) { in(day, row(c, t), t.optBoolean("star")); n++; }
      }
      if (n == 0) return;
      more(day.getJSONObject("all"), n);
      if (day.getJSONArray("tiles").length() > 0) more(day.getJSONArray("tiles").getJSONObject(0), n);      // the first one is the tasks
      day.put("total", day.optInt("total") + n);
    } catch (JSONException | NumberFormatException e) { /* not a day this version understands: then as it was answered */ }
  }
  /** what waits for today, when there is no day to put it in */
  static JSONArray rows(Context c, String today) {
    JSONArray a = new JSONArray();
    synchronized (Waiting.class) { for (JSONObject t : list(c)) if (!t.optBoolean("undo") && (today.equals(t.optString("day")) || t.optBoolean("no"))) a.put(row(c, t)); }
    return a;
  }
  private static JSONObject row(Context c, JSONObject t) {
    JSONObject r = new JSONObject();
    try {
      r.put("t", t.optString("time")).put("k", t.optString("ctx")).put("a", t.optString("title")).put("n", t.optString("n"))
          .put("s", t.optBoolean("no") ? Say.t(c, "Centrala did not take it", "Централа не ја прими") : Say.t(c, "Not sent yet", "Уште не е пратена"));
    } catch (JSONException e) { /* only words go in */ }
    return r;
  }
  private static void more(JSONObject x, int n) throws JSONException { x.put("n", String.valueOf(Math.max(0, Integer.parseInt(x.getString("n")) + n))); }
  // in the server's order: by the clock, then what has no time, the important first, then what is late
  private static void in(JSONObject day, JSONObject row, boolean star) throws JSONException {
    JSONArray was = day.getJSONArray("list"), is = new JSONArray();
    String at = row.optString("t");
    boolean put = false;
    for (int i = 0; i < was.length(); i++) {
      JSONObject x = was.getJSONObject(i);
      String t = x.optString("t");
      if (!put && (x.optBoolean("late") || (at.isEmpty() ? star && t.isEmpty() : t.isEmpty() || t.compareTo(at) > 0))) { is.put(row); put = true; }
      is.put(x);
    }
    if (!put) is.put(row);
    day.put("list", is);
  }
  private static boolean out(JSONObject day, JSONObject t) throws JSONException {
    JSONArray was = day.getJSONArray("list");
    for (int i = 0; i < was.length(); i++) {
      JSONObject x = was.getJSONObject(i);
      if (x.has("n") || !x.optString("a").equals(t.optString("title")) || !x.optString("t").equals(t.optString("time")) || !x.optString("go").startsWith("?task=")) continue;
      was.remove(i);
      return true;
    }
    return false;
  }
}
