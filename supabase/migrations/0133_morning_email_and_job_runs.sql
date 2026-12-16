-- 0133: the morning email, and run history for every scheduled job.
--
-- 1. scheduled_job_runs only accepted the Tuesday drafts job, so the
--    every-5-minutes invoice sender's runs have been refused since 0099
--    (it logs "couldn't record this run" and carries on). This lets it, and
--    the new morning email, record runs. Existing rows are untouched.
-- 2. morning_email_recipients: who has turned the morning email on. Each
--    admin login turns it on or off for themselves only.
-- 3. The scheduler: calls /api/cron/morning-email at 17:00, 18:00 and
--    19:00 UTC. The route sends only on the call that lands at 7am NZ on a
--    weekday (6pm UTC in daylight time, 7pm UTC in standard time), once a
--    day, and only if someone has turned it on. Nothing is sent until an
--    admin turns it on in Settings.
--
-- Nothing else changes: no existing record, invoice, fee, balance or Xero
-- connection is touched.

-- 1. Run history for every scheduled job ------------------------------------
alter table public.scheduled_job_runs drop constraint if exists scheduled_job_runs_job_check;
alter table public.scheduled_job_runs
  add constraint scheduled_job_runs_job_check
  check (job in ('weekly-invoices', 'send-scheduled-invoices', 'morning-email'));

-- 2. Who gets the morning email -------------------------------------------
create table if not exists public.morning_email_recipients (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.morning_email_recipients enable row level security;

-- Your own row only, and only as an active admin login.
drop policy if exists morning_email_recipients_own_select on public.morning_email_recipients;
create policy morning_email_recipients_own_select on public.morning_email_recipients
  for select to authenticated
  using (profile_id = (select auth.uid()));

drop policy if exists morning_email_recipients_own_insert on public.morning_email_recipients;
create policy morning_email_recipients_own_insert on public.morning_email_recipients
  for insert to authenticated
  with check (
    profile_id = (select auth.uid())
    and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active and p.role::text = 'admin')
  );

drop policy if exists morning_email_recipients_own_delete on public.morning_email_recipients;
create policy morning_email_recipients_own_delete on public.morning_email_recipients
  for delete to authenticated
  using (profile_id = (select auth.uid()));

revoke all on public.morning_email_recipients from anon;
grant select, insert, delete on public.morning_email_recipients to authenticated;

-- 3. The scheduler ------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'earlydesk-morning-email';
    perform cron.schedule(
      'earlydesk-morning-email',
      '0 17,18,19 * * *',
      $job$
        select net.http_post(
          url := 'https://www.earlydesk.nz/api/cron/morning-email',
          body := '{}'::jsonb,
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'earlydesk_cron_secret' limit 1)
          ),
          timeout_milliseconds := 60000
        )
        where exists (select 1 from public.morning_email_recipients)
          and exists (select 1 from vault.decrypted_secrets where name = 'earlydesk_cron_secret');
      $job$
    );
  end if;
end $$;

-- Checks (read-only):
--   select pg_get_constraintdef(oid) from pg_constraint where conname = 'scheduled_job_runs_job_check';
--   select count(*) from public.morning_email_recipients;   -- 0 straight after running
--   select jobname, schedule, active from cron.job where jobname = 'earlydesk-morning-email';
