-- 0108: FamilyBoost quarterly statements: approved, numbered, sent and kept.
--
-- Run after 0107 (and 0099, which set up the scheduler). Safe to run more than once.
-- Running it creates no statement, sends nothing, and changes no invoice,
-- payment, balance or fee record.
--
-- familyboost_statements: one row per statement you approve.
--   • Approving (only possible once the quarter has ended) gives it a
--     statement number and keeps exactly what it says ("snapshot"): the
--     PDF is always made from that, so a sent statement never changes.
--   • One current statement per family per quarter. A correction is a new
--     version with its own number that replaces the old one (kept, marked
--     superseded). Nothing is ever deleted.
--   • Delivery is recorded on the row (scheduled time, when it was sent and
--     to whom, the email service's id, and any failure to retry), and each
--     email is also logged in Email history against the family.
--
-- It also updates the every-5-minutes scheduler from 0099 so it calls
-- Earlydesk when either a scheduled invoice or a scheduled FamilyBoost
-- statement is due. Same job, same address, same secret from Vault.

create table if not exists public.familyboost_statements (
  id uuid primary key default gen_random_uuid(),
  quarter_key text not null,
  quarter_start date not null,
  quarter_end date not null,
  bill_payer_id uuid not null references public.bill_payers (id) on delete restrict,
  statement_number text not null,
  version integer not null default 1,
  replaces uuid references public.familyboost_statements (id) on delete restrict,
  status text not null default 'approved',
  issued_date date not null,
  fees numeric(10, 2) not null,
  subsidies numeric(10, 2) not null,
  net_fees numeric(10, 2) not null,
  snapshot jsonb not null,
  approved_at timestamptz not null default now(),
  approved_by uuid references auth.users (id) on delete set null,
  scheduled_for timestamptz,
  scheduled_by uuid references auth.users (id) on delete set null,
  send_claimed_at timestamptz,
  send_attempts integer not null default 0,
  last_send_error text,
  last_send_attempt_at timestamptz,
  sent_at timestamptz,
  sent_to_email text,
  delivery_id text,
  superseded_at timestamptz,
  created_at timestamptz not null default now(),
  constraint familyboost_statements_number unique (statement_number),
  constraint familyboost_statements_quarter check (quarter_key ~ '^[0-9]{4}-Q[1-4]$' and quarter_start < quarter_end),
  constraint familyboost_statements_after_quarter check (issued_date > quarter_end),
  constraint familyboost_statements_status check (status in ('approved', 'sent', 'superseded')),
  constraint familyboost_statements_amounts check (fees >= 0 and subsidies >= 0 and net_fees >= 0 and net_fees = fees - subsidies),
  constraint familyboost_statements_sent check ((status = 'sent') = (sent_at is not null) or status = 'superseded'),
  constraint familyboost_statements_version check (version >= 1 and (version = 1) = (replaces is null))
);

-- One current statement per family per quarter.
create unique index if not exists familyboost_statements_current
  on public.familyboost_statements (quarter_key, bill_payer_id)
  where status <> 'superseded';

create index if not exists familyboost_statements_payer on public.familyboost_statements (bill_payer_id, quarter_key);
create index if not exists familyboost_statements_due on public.familyboost_statements (scheduled_for) where status = 'approved' and scheduled_for is not null;

-- What a statement says can't change after it's approved; only its delivery
-- details and status move on (approved → sent, or → superseded by a correction).
create or replace function public.familyboost_statements_guard()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if (new.quarter_key, new.quarter_start, new.quarter_end, new.bill_payer_id, new.statement_number, new.version, new.replaces, new.issued_date, new.fees, new.subsidies, new.net_fees, new.snapshot, new.approved_at, new.approved_by)
     is distinct from
     (old.quarter_key, old.quarter_start, old.quarter_end, old.bill_payer_id, old.statement_number, old.version, old.replaces, old.issued_date, old.fees, old.subsidies, old.net_fees, old.snapshot, old.approved_at, old.approved_by) then
    raise exception 'familyboost_statement_locked: an approved statement can''t be changed — issue a corrected version instead';
  end if;
  if old.status = 'sent' and new.status = 'approved' then
    raise exception 'familyboost_statement_sent: a sent statement stays sent';
  end if;
  if old.status = 'superseded' and new.status <> 'superseded' then
    raise exception 'familyboost_statement_superseded: a replaced statement stays replaced';
  end if;
  if old.sent_at is not null and new.sent_at is distinct from old.sent_at then
    raise exception 'familyboost_statement_sent: when it was sent can''t be changed';
  end if;
  return new;
end $$;

drop trigger if exists trg_familyboost_statements_guard on public.familyboost_statements;
create trigger trg_familyboost_statements_guard
  before update on public.familyboost_statements
  for each row execute function public.familyboost_statements_guard();

create or replace function public.familyboost_statements_no_delete()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  raise exception 'familyboost_statement_kept: statements are kept — they can''t be deleted';
end $$;

drop trigger if exists trg_familyboost_statements_no_delete on public.familyboost_statements;
create trigger trg_familyboost_statements_no_delete
  before delete on public.familyboost_statements
  for each row execute function public.familyboost_statements_no_delete();

-- A corrected statement: the old one is marked replaced and the new
-- version added in one step, so there's never a moment with none or two.
create or replace function public.familyboost_issue_correction(
  p_old uuid, p_number text, p_issued date, p_fees numeric, p_subsidies numeric, p_net numeric, p_snapshot jsonb, p_by uuid
)
returns uuid
language plpgsql
security invoker
set search_path to 'public'
as $$
declare
  o public.familyboost_statements%rowtype;
  new_id uuid;
begin
  select * into o from public.familyboost_statements where id = p_old for update;
  if not found then
    raise exception 'familyboost_statement_missing: statement not found';
  end if;
  if o.status = 'superseded' then
    raise exception 'familyboost_statement_superseded: this statement has already been replaced';
  end if;
  if o.status = 'approved' and o.send_claimed_at is not null and o.send_claimed_at > now() - interval '10 minutes' then
    raise exception 'familyboost_statement_sending: it''s being sent right now — try again in a minute';
  end if;
  update public.familyboost_statements set status = 'superseded', superseded_at = now(), scheduled_for = null where id = p_old;
  insert into public.familyboost_statements
    (quarter_key, quarter_start, quarter_end, bill_payer_id, statement_number, version, replaces, issued_date, fees, subsidies, net_fees, snapshot, approved_by)
  values
    (o.quarter_key, o.quarter_start, o.quarter_end, o.bill_payer_id, p_number, o.version + 1, p_old, p_issued, p_fees, p_subsidies, p_net, p_snapshot, p_by)
  returning id into new_id;
  return new_id;
end $$;

alter table public.familyboost_statements enable row level security;

drop policy if exists familyboost_statements_management on public.familyboost_statements;
create policy familyboost_statements_management on public.familyboost_statements
  for all
  using ((select public.is_management()))
  with check ((select public.is_management()));

-- The scheduler (0099), now also for scheduled FamilyBoost statements.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'earlydesk-send-scheduled-invoices';
    perform cron.schedule(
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
        where (
          exists (
            select 1 from public.invoices
             where status = 'draft'
               and approved_at is not null
               and scheduled_for <= now()
               and last_send_error is null
               and (send_claimed_at is null or send_claimed_at < now() - interval '10 minutes')
          )
          or exists (
            select 1 from public.familyboost_statements
             where status = 'approved'
               and scheduled_for <= now()
               and last_send_error is null
               and (send_claimed_at is null or send_claimed_at < now() - interval '10 minutes')
          )
        )
        and exists (select 1 from vault.decrypted_secrets where name = 'earlydesk_cron_secret');
      $job$
    );
  end if;
end $$;

-- Checks (read-only):
--   select count(*) from public.familyboost_statements;                      -- 0 straight after running
--   select jobname, schedule, active from cron.job where jobname = 'earlydesk-send-scheduled-invoices';
