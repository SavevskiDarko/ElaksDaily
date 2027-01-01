-- ============================================================
--  Tax numbers, signed handovers, offer follow-up, service contracts
--
--  1. clients: ЕДБ and ЕМБС, which an е-Фактура will need, and whether the
--     client is a private person, who has neither. Suppliers: ЕДБ.
--  2. offers: when the client was last asked, how many times, when to ask
--     again, and — for one that was lost — why.
--  3. job_handovers: the record a client signs when the work is done: what
--     was fitted (serial numbers, warranty), which photos go with it, who
--     signed and when. It keeps its own copy of all that, so it reads the
--     same years later, and it stays on the client's card even if the job
--     is removed.
--  4. service_contracts: a regular visit and its price. The app makes the
--     visit two weeks ahead and the invoice when the visit is finished (or
--     on the day, or never). jobs and invoices remember which contract and
--     which date they are for, once each, so two phones cannot both make them.
--     invoices also keep the day they were sent to the client.
--
--  Who may see and change them: the owner, and anyone given Elaks — the same
--  rule as clients, offers and jobs.
--
--  Safe to run more than once.
-- ============================================================

-- 1. clients
alter table public.clients add column if not exists edb text;
alter table public.clients add column if not exists embs text;
alter table public.clients add column if not exists is_person boolean not null default false;
-- and the suppliers': the accountant needs it beside every purchase
alter table public.suppliers add column if not exists edb text;

-- 2. offers
alter table public.offers add column if not exists followed_on date;
alter table public.offers add column if not exists follow_count integer not null default 0;
alter table public.offers add column if not exists follow_next date;
alter table public.offers add column if not exists lost_reason text;
alter table public.offers add column if not exists lost_note text;

-- 3. what the client signed
create table if not exists public.job_handovers (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.jobs(id) on delete set null,
  client_id uuid references public.clients(id) on delete set null,
  title text,
  signed_by text,
  signature text,                                  -- the strokes, as a drawing path (a few KB)
  signed_at timestamptz not null default now(),
  doc jsonb not null default '{}'::jsonb,          -- the record as it was that day
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists job_handovers_job_idx on public.job_handovers (job_id);
create index if not exists job_handovers_client_idx on public.job_handovers (client_id);

-- 4. service contracts
create table if not exists public.service_contracts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients(id) on delete set null,
  site_id uuid references public.sites(id) on delete set null,
  title text not null,
  price numeric not null default 0,                -- each time, with ДДВ
  vat_rate numeric not null default 18,
  every_months integer not null default 12,
  next_on date not null default current_date,      -- the next one not made yet
  on_day integer,                                  -- the day of the month it is meant for: the 31st is the 28th in February and the 31st again after it
  ends_on date,
  visit boolean not null default true,             -- a job is made for each date
  bill text not null default 'visit',              -- the invoice: once the visit is finished, on the day, or not by the app
  bill_from date not null default current_date,    -- nothing older than this is invoiced by the app
  assigned_to uuid,
  active boolean not null default true,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'service_contracts_every_check') then
    alter table public.service_contracts add constraint service_contracts_every_check check (every_months between 1 and 120);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'service_contracts_bill_check') then
    alter table public.service_contracts add constraint service_contracts_bill_check check (bill in ('visit', 'date', 'none'));
  end if;
end $$;
create index if not exists service_contracts_client_idx on public.service_contracts (client_id);

alter table public.jobs add column if not exists contract_id uuid references public.service_contracts(id) on delete set null;
alter table public.jobs add column if not exists contract_due date;
alter table public.invoices add column if not exists contract_id uuid references public.service_contracts(id) on delete set null;
alter table public.invoices add column if not exists contract_due date;
-- when the client was sent it: what the app made by itself is shown until then
alter table public.invoices add column if not exists sent_on date;
-- one visit and one standing invoice for each date of a contract
create unique index if not exists jobs_contract_due_key on public.jobs (contract_id, contract_due) where contract_id is not null;
create unique index if not exists invoices_contract_due_key on public.invoices (contract_id, contract_due) where contract_id is not null and not cancelled;

alter table public.job_handovers enable row level security;
alter table public.service_contracts enable row level security;

drop policy if exists "handovers by perm" on public.job_handovers;
create policy "handovers by perm" on public.job_handovers
  as permissive for all to authenticated
  using (my_role() = 'owner' or can_elaks()) with check (my_role() = 'owner' or can_elaks());

drop policy if exists "contracts by perm" on public.service_contracts;
create policy "contracts by perm" on public.service_contracts
  as permissive for all to authenticated
  using (my_role() = 'owner' or can_elaks()) with check (my_role() = 'owner' or can_elaks());

-- Since 30 October 2026 Supabase opens a new table to nobody by itself. This says who may
-- reach these two at all; which rows each person gets is still up to the rules above.
grant select, insert, update, delete on public.job_handovers, public.service_contracts to authenticated, service_role;

-- The app and the reminders use this one already; a database set up from these files lacked it.
alter table public.tasks add column if not exists remind_before integer not null default 0;
