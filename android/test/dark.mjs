// What happens to the widgets when the phone turns dark or light while the home screen is open: ours, and a plain one.
import { adb, api, app, begin, centrala, connect, find, finish, has, home, ok, part, picture, put, screen, sh, sleep, soft, wait } from "./phone.mjs";
import { KEY, start, state } from "./server.mjs";

const PKG = "mk.centrala.widget", OTHER = "org.chromium.webapk.centrala_test";
await start(8787, "mk");
begin("svc power stayon true", "settings put system screen_off_timeout 1800000", "input keyevent KEYCODE_WAKEUP", "wm dismiss-keyguard", "locksettings set-disabled true");
adb("install", "-r", app); adb("install", "-r", centrala); soft("logcat", "-c"); soft("logcat", "-b", "crash", "-c"); soft("logcat", "-G", "16M");
for (let i = 0; i < 12; i++) { connect(KEY, "mk"); if ((await wait(/^(Поврзан ✓|Нема сигнал)$/))?.text === "Поврзан ✓") break; await sleep(3000); }
await put("Среден", "Medium");
sh(`am start -n '${OTHER}/.Plain$Pin'`); const sure = /^add (automatically|to home screen)$/i; await wait(sure); await sleep(700); const yes = screen().filter((n) => has(n.text, sure)).pop(); if (ok(yes, "the plain one is asked for")) { sh(`input tap ${Math.round(yes.x)} ${Math.round(yes.y)}`); await sleep(2500); }
if (!ok(await home("Видео надзор"), "ours is on the home screen")) process.exit(1);
console.log("   the plain one is on the same page: " + !!find("plain one")); picture("0");

const id = soft("shell", "dumpsys appwidget").match(/id=(\d+)[^]{0,400}?mk\.centrala\.widget/)?.[1] || "0";
const halfHour = () => soft("shell", `su 0 am broadcast -a android.appwidget.action.APPWIDGET_UPDATE -n ${PKG}/.CentralaWidget --eia appWidgetIds ${id}`);
const see = () => { const s = screen(); return { ours: !!find("Видео надзор", s), plain: !!find("plain one", s), all: s.filter((n) => n.text || n.desc).length }; };
const say = (x) => `ours ${x.ours ? "there" : "EMPTY"}, plain ${x.plain ? "there" : "EMPTY"}`;
const views = () => { const t = soft("shell", "dumpsys activity top").split("\n"), out = []; let deep = -1; for (const l of t) { const d = l.search(/\S/); if (/AppWidgetHostView|AppWidgetHost\b/.test(l)) { deep = d; out.push(l.trim().slice(0, 220)); } else if (deep >= 0 && d > deep && out.length < 60) out.push(" ".repeat(d - deep) + l.trim().slice(0, 180)); else if (d <= deep) deep = -1; } return out.join("\n"); };
const log = () => soft("logcat", "-d", "-v", "time").split("\n").filter((l) => /AppWidget|RemoteViews|WidgetHost|WidgetHolder|centrala|LauncherWidget|ActivityTaskManager.*(aunch|onfig)|wm_(re|pause|on_)|ResourcesManager/i.test(l) && !/netpolicy/i.test(l)).slice(-70).map((l) => "     " + l.slice(0, 260)).join("\n");
const dark = part === "1" ? (x) => soft("shell", `cmd uimode night ${x ? "yes" : "no"}`) : (x) => { soft("shell", x ? "dumpsys battery unplug" : "dumpsys battery reset"); soft("shell", `settings put global low_power ${x ? 1 : 0}`); soft("shell", `cmd power set-mode ${x ? 1 : 0}`); };
console.log("--- as it is\n" + views());

let empty = 0;
for (let i = 1; i <= 14; i++) {
  soft("logcat", "-c"); dark(i % 2); await sleep(5000); let x = see(); console.log(`${i}. ${i % 2 ? "dark" : "light"}: ${say(x)}`);
  if (x.ours && x.plain) continue;
  if (++empty > 4) { await home("Видео надзор"); continue; }
  picture(`${i}-empty`); console.log(views()); console.log(log());
  await sleep(15000); console.log("   20 seconds later: " + say(see()));
  soft("logcat", "-c"); halfHour(); await sleep(6000); console.log("   drawn again: " + say(see())); console.log(log()); picture(`${i}-again`);
  sh("input keyevent KEYCODE_HOME"); await sleep(2500); console.log("   the home key: " + say(see())); if (!find("Видео надзор")) { sh("input keyevent KEYCODE_HOME"); await sleep(2500); console.log("   once more: " + say(see())); }
  await home("Видео надзор"); console.log("   found again: " + say(see())); picture(`${i}-back`);
}
console.log(`   empty ${empty} times`); finish();
