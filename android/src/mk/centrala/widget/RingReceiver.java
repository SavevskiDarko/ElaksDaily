package mk.centrala.widget;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** What wakes the alarm: its time, a button on it, and whatever the phone forgets the times at - a restart, another time zone. */
public class RingReceiver extends BroadcastReceiver {
  static final String RING = "mk.centrala.widget.RING", LOOK = "mk.centrala.widget.LOOK", STOP = "mk.centrala.widget.STOP", LATER = "mk.centrala.widget.LATER";

  @Override public void onReceive(Context c, Intent i) {
    String what = String.valueOf(i.getAction()), key = i.getStringExtra("key");
    if (what.equals(STOP)) Ring.stop(c, key);
    else if (what.equals(LATER)) Ring.later(c, key);
    else if (what.equals(RING)) { if (Ring.begin(c)) RingService.start(c); else RingService.stop(c); }
    else {
      Ring.plan(c);                              // with what is known, before asking
      boolean look = what.equals(LOOK), anew = look || what.equals(Intent.ACTION_BOOT_COMPLETED) || what.equals(Intent.ACTION_MY_PACKAGE_REPLACED);
      if (anew && Ring.unlocked(c)) CentralaWidget.refreshNow(c, goAsync(), look ? CentralaWidget.By.CLOCK : CentralaWidget.By.PHONE);
    }
  }
}
