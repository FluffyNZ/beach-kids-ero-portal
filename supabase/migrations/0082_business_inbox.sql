-- 0082: Business Inbox (read-only Gmail view) + access-level lock on profiles
--
-- 1. inbox_connection — the one connected business mailbox (a single row).
--    Holds the Google tokens (encrypted by the app with
--    INBOX_TOKEN_ENCRYPTION_KEY before they get here), which messages are in
--    the shared view, and the last sync result.
-- 2. inbox_access — which non-admin Earlydesk logins may see the inbox.
--    Admins can always see it.
--
-- Both tables have row level security on and NO policies, so a signed-in
-- browser can't read or change them at all: only Earlydesk's server (the
-- service-role key) can, after it has checked the person's access. No email
-- bodies are stored — only the unread count and the three newest unread
-- senders/subjects for the Home card and sidebar.
--
-- 3. profiles_lock_role — today any signed-in login can change its OWN
--    profiles.role through the database API (policy profiles_update_own has no
--    column limit), so a Manager could make itself an Admin. Inbox access
--    relies on that role, so role changes are now refused unless they come
--    from the Supabase dashboard / SQL editor or the service role. Names can
--    still be changed in Settings exactly as before.

create table if not exists public.inbox_connection (
  id boolean primary key default true check (id),
  google_email text not null,
  refresh_token_encrypted text not null,
  access_token_encrypted text,
  access_token_expires_at timestamptz,
  scopes text,
  connected_at timestamptz not null default now(),
  connected_by uuid references auth.users (id) on delete set null,
  -- Which messages belong in the shared view. Nothing is shown to anyone
  -- until an admin has previewed and confirmed this (view_confirmed_at).
  view_mode text check (view_mode in ('mailbox', 'address', 'label')),
  view_address text,
  view_label_id text,
  view_label_name text,
  view_confirmed_at timestamptz,
  view_confirmed_by uuid references auth.users (id) on delete set null,
  status text not null default 'connected' check (status in ('connected', 'needs_reconnect')),
  last_synced_at timestamptz,
  last_attempt_at timestamptz,
  last_error text,
  summary jsonb,
  constraint inbox_connection_view_complete check (
    view_confirmed_at is null
    or view_mode = 'mailbox'
    or (view_mode = 'address' and coalesce(view_address, '') <> '')
    or (view_mode = 'label' and coalesce(view_label_id, '') <> '')
  )
);

alter table public.inbox_connection enable row level security;
revoke all on public.inbox_connection from anon, authenticated;

create table if not exists public.inbox_access (
  user_id uuid primary key references auth.users (id) on delete cascade,
  granted_by uuid references auth.users (id) on delete set null,
  granted_at timestamptz not null default now()
);

alter table public.inbox_access enable row level security;
revoke all on public.inbox_access from anon, authenticated;

create or replace function public.profiles_lock_role()
returns trigger
language plpgsql
as $$
begin
  if new.role is distinct from old.role
     and current_user not in ('postgres', 'supabase_admin', 'service_role')
     and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and coalesce((nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'), '') <> 'service_role' then
    raise exception 'An account''s access level can only be changed by an Earlydesk administrator in Supabase.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_lock_role on public.profiles;
create trigger profiles_lock_role
  before update on public.profiles
  for each row execute function public.profiles_lock_role();
