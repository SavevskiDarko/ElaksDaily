package mk.centrala.widget;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/** Refreshes planned for later: when the signal is back, and a little after Centrala was opened from the widget. */
public class RefreshJob extends JobService {
  private static final int ONLINE = 1, AFTER = 10;

  private static void in(Context c, int id, int minutes) {
    c.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(id, new ComponentName(c, RefreshJob.class))
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setMinimumLatency(minutes * 60_000L).build());
  }
  static void whenOnline(Context c) { in(c, ONLINE, 0); }
  /** something is being sent: if that is cut short, it is tried again from here */
  static void soon(Context c) { in(c, ONLINE, 1); }
  /** it went well, so there is nothing to try again */
  static void done(Context c) { c.getSystemService(JobScheduler.class).cancel(ONLINE); }
  /** something was tapped, so something may change: a task ticked, a job finished */
  static void afterOpening(Context c) { for (int m : new int[] { 1, 4, 15 }) in(c, AFTER + m, m); }
  static void none(Context c) { c.getSystemService(JobScheduler.class).cancelAll(); }

  @Override public boolean onStartJob(JobParameters p) {
    Context c = getApplicationContext();
    // with something still to send it comes back by itself, each time a little later
    new Thread(() -> { int how = Net.FAILED; try { how = CentralaWidget.refresh(c); } finally { jobFinished(p, how != Net.OFF && Waiting.any(c)); } }).start();
    return true;
  }
  @Override public boolean onStopJob(JobParameters p) { return true; }
}
