-- 0163: Regular booked days that change from a future Monday.
--
-- Run 0088 to 0162 first. Safe to run more than once. Running it changes no
-- child, booking, attendance record, fee, invoice or payment, and sends nothing.
--
-- Until now a booking change took effect straight away, because the rolls and
-- ratios read one current set of times per child. "Dropping Fridays from next
-- week" had to be remembered and typed in on the day.
--
-- A scheduled change is a separate row that waits:
--   * it is only for a Monday after the current week;
--   * the week it starts, it is copied into the child's current booking by
--     booking_changes_apply_due() (which writes the usual history row);
--   * before then, fees and rolls for the weeks it covers read it alongside
--     the current booking, so a future week already shows the new days;
--   * it can be replaced or cancelled until it starts. Nothing is deleted:
--     a cancelled change is kept, with who and when.
-- Only management logins, and only through the functions below.

create table if not exists public.child_booking_changes (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.children (id) on delete cascade,
  effective_from date not null check (extract(isodow from effective_from) = 1),
  mon_start time, mon_end time,
  tue_start time, tue_end time,
  wed_start time, wed_end time,
  thu_start time, thu_end time,
  fri_start time, fri_end time,
  request_key uuid not null unique,
  created_by uuid,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid,
  applied_at timestamptz,
  constraint child_booking_changes_times check (
    (mon_start is null) = (mon_end is null) and (mon_start is null or mon_end > mon_start) and
    (tue_start is null) = (tue_end is null) and (tue_start is null or tue_end > tue_start) and
    (wed_start is null) = (wed_end is null) and (wed_start is null or wed_end > wed_start) and
    (thu_start is null) = (thu_end is null) and (thu_start is null or thu_end > thu_start) and
    (fri_start is null) = (fri_end is null) and (fri_start is null or fri_end > fri_start)
  )
);

-- One waiting change per child and start date.
create unique index if not exists idx_child_booking_changes_pending on public.child_booking_changes (child_id, effective_from) where cancelled_at is null and applied_at is null;
create index if not exists idx_child_booking_changes_due on public.child_booking_changes (effective_from) where cancelled_at is null and applied_at is null;

alter table public.child_booking_changes enable row level security;
revoke all on public.child_booking_changes from public, anon;
revoke insert, update, delete, truncate on public.child_booking_changes from authenticated;
grant select on public.child_booking_changes to authenticated;
drop policy if exists child_booking_changes_read on public.child_booking_changes;
-- Booked days are not money: every staff login already reads current bookings for the roll.
create policy child_booking_changes_read on public.child_booking_changes for select to authenticated using ((select public.is_staff_login()));

create or replace function public.booking_change_schedule(p_child uuid, p_from date, p_times jsonb, p_request uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_this_monday date := public.nz_today() - (extract(isodow from public.nz_today())::int - 1);
  v_row child_booking_changes;
  v_child children;
begin
  if not is_management() then raise exception 'not_allowed: only a manager or admin login can change booked days'; end if;
  if p_request is null then raise exception 'booking_change_invalid: missing request key'; end if;
  select * into v_row from child_booking_changes where request_key = p_request;
  if found then return jsonb_build_object('status', 'already', 'id', v_row.id); end if;
  if p_from is null or extract(isodow from p_from) <> 1 then raise exception 'booking_change_invalid: the start date must be a Monday'; end if;
  if p_from <= v_this_monday then raise exception 'booking_change_not_future: a change for this week or earlier is saved straight to the booking'; end if;
  if p_from > v_this_monday + 371 then raise exception 'booking_change_invalid: the start date is more than a year away'; end if;
  select * into v_child from children where id = p_child for update;
  if not found then raise exception 'booking_change_invalid: child not found'; end if;
  if v_child.leaving_date is not null and v_child.leaving_date < p_from then raise exception 'booking_change_after_leaving: the start date is after their leaving date'; end if;
  -- A new change for the same Monday replaces the waiting one (kept, marked cancelled).
  update child_booking_changes set cancelled_at = now(), cancelled_by = auth.uid()
   where child_id = p_child and effective_from = p_from and cancelled_at is null and applied_at is null;
  insert into child_booking_changes (child_id, effective_from, mon_start, mon_end, tue_start, tue_end, wed_start, wed_end, thu_start, thu_end, fri_start, fri_end, request_key, created_by)
  values (p_child, p_from,
    nullif(p_times->>'mon_start', '')::time, nullif(p_times->>'mon_end', '')::time,
    nullif(p_times->>'tue_start', '')::time, nullif(p_times->>'tue_end', '')::time,
    nullif(p_times->>'wed_start', '')::time, nullif(p_times->>'wed_end', '')::time,
    nullif(p_times->>'thu_start', '')::time, nullif(p_times->>'thu_end', '')::time,
    nullif(p_times->>'fri_start', '')::time, nullif(p_times->>'fri_end', '')::time,
    p_request, auth.uid())
  returning * into v_row;
  return jsonb_build_object('status', 'scheduled', 'id', v_row.id, 'effective_from', v_row.effective_from);
end $$;

create or replace function public.booking_change_cancel(p_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_row child_booking_changes;
begin
  if not is_management() then raise exception 'not_allowed: only a manager or admin login can change booked days'; end if;
  select * into v_row from child_booking_changes where id = p_id for update;
  if not found then raise exception 'booking_change_invalid: change not found'; end if;
  if v_row.applied_at is not null then raise exception 'booking_change_started: this change has already started. Change the booking itself instead'; end if;
  if v_row.cancelled_at is not null then return jsonb_build_object('status', 'already', 'id', v_row.id); end if;
  update child_booking_changes set cancelled_at = now(), cancelled_by = auth.uid() where id = v_row.id;
  return jsonb_build_object('status', 'cancelled', 'id', v_row.id);
end $$;

-- Copies every change whose week has arrived into the child's current booking,
-- oldest first. Safe to call any number of times, by any staff login or the
-- daily job: it only ever applies what a manager or admin already scheduled.
create or replace function public.booking_changes_apply_due()
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  v_this_monday date := public.nz_today() - (extract(isodow from public.nz_today())::int - 1);
  v_row child_booking_changes;
  v_count integer := 0;
begin
  for v_row in
    select * from child_booking_changes
     where cancelled_at is null and applied_at is null and effective_from <= v_this_monday
     order by effective_from, created_at
     for update skip locked
  loop
    insert into child_enrolled_schedule (child_id, mon_start, mon_end, tue_start, tue_end, wed_start, wed_end, thu_start, thu_end, fri_start, fri_end, effective_from, updated_by)
    values (v_row.child_id, v_row.mon_start, v_row.mon_end, v_row.tue_start, v_row.tue_end, v_row.wed_start, v_row.wed_end, v_row.thu_start, v_row.thu_end, v_row.fri_start, v_row.fri_end, v_row.effective_from, v_row.created_by)
    on conflict (child_id) do update set
      mon_start = excluded.mon_start, mon_end = excluded.mon_end, tue_start = excluded.tue_start, tue_end = excluded.tue_end,
      wed_start = excluded.wed_start, wed_end = excluded.wed_end, thu_start = excluded.thu_start, thu_end = excluded.thu_end,
      fri_start = excluded.fri_start, fri_end = excluded.fri_end, effective_from = excluded.effective_from, updated_by = excluded.updated_by;
    update child_booking_changes set applied_at = now() where id = v_row.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

revoke all on function public.booking_change_schedule(uuid, date, jsonb, uuid) from public, anon;
revoke all on function public.booking_change_cancel(uuid) from public, anon;
revoke all on function public.booking_changes_apply_due() from public, anon;
grant execute on function public.booking_change_schedule(uuid, date, jsonb, uuid) to authenticated;
grant execute on function public.booking_change_cancel(uuid) to authenticated;
grant execute on function public.booking_changes_apply_due() to authenticated, service_role;
