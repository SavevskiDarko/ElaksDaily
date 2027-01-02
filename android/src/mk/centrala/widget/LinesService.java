package mk.centrala.widget;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import java.util.ArrayList;
import java.util.List;

/**
 * The lines of the list that moves. Up to Android 11 the home screen asks for them one by one, as they come in sight,
 * and this answers; newer ones get them with the widget (Newer.lines).
 */
public class LinesService extends RemoteViewsService {
  /** w: how wide they are; pad: pixels over and under each */
  static void fill(Context c, RemoteViews v, Render r, int w, int pad) {
    v.setPendingIntentTemplate(R.id.list, OpenActivity.line(c));
    if (Newer.along()) Newer.lines(v, R.id.list, r.lines(w, pad));
    else v.setRemoteAdapter(R.id.list, new Intent(c, LinesService.class).setData(Uri.parse("lines:" + w + "/" + pad)));
  }
  /** the widget was drawn: the lines are to be asked for again */
  static void changed(AppWidgetManager m, int id) { if (!Newer.along()) m.notifyAppWidgetViewDataChanged(id, R.id.list); }

  @Override public RemoteViewsFactory onGetViewFactory(Intent i) {
    String[] of = i.getData().getSchemeSpecificPart().split("/");
    return new Lines(getApplicationContext(), Integer.parseInt(of[0]), Integer.parseInt(of[1]));
  }

  static final class Lines implements RemoteViewsFactory {
    private final Context c;
    private final int w, pad;
    private List<RemoteViews> lines = new ArrayList<>();

    Lines(Context c, int w, int pad) { this.c = c; this.w = w; this.pad = pad; }
    @Override public void onCreate() { }
    @Override public void onDestroy() { }
    @Override public void onDataSetChanged() { }
    // This is asked first, each time the home screen begins anew. What „changed“ says can come before the home screen has
    // made its list, and is lost then: so the lines are always taken from here
    @Override public synchronized int getCount() { lines = new Render(c, false).lines(w, pad); return lines.size(); }
    // it can still ask for one that has just gone
    @Override public synchronized RemoteViews getViewAt(int i) { return i < lines.size() ? lines.get(i) : getLoadingView(); }
    @Override public long getItemId(int i) { return i; }
    @Override public boolean hasStableIds() { return false; }
    @Override public int getViewTypeCount() { return 1; }
    /** for the moment until it is there: a line with nothing in it */
    @Override public RemoteViews getLoadingView() {
      RemoteViews x = new RemoteViews(c.getPackageName(), R.layout.row);
      x.setViewPadding(R.id.row, 0, pad, 0, pad);
      return x;
    }
  }
}
