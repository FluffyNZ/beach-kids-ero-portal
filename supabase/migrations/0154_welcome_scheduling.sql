-- 0154: scheduled family welcomes (Email redesign, stage 4). Run after 0153.
--
-- A manager can approve a personalised welcome now and have it sent at a
-- chosen New Zealand time, instead of straight away. Nothing about how a
-- welcome is built, checked or delivered changes: the same one-copy-per-adult
-- records and protections from 0143 stay in force.
--
--   1. family_onboarding_emails gains:
--        scheduled_for / scheduled_by   when it goes, and who approved it
--        schedule_fingerprints          a fingerprint of each adult's copy
--                                       exactly as approved (by address).
--                                       Not the content: the copy is built
--                                       again at release and must match.
--        hold_reason / held_at          why a scheduled welcome was held
--                                       back (a contact, booking, permission
--                                       or the handbook changed) instead of
--                                       sent. It needs approving again.
--        release_claimed_at             when the scheduler took it.
--   2. family_onboarding_schedule: approve a draft (this exact version) for a
--      time 2 minutes to 60 days ahead. Never with a sign-in code: a code is
--      only ever sent straight away, to the adult it belongs to.
--   3. family_onboarding_unschedule: take it off the schedule (back to a
--      draft, approval cleared) -- only if it's still waiting at the time
--      the person was looking at. family_onboarding_reschedule moves the
--      time only, with the copies' fingerprints for the new day (the app
--      refuses a move that would change any copy).
--   4. For the scheduler only (service role, nobody signed in):
--        family_onboarding_release_claim  takes a due welcome (one run only)
--                                         and marks it approved, so 0143's
--                                         copy rules apply to what it sends.
--        family_onboarding_release_hold   puts it back to a draft with the
--                                         reason, before anything is sent.
--        family_onboarding_release_finish the same outcome rules as 0143's
--                                         family_onboarding_finish.
--      A claim, a cancel and a change of time all lock the row first, so
--      only one of them can win.
--   5. The once-a-minute job that calls the scheduler now also runs when a
--      welcome is due. Its address and secret are unchanged.
--
-- Nothing is scheduled, sent, changed or deleted by running this file.
-- Safe to run more than once.
--
-- Rollback (only while no welcome is scheduled):
--   drop function if exists public.family_onboarding_schedule(uuid, integer, timestamptz, jsonb, text);
--   drop function if exists public.family_onboarding_unschedule(uuid, timestamptz);
--   drop function if exists public.family_onboarding_reschedule(uuid, timestamptz, timestamptz, jsonb);
--   drop function if exists public.family_onboarding_release_claim(uuid);
--   drop function if exists public.family_onboarding_release_hold(uuid, text);
--   drop function if exists public.family_onboarding_release_finish(uuid);
--   and re-run 0110's job definition. The new columns can stay (unused).

alter table public.family_onboarding_emails add column if not exists scheduled_for timestamptz;
alter table public.family_onboarding_emails add column if not exists scheduled_by uuid;
alter table public.family_onboarding_emails add column if not exists schedule_fingerprints jsonb;
alter table public.family_onboarding_emails add column if not exists hold_reason text;
alter table public.family_onboarding_emails add column if not exists held_at timestamptz;
alter table public.family_onboarding_emails add column if not exists release_claimed_at timestamptz;

do $$ begin
  alter table public.family_onboarding_emails add constraint family_onboarding_scheduled_has_time
    check (status <> 'scheduled' or (scheduled_for is not null and schedule_fingerprints is not null and code_recipient is null));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.family_onboarding_emails add constraint family_onboarding_hold_reason_length
    check (hold_reason is null or length(hold_reason) <= 500);
exception when duplicate_object then null; end $$;

create index if not exists family_onboarding_due on public.family_onboarding_emails (scheduled_for) where status = 'scheduled';

-- 2. Approve and schedule.
create or replace function public.family_onboarding_schedule(p_id uuid, p_expected_version integer, p_at timestamptz, p_fingerprints jsonb, p_code_recipient text default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  e public.family_onboarding_emails;
  v_keys integer;
begin
  if not public.is_management() then raise exception 'onboarding_not_authorised' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p_code_recipient, '')), '') is not null then raise exception 'onboarding_code_not_scheduled'; end if;
  if p_at is null or p_at < now() + interval '2 minutes' or p_at > now() + interval '60 days' then raise exception 'onboarding_bad_time'; end if;
  if p_fingerprints is null or jsonb_typeof(p_fingerprints) <> 'object' then raise exception 'onboarding_changed_elsewhere'; end if;
  select * into e from public.family_onboarding_emails where id = p_id for update;
  if not found then raise exception 'onboarding_not_found'; end if;
  if e.step <> 'enrolment_confirmed' then raise exception 'onboarding_bad_step'; end if;
  if e.status <> 'draft' then raise exception 'onboarding_not_sendable'; end if;
  if p_expected_version is null or e.version <> p_expected_version then raise exception 'onboarding_changed_elsewhere'; end if;
  -- A fingerprint for exactly this welcome's recipients, no more, no fewer.
  select count(*) into v_keys from jsonb_array_elements(e.recipients) r where p_fingerprints ? lower(btrim(r->>'email'));
  if v_keys <> jsonb_array_length(e.recipients) or v_keys <> (select count(*) from jsonb_object_keys(p_fingerprints)) or v_keys = 0 then
    raise exception 'onboarding_changed_elsewhere';
  end if;
  update public.family_onboarding_emails
     set status = 'scheduled', scheduled_for = p_at, scheduled_by = auth.uid(), schedule_fingerprints = p_fingerprints,
         approved_at = now(), approved_by = auth.uid(), code_recipient = null, hold_reason = null, held_at = null, release_claimed_at = null,
         updated_at = now(), updated_by = auth.uid()
   where id = p_id;
  return e.version;
end $$;

-- 3. Off the schedule (Return to drafts / Cancel schedule & edit).
create or replace function public.family_onboarding_unschedule(p_id uuid, p_expected_for timestamptz)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  e public.family_onboarding_emails;
begin
  if not public.is_management() then raise exception 'onboarding_not_authorised' using errcode = '42501'; end if;
  select * into e from public.family_onboarding_emails where id = p_id for update;
  if not found then raise exception 'onboarding_not_found'; end if;
  if e.status = 'approved' or e.status = 'sent' then raise exception 'onboarding_already_sending'; end if;
  if e.status <> 'scheduled' or e.scheduled_for is distinct from p_expected_for then raise exception 'onboarding_changed_elsewhere'; end if;
  update public.family_onboarding_emails
     set status = 'draft', scheduled_for = null, scheduled_by = null, schedule_fingerprints = null, approved_at = null, approved_by = null,
         release_claimed_at = null, version = e.version + 1, updated_at = now(), updated_by = auth.uid()
   where id = p_id;
  return e.version + 1;
end $$;

-- Time only: the approved copies stay, with the fingerprints they have on the new day.
create or replace function public.family_onboarding_reschedule(p_id uuid, p_expected_for timestamptz, p_at timestamptz, p_fingerprints jsonb)
returns void
language plpgsql security definer set search_path = public as $$
declare
  e public.family_onboarding_emails;
begin
  if not public.is_management() then raise exception 'onboarding_not_authorised' using errcode = '42501'; end if;
  if p_at is null or p_at < now() + interval '2 minutes' or p_at > now() + interval '60 days' then raise exception 'onboarding_bad_time'; end if;
  select * into e from public.family_onboarding_emails where id = p_id for update;
  if not found then raise exception 'onboarding_not_found'; end if;
  if e.status = 'approved' or e.status = 'sent' then raise exception 'onboarding_already_sending'; end if;
  if e.status <> 'scheduled' or e.scheduled_for is distinct from p_expected_for then raise exception 'onboarding_changed_elsewhere'; end if;
  if p_fingerprints is distinct from e.schedule_fingerprints then raise exception 'onboarding_needs_review'; end if;
  update public.family_onboarding_emails set scheduled_for = p_at, updated_at = now(), updated_by = auth.uid() where id = p_id;
end $$;

-- 4. The scheduler (service role only).
create or replace function public.family_onboarding_release_claim(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  e public.family_onboarding_emails;
begin
  select * into e from public.family_onboarding_emails where id = p_id for update;
  if not found or e.status <> 'scheduled' or e.scheduled_for > now() then return null; end if;
  update public.family_onboarding_emails
     set status = 'approved', release_claimed_at = now(), approved_by = coalesce(e.scheduled_by, e.approved_by), updated_at = now()
   where id = p_id;
  return jsonb_build_object('id', e.id, 'version', e.version, 'scheduled_for', e.scheduled_for, 'scheduled_by', e.scheduled_by, 'fingerprints', e.schedule_fingerprints);
end $$;

-- Before anything is sent: back to a draft, with why. It needs approving again.
create or replace function public.family_onboarding_release_hold(p_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  e public.family_onboarding_emails;
begin
  select * into e from public.family_onboarding_emails where id = p_id for update;
  if not found then return; end if;
  if e.status <> 'approved' or e.release_claimed_at is null then return; end if;
  if exists (select 1 from public.email_messages m where m.onboarding_email_id = p_id and m.status in ('sent', 'sending')) then return; end if;
  update public.family_onboarding_emails
     set status = 'draft', hold_reason = left(btrim(coalesce(p_reason, 'Held for review.')), 500), held_at = now(),
         approved_at = null, approved_by = null, code_recipient = null, release_claimed_at = null, version = e.version + 1, updated_at = now()
   where id = p_id;
end $$;

-- After sending: the same outcome rules as family_onboarding_finish (0143).
create or replace function public.family_onboarding_release_finish(p_id uuid)
returns text
language plpgsql security definer set search_path = public as $$
declare
  e public.family_onboarding_emails;
  v_recipients integer;
  v_sent integer;
  v_live integer;
begin
  select * into e from public.family_onboarding_emails where id = p_id for update;
  if not found then return 'missing'; end if;
  if e.status <> 'approved' then return e.status; end if;
  select count(distinct lower(btrim(r->>'email'))) into v_recipients from jsonb_array_elements(e.recipients) r;
  select count(distinct lower(btrim(m.recipient_email))) filter (where m.status = 'sent'),
         count(*) filter (where m.status in ('sent', 'sending'))
    into v_sent, v_live
    from public.email_messages m where m.onboarding_email_id = p_id;
  if v_recipients > 0 and v_sent >= v_recipients then
    update public.family_onboarding_emails set status = 'sent', sent_at = now(), updated_at = now() where id = p_id;
    return 'sent';
  elsif v_live = 0 then
    update public.family_onboarding_emails
       set status = 'draft', approved_at = null, approved_by = null, code_recipient = null, release_claimed_at = null, held_at = now(),
           hold_reason = coalesce(hold_reason, 'Not sent at the scheduled time: the sending service refused every copy. Check and approve it again.'),
           version = e.version + 1, updated_at = now()
     where id = p_id;
    return 'draft';
  end if;
  return 'approved';
end $$;

-- Saving a held draft again clears why it was held (it has been looked at).
create or replace function public.family_onboarding_clear_hold() returns trigger
language plpgsql as $$
begin
  if new.status = 'draft' and old.status = 'draft' and new.version > old.version and old.hold_reason is not null then
    new.hold_reason := null;
    new.held_at := null;
  end if;
  return new;
end $$;
drop trigger if exists trg_family_onboarding_clear_hold on public.family_onboarding_emails;
create trigger trg_family_onboarding_clear_hold before update on public.family_onboarding_emails
  for each row execute function public.family_onboarding_clear_hold();

revoke all on function public.family_onboarding_schedule(uuid, integer, timestamptz, jsonb, text) from public, anon;
revoke all on function public.family_onboarding_unschedule(uuid, timestamptz) from public, anon;
revoke all on function public.family_onboarding_reschedule(uuid, timestamptz, timestamptz, jsonb) from public, anon;
revoke all on function public.family_onboarding_release_claim(uuid) from public, anon, authenticated;
revoke all on function public.family_onboarding_release_hold(uuid, text) from public, anon, authenticated;
revoke all on function public.family_onboarding_release_finish(uuid) from public, anon, authenticated;
revoke all on function public.family_onboarding_clear_hold() from public, anon, authenticated;
grant execute on function public.family_onboarding_schedule(uuid, integer, timestamptz, jsonb, text) to authenticated;
grant execute on function public.family_onboarding_unschedule(uuid, timestamptz) to authenticated;
grant execute on function public.family_onboarding_reschedule(uuid, timestamptz, timestamptz, jsonb) to authenticated;
grant execute on function public.family_onboarding_release_claim(uuid) to service_role;
grant execute on function public.family_onboarding_release_hold(uuid, text) to service_role;
grant execute on function public.family_onboarding_release_finish(uuid) to service_role;

-- 5. The once-a-minute job: as 0110, plus a welcome that's due (or one
-- whose release stopped part-way more than 10 minutes ago).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'earlydesk-send-scheduled-emails';
    perform cron.schedule(
      'earlydesk-send-scheduled-emails',
      '* * * * *',
      $job$
        select net.http_post(
          url := 'https://www.earlydesk.nz/api/cron/send-scheduled-emails',
          body := '{}'::jsonb,
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'earlydesk_cron_secret' limit 1)
          ),
          timeout_milliseconds := 60000
        )
        where (
          exists (
            select 1 from public.email_messages
             where status = 'draft'
               and scheduled_for <= now()
               and scheduled_content is not null
               and approved_at is not null
          )
          or exists (
            select 1 from public.email_messages
             where status = 'sending'
               and scheduled_for is not null
               and send_claimed_at < now() - interval '10 minutes'
          )
          or exists (
            select 1 from public.family_onboarding_emails
             where status = 'scheduled' and scheduled_for <= now()
          )
        )
        and exists (select 1 from vault.decrypted_secrets where name = 'earlydesk_cron_secret');
      $job$
    );
  end if;
end $$;

-- Check after running:
--   select count(*) from public.family_onboarding_emails where status = 'scheduled';  -- 0
--   select proname from pg_proc where proname like 'family_onboarding_%' order by 1;
