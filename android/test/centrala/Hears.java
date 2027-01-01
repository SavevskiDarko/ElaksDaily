package org.chromium.webapk.centrala_test;

import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.RemoteException;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import java.util.ArrayList;
import java.util.Collections;

/** Hears what the test has written on its computer, a little more every half a second, and then only silence. */
public class Hears extends android.speech.RecognitionService {
  private interface Tell { void tell() throws RemoteException; }
  private final Handler h = new Handler(Looper.getMainLooper());
  private String all = "";

  private void in(long ms, Tell t) { h.postDelayed(() -> { try { t.tell(); } catch (RemoteException e) { /* nobody listens any more */ } }, ms); }
  private static Bundle said(String s) { Bundle b = new Bundle(); b.putStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION, new ArrayList<>(Collections.singletonList(s))); return b; }

  @Override protected void onStartListening(Intent i, Callback to) {
    h.removeCallbacksAndMessages(null);
    all = "";
    new Thread(() -> {
      byte[] b = new byte[9999];
      int n = 0;
      try (java.io.InputStream s = new java.net.URL("http://10.0.2.2:8787/hear?lang=" + i.getStringExtra(RecognizerIntent.EXTRA_LANGUAGE)).openStream()) { for (int k; (k = s.read(b, n, b.length - n)) > 0; ) n += k; }
      catch (java.io.IOException e) { in(0, () -> to.error(SpeechRecognizer.ERROR_NETWORK)); return; }
      String[] l = new String(b, 0, n, java.nio.charset.StandardCharsets.UTF_8).split("\n");
      in(0, () -> to.readyForSpeech(new Bundle()));
      for (int k = 0; k < 24; k++) { int x = k; in(k * 120, () -> to.rmsChanged(new float[] { 1, 5, 9, 6, 3, 8 }[x % 6])); }
      for (int k = 0; k < l.length; k++) { String s = l[k]; in(3000 + k * 500, () -> { all = s; to.partialResults(said(s)); }); }
    }).start();
  }
  @Override protected void onStopListening(Callback to) { h.removeCallbacksAndMessages(null); in(200, () -> to.results(said(all))); }
  @Override protected void onCancel(Callback to) { h.removeCallbacksAndMessages(null); }
}
