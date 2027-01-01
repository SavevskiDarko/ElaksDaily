// The Android widget asks here for its day.
//
// The phone has a key of its own, made in Centrala (Settings → Widget). Only
// the key's fingerprint is in the database, and the database itself reads the
// day as the person the key belongs to (widget_day, migration 0016), so the
// widget can never show more than the app would show them.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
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
// Only about those this person's own day has already, so it says nothing they may not see.
const RINGS_SINCE = 3;                     // the version of the app on the phone that can ring
async function alarmAsks(admin: any, rows: Rows, day: string): Promise<Asked> {
  const look = async (table: string, columns: string, ids: string[]) => {
    if (!ids.length) return [];
    const { data, error } = await admin.from(table).select(columns).in("id", ids);
    if (error) throw new Error(`${table}: ${error.message}`);      // not "nothing rings": the phone keeps the times it has
    return data;
  };
  const ids = askFor(rows, day);
  const [tasks, jobs] = await Promise.all([look("tasks", "id, remind, remind_before, assigned_to, owner_uid", ids.tasks), look("jobs", "id, assigned_to", ids.jobs)]);
  return { tasks, jobs };
}

Deno.serve(async (req) => {
  if (req.method !== "GET" && req.method !== "DELETE") return answer(405, { error: "not that way" });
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
    const { data, error } = await admin.rpc("widget_day", { p_hash: hash, p_day: day, p_version: /^\d{1,5}$/.test(v) ? Number(v) : null });
    if (error) {
      console.error("widget_day", error.code, error.message);
      return answer(/PGRST202|42883/.test(error.code || "") ? 503 : 500, { error: "not ready" });
    }
    if (!data) return answer(401, { off: true });
    return answer(200, widgetAnswer(data, day, time, Number(v) >= RINGS_SINCE && data.prefs?.alarm?.on ? await alarmAsks(admin, data, day) : null));
  } catch (e) {
    console.error("widget", String(e));
    return answer(500, { error: "failed" });
  }
});
