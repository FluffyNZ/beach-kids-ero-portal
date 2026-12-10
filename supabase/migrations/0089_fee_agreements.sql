-- 0089 — Fee agreements: each child's recorded fee arrangement, 20 Hours ECE
-- allocation, booking history and fee waivers.
--
-- Why: fees used to give every child aged 3+ the full 20 Hours ECE
-- automatically. From now on 20 Hours ECE only counts when it has been
-- confirmed against the signed allocation, day by day. Nothing here is
-- assumed: a child whose allocation isn't verified is "Not yet verified",
-- never 0 and never 20.
--
-- Everything is kept as history: a change is a new version from a given
-- week, so earlier weeks (and issued invoices) are never rewritten.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- 1. Fee agreement versions
-- ---------------------------------------------------------------------------
create table if not exists public.child_fee_agreements (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.children(id) on delete cascade,
  -- The Monday of the first week this applies to. Null only on the
  -- versions carried over when this started ("before records began").
  effective_from date,

  -- What the family is charged.
  fee_type text not null default 'hourly',       -- 'hourly' | 'fixed'
  fixed_weekly_fee numeric(10, 2),               -- when fee_type = 'fixed'
  hourly_rate numeric(8, 2),                     -- null = the centre's standard rate
  discount_kind text,                            -- null | 'amount' | 'percent'
  discount_value numeric(10, 2),
  discount_reason text,

  -- 20 Hours ECE, as recorded on the signed allocation.
  ece_status text not null default 'not_verified', -- 'not_verified' | 'confirmed_allocation' | 'confirmed_not_using'
  ece_reference text,                              -- signed agreement / Discover reference
  here_mon numeric(4, 2), here_tue numeric(4, 2), here_wed numeric(4, 2), here_thu numeric(4, 2), here_fri numeric(4, 2),
  other_mon numeric(4, 2), other_tue numeric(4, 2), other_wed numeric(4, 2), other_thu numeric(4, 2), other_fri numeric(4, 2),
  funded_from_mon time, funded_to_mon time,
  funded_from_tue time, funded_to_tue time,
  funded_from_wed time, funded_to_wed time,
  funded_from_thu time, funded_to_thu time,
  funded_from_fri time, funded_to_fri time,

  notes text,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),

  constraint child_fee_agreements_monday check (effective_from is null or extract(isodow from effective_from) = 1),
  constraint child_fee_agreements_fee_type check (fee_type in ('hourly', 'fixed')),
  constraint child_fee_agreements_fixed check (
    (fee_type = 'fixed' and fixed_weekly_fee is not null and fixed_weekly_fee >= 0)
    or (fee_type = 'hourly' and fixed_weekly_fee is null)),
  constraint child_fee_agreements_rate check (hourly_rate is null or hourly_rate >= 0),
  constraint child_fee_agreements_discount check (
    (discount_kind is null and discount_value is null)
    or (discount_kind = 'amount' and discount_value > 0 and length(btrim(coalesce(discount_reason, ''))) > 0)
    or (discount_kind = 'percent' and discount_value > 0 and discount_value <= 100 and length(btrim(coalesce(discount_reason, ''))) > 0)),
  constraint child_fee_agreements_ece_status check (ece_status in ('not_verified', 'confirmed_allocation', 'confirmed_not_using')),
  constraint child_fee_agreements_ece_reference check (
    ece_status = 'not_verified' or length(btrim(coalesce(ece_reference, ''))) > 0)
);
create index if not exists idx_child_fee_agreements_child on public.child_fee_agreements (child_id, effective_from, created_at);

-- Allocation rules, checked against the centre's own limits (Settings →
-- Fees): funded hours here + at other services ≤ the daily limit (6) on
-- every day and ≤ the weekly limit (20) in total; an exact funded time,
-- when recorded, matches the hours. Only a confirmed allocation has hours.
create or replace function public.child_fee_agreements_check()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_day_max numeric := coalesce((select ece_daily_max_hours from fee_settings where id = true), 6);
  v_week_max numeric := coalesce((select ece_weekly_max_hours from fee_settings where id = true), 20);
  v_here numeric[] := array[new.here_mon, new.here_tue, new.here_wed, new.here_thu, new.here_fri];
  v_other numeric[] := array[new.other_mon, new.other_tue, new.other_wed, new.other_thu, new.other_fri];
  v_from time[] := array[new.funded_from_mon, new.funded_from_tue, new.funded_from_wed, new.funded_from_thu, new.funded_from_fri];
  v_to time[] := array[new.funded_to_mon, new.funded_to_tue, new.funded_to_wed, new.funded_to_thu, new.funded_to_fri];
  v_total numeric := 0;
  i int;
begin
  if new.ece_status <> 'confirmed_allocation' then
    for i in 1..5 loop
      if v_here[i] is not null or v_other[i] is not null or v_from[i] is not null or v_to[i] is not null then
        raise exception 'fee_agreement_hours_without_allocation';
      end if;
    end loop;
    return new;
  end if;
  for i in 1..5 loop
    if coalesce(v_here[i], 0) < 0 or coalesce(v_other[i], 0) < 0 then
      raise exception 'fee_agreement_negative_hours';
    end if;
    if coalesce(v_here[i], 0) + coalesce(v_other[i], 0) > v_day_max then
      raise exception 'fee_agreement_day_over_limit';
    end if;
    if (v_from[i] is null) <> (v_to[i] is null) then
      raise exception 'fee_agreement_funded_time_incomplete';
    end if;
    if v_from[i] is not null then
      if v_to[i] <= v_from[i] then
        raise exception 'fee_agreement_funded_time_backwards';
      end if;
      if abs(extract(epoch from (v_to[i] - v_from[i])) / 3600 - coalesce(v_here[i], 0)) > 0.01 then
        raise exception 'fee_agreement_funded_time_mismatch';
      end if;
    end if;
    v_total := v_total + coalesce(v_here[i], 0) + coalesce(v_other[i], 0);
  end loop;
  if v_total > v_week_max then
    raise exception 'fee_agreement_week_over_limit';
  end if;
  return new;
end $$;
drop trigger if exists trg_child_fee_agreements_check on public.child_fee_agreements;
create trigger trg_child_fee_agreements_check before insert on public.child_fee_agreements
  for each row execute function public.child_fee_agreements_check();

-- ---------------------------------------------------------------------------
-- 2. Booking history — a copy of the booked times each time they change
-- ---------------------------------------------------------------------------
alter table public.child_enrolled_schedule add column if not exists effective_from date;

create table if not exists public.child_booking_versions (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.children(id) on delete cascade,
  effective_from date,  -- Monday; null = before records began
  mon_start time, mon_end time,
  tue_start time, tue_end time,
  wed_start time, wed_end time,
  thu_start time, thu_end time,
  fri_start time, fri_end time,
  tbc boolean not null default false,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  constraint child_booking_versions_monday check (effective_from is null or extract(isodow from effective_from) = 1)
);
create index if not exists idx_child_booking_versions_child on public.child_booking_versions (child_id, effective_from, created_at);

create or replace function public.child_enrolled_schedule_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_from date := coalesce(new.effective_from, (public.nz_today() - (extract(isodow from public.nz_today())::int - 1)));
begin
  if tg_op = 'UPDATE'
     and new.mon_start is not distinct from old.mon_start and new.mon_end is not distinct from old.mon_end
     and new.tue_start is not distinct from old.tue_start and new.tue_end is not distinct from old.tue_end
     and new.wed_start is not distinct from old.wed_start and new.wed_end is not distinct from old.wed_end
     and new.thu_start is not distinct from old.thu_start and new.thu_end is not distinct from old.thu_end
     and new.fri_start is not distinct from old.fri_start and new.fri_end is not distinct from old.fri_end
     and new.tbc is not distinct from old.tbc then
    return new;
  end if;
  if extract(isodow from v_from) <> 1 then
    v_from := v_from - (extract(isodow from v_from)::int - 1);
  end if;
  -- Booked times change now (the rolls and ratios use them straight away),
  -- so a booking change can't be dated into a future week.
  if v_from > public.nz_today() then
    raise exception 'booking_effective_future';
  end if;
  insert into child_booking_versions (child_id, effective_from, mon_start, mon_end, tue_start, tue_end, wed_start, wed_end,
    thu_start, thu_end, fri_start, fri_end, tbc, created_by)
  values (new.child_id, v_from, new.mon_start, new.mon_end, new.tue_start, new.tue_end, new.wed_start, new.wed_end,
    new.thu_start, new.thu_end, new.fri_start, new.fri_end, coalesce(new.tbc, false), auth.uid());
  return new;
end $$;
drop trigger if exists trg_child_enrolled_schedule_history on public.child_enrolled_schedule;
create trigger trg_child_enrolled_schedule_history after insert or update on public.child_enrolled_schedule
  for each row execute function public.child_enrolled_schedule_history();

-- ---------------------------------------------------------------------------
-- 3. Fee waivers for one week
-- ---------------------------------------------------------------------------
create table if not exists public.child_fee_waivers (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.children(id) on delete cascade,
  week_start date not null,
  kind text not null,          -- 'full' | 'amount'
  amount numeric(10, 2),       -- when kind = 'amount'
  reason text not null,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id),
  constraint child_fee_waivers_monday check (extract(isodow from week_start) = 1),
  constraint child_fee_waivers_kind check ((kind = 'full' and amount is null) or (kind = 'amount' and amount > 0)),
  constraint child_fee_waivers_reason check (length(btrim(reason)) > 0)
);
create unique index if not exists child_fee_waivers_one_per_week on public.child_fee_waivers (child_id, week_start) where revoked_at is null;

-- ---------------------------------------------------------------------------
-- 4. Draft invoices on hold
-- ---------------------------------------------------------------------------
alter table public.invoices add column if not exists hold_reason text;
alter table public.invoices add column if not exists held_child_ids uuid[] not null default '{}';
alter table public.invoices add column if not exists recalculated_at timestamptz;

create or replace function public.invoices_guard_hold()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.hold_reason is not null and new.status in ('sent', 'paid') and old.status = 'draft' then
    raise exception 'invoice_on_hold: recalculate this draft once the held fees are checked';
  end if;
  return new;
end $$;
drop trigger if exists trg_invoices_guard_hold on public.invoices;
create trigger trg_invoices_guard_hold before update of status on public.invoices
  for each row execute function public.invoices_guard_hold();

-- ---------------------------------------------------------------------------
-- 5. History is kept: versions and waivers can't be edited or deleted
--    (a waiver is withdrawn by marking it revoked).
-- ---------------------------------------------------------------------------
create or replace function public.fee_history_append_only()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from children where id = old.child_id) then
    return old; -- the whole child record is being removed
  end if;
  raise exception 'fee_history_locked: add a new version instead';
end $$;

-- A waiver can only be withdrawn (marked revoked), never edited.
create or replace function public.child_fee_waivers_locked()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from children where id = old.child_id) then
      return old;
    end if;
    raise exception 'fee_history_locked: withdraw the waiver instead';
  end if;
  if old.revoked_at is null and new.revoked_at is not null
     and (new.child_id, new.week_start, new.kind, new.amount, new.reason, new.created_at, new.created_by)
         is not distinct from (old.child_id, old.week_start, old.kind, old.amount, old.reason, old.created_at, old.created_by) then
    return new;
  end if;
  raise exception 'fee_history_locked: withdraw the waiver instead';
end $$;
drop trigger if exists trg_child_fee_agreements_locked on public.child_fee_agreements;
create trigger trg_child_fee_agreements_locked before update or delete on public.child_fee_agreements
  for each row execute function public.fee_history_append_only();
drop trigger if exists trg_child_booking_versions_locked on public.child_booking_versions;
create trigger trg_child_booking_versions_locked before update or delete on public.child_booking_versions
  for each row execute function public.fee_history_append_only();
drop trigger if exists trg_child_fee_waivers_locked on public.child_fee_waivers;
create trigger trg_child_fee_waivers_locked before update or delete on public.child_fee_waivers
  for each row execute function public.child_fee_waivers_locked();

-- ---------------------------------------------------------------------------
-- 6. Access: everyone signed in can read; only the authorised fees approver
--    (admin) can change fee agreements and waivers. Booking changes stay
--    open to staff, as before (the history row is written by the trigger).
-- ---------------------------------------------------------------------------
alter table public.child_fee_agreements enable row level security;
alter table public.child_booking_versions enable row level security;
alter table public.child_fee_waivers enable row level security;

drop policy if exists child_fee_agreements_read on public.child_fee_agreements;
create policy child_fee_agreements_read on public.child_fee_agreements for select to authenticated using (true);
drop policy if exists child_fee_agreements_write on public.child_fee_agreements;
create policy child_fee_agreements_write on public.child_fee_agreements for insert to authenticated with check (public.is_fees_approver());

drop policy if exists child_booking_versions_read on public.child_booking_versions;
create policy child_booking_versions_read on public.child_booking_versions for select to authenticated using (true);

drop policy if exists child_fee_waivers_read on public.child_fee_waivers;
create policy child_fee_waivers_read on public.child_fee_waivers for select to authenticated using (true);
drop policy if exists child_fee_waivers_insert on public.child_fee_waivers;
create policy child_fee_waivers_insert on public.child_fee_waivers for insert to authenticated with check (public.is_fees_approver());
drop policy if exists child_fee_waivers_revoke on public.child_fee_waivers;
create policy child_fee_waivers_revoke on public.child_fee_waivers for update to authenticated using (public.is_fees_approver()) with check (public.is_fees_approver());

-- ---------------------------------------------------------------------------
-- 7. Carry over what's on file today, marked as such. Fixed weekly fees and
--    own hourly rates come across as they are; 20 Hours ECE starts as
--    "Not yet verified" for everyone (no hours assumed).
-- ---------------------------------------------------------------------------
insert into public.child_fee_agreements (child_id, effective_from, fee_type, fixed_weekly_fee, hourly_rate, ece_status, notes, created_by)
select c.id, null,
       case when c.special_weekly_override is not null then 'fixed' else 'hourly' end,
       c.special_weekly_override,
       c.hourly_rate,
       'not_verified',
       'Carried over from the child''s record when fee agreements started. 20 Hours ECE not yet verified.',
       null
  from public.children c
 where not exists (select 1 from public.child_fee_agreements a where a.child_id = c.id);

insert into public.child_booking_versions (child_id, effective_from, mon_start, mon_end, tue_start, tue_end, wed_start, wed_end,
  thu_start, thu_end, fri_start, fri_end, tbc, created_by)
select s.child_id, null, s.mon_start, s.mon_end, s.tue_start, s.tue_end, s.wed_start, s.wed_end,
       s.thu_start, s.thu_end, s.fri_start, s.fri_end, coalesce(s.tbc, false), null
  from public.child_enrolled_schedule s
 where not exists (select 1 from public.child_booking_versions v where v.child_id = s.child_id);
