// The widget on a phone, step by step as a person does it. Each step says what it found; a picture of
// the screen is kept after the important ones (android/build/pictures).
import { adb, app, begin, centrala, connect, find, finish, has, home, lists, ok, old, picture, press, put, reach, restart, screen, sh, size, sleep, slide, soft, tap, turn, until, wait } from "./phone.mjs";
import { id, KEY, PAGE, start, state } from "./server.mjs";

// everything inside one of the widgets, wherever on the home screen it is. Its name is what the phone calls it
async function widget(name) {
  const n = await home(name), s = n ? screen() : [], box = n && (find(name, s) || n).box;
  return n && { box, in: s.filter((x) => x.x > box[0] && x.x < box[2] && x.y > box[1] && x.y < box[3]) };
}


await start(8787, "mk");
begin("svc power stayon true", "input keyevent KEYCODE_WAKEUP", "wm dismiss-keyguard", "locksettings set-disabled true");

// Connect, as it is tapped in Centrala. Only where the phone has Chrome: the plain Androids have no browser
const CHROME = "com.android.chrome";
if (soft("shell", "pm path " + CHROME).includes("package:")) {
  soft("shell", 'echo "_ --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line');
  soft("shell", "am set-debug-app --persistent " + CHROME); soft("shell", `pm grant ${CHROME} android.permission.POST_NOTIFICATIONS`);
  const open = async () => {
    for (let i = 0; i < 8; i++) {
      sh(`am start -a android.intent.action.VIEW -d '${PAGE}' ${CHROME}`);
      const n = await wait(/^(Поврзи|No thanks|Got it|Use without an account|Accept & continue|Wait)$/, 15);
      if (n && n.text === "Поврзи") return n; if (n) { tap(n); await sleep(2000); }
    }
    return null;
  };
  const say = async (good, what) => { ok(good, what); if (good) return; picture("chrome"); };
  await say(await open(), "Chrome: Centrala is open");
  await press("Поврзи"); await say(await wait("Ја нема апликацијата", 40), "Chrome: Connect with no widget app on the phone comes back and says so");
  adb("install", "-r", app);
  await open(); await press("Поврзи"); await say(await wait("Поврзан ✓", 40), "Chrome: Connect opens the widget app, and it is connected"); picture("0-from-chrome");
  sh("pm clear mk.centrala.widget"); await open(); await press("Отвори ја"); await say(await wait("Поврзан ✓", 40), "Chrome: so does the link for a second try");
  sh("pm clear mk.centrala.widget");
}
// The version people have on their phones now: its widget has to live through the update
if (old) {
  soft("uninstall", "mk.centrala.widget"); adb("install", old);
  for (let i = 0; i < 12; i++) { connect(KEY, "mk"); if ((await wait(/^(Поврзан ✓|Нема сигнал)$/))?.text === "Поврзан ✓") break; await sleep(3000); }      // perhaps no network yet
  const now = () => sh("dumpsys package mk.centrala.widget").match(/versionCode=(\d+)/)?.[1], was = now();
  await put(find("Среден") ? "Среден" : "Додај го виџетот", "the widget of version " + was);
  if (ok(await home("Видео надзор"), `version ${was}: the widget is on the home screen`)) {
    await press("Освежи"); await sleep(2000); state.asked.length = 0;                          // refreshed right before it
    adb("install", "-r", app); const told = () => state.asked.some((x) => x.endsWith("&v=" + now()));
    for (let i = 0; i < 20 && !told(); i++) await sleep(1000);
    ok(told(), "updated: the server hears of it at once, without a tap", state.asked);
    ok(await home("Видео надзор"), `updated to version ${now()}: the widget is still where it was`); picture("0-updated");
  }
  adb("uninstall", "mk.centrala.widget"); await sleep(1500);
}
adb("install", "-r", app); adb("install", "-r", centrala); soft("logcat", "-c"); soft("logcat", "-b", "crash", "-c");

sh("am start -n mk.centrala.widget/.MainActivity");
ok(await wait(/Not connected yet|Сè уште не е поврзан/), "opened by itself it says it is not connected");
connect("x".repeat(43), "mk");
// a phone that has just started may have no network yet: then it says that, and can be asked again
for (let i = 0; i < 20 && (await wait(/^(Оваа врска повеќе не важи|Нема сигнал)$/))?.text === "Нема сигнал"; i++) { await sleep(3000); const again = find("Обиди се пак"); if (again) tap(again); await sleep(1500); }
ok(await wait("Оваа врска повеќе не важи"), "a link that no longer works says so");
connect(KEY, "mk"); soft("shell", "settings put system accelerometer_rotation 0; settings put system user_rotation 1");
ok(await wait("Поврзан ✓"), "the link from Centrala connects it, in the language of Centrala, also when the phone is turned meanwhile");
soft("shell", "settings put system user_rotation 0"); await sleep(1500);
ok(await wait("Додај го виџетот") && find("Мал") && find("Среден") && find("Голем"), "it offers the widget in three sizes");
picture("1-connected");
const medium = await put("Среден", "Medium", "2-adding");
let w = await home();
picture("3-home");
if (!ok(w, "the widget is on the home screen")) process.exit(1);
let s = screen();
// on a narrow one the time stands before the second line: „09:00 · Маркет Сонце, Центар“
for (const t of ["4", "1 доцни", "09:00", "Видео надзор", "Маркет Сонце, Центар", "10:00", "Замени батерија"]) ok(find(new RegExp(`(^| · )${t}($| · )`), s), `it shows „${t}“`);
ok(find("Нова задача со глас", s) && find("Нова задача", s) && find("Освежи", s), "its buttons have names for people who do not see them");
const label = soft("shell", "dumpsys package mk.centrala.widget | grep -m1 versionName").trim();
ok(state.asked.some((x) => /^GET \/widget\?day=\d{4}-\d\d-\d\d&time=\d\d:\d\d&v=\d+$/.test(x)), `it told the server its day, time and version (${label})`, state.asked);

async function opens(want, address) {
  await home(); await press(want);
  ok(await wait("opened https://app.example/" + address), `and opens ${address || "Centrala"} in the installed Centrala`);
}
await opens("Видео надзор", "?job=00000000-0000-4000-8000-000000000011");
picture("4-opened");
for (const [what, sign] of [["Нова задача со глас", "the microphone"], ["Нова задача", "+"]]) {      // the rest of it is in add.mjs
  await home(); await press(what); const n = await wait(/^(Додади|While using the app|Allow)$/i);
  ok(n && !find(/^opened /), sign + " opens its small window, and not Centrala");
  for (let i = 0; i < 3 && !find("Освежи"); i++) { sh("input keyevent KEYCODE_BACK"); await sleep(1200); }
}
ok(/JOB #u0a\d+\/(11|14|25)\b[\s\S]*mk\.centrala\.widget/.test(sh("dumpsys jobscheduler mk.centrala.widget || true")), "and a refresh is planned for when the person is back");

state.more.push("Нова од тестот");
await home(); await press("Освежи");
ok(await wait("Нова од тестот"), "↻ brings a new task");
state.signal = false; await press("Освежи");
ok(await wait(/^нема сигнал( · \d\d:\d\d)?$/, 40), "with no signal it says so");
ok(find(/^Освежен \d\d:\d\d, нема сигнал$/), "and from when the day on it is, also for people who do not see it");
ok(find("Нова од тестот"), "the list is still there");
picture("5-no-signal");
state.signal = true;
await press("Освежи");
ok(await wait(/^Освежен \d\d:\d\d$/, 30), "and it is right again when the signal is back");

// ---- a task ticked: its circle, and its ✓ for a mistake
const ticked = (want, secs = 20) => until(() => state.done.some((x) => x.done === id(1)) === want, secs);
const today = () => sh("date +%Y-%m-%d").trim();
await home("Означи како готова: Замени батерија"); s = screen(); ok(find(/^5$/, s) && find("Означи како готова: Нова од тестот", s) && !find("Означи како готова: Видео надзор", s), "each task has a circle to be ticked, a job has none"); picture("5-circles");
await press("Означи како готова: Замени батерија"); ok(await wait("Врати: Замени батерија", 8) && find(/^4$/) && find("Замени батерија"), "ticked: it stays with its ✓, and there is one less"); ok(!find(/^opened /), "Centrala stays closed");
ok(await ticked(true) && state.done[0].on === today(), "the server has it, for today", state.done); await sleep(2500); ok(find("Врати: Замени батерија") && find(/^4$/), "the day without it has come, and it can still be taken back"); picture("5-ticked");
await press("Врати: Замени батерија"); ok(await wait("Означи како готова: Замени батерија", 8) && find(/^5$/), "the ✓ tapped: it is there again"); ok(await ticked(false), "also on the server", state.done); await sleep(1500);
state.signal = false; await press("Означи како готова: Замени батерија"); ok(await wait("Врати: Замени батерија", 8) && find(/^4$/), "with no signal it is ticked all the same"); ok(await wait(/нема сигнал/, 40), "(there is none)"); ok(find("Врати: Замени батерија") && !state.done.length, "and waits on the phone"); picture("5-ticked-no-signal");
state.signal = true; ok(await ticked(true, 150), "a signal: it is sent by itself", state.done); ok(await wait(/^Освежен \d\d:\d\d$/, 15), "and the widget is right again");
await press("Освежи"); ok(await until(() => !find("Замени батерија"), 15), "↻: what is done makes room"); state.done = []; await press("Освежи"); ok(await wait("Означи како готова: Замени батерија", 15), "(as it was before)");

// ---- not all the lines have room: the list moves with the finger
const LAST = "Стара понуда", top = () => find("Нова од тестот"), moved = () => { const l = lists()[0]; return l && screen().filter((n) => n.text && n.box[1] > l.box[1] && n.box[3] < l.box[3]).map((n) => n.text + n.box[1]).join("|"); };
await home("Освежи"); s = screen(); if (ok(lists(s).length === 1 && find(/^вкупно 6$/, s), "six lines do not have room: they are in a list, and it says how many they are")) {
  ok(top() && !find(LAST, s), "the late one is the last, out of sight"); picture("5-list");
  { const l = lists(s)[0], t = s.filter((n) => n.text && n.box[1] >= l.box[1] && n.box[3] <= l.box[3]), cut = Math.max(...t.map((n) => n.box[3])); ok(l.box[3] - cut < 4, "and a line is cut in half, so it is seen that there are more", [l.box, cut]); }
  await slide(lists()[0], true); ok(!top() && find("Освежи") && find("Нова задача"), "a finger moves it, and the rest of the widget stays"); ok(!find(/^opened /) && lists().length === 1, "nothing opens, and the home screen stays");
  ok(await reach(LAST), "further down is the last one"); picture("5-list-end"); let at = moved(); await sleep(1500); ok(moved() === at, "it stays there");
  await press("Означи како готова: " + LAST); ok(await wait("Врати: " + LAST, 8) && await until(() => state.done.length === 1, 15), "ticked there: the server has it", state.done); await sleep(3000); ok(find("Врати: " + LAST) && !top(), "and the list is where it was"); picture("5-list-ticked");
  await press("Врати: " + LAST); ok(await wait("Означи како готова: " + LAST, 8) && await until(() => !state.done.length, 15), "the ✓ tapped there: taken back", state.done); await sleep(3000);
  at = moved(); await press("Освежи"); await sleep(4000); ok(moved() === at, "↻: it is still where it was", [moved(), at]);
  await press(LAST); ok(await wait("opened https://app.example/?task=" + id(3)), "a tap on a line opens it in Centrala"); ok(await home("Освежи") && await reach("Нова од тестот"), "and back to the top");
  // left and right is the home screen's, also over the list: the same as beside the widget, where there is a page to turn to
  const [W, H] = size(), side = async (y, on) => { sh(`input swipe ${Math.round(W * (on ? 0.88 : 0.15))} ${y} ${Math.round(W * (on ? 0.15 : 0.88))} ${y} 250`); await sleep(1500); const went = !find("Освежи"); await home("Освежи"); return went; };
  s = screen(); const beside = [0.7, 0.62, 0.54, 0.45, 0.3].map((f) => Math.round(f * H)).find((y) => !s.some((n) => (n.text || n.desc) && n.box[1] < y && n.box[3] > y && n.box[3] - n.box[1] < H * 0.7)), l = lists(s)[0].box;
  const on = !beside ? null : await side(beside, true) ? true : await side(beside, false) ? false : null;
  if (on !== null) ok(await side(Math.round((l[1] + l[3]) / 2), on), `to the ${on ? "left" : "right"} over the list turns the page`); else console.log("- there is no other page to turn to");
  // few lines: no list, and a swipe up over them opens the phone's apps
  for (const n of [1, 2, 3, 50]) state.done.push({ done: id(n), on: today() });
  await press("Освежи"); ok(await until(() => !lists().length, 15) && find("Видео надзор") && !find(/^вкупно/), "few lines: nothing to move"); picture("5-few");
  const v = find("Стан 1"); sh(`input swipe ${Math.round(W / 2)} ${Math.round(v.y)} ${Math.round(W / 2)} ${Math.max(10, Math.round(v.y - H * 0.4))} 90`);      // the widget is high up: a short and quick one await sleep(2000); const apps = !find("Освежи"); picture("5-few-swiped"); console.log(apps ? "✓ a swipe up over them opens the phone's apps" : "- a swipe up over them opened nothing");
  state.done = []; await home("Освежи"); await press("Освежи"); ok(await until(() => lists().length === 1, 15) && top(), "and the list is there again");
}

// made bigger with the finger: hold it, then pull its lower edge down
w = await home("Освежи"); s = screen();
const low = Math.max(...s.filter((n) => has(n.desc, "Освежи")).map((n) => n.box[3]));
const [W, H] = size(), hold = Math.round(w.x - W * 0.28);
sh(`input swipe ${hold} ${Math.round(w.y)} ${hold} ${Math.round(w.y)} 1400`); await sleep(1200); picture("6-held");
sh(`input swipe ${W / 2} ${low + Math.round(H * 0.009)} ${W / 2} ${low + Math.round(H * 0.28)} 900`); await sleep(1500); picture("7-bigger"); sh("input keyevent KEYCODE_BACK"); await sleep(1500);
console.log(await wait("Задачи", 10) ? "✓ made bigger, it shows a number for tasks, jobs and guests" : "- this home screen did not let the test make it bigger");

// the small and the big one beside it
const wide = (x) => (x.box[2] - x.box[0]) / W, high = (x) => (x.box[3] - x.box[1]) / H, see = (x, t) => find(new RegExp(`(^| · )${t}($| · )`), x.in), about = (x) => `${Math.round(wide(x) * 100)} % wide, ${Math.round(high(x) * 100)} % high`;
const small = await put("Мал", "Small", "7-adding-small"), a = await widget("Small"); picture("7-small");
if (ok(a, "the small one is there")) { ok(see(a, "5") && see(a, "1 доцни") && find("Нова задача", a.in), "with how much there is today"); ok(!see(a, "09:00") && wide(a) < 0.62, "and no list: it is small (" + about(a) + ")"); }
const large = await put("Голем", "Big", "7-adding-big"), b = await widget("Big"); picture("7-big");
if (ok(b, "the big one is there")) { ok(see(b, "Задачи") && see(b, "Работи") && see(b, "Гости"), "with a number for tasks, jobs and guests"); ok(see(b, "Видео надзор") && see(b, "Замени батерија") && see(b, "Нова од тестот"), "and the day"); ok(wide(b) > 0.8 && high(b) > 0.33, "it is big (" + about(b) + ")"); }
if (!medium || !small || !large) console.log("- this phone did not say how many squares each has"); else ok(/^2.*2$/.test(small) && /^[45].*2$/.test(medium) && /^[45].*4$/.test(large), `the phone calls them ${small}, ${medium} and ${large}`);
// with more lines than it has room for, its list moves as well
for (let i = 1; i < 7; i++) state.more.push("Ред " + i);
await home("Освежи"); await press("Освежи"); await sleep(3000);
const b1 = await widget("Big"), list = b1 && lists(b1.in)[0];
if (ok(list && see(b1, "вкупно 12"), "twelve lines: the big one has a list too")) { picture("7-big-list"); ok(await reach(LAST, lists().findIndex((n) => String(n.box) === String(list.box))), "a finger moves it to the last one"); picture("7-big-list-end"); }
state.more.splice(1); await home("Освежи"); await press("Освежи"); await sleep(3000);
// one tap on ↻ is for all of them
state.more.push("Уште една"); await home("Освежи"); await press("Освежи"); await sleep(3000);
const b2 = await widget("Big"); ok(b2?.in.some((n) => n.text === "Уште една"), "↻ on one refreshes the big one");
const a2 = await widget("Small"); ok(a2?.in.some((n) => n.text === "6"), "and the small one" + (a2 ? "" : ", which was not found"));
state.more.pop(); await home("Освежи"); await press("Освежи"); await sleep(3000);

// the phone's own list of widgets has the three. It opens where a finger is held on an empty spot
sh("input keyevent KEYCODE_HOME"); await sleep(1200);
for (let page = 0, l = null; page < 4 && !l; page++) {
  const on = screen(), free = (y) => !on.some((n) => (n.text || n.desc) && n.box[1] < y && n.box[3] > y && n.box[3] - n.box[1] < H * 0.7);
  for (const y of [0.7, 0.62, 0.54, 0.45, 0.3].map((f) => Math.round(f * H)).filter(free)) {
    sh(`input swipe ${W / 2} ${y} ${W / 2} ${y} 1200`); l = await wait(/^widgets$/i, 3);
    if (l) { tap(l); await sleep(2000); break; }
    sh("input keyevent KEYCODE_BACK"); await sleep(800);
  }
  if (!l) await turn(page === 0);        // on, and then back past where it was
}
for (let i = 0; i < 6 && !find("Centrala widget"); i++) { sh(`input swipe ${W / 2} ${Math.round(H * 0.8)} ${W / 2} ${Math.round(H * 0.45)} 400`); await sleep(1200); }
const own = find("Centrala widget"); if (own) { if (!find("Small")) tap(own); await sleep(3000); }
const listed = new Set(), look = () => screen().filter((n) => /^(Small|Medium|Big)$/.test(n.text)).forEach((n) => listed.add(n.text));
if (own) { look(); picture("7-list"); for (let i = 0; i < 3 && listed.size < 3; i++) { sh(`input swipe ${W / 2} ${Math.round(H * 0.8)} ${W / 2} ${Math.round(H * 0.42)} 600`); await sleep(1500); look(); picture("7-list-" + (i + 2)); } }
if (!own) console.log("- this phone's list could not be opened by the test"); else ok(listed.size === 3, "the phone's list has all three: " + [...listed].join(", "));
for (let i = 0; i < 3; i++) { sh("input keyevent KEYCODE_BACK"); await sleep(500); }

soft("shell", "cmd uimode night yes"); await sleep(2500); await home("Освежи"); picture("8-dark"); ok(find("Видео надзор"), "in the dark it is all there");
soft("shell", "cmd uimode night no"); await sleep(2500);

state.on = false; await home(/^(Освежи|Исклучен од Централа)$/); await press("Освежи", "Исклучен од Централа");
ok(await wait("Исклучен од Централа"), "switched off in Centrala: the day is gone from the phone");
picture("9-switched-off");
state.on = true; connect(KEY, "mk"); ok(await wait("Поврзан ✓"), "connected again");
adb("install", "-r", app); ok(await home("Видео надзор"), "a newer version over the old one: the widget stays");

// and after the phone is switched off and on
await restart(); await sleep(15000); sh("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard; input keyevent 82");
ok(await home("Видео надзор"), "after a restart it is there again"); picture("10-after-restart");

sh("am start -n mk.centrala.widget/.MainActivity"); await press("Прекини врска");
await sleep(1000); const leave = screen().filter((n) => /^прекини врска$/i.test(n.text)).pop(); if (ok(leave, "it asks before it disconnects")) tap(leave);
ok(await wait("Сè уште не е поврзан"), "disconnected"); await sleep(1500); ok(state.asked.some((x) => x.startsWith("DELETE ")) && !state.on, "and the server is told"); ok(await home("Сè уште не е поврзан"), "the widget shows nothing more of the day");

const loud = adb("logcat", "-d").split("\n").filter((l) => /AppWidgetHostView|RemoteViews/.test(l) && /Exception|Error|couldn't/i.test(l)); ok(!loud.length, "the home screen found nothing wrong with it", loud.slice(0, 10));
finish();
