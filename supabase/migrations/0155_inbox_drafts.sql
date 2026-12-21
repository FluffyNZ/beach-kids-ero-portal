-- 0155: saved Business Inbox drafts (Email redesign, stage 5). Run after 0154.
--
-- An unfinished business email or reply can be saved in Earlydesk and picked
-- up again later, on another device, by the same person. Only what they
-- typed is kept: the addresses, subject and message, which mailbox address
-- it's from, and (for a reply or forward) which Gmail conversation and
-- message it belongs to. The email being replied to is never copied here:
-- it's read from Gmail again when the draft is opened. Attachments aren't
-- kept either: they're added again before sending.
--
-- Like the other Business Inbox tables (0082), it's closed to browsers
-- entirely; Earlydesk reads and writes it on the server, only after checking
-- the person still has inbox access, and only their own drafts.
--
-- These are Earlydesk drafts. They are not Gmail drafts and don't appear in
-- Gmail. Discarding one never touches the conversation in Gmail.
--
-- Nothing existing changes. Safe to run more than once.
-- Rollback: drop table if exists public.inbox_drafts;

create table if not exists public.inbox_drafts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null,
  mailbox text not null check (length(mailbox) <= 320),
  kind text not null check (kind in ('send', 'reply', 'reply_all', 'forward')),
  thread_id text check (thread_id is null or thread_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  message_id text check (message_id is null or message_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  from_address text check (from_address is null or length(from_address) <= 320),
  to_text text not null default '' check (length(to_text) <= 4000),
  cc_text text not null default '' check (length(cc_text) <= 4000),
  bcc_text text not null default '' check (length(bcc_text) <= 4000),
  subject text not null default '' check (length(subject) <= 1000),
  body text not null default '' check (length(body) <= 100000),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_reason text check (closed_reason is null or closed_reason in ('sent', 'discarded')),
  constraint inbox_drafts_reply_has_thread check (kind = 'send' or (thread_id is not null and message_id is not null))
);

create index if not exists inbox_drafts_author on public.inbox_drafts (author_id, updated_at desc) where closed_at is null;
-- One open reply (or forward) per person per conversation and kind: two tabs can't make two.
create unique index if not exists inbox_drafts_one_per_thread on public.inbox_drafts (author_id, mailbox, thread_id, kind) where closed_at is null and thread_id is not null;

alter table public.inbox_drafts enable row level security;
revoke all on public.inbox_drafts from anon, authenticated;
-- No policies: only the server (service role) reads and writes it.

-- Check after running:
--   select count(*) from public.inbox_drafts;   -- 0
