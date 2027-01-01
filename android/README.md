# The widget for the phone's home screen

Centrala is a web app, and a web app cannot give a phone a widget. So this is a small Android app beside it:
it shows today's tasks, jobs and guests, and opens Centrala where it is tapped. It has no libraries and no
Gradle; `build.sh` makes it out of the files here.

| | |
|---|---|
| `src/…/CentralaWidget.java` | the widget as Android sees it: added, stretched, refreshed |
| `src/…/Render.java` | draws the day in the size the widget has |
| `src/…/MainActivity.java` | the app's one page: connect, add, refresh, disconnect |
| `src/…/OpenActivity.java` | a tap: opens that place in Centrala |
| `src/…/Net.java`, `Store.java` | asks the server, keeps the last answer |
| `src/…/RefreshJob.java` | refreshes planned for later |
| `src/…/Say.java` | its few words, in the language Centrala has on this phone |

**What it shows is decided on the server**: `supabase/functions/widget` puts the day together, for the person
whose key the phone has (`widget_keys`, migration 0016). A word or a rule changed there needs no new app.

**To change the app itself:** change it, raise the number in `version`, and push. GitHub
(`.github/workflows/widget-app.yml`) tries it on Android 8, 12 and 15, signs it, and puts
`centrala-widget.apk` next to `index.html`. Settings → Widget then offers the newer one.

**The signature.** Phones take a newer version only with the signature they know. The key is made from
`WIDGET_KEY`, a secret of the GitHub project (30 or more random letters and numbers), and `cert.pem` is its
public half. Never change that secret: every phone would have to remove the widget app and install it again.

**By hand:** `ANDROID_HOME=… android/build.sh` builds it, unsigned. `android/test/phone.sh 35 google_apis`
makes a phone and tries everything on it.
