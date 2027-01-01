// The widget on a phone, step by step as a person does it. Each step says what it found; a picture of
// the screen is kept after the important ones (android/build/pictures).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { KEY, PAGE, start, state } from "./server.mjs";

const [api, app, centrala, old] = process.argv.slice(2), PICS = new URL("../build/pictures/", import.meta.url).pathname;
const adb = (...a) => execFileSync("adb", a, { encoding: "utf8", maxBuffer: 1e8 }), sh = (c) => adb("shell", c);
// for what may fail without harm: a setting this Android does not know, a log that cannot be emptied
const soft = (...a) => { try { return adb(...a); } catch { return ""; } };
const SLOW = Number(process.env.SLOW || 1);      // for a computer that has to play the phone without help
const sleep = (ms) => new Promise((r) => setTimeout(r, ms * SLOW));
const unxml = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

// what is on the screen: every text, and where it is
function screen() {
  for (let i = 0; i < 5; i++) {
    try {
      sh("rm -f /sdcard/w.xml; uiautomator dump /sdcard/w.xml >/dev/null 2>&1");
      const xml = sh("cat /sdcard/w.xml");
      const all = [...xml.matchAll(/<node [^>]*>/g)].map(([n]) => {
        const at = (k) => unxml((new RegExp(` ${k}="([^"]*)"`).exec(n) || [])[1] || ""), b = at("bounds").match(/\d+/g).map(Number);
        return { text: at("text"), desc: at("content-desc"), id: at("resource-id"), pkg: at("package"), x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, box: b };
      });
      if (all.length) return all;
    } catch { /* the screen was moving */ }
  }
  return [];
}
const has = (v, want) => (want instanceof RegExp ? want.test(v) : v === want);
const find = (want, s = screen()) => s.find((n) => has(n.text, want) || (n.desc && has(n.desc, want)));
async function wait(want, secs = 25) {
  for (const end = Date.now() + secs * 1000 * SLOW; ; await sleep(700)) { const n = find(want); if (n || Date.now() > end) return n; }
}
const tap = (n) => sh(`input tap ${Math.round(n.x)} ${Math.round(n.y)}`);
// waits until it is there, and still is a moment later: a screen that has just changed can move once more
async function press(want, done) {
  for (let i = 0; i < 4; i++) {
    if (done && find(done)) return;      // the widget was faster: it had refreshed by itself
    const a = await wait(want, done ? 6 : 25), b = a && (await sleep(300), find(want));
    if (b && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < 4) return tap(b);
  }
  ok(false, `${want} can be tapped`);
}
function picture(name) { mkdirSync(PICS, { recursive: true }); writeFileSync(`${PICS}${api}-${name}.png`, execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 1e8 })); }

let bad = 0;
const ok = (good, what, more) => {
  if (!good) { bad++; picture("wrong-" + bad); console.log("   on the screen:", screen().filter((n) => n.text || n.desc).map((n) => n.text || `[${n.desc}]`).join(" | ")); }
  console.log(`${good ? "✓" : "✗ WRONG:"} ${what}${good || more === undefined ? "" : " — " + JSON.stringify(more)}`);
  return good;
};
const size = () => sh("wm size").match(/(\d+)x(\d+)/).slice(1).map(Number);
const turn = async (on) => { const [W, H] = size().map((n) => n / 100), x = on ? [85, 12] : [12, 85]; sh(`input swipe ${Math.round(W * x[0])} ${Math.round(H * 48)} ${Math.round(W * x[1])} ${Math.round(H * 48)} 250`); await sleep(1000); };
// The widget can be on any page of the home screen, which opens on the page it was left on:
// on to the last page, and then back to the first
async function home(want = "денес") {
  sh("input keyevent KEYCODE_HOME"); await sleep(1200);
  for (let i = 0, on = true, was = ""; i < 6; i++) {
    const n = await wait(want, 3); if (n) return n;
    const now = screen().map((n) => n.text + n.desc + n.box).join();
    if (now === was) on = false;
    was = now; await turn(on);
  }
  return null;
}
// everything inside one of the widgets, wherever on the home screen it is. Its name is what the phone calls it
async function widget(name) {
  const n = await home(name), s = n ? screen() : [], box = n && (find(name, s) || n).box;
  return n && { box, in: s.filter((x) => x.x > box[0] && x.x < box[2] && x.y > box[1] && x.y < box[3]) };
}
// adds one from the app's page, and says yes where the phone asks
async function put(tile, name, pic) {
  sh("am start -n mk.centrala.widget/.MainActivity");
  const n = await wait(tile), sure = /^add (automatically|to home screen)$/i;
  if (!ok(n, `„${tile}“ can be chosen`)) return null;
  tap(n); await wait(sure); await sleep(700);
  // the window can have the same words as its title: the button is the last one
  const s = screen(), yes = s.filter((n) => has(n.text, sure)).pop(), big = (s.find((n) => /^\d\s*×\s*\d$/.test(n.text)) || {}).text;
  if (pic) picture(pic);
  if (!ok(yes, `the phone asks where „${name}“ goes` + (big ? `, and calls it ${big}` : ""))) return null;
  tap(yes); await sleep(2500);
  return big || "";
}
const connect = (k, l) => sh(`am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d 'centrala-widget://connect?k=${k}&l=${l}'`);

await start(8787, "mk");
for (const c of ["svc power stayon true", "input keyevent KEYCODE_WAKEUP", "wm dismiss-keyguard", "locksettings set-disabled true",
  ...["window_animation", "transition_animation", "animator_duration"].map((a) => `settings put global ${a}_scale 0`)]) soft("shell", c);
console.log(`Android ${sh("getprop ro.build.version.release").trim()}, ${sh("wm size").trim()}, ${sh("wm density").trim()}`);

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
await opens("Нова задача со глас", "?go=voice");
await opens("Нова задача", "?go=task");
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
adb("reboot"); await sleep(5000); execFileSync("timeout", ["300", "adb", "wait-for-device", "shell", 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done']); await sleep(15000); sh("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard; input keyevent 82");
ok(await home("Видео надзор"), "after a restart it is there again"); picture("10-after-restart");

sh("am start -n mk.centrala.widget/.MainActivity"); await press("Прекини врска");
await sleep(1000); const leave = screen().filter((n) => /^прекини врска$/i.test(n.text)).pop(); if (ok(leave, "it asks before it disconnects")) tap(leave);
ok(await wait("Сè уште не е поврзан"), "disconnected"); await sleep(1500); ok(state.asked.some((x) => x.startsWith("DELETE ")) && !state.on, "and the server is told"); ok(await home("Сè уште не е поврзан"), "the widget shows nothing more of the day");

const crash = adb("logcat", "-d", "-b", "crash").split("\n").filter((l) => /mk\.centrala|AndroidRuntime/.test(l));
ok(!crash.length, "it never stopped working", crash.slice(0, 20)); const loud = adb("logcat", "-d").split("\n").filter((l) => /AppWidgetHostView|RemoteViews/.test(l) && /Exception|Error|couldn't/i.test(l)); ok(!loud.length, "the home screen found nothing wrong with it", loud.slice(0, 10));
console.log(bad ? `${bad} WRONG` : "All right on this phone"); process.exit(bad ? 1 : 0);
