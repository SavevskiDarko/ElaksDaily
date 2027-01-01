package mk.centrala.widget;

import android.content.Context;
import android.util.AttributeSet;
import android.view.View;
import android.view.ViewGroup;
import java.util.ArrayList;
import java.util.List;

/**
 * A few to choose from beside each other, in as many lines as they need: nothing has to be moved sideways to be found.
 * Every line is as wide as the window, and where there are two, they have about as much each.
 */
public final class Chips extends ViewGroup {
  private final List<List<View>> lines = new ArrayList<>();
  private final int gap = Math.round(7 * getResources().getDisplayMetrics().density);

  public Chips(Context c, AttributeSet a) { super(c, a); }

  private static List<List<View>> split(List<View> all, int width, int gap) {
    List<List<View>> l = new ArrayList<>();
    int x = 0;
    for (View v : all) {
      int w = v.getMeasuredWidth();
      if (l.isEmpty() || x + gap + w > width) { l.add(new ArrayList<>()); x = w; } else x += gap + w;
      l.get(l.size() - 1).add(v);
    }
    return l;
  }
  @Override protected void onMeasure(int ws, int hs) {
    int width = MeasureSpec.getSize(ws), height = 0, most = 0;
    List<View> all = new ArrayList<>();
    for (int i = 0; i < getChildCount(); i++) {
      View v = getChildAt(i);
      if (v.getVisibility() == GONE) continue;
      v.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.AT_MOST), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
      most = Math.max(most, v.getMeasuredWidth());
      all.add(v);
    }
    lines.clear();
    lines.addAll(split(all, width, gap));
    // the narrowest it could be with as many lines: that shares them out
    int from = most, to = width, count = lines.size();
    while (from < to) { int m = (from + to) / 2; if (split(all, m, gap).size() > count) from = m + 1; else to = m; }
    if (count > 1) { lines.clear(); lines.addAll(split(all, to, gap)); }
    for (List<View> line : lines) {
      int left = width - gap * (line.size() - 1), high = 0;
      for (View v : line) left -= v.getMeasuredWidth();
      for (int i = 0; i < line.size(); i++) {
        View v = line.get(i);
        int more = left / (line.size() - i);
        left -= more;
        v.measure(MeasureSpec.makeMeasureSpec(v.getMeasuredWidth() + more, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
        high = Math.max(high, v.getMeasuredHeight());
      }
      height += high + (height > 0 ? gap : 0);
    }
    setMeasuredDimension(width, height);
  }
  @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
    int y = 0;
    for (List<View> line : lines) {
      int x = 0, high = 0;
      for (View v : line) {
        v.layout(x, y, x + v.getMeasuredWidth(), y + v.getMeasuredHeight());
        x += v.getMeasuredWidth() + gap;
        high = Math.max(high, v.getMeasuredHeight());
      }
      y += high + gap;
    }
  }
}
