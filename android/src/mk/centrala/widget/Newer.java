package mk.centrala.widget;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.view.accessibility.AccessibilityManager;
import android.widget.RemoteViews;
import java.util.List;

/** What only newer phones have, in one place: everything outside this file has to work on Android 8 as it is. */
final class Newer {
  private static final int SDK = Build.VERSION.SDK_INT;

  /** may it ring on the minute: on Android 12 this can be turned off for an app */
  static boolean exact(Context c) { return SDK < 31 || c.getSystemService(AlarmManager.class).canScheduleExactAlarms(); }
  /** may it take the whole screen: from Android 14 this can be turned off for an app */
  static boolean whole(Context c) { return SDK < 34 || c.getSystemService(NotificationManager.class).canUseFullScreenIntent(); }
  /** from Android 12 such a notification can come ten seconds late, unless it asks not to */
  static void atOnce(Notification.Builder b) { if (SDK >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE); }
  /** from Android 14 a service says what it is for; this kind is for apps that ring on the minute */
  static void front(Service s, int id, Notification n) {
    if (SDK >= 34) s.startForeground(id, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED); else s.startForeground(id, n);
  }
  /** something may be put into it later; up to Android 11 that is so unless it is said not to be */
  static int mutable() { return SDK < 31 ? 0 : PendingIntent.FLAG_MUTABLE; }
  /** do the lines of a list go along with the widget; before Android 12 the phone asks for them (LinesService) */
  static boolean along() { return SDK >= 31; }
  static void lines(RemoteViews v, int list, List<RemoteViews> lines) {
    RemoteViews.RemoteCollectionItems.Builder b = new RemoteViews.RemoteCollectionItems.Builder().setViewTypeCount(1);
    for (int i = 0; i < lines.size(); i++) b.addItem(i, lines.get(i));
    v.setRemoteAdapter(list, b.build());
  }
  /** how long something stays that goes by itself: longer for somebody who has told the phone that they need it */
  static long stays(Context c, int ms) {
    return SDK < 29 ? ms : c.getSystemService(AccessibilityManager.class).getRecommendedTimeoutMillis(ms, AccessibilityManager.FLAG_CONTENT_CONTROLS | AccessibilityManager.FLAG_CONTENT_TEXT);
  }
}
