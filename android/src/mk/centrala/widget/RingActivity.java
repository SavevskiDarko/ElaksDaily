package mk.centrala.widget;

import android.animation.ObjectAnimator;
import android.animation.PropertyValuesHolder;
import android.animation.ValueAnimator;
import android.app.Activity;
import android.app.KeyguardManager;
import android.media.AudioManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.TextView;
import java.util.List;

/** The alarm on the whole screen: over the lock, and the screen turns on for it. */
public class RingActivity extends Activity {
  private static RingActivity on;
  /** something has changed: it is drawn again, or goes away when nothing rings any more */
  static void again() { new Handler(Looper.getMainLooper()).post(() -> { if (on != null) on.show(); }); }

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    // the first two are in the manifest as well; Android 8.0 knows them only from here
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    setVolumeControlStream(AudioManager.STREAM_ALARM);
    setContentView(R.layout.ring);
    getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    for (int id : new int[] { R.id.ring_far, R.id.ring_near }) {      // smaller and back: bigger, they would be cut off at the edge
      ObjectAnimator a = ObjectAnimator.ofPropertyValuesHolder(findViewById(id), PropertyValuesHolder.ofFloat("scaleX", 1, 0.86f), PropertyValuesHolder.ofFloat("scaleY", 1, 0.86f));
      a.setDuration(700).setRepeatCount(ValueAnimator.INFINITE);
      a.setRepeatMode(ValueAnimator.REVERSE);
      a.start();
    }
    float k = getResources().getDisplayMetrics().density;
    if (getResources().getConfiguration().screenWidthDp > 560) findViewById(R.id.ring_all).getLayoutParams().width = Math.round(480 * k);      // a tablet
    findViewById(R.id.ring_middle).addOnLayoutChangeListener((v, l, t, r, e, ol, ot, or, oe) -> { if (e - t != oe - ot || r - l != or - ol) v.post(this::fit); });
    on = this;
    show();
  }
  @Override protected void onDestroy() { if (on == this) on = null; super.onDestroy(); }
  @Override public void onBackPressed() { /* it wants an answer */ }
  @Override public boolean onKeyDown(int key, KeyEvent e) {
    if (key != KeyEvent.KEYCODE_VOLUME_DOWN && key != KeyEvent.KEYCODE_VOLUME_UP) return super.onKeyDown(key, e);
    RingService.hush();
    return true;
  }

  private void show() {
    List<Ring.Item> up = Ring.up(this);
    if (up.isEmpty()) { finishAndRemoveTask(); return; }
    Ring.Item i = up.get(0);
    boolean one = up.size() == 1;
    StringBuilder s = new StringBuilder();
    for (String u : i.under) s.append(s.length() > 0 ? "\n" : "").append(u);
    if (!one) {
      s.setLength(0);
      for (int n = 1; n < up.size() && n < 4; n++) s.append(n > 1 ? "\n" : "").append(Banner.line(up.get(n)));
      if (up.size() > 4) s.append("\n+ ").append(up.size() - 4).append(Say.t(this, " more", " уште"));
    }
    text(R.id.ring_time, Render.clock(i.on));
    text(R.id.ring_left, Ring.left(this, i));
    text(R.id.ring_what, i.what);
    text(R.id.ring_under, s.toString());
    button(R.id.ring_act, one ? i.act : Say.t(this, "Open", "Отвори"), (v) -> { if (one && !i.tick.isEmpty()) Ring.done(this, i, null); else act(one ? i.actGo : "?go=today"); });
    button(R.id.ring_later, Banner.later(this), (v) -> Ring.later(this, null));
    button(R.id.ring_stop, Banner.stop(this), (v) -> Ring.stop(this, null));
    fit();
  }
  private void text(int id, String s) { TextView v = findViewById(id); v.setText(s); v.setVisibility(s.isEmpty() ? View.GONE : View.VISIBLE); }
  private void button(int id, String s, View.OnClickListener l) { Button b = findViewById(id); b.setText(s); b.setOnClickListener(l); }

  // Nothing here can be scrolled to. On a small phone, or with large letters, the bell gives way first, then the sizes,
  // and at last the end of a long text.
  private void fit() {
    ViewGroup middle = findViewById(R.id.ring_middle);
    View all = middle.getChildAt(0);
    for (int less = 0; less < 5; less++) {
      sizes(less);
      all.measure(View.MeasureSpec.makeMeasureSpec(middle.getWidth(), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED));
      if (middle.getHeight() == 0 || all.getMeasuredHeight() <= middle.getHeight()) break;
    }
    all.requestLayout();
  }
  private void sizes(int less) {
    float big = Math.max(1, Math.min(getResources().getConfiguration().fontScale, less > 2 ? 1 : less > 0 ? 1.15f : 1.3f));
    size(R.id.ring_time, less > 2 ? 50 : less > 1 ? 60 : 72, Math.min(big, 1.15f));
    size(R.id.ring_left, less > 2 ? 15 : 17, big);
    size(R.id.ring_what, less > 2 ? 20 : 25, big);
    size(R.id.ring_under, less > 2 ? 15 : 17, big);
    for (int id : new int[] { R.id.ring_act, R.id.ring_later, R.id.ring_stop }) size(id, 18, Math.min(big, 1.15f));
    for (int id : new int[] { R.id.ring_what, R.id.ring_under }) ((TextView) findViewById(id)).setMaxLines(less > 3 ? 2 : less > 2 ? 4 : 6);
    View bell = findViewById(R.id.ring_bell);
    bell.setVisibility(less > 1 ? View.GONE : View.VISIBLE);
    float k = getResources().getDisplayMetrics().density * (less > 0 ? 0.7f : 1);
    bell.getLayoutParams().width = bell.getLayoutParams().height = Math.round(150 * k);
    for (int id : new int[] { R.id.ring_near, R.id.ring_mark }) { int m = Math.round((id == R.id.ring_near ? 16 : 32) * k); ((ViewGroup.MarginLayoutParams) findViewById(id).getLayoutParams()).setMargins(m, m, m, m); }
    int pad = Math.round(20 * k);
    findViewById(R.id.ring_mark).setPadding(pad, pad, pad, pad);
  }
  private void size(int id, float dp, float by) { ((TextView) findViewById(id)).setTextSize(TypedValue.COMPLEX_UNIT_DIP, dp * by); }

  // Open. Centrala is behind the lock: the phone is unlocked first, and the alarm is over only then
  private void act(String go) {
    RingService.unlocking();
    KeyguardManager k = getSystemService(KeyguardManager.class);
    if (go.isEmpty() || !k.isKeyguardLocked()) { open(go); return; }
    k.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() { @Override public void onDismissSucceeded() { open(go); } });
  }
  private void open(String go) {
    Ring.stop(this, null);
    if (!go.isEmpty()) OpenActivity.to(this, go);
  }
}
