// The phone in the tests' hands: what is on its screen, a tap, a picture. widgets.mjs, add.mjs and alarm.mjs use it.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

export const [api, app, centrala, old, part] = process.argv.slice(2);
const PICS = new URL("../build/pictures/", import.meta.url).pathname;
export const adb = (...a) => execFileSync("adb", a, { encoding: "utf8", maxBuffer: 1e8 }), sh = (c) => adb("shell", c);
// for what may fail without harm: a setting this Android does not know, a log that cannot be emptied
export const soft = (...a) => { try { return adb(...a); } catch { return ""; } };
const SLOW = Number(process.env.SLOW || 1);      // for a computer that has to play the phone without help
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms * SLOW));
const unxml = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

// what is on the screen: every text, and where it is
export function screen() {
  for (let i = 0; i < 5; i++) {
    try {
      sh("rm -f /data/local/tmp/w.xml; uiautomator dump /data/local/tmp/w.xml >/dev/null 2>&1");      // not /sdcard: before the first unlock there is none
      const xml = sh("cat /data/local/tmp/w.xml");
      const all = [...xml.matchAll(/<node [^>]*>/g)].map(([n]) => {
        const at = (k) => unxml((new RegExp(` ${k}="([^"]*)"`).exec(n) || [])[1] || ""), b = at("bounds").match(/\d+/g).map(Number);
        return { text: at("text"), desc: at("content-desc"), id: at("resource-id"), pkg: at("package"), on: at("selected") === "true", x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, box: b };
      });
      if (all.length) return all;
    } catch { /* the screen was moving */ }
  }
  return [];
}
export const has = (v, want) => (want instanceof RegExp ? want.test(v) : v === want);
export const find = (want, s = screen()) => s.find((n) => has(n.text, want) || (n.desc && has(n.desc, want)));
export async function wait(want, secs = 25) {
  for (const end = Date.now() + secs * 1000 * SLOW; ; await sleep(700)) { const n = find(want); if (n || Date.now() > end) return n; }
}
/** f is asked until it says yes; what it said last */
export async function until(f, secs) { for (const end = Date.now() + secs * 1000; ; await sleep(500)) { const v = f(); if (v || Date.now() > end) return v; } }
export const tap = (n) => sh(`input tap ${Math.round(n.x)} ${Math.round(n.y)}`);
// waits until it is there, and still is a moment later: a screen that has just changed can move once more
export async function press(want, done) {
  for (let i = 0; i < 4; i++) {
    if (done && find(done)) return;      // the widget was faster: it had refreshed by itself
    const a = await wait(want, done ? 6 : 25), b = a && (await sleep(300), find(want));
    if (b && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < 4) return tap(b);
  }
  ok(false, `${want} can be tapped`);
}
export function picture(name) { mkdirSync(PICS, { recursive: true }); writeFileSync(`${PICS}${api}-${name}.png`, execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 1e8 })); }

let bad = 0;
const MANY = 15;                                 // so much at once has one reason, and every wrong step is a long wait
export const ok = (good, what, more) => {
  if (!good) { bad++; picture("wrong-" + bad); console.log("   on the screen:", screen().filter((n) => n.text || n.desc).map((n) => n.text || `[${n.desc}]`).join(" | ")); }
  console.log(`${good ? "✓" : "✗ WRONG:"} ${what}${good || more === undefined ? "" : " — " + JSON.stringify(more)}`);
  if (bad >= MANY) { console.log("Too much is wrong: the rest is not tried"); process.exit(1); }
  return good;
};
export const size = () => sh("wm size").match(/(\d+)x(\d+)/).slice(1).map(Number);
export const connect = (k, l) => sh(`am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d 'centrala-widget://connect?k=${k}&l=${l}'`);

// ---- the home screen
export const turn = async (on) => { const [W, H] = size().map((n) => n / 100), x = on ? [85, 12] : [12, 85]; sh(`input swipe ${Math.round(W * x[0])} ${Math.round(H * 48)} ${Math.round(W * x[1])} ${Math.round(H * 48)} 250`); await sleep(1000); };
// The widget can be on any page of the home screen. One press of the home key opens it on the page it was left on,
// the next one on its first page; from there on to the last. Not the other way: left of the first page is Google's own.
export async function home(want = "денес") {
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 2; i++) { sh("input keyevent KEYCODE_HOME"); await sleep(1200); }
    for (let i = 0, was = ""; i < 5; i++) {
      const n = await wait(want, 3); if (n) return n;
      const now = screen().map((n) => n.text + n.desc + n.box).join();
      if (now === was) break;
      was = now; await turn(true);
    }
    picture(`not-found-${round + 1}`);
  }
  return null;
}
/** the lists that move, as they are on the screen: where not all the lines have room. The first is the one that is highest */
export const lists = (s = screen()) => s.filter((n) => /:id\/list$/.test(n.id));
/** a finger moves the list up (to what is further down) or down */
export async function slide(l, up) { const [x0, y0, x1, y1] = l.box, x = Math.round(x0 + (x1 - x0) * 0.4), a = Math.round(y0 + (y1 - y0) * 0.8), b = Math.round(y0 + (y1 - y0) * 0.25); sh(`input swipe ${x} ${up ? a : b} ${x} ${up ? b : a} 600`); await sleep(900); }
/** the list moved until this is wholly in sight, and the line under a title too: first to its top, then down. Where all the lines have room there is nothing to move */
export async function reach(want, at = 0) {
  const whole = () => { const s = screen(), l = lists(s)[at], n = l && s.find((n) => (has(n.text, want) || n.desc && has(n.desc, want)) && n.box[0] >= l.box[0] && n.box[1] > l.box[1] && n.box[3] + (has(n.text, want) ? 0.8 * (n.box[3] - n.box[1]) : 0) < l.box[3]); return { l, n: l ? n : find(want, s) }; };
  for (const up of [false, true]) for (let i = 0, was = ""; i < 12; i++) {
    const { l, n } = whole(); if (n || !l) return n || null;
    const now = JSON.stringify(screen().filter((x) => x.box[1] >= l.box[1] && x.box[3] <= l.box[3]).map((x) => [x.text, x.box])); if (now === was) break; was = now;
    await slide(l, up);
  }
  return null;
}
// adds one from the app's page, and says yes where the phone asks
export async function put(tile, name, pic) {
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

/**
 * The phone off and on again; hard: its power is taken away. Now and then a phone made by a computer does not come back
 * from a restart, or only the line to it is gone. Then what can be seen of it is written down, and it is switched on
 * anew with all that was on it: if anything there kept it from starting, it would not start now either.
 */
export async function restart(hard) {
  const line = (...a) => { try { return execFileSync("timeout", ["10", "adb", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
  const boot = () => line("shell", "su 0 cat /proc/sys/kernel/random/boot_id; getprop sys.boot_completed").split(/\s+/);      // every start has a number of its own
  const back = async (secs) => { for (const end = Date.now() + secs * 1000 * SLOW; Date.now() < end; await sleep(2000)) { const [id, up] = boot(); if (id && id !== was && up === "1") return true; } return false; };
  const seen = () => console.log(`   the line: ${line("devices").split("\n").slice(1).join(", ") || "no phone"}; ${boot().join(" ") || "no answer"}\n${line("logcat", "-d", "-b", "crash", "-t", "30")}\n${readFileSync("/tmp/emulator.log", "utf8").split("\n").slice(-15).join("\n")}`);
  const [was] = boot(), on = () => execFileSync("bash", [new URL("start.sh", import.meta.url).pathname], { stdio: "inherit" });
  if (hard) { sh("sync"); on(); } else adb("reboot");
  if (await back(hard ? 200 : 120)) return;
  console.log("- the phone is not back yet"); seen(); if (!hard) { on(); if (await back(200)) return console.log("- switched on anew it starts, with all that was on it"); seen(); }
  console.log("✗ WRONG: the phone does not start any more\n1 WRONG"); process.exit(1);
}

/** The phone as it lies on a table: after some minutes it dozes ("light"), and after an hour it sleeps ("deep", not with an alarm clock soon): no app may run or go online by itself */
export const sleeps = (how) => { for (const c of ["dumpsys battery unplug", "dumpsys deviceidle enable", `dumpsys deviceidle force-idle ${how}`]) soft("shell", c); const is = () => soft("shell", `dumpsys deviceidle get ${how}`).trim();
  for (let i = 0; i < 4 && is() !== "IDLE"; i++) soft("shell", `dumpsys deviceidle step ${how}`);      // Android 8 cannot be told to doze, only led there
  const s = is(); ok(s === "IDLE", how === "deep" ? "(in deep sleep)" : "(it dozes)", s); };
export const wakes = () => { soft("shell", "dumpsys deviceidle unforce"); soft("shell", "dumpsys battery reset"); };

/** the phone as the test needs it: nothing moves on its screen, and what is on the line (a shell command each) */
export function begin(...first) {
  for (const c of [...first, ...["window_animation", "transition_animation", "animator_duration"].map((a) => `settings put global ${a}_scale 0`)]) soft("shell", c);
  console.log(`Android ${sh("getprop ro.build.version.release").trim()}, ${sh("wm size").trim()}, ${sh("wm density").trim()}`);
}
export function finish() {
  const crash = adb("logcat", "-d", "-b", "crash").split("\n").filter((l) => /mk\.centrala|AndroidRuntime/.test(l));
  ok(!crash.length, "it never stopped working", crash.slice(0, 20));
  console.log(bad ? `${bad} WRONG` : "All right on this phone"); process.exit(bad ? 1 : 0);
}
