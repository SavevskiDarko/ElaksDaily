package mk.centrala.widget;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.net.Uri;
import android.text.SpannableString;
import android.text.style.ForegroundColorSpan;
import android.text.style.StrikethroughSpan;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The day, drawn in the size the person gave the widget. When there is no room for all its lines, they are a list that moves with the finger. */
final class Render {
  private static final String[] WD_EN = { "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun" }, WD_MK = { "Пон", "Вто", "Сре", "Чет", "Пет", "Саб", "Нед" };
  private static final String[] MO_EN = { "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec" },
      MO_MK = { "јан", "фев", "мар", "апр", "мај", "јун", "јул", "авг", "сеп", "окт", "ное", "дек" };

  private final Context c;
  private final JSONObject answer;
  private JSONObject day;                        // today, as the server told it; null when there is nothing to show
  private final boolean busy, connected;
  private final int how;
  private final LocalDateTime now = LocalDateTime.now(), at;
  private final float big, bit;                  // the phone's larger text, as far as the lines have room for it

  Render(Context c, boolean busy) {
    this.c = c;
    connected = !Store.key(c).isEmpty();
    how = Store.how(c);
    this.busy = busy || how == Net.ASKED;
    answer = on() ? Store.answer(c) : null;
    at = LocalDateTime.ofInstant(Instant.ofEpochMilli(Store.at(c)), ZoneId.systemDefault());
    JSONArray days = answer == null ? null : answer.optJSONArray("days");
    for (int i = 0; days != null && i < days.length(); i++) {
      JSONObject d = days.optJSONObject(i);
      // tomorrow is in the answer too: after midnight the page turns by itself
      if (d != null && now.toLocalDate().toString().equals(d.optString("date"))) day = d;
    }
    if (day != null) { Waiting.show(c, day); Ticks.show(c, day); }       // what was added here and is not sent yet, and what was ticked
    float f = Math.max(1f, c.getResources().getConfiguration().fontScale);
    big = Math.min(f, 1.3f);
    bit = Math.min(f, 1.12f);
  }

  private String t(String en, String mk) { return Say.t(c, en, mk); }
  static String day(Context c, LocalDate d) {
    boolean mk = Say.mk(c);
    return (mk ? WD_MK : WD_EN)[d.getDayOfWeek().getValue() - 1] + " " + d.getDayOfMonth() + " " + (mk ? MO_MK : MO_EN)[d.getMonthValue() - 1];
  }
  static String clock(LocalDateTime t) { return String.format(Locale.US, "%tR", t); }

  // ---- what a tap does
  private PendingIntent screen(Intent i) { return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE); }
  private PendingIntent open(String go) { return screen(new Intent(c, OpenActivity.class).setData(Uri.parse("go:" + Uri.encode(go))).putExtra("go", go)); }
  private PendingIntent add(String what) { return screen(new Intent(c, AddActivity.class).setData(Uri.parse("add:" + what))); }
  private boolean on() { return connected && how != Net.OFF; }
  // somebody with no area for tasks cannot add one
  private boolean adds() { JSONArray a = answer == null ? null : answer.optJSONArray("add"); return on() && (a == null || a.length() > 0); }
  private PendingIntent settings() { return screen(new Intent(c, MainActivity.class)); }
  private PendingIntent background() { return !on() ? settings() : day == null ? CentralaWidget.again(c) : open("?go=today"); }

  private static void show(RemoteViews v, int id, boolean is) { v.setViewVisibility(id, is ? View.VISIBLE : View.GONE); }
  private static void put(RemoteViews v, int id, CharSequence s, float dp) {
    v.setTextViewText(id, s);
    v.setTextViewTextSize(id, TypedValue.COMPLEX_UNIT_DIP, dp);
  }
  // how wide and how high a text will be, in this phone's own letters
  private static Paint letters(float dp, boolean bold) {
    Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    p.setTypeface(bold ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
    p.setTextSize(dp * 8);
    return p;
  }
  private static float wide(String s, float dp, boolean bold) { return letters(dp, bold).measureText(s) / 8 * 1.03f; }
  private static float tall(float dp, boolean bold) { Paint.FontMetrics m = letters(dp, bold).getFontMetrics(); return (m.bottom - m.top) / 8 + 0.5f; }

  RemoteViews size(int w, int h) {
    boolean strip = h < 140, small = !strip && w < 270, large = !strip && !small && h >= 260;
    int room = h - 14 - 4 - 34 - (large ? 42 + 10 + 6 + (day == null ? 0 : 58) : 0);      // for the lines
    JSONArray list = day == null || strip || small ? null : day.optJSONArray("list");
    boolean moves = list != null && list.length() > fit(room);
    RemoteViews v = new RemoteViews(c.getPackageName(), strip ? R.layout.w_strip : small ? R.layout.w_small
        : large ? moves ? R.layout.w_large_list : R.layout.w_large : moves ? R.layout.w_medium_list : R.layout.w_medium);
    v.setOnClickPendingIntent(android.R.id.background, background());
    v.setOnClickPendingIntent(R.id.mic, add("voice"));
    v.setOnClickPendingIntent(R.id.add, add("task"));
    v.setContentDescription(R.id.mic, t("New task by voice", "Нова задача со глас"));
    v.setContentDescription(R.id.add, t("New task", "Нова задача"));
    v.setViewVisibility(R.id.mic, adds() && !(small && w < 122) ? View.VISIBLE : View.GONE);      // very narrow: room for one button
    v.setViewVisibility(R.id.add, adds() ? View.VISIBLE : View.GONE);
    if (large) head(v, w); else numbers(v, w, h, small, strip);
    if (!strip && !small) rows(v, w - 28 - (large ? 0 : 94 + 12), room, moves);
    return v;
  }

  // ---- the large one: the day's name, and a number for each part of Centrala
  private void head(RemoteViews v, int w) {
    String full = day == null ? day(c, now.toLocalDate()) : day.optString("day");
    put(v, R.id.day, day == null || wide(full, 17 * bit, true) <= w - 28 - 36 - 94 - 8 ? full : day.optString("dayShort"), 17 * bit);
    v.setOnClickPendingIntent(R.id.home, on() ? open("") : settings());
    JSONArray tiles = day == null ? null : day.optJSONArray("tiles");
    int n = tiles == null ? 0 : Math.min(3, tiles.length());
    v.setViewVisibility(R.id.tiles, n == 0 ? View.GONE : View.VISIBLE);
    int[][] ids = { { R.id.t1, R.id.t1_l, R.id.t1_n, R.id.t1_s }, { R.id.t2, R.id.t2_l, R.id.t2_n, R.id.t2_s }, { R.id.t3, R.id.t3_l, R.id.t3_n, R.id.t3_s } };
    float room = (w - 28 - 8f * (n - 1)) / Math.max(1, n) - 17;
    for (int i = 0; i < 3; i++) {
      v.setViewVisibility(ids[i][0], i < n ? View.VISIBLE : View.GONE);
      if (i >= n) continue;
      JSONObject x = tiles.optJSONObject(i);
      String num = x.optString("n"), late = x.optString("late");
      put(v, ids[i][1], x.optString("label"), 12 * big);
      put(v, ids[i][2], num, 20 * bit);
      float left = room - wide(num, 20 * bit, true) - 6, size = 12.5f * bit;
      if (wide(late, size, false) > left) size = 11;
      if (wide(late, size, false) > left) late = late.split(" ")[0];      // "12 late" becomes a red 12
      put(v, ids[i][3], late, size);
      v.setOnClickPendingIntent(ids[i][0], open(x.optString("go")));
    }
  }

  // ---- the small one, the left side of the medium one, and the low one: everything in one number
  private void numbers(RemoteViews v, int w, int h, boolean small, boolean strip) {
    JSONObject all = day == null ? null : day.optJSONObject("all");
    String n = all == null ? "–" : all.optString("n"), label = all == null ? "" : all.optString("label");
    String late = all != null ? all.optString("late") : !small && !strip ? "" : !connected ? (w < 120 ? t("Connect", "Поврзи") : t("Tap to connect", "Допри за поврзување")) : how == Net.OFF ? t("Switched off", "Исклучен") : t("Not refreshed", "Не е освежен");
    float ds = strip ? 12 : 13 * bit, ls = strip ? 13 : 14 * bit, ns = strip ? 24 : 38, room = small ? w - 28 : 94, beside = 0;
    if (strip) {
      // the late ones stand beside the number here; a narrow one has room for one button, or for none
      float least = wide(n, ns, true) + (late.isEmpty() ? 0 : 8 + wide(late.split(" ")[0], ls, true));
      boolean narrow = w < 236, add = adds() && (!narrow || all != null && least <= w - 28 - 42 - 10);
      if (narrow) v.setViewVisibility(R.id.mic, View.GONE);
      if (!add) v.setViewVisibility(R.id.add, View.GONE);
      if (all == null) n = "";
      room = w - 28 - (!add ? 0 : narrow ? 42 + 10 : 94 + 8);
      beside = late.isEmpty() ? 0 : 8 + wide(late, ls, true);
    }
    if (wide(n, ns, true) + 6 + wide(label, ls, false) + beside > room) label = "";
    if (strip && all != null && wide(n, ns, true) + beside > room) { late = late.split(" ")[0]; beside = 8 + wide(late, ls, true); }     // "12 late" becomes a red 12
    if (!strip) ns = Math.min(ns, (h - 28 - 42 - 1 - tall(ds, true) - tall(ls, true) * (late.isEmpty() ? 0 : wide(late, ls, true) > room ? 2 : 1)) / 1.2f);
    while (ns > 14 && wide(n, ns, true) + beside > room) ns--;
    String date = day == null ? day(c, now.toLocalDate()) : day.optString("dayShort");
    put(v, R.id.day, date, ds);
    v.setViewVisibility(R.id.day, strip && wide(date, ds, true) > room ? View.GONE : View.VISIBLE);      // the numbers matter more
    put(v, R.id.all_n, n, ns);
    put(v, R.id.all_l, label, ls);
    put(v, R.id.all_s, late, ls);
    if (strip) v.setViewPadding(R.id.all_s, n.isEmpty() ? 0 : Math.round(8 * c.getResources().getDisplayMetrics().density), 0, 0, 0);
    v.setViewVisibility(R.id.all_n, n.isEmpty() ? View.GONE : View.VISIBLE);
    v.setViewVisibility(R.id.all_l, label.isEmpty() ? View.GONE : View.VISIBLE);
    v.setViewVisibility(R.id.all_s, late.isEmpty() ? View.GONE : View.VISIBLE);
    v.setOnClickPendingIntent(R.id.numbers, background());
  }

  // ---- the lines. When not all of them have room, they are in a list that moves, and how many they are stands under it
  private void rows(RemoteViews v, int w, int room, boolean moves) {
    JSONArray list = day != null ? day.optJSONArray("list") : on() ? Waiting.rows(c, now.toLocalDate().toString()) : null;
    int have = list == null ? 0 : list.length();
    if (moves) {
      float least = least();
      // as high as it takes for the last one in sight to be cut in half: so it is seen that there are more
      float high = Math.max(least, room / (Math.max(1, (int) (room / least - 0.5f)) + 0.5f));
      LinesService.fill(c, v, this, w, Math.round((high - least) / 2 * c.getResources().getDisplayMetrics().density));
    } else {
      int fit = fit(room), n = Math.min(fit, have);
      v.removeAllViews(R.id.rows);
      for (int i = 0; i < n; i++) v.addView(R.id.rows, row(list.optJSONObject(i), i, w, have >= fit, -1));
      if (n == 0 || day == null && n < fit) v.addView(R.id.rows, note(room - n * 44 < 110));
    }
    // under them: how many there are in the list, and when this was so - in red when it is old, or when the last try failed
    int all = day == null ? 0 : day.optInt("total", have);      // of what is still to be done
    String m = moves ? t(all + " in all", "вкупно " + all) : "", brief = moves ? String.valueOf(all) : "";
    boolean known = answer != null, bad = known && !busy && how != Net.OK, old = bad || known && !busy && at.isBefore(now.minusHours(2));
    String time = !known ? "" : busy ? "…" : at.toLocalDate().equals(now.toLocalDate()) ? clock(at) : day(c, at.toLocalDate()).split(" ")[0] + " " + clock(at);
    String word = !bad ? time : how == Net.NO_SIGNAL ? t("no signal", "нема сигнал") : t("not refreshed", "не е освежен"), why = bad ? word + " · " + time : time;
    String said = time.isEmpty() || busy ? "" : t("Refreshed ", "Освежен ") + time + (bad ? ", " + word : "");
    for (String[] x : new String[][] { { m, why }, { brief, why }, { m, word }, { brief, word }, { m, time }, { brief, time } }) {
      m = x[0]; time = x[1];
      if ((moves ? 18 : 0) + wide(m, 13 * bit, false) + 12 + wide(time, 12 * bit, false) + 28 <= w) break;
    }
    put(v, R.id.more, m, 13 * bit);
    v.setViewVisibility(R.id.more_i, moves ? View.VISIBLE : View.GONE);
    if (moves) v.setOnClickPendingIntent(R.id.more, open("?go=today"));
    put(v, R.id.at, time, 12 * bit);
    put(v, R.id.at_old, time, 12 * bit);
    v.setContentDescription(R.id.at, said);
    v.setContentDescription(R.id.at_old, said);
    v.setViewVisibility(R.id.at, old ? View.GONE : View.VISIBLE);
    v.setViewVisibility(R.id.at_old, old ? View.VISIBLE : View.GONE);
    v.setViewVisibility(R.id.again, on() ? View.VISIBLE : View.GONE);
    v.setOnClickPendingIntent(R.id.again, CentralaWidget.again(c));
    v.setContentDescription(R.id.again_i, t("Refresh", "Освежи"));
  }
  // the height of a line: for a finger, and for its two texts
  private int fit(int room) { return Math.max(1, (int) (room / least())); }
  private float least() { return Math.max(44, tall(14 * big, false) + tall(12 * big, false)); }

  /** the lines for the list that moves; pad: pixels over and under each */
  List<RemoteViews> lines(int w, int pad) {
    JSONArray list = day == null ? new JSONArray() : day.optJSONArray("list");
    List<RemoteViews> l = new ArrayList<>();
    int open = 0;
    for (int i = 0; i < list.length(); i++) {
      JSONObject r = list.optJSONObject(i);
      if (!r.optBoolean("done")) open++;
      l.add(row(r, i, w, false, pad));
    }
    int more = day == null ? 0 : day.optInt("total") - open;      // the server sends so many, and no more
    try { if (more > 0) l.add(row(new JSONObject().put("a", "+ " + more + " " + answer.optString("more")).put("k", "none").put("go", "?go=today"), list.length(), w, false, pad)); } catch (JSONException e) { /* only words go in */ }
    return l;
  }
  // fill: it shares the height with the others. pad: it is one of the list that moves, or -1. There a line is drawn over
  // another that has gone out of sight, so each has to say everything about itself, also what it has not
  private RemoteViews row(JSONObject r, int place, int w, boolean fill, int pad) {
    RemoteViews x = new RemoteViews(c.getPackageName(), fill ? R.layout.row_fill : R.layout.row);
    boolean moves = pad >= 0, tight = w < 175;      // tight: no column for the time, it stands before the second line, so the title has the whole width
    if (moves) x.setViewPadding(R.id.row, 0, pad, 0, pad);
    boolean late = r.optBoolean("late"), ticks = r.has("tick") && !r.has("n"), done = r.optBoolean("done");
    String time = r.optString("t"), s = r.optString("s"), a = r.optString("a");
    CharSequence sub = s;
    if (tight && !time.isEmpty()) {
      SpannableString b = new SpannableString(s.isEmpty() ? time : time + " · " + s);
      if (late) b.setSpan(new ForegroundColorSpan(c.getColor(R.color.danger)), 0, time.length(), 0);
      sub = b;
    }
    show(x, R.id.r_t, !tight && !late);
    show(x, R.id.r_late, !tight && late);
    put(x, late ? R.id.r_late : R.id.r_t, time, 13 * Math.min(bit, 1.08f));
    put(x, R.id.r_a, a, 14 * big);
    put(x, R.id.r_s, sub, 12 * big);
    show(x, R.id.r_a, !done);
    show(x, R.id.r_s, !done && sub.length() > 0);
    show(x, R.id.r_a_done, done);
    show(x, R.id.r_s_done, done);
    show(x, R.id.r_ok, ticks);
    if (ticks) {
      x.setImageViewResource(R.id.r_ok, done ? R.drawable.ic_ticked : R.drawable.ic_tick);
      x.setContentDescription(R.id.r_ok, (done ? t("Undo: ", "Врати: ") : t("Mark as done: ", "Означи како готова: ")) + a);
      if (moves) x.setOnClickFillInIntent(R.id.r_ok, CentralaWidget.ticking(r, day.optString("date"), place)); else x.setOnClickPendingIntent(R.id.r_ok, CentralaWidget.tick(c, r, day.optString("date"), place));
    }
    if (done) {
      SpannableString line = new SpannableString(a);
      line.setSpan(new StrikethroughSpan(), 0, a.length(), 0);
      String how = "";
      // as much of it as there is room for
      for (String y : new String[] { r.optBoolean("waits") && this.how == Net.NO_SIGNAL ? t("Done · not sent yet", "Готово · не е пратено") : t("Done · tap ✓ to undo", "Готово · допри ✓ за враќање"), t("✓ to undo", "✓ за враќање"), t("Done", "Готово") })
        if (wide(how = y, 12 * big, false) <= w - (tight ? 0 : 39) - 13 - 40) break;
      put(x, R.id.r_a_done, line, 14 * big);
      put(x, R.id.r_s_done, how, 12 * big);
    }
    String k = r.optString("k");
    x.setViewVisibility(R.id.r_b, k.equals("none") ? View.INVISIBLE : View.VISIBLE);
    x.setImageViewResource(R.id.r_b, k.equals("elaks") ? R.drawable.bar_elaks : k.equals("apts") ? R.drawable.bar_apts : k.equals("personal") ? R.drawable.bar_personal : R.drawable.bar_work);
    if (moves) x.setOnClickFillInIntent(R.id.row, r.has("n") ? new Intent().putExtra("add", r.optString("n")) : new Intent().putExtra("go", r.optString("go")));
    else x.setOnClickPendingIntent(R.id.row, r.has("n") ? add(r.optString("n")) : open(r.optString("go")));
    return x;
  }
  private RemoteViews note(boolean low) {
    String a, s;
    if (!connected) { a = t("Not connected yet", "Сè уште не е поврзан"); s = t("Tap here to connect it to Centrala.", "Допри тука за да го поврзеш со Централа."); }
    else if (how == Net.OFF) { a = t("Switched off in Centrala", "Исклучен од Централа"); s = t("Tap here to connect it again.", "Допри тука за да го поврзеш пак."); }
    else if (day != null) { a = answer.optString("empty"); s = day.optString("tomorrow"); }
    else {
      a = answer == null ? t("Nothing from Centrala yet", "Сè уште ништо од Централа") : t("Last refreshed ", "Последно освежен ") + day(c, at.toLocalDate()) + ", " + clock(at);
      s = busy ? "…" : how == Net.NOT_READY ? t("Centrala needs its database update (0016) first.", "На Централа прво ѝ треба ажурирање на базата (0016).") : how == Net.NO_SIGNAL ? t("No signal. Tap ↻ to try again.", "Нема сигнал. Допри ↻ за пак.") : t("Tap ↻ to refresh.", "Допри ↻ за освежување.");
    }
    RemoteViews x = new RemoteViews(c.getPackageName(), R.layout.note);
    put(x, R.id.note_a, a, low ? 14 : 15 * bit);
    put(x, R.id.note_s, s, low ? 12.5f : 13 * bit);
    if (s.isEmpty()) x.setViewVisibility(R.id.note_s, View.GONE);
    x.setOnClickPendingIntent(R.id.note, background());
    return x;
  }
}
