-- 0135: Staff safety checking, stage 2 — the checklists.
-- Run after 0134.
--
-- Lets a safety check be done in Earlydesk: start an initial or three-yearly
-- check, save the checklist as a draft as often as needed, then complete it
-- with a decision, a signature and the generated PDF (saved under the
-- person's Safety Checking documents). Nothing existing is changed.
--
--   * safety_checks gains `decision` (suitable / suitable_conditions /
--     not_suitable). Checks recorded from paper before this leave it empty.
--   * One check in progress per person at a time.
--   * safety_check_start / safety_check_save / safety_check_complete /
--     safety_check_abandon: admin logins only (can_safety_check()).
--   * A completed check still can't be edited or deleted (0134's guard);
--     correcting one keeps its decision (safety_check_amend, updated).
-- Safe to run more than once.

alter table public.safety_checks add column if not exists decision text;
alter table public.safety_checks drop constraint if exists safety_checks_decision;
alter table public.safety_checks add constraint safety_checks_decision
  check (decision is null or decision in ('suitable', 'suitable_conditions', 'not_suitable'));
-- A checklist completed in Earlydesk always has a decision.
alter table public.safety_checks drop constraint if exists safety_checks_questionnaire_decision;
alter table public.safety_checks add constraint safety_checks_questionnaire_decision
  check (source <> 'questionnaire' or status <> 'completed' or decision is not null);

create unique index if not exists safety_checks_one_in_progress on public.safety_checks (staff_id) where status = 'in_progress';

create or replace function public.safety_check_start(p_staff_id uuid, p_kind text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_type text;
begin
  if not public.can_safety_check() then raise exception 'safety_not_authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.staff where id = p_staff_id) then raise exception 'safety_no_staff'; end if;
  if p_kind not in ('initial', 'periodic') then raise exception 'safety_bad_kind'; end if;
  if exists (select 1 from public.safety_checks where staff_id = p_staff_id and status = 'in_progress') then raise exception 'safety_already_in_progress'; end if;
  select coalesce((select worker_type from public.safety_check_people where staff_id = p_staff_id), 'core') into v_type;
  insert into public.safety_checks (staff_id, kind, source, status, worker_type, answers, created_by)
  values (p_staff_id, p_kind, 'questionnaire', 'in_progress', v_type, '{}'::jsonb, auth.uid())
  returning id into v_id;
  insert into public.safety_check_events (staff_id, check_id, action, note, actor) values (p_staff_id, v_id, 'started', p_kind, auth.uid());
  return v_id;
end $$;

-- Save the checklist so far. p_expected_version stops two tabs overwriting each other.
create or replace function public.safety_check_save(p_check_id uuid, p_answers jsonb, p_expected_version integer) returns integer
language plpgsql security definer set search_path = public as $$
declare
  c public.safety_checks;
begin
  if not public.can_safety_check() then raise exception 'safety_not_authorised' using errcode = '42501'; end if;
  select * into c from public.safety_checks where id = p_check_id for update;
  if not found or c.status <> 'in_progress' then raise exception 'safety_not_in_progress'; end if;
  if p_expected_version is not null and c.version <> p_expected_version then raise exception 'safety_changed_elsewhere'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or length(p_answers::text) > 400000 then raise exception 'safety_bad_answers'; end if;
  update public.safety_checks set answers = p_answers, version = c.version + 1, updated_at = now() where id = c.id;
  return c.version + 1;
end $$;

-- Complete: the decision, who signed, the date, and the PDF document saved
-- under Safety Checking. Earlydesk checks every step is answered before it
-- calls this; the database makes sure the record itself is whole.
create or replace function public.safety_check_complete(
  p_check_id uuid, p_answers jsonb, p_completed_on date, p_completed_by_name text,
  p_decision text, p_outcome text, p_document_id uuid
) returns date
language plpgsql security definer set search_path = public as $$
declare
  c public.safety_checks;
  v_name text := nullif(trim(coalesce(p_completed_by_name, '')), '');
  v_due date;
begin
  if not public.can_safety_check() then raise exception 'safety_not_authorised' using errcode = '42501'; end if;
  select * into c from public.safety_checks where id = p_check_id for update;
  if not found or c.status <> 'in_progress' then raise exception 'safety_not_in_progress'; end if;
  if p_completed_on is null or p_completed_on > public.nz_today() or p_completed_on < c.created_at::date - 1 then raise exception 'safety_bad_date'; end if;
  if v_name is null then raise exception 'safety_name_required'; end if;
  if p_decision is null or p_decision not in ('suitable', 'suitable_conditions', 'not_suitable') then raise exception 'safety_decision_required'; end if;
  if p_outcome is not null and p_outcome not in ('none_found', 'conviction_found', 'not_applicable') then raise exception 'safety_bad_outcome'; end if;
  if p_document_id is not null and not exists (select 1 from public.staff_documents where id = p_document_id and staff_id = c.staff_id and category = 'safety_check') then raise exception 'safety_bad_document'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then raise exception 'safety_bad_answers'; end if;
  v_due := (p_completed_on + interval '3 years')::date;
  update public.safety_checks
     set status = 'completed', answers = p_answers, completed_on = p_completed_on, completed_by_name = left(v_name, 120),
         completed_by = auth.uid(), next_due = v_due, decision = p_decision, outcome = p_outcome, document_id = p_document_id,
         version = c.version + 1, updated_at = now()
   where id = c.id;
  insert into public.safety_check_events (staff_id, check_id, action, note, actor) values (c.staff_id, c.id, 'completed', p_decision, auth.uid());
  return v_due;
end $$;

create or replace function public.safety_check_abandon(p_check_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  c public.safety_checks;
begin
  if not public.can_safety_check() then raise exception 'safety_not_authorised' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'safety_reason_required'; end if;
  select * into c from public.safety_checks where id = p_check_id for update;
  if not found or c.status <> 'in_progress' then raise exception 'safety_not_in_progress'; end if;
  update public.safety_checks set status = 'abandoned', notes = left(trim(p_reason), 2000), updated_at = now() where id = c.id;
  insert into public.safety_check_events (staff_id, check_id, action, note, actor) values (c.staff_id, c.id, 'abandoned', left(trim(p_reason), 500), auth.uid());
end $$;

-- Abandoned drafts are kept too (0134's guard covers completed rows only).
create or replace function public.safety_checks_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'safety_check_is_kept';
  end if;
  if old.status in ('completed', 'abandoned') then
    raise exception 'safety_check_is_kept';
  end if;
  return new;
end $$;

-- Correcting a completed checklist (0134's safety_check_amend) keeps its
-- decision and overseas answer: a correction fixes the date, name, document
-- or notes. A different decision needs a new check.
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
  insert into public.safety_checks (staff_id, kind, source, status, worker_type, completed_on, completed_by_name, completed_by, next_due, outcome, decision, document_id, answers, notes, amends_id, amendment_reason, version, created_by)
  values (c.staff_id, c.kind, c.source, 'completed', c.worker_type, p_completed_on, left(v_name, 120), auth.uid(),
          case when c.kind = 'overseas_convictions' then null else (p_completed_on + interval '3 years')::date end,
          case when c.kind = 'overseas_convictions' then p_outcome else c.outcome end, c.decision,
          p_document_id, c.answers, nullif(left(trim(coalesce(p_notes, '')), 2000), ''), c.id, left(trim(p_reason), 500), c.version + 1, auth.uid())
  returning id into v_id;
  insert into public.safety_check_events (staff_id, check_id, action, note, actor) values (c.staff_id, v_id, 'amended', left(trim(p_reason), 500), auth.uid());
  return v_id;
end $$;
revoke all on function public.safety_check_amend(uuid, text, date, text, uuid, text, text) from public, anon;
grant execute on function public.safety_check_amend(uuid, text, date, text, uuid, text, text) to authenticated;

revoke all on function public.safety_check_start(uuid, text) from public, anon;
revoke all on function public.safety_check_save(uuid, jsonb, integer) from public, anon;
revoke all on function public.safety_check_complete(uuid, jsonb, date, text, text, text, uuid) from public, anon;
revoke all on function public.safety_check_abandon(uuid, text) from public, anon;
grant execute on function public.safety_check_start(uuid, text) to authenticated;
grant execute on function public.safety_check_save(uuid, jsonb, integer) to authenticated;
grant execute on function public.safety_check_complete(uuid, jsonb, date, text, text, text, uuid) to authenticated;
grant execute on function public.safety_check_abandon(uuid, text) to authenticated;
