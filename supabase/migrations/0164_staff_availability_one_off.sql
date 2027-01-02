-- 0164: One-off staff availability for particular dates.
--
-- Run 0054, 0092 and 0096 first. Safe to run more than once. Running it
-- changes no staff record, regular availability, shift, leave or roster.
--
-- staff_availability (0054, 0092) is a person's regular pattern. Until now a
-- single different day ("Tuesday instead of Wednesday this week") could only
-- be recorded by editing that pattern or by booking leave. This adds:
--   * staff_availability_exceptions: what a person's availability is on one
--     calendar date instead of their regular pattern. The pattern is never
--     read or written here, so it applies again on every other date.
--   * staff_availability_exception_log: every add, edit and removal, with who
--     and when. Written only by the function below and never changed.
--   * staff_availability_save(...): saves any number of dates in one go (a
--     day swap is saved whole or not at all).
--
-- Dates are plain New Zealand calendar dates, so no time zone applies to them.
-- Earlydesk is one centre per database (there is no centres table to point
-- to), so rows belong to a centre through their staff member.
-- Nothing here creates, moves or removes a shift or leave. The one thing it
-- may touch on a roster is the existing "changed since it was approved" flag
-- (roster_weeks.needs_review), on approved weeks named by the caller where
-- this person has a shift on a changed date. The approval itself is kept.

create table if not exists public.staff_availability_exceptions (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id) on delete cascade,
  on_date date not null check (extract(isodow from on_date) between 1 and 5),
  status text not null check (status in ('available', 'open_close', 'unavailable')),
  start_time time,
  end_time time,
  -- Private to management logins (row-level security below).
  note text check (note is null or char_length(note) <= 500),
  -- The two dates of a day swap share a group.
  group_id uuid,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint staff_availability_exceptions_times check (
    (status = 'available' and start_time is not null and end_time is not null and end_time > start_time)
    or (status <> 'available' and start_time is null and end_time is null)
  ),
  -- One answer per person per date. A removed change is deleted here and kept in the log.
  constraint staff_availability_exceptions_one_per_day unique (staff_id, on_date)
);
create index if not exists idx_staff_availability_exceptions_date on public.staff_availability_exceptions (on_date);
create index if not exists idx_staff_availability_exceptions_group on public.staff_availability_exceptions (group_id) where group_id is not null;

create table if not exists public.staff_availability_exception_log (
  id bigint generated always as identity primary key,
  exception_id uuid not null,
  staff_id uuid not null references public.staff (id) on delete cascade,
  on_date date not null,
  action text not null check (action in ('added', 'edited', 'removed')),
  before jsonb,
  after jsonb,
  changed_by uuid references public.profiles (id) on delete set null,
  changed_at timestamptz not null default now()
);
create index if not exists idx_staff_availability_exception_log_staff on public.staff_availability_exception_log (staff_id, changed_at desc);

alter table public.staff_availability_exceptions enable row level security;
alter table public.staff_availability_exception_log enable row level security;
revoke all on public.staff_availability_exceptions, public.staff_availability_exception_log from public, anon, authenticated;
grant select on public.staff_availability_exceptions, public.staff_availability_exception_log to authenticated;
drop policy if exists staff_availability_exceptions_management on public.staff_availability_exceptions;
create policy staff_availability_exceptions_management on public.staff_availability_exceptions for select to authenticated using ((select public.is_management()));
drop policy if exists staff_availability_exception_log_management on public.staff_availability_exception_log;
create policy staff_availability_exception_log_management on public.staff_availability_exception_log for select to authenticated using ((select public.is_management()));

-- p_changes: [{ "date": "2027-01-05", "status": "available" | "open_close" | "unavailable" | "regular",
--              "start": "08:30", "end": "14:30", "note": "…" (leave the key out to keep the note),
--              "seen": the updated_at of the change on screen, or null when there wasn't one }]
-- "regular" removes that date's change. Either every date is saved or none is.
create or replace function public.staff_availability_save(p_staff uuid, p_changes jsonb, p_link boolean default false, p_review_weeks uuid[] default '{}')
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  c jsonb;
  v_date date;
  v_status text;
  v_start time;
  v_end time;
  v_note text;
  v_seen timestamptz;
  v_old staff_availability_exceptions;
  v_new staff_availability_exceptions;
  v_group uuid := case when p_link then gen_random_uuid() end;
  v_dates date[] := '{}';
  v_saved integer := 0;
  v_removed integer := 0;
  v_flagged integer := 0;
begin
  if not is_management() then raise exception 'not_allowed: only a manager or admin login can change availability'; end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) = 0 then raise exception 'availability_invalid: nothing to save'; end if;
  if jsonb_array_length(p_changes) > 200 then raise exception 'availability_invalid: too many dates at once'; end if;
  -- One save at a time for each person, so two screens can't interleave.
  perform 1 from staff where id = p_staff for update;
  if not found then raise exception 'availability_invalid: staff member not found'; end if;

  for c in select * from jsonb_array_elements(p_changes) loop
    v_date := (c->>'date')::date;
    v_status := c->>'status';
    if v_date is null or extract(isodow from v_date) not between 1 and 5 then raise exception 'availability_invalid: choose a date from Monday to Friday'; end if;
    if v_date = any (v_dates) then raise exception 'availability_invalid: the same date is listed twice'; end if;
    v_dates := v_dates || v_date;
    if v_status is null or v_status not in ('available', 'open_close', 'unavailable', 'regular') then raise exception 'availability_invalid: unknown availability'; end if;
    v_start := case when v_status = 'available' then nullif(c->>'start', '')::time end;
    v_end := case when v_status = 'available' then nullif(c->>'end', '')::time end;
    if v_status = 'available' and (v_start is null or v_end is null or v_end <= v_start) then raise exception 'availability_invalid: the finish time must be after the start time'; end if;
    v_seen := nullif(c->>'seen', '')::timestamptz;

    select * into v_old from staff_availability_exceptions where staff_id = p_staff and on_date = v_date for update;
    v_note := case when c ? 'note' then nullif(btrim(c->>'note'), '') else v_old.note end;
    if char_length(v_note) > 500 then raise exception 'availability_invalid: keep the note under 500 characters'; end if;

    -- Already exactly as asked (a double press, or the same change made elsewhere): nothing to do.
    if v_old.id is null and v_status = 'regular' then continue; end if;
    if v_old.id is not null and v_old.status = v_status and v_old.start_time is not distinct from v_start and v_old.end_time is not distinct from v_end and v_old.note is not distinct from v_note then
      continue;
    end if;
    -- Someone else changed this date after it was shown.
    if v_old.updated_at is distinct from v_seen then raise exception 'availability_changed: % was changed by someone else', v_date; end if;

    if v_status = 'regular' then
      delete from staff_availability_exceptions where id = v_old.id;
      insert into staff_availability_exception_log (exception_id, staff_id, on_date, action, before, after, changed_by)
      values (v_old.id, p_staff, v_date, 'removed', to_jsonb(v_old), null, auth.uid());
      v_removed := v_removed + 1;
    elsif v_old.id is not null then
      update staff_availability_exceptions
         set status = v_status, start_time = v_start, end_time = v_end, note = v_note, group_id = coalesce(v_group, group_id), updated_by = auth.uid(), updated_at = clock_timestamp()
       where id = v_old.id returning * into v_new;
      insert into staff_availability_exception_log (exception_id, staff_id, on_date, action, before, after, changed_by)
      values (v_new.id, p_staff, v_date, 'edited', to_jsonb(v_old), to_jsonb(v_new), auth.uid());
      v_saved := v_saved + 1;
    else
      insert into staff_availability_exceptions (staff_id, on_date, status, start_time, end_time, note, group_id, created_by, updated_by, updated_at)
      values (p_staff, v_date, v_status, v_start, v_end, v_note, v_group, auth.uid(), auth.uid(), clock_timestamp()) returning * into v_new;
      insert into staff_availability_exception_log (exception_id, staff_id, on_date, action, before, after, changed_by)
      values (v_new.id, p_staff, v_date, 'added', null, to_jsonb(v_new), auth.uid());
      v_saved := v_saved + 1;
    end if;
  end loop;

  if v_saved + v_removed > 0 and coalesce(array_length(p_review_weeks, 1), 0) > 0 then
    update roster_weeks w set needs_review = true, last_modified_at = now()
     where w.id = any (p_review_weeks) and w.status = 'approved'
       and exists (select 1 from roster_shifts s where s.week_id = w.id and s.staff_id = p_staff and s.shift_date = any (v_dates));
    get diagnostics v_flagged = row_count;
  end if;
  return jsonb_build_object('saved', v_saved, 'removed', v_removed, 'flagged_weeks', v_flagged);
end $$;

revoke all on function public.staff_availability_save(uuid, jsonb, boolean, uuid[]) from public, anon;
grant execute on function public.staff_availability_save(uuid, jsonb, boolean, uuid[]) to authenticated;
