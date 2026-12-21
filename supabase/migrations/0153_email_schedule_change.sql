-- 0153: change or cancel a scheduled email in one step (Email redesign, stage 1).
--
-- Until now "Cancel schedule" and "Change time" updated each copy of a
-- scheduled email separately. If the scheduler started sending at the same
-- moment, some copies could be taken off the schedule while others went.
--
-- email_schedule_change() locks every copy of the email first, checks that
-- all of them are still waiting at the time the person was looking at, and
-- only then cancels or moves them all together. If any copy has started
-- sending, has been sent, or the time changed elsewhere, nothing changes and
-- the reason is returned. The scheduler's own claim waits for the lock and
-- then finds nothing to send.
--
-- Runs as the signed-in person (security invoker), so the existing row
-- security on email_messages still decides who can touch which emails.
-- Nothing is scheduled, sent, edited or deleted by running this file.
--
-- Rollback: drop function if exists public.email_schedule_change(uuid[], timestamptz, text, timestamptz);
-- (The app falls back to the previous, copy-by-copy behaviour.)

create or replace function public.email_schedule_change(
  p_ids uuid[],
  p_expected_for timestamptz,
  p_action text,
  p_new_for timestamptz default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_want int := coalesce(array_length(p_ids, 1), 0);
  v_total int;
  v_waiting int;
  v_busy int;
  v_done int;
begin
  if p_action not in ('cancel', 'reschedule') then
    raise exception 'email_schedule_bad_action';
  end if;
  if v_want = 0 or v_want > 500 then
    return jsonb_build_object('ok', false, 'reason', 'missing');
  end if;
  if p_action = 'reschedule' and (
       p_new_for is null
       or p_new_for < now() + interval '2 minutes'
       or p_new_for > now() + interval '60 days'
     ) then
    return jsonb_build_object('ok', false, 'reason', 'bad_time');
  end if;

  -- Every copy, locked in a fixed order (no deadlock with another tab).
  perform 1 from public.email_messages where id = any(p_ids) order by id for update;

  select count(*),
         count(*) filter (where status = 'draft' and scheduled_for = p_expected_for and scheduled_content is not null),
         count(*) filter (where status = 'sending'),
         count(*) filter (where status = 'sent')
    into v_total, v_waiting, v_busy, v_done
    from public.email_messages
   where id = any(p_ids);

  if v_total <> v_want then
    return jsonb_build_object('ok', false, 'reason', 'missing');
  end if;
  if v_busy > 0 or v_done > 0 then
    return jsonb_build_object('ok', false, 'reason', 'sending', 'sending', v_busy, 'sent', v_done);
  end if;
  if v_waiting <> v_total then
    return jsonb_build_object('ok', false, 'reason', 'changed');
  end if;

  if p_action = 'cancel' then
    -- A quick email's approval was only for the schedule; a design email
    -- stays approved until it's changed (as before).
    update public.email_messages
       set scheduled_for = null,
           scheduled_by = null,
           scheduled_content = null,
           send_claimed_at = null,
           approved_at = case when design is null then null else approved_at end,
           approved_by = case when design is null then null else approved_by end,
           approved_hash = case when design is null then null else approved_hash end
     where id = any(p_ids);
  else
    -- Time only: the approved content stays exactly as it was.
    update public.email_messages
       set scheduled_for = p_new_for,
           send_claimed_at = null
     where id = any(p_ids);
  end if;

  return jsonb_build_object('ok', true, 'count', v_total, 'at', case when p_action = 'reschedule' then p_new_for else null end);
end $$;

revoke all on function public.email_schedule_change(uuid[], timestamptz, text, timestamptz) from public, anon;
grant execute on function public.email_schedule_change(uuid[], timestamptz, text, timestamptz) to authenticated;

-- Check after running:
--   select proname from pg_proc where proname = 'email_schedule_change';   -- one row
--   select count(*) from public.email_messages where scheduled_for is not null;  -- unchanged
