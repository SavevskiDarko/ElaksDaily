# The widget for the phone's home screen, and the alarm on its whole screen

Centrala is a web app, and a web app cannot give a phone a widget, or ring like an alarm clock. So this is a
small Android app beside it: it shows today's tasks, jobs and guests, opens Centrala where it is tapped, adds
a task and ticks one without opening it, and rings for what has a time. It has no libraries and no Gradle; `build.sh` makes
it out of the files here.

| | |
|---|---|
| `src/…/CentralaWidget.java` | the widget as Android sees it: added, stretched, refreshed. In the phone's list it is the medium one |
| `src/…/SmallWidget.java`, `BigWidget.java`, `Size.java` | the other two in the phone's list, and how big each is when it is put down |
| `src/…/Render.java` | draws the day in the size the widget has |
| `src/…/LinesService.java` | gives the lines to the list that moves |
| `src/…/MainActivity.java` | the app's one page: connect, add one of the three, refresh, disconnect; try the alarm, and allow what it needs |
| `src/…/OpenActivity.java` | a tap: opens that place in Centrala. A tap in the list that moves comes here first |
| `src/…/AddActivity.java` | the + and the microphone: a small window over the home screen for a new task. `Chips.java` and `Wave.java` are drawn in it |
| `src/…/Ear.java` | listens, with the phone's own speech service |
| `src/…/Words.java` | “tomorrow at ten”: the day, the hour and the area in what was written or said, as `parseSpoken` in `index.html` understands them |
| `src/…/Waiting.java` | tasks added here that Centrala does not have yet |
| `src/…/Ticks.java` | tasks ticked here, on the widget or on the alarm |
| `src/…/Net.java`, `Store.java` | asks the server, keeps the last answer |
| `src/…/RefreshJob.java` | refreshes planned for later |
| `src/…/Ring.java` | the alarm's times: what rings when, how often, and what has been answered |
| `src/…/RingReceiver.java`, `RingService.java` | the minute has come; the sound and the shaking |
| `src/…/RingActivity.java`, `Banner.java` | the whole screen; the banner and the other notifications |
| `src/…/Newer.java` | the few calls Android 8 does not have yet |
| `src/…/Say.java` | its few words, in the language Centrala has on this phone |

**What it shows is decided on the server**: `supabase/functions/widget` puts the day together, for the person
whose key the phone has (`widget_keys`, migration 0016). A word or a rule changed there needs no new app.

**The list.** When not all the lines have room, they are in a list that moves with the finger, and under it stands
how many there are. The last one in sight is always cut in half, so that it is seen that there are more. Android 12
and newer get the lines together with the widget; older ones ask `LinesService` for them. With few lines there is
no list at all: a home screen leaves every swipe up or down to a widget with a list in it, and then the phone's apps
do not open there. The server sends 40 lines at most (`MAX_LINES` in `day.ts`), because a widget may weigh only so much.

**When it refreshes.** Every half hour while the phone is in use, after a tap that opened Centrala, and with ↻.
While the phone sleeps or saves its battery, Android keeps an app offline even when it asks by Android's own half
hour, or because ↻ was tapped. That is not "no signal", and the widget does not say so. Every refresh plans the next
one as an alarm (`next` in `CentralaWidget.java`), because after an alarm the app may go online for some seconds.
That alarm wakes nothing: on a sleeping phone it waits, and comes when the phone is picked up.

**A new task.** The + and the microphone open a small window, and Centrala stays closed. What is written or said
is understood on the phone, by the same rules as in Centrala: `node android/test/words.mjs` lets both hear the
same sentences, and fails when one of them understands something else, so change `Words.java` and `parseSpoken`
together. A task is kept on the phone first and then sent to the same function (`add.ts`), with a number of its
own, so it is never lost and never there twice. With no signal it waits; the widget shows it as not sent yet.
The microphone asks Google's speech service as Chrome does for Centrala, because only that knows Macedonian.

**Done.** A task's line has a circle when the server gives it a `tick`: the day that is for when it repeats, or
`once`. A tap is kept on the phone first, drawn at once, and then sent to the same function (`done.ts`), which writes
what `toggleTask` in `index.html` writes. For five minutes, or until ↻, the line stays with a ✓ that takes it back. Done on the
alarm is the same; its Undo is in a notification for as long. Jobs, guests and “close the day” are opened in Centrala.

**The alarm.** What rings is chosen in Centrala (Settings → Widget and alarm), kept in `widget_keys.prefs.alarm`,
and put together by the same function: today's and tomorrow's alarms, each with its minute and its words. The
phone keeps the times itself, as an alarm clock does, so it rings with no signal too, and after a restart before
anybody has unlocked the phone. It asks the server every half hour from 05:00 to 23:00, and two minutes before
it rings. A locked phone is filled by the alarm; on one in use Android allows only a banner at the top. It rings
for a minute, three times with five minutes between, and then says that it was missed.

**To change the app itself:** change it, raise the number in `version`, and push. GitHub
(`.github/workflows/widget-app.yml`) tries it on Android 8, 12 and 15, signs it, and puts
`centrala-widget.apk` next to `index.html`. Settings → Widget and alarm then offers the newer one. Do not rename
`CentralaWidget`, `SmallWidget` or `BigWidget`: a widget on somebody's home screen goes by that name.

**The samples** in the phone's list are `res/layout/preview*.xml`; phones before Android 12 show a picture of
them instead (`res/drawable-nodpi/preview_*image.png`), so after a change draw those again.

**The signature.** Phones take a newer version only with the signature they know. The key is made from
`WIDGET_KEY`, a secret of the GitHub project (30 or more random letters and numbers), and `cert.pem` is its
public half. Never change that secret: every phone would have to remove the widget app and install it again.

**By hand:** `ANDROID_HOME=… android/build.sh` builds it, unsigned. `android/test/phone.sh 35 google_apis widgets`
makes a phone and tries the widgets on it; with `add` at the end, the window for a new task; with `sleep`, the
widget on a phone that sleeps or saves its battery; with `alarm-1` or `alarm-2`, the alarm.
