// Stands in for Centrala's server while the widget is tried on a phone: the same code that puts the day
// together (supabase/functions/widget/day.ts), with a made-up day. The test changes it as it goes.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { addDays, widgetAnswer } from "../../supabase/functions/widget/day.ts";

export const KEY = "t".repeat(43);
export const state = { on: true, signal: true, names: true, more: [], asked: [] };

// Settings → Widget, as Chrome has it on the phone: a button that hands the key over with the very link
// index.html makes, after as long a wait as saving the key can take; and the link itself, for a second try
export const PAGE = "http://10.0.2.2:8787/centrala";
const made = /const wkLink = \(what\) => `([^`]+)`/.exec(readFileSync(new URL("../../index.html", import.meta.url), "utf8"))[1];
const link = new Function("what", "wkHome", "return `" + made + "`")(`connect?k=${KEY}&l=mk`, () => PAGE);
const page = (none) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Centrala</title>
<body style="font:20px sans-serif;padding:24px"><p>${none ? "Ја нема апликацијата" : "Централа"}</p><p><button style="font-size:24px;padding:18px">Поврзи</button></p>
<p><a style="font-size:24px" href="${link.replace(/&/g, "&amp;")}">Отвори ја</a></p>
<script>document.querySelector("button").onclick = async () => { await new Promise((r) => setTimeout(r, 1500)); location.href = document.querySelector("a").href; };</script>`;

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
function rows(day, lang) {
  const task = (n, title, o = {}) => ({ id: id(n), title, context: "work", due_date: day, due_time: null, recurrence: null, recur_every: 1, recur_from: null, recur_until: null, recur_days: null,
    recur_dow: null, recur_dom: null, done: false, last_done: null, priority: false, habit: false, apartment_id: null, stay_apartment: null, client: null, guest: null, who: null, ...o });
  return {
    prefs: { lang, names: state.names }, app: "https://app.example/", checkout: "11:00", ticks: [],
    me: { display_name: "Тест", role: "owner", see_elaks: true, see_apts: true, hide_tabs: [], hide_apts: [] },
    tasks: [task(1, "Замени батерија", { due_time: "10:00" }), task(2, "Однеси клучеви"), task(3, "Стара понуда", { due_date: addDays(day, -2) }), ...state.more.map((t, i) => task(50 + i, t, { due_time: "07:00" }))],
    jobs: [{ id: id(11), title: "Видео надзор", on: day, time: "09:00", address: "Центар", client: "Маркет Сонце", site: null }],
    stays: [{ id: id(21), apartment_id: id(31), flat: "Стан 1", in: day, out: addDays(day, 3), arrived: false, out_time: null, blocked: false }],
  };
}
export function start(port, lang) {
  const server = createServer((q, s) => {
    const u = new URL(q.url, "http://phone");
    state.asked.push(q.method + " " + q.url);
    if (!state.signal) return q.socket.destroy();
    if (u.pathname === "/centrala") { s.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return s.end(page(u.searchParams.get("go") === "widget:none")); }
    const say = (code, body) => { s.writeHead(code, { "content-type": "application/json" }); s.end(JSON.stringify(body)); };
    if (!state.on || q.headers["x-widget-key"] !== KEY) return say(401, { off: true });
    if (q.method === "DELETE") { state.on = false; return say(200, { off: true }); }
    say(200, widgetAnswer(rows(u.searchParams.get("day"), lang), u.searchParams.get("day"), u.searchParams.get("time")));
  });
  return new Promise((ready) => server.listen(port, () => ready(server)));
}
