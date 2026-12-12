-- 0099: The scheduler that sends scheduled invoices, even when nobody is
-- logged in. Run 0098 first.
--
-- Every 5 minutes the database checks for approved invoices whose send
-- time has passed. Only when there is one does it call Earlydesk's
-- /api/cron/send-scheduled-invoices, which sends each one once (and marks
-- any the email service refuses as Failed, for you to retry).
--
-- BEFORE running this file, store the CRON_SECRET (the same value that's
-- set in Vercel → Settings → Environment Variables) in Supabase Vault. Do
-- this yourself in the SQL Editor — don't paste the secret anywhere else:
--
--   select vault.create_secret('PASTE-THE-CRON_SECRET-VALUE-HERE', 'earlydesk_cron_secret',
--     'Bearer secret Earlydesk checks on /api/cron routes');
--
-- (To change it later: select vault.update_secret(
--    (select id from vault.secrets where name = 'earlydesk_cron_secret'), 'NEW-VALUE');)
--
-- To stop the scheduler at any time:
--   select cron.unschedule('earlydesk-send-scheduled-invoices');

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Replace any earlier copy of the job.
select cron.unschedule(jobid) from cron.job where jobname = 'earlydesk-send-scheduled-invoices';

select cron.schedule(
  'earlydesk-send-scheduled-invoices',
  '*/5 * * * *',
  $job$
    select net.http_post(
      url := 'https://www.earlydesk.nz/api/cron/send-scheduled-invoices',
      body := '{}'::jsonb,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'earlydesk_cron_secret' limit 1)
      ),
      timeout_milliseconds := 60000
    )
    where exists (
      select 1 from public.invoices
       where status = 'draft'
         and approved_at is not null
         and scheduled_for <= now()
         and last_send_error is null
         and (send_claimed_at is null or send_claimed_at < now() - interval '10 minutes')
    )
    and exists (select 1 from vault.decrypted_secrets where name = 'earlydesk_cron_secret');
  $job$
);

-- Checks:
--   select jobname, schedule, active from cron.job where jobname = 'earlydesk-send-scheduled-invoices';
--   -- after a scheduled time has passed (status 200 = Earlydesk answered):
--   select status_code, created from net._http_response order by created desc limit 5;
