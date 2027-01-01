package org.chromium.webapk.centrala_test;

public class Main extends android.app.Activity {
  @Override protected void onCreate(android.os.Bundle b) {
    super.onCreate(b);
    android.widget.TextView v = new android.widget.TextView(this);
    v.setPadding(40, 300, 40, 40);
    v.setText("opened " + getIntent().getDataString());
    setContentView(v);
  }
}
