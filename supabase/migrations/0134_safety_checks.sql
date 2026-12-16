-- 0134: Staff safety checking, stage 1 — records, history and worker type.
--
-- What it adds (nothing existing is changed or deleted; uploaded documents
-- stay exactly as they are):
--   1. safety_checks: one row per safety check of a staff member. Stage 1
--      records checks already done on paper ("recorded"); stage 2 adds the
--      questionnaire. Kinds: initial, periodic (three-yearly) and
--      overseas_convictions (the one-off consideration for existing core
--      workers, due by 24 April 2027). A completed check can never be edited
--      or deleted: a correction is a new row that amends it, with a reason.
--   2. safety_check_people: whether each person is a core or non-core
--      children's worker (everyone is core unless marked otherwise, with a
--      reason).
--   3. safety_check_events: an append-only history of every change.
--   4. can_safety_check(): only active admin logins can see or change any of
--      it. Everything changes through the functions below.
-- Safe to run more than once.

create or replace function public.can_safety_check() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active and role::text = 'admin');
$$;
revoke all on function public.can_safety_check() from public, anon;
grant execute on function public.can_safety_check() to authenticated;

-- 1. Checks -------------------------------------------------------------------------

create table if not exists public.safety_checks (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete restrict,
  kind text not null check (kind in ('initial', 'periodic', 'overseas_convictions')),
  source text not null check (source in ('recorded', 'questionnaire')),
  status text not null default 'completed' check (status in ('in_progress', 'completed', 'abandoned')),
  worker_type text not null default 'core' check (worker_type in ('core', 'non_core')),
  completed_on date,
  completed_by_name text check (completed_by_name is null or length(completed_by_name) <= 120),
  completed_by uuid references public.profiles(id),
  -- Three years after completion for initial and periodic checks.
  next_due date,
  -- Overseas convictions: none_found, conviction_found (needs a core worker exemption), not_applicable (never lived overseas).
  outcome text check (outcome is null or outcome in ('none_found', 'conviction_found', 'not_applicable')),
  document_id uuid references public.staff_documents(id) on delete set null,
  answers jsonb not null default '{}'::jsonb,
  notes text check (notes is null or length(notes) <= 2000),
  amends_id uuid references public.safety_checks(id) on delete restrict,
  amendment_reason text check (amendment_reason is null or length(amendment_reason) <= 500),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  constraint safety_checks_completed check (status <> 'completed' or (completed_on is not null and completed_by_name is not null)),
  constraint safety_checks_due check (kind = 'overseas_convictions' or status <> 'completed' or next_due = (completed_on + interval '3 years')::date),
  constraint safety_checks_outcome check (kind <> 'overseas_convictions' or status <> 'completed' or outcome is not null),
  constraint safety_checks_amendment check ((amends_id is null) = (amendment_reason is null))
);
create index if not exists safety_checks_staff on public.safety_checks (staff_id, completed_on desc);
-- A check can be amended once; a later correction amends the amendment.
create unique index if not exists safety_checks_amended_once on public.safety_checks (amends_id) where amends_id is not null;

-- Completed checks are kept exactly as they are.
create or replace function public.safety_checks_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'safety_check_is_kept';
  end if;
  if old.status = 'completed' then
    raise exception 'safety_check_is_kept';
  end if;
  return new;
end $$;
drop trigger if exists safety_checks_keep on public.safety_checks;
create trigger safety_checks_keep before update or delete on public.safety_checks
  for each row execute function public.safety_checks_guard();

-- 2. Core or non-core -------------------------------------------------------------------

create table if not exists public.safety_check_people (
  staff_id uuid primary key references public.staff(id) on delete restrict,
  worker_type text not null check (worker_type in ('core', 'non_core')),
  reason text check (reason is null or length(reason) <= 500),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id),
  constraint safety_check_people_reason check (worker_type = 'core' or length(trim(coalesce(reason, ''))) > 0)
);

-- 3. History (append-only) -----------------------------------------------------------------

create table if not exists public.safety_check_events (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete restrict,
  check_id uuid references public.safety_checks(id) on delete restrict,
  action text not null check (action in ('recorded', 'started', 'saved', 'completed', 'abandoned', 'amended', 'worker_type')),
  note text,
  actor uuid references public.profiles(id),
  at timestamptz not null default clock_timestamp()
);
create index if not exists safety_check_events_staff on public.safety_check_events (staff_id, at);

create or replace function public.safety_check_events_guard() returns trigger language plpgsql as $$
begin
  raise exception 'safety_check_history_is_kept';
end $$;
drop trigger if exists safety_check_events_keep on public.safety_check_events;
create trigger safety_check_events_keep before update or delete on public.safety_check_events
  for each row execute function public.safety_check_events_guard();

-- 4. Changes (authorised logins only) ------------------------------------------------------

-- Record a check already done (on paper, or before Earlydesk). p_document_id
-- is the uploaded document it belongs to, if any (it must be this person's).
create or replace function public.safety_check_record(
  p_staff_id uuid, p_kind text, p_completed_on date, p_completed_by_name text,
  p_document_id uuid default null, p_outcome text default null, p_notes text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_type text;
  v_name text := nullif(trim(coalesce(p_completed_by_name, '')), '');
begin
  if not public.can_safety_check() then raise exception 'safety_not_authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.staff where id = p_staff_id) then raise exception 'safety_no_staff'; end if;
  if p_kind not in ('initial', 'periodic', 'overseas_convictions') then raise exception 'safety_bad_kind'; end if;
  if p_completed_on is null or p_completed_on > public.nz_today() or p_completed_on < date '2000-01-01' then raise exception 'safety_bad_date'; end if;
  if v_name is null then raise exception 'safety_name_required'; end if;
  if p_kind = 'overseas_convictions' and (p_outcome is null or p_outcome not in ('none_found', 'conviction_found', 'not_applicable')) then raise exception 'safety_outcome_required'; end if;
  if p_kind <> 'overseas_convictions' and p_outcome is not null then raise exception 'safety_bad_outcome'; end if;
  if p_document_id is not null and not exists (select 1 from public.staff_documents where id = p_document_id and staff_id = p_staff_id) then raise exception 'safety_bad_document'; end if;
  select coalesce((select worker_type from public.safety_check_people where staff_id = p_staff_id), 'core') into v_type;
  insert into public.safety_checks (staff_id, kind, source, status, worker_type, completed_on, completed_by_name, completed_by, next_due, outcome, document_id, notes, created_by)
  values (p_staff_id, p_kind, 'recorded', 'completed', v_type, p_completed_on, left(v_name, 120), auth.uid(),
          case when p_kind = 'overseas_convictions' then null else (p_completed_on + interval '3 years')::date end,
          p_outcome, p_document_id, nullif(left(trim(coalesce(p_notes, '')), 2000), ''), auth.uid())
  returning id into v_id;
  insert into public.safety_check_events (staff_id, check_id, action, note, actor) values (p_staff_id, v_id, 'recorded', p_kind, auth.uid());
  return v_id;
end $$;

-- Correct a completed check: a new completed row that amends it. The original
-- stays exactly as it was. Only the newest version can be amended.
create or replace function public.safety_check_amend(
  p_check_id uuid, p_reason text, p_completed_on date, p_completed_by_name text,
  p_document_id uuid default null, p_outcome text default null, p_notes text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c public.safety_checks;
  v_id uuid;
  v_name text := nullif(trim(coalesce(p_completed_by_name, '')), '');
begin
  if not public.can_safety_check() then raise exception 'safety_not_authorised' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'safety_reason_required'; end if;
  select * into c from public.safety_checks where id = p_check_id for update;
  if not found or c.status <> 'completed' then raise exception 'safety_not_completed'; end if;
  if exists (select 1 from public.safety_checks where amends_id = c.id) then raise exception 'safety_already_amended'; end if;
  if p_completed_on is null or p_completed_on > public.nz_today() or p_completed_on < date '2000-01-01' then raise exception 'safety_bad_date'; end if;
  if v_name is null then raise exception 'safety_name_required'; end if;
  if c.kind = 'overseas_convictions' and (p_outcome is null or p_outcome not in ('none_found', 'conviction_found', 'not_applicable')) then raise exception 'safety_outcome_required'; end if;
  if c.kind <> 'overseas_convictions' and p_outcome is not null then raise exception 'safety_bad_outcome'; end if;
  if p_document_id is not null and not exists (select 1 from public.staff_documents where id = p_document_id and staff_id = c.staff_id) then raise exception 'safety_bad_document'; end if;
  insert into public.safety_checks (staff_id, kind, source, status, worker_type, completed_on, completed_by_name, completed_by, next_due, outcome, document_id, answers, notes, amends_id, amendment_reason, version, created_by)
  values (c.staff_id, c.kind, c.source, 'completed', c.worker_type, p_completed_on, left(v_name, 120), auth.uid(),
          case when c.kind = 'overseas_convictions' then null else (p_completed_on + interval '3 years')::date end,
          p_outcome, p_document_id, c.answers, nullif(left(trim(coalesce(p_notes, '')), 2000), ''), c.id, left(trim(p_reason), 500), c.version + 1, auth.uid())
  returning id into v_id;
  insert into public.safety_check_events (staff_id, check_id, action, note, actor) values (c.staff_id, v_id, 'amended', left(trim(p_reason), 500), auth.uid());
  return v_id;
end $$;

create or replace function public.safety_worker_type_set(p_staff_id uuid, p_worker_type text, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_safety_check() then raise exception 'safety_not_authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.staff where id = p_staff_id) then raise exception 'safety_no_staff'; end if;
  if p_worker_type not in ('core', 'non_core') then raise exception 'safety_bad_worker_type'; end if;
  if p_worker_type = 'non_core' and length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'safety_reason_required'; end if;
  insert into public.safety_check_people (staff_id, worker_type, reason, updated_at, updated_by)
  values (p_staff_id, p_worker_type, nullif(trim(coalesce(p_reason, '')), ''), now(), auth.uid())
  on conflict (staff_id) do update set worker_type = excluded.worker_type, reason = excluded.reason, updated_at = now(), updated_by = auth.uid();
  insert into public.safety_check_events (staff_id, action, note, actor) values (p_staff_id, 'worker_type', p_worker_type || coalesce(': ' || nullif(trim(coalesce(p_reason, '')), ''), ''), auth.uid());
end $$;

revoke all on function public.safety_check_record(uuid, text, date, text, uuid, text, text) from public, anon;
revoke all on function public.safety_check_amend(uuid, text, date, text, uuid, text, text) from public, anon;
revoke all on function public.safety_worker_type_set(uuid, text, text) from public, anon;
grant execute on function public.safety_check_record(uuid, text, date, text, uuid, text, text) to authenticated;
grant execute on function public.safety_check_amend(uuid, text, date, text, uuid, text, text) to authenticated;
grant execute on function public.safety_worker_type_set(uuid, text, text) to authenticated;

-- 5. Who can read the records ----------------------------------------------------------------

alter table public.safety_checks enable row level security;
alter table public.safety_check_people enable row level security;
alter table public.safety_check_events enable row level security;
drop policy if exists safety_checks_authorised on public.safety_checks;
drop policy if exists safety_check_people_authorised on public.safety_check_people;
drop policy if exists safety_check_events_authorised on public.safety_check_events;
create policy safety_checks_authorised on public.safety_checks for select to authenticated using ((select public.can_safety_check()));
create policy safety_check_people_authorised on public.safety_check_people for select to authenticated using ((select public.can_safety_check()));
create policy safety_check_events_authorised on public.safety_check_events for select to authenticated using ((select public.can_safety_check()));
grant select on public.safety_checks, public.safety_check_people, public.safety_check_events to authenticated;
revoke insert, update, delete on public.safety_checks, public.safety_check_people, public.safety_check_events from anon, authenticated;
