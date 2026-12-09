-- 0083: Business Inbox activity log
--
-- One row for each thing done to the shared mailbox from Earlydesk: emails
-- sent (new, reply, reply all, forward), conversations archived, moved to
-- Trash, restored from Trash, or marked unread. It records who did it and
-- when, so a shared mailbox has an answer to "who sent that?".
--
-- request_key makes sending safe to retry: the browser makes one key per
-- email it's about to send, and a second attempt with the same key (a
-- double-click, a dropped connection, a retry) finds this row instead of
-- sending again. Trash rows keep which messages were moved, so Undo puts
-- back exactly those.
--
-- Closed to browsers like inbox_connection (row level security, no
-- policies): only Earlydesk's server reads and writes it, after checking
-- the person has inbox access. No email text is stored here.

create table if not exists public.inbox_activity (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('send', 'reply', 'reply_all', 'forward', 'archive', 'trash', 'untrash', 'mark_unread')),
  request_key uuid unique,
  status text not null default 'done' check (status in ('pending', 'done', 'failed', 'undone')),
  mailbox text not null,
  thread_id text,
  message_ids text[] not null default '{}',
  -- Trash: the moved messages that were in the Inbox, so Undo can put them
  -- back there.
  inbox_message_ids text[] not null default '{}',
  error text,
  user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists inbox_activity_thread_idx on public.inbox_activity (thread_id, created_at desc);

alter table public.inbox_activity enable row level security;
revoke all on public.inbox_activity from anon, authenticated;
