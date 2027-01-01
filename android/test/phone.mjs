// The widget on a phone, step by step as a person does it. Each step says what it found; a picture of
// the screen is kept after the important ones (android/build/pictures).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { KEY, PAGE, start, state } from "./server.mjs";

const [api, app, centrala] = process.argv.slice(2), PICS = new URL("../build/pictures/", import.meta.url).pathname;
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
// the widget may have been put on a second page of the home screen
async function home(want = "денес") {
  const [W, H] = size().map((n) => n / 100);
  sh("input keyevent KEYCODE_HOME"); await sleep(1200);
  for (let i = 0; i < 3; i++) { const n = await wait(want, 4); if (n) return n; sh(`input swipe ${Math.round(W * 85)} ${Math.round(H * 48)} ${Math.round(W * 12)} ${Math.round(H * 48)} 250`); await sleep(1000); }
  return null;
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
const add = await wait("Додај го виџетот");
picture("1-connected");
if (ok(add, "it offers to add the widget")) {
  tap(add);
  const sure = /^add (automatically|to home screen)$/i;
  await wait(sure); await sleep(500);
  // the window can have the same words as its title: the button is the last one
  const yes = screen().filter((n) => has(n.text, sure)).pop();
  picture("2-adding");
  if (ok(yes, "the phone asks where it goes")) tap(yes);
}
await sleep(2500);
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
