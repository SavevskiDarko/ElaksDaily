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
  /** something was tapped, so something may change: a task ticked, a job finished */
  static void afterOpening(Context c) { for (int m : new int[] { 1, 4, 15 }) in(c, AFTER + m, m); }
  static void none(Context c) { c.getSystemService(JobScheduler.class).cancelAll(); }

  @Override public boolean onStartJob(JobParameters p) {
    new Thread(() -> { try { CentralaWidget.refresh(getApplicationContext()); } finally { jobFinished(p, false); } }).start();
    return true;
  }
  @Override public boolean onStopJob(JobParameters p) { return true; }
}
