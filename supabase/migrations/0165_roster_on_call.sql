-- 0165: On call days on the roster.
--
-- Run 0059 and 0096 first. Safe to run more than once. Running it changes no
-- existing record.
--
-- Someone on call isn't working yet, so this is kept apart from roster_shifts.
-- Nothing that adds up hours, wages, room cover, ratios, leave or payroll
-- reads this table. When someone is called in, a manager adds an ordinary
-- shift for them, and only that shift is counted.
--
-- One row per person per date. Both times empty means all day.

create table if not exists public.roster_on_call (
  id uuid primary key default gen_random_uuid(),
  week_id uuid not null references public.roster_weeks (id) on delete cascade,
  staff_id uuid not null references public.staff (id) on delete cascade,
  on_date date not null check (extract(isodow from on_date) between 1 and 5),
  start_time time,
  end_time time,
  -- Staff can read this once the roster is approved; the form says so.
  notes text check (notes is null or char_length(notes) <= 300),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint roster_on_call_times check (
    (start_time is null and end_time is null)
    or (start_time is not null and end_time is not null and end_time > start_time)
  ),
  constraint roster_on_call_one_per_day unique (staff_id, on_date)
);
create index if not exists idx_roster_on_call_date on public.roster_on_call (on_date);
create index if not exists idx_roster_on_call_week on public.roster_on_call (week_id);

drop trigger if exists trg_roster_on_call_updated on public.roster_on_call;
create trigger trg_roster_on_call_updated before update on public.roster_on_call for each row execute function public.set_updated_at();

-- The same access as shifts (0096): managers and admins can change it, and
-- other staff logins can read it once that week's roster is approved.
alter table public.roster_on_call enable row level security;
revoke all on public.roster_on_call from public, anon, authenticated;
grant select, insert, update, delete on public.roster_on_call to authenticated;
drop policy if exists roster_on_call_manage on public.roster_on_call;
create policy roster_on_call_manage on public.roster_on_call for all to authenticated using ((select public.is_management())) with check ((select public.is_management()));
drop policy if exists roster_on_call_read on public.roster_on_call;
create policy roster_on_call_read on public.roster_on_call for select to authenticated using ((select public.is_staff_login()) and exists (select 1 from public.roster_weeks w where w.id = roster_on_call.week_id and w.status = 'approved'));
