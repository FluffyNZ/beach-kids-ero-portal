-- 0167: the monthly staff update (Email → Staff Update) and policy reviews in
-- My day.
--
-- WHAT THIS ADDS
--   * One staff update a month: a draft, its items, who it's for, the exact
--     copy that was approved, and each person's private delivery.
--   * Policy reviews staff read and sign in My day: each tied to one exact
--     policy version, with a dated receipt.
--   * Private feedback to named review leads, follow-up, decisions, practice
--     checks and records of conversations held in person or on paper.
--   * "Include in monthly staff update" on calendar events.
--   * One scheduler job. It prepares a DRAFT on the 25th and releases only
--     what someone has approved. Nothing is ever sent without an approval.
--
-- WHO CAN DO WHAT (kept apart on purpose)
--   * admin and manager logins prepare drafts and see the counts.
--   * Approving, scheduling and reminding: admins, and managers an admin has
--     given that permission to (su_access).
--   * Reading a reply or a private kōrero request: only the review leads it
--     was sent to. Being an admin isn't enough.
--   * Recording the decision on a policy: admins only, as in Policies today.
--   * Staff: only their own copy, reviews and receipts, through the private
--     link in their own email, or their linked login if they have one.
--     A private link can sign. The signature says it was made that way.
--
-- Every table has row-level security on and no direct access for signed-in
-- people or visitors. Everything goes through the functions below, which check
-- who is asking each time.
--
-- Running this creates no update, review, task or email, and changes no
-- existing row. Safe to run twice.
--
-- TURN THE AUTOMATION OFF
--   Email → Staff Update → Settings → "Prepare a draft on the 25th", or
--   select cron.unschedule('earlydesk-staff-update');
--
-- ROLLBACK: at the end of this file.

-- ---------------------------------------------------------------------------
-- 1. Calendar: which events may go in the staff update
-- ---------------------------------------------------------------------------
alter table public.centre_events
  add column if not exists staff_update boolean not null default false,
  add column if not exists staff_update_title text,
  add column if not exists staff_update_note text;

comment on column public.centre_events.staff_update is 'Include in the monthly staff update. Never allowed for the "Other" category, which can hold anything.';
comment on column public.centre_events.staff_update_title is 'What staff see instead of the event''s own title. The event''s notes are never shared.';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'centre_events_staff_update_ok') then
    alter table public.centre_events add constraint centre_events_staff_update_ok check (
      (not staff_update or category in ('event', 'closure', 'reduced_hours', 'excursion', 'meeting'))
      and (staff_update_title is null or char_length(staff_update_title) between 1 and 120)
      and (staff_update_note is null or char_length(staff_update_note) <= 400));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------
create table if not exists public.su_settings (
  id boolean primary key default true check (id),
  auto_prepare boolean not null default true,
  prepare_day integer not null default 25 check (prepare_day between 20 and 28),
  send_time time not null default '09:00',
  signoff text not null default 'Thanks for looking out for each other.' check (char_length(signoff) <= 300),
  signoff_names text not null default '' check (char_length(signoff_names) <= 120),
  reply_lead uuid references public.profiles (id) on delete set null,
  last_prepare_try timestamptz,
  last_prepare_error text,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.su_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.su_access (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  can_approve boolean not null default false,
  granted_by uuid,
  granted_at timestamptz not null default now()
);

create table if not exists public.su_editions (
  id uuid primary key default gen_random_uuid(),
  month date not null check (extract(day from month) = 1),
  kind text not null default 'monthly' check (kind in ('monthly', 'correction')),
  parent_id uuid references public.su_editions (id),
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'published')),
  title text not null check (char_length(title) between 1 and 120),
  subject text not null default '' check (char_length(subject) <= 150),
  preheader text not null default '' check (char_length(preheader) <= 200),
  greeting text not null default 'Kia ora team,' check (char_length(greeting) <= 120),
  intro text not null default '' check (char_length(intro) <= 2000),
  signoff text not null default '' check (char_length(signoff) <= 300),
  signoff_names text not null default '' check (char_length(signoff_names) <= 120),
  reply_lead uuid references public.profiles (id) on delete set null,
  send_date date,
  send_time time not null default '09:00',
  send_issue text,
  audience jsonb not null default '{"mode":"all","relievers":[],"rooms":[],"roles":[],"include":[],"exclude":[]}'::jsonb,
  remind_days integer check (remind_days between 1 and 14),
  version integer not null default 1,
  revision_id uuid,
  hold_reason text,
  held_at timestamptz,
  prepared_by text not null default 'person' check (prepared_by in ('person', 'schedule')),
  prepared_at timestamptz not null default now(),
  published_at timestamptz,
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  check (kind = 'monthly' or parent_id is not null)
);
-- One monthly update for each month, however many times it's asked for.
create unique index if not exists su_editions_one_a_month on public.su_editions (month) where kind = 'monthly';
create index if not exists su_editions_due on public.su_editions (status) where status = 'scheduled';

-- The exact copy that was approved. Never changed afterwards.
create table if not exists public.su_revisions (
  id uuid primary key default gen_random_uuid(),
  edition_id uuid not null references public.su_editions (id),
  number integer not null,
  content jsonb not null,
  fingerprint text not null,
  send_at timestamptz not null,
  approved_by uuid not null,
  approved_by_name text not null,
  approved_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_reason text,
  unique (edition_id, number)
);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'su_editions_revision_fk') then
    alter table public.su_editions add constraint su_editions_revision_fk foreign key (revision_id) references public.su_revisions (id);
  end if;
end $$;

create table if not exists public.su_items (
  id uuid primary key default gen_random_uuid(),
  edition_id uuid not null references public.su_editions (id) on delete cascade,
  section text not null check (section in ('need', 'date', 'outcome', 'thanks', 'extra')),
  kind text check (char_length(kind) <= 40),
  title text not null default '' check (char_length(title) <= 160),
  body text not null default '' check (char_length(body) <= 1500),
  starts_on date,
  ends_on date,
  observed_on date,
  prep text check (char_length(prep) <= 300),
  lead text check (char_length(lead) <= 120),
  deadline date,
  rooms uuid[] not null default '{}',
  roles text[] not null default '{}',
  source_type text not null default 'manual' check (source_type in ('manual', 'starter', 'event', 'holiday', 'occasion', 'outcome')),
  source_id text,
  source_label text,
  source_href text,
  why text,
  source_state jsonb,
  source_new jsonb,
  source_gone boolean not null default false,
  state text not null default 'included' check (state in ('suggested', 'included', 'dismissed')),
  needs_ok boolean not null default false,
  ok_by uuid,
  edited boolean not null default false,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists su_items_one_per_source on public.su_items (edition_id, source_type, source_id) where source_id is not null;
create index if not exists su_items_edition on public.su_items (edition_id, position);

create table if not exists public.su_occasions (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  starts_on date not null,
  ends_on date,
  observed_on date,
  source_name text not null check (char_length(source_name) between 1 and 200),
  source_url text check (source_url is null or source_url ~* '^https?://'),
  confirmed_by uuid,
  confirmed_at timestamptz,
  why_here text check (char_length(why_here) <= 600),
  guidance text check (char_length(guidance) <= 600),
  resource_url text check (resource_url is null or resource_url ~* '^https?://'),
  invitation text check (char_length(invitation) <= 400),
  room_lead text check (char_length(room_lead) <= 120),
  prepare_by date,
  relevant boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);

-- One round of asking staff to read one exact version of one policy.
create table if not exists public.su_rounds (
  id uuid primary key default gen_random_uuid(),
  policy_id uuid not null references public.policies (id),
  version_id uuid not null references public.policy_versions (id),
  version_number integer not null,
  policy_title text not null,
  purpose text not null check (purpose in ('draft_review', 'approved_read')),
  round_no integer not null default 1,
  heading text not null default '' check (char_length(heading) <= 120),
  scenario text not null default '' check (char_length(scenario) <= 800),
  question text not null default '' check (char_length(question) <= 300),
  about text not null default '' check (char_length(about) <= 600),
  change_summary text not null default '' check (char_length(change_summary) <= 1500),
  compare_version_id uuid references public.policy_versions (id),
  opens_on date not null,
  due_on date not null,
  feedback_until date not null,
  decision_on date,
  practice_check_on date,
  reading_minutes integer check (reading_minutes between 1 and 240),
  assign_mode text not null default 'recipients' check (assign_mode in ('recipients', 'chosen')),
  status text not null default 'planned' check (status in ('planned', 'open', 'replaced', 'withdrawn', 'closed', 'decided')),
  status_note text check (char_length(status_note) <= 600),
  replaces uuid references public.su_rounds (id),
  version integer not null default 1,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (policy_id, version_id, purpose, round_no),
  check (due_on >= opens_on),
  check (feedback_until >= opens_on)
);
create index if not exists su_rounds_policy on public.su_rounds (policy_id);

create table if not exists public.su_round_leads (
  round_id uuid not null references public.su_rounds (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  primary key (round_id, profile_id)
);

create table if not exists public.su_edition_rounds (
  edition_id uuid not null references public.su_editions (id) on delete cascade,
  round_id uuid not null references public.su_rounds (id),
  position integer not null default 0,
  primary key (edition_id, round_id)
);

create table if not exists public.su_assignments (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.su_rounds (id),
  staff_id uuid references public.staff (id) on delete set null,
  staff_name text not null,
  edition_id uuid references public.su_editions (id) on delete set null,
  state text not null default 'active' check (state in ('active', 'deferred', 'removed')),
  due_on date,
  feedback_until date,
  note text check (char_length(note) <= 300),
  -- Nothing shows in My day until its update is released.
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (round_id, staff_id)
);
create index if not exists su_assignments_staff on public.su_assignments (staff_id) where published_at is not null;

create table if not exists public.su_signatures (
  id uuid primary key default gen_random_uuid(),
  receipt_no bigint generated always as identity,
  assignment_id uuid not null references public.su_assignments (id),
  round_id uuid not null references public.su_rounds (id),
  policy_id uuid not null,
  version_id uuid not null,
  version_number integer not null,
  purpose text not null,
  round_no integer not null,
  staff_id uuid not null,
  staff_name text not null,
  -- Signed in: whose login. From a private link: which link.
  profile_id uuid,
  link_id uuid,
  wording text not null,
  -- What they drew (lines on a 600 x 200 box) or the name they typed.
  mark jsonb not null,
  signed_at timestamptz not null default now(),
  unique (staff_id, version_id, purpose, round_no),
  check ((profile_id is null) <> (link_id is null))
);

create table if not exists public.su_feedback (
  id uuid primary key default gen_random_uuid(),
  round_id uuid references public.su_rounds (id),
  edition_id uuid references public.su_editions (id) on delete set null,
  assignment_id uuid references public.su_assignments (id),
  staff_id uuid references public.staff (id) on delete set null,
  staff_name text not null,
  kind text not null check (kind in ('suggestion', 'question', 'korero', 'say')),
  body text not null default '' check (char_length(body) <= 4000),
  visible_to uuid[] not null check (cardinality(visible_to) > 0),
  status text not null default 'open' check (status in ('open', 'answered', 'resolved', 'deferred')),
  owner uuid,
  follow_up_on date,
  client_key uuid not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind = 'korero' or char_length(btrim(body)) > 0)
);
create index if not exists su_feedback_round on public.su_feedback (round_id);

create table if not exists public.su_messages (
  id uuid primary key default gen_random_uuid(),
  feedback_id uuid not null references public.su_feedback (id),
  from_lead boolean not null,
  author uuid not null,
  author_name text not null,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists su_messages_feedback on public.su_messages (feedback_id, created_at);

-- A conversation or paper copy, recorded by a manager. Never a signature.
create table if not exists public.su_offline (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.su_rounds (id),
  who text not null check (who in ('staff', 'whanau')),
  staff_id uuid references public.staff (id) on delete set null,
  staff_name text,
  what text not null check (what in ('invited', 'contributed', 'read')),
  channel text not null check (channel in ('in_person', 'paper', 'phone', 'hui', 'email', 'other')),
  happened_on date not null,
  summary text not null check (char_length(btrim(summary)) between 1 and 1500),
  recorded_by uuid not null,
  recorded_by_name text not null,
  recorded_at timestamptz not null default now(),
  check (who = 'staff' or staff_id is null)
);

create table if not exists public.su_decisions (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.su_rounds (id),
  decision text not null check (decision in ('change', 'no_change', 'deferred')),
  no_feedback boolean not null default false,
  themes text not null default '' check (char_length(themes) <= 2000),
  reason text not null check (char_length(btrim(reason)) between 1 and 2000),
  effective_on date,
  action_text text check (char_length(action_text) <= 600),
  action_owner text check (char_length(action_owner) <= 120),
  practice_check_on date,
  practice_checked_on date,
  practice_result text check (char_length(practice_result) <= 1500),
  decided_by uuid not null,
  decided_by_name text not null,
  decided_at timestamptz not null default now(),
  policy_review_id uuid references public.policy_reviews (id) on delete set null,
  staff_summary text check (char_length(staff_summary) <= 1000),
  summary_ok_by uuid,
  summary_ok_at timestamptz,
  include_next boolean not null default false,
  check (not include_next or (summary_ok_by is not null and char_length(btrim(coalesce(staff_summary, ''))) > 0))
);
create index if not exists su_decisions_round on public.su_decisions (round_id, decided_at desc);

create table if not exists public.su_deliveries (
  id uuid primary key default gen_random_uuid(),
  edition_id uuid references public.su_editions (id),
  revision_id uuid references public.su_revisions (id),
  kind text not null default 'update' check (kind in ('update', 'reminder', 'review', 'reply')),
  reminder_key text,
  staff_id uuid references public.staff (id) on delete set null,
  staff_name text not null,
  email text,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'held', 'unsure', 'not_emailed', 'skipped')),
  reason text,
  content jsonb,
  email_message_id uuid references public.email_messages (id) on delete set null,
  claimed_at timestamptz,
  attempts integer not null default 0,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  check (kind = 'update' or reminder_key is not null)
);
-- One copy of an update for each person, ever; one reminder for each reason.
create unique index if not exists su_deliveries_one_copy on public.su_deliveries (edition_id, staff_id) where kind = 'update';
create unique index if not exists su_deliveries_one_reminder on public.su_deliveries (reminder_key, staff_id) where kind <> 'update';
create index if not exists su_deliveries_queue on public.su_deliveries (status) where status in ('queued', 'sending');

-- The private link in one person's email. Whoever holds it can read that
-- person's update and sign as them, so it ends by itself, can be cancelled, and
-- is never shown to anyone in management. A link for a private reply opens
-- that one conversation and nothing else; other links never show what was said.
create table if not exists public.su_links (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references public.su_deliveries (id),
  attempt text not null default '',
  staff_id uuid not null references public.staff (id) on delete cascade,
  edition_id uuid references public.su_editions (id),
  feedback_id uuid references public.su_feedback (id),
  token text not null unique default (replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) check (token ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz,
  ended_reason text,
  unique (delivery_id, attempt)
);
create index if not exists su_links_staff on public.su_links (staff_id);

-- What happened, when and by whom. Never holds what someone wrote.
create table if not exists public.su_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  actor_name text,
  action text not null,
  edition_id uuid,
  round_id uuid,
  subject_id uuid,
  detail text
);
create index if not exists su_events_edition on public.su_events (edition_id, at);
create index if not exists su_events_round on public.su_events (round_id, at);

do $$ declare t text; begin
  foreach t in array array['su_settings','su_access','su_editions','su_revisions','su_items','su_occasions','su_rounds','su_round_leads','su_edition_rounds','su_assignments','su_signatures','su_feedback','su_messages','su_offline','su_decisions','su_deliveries','su_events', 'su_links'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- Signatures, approved copies and the record of what happened can't be altered.
create or replace function public.su_no_change() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'su_revisions' and tg_op = 'UPDATE' then
    -- Only "ended" may be filled in.
    if to_jsonb(new) - array['ended_at', 'ended_reason'] = to_jsonb(old) - array['ended_at', 'ended_reason'] then return new; end if;
  end if;
  raise exception 'This record is kept exactly as it was made.' using errcode = '42501';
end $$;
drop trigger if exists su_signatures_fixed on public.su_signatures;
create trigger su_signatures_fixed before update or delete on public.su_signatures for each row execute function public.su_no_change();
drop trigger if exists su_revisions_fixed on public.su_revisions;
create trigger su_revisions_fixed before update or delete on public.su_revisions for each row execute function public.su_no_change();
drop trigger if exists su_events_fixed on public.su_events;
create trigger su_events_fixed before update or delete on public.su_events for each row execute function public.su_no_change();

-- A staff update copy in email history can't be edited, resent or deleted
-- through the ordinary email tools.
create or replace function public.email_messages_staff_update_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and (
       (tg_op <> 'DELETE' and new.template_key = 'staff_update') or (tg_op <> 'INSERT' and old.template_key = 'staff_update')) then
    raise exception 'This is a copy of the monthly staff update. Manage it in Email → Staff Update.' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists trg_email_messages_staff_update_guard on public.email_messages;
create trigger trg_email_messages_staff_update_guard before insert or update or delete on public.email_messages
  for each row execute function public.email_messages_staff_update_guard();

-- ---------------------------------------------------------------------------
-- 3. Small helpers
-- ---------------------------------------------------------------------------
create or replace function public.su_now() returns timestamptz language sql stable set search_path = public as $$ select now() $$;
create or replace function public.su_today() returns date language sql stable set search_path = public as $$ select (su_now() at time zone 'Pacific/Auckland')::date $$;
create or replace function public.su_fail(p_message text, p_code text default '22023') returns void language plpgsql set search_path = public as $$
begin raise exception '%', p_message using errcode = p_code; end $$;
create or replace function public.su_txt(p jsonb, k text, maxlen integer) returns text language plpgsql immutable set search_path = public as $$
declare v text := btrim(coalesce(p ->> k, '')); begin
  if char_length(v) > maxlen then raise exception 'That''s too long: keep it to % characters.', maxlen using errcode = '22023'; end if;
  return v;
end $$;
create or replace function public.su_date(p jsonb, k text) returns date language plpgsql immutable set search_path = public as $$
begin
  if nullif(p ->> k, '') is null then return null; end if;
  if (p ->> k) !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Enter a valid date.' using errcode = '22023'; end if;
  return (p ->> k)::date;
exception when datetime_field_overflow or invalid_datetime_format then raise exception 'Enter a valid date.' using errcode = '22023';
end $$;
create or replace function public.su_uuids(p jsonb) returns uuid[] language sql immutable set search_path = public as $$
  select coalesce(array_agg(distinct v::uuid), '{}') from jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) v where v ~ '^[0-9a-fA-F-]{36}$' $$;
create or replace function public.su_texts(p jsonb) returns text[] language sql immutable set search_path = public as $$
  select coalesce(array_agg(distinct left(v, 60)), '{}') from jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) v $$;

create or replace function public.su_is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active and role::text = 'admin') $$;
create or replace function public.su_can_approve() returns boolean language sql stable security definer set search_path = public as $$
  select su_is_admin() or (is_management() and exists (select 1 from su_access where profile_id = auth.uid() and can_approve)) $$;
create or replace function public.su_need_management() returns void language plpgsql stable security definer set search_path = public as $$
begin if not is_management() then raise exception 'This needs a manager or admin login.' using errcode = '42501'; end if; end $$;
create or replace function public.su_need_approver() returns void language plpgsql stable security definer set search_path = public as $$
begin if not su_can_approve() then raise exception 'You can prepare the staff update, but approving, scheduling and reminding needs an admin, or a manager an admin has given that permission to.' using errcode = '42501'; end if; end $$;
create or replace function public.su_name(p uuid) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select full_name from profiles where id = p), 'Earlydesk') $$;
/* The staff member asking: their own login, or the private link su_by_link has just checked. Only the server can reach su_by_link. */
create or replace function public.su_link_id() returns uuid language sql stable set search_path = public as $$
  select case when auth.uid() is null then nullif(current_setting('su.link', true), '')::uuid end $$;
create or replace function public.su_me() returns uuid language sql stable security definer set search_path = public as $$
  select case when auth.uid() is not null then (case when is_staff_login() then my_staff_id() end) else (select l.staff_id from su_links l join staff s on s.id = l.staff_id and s.status::text = 'active' where l.id = su_link_id() and l.ended_at is null and l.expires_at > su_now()) end $$;
create or replace function public.su_log(p_action text, p_edition uuid, p_round uuid default null, p_subject uuid default null, p_detail text default null) returns void
language sql security definer set search_path = public as $$
  insert into su_events (at, actor, actor_name, action, edition_id, round_id, subject_id, detail) values (su_now(), auth.uid(), case when auth.uid() is not null then su_name(auth.uid()) else coalesce((select full_name from staff where id = su_me()), 'Earlydesk') end, p_action, p_edition, p_round, p_subject, left(p_detail, 300)) $$;

/* The last day of the leave someone is on (joined-up leave counts as one), or null. */
create or replace function public.su_leave_until(p_staff uuid, p_on date) returns date language plpgsql stable security definer set search_path = public as $$
declare v date; d date := p_on; begin
  loop
    select max(end_date) into v from staff_leave where staff_id = p_staff and status = 'approved' and leave_type::text not in ('ph_worked', 'unavailable', 'day_off')
      and start_time is null and start_date <= d and end_date >= d;
    exit when v is null;
    d := v + 1;
    while extract(isodow from d) > 5 loop d := d + 1; end loop;
  end loop;
  if d = p_on then return null; end if;
  select max(end_date) into v from staff_leave where staff_id = p_staff and status = 'approved' and end_date < d and end_date >= p_on;
  return v;
end $$;

/* Why a review can't be signed any more: the document isn't the one that was assigned, or null when it still is. */
create or replace function public.su_stale(p_round uuid) returns text language sql stable security definer set search_path = public as $$
  select case
    when v.id is null or p.id is null then 'This document is no longer available.'
    when p.status::text <> 'active' then 'This policy has been archived.'
    when r.purpose = 'draft_review' and v.status::text = 'approved' then 'Version ' || r.version_number || ' has now been approved, so the draft review has finished.'
    when r.purpose = 'draft_review' and n.id is not null then 'A newer ' || case when n.status::text = 'approved' then 'approved copy' else 'draft' end || ' (version ' || n.version_number || ') has replaced version ' || r.version_number || '.'
    when r.purpose = 'approved_read' and p.current_version_id is distinct from r.version_id then 'Version ' || r.version_number || ' is no longer the approved copy.'
  end
  from su_rounds r left join policies p on p.id = r.policy_id left join policy_versions v on v.id = r.version_id
  left join lateral (select id, version_number, status from policy_versions x where x.policy_id = r.policy_id and x.version_number > r.version_number order by version_number desc limit 1) n on true
  where r.id = p_round $$;

/* One plain state for one person's review. */
create or replace function public.su_state(p_assignment uuid) returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from su_signatures s where s.assignment_id = a.id) then 'signed'
    when a.state = 'removed' then 'removed'
    when r.status = 'withdrawn' then 'withdrawn'
    when r.status = 'replaced' or (r.status in ('planned', 'open') and su_stale(r.id) is not null) then 'superseded'
    when a.state = 'deferred' then 'deferred'
    when r.status in ('closed', 'decided') then 'closed'
    when su_today() < r.opens_on then 'upcoming'
    when su_leave_until(a.staff_id, su_today()) is not null then 'away'
    when su_today() > coalesce(a.due_on, r.due_on) then 'overdue'
    else 'awaiting' end
  from su_assignments a join su_rounds r on r.id = a.round_id where a.id = p_assignment $$;

/* Rooms and roles someone works in around a month: their own room, and the published roster. */
create or replace function public.su_places(p_staff uuid, p_month date) returns table (rooms uuid[], roles text[]) language sql stable security definer set search_path = public as $$
  with s as (select * from staff where id = p_staff),
  sh as (select x.room_id, x.cover_room_id, x.role from roster_shifts x join roster_weeks w on w.id = x.week_id and w.status::text = 'approved'
         where x.staff_id = p_staff and x.shift_date between p_month - 28 and p_month + 31),
  rm as (select room_id id from s union select room_id from sh union select cover_room_id from sh)
  select coalesce((select array_agg(distinct rm.id) from rm join roster_rooms rr on rr.id = rm.id where lower(rr.name) <> 'float'), '{}'),
    coalesce((select array_agg(distinct t) from (
      select 'float' t from rm join roster_rooms rr on rr.id = rm.id where lower(rr.name) = 'float'
      union select lower(role) from sh where role in ('float', 'admin')
      union select 'reliever' from s where is_relief
      union select 'admin' from s where role ~* '\m(admin|administrator|office)\M'
      union select 'permanent' from s where not is_relief) q), '{}') $$;

/* Everyone an update would go to, with anything that stops their email. */
create or replace function public.su_people(p_edition uuid) returns table (staff_id uuid, name text, email text, profile_id uuid, rooms uuid[], roles text[], issue text, has_login boolean)
language sql stable security definer set search_path = public as $$
  with e as (select * from su_editions where id = p_edition),
  a as (select su_uuids(audience -> 'relievers') relievers, su_uuids(audience -> 'rooms') rooms, su_texts(audience -> 'roles') roles, su_uuids(audience -> 'include') inc, su_uuids(audience -> 'exclude') exc, audience ->> 'mode' mode, month from e),
  c as (select s.*, pl.rooms pr, pl.roles pl from staff s cross join a cross join lateral su_places(s.id, a.month) pl
        where s.status::text = 'active' and not (s.id = any (a.exc))
          and (s.id = any (a.inc) or ((not s.is_relief or s.id = any (a.relievers)) and (a.mode = 'all' or pl.rooms && a.rooms or pl.roles && a.roles))))
  select c.id, c.full_name, nullif(btrim(c.email), ''), p.id, c.pr, c.pl,
    case when nullif(btrim(c.email), '') is null then 'No email address on their staff record'
         when btrim(c.email) !~ '^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$' then 'Their email address isn''t valid'
         when exists (select 1 from staff o where o.id <> c.id and o.status::text = 'active' and lower(btrim(o.email)) = lower(btrim(c.email))) then 'Another staff member has the same email address'
         when exists (select 1 from profiles f where f.role::text = 'whanau' and lower(f.email) = lower(btrim(c.email))) then 'This address belongs to a family login' end,
    p.id is not null
  from c left join profiles p on p.staff_id = c.id and p.active and p.role::text <> 'whanau'
  order by c.full_name, c.id $$;

create or replace function public.su_leads_json(p_round uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name), '[]') from su_round_leads l join profiles p on p.id = l.profile_id where l.round_id = p_round and p.active $$;

-- Adds anyone receiving the update to a review set to "everyone receiving it".
-- Someone already assigned keeps their place, signature and dates.
create or replace function public.su_sync_assigned(p_edition uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into su_assignments (round_id, staff_id, staff_name, edition_id)
    select r.id, p.staff_id, p.name, p_edition from su_edition_rounds er join su_rounds r on r.id = er.round_id and r.assign_mode = 'recipients' and r.status in ('planned', 'open')
    cross join su_people(p_edition) p where er.edition_id = p_edition
    on conflict (round_id, staff_id) do nothing;
  -- Not yet released, and no longer receiving it.
  delete from su_assignments a using su_edition_rounds er, su_rounds r where er.edition_id = p_edition and r.id = er.round_id and a.round_id = r.id and r.assign_mode = 'recipients'
    and a.published_at is null and not exists (select 1 from su_people(p_edition) p where p.staff_id = a.staff_id);
end $$;

-- ---------------------------------------------------------------------------
-- 4. What an update says, exactly (used for previews, approval and sending)
-- ---------------------------------------------------------------------------
create or replace function public.su_snapshot(p_edition uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'edition', jsonb_build_object('id', e.id, 'kind', e.kind, 'month', e.month, 'title', e.title, 'subject', e.subject, 'preheader', e.preheader, 'greeting', e.greeting, 'intro', e.intro,
      'signoff', e.signoff, 'signoffNames', e.signoff_names, 'replyLead', case when lp.id is null then null else jsonb_build_object('id', lp.id, 'name', lp.full_name) end, 'remindDays', e.remind_days),
    'rounds', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'policyId', r.policy_id, 'versionId', r.version_id, 'policyTitle', r.policy_title, 'version', r.version_number, 'purpose', r.purpose,
        'heading', r.heading, 'scenario', r.scenario, 'question', r.question, 'about', r.about, 'changeSummary', r.change_summary, 'opensOn', r.opens_on, 'dueOn', r.due_on, 'feedbackUntil', r.feedback_until,
        'minutes', r.reading_minutes, 'leads', su_leads_json(r.id)) order by er.position, r.opens_on, r.policy_title)
      from su_edition_rounds er join su_rounds r on r.id = er.round_id where er.edition_id = e.id and r.status in ('planned', 'open')), '[]'),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'section', i.section, 'kind', i.kind, 'title', i.title, 'body', i.body, 'startsOn', i.starts_on, 'endsOn', i.ends_on, 'observedOn', i.observed_on,
        'prep', i.prep, 'lead', i.lead, 'deadline', i.deadline, 'rooms', to_jsonb(i.rooms), 'roles', to_jsonb(i.roles), 'sourceType', i.source_type, 'sourceId', i.source_id) order by i.position, i.created_at, i.id)
      from su_items i where i.edition_id = e.id and i.state = 'included'), '[]'),
    'people', coalesce((select jsonb_agg(jsonb_build_object('staffId', p.staff_id, 'name', p.name, 'email', p.email, 'hasLogin', p.has_login, 'issue', p.issue, 'rooms', to_jsonb(p.rooms), 'roles', to_jsonb(p.roles),
        'assigned', coalesce((select jsonb_object_agg(a.round_id, a.id) from su_assignments a join su_edition_rounds er on er.round_id = a.round_id and er.edition_id = e.id where a.staff_id = p.staff_id and a.state <> 'removed'
           and not exists (select 1 from su_signatures s where s.assignment_id = a.id)), '{}')) order by p.name, p.staff_id)
      from su_people(e.id) p), '[]'))
  from su_editions e left join profiles lp on lp.id = e.reply_lead and lp.active where e.id = p_edition $$;

/* Changes whenever anything that would be sent, or who gets it, changes. */
create or replace function public.su_fingerprint(p_edition uuid) returns text language sql stable security definer set search_path = public as $$
  select md5((su_snapshot(p_edition) || jsonb_build_object('at', (select send_date::text || ' ' || send_time::text from su_editions where id = p_edition)))::text) $$;

/* Everything that must be sorted out before this can be approved. */
create or replace function public.su_problems(p_edition uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare e su_editions; out jsonb := '[]'; r record; n integer; begin
  select * into e from su_editions where id = p_edition;
  if btrim(e.subject) = '' then out := out || jsonb_build_object('key', 'subject', 'text', 'Add a subject.'); end if;
  if btrim(e.greeting) = '' then out := out || jsonb_build_object('key', 'greeting', 'text', 'Add a greeting.'); end if;
  if btrim(e.signoff_names) = '' then out := out || jsonb_build_object('key', 'signoff', 'text', 'Say who it''s from in the sign-off.'); end if;
  if e.send_date is null then out := out || jsonb_build_object('key', 'send', 'text', 'Choose a send date.');
  elsif (e.send_date + e.send_time) at time zone 'Pacific/Auckland' < su_now() + interval '2 minutes' then out := out || jsonb_build_object('key', 'send', 'text', 'The send time has passed. Choose another day or time.'); end if;
  if e.send_issue is not null then out := out || jsonb_build_object('key', 'send', 'text', e.send_issue); end if;
  select count(*) into n from su_people(p_edition) where issue is null;
  if n = 0 then out := out || jsonb_build_object('key', 'people', 'text', 'Nobody would receive this. Check who it''s for.'); end if;
  select count(*) into n from su_items where edition_id = p_edition and state = 'included' and needs_ok and ok_by is null;
  if n > 0 then out := out || jsonb_build_object('key', 'ok', 'text', 'Confirm you''ve asked before naming someone or using their words.'); end if;
  select count(*) into n from su_items where edition_id = p_edition and state = 'included' and btrim(title) = '' and btrim(body) = '';
  if n > 0 then out := out || jsonb_build_object('key', 'empty', 'text', 'An item has no words yet. Fill it in or take it out.'); end if;
  select count(*) into n from su_items where edition_id = p_edition and state = 'included' and (source_gone or source_new is not null);
  if n > 0 then out := out || jsonb_build_object('key', 'changed', 'text', 'A calendar item changed after it was added. Check it.'); end if;
  select count(*) into n from su_items where edition_id = p_edition and state = 'included' and (title || body || coalesce(prep, '')) ~ '\[[^\]]+\]|\{\{';
  if n > 0 or (e.intro || e.subject || e.signoff) ~ '\[[^\]]+\]|\{\{' then out := out || jsonb_build_object('key', 'blank', 'text', 'Fill in the words in [square brackets].'); end if;
  for r in select x.*, su_stale(x.id) stale, (select count(*) from su_round_leads l join profiles p on p.id = l.profile_id and p.active where l.round_id = x.id) leads from su_edition_rounds er join su_rounds x on x.id = er.round_id where er.edition_id = p_edition and x.status in ('planned', 'open') loop
    if r.stale is not null then out := out || jsonb_build_object('key', 'round:' || r.id, 'text', r.policy_title || ': ' || r.stale); end if;
    if r.leads = 0 then out := out || jsonb_build_object('key', 'round:' || r.id, 'text', r.policy_title || ': choose a review lead.'); end if;
    if e.send_date is not null and r.due_on <= e.send_date then out := out || jsonb_build_object('key', 'round:' || r.id, 'text', r.policy_title || ': it''s due before staff would hear about it.'); end if;
  end loop;
  return out;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Preparing and editing (admin and manager logins)
-- ---------------------------------------------------------------------------
create or replace function public.su_prepare(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_month date := su_date(p, 'month'); s su_settings; v_id uuid; v_new boolean := true; begin
  if auth.uid() is not null then perform su_need_management(); end if;
  if v_month is null or extract(day from v_month) <> 1 then perform su_fail('Choose a month.'); end if;
  if v_month < (date_trunc('month', su_today())::date) or v_month > (date_trunc('month', su_today()) + interval '3 months')::date then perform su_fail('Choose this month or one of the next three.'); end if;
  select * into s from su_settings;
  insert into su_editions (month, title, subject, preheader, signoff, signoff_names, reply_lead, send_date, send_time, send_issue, prepared_by, prepared_at, created_by, updated_at)
    values (v_month, su_txt(p, 'title', 120), su_txt(p, 'subject', 150), su_txt(p, 'preheader', 200), s.signoff, s.signoff_names, s.reply_lead, su_date(p, 'sendDate'), s.send_time, nullif(su_txt(p, 'sendIssue', 300), ''),
      case when auth.uid() is null then 'schedule' else 'person' end, su_now(), auth.uid(), su_now())
    on conflict (month) where kind = 'monthly' do nothing returning id into v_id;
  if v_id is null then
    v_new := false;
    select id into v_id from su_editions where month = v_month and kind = 'monthly';
  else
    perform su_log('prepared', v_id, null, null, to_char(v_month, 'YYYY-MM'));
  end if;
  return jsonb_build_object('id', v_id, 'created', v_new);
end $$;

/* A separate correction to an update that's already gone out. It needs its own approval. */
create or replace function public.su_correction(p_edition uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare e su_editions; v_id uuid; begin
  perform su_need_management();
  select * into e from su_editions where id = p_edition;
  if e.id is null or e.status <> 'published' then perform su_fail('A correction can only follow an update that has gone out.'); end if;
  select id into v_id from su_editions where parent_id = e.id and status <> 'published';
  if v_id is null then
    insert into su_editions (month, kind, parent_id, title, subject, greeting, signoff, signoff_names, reply_lead, send_date, send_time, audience, created_by)
      values (e.month, 'correction', e.id, left('Correction · ' || e.title, 120), left('A correction to ' || e.subject, 150), e.greeting, e.signoff, e.signoff_names, e.reply_lead, null, e.send_time, e.audience, auth.uid()) returning id into v_id;
    perform su_log('correction started', v_id);
  end if;
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.su_lock_draft(p_id uuid, p_version integer) returns su_editions language plpgsql security definer set search_path = public as $$
declare e su_editions; begin
  select * into e from su_editions where id = p_id for update;
  if e.id is null then perform su_fail('This update couldn''t be found.', 'P0002'); end if;
  if e.status = 'scheduled' then perform su_fail('This update is approved and scheduled. Choose Cancel schedule & edit first.'); end if;
  if e.status = 'published' then perform su_fail('This update has gone out, so it can''t be changed. You can prepare a separate correction.'); end if;
  if p_version is not null and e.version <> p_version then perform su_fail('Someone else has changed this update since you opened it.', '40001'); end if;
  return e;
end $$;

create or replace function public.su_save(p_id uuid, p_version integer, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare e su_editions; it jsonb; v_pos integer := 0; v_ids uuid[] := '{}'; v uuid; aud jsonb; begin
  perform su_need_management();
  e := su_lock_draft(p_id, p_version);
  aud := p -> 'audience';
  update su_editions set
    subject = case when p ? 'subject' then su_txt(p, 'subject', 150) else subject end,
    preheader = case when p ? 'preheader' then su_txt(p, 'preheader', 200) else preheader end,
    greeting = case when p ? 'greeting' then su_txt(p, 'greeting', 120) else greeting end,
    intro = case when p ? 'intro' then su_txt(p, 'intro', 2000) else intro end,
    signoff = case when p ? 'signoff' then su_txt(p, 'signoff', 300) else signoff end,
    signoff_names = case when p ? 'signoffNames' then su_txt(p, 'signoffNames', 120) else signoff_names end,
    reply_lead = case when p ? 'replyLead' then (select id from profiles where id = nullif(p ->> 'replyLead', '')::uuid and active and role::text in ('admin', 'manager')) else reply_lead end,
    send_date = case when p ? 'sendDate' then su_date(p, 'sendDate') else send_date end,
    send_time = case when p ? 'sendTime' and (p ->> 'sendTime') ~ '^([01]\d|2[0-3]):[0-5]\d$' then (p ->> 'sendTime')::time else send_time end,
    send_issue = case when p ? 'sendIssue' then nullif(su_txt(p, 'sendIssue', 300), '') else send_issue end,
    remind_days = case when p ? 'remindDays' then nullif(p ->> 'remindDays', '')::integer else remind_days end,
    audience = case when jsonb_typeof(aud) = 'object' then jsonb_build_object('mode', case when aud ->> 'mode' = 'selected' then 'selected' else 'all' end, 'relievers', to_jsonb(su_uuids(aud -> 'relievers')), 'rooms', to_jsonb(su_uuids(aud -> 'rooms')),
      'roles', to_jsonb(su_texts(aud -> 'roles')), 'include', to_jsonb(su_uuids(aud -> 'include')), 'exclude', to_jsonb(su_uuids(aud -> 'exclude'))) else audience end,
    version = version + 1, updated_at = su_now(), updated_by = auth.uid()
    where id = p_id returning * into e;
  if jsonb_typeof(p -> 'items') = 'array' then
    if jsonb_array_length(p -> 'items') > 80 then perform su_fail('That''s too many items for one update.'); end if;
    for it in select * from jsonb_array_elements(p -> 'items') loop
      v := (it ->> 'id')::uuid; v_pos := v_pos + 1; v_ids := v_ids || v;
      insert into su_items (id, edition_id, section, kind, source_type) values (v, p_id, it ->> 'section', nullif(su_txt(it, 'kind', 40), ''), case when it ->> 'sourceType' = 'starter' then 'starter' else 'manual' end) on conflict (id) do nothing;
      update su_items set
        edited = edited or title is distinct from su_txt(it, 'title', 160) or body is distinct from su_txt(it, 'body', 1500),
        title = su_txt(it, 'title', 160), body = su_txt(it, 'body', 1500),
        starts_on = su_date(it, 'startsOn'), ends_on = su_date(it, 'endsOn'), observed_on = su_date(it, 'observedOn'), deadline = su_date(it, 'deadline'),
        prep = nullif(su_txt(it, 'prep', 300), ''), lead = nullif(su_txt(it, 'lead', 120), ''),
        rooms = su_uuids(it -> 'rooms'), roles = su_texts(it -> 'roles'),
        state = case when it ->> 'state' in ('suggested', 'included', 'dismissed') then it ->> 'state' else state end,
        needs_ok = section = 'thanks' or coalesce((it ->> 'needsOk')::boolean, needs_ok),
        ok_by = case when coalesce((it ->> 'ok')::boolean, false) then coalesce(ok_by, auth.uid()) end,
        source_state = case when coalesce((it ->> 'accept')::boolean, false) and source_new is not null then source_new - array['title_', 'body_', 'startsOn_', 'endsOn_'] else source_state end,
        source_new = case when coalesce((it ->> 'accept')::boolean, false) then null else source_new end,
        position = v_pos, updated_at = su_now()
        where id = v and edition_id = p_id;
      if not found then perform su_fail('That item belongs to another update.'); end if;
    end loop;
    delete from su_items where edition_id = p_id and source_id is null and not (id = any (v_ids));
  end if;
  return jsonb_build_object('version', e.version, 'savedAt', e.updated_at);
end $$;

/* Suggestions from the calendar, holidays, occasions and past decisions. Adds new ones, flags what changed, and never touches anyone's wording. */
create or replace function public.su_suggest(p_id uuid, p_items jsonb, p_checked text[]) returns jsonb language plpgsql security definer set search_path = public as $$
declare e su_editions; it jsonb; x su_items; v_added integer := 0; v_changed integer := 0; v_gone integer := 0; v_keys text[] := '{}'; begin
  if auth.uid() is not null then perform su_need_management(); end if;
  e := su_lock_draft(p_id, null);
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]')) loop
    if coalesce(it ->> 'sourceType', '') not in ('event', 'holiday', 'occasion', 'outcome') or coalesce(it ->> 'sourceId', '') = '' then continue; end if;
    v_keys := v_keys || ((it ->> 'sourceType') || '|' || (it ->> 'sourceId'));
    select * into x from su_items where edition_id = p_id and source_type = it ->> 'sourceType' and source_id = it ->> 'sourceId' for update;
    if x.id is null then
      insert into su_items (edition_id, section, kind, title, body, starts_on, ends_on, observed_on, prep, lead, deadline, source_type, source_id, source_label, source_href, why, source_state, state, position)
        values (p_id, it ->> 'section', nullif(it ->> 'kind', ''), left(coalesce(it ->> 'title', ''), 160), left(coalesce(it ->> 'body', ''), 1500), su_date(it, 'startsOn'), su_date(it, 'endsOn'), su_date(it, 'observedOn'),
          nullif(left(it ->> 'prep', 300), ''), nullif(left(it ->> 'lead', 120), ''), su_date(it, 'deadline'), it ->> 'sourceType', it ->> 'sourceId', left(it ->> 'sourceLabel', 200), left(it ->> 'sourceHref', 300), left(it ->> 'why', 300), it -> 'sourceState',
          case when coalesce((it ->> 'include')::boolean, false) then 'included' else 'suggested' end, 100 + coalesce((it ->> 'order')::integer, 0));
      v_added := v_added + 1;
    elsif x.source_state is distinct from (it -> 'sourceState') then
      if x.edited or x.state = 'included' then
        update su_items set source_new = (it -> 'sourceState') || jsonb_build_object('title_', it ->> 'title', 'body_', it ->> 'body', 'startsOn_', it ->> 'startsOn', 'endsOn_', it ->> 'endsOn'), source_gone = false where id = x.id;
      else
        update su_items set title = left(coalesce(it ->> 'title', ''), 160), body = left(coalesce(it ->> 'body', ''), 1500), starts_on = su_date(it, 'startsOn'), ends_on = su_date(it, 'endsOn'), observed_on = su_date(it, 'observedOn'), source_state = it -> 'sourceState', source_new = null, source_gone = false where id = x.id;
      end if;
      v_changed := v_changed + 1;
    else
      update su_items set source_new = null, source_gone = false, why = left(it ->> 'why', 300) where id = x.id and (source_new is not null or source_gone);
    end if;
  end loop;
  -- Only a source that was actually read can say something has gone.
  for x in select * from su_items where edition_id = p_id and source_type = any (coalesce(p_checked, '{}')) and source_id is not null and not ((source_type || '|' || source_id) = any (v_keys)) and not source_gone loop
    if x.state = 'included' or x.edited then update su_items set source_gone = true where id = x.id; else delete from su_items where id = x.id; end if;
    v_gone := v_gone + 1;
  end loop;
  if v_added + v_changed + v_gone > 0 then update su_editions set version = version + 1, updated_at = su_now() where id = p_id returning * into e; end if;
  return jsonb_build_object('added', v_added, 'changed', v_changed, 'gone', v_gone, 'version', e.version);
end $$;

-- ---------------------------------------------------------------------------
-- 6. Policy reviews
-- ---------------------------------------------------------------------------
create or replace function public.su_save_round(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare r su_rounds; v policy_versions; pol policies; v_ed uuid := nullif(p ->> 'editionId', '')::uuid; v_leads uuid[] := su_uuids(p -> 'leads'); v_id uuid := nullif(p ->> 'id', '')::uuid; v_cmp uuid := nullif(p ->> 'compareVersionId', '')::uuid; v_purpose text; v_fb date; begin
  perform su_need_management();
  if v_ed is not null then perform su_lock_draft(v_ed, null); end if;
  if cardinality(v_leads) = 0 or exists (select 1 from unnest(v_leads) l where not exists (select 1 from profiles pr where pr.id = l and pr.active and pr.role::text in ('admin', 'manager'))) then
    perform su_fail('Choose at least one review lead with a manager or admin login.');
  end if;
  if su_date(p, 'opensOn') is null or su_date(p, 'dueOn') is null then perform su_fail('Choose when the review opens and when it''s due.'); end if;
  if su_date(p, 'dueOn') < su_date(p, 'opensOn') then perform su_fail('The due date can''t be before it opens.'); end if;
  v_fb := coalesce(su_date(p, 'feedbackUntil'), su_date(p, 'dueOn'));
  if v_fb < su_date(p, 'opensOn') then perform su_fail('Feedback can''t close before the review opens.'); end if;
  if su_date(p, 'decisionOn') < v_fb then perform su_fail('Plan the decision for after feedback closes.'); end if;

  if v_id is not null then
    select * into r from su_rounds where id = v_id for update;
    if r.id is null then perform su_fail('This review couldn''t be found.', 'P0002'); end if;
    if r.version <> coalesce((p ->> 'version')::integer, r.version) then perform su_fail('Someone else has changed this review since you opened it.', '40001'); end if;
    if r.status not in ('planned', 'open') then perform su_fail('This review has finished, so it can''t be changed.'); end if;
    if exists (select 1 from su_edition_rounds er join su_editions e on e.id = er.edition_id and e.status = 'scheduled' where er.round_id = r.id) then perform su_fail('This review is in an approved update. Choose Cancel schedule & edit first.'); end if;
    update su_rounds set
      heading = case when status = 'planned' then su_txt(p, 'heading', 120) else heading end,
      scenario = case when status = 'planned' then su_txt(p, 'scenario', 800) else scenario end,
      question = case when status = 'planned' then su_txt(p, 'question', 300) else question end,
      about = case when status = 'planned' then su_txt(p, 'about', 600) else about end,
      change_summary = case when status = 'planned' then su_txt(p, 'changeSummary', 1500) else change_summary end,
      opens_on = case when status = 'planned' then su_date(p, 'opensOn') else opens_on end,
      reading_minutes = nullif(p ->> 'minutes', '')::integer,
      due_on = su_date(p, 'dueOn'), feedback_until = v_fb, decision_on = su_date(p, 'decisionOn'), practice_check_on = su_date(p, 'practiceCheckOn'),
      version = version + 1, updated_at = su_now() where id = v_id returning * into r;
  else
    select * into v from policy_versions where id = nullif(p ->> 'versionId', '')::uuid;
    select * into pol from policies where id = v.policy_id;
    if v.id is null or pol.id is null or pol.status::text <> 'active' then perform su_fail('Choose a policy and the exact version.'); end if;
    v_purpose := case when v.status::text = 'approved' then 'approved_read' else 'draft_review' end;
    if v_purpose = 'approved_read' and pol.current_version_id is distinct from v.id then perform su_fail('That version isn''t the approved copy any more.'); end if;
    if v_purpose = 'draft_review' and exists (select 1 from policy_versions x where x.policy_id = pol.id and x.version_number > v.version_number) then perform su_fail('There''s a newer version of this policy. Choose that one.'); end if;
    -- An open review of the same version comes back as it is, never as a copy.
    select * into r from su_rounds where policy_id = pol.id and version_id = v.id and purpose = v_purpose and status in ('planned', 'open') limit 1;
    if r.id is null then
      if v_cmp is not null and v_cmp is distinct from pol.current_version_id then v_cmp := null; end if;
      insert into su_rounds (policy_id, version_id, version_number, policy_title, purpose, round_no, heading, scenario, question, about, change_summary, compare_version_id, opens_on, due_on, feedback_until, decision_on, practice_check_on, reading_minutes, replaces, created_by)
        values (pol.id, v.id, v.version_number, pol.title, v_purpose, 1 + (select coalesce(max(round_no), 0) from su_rounds where policy_id = pol.id and version_id = v.id and purpose = v_purpose),
          su_txt(p, 'heading', 120), su_txt(p, 'scenario', 800), su_txt(p, 'question', 300), su_txt(p, 'about', 600), su_txt(p, 'changeSummary', 1500), case when v_purpose = 'draft_review' then v_cmp end,
          su_date(p, 'opensOn'), su_date(p, 'dueOn'), v_fb, su_date(p, 'decisionOn'), su_date(p, 'practiceCheckOn'), nullif(p ->> 'minutes', '')::integer, nullif(p ->> 'replaces', '')::uuid, auth.uid()) returning * into r;
      perform su_log('review planned', v_ed, r.id);
    end if;
  end if;
  delete from su_round_leads where round_id = r.id and not (profile_id = any (v_leads));
  insert into su_round_leads (round_id, profile_id) select r.id, l from unnest(v_leads) l on conflict do nothing;
  if v_ed is not null then
    insert into su_edition_rounds (edition_id, round_id, position) values (v_ed, r.id, (select count(*) from su_edition_rounds where edition_id = v_ed)) on conflict do nothing;
    update su_editions set version = version + 1, updated_at = su_now() where id = v_ed;
  end if;
  if p ? 'assignees' then
    update su_rounds set assign_mode = case when jsonb_typeof(p -> 'assignees') = 'array' then 'chosen' else 'recipients' end where id = r.id;
    if jsonb_typeof(p -> 'assignees') = 'array' then
      delete from su_assignments where round_id = r.id and published_at is null and not (staff_id = any (su_uuids(p -> 'assignees')));
      insert into su_assignments (round_id, staff_id, staff_name, edition_id) select r.id, s.id, s.full_name, v_ed from staff s where s.id = any (su_uuids(p -> 'assignees')) and s.status::text = 'active' on conflict (round_id, staff_id) do nothing;
    end if;
  end if;
  if v_ed is not null then perform su_sync_assigned(v_ed); end if;
  return jsonb_build_object('id', r.id, 'version', r.version);
end $$;

/* Puts an open review in this update again, or takes one out. Nobody's progress changes. */
create or replace function public.su_attach_round(p_edition uuid, p_round uuid, p_on boolean) returns void language plpgsql security definer set search_path = public as $$
declare r su_rounds; begin
  perform su_need_management(); perform su_lock_draft(p_edition, null);
  select * into r from su_rounds where id = p_round for update;
  if r.id is null or r.status not in ('planned', 'open') then perform su_fail('This review has finished.'); end if;
  if p_on then
    insert into su_edition_rounds (edition_id, round_id, position) values (p_edition, p_round, (select count(*) from su_edition_rounds where edition_id = p_edition)) on conflict do nothing;
  else
    delete from su_edition_rounds where edition_id = p_edition and round_id = p_round;
    if r.status = 'planned' and not exists (select 1 from su_edition_rounds where round_id = p_round) then
      delete from su_assignments where round_id = p_round and published_at is null;
      update su_rounds set status = 'withdrawn', status_note = 'Taken out before it was shared.' where id = p_round;
    end if;
  end if;
  update su_editions set version = version + 1, updated_at = su_now() where id = p_edition;
  perform su_sync_assigned(p_edition);
end $$;

/* Ends a review early: a newer version replaces it, it's withdrawn, or it's closed (or reopened). Signatures and replies stay where they are. */
create or replace function public.su_end_round(p_round uuid, p_to text, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare r su_rounds; begin
  perform su_need_approver();
  select * into r from su_rounds where id = p_round for update;
  if r.id is null then perform su_fail('This review couldn''t be found.', 'P0002'); end if;
  if p_to not in ('replaced', 'withdrawn', 'closed', 'open') then perform su_fail('Choose what to do.'); end if;
  if p_to = 'open' then
    if r.status <> 'closed' then perform su_fail('Only a closed review can be reopened.'); end if;
    if su_stale(r.id) is not null then perform su_fail(su_stale(r.id)); end if;
  elsif r.status not in ('planned', 'open') then perform su_fail('This review has already finished.');
  elsif p_to in ('replaced', 'withdrawn') and btrim(coalesce(p_note, '')) = '' then perform su_fail('Say what changed, so staff know why.');
  end if;
  update su_rounds set status = p_to, status_note = nullif(left(btrim(coalesce(p_note, '')), 600), ''), version = version + 1, updated_at = su_now() where id = p_round;
  perform su_log('review ' || case when p_to = 'open' then 'reopened' else p_to end, null, p_round);
end $$;

/* Asks the same people to read a newer version straight away: a replaced draft, or the approved copy after a decision. A fresh review each time: no signature is ever carried over. */
create or replace function public.su_next_round(p_old uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare o su_rounds; n jsonb; v_new uuid; v_ed uuid; w su_assignments; begin
  perform su_need_approver();
  select * into o from su_rounds where id = p_old for update;
  if o.id is null or o.status = 'planned' then perform su_fail('That review hasn''t been shared yet, so change it in its update.'); end if;
  if nullif(p ->> 'versionId', '')::uuid is not distinct from o.version_id and (select status::text from policy_versions where id = o.version_id) = (case o.purpose when 'draft_review' then 'draft' else 'approved' end) then perform su_fail('That''s the version they''ve already been asked to read.'); end if;
  if su_txt(p, 'changeSummary', 1500) = '' then perform su_fail('Say what''s different, so people know what to look for.'); end if;
  if o.status = 'open' then perform su_end_round(p_old, 'replaced', su_txt(p, 'changeSummary', 600)); end if;
  n := su_save_round((p - 'id' - 'editionId' - 'assignees') || jsonb_build_object('replaces', p_old));
  v_new := (n ->> 'id')::uuid;
  select edition_id into v_ed from su_assignments where round_id = p_old and edition_id is not null limit 1;
  update su_rounds set status = 'open', assign_mode = 'chosen' where id = v_new;
  insert into su_assignments (round_id, staff_id, staff_name, edition_id, published_at, created_at)
    select v_new, a.staff_id, s.full_name, v_ed, su_now(), su_now() from su_assignments a join staff s on s.id = a.staff_id and s.status::text = 'active' where a.round_id = p_old and a.state <> 'removed' and a.published_at is not null on conflict (round_id, staff_id) do nothing;
  if v_ed is not null then insert into su_edition_rounds (edition_id, round_id, position) values (v_ed, v_new, (select count(*) from su_edition_rounds where edition_id = v_ed)) on conflict do nothing; end if;
  for w in select x.* from su_assignments x where x.round_id = v_new loop
    perform su_notify('review', w.staff_id, v_ed, 'review:' || v_new, jsonb_build_object('reviews', jsonb_build_array((select jsonb_build_object('assignmentId', w.id, 'policyTitle', r.policy_title, 'version', r.version_number, 'purpose', r.purpose, 'opensOn', r.opens_on, 'dueOn', r.due_on, 'minutes', r.reading_minutes) from su_rounds r where r.id = v_new))));
  end loop;
  perform su_log('new version shared', v_ed, v_new);
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Approving, cancelling
-- ---------------------------------------------------------------------------
create or replace function public.su_approve(p_id uuid, p_version integer, p_fingerprint text) returns jsonb language plpgsql security definer set search_path = public as $$
declare e su_editions; v_rev su_revisions; v_bad jsonb; v_at timestamptz; begin
  perform su_need_approver();
  e := su_lock_draft(p_id, p_version);
  perform su_sync_assigned(p_id);
  v_bad := su_problems(p_id);
  if jsonb_array_length(v_bad) > 0 then return jsonb_build_object('ok', false, 'reason', 'problems', 'problems', v_bad); end if;
  if su_fingerprint(p_id) is distinct from p_fingerprint then return jsonb_build_object('ok', false, 'reason', 'changed'); end if;
  v_at := (e.send_date + e.send_time) at time zone 'Pacific/Auckland';
  insert into su_revisions (edition_id, number, content, fingerprint, send_at, approved_by, approved_by_name, approved_at)
    values (p_id, 1 + (select count(*) from su_revisions where edition_id = p_id), su_snapshot(p_id), p_fingerprint, v_at, auth.uid(), su_name(auth.uid()), su_now()) returning * into v_rev;
  update su_editions set status = 'scheduled', revision_id = v_rev.id, hold_reason = null, held_at = null, version = version + 1, updated_at = su_now(), updated_by = auth.uid() where id = p_id;
  perform su_log('approved', p_id, null, v_rev.id, 'Approved copy ' || v_rev.number);
  return jsonb_build_object('ok', true, 'sendAt', v_at, 'revision', v_rev.number);
end $$;

create or replace function public.su_unapprove(p_id uuid, p_reason text, p_hold boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  update su_revisions set ended_at = su_now(), ended_reason = left(p_reason, 300) where id = (select revision_id from su_editions where id = p_id) and ended_at is null;
  update su_editions set status = 'draft', revision_id = null, version = version + 1, updated_at = su_now(), hold_reason = case when p_hold then left(p_reason, 300) end, held_at = case when p_hold then su_now() end where id = p_id;
end $$;

create or replace function public.su_cancel(p_id uuid, p_version integer) returns jsonb language plpgsql security definer set search_path = public as $$
declare e su_editions; begin
  perform su_need_management();
  select * into e from su_editions where id = p_id for update;
  if e.id is null then perform su_fail('This update couldn''t be found.', 'P0002'); end if;
  if e.status = 'published' then perform su_fail('This update has already gone out.'); end if;
  if e.status <> 'scheduled' or e.version <> p_version then perform su_fail('This update changed since you opened it. Refresh and look again.', '40001'); end if;
  perform su_unapprove(p_id, 'Cancelled to make changes', false);
  perform su_log('schedule cancelled', p_id);
  return jsonb_build_object('version', e.version + 1);
end $$;

-- ---------------------------------------------------------------------------
-- 8. Where suggestions come from, and whether they've changed
-- ---------------------------------------------------------------------------
create or replace function public.su_source_state(p_type text, p_id text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb; begin
  if p_id !~ '^[0-9a-fA-F-]{36}$' then return null; end if;
  if p_type = 'event' then
    select jsonb_build_object('title', coalesce(staff_update_title, title), 'note', coalesce(staff_update_note, ''), 'start', start_date, 'end', end_date, 'from', start_time, 'to', end_time, 'category', category) into v
      from centre_events where id = p_id::uuid and category in ('event', 'closure', 'reduced_hours', 'excursion', 'meeting');
  elsif p_type = 'occasion' then
    select jsonb_build_object('title', title, 'start', starts_on, 'end', ends_on, 'observed', observed_on, 'why', coalesce(why_here, ''), 'guidance', concat_ws(' ', guidance, resource_url), 'invitation', coalesce(invitation, ''), 'lead', coalesce(room_lead, ''), 'prepareBy', prepare_by) into v
      from su_occasions where id = p_id::uuid and relevant and confirmed_at is not null;
  elsif p_type = 'outcome' then
    select jsonb_build_object('summary', d.staff_summary, 'decision', d.decision) into v from su_decisions d where d.id = p_id::uuid and d.include_next;
  end if;
  return v;
end $$;

/* Suggestions held in the database: calendar events, confirmed occasions and decisions marked to share. Staff-facing fields only. */
create or replace function public.su_sources(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare e su_editions; v_from date; v_to date; begin
  if auth.uid() is not null then perform su_need_management(); end if;
  select * into e from su_editions where id = p_id;
  v_from := greatest(e.month, coalesce(e.send_date, e.month)); v_to := (e.month + interval '1 month')::date + 13;
  return coalesce((select jsonb_agg(x order by x ->> 'startsOn', x ->> 'title') from (
    select jsonb_build_object('section', 'date', 'kind', c.category, 'title', coalesce(c.staff_update_title, c.title), 'body', coalesce(c.staff_update_note, ''), 'startsOn', c.start_date, 'endsOn', nullif(c.end_date, c.start_date), 'sourceType', 'event', 'sourceId', c.id,
      'sourceLabel', 'Calendar', 'sourceHref', '/calendar?month=' || to_char(c.start_date, 'YYYY-MM'), 'include', c.staff_update,
      'why', case when c.staff_update then 'Marked "Include in monthly staff update" on the calendar' else case c.category when 'closure' then 'Centre closure' when 'reduced_hours' then 'Shorter hours' when 'excursion' then 'Excursion' when 'meeting' then 'Staff meeting or training' else 'Centre event' end || ' on the calendar this month or early next month' end,
      'sourceState', su_source_state('event', c.id::text)) x
      from centre_events c where c.category in ('event', 'closure', 'reduced_hours', 'excursion', 'meeting') and c.start_date <= v_to and c.end_date >= v_from
    union all
    select jsonb_build_object('section', 'date', 'kind', 'occasion', 'title', o.title, 'body', coalesce(o.invitation, o.why_here, ''), 'startsOn', o.starts_on, 'endsOn', o.ends_on, 'observedOn', o.observed_on, 'prep', nullif(concat_ws(' ', o.guidance, o.resource_url), ''), 'lead', o.room_lead, 'deadline', o.prepare_by,
      'sourceType', 'occasion', 'sourceId', o.id, 'sourceLabel', 'Occasion · date from ' || o.source_name, 'sourceHref', o.source_url, 'why', case when o.prepare_by between v_from and v_to and o.starts_on > v_to then 'Time to start preparing' else 'Chosen as relevant to your centre' end, 'sourceState', su_source_state('occasion', o.id::text))
      from su_occasions o where o.relevant and o.confirmed_at is not null and ((o.starts_on <= v_to and coalesce(o.ends_on, o.starts_on) >= v_from) or o.prepare_by between v_from and v_to)
    union all
    select jsonb_build_object('section', 'outcome', 'title', r.policy_title, 'body', d.staff_summary, 'sourceType', 'outcome', 'sourceId', d.id, 'sourceLabel', 'Decision · ' || r.policy_title, 'sourceHref', '/email/staff-update/reviews/' || r.id,
      'why', 'Marked "Include outcome next month"', 'include', true, 'sourceState', su_source_state('outcome', d.id::text))
      from su_decisions d join su_rounds r on r.id = d.round_id where d.include_next
        and not exists (select 1 from su_items i join su_editions x on x.id = i.edition_id and x.status = 'published' where i.source_type = 'outcome' and i.source_id = d.id::text and i.state = 'included')
  ) q), '[]');
end $$;

-- ---------------------------------------------------------------------------
-- 9. Releasing, delivering and reminding (the scheduler, service key only)
-- ---------------------------------------------------------------------------
/* One person's own copy of an approved update. */
create or replace function public.su_copy_for(p_content jsonb, p_staff uuid) returns jsonb language sql stable set search_path = public as $$
  with me as (select x from jsonb_array_elements(p_content -> 'people') x where x ->> 'staffId' = p_staff::text)
  select jsonb_build_object('edition', p_content -> 'edition', 'person', jsonb_build_object('name', me.x ->> 'name', 'hasLogin', me.x -> 'hasLogin'),
    'rounds', coalesce((select jsonb_agg(r || jsonb_build_object('assignmentId', me.x -> 'assigned' ->> (r ->> 'id')) order by n) from jsonb_array_elements(p_content -> 'rounds') with ordinality t(r, n) where me.x -> 'assigned' ? (r ->> 'id')), '[]'),
    'items', coalesce((select jsonb_agg(i - 'rooms' - 'roles' order by n) from jsonb_array_elements(p_content -> 'items') with ordinality t(i, n)
      where (jsonb_array_length(i -> 'rooms') = 0 and jsonb_array_length(i -> 'roles') = 0)
        or exists (select 1 from jsonb_array_elements_text(i -> 'rooms') a where me.x -> 'rooms' ? a) or exists (select 1 from jsonb_array_elements_text(i -> 'roles') a where me.x -> 'roles' ? a)), '[]'))
  from me $$;

create or replace function public.su_release(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare e su_editions; v su_revisions; v_why text; i jsonb; r jsonb; n integer; begin
  select * into e from su_editions where id = p_id for update skip locked;
  if e.id is null or e.status <> 'scheduled' then return jsonb_build_object('done', false); end if;
  select * into v from su_revisions where id = e.revision_id and ended_at is null;
  if v.id is null or v.send_at > su_now() then return jsonb_build_object('done', false); end if;
  if su_now() > v.send_at + interval '6 hours' then v_why := 'It couldn''t go at its time, and it''s never sent late without checking. Choose a new time and approve it again.'; end if;
  if v_why is null and not exists (select 1 from profiles p where p.id = v.approved_by and p.active and (p.role::text = 'admin' or (p.role::text = 'manager' and exists (select 1 from su_access a where a.profile_id = p.id and a.can_approve)))) then
    v_why := 'The person who approved it no longer has permission to. Someone else needs to approve it.';
  end if;
  if v_why is null then
    for i in select * from jsonb_array_elements(v.content -> 'items') loop
      if i ->> 'sourceType' in ('event', 'occasion', 'outcome') and su_source_state(i ->> 'sourceType', i ->> 'sourceId') is distinct from (select source_state from su_items where id = (i ->> 'id')::uuid) then
        v_why := '"' || coalesce(nullif(i ->> 'title', ''), 'An item') || '" changed or was cancelled after this was approved. Check it and approve again.'; exit;
      end if;
    end loop;
  end if;
  if v_why is null then
    for r in select * from jsonb_array_elements(v.content -> 'rounds') loop
      if su_stale((r ->> 'id')::uuid) is not null or not exists (select 1 from su_rounds x where x.id = (r ->> 'id')::uuid and x.status in ('planned', 'open') and x.version_id::text = r ->> 'versionId') then
        v_why := (r ->> 'policyTitle') || ': ' || coalesce(su_stale((r ->> 'id')::uuid), 'this review has changed.') || ' Check it and approve again.'; exit;
      end if;
    end loop;
  end if;
  if v_why is not null then
    perform su_unapprove(p_id, v_why, true);
    perform su_log('held', p_id, null, null, v_why);
    return jsonb_build_object('done', true, 'held', v_why);
  end if;
  -- The update and its reviews appear in My day now, whatever happens to the emails.
  update su_editions set status = 'published', published_at = su_now(), version = version + 1, updated_at = su_now() where id = p_id;
  update su_rounds set status = 'open', updated_at = su_now() where status = 'planned' and id in (select (x ->> 'id')::uuid from jsonb_array_elements(v.content -> 'rounds') x);
  update su_assignments a set published_at = su_now(), updated_at = su_now() where a.published_at is null and a.id in (
    select z.value::uuid from jsonb_array_elements(v.content -> 'people') p cross join lateral jsonb_each_text(p -> 'assigned') z)
    and exists (select 1 from staff s where s.id = a.staff_id and s.status::text = 'active');
  -- People chosen for a review but not receiving the email still get the review.
  update su_assignments a set published_at = su_now(), updated_at = su_now() where a.published_at is null and a.round_id in (select (x ->> 'id')::uuid from jsonb_array_elements(v.content -> 'rounds') x)
    and a.created_at <= v.approved_at and exists (select 1 from su_rounds x where x.id = a.round_id and x.assign_mode = 'chosen') and exists (select 1 from staff s where s.id = a.staff_id and s.status::text = 'active');
  insert into su_deliveries (edition_id, revision_id, staff_id, staff_name, email, status, reason)
    select p_id, v.id, s.id, p ->> 'name', p ->> 'email',
      case when s.status::text <> 'active' then 'skipped' when p ->> 'issue' is not null then 'not_emailed' when lower(btrim(coalesce(s.email, ''))) <> lower(p ->> 'email') then 'held' else 'queued' end,
      case when s.status::text <> 'active' then 'They''ve left the team.' when p ->> 'issue' is not null then p ->> 'issue' when lower(btrim(coalesce(s.email, ''))) <> lower(p ->> 'email') then 'Their email address changed after this was approved.' end
    from jsonb_array_elements(v.content -> 'people') p join staff s on s.id = (p ->> 'staffId')::uuid on conflict do nothing;
  get diagnostics n = row_count;
  perform su_log('released', p_id, null, v.id, n || ' people');
  return jsonb_build_object('done', true, 'people', n);
end $$;

/* Takes one waiting email to send, after checking that person again. */
create or replace function public.su_claim(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare d su_deliveries; s staff; v_why text; v_to text := 'held'; v_by uuid; v_msg uuid; v_copy jsonb; v_state text; v_token text; begin
  select * into d from su_deliveries where id = p_id for update skip locked;
  if d.id is null or not (d.status = 'queued' or (d.status = 'sending' and d.claimed_at < su_now() - interval '10 minutes')) then return null; end if;
  if d.status = 'sending' and (d.attempts >= 3 or d.claimed_at < su_now() - interval '20 hours') then
    update su_deliveries set status = 'unsure', reason = 'The email service didn''t answer. It may or may not have gone.' where id = d.id;
    update email_messages set status = 'failed', error_message = 'The email service didn''t answer. It may or may not have gone.' where id = d.email_message_id and status = 'sending';
    return null;
  end if;
  select * into s from staff where id = d.staff_id;
  if s.id is null or s.status::text <> 'active' then v_why := 'They''ve left the team.'; v_to := 'skipped';
  elsif lower(btrim(coalesce(s.email, ''))) <> lower(coalesce(d.email, '')) then v_why := 'Their email address changed after this was approved.';
  elsif exists (select 1 from staff o where o.id <> s.id and o.status::text = 'active' and lower(btrim(o.email)) = lower(d.email)) then v_why := 'Another staff member now has the same email address.'; end if;
  if v_why is null and d.kind in ('reminder', 'review') then
    select string_agg(distinct su_state((x ->> 'assignmentId')::uuid), ',') into v_state from jsonb_array_elements(d.content -> 'reviews') x;
    if coalesce(v_state, '') !~ (case d.kind when 'review' then '(awaiting|overdue|upcoming|away)' else '(awaiting|overdue)' end) then v_why := 'No longer needed.'; v_to := 'skipped'; end if;
  end if;
  if v_why is not null then
    update su_deliveries set status = v_to, reason = v_why where id = d.id;
    update email_messages set status = 'failed', error_message = v_why where id = d.email_message_id and status = 'sending';
    return null;
  end if;
  select coalesce((select approved_by from su_revisions where id = d.revision_id), (d.content ->> 'by')::uuid) into v_by;
  -- The same link on every retry of the same copy, so a repeat is the same email. Sending again ends the old one.
  update su_links set ended_at = su_now(), ended_reason = 'A newer link was sent.' where delivery_id = d.id and ended_at is null and attempt <> coalesce(d.content ->> 'again', '');
  insert into su_links (delivery_id, attempt, staff_id, edition_id, feedback_id, created_at, expires_at)
    values (d.id, coalesce(d.content ->> 'again', ''), d.staff_id, d.edition_id, (d.content ->> 'feedbackId')::uuid, su_now(), su_now() + case when d.kind = 'reply' then interval '30 days' else interval '90 days' end) on conflict (delivery_id, attempt) do nothing;
  select token into v_token from su_links where delivery_id = d.id and attempt = coalesce(d.content ->> 'again', '') and ended_at is null;
  if v_token is null then update su_deliveries set status = 'skipped', reason = 'Their link was cancelled.' where id = d.id; return null; end if;
  v_msg := d.email_message_id;
  if v_msg is null then
    insert into email_messages (template_key, staff_id, recipient_name, recipient_email, subject, body, status, created_by, last_send_attempt_at) values ('staff_update', s.id, s.full_name, d.email, 'Staff update', '', 'sending', v_by, now()) returning id into v_msg;
  else
    update email_messages set status = 'sending', error_message = null, recipient_email = d.email, last_send_attempt_at = now() where id = v_msg;
  end if;
  update su_deliveries set status = 'sending', claimed_at = su_now(), attempts = attempts + 1, email_message_id = v_msg, reason = null where id = d.id;
  if d.kind = 'update' then select su_copy_for(content, d.staff_id) into v_copy from su_revisions where id = d.revision_id; else v_copy := d.content || jsonb_build_object('person', jsonb_build_object('name', s.full_name)); end if;
  return jsonb_build_object('id', d.id, 'kind', d.kind, 'to', d.email, 'token', v_token, 'key', 'staff-update-' || d.id || coalesce('-' || (d.content ->> 'again'), ''), 'copy', v_copy);
end $$;

create or replace function public.su_sent(p_id uuid, p_outcome text, p_provider text, p_reason text, p_subject text, p_body text) returns void language plpgsql security definer set search_path = public as $$
declare d su_deliveries; begin
  select * into d from su_deliveries where id = p_id for update;
  if d.id is null or d.status <> 'sending' then return; end if;
  if p_outcome = 'sent' then
    update su_deliveries set status = 'sent', sent_at = su_now(), reason = null where id = p_id;
    update email_messages set status = 'sent', sent_at = now(), provider_message_id = p_provider, subject = left(p_subject, 300), body = coalesce(p_body, '') where id = d.email_message_id;
  elsif p_outcome = 'failed' then
    update su_deliveries set status = 'failed', reason = left(p_reason, 300) where id = p_id;
    update email_messages set status = 'failed', error_message = left(p_reason, 300), subject = left(p_subject, 300), body = coalesce(p_body, '') where id = d.email_message_id;
  else -- no answer: stays "sending", and is tried again with the same delivery key, so it can't arrive twice
    update su_deliveries set reason = left(p_reason, 300) where id = p_id;
    update email_messages set subject = left(p_subject, 300), body = coalesce(p_body, '') where id = d.email_message_id;
  end if;
end $$;

/* A short private email that says there's something to open. Never what it says. */
create or replace function public.su_notify(p_kind text, p_staff uuid, p_edition uuid, p_key text, p_content jsonb) returns boolean language plpgsql security definer set search_path = public as $$
declare s staff; begin
  select * into s from staff where id = p_staff and status::text = 'active';
  if s.id is null or su_people_issue(s.id) is not null then return false; end if;
  insert into su_deliveries (edition_id, kind, reminder_key, staff_id, staff_name, email, content, created_at)
    values (p_edition, p_kind, p_key, s.id, s.full_name, btrim(s.email), p_content || jsonb_build_object('by', auth.uid()), su_now()) on conflict do nothing;
  return found;
end $$;

create or replace function public.su_queue_reminder(p_assignment uuid, p_key text, p_by uuid) returns boolean language plpgsql security definer set search_path = public as $$
declare a su_assignments; r su_rounds; s staff; begin
  select * into a from su_assignments where id = p_assignment;
  select * into r from su_rounds where id = a.round_id; select * into s from staff where id = a.staff_id;
  if a.published_at is null or s.id is null or s.status::text <> 'active' or su_state(a.id) not in ('awaiting', 'overdue') then return false; end if;
  if exists (select 1 from su_people_issue(s.id) q where q is not null) then return false; end if;
  -- No repeated nudges: at most one reminder about a review in any three days.
  if exists (select 1 from su_deliveries d where d.kind = 'reminder' and d.staff_id = s.id and d.created_at > su_now() - interval '3 days' and d.status <> 'skipped'
      and exists (select 1 from jsonb_array_elements(d.content -> 'reviews') x where x ->> 'assignmentId' = a.id::text)) then return false; end if;
  insert into su_deliveries (edition_id, kind, reminder_key, staff_id, staff_name, email, content, created_at)
    values (a.edition_id, 'reminder', p_key, s.id, s.full_name, btrim(s.email), jsonb_build_object('by', p_by, 'reviews', jsonb_build_array(jsonb_build_object('assignmentId', a.id, 'policyTitle', r.policy_title, 'version', r.version_number, 'purpose', r.purpose, 'dueOn', coalesce(a.due_on, r.due_on), 'minutes', r.reading_minutes, 'hasLogin', exists (select 1 from profiles p where p.staff_id = s.id and p.active)))), su_now())
    on conflict do nothing;
  if not found then return false; end if;
  perform su_log('reminder', a.edition_id, r.id, a.id);
  return true;
end $$;

create or replace function public.su_people_issue(p_staff uuid) returns text language sql stable security definer set search_path = public as $$
  select case when nullif(btrim(s.email), '') is null then 'No email address' when btrim(s.email) !~ '^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$' then 'Invalid address'
    when exists (select 1 from staff o where o.id <> s.id and o.status::text = 'active' and lower(btrim(o.email)) = lower(btrim(s.email))) then 'Shared address' end from staff s where s.id = p_staff $$;

/* The reminders chosen at approval, on their day: weekdays from 9am, and never to someone who has signed, left or is away. */
create or replace function public.su_due_reminders() returns table (assignment_id uuid, key text, by_id uuid) language sql stable security definer set search_path = public as $$
  select a.id, 'auto:' || e.id || ':' || r.id, v.approved_by
  from su_editions e join su_revisions v on v.id = e.revision_id join su_edition_rounds er on er.edition_id = e.id join su_rounds r on r.id = er.round_id and r.status = 'open' join su_assignments a on a.round_id = r.id and a.published_at is not null and a.state = 'active'
  where e.status = 'published' and e.remind_days is not null and su_today() between coalesce(a.due_on, r.due_on) - e.remind_days and coalesce(a.due_on, r.due_on) and su_today() > r.opens_on
    and extract(isodow from su_today()) < 6 and (su_now() at time zone 'Pacific/Auckland')::time between '09:00' and '15:00'
    and not exists (select 1 from su_deliveries d where d.kind = 'reminder' and d.staff_id = a.staff_id and d.reminder_key = 'auto:' || e.id || ':' || r.id)
    and su_state(a.id) = 'awaiting' and su_people_issue(a.staff_id) is null $$;

create or replace function public.su_queue_due_reminders() returns integer language plpgsql security definer set search_path = public as $$
declare x record; n integer := 0; begin
  for x in select * from su_due_reminders() loop if su_queue_reminder(x.assignment_id, x.key, x.by_id) then n := n + 1; end if; end loop;
  return n;
end $$;

/* The month to prepare a draft for now, or null. */
create or replace function public.su_prepare_due() returns date language sql stable security definer set search_path = public as $$
  select m from (select (date_trunc('month', su_today()) + interval '1 month')::date m) q, su_settings s
  where s.auto_prepare and extract(day from su_today()) >= s.prepare_day and not exists (select 1 from su_editions where month = m and kind = 'monthly')
    and (s.last_prepare_try is null or s.last_prepare_try < su_now() - interval '30 minutes') $$;
create or replace function public.su_prepare_tried(p_error text) returns void language sql security definer set search_path = public as $$
  update su_settings set last_prepare_try = su_now(), last_prepare_error = left(p_error, 300) where id $$;

create or replace function public.su_work_due() returns boolean language sql stable security definer set search_path = public as $$
  select su_prepare_due() is not null
    or exists (select 1 from su_editions e join su_revisions v on v.id = e.revision_id where e.status = 'scheduled' and v.send_at <= su_now())
    or exists (select 1 from su_deliveries where status = 'queued' or (status = 'sending' and claimed_at < su_now() - interval '10 minutes'))
    or exists (select 1 from su_due_reminders()) $$;

/* A document for its reader: only their own open review, and only the two copies they may compare. */
create or replace function public.su_file_for(p_staff uuid, p_assignment uuid, p_which text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('path', v.storage_path, 'name', v.original_filename, 'mime', v.mime_type, 'size', v.file_size_bytes, 'version', v.version_number)
  from su_assignments a join su_rounds r on r.id = a.round_id join staff s on s.id = a.staff_id and s.id = p_staff and s.status::text = 'active'
  join policy_versions v on v.policy_id = r.policy_id and v.id = case p_which when 'assigned' then r.version_id when 'compare' then r.compare_version_id end
  where a.id = p_assignment and a.published_at is not null and a.state <> 'removed' and su_today() >= r.opens_on
    and (r.status in ('open', 'closed', 'decided') or (r.status = 'replaced' and exists (select 1 from su_signatures g where g.assignment_id = a.id))) $$;
create or replace function public.su_file(p_profile uuid, p_assignment uuid, p_which text) returns jsonb language sql stable security definer set search_path = public as $$
  select su_file_for(p.staff_id, p_assignment, p_which) from profiles p where p.id = p_profile and p.active and p.staff_id is not null $$;

-- ---------------------------------------------------------------------------
-- 10. Staff: my update, my reviews, my replies
-- ---------------------------------------------------------------------------
create or replace function public.su_my_review_json(a su_assignments, r su_rounds) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', a.id, 'policyTitle', r.policy_title, 'heading', r.heading, 'scenario', r.scenario, 'question', r.question, 'about', r.about, 'changeSummary', r.change_summary, 'purpose', r.purpose, 'version', r.version_number, 'versionId', r.version_id,
    'opensOn', r.opens_on, 'dueOn', coalesce(a.due_on, r.due_on), 'feedbackUntil', coalesce(a.feedback_until, r.feedback_until), 'minutes', r.reading_minutes,
    'state', case su_state(a.id) when 'away' then case when su_today() > coalesce(a.due_on, r.due_on) then 'overdue' else 'awaiting' end else su_state(a.id) end,
    'note', case when r.status in ('replaced', 'withdrawn') then coalesce(r.status_note, su_stale(r.id)) when r.status in ('planned', 'open') then su_stale(r.id) else a.note end,
    'leads', su_leads_json(r.id), 'compareVersion', (select version_number from policy_versions where id = r.compare_version_id),
    'file', (select jsonb_build_object('name', original_filename, 'mime', mime_type) from policy_versions where id = r.version_id), 'compareFile', (select jsonb_build_object('name', original_filename, 'mime', mime_type) from policy_versions where id = r.compare_version_id),
    'canFeedback', r.status = 'open' and su_stale(r.id) is null and a.state <> 'removed' and su_today() between r.opens_on and coalesce(a.feedback_until, r.feedback_until),
    'receipt', (select jsonb_build_object('no', s.receipt_no, 'at', s.signed_at, 'wording', s.wording, 'name', s.staff_name, 'mark', s.mark, 'link', s.link_id is not null) from su_signatures s where s.assignment_id = a.id),
    'decision', (select jsonb_build_object('decision', d.decision, 'summary', d.staff_summary, 'on', d.decided_at) from su_decisions d where d.round_id = r.id and d.summary_ok_at is not null order by d.decided_at desc limit 1)) $$;

create or replace function public.su_my_threads(p_staff uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'assignmentId', f.assignment_id, 'about', coalesce(r.policy_title, e.title), 'kind', f.kind, 'body', f.body, 'at', f.created_at, 'status', f.status,
    'seenBy', (select coalesce(jsonb_agg(p.full_name order by p.full_name), '[]') from profiles p where p.id = any (f.visible_to)),
    'unread', (select count(*) from su_messages m where m.feedback_id = f.id and m.from_lead and m.read_at is null),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'fromLead', m.from_lead, 'name', m.author_name, 'body', m.body, 'at', m.created_at) order by m.created_at), '[]') from su_messages m where m.feedback_id = f.id)) order by f.created_at desc), '[]')
  from su_feedback f left join su_rounds r on r.id = f.round_id left join su_editions e on e.id = f.edition_id where f.staff_id = p_staff $$;

create or replace function public.su_my() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v uuid := su_me(); begin
  if v is null then return jsonb_build_object('linked', false); end if;
  return jsonb_build_object('linked', true, 'today', su_today(), 'name', (select full_name from staff where id = v),
    'reviews', coalesce((select jsonb_agg(su_my_review_json(a, r) order by coalesce(a.due_on, r.due_on), r.policy_title) from su_assignments a join su_rounds r on r.id = a.round_id where a.staff_id = v and a.published_at is not null and a.state <> 'removed'), '[]'),
    'editions', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'month', e.month, 'kind', e.kind, 'at', e.published_at) order by e.published_at desc) from su_editions e join su_revisions x on x.id = e.revision_id
      where e.status = 'published' and x.content -> 'people' @> jsonb_build_array(jsonb_build_object('staffId', v))), '[]'),
    'threads', su_my_threads(v));
end $$;

create or replace function public.su_my_edition(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v uuid := su_me(); c jsonb; begin
  select su_copy_for(x.content, v) into c from su_editions e join su_revisions x on x.id = e.revision_id where e.id = p_id and e.status = 'published';
  if v is null or c is null then return null; end if;
  -- The email stays as it was sent; here each calendar item also says what's true now.
  return c || jsonb_build_object('today', su_today(), 'replyTo', c -> 'edition' -> 'replyLead' ->> 'name', 'current', coalesce((select jsonb_object_agg(i ->> 'id', coalesce(su_source_state('event', i ->> 'sourceId'), '{"gone":true}')) from jsonb_array_elements(c -> 'items') i
      where i ->> 'sourceType' = 'event' and su_source_state('event', i ->> 'sourceId') is distinct from (select source_state from su_items where id = (i ->> 'id')::uuid)), '{}'));
end $$;

create or replace function public.su_my_review(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v uuid := su_me(); a su_assignments; r su_rounds; begin
  if v is null then return jsonb_build_object('found', false, 'linked', false); end if;
  select * into a from su_assignments where id = p_id and staff_id = v and published_at is not null and state <> 'removed';
  -- The same answer whether it's someone else's or doesn't exist.
  if a.id is null then return jsonb_build_object('found', false, 'linked', true, 'name', (select full_name from staff where id = v)); end if;
  select * into r from su_rounds where id = a.round_id;
  return jsonb_build_object('found', true, 'linked', true, 'name', (select full_name from staff where id = v), 'today', su_today(), 'review', su_my_review_json(a, r),
    'next', (select b.id from su_assignments b where b.round_id in (select id from su_rounds where replaces = r.id) and b.staff_id = v and b.published_at is not null limit 1),
    'threads', (select coalesce(jsonb_agg(t), '[]') from jsonb_array_elements(su_my_threads(v)) t where t ->> 'assignmentId' = a.id::text));
end $$;

create or replace function public.su_add_feedback(a su_assignments, r su_rounds, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_kind text := p ->> 'kind'; v_body text := su_txt(p, 'body', 4000); v_id uuid; v_leads uuid[]; begin
  if v_kind is null or v_kind not in ('suggestion', 'question', 'korero') then perform su_fail('Choose what you''d like to send.'); end if;
  if v_kind <> 'korero' and v_body = '' then perform su_fail('Write your reply first, or ask for a private kōrero.'); end if;
  if not (r.status = 'open' and su_stale(r.id) is null and su_today() between r.opens_on and coalesce(a.feedback_until, r.feedback_until)) then perform su_fail('Feedback for this review isn''t open. Talk to your review lead if there''s something they should know.'); end if;
  select array_agg(l.profile_id) into v_leads from su_round_leads l join profiles q on q.id = l.profile_id and q.active and q.role::text in ('admin', 'manager') where l.round_id = r.id;
  if v_leads is null then perform su_fail('This review has no lead at the moment, so your reply can''t be sent. Talk to your manager.'); end if;
  insert into su_feedback (round_id, edition_id, assignment_id, staff_id, staff_name, kind, body, visible_to, client_key, created_at) values (r.id, a.edition_id, a.id, a.staff_id, a.staff_name, v_kind, v_body, v_leads, (p ->> 'key')::uuid, su_now())
    on conflict (client_key) do nothing returning id into v_id;
  if v_id is null then select id into v_id from su_feedback where client_key = (p ->> 'key')::uuid and staff_id = a.staff_id; else perform su_log('reply received', a.edition_id, r.id, v_id); end if;
  if v_id is null then perform su_fail('That didn''t send. Refresh and try again.'); end if;
  return v_id;
end $$;

create or replace function public.su_my_send(p_assignment uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v uuid := su_me(); a su_assignments; r su_rounds; begin
  select * into a from su_assignments where id = p_assignment and staff_id = v and published_at is not null and state <> 'removed';
  if v is null or a.id is null then perform su_fail('This review isn''t yours.', '42501'); end if;
  select * into r from su_rounds where id = a.round_id for share;
  return jsonb_build_object('id', su_add_feedback(a, r, p));
end $$;

/* Signing. Checked again here, whatever the screen showed: this person's own record, this assignment, this exact version, today. */
/* A drawn signature is lines on a 600 x 200 box; a typed one is a name. Nothing else is ever kept, and neither can carry markup. */
create or replace function public.su_mark(p jsonb) returns jsonb language plpgsql immutable set search_path = public as $$
declare v text; n integer; begin
  if p ->> 'kind' = 'typed' then
    v := left(btrim(regexp_replace(coalesce(p ->> 'name', ''), '\s+', ' ', 'g')), 120);
    if v !~ '[[:alpha:]].*[[:alpha:]]' then perform su_fail('Type your full name to sign.'); end if;
    return jsonb_build_object('kind', 'typed', 'name', v);
  end if;
  if p ->> 'kind' is distinct from 'drawn' or jsonb_typeof(p -> 'lines') is distinct from 'array' then perform su_fail('Add your signature first.'); end if;
  if length(p::text) > 40000 then perform su_fail('That signature is too detailed to save. Clear it and sign again.'); end if;
  if exists (select 1 from jsonb_array_elements(p -> 'lines') l where jsonb_typeof(l) <> 'array' or jsonb_array_length(l) % 2 <> 0)
    or exists (select 1 from jsonb_array_elements(p -> 'lines') l cross join lateral jsonb_array_elements(l) x where jsonb_typeof(x) <> 'number' or x::text !~ '^(600|[1-5]?\d?\d)$') then perform su_fail('That signature couldn''t be read. Clear it and sign again.'); end if;
  select count(*) into n from jsonb_array_elements(p -> 'lines') l cross join lateral jsonb_array_elements(l) x;
  if n < 12 then perform su_fail('Add your signature first.'); end if;
  return jsonb_build_object('kind', 'drawn', 'lines', p -> 'lines');
end $$;

create or replace function public.su_sign(p_assignment uuid, p_version uuid, p_confirm boolean, p_mark jsonb, p_feedback jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v uuid := su_me(); a su_assignments; r su_rounds; g su_signatures; v_state text; v_name text; v_mark jsonb; begin
  if v is null then perform su_fail('This isn''t linked to a current staff member.', '42501'); end if;
  select * into a from su_assignments where id = p_assignment and staff_id = v and published_at is not null for update;
  if a.id is null then perform su_fail('This review isn''t yours.', '42501'); end if;
  select * into r from su_rounds where id = a.round_id for share;
  select * into g from su_signatures where staff_id = v and version_id = r.version_id and purpose = r.purpose and round_no = r.round_no;
  if g.id is not null then return jsonb_build_object('no', g.receipt_no, 'at', g.signed_at, 'already', true); end if;
  if p_version is distinct from r.version_id then perform su_fail('The document changed while this page was open. Refresh and read the current one.', '40001'); end if;
  if p_confirm is not true then perform su_fail('Tick that you''ve read it first.'); end if;
  v_mark := su_mark(p_mark);
  v_state := su_state(a.id);
  if v_state = 'superseded' or v_state = 'withdrawn' then perform su_fail(coalesce(r.status_note, su_stale(r.id), 'This review has been withdrawn.')); end if;
  if v_state = 'upcoming' then perform su_fail('This review isn''t open yet.'); end if;
  if v_state not in ('awaiting', 'overdue', 'away', 'deferred') then perform su_fail('This review has closed.'); end if;
  if jsonb_typeof(p_feedback) = 'object' then perform su_add_feedback(a, r, p_feedback); end if;
  select full_name into v_name from staff where id = v;
  insert into su_signatures (assignment_id, round_id, policy_id, version_id, version_number, purpose, round_no, staff_id, staff_name, profile_id, link_id, mark, wording, signed_at)
    values (a.id, r.id, r.policy_id, r.version_id, r.version_number, r.purpose, r.round_no, v, v_name, auth.uid(), su_link_id(), v_mark,
      case when r.purpose = 'draft_review' then 'I''ve read this draft, version ' || r.version_number || '. My signature confirms I''ve read it. It doesn''t mean I agree with it.' else 'I''ve read the approved policy, version ' || r.version_number || '. My signature confirms I''ve read it.' end, su_now())
    on conflict (staff_id, version_id, purpose, round_no) do nothing returning * into g;
  if g.id is null then select * into g from su_signatures where staff_id = v and version_id = r.version_id and purpose = r.purpose and round_no = r.round_no; end if;
  if a.state = 'deferred' then update su_assignments set state = 'active', updated_at = su_now() where id = a.id; end if;
  perform su_log('signed', a.edition_id, r.id, a.id);
  return jsonb_build_object('no', g.receipt_no, 'at', g.signed_at, 'already', false);
end $$;

create or replace function public.su_my_answer(p_feedback uuid, p_body text) returns void language plpgsql security definer set search_path = public as $$
declare f su_feedback; v uuid := su_me(); begin
  select * into f from su_feedback where id = p_feedback and staff_id = v for update;
  if v is null or f.id is null then perform su_fail('This conversation isn''t yours.', '42501'); end if;
  if btrim(coalesce(p_body, '')) = '' then perform su_fail('Write your reply first.'); end if;
  insert into su_messages (feedback_id, from_lead, author, author_name, body, created_at) values (f.id, false, coalesce(auth.uid(), f.staff_id), f.staff_name, left(btrim(p_body), 4000), su_now());
  update su_feedback set status = 'open', updated_at = su_now() where id = f.id;
end $$;
create or replace function public.su_my_seen(p_feedback uuid) returns void language sql security definer set search_path = public as $$
  update su_messages m set read_at = su_now() from su_feedback f where f.id = p_feedback and m.feedback_id = f.id and f.staff_id = su_me() and m.from_lead and m.read_at is null $$;

/* A private reply to an update's lead ("Have your say"). */
create or replace function public.su_my_say(p_edition uuid, p_body text, p_key uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare v uuid := su_me(); v_lead uuid; v_id uuid; begin
  if v is null or su_my_edition(p_edition) is null then perform su_fail('This update isn''t yours.', '42501'); end if;
  if btrim(coalesce(p_body, '')) = '' then perform su_fail('Write your reply first.'); end if;
  select e.reply_lead into v_lead from su_editions e join profiles p on p.id = e.reply_lead and p.active where e.id = p_edition;
  if v_lead is null then perform su_fail('This update has nobody set to receive replies. Talk to your manager.'); end if;
  insert into su_feedback (edition_id, staff_id, staff_name, kind, body, visible_to, client_key, created_at) values (p_edition, v, (select full_name from staff where id = v), 'say', left(btrim(p_body), 4000), array[v_lead], p_key, su_now()) on conflict (client_key) do nothing returning id into v_id;
  if v_id is not null then perform su_log('reply received', p_edition, null, v_id); end if;
  return jsonb_build_object('ok', true);
end $$;

/* Everything a private link can do. The link is looked up first, every time, and then the same functions a login uses do the work. Server only. */
create or replace function public.su_by_link(p_token text, p_do text, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare l su_links; x jsonb; v_id uuid := nullif(p ->> 'id', '')::uuid; begin
  select * into l from su_links where token = p_token;
  if auth.uid() is not null or l.id is null then return jsonb_build_object('state', 'unknown'); end if;
  if l.ended_at is not null or l.expires_at <= su_now() or not exists (select 1 from staff where id = l.staff_id and status::text = 'active') then
    return jsonb_build_object('state', case when l.ended_at is not null and l.ended_reason = 'A newer link was sent.' then 'newer' else 'ended' end);
  end if;
  perform set_config('su.link', l.id::text, true);
  x := jsonb_build_object('state', 'ok', 'name', (select full_name from staff where id = l.staff_id), 'today', su_today(), 'scope', case when l.feedback_id is null then 'update' else 'reply' end);
  if l.feedback_id is not null then
    if p_do = 'open' then return x || jsonb_build_object('threads', (select coalesce(jsonb_agg(t), '[]') from jsonb_array_elements(su_my_threads(l.staff_id)) t where t ->> 'id' = l.feedback_id::text));
    elsif p_do = 'answer' then perform su_my_answer(l.feedback_id, p ->> 'body'); return x;
    elsif p_do = 'seen' then perform su_my_seen(l.feedback_id); return x; end if;
    perform su_fail('This link only opens your private reply. Use the link in your update email for everything else.', '42501');
  end if;
  if p_do = 'open' then
    return x || jsonb_build_object('edition', su_my_edition(l.edition_id), 'reviews', su_my() -> 'reviews',
      'sent', (select coalesce(jsonb_agg(t - 'body' - 'messages' - 'unread'), '[]') from jsonb_array_elements(su_my_threads(l.staff_id)) t));
  elsif p_do = 'review' then
    return x || (su_my_review(v_id) - 'threads' - 'linked') || jsonb_build_object('sent', (select coalesce(jsonb_agg(t - 'body' - 'messages' - 'unread'), '[]') from jsonb_array_elements(su_my_threads(l.staff_id)) t where t ->> 'assignmentId' = v_id::text));
  elsif p_do = 'file' then return x || jsonb_build_object('file', su_file_for(l.staff_id, v_id, p ->> 'which'));
  elsif p_do = 'sign' then return x || su_sign(v_id, (p ->> 'versionId')::uuid, (p ->> 'confirmed')::boolean, p -> 'mark', p -> 'feedback');
  elsif p_do = 'send' then return x || su_my_send(v_id, p -> 'feedback');
  elsif p_do = 'say' then return x || su_my_say(l.edition_id, p ->> 'body', (p ->> 'key')::uuid); end if;
  perform su_fail('Choose what to do.'); return null;
end $$;

/* Management: end someone's links (a forwarded email, a shared inbox), or send a fresh one. What they've signed stays. */
create or replace function public.su_link_act(p_delivery uuid, p_send boolean) returns void language plpgsql security definer set search_path = public as $$
declare d su_deliveries; v text; begin
  perform su_need_approver();
  select * into d from su_deliveries where id = p_delivery and kind = 'update' for update;
  if d.id is null or d.status <> 'sent' then perform su_fail('This copy hasn''t gone yet.'); end if;
  update su_links set ended_at = su_now(), ended_reason = case when p_send then 'A newer link was sent.' else 'Cancelled by ' || su_name(auth.uid()) end where staff_id = d.staff_id and feedback_id is null and edition_id is not distinct from d.edition_id and ended_at is null;
  if p_send then
    select btrim(email) into v from staff where id = d.staff_id and status::text = 'active';
    if v is null or su_people_issue(d.staff_id) is not null then perform su_fail('Their email address needs fixing on their staff record first.'); end if;
    update su_deliveries set status = 'queued', reason = null, email = v, attempts = 0, claimed_at = null, content = coalesce(content, '{}') || jsonb_build_object('again', coalesce((content ->> 'again')::integer, 0) + 1) where id = d.id;
  end if;
  perform su_log(case when p_send then 'new link sent' else 'link cancelled' end, d.edition_id, null, d.id);
end $$;

/* The sign-off sheet: who signed this exact version, when and how. Management only. */
create or replace function public.su_signoff(p_round uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform su_need_management();
  return (select jsonb_build_object('policyId', r.policy_id, 'versionId', r.version_id, 'policyTitle', r.policy_title, 'version', r.version_number, 'purpose', r.purpose, 'centre', 'Beach Kids Waihī', 'today', su_today(),
    'file', (select jsonb_build_object('name', original_filename, 'mime', mime_type) from policy_versions where id = r.version_id),
    'signed', coalesce((select jsonb_agg(jsonb_build_object('name', g.staff_name, 'at', g.signed_at, 'no', g.receipt_no, 'mark', g.mark, 'link', g.link_id is not null) order by g.staff_name) from su_signatures g where g.round_id = r.id), '[]'),
    'waiting', coalesce((select jsonb_agg(a.staff_name order by a.staff_name) from su_assignments a where a.round_id = r.id and a.published_at is not null and a.state <> 'removed' and not exists (select 1 from su_signatures g where g.assignment_id = a.id)), '[]'))
    from su_rounds r where r.id = p_round);
end $$;

-- ---------------------------------------------------------------------------
-- 11. Following up (admin and manager logins)
-- ---------------------------------------------------------------------------
create or replace function public.su_sees(f su_feedback) returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() = any (f.visible_to) and is_management() $$;
create or replace function public.su_feedback_json(f su_feedback) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', f.id, 'roundId', f.round_id, 'editionId', f.edition_id, 'staffId', f.staff_id, 'name', f.staff_name, 'kind', f.kind, 'body', f.body, 'status', f.status, 'at', f.created_at, 'ownerId', f.owner, 'owner', case when f.owner is not null then su_name(f.owner) end, 'followUpOn', f.follow_up_on,
    'seenBy', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name), '[]') from profiles p where p.id = any (f.visible_to)),
    'signed', exists (select 1 from su_signatures s where s.assignment_id = f.assignment_id),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'fromLead', m.from_lead, 'name', m.author_name, 'body', m.body, 'at', m.created_at) order by m.created_at), '[]') from su_messages m where m.feedback_id = f.id)) $$;

create or replace function public.su_feedback_act(p_id uuid, p_action text, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare f su_feedback; v uuid; begin
  perform su_need_management();
  select * into f from su_feedback where id = p_id for update;
  if f.id is null or not su_sees(f) then perform su_fail('Only the review leads this was sent to can open it.', '42501'); end if;
  if p_action = 'reply' then
    if su_txt(p, 'body', 4000) = '' then perform su_fail('Write your reply first.'); end if;
    insert into su_messages (feedback_id, from_lead, author, author_name, body, created_at) values (f.id, true, auth.uid(), su_name(auth.uid()), su_txt(p, 'body', 4000), su_now()) returning id into v;
    perform su_notify('reply', f.staff_id, f.edition_id, 'reply:' || v, jsonb_build_object('feedbackId', f.id));
    update su_feedback set status = 'answered', owner = coalesce(owner, auth.uid()), updated_at = su_now() where id = p_id;
  elsif p_action = 'own' then
    v := nullif(p ->> 'to', '')::uuid;
    if v is not null and not (v = any (f.visible_to)) then perform su_fail('They can''t see this yet. Use Share with another lead first.'); end if;
    update su_feedback set owner = v, updated_at = su_now() where id = p_id;
  elsif p_action = 'share' then
    v := nullif(p ->> 'to', '')::uuid;
    if not exists (select 1 from profiles where id = v and active and role::text in ('admin', 'manager')) then perform su_fail('Choose someone with a manager or admin login.'); end if;
    update su_feedback set visible_to = (select array_agg(distinct x) from unnest(visible_to || v) x), updated_at = su_now() where id = p_id;
    -- The person who wrote it can always see who can read it.
    insert into su_messages (feedback_id, from_lead, author, author_name, body, created_at) values (f.id, true, auth.uid(), su_name(auth.uid()), 'I''ve shared this with ' || su_name(v) || ' so they can help.', su_now()) returning id into v;
    perform su_notify('reply', f.staff_id, f.edition_id, 'reply:' || v, jsonb_build_object('feedbackId', f.id));
  elsif p_action in ('resolved', 'deferred', 'open') then
    if p_action = 'deferred' and su_date(p, 'followUpOn') is null then perform su_fail('Choose when to come back to it.'); end if;
    update su_feedback set status = p_action, follow_up_on = case when p_action = 'deferred' then su_date(p, 'followUpOn') else follow_up_on end, owner = coalesce(owner, auth.uid()), updated_at = su_now() where id = p_id;
  else perform su_fail('Choose what to do.'); end if;
  perform su_log('reply ' || p_action, f.edition_id, f.round_id, f.id);
end $$;

create or replace function public.su_remind(p_round uuid, p_staff uuid[]) returns jsonb language plpgsql security definer set search_path = public as $$
declare x uuid; n integer := 0; v_skip integer := 0; begin
  perform su_need_approver();
  for x in select a.id from su_assignments a where a.round_id = p_round and a.staff_id = any (p_staff) loop
    if su_queue_reminder(x, 'manual:' || p_round || ':' || to_char(su_now(), 'YYYYMMDDHH24MI'), auth.uid()) then n := n + 1; else v_skip := v_skip + 1; end if;
  end loop;
  return jsonb_build_object('queued', n, 'skipped', v_skip);
end $$;

/* Time for someone who's been away, or a different date. Feedback stays closed for them unless it's reopened on purpose. */
create or replace function public.su_set_due(p_assignment uuid, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare a su_assignments; r su_rounds; v_due date := su_date(p, 'dueOn'); begin
  perform su_need_approver();
  select * into a from su_assignments where id = p_assignment for update; select * into r from su_rounds where id = a.round_id;
  if a.id is null then perform su_fail('That person isn''t on this review.'); end if;
  if exists (select 1 from su_signatures where assignment_id = a.id) then perform su_fail('They''ve already signed.'); end if;
  if p ->> 'do' = 'defer' then
    update su_assignments set state = 'deferred', note = nullif(su_txt(p, 'note', 300), ''), updated_at = su_now() where id = a.id;
  elsif p ->> 'do' = 'remove' then
    update su_assignments set state = 'removed', note = nullif(su_txt(p, 'note', 300), ''), updated_at = su_now() where id = a.id;
  else
    if v_due is null or v_due < su_today() then perform su_fail('Choose a due date from today on.'); end if;
    update su_assignments set state = 'active', due_on = v_due, feedback_until = case when coalesce((p ->> 'reopen')::boolean, false) then v_due else feedback_until end, note = nullif(su_txt(p, 'note', 300), ''), updated_at = su_now() where id = a.id;
  end if;
  perform su_log('due date ' || coalesce(p ->> 'do', 'set'), a.edition_id, a.round_id, a.id, v_due::text);
end $$;

create or replace function public.su_add_offline(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare r su_rounds; s staff; begin
  perform su_need_management();
  select * into r from su_rounds where id = (p ->> 'roundId')::uuid;
  if r.id is null then perform su_fail('This review couldn''t be found.'); end if;
  if su_date(p, 'on') is null or su_date(p, 'on') > su_today() then perform su_fail('Enter the day it happened, today or earlier.'); end if;
  if su_txt(p, 'summary', 1500) = '' then perform su_fail('Say what happened.'); end if;
  if p ->> 'who' = 'staff' then select * into s from staff where id = nullif(p ->> 'staffId', '')::uuid; if s.id is null then perform su_fail('Choose the staff member.'); end if; end if;
  insert into su_offline (round_id, who, staff_id, staff_name, what, channel, happened_on, summary, recorded_by, recorded_by_name) values (r.id, p ->> 'who', s.id, s.full_name, p ->> 'what', p ->> 'channel', su_date(p, 'on'), su_txt(p, 'summary', 1500), auth.uid(), su_name(auth.uid()));
  perform su_log('offline record', null, r.id);
end $$;

/* The centre's decision. Admins only, like every other change to a policy. It only touches the policy's review dates when that's ticked. */
create or replace function public.su_decide(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare r su_rounds; v_id uuid; v_rev uuid; v_on date; v_next date; n record; begin
  if not su_is_admin() then perform su_fail('Recording a decision on a policy needs an admin login.', '42501'); end if;
  select * into r from su_rounds where id = (p ->> 'roundId')::uuid for update;
  if r.id is null or r.status = 'planned' then perform su_fail('This review hasn''t been shared yet.'); end if;
  if p ->> 'decision' not in ('change', 'no_change', 'deferred') or p ->> 'decision' is null then perform su_fail('Choose the decision.'); end if;
  if su_txt(p, 'reason', 2000) = '' then perform su_fail('Give the reason for the decision.'); end if;
  if coalesce((p ->> 'noFeedback')::boolean, false) and (exists (select 1 from su_feedback where round_id = r.id) or exists (select 1 from su_offline where round_id = r.id and what = 'contributed')) then perform su_fail('Feedback was received for this review, so "No feedback received" isn''t right.'); end if;
  if coalesce((p ->> 'recordReview')::boolean, false) then
    v_on := coalesce(su_date(p, 'reviewedOn'), su_today()); v_next := su_date(p, 'nextReviewDate');
    if v_on > su_today() then perform su_fail('Enter the date it was reviewed (today or earlier).'); end if;
    if v_next < v_on then perform su_fail('The next review can''t be before the review date.'); end if;
    insert into policy_reviews (policy_id, reviewed_on, next_review_date, reviewed_version_id, notes, reviewed_by)
      values (r.policy_id, v_on, v_next, (select current_version_id from policies where id = r.policy_id), left('Team review of version ' || r.version_number || '. Decision: ' || case p ->> 'decision' when 'change' then 'change' when 'no_change' then 'no change' else 'deferred' end || '. ' || su_txt(p, 'reason', 2000), 2000), auth.uid()) returning id into v_rev;
    select reviewed_on, next_review_date into n from policy_reviews where policy_id = r.policy_id order by reviewed_on desc, created_at desc limit 1;
    update policies set last_reviewed_at = n.reviewed_on, last_reviewed_by = auth.uid(), next_review_date = n.next_review_date where id = r.policy_id;
  end if;
  insert into su_decisions (round_id, decision, no_feedback, themes, reason, effective_on, action_text, action_owner, practice_check_on, decided_by, decided_by_name, decided_at, policy_review_id)
    values (r.id, p ->> 'decision', coalesce((p ->> 'noFeedback')::boolean, false), su_txt(p, 'themes', 2000), su_txt(p, 'reason', 2000), su_date(p, 'effectiveOn'), nullif(su_txt(p, 'actionText', 600), ''), nullif(su_txt(p, 'actionOwner', 120), ''), su_date(p, 'practiceCheckOn'), auth.uid(), su_name(auth.uid()), su_now(), v_rev) returning id into v_id;
  if p ->> 'decision' <> 'deferred' and r.status = 'open' then update su_rounds set status = 'decided', version = version + 1, updated_at = su_now() where id = r.id; end if;
  perform su_log('decision', null, r.id, v_id, p ->> 'decision');
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.su_decision_follow(p_id uuid, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare d su_decisions; v_sum text := su_txt(p, 'summary', 1000); v_who text; begin
  perform su_need_management();
  select * into d from su_decisions where id = p_id for update;
  if d.id is null then perform su_fail('That decision couldn''t be found.'); end if;
  if p ? 'practiceResult' then
    if su_date(p, 'practiceCheckedOn') is null or su_date(p, 'practiceCheckedOn') > su_today() then perform su_fail('Enter the day you checked, today or earlier.'); end if;
    if su_txt(p, 'practiceResult', 1500) = '' then perform su_fail('Say what you found.'); end if;
    update su_decisions set practice_checked_on = su_date(p, 'practiceCheckedOn'), practice_result = su_txt(p, 'practiceResult', 1500) where id = p_id;
    perform su_log('practice checked', null, d.round_id, d.id);
  else
    if coalesce((p ->> 'include')::boolean, false) then
      if v_sum = '' then perform su_fail('Write the summary staff will read.'); end if;
      if not coalesce((p ->> 'checked')::boolean, false) then perform su_fail('Confirm you''ve checked that nobody can be identified.'); end if;
      select split_part(f.staff_name, ' ', 1) into v_who from su_feedback f where f.round_id = d.round_id and char_length(split_part(f.staff_name, ' ', 1)) > 2 and v_sum ~* ('\m' || regexp_replace(split_part(f.staff_name, ' ', 1), '[^[:alpha:]]', '.', 'g') || '\M') limit 1;
      if v_who is not null then perform su_fail('The summary seems to name someone who gave feedback. Take their name out.'); end if;
    end if;
    update su_decisions set staff_summary = nullif(v_sum, ''), include_next = coalesce((p ->> 'include')::boolean, false), summary_ok_by = case when coalesce((p ->> 'include')::boolean, false) then auth.uid() end, summary_ok_at = case when coalesce((p ->> 'include')::boolean, false) then su_now() end where id = p_id;
    perform su_log('outcome ' || case when coalesce((p ->> 'include')::boolean, false) then 'shared' else 'not shared' end, null, d.round_id, d.id);
  end if;
end $$;

create or replace function public.su_retry(p_delivery uuid, p_email text, p_again boolean) returns void language plpgsql security definer set search_path = public as $$
declare d su_deliveries; v text; begin
  perform su_need_approver();
  select * into d from su_deliveries where id = p_delivery for update;
  if d.id is null or d.status not in ('failed', 'held', 'unsure', 'not_emailed') then perform su_fail('This copy has already gone, or is on its way.'); end if;
  if d.status = 'unsure' and p_again is not true then
    update su_deliveries set status = 'sent', reason = 'Marked as received by ' || su_name(auth.uid()) where id = d.id; perform su_log('marked received', d.edition_id, null, d.id); return;
  end if;
  select btrim(email) into v from staff where id = d.staff_id and status::text = 'active';
  if v is null or su_people_issue(d.staff_id) is not null then perform su_fail('Their email address still needs fixing on their staff record.'); end if;
  if lower(v) is distinct from lower(btrim(p_email)) then perform su_fail('Check the address you''re sending to.', '40001'); end if;
  update su_deliveries set status = 'queued', reason = null, email = v, attempts = 0, claimed_at = null, content = case when d.status = 'unsure' or lower(v) is distinct from lower(d.email) then coalesce(content, '{}') || jsonb_build_object('again', coalesce((content ->> 'again')::integer, 0) + 1) else content end where id = d.id;
  perform su_log('send again', d.edition_id, null, d.id);
end $$;

-- ---------------------------------------------------------------------------
-- 12. Settings, occasions
-- ---------------------------------------------------------------------------
create or replace function public.su_save_settings(p jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  perform su_need_approver();
  update su_settings set auto_prepare = coalesce((p ->> 'autoPrepare')::boolean, auto_prepare), prepare_day = coalesce((p ->> 'prepareDay')::integer, prepare_day), send_time = coalesce(nullif(p ->> 'sendTime', '')::time, send_time),
    signoff = case when p ? 'signoff' then su_txt(p, 'signoff', 300) else signoff end, signoff_names = case when p ? 'signoffNames' then su_txt(p, 'signoffNames', 120) else signoff_names end,
    reply_lead = case when p ? 'replyLead' then (select id from profiles where id = nullif(p ->> 'replyLead', '')::uuid and active and role::text in ('admin', 'manager')) else reply_lead end, updated_at = su_now(), updated_by = auth.uid() where id;
  perform su_log('settings changed', null);
end $$;
create or replace function public.su_set_access(p_profile uuid, p_on boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not su_is_admin() then perform su_fail('Only an admin can change who approves staff updates.', '42501'); end if;
  if not exists (select 1 from profiles where id = p_profile and role::text = 'manager') then perform su_fail('Choose a manager login.'); end if;
  insert into su_access (profile_id, can_approve, granted_by, granted_at) values (p_profile, p_on, auth.uid(), su_now()) on conflict (profile_id) do update set can_approve = excluded.can_approve, granted_by = excluded.granted_by, granted_at = excluded.granted_at;
  perform su_log(case when p_on then 'approval permission given' else 'approval permission removed' end, null, null, p_profile);
end $$;
create or replace function public.su_save_occasion(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid := coalesce(nullif(p ->> 'id', '')::uuid, gen_random_uuid()); begin
  perform su_need_management();
  if su_txt(p, 'title', 120) = '' then perform su_fail('Name the occasion.'); end if;
  if su_date(p, 'startsOn') is null then perform su_fail('Enter the date.'); end if;
  if su_txt(p, 'sourceName', 200) = '' then perform su_fail('Say where you checked the date.'); end if;
  insert into su_occasions (id, title, starts_on, source_name, created_by) values (v_id, su_txt(p, 'title', 120), su_date(p, 'startsOn'), su_txt(p, 'sourceName', 200), auth.uid()) on conflict (id) do nothing;
  update su_occasions set title = su_txt(p, 'title', 120), starts_on = su_date(p, 'startsOn'), ends_on = su_date(p, 'endsOn'), observed_on = su_date(p, 'observedOn'), source_name = su_txt(p, 'sourceName', 200), source_url = nullif(su_txt(p, 'sourceUrl', 400), ''),
    confirmed_by = case when coalesce((p ->> 'confirmed')::boolean, false) then auth.uid() end, confirmed_at = case when coalesce((p ->> 'confirmed')::boolean, false) then su_now() end,
    why_here = nullif(su_txt(p, 'whyHere', 600), ''), guidance = nullif(su_txt(p, 'guidance', 600), ''), resource_url = nullif(su_txt(p, 'resourceUrl', 400), ''), invitation = nullif(su_txt(p, 'invitation', 400), ''), room_lead = nullif(su_txt(p, 'roomLead', 120), ''), prepare_by = su_date(p, 'prepareBy'),
    relevant = coalesce((p ->> 'relevant')::boolean, true), updated_at = su_now() where id = v_id;
  return jsonb_build_object('id', v_id);
end $$;
create or replace function public.su_occasion_list() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin perform su_need_management(); return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'startsOn', starts_on, 'endsOn', ends_on, 'observedOn', observed_on, 'sourceName', source_name, 'sourceUrl', source_url, 'confirmed', confirmed_at is not null, 'whyHere', why_here, 'guidance', guidance, 'resourceUrl', resource_url, 'invitation', invitation, 'roomLead', room_lead, 'prepareBy', prepare_by, 'relevant', relevant) order by starts_on) from su_occasions where starts_on >= su_today() - 60), '[]'); end $$;

-- ---------------------------------------------------------------------------
-- 13. Reading it all back (admin and manager logins)
-- ---------------------------------------------------------------------------
create or replace function public.su_counts(p_rounds uuid[]) returns jsonb language sql stable security definer set search_path = public as $$
  with a as (select x.id, x.staff_id, su_state(x.id) st from su_assignments x where x.round_id = any (p_rounds) and x.published_at is not null)
  select jsonb_build_object('assigned', count(*) filter (where st <> 'removed'), 'people', count(distinct staff_id) filter (where st <> 'removed'), 'signed', count(*) filter (where st = 'signed'), 'due', count(*) filter (where st in ('awaiting', 'overdue')), 'overdue', count(*) filter (where st = 'overdue'),
    'upcoming', count(*) filter (where st = 'upcoming'), 'away', count(*) filter (where st in ('away', 'deferred')), 'ended', count(*) filter (where st in ('closed', 'superseded', 'withdrawn')),
    'questions', (select count(*) from su_feedback f where f.round_id = any (p_rounds) and f.kind in ('question', 'korero') and f.status = 'open'), 'suggestions', (select count(*) from su_feedback f where f.round_id = any (p_rounds) and f.kind = 'suggestion' and f.status = 'open')) from a $$;

create or replace function public.su_edition_row(e su_editions) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', e.id, 'month', e.month, 'kind', e.kind, 'status', e.status, 'title', e.title, 'subject', e.subject, 'sendDate', e.send_date, 'sendTime', to_char(e.send_time, 'HH24:MI'), 'sendAt', (select send_at from su_revisions where id = e.revision_id), 'publishedAt', e.published_at, 'updatedAt', e.updated_at, 'holdReason', e.hold_reason, 'version', e.version,
    'approvedBy', (select approved_by_name from su_revisions where id = e.revision_id), 'preparedBy', e.prepared_by,
    'counts', su_counts(array(select round_id from su_edition_rounds where edition_id = e.id)),
    'delivery', (select jsonb_build_object('total', count(*), 'sent', count(*) filter (where status = 'sent'), 'waiting', count(*) filter (where status in ('queued', 'sending')), 'trouble', count(*) filter (where status in ('failed', 'held', 'unsure')), 'notEmailed', count(*) filter (where status = 'not_emailed')) from su_deliveries where edition_id = e.id and kind = 'update')) $$;

create or replace function public.su_home() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform su_need_management();
  return jsonb_build_object('today', su_today(), 'now', su_now(), 'canApprove', su_can_approve(), 'isAdmin', su_is_admin(), 'me', auth.uid(),
    'settings', (select jsonb_build_object('autoPrepare', auto_prepare, 'prepareDay', prepare_day, 'sendTime', to_char(send_time, 'HH24:MI'), 'signoff', signoff, 'signoffNames', signoff_names, 'replyLead', reply_lead, 'lastError', last_prepare_error) from su_settings),
    'managers', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'role', p.role, 'canApprove', p.role::text = 'admin' or coalesce(a.can_approve, false)) order by p.full_name), '[]') from profiles p left join su_access a on a.profile_id = p.id where p.active and p.role::text in ('admin', 'manager')),
    'noLogin', (select count(*) from staff s where s.status::text = 'active' and not exists (select 1 from profiles p where p.staff_id = s.id and p.active)),
    'openReplies', (select count(*) from su_feedback f where su_sees(f) and f.status = 'open'),
    'editions', coalesce((select jsonb_agg(su_edition_row(e) order by e.month desc, e.kind, e.prepared_at) from su_editions e), '[]'));
end $$;

create or replace function public.su_round_row(r su_rounds) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', r.id, 'policyId', r.policy_id, 'versionId', r.version_id, 'version', r.version_number, 'policyTitle', r.policy_title, 'purpose', r.purpose, 'roundNo', r.round_no, 'heading', r.heading, 'scenario', r.scenario, 'question', r.question, 'about', r.about, 'changeSummary', r.change_summary,
    'compareVersionId', r.compare_version_id, 'opensOn', r.opens_on, 'dueOn', r.due_on, 'feedbackUntil', r.feedback_until, 'decisionOn', r.decision_on, 'practiceCheckOn', r.practice_check_on, 'minutes', r.reading_minutes, 'assignMode', r.assign_mode, 'status', r.status, 'statusNote', r.status_note, 'stale', case when r.status in ('planned', 'open') then su_stale(r.id) end, 'rev', r.version, 'replaces', r.replaces, 'createdAt', r.created_at,
    'leads', su_leads_json(r.id), 'counts', su_counts(array[r.id]), 'assignees', (select coalesce(jsonb_agg(a.staff_id), '[]') from su_assignments a where a.round_id = r.id and a.state <> 'removed')) $$;

create or replace function public.su_edition(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare e su_editions; begin
  perform su_need_management();
  select * into e from su_editions where id = p_id;
  if e.id is null then return null; end if;
  if e.status = 'draft' then perform su_sync_assigned(p_id); end if;
  return jsonb_build_object('row', su_edition_row(e), 'preheader', e.preheader, 'greeting', e.greeting, 'intro', e.intro, 'signoff', e.signoff, 'signoffNames', e.signoff_names, 'replyLead', e.reply_lead, 'sendIssue', e.send_issue, 'audience', e.audience, 'remindDays', e.remind_days,
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'section', i.section, 'kind', i.kind, 'title', i.title, 'body', i.body, 'startsOn', i.starts_on, 'endsOn', i.ends_on, 'observedOn', i.observed_on, 'prep', i.prep, 'lead', i.lead, 'deadline', i.deadline, 'rooms', to_jsonb(i.rooms), 'roles', to_jsonb(i.roles),
      'sourceType', i.source_type, 'sourceId', i.source_id, 'sourceLabel', i.source_label, 'sourceHref', i.source_href, 'why', i.why, 'state', i.state, 'needsOk', i.needs_ok, 'ok', i.ok_by is not null, 'sourceNew', i.source_new, 'sourceOld', i.source_state, 'gone', i.source_gone) order by i.position, i.created_at, i.id) from su_items i where i.edition_id = p_id), '[]'),
    'rounds', coalesce((select jsonb_agg(su_round_row(r) order by er.position) from su_edition_rounds er join su_rounds r on r.id = er.round_id where er.edition_id = p_id), '[]'),
    'openRounds', coalesce((select jsonb_agg(su_round_row(r) order by r.due_on) from su_rounds r where r.status = 'open' and not exists (select 1 from su_edition_rounds er where er.round_id = r.id and er.edition_id = p_id)), '[]'),
    'snapshot', case when e.status = 'draft' then su_snapshot(p_id) else (select content from su_revisions where id = e.revision_id) end,
    'fingerprint', case when e.status = 'draft' then su_fingerprint(p_id) end, 'problems', case when e.status = 'draft' then su_problems(p_id) else '[]' end,
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name, 'relief', s.is_relief, 'roomId', s.room_id, 'hasLogin', exists (select 1 from profiles p where p.staff_id = s.id and p.active)) order by s.full_name), '[]') from staff s where s.status::text = 'active'),
    'rooms', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort_order), '[]') from roster_rooms where lower(name) <> 'float'),
    'corrections', coalesce((select jsonb_agg(su_edition_row(c)) from su_editions c where c.parent_id = e.id), '[]'));
end $$;

/* Who has done what for one review. Everyone in management sees the states; only a review lead sees what was written. */
create or replace function public.su_round_view(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r su_rounds; begin
  perform su_need_management();
  select * into r from su_rounds where id = p_id;
  if r.id is null then return null; end if;
  return jsonb_build_object('today', su_today(), 'me', auth.uid(), 'isLead', exists (select 1 from su_round_leads where round_id = p_id and profile_id = auth.uid()), 'canApprove', su_can_approve(), 'isAdmin', su_is_admin(), 'round', su_round_row(r),
    'policy', (select jsonb_build_object('currentVersionId', p.current_version_id, 'nextReviewDate', p.next_review_date, 'reviewCycle', p.review_cycle, 'newest', (select jsonb_build_object('id', v.id, 'number', v.version_number, 'status', v.status, 'changeSummary', v.change_summary) from policy_versions v where v.policy_id = p.id order by v.version_number desc limit 1)) from policies p where p.id = r.policy_id),
    'replacedBy', (select id from su_rounds where replaces = r.id limit 1),
    'people', coalesce((select jsonb_agg(jsonb_build_object('assignmentId', a.id, 'staffId', a.staff_id, 'name', a.staff_name, 'state', su_state(a.id), 'dueOn', coalesce(a.due_on, r.due_on), 'note', a.note, 'awayUntil', su_leave_until(a.staff_id, su_today()), 'hasLogin', exists (select 1 from profiles p where p.staff_id = a.staff_id and p.active), 'current', exists (select 1 from staff s where s.id = a.staff_id and s.status::text = 'active'),
        'signedAt', (select signed_at from su_signatures s where s.assignment_id = a.id), 'receipt', (select receipt_no from su_signatures s where s.assignment_id = a.id), 'openItems', (select count(*) from su_feedback f where f.assignment_id = a.id and f.status = 'open' and f.kind in ('question', 'korero') and su_sees(f)),
        'offline', exists (select 1 from su_offline o where o.round_id = r.id and o.staff_id = a.staff_id and o.what = 'read'), 'remindedAt', (select max(created_at) from su_deliveries d where d.kind = 'reminder' and d.staff_id = a.staff_id and d.status <> 'skipped' and d.content -> 'reviews' @> jsonb_build_array(jsonb_build_object('assignmentId', a.id)))) order by a.staff_name)
      from su_assignments a where a.round_id = p_id and a.published_at is not null), '[]'),
    'feedback', coalesce((select jsonb_agg(su_feedback_json(f) order by f.created_at) from su_feedback f where f.round_id = p_id and su_sees(f)), '[]'), 'hidden', (select count(*) from su_feedback f where f.round_id = p_id and not su_sees(f)), 'feedbackCount', (select count(*) from su_feedback f where f.round_id = p_id),
    'offline', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'who', o.who, 'name', o.staff_name, 'what', o.what, 'channel', o.channel, 'on', o.happened_on, 'summary', o.summary, 'by', o.recorded_by_name) order by o.happened_on, o.recorded_at) from su_offline o where o.round_id = p_id), '[]'),
    'decisions', coalesce((select jsonb_agg(su_decision_json(d) order by d.decided_at desc) from su_decisions d where d.round_id = p_id), '[]'),
    'editions', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'at', e.published_at) order by e.published_at) from su_edition_rounds er join su_editions e on e.id = er.edition_id and e.status = 'published' where er.round_id = p_id), '[]'),
    'history', coalesce((select jsonb_agg(jsonb_build_object('at', h.at, 'who', h.actor_name, 'what', h.action) order by h.at desc) from su_events h where h.round_id = p_id and h.action not in ('signed', 'reply received')), '[]'));
end $$;
create or replace function public.su_decision_json(d su_decisions) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('id', d.id, 'decision', d.decision, 'noFeedback', d.no_feedback, 'themes', d.themes, 'reason', d.reason, 'effectiveOn', d.effective_on, 'actionText', d.action_text, 'actionOwner', d.action_owner, 'practiceCheckOn', d.practice_check_on, 'practiceCheckedOn', d.practice_checked_on, 'practiceResult', d.practice_result,
    'by', d.decided_by_name, 'at', d.decided_at, 'reviewRecorded', d.policy_review_id is not null, 'summary', d.staff_summary, 'includeNext', d.include_next) $$;

create or replace function public.su_report(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare e su_editions; begin
  perform su_need_management();
  select * into e from su_editions where id = p_id;
  if e.id is null or e.status <> 'published' then return null; end if;
  return jsonb_build_object('today', su_today(), 'canApprove', su_can_approve(), 'me', auth.uid(), 'row', su_edition_row(e), 'remindDays', e.remind_days,
    'rounds', coalesce((select jsonb_agg(su_round_row(r) order by er.position) from su_edition_rounds er join su_rounds r on r.id = er.round_id where er.edition_id = p_id), '[]'),
    'deliveries', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'name', d.staff_name, 'staffId', d.staff_id, 'email', d.email, 'nowEmail', (select btrim(email) from staff where id = d.staff_id), 'status', d.status, 'reason', d.reason, 'at', coalesce(d.sent_at, d.created_at), 'linkEnded', d.status = 'sent' and not exists (select 1 from su_links k where k.delivery_id = d.id and k.ended_at is null and k.expires_at > su_now()), 'hasLogin', exists (select 1 from profiles p where p.staff_id = d.staff_id and p.active)) order by d.kind desc, d.staff_name) from su_deliveries d where d.edition_id = p_id), '[]'),
    'says', coalesce((select jsonb_agg(su_feedback_json(f) order by f.created_at) from su_feedback f where f.edition_id = p_id and f.kind = 'say' and su_sees(f)), '[]'), 'saysHidden', (select count(*) from su_feedback f where f.edition_id = p_id and f.kind = 'say' and not su_sees(f)),
    'managers', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name), '[]') from profiles p where p.active and p.role::text in ('admin', 'manager')));
end $$;

/* Team reviews for a policy's Review & history. No names and nothing anyone wrote. */
create or replace function public.su_policy(p_policy uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform su_need_management();
  return coalesce((select jsonb_agg(jsonb_build_object('round', su_round_row(r) - 'assignees', 'decisions', coalesce((select jsonb_agg(su_decision_json(d) order by d.decided_at desc) from su_decisions d where d.round_id = r.id), '[]'),
    'whanau', (select count(*) from su_offline o where o.round_id = r.id and o.who = 'whanau'), 'feedbackCount', (select count(*) from su_feedback f where f.round_id = r.id)) order by r.created_at desc) from su_rounds r where r.policy_id = p_policy and r.status <> 'planned' and exists (select 1 from su_assignments a where a.round_id = r.id and a.published_at is not null)), '[]');
end $$;

-- ---------------------------------------------------------------------------
-- 14. Who may call what
-- ---------------------------------------------------------------------------
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'su\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname = any (array['su_home','su_edition','su_report','su_round_view','su_policy','su_occasion_list','su_sources','su_prepare','su_correction','su_save','su_suggest','su_save_round','su_attach_round','su_end_round','su_next_round','su_approve','su_cancel','su_feedback_act','su_remind','su_set_due','su_add_offline','su_decide','su_decision_follow','su_retry','su_link_act','su_signoff','su_save_settings','su_set_access','su_save_occasion',
      'su_my','su_my_edition','su_my_review','su_my_send','su_sign','su_my_answer','su_my_seen','su_my_say']) then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 15. The scheduler: every minute, and it only calls Earlydesk when there's
--     something to do (a draft to prepare, an approved update, or a reminder).
-- ---------------------------------------------------------------------------
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'earlydesk-staff-update';
    perform cron.schedule('earlydesk-staff-update', '* * * * *', $job$
      select net.http_post(
        url := 'https://www.earlydesk.nz/api/cron/staff-update', body := '{}'::jsonb,
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'earlydesk_cron_secret' limit 1)),
        timeout_milliseconds := 60000)
      where public.su_work_due() and exists (select 1 from vault.decrypted_secrets where name = 'earlydesk_cron_secret');
    $job$);
  end if;
end $$;

-- Checks (read-only):
--   select count(*) from public.su_editions;                                   -- 0 straight after running
--   select jobname, active from cron.job where jobname = 'earlydesk-staff-update';
--   select count(*) from public.centre_events where staff_update;              -- 0
--
-- Rollback (only before any update has been sent: this removes signatures):
--   select cron.unschedule('earlydesk-staff-update');
--   drop trigger if exists trg_email_messages_staff_update_guard on public.email_messages;
--   drop function if exists public.email_messages_staff_update_guard();
--   drop table if exists public.su_events, public.su_signatures, public.su_links, public.su_deliveries, public.su_decisions, public.su_offline, public.su_messages, public.su_feedback,
--     public.su_assignments, public.su_edition_rounds, public.su_round_leads, public.su_rounds, public.su_occasions, public.su_items, public.su_revisions, public.su_editions, public.su_access, public.su_settings cascade;
--   do $r$ declare f record; begin for f in select oid::regprocedure s from pg_proc where pronamespace = 'public'::regnamespace and proname like 'su\_%' loop execute 'drop function if exists ' || f.s || ' cascade'; end loop; end $r$;
--   alter table public.centre_events drop constraint if exists centre_events_staff_update_ok, drop column if exists staff_update, drop column if exists staff_update_title, drop column if exists staff_update_note;
