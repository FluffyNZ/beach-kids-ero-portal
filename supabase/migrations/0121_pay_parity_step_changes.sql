-- 0121: Pay parity (stage 3) — recording a step change.
--
-- When a teacher has reached the hours for their next step and an admin has
-- confirmed their Teaching Council standards assessment, the admin records
-- the step change. One transaction:
--   - keeps the record of it (pay_parity_step_changes): from and to step,
--     the pay period the hours were reached in, the day the hours were
--     completed (when it matters) and the record it comes from, when and
--     how the standards were confirmed, the date the teacher became
--     eligible, the date the new step applies from (the eligibility date,
--     or later only with the agreement term that says so), and the hours
--     carried over;
--
-- Eligibility (Ministry of Education): a teacher moves up a step when they
-- have BOTH completed 2,080 hours AND been assessed as meeting the Teaching
-- Council standards — so on the later of the two dates. Smartly reports
-- weekly totals, so when the standards were met on or before the end of
-- the pay period the hours were reached in, the day the hours were
-- completed must be entered (within that pay period) with its evidence.
--   - replaces the teacher's approved starting figure with a new one at the
--     new step (the old one is kept, marked replaced);
--   - updates the "Pay parity step" shown on their Qualifications tab.
--
-- Nothing changes anyone's pay rate, in Earlydesk or Smartly, and nothing
-- is sent. Step changes can't be edited or deleted; a mistake is put right
-- by approving a corrected starting figure. Admin logins only (the same
-- people who see pay rates). Safe to run more than once.

-- A starting figure can now come from a recorded step change.
alter table public.pay_parity_balances drop constraint if exists pay_parity_balances_source_check;
alter table public.pay_parity_balances add constraint pay_parity_balances_source_check
  check (source in ('signed_confirmation', 'pay_parity_agreement', 'employment_agreement', 'payroll', 'manual', 'step_change'));

create table if not exists public.pay_parity_step_changes (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id) on delete cascade,
  from_step integer not null check (from_step between 1 and 10),
  to_step integer not null check (to_step = from_step + 1),
  hours_reached_period_end date not null,
  standards_confirmed_on date not null,
  standards_evidence text not null check (char_length(btrim(standards_evidence)) between 1 and 500),
  hours_completed_on date,
  hours_completed_evidence text check (char_length(hours_completed_evidence) <= 500),
  eligible_from date not null,
  effective_from date not null,
  agreement_note text check (char_length(agreement_note) <= 500),
  carry_over_hours numeric(8, 2) not null default 0 check (carry_over_hours >= 0),
  balance_id uuid references public.pay_parity_balances (id) on delete set null,
  notes text check (char_length(notes) <= 500),
  recorded_at timestamptz not null default now(),
  recorded_by uuid references auth.users (id) on delete set null,
  constraint pay_parity_step_changes_effective check (effective_from >= eligible_from),
  constraint pay_parity_step_changes_agreement check (effective_from = eligible_from or char_length(btrim(coalesce(agreement_note, ''))) > 0)
);

create index if not exists pay_parity_step_changes_staff on public.pay_parity_step_changes (staff_id, recorded_at);

alter table public.pay_parity_step_changes enable row level security;
drop policy if exists pay_parity_step_changes_read on public.pay_parity_step_changes;
drop policy if exists pay_parity_step_changes_add on public.pay_parity_step_changes;
create policy pay_parity_step_changes_read on public.pay_parity_step_changes for select to authenticated using ((select public.is_fees_approver()));
create policy pay_parity_step_changes_add on public.pay_parity_step_changes for insert to authenticated with check ((select public.is_fees_approver()));
revoke all on public.pay_parity_step_changes from anon;
revoke update, delete on public.pay_parity_step_changes from authenticated;
grant select, insert on public.pay_parity_step_changes to authenticated;

-- Records a step change in one go. Runs as the signed-in person, so the
-- tables' admin-only rules apply as well as the checks below.
drop function if exists public.record_pay_parity_step(uuid, uuid, integer, date, date, text, date, numeric, text);
create or replace function public.record_pay_parity_step(
  p_staff uuid,
  p_balance uuid,
  p_to_step integer,
  p_reached date,
  p_confirmed_on date,
  p_evidence text,
  p_hours_completed_on date,
  p_hours_evidence text,
  p_effective date,
  p_agreement_note text,
  p_carry numeric,
  p_notes text
) returns uuid
language plpgsql
security invoker
set search_path to 'public'
as $$
declare
  cur record;
  new_balance uuid;
  change_id uuid;
  eligible date;
begin
  if not public.is_fees_approver() then
    raise exception 'not_allowed';
  end if;
  select * into cur from public.pay_parity_balances
   where staff_id = p_staff and status = 'approved' and superseded_at is null
   for update;
  if cur.id is null or cur.id <> p_balance then
    raise exception 'changed: the starting figure';
  end if;
  if p_to_step <> cur.step + 1 then
    raise exception 'changed: the step';
  end if;
  if p_reached <= cur.as_at or p_reached > current_date + 1 then
    raise exception 'bad: the pay period the hours were reached in';
  end if;
  if p_confirmed_on is null or p_confirmed_on > current_date + 1 then
    raise exception 'bad: the standards date';
  end if;
  -- Both conditions met: the later of the two dates.
  if p_confirmed_on > p_reached then
    eligible := p_confirmed_on;
  else
    if p_hours_completed_on is null or p_hours_completed_on < p_reached - 6 or p_hours_completed_on > p_reached
       or char_length(btrim(coalesce(p_hours_evidence, ''))) = 0 then
      raise exception 'bad: the day the hours were completed';
    end if;
    eligible := greatest(p_hours_completed_on, p_confirmed_on);
  end if;
  if p_effective is null or p_effective < eligible then
    raise exception 'bad: the step can''t apply before they were eligible';
  end if;
  if p_effective > eligible and char_length(btrim(coalesce(p_agreement_note, ''))) = 0 then
    raise exception 'bad: a later date needs the agreement term';
  end if;
  if p_carry < 0 or p_carry > 2080 then
    raise exception 'bad: the hours carried over';
  end if;

  update public.pay_parity_balances set superseded_at = now() where id = cur.id;
  insert into public.pay_parity_balances (staff_id, step, on_step_since, hours_towards_next, as_at, count_part_week, source, evidence, status, approved_at, approved_by, created_by)
  values (p_staff, p_to_step, p_effective, round(p_carry, 2), p_reached, false, 'step_change',
          left('Step ' || p_to_step || ': standards confirmed ' || to_char(p_confirmed_on, 'DD Mon YYYY') || ' — ' || btrim(p_evidence), 500),
          'approved', now(), auth.uid(), auth.uid())
  returning id into new_balance;
  insert into public.pay_parity_step_changes (staff_id, from_step, to_step, hours_reached_period_end, standards_confirmed_on, standards_evidence, hours_completed_on, hours_completed_evidence, eligible_from, effective_from, agreement_note, carry_over_hours, balance_id, notes, recorded_by)
  values (p_staff, cur.step, p_to_step, p_reached, p_confirmed_on, btrim(p_evidence),
          case when p_confirmed_on > p_reached then null else p_hours_completed_on end,
          case when p_confirmed_on > p_reached then null else nullif(btrim(coalesce(p_hours_evidence, '')), '') end,
          eligible, p_effective, nullif(btrim(coalesce(p_agreement_note, '')), ''), round(p_carry, 2), new_balance, nullif(btrim(coalesce(p_notes, '')), ''), auth.uid())
  returning id into change_id;
  update public.staff_qualifications set pay_parity_step = 'Step ' || p_to_step, updated_at = now() where staff_id = p_staff;
  return change_id;
end $$;

revoke all on function public.record_pay_parity_step(uuid, uuid, integer, date, date, text, date, text, date, text, numeric, text) from public, anon;
grant execute on function public.record_pay_parity_step(uuid, uuid, integer, date, date, text, date, text, date, text, numeric, text) to authenticated;
