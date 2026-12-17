-- 0138: Back-dated safety checklists.
-- Run after 0137.
--
-- A checklist's sign-off date can now be earlier than the day the checklist
-- was started, so a check done earlier can be recorded with its real date
-- (decided 17 Dec 2026). The same limits as a paper record apply: not in the
-- future and not before 2000. The next check is due three years from the
-- sign-off date, as before. When it was actually entered is still kept:
-- safety_check_events.at and safety_checks.updated_at, and the PDF says so.
-- Only safety_check_complete changes; its other rules are unchanged.
-- Nothing existing is changed. Safe to run more than once.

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
  if p_completed_on is null or p_completed_on > public.nz_today() or p_completed_on < date '2000-01-01' then raise exception 'safety_bad_date'; end if;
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
