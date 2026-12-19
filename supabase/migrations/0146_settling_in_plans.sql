-- 0146: Settling-in Plans.
--
-- What this adds
--   * child_settling_plans: one per child. Whether settling visits are free
--     (ticked by default), how long the plan runs, the first visit date, an
--     internal note, and what the family was last sent (so a change after a
--     welcome email can be flagged).
--   * child_settling_visits: one row per visit, with its own date, times,
--     status, a note for the family and a separate note for teachers. A
--     rescheduled visit keeps its old row (status "rescheduled") and points
--     the new one back at it. Arrival and departure times are kept apart
--     from the planned times, for the Attendance stage later.
--   * settling_plan_save(): saves a child's whole plan at once, refusing if
--     someone else changed it meanwhile. A visit taken out of the plan is
--     deleted if it was only ever planned; anything already confirmed,
--     attended or rescheduled is kept and marked cancelled instead.
--   * settling_plan_mark_sent(): notes what a family's welcome showed.
--   * Manager and admin logins read; changes only through the functions.
--
-- What it does not touch: bookings, the regular schedule, start dates, fee
-- agreements, fees, invoices, 20 Hours ECE, free weeks, discounts,
-- attendance, the roster, and the welcome emails already saved or sent.
-- Settling visits are kept entirely apart from all of those.
--
-- Safe to run twice.

create table if not exists public.child_settling_plans (
  child_id uuid primary key references public.children(id) on delete restrict,
  free_of_charge boolean not null default true,
  duration text not null default 'custom' check (duration in ('none', '1', '2', '3', '4', 'custom')),
  first_visit_date date,
  internal_note text check (internal_note is null or length(internal_note) <= 1000),
  -- What the family's welcome email showed, and when (for "changed since it was sent").
  sent_fingerprint text,
  sent_at timestamptz,
  sent_email_id uuid,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table if not exists public.child_settling_visits (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.children(id) on delete restrict,
  visit_date date not null,
  start_time time,
  end_time time,
  status text not null default 'planned' check (status in ('planned', 'confirmed', 'attended', 'cancelled', 'did_not_attend', 'rescheduled')),
  parent_note text check (parent_note is null or length(parent_note) <= 300),
  teacher_note text check (teacher_note is null or length(teacher_note) <= 500),
  rescheduled_from uuid references public.child_settling_visits(id) on delete restrict,
  -- What actually happened (Attendance, a later stage). Never the planned times.
  arrived_at time,
  left_at time,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint child_settling_visits_times check (start_time is null or end_time is null or end_time > start_time),
  constraint child_settling_visits_actual check (arrived_at is null or left_at is null or left_at > arrived_at)
);
-- One visit a day for a child (cancelled and rescheduled ones don't count).
create unique index if not exists child_settling_visits_one_a_day on public.child_settling_visits (child_id, visit_date) where status in ('planned', 'confirmed', 'attended', 'did_not_attend');
create index if not exists child_settling_visits_by_date on public.child_settling_visits (visit_date) where status in ('planned', 'confirmed', 'attended');

alter table public.child_settling_plans enable row level security;
alter table public.child_settling_visits enable row level security;
revoke all on public.child_settling_plans, public.child_settling_visits from public, anon, authenticated;
grant select on public.child_settling_plans, public.child_settling_visits to authenticated;
drop policy if exists child_settling_plans_read on public.child_settling_plans;
create policy child_settling_plans_read on public.child_settling_plans for select to authenticated using ((select public.is_management()));
drop policy if exists child_settling_visits_read on public.child_settling_visits;
create policy child_settling_visits_read on public.child_settling_visits for select to authenticated using ((select public.is_management()));

-- Saves a child's plan and every visit in it, in one go.
-- p_visits: [{"id": uuid|null, "date": "YYYY-MM-DD", "start": "HH:MM"|null, "end": "HH:MM"|null,
--             "status": "planned"|"confirmed"|"cancelled"|"rescheduled"|…, "parentNote": text, "teacherNote": text,
--             "rescheduledFrom": uuid|null}]
create or replace function public.settling_plan_save(
  p_child uuid, p_version integer, p_free boolean, p_duration text, p_first_visit date, p_internal_note text, p_visits jsonb
) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_version integer; v jsonb; v_ids uuid[] := '{}'; v_id uuid; v_from uuid; v_status text; v_new integer;
begin
  if not public.is_management() then raise exception 'settling_not_authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.children where id = p_child) then raise exception 'settling_no_child' using errcode = '22023'; end if;
  if p_duration is null or p_duration not in ('none', '1', '2', '3', '4', 'custom') then raise exception 'settling_bad_duration' using errcode = '22023'; end if;
  if p_visits is null or jsonb_typeof(p_visits) <> 'array' or jsonb_array_length(p_visits) > 150 then raise exception 'settling_bad_visits' using errcode = '22023'; end if;

  select version into v_version from public.child_settling_plans where child_id = p_child for update;
  if v_version is null then
    if p_version is not null then raise exception 'settling_changed_elsewhere' using errcode = '40001'; end if;
    insert into public.child_settling_plans (child_id, free_of_charge, duration, first_visit_date, internal_note, created_by, updated_by)
    values (p_child, coalesce(p_free, true), p_duration, p_first_visit, nullif(btrim(coalesce(p_internal_note, '')), ''), auth.uid(), auth.uid());
    v_new := 1;
  else
    if p_version is distinct from v_version then raise exception 'settling_changed_elsewhere' using errcode = '40001'; end if;
    update public.child_settling_plans
       set free_of_charge = coalesce(p_free, true), duration = p_duration, first_visit_date = p_first_visit,
           internal_note = nullif(btrim(coalesce(p_internal_note, '')), ''), version = version + 1, updated_at = now(), updated_by = auth.uid()
     where child_id = p_child returning version into v_new;
  end if;

  for v in select * from jsonb_array_elements(p_visits) loop
    v_status := coalesce(v->>'status', 'planned');
    if v_status not in ('planned', 'confirmed', 'attended', 'cancelled', 'did_not_attend', 'rescheduled') then raise exception 'settling_bad_status' using errcode = '22023'; end if;
    if (v->>'date') is null or (v->>'date') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'settling_bad_date' using errcode = '22023'; end if;
    v_from := nullif(v->>'rescheduledFrom', '')::uuid;
    if v_from is not null and not exists (select 1 from public.child_settling_visits where id = v_from and child_id = p_child) then raise exception 'settling_bad_visit' using errcode = '22023'; end if;
    v_id := nullif(v->>'id', '')::uuid;
    if v_id is not null then
      if not exists (select 1 from public.child_settling_visits where id = v_id and child_id = p_child) then raise exception 'settling_bad_visit' using errcode = '22023'; end if;
      update public.child_settling_visits
         set visit_date = (v->>'date')::date, start_time = nullif(v->>'start', '')::time, end_time = nullif(v->>'end', '')::time, status = v_status,
             parent_note = nullif(btrim(coalesce(v->>'parentNote', '')), ''), teacher_note = nullif(btrim(coalesce(v->>'teacherNote', '')), ''),
             rescheduled_from = coalesce(v_from, rescheduled_from), updated_at = now(), updated_by = auth.uid()
       where id = v_id
         and (visit_date, start_time, end_time, status, parent_note, teacher_note, rescheduled_from)
             is distinct from ((v->>'date')::date, nullif(v->>'start', '')::time, nullif(v->>'end', '')::time, v_status,
                               nullif(btrim(coalesce(v->>'parentNote', '')), ''), nullif(btrim(coalesce(v->>'teacherNote', '')), ''), coalesce(v_from, rescheduled_from));
    else
      insert into public.child_settling_visits (child_id, visit_date, start_time, end_time, status, parent_note, teacher_note, rescheduled_from, created_by, updated_by)
      values (p_child, (v->>'date')::date, nullif(v->>'start', '')::time, nullif(v->>'end', '')::time, v_status,
              nullif(btrim(coalesce(v->>'parentNote', '')), ''), nullif(btrim(coalesce(v->>'teacherNote', '')), ''), v_from, auth.uid(), auth.uid())
      returning id into v_id;
    end if;
    v_ids := v_ids || v_id;
  end loop;

  -- Visits left out of the plan: only-ever-planned ones go; anything else is kept, cancelled.
  update public.child_settling_visits set status = 'cancelled', updated_at = now(), updated_by = auth.uid()
   where child_id = p_child and not (id = any(v_ids)) and status in ('confirmed', 'attended', 'did_not_attend');
  delete from public.child_settling_visits c
   where c.child_id = p_child and not (c.id = any(v_ids)) and c.status = 'planned'
     and not exists (select 1 from public.child_settling_visits x where x.rescheduled_from = c.id);
  update public.child_settling_visits set status = 'cancelled', updated_at = now(), updated_by = auth.uid()
   where child_id = p_child and not (id = any(v_ids)) and status = 'planned';
  return v_new;
end $$;

-- What a family's welcome email showed for this child, at sending.
create or replace function public.settling_plan_mark_sent(p_child uuid, p_fingerprint text, p_email uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_management() then raise exception 'settling_not_authorised' using errcode = '42501'; end if;
  insert into public.child_settling_plans (child_id, created_by, updated_by, sent_fingerprint, sent_at, sent_email_id)
  values (p_child, auth.uid(), auth.uid(), left(p_fingerprint, 200), now(), p_email)
  on conflict (child_id) do update set sent_fingerprint = left(p_fingerprint, 200), sent_at = now(), sent_email_id = p_email;
  return true;
end $$;

revoke all on function public.settling_plan_save(uuid, integer, boolean, text, date, text, jsonb) from public, anon;
revoke all on function public.settling_plan_mark_sent(uuid, text, uuid) from public, anon;
grant execute on function public.settling_plan_save(uuid, integer, boolean, text, date, text, jsonb) to authenticated;
grant execute on function public.settling_plan_mark_sent(uuid, text, uuid) to authenticated;
