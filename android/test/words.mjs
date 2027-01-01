// The widget app understands the words of a task by itself (Words.java), Centrala with parseSpoken in index.html.
// Here both hear the same sentences, at different hours and days of the year, and have to understand the same.
//
//   node android/test/words.mjs        Java (javac and java) and Node are enough; about ten seconds
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
process.env.TZ = "Europe/Skopje";
const html = readFileSync(here("../../index.html"), "utf8");
const piece = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); if (a < 0 || b < 0) throw new Error("index.html has no " + from); return html.slice(a, b); };
const parts = piece("function parseSpoken(raw", "\nlet rec = null");
const spoken = (now) => {
  class At extends Date { constructor(...x) { if (x.length) super(...x); else super(now); } }
  return new Function("Date", "p2", parts + "\nreturn parseSpoken;")(At, (n) => String(n).padStart(2, "0"));
};
const { mergeText, despam } = new Function(piece("function mergeText(a, b)", "\nfunction resetSilence") + "\nreturn { mergeText, despam };")();

const dir = mkdtempSync(join(tmpdir(), "words-"));
const quiet = { stdio: ["pipe", "pipe", "pipe"] };
execFileSync("javac", ["-encoding", "UTF-8", "--release", "11", "-d", dir, here("../src/mk/centrala/widget/Words.java"), here("words/Try.java")], quiet);
// asks Java about all of them at once
const java = (list) => execFileSync("java", ["-cp", dir, "mk.centrala.widget.Try"], {
  input: list.map((x) => x.twice ? "twice\t" + x.twice : [x.now, x.heard ? "1" : "0", x.areas || "", x.day || "", x.time || "", x.area || "", x.star ?? "", x.text.replaceAll("\n", "¶")].join("\t")).join("\n") + "\n", encoding: "utf8", maxBuffer: 1 << 26, ...quiet,
}).split("\n").slice(0, -1).map((l) => l.split("\t"));
let bad = 0;
const ok = (good, what) => { if (good) return; bad++; if (bad < 30) console.log("✗ " + what); };

// ---- 1. what they say, on Friday 29 January 2027, ten past noon
const now = "2027-01-29T12:10:00";
const said = `
Јави се на Марко утре во 10 | Јави се на Марко | 2027-01-30 10:00
јави се на Марко утре во десет часот | Јави се на Марко | 2027-01-30 10:00
Јави се на Марко утре во 14:30 елакс | Јави се на Марко | 2027-01-30 14:30 elaks
Call the supplier tomorrow at 9 work | Call the supplier | 2027-01-30 09:00 work
Купи леб | Купи леб |
Купи леб, млеко и јајца | Купи леб, млеко и јајца |
Јави се утре, во 10, на Марко. | Јави се на Марко | 2027-01-30 10:00
нарачај две камери | Нарачај две камери | elaks
однеси кабел елакс | Однеси кабел | elaks
закажи нов состанок | Закажи нов состанок | work
исчисти го долниот стан | Исчисти го долниот стан | apts
провери го станот во петок | Провери го станот | 2027-02-05 apts
купи сијалици станови | Купи сијалици | apts
купи леб по работа | Купи леб по работа | work
купи камера за дома лично | Купи камера за дома | personal
плати сметка важно | Плати сметка | ★
плати сметка за струја утре елакс итно | Плати сметка за струја | 2027-01-30 elaks ★
земи лек во 8 навечер | Земи лек | 2027-01-29 20:00
земи лек во 8:30 навечер | Земи лек | 2027-01-29 20:30
состанок вечерва во 8 | Состанок | 2027-01-29 20:00 work
утре вечер кај Ана | Кај Ана | 2027-01-30 19:00
сабота вечер во 9 кај Ана | Кај Ана | 2027-01-30 21:00
филмска вечер во сабота | Филмска вечер | 2027-01-30
собери деца во 5 | Собери деца | 2027-01-29 17:00
во 5 наутро аеродром | Аеродром | 2027-01-29 05:00
аеродром во 4:30 | Аеродром | 2027-01-29 04:30
утре сабајле врати кола | Врати кола | 2027-01-30 08:00
јави се на Ана во 10 и пол | Јави се на Ана | 2027-01-29 10:30
јави се на Ана во пет и пол | Јави се на Ана | 2027-01-29 17:30
јави се на Ана во 10 и 15 | Јави се на Ана | 2027-01-29 10:15
јави се на Ана утре во 10ч | Јави се на Ана | 2027-01-30 10:00
прати понуда до петок | Прати понуда | 2027-02-05
подготви понуда за утре | Подготви понуда | 2027-01-30
од понеделник диета | Диета | 2027-02-01
денеска земи пари | Земи пари | 2027-01-29
задутре сервис | Сервис | 2027-01-31
следната недела сервис | Сервис | 2027-02-05
во недела ручек | Ручек | 2027-01-31
плати кирија на 5 | Плати кирија | 2027-02-05
плати кирија на 29 | Плати кирија | 2027-01-29
плати кирија на 31 | Плати кирија | 2027-01-31
плати кирија на 28 | Плати кирија | 2027-02-28
сервис на 15 февруари во 10 | Сервис | 2027-02-15 10:00
сервис 3-ти март | Сервис | 2027-03-03
сервис на 28 јануари | Сервис | 2028-01-28
сервис на 29 февруари | Сервис | 2028-02-29
сервис на 15.02 во 10:30 | Сервис | 2027-02-15 10:30
сервис на 15.13 | Сервис на | 2027-01-29 15:13
јави се за 45 минути | Јави се за 45 минути |
јави се во 45 минути | Јави се во 45 минути |
однеси клучеви на 45 | Однеси клучеви на 45 |
потсети ме да купам леб | Да купам леб | 2027-01-29 13:00
потсети ме утре да купам леб | Да купам леб | 2027-01-30 09:00
remind me to call Ana on February 3rd | Call Ana | 2027-02-03 09:00
Call Marko at 8:30 p.m. | Call Marko | 2027-01-29 20:30
call Marko at 5am | Call Marko | 2027-01-29 05:00
dinner at 8 in the evening | Dinner | 2027-01-29 20:00
meeting on the 3rd at noon | Meeting at noon | 2027-02-03 work
exam at 5 | Exam | 2027-01-29 17:00
order two cameras | Order two cameras | elaks
утре | |  2027-01-30
во 10 | | 2027-01-29 10:00
  Јави се   на Марко${"\n"}утре  | Јави се на Марко | 2027-01-30`.split("\n").slice(1);
const lines = [];      // the last one has a new line in it
for (const l of said) if (l.includes("|")) lines.push(l); else lines.push(l + "\n");
for (let i = lines.length - 1; i > 0; i--) if (lines[i - 1].endsWith("\n")) { lines[i - 1] += lines[i]; lines.splice(i, 1); }
const asked = lines.map((l) => { const [text, title, rest] = l.split("|"); return { text: text.replace(/ $/, ""), want: [title.trim(), rest.trim()].join(" | "), now }; });
const show = (r) => [r.title, [r.due_date, r.due_time, r.context, r.priority ? "★" : ""].filter(Boolean).join(" ")].join(" | ");
const of = (x) => ({ title: x[0], due_date: x[1] === "-" ? null : x[1], due_time: x[2] === "-" ? null : x[2], context: x[3] === "-" ? null : x[3], priority: x[4] === "1" });
const js = spoken(now), got = java(asked);
asked.forEach((x, i) => {
  ok(show(js(x.text)) === x.want, `Centrala, “${x.text}”: ${show(js(x.text))} — and not ${x.want}`);
  ok(show(of(got[i])) === x.want, `the widget, “${x.text}”: ${show(of(got[i]))} — and not ${x.want}`);
});

// ---- 2. thousands put together by chance, at hours and days that are at an edge: both the same
let seed = 7;
const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n, one = (l) => l[rnd(l.length)];
const WHAT = ["јави се на Марко", "купи леб, млеко и јајца", "нарачај две камери", "провери го станот", "однеси 12 клучеви", "Call the supplier", "состанок кај Ана", "плати 12.500 ден.", "земи го Петар од аеродром", "монтажа", "", "замени батерија на аларм", "сите станови", "купи леб по работа", "Check 3 cameras", "прати мејл на a@b.com"];
const WHEN = ["утре", "денес", "денеска", "вечерва", "задутре", "утре вечер", "петок вечер", "во петок", "до петок", "за утре", "следната недела", "во недела", "овој вторник", "на 5", "на 31", "на 30", "на 29-ти", "15 февруари", "на 29 февруари", "31 април", "на 1 мај", "3rd of march", "on june 12th", "на 15.02", "на 31.12", "tomorrow", "next monday", "by friday", "on the 15th", "tonight", "the day after tomorrow", "на 0", "на 32"];
const HOUR = ["во 10", "во 5", "во пет", "во дванаесет", "во единаесет и пол", "во 7 и 30", "во 10:30", "во 5:30", "05:30", "во 8 навечер", "попладне", "наутро", "сабајле", "навечер", "во 3 наутро", "во 9 попладне", "во 25", "во 12 часот", "во 1 час", "10ч", "во 9ч", "at 5", "at 8 pm", "at 12 am", "at 6:15 p.m.", "in the morning", "во 24:10", "во 12:75", "@ 9:05", "во 45 минути"];
const TAG = ["елакс", "лично", "работа", "станови", "важно", "итно", "важно елакс", "elaks urgent", "private", "apts", "лично работа"], ASK = ["потсети ме", "remind me to", "потсети", "reminder"];
const NOW = ["2027-01-01T00:00:00", "2027-01-31T23:59:00", "2028-02-29T08:30:00", "2027-02-28T22:59:59", "2027-03-28T01:30:00", "2027-10-31T12:00:00", "2027-12-31T23:30:00", "2027-08-30T06:05:00", "2027-04-30T17:45:00"];
const many = Array.from({ length: 6000 }, () => {
  let p = [one(WHAT)];
  if (rnd(4)) p.splice(rnd(2) * p.length, 0, one(WHEN));
  if (rnd(4)) p.splice(rnd(p.length + 1), 0, one(HOUR));
  if (!rnd(6)) p.unshift(one(ASK));
  if (!rnd(3)) p.push(one(TAG));
  let t = p.filter(Boolean).join(one([" ", " ", " ", ", ", "  ", ". ", "\n"]));
  if (!rnd(5)) t = t.toUpperCase();
  return { text: t + one(["", "", "", ".", "!", " "]), now: one(NOW), heard: !rnd(3) };
});
const all = java(many), by = Object.fromEntries(NOW.map((n) => [n, spoken(n)]));
many.forEach((x, i) => { const a = show(by[x.now](x.text, x.heard)), b = show(of(all[i])); ok(a === b, `at ${x.now}${x.heard ? ", heard" : ""}, “${x.text.replaceAll("\n", "¶")}”: Centrala ${a}, the widget ${b}`); });

// ---- 3. chosen by hand in the window: what goes from the title, what stays, and what is marked
const hand = [
  [{ text: "Јави се на Марко утре во 10" }, "Јави се на Марко | 2027-01-30 10:00", "утре|во 10", ""],
  [{ text: "Јави се на Марко утре во 10", day: "2027-01-29" }, "Јави се на Марко | 2027-01-29 10:00", "во 10", "утре"],
  [{ text: "Јави се на Марко утре во 10", day: "2027-01-30", time: "10:00" }, "Јави се на Марко | 2027-01-30 10:00", "утре|во 10", ""],
  [{ text: "Јави се на Марко утре во 10", time: "11:30" }, "Јави се на Марко | 2027-01-30 11:30", "утре", "во 10"],
  [{ text: "Собери пари во 10 канцеларии", time: "none" }, "Собери пари во 10 канцеларии | ", "", ""],
  [{ text: "Земи лек во 8 навечер", time: "21:00" }, "Земи лек | 2027-01-29 21:00", "", "во 8|навечер"],
  [{ text: "Подготви понуда за утре", day: "2027-01-29" }, "Подготви понуда за утре | 2027-01-29", "", ""],
  [{ text: "Однеси на 3 кат", day: "2027-01-30" }, "Однеси на 3 кат | 2027-01-30", "", ""],
  [{ text: "Плати на 15.02", day: "2027-01-30" }, "Плати на 15.02 | 2027-01-30", "", ""],
  [{ text: "Потсети ме да купам леб", time: "none" }, "Потсети ме да купам леб | ", "", ""],
  [{ text: "Потсети ме да купам леб", time: "18:00" }, "Да купам леб | 2027-01-29 18:00", "Потсети ме", ""],
  [{ text: "Потсети ме да купам леб", day: "2027-02-02" }, "Да купам леб | 2027-02-02 09:00", "Потсети ме", ""],
  [{ text: "Однеси кабел елакс", area: "personal" }, "Однеси кабел елакс | personal", "", ""],
  [{ text: "Однеси кабел елакс", area: "elaks" }, "Однеси кабел | elaks", "елакс", ""],
  [{ text: "Плати сметка важно", star: 0 }, "Плати сметка важно | ", "", ""],
  [{ text: "Плати сметка важно" }, "Плати сметка | ★", "важно", ""],
  [{ text: "Плати сметка", star: 1 }, "Плати сметка | ★", "", ""],
  [{ text: "Однеси кабел елакс", areas: "personal,work" }, "Однеси кабел елакс | ", "", ""],
  [{ text: "Собери ги во 5:30", heard: true }, "Собери ги | 2027-01-29 17:30", "во 5:30", ""],
  [{ text: "Утре,\nво 10, Марко" }, "Марко | 2027-01-30 10:00", "Утре,|во 10,", ""],
];
java(hand.map(([x]) => ({ now, ...x }))).forEach((r, i) => {
  const [x, want, used, over] = hand[i], a = [show(of(r)), r[5], r[6]].join(" / "), b = [want, used, over].join(" / ");
  ok(a === b, `by hand, ${JSON.stringify(x)}: ${a} — and not ${b}`);
});

// ---- 4. what comes from the microphone in pieces
const stutter = ["јави јави се јави се", "call Evan call Evan and and make", "купи леб", "утре утре во 10 во 10", "а а а а", "Јави се јави се на Марко"];
java(stutter.map((twice) => ({ twice }))).forEach((r, i) => ok(r[0] === despam(stutter[i]), `twice, “${stutter[i]}”: ${r[0]} — and not ${despam(stutter[i])}`));
ok(mergeText("јави се", "јави се на Марко") === "јави се на Марко", "two pieces");

rmSync(dir, { recursive: true, force: true });
console.log(bad ? `${bad} not right` : `${asked.length} sentences, ${many.length} by chance and ${hand.length} by hand: understood the same`);
process.exit(bad ? 1 : 0);
