package mk.centrala.widget;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.BitmapDrawable;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Locale;
import org.json.JSONException;
import org.json.JSONObject;

/** The app's one page. Centrala opens it with a key; from here the widget goes on the home screen, and the alarm is tried. */
public class MainActivity extends Activity {
  private static final String NOTIFY = "android.permission.POST_NOTIFICATIONS";
  private String waiting = "";                   // a key handed over that could not be tried yet
  private String state, sub;                     // what a step has just said; null: say how things are
  private boolean busy;
  private boolean alarm, test;                   // the page is about the alarm; and it is to be tried, or is being tried
  private long since;                            // when the phone was asked to allow notifications
  private int asked = -1;                        // how many widgets there were when the phone was asked to add one

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    setContentView(R.layout.main);
    String[] said = (String[]) getLastNonConfigurationInstance();
    if (said != null) { state = said[0]; sub = said[1]; }
    waiting = b == null ? "" : b.getString("waiting", "");
    alarm = b != null && b.getBoolean("alarm");
    if (b == null) take(getIntent());
    else if (!waiting.isEmpty()) connect();      // turned sideways in the middle of it: it carries on
    show();
  }
  // the phone was turned, or went dark: the page is made anew, and goes on saying what it said
  @Override public Object onRetainNonConfigurationInstance() { return busy ? null : new String[] { state, sub }; }
  // come back to later: how things are now, not what was said then
  @Override protected void onRestart() { super.onRestart(); if (!busy && waiting.isEmpty()) state = null; test = false; }
  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); take(i); }
  @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); b.putString("waiting", waiting); b.putBoolean("alarm", alarm); }
  @Override protected void onResume() { super.onResume(); show(); }      // perhaps back from adding the widget

  private String t(String en, String mk) { return Say.t(this, en, mk); }

  // centrala-widget://connect?k=<key>&l=<language>; alarm and try are about the alarm; show only opens the page
  private void take(Intent i) {
    Uri u = i == null || !Intent.ACTION_VIEW.equals(i.getAction()) ? null : i.getData();
    String what = u == null || !"centrala-widget".equals(u.getScheme()) ? "" : String.valueOf(u.getHost());
    alarm = (what.equals("alarm") || what.equals("try")) && !Store.key(this).isEmpty();
    if (alarm) alarm(what.equals("try"));
    if (!what.equals("connect")) return;
    String k = u.getQueryParameter("k");
    Store.lang(this, u.getQueryParameter("l"));
    if (k == null || !k.matches("[A-Za-z0-9_-]{43}")) { say(t("This link is not complete", "Оваа врска не е целосна"), again()); return; }
    waiting = k;
    connect();
  }
  private String again() { return t("Tap Connect in Centrala again: Settings → Widget and alarm.", "Допри Поврзи во Централа пак: Поставки → Виџет и аларм."); }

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
          .setMessage(t("This widget shows the day of " + was + ". From now on it would show the day of " + is + ".", "Виџетот го покажува денот на " + was + ". Отсега би го покажувал денот на " + is + ".") + unsent())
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
    Waiting.only(this, who(parse(r.body)));
    Ticks.only(this, who(parse(r.body)));
    Ring.take(this, Store.answer(this));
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

  private String unsent() {
    int n = Waiting.count(this);
    return (n == 0 ? "" : " " + (n == 1 ? t("One task added here is not sent yet and will be lost.", "Една задача додадена тука уште не е пратена и ќе се изгуби.")
        : t(n + " tasks added here are not sent yet and will be lost.", n + " задачи додадени тука уште не се пратени и ќе се изгубат.")))
        + (Ticks.any(this) ? " " + t("What was ticked here is not sent yet and will be lost.", "Штиклираното тука уште не е пратено и ќе се изгуби.") : "");
  }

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
        s = t("Open Centrala on this phone, then Settings → Widget and alarm → Connect.", "Отвори ја Централа на телефонов, па Поставки → Виџет и аларм → Поврзи.");
      }
    }
    boolean retry = !waiting.isEmpty() && !busy, calm = on && !busy && !retry, add = calm && !alarm && state == null, can = m.isRequestPinAppWidgetSupported();
    boolean rings = Ring.on(this);
    int no = rings ? blocked() : 0;
    Ring.Item next = rings ? Ring.soonest(this) : null;
    String then = next == null ? t("Nothing rings today and tomorrow.", "Денес и утре нема што да ѕвони.") : t("Next: ", "Следно: ") + Ring.when(this, next.next) + ", " + next.what + ".";
    // not every phone can be asked to add it, and some do not answer
    if (add && !can) hint = t("Hold a finger on an empty spot of the home screen → Widgets → Centrala.", "Држи прст на празно место на почетниот екран → Виџети → Centrala.");
    else if (add && asked == placed) hint = t("Or by hand: hold a finger on an empty spot of the home screen → Widgets → Centrala.", "Или рачно: држи прст на празно место на почетниот екран → Виџети → Centrala.");
    boolean about = alarm && calm && state == null;
    if (about) {
      a = !rings ? t("It is off", "Исклучен е") : test ? t("It rings in 10 seconds", "Ќе заѕвони за 10 секунди") : no > 0 ? t("One more step", "Уште еден чекор") : t("It is on ✓", "Вклучен е ✓");
      s = !rings ? t("You turn it on in Centrala: Settings → Widget and alarm.", "Се вклучува во Централа: Поставки → Виџет и аларм.")
          : test ? t("Lock the phone now to see it on the whole screen. While the phone is in use it is a banner at the top.", "Заклучи го телефонот сега за да го видиш на цел екран. Додека се користи телефонот, тоа е лента најгоре.")
          : no > 0 ? step(no) : then;
      hint = !rings || test ? "" : maker();
    }
    text(R.id.title, alarm ? t("Whole-screen alarm", "Аларм на цел екран") : t("Centrala widget", "Виџет за Централа"));
    text(R.id.state, a);
    text(R.id.sub, s);
    if (about) button(R.id.main, !rings || test ? "" : no > 0 ? allow(no) : t("Try it now", "Пробај сега"), (v) -> { if (no > 0) fix(no); else ring(); });
    else button(R.id.main, retry ? t("Try again", "Обиди се пак") : "", (v) -> connect());
    text(R.id.pick, !add || !can ? "" : placed > 0 ? t("Add one more", "Додај уште еден") : t("Add the widget", "Додај го виџетот"));
    findViewById(R.id.sizes).setVisibility(add && can ? View.VISIBLE : View.GONE);
    if (add && can) {
      size(R.id.small, Size.SMALL, t("Small", "Мал"), placed);
      size(R.id.medium, Size.MEDIUM, t("Medium", "Среден"), placed);
      size(R.id.big, Size.BIG, t("Big", "Голем"), placed);
    }
    text(R.id.hint, hint);
    text(R.id.alarm, add ? t("Whole-screen alarm", "Аларм на цел екран") : "");
    text(R.id.alarm_state, !add ? "" : !rings ? t("It rings for tasks with a reminder and for jobs, also on silent. It is off.", "Ѕвони за задачи со потсетник и за работи, и кога телефонот е тивок. Исклучен е.")
        : t("It is on ✓", "Вклучен е ✓") + " " + (no > 0 ? t("One more step is needed.", "Потребен е уште еден чекор.") : then));
    button(R.id.alarm_go, !add || !rings && Store.app(this).isEmpty() ? "" : !rings ? t("Turn it on", "Вклучи го") : no > 0 ? t("Do it now", "Среди го сега") : t("Try it now", "Пробај сега"), (v) -> {
      if (!rings) { OpenActivity.centrala(this, "?go=widget"); return; }
      alarm = true;
      if (no == 0) ring(); else show();
      findViewById(R.id.page).scrollTo(0, 0);
    });
    if (about) button(R.id.again, hint.isEmpty() ? "" : t("This app's settings", "Поставки за апликацијава"), (v) -> settings(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null))));
    else button(R.id.again, calm && !alarm ? t("Refresh now", "Освежи сега") : "", (v) -> refresh());
    button(R.id.centrala, Store.app(this).isEmpty() || busy ? "" : alarm && rings ? t("Choose what rings", "Избери што да ѕвони") : t("Open Centrala", "Отвори ја Централа"), (v) -> OpenActivity.centrala(this, on && !alarm ? "" : "?go=widget"));
    button(R.id.leave, has && !busy && !retry && !alarm ? t("Disconnect", "Прекини врска") : "", (v) -> leave());
  }

  // ---- the alarm. Centrala opened this page for it: what rings is asked first, then what the phone has to allow
  private void alarm(boolean now) {
    busy = true;
    say(t("One moment…", "Момент…"), "");
    new Thread(() -> {
      int how = CentralaWidget.refresh(getApplicationContext(), CentralaWidget.By.HAND);
      runOnUiThread(() -> {
        busy = false;
        if (isDestroyed()) return;
        say(null, null);
        if (!Ring.on(this)) { if (how != Net.OK && how != Net.OFF) { alarm = false; trouble(how); } return; }
        test = now;
        int no = blocked();
        if (no == 1) fix(no); else if (now && no == 0) ring(); else test = false;
        show();
      });
    }).start();
  }
  private void ring() {
    Ring.test(this);
    test = true;
    show();
    findViewById(R.id.main).postDelayed(() -> { test = false; if (!isDestroyed()) show(); }, 11_000);
  }
  /** the first thing the phone does not let it do; 0: nothing is in its way */
  private int blocked() {
    NotificationManager m = getSystemService(NotificationManager.class);
    if (!m.areNotificationsEnabled()) return 1;
    if (m.getNotificationChannel(Banner.channel(this, true)).getImportance() < NotificationManager.IMPORTANCE_HIGH) return 2;
    return !Newer.whole(this) ? 3 : !Newer.exact(this) ? 4 : getSystemService(AudioManager.class).getStreamVolume(AudioManager.STREAM_ALARM) == 0 ? 5 : 0;
  }
  private String step(int no) {
    switch (no) {
      case 1: return t("Allow notifications, or there is nothing to see when it rings.", "Дозволи известувања, инаку нема да се гледа ништо кога ќе заѕвони.");
      case 2: return t("The phone keeps it small. In its settings let “Alarm” pop up on the screen.", "Телефонот го покажува мал. Во поставките дозволи „Аларм“ да се појави на екранот.");
      case 3: return t("Allow the whole screen, or a locked phone shows only a notification.", "Дозволи цел екран, инаку заклучен телефон покажува само известување.");
      case 4: return t("Allow “Alarms & reminders”, or it comes late and without a sound.", "Дозволи „Аларми и потсетници“, инаку доаѓа подоцна и без звук.");
      default: return t("The alarm volume of this phone is at zero, so it only shakes. Turn it up.", "Јачината за аларми на телефонов е на нула, па само вибрира. Засили ја.");
    }
  }
  private String allow(int no) { return no == 2 || no == 5 ? t("Open the phone's settings", "Отвори ги поставките") : t("Allow", "Дозволи"); }
  private void fix(int no) {
    if (no == 1 && Build.VERSION.SDK_INT >= 33) { since = SystemClock.elapsedRealtime(); requestPermissions(new String[] { NOTIFY }, 1); return; }
    settings(no == 1 ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())
        : no == 2 ? new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, Banner.LOUD)
        : no == 5 ? new Intent(Settings.ACTION_SOUND_SETTINGS)
        : new Intent(no == 3 ? "android.settings.MANAGE_APP_USE_FULL_SCREEN_INTENT" : "android.settings.REQUEST_SCHEDULE_EXACT_ALARM", Uri.fromParts("package", getPackageName(), null)));
  }
  private void settings(Intent i) {
    try { startActivity(i); } catch (ActivityNotFoundException | SecurityException e) { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null))); }
  }
  @Override public void onRequestPermissionsResult(int code, String[] what, int[] how) {
    super.onRequestPermissionsResult(code, what, how);
    boolean yes = how.length > 0 && how[0] == PackageManager.PERMISSION_GRANTED;
    // refused twice before, the phone answers no by itself, at once and without asking: then only its settings help
    if (!yes && SystemClock.elapsedRealtime() - since < 400) settings(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
    if (yes && test && blocked() == 0) ring(); else { test = false; show(); }
  }
  // Some makers stop apps to spare the battery, each with a setting of its own against it. No app can ask how it
  // stands, so it is only said. Where: dontkillmyapp.com, and Samsung's own pages
  private String maker() {
    String m = (Build.MANUFACTURER + " " + Build.BRAND).toLowerCase(Locale.ROOT), us = getString(R.string.app);
    if (m.contains("samsung")) return t("Samsung puts apps to sleep. So that it always rings: Settings → Battery → Background usage limits → Never sleeping apps → add “" + us + "”.",
        "Samsung ги „заспива“ апликациите. За секогаш да ѕвони: Поставки → Батерија → Background usage limits → Never sleeping apps (апликации што никогаш не спијат) → додај „" + us + "“.");
    if (m.contains("xiaomi") || m.contains("redmi") || m.contains("poco")) return t("Xiaomi stops apps by itself. So that it always rings, in this app's settings turn on “Autostart”, set the battery to “No restrictions”, and under “Other permissions” let it show on the lock screen.",
        "Xiaomi сам ги запира апликациите. За секогаш да ѕвони, во поставките за апликацијава вклучи „Autostart“, за батерија избери „No restrictions“, и под „Other permissions“ дозволи приказ на заклучен екран.");
    if (m.contains("huawei") || m.contains("honor")) return t("This phone stops apps by itself. So that it always rings: Settings → Battery → App launch → “" + us + "” → Manage manually, with all three switched on.",
        "Телефонов сам ги запира апликациите. За секогаш да ѕвони: Поставки → Батерија → App launch → „" + us + "“ → Manage manually, со сите три вклучени.");
    return "";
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
      int how = CentralaWidget.refresh(getApplicationContext(), CentralaWidget.By.HAND);
      runOnUiThread(() -> { busy = false; if (isDestroyed()) return; if (how == Net.OK || how == Net.OFF) say(null, null); else trouble(how); });
    }).start();
  }
  private void leave() {
    new AlertDialog.Builder(this).setMessage((Ring.on(this)
            ? t("Disconnect this phone? The widget will show nothing, and the alarm will not ring, until you connect it again.", "Да се прекине врската? Виџетот нема да покажува ништо и алармот нема да ѕвони додека не го поврзеш пак.")
            : t("Disconnect this phone? The widget will show nothing until you connect it again.", "Да се прекине врската? Виџетот нема да покажува ништо додека не го поврзеш пак.")) + unsent())
        .setPositiveButton(t("Disconnect", "Прекини врска"), (d, n) -> {
          String key = Store.key(this);
          Store.forget(this);
          Ticks.forget(this);
          Ring.take(this, null);
          CentralaWidget.draw(this, false);
          Net.leave(key);
          say(null, null);
        }).setNegativeButton(t("Cancel", "Откажи"), null).show();
  }
}
