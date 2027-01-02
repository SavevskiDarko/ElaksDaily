// Elaks Ops — push sender
// Runs on a schedule (every 5 min). Sends:
//  1. task reminders (tasks with remind=true, due today at/past due_time), and
//     in the evening "close the day" to whoever has it on (close.ts). What is
//     due together comes in one message, and a phone that rings for it gets none (rings.ts)
//  2. daily digest at the configured hour (today's tasks + low stock)
//  3. low stock: one message as articles reach their minimum
//  …and further down: jobs — told to whoever is given one (?job=, from the
//  app), and the evening before to everyone going somewhere tomorrow — and
//  money: invoices not paid on time, supplier bills coming due
//
// Secrets needed (supabase secrets set):
//  VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@example.com)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { CLOSE, closeId, evening, eveningSaid, isClose } from "./close.ts";
import { occursOn } from "./occurs.ts";
import { quietNow } from "./quiet.ts";
import { type Phone, ringsThere } from "./rings.ts";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

// Skopje local time
function nowLocal(): Date {
  return new Date(
    new Date().toLocaleString("en-US", { timeZone: "Europe/Skopje" }),
  );
}
const pad = (n: number) => String(n).padStart(2, "0");

// Whether a person sees a flat, as the app shows it to them: the owner sees
// every one but those they have put away (hide_apts); anyone else needs the
// Apartments tab, and if limited, the flat must be one they manage or one they
// have been given (apt_ids). The columns arrive with migration 0006 and read
// as empty before it, which leaves things as they were.
// A section's news goes to whoever has it in front of them: the owner unless
// they have put its tab away (Settings → Team, user_roles.hide_tabs), anyone
// else when they have been given it. A tab put away is one you are not
// following, so its reminders stop with it, the way the app stops loading it.
const sees = (r: any, tab: "elaks" | "apt" | "ins") => r.role === "owner"
  ? !(r.hide_tabs ?? []).includes(tab)
  : !!r[tab === "elaks" ? "see_elaks" : tab === "apt" ? "see_apts" : "see_insurance"];
const aptVisible = (r: any, a: any) => r.role === "owner"
  ? sees(r, "apt") && !(r.hide_apts ?? []).includes(a.id)
  : !!r.see_apts && (!r.apts_own_only || a.managed_by === r.user_id || (r.apt_ids ?? []).includes(a.id));
// the owner hears about a task unless it belongs to a flat they have put away
const ownerSees = (r: any, t: any) => r.role === "owner" && !(t.apartment_id && (r.hide_apts ?? []).includes(t.apartment_id));

// Every message is written twice, [English, Macedonian]. A phone gets it in the
// language the app is in on that phone (push_subscriptions.prefs.lang, saved by
// the app when it opens); one that has not said gets Macedonian.
type Text = string | [string, string];
type Lang = "en" | "mk";
const langOf = (prefs: any): Lang => prefs?.lang === "en" ? "en" : "mk";
const say = (t: Text, lang: Lang): string => typeof t === "string" ? t : t[lang === "en" ? 0 : 1];
// the same sentence built from parts that may each be written twice
const both = (make: (lang: Lang) => string): [string, string] => [make("en"), make("mk")];
const AREAS: Record<string, [string, string]> = {
  work: ["Work", "Работа"], elaks: ["Elaks", "Елакс"], personal: ["Personal", "Лично"], apts: ["Apartments", "Станови"],
};
const MONTHS: Record<Lang, string[]> = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  mk: ["јануари", "февруари", "март", "април", "мај", "јуни", "јули", "август", "септември", "октомври", "ноември", "декември"],
};
// 2026-12-31 as the app writes it: 31-12-2026
const dmy = (d: unknown) => String(d ?? "").slice(0, 10).split("-").reverse().join("-");

// How many phones it went to, how many had been retired by the push service
// (dropped here; the app signs the phone up again when it is next opened),
// and how many failed otherwise — those are logged, as they used to vanish.
// go: where the app opens when it is tapped — "order", "unpaid", "bills",
// "invoice:<id>", "purchase:<id>" (a task or a job has taskId / jobId)
// The kinds a phone can turn off in Settings → Notifications
// (push_subscriptions.prefs.off, migration 0011), by the tag a message carries.
// A test always goes through.
export function kindOf(tag: string): string | null {
  if (/^(task-|assign-|done-)/.test(tag) || tag === "overdue") return "tasks";
  if (tag === "digest") return "digest";
  if (tag === "close") return "close";
  if (/^(job-|eve-)/.test(tag)) return "jobs";
  if (tag === "low-stock") return "stock";
  if (/^(inv-|bill-|off-)/.test(tag) || tag === "money-week") return "money";
  if (/^ical-/.test(tag)) return "bookings";
  if (tag === "bills") return "bills";
  if (/^rent-/.test(tag)) return "rent";
  if (/^(policy-|gc-)/.test(tag)) return "insurance";
  return null;
}

type Msg = { title: Text; body: Text; tag: string; taskId?: string | null; jobId?: string | null; go?: string | null };
const sendToAll = (title: Text, body: Text, tag: string, allow: ((r: any) => boolean) | null = null, taskId: string | null = null, jobId: string | null = null, go: string | null = null) =>
  sendEach((_s, r) => (!allow || (r && allow(r)) ? { title, body, tag, taskId, jobId, go } : null));
// the same for every phone, or for each its own: make says what this one gets, and null is nothing
async function sendEach(make: (s: any, r: any) => Msg | null) {
  const { data: subs } = await db.from("push_subscriptions").select("*");
  const { data: rr } = await db.from("user_roles").select("*");
  const rowOf = new Map((rr ?? []).map((r) => [r.user_id, r]));
  const out = { sent: 0, gone: 0, failed: 0, muted: 0 };
  let about = "";
  const n = nowLocal(), at = `${pad(n.getHours())}:${pad(n.getMinutes())}`;
  for (const s of subs ?? []) {
    const msg = make(s, s.user_id ? rowOf.get(s.user_id) ?? null : null);
    if (!msg) continue;
    const { title, body, tag, taskId = null, jobId = null, go = null } = msg, kind = kindOf(tag), prefs = s.prefs ?? {};
    about = tag;
    if (kind && Array.isArray(prefs.off) && prefs.off.includes(kind)) { out.muted++; continue; }
    const quiet = quietNow(prefs.quiet, at), lang = langOf(prefs);
    try {
      // 12h so a phone that is off or out of signal still receives it
      await webpush.sendNotification(s.sub, JSON.stringify({ title: say(title, lang), body: say(body, lang), tag, taskId, jobId, go, quiet, lang }), { urgency: quiet ? "normal" : "high", TTL: 43200 });
      out.sent++;
    } catch (e: any) {
      if (e.statusCode === 404 || e.statusCode === 410) {
        out.gone++;
        await db.from("push_subscriptions").delete().eq("id", s.id); // expired
      } else {
        out.failed++;
        console.error("push failed", tag, e.statusCode ?? "", String(e.body ?? e.message ?? e).slice(0, 200));
      }
    }
  }
  if (!out.sent && (out.gone || out.failed)) console.warn("push reached no phone", about, JSON.stringify(out));
  return out;
}

// The app's "Send a test": a signed-in person asks for a notification to their
// own phones, through the same sending the reminders use. It answers to the
// person's own sign-in, not the schedule's key, and can reach no one else.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
async function testPush(req: Request) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "content-type": "application/json" } });
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data } = token ? await db.auth.getUser(token) : { data: null };
  const uid = data?.user?.id;
  if (!uid) return json({ error: "sign in" }, 401);
  const out = await sendToAll("Centrala", ["Test: notifications reach this phone ✓", "Проба: известувањата стигнуваат до овој телефон ✓"], "test", (r: any) => r.user_id === uid);
  return json(out);
}

const money = (n: number) => Math.round(n).toLocaleString("en-US");
// Client invoices still owed: not marked paid, not cancelled, and not covered
// by payments on their offer (the app marks those paid; this is for any it
// has not reached yet), with what is still owed on each.
async function unpaidInvoices() {
  const { data: inv } = await db.from("invoices").select("id, number, total, due_date, client_id, offer_id")
    .is("paid_on", null).eq("cancelled", false);
  const ids = [...new Set((inv ?? []).map((i: any) => i.offer_id).filter(Boolean))];
  const { data: offs } = ids.length ? await db.from("offers").select("id, paid_amount").in("id", ids) : { data: [] };
  const paid = (i: any) => parseFloat((offs ?? []).find((o: any) => o.id === i.offer_id)?.paid_amount ?? 0) || 0;
  return (inv ?? []).map((i: any) => ({ ...i, owed: (parseFloat(i.total) || 0) - paid(i) })).filter((i: any) => i.owed > 0.005);
}
const billOwed = (p: any) => (parseFloat(p.total) || 0) - (parseFloat(p.paid_amount) || 0);

// When and where a job is, said the way you would say it: "утре 09:00", "пет 13.11. 09:00".
const WD_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WD_MK = ["нед", "пон", "вто", "сре", "чет", "пет", "саб"];
function dayAfter(ds: string, n = 1) {
  const [y, m, d] = ds.split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
}
function jobWhen(j: any, today: string, lang: Lang) {
  const t = j.scheduled_time ? " " + String(j.scheduled_time).slice(0, 5) : "";
  if (!j.scheduled_on) return say(["no date", "без датум"], lang) + t;
  if (j.scheduled_on === today) return say(["today", "денес"], lang) + t;
  if (j.scheduled_on === dayAfter(today)) return say(["tomorrow", "утре"], lang) + t;
  const [y, m, d] = String(j.scheduled_on).split("-").map(Number);
  return `${(lang === "en" ? WD_EN : WD_MK)[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${pad(d)}.${pad(m)}.${t}`;
}

// The app tells the person given a job, the moment it is given or moved. It
// answers to the sender's own sign-in, and reaches the one the job is for and
// no one else — never the sender, never for a job finished or called off.
async function jobNotice(req: Request) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "content-type": "application/json" } });
  const url = new URL(req.url);
  const jobId = url.searchParams.get("job") ?? "", why = url.searchParams.get("why") === "moved" ? "moved" : "new";
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data } = token ? await db.auth.getUser(token) : { data: null };
  const uid = data?.user?.id;
  if (!uid) return json({ error: "sign in" }, 401);
  const { data: me } = await db.from("user_roles").select("role, see_elaks").eq("user_id", uid).maybeSingle();
  if (!me || !(me.role === "owner" || me.see_elaks)) return json({ error: "not allowed" }, 403);
  const { data: j } = await db.from("jobs").select("id, title, scheduled_on, scheduled_time, assigned_to, status, client_id")
    .eq("id", jobId).maybeSingle();
  if (!j) return json({ error: "no such job" }, 404);
  if (!j.assigned_to || j.assigned_to === uid || j.status === "done" || j.status === "cancelled") return json({ sent: 0 });
  const { data: c } = j.client_id ? await db.from("clients").select("name").eq("id", j.client_id).maybeSingle() : { data: null };
  const { data: who } = await db.from("user_roles").select("display_name").eq("user_id", j.assigned_to).maybeSingle();
  const n = nowLocal(), today = `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
  const out = await sendToAll(why === "moved" ? ["Job moved", "Работата е поместена"] : ["New job for you", "Нова работа за тебе"],
    both((l) => [jobWhen(j, today, l), j.title, c?.name].filter(Boolean).join(" · ")), `job-${j.id}`,
    (r: any) => r.user_id === j.assigned_to, null, j.id);
  return json({ ...out, to: who?.display_name ?? null });
}

Deno.serve(async (req) => {
  if (new URL(req.url).searchParams.get("test")) return testPush(req);
  if (new URL(req.url).searchParams.get("job")) return jobNotice(req);
  // The function is deployed with --no-verify-jwt, so this header is the only
  // thing standing between the schedule and the open internet. Refuse when the
  // secret is missing: without it anyone could fire notifications at every
  // phone and burn the once-a-day markers (reminded_on, low_alerted_on,
  // digest_sent_on, bills_sent_on) so the real reminders never arrive.
  const SECRET = Deno.env.get("PUSH_SECRET");
  if (!SECRET) {
    console.error("PUSH_SECRET is not set — refusing to run. supabase secrets set PUSH_SECRET=...");
    return new Response("not configured", { status: 503 });
  }
  if (req.headers.get("x-push-key") !== SECRET) {
    return new Response("forbidden", { status: 403 });
  }
  const now = nowLocal();
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const hhmm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const dom = now.getDate();

  // A repeating task is settled for today by a tick for today, or by being
  // marked as not happening. last_done alone cannot say so: ticking off an
  // earlier day that was missed moves it to that day, and today's reminder
  // would come anyway. Read by the reminders and by the morning digest.
  const { data: comps } = await db.from("task_completions").select("task_id").eq("done_on", today);
  const settledToday = new Set((comps ?? []).map((c: any) => c.task_id));
  const doneToday = (t: any) => t.recurrence ? settledToday.has(t.id) || t.last_done === today : !!t.done;

  // ---- 1. task reminders ----
  const { data: tasks } = await db.from("tasks").select("*")
    .eq("remind", true).not("due_time", "is", null);
  // A limited person hears about a flat's task only if the flat is theirs —
  // the same rule the database applies to what they can read (migration 0006).
  const { data: aptRows } = await db.from("apartments").select("*");
  const { data: stayRows } = await db.from("stays").select("id, apartment_id").gte("check_out", today);
  const flatOf = (t: any) => t.apartment_id ?? (stayRows ?? []).find((s: any) => s.id === t.stay_id)?.apartment_id ?? null;
  const flatOk = (r: any, t: any) => {
    const id = flatOf(t);
    if (!r.apts_own_only || !id) return true;
    const a = (aptRows ?? []).find((x: any) => x.id === id);
    return !!a && (a.managed_by === r.user_id || (r.apt_ids ?? []).includes(a.id));
  };
  // the phones with the whole-screen alarm (migration 0016; before it there are none)
  const { data: phones } = await db.from("widget_keys").select("id, user_id, prefs, seen_at");
  const rings = (s: any, id: string, at: string, due: string) => ringsThere((phones ?? []) as Phone[], s, id, today, at, due);
  const due: { t: any; who: (r: any) => boolean; at: string; time: string; tail: [string, string] }[] = [];
  for (const t of tasks ?? []) {
    // on the days the Tasks tab lists it, by the same rules — see occurs.ts
    const isToday = occursOn(t, today);
    // Fire ahead of the task by however many minutes it asks for — a reminder
    // that arrives as something starts is too late to be any use.
    const lead = Number(t.remind_before) || 0;
    const fireAt = (() => {
      const [h, m] = t.due_time.slice(0, 5).split(":").map(Number);
      const mins = Math.max(0, h * 60 + m - lead);
      return String(Math.floor(mins / 60)).padStart(2, "0") + ":" + String(mins % 60).padStart(2, "0");
    })();
    if (isToday && !doneToday(t) && t.reminded_on !== today && fireAt <= hhmm) {
      // The evening's questions, to the one they are for and nobody else. It opens them; there is nothing to tick off.
      if (isClose(t)) {
        const { data: me, error } = await db.from("user_roles").select("*").eq("user_id", t.owner_uid).maybeSingle();
        if (error) { console.error("close", error.message); continue; }      // asked again in five minutes
        if (me && t.id === closeId(me.user_id) && (me.role === "owner" || (me.task_contexts ?? []).includes("personal"))) {
          const e = await evening(db, me, t, today, hhmm);
          const body = both((l) => eveningSaid(e, l === "mk").join(" · "));
          await sendEach((s, r) => (r?.user_id === me.user_id && !rings(s, "close", fireAt, t.due_time.slice(0, 5)) ? { title: CLOSE, body, tag: "close", go: "close:" + today } : null));
        }
        await db.from("tasks").update({ reminded_on: today }).eq("id", t.id);
        continue;
      }
      // A personal task is private: it goes to whoever it belongs to, and to
      // anyone they have given access to — never to everyone with the context.
      const who = t.context === "personal"
        ? (r: any) => r.user_id === t.owner_uid || (r.personal_access ?? []).includes(t.owner_uid)
        : t.assigned_to
          ? (r: any) => ownerSees(r, t) || r.user_id === t.assigned_to
          : (r: any) => ownerSees(r, t) || ((r.task_contexts ?? []).includes(t.context) && flatOk(r, t));
      const time = t.due_time.slice(0, 5);
      due.push({ t, who, at: fireAt, time, tail: lead
        ? [` — in ${lead >= 60 ? (lead / 60) + " h" : lead + " min"} (${time})`, ` — за ${lead >= 60 ? (lead / 60) + " ч." : lead + " мин."} (${time})`]
        : [` (${time})`, ` (${time})`] });
    }
  }
  // Everything due now in one message for each phone: alone with its Done and Snooze, more of them as a list that opens
  // the tasks. Each phone's own list: only what that person may hear of, and without what rings there.
  if (due.length) {
    due.sort((a, b) => a.time.localeCompare(b.time) || String(a.t.title).localeCompare(String(b.t.title)));
    await sendEach((s, r) => {
      const l = r ? due.filter((d) => d.who(r) && !rings(s, d.t.id, d.at, d.time)) : [], one = l[0];
      if (!one) return null;
      const list = (i: 0 | 1) => l.map((d, n) => d.t.title + (l[n + 1]?.tail[i] === d.tail[i] ? "" : d.tail[i])).join(" · ");      // their hour once, after the last that has it
      return l.length === 1
        ? { title: ["Reminder", "Потсетник"], body: [one.t.title + one.tail[0], one.t.title + one.tail[1]], tag: `task-${one.t.id}`, taskId: one.t.id }
        : { title: [`Reminder: ${l.length} tasks`, `Потсетник: ${l.length} задачи`], body: [list(0), list(1)], tag: `task-at-${one.time}`, go: "today" };
    });
    await db.from("tasks").update({ reminded_on: today }).in("id", due.map((d) => d.t.id));
  }

  // ---- 2. low stock: one message, as articles reach their minimum ----
  // It used to be a message per article every day until restocked — five
  // articles low, five messages every morning. Now an article is told once,
  // as it reaches its minimum, with any others that did so in one message;
  // back above it, its mark is cleared, so running low again is news again.
  // The morning digest still counts what is low. Tapped, it opens the order list.
  const { data: stock } = await db.from("article_stock").select("*").eq("active", true);
  const isLow = (a: any) => a.min_stock > 0 && a.stock <= a.min_stock;
  try {
    const fresh = (stock ?? []).filter((a: any) => isLow(a) && !a.low_alerted_on);
    if (fresh.length) {
      const allLow = (stock ?? []).filter(isLow).length;
      const a = fresh[0];
      const body = both((l) => (fresh.length === 1 ? `${a.name}: ${a.stock} ${a.unit} (${say(["min.", "мин."], l)} ${a.min_stock})`
        : fresh.slice(0, 4).map((x: any) => x.name).join(", ")
          + (fresh.length > 4 ? say([` and ${fresh.length - 4} more`, ` и уште ${fresh.length - 4}`], l) : ""))
        + (allLow > fresh.length ? say([` · low in all: ${allLow}`, ` · вкупно на минимум: ${allLow}`], l) : ""));
      await sendToAll(fresh.length === 1 ? ["Low stock", "Залиха на минимум"]
        : [`Low stock: ${fresh.length} articles`, `Залиха на минимум: ${fresh.length} артикли`], body,
        "low-stock", (r) => sees(r, "elaks"), null, null, "order");
      for (const x of fresh) await db.from("articles").update({ low_alerted_on: today }).eq("id", x.id);
    }
    for (const x of (stock ?? []).filter((a: any) => !isLow(a) && a.low_alerted_on))
      await db.from("articles").update({ low_alerted_on: null }).eq("id", x.id);
  } catch (e) { console.error("low stock", e); }

  // ---- 3. daily digest ----
  const { data: hourRow } = await db.from("app_settings").select("value").eq("key", "digest_hour").single();
  const { data: sentRow } = await db.from("app_settings").select("value").eq("key", "digest_sent_on").single();
  const digestHour = String(hourRow?.value ?? "07:30").replace(/"/g, "");
  const sentOn = String(sentRow?.value ?? "").replace(/"/g, "").slice(0, 10);

  // A morning summary that arrives in the evening is worse than none. The rule
  // used to be "any time at or after the digest hour, if not sent today", so a
  // run that missed the morning — the schedule slipped, or an earlier query
  // failed — said "Good morning" at whatever hour it eventually ran. It now has
  // an upper bound: past the window the day is skipped rather than sent late.
  const minutesPast = (() => {
    const [dh, dm] = digestHour.split(":").map(Number);
    const [nh, nm] = hhmm.split(":").map(Number);
    return (nh * 60 + nm) - (dh * 60 + dm);
  })();
  const DIGEST_WINDOW_MIN = 180;      // three hours

  if (minutesPast >= 0 && minutesPast <= DIGEST_WINDOW_MIN && sentOn !== today) {
    // today's as the Tasks tab counts them, and what slipped from earlier days
    const openToday = (tasks0: any[]) =>
      tasks0.filter((t) => {
        const isToday = occursOn(t, today) ||
          (t.due_date && t.due_date < today && !t.done && !t.recurrence);
        return isToday && !doneToday(t);
      });
    const { data: all } = await db.from("tasks").select("*");
    const { data: ownerRow } = await db.from("user_roles").select("*").eq("role", "owner").maybeSingle();
    const ownerId = ownerRow?.user_id ?? null;
    // this message goes to the owner, so somebody else's personal tasks have
    // no business being counted in it — nor tasks for flats they have put away
    const open = openToday((all ?? []).filter((t: any) =>
      (t.context !== "personal" || !t.owner_uid || t.owner_uid === ownerId) && (!ownerRow || ownerSees(ownerRow, t))));
    const byCtx = (c: string) => open.filter((t) => t.context === c).length;
    const elaksOn = !ownerRow || sees(ownerRow, "elaks");
    const lowCount = elaksOn ? (stock ?? []).filter((a) => a.min_stock > 0 && a.stock <= a.min_stock).length : 0;
    // the per-area counts already contain these, so name them rather than
    // sending a second message that repeats the same tasks
    const lateN = open.filter((t) => !t.recurrence && t.due_date && t.due_date < today).length;
    let lateInv = 0;
    if (elaksOn) try {
      lateInv = (await unpaidInvoices()).filter((i: any) => i.due_date && i.due_date < today).length;
    } catch (e) { console.error("digest invoices", e); }
    const body = both((l) => [
      lateN ? say([`${lateN} overdue`, `${lateN} ${lateN === 1 ? "задоцнета" : "задоцнети"}`], l) : "",
      ...["work", "elaks", "personal", "apts"].map((c) => `${say(AREAS[c], l)}: ${byCtx(c)}`),
      lowCount ? `${say(["Low stock", "Залиха на минимум"], l)}: ${lowCount}` : "",
      lateInv ? `${say(["Overdue invoices", "Фактури со поминат рок"], l)}: ${lateInv}` : "",
    ].filter(Boolean).join(" · "));
    await sendToAll([`Good morning — ${open.length} today`, `Добро утро — ${open.length} за денес`], body, "digest", (r) => r.role === "owner");
    await db.from("app_settings").update({ value: today + "@" + hhmm }).eq("key", "digest_sent_on");
  }


  // ---- 4. unpaid bills reminder ----
  // Bills arrive the month after they cover: on 5 August the electricity bill
  // on the table is July's. So this counts the PREVIOUS month, and keeps
  // reminding weekly until every one of them is entered and paid.
  try {
    const { data: cfg } = await db.from("app_settings").select("key, value").in("key", ["bills_day", "bills_sent_on", "bill_types"]);
    const get = (k: string) => String((cfg ?? []).find((r: any) => r.key === k)?.value ?? "").replace(/"/g, "");
    const billsDay = parseInt(get("bills_day")) || 5;
    const prev = new Date(today + "T12:00Z");
    prev.setUTCMonth(prev.getUTCMonth() - 1);
    const month = prev.toISOString().slice(0, 7);          // the month the bills are FOR
    const label = (l: Lang) => `${MONTHS[l][prev.getUTCMonth()]} ${prev.getUTCFullYear()}`;
    // marker is "<month>@<date last sent>", so it can repeat weekly
    const [lastMonth, lastSent] = String(get("bills_sent_on") || "").split("@");
    const daysSince = lastSent ? Math.floor((Date.parse(today) - Date.parse(lastSent)) / 86400000) : 999;
    const dueNow = lastMonth !== month || daysSince >= 7;
    if (dom >= billsDay && hhmm >= digestHour && dueNow) {
      const { data: apts } = await db.from("apartments").select("*").eq("active", true);
      const { data: bs } = await db.from("bills").select("apartment_id, type, paid").eq("month", month + "-01");
      const { data: roles } = await db.from("user_roles").select("*");
      // the list of bill types lives in app_settings, written by the app,
      // so adding a type never leaves this count behind
      const rawTypes = (cfg ?? []).find((r: any) => r.key === "bill_types")?.value;
      const typeList = Array.isArray(rawTypes)
        ? rawTypes
        : (() => { try { return JSON.parse(rawTypes); } catch { return null; } })();
      const TYPES: string[] = (typeList && typeList.length)
        ? typeList.map((x: any) => String(x?.key ?? x))
        : ["electricity", "water", "internet", "building", "heating", "booking"];
      // what a flat asks for: nothing when its tenant pays the bills, and never
      // a platform's fee on a flat let by the month
      const typesFor = (a: any) => a.rent_mode === "monthly" ? (a.tenant_pays_bills ? [] : TYPES.filter((x) => x !== "booking")) : TYPES;
      // each person is told about the flats they see, so the count is theirs
      const unpaidFor = (r: any) => {
        const mine = (apts ?? []).filter((a: any) => aptVisible(r, a));
        const need = mine.reduce((n: number, a: any) => n + typesFor(a).length, 0);
        const paidN = (bs ?? []).filter((b: any) => b.paid && mine.some((a: any) => a.id === b.apartment_id && typesFor(a).includes(b.type))).length;
        return Math.max(0, need - paidN);
      };
      const byCount = new Map<number, Set<string>>();
      for (const r of roles ?? []) {
        if (!sees(r, "apt")) continue;
        const n = unpaidFor(r);
        if (n > 0) byCount.set(n, (byCount.get(n) ?? new Set()).add(r.user_id));
      }
      const again = lastMonth === month;
      for (const [n, who] of byCount) {
        await sendToAll(["Bills to pay", "Сметки за плаќање"], [`${n} unpaid for ${label("en")}${again ? " — still" : ""}`,
          `${again ? "Сè уште " : ""}${n} ${n === 1 ? "неплатена" : "неплатени"} за ${label("mk")}`], "bills", (r) => who.has(r.user_id));
      }
      await db.from("app_settings").upsert({ key: "bills_sent_on", value: month + "@" + today }, { onConflict: "key" });
    }
  } catch (e) { console.error("bills reminder", e); }

  // ---- 4b. rent that is late ----
  // A tenant's rent not (fully) in by the day after it fell due — said once a
  // month per tenant, to whoever sees that flat. leases arrives with migration
  // 0006; before it the query fails and this is skipped.
  try {
    const { data: leases, error: lerr } = await db.from("leases").select("*");
    if (!lerr && (leases ?? []).length && hhmm >= digestHour) {
      const m = today.slice(0, 7);
      const [y, mo] = m.split("-").map(Number);
      const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      const { data: pays } = await db.from("rent_payments").select("lease_id, amount").eq("month", m + "-01");
      const { data: apts } = await db.from("apartments").select("*").eq("active", true);
      // a flat whose bills the tenant pays back: last month's bills are due with this rent
      const prevM = (() => { const d = new Date(Date.UTC(y, mo - 2, 1)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; })();
      const { data: prevBills } = await db.from("bills").select("apartment_id, amount, type").eq("month", prevM + "-01");
      const ymOf = (d: unknown) => String(d ?? "").slice(0, 7);
      for (const l of leases ?? []) {
        if (String(l.start_date).slice(0, 7) > m || (l.end_date && String(l.end_date).slice(0, 7) < m)) continue;
        if (l.late_sent_month === m) continue;
        const due = `${m}-${pad(Math.min(Number(l.due_day) || 1, last))}`;
        if (today <= due) continue;                      // late from the day after
        const paid = (pays ?? []).filter((p: any) => p.lease_id === l.id).reduce((s: number, p: any) => s + (Number(p.amount) || 0), 0);
        const apt = (apts ?? []).find((a: any) => a.id === l.apartment_id);
        if (!apt) continue;
        // as in the app: from the month it starts with, last month's bills (not a platform's fee),
        // unless a tenant who left last month already carried them
        const carried = (leases ?? []).some((x: any) => x.id !== l.id && x.apartment_id === l.apartment_id && x.end_date
          && ymOf(x.end_date) === prevM && prevM >= ymOf(apt.bills_back_from));
        const back = apt.bills_back_from && m >= ymOf(apt.bills_back_from) && !carried
          ? (prevBills ?? []).filter((b: any) => b.apartment_id === l.apartment_id && b.type !== "booking").reduce((s: number, b: any) => s + (Number(b.amount) || 0), 0) : 0;
        const left = (Number(l.rent) || 0) + back - paid;
        if (left <= 0.005) continue;
        await sendToAll(["Rent late", "Киријата доцни"], both((lg) =>
          `${l.tenant_name} · ${apt.name}: ${money(left)} ден., ${say(["due", "рок"], lg)} ${due.slice(8)}-${due.slice(5, 7)}`),
          `rent-${l.id}`, (r) => aptVisible(r, apt));
        await db.from("leases").update({ late_sent_month: m }).eq("id", l.id);
      }
    }
  } catch (e) { console.error("rent reminder", e); }

  // ---- 5. offer follow-up: sent and quiet for 5+ days, and again on the day set when they were
  // last asked (follow_next, migration 0015: a database without it has no such column, so all are read) ----
  try {
    const { data: offers } = await db.from("offers").select("*, clients(name)").eq("status", "sent");
    for (const o of offers ?? []) {
      const days = Math.floor((Date.parse(today) - Date.parse(o.offer_date)) / 86400000);
      const again = !!o.follow_next && today >= o.follow_next && (!o.followup_sent || o.followup_sent < o.follow_next);
      if (again || (!o.follow_next && !o.followup_sent && days >= 5)) {
        await sendToAll(["Offer with no answer", "Понуда без одговор"], both((l) =>
          [o.number, o.clients?.name, say([`sent ${days} days ago`, `испратена пред ${days} дена`], l)].filter(Boolean).join(" · ")),
          `off-${o.id}`, (r) => sees(r, "elaks"), undefined, undefined, `offer:${o.id}`);
        await db.from("offers").update({ followup_sent: today }).eq("id", o.id);
      }
    }
  } catch (e) { console.error("offer follow-up", e); }


  // ---- 6. pull bookings from Booking.com / Airbnb calendar feeds (hourly) ----
  try {
    const { data: runRow } = await db.from("app_settings").select("value").eq("key", "ical_last_run").maybeSingle();
    const lastRun = String(runRow?.value ?? "").replace(/"/g, "");
    const mins = lastRun ? (Date.now() - Date.parse(lastRun)) / 60000 : 9999;
    if (mins >= 55) {
      await db.from("app_settings").upsert({ key: "ical_last_run", value: new Date().toISOString() }, { onConflict: "key" });
      const { data: feeds } = await db.from("ical_feeds").select("*").eq("active", true);
      // the tasks made here are read by the owner first: in the language of their phone
      const { data: boss } = await db.from("user_roles").select("user_id").eq("role", "owner").maybeSingle();
      const { data: bossSubs } = boss ? await db.from("push_subscriptions").select("*").eq("user_id", boss.user_id) : { data: [] };
      const taskLang = langOf((bossSubs ?? []).find((s: any) => s.prefs?.lang)?.prefs);
      const { data: apts } = await db.from("apartments").select("id, name, nightly_rate");
      const remindAt = String((await db.from("app_settings").select("value").eq("key", "stay_remind_time").maybeSingle()).data?.value ?? "09:00").replace(/"/g, "");
      // which account each platform pays into, as set in the app ("Where the money goes"):
      // a booking that arrives here carries it, so its payment is filed there on every phone
      const routeVal = (await db.from("app_settings").select("value").eq("key", "account_by_source").maybeSingle()).data?.value;
      let accountBy: Record<string, string> = {};
      try { accountBy = typeof routeVal === "string" ? JSON.parse(routeVal) : (routeVal ?? {}); } catch (_e) { accountBy = {}; }

      for (const feed of feeds ?? []) {
        let status = "";
        try {
          const res = await fetch(feed.url, { headers: { "User-Agent": "Centrala/1.0" } });
          if (!res.ok) throw new Error("HTTP " + res.status);
          const events = parseIcs(await res.text());
          const apt = (apts ?? []).find((a: any) => a.id === feed.apartment_id);
          const seen: string[] = [];
          let added = 0, updated = 0, clashes = 0, skippedBlocks = 0, replacedBlocks = 0;

          for (const ev of events) {
            if (!ev.uid || !ev.start || !ev.end || ev.end <= today) continue;   // ignore finished stays
            const uid = `${feed.id}:${ev.uid}`;
            seen.push(uid);
            const blocked = /not available|blocked|unavailable|^closed$/i.test(ev.summary ?? "");
            const name = cleanGuest(ev.summary ?? "", feed.source, blocked);
            const nights = Math.round((Date.parse(ev.end) - Date.parse(ev.start)) / 86400000);
            const amount = blocked ? 0 : Math.round(nights * (Number(apt?.nightly_rate) || 0));

            const { data: existing } = await db.from("stays").select("id, check_in, check_out").eq("external_uid", uid).maybeSingle();
            if (existing) {
              if (existing.check_in !== ev.start || existing.check_out !== ev.end) {
                const { error } = await db.from("stays").update({ check_in: ev.start, check_out: ev.end }).eq("id", existing.id);
                if (error) clashes++; else updated++;
              }
              continue;
            }

            // Platforms export blocks as well as reservations, and a listing that
            // imports another calendar re-exports those too — so the same nights
            // can arrive several times. A block over nights already covered adds
            // nothing; a real reservation replaces any block sitting on it.
            const { data: over } = await db.from("stays")
              .select("id, guest_name, external_uid")
              .eq("apartment_id", feed.apartment_id)
              .lt("check_in", ev.end).gt("check_out", ev.start);
            if ((over ?? []).length) {
              if (blocked) { skippedBlocks++; continue; }
              const onlyBlocks = over!.every((o: any) => (o.notes ?? "").startsWith("Blocked") || /^Blocked/i.test(o.guest_name ?? ""));
              if (onlyBlocks) {
                await db.from("stays").delete().in("id", over!.map((o: any) => o.id));
                replacedBlocks += over!.length;
              } else { clashes++; continue; }
            }

            const { data: made, error } = await db.from("stays").insert({
              apartment_id: feed.apartment_id, guest_name: name,
              check_in: ev.start, check_out: ev.end, amount,
              source: feed.source, external_uid: uid, feed_id: feed.id,
              account_id: accountBy[feed.source] || null,
              notes: blocked ? "Blocked on " + feed.source : null,
            }).select().single();
            if (error) { clashes++; continue; }
            added++;

            // the same day-before reminder a hand-entered stay gets
            if (!blocked && ev.start > today) {
              const d = new Date(ev.start + "T12:00");
              d.setDate(d.getDate() - 1);
              const due = d.toISOString().slice(0, 10);
              await db.from("tasks").insert({
                title: `Check-in: ${name}${apt ? " \u00b7 " + apt.name : ""}`,
                context: "apts", due_date: due < today ? today : due, due_time: remindAt, remind: true,
                notes: say([`Arrives ${dmy(ev.start)} \u00b7 leaves ${dmy(ev.end)} \u00b7 ${nights} night${nights === 1 ? "" : "s"}`,
                  `Доаѓа ${dmy(ev.start)} \u00b7 заминува ${dmy(ev.end)} \u00b7 ноќи: ${nights}`], taskLang) + ` \u00b7 ${feed.source}`,
                stay_id: made.id, apartment_id: feed.apartment_id,
              });
            }
          }

          // a reservation that vanished from the feed was cancelled
          const { data: mine } = await db.from("stays").select("id, external_uid, check_in")
            .eq("feed_id", feed.id).gte("check_in", today);
          const gone = (mine ?? []).filter((s: any) => s.external_uid && !seen.includes(s.external_uid));
          for (const g of gone) await db.from("stays").delete().eq("id", g.id);

          status = `${added} new, ${updated} changed, ${gone.length} cancelled`
            + (skippedBlocks ? `, ${skippedBlocks} duplicate block(s) ignored` : "")
            + (replacedBlocks ? `, ${replacedBlocks} block(s) replaced by a booking` : "")
            + (clashes ? `, ${clashes} clash with an existing booking` : "");
          if (added) {
            await sendToAll(added === 1 ? ["New booking", "Нова резервација"] : ["New bookings", "Нови резервации"],
              both((l) => `${added} ${say(["from", "од"], l)} ${feed.source}${apt ? " \u00b7 " + apt.name : ""}`),
              `ical-${feed.id}`, (r) => sees(r, "apt"));
          }
        } catch (e) {
          status = "Failed: " + (e instanceof Error ? e.message : String(e));
          console.error("ical", feed.url, e);
        }
        await db.from("ical_feeds").update({ last_sync: new Date().toISOString(), last_status: status }).eq("id", feed.id);
      }
    }
  } catch (e) { console.error("ical sync", e); }


  // ---- 7. overdue nudge for the team (the owner gets this inside the digest,
  //         so sending it here as well would be the same news twice) ----
  try {
    const { data: cfgO } = await db.from("app_settings").select("key, value").in("key", ["digest_hour", "overdue_sent_on"]);
    const getO = (k: string) => String((cfgO ?? []).find((r: any) => r.key === k)?.value ?? "").replace(/"/g, "");
    const hour = getO("digest_hour") || "07:30";
    if (hhmm >= hour && getO("overdue_sent_on") !== today) {
      const { data: late } = await db.from("tasks").select("id, title, context, assigned_to, owner_uid")
        .is("recurrence", null).eq("done", false).lt("due_date", today)
        .neq("context", "personal");     // private tasks are not counted in a shared nudge
      if ((late ?? []).length) {
        const byCtx: Record<string, number> = {};
        for (const t of late!) byCtx[t.context] = (byCtx[t.context] ?? 0) + 1;
        const body = both((l) => Object.entries(byCtx).map(([c, n]) => `${AREAS[c] ? say(AREAS[c], l) : c}: ${n}`).join(" \u00b7 "));
        const n = late!.length;
        await sendToAll([`${n} ${n === 1 ? "task" : "tasks"} overdue`, `${n} ${n === 1 ? "задоцнета задача" : "задоцнети задачи"}`], body, "overdue",
          (r) => r.role !== "owner" && Object.keys(byCtx).some((c) => (r.task_contexts ?? []).includes(c)),
          late!.length === 1 ? late![0].id : null);
      }
      await db.from("app_settings").upsert({ key: "overdue_sent_on", value: today }, { onConflict: "key" });
    }
  } catch (e) { console.error("overdue nudge", e); }

  // ---- 8. insurance policies coming to an end ----
  // Told four times: a month out, then 20, 10 and 7 days before. Each mark is
  // recorded once, so a policy is never announced twice for the same one — and
  // if the app was quiet when a mark passed, the next run still says it, using
  // the real number of days left rather than the missed one.
  try {
    if (hhmm >= digestHour) {
      // Warnings scale to how long the cover runs: a year-long policy is worth
      // a month's notice, a one-month green card is not.
      const marksFor = (fromDate: string, toDate: string) => {
        const len = Math.round((Date.parse(toDate + "T12:00Z") - Date.parse(fromDate + "T12:00Z")) / 86400000);
        if (len >= 180) return [30, 20, 10, 7];
        if (len >= 45) return [14, 7, 3];
        return [7, 3, 1];
      };
      const wording = (days: number, l: Lang) => days === 0 ? say(["ends today", "истекува денес"], l)
        : days === 1 ? say(["ends tomorrow", "истекува утре"], l) : say([`ends in ${days} days`, `истекува за ${days} дена`], l);

      const { data: pols } = await db.from("policies")
        .select("id, holder_name, policy_no, start_date, end_date, amount, reminded_days, has_green_card, green_card_no, green_card_end, gc_reminded_days")
        .eq("active", true);

      for (const p of pols ?? []) {
        // the policy itself
        if (p.end_date && p.end_date >= today) {
          const days = Math.round((Date.parse(p.end_date + "T12:00Z") - Date.parse(today + "T12:00Z")) / 86400000);
          const marks = marksFor(p.start_date ?? today, p.end_date);
          const done: number[] = p.reminded_days ?? [];
          const passed = marks.filter((m) => days <= m && !done.includes(m));
          if (passed.length) {
            await sendToAll(both((l) => say(["Policy ", "Полиса "], l) + wording(days, l)),
              `${p.holder_name}${p.policy_no ? " · " + p.policy_no : ""} · ${dmy(p.end_date)}`,
              `policy-${p.id}`, (r) => sees(r, "ins"));
            await db.from("policies").update({ reminded_days: done.concat(passed) }).eq("id", p.id);
          }
        }
        // the green card on it, which runs out much sooner
        if (p.has_green_card && p.green_card_end && p.green_card_end >= today) {
          const gdays = Math.round((Date.parse(p.green_card_end + "T12:00Z") - Date.parse(today + "T12:00Z")) / 86400000);
          const gmarks = marksFor(p.start_date ?? today, p.green_card_end);
          const gdone: number[] = p.gc_reminded_days ?? [];
          const gpassed = gmarks.filter((m) => gdays <= m && !gdone.includes(m));
          if (gpassed.length) {
            await sendToAll(both((l) => say(["Green card ", "Зелен картон "], l) + wording(gdays, l)),
              `${p.holder_name}${p.green_card_no ? " · " + p.green_card_no : ""} · ${dmy(p.green_card_end)}`,
              `gc-${p.id}`, (r) => sees(r, "ins"));
            await db.from("policies").update({ gc_reminded_days: gdone.concat(gpassed) }).eq("id", p.id);
          }
        }
      }
    }
  } catch (e) { console.error("policy reminders", e); }

  // ---- 9. somebody has put a task on your list ----
  // Announced once: the row remembers who it was last announced to, so an
  // assignment that has not changed is never repeated.
  try {
    const { data: fresh } = await db.from("tasks")
      .select("id, title, context, due_date, due_time, assigned_to, assigned_notified_to, created_by")
      .not("assigned_to", "is", null).eq("done", false);
    for (const t of fresh ?? []) {
      if (t.assigned_to === t.assigned_notified_to) continue;
      if (t.assigned_to !== t.created_by) {          // no need to tell yourself
        const when = (l: Lang) => t.due_date
          ? (t.due_date === today ? say(["today", "денес"], l) : dmy(t.due_date)) + (t.due_time ? " " + String(t.due_time).slice(0, 5) : "")
          : say(["no date", "без датум"], l);
        await sendToAll(["New task for you", "Нова задача за тебе"], both((l) => `${t.title} · ${when(l)}`),
          `assign-${t.id}`, (r: any) => r.user_id === t.assigned_to, t.id);
      }
      await db.from("tasks").update({ assigned_notified_to: t.assigned_to }).eq("id", t.id);
    }
  } catch (e) { console.error("assignment notices", e); }

  // ---- 10. work you gave someone, finished ----
  // Every tick is a row in task_completions with who made it. Since the last
  // look, a delegated task ticked by anyone but the person who gave it tells
  // that person. The first run only marks where to start from, so old ticks
  // are not announced; the mark moves to the newest tick seen, so none is
  // told twice and none is missed between two runs.
  try {
    const { data: mk } = await db.from("app_settings").select("value").eq("key", "done_told_at").maybeSingle();
    const since = String(mk?.value ?? "").replace(/"/g, "");
    let mark = since || new Date().toISOString();
    if (since) {
      const { data: ticks } = await db.from("task_completions").select("task_id, done_by, created_at, skipped")
        .gt("created_at", since).order("created_at");
      const real = (ticks ?? []).filter((c: any) => !c.skipped && c.done_by);
      if (real.length) {
        const ids = [...new Set(real.map((c: any) => c.task_id))];
        const { data: ts } = await db.from("tasks").select("id, title, assigned_to, created_by").in("id", ids);
        const { data: people } = await db.from("user_roles").select("user_id, role, display_name");
        const nameOf = (u: string) => (people ?? []).find((p: any) => p.user_id === u)?.display_name ?? "";
        const owners = (people ?? []).filter((p: any) => p.role === "owner").map((p: any) => p.user_id);
        for (const c of real) {
          const t = (ts ?? []).find((x: any) => x.id === c.task_id);
          if (!t || !t.assigned_to) continue;
          // who gave it: whoever made the task, or the owner for one made before that was kept
          const givers: string[] = t.created_by ? [t.created_by] : owners;
          const tell = givers.filter((g) => g !== c.done_by);
          if (!tell.length) continue;
          await sendToAll([`${nameOf(c.done_by) || "Someone"} finished a task`, `${nameOf(c.done_by) || "Некој"} заврши задача`], `\u2713 ${t.title}`, `done-${t.id}`,
            (r: any) => tell.includes(r.user_id), null);
        }
      }
      if ((ticks ?? []).length) mark = ticks![ticks!.length - 1].created_at;
    }
    if (mark !== since) await db.from("app_settings").upsert({ key: "done_told_at", value: mark }, { onConflict: "key" });
  } catch (e) { console.error("done notices", e); }

  // ---- 12. money: invoices not paid on time, supplier bills coming due ----
  // To the owner, once a day in the morning digest's window:
  //  · each client invoice, the day after its due date passes with it unpaid
  //  · each supplier bill not paid, two days before it is due and on the day
  //  · on Mondays, everything still overdue, together
  // Each opens what it is about: the invoice, the bill, the unpaid list.
  try {
    const { data: mk } = await db.from("app_settings").select("value").eq("key", "money_told_on").maybeSingle();
    const told = String(mk?.value ?? "").replace(/"/g, "").slice(0, 10);
    if (minutesPast >= 0 && minutesPast <= DIGEST_WINDOW_MIN && told !== today) {
      const owner = (r: any) => r.role === "owner" && sees(r, "elaks");
      const unpaid = await unpaidInvoices();
      const cids = [...new Set(unpaid.map((i: any) => i.client_id).filter(Boolean))];
      const { data: cl } = cids.length ? await db.from("clients").select("id, name").in("id", cids) : { data: [] };
      const nameOf = (id: string) => (cl ?? []).find((c: any) => c.id === id)?.name ?? "";
      const yesterday = dayAfter(today, -1);
      for (const i of unpaid.filter((x: any) => x.due_date === yesterday))
        await sendToAll(["Invoice not paid on time", "Фактурата не е платена на рок"], [i.number, nameOf(i.client_id), money(i.owed) + " ден."].filter(Boolean).join(" · "),
          `inv-${i.id}`, owner, null, null, "invoice:" + i.id);
      const { data: soon } = await db.from("purchases").select("id, supplier, doc_no, total, paid_amount, due_date")
        .gte("due_date", today).lte("due_date", dayAfter(today, 2));
      for (const p of (soon ?? []).filter((x: any) => billOwed(x) > 0.005 && (x.due_date === today || x.due_date === dayAfter(today, 2))))
        await sendToAll(p.due_date === today ? ["Bill due today", "Сметка доспева денес"] : ["Bill due in 2 days", "Сметка доспева за 2 дена"],
          [p.supplier, p.doc_no, money(billOwed(p)) + " ден."].filter(Boolean).join(" · "), `bill-${p.id}`, owner, null, null, "purchase:" + p.id);
      if (now.getDay() === 1) {
        const late = unpaid.filter((i: any) => i.due_date && i.due_date < today);
        const { data: lb } = await db.from("purchases").select("id, total, paid_amount, due_date").lt("due_date", today);
        const lateBills = (lb ?? []).filter((x: any) => billOwed(x) > 0.005);
        const word = (n: number, one: [string, string], many: [string, string], l: Lang) => `${n} ${say(n === 1 ? one : many, l)}`;
        const parts = both((l) => [
          late.length ? `${word(late.length, ["invoice", "фактура"], ["invoices", "фактури"], l)} · ${money(late.reduce((s: number, i: any) => s + i.owed, 0))} ден.` : "",
          lateBills.length ? `${word(lateBills.length, ["bill to a supplier", "сметка кон добавувач"], ["bills to suppliers", "сметки кон добавувачи"], l)} · ${money(lateBills.reduce((s: number, x: any) => s + billOwed(x), 0))} ден.` : "",
        ].filter(Boolean).join(" · "));
        if (late.length || lateBills.length) await sendToAll(["Overdue", "Неплатено по рок"], parts, "money-week", owner, null, null, late.length ? "unpaid" : "bills");
      }
      await db.from("app_settings").upsert({ key: "money_told_on", value: today }, { onConflict: "key" });
    }
  } catch (e) { console.error("money reminders", e); }

  // ---- 11. tomorrow's jobs, the evening before ----
  // Once a day from 19:00, with the digest's three-hour window, everyone going
  // somewhere tomorrow hears where and when: one job by name, several as a list.
  try {
    const { data: mk } = await db.from("app_settings").select("value").eq("key", "jobs_eve_told_on").maybeSingle();
    const told = String(mk?.value ?? "").replace(/"/g, "").slice(0, 10);
    const [nh, nm] = hhmm.split(":").map(Number);
    const past = nh * 60 + nm - 19 * 60;
    if (past >= 0 && past <= 180 && told !== today) {
      const tomorrow = dayAfter(today);
      const { data: jobs } = await db.from("jobs").select("id, title, scheduled_on, scheduled_time, assigned_to, client_id")
        .eq("scheduled_on", tomorrow).eq("status", "scheduled").not("assigned_to", "is", null);
      const ids = [...new Set((jobs ?? []).map((j: any) => j.client_id).filter(Boolean))];
      const { data: cl } = ids.length ? await db.from("clients").select("id, name").in("id", ids) : { data: [] };
      const nameOf = (id: string) => (cl ?? []).find((c: any) => c.id === id)?.name ?? "";
      const byWho = new Map<string, any[]>();
      for (const j of jobs ?? []) byWho.set(j.assigned_to, [...(byWho.get(j.assigned_to) ?? []), j]);
      for (const [who, list] of byWho) {
        list.sort((a, b) => String(a.scheduled_time ?? "99").localeCompare(String(b.scheduled_time ?? "99")));
        const at = (j: any) => j.scheduled_time ? String(j.scheduled_time).slice(0, 5) + " " : "";
        if (list.length === 1) {
          const j = list[0];
          await sendToAll([`Tomorrow: ${j.title}`, `Утре: ${j.title}`],
            [j.scheduled_time ? String(j.scheduled_time).slice(0, 5) : "", nameOf(j.client_id)].filter(Boolean).join(" · ") || ["tomorrow", "утре"],
            `eve-${j.id}`, (r: any) => r.user_id === who, null, j.id);
        } else {
          await sendToAll([`Tomorrow: ${list.length} jobs`, `Утре: ${list.length} работи`], list.map((j) => at(j) + j.title).join(" · "),
            `eve-${tomorrow}`, (r: any) => r.user_id === who, null, "list");
        }
      }
      await db.from("app_settings").upsert({ key: "jobs_eve_told_on", value: today }, { onConflict: "key" });
    }
  } catch (e) { console.error("tomorrow's jobs", e); }

  return new Response("ok");
});

// ---- iCal helpers ----
function parseIcs(text: string) {
  const raw = text.replace(/\r\n/g, "\n").split("\n");
  const lines: string[] = [];
  for (const l of raw) {                     // RFC 5545: a leading space continues the previous line
    if (/^[ \t]/.test(l) && lines.length) lines[lines.length - 1] += l.slice(1);
    else lines.push(l);
  }
  const events: any[] = [];
  let cur: any = null;
  for (const l of lines) {
    if (l.startsWith("BEGIN:VEVENT")) cur = {};
    else if (l.startsWith("END:VEVENT")) { if (cur) events.push(cur); cur = null; }
    else if (cur) {
      const i = l.indexOf(":");
      if (i < 0) continue;
      const name = l.slice(0, i).split(";")[0].toUpperCase();
      const val = l.slice(i + 1).trim();
      if (name === "UID") cur.uid = val;
      else if (name === "SUMMARY") cur.summary = val;
      else if (name === "DTSTART") cur.start = icsDate(val);
      else if (name === "DTEND") cur.end = icsDate(val);
    }
  }
  return events;
}
function icsDate(v: string) {
  const m = v.match(/(\d{4})(\d{2})(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
function cleanGuest(summary: string, source: string, blocked: boolean) {
  if (blocked) return `Blocked (${source})`;
  const s = summary.replace(/^CLOSED\s*-\s*/i, "").replace(/\s*\(.*?\)\s*$/, "").trim();
  if (!s || /^(reserved|booking|airbnb|closed|busy)$/i.test(s)) return `${source} guest`;
  return s.slice(0, 80);
}

// redeploy
