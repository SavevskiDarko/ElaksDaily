package mk.centrala.widget;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Bundle;
import java.util.HashSet;
import java.util.Set;

/**
 * A tap on the widget, or on the alarm's banner: opens that place in Centrala, and plans a refresh for when the person is back.
 * In the list that moves, all lines and their circles share one tap, and only that of a window can be it, so each says
 * what it is for: "go", "add" or "row". This window is never seen.
 */
public class OpenActivity extends Activity {
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    Intent i = getIntent();
    if (RingReceiver.STOP.equals(i.getAction())) Ring.stop(this, i.getStringExtra("key"));      // that was the answer to the alarm
    if (i.hasExtra("row")) sendBroadcast(CentralaWidget.ticking(this, new Intent().putExtras(i)));
    else if (i.hasExtra("add")) startActivity(new Intent(this, AddActivity.class).setData(Uri.parse("add:" + i.getStringExtra("add"))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    else to(this, i.getStringExtra("go"));
    finish();
  }
  /** the tap that all lines of the list share; what it is for is put in by the line */
  static PendingIntent line(Context c) {
    return PendingIntent.getActivity(c, 0, new Intent(c, OpenActivity.class).setData(Uri.parse("line:")), PendingIntent.FLAG_UPDATE_CURRENT | Newer.mutable());
  }
  static void to(Context c, String go) {
    if (centrala(c, go)) RefreshJob.afterOpening(c);
    else c.startActivity(new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
  }

  private static Intent view(Uri u) { return new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE); }

  /** go is what comes after Centrala's address: "?task=…", "?go=voice" */
  static boolean centrala(Context c, String go) {
    String app = Store.app(c);
    if (app.isEmpty()) return false;
    Uri u = Uri.parse(app + (go == null ? "" : go));
    Intent i = view(u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    for (String p : new String[] { installed(c, u), null })
      try { c.startActivity(i.setPackage(p)); return true; } catch (ActivityNotFoundException | SecurityException e) { /* then whatever opens web addresses */ }
    return false;
  }
  /** Centrala added to the home screen is an app of its own: one that opens this address but is no browser. */
  static String installed(Context c, Uri u) {
    PackageManager m = c.getPackageManager();
    Set<String> browsers = new HashSet<>();
    for (ResolveInfo r : m.queryIntentActivities(view(Uri.parse("https://www.example.com/")), PackageManager.MATCH_ALL)) browsers.add(r.activityInfo.packageName);
    String found = null;
    for (ResolveInfo r : m.queryIntentActivities(view(u), PackageManager.MATCH_ALL)) {
      String p = r.activityInfo.packageName;
      if (!browsers.contains(p) && (found == null || p.contains(".webapk."))) found = p;
    }
    return found;
  }
}
