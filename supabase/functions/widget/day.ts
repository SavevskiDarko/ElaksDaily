// One person's day for the Android widget, ready to draw: what the database
// gave (widget_day, migration 0016) turned into numbers and lines of text, in
// their language. The phone only draws it, so a word can change here without
// anybody installing anything again.
//
// The rules are the app's own, so the widget and Home always say the same:
// taskBuckets and dayExtras in index.html, and occurs.ts for repeating tasks.
// For a phone with the whole-screen alarm on, it also says what rings and when.
import { CLOSE, closeId, type Evening, eveningSaid, isClose } from "../push/close.ts";
import { occursOn, type Repeating } from "../push/occurs.ts";
import { quietNow } from "../push/quiet.ts";
import { areasOf } from "./add.ts";

type Task = Repeating & {
  id: string; title: string; context: string; due_time: string | null; done: boolean | null; last_done: string | null;
  priority: boolean | null; habit: boolean | null; apartment_id: string | null; stay_apartment: string | null;
  client: string | null; guest: string | null; who: string | null;
};
type Job = { id: string; title: string; on: string; time: string | null; address: string | null; client: string | null; site: string | null };
type Stay = { id: string; apartment_id: string; flat: string | null; in: string; out: string; arrived: boolean; out_time: string | null; blocked: boolean };
export type Rows = {
  prefs: { lang?: string; names?: boolean; alarm?: Alarm } | null;
  app: string | null;
  me: { user_id?: string; display_name?: string | null; role?: string; task_contexts?: string[] | null; see_elaks?: boolean; see_apts?: boolean; hide_tabs?: string[] | null; hide_apts?: string[] | null } | null;
  tasks: Task[]; ticks: { task: string; on: string }[]; jobs: Job[]; stays: Stay[]; checkout: unknown;
};
// Settings → Widget and alarm, for this phone: which things ring, how many minutes before a job
// (0: not at all), and the quiet hours this phone has for its notifications
export type Alarm = { on?: boolean; tasks?: boolean; jobs?: number; guests?: boolean; close?: boolean; quiet?: { from: string; to: string } | null; both?: boolean };   // both: push (rings.ts)
// what only the alarm asks about a task or a job: is there a reminder, and whose is it; and how many questions wait this evening
export type Asked = {
  close?: Evening | null;
  tasks: { id: string; remind: boolean | null; remind_before: number | null; assigned_to: string | null; owner_uid: string | null }[];
  jobs: { id: string; assigned_to: string | null }[];
};
// One alarm. `at` is when it rings and `on` when the thing itself is, both by the phone's own clock;
// `go` is what it opens, and `act` its first button; `tick` in it is the line's own: then that button ticks the task.
export type Ring = { id: string; at: string; on: string; a: string; s: string[]; go: string; act: { b: string; go: string; tick?: string } };
// one line of the widget: its time (or the day it was for, when late), whose
// colour it has, what it is, what stands under it, and what a tap opens. A task can be ticked on it (done.ts):
// `tick` is the day that is for when it repeats, and "once" when it does not
export type Line = { t: string; k: string; a: string; s: string; go: string; late: boolean; tick?: string };

const MAX_LINES = 40;                       // in the widget they are a list that moves; each costs the phone some memory
const MAX_RINGS = 60;                       // today and tomorrow together
const GUEST_BEFORE = 30;                    // minutes before a guest leaves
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

// ---- the whole-screen alarm ----
// Only what has an hour can ring: a task with a reminder at the minute the reminder asks for, a job some time
// before it starts, a guest some time before they leave, and in the evening "close the day" at the hour chosen for
// it. What is given to somebody else rings on their phone.
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const clock = (n: number) => String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");
// When it rings. Not in quiet hours: when they end in time it waits for that, otherwise it does not ring.
export function ringAt(t: string, before: number, quiet?: Alarm["quiet"]): string | null {
  const start = mins(t), at = Math.max(0, start - before);
  if (!quietNow(quiet, clock(at))) return clock(at);
  const end = mins(quiet!.to);
  return end > at && end <= start ? clock(end) : null;
}
// what has to be looked up first: the tasks and jobs with an hour, of today and of tomorrow
export function askFor(d: Rows, day: string) {
  const a = d.prefs?.alarm, days = [day, addDays(day, 1)];
  return {
    tasks: a?.on && a.tasks !== false ? d.tasks.filter((t) => t.due_time && !isClose(t) && days.some((ds) => occursOn(t, ds))).map((t) => t.id) : [],
    jobs: a?.on && a.jobs !== 0 ? d.jobs.filter((j) => j.time && days.includes(j.on)).map((j) => j.id) : [],
    // this evening's questions, if they are still to come
    close: a?.on && a.close !== false ? d.tasks.find((t) => t.id === closeId(d.me?.user_id) && t.due_time && occursOn(t, day) && t.last_done !== day
      && !d.ticks.some((x) => x.task === t.id && x.on === day)) ?? null : null,
  };
}
function ringer(d: Rows, asked: Asked) {
  const a = d.prefs?.alarm ?? {}, me = d.me?.user_id, T = (en: string, mk: string) => (d.prefs?.lang === "mk" ? mk : en), out: Ring[] = [];
  const add = (id: string, day: string, t: string, before: number, r: Omit<Ring, "id" | "at" | "on">) => {
    const at = ringAt(t, before, a.quiet);
    if (at) out.push({ id, at: day + "T" + at, on: day + "T" + t, ...r });
  };
  const open = (go: string) => ({ go, act: { b: T("Open", "Отвори"), go } });
  return {
    out,
    task(t: Task, day: string, at: string, line: Line, client: string | null) {
      const x = asked.tasks.find((r) => r.id === t.id);
      if (a.tasks === false || !x?.remind || (t.context === "personal" ? x.owner_uid !== me : x.assigned_to && x.assigned_to !== me)) return;
      add("task:" + t.id, day, at, Number(x.remind_before) || 0, { a: line.a, s: [line.s, client ?? ""].filter(Boolean), go: line.go,
        act: { b: T("✓ Done", "✓ Готово"), go: `${line.go}&do=done&on=${day}`, tick: line.tick } });      // ticked for the day it rang for; go: for an app before version 6
    },
    job(j: Job, day: string, at: string, line: Line, where: string) {
      const x = asked.jobs.find((r) => r.id === j.id);
      if (a.jobs === 0 || !x || (x.assigned_to && x.assigned_to !== me)) return;
      add("job:" + j.id, day, at, Number(a.jobs) || 60, { a: line.a, s: [T("Job · Elaks", "Работа · Елакс"), where].filter(Boolean), ...open(line.go) });
    },
    // the numbers are this evening's; what tomorrow's will be nobody knows yet
    close(day: string, at: string, line: Line, first: boolean) {
      if (a.close !== false) add("close", day, at, 0, { a: line.a, s: eveningSaid(first ? asked.close ?? null : null, d.prefs?.lang === "mk"), go: line.go, act: { b: T("Start", "Почни"), go: line.go } });
    },
    guest(s: Stay, day: string, at: string, line: Line) { if (a.guests) add("stay:" + s.id, day, at, GUEST_BEFORE, { a: line.a, s: [line.s], ...open(line.go) }); },
  };
}

// the widget for one day; `now` ("HH:MM") is only asked whether a guest has left
export function dayOf(d: Rows, day: string, now: string, alarm?: ReturnType<typeof ringer>, first = true) {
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
    const close = isClose(t);
    if (close && t.id !== closeId(me.user_id)) continue;      // another person's evening, seen by who may see their tasks
    const isSettled = (ds: string) => t.recurrence ? settled.has(t.id + ":" + ds) || t.last_done === ds : !!t.done;
    const ctx = CTX[t.context] ?? CTX.work;
    const line = close ? { k: t.context, a: T(CLOSE[0], CLOSE[1]), go: "?go=close:" + day, star: false, s: T("A few questions", "Неколку прашања") } : {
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
      const at = hm(t.due_time), row = { ...line, t: at, late: false, ...(close ? {} : { tick: t.recurrence ? day : "once" }) };
      (at ? timed : free).push(row);
      if (at && close) alarm?.close(day, at, row, first);
      else if (at) alarm?.task(t, day, at, row, names && !flat(row.a).includes(flat(t.client)) ? t.client : null);
      if (missed) tasksLate++;                        // today's line says it; the missed day adds to the number
    } else if (missed) { tasksLate++; past.push({ ...line, t: dm(missed), on: missed, late: true, ...(close ? {} : { tick: t.recurrence ? missed : "once" }) }); }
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
    const at = hm(j.time), row = { ...line, t: at, late: false };
    (at ? timed : free).push(row);
    if (at) alarm?.job(j, day, at, row, where);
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
    if (s.out === day && now < leaves) {
      const row = { ...line, t: leaves, s: T("Guest leaves", "Гостин заминува") };
      guests++; timed.push(row); alarm?.guest(s, day, leaves, row);
    }
  }

  // by the clock, then what has no time (starred first), then what is late: the newest first
  timed.sort((a, b) => a.t.localeCompare(b.t) || Number(b.star) - Number(a.star));
  free.sort((a, b) => Number(b.star) - Number(a.star));
  past.sort((a, b) => Number(b.star) - Number(a.star) || b.on.localeCompare(a.on));
  const all = [...timed, ...free, ...past];
  const list: Line[] = all.slice(0, MAX_LINES).map(({ t, k, a, s, go, late, tick }) => ({ t, k, a, s, go, late, ...(tick ? { tick } : {}) }));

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
// page by itself, even before it has a signal again. The same for the alarm:
// the phone keeps the times and rings by itself (asked: null when it is off).
export function widgetAnswer(d: Rows, day: string, now: string, asked: Asked | null = null) {
  const mk = d.prefs?.lang === "mk", next = addDays(day, 1), alarm = asked ? ringer(d, asked) : undefined;
  const days = [dayOf(d, day, now, alarm), dayOf(d, next, "00:00", alarm, false)];
  return {
    lang: mk ? "mk" : "en", app: d.app, who: d.me?.display_name ?? "",
    days: [{ ...days[0], tomorrow: Number(days[1].all.n) ? `${mk ? "Утре" : "Tomorrow"}: ${days[1].all.n}` : "" }, { ...days[1], tomorrow: "" }],
    more: mk ? "уште" : "more", empty: mk ? "Нема ништо повеќе за денес" : "Nothing left for today",
    // where a task added on the widget can go: none of them, and its + and microphone are not there
    add: areasOf(d.me).filter((k) => CTX[k]).map((k) => ({ k, n: CTX[k][mk ? 1 : 0] })),
    alarm: alarm ? { quiet: d.prefs?.alarm?.quiet ?? null, ring: alarm.out.sort((a, b) => a.at.localeCompare(b.at) || a.on.localeCompare(b.on)).slice(0, MAX_RINGS) } : null,
  };
}
