package mk.centrala.widget;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.BitmapDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import org.json.JSONException;
import org.json.JSONObject;

/** The app's one page. Centrala opens it with a key; from here the widget goes on the home screen. */
public class MainActivity extends Activity {
  private String waiting = "";                   // a key handed over that could not be tried yet
  private String state, sub;                     // what a step has just said; null: say how things are
  private boolean busy;
  private int asked = -1;                        // how many widgets there were when the phone was asked to add one

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    setContentView(R.layout.main);
    String[] said = (String[]) getLastNonConfigurationInstance();
    if (said != null) { state = said[0]; sub = said[1]; }
    waiting = b == null ? "" : b.getString("waiting", "");
    if (b == null) take(getIntent());
    else if (!waiting.isEmpty()) connect();      // turned sideways in the middle of it: it carries on
    show();
  }
  // the phone was turned, or went dark: the page is made anew, and goes on saying what it said
  @Override public Object onRetainNonConfigurationInstance() { return busy ? null : new String[] { state, sub }; }
  // come back to later: how things are now, not what was said then
  @Override protected void onRestart() { super.onRestart(); if (!busy && waiting.isEmpty()) state = null; }
  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); take(i); }
  @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); b.putString("waiting", waiting); }
  @Override protected void onResume() { super.onResume(); show(); }      // perhaps back from adding the widget

  private String t(String en, String mk) { return Say.t(this, en, mk); }

  // centrala-widget://connect?k=<key>&l=<language>; centrala-widget://show only opens the page
  private void take(Intent i) {
    Uri u = i == null || !Intent.ACTION_VIEW.equals(i.getAction()) ? null : i.getData();
    if (u == null || !"centrala-widget".equals(u.getScheme()) || !"connect".equals(u.getHost())) return;
    String k = u.getQueryParameter("k");
    Store.lang(this, u.getQueryParameter("l"));
    if (k == null || !k.matches("[A-Za-z0-9_-]{43}")) { say(t("This link is not complete", "Оваа врска не е целосна"), again()); return; }
    waiting = k;
    connect();
  }
  private String again() { return t("Tap Connect in Centrala again: Settings → Widget.", "Допри Поврзи во Централа пак: Поставки → Виџет."); }

  private void connect() {
    if (busy) return;
    busy = true;
    say(t("Connecting…", "Се поврзува…"), "");
    String key = waiting, old = Store.key(this);
    new Thread(() -> {
      Net r = Net.ask(key);
      // A link can come from anywhere. Before this phone shows another person's day, it asks - unless the old key is at an end.
      Net was = r.how != Net.OK || old.isEmpty() || old.equals(key) ? null : Net.ask(old);
      boolean other = was != null && was.how == Net.OK && !who(parse(was.body)).equals(who(parse(r.body)));
      runOnUiThread(() -> {
        busy = false;
        if (isDestroyed()) return;
        if (key.equals(waiting)) answered(key, r, other); else connect();      // Connect was tapped again meanwhile: that key counts
      });
    }).start();
  }
  private void answered(String key, Net r, boolean other) {
    if (r.how == Net.OK && other) {
      String was = who(Store.answer(this)), is = who(parse(r.body));
      new AlertDialog.Builder(this).setTitle(t("Change who it is for?", "Да се смени за кого е?"))
          .setMessage(t("This widget shows the day of " + was + ". From now on it would show the day of " + is + ".", "Виџетот го покажува денот на " + was + ". Отсега би го покажувал денот на " + is + "."))
          .setPositiveButton(t("Change", "Смени"), (d, n) -> keep(key, r))
          .setNegativeButton(t("Leave it", "Остави"), (d, n) -> { waiting = ""; Net.leave(key); say(null, null); })
          .setOnCancelListener((d) -> { waiting = ""; Net.leave(key); say(null, null); }).show();
    } else if (r.how == Net.OK) keep(key, r);
    else if (r.how == Net.OFF) { waiting = ""; say(t("This link no longer works", "Оваа врска повеќе не важи"), again()); }
    else trouble(r.how);
  }
  private void keep(String key, Net r) {
    String old = Store.key(this);
    if (!old.isEmpty() && !old.equals(key)) Net.leave(old);
    waiting = "";
    Store.connected(this, key, r.body);
    CentralaWidget.draw(this, false);
    say(null, null);
  }
  private void trouble(int how) {
    if (how == Net.NO_SIGNAL) say(t("No signal", "Нема сигнал"), t("Try again when the phone is online.", "Обиди се пак кога телефонот ќе има интернет."));
    else if (how == Net.NOT_READY) say(t("Centrala is not ready for the widget yet", "Централа сè уште не е подготвена за виџетот"), t("Its database update (0016) has to be run first.", "Прво треба да се пушти ажурирањето на базата (0016)."));
    else say(t("It did not work", "Не успеа"), t("Try again in a minute.", "Обиди се пак за една минута."));
  }
  private static JSONObject parse(String s) { try { return new JSONObject(s); } catch (JSONException e) { return null; } }
  private String who(JSONObject a) { String w = a == null ? "" : a.optString("who"); return w.isEmpty() ? t("another person", "друго лице") : w; }

  private void say(String state, String sub) { this.state = state; this.sub = sub; show(); }

  private void show() {
    boolean has = !Store.key(this).isEmpty(), off = Store.how(this) == Net.OFF, on = has && !off;
    AppWidgetManager m = getSystemService(AppWidgetManager.class);
    int placed = CentralaWidget.placed(this);
    String a = state, s = sub, hint = "";
    if (a == null) {
      if (on) {
        LocalDateTime at = LocalDateTime.ofInstant(Instant.ofEpochMilli(Store.at(this)), ZoneId.systemDefault());
        a = t("Connected ✓", "Поврзан ✓");
        s = (placed > 0 ? t("The widget is on your home screen. ", "Виџетот е на почетниот екран. ") : "")
            + t("Refreshed ", "Освежен ") + (at.toLocalDate().equals(LocalDate.now()) ? t("today at ", "денес во ") : Render.day(this, at.toLocalDate()) + ", ") + Render.clock(at) + ".";
      } else {
        a = off ? t("Switched off in Centrala", "Исклучен од Централа") : t("Not connected yet", "Сè уште не е поврзан");
        s = t("Open Centrala on this phone, then Settings → Widget → Connect.", "Отвори ја Централа на телефонов, па Поставки → Виџет → Поврзи.");
      }
    }
    boolean retry = !waiting.isEmpty() && !busy, calm = on && !busy && !retry, add = calm && state == null, can = m.isRequestPinAppWidgetSupported();
    // not every phone can be asked to add it, and some do not answer
    if (add && !can) hint = t("Hold a finger on an empty spot of the home screen → Widgets → Centrala.", "Држи прст на празно место на почетниот екран → Виџети → Centrala.");
    else if (add && asked == placed) hint = t("Or by hand: hold a finger on an empty spot of the home screen → Widgets → Centrala.", "Или рачно: држи прст на празно место на почетниот екран → Виџети → Centrala.");
    text(R.id.title, t("Centrala widget", "Виџет за Централа"));
    text(R.id.state, a);
    text(R.id.sub, s);
    button(R.id.main, retry ? t("Try again", "Обиди се пак") : "", (v) -> connect());
    text(R.id.pick, !add || !can ? "" : placed > 0 ? t("Add one more", "Додај уште еден") : t("Add the widget", "Додај го виџетот"));
    findViewById(R.id.sizes).setVisibility(add && can ? View.VISIBLE : View.GONE);
    if (add && can) {
      size(R.id.small, Size.SMALL, t("Small", "Мал"), placed);
      size(R.id.medium, Size.MEDIUM, t("Medium", "Среден"), placed);
      size(R.id.big, Size.BIG, t("Big", "Голем"), placed);
    }
    text(R.id.hint, hint);
    button(R.id.again, calm ? t("Refresh now", "Освежи сега") : "", (v) -> refresh());
    button(R.id.centrala, Store.app(this).isEmpty() || busy ? "" : t("Open Centrala", "Отвори ја Централа"), (v) -> OpenActivity.centrala(this, has && !off ? "" : "?go=widget"));
    button(R.id.leave, has && !busy && !retry ? t("Disconnect", "Прекини врска") : "", (v) -> leave());
  }
  private void text(int id, String s) { TextView v = findViewById(id); v.setText(s); v.setVisibility(s == null || s.isEmpty() ? View.GONE : View.VISIBLE); }
  private void button(int id, String s, View.OnClickListener l) { Button b = findViewById(id); b.setText(s); b.setVisibility(s.isEmpty() ? View.GONE : View.VISIBLE); b.setOnClickListener(l); }

  // one of the three to choose from, and what happens when it is tapped: the phone asks with its own window
  private void size(int id, Size s, String name, int placed) {
    Button b = findViewById(id);
    Configuration c = getResources().getConfiguration();
    b.setText(name);
    b.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 15 * Math.max(1, Math.min(c.fontScale, 1.3f)));     // three beside each other: no room for more
    float by = Math.max(0.1f, Math.min(0.25f, ((c.screenWidthDp - 48 - 16) / 3f - 12) / Size.BIG.w));       // as big as a tile has room for
    b.setCompoundDrawablesWithIntrinsicBounds(null, new BitmapDrawable(getResources(), small(s, by)), null, null);
    b.setOnClickListener((v) -> {
      Bundle x = new Bundle();
      x.putParcelable(AppWidgetManager.EXTRA_APPWIDGET_PREVIEW, new Render(this, false).size(Math.min(s.w, 276), s.h));
      getSystemService(AppWidgetManager.class).requestPinAppWidget(new ComponentName(this, s.widget), x, CentralaWidget.again(this));
      asked = placed;
      v.postDelayed(this::show, 1500);
    });
  }
  // the day as this size shows it, made small; all three on one scale, each in the middle of as much room as the big one needs
  private Bitmap small(Size s, float by) {
    float k = getResources().getDisplayMetrics().density;
    int w = Math.round(s.w * k), h = Math.round(s.h * k);
    FrameLayout in = new FrameLayout(this);
    in.addView(new Render(this, false).size(s.w, s.h).apply(this, in), new FrameLayout.LayoutParams(-1, -1));
    in.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY));
    in.layout(0, 0, w, h);
    Bitmap b = Bitmap.createBitmap(Math.round(Size.BIG.w * k * by), Math.round(Size.BIG.h * k * by), Bitmap.Config.ARGB_8888);
    b.setDensity(getResources().getDisplayMetrics().densityDpi);
    Canvas on = new Canvas(b);
    on.translate((b.getWidth() - w * by) / 2, (b.getHeight() - h * by) / 2);
    on.scale(by, by);
    in.draw(on);
    return b;
  }
  private void refresh() {
    busy = true;
    say(t("Refreshing…", "Се освежува…"), "");
    new Thread(() -> {
      int how = CentralaWidget.refresh(getApplicationContext());
      runOnUiThread(() -> { busy = false; if (isDestroyed()) return; if (how == Net.OK || how == Net.OFF) say(null, null); else trouble(how); });
    }).start();
  }
  private void leave() {
    new AlertDialog.Builder(this).setMessage(t("Disconnect this phone? The widget will show nothing until you connect it again.", "Да се прекине врската? Виџетот нема да покажува ништо додека не го поврзеш пак."))
        .setPositiveButton(t("Disconnect", "Прекини врска"), (d, n) -> {
          String key = Store.key(this);
          Store.forget(this);
          CentralaWidget.draw(this, false);
          Net.leave(key);
          say(null, null);
        }).setNegativeButton(t("Cancel", "Откажи"), null).show();
  }
}
