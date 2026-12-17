-- 0139: Early rechecks.
-- Run after 0138.
--
-- A new kind of safety check, "early_recheck": the same steps as the
-- three-yearly recheck, done before the three years are up (decided
-- 17 Dec 2026). The next check is due three years from it, like any other.
-- It can be started as a checklist or recorded from paper.
-- Changes: the kinds allowed on safety_checks, safety_check_record and
-- safety_check_start (only their list of kinds). Nothing existing is changed.
-- Safe to run more than once.

alter table public.safety_checks drop constraint if exists safety_checks_kind_check;
alter table public.safety_checks add constraint safety_checks_kind_check check (kind in ('initial', 'periodic', 'early_recheck', 'overseas_convictions'));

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
  if p_kind not in ('initial', 'periodic', 'early_recheck', 'overseas_convictions') then raise exception 'safety_bad_kind'; end if;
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

create or replace function public.safety_check_start(p_staff_id uuid, p_kind text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_type text;
begin
  if not public.can_safety_check() then raise exception 'safety_not_authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.staff where id = p_staff_id) then raise exception 'safety_no_staff'; end if;
  if p_kind not in ('initial', 'periodic', 'early_recheck') then raise exception 'safety_bad_kind'; end if;
  if exists (select 1 from public.safety_checks where staff_id = p_staff_id and status = 'in_progress') then raise exception 'safety_already_in_progress'; end if;
  select coalesce((select worker_type from public.safety_check_people where staff_id = p_staff_id), 'core') into v_type;
  insert into public.safety_checks (staff_id, kind, source, status, worker_type, answers, created_by)
  values (p_staff_id, p_kind, 'questionnaire', 'in_progress', v_type, '{}'::jsonb, auth.uid())
  returning id into v_id;
  insert into public.safety_check_events (staff_id, check_id, action, note, actor) values (p_staff_id, v_id, 'started', p_kind, auth.uid());
  return v_id;
end $$;
