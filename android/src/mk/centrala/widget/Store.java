package mk.centrala.widget;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONException;
import org.json.JSONObject;

/** What this phone keeps: its key, the last answer, when it came, what went wrong since, and what Centrala does not have yet. */
final class Store {
  private static SharedPreferences all(Context c) { return c.getApplicationContext().getSharedPreferences("widget", Context.MODE_PRIVATE); }

  static String key(Context c) { return all(c).getString("key", ""); }
  static String lang(Context c) { return Ring.unlocked(c) ? all(c).getString("lang", "") : Ring.lang(c); }      // the alarm can ring on a phone not unlocked yet
  static void lang(Context c, String l) { if ("mk".equals(l) || "en".equals(l)) all(c).edit().putString("lang", l).apply(); }
  static long at(Context c) { return all(c).getLong("at", 0); }
  /** how the last try went, as Net says it */
  static int how(Context c) { return all(c).getInt("how", Net.OK); }
  /** answered less than a minute ago, and all was well */
  static boolean fresh(Context c) { return how(c) == Net.OK && Math.abs(System.currentTimeMillis() - at(c)) < 60_000; }
  static JSONObject answer(Context c) {
    try { return new JSONObject(all(c).getString("answer", "")); } catch (JSONException e) { return null; }
  }
  /** where Centrala is: the address a tap opens. Only ever a secure one. */
  static String app(Context c) {
    JSONObject a = answer(c);
    String u = a == null ? all(c).getString("app", "") : a.optString("app");
    return u.startsWith("https://") ? u : "";
  }

  /** tasks added here that are not sent yet: only Waiting reads and writes them */
  static String waiting(Context c) { return all(c).getString("waiting", "[]"); }
  static void waiting(Context c, String l) { all(c).edit().putString("waiting", l).apply(); }
  /** the language the microphone listens in */
  static String ear(Context c) { return all(c).getString("ear", "mk-MK"); }
  static void ear(Context c, String l) { all(c).edit().putString("ear", l).apply(); }

  /** a new key that the server has just accepted, with its first answer */
  static void connected(Context c, String key, String answer) { all(c).edit().putString("key", key).apply(); got(c, answer); }
  static void got(Context c, String answer) {
    SharedPreferences.Editor e = all(c).edit().putString("answer", answer).putLong("at", System.currentTimeMillis()).putInt("how", Net.OK);
    try {
      JSONObject a = new JSONObject(answer);
      e.putString("lang", a.optString("lang", "en")).putString("app", a.optString("app"));
    } catch (JSONException x) { /* Net has read it already */ }
    e.apply();
  }
  static void trouble(Context c, int how) { all(c).edit().putInt("how", how).apply(); }
  /** Switched off in Centrala: the day goes at once. The key stays, as Undo there makes it good again. */
  static void off(Context c) { all(c).edit().remove("answer").putInt("how", Net.OFF).apply(); }
  static void forget(Context c) { String l = lang(c), a = app(c); all(c).edit().clear().putString("lang", l).putString("app", a).apply(); }
}
