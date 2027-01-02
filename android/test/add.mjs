// The small window of the widget's + and its microphone, on a phone: a task is written and said, with a signal and
// without, added and taken back. What the microphone hears comes from a stand-in (centrala/Hears.java).
import { adb, app, begin, centrala, connect, find, finish, home, ok, picture, press, put, reach, screen, sh, sleep, soft, tap, wait } from "./phone.mjs";
import { KEY, start, state } from "./server.mjs";

const ASK = "Што треба да се направи?", HEARS = "org.chromium.webapk.centrala_test";
const own = () => screen().filter((n) => n.pkg === "mk.centrala.widget"), chosen = () => own().filter((n) => n.on).map((n) => n.text).join();
const open = () => /AddActivity/.test(sh("dumpsys activity activities | grep -i ResumedActivity || true"));
const keyboard = () => /mInputShown=true/.test(sh("dumpsys input_method | grep mInputShown || true"));
const until = async (f, secs = 15) => { for (const end = Date.now() + secs * 1000; ; await sleep(400)) { const v = f(); if (v || Date.now() > end) return v; } };
const write = async (s) => { sh(`input text '${s.replaceAll(" ", "%s")}'`); await sleep(1000); };
const there = (title) => state.added.filter((t) => t.title === title), line = (title) => JSON.stringify(there(title).map((t) => [t.ctx, t.day, t.time]));
const button = async (what, secs = 8) => { const n = await wait(what, secs); if (ok(n, `„${what}“ is there to be tapped`)) tap(n); };      // at once: some of them go by themselves
const back = async () => { for (let i = 0; i < 3 && open(); i++) { sh("input keyevent KEYCODE_BACK"); await sleep(1000); } };
const day = (n) => { const d = new Date(sh("date +%Y-%m-%d").trim() + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const says = () => console.log(soft("logcat", "-d", "-t", "4000").split("\n").filter((l) => /RecognitionService|SpeechRecogn|not found from/.test(l)).slice(-12).join("\n"));      // what the phone itself says of it
async function add(what = "Нова задача") { await home("Нова задача"); await press(what); }

await start(8787, "mk");
begin("svc power stayon true", "input keyevent KEYCODE_WAKEUP", "wm dismiss-keyguard", "locksettings set-disabled true",
  "settings put secure accessibility_interactive_ui_timeout_ms 12000", "settings put secure accessibility_non_interactive_ui_timeout_ms 12000");      // it says that it is added a little longer: the test reads slowly
adb("install", "-r", app); adb("install", "-r", centrala); sh(`pm grant ${HEARS} android.permission.RECORD_AUDIO`); sh(`settings put secure voice_recognition_service ${HEARS}/.Hears`); soft("logcat", "-c"); soft("logcat", "-b", "crash", "-c");      // this one listens, also on a phone that has Google's
for (let i = 0; i < 12; i++) { connect(KEY, "mk"); if ((await wait(/^(Поврзан ✓|Нема сигнал)$/))?.text === "Поврзан ✓") break; await sleep(3000); }      // perhaps no network yet
await put("Среден", "Medium");
if (!ok(await home(), "the widget is on the home screen")) process.exit(1);

// ---- written
await press("Нова задача");
ok(await wait(ASK), "+ opens the small window"); ok(await until(open) && !find(/^opened /), "Centrala stays closed");
ok(await until(keyboard), "the keyboard is there, without a tap"); ok(chosen() === "Денес,Лично", "today and personal, to begin with", chosen()); picture("1-window");
await write("Call Marko tomorrow at 10"); ok(chosen() === "Утре,10:00,Лично", "the day and the hour are understood", chosen()); picture("2-written");
await button("Додади"); ok(await wait(/Додадена, и ќе те потсети тогаш\./, 10), "added, and it says so"); picture("3-added");
ok(line("Call Marko") === JSON.stringify([["personal", day(1), "10:00"]]), "the server has it: tomorrow at ten", state.added);
ok(await until(() => !open(), 25), "the window goes by itself"); ok(await home(), "and the home screen is there again");

// with Enter, for today: it is in the widget. And taken back
await add(); await wait(ASK); await write("Order two cameras at 6 work"); sh("input keyevent KEYCODE_ENTER");
ok(await wait(/денес · 18:00 · Работа/, 10), "Enter adds it too"); await until(() => !open(), 25); await until(() => there("Order two cameras").length); ok(there("Order two cameras").length === 1, "once", state.added);
await home("Освежи"); ok(await reach("Order two cameras"), "a task for today is in the widget"); ok(find("5"), "and counted"); picture("4-in-the-widget");
await add(); await wait(ASK); await write("Buy bread at 5"); await button("Додади"); await button("Врати");
ok(await wait("Вратена"), "taken back: the window is there again"); ok(find("Buy bread at 5") && await until(() => !there("Buy bread").length), "with what was written, and the server has it no more", state.added);
await back(); await home("Освежи"); ok(await reach("Order two cameras") && !await reach("Buy bread"), "nor the widget");

// the phone's own windows for the day and the hour
await add(); await wait(ASK); await write("Pay the bill"); await press("Друг ден"); const next = await wait(/^(Следниот месец|Следен месец|Next month)$/, 10); if (next) { tap(next); await sleep(1500); }
const mid = find("15"); if (ok(mid, "a day can be chosen")) tap(mid); await sleep(700); picture("5-day"); const yes = async () => { const n = screen().find((n) => n.id === "android:id/button1"); if (ok(n, "and taken")) tap(n); await sleep(1200); }; await yes();
await press("Час"); await sleep(1500); picture("5-hour"); await yes(); ok(/^\S+ 15 \S+,\d\d:00,Лично$/.test(chosen()), "the day and the hour that were chosen", chosen()); await button("Додади"); await until(() => there("Pay the bill").length); ok(/-15$/.test(there("Pay the bill")[0]?.day || ""), "the server has that day", state.added); await until(() => !open(), 25);

// ---- with no signal
state.signal = false; await add(); await wait(ASK); await write("Take the keys at 7"); await button("Додади");
ok(await wait(/Нема сигнал\. Ќе се прати сама кога ќе има\./, 20), "no signal: it says that it waits"); picture("6-no-signal"); await until(() => !open(), 25);
await home("Освежи"); ok(await reach("Take the keys"), "it is in the widget"); ok(find(/(^| · )Уште не е пратена$/), "which says that it is not sent yet"); picture("6-waits");
await press("Take the keys"); ok(await wait("Врати", 10) && open(), "a tap on it opens the window again, where it can be taken back"); await back();
state.signal = true; for (let i = 0; i < 4 && !there("Take the keys").length; i++) { soft("shell", "cmd jobscheduler run -f mk.centrala.widget 1"); await until(() => there("Take the keys").length, 8); }
ok(there("Take the keys").length === 1, "the signal is back: the phone sends it by itself, once", state.added); await home("Освежи"); ok(await reach("Take the keys") && await until(() => !find(/Уште не е пратена/), 10), "and the widget says so");

// what was written is not lost when the phone is needed for something else
await add(); await wait(ASK); await write("Half of it"); sh("input keyevent KEYCODE_HOME"); await sleep(1500); await add(); ok(await wait("Half of it"), "interrupted: what was written is still there"); await back();

// ---- said
state.hear = ["јави се", "јави се на Марко", "јави се на Марко утре", "јави се на Марко утре во 10"];
await add("Нова задача со глас"); const no = await wait(/^(don.t allow|deny)$/i); ok(no, "the microphone: the phone asks the person first"); picture("7-asks"); if (no) tap(no);
ok(await wait(/^Телефонот не ѝ дозволува/), "not allowed: it says that it can be written"); ok(await until(keyboard), "with the keyboard"); picture("7-not-allowed");
await press("Дозволи го микрофонот"); const may = await wait(/^(while using the app|allow)$/i); if (ok(may, "and it can still be allowed")) tap(may);
ok(await wait("Слушам…", 10), "it listens") || says(); picture("8-listens"); ok(!keyboard(), "without the keyboard");
ok(await wait("Јави се на Марко утре во 10", 12), "what is said is written") || says(); picture("8-hears"); ok(await wait("Нова задача", 12), "it stops by itself, a little after the last word"); ok(chosen() === "Утре,10:00,Лично", "the day and the hour were understood", chosen()); picture("8-heard");
await button("Додади"); await until(() => there("Јави се на Марко").length); ok(line("Јави се на Марко") === JSON.stringify([["personal", day(1), "10:00"]]), "added as it was said", state.added); await until(() => !open(), 25);
state.hear = ["нарачај", "нарачај три камери", "нарачај три камери елакс"];
await add("Нова задача со глас"); ok(await wait("Нарачај три камери елакс", 15), "the next time it listens at once"); await button("Додади"); await until(() => there("Нарачај три камери").length); ok(line("Нарачај три камери") === JSON.stringify([["elaks", day(0), null]]), "added while it still listens, in Elaks", state.added); await until(() => !open(), 25);
state.signal = false; await add("Нова задача со глас"); ok(await wait(/^Нема сигнал, па телефонот не може да слуша/), "no signal: it cannot listen, and says so"); ok(await until(keyboard), "and there is the keyboard"); state.signal = true; await back();
// a phone with no speech service at all
if (!/googlequicksearchbox|google\.android\.tts/.test(sh("pm list packages google || true"))) {
  soft("shell", `su 0 pm disable ${HEARS}/.Hears`); await add("Нова задача со глас"); ok(await wait(/^Телефонов не може сам да слуша/), "a phone that cannot listen: says what to do"); await back(); soft("shell", `su 0 pm enable ${HEARS}/.Hears`);
}

soft("shell", "cmd uimode night yes"); await sleep(2500); await add(); await wait(ASK); await write("Call Marko tomorrow at 10"); ok(chosen() === "Утре,10:00,Лично", "in the dark it is the same"); picture("9-dark"); await back(); soft("shell", "cmd uimode night no"); await sleep(1500);
state.on = false; await add(); await wait(ASK); await write("After that"); await button("Додади"); await sleep(3000); ok(await home("Исклучен од Централа"), "switched off in Centrala: nothing is added any more"); ok(!there("After that").length && !find("Нова задача"), "and there is no + on the widget");
finish();
