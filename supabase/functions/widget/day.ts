// One person's day for the Android widget, ready to draw: what the database
// gave (widget_day, migration 0016) turned into numbers and lines of text, in
// their language. The phone only draws it, so a word can change here without
// anybody installing anything again.
//
// The rules are the app's own, so the widget and Home always say the same:
// taskBuckets and dayExtras in index.html, and occurs.ts for repeating tasks.
import { occursOn, type Repeating } from "../push/occurs.ts";

type Task = Repeating & {
  id: string; title: string; context: string; due_time: string | null; done: boolean | null; last_done: string | null;
  priority: boolean | null; habit: boolean | null; apartment_id: string | null; stay_apartment: string | null;
  client: string | null; guest: string | null; who: string | null;
};
type Job = { id: string; title: string; on: string; time: string | null; address: string | null; client: string | null; site: string | null };
type Stay = { id: string; apartment_id: string; flat: string | null; in: string; out: string; arrived: boolean; out_time: string | null; blocked: boolean };
export type Rows = {
  prefs: { lang?: string; names?: boolean } | null;
  app: string | null;
  me: { display_name?: string | null; role?: string; see_elaks?: boolean; see_apts?: boolean; hide_tabs?: string[] | null; hide_apts?: string[] | null } | null;
  tasks: Task[]; ticks: { task: string; on: string }[]; jobs: Job[]; stays: Stay[]; checkout: unknown;
};
// one line of the widget: its time (or the day it was for, when late), whose
// colour it has, what it is, what stands under it, and what a tap opens
export type Line = { t: string; k: string; a: string; s: string; go: string; late: boolean };

const MAX_LINES = 20;                       // more than any widget can show
const WD = {
  en: { s: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], l: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] },
  mk: { s: ["Нед", "Пон", "Вто", "Сре", "Чет", "Пет", "Саб"], l: ["Недела", "Понеделник", "Вторник", "Среда", "Четврток", "Петок", "Сабота"] },
};
const MONTH = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  mk: ["јан", "фев", "мар", "апр", "мај", "јун", "јул", "авг", "сеп", "окт", "ное", "дек"],
};
const CTX: Record<string, [string, string]> = { work: ["Work", "Работа"], elaks: ["Elaks", "Елакс"], personal: ["Personal", "Лично"], apts: ["Apts", "Станови"] };

const utc = (ds: string) => new Date(ds + "T00:00:00Z");
export const addDays = (ds: string, n: number) => new Date(utc(ds).getTime() + n * 86400000).toISOString().slice(0, 10);
const nightsOf = (a: string, b: string) => Math.round((utc(b).getTime() - utc(a).getTime()) / 86400000);
const hm = (v: unknown) => (/^\d{1,2}:\d{2}/.test(String(v ?? "")) ? String(v).slice(0, 5) : "");
const dm = (ds: string) => ds.slice(8, 10) + "-" + ds.slice(5, 7);
const flat = (v: string | null) => String(v ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
// "1 доцни", "2 доцнат", "21 доцни", "11 доцнат"
const mkOne = (n: number) => n % 10 === 1 && n % 100 !== 11;

// A title without the client's or the guest's name: "Check-in: Ana · Flat 1"
// becomes "Check-in · Flat 1". Only names the app itself has linked are known;
// one typed into a title by hand cannot be told from any other word.
export function withoutNames(title: string, names: (string | null | undefined)[]): string {
  let out = title;
  for (const n of names) {
    const name = (n ?? "").trim();
    if (name.length < 2) continue;
    const word = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    out = out.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, "giu"), "$1");
  }
  if (out === title) return title;
  return out.replace(/\(\s*\)/g, "").replace(/\s+/g, " ")
    .replace(/(?:\s*[·:,|–—-]\s*){2,}/g, " · ")
    .replace(/^[\s·:,|–—-]+|[\s·:,|–—-]+$/g, "").trim();
}

// the widget for one day; `now` ("HH:MM") is only asked whether a guest has left
export function dayOf(d: Rows, day: string, now: string) {
  const mk = d.prefs?.lang === "mk", names = d.prefs?.names !== false;
  const T = (en: string, m: string) => (mk ? m : en);
  const me = d.me ?? {}, owner = me.role === "owner", tabs = me.hide_tabs ?? [], away = new Set(me.hide_apts ?? []);
  const elaks = owner ? !tabs.includes("elaks") : !!me.see_elaks;
  const apts = owner ? !tabs.includes("apt") : !!me.see_apts;
  const late = (n: number) => (n ? `${n} ${T("late", mkOne(n) ? "доцни" : "доцнат")}` : "");
  const title = (v: string, hide: (string | null)[], other: string) => ((names ? v : withoutNames(v, hide)) || other).slice(0, 140);

  const settled = new Set(d.ticks.map((x) => x.task + ":" + x.on));       // done or let go
  const timed: (Line & { star: boolean })[] = [], free: typeof timed = [], past: (Line & { star: boolean; on: string })[] = [];

  // tasks: taskBuckets
  let tasks = 0, tasksLate = 0;
  for (const t of d.tasks) {
    if ((t.apartment_id && away.has(t.apartment_id)) || (t.stay_apartment && away.has(t.stay_apartment))) continue;
    const isSettled = (ds: string) => t.recurrence ? settled.has(t.id + ":" + ds) || t.last_done === ds : !!t.done;
    const ctx = CTX[t.context] ?? CTX.work;
    const line = {
      k: t.context, a: title(t.title, [t.client, t.guest], T("Task", "Задача")), go: "?task=" + t.id, star: !!t.priority,
      s: [T("Task", "Задача"), T(ctx[0], ctx[1]), t.who].filter(Boolean).join(" · "),
    };
    let missed = "";
    if (!t.recurrence) { if (!t.done && t.due_date && t.due_date < day) missed = t.due_date; }
    else if (t.habit === false) {                     // a habit's missed days are in its record, not chased here
      const back = t.recurrence === "daily" ? Math.max(1, parseInt(String(t.recur_every ?? "")) || 1) : 7;
      for (let i = 1; i <= back && !missed; i++) { const ds = addDays(day, -i); if (occursOn(t, ds) && !isSettled(ds)) missed = ds; }
    }
    if (occursOn(t, day) && !isSettled(day)) {
      tasks++;
      const at = hm(t.due_time);
      (at ? timed : free).push({ ...line, t: at, late: false });
      if (missed) tasksLate++;                        // today's line says it; the missed day adds to the number
    } else if (missed) { tasksLate++; past.push({ ...line, t: dm(missed), on: missed, late: true }); }
  }

  // work booked: dayExtras
  let jobs = 0, jobsLate = 0;
  if (elaks) for (const j of d.jobs) {
    if (!j.on || j.on > day) continue;
    const site = j.site && j.client && (flat(j.site).includes(flat(j.client)) || flat(j.client).includes(flat(j.site))) ? null : j.site;
    const where = names ? [j.client, site, j.address].filter(Boolean).join(", ") : "";
    const line = { k: "elaks", a: title(j.title, [j.client, j.site, j.address], T("Job", "Работа")), s: where || T("Job · Elaks", "Работа · Елакс"), go: "?job=" + j.id, star: false };
    if (j.on < day) { jobsLate++; past.push({ ...line, t: dm(j.on), on: j.on, late: true }); continue; }
    jobs++;
    const at = hm(j.time);
    (at ? timed : free).push({ ...line, t: at, late: false });
  }

  // guests coming and going: the flat says enough, so no guest is ever named
  let guests = 0;
  if (apts) for (const s of d.stays) {
    if (s.blocked || away.has(s.apartment_id)) continue;
    const line = { k: "apts", a: s.flat || T("Apartment", "Стан"), go: "?go=stay:" + s.id, star: false, late: false };
    const n = nightsOf(s.in, s.out), leaves = hm(s.out_time) || hm(d.checkout) || "11:00";
    if (s.in === day && !s.arrived) {
      guests++;
      free.push({ ...line, t: "", s: T(`Guest arrives · ${n} night${n === 1 ? "" : "s"}`, `Гостин доаѓа · ${n} ${n === 1 ? "ноќ" : "ноќи"}`) });
    }
    if (s.out === day && now < leaves) { guests++; timed.push({ ...line, t: leaves, s: T("Guest leaves", "Гостин заминува") }); }
  }

  // by the clock, then what has no time (starred first), then what is late: the newest first
  timed.sort((a, b) => a.t.localeCompare(b.t) || Number(b.star) - Number(a.star));
  free.sort((a, b) => Number(b.star) - Number(a.star));
  past.sort((a, b) => Number(b.star) - Number(a.star) || b.on.localeCompare(a.on));
  const all = [...timed, ...free, ...past];
  const list: Line[] = all.slice(0, MAX_LINES).map(({ t, k, a, s, go, late }) => ({ t, k, a, s, go, late }));

  const wd = utc(day).getUTCDay(), date = `${Number(day.slice(8, 10))} ${MONTH[mk ? "mk" : "en"][Number(day.slice(5, 7)) - 1]}`, W = WD[mk ? "mk" : "en"];
  const tile = (label: string, n: number, l: number, go: string) => ({ label, n: String(n), late: late(l), go });
  return {
    date: day, day: `${W.l[wd]} ${date}`, dayShort: `${W.s[wd]} ${date}`,
    all: tile(T("today", "денес"), tasks + jobs + guests, tasksLate + jobsLate, "?go=today"),
    tiles: [
      tile(T("Tasks", "Задачи"), tasks, tasksLate, "?go=today"),
      ...(elaks ? [tile(T("Jobs", "Работи"), jobs, jobsLate, "?job=list")] : []),
      ...(apts ? [tile(T("Guests", "Гости"), guests, 0, "?go=apt")] : []),
    ],
    list, total: all.length,
  };
}

// Today, and tomorrow as it stands now: after midnight the phone turns the
// page by itself, even before it has a signal again.
export function widgetAnswer(d: Rows, day: string, now: string) {
  const mk = d.prefs?.lang === "mk", next = addDays(day, 1);
  const days = [dayOf(d, day, now), dayOf(d, next, "00:00")];
  return {
    lang: mk ? "mk" : "en", app: d.app, who: d.me?.display_name ?? "",
    days: [{ ...days[0], tomorrow: Number(days[1].all.n) ? `${mk ? "Утре" : "Tomorrow"}: ${days[1].all.n}` : "" }, { ...days[1], tomorrow: "" }],
    more: mk ? "уште" : "more", empty: mk ? "Нема ништо повеќе за денес" : "Nothing left for today",
  };
}
