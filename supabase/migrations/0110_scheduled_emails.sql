-- 0110: scheduled emails (quick emails, design emails, templates, staff and
-- birthday emails). Stage 1 of "Schedule send".
--
-- 1. email_messages gets what a scheduled send needs:
--    - scheduled_for / scheduled_by: when it goes, and who scheduled it;
--    - scheduled_content: each recipient's finished email (subject, message,
--      design, preview text) exactly as approved, personalised fields filled
--      in, so the scheduler sends what was approved and nothing else;
--    - send_claimed_at / send_attempts / last_send_attempt_at: the claim that
--      stops a send going twice.
--    A scheduled email is still status 'draft' until it's sent, like a
--    scheduled invoice.
-- 2. A guard: changing a scheduled email's wording, design, recipient or
--    attachments takes it off the schedule and clears its approval, so an
--    edited email always needs approving again. Earlydesk does this itself
--    too; the guard makes sure of it.
-- 3. A second scheduler job, every minute, that calls Earlydesk only when a
--    scheduled email is due (the same way as scheduled invoices, 0099). It
--    runs inside Supabase, so emails go out with nobody logged in and every
--    computer off. Its own call, so a big batch of invoices at 7am can't hold
--    emails up (or the other way round).
--
-- Nothing else changes: no email is scheduled, sent or edited by running
-- this. Invoices, statements and their scheduler are untouched.
-- Safe to run more than once.

alter table public.email_messages
  add column if not exists scheduled_for timestamptz,
  add column if not exists scheduled_by uuid,
  add column if not exists scheduled_content jsonb,
  add column if not exists send_claimed_at timestamptz,
  add column if not exists send_attempts integer not null default 0,
  add column if not exists last_send_attempt_at timestamptz;

comment on column public.email_messages.scheduled_for is 'When this approved email is sent automatically (null = not scheduled).';
comment on column public.email_messages.scheduled_content is 'The finished, personalised email exactly as approved for the scheduled send: {subject, body, design, preview_text}.';

create index if not exists email_messages_scheduled_due
  on public.email_messages (scheduled_for)
  where status = 'draft' and scheduled_for is not null;

-- 2. Editing a scheduled email takes it off the schedule.
create or replace function public.email_messages_unschedule_on_edit()
returns trigger
language plpgsql
as $$
begin
  if old.scheduled_for is not null
     and new.status in ('draft', 'failed')
     and new.scheduled_for is not distinct from old.scheduled_for
     and (
       new.subject is distinct from old.subject
       or new.body is distinct from old.body
       or new.design is distinct from old.design
       or new.preview_text is distinct from old.preview_text
       or new.recipient_email is distinct from old.recipient_email
       or new.attachments is distinct from old.attachments
     ) then
    new.scheduled_for := null;
    new.scheduled_by := null;
    new.scheduled_content := null;
    new.approved_at := null;
    new.approved_by := null;
    new.approved_hash := null;
  end if;
  return new;
end $$;

drop trigger if exists trg_email_messages_unschedule_on_edit on public.email_messages;
create trigger trg_email_messages_unschedule_on_edit
  before update on public.email_messages
  for each row execute function public.email_messages_unschedule_on_edit();

-- 3. The scheduler for emails.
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
          -- A send that stopped part-way (claimed over 10 minutes ago):
          -- picked up again; the sending service's idempotency key stops a
          -- second copy if the first actually went.
          or exists (
            select 1 from public.email_messages
             where status = 'sending'
               and scheduled_for is not null
               and send_claimed_at < now() - interval '10 minutes'
          )
        )
        and exists (select 1 from vault.decrypted_secrets where name = 'earlydesk_cron_secret');
      $job$
    );
  end if;
end $$;

-- Checks (read-only):
--   select count(*) from public.email_messages where scheduled_for is not null;   -- 0 straight after running
--   select jobname, schedule, active from cron.job where jobname like 'earlydesk-send-scheduled-%';
