-- 0103: Family billing & payment settings, child's-name bank references,
-- and the account summary saved with each invoice when it's sent.
--
-- Run 0098 to 0102 first. Safe to run more than once. It changes no invoice
-- amount, payment, match, fee or balance, and nothing is sent by running it.
--
--   family_billing_preferences — one row per family account (only once
--     someone saves the family's Billing & payment settings): how they
--     pay, the amount and day expected, whether invoices are emailed,
--     statement frequency, FamilyBoost statements and overdue reminders.
--     A family with no row keeps today's behaviour (every invoice emailed).
--
--   bill_payers.bank_reference — the reference families put on a bank
--     transfer: a child's first name, at most 12 characters, unique across
--     families ("Oliver", or "Oliver M" when two families have an Oliver).
--     The BK references stay exactly as they are (payment_reference) and are
--     still recognised in Match payments; so is any bank reference that's
--     later replaced (bill_payer_reference_history). Matches are never
--     approved automatically.
--     This file fills it in for every family with a current child, from the
--     youngest current child. Where two families would end up with the same
--     reference it's left empty and Earlydesk picks one (with more of the
--     surname) the first time it's needed — or set it yourself on the
--     family's account page.
--
--   invoices.account_summary — the "Account summary" box (previous balance,
--     payments received, balance brought forward, this invoice, total
--     outstanding) as it was worked out at the moment the invoice was sent,
--     so the PDF made later shows what the family received. Empty on every
--     invoice already sent, which keep their current layout. Once an
--     invoice has been sent its summary can't be changed.

-- ---------------------------------------------------------------------------
-- Billing & payment settings
-- ---------------------------------------------------------------------------

create table if not exists public.family_billing_preferences (
  bill_payer_id uuid primary key references public.bill_payers (id) on delete cascade,
  payment_method text not null default 'bank_transfer'
    check (payment_method in ('bank_transfer', 'automatic_payment', 'card', 'other')),
  expected_amount numeric(10, 2)
    check (expected_amount is null or (expected_amount >= 0 and expected_amount < 100000)),
  payment_frequency text
    check (payment_frequency is null or payment_frequency in ('weekly', 'fortnightly', 'monthly')),
  -- 1 = Monday … 7 = Sunday, for weekly and fortnightly payments.
  expected_weekday smallint check (expected_weekday is null or expected_weekday between 1 and 7),
  -- Day of the month, for monthly payments.
  expected_month_day smallint check (expected_month_day is null or expected_month_day between 1 and 31),
  invoice_emails text not null default 'every_invoice'
    check (invoice_emails in ('every_invoice', 'none')),
  statement_frequency text not null default 'manual'
    check (statement_frequency in ('weekly', 'fortnightly', 'monthly', 'manual', 'disabled')),
  familyboost_statements boolean not null default true,
  overdue_reminders boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

alter table public.family_billing_preferences enable row level security;
drop policy if exists family_billing_preferences_management on public.family_billing_preferences;
create policy family_billing_preferences_management on public.family_billing_preferences
  for all to authenticated
  using ((select public.is_management()))
  with check ((select public.is_management()));

-- ---------------------------------------------------------------------------
-- Child's-name bank references
-- ---------------------------------------------------------------------------

alter table public.bill_payers add column if not exists bank_reference text;
alter table public.bill_payers add column if not exists bank_reference_child_id uuid references public.children (id) on delete set null;
-- True when someone typed it; false when it came from a child's first name.
alter table public.bill_payers add column if not exists bank_reference_manual boolean not null default false;

alter table public.bill_payers drop constraint if exists bill_payers_bank_reference_format;
alter table public.bill_payers add constraint bill_payers_bank_reference_format
  check (bank_reference is null or (char_length(bank_reference) between 1 and 12 and bank_reference ~ '^[A-Za-z0-9][A-Za-z0-9 -]*$'));

-- No two families share a reference (ignoring case, spaces and hyphens).
create unique index if not exists idx_bill_payers_bank_reference_unique
  on public.bill_payers (upper(regexp_replace(bank_reference, '[ -]', '', 'g')))
  where bank_reference is not null;

-- References a family used before, so Match payments still recognises them.
create table if not exists public.bill_payer_reference_history (
  id uuid primary key default gen_random_uuid(),
  bill_payer_id uuid not null references public.bill_payers (id) on delete cascade,
  reference text not null,
  replaced_at timestamptz not null default now(),
  replaced_by uuid references auth.users (id) on delete set null
);
create index if not exists idx_bill_payer_reference_history_payer on public.bill_payer_reference_history (bill_payer_id);

alter table public.bill_payer_reference_history enable row level security;
drop policy if exists bill_payer_reference_history_management on public.bill_payer_reference_history;
create policy bill_payer_reference_history_management on public.bill_payer_reference_history
  for select to authenticated
  using ((select public.is_management()));

create or replace function public.bill_payers_keep_old_reference()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if old.bank_reference is not null and new.bank_reference is distinct from old.bank_reference then
    insert into public.bill_payer_reference_history (bill_payer_id, reference, replaced_by)
    values (old.id, old.bank_reference, auth.uid());
  end if;
  return new;
end $$;

drop trigger if exists trg_bill_payers_keep_old_reference on public.bill_payers;
create trigger trg_bill_payers_keep_old_reference
  after update of bank_reference on public.bill_payers
  for each row execute function public.bill_payers_keep_old_reference();

-- Fill in references for families with a current child (only where empty,
-- so running this again changes nothing).
create or replace function pg_temp.ref_word(p text) returns text language sql immutable as $$
  select regexp_replace(
    translate(coalesce(p, ''),
      'āēīōūĀĒĪŌŪáàâäãéèêëíìîïóòôöõúùûüñçÁÀÂÄÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇ',
      'aeiouAEIOUaaaaaeeeeiiiiooooouuuuncAAAAAEEEEIIIIOOOOOUUUUNC'),
    '[^A-Za-z0-9-]', '', 'g')
$$;

with kids as (
  select c.id, c.bill_payer_id, c.status, c.date_of_birth, c.created_at,
         pg_temp.ref_word(split_part(btrim(c.full_name), ' ', 1)) as first_raw,
         pg_temp.ref_word(case when btrim(c.full_name) ~ '\s' then regexp_replace(btrim(c.full_name), '^.*\s', '') else '' end) as surname_raw
    from public.children c
   where c.bill_payer_id is not null
),
named as (
  select k.*, upper(left(first_raw, 1)) || substr(first_raw, 2) as first, upper(left(surname_raw, 1)) as initial
    from kids k where first_raw <> ''
),
chosen as (
  select distinct on (n.bill_payer_id) n.*
    from named n
   where n.status = 'active'
   order by n.bill_payer_id, n.date_of_birth desc nulls last, n.created_at desc nulls last, n.id
),
candidate as (
  select ch.bill_payer_id, ch.id as child_id,
         case
           when ch.initial <> '' and exists (
             select 1 from named o
              where o.bill_payer_id <> ch.bill_payer_id and o.status = 'active' and upper(o.first) = upper(ch.first))
           then left(ch.first, 10) || ' ' || ch.initial
           else left(ch.first, 12)
         end as ref
    from chosen ch
),
keyed as (
  select c.*, upper(regexp_replace(c.ref, '[ -]', '', 'g')) as k from candidate c
),
unique_refs as (
  select k.* from keyed k
   where (select count(*) from keyed k2 where k2.k = k.k) = 1
     and not exists (select 1 from public.bill_payers b
                      where b.bank_reference is not null and b.id <> k.bill_payer_id
                        and upper(regexp_replace(b.bank_reference, '[ -]', '', 'g')) = k.k)
)
update public.bill_payers b
   set bank_reference = u.ref, bank_reference_child_id = u.child_id, bank_reference_manual = false
  from unique_refs u
 where b.id = u.bill_payer_id and b.bank_reference is null;

-- ---------------------------------------------------------------------------
-- The account summary saved with each invoice when it's sent
-- ---------------------------------------------------------------------------

alter table public.invoices add column if not exists account_summary jsonb;

create or replace function public.invoices_keep_account_summary()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if old.status <> 'draft' and new.account_summary is distinct from old.account_summary then
    raise exception 'invoice_summary_locked: a sent invoice keeps the account summary it was sent with';
  end if;
  return new;
end $$;

drop trigger if exists trg_invoices_keep_account_summary on public.invoices;
create trigger trg_invoices_keep_account_summary
  before update of account_summary on public.invoices
  for each row execute function public.invoices_keep_account_summary();

-- Checks (read-only):
--   select count(*) filter (where bank_reference is not null) as with_reference, count(*) from public.bill_payers;
--   select count(*) from public.family_billing_preferences;
--   select count(*) from public.invoices where account_summary is not null;   -- 0 until the next invoice is sent
