// The widget while the phone is asleep or saves its battery: Android then lets no app online by itself. That is not
// "no signal", and when the phone is picked up the day is there again by itself.
import { adb, app, begin, connect, find, finish, home, ok, picture, press, put, screen, sh, sleep, sleeps, soft, until, wait, wakes } from "./phone.mjs";
import { KEY, start, state } from "./server.mjs";

const PKG = "mk.centrala.widget", RIGHT = /^Освежен \d\d:\d\d$/;
await start(8787, "mk");
begin("svc power stayon false", "settings put system screen_off_timeout 1800000", "input keyevent KEYCODE_WAKEUP", "wm dismiss-keyguard", "locksettings set-disabled true");
adb("install", "-r", app); soft("logcat", "-c"); soft("logcat", "-b", "crash", "-c");
for (let i = 0; i < 12; i++) { connect(KEY, "mk"); if ((await wait(/^(Поврзан ✓|Нема сигнал)$/))?.text === "Поврзан ✓") break; await sleep(3000); }      // perhaps no network yet
await put("Среден", "Medium"); if (!ok(await home("Видео надзор"), "the widget is on the home screen")) process.exit(1);

const id = soft("shell", "dumpsys appwidget").match(/id=(\d+)[^]{0,400}?mk\.centrala\.widget/)?.[1] || "0";
// what the phone does by itself every half hour
const halfHour = () => soft("shell", `su 0 am broadcast -a android.appwidget.action.APPWIDGET_UPDATE -n ${PKG}/.CentralaWidget --eia appWidgetIds ${id}`);
const off = async () => { sh("input keyevent KEYCODE_SLEEP"); await sleep(2000); }, on = async () => { sh("input keyevent KEYCODE_WAKEUP"); soft("shell", "wm dismiss-keyguard"); await sleep(1500); await home(/^Освежен /); };       // it can wake up on its first page, and the widget is on another
const line = () => screen().map((n) => n.desc).filter((d) => /^Освежен /.test(d)).join(" | ");
const back = async (from, secs) => { const t = Date.now(); while (state.asked.length === from && Date.now() - t < secs * 1000) await sleep(500); return state.asked.length > from ? Math.round((Date.now() - t) / 1000) : null; };
const jobs = () => soft("shell", `dumpsys jobscheduler ${PKG}`).split("\n").filter((l) => /JOB #|Unsatisfied|Satisfied|Ready|bucket/i.test(l)).slice(0, 14).join("\n");
// what the phone itself says about it: is the app kept from the internet, and why
const uid = soft("shell", `dumpsys package ${PKG}`).match(/userId=(\d+)/)?.[1], rules = () => soft("shell", "dumpsys netpolicy").split("\n").filter((l) => new RegExp(`UID=${uid}\\b`).test(l)).map((l) => "   " + l.trim()).join("\n");
/** half an hour passes, more than a minute after the last answer: sooner it is not asked again */
async function passes(what) {
  await sleep(62000); const n = state.asked.length; console.log("   " + halfHour().trim().split("\n").pop()); await sleep(16000);
  const asked = state.asked.length > n; console.log(`   ${what}: ${asked ? "the phone let it online" : "the phone did not let it online"}\n${rules()}`); return asked;
}

// ---- locked and lying on the table: it dozes after some minutes
await press("Освежи"); await sleep(3000); ok(find(RIGHT), "refreshed", line());
await off(); await sleeps("light"); let asked = await passes("dozing"), n = state.asked.length;
await on(); ok(!/нема сигнал/.test(line()), "picked up: it does not say that there is no signal", line()); picture("1-dozed");
console.log(jobs()); wakes(); let t = asked ? 0 : await back(n, 60); ok(t !== null, `and it is refreshed by itself, after ${t} s`, jobs()); ok(await wait(RIGHT, 10), "the time is right again", line()); picture("2-awake");

// ---- the battery is saved
const saver = (x) => { soft("shell", x ? "dumpsys battery unplug" : "dumpsys battery reset"); soft("shell", `settings put global low_power ${x}`); soft("shell", `cmd power set-mode ${x}`); };
saver(1); await sleep(3000); console.log("   battery saver: " + soft("shell", "settings get global low_power").trim()); await home("Освежи"); asked = await passes("saving the battery, the screen on"); ok(asked && await wait(RIGHT, 10), "the battery is saved, and the half hour refreshes it all the same", line());
ok(!/нема сигнал/.test(line()), "the half hour: it does not say that there is no signal", line()); picture("3-saver");
n = state.asked.length; await press(/^Освежи$/); t = await back(n, 15); await sleep(1500); ok(t !== null && find(RIGHT), `a tap on ↻ refreshes it all the same`, [t, line()]); picture("4-saver-tapped");
await press("Означи како готова: Замени батерија"); ok(await until(() => state.done.length === 1, 15), "so does a task ticked: the server has it", state.done); await sleep(1500); ok(find("Врати: Замени батерија") && !/нема сигнал/.test(line()), "and the widget has its ✓", line()); picture("4-saver-ticked");
await press("Врати: Замени батерија"); ok(await until(() => !state.done.length, 15), "and that taken back"); await sleep(1500);
// Saving the battery makes the phone dark as well, and its end light again. On Android 15 the home screen can then leave
// the page that is in sight empty, whoever its widgets are from, until somebody turns the page: home() does
saver(0); await sleep(3000); ok(await home("Освежи"), "(the widget is in sight again)");

// ---- an app that the phone has put aside
for (const b of ["rare", "restricted"]) { soft("shell", `am set-standby-bucket ${PKG} ${b}`); console.log(`   ${b}: ${soft("shell", `am get-standby-bucket ${PKG}`).trim()}`); n = state.asked.length; await press(/^Освежи$/); t = await back(n, 15); await sleep(1500); ok(t !== null && find(RIGHT), `put aside as ${b}: a tap on ↻ refreshes it`, [t, line()]); }

// ---- what it plans for the next time wakes nothing: on a sleeping phone it waits
const plans = soft("shell", "dumpsys alarm").split("\n").filter((l) => /mk\.centrala\.widget\.DUE/.test(l)); ok(plans.some((l) => /\*alarm\*:/.test(l)) && !plans.some((l) => /\*walarm\*:/.test(l)), "the next refresh is planned, and does not wake the phone", plans.slice(0, 5));

// ---- and when there is really none, it says so
state.signal = false; await press(/^Освежи$/); ok(await wait(/^Освежен \d\d:\d\d, нема сигнал$/, 40), "no signal, and somebody looks: it says so"); state.signal = true;
finish();
