package mk.centrala.widget;

import android.Manifest;
import android.app.Activity;
import android.app.DatePickerDialog;
import android.app.TimePickerDialog;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Paint;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.speech.RecognizerIntent;
import android.text.Editable;
import android.text.InputFilter;
import android.text.InputType;
import android.text.Spanned;
import android.text.TextWatcher;
import android.text.style.BackgroundColorSpan;
import android.text.style.ForegroundColorSpan;
import android.text.style.StrikethroughSpan;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.TextView;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The small window over the home screen, for the widget's + and its microphone: a task is written or said, with its day,
 * hour and area, and added. Centrala is not opened. After that the window says so for a moment, with a way back, and goes.
 */
public class AddActivity extends Activity implements Ear.Told {
  private static final String MIC = Manifest.permission.RECORD_AUDIO;
  private static final int STAYS = 5000, DRAFT = 120_000;      // how long it says that it is added; how long an unfinished text is kept when the phone is put to another use

  private final Handler h = new Handler(Looper.getMainLooper());
  private final Runnable leave = this::leave;
  private final Map<String, String> areas = new LinkedHashMap<>();      // where this person's tasks can go: its name in Centrala, and for the eyes
  private final List<Object> marks = new ArrayList<>();
  private Ear ear;
  private EditText text;
  private View panel, write, saved;
  private ImageView mic;
  private Wave wave;
  private TextView title, lang, hint, allow, today, tomorrow, other, hour, star;
  private final Map<String, TextView> places = new LinkedHashMap<>();

  private Words.Hand hand = new Words.Hand();
  private Words words;
  private String before = "", note = "", head = "";      // the text from before the microphone; what there is to say; and what stands above, when it is not “New task”
  private boolean heard, ready, quiet, keys;             // from the microphone; it listens now; the text is set from here; the keyboard is to come with the window
  private boolean away, allowing, deaf;                  // the phone shows something else for this window; its question was asked for with “Allow the microphone”; it has no window that listens
  private long asked, left, gone;                        // when it was asked; since when the window is not on the screen, and how long it was not
  private JSONObject task;                               // it is added: this one
  private boolean trying, stays;                         // it is being sent now; opened from the widget, so it does not go by itself
  private int went;                                      // how that ended (Net)

  // the phone's own windows for the day and the hour speak Centrala's language as well
  @Override protected void attachBaseContext(Context c) {
    super.attachBaseContext(c);
    Configuration x = new Configuration();
    x.fontScale = 0;                                     // as the phone has it
    x.setLocale(new Locale(Say.mk(c) ? "mk" : "en"));
    applyOverrideConfiguration(x);
  }
  private String t(String en, String mk) { return Say.t(this, en, mk); }

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    overridePendingTransition(0, 0);
    getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE | (b == null && "task".equals(what(getIntent())) ? WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE : WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN));
    setContentView(R.layout.add);
    panel = findViewById(R.id.panel); write = findViewById(R.id.write); saved = findViewById(R.id.saved);
    text = findViewById(R.id.text); mic = findViewById(R.id.mic); wave = findViewById(R.id.wave);
    title = findViewById(R.id.title); lang = findViewById(R.id.lang); hint = findViewById(R.id.hint); allow = findViewById(R.id.allow);

    // it is above the keyboard, and above the phone's own buttons
    View out = findViewById(R.id.out);
    getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    out.setOnApplyWindowInsetsListener((v, i) -> {
      v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom());
      v.post(this::fit);
      return i.consumeSystemWindowInsets();
    });
    View.OnLayoutChangeListener fit = (v, l, top, r, bottom, ol, ot, or, ob) -> { if (bottom - top != ob - ot || r - l != or - ol) v.post(this::fit); };
    out.addOnLayoutChangeListener(fit);
    findViewById(R.id.inner).addOnLayoutChangeListener(fit);
    out.setOnClickListener((v) -> { if (task != null || text.getText().toString().trim().isEmpty()) leave(); });      // beside it; but what is written is not lost by a slip of the finger

    // as many lines as it needs, and still Enter adds the task
    text.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES | InputType.TYPE_TEXT_FLAG_AUTO_CORRECT);
    text.setHorizontallyScrolling(false);
    text.setMaxLines(4);
    text.setFilters(new InputFilter[] { new InputFilter.LengthFilter(500) });
    text.setOnEditorActionListener((v, id, e) -> {
      if (id != EditorInfo.IME_ACTION_DONE && (e == null || e.getAction() != android.view.KeyEvent.ACTION_DOWN)) return e != null;
      add();
      return true;
    });
    text.addTextChangedListener(new TextWatcher() {
      @Override public void beforeTextChanged(CharSequence s, int a, int n, int m) { }
      @Override public void onTextChanged(CharSequence s, int a, int n, int m) { }
      @Override public void afterTextChanged(Editable s) { if (quiet) return; if (ear.on()) { ear.cancel(); over(Ear.HEARD); } note = ""; read(); }
    });
    text.setOnFocusChangeListener((v, has) -> { if (has && ear.on()) ear.stop(); });      // the person goes on by hand
    mic.setOnClickListener((v) -> { if (ear.on()) ear.stop(); else listen(); });
    lang.setTextSize(TypedValue.COMPLEX_UNIT_PX, Math.min(lang.getTextSize(), 15 * k()));      // with very large letters there has to be room for what is beside it
    lang.setOnClickListener((v) -> { Store.ear(this, mkEar() ? "en-US" : "mk-MK"); set(before); listen(); });
    allow.setOnClickListener((v) -> { allowing = true; listen(); });
    allow.setPaintFlags(allow.getPaintFlags() | Paint.UNDERLINE_TEXT_FLAG);
    findViewById(R.id.close).setOnClickListener((v) -> leave());
    findViewById(R.id.add).setOnClickListener((v) -> add());
    TextView back = findViewById(R.id.back);
    back.setOnClickListener((v) -> back());
    back.setPaintFlags(back.getPaintFlags() | Paint.UNDERLINE_TEXT_FLAG);

    ear = new Ear(this, this);
    words();
    chips();
    if (b == null) open(getIntent());
    else {                                               // the phone had to close it, and opens it again as it was
      hand.day = day(b.getString("day")); hand.time = b.getString("time"); hand.area = b.getString("area");
      if (b.containsKey("star")) hand.star = b.getBoolean("star");
      heard = b.getBoolean("heard");
      set(b.getString("text", ""));
      if (b.containsKey("task")) leave(); else show();
    }
    panel.setAlpha(0);
    panel.setTranslationY(60 * k());
    panel.animate().alpha(1).translationY(0).setDuration(170);
  }
  private static LocalDate day(String s) { return s == null || s.isEmpty() ? null : LocalDate.parse(s); }
  @Override protected void onSaveInstanceState(Bundle b) {
    super.onSaveInstanceState(b);
    b.putString("text", text.getText().toString());
    b.putString("day", hand.day == null ? null : hand.day.toString());
    b.putString("time", hand.time);
    b.putString("area", hand.area);
    if (hand.star != null) b.putBoolean("star", hand.star);
    b.putBoolean("heard", heard);
    if (task != null) b.putBoolean("task", true);
  }

  // ---- opened: with + (add:task), with the microphone (add:voice), or for a task that waits to be sent (add:<its number>)
  private static String what(Intent i) { return i == null || i.getData() == null ? "" : String.valueOf(i.getData().getSchemeSpecificPart()); }
  @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); open(i); }
  private void open(Intent i) {
    String what = what(i);
    h.removeCallbacks(leave);
    ear.cancel();
    ready = false;
    // the phone was needed for something else in the middle of it: what was written is still there, for a little while
    boolean goesOn = task == null && !text.getText().toString().trim().isEmpty() && (left == 0 ? gone : SystemClock.elapsedRealtime() - left) < DRAFT;
    if (!goesOn) { hand = new Words.Hand(); heard = false; set(""); }
    task = null;
    note = head = "";
    JSONObject w = Waiting.find(this, what);
    if (w != null) { again(w); task = w; stays = true; send(); show(); return; }
    if (!what.equals("voice") && !what.equals("task")) { OpenActivity.to(this, "?go=today"); leave(); return; }      // sent in the meantime
    read();
    if (what.equals("voice")) h.post(this::listen); else keyboard(true);      // the microphone is only for a window that is on the screen
  }
  /** the window as it was when this one was added */
  private void again(JSONObject w) {
    hand = new Words.Hand();
    hand.day = day(w.optString("day"));
    hand.time = w.optString("time");
    hand.area = areas.containsKey(w.optString("ctx")) ? w.optString("ctx") : null;
    hand.star = w.optBoolean("star");
    set(w.optString("title"));
  }
  @Override protected void onStart() { super.onStart(); gone = left == 0 ? 0 : SystemClock.elapsedRealtime() - left; left = 0; }
  @Override protected void onStop() {
    super.onStop();
    left = SystemClock.elapsedRealtime();
    if (ear.on()) ear.stop();
    if (!isChangingConfigurations() && !away && (task != null || text.getText().toString().trim().isEmpty())) finishAndRemoveTask();
  }
  @Override protected void onDestroy() { h.removeCallbacksAndMessages(null); ear.cancel(); super.onDestroy(); }
  @Override public void onBackPressed() { leave(); }
  private void leave() {
    h.removeCallbacks(leave);
    ear.cancel();
    keyboard(false);
    panel.animate().alpha(0).translationY(60 * k()).setDuration(120).withEndAction(() -> { finishAndRemoveTask(); overridePendingTransition(0, 0); });
  }
  private float k() { return getResources().getDisplayMetrics().density; }

  // ---- what it says
  private LocalDate day() { return words.day == null ? LocalDate.now() : words.day; }
  private String area() { return hand.area != null ? hand.area : words.area != null ? words.area : areas.isEmpty() ? "" : areas.keySet().iterator().next(); }
  private void words() {
    areas.clear();
    JSONObject a = Store.answer(this);
    JSONArray l = a == null ? null : a.optJSONArray("add");
    for (int i = 0; l != null && i < l.length(); i++) { JSONObject x = l.optJSONObject(i); if (x != null) areas.put(x.optString("k"), x.optString("n")); }
    words = new Words("", LocalDateTime.now(), false, hand, null);
  }
  private void set(String s) { quiet = true; text.setText(s); text.setSelection(text.length()); quiet = false; read(); }
  private void read() {
    words = new Words(text.getText().toString(), LocalDateTime.now(), heard, hand, areas.isEmpty() ? null : areas.keySet());
    Editable e = text.getText();
    for (Object m : marks) e.removeSpan(m);
    marks.clear();
    // what was understood is marked: it is not a part of the task's name any more. Crossed out: it was chosen otherwise
    for (int[] r : words.used) mark(e, r, new BackgroundColorSpan((getColor(R.color.amber) & 0xFFFFFF) | 0x66000000));
    for (int[] r : words.over) { mark(e, r, new StrikethroughSpan()); mark(e, r, new ForegroundColorSpan(getColor(R.color.muted))); }
    show();
  }
  private void mark(Editable e, int[] r, Object how) { e.setSpan(how, r[0], r[1], Spanned.SPAN_EXCLUSIVE_EXCLUSIVE); marks.add(how); }

  private void show() {
    write.setVisibility(task == null ? View.VISIBLE : View.GONE);
    saved.setVisibility(task == null ? View.GONE : View.VISIBLE);
    if (task != null) { added(); return; }
    LocalDate now = LocalDate.now(), d = day();
    boolean listens = ear.on();
    title.setText(listens ? ready ? t("Listening…", "Слушам…") : t("One moment…", "Момент…") : head.isEmpty() ? t("New task", "Нова задача") : head);
    mic.setActivated(listens && ready);
    mic.setContentDescription(listens ? t("That is all", "Готово") : t("Say it", "Кажи ја"));
    wave.setVisibility(listens ? View.VISIBLE : View.GONE);
    lang.setVisibility(listens || note.equals(nothing()) ? View.VISIBLE : View.GONE);
    lang.setText(mkEar() ? "Македонски" : "English");
    text.setHint(listens ? mkEar() ? "„Јави се на Марко утре во 10“" : "“Call Marko tomorrow at 10”" : t("What is to be done?", "Што треба да се направи?"));
    pick(today, t("Today", "Денес"), d.equals(now));
    pick(tomorrow, t("Tomorrow", "Утре"), d.equals(now.plusDays(1)));
    boolean far = !d.equals(now) && !d.equals(now.plusDays(1));
    pick(other, far ? Render.day(this, d) : t("Other day", "Друг ден"), far);
    pick(hour, words.time == null ? t("Hour", "Час") : words.time, words.time != null);
    for (Map.Entry<String, TextView> p : places.entrySet()) pick(p.getValue(), areas.get(p.getKey()), p.getKey().equals(area()));
    star.setVisibility(words.star || hand.star != null ? View.VISIBLE : View.GONE);
    pick(star, t("★ Important", "★ Важно"), words.star);
    findViewById(R.id.areas).setVisibility(places.size() > 1 || star.getVisibility() == View.VISIBLE ? View.VISIBLE : View.GONE);
    // the hour has passed: nothing would remind of it
    boolean past = note.isEmpty() && !listens && words.time != null && LocalDateTime.of(d, LocalTime.parse(words.time)).isBefore(LocalDateTime.now());
    String s = past ? t(words.time + " today has already passed.", words.time + " за денес веќе помина.") : note;
    hint.setText(s);
    hint.setTextColor(getColor(past ? R.color.danger : R.color.muted));
    hint.setVisibility(s.isEmpty() ? View.GONE : View.VISIBLE);
    allow.setVisibility(note.equals(refused()) ? View.VISIBLE : View.GONE);
    allow.setText(t("Allow the microphone", "Дозволи го микрофонот"));
    ((TextView) findViewById(R.id.add)).setText(t("Add", "Додади"));
    findViewById(R.id.close).setContentDescription(t("Close", "Затвори"));
  }

  // ---- to choose from
  private void chips() {
    ViewGroup days = findViewById(R.id.days), all = findViewById(R.id.areas);
    today = chip(days, (v) -> { hand.day = LocalDate.now(); read(); });
    tomorrow = chip(days, (v) -> { hand.day = LocalDate.now().plusDays(1); read(); });
    other = chip(days, (v) -> askDay());
    hour = chip(days, (v) -> askHour());
    for (String a : areas.keySet()) {
      TextView v = chip(all, (x) -> { hand.area = a; read(); });
      Drawable dot = getDrawable(R.drawable.dot).mutate();
      dot.setTint(getColor(a.equals("elaks") ? R.color.elaks : a.equals("apts") ? R.color.apts : a.equals("personal") ? R.color.personal : R.color.work));
      v.setCompoundDrawablesWithIntrinsicBounds(dot, null, null, null);
      v.setCompoundDrawablePadding(Math.round(6 * k()));
      v.setPadding(Math.round(9 * k()), 0, Math.round(9 * k()), 0);
      places.put(a, v);
    }
    star = chip(all, (v) -> { hand.star = !words.star; read(); });
  }
  private TextView chip(ViewGroup in, View.OnClickListener l) {
    TextView v = new TextView(this);
    v.setBackgroundResource(R.drawable.chip);
    v.setTextColor(getColorStateList(R.color.chip_ink));
    v.setTextSize(13.5f);
    v.setTypeface(android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.NORMAL));
    v.setGravity(Gravity.CENTER);
    v.setSingleLine(true);
    v.setMinHeight(Math.round(40 * k()));
    v.setPadding(Math.round(11 * k()), 0, Math.round(11 * k()), 0);
    v.setOnClickListener(l);
    in.addView(v);
    return v;
  }
  private static void pick(TextView v, String s, boolean on) { if (!s.contentEquals(v.getText())) v.setText(s); v.setSelected(on); }

  private void askDay() {
    if (ear.on()) ear.stop();
    LocalDate d = day();
    DatePickerDialog w = new DatePickerDialog(this, (v, y, m, n) -> { hand.day = LocalDate.of(y, m + 1, n); read(); }, d.getYear(), d.getMonthValue() - 1, d.getDayOfMonth());
    w.getDatePicker().setMinDate(LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli());
    w.getDatePicker().setFirstDayOfWeek(Calendar.MONDAY);
    w.show();
  }
  private void askHour() {
    if (ear.on()) ear.stop();
    LocalTime n = words.time != null ? LocalTime.parse(words.time) : LocalTime.of((LocalTime.now().getHour() + 1) % 24, 0);
    TimePickerDialog w = new TimePickerDialog(this, (v, a, b) -> { hand.time = Render.clock(LocalDate.now().atTime(a, b)); read(); }, n.getHour(), n.getMinute(), true);
    if (words.time != null) w.setButton(DialogInterface.BUTTON_NEUTRAL, t("No hour", "Без час"), (x, y) -> { hand.time = ""; read(); });
    w.show();
  }

  // ---- the keyboard
  private void keyboard(boolean on) {
    InputMethodManager m = getSystemService(InputMethodManager.class);
    keys = on && !hasWindowFocus();
    if (!on) { panel.requestFocus(); m.hideSoftInputFromWindow(text.getWindowToken(), 0); return; }
    text.requestFocus();
    if (!keys) text.post(() -> m.showSoftInput(text, InputMethodManager.SHOW_IMPLICIT));
  }
  @Override public void onWindowFocusChanged(boolean has) { super.onWindowFocusChanged(has); if (has && keys) keyboard(true); }
  // A wide screen: as wide as a phone. A low one, with the keyboard open: when there is no room for everything, the line
  // at the top goes first (Back closes the window as well), and at last the button (Enter adds the task as well)
  private void fit() {
    View out = findViewById(R.id.out);
    Button add = findViewById(R.id.add);
    int width = out.getWidth() - out.getPaddingLeft() - out.getPaddingRight(), w = width > 520 * k() ? Math.round(480 * k()) : ViewGroup.LayoutParams.MATCH_PARENT;
    if (panel.getLayoutParams().width != w) { panel.getLayoutParams().width = w; panel.requestLayout(); }
    float room = (out.getHeight() - out.getPaddingTop() - out.getPaddingBottom()) / k() - 40, row = Math.max(60, text.getLineHeight() / k() + 18) + Math.max(48, add.getLineHeight() / k() + 12) + 12;
    float all = findViewById(R.id.inner).getHeight() / k() + row - 60;
    see(findViewById(R.id.head), room >= (ear.on() ? row + 80 : all + 44));
    see(add, room >= row);
  }
  private static void see(View v, boolean on) { int is = on ? View.VISIBLE : View.GONE; if (v.getVisibility() != is) v.setVisibility(is); }

  // ---- the microphone
  private boolean mkEar() { return Store.ear(this).startsWith("mk"); }
  private String nothing() { return t("I did not hear anything. Tap the microphone and say it again.", "Не слушнав ништо. Допри го микрофонот и кажи пак."); }
  private String refused() { return t("The phone does not let this app use the microphone. You can write it.", "Телефонот не ѝ дозволува на апликацијава да го користи микрофонот. Можеш да ја напишеш."); }
  private void listen() {
    head = note = "";
    if (checkSelfPermission(MIC) != PackageManager.PERMISSION_GRANTED) { show(); asked = SystemClock.elapsedRealtime(); requestPermissions(new String[] { MIC }, 1); return; }
    keyboard(false);
    before = text.getText().toString().trim();
    heard = true;
    ready = false;
    wave.still();
    ear.listen(Store.ear(this));
    show();
  }
  @Override public void onRequestPermissionsResult(int code, String[] what, int[] how) {
    super.onRequestPermissionsResult(code, what, how);
    boolean yes = how.length > 0 && how[0] == PackageManager.PERMISSION_GRANTED, again = allowing;
    allowing = false;
    if (yes) { listen(); return; }
    note = refused();
    show();
    // refused twice before, the phone answers no by itself, without asking: then only its settings help
    if (again && SystemClock.elapsedRealtime() - asked < 400) { away = true; startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null))); }
    else keyboard(true);
  }
  @Override protected void onRestart() {
    super.onRestart();
    if (away && note.equals(refused()) && checkSelfPermission(MIC) == PackageManager.PERMISSION_GRANTED) h.post(this::listen);      // it was allowed there
    away = false;
  }

  @Override public void ready() { ready = true; show(); }
  @Override public void words(String all) { set(before.isEmpty() ? all.substring(0, 1).toUpperCase(Locale.ROOT) + all.substring(1) : before + " " + all); }
  @Override public void loud(float how) { wave.loud(how); }
  @Override public void over(int how) {
    ready = false;
    if (how == Ear.NOTHING) note = nothing();
    else if (how == Ear.NO_SIGNAL) note = t("No signal, so the phone cannot listen. You can write it: it is sent when the signal is back.", "Нема сигнал, па телефонот не може да слуша. Можеш да ја напишеш: ќе се прати кога ќе има сигнал.");
    else if (how == Ear.CANNOT && window()) return;
    show();
    if (how == Ear.NO_SIGNAL || how == Ear.CANNOT) keyboard(true);
  }
  // none of the phone's services listens for this app: perhaps Google's own window for it does
  private boolean window() {
    deaf = false;
    try {
      startActivityForResult(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
          .putExtra(RecognizerIntent.EXTRA_LANGUAGE, Store.ear(this)).putExtra(RecognizerIntent.EXTRA_PROMPT, mkEar() ? "Јави се на Марко утре во 10" : "Call Marko tomorrow at 10"), 2);
      away = true;
      show();
      return true;
    } catch (ActivityNotFoundException | SecurityException e) {
      deaf = true;
      note = t("This phone cannot listen by itself. Use the microphone on the keyboard.", "Телефонов не може сам да слуша. Користи го микрофонот на тастатурата.");
      return false;
    }
  }
  @Override protected void onActivityResult(int code, int how, Intent i) {
    super.onActivityResult(code, how, i);
    if (deaf) return;      // of a window that is not there Android still tells that nothing came of it
    away = false;
    ArrayList<String> l = i == null ? null : i.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
    if (l != null && !l.isEmpty() && !l.get(0).trim().isEmpty()) words(Words.once(l.get(0))); else { note = nothing(); show(); }
  }

  // ---- added, and taken back
  private void add() {
    if (task != null) return;
    ear.cancel();
    ready = false;
    head = "";
    read();
    if (words.title.isEmpty()) { note = t("First write what is to be done.", "Прво напиши што треба да се направи."); show(); keyboard(true); return; }
    keyboard(false);
    task = Waiting.add(this, words.title, area(), day().toString(), words.time, words.star);
    stays = false;
    send();
    show();
    panel.setAlpha(0);
    panel.animate().alpha(1).setDuration(170);
  }
  // It is in the widget at once, and then it is sent. If that is cut short, the phone tries again by itself
  private void send() {
    Context app = getApplicationContext();
    JSONObject mine = task;
    trying = true;
    CentralaWidget.draw(app, false);
    RefreshJob.soon(app);
    new Thread(() -> {
      int how = CentralaWidget.refresh(app, CentralaWidget.By.HAND);
      CentralaWidget.after(app, how, CentralaWidget.By.HAND);
      h.post(() -> { if (task != mine || isDestroyed()) return; trying = false; went = how; if (task != null) show(); });
    }).start();
    h.removeCallbacks(leave);
    if (task != null) h.postDelayed(leave, 3 * STAYS);      // a slow signal: it goes on without the window
  }
  private void added() {
    JSONObject w = Waiting.find(this, task.optString("n"));
    boolean there = w == null, no = w != null && w.optBoolean("no"), off = w != null && !trying && went == Net.OFF;
    LocalDate d = day(task.optString("day")), now = LocalDate.now();
    String time = task.optString("time"), a = areas.get(task.optString("ctx"));
    boolean ahead = !time.isEmpty() && LocalDateTime.of(d, LocalTime.parse(time)).isAfter(LocalDateTime.now());
    String when = (d.equals(now) ? t("today", "денес") : d.equals(now.plusDays(1)) ? t("tomorrow", "утре") : t(Render.day(this, d), Render.day(this, d).toLowerCase(Locale.ROOT))) + (time.isEmpty() ? "" : " · " + time) + (a == null ? "" : " · " + a) + (task.optBoolean("star") ? " · ★" : "");
    String how = there ? t("Added", "Додадена") + (ahead ? t(", and it reminds you then", ", и ќе те потсети тогаш") : "") + "."
        : no ? t("Centrala did not take it. Take it back and try once more.", "Централа не ја прими. Врати ја и обиди се уште еднаш.")
        : trying ? t("Sending…", "Се праќа…")
        : off ? t("This phone was switched off in Centrala. Connect it again, and it is sent.", "Телефонов е исклучен од Централа. Поврзи го пак, и ќе се прати.")
        : went == Net.NO_SIGNAL ? t("No signal. It is sent by itself when there is one.", "Нема сигнал. Ќе се прати сама кога ќе има.")
        : t("Centrala does not answer now. It is sent by itself a little later.", "Централа сега не одговара. Ќе се прати сама малку подоцна.");
    ((ImageView) findViewById(R.id.saved_i)).setImageResource(there ? R.drawable.ic_ok : no || off ? R.drawable.ic_no : R.drawable.ic_wait);
    ((TextView) findViewById(R.id.saved_a)).setText(task.optString("title"));
    ((TextView) findViewById(R.id.saved_s)).setText(when + "\n" + how);
    ((TextView) findViewById(R.id.back)).setText(t("Undo", "Врати"));
    if (!trying) { h.removeCallbacks(leave); if (!stays || there) h.postDelayed(leave, Newer.stays(this, STAYS)); }
  }
  private void back() {
    JSONObject was = task;
    Waiting.back(this, was);
    task = null;
    send();
    // what was written is there again: to be changed and added, or closed
    head = t("Taken back", "Вратена");
    if (stays) again(was); else read();
    show();
  }
}
