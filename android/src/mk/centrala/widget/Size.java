package mk.centrala.widget;

/**
 * The widget's three sizes. It is one and the same widget, which shows more the bigger it is; each size is
 * in the phone's list by itself, so that nobody has to find out that it can be pulled.
 */
enum Size {
  SMALL(SmallWidget.class, 164, 190), MEDIUM(CentralaWidget.class, 340, 190), BIG(BigWidget.class, 340, 400);

  final Class<?> widget;
  final int w, h;                                // about how big it is when it is put down
  Size(Class<?> widget, int w, int h) { this.widget = widget; this.w = w; this.h = h; }

  static Size of(Class<?> widget) { for (Size s : values()) if (s.widget == widget) return s; return MEDIUM; }
}
