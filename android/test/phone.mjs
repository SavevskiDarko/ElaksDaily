// The widget on a phone, step by step as a person does it. Each step says what it found; a picture of
// the screen is kept after the important ones (android/build/pictures).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { KEY, start, state } from "./server.mjs";

const [api, app, centrala] = process.argv.slice(2), PICS = new URL("../build/pictures/", import.meta.url).pathname;
const adb = (...a) => execFileSync("adb", a, { encoding: "utf8", maxBuffer: 1e8 }), sh = (c) => adb("shell", c);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
  for (const end = Date.now() + secs * 1000; ; await sleep(700)) { const n = find(want); if (n || Date.now() > end) return n; }
}
const tap = (n) => sh(`input tap ${Math.round(n.x)} ${Math.round(n.y)}`);
function picture(name) { mkdirSync(PICS, { recursive: true }); writeFileSync(`${PICS}${api}-${name}.png`, execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 1e8 })); }

let bad = 0;
const ok = (good, what, more) => {
  if (!good) { bad++; picture("wrong-" + bad); console.log("   on the screen:", screen().filter((n) => n.text || n.desc).map((n) => n.text || `[${n.desc}]`).join(" | ")); }
  console.log(`${good ? "✓" : "✗ WRONG:"} ${what}${good || more === undefined ? "" : " — " + JSON.stringify(more)}`);
  return good;
};
// the widget may have been put on a second page of the home screen
async function home(want = "денес") {
  sh("input keyevent KEYCODE_HOME"); await sleep(1200);
  for (let i = 0; i < 3; i++) { const n = await wait(want, 4); if (n) return n; sh("input swipe 900 1100 150 1100 250"); await sleep(1000); }
  return null;
}
const connect = (k, l) => sh(`am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d 'centrala-widget://connect?k=${k}&l=${l}'`);

await start(8787, "mk");
sh("svc power stayon true; input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard; settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; locksettings set-disabled true");
adb("install", "-r", app); adb("install", "-r", centrala); sh("logcat -c");
console.log(`Android ${sh("getprop ro.build.version.release").trim()}, ${sh("wm size").trim()}, ${sh("wm density").trim()}`);

sh("am start -n mk.centrala.widget/.MainActivity");
ok(await wait(/Not connected yet|Сè уште не е поврзан/), "opened by itself it says it is not connected");
connect("x".repeat(43), "mk");
ok(await wait("Оваа врска повеќе не важи"), "a link that no longer works says so");
connect(KEY, "mk");
ok(await wait("Поврзан ✓"), "the link from Centrala connects it, in the language of Centrala");
picture("1-connected");

const add = find("Додај го виџетот");
if (ok(add, "it offers to add the widget")) {
  tap(add);
  const yes = await wait(/^add (automatically|to home screen)$/i);
  picture("2-adding");
  if (ok(yes, "the phone asks where it goes")) tap(yes);
}
await sleep(2500);
let w = await home();
ok(w, "the widget is on the home screen");
picture("3-home");
let s = screen();
for (const t of ["4", "1 доцни", "09:00", "Видео надзор", "Маркет Сонце, Центар", "10:00", "Замени батерија"]) ok(find(t, s), `it shows „${t}“`);
ok(find("Нова задача со глас", s) && find("Нова задача", s) && find("Освежи", s), "its buttons have names for people who do not see them");
const label = sh("dumpsys package mk.centrala.widget | grep -m1 versionName").trim();
ok(state.asked.some((x) => /^GET \/widget\?day=\d{4}-\d\d-\d\d&time=\d\d:\d\d&v=\d+$/.test(x)), `it told the server its day, time and version (${label})`, state.asked);

async function opens(want, address) {
  await home(); const n = find(want);
  if (!ok(n, `${want} can be tapped`)) return;
  tap(n); ok(await wait("opened https://app.example/" + address), `and opens ${address || "Centrala"} in the installed Centrala`);
}
await opens("Видео надзор", "?job=00000000-0000-4000-8000-000000000011");
picture("4-opened");
await opens("Нова задача со глас", "?go=voice");
await opens("Нова задача", "?go=task");
ok(/JOB #u0a\d+\/(11|14|25)\b[\s\S]*mk\.centrala\.widget/.test(sh("dumpsys jobscheduler mk.centrala.widget || true")), "and a refresh is planned for when the person is back");

state.more.push("Нова од тестот");
await home(); tap(find("Освежи"));
ok(await wait("Нова од тестот"), "↻ brings a new task");
state.signal = false; tap(find("Освежи"));
ok(await wait(/^нема сигнал · \d\d:\d\d$/, 40), "with no signal the day stays, and it says from when it is");
ok(find("Нова од тестот"), "the list is still there");
picture("5-no-signal");
state.signal = true;
ok(await wait(/^\d\d:\d\d$/, 5) && await (async () => { tap(find("Освежи")); for (let i = 0; i < 20; i++) { if (!find(/нема сигнал/)) return true; await sleep(700); } return false; })(), "and it is right again when the signal is back");

// made bigger with the finger: hold it, then pull its lower edge down
w = await home("Освежи"); s = screen();
const box = s.filter((n) => n.pkg && /launcher/i.test(n.pkg)).map((n) => n.box), low = Math.max(...s.filter((n) => has(n.desc, "Освежи")).map((n) => n.box[3]));
sh(`input swipe ${Math.round(w.x - 300)} ${Math.round(w.y)} ${Math.round(w.x - 300)} ${Math.round(w.y)} 1400`); await sleep(1200); picture("6-held");
{ const size = sh("wm size").match(/(\d+)x(\d+)/).slice(1).map(Number); sh(`input swipe ${size[0] / 2} ${low + 20} ${size[0] / 2} ${low + 620} 900`); await sleep(1500); sh("input tap 20 200"); await sleep(1500); }
console.log(find("Задачи") ? "✓ made bigger, it shows a number for tasks, jobs and guests" : "- this home screen did not let the test make it bigger", box.length);
picture("7-bigger");

sh("cmd uimode night yes"); await sleep(2500); await home("Освежи"); picture("8-dark"); ok(find("Видео надзор"), "in the dark it is all there");
sh("cmd uimode night no");

state.on = false; await home("Освежи"); tap(find("Освежи"));
ok(await wait("Исклучен од Централа"), "switched off in Centrala: the day is gone from the phone");
picture("9-switched-off");
state.on = true; connect(KEY, "mk"); ok(await wait("Поврзан ✓"), "connected again");
adb("install", "-r", app); ok(await home("Видео надзор"), "a newer version over the old one: the widget stays");

// and after the phone is switched off and on
adb("reboot"); await sleep(5000); execFileSync("timeout", ["300", "adb", "wait-for-device", "shell", 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done']); await sleep(15000); sh("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard; input keyevent 82");
ok(await home("Видео надзор"), "after a restart it is there again"); picture("10-after-restart");

sh("am start -n mk.centrala.widget/.MainActivity"); tap(await wait("Прекини врска"));
await sleep(1000); const sure = screen().filter((n) => /^прекини врска$/i.test(n.text)).pop(); tap(sure);
ok(await wait("Сè уште не е поврзан"), "disconnected"); await sleep(1500); ok(state.asked.some((x) => x.startsWith("DELETE ")) && !state.on, "and the server is told"); ok(await home("Сè уште не е поврзан"), "the widget shows nothing more of the day");

const crash = adb("logcat", "-d", "-b", "crash").split("\n").filter((l) => /mk\.centrala|AndroidRuntime/.test(l));
ok(!crash.length, "it never stopped working", crash.slice(0, 20)); const loud = adb("logcat", "-d").split("\n").filter((l) => /RemoteViews|AppWidget/.test(l) && /Exception|Error|couldn't/i.test(l)); ok(!loud.length, "the home screen found nothing wrong with it", loud.slice(0, 10));
console.log(bad ? `${bad} WRONG` : "All right on this phone"); process.exit(bad ? 1 : 0);
