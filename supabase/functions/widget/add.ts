// A task added on the phone's home screen, with the widget's + or its
// microphone (version 4 of the widget app), or taken back right after.
//
// The phone understands the words by itself (android/…/Words.java, the same
// ones as parseSpoken in index.html) and shows what it understood, so what
// arrives here is what the person has seen and agreed to. It is added as
// theirs, and only in the areas Centrala offers them.

export type New = { n: string; undo: boolean; title: string; ctx: string; day: string; time: string | null; star: boolean };

export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const isDay = (v: unknown): v is string => {
  const d = new Date(String(v) + "T00:00:00Z");
  return /^20\d\d-\d\d-\d\d$/.test(String(v)) && !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;      // not 31 February
};

/** what the phone sent; null when it is nothing the widget app sends */
export function readNew(text: string): New | null {
  let v: any;
  try { v = JSON.parse(text); } catch { return null; }
  if (!v || typeof v !== "object" || !UUID.test(String(v.n))) return null;
  const title = String(v.title ?? "").replace(/[\s\p{Cc}]+/gu, " ").trim().slice(0, 500), undo = v.undo === true;
  if (!undo && (!title || !isDay(v.day))) return null;
  return { n: v.n, undo, title, ctx: String(v.ctx ?? ""), day: undo ? "" : v.day,
    time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v.time)) ? v.time : null, star: v.star === true };
}

/** the areas this person's tasks can be in (myCtx in index.html); a new one starts in the first (defaultCtx) */
export function areasOf(me: { role?: string; task_contexts?: string[] | null } | null): string[] {
  const all = me?.role === "owner" ? ["work", "elaks", "personal", "apts"] : me?.task_contexts ?? [];
  return [...all.filter((a) => a === "personal"), ...all.filter((a) => a !== "personal")];
}

// The task's id is made from the person and the number the phone gave it. So one that is sent twice, because the
// answer to the first try was lost on the way, is still one task; and only the phone that added it can take it back.
export async function idOf(person: string, n: string): Promise<string> {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(person + ":" + n)));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b.slice(0, 16)].map((x) => x.toString(16).padStart(2, "0")).join("");
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-");
}

/** the row for it, as Centrala's own line for a quick task makes it: with an hour, it reminds at that hour */
export const rowOf = (id: string, person: string, areas: string[], t: New) => ({
  id, title: t.title, context: areas.includes(t.ctx) ? t.ctx : areas[0], due_date: t.day, due_time: t.time,
  remind: !!t.time, remind_before: 0, priority: t.star, owner_uid: person, created_by: person,
});
