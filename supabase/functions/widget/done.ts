// "Done" on a line of the widget, or on the alarm (version 6 of the widget app), and taken back right after.
//
// A repeating task is done for the day its line stands for; any other is simply done. The same as toggleTask in
// index.html: what changes there changes here. Only a task that is in this person's own day can be ticked, and only
// their own tick can be taken back. Said twice, because the answer was lost on the way, it is still done once.
import { isClose } from "../push/close.ts";
import { occursOn } from "../push/occurs.ts";
import { isDay, UUID } from "./add.ts";
import type { Rows } from "./day.ts";

export type Tick = { done: string; on: string; undo: boolean };
const BACK = 7 * 86400_000;                // a tick older than this is taken back in Centrala

/** what the phone sent; null when it is no tick */
export function readTick(text: string): Tick | null {
  let v: any;
  try { v = JSON.parse(text); } catch { return null; }
  return v && typeof v === "object" && UUID.test(String(v.done)) && isDay(v.on) ? { done: v.done, on: v.on, undo: v.undo === true } : null;
}

/** rows: that person's day `on` (widget_day). False: it cannot be done on that day, or not with a tick */
export async function tick(admin: any, rows: Rows, t: Tick): Promise<boolean> {
  const got = async (q: any) => {
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return data;
  };
  const me = rows.me?.user_id, ticks = () => admin.from("task_completions");
  if (!me) return false;
  const was = await got(ticks().select("done_by, skipped, created_at").eq("task_id", t.done).eq("done_on", t.on).maybeSingle());
  const mine = was && !was.skipped && was.done_by === me;

  if (t.undo) {
    if (!mine || Date.now() - Date.parse(was.created_at) > BACK) return true;
    const x = await got(admin.from("tasks").select("recurrence, last_done").eq("id", t.done).maybeSingle());
    if (x && !x.recurrence) await got(admin.from("tasks").update({ done: false, last_done: null }).eq("id", t.done));
    else if (x?.last_done === t.on) {
      const before = await got(ticks().select("done_on").eq("task_id", t.done).eq("skipped", false).neq("done_on", t.on).order("done_on", { ascending: false }).limit(1));
      await got(admin.from("tasks").update({ last_done: before[0]?.done_on ?? null }).eq("id", t.done));
    }
    await got(ticks().delete().eq("task_id", t.done).eq("done_on", t.on));       // last: until it is gone, this can be tried again
    return true;
  }

  const x = rows.tasks.find((r) => r.id === t.done);
  if (!x || (was && !was.skipped && !mine)) return true;      // done already, here or by somebody else; or not there any more
  if (isClose(x) || (x.recurrence && !occursOn(x, t.on))) return false;
  await got(ticks().upsert({ task_id: x.id, done_on: t.on, done_by: me, skipped: false }, { onConflict: "task_id,done_on" }));
  const last = x.recurrence && x.last_done && x.last_done > t.on ? x.last_done : t.on;      // yesterday's may be ticked after today's
  await got(admin.from("tasks").update(x.recurrence ? { last_done: last } : { done: true, last_done: last }).eq("id", x.id));
  return true;
}
