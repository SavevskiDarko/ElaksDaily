package mk.centrala.widget;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.time.LocalDateTime;
import java.util.Locale;
import org.json.JSONException;
import org.json.JSONObject;

/** One question to Centrala's server, and how it went. Never on the main thread. */
final class Net {
  static final int OK = 0, OFF = 1, NOT_READY = 2, NO_SIGNAL = 3, FAILED = 4;
  final int how;
  final String body;
  private Net(int how, String body) { this.how = how; this.body = body; }

  static Net ask(String key) { return call(key, "GET"); }
  /** the phone gives its key up, so Centrala no longer lists it */
  static void leave(String key) { new Thread(() -> call(key, "DELETE")).start(); }

  private static Net call(String key, String method) {
    HttpURLConnection u = null;
    try {
      LocalDateTime n = LocalDateTime.now();
      u = (HttpURLConnection) new URL(Config.SERVER + String.format(Locale.US, "?day=%tF&time=%tR&v=%d", n, n, Config.VERSION)).openConnection();
      u.setRequestMethod(method);
      u.setConnectTimeout(6000);
      u.setReadTimeout(8000);
      u.setInstanceFollowRedirects(false);        // the key goes to this server and to no other
      u.setUseCaches(false);
      u.setRequestProperty("x-widget-key", key);
      int code = u.getResponseCode();
      String body = read(code < 400 ? u.getInputStream() : u.getErrorStream());
      if (code == 200) return new JSONObject(body).getJSONArray("days").length() > 0 ? new Net(OK, body) : new Net(FAILED, "");
      if (code == 401 && new JSONObject(body).optBoolean("off")) return new Net(OFF, "");
      return new Net(code == 503 ? NOT_READY : FAILED, "");
    } catch (JSONException e) {
      return new Net(FAILED, "");                 // not Centrala's answer: a hotel's sign-in page, say
    } catch (IOException e) {
      return new Net(NO_SIGNAL, "");
    } finally {
      if (u != null) u.disconnect();
    }
  }
  private static String read(InputStream in) throws IOException {
    if (in == null) return "";
    try (InputStream i = in) {
      ByteArrayOutputStream b = new ByteArrayOutputStream();
      byte[] p = new byte[8192];
      for (int n; (n = i.read(p)) > 0; ) { b.write(p, 0, n); if (b.size() > 500_000) throw new IOException("too long"); }
      return b.toString("UTF-8");
    }
  }
}
