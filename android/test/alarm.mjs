// The whole-screen alarm on a phone, in two halves that are tried side by side. 1: it is turned on, and answered with
// every button, on a phone locked with a PIN and on one in use; what a phone can take away; turned off. 2: nobody is
// there - deep sleep, no signal, an update and a restart meanwhile. An hour passes in a second: the test sets the clock.
import { execFileSync } from "node:child_process";
import { adb, api, app, begin, centrala, connect, find, finish, ok, part, picture, press, screen, sh, sleep, soft, tap, wait } from "./phone.mjs";
import { KEY, start, state } from "./server.mjs";

const PIN = "1234", LIVE = "Вклучен е ✓", T = (n, title, time, date) => ({ n, title, time, date });
const open = (what) => sh(`am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d 'centrala-widget://${what}'`);
async function until(f, secs) { for (const end = Date.now() + secs * 1000; ; await sleep(500)) { const v = f(); if (v || Date.now() > end) return v; } }
// the phone says itself what sounds: an alarm, as loud as its alarms are (Android 8 says 4 for USAGE_ALARM)
const players = () => sh("dumpsys audio").split("\n").filter((l) => /state:\w+/.test(l) && /usage=/.test(l)), sounds = () => players().find((l) => /state:started/.test(l) && /usage=(USAGE_ALARM|4)\b/.test(l));
const awake = () => /mWakefulness=Awake/.test(sh("dumpsys power")), locked = () => /[kK]eyguardShowing=true/.test(sh("dumpsys activity activities"));
const day = () => sh("date +%Y-%m-%d").trim(), now = () => sh("date +%H:%M:%S").trim();
const clock = (hms) => { const d = day(), [h, m, s] = hms.split(":"); sh(`su 0 date ${d.slice(5, 7)}${d.slice(8)}${h}${m}${d.slice(0, 4)}.${s}`); };
// what this app has among the phone's notifications now: "title / text"; not the one Android itself puts over several
const notes = () => soft("shell", "dumpsys notification --noredact").split(/\n\s*mArchive|\n\s*Ranking|\n\s*mNotificationsByKey/)[0].split("NotificationRecord(").filter((r) => /^\S+: pkg=mk\.centrala\.widget /.test(r))
  .map((r) => ["title", "text"].map((k) => (new RegExp(`android\\.${k}=\\S+ \\((.*)\\)`).exec(r) || [])[1] || "").join(" / ")).filter((n) => n !== " / ");
// what the phone still has to do for this app; what it has done is further down in the same list
function planned(what, no) { const t = sh("dumpsys alarm"), a = t.slice(Math.max(0, t.search(/\d+ pending alarms|Pending alarm batches/))), b = a.slice(0, a.search(/\n\s*\n|Past-due|Pending user blocked|Pending alarms per uid/)), yes = b.includes(`mk.centrala.widget.${what}`); if (yes === !!no) console.log(`   ${what}: ${b.length} signs, ${b.split("\n").filter((l) => /centrala/.test(l)).slice(0, 6).join(" | ") || b.slice(0, 200)}`); return yes; }
// the banner at the top is not among what uiautomator sees. Its first button is amber, brighter or darker; and where it is
function banner() {
  const b = execFileSync("adb", ["exec-out", "screencap"], { maxBuffer: 1e8 }), w = b.readUInt32LE(0), h = b.readUInt32LE(4), from = b.length - w * h * 4; let n = 0, x = 0, y = 0;
  for (let j = 0; j < h * 0.45; j += 3) for (let i = 0; i < w; i += 3) { const p = from + (j * w + i) * 4, r = b[p], g = b[p + 1]; if (r > 150 && r > g + 25 && g > b[p + 2] + 80 && g > r * 0.6 && g < r * 0.82) { n++; x += i; y += j; } }
  return n > 120 && { x: x / n, y: y / n };
}
async function lock() { sh("input keyevent KEYCODE_SLEEP"); ok(await until(() => !awake(), 10), "(the phone is locked, its screen is off)"); await sleep(1500); }
async function pin() { await sleep(1500); sh(`input text ${PIN}`); sh("input keyevent 66"); await sleep(2000); }
async function unlock() { sh("input keyevent KEYCODE_WAKEUP"); await sleep(1000); sh("wm dismiss-keyguard"); await pin(); if (!ok(!locked(), "(the phone is unlocked)")) { sh("input keyevent 82"); await pin(); } sh("input keyevent KEYCODE_HOME"); await sleep(1000); }
/** it is almost time, and then it is */
async function rings(at, what, secs = 30) {
  const [h, m] = at.split(":").map(Number), t = h * 60 + m - 1; clock(`${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}:50`);
  const s = await until(sounds, secs); ok(s, `${at}: ${what}`, now()); if (!s) console.log(players().join("\n"), "\n" + soft("logcat", "-d").split("\n").filter((l) => /centrala/i.test(l)).slice(-25).join("\n"), "\n", notes()); await sleep(1500);
  return s;
}
const silent = async (what, secs = 8) => ok(await until(() => !sounds(), secs), what);
/** The phone as it lies on a table: after some minutes it dozes ("light"), and after an hour it sleeps ("deep", not with an alarm clock soon): no app may run or go online by itself */
const sleeps = (how) => { for (const c of ["dumpsys battery unplug", "dumpsys deviceidle enable", `dumpsys deviceidle force-idle ${how}`]) soft("shell", c); const is = () => soft("shell", `dumpsys deviceidle get ${how}`).trim();
  for (let i = 0; i < 4 && is() !== "IDLE"; i++) soft("shell", `dumpsys deviceidle step ${how}`);      // Android 8 cannot be told to doze, only led there
  const s = is(); ok(s === "IDLE", how === "deep" ? "(in deep sleep)" : "(it dozes)", s); };
const wakes = () => { soft("shell", "dumpsys deviceidle unforce"); soft("shell", "dumpsys battery reset"); };

await start(8787, "mk");
begin("settings put global auto_time 0", "settings put global auto_time_zone 0", "input keyevent KEYCODE_WAKEUP", "wm dismiss-keyguard");
for (const a of [app, centrala]) { soft("uninstall", a === app ? "mk.centrala.widget" : "org.chromium.webapk.centrala_test"); adb("install", "-r", a); }
soft("logcat", "-c"); soft("logcat", "-b", "crash", "-c"); clock("07:30:00");
// Settings → Widget and alarm → On: Centrala keeps it for this phone and opens this page
state.alarm = { on: true, jobs: part === "1" ? 60 : 0 };
state.rings = part === "1" ? [T(71, "Замени батерија аларм", "10:00"), T(72, "Јави се кај клиентот", "11:00")] : [T(73, "Однеси клучеви", "12:00"), T(74, "Откажана задача", "14:00")];
for (let i = 0; i < 12; i++) { connect(KEY, "mk"); if ((await wait(/^(Поврзан ✓|Нема сигнал)$/))?.text === "Поврзан ✓") break; await sleep(3000); }      // perhaps no network yet
ok(await wait("Аларм на цел екран", 5), "the page says there is an alarm"); if (part === "1") picture("a0-page");

if (part === "1") {
  open("alarm");
  if (api >= 33) { ok(await wait("Allow"), "the phone asks whether it may notify"); picture("a1-allow"); await press("Allow"); }
  ok(await wait(LIVE), "turned on in Centrala: it is on"); ok(find("Следно: денес во 08:00, Видео надзор."), "and says what rings next: the job at 09:00, an hour before"); picture("a2-on");
  ok(planned("RING") && planned("LOOK"), "the phone's alarm clock is set, and a look at the server");

  // Try it now: ten seconds to lock the phone
  soft("shell", `locksettings set-pin ${PIN}`); await press("Пробај сега"); await lock();
  const s = await until(sounds, 25); ok(s, "Try it now: it rings"); console.log(`- ${(s || players().join("\n")).trim().slice(0, 200)}`); await sleep(2500); ok(awake() && locked(), "on a locked phone: the screen turns on"); ok(await wait("Вака ѕвони", 10) && find("Стоп"), "and it is on the whole screen"); picture("a3-try");
  await press("✓ Во ред"); await silent("OK: silent"); ok(!notes().length, "nothing stays of a test", notes()); await unlock();

  // in use: a banner at the top, with the same buttons, for as long as it rings
  ok(await until(() => !banner(), 10), "(nothing at the top of the screen)"); await rings("08:00", "a job rings an hour before, on a phone in use"); ok(banner(), "a banner at the top"); picture("a4-banner"); ok(!find("Стоп") || !find(/^Centrala$/), "and not the whole screen");
  ok(notes().includes("09:00 Видео надзор / за 1 час · Маркет Сонце, Центар"), "what, when and where", notes()); await sleep(15000); const b = banner(); ok(b && sounds(), "20 seconds later both are still there"); if (!b) picture("a4-banner-gone");
  if (b) { tap(b); ok(await wait("opened https://app.example/?job=00000000-0000-4000-8000-000000000011"), "its amber button opens the job in Centrala"); } await silent("and the alarm is over"); ok(!notes().length, "with nothing left", notes());

  // locked with a PIN, and on silent
  sh("input keyevent KEYCODE_HOME"); soft("shell", "cmd audio set-ringer-mode SILENT"); console.log("- the phone is on " + ["silent", "vibrate", "normal"][Number(sh("settings get global mode_ringer"))]); await lock();
  await rings("10:00", "a task rings on a locked phone"); ok(awake() && locked(), "the screen turns on, the phone stays locked");
  ok(["10:00", "сега", "Замени батерија аларм", "✓ Готово", "За 10 мин", "Стоп"].every((t) => find(t)), "on the whole screen, with its three buttons"); picture("a5-locked");
  ok(await until(() => !sounds(), 75), "nobody there: after a minute it is silent"); await sleep(1500); ok(/^10:00 Замени батерија аларм \/ Ќе заѕвони пак во 10:05/.test(notes().join()), "and says when it rings again", notes()); picture("a6-again");
  await rings("10:05", "it rings again"); await press("✓ Готово"); await sleep(2500); await silent("Done: silent while the phone is being unlocked"); picture("a7-pin"); await pin();
  ok(await wait(`opened https://app.example/?task=00000000-0000-4000-8000-000000000071&do=done&on=${day()}`), "unlocked: Centrala opens and ticks it"); picture("a8-done"); ok(!notes().length, "and it is over", notes());
  soft("shell", "cmd audio set-ringer-mode NORMAL");

  // In 10 min, and Stop, from the phone's notifications
  sh("input keyevent KEYCODE_HOME"); await rings("11:00", "the next one, in use"); sh("cmd statusbar expand-notifications"); await sleep(1500); ok(find(/^11:00 Јави се кај клиентот$/) && find(/^за 10 мин$/i) && find(/^стоп$/i), "it is among the notifications, with its buttons"); picture("a9-shade");
  await press(/^за 10 мин$/i); await silent("In 10 min: silent"); await sleep(1000); const again = /Ќе заѕвони пак во (\d\d:\d\d)/.exec(notes().join())?.[1]; ok(/^11:1[01]$/.test(again || ""), "and says when it rings again", notes()); picture("a10-later"); sh("cmd statusbar collapse");
  await rings(again || "11:10", "it does", 75); sh("cmd statusbar expand-notifications"); await sleep(1500); await press(/^стоп$/i); await silent("Stop: silent"); sh("cmd statusbar collapse"); ok(!notes().length, "and nothing stays", notes());

  // what a phone can take away, and the page says it
  const step = async (take, give, says, pic) => { sh(take); open("alarm"); ok(await wait(says), `taken away by the phone: „${find(says)?.text}“`); picture(pic); await press("Дозволи"); await sleep(3000); picture(pic + "-setting"); ok(screen().some((n) => /settings/.test(n.pkg)), "its button opens that setting"); sh(give); open("alarm"); ok(await wait(LIVE), "allowed again: all is well"); };
  if (api == 31) await step("appops set mk.centrala.widget SCHEDULE_EXACT_ALARM deny", "appops set mk.centrala.widget SCHEDULE_EXACT_ALARM allow", /^Дозволи „Аларми и потсетници“/, "a12-exact");
  if (api >= 34) await step("appops set mk.centrala.widget USE_FULL_SCREEN_INTENT deny", "appops set mk.centrala.widget USE_FULL_SCREEN_INTENT allow", /^Дозволи цел екран/, "a12-whole");

  // off
  state.rings.push(T(76, "Уште една", "23:30")); state.alarm = { on: false }; open("alarm"); ok(await wait("Исклучен е"), "switched off in Centrala: it is off"); picture("a14-off"); ok(!planned("RING", true) && !planned("LOOK", true), "nothing is set on the phone any more");
  state.alarm = { on: true }; open("alarm"); ok(await wait(LIVE) && find("Следно: денес во 23:30, Уште една.") && planned("RING"), "on again"); state.on = false; open("alarm"); ok(await wait("Исклучен од Централа"), "this phone taken away in Centrala"); ok(!planned("RING", true) && !planned("LOOK", true), "nothing is set there either");
} else {
  if (api >= 33) soft("shell", "pm grant mk.centrala.widget android.permission.POST_NOTIFICATIONS");
  soft("shell", `locksettings set-pin ${PIN}`); open("alarm"); ok(await wait(LIVE), "turned on in Centrala: it is on"); clock("08:30:00"); await sleep(3000);

  // no signal, deep sleep, and the app updated just before: the phone goes by the times it keeps. A volume key is enough for silence
  state.signal = false; adb("install", "-r", app); await sleep(5000); await lock(); sleeps("deep"); await rings("12:00", "in deep sleep, with no signal, after an update: it rings"); wakes(); ok(awake() && await wait("Однеси клучеви", 10), "on the whole screen"); sh("input keyevent KEYCODE_VOLUME_DOWN"); await silent("a volume key: silent"); ok(find("Однеси клучеви"), "and still on the screen");
  // nobody takes it: three times, and then it says that it was missed
  const mine = () => notes().filter((n) => n.startsWith("12:00 ")); ok(await until(() => /пак во 12:05/.test(mine().join()), 75), "after a minute it waits", mine());
  for (const t of ["12:05", "12:10"]) { await rings(t, "and again"); ok(await until(() => !sounds(), 75), "for a minute"); await sleep(1500); } ok(/^12:00 Однеси клучеви \/ Пропуштен аларм/.test(mine().join()), "after the third time: missed", notes()); picture("a11-missed");

  // Called off on another phone: it asks two minutes before, also while the phone dozes, and stays silent. The clock is set once
  // for both: setting it is a reason to plan anew, and in the last seconds before it would ask, it takes that as done
  state.signal = true; clock("13:57:05"); await sleep(6000); await lock(); sleeps("light"); state.rings = []; state.asked.length = 0;
  ok(await until(() => state.asked.some((a) => /time=13:5[89]/.test(a)), 75), "two minutes before one it asks the server", state.asked); await sleep(2000); clock("13:59:50"); ok(!(await until(sounds, 20)), "called off meanwhile: it does not ring"); wakes(); await unlock();

  // The phone is switched off and on, and nobody has unlocked it yet. A restart sets the clock right again, so this one is by the
  // real time. Android 8 with a PIN asks for it before it starts at all, and nothing can ring there: it restarts without one
  if (api < 29) ok(/clear/i.test(soft("shell", `locksettings clear --old ${PIN}`)), "(no PIN for the restart)");
  sh(`su 0 date @${Math.floor(Date.now() / 1000)}`); const due = sh(`date -d @${Math.ceil((Date.now() + 90000) / 60000) * 60} +%Y-%m-%dT%H:%M`).trim(); state.rings = [T(75, "По рестарт", due.slice(11), due.slice(0, 10))];
  open("alarm"); ok(await wait(new RegExp(`^Следно: .* во ${due.slice(11)}, По рестарт\\.$`)), "one more, in two minutes", due); state.asked.length = 0;
  adb("reboot"); await sleep(5000); execFileSync("timeout", ["300", "adb", "wait-for-device", "shell", 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done']);
  const shut = /RUNNING_LOCKED/.test(sh("dumpsys user")); console.log(`- started at ${now()}, ${shut ? "not unlocked yet: nothing but the alarm can work" : "this phone has nothing to unlock at the start"}`); if (!shut) await lock();
  ok(await until(sounds, 200), "after a restart it rings"); await sleep(2500); ok(awake() && await wait("По рестарт", 20) && find(due.slice(11)), "on the whole screen" + (shut ? ", before the phone is unlocked" : "")); picture("a13-restart"); if (shut) ok(!state.asked.length, "by itself: it could not have asked anybody", state.asked);
  await press("Стоп"); await silent("Stop: silent"); if (shut) await unlock(); ok(await until(() => state.asked.length, 90), "then it asks the server again");
}
finish();
