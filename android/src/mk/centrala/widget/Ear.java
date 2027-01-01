package mk.centrala.widget;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ResolveInfo;
import android.net.ConnectivityManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.speech.RecognitionListener;
import android.speech.RecognitionService;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import java.util.ArrayList;
import java.util.List;

/**
 * Listens with the phone's own speech service. It is asked the way Chrome asks it for Centrala's microphone, so it
 * hears the same: Google's service, in Macedonian, going on over short pauses, with every word as it comes.
 */
final class Ear {
  interface Told {
    /** now it listens */
    void ready();
    /** all that was heard until now */
    void words(String all);
    /** how loud it is, 0 to 1 */
    void loud(float how);
    /** it does not listen any more: HEARD, NOTHING, NO_SIGNAL or CANNOT */
    void over(int how);
  }
  static final int HEARD = 0, NOTHING = 1, NO_SIGNAL = 2, CANNOT = 3;
  // as in Centrala: about four seconds after the last word it is enough, and a minute and a half is the most
  private static final long SILENCE = 4000, LONGEST = 90_000;
  private static final long AT_ALL = 12_000, START = 5000, LAST = 1500, SOON = 500;      // not a word; does not begin; the last words after a stop; busy
  // what Google's service understands beside Android's own words for it; the last one is from Android 13
  private static final String DICTATION = "android.speech.extra.DICTATION_MODE", SURE = "final_result", UNSURE = "android.speech.extra.UNSTABLE_TEXT", PIECES = "android.speech.extra.SEGMENTED_SESSION";
  private static final String SPEECH = "com.google.android.tts", GOOGLE = "com.google.android.googlequicksearchbox";

  private final Context c;
  private final Told told;
  private final Handler h = new Handler(Looper.getMainLooper());
  private final Runnable enough = this::stop, most = this::stop, late = this::other, again = this::open, end = this::end;
  private SpeechRecognizer service;
  private One one;                               // what the service tells now; of an earlier one nothing counts
  private String lang, done = "", said = "";     // finished pieces, and all of it with the piece that is still being said
  private int which;                             // which of the phone's services
  private boolean on, stopping, waited;
  private long since;

  Ear(Context c, Told told) { this.c = c.getApplicationContext(); this.told = told; }

  void listen(String lang) {
    cancel();
    this.lang = lang;
    done = said = "";
    which = 0;
    waited = false;
    on = true;
    since = SystemClock.elapsedRealtime();
    open();
  }
  boolean on() { return on; }
  /** that was all. What was said last still comes, and then it is over */
  void stop() {
    if (!on || stopping) return;
    stopping = true;
    h.removeCallbacksAndMessages(null);
    if (one == null || !one.ready) { end(); return; }
    service.stopListening();
    h.postDelayed(end, LAST);
  }
  /** at once, and nothing more is told */
  void cancel() { on = false; close(); }

  private void close() {
    one = null;
    stopping = false;
    h.removeCallbacksAndMessages(null);
    if (service != null) service.destroy();
    service = null;
  }
  private void over(int how) { boolean was = on; cancel(); if (was) told.over(how); }
  private void end() { over(said.isEmpty() ? NOTHING : HEARD); }

  // Macedonian is only in Google's service. From Android 12 it is an app of its own, before that it is in the Google app
  private List<ComponentName> services() {
    List<ComponentName> l = new ArrayList<>();
    List<ResolveInfo> all = c.getPackageManager().queryIntentServices(new Intent(RecognitionService.SERVICE_INTERFACE), 0);
    boolean apart = Build.VERSION.SDK_INT >= 31;
    for (String p : new String[] { Config.EAR, apart ? SPEECH : GOOGLE, apart ? GOOGLE : SPEECH })
      for (ResolveInfo r : all) if (r.serviceInfo.packageName.equals(p)) l.add(new ComponentName(p, r.serviceInfo.name));
    if (l.isEmpty() && SpeechRecognizer.isRecognitionAvailable(c)) l.add(null);      // the one the phone has
    return l;
  }
  private void open() {
    close();
    List<ComponentName> l = services();
    if (which >= l.size()) { over(CANNOT); return; }
    one = new One();
    service = SpeechRecognizer.createSpeechRecognizer(c, l.get(which));
    service.setRecognitionListener(one);
    h.postDelayed(late, START);
    h.postDelayed(most, Math.max(0, since + LONGEST - SystemClock.elapsedRealtime()));
    if (!said.isEmpty()) h.postDelayed(enough, SILENCE);
    Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
        .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, c.getPackageName()).putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        .putExtra(DICTATION, true).putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 300_000);
    if (Build.VERSION.SDK_INT >= 33) i.putExtra(PIECES, RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS);
    try { service.startListening(i); } catch (SecurityException e) { other(); }      // a service that is not for other apps
  }
  // this one cannot: perhaps the next
  private void other() { which++; open(); }

  private final class One implements RecognitionListener {
    private boolean ready, news;
    private String piece = "";

    @Override public void onReadyForSpeech(Bundle b) {
      if (one != this || ready) return;
      ready = true;
      h.removeCallbacks(late);
      if (said.isEmpty()) h.postDelayed(enough, AT_ALL);
      told.ready();
    }
    @Override public void onRmsChanged(float db) { if (one == this && !stopping) told.loud(Math.max(0, Math.min(1, (db + 2) / 12))); }
    @Override public void onPartialResults(Bundle b) { hear(b, b != null && b.getBoolean(SURE)); }
    @Override public void onResults(Bundle b) { hear(b, true); ended(0); }
    @Override public void onError(int e) { ended(e); }
    // these two from Android 13: a piece is finished and it goes on; and that was the last one
    public void onSegmentResults(Bundle b) { hear(b, true); }
    public void onEndOfSegmentedSession() { ended(0); }
    @Override public void onBeginningOfSpeech() { }
    @Override public void onEndOfSpeech() { }
    @Override public void onBufferReceived(byte[] b) { }
    @Override public void onEvent(int e, Bundle b) { }

    private String first(Bundle b, String what) { ArrayList<String> l = b == null ? null : b.getStringArrayList(what); return l == null || l.isEmpty() || l.get(0) == null ? "" : l.get(0); }
    private void hear(Bundle b, boolean sure) {
      String t = first(b, SpeechRecognizer.RESULTS_RECOGNITION) + (sure ? "" : first(b, UNSURE));
      if (one != this || t.trim().isEmpty()) return;
      if (sure) { done = Words.join(done, t); piece = ""; } else piece = t;
      String all = Words.once(Words.join(done, piece));
      if (all.equals(said)) return;
      said = all;
      news = true;
      if (!stopping) { h.removeCallbacks(enough); h.postDelayed(enough, SILENCE); }
      told.words(all);
    }
    private void ended(int e) {
      if (one != this) return;
      done = Words.once(Words.join(done, piece));
      if (stopping || !said.isEmpty() && (e != 0 || !news)) end();
      else if (news) open();                       // the service takes a pause for the end, but the person may go on
      else if (e == 0 || e == SpeechRecognizer.ERROR_NO_MATCH || e == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) over(NOTHING);
      else if (e == SpeechRecognizer.ERROR_NETWORK || e == SpeechRecognizer.ERROR_NETWORK_TIMEOUT || c.getSystemService(ConnectivityManager.class).getActiveNetwork() == null) over(NO_SIGNAL);
      else if (e == SpeechRecognizer.ERROR_RECOGNIZER_BUSY && !waited) { waited = true; close(); h.postDelayed(again, SOON); }
      else other();
    }
  }
}
