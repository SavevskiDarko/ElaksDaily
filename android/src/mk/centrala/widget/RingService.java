package mk.centrala.widget;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import java.io.IOException;

/** Rings for a minute: the phone's own alarm tone, as loud as its alarms are, also when it is on silent; and it shakes. */
public class RingService extends Service {
  static boolean on;
  private static boolean due;                    // asked for and not in front yet: Android ends an app that changes its mind in between
  private static RingService it;
  private static PowerManager.WakeLock awake;
  private final Handler hand = new Handler(Looper.getMainLooper());
  private final Runnable over = () -> { Ring.end(this); stop(this); };
  private final AudioAttributes alarm = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
  private AudioFocusRequest focus;
  private MediaPlayer tone;
  private AudioTrack notes;

  static void start(Context c) {
    if (awake == null) { awake = c.getApplicationContext().getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "centrala:alarm"); awake.setReferenceCounted(false); }
    awake.acquire(20_000);
    on = due = true;
    // Android 12 with alarms on the minute turned off: it may not ring from here, but it can be seen
    try { c.startForegroundService(new Intent(c, RingService.class)); } catch (IllegalStateException e) { on = due = false; Banner.again(c); }
  }
  static void stop(Context c) { on = false; if (!due) c.stopService(new Intent(c, RingService.class)); Banner.gone(c); RingActivity.again(); }
  /** the sound stops, the alarm stays on the screen: a volume key was pressed */
  static void hush() { if (it != null) it.quiet(); }
  /** the same while the phone is being unlocked to answer it, and there is another minute for that */
  static void unlocking() { if (it != null) { it.quiet(); it.minute(); } }

  @Override public IBinder onBind(Intent i) { return null; }
  @Override public void onCreate() { super.onCreate(); it = this; }
  @Override public int onStartCommand(Intent i, int flags, int id) {
    boolean any = on && !Ring.up(this).isEmpty();
    Newer.front(this, Banner.RINGING, Banner.ringing(this, Ring.up(this)));
    due = false;
    if (!any) { stop(this); return START_NOT_STICKY; }                       // answered before it got here
    quiet();
    ring();
    RingActivity.again();
    minute();
    return START_NOT_STICKY;
  }
  private void minute() { hand.removeCallbacks(over); hand.postDelayed(over, Ring.LASTS); awake.acquire(Ring.LASTS + 20_000); }
  @Override public void onDestroy() {
    hand.removeCallbacks(over);
    quiet();
    stopForeground(STOP_FOREGROUND_REMOVE);
    if (awake != null) awake.release();
    on = false;
    it = null;
    super.onDestroy();
  }

  private void ring() {
    AudioManager m = getSystemService(AudioManager.class);
    getSystemService(Vibrator.class).vibrate(VibrationEffect.createWaveform(new long[] { 0, 700, 400, 700, 1200 }, 0), alarm);
    if (m.getMode() != AudioManager.MODE_NORMAL) return;                      // in the middle of a phone call it only shakes
    focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(alarm).setOnAudioFocusChangeListener((how) -> {
      if (how < 0) sound(false); else sound(true);                            // somebody is calling: silent until it is over
    }, hand).build();
    m.requestAudioFocus(focus);
    play(Settings.System.DEFAULT_ALARM_ALERT_URI, Settings.System.DEFAULT_RINGTONE_URI, Settings.System.DEFAULT_NOTIFICATION_URI);
  }
  private void sound(boolean go) {
    try {
      if (tone != null) { if (go) tone.start(); else tone.pause(); }
      if (notes != null) { if (go) notes.play(); else notes.pause(); }
    } catch (IllegalStateException e) { /* not ready yet: it starts when it is */ }
  }
  // a phone can have no alarm tone, or one that cannot be read: then its ringtone, and at last two notes made here
  private void play(Uri... tones) {
    if (tones.length == 0) { notes(); return; }
    Uri[] rest = new Uri[tones.length - 1];
    System.arraycopy(tones, 1, rest, 0, rest.length);
    MediaPlayer p = tone = new MediaPlayer();
    p.setAudioAttributes(alarm);
    p.setLooping(true);
    p.setOnPreparedListener((x) -> { if (tone == p) p.start(); });
    p.setOnErrorListener((x, what, more) -> { if (tone == p) { drop(); play(rest); } return true; });
    try { p.setDataSource(this, tones[0]); p.prepareAsync(); } catch (IOException | RuntimeException e) { drop(); play(rest); }
  }
  private void drop() { if (tone != null) tone.release(); tone = null; }
  private void notes() {
    int rate = 22050;
    short[] w = new short[rate];
    for (int n = 0; n < rate; n++) {
      double t = n / (double) rate, u = t < 0.2 ? t : t - 0.25;
      if (u >= 0 && u < 0.2) w[n] = (short) (22000 * Math.sin(2 * Math.PI * (t < 0.2 ? 880 : 1175) * u) * Math.min(1, Math.min(u, 0.2 - u) * 100));
    }
    try {
      notes = new AudioTrack(alarm, new AudioFormat.Builder().setSampleRate(rate).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build(),
          2 * rate, AudioTrack.MODE_STATIC, AudioManager.AUDIO_SESSION_ID_GENERATE);
      notes.write(w, 0, rate);
      notes.setLoopPoints(0, rate, -1);
      notes.play();
    } catch (RuntimeException e) { /* no sound at all: it still shakes, and it is on the screen */ }
  }
  private void quiet() {
    getSystemService(Vibrator.class).cancel();
    drop();
    if (notes != null) notes.release();
    notes = null;
    if (focus != null) getSystemService(AudioManager.class).abandonAudioFocusRequest(focus);
    focus = null;
  }
}
