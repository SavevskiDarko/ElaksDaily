package mk.centrala.widget;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.util.AttributeSet;
import android.view.View;

/** How loud it is, while the microphone listens: the phone hears, and the person sees that it does. */
public final class Wave extends View {
  private final float[] bars = new float[15];
  private final Paint amber = new Paint(Paint.ANTI_ALIAS_FLAG);

  public Wave(Context c, AttributeSet a) { super(c, a); amber.setColor(c.getColor(R.color.amber)); }

  void still() { java.util.Arrays.fill(bars, 0); invalidate(); }
  void loud(float how) {
    System.arraycopy(bars, 1, bars, 0, bars.length - 1);
    bars[bars.length - 1] = how;
    invalidate();
  }
  @Override protected void onDraw(Canvas c) {
    float k = getResources().getDisplayMetrics().density, w = 4 * k, step = 9 * k, x = (getWidth() - step * (bars.length - 1) - w) / 2, mid = getHeight() / 2f;
    for (int i = 0; i < bars.length; i++) {
      float h = Math.max(w, Math.min(getHeight(), (0.14f + 0.86f * bars[i]) * getHeight())) / 2;
      c.drawRoundRect(x + i * step, mid - h, x + i * step + w, mid + h, w / 2, w / 2, amber);
    }
  }
}
