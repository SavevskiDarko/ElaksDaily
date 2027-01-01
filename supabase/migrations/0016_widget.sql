-- ============================================================
--  The Android widget: what is on today, on the home screen
--
--  1. widget_keys: one row for each phone with the widget. The phone holds a
--     key of its own, and only the key's fingerprint (SHA-256) is kept here,
--     so nothing read from this table opens anything. Delete the row and that
--     phone's widget stops. Each person sees and deletes only their own.
--
--  2. widget_day(): what the widget's server function reads
--     (supabase/functions/widget). It looks the key up, then becomes the
--     person the key belongs to and reads the day the way the app would for
--     them: the access rules of each table decide, not a copy of them. It
--     reads no amounts of money at all. Only the server may call it.
--
--  3. Access to the tables these files have added since 0012, said aloud:
--     since 30 October 2026 Supabase opens a new table to nobody by itself.
--
--  Safe to run more than once.
-- ============================================================

-- 1. the phones
create table if not exists public.widget_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key_hash text not null unique,
  phone text,                                      -- "Android · Chrome": to tell two phones apart
  app_url text,                                    -- where this person's Centrala is: what a tap opens
  prefs jsonb not null default '{}'::jsonb,        -- { "lang": "en" or "mk", "names": false to leave names out }
  created_at timestamptz not null default now(),
  seen_at timestamptz,                             -- when the widget last asked
  version int                                      -- and which version of the widget app it is
);
create index if not exists widget_keys_user_idx on public.widget_keys (user_id);
alter table public.widget_keys enable row level security;
drop policy if exists "own widgets" on public.widget_keys;
create policy "own widgets" on public.widget_keys
  as permissive for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 2. the day, as the person the key belongs to
create or replace function public.widget_day(p_hash text, p_day date, p_version int default null)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = public, pg_temp
as $$
declare
  k record;
  r jsonb;
begin
  select w.id, w.user_id, w.prefs, w.app_url into k from public.widget_keys w where w.key_hash = p_hash;
  if k.id is null then return null; end if;         -- never given, or switched off
  update public.widget_keys set seen_at = now(), version = coalesce(p_version, version) where id = k.id;

  -- From here on this is that person, with their rights and no others.
  perform set_config('request.jwt.claims', json_build_object('sub', k.user_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', k.user_id::text, true);
  perform set_config('role', 'authenticated', true);
  if current_user <> 'authenticated' or auth.uid() is distinct from k.user_id then
    raise exception 'widget_day could not become the person this key belongs to';
  end if;

  select jsonb_build_object(
    'prefs', k.prefs,
    'app', k.app_url,
    'me', (select to_jsonb(u) from public.user_roles u where u.user_id = k.user_id),
    -- what is still to do up to tomorrow, and everything that repeats
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'context', t.context, 'due_date', t.due_date, 'due_time', t.due_time,
        'recurrence', t.recurrence, 'recur_from', t.recur_from, 'recur_until', t.recur_until, 'recur_every', t.recur_every,
        'recur_days', t.recur_days, 'recur_dow', t.recur_dow, 'recur_dom', t.recur_dom,
        'done', t.done, 'last_done', t.last_done, 'priority', t.priority, 'habit', to_jsonb(t) -> 'habit',
        'apartment_id', t.apartment_id, 'stay_apartment', s.apartment_id, 'client', c.name, 'guest', s.guest_name,
        'who', case when t.assigned_to <> k.user_id then (select m.display_name from public.team_members m where m.user_id = t.assigned_to limit 1) end
      )), '[]'::jsonb)
      from public.tasks t
      left join public.clients c on c.id = t.client_id
      left join public.stays s on s.id = t.stay_id
      where (t.recurrence is null and not coalesce(t.done, false) and t.due_date <= p_day + 1)
         or (t.recurrence is not null and (t.recur_until is null or t.recur_until >= p_day - greatest(8, coalesce(t.recur_every, 1) + 1)))),
    -- which days of a repeating task are settled: the last week, or one full turn of "every 10 days"
    'ticks', (select coalesce(jsonb_agg(jsonb_build_object('task', x.task_id, 'on', x.done_on)), '[]'::jsonb)
      from public.task_completions x
      join public.tasks t on t.id = x.task_id
      where t.recurrence is not null and x.done_on <= p_day + 1
        and x.done_on >= p_day - greatest(8, case when t.recurrence = 'daily' then coalesce(t.recur_every, 1) + 1 else 0 end)),
    'jobs', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', j.id, 'title', j.title, 'on', j.scheduled_on, 'time', j.scheduled_time,
        'address', j.address, 'client', c.name, 'site', w.name)), '[]'::jsonb)
      from public.jobs j
      left join public.clients c on c.id = j.client_id
      left join public.sites w on w.id = j.site_id
      where j.status not in ('done', 'cancelled') and j.scheduled_on <= p_day + 1),
    'stays', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'apartment_id', s.apartment_id, 'flat', a.name, 'in', s.check_in, 'out', s.check_out,
        'arrived', s.arrived_at is not null, 'out_time', to_jsonb(a) ->> 'checkout_time',
        'blocked', s.guest_name ~* '^blocked' or coalesce(s.notes, '') ~* '^blocked')), '[]'::jsonb)
      from public.stays s
      left join public.apartments a on a.id = s.apartment_id
      where s.check_in in (p_day, p_day + 1) or s.check_out in (p_day, p_day + 1)),
    'checkout', (select g.value from public.app_settings g where g.key = 'checkout_time')
  ) into r;
  return r;
end $$;
revoke all on function public.widget_day(text, date, int) from public, anon, authenticated;
grant execute on function public.widget_day(text, date, int) to service_role;

-- 3. who may reach these tables at all; which rows each person gets is up to their rules
do $$
declare t text;
begin
  foreach t in array array['money_categories', 'money_recurring', 'money_entries', 'coverage_plans', 'coverage_plan_images',
    'coverage_plan_photos', 'job_handovers', 'service_contracts', 'widget_keys'] loop
    if to_regclass('public.' || t) is not null then
      execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', t);
    end if;
  end loop;
end $$;
