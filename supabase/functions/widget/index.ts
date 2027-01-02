// The Android widget asks here for its day, and sends the tasks added and the ones ticked on it.
//
// The phone has a key of its own, made in Centrala (Settings → Widget). Only
// the key's fingerprint is in the database, and the database itself reads the
// day as the person the key belongs to (widget_day, migration 0016), so the
// widget can never show more than the app would show them. What it can change
// is two things: add a task as that person, and say that one of theirs is done
// (done.ts); and it can take back what it has changed.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { evening } from "../push/close.ts";
import { toldOf } from "../push/rings.ts";
import { areasOf, idOf, type New, readNew, rowOf } from "./add.ts";
import { readTick, type Tick, tick } from "./done.ts";
import { addDays, askFor, type Asked, type Rows, widgetAnswer } from "./day.ts";

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body),
  { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const fingerprint = async (key: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const skopje = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Skopje", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};

// The whole-screen alarm asks two more things: which tasks have a reminder, and whom tasks and jobs are given to.
// Only about those this person's own day has already, so it says nothing they may not see. And for "close the day",
// how many questions there will be at its hour.
const RINGS_SINCE = 3;                     // the version of the app on the phone that can ring
async function alarmAsks(admin: any, rows: Rows, day: string): Promise<Asked> {
  const ids = askFor(rows, day), got = async (q: any) => {
    const { data, error } = await q;
    if (error) throw new Error(error.message);                     // not "nothing rings": the phone keeps the times it has
    return data;
  };
  const [tasks, jobs, close] = await Promise.all([
    ids.tasks.length ? got(admin.from("tasks").select("id, remind, remind_before, assigned_to, owner_uid").in("id", ids.tasks)) : [],
    ids.jobs.length ? got(admin.from("jobs").select("id, assigned_to").in("id", ids.jobs)) : [],
    ids.close ? evening(admin, rows.me, ids.close, day, String(ids.close.due_time).slice(0, 5)) : null,
  ]);
  return { tasks, jobs, close };
}

// What this phone rings for is kept with its key: push leaves out the notification for it there (push/rings.ts).
// Written only when it has changed, and never over a setting that the app has just changed: the next time, then.
async function keepTold(admin: any, hash: string, prefs: any, ring: Parameters<typeof toldOf>[0], now: string) {
  const was = prefs?.told ?? [], told = toldOf(ring, now, was);
  if (told.join() === was.join()) return;
  const { error } = await admin.from("widget_keys").update({ prefs: { ...prefs, told } }).eq("key_hash", hash).eq("prefs", JSON.stringify(prefs));
  if (error) console.error("told", error.message);                   // then the phone gets both, as before
}

// A task from the widget's small window, added or taken back; says what was in the way, if anything.
// The day that is answered after it has the change in it already.
async function change(admin: any, hash: string, t: New): Promise<Response | null> {
  const got = async (q: any) => {
    const { data, error } = await q;
    if (error && error.code !== "23505") throw new Error(error.message);      // 23505: it is there from the first try
    return data;
  };
  const who = (await got(admin.from("widget_keys").select("user_id").eq("key_hash", hash).maybeSingle()))?.user_id;
  if (!who) return answer(401, { off: true });
  const id = await idOf(who, t.n);
  if (t.undo) { await got(admin.from("tasks").delete().eq("id", id).eq("created_by", who)); return null; }
  const areas = areasOf(await got(admin.from("user_roles").select("role, task_contexts").eq("user_id", who).maybeSingle()));
  if (!areas.length) return answer(403, { error: "no area" });
  await got(admin.from("tasks").insert(rowOf(id, who, areas, t)));
  return null;
}

// A task ticked on the widget or on the alarm, or that taken back. What this person may tick is what is in their day.
async function ticked(admin: any, hash: string, t: Tick): Promise<Response | null> {
  const { data, error } = await admin.rpc("widget_day", { p_hash: hash, p_day: t.on, p_version: null });
  if (error) throw new Error(error.message);
  if (!data) return answer(401, { off: true });
  return await tick(admin, data, t) ? null : answer(400, { error: "not to be ticked" });
}

Deno.serve(async (req) => {
  if (!["GET", "POST", "DELETE"].includes(req.method)) return answer(405, { error: "not that way" });
  const key = (req.headers.get("x-widget-key") || "").trim();
  // "off" and nothing else tells the phone that it was switched off
  if (!/^[A-Za-z0-9_-]{43}$/.test(key)) return answer(401, { off: true });

  // the phone's own date and time, as the app uses them, unless its clock is days out
  const here = skopje(), q = new URL(req.url).searchParams, pd = q.get("day") || "", pt = q.get("time") || "";
  const own = [addDays(here.day, -1), here.day, addDays(here.day, 1)].includes(pd) && /^([01]\d|2[0-3]):[0-5]\d$/.test(pt);
  const day = own ? pd : here.day, time = own ? pt : here.time, v = q.get("v") || "";

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const hash = await fingerprint(key);
    // "Disconnect" on the phone: the key is given up, and Centrala no longer lists that phone
    if (req.method === "DELETE") {
      const { error } = await admin.from("widget_keys").delete().eq("key_hash", hash);
      return error ? answer(500, { error: "failed" }) : answer(200, { off: true });
    }
    if (req.method === "POST") {
      const text = await req.text(), done = readTick(text), t = done ? null : readNew(text);
      const no = done ? await ticked(admin, hash, done) : t ? await change(admin, hash, t) : answer(400, { error: "not a task" });
      if (no) return no;
    }
    const { data, error } = await admin.rpc("widget_day", { p_hash: hash, p_day: day, p_version: /^\d{1,5}$/.test(v) ? Number(v) : null });
    if (error) {
      console.error("widget_day", error.code, error.message);
      return answer(/PGRST202|42883/.test(error.code || "") ? 503 : 500, { error: "not ready" });
    }
    if (!data) return answer(401, { off: true });
    const a = widgetAnswer(data, day, time, Number(v) >= RINGS_SINCE && data.prefs?.alarm?.on ? await alarmAsks(admin, data, day) : null);
    await keepTold(admin, hash, data.prefs, a.alarm?.ring ?? [], `${day}T${time}`);
    return answer(200, a);
  } catch (e) {
    console.error("widget", String(e));
    return answer(500, { error: "failed" });
  }
});
