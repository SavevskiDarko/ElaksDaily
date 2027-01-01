// Closing the day: how many questions the evening screen has for a person, and
// how many days in a row they have written down. Said by the evening's message
// (push) and by the whole-screen alarm (widget), before the app is opened.
//
// The questions are the app's own — cdAsks in index.html, "closing the day" —
// kept the same here, so the number said is the number that waits there. What
// changes there changes here. Each person is counted only what the app would
// show them: their areas, their tabs, the flats they see.
import { occursOn, type Repeating } from "./occurs.ts";

// It is kept as a private daily task, and its id is made from the person's own
export const isClose = (t: { id: unknown }) => String(t.id).startsWith("c105eda7");
export const closeId = (person: unknown) => "c105eda7" + String(person ?? "").slice(8);
export const CLOSE: [string, string] = ["Close the day", "Затвори го денот"];

export type Evening = { n: number | null; run: number };       // n: null when it could not be counted
type Task = Repeating & { id: string; last_done?: string | null };
const LATE = 5;                                                // no more late ones of a kind are asked in one evening
const plus = (ds: string, n: number) => new Date(Date.parse(ds + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const hm = (v: unknown) => String(v ?? "").slice(0, 5);
const num = (v: unknown) => parseFloat(String(v ?? "")) || 0;
const sum = (rows: any[], of: string) => rows.reduce((n, r) => n + num(r[of]), 0);
// the day something happened, by the clock the app is used by
const dayIn = (at: unknown) => (at ? new Date(String(at)).toLocaleDateString("sv-SE", { timeZone: "Europe/Skopje" }) : "");

export async function countAsks(db: any, me: any, day: string, now: string): Promise<number> {
  const owner = me.role === "owner", tabs: string[] = me.hide_tabs ?? [], away = new Set(me.hide_apts ?? []), limited = !owner && !!me.apts_own_only;
  const elaks = owner ? !tabs.includes("elaks") : !!me.see_elaks, apts = owner ? !tabs.includes("apt") : !!me.see_apts;
  const areas: string[] = owner ? ["work", "elaks", "personal", "apts"] : me.task_contexts ?? [];
  const mine = (x: any) => !x.assigned_to || x.assigned_to === me.user_id;
  const come = (on: string, at: unknown) => on < day || (on === day && hm(at) <= now);      // its day, and its hour if it has one
  const few = (rows: { on: string }[]) => rows.filter((x) => x.on === day).length + Math.min(LATE, rows.filter((x) => x.on < day).length);
  const got = async (q: any) => {
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return data ?? [];
  };
  const from = plus(day, -1) + "T20:00:00Z";                   // the day begins an hour or two before it does in Greenwich
  const JOB = "id, status, assigned_to, scheduled_on, scheduled_time, offer_id", TASK = "id, context, owner_uid, assigned_to, apartment_id, stay_id, due_date, due_time, last_done, "
    + "recurrence, recur_from, recur_until, recur_every, recur_days, recur_dow, recur_dom";
  const [once, again, ticks, todo, done, stays, accounts, source, flats, spent] = await Promise.all([
    got(db.from("tasks").select(TASK).is("recurrence", null).eq("done", false).lte("due_date", day)),
    got(db.from("tasks").select(TASK).not("recurrence", "is", null)),
    got(db.from("task_completions").select("task_id").eq("done_on", day)),
    elaks ? got(db.from("jobs").select(JOB).not("status", "in", "(done,cancelled)")) : [],
    elaks ? got(db.from("jobs").select(JOB + ", done_at").eq("status", "done").not("offer_id", "is", null).gte("done_at", from).lt("done_at", plus(day, 1) + "T00:00:00Z")) : [],
    apts ? got(db.from("stays").select("id, apartment_id, guest_name, notes, check_in, check_out, arrived_at, amount, account_id, source").lte("check_in", day)
      .or(`check_in.gte.${plus(day, -60)},check_out.eq.${day},arrived_at.gte.${from}`)) : [],
    apts ? got(db.from("accounts").select("id, name, payout_delay_days").eq("active", true).order("sort")) : [],
    // only the owner's app can read the settings
    apts && owner ? got(db.from("app_settings").select("value").eq("key", "account_by_source")) : [],
    limited ? got(db.from("apartments").select("id, managed_by")) : [],
    // Money has come with a file of its own; without it nobody is asked what they spent
    tabs.includes("money") ? null : db.from("money_entries").select("id").eq("user_id", me.user_id).eq("kind", "expense").eq("on_date", day).limit(1).then((r: any) => (r.error ? null : r.data)),
  ]);
  // the flats they see: not one they have put away, nor one that is not theirs (own: their personal task is theirs, whatever flat it is about)
  const flatOk = (id: unknown, own = false) => !id || (!away.has(id) && (own || !limited || (me.apt_ids ?? []).includes(id) || flats.some((a: any) => a.id === id && a.managed_by === me.user_id)));
  let n = 1 + (spent && !spent.length ? 1 : 0);                 // "anything else?", and what was spent when nothing is written down yet

  // work still to do
  n += few(todo.filter((j: any) => j.scheduled_on && mine(j) && come(j.scheduled_on, j.scheduled_time)).map((j: any) => ({ on: j.scheduled_on })));
  // work finished that day and not paid in order; not while another job of that offer is open, or its cable is not measured
  const ids = [...new Set(done.filter((j: any) => dayIn(j.done_at) === day && (owner || j.assigned_to === me.user_id) && !todo.some((x: any) => x.offer_id === j.offer_id)).map((j: any) => j.offer_id))];

  // guests: did they come, and is the money in on the day it should be (or the day they came, if later) and on the day they leave
  let map: Record<string, string> = {};
  try { const v = source[0]?.value; map = (typeof v === "string" ? JSON.parse(v || "{}") : v) ?? {}; } catch { /* not set */ }
  const cash = accounts.find((a: any) => /cash|кеш/i.test(a.name ?? ""))?.id;
  const asked = new Set<string>(), owing: any[] = [];
  for (const s of stays) {
    if (!flatOk(s.apartment_id) || /^Blocked/i.test(s.guest_name ?? "") || /^Blocked/i.test(s.notes ?? "")) continue;
    if (!s.arrived_at && (s.check_in === day || (s.check_in === plus(day, -1) && s.check_out > day))) { asked.add(s.id); continue; }
    const at = s.account_id || map[s.source || "Direct"] || cash, came = dayIn(s.arrived_at);
    const due = plus(s.check_in, parseInt(accounts.find((a: any) => a.id === at)?.payout_delay_days) || 0);
    if ((came > due ? came : due) === day || s.check_out === day) owing.push(s);
  }

  const [offers, paid, stayPaid] = await Promise.all([
    ids.length ? got(db.from("offers").select("id, status, grand_total, paid_amount, items").in("id", ids)) : [],
    ids.length ? got(db.from("offer_payments").select("offer_id, amount").in("offer_id", ids)) : [],
    owing.length ? got(db.from("stay_payments").select("stay_id, amount").in("stay_id", owing.map((s) => s.id))) : [],
  ]);
  for (const o of offers) {
    const rows = paid.filter((p: any) => p.offer_id === o.id), left = num(o.grand_total) - (rows.length ? sum(rows, "amount") : num(o.paid_amount));
    if (o.status !== "rejected" && num(o.grand_total) > 0 && Math.abs(left) > 0.005 && !(o.items ?? []).some((i: any) => i.unit === "m" && typeof i.consumed !== "number")) n++;
  }
  for (const s of owing) if (num(s.amount) - sum(stayPaid.filter((p: any) => p.stay_id === s.id), "amount") > 0.005) asked.add(s.id);
  n += asked.size;

  // tasks: that day's and the late ones, but not one about a guest who is asked about already
  const settled = new Set(ticks.map((x: any) => x.task_id));
  const open = [...once, ...again].filter((t: any) => !isClose(t) && areas.includes(t.context) && mine(t) && (t.context !== "personal" || !t.owner_uid || t.owner_uid === me.user_id)
    && !asked.has(t.stay_id) && flatOk(t.apartment_id, t.context === "personal") && (!t.recurrence || (occursOn(t, day) && !settled.has(t.id) && t.last_done !== day)) && come(t.recurrence ? day : t.due_date, t.due_time));
  // a task about a guest belongs to the guest's flat
  const of = away.size || limited ? [...new Set(open.map((t: any) => t.stay_id).filter(Boolean))] : [];
  const about = of.length ? await got(db.from("stays").select("id, apartment_id").in("id", of)) : [];
  return n + few(open.filter((t: any) => flatOk(about.find((s: any) => s.id === t.stay_id)?.apartment_id, t.context === "personal")).map((t: any) => ({ on: t.recurrence ? day : t.due_date })));
}

// How many evenings in a row, up to that day (habitStreak in the app): a day let go counts neither way, and the
// day itself only when it is closed already.
export function inRow(t: Task, ticks: { done_on: string; skipped?: boolean | null }[], day: string): number {
  const was = new Map(ticks.map((x) => [x.done_on, !!x.skipped]));
  let run = 0;
  for (let i = 0; i < 400; i++) {
    const d = plus(day, -i);
    if (!occursOn(t, d) || was.get(d) === true) continue;
    if (was.has(d) || t.last_done === d) run++;
    else if (i > 0) break;
  }
  return run;
}

// Both numbers for one evening. A count that fails is left out, and the evening is said all the same.
export async function evening(db: any, me: any, t: Task, day: string, now: string): Promise<Evening> {
  const [n, run] = await Promise.all([
    countAsks(db, me, day, now).catch((e) => { console.error("close count", String(e)); return null; }),
    (async () => {
      const { data } = await db.from("task_completions").select("done_on, skipped").eq("task_id", t.id).lte("done_on", day).order("done_on", { ascending: false }).limit(400);
      return inRow(t, data ?? [], day);
    })().catch(() => 0),
  ]);
  return { n, run };
}

// "5 прашања · една минута" and "🔥 6 дена по ред"; e: null for an evening that is still to come
export function eveningSaid(e: Evening | null, mk: boolean): string[] {
  const n = e?.n, one = (x: number) => x % 10 === 1 && x % 100 !== 11;
  const asks = n ? (mk ? `${n} ${one(n) ? "прашање" : "прашања"}` : `${n} question${n === 1 ? "" : "s"}`) : mk ? "Неколку прашања" : "A few questions";
  const time = n && n > 8 ? (mk ? "две минути" : "two minutes") : mk ? "една минута" : "one minute";
  return [`${asks} · ${time}`, ...(e && e.run > 1 ? [`🔥 ${e.run} ${mk ? (one(e.run) ? "ден" : "дена") + " по ред" : "days in a row"}`] : [])];
}
