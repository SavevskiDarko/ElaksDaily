// The phone in the tests' hands: what is on its screen, a tap, a picture. widgets.mjs and alarm.mjs use it.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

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
        return { text: at("text"), desc: at("content-desc"), id: at("resource-id"), pkg: at("package"), x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, box: b };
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
