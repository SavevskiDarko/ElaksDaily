// A phone with the whole-screen alarm rings by itself. What it rings for is not sent to that same phone as a
// notification too: one thing, told once.
//
// The phone asks the widget function for its alarms. What it was told in time is kept with its key
// (widget_keys.prefs.told), and the app writes the key's id with the phone's notifications (push_subscriptions.prefs.phone).
// A reminder is left out only where all of this holds: the phone knows exactly this alarm, it has asked not long ago, and
// the person has not asked for both. A task it does not know of yet, a phone whose alarm app was put to sleep, and every
// other phone get the notification.
import { quietNow } from "./quiet.ts";

type Ring = { id: string; at: string; on: string };
export type Phone = { id: string; user_id: string; prefs: any; seen_at: string | null };
const ALIVE = 3 * 3600_000;                  // silent for longer, the app too says that the phone may have put it to sleep

// one alarm in a few letters: what, when it rings, and the hour of the thing itself
const mark = (id: string, at: string, due: string) => `${id.slice(-12)} ${at} ${due}`;
/** What the phone knows, asking at `now` ("YYYY-MM-DDTHH:MM", its own clock). What it hears of only when the time has come may not ring any more: that one was not told. */
export const toldOf = (ring: Ring[], now: string, was: string[] = []) =>
  ring.filter((r) => r.id.startsWith("task:") || r.id === "close").map((r) => ({ at: r.at, m: mark(r.id, r.at, r.on.slice(11, 16)) }))
    .filter((r) => r.at > now || was.includes(r.m)).map((r) => r.m);

/** does the phone of this subscription ring for it: id is a task's, or "close"; at and due are "HH:MM" */
export function ringsThere(phones: Phone[], sub: { user_id?: string | null; prefs?: any }, id: string, day: string, at: string, due: string): boolean {
  const p = phones.find((x) => x.id === sub.prefs?.phone && x.user_id === sub.user_id), a = p?.prefs?.alarm;
  if (!p || !a?.on || a.both || !Array.isArray(p.prefs.told) || !p.seen_at || Date.now() - Date.parse(p.seen_at) > ALIVE) return false;
  // in quiet hours the alarm waits until they end, where there is still time for that
  return p.prefs.told.includes(mark(id, `${day}T${quietNow(a.quiet, at) ? a.quiet.to : at}`, due));
}
