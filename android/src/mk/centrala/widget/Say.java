package mk.centrala.widget;

import android.content.Context;
import java.util.Locale;

/** What the widget says by itself, in the language Centrala has on this phone. The day's own texts come from the server. */
final class Say {
  static boolean mk(Context c) {
    String l = Store.lang(c);
    return (l.isEmpty() ? Locale.getDefault().getLanguage() : l).equals("mk");
  }
  static String t(Context c, String en, String mk) { return mk(c) ? mk : en; }
}
