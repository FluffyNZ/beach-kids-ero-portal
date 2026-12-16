-- 0132: Family access, stage B (part 2 of 2) — accounts and links.
-- Run after 0131.
--
-- What it adds:
--   1. A master switch for the family app, OFF. While it's off nobody can be
--      invited and no whānau login sees anything. It is also the emergency stop.
--   2. Archiving a child's profile (children.archived_at). Archiving ends
--      every family link to that child. Nothing about the child is removed.
--   3. Family links: one login to one child, based on one contact on that
--      child's record, with how the relationship was checked, by whom and when.
--   4. Invitations: one use, 7 days, only to the email on the contact record.
--      Only a hash of each invitation's secret is stored.
--   5. A history of every family access change (append-only).
--   6. family_link_problem(): the one check every family page goes through.
--      A link works only while it's active, the app is on, the account is on
--      and is a whānau login, the child isn't archived, the contact is still
--      on the record with the same email and (for a guardian) still ticked
--      parent/guardian, and no restriction covers information about the
--      child for that person (an unanswered question counts as covered).
--
-- Admins (is_enrolment_manager) manage all of it, through the functions
-- below. No parent account, link or invitation is created here, and no
-- existing record is changed. Safe to run more than once.

-- 1. Master switch --------------------------------------------------------------

create table if not exists public.family_settings (
  id boolean primary key default true check (id),
  app_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);
insert into public.family_settings (id, app_enabled) values (true, false) on conflict (id) do nothing;

-- 2. Archiving a child's profile ------------------------------------------------

alter table public.children add column if not exists archived_at timestamptz;
alter table public.children add column if not exists archived_by uuid references public.profiles(id);
alter table public.children add column if not exists archived_reason text;
comment on column public.children.archived_at is 'Set by an admin in Settings → Families. Ends every family link to the child; the record itself is kept.';

-- 3. Links ---------------------------------------------------------------------

create table if not exists public.family_links (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.children(id) on delete restrict,
  contact_id uuid not null references public.child_contacts(id) on delete restrict,
  -- Null until the invitation is accepted.
  profile_id uuid references public.profiles(id) on delete restrict,
  relationship text not null check (relationship in ('guardian', 'caregiver')),
  verified_how text not null check (verified_how in ('enrolment_form', 'guardianship_evidence', 'court_document', 'other')),
  verified_note text check (verified_note is null or length(verified_note) <= 500),
  verified_by uuid references public.profiles(id),
  verified_at timestamptz not null default now(),
  -- For a caregiver: the guardian contact who asked for them to be linked.
  requested_by_contact_id uuid references public.child_contacts(id) on delete restrict,
  -- The contact's email when the link was made, lower case. A different
  -- email on the contact later pauses the link until it's checked again.
  contact_email text not null check (contact_email = lower(trim(contact_email)) and position('@' in contact_email) > 1),
  state text not null default 'invited' check (state in ('invited', 'active', 'paused', 'ended')),
  state_reason text check (state_reason is null or length(state_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint family_links_caregiver check (relationship = 'guardian' or requested_by_contact_id is not null)
);
create unique index if not exists family_links_once on public.family_links (child_id, contact_id) where state <> 'ended';
create index if not exists family_links_profile on public.family_links (profile_id);

-- 4. Invitations -----------------------------------------------------------------

create table if not exists public.family_invitations (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references public.family_links(id) on delete restrict,
  email text not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  sent_how text not null check (sent_how in ('email', 'copied')),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists family_invitations_link on public.family_invitations (link_id);

-- 5. History (append-only) ---------------------------------------------------------

create table if not exists public.family_events (
  id uuid primary key default gen_random_uuid(),
  link_id uuid references public.family_links(id) on delete restrict,
  child_id uuid references public.children(id) on delete restrict,
  profile_id uuid references public.profiles(id) on delete restrict,
  action text not null check (action in ('linked', 'invited', 'invitation_revoked', 'accepted', 'paused', 'resumed', 'ended', 'child_archived', 'account_paused', 'account_resumed', 'app_on', 'app_off', 'notice_seen')),
  note text,
  actor uuid references public.profiles(id),
  at timestamptz not null default clock_timestamp()
);
create index if not exists family_events_link on public.family_events (link_id, at);

create or replace function public.family_events_guard() returns trigger language plpgsql as $$
begin
  raise exception 'family_history_is_kept';
end $$;
drop trigger if exists family_events_no_change on public.family_events;
create trigger family_events_no_change before update or delete on public.family_events
  for each row execute function public.family_events_guard();

-- 6. The check --------------------------------------------------------------------

-- Why a link can't be used right now, or null when it can. 'invited' means
-- it's waiting for the family to accept.
create or replace function public.family_link_problem(p_link_id uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  l public.family_links;
  c record;
  k record;
  p record;
  r record;
begin
  select * into l from public.family_links where id = p_link_id;
  if not found then return 'missing'; end if;
  if l.state = 'ended' then return 'ended'; end if;
  select id, archived_at, status into k from public.children where id = l.child_id;
  if k.archived_at is not null then return 'child_archived'; end if;
  select id, child_id, full_name, email, person_id, is_parent_guardian, forbidden_access into c from public.child_contacts where id = l.contact_id;
  if not found or c.child_id <> l.child_id then return 'contact_removed'; end if;
  if coalesce(lower(trim(c.email)), '') <> l.contact_email then return 'email_changed'; end if;
  if l.relationship = 'guardian' and not coalesce(c.is_parent_guardian, false) then return 'not_guardian'; end if;
  if coalesce(c.forbidden_access, false) then return 'no_access'; end if;
  -- Any restriction in force for this person: by contact, shared person
  -- record, or the same name (a name match can only take access away).
  for r in
    select ar.kind, ar.covers_information from public.child_access_restrictions ar
     where ar.child_id = l.child_id and ar.archived_at is null
       and (ar.starts_on is null or ar.starts_on <= public.nz_today()) and (ar.ends_on is null or ar.ends_on >= public.nz_today())
       and (ar.contact_id = c.id or (ar.person_id is not null and ar.person_id = c.person_id) or public.norm_person_name(ar.person_name) = public.norm_person_name(c.full_name))
  loop
    if r.kind = 'information_only' or r.covers_information is true then return 'restricted'; end if;
    if r.covers_information is null then return 'restriction_unanswered'; end if;
  end loop;
  if l.state = 'paused' then return 'paused'; end if;
  if l.state = 'invited' then return 'invited'; end if;
  select id, role::text as role, active into p from public.profiles where id = l.profile_id;
  if not found then return 'no_account'; end if;
  if p.role <> 'whanau' then return 'not_family_login'; end if;
  if not p.active then return 'account_off'; end if;
  return null;
end $$;
revoke all on function public.family_link_problem(uuid) from public, anon;
grant execute on function public.family_link_problem(uuid) to authenticated, service_role;

create or replace function public.family_app_enabled() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select app_enabled from public.family_settings where id), false);
$$;
revoke all on function public.family_app_enabled() from public, anon;
grant execute on function public.family_app_enabled() to authenticated, service_role;

-- What the signed-in family can see in stage B: their linked children's
-- first names and rooms. Nothing at all while the app is off.
create or replace function public.my_family_children()
returns table (child_id uuid, first_name text, room_name text, relationship text)
language sql stable security definer set search_path = public as $$
  select k.id, coalesce(nullif(trim(k.preferred_name), ''), split_part(trim(k.full_name), ' ', 1)), rr.name, l.relationship
    from public.family_links l
    join public.children k on k.id = l.child_id
    left join public.roster_rooms rr on rr.id = k.room_id
   where l.profile_id = auth.uid()
     and public.family_app_enabled()
     and public.family_link_problem(l.id) is null
   order by 2;
$$;
revoke all on function public.my_family_children() from public, anon;
grant execute on function public.my_family_children() to authenticated;

-- 7. Changes (admins only) ----------------------------------------------------------

create or replace function public.family_assert_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_enrolment_manager() then raise exception 'family_not_authorised' using errcode = '42501'; end if;
end $$;

create or replace function public.family_set_app_enabled(p_on boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.family_assert_admin();
  update public.family_settings set app_enabled = p_on, updated_at = now(), updated_by = auth.uid() where id;
  insert into public.family_events (action, note, actor) values (case when p_on then 'app_on' else 'app_off' end, nullif(trim(coalesce(p_note, '')), ''), auth.uid());
end $$;

create or replace function public.family_link_create(
  p_child_id uuid, p_contact_id uuid, p_relationship text, p_verified_how text, p_note text default null, p_requested_by uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c record;
  k record;
  g record;
  v_id uuid;
  v_problem text;
begin
  perform public.family_assert_admin();
  select id, status, archived_at into k from public.children where id = p_child_id;
  if not found or k.archived_at is not null or k.status <> 'active' then raise exception 'family_child_not_current'; end if;
  select id, child_id, email, is_parent_guardian, forbidden_access into c from public.child_contacts where id = p_contact_id;
  if not found or c.child_id <> p_child_id then raise exception 'family_contact_not_on_child'; end if;
  if c.email is null or position('@' in c.email) < 2 then raise exception 'family_contact_no_email'; end if;
  if coalesce(c.forbidden_access, false) then raise exception 'family_contact_no_access'; end if;
  if p_relationship not in ('guardian', 'caregiver') then raise exception 'family_bad_relationship'; end if;
  if p_relationship = 'guardian' and not coalesce(c.is_parent_guardian, false) then raise exception 'family_not_guardian'; end if;
  if p_relationship = 'caregiver' then
    select id, child_id, is_parent_guardian into g from public.child_contacts where id = p_requested_by;
    if not found or g.child_id <> p_child_id or not coalesce(g.is_parent_guardian, false) or g.id = p_contact_id then raise exception 'family_caregiver_needs_guardian'; end if;
  end if;
  if p_verified_how not in ('enrolment_form', 'guardianship_evidence', 'court_document', 'other') then raise exception 'family_bad_verification'; end if;
  if p_verified_how = 'other' and length(trim(coalesce(p_note, ''))) = 0 then raise exception 'family_note_required'; end if;
  if exists (select 1 from public.family_links where child_id = p_child_id and contact_id = p_contact_id and state <> 'ended') then raise exception 'family_already_linked'; end if;

  insert into public.family_links (child_id, contact_id, relationship, verified_how, verified_note, verified_by, requested_by_contact_id, contact_email)
  values (p_child_id, p_contact_id, p_relationship, p_verified_how, nullif(trim(coalesce(p_note, '')), ''), auth.uid(), case when p_relationship = 'caregiver' then p_requested_by end, lower(trim(c.email)))
  returning id into v_id;
  -- A restriction already on record stops it before anyone is invited.
  v_problem := public.family_link_problem(v_id);
  if v_problem in ('restricted', 'restriction_unanswered') then raise exception 'family_%', v_problem; end if;
  insert into public.family_events (link_id, child_id, action, note, actor) values (v_id, p_child_id, 'linked', nullif(trim(coalesce(p_note, '')), ''), auth.uid());
  return v_id;
end $$;

-- Pause, resume or end one link. Resuming only works if nothing else stops it.
create or replace function public.family_link_set_state(p_link_id uuid, p_state text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  l public.family_links;
  v_problem text;
begin
  perform public.family_assert_admin();
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'family_reason_required'; end if;
  select * into l from public.family_links where id = p_link_id for update;
  if not found then raise exception 'family_missing'; end if;
  if l.state = 'ended' then raise exception 'family_link_ended'; end if;
  if p_state = 'paused' then
    if l.state = 'paused' then return; end if;
    update public.family_links set state = 'paused', state_reason = trim(p_reason), updated_at = now() where id = l.id;
    insert into public.family_events (link_id, child_id, profile_id, action, note, actor) values (l.id, l.child_id, l.profile_id, 'paused', trim(p_reason), auth.uid());
  elsif p_state = 'active' then
    if l.state <> 'paused' then raise exception 'family_not_paused'; end if;
    update public.family_links set state = case when l.profile_id is null then 'invited' else 'active' end, state_reason = null, updated_at = now() where id = l.id;
    v_problem := public.family_link_problem(l.id);
    if v_problem is not null and v_problem not in ('invited') then raise exception 'family_cant_resume_%', v_problem; end if;
    insert into public.family_events (link_id, child_id, profile_id, action, note, actor) values (l.id, l.child_id, l.profile_id, 'resumed', trim(p_reason), auth.uid());
  elsif p_state = 'ended' then
    update public.family_links set state = 'ended', state_reason = trim(p_reason), updated_at = now() where id = l.id;
    update public.family_invitations set revoked_at = now() where link_id = l.id and used_at is null and revoked_at is null;
    insert into public.family_events (link_id, child_id, profile_id, action, note, actor) values (l.id, l.child_id, l.profile_id, 'ended', trim(p_reason), auth.uid());
  else
    raise exception 'family_bad_state';
  end if;
end $$;

-- Records an invitation (the secret itself never reaches the database; only
-- its SHA-256). Earlier open invitations for the link stop working.
create or replace function public.family_invitation_record(p_link_id uuid, p_token_hash text, p_sent_how text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  l public.family_links;
  v_problem text;
  v_id uuid;
begin
  perform public.family_assert_admin();
  if not public.family_app_enabled() then raise exception 'family_app_off'; end if;
  select * into l from public.family_links where id = p_link_id for update;
  if not found then raise exception 'family_missing'; end if;
  if l.state <> 'invited' then raise exception 'family_not_waiting'; end if;
  v_problem := public.family_link_problem(l.id);
  if v_problem is not null and v_problem <> 'invited' then raise exception 'family_cant_invite_%', v_problem; end if;
  if p_sent_how not in ('email', 'copied') then raise exception 'family_bad_send'; end if;
  update public.family_invitations set revoked_at = now() where link_id = l.id and used_at is null and revoked_at is null;
  insert into public.family_invitations (link_id, email, token_hash, sent_how, expires_at, created_by)
  values (l.id, l.contact_email, p_token_hash, p_sent_how, now() + interval '7 days', auth.uid()) returning id into v_id;
  insert into public.family_events (link_id, child_id, action, note, actor) values (l.id, l.child_id, 'invited', case when p_sent_how = 'email' then 'Emailed' else 'Link copied' end, auth.uid());
  return v_id;
end $$;

-- What an invitation is for (the accept page, before the family signs in).
-- Service role only: the server checks the secret, then calls this.
create or replace function public.family_invitation_lookup(p_token_hash text)
returns table (invitation_id uuid, link_id uuid, email text, state text)
language plpgsql stable security definer set search_path = public as $$
declare
  i public.family_invitations;
  v_problem text;
begin
  select * into i from public.family_invitations where token_hash = p_token_hash;
  if not found then return query select null::uuid, null::uuid, null::text, 'unknown'::text; return; end if;
  if i.used_at is not null then return query select i.id, i.link_id, i.email, 'used'::text; return; end if;
  if i.revoked_at is not null then return query select i.id, i.link_id, i.email, 'replaced'::text; return; end if;
  if i.expires_at < now() then return query select i.id, i.link_id, i.email, 'expired'::text; return; end if;
  if not public.family_app_enabled() then return query select i.id, i.link_id, i.email, 'app_off'::text; return; end if;
  v_problem := public.family_link_problem(i.link_id);
  if v_problem is not null and v_problem <> 'invited' then return query select i.id, i.link_id, i.email, 'link_stopped'::text; return; end if;
  return query select i.id, i.link_id, i.email, 'ok'::text;
end $$;

-- Accepting: ties the link to the family's login (made or found by the
-- server for exactly the invited email) and uses up the invitation.
create or replace function public.family_invitation_accept(p_token_hash text, p_profile_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  i public.family_invitations;
  l public.family_links;
  p record;
  v_state text;
begin
  select x.state into v_state from public.family_invitation_lookup(p_token_hash) x;
  if v_state is distinct from 'ok' then raise exception 'family_invitation_%', coalesce(v_state, 'unknown'); end if;
  select * into i from public.family_invitations where token_hash = p_token_hash for update;
  select * into l from public.family_links where id = i.link_id for update;
  select id, role::text as role, email into p from public.profiles where id = p_profile_id;
  if not found or p.role <> 'whanau' or lower(trim(p.email)) <> l.contact_email then raise exception 'family_invitation_wrong_login'; end if;
  update public.family_invitations set used_at = now() where id = i.id;
  update public.family_links set profile_id = p.id, state = 'active', updated_at = now() where id = l.id;
  insert into public.family_events (link_id, child_id, profile_id, action, actor) values (l.id, l.child_id, p.id, 'accepted', p.id);
  return l.id;
end $$;

-- Archive the profile of a child who has left: ends every link to the
-- child. The child's records are kept. (An enrolled child's links are ended
-- one by one instead.)
create or replace function public.family_child_archive(p_child_id uuid, p_reason text) returns integer
language plpgsql security definer set search_path = public as $$
declare
  n integer := 0;
  l record;
begin
  perform public.family_assert_admin();
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'family_reason_required'; end if;
  if exists (select 1 from public.children where id = p_child_id and status = 'active') then raise exception 'family_child_still_enrolled'; end if;
  update public.children set archived_at = now(), archived_by = auth.uid(), archived_reason = trim(p_reason) where id = p_child_id and archived_at is null;
  if not found then raise exception 'family_child_not_current'; end if;
  insert into public.family_events (child_id, action, note, actor) values (p_child_id, 'child_archived', trim(p_reason), auth.uid());
  for l in select id, profile_id from public.family_links where child_id = p_child_id and state <> 'ended' loop
    update public.family_links set state = 'ended', state_reason = 'Child''s profile archived', updated_at = now() where id = l.id;
    update public.family_invitations set revoked_at = now() where link_id = l.id and used_at is null and revoked_at is null;
    insert into public.family_events (link_id, child_id, profile_id, action, note, actor) values (l.id, p_child_id, l.profile_id, 'ended', 'Child''s profile archived', auth.uid());
    n := n + 1;
  end loop;
  return n;
end $$;

-- An account paused or resumed (the switch itself is profiles.active, set
-- by the server with the service key, as for staff logins); recorded here.
create or replace function public.family_account_note(p_profile_id uuid, p_paused boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.family_assert_admin();
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'family_reason_required'; end if;
  if not exists (select 1 from public.profiles where id = p_profile_id and role::text = 'whanau') then raise exception 'family_not_family_login'; end if;
  insert into public.family_events (profile_id, action, note, actor) values (p_profile_id, case when p_paused then 'account_paused' else 'account_resumed' end, trim(p_reason), auth.uid());
end $$;

-- The family has read the privacy notice (shown once, on first sign-in).
create or replace function public.family_notice_seen() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role::text = 'whanau' and active) then raise exception 'family_not_family_login'; end if;
  if exists (select 1 from public.family_events where profile_id = auth.uid() and action = 'notice_seen') then return; end if;
  insert into public.family_events (profile_id, action, actor) values (auth.uid(), 'notice_seen', auth.uid());
end $$;

create or replace function public.my_family_notice_seen() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.family_events where profile_id = auth.uid() and action = 'notice_seen');
$$;

revoke all on function public.family_assert_admin() from public, anon;
revoke all on function public.family_set_app_enabled(boolean, text) from public, anon;
revoke all on function public.family_link_create(uuid, uuid, text, text, text, uuid) from public, anon;
revoke all on function public.family_link_set_state(uuid, text, text) from public, anon;
revoke all on function public.family_invitation_record(uuid, text, text) from public, anon;
revoke all on function public.family_invitation_lookup(text) from public, anon, authenticated;
revoke all on function public.family_invitation_accept(text, uuid) from public, anon, authenticated;
revoke all on function public.family_child_archive(uuid, text) from public, anon;
revoke all on function public.family_account_note(uuid, boolean, text) from public, anon;
revoke all on function public.family_notice_seen() from public, anon;
revoke all on function public.my_family_notice_seen() from public, anon;
grant execute on function public.family_assert_admin() to authenticated;
grant execute on function public.family_set_app_enabled(boolean, text) to authenticated;
grant execute on function public.family_link_create(uuid, uuid, text, text, text, uuid) to authenticated;
grant execute on function public.family_link_set_state(uuid, text, text) to authenticated;
grant execute on function public.family_invitation_record(uuid, text, text) to authenticated;
grant execute on function public.family_invitation_lookup(text) to service_role;
grant execute on function public.family_invitation_accept(text, uuid) to service_role;
grant execute on function public.family_child_archive(uuid, text) to authenticated;
grant execute on function public.family_account_note(uuid, boolean, text) to authenticated;
grant execute on function public.family_notice_seen() to authenticated;
grant execute on function public.my_family_notice_seen() to authenticated;

-- 8. Who can read the records ---------------------------------------------------------

alter table public.family_settings enable row level security;
alter table public.family_links enable row level security;
alter table public.family_invitations enable row level security;
alter table public.family_events enable row level security;
drop policy if exists family_settings_admin on public.family_settings;
drop policy if exists family_links_admin on public.family_links;
drop policy if exists family_invitations_admin on public.family_invitations;
drop policy if exists family_events_admin on public.family_events;
create policy family_settings_admin on public.family_settings for select to authenticated using ((select public.is_enrolment_manager()));
create policy family_links_admin on public.family_links for select to authenticated using ((select public.is_enrolment_manager()));
create policy family_invitations_admin on public.family_invitations for select to authenticated using ((select public.is_enrolment_manager()));
create policy family_events_admin on public.family_events for select to authenticated using ((select public.is_enrolment_manager()));
grant select on public.family_settings, public.family_links, public.family_invitations, public.family_events to authenticated;
revoke insert, update, delete on public.family_settings, public.family_links, public.family_invitations, public.family_events from anon, authenticated;
