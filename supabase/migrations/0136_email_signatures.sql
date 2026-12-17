-- 0136: Email signatures (stage 1).
-- Run after 0135.
--
-- Formatted signatures for the Business Inbox: one for the centre, one per
-- staff member, and a default for each mailbox address, each optionally with
-- a separate version for replies and forwards. Designed in Settings → Email
-- signatures. Nothing existing is changed:
--   * email_signatures (the AI sign-off text from 0112) is left as it is.
--   * Branded family emails (invoices, statements, birthday, newsletters…)
--     never read this table.
--
-- Like the inbox's own tables, browsers can't read or write this directly
-- (RLS on, no policies): Earlydesk's server checks who is asking (an admin,
-- or the staff member editing their own) and uses the service role.
-- Deleting a signature archives it, so its history stays.
-- Safe to run more than once.

create table if not exists public.email_signature_designs (
  id uuid primary key default gen_random_uuid(),
  scope text not null,
  staff_id uuid references public.staff(id) on delete cascade,
  mailbox text,
  use_for text not null default 'all',
  fields jsonb not null default '{}'::jsonb,
  others_may_use boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  archived_at timestamptz,
  archived_by uuid,
  constraint email_signature_designs_scope check (scope in ('centre', 'staff', 'mailbox')),
  constraint email_signature_designs_use_for check (use_for in ('all', 'new', 'replies')),
  constraint email_signature_designs_owner check (
    (scope = 'centre' and staff_id is null and mailbox is null)
    or (scope = 'staff' and staff_id is not null and mailbox is null)
    or (scope = 'mailbox' and staff_id is null and mailbox is not null and mailbox = lower(btrim(mailbox)) and mailbox ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
  ),
  constraint email_signature_designs_fields_object check (jsonb_typeof(fields) = 'object' and length(fields::text) <= 20000),
  constraint email_signature_designs_shared check (scope = 'staff' or others_may_use = false)
);

-- One live signature per centre / person / address and per use.
create unique index if not exists email_signature_designs_one_live
  on public.email_signature_designs (scope, coalesce(staff_id::text, ''), coalesce(mailbox, ''), use_for)
  where archived_at is null;
create index if not exists email_signature_designs_staff on public.email_signature_designs (staff_id) where staff_id is not null;

alter table public.email_signature_designs enable row level security;
revoke all on public.email_signature_designs from anon, authenticated;

-- Which signature each email sent from the inbox used (null: none, or sent before this).
alter table public.inbox_activity add column if not exists signature_id uuid references public.email_signature_designs(id) on delete set null;
