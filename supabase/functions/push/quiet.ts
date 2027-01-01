// A phone's quiet hours ({ from: "22:00", to: "07:00" }, over midnight or not):
// a notification that arrives then comes without a sound (push), and the
// whole-screen alarm does not ring (widget). Kept in one place, so the two agree.
export function quietNow(q: any, hhmm: string): boolean {
  if (!q || typeof q.from !== "string" || typeof q.to !== "string" || q.from === q.to) return false;
  return q.from < q.to ? hhmm >= q.from && hhmm < q.to : hhmm >= q.from || hhmm < q.to;
}
