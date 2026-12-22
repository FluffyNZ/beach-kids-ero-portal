-- 0157: Internal evaluation (all five stages: Our question, Notice, Make sense,
-- Try a change, Check impact), as one additive change.
--
-- Privacy shape:
--   * Every table has row-level security on and NO direct grants to signed-in
--     users: all reads and writes go through the restricted ie_* functions
--     below, which re-check who is asking on every call.
--   * A contribution's text is only ever read by its author and by the
--     evaluation leads it was shared with (still active leads). Management
--     alone never reads originals; it works from reviewed, de-identified
--     excerpts, findings and summaries.
--   * Nothing here creates an evaluation: a migration never starts one.
--   * Team discussion, published summaries and originals are kept apart.

-- ---------------------------------------------------------------------------
-- Who is asking

create or replace function public.ie_is_mgmt() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active and role::text in ('admin', 'manager'));
$$;

create or replace function public.ie_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active and role::text = 'admin');
$$;

-- A verified login: active, and linked to a current staff member.
create or replace function public.ie_my_staff() returns uuid
language sql stable security definer set search_path = public as $$
  select p.staff_id from profiles p join staff s on s.id = p.staff_id and s.status = 'active'
   where p.id = auth.uid() and p.active and p.role::text in ('admin', 'manager', 'kaiako');
$$;

-- ---------------------------------------------------------------------------
-- Tables

create table if not exists public.ie_evaluations (
  id uuid primary key default gen_random_uuid(),
  centre_slug text not null default 'beach-kids' check (centre_slug ~ '^[a-z0-9-]{2,40}$'),
  parent_id uuid references public.ie_evaluations (id) on delete restrict,
  theme_title text not null check (length(btrim(theme_title)) between 1 and 200),
  short_question text not null check (length(btrim(short_question)) between 1 and 300),
  full_question text check (full_question is null or length(full_question) <= 2000),
  why_matters text check (why_matters is null or length(why_matters) <= 3000),
  already_working text check (already_working is null or length(already_working) <= 3000),
  progress_signs text check (progress_signs is null or length(progress_signs) <= 3000),
  shaped_by text check (shaped_by is null or length(shaped_by) <= 2000),
  check_back text check (check_back is null or length(check_back) <= 1000),
  whariki text check (whariki is null or length(whariki) <= 300),
  plan_year integer check (plan_year is null or plan_year between 2020 and 2100),
  start_date date,
  schedule jsonb not null default '{}'::jsonb check (jsonb_typeof(schedule) = 'object'),
  invite_input boolean not null default true,
  stage text not null default 'question' check (stage in ('question', 'notice', 'make_sense', 'try', 'impact')),
  status text not null default 'draft' check (status in ('draft', 'open', 'completed', 'archived')),
  starter text check (starter is null or starter in ('beach_kids_2026')),
  version integer not null default 1,
  client_key uuid unique,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  opened_at timestamptz,
  opened_by uuid references public.profiles (id)
);
-- One current shared centre focus by default.
create unique index if not exists ie_one_open_focus on public.ie_evaluations (centre_slug) where status = 'open';

create table if not exists public.ie_leads (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.ie_evaluations (id) on delete restrict,
  profile_id uuid not null references public.profiles (id),
  granted_by uuid not null references public.profiles (id),
  granted_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid references public.profiles (id)
);
create unique index if not exists ie_leads_one_active on public.ie_leads (evaluation_id, profile_id) where ended_at is null;

create table if not exists public.ie_contributions (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.ie_evaluations (id) on delete restrict,
  author_id uuid not null references public.profiles (id),
  credited_staff_id uuid references public.staff (id),
  credit_confirmed boolean not null default false,
  kind text not null default 'example' check (kind in ('example', 'follow_up', 'whanau')),
  follow_up_of uuid references public.ie_contributions (id) on delete restrict,
  phase text not null default 'before' check (phase in ('before', 'follow_up')),
  event_date date not null,
  room_id uuid references public.roster_rooms (id) on delete set null,
  source text not null default 'observation' check (source in ('observation', 'reflection', 'child_words', 'whanau', 'learning_story', 'teaching_change', 'team_discussion', 'supporting')),
  noticed text not null default '' check (length(noticed) <= 4000),
  next_text text check (next_text is null or length(next_text) <= 4000),
  reference_label text check (reference_label is null or length(reference_label) <= 200),
  reference_url text check (reference_url is null or (reference_url ~ '^https://[^\s/$.?#][^\s]*$' and length(reference_url) <= 2000)),
  whanau jsonb check (whanau is null or jsonb_typeof(whanau) = 'object'),
  status text not null default 'draft' check (status in ('draft', 'shared', 'withdrawn')),
  version integer not null default 1,
  shared_version integer not null default 0,
  submitted_at timestamptz,
  withdrawn_at timestamptz,
  client_key uuid unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ie_contrib_eval on public.ie_contributions (evaluation_id, status, event_date desc);
create index if not exists ie_contrib_author on public.ie_contributions (author_id);

create table if not exists public.ie_contribution_versions (
  id uuid primary key default gen_random_uuid(),
  contribution_id uuid not null references public.ie_contributions (id) on delete restrict,
  version integer not null,
  event_date date not null, room_id uuid, source text not null,
  noticed text not null, next_text text,
  correction_note text check (correction_note is null or length(correction_note) <= 1000),
  saved_by uuid not null,
  saved_at timestamptz not null default now(),
  unique (contribution_id, version)
);

-- Who a contribution was shared with, fixed at the moment of sharing.
create table if not exists public.ie_contribution_audience (
  contribution_id uuid not null references public.ie_contributions (id) on delete restrict,
  profile_id uuid not null references public.profiles (id),
  added_at timestamptz not null default now(),
  primary key (contribution_id, profile_id)
);

create table if not exists public.ie_excerpts (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.ie_evaluations (id) on delete restrict,
  contribution_id uuid references public.ie_contributions (id) on delete restrict,
  room_id uuid references public.roster_rooms (id) on delete set null,
  source text not null default 'observation',
  phase text not null default 'before' check (phase in ('before', 'follow_up')),
  excerpt text not null check (length(btrim(excerpt)) between 1 and 1200),
  status text not null default 'cleared' check (status in ('cleared', 'withdrawn')),
  reviewed_by uuid not null references public.profiles (id),
  reviewed_at timestamptz not null default now()
);

create table if not exists public.ie_korero (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.ie_evaluations (id) on delete restrict,
  meet_date date,
  meet_time time,
  duration_min integer not null default 15 check (duration_min between 5 and 180),
  question text check (question is null or length(question) <= 500),
  excerpt_ids uuid[] not null default '{}',
  notes jsonb not null default '{}'::jsonb check (jsonb_typeof(notes) = 'object'),
  status text not null default 'planned' check (status in ('planned', 'held', 'cancelled')),
  guide_published boolean not null default false,
  version integer not null default 1,
  client_key uuid unique,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ie_responses (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.ie_evaluations (id) on delete restrict,
  about text not null check (about in ('korero', 'finding', 'interpretation')),
  about_id uuid,
  author_id uuid not null references public.profiles (id),
  body text not null check (length(btrim(body)) between 1 and 3000),
  client_key uuid unique,
  created_at timestamptz not null default now()
);

create table if not exists public.ie_findings (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.ie_evaluations (id) on delete restrict,
  korero_id uuid references public.ie_korero (id) on delete set null,
  draft_text text not null check (length(btrim(draft_text)) between 1 and 6000),
  disagreements text check (disagreements is null or length(disagreements) <= 4000),
  voice_impact text check (voice_impact is null or length(voice_impact) <= 3000),
  team_summary text check (team_summary is null or length(team_summary) <= 4000),
  status text not null default 'draft' check (status in ('draft', 'confirmed', 'published')),
  confirmed_by uuid references public.profiles (id), confirmed_at timestamptz,
  published_by uuid references public.profiles (id), published_at timestamptz,
  version integer not null default 1,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ie_actions (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.ie_evaluations (id) on delete restrict,
  finding_id uuid references public.ie_findings (id) on delete set null,
  parent_action_id uuid references public.ie_actions (id) on delete restrict,
  kind text not null default 'trial' check (kind in ('trial', 'retain')),
  decision text not null check (length(btrim(decision)) between 1 and 1000),
  reason text check (reason is null or length(reason) <= 2000),
  baseline text check (baseline is null or length(baseline) <= 2000),
  progress_sign text check (progress_sign is null or length(progress_sign) <= 1000),
  instructions text check (instructions is null or length(instructions) <= 2000),
  owner_profile_id uuid references public.profiles (id),
  room_ids uuid[] not null default '{}',
  trial_from date, trial_to date, revisit_date date,
  status text not null default 'active' check (status in ('active', 'done', 'cancelled')),
  task_client_key uuid unique,
  task_id uuid,
  task_state text not null default 'none' check (task_state in ('none', 'pending', 'linked', 'failed')),
  version integer not null default 1,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (trial_to is null or trial_from is null or trial_to >= trial_from)
);

create table if not exists public.ie_action_notes (
  id uuid primary key default gen_random_uuid(),
  action_id uuid not null references public.ie_actions (id) on delete restrict,
  author_id uuid not null references public.profiles (id),
  kind text not null check (kind in ('implementation', 'barrier', 'change', 'follow_up', 'history')),
  body text not null check (length(btrim(body)) between 1 and 3000),
  note_date date not null,
  client_key uuid unique,
  created_at timestamptz not null default now()
);

create table if not exists public.ie_impacts (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.ie_evaluations (id) on delete restrict,
  action_id uuid references public.ie_actions (id) on delete set null,
  implemented text check (implemented is null or length(implemented) <= 3000),
  difference text check (difference is null or length(difference) <= 3000),
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object'),
  result text check (result is null or result in ('improvement', 'mixed', 'no_change', 'unintended', 'insufficient')),
  decision text check (decision is null or decision in ('keep', 'adapt', 'stop', 'gather_more')),
  decision_reason text check (decision_reason is null or length(decision_reason) <= 2000),
  next_owner_profile_id uuid references public.profiles (id),
  next_review_date date,
  status text not null default 'draft' check (status in ('draft', 'confirmed')),
  confirmed_by uuid references public.profiles (id), confirmed_at timestamptz,
  version integer not null default 1,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ie_whanau_invites (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.ie_evaluations (id) on delete restrict,
  prompt text not null check (length(btrim(prompt)) between 1 and 600),
  invited_on date not null,
  channel text not null check (channel in ('in_person', 'phone', 'email', 'app', 'hui', 'other')),
  audience text check (audience is null or length(audience) <= 300),
  maori_invite boolean not null default false,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);

create table if not exists public.ie_outputs (
  id uuid primary key default gen_random_uuid(),
  evaluation_id uuid not null references public.ie_evaluations (id) on delete restrict,
  kind text not null check (kind in ('whanau_update', 'ero_summary')),
  content jsonb not null default '{}'::jsonb check (jsonb_typeof(content) = 'object'),
  interim boolean not null default false,
  version integer not null default 1,
  status text not null default 'draft' check (status in ('draft', 'approved')),
  approved_version integer,
  approved_hash text,
  approved_by uuid references public.profiles (id),
  approved_at timestamptz,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ie_releases (
  id uuid primary key default gen_random_uuid(),
  output_id uuid not null references public.ie_outputs (id) on delete restrict,
  output_version integer not null,
  content_hash text not null,
  snapshot jsonb not null,
  destination text not null check (destination in ('evidence_library', 'audit_pack')),
  audience text not null check (length(audience) between 1 and 200),
  evidence_id uuid,
  released_by uuid not null references public.profiles (id),
  released_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  withdrawn_by uuid references public.profiles (id),
  unique (output_id, output_version, destination)
);

create table if not exists public.ie_history (
  id bigserial primary key,
  evaluation_id uuid not null references public.ie_evaluations (id) on delete restrict,
  actor uuid,
  action text not null check (action ~ '^[a-z_]{2,40}$'),
  object_type text not null check (object_type ~ '^[a-z_]{2,30}$'),
  object_id uuid,
  from_value text, to_value text,
  reason text check (reason is null or length(reason) <= 1000),
  at timestamptz not null default now()
);
create index if not exists ie_history_eval on public.ie_history (evaluation_id, at);

alter table public.ie_evaluations enable row level security;
alter table public.ie_leads enable row level security;
alter table public.ie_contributions enable row level security;
alter table public.ie_contribution_versions enable row level security;
alter table public.ie_contribution_audience enable row level security;
alter table public.ie_excerpts enable row level security;
alter table public.ie_korero enable row level security;
alter table public.ie_responses enable row level security;
alter table public.ie_findings enable row level security;
alter table public.ie_actions enable row level security;
alter table public.ie_action_notes enable row level security;
alter table public.ie_impacts enable row level security;
alter table public.ie_whanau_invites enable row level security;
alter table public.ie_outputs enable row level security;
alter table public.ie_releases enable row level security;
alter table public.ie_history enable row level security;
revoke all on public.ie_evaluations, public.ie_leads, public.ie_contributions, public.ie_contribution_versions, public.ie_contribution_audience,
  public.ie_excerpts, public.ie_korero, public.ie_responses, public.ie_findings, public.ie_actions, public.ie_action_notes, public.ie_impacts,
  public.ie_whanau_invites, public.ie_outputs, public.ie_releases, public.ie_history from anon, authenticated;
revoke all on sequence public.ie_history_id_seq from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Role checks that depend on the tables

create or replace function public.ie_is_lead(p_eval uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.ie_my_staff() is not null and exists (
    select 1 from ie_leads where evaluation_id = p_eval and profile_id = auth.uid() and ended_at is null);
$$;

create or replace function public.ie_can_see(p_eval uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from ie_evaluations e where e.id = p_eval and (
    public.ie_is_mgmt() or public.ie_is_lead(e.id)
    or (public.ie_my_staff() is not null and e.status in ('open', 'completed'))));
$$;

-- Can read a contribution's text: the author, or a lead it was shared with
-- who is still an active lead. Management alone: no.
create or replace function public.ie_can_read(p_contribution uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from ie_contributions c where c.id = p_contribution and (
    c.author_id = auth.uid()
    or (c.status = 'shared' and public.ie_is_lead(c.evaluation_id)
        and exists (select 1 from ie_contribution_audience a where a.contribution_id = c.id and a.profile_id = auth.uid()))));
$$;

create or replace function public.ie_log(p_eval uuid, p_action text, p_type text, p_id uuid, p_from text default null, p_to text default null, p_reason text default null) returns void
language sql security definer set search_path = public as $$
  insert into ie_history (evaluation_id, actor, action, object_type, object_id, from_value, to_value, reason)
  values (p_eval, auth.uid(), p_action, p_type, p_id, p_from, p_to, nullif(left(btrim(coalesce(p_reason, '')), 1000), ''));
$$;

create or replace function public.ie_fail(p_message text, p_code text default '22023') returns void
language plpgsql as $$ begin raise exception '%', p_message using errcode = p_code; end $$;

create or replace function public.ie_txt(p jsonb, k text, maxlen integer) returns text
language sql immutable as $$
  select case when p ? k and jsonb_typeof(p->k) = 'string' and length(btrim(p->>k)) > 0 then left(btrim(p->>k), maxlen) else null end;
$$;

create or replace function public.ie_date(p jsonb, k text) returns date
language plpgsql immutable as $$
begin
  if not (p ? k) or jsonb_typeof(p->k) <> 'string' or (p->>k) !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  return (p->>k)::date;
exception when others then return null;
end $$;

-- The leads who would receive a contribution shared now: active leads who are
-- verified (active login linked to current staff). Names resolved from the
-- current assignments, never typed.
create or replace function public.ie_audience(p_eval uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('profileId', p.id, 'name', p.full_name) order by p.full_name), '[]'::jsonb)
    from ie_leads l join profiles p on p.id = l.profile_id and p.active
    join staff s on s.id = p.staff_id and s.status = 'active'
   where l.evaluation_id = p_eval and l.ended_at is null;
$$;

-- ---------------------------------------------------------------------------
-- Stage 1: the evaluation (management)

create or replace function public.ie_save_evaluation(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p->>'id', '')::uuid; e ie_evaluations; v_key uuid := nullif(p->>'clientKey', '')::uuid;
  v_title text := ie_txt(p, 'themeTitle', 200); v_short text := ie_txt(p, 'shortQuestion', 300);
begin
  if not ie_is_mgmt() then perform ie_fail('Only management can set up an evaluation.', '42501'); end if;
  if v_title is null or v_short is null then perform ie_fail('Add a title and the question you''ll start with.'); end if;
  if v_id is null then
    if v_key is null then perform ie_fail('Please reload the page and try again.'); end if;
    select * into e from ie_evaluations where client_key = v_key;
    if found then return jsonb_build_object('id', e.id, 'version', e.version); end if;
    if nullif(p->>'parentId', '') is not null and not exists (select 1 from ie_evaluations where id = (p->>'parentId')::uuid) then perform ie_fail('That earlier focus wasn''t found.'); end if;
    insert into ie_evaluations (parent_id, theme_title, short_question, full_question, why_matters, already_working, progress_signs, shaped_by, check_back, whariki,
      plan_year, start_date, schedule, invite_input, starter, client_key, created_by)
    values (nullif(p->>'parentId', '')::uuid, v_title, v_short, ie_txt(p, 'fullQuestion', 2000), ie_txt(p, 'whyMatters', 3000), ie_txt(p, 'alreadyWorking', 3000),
      ie_txt(p, 'progressSigns', 3000), ie_txt(p, 'shapedBy', 2000), ie_txt(p, 'checkBack', 1000), ie_txt(p, 'whariki', 300),
      nullif(p->>'planYear', '')::integer, ie_date(p, 'startDate'), coalesce(p->'schedule', '{}'::jsonb), coalesce((p->>'inviteInput')::boolean, true),
      nullif(p->>'starter', ''), v_key, auth.uid())
    returning * into e;
    perform ie_log(e.id, 'created', 'evaluation', e.id, null, 'draft', case when e.parent_id is not null then 'New focus under the same theme' end);
    return jsonb_build_object('id', e.id, 'version', e.version);
  end if;
  select * into e from ie_evaluations where id = v_id for update;
  if not found then perform ie_fail('That evaluation wasn''t found.'); end if;
  if e.status = 'archived' then perform ie_fail('This evaluation is archived. Reopen it first.'); end if;
  if e.version <> coalesce((p->>'expectedVersion')::integer, -1) then perform ie_fail('Someone else changed this since you opened it. Reload to see their changes, then make yours again.', '40001'); end if;
  update ie_evaluations set theme_title = v_title, short_question = v_short, full_question = ie_txt(p, 'fullQuestion', 2000),
    why_matters = ie_txt(p, 'whyMatters', 3000), already_working = ie_txt(p, 'alreadyWorking', 3000), progress_signs = ie_txt(p, 'progressSigns', 3000),
    shaped_by = ie_txt(p, 'shapedBy', 2000), check_back = ie_txt(p, 'checkBack', 1000), whariki = ie_txt(p, 'whariki', 300),
    plan_year = nullif(p->>'planYear', '')::integer, start_date = ie_date(p, 'startDate'), schedule = coalesce(p->'schedule', '{}'::jsonb),
    invite_input = coalesce((p->>'inviteInput')::boolean, invite_input), version = version + 1, updated_at = now()
   where id = v_id returning * into e;
  perform ie_log(e.id, 'edited', 'evaluation', e.id);
  return jsonb_build_object('id', e.id, 'version', e.version);
end $$;

-- Official stage and status: management only, always with who, when and why.
create or replace function public.ie_set_stage(p_eval uuid, p_expected integer, p_stage text, p_status text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e ie_evaluations;
begin
  if not ie_is_mgmt() then perform ie_fail('Only management can change the official stage.', '42501'); end if;
  select * into e from ie_evaluations where id = p_eval for update;
  if not found then perform ie_fail('That evaluation wasn''t found.'); end if;
  if e.version <> p_expected then perform ie_fail('This changed since you opened it. Reload, then try again.', '40001'); end if;
  if p_stage is not null and p_stage not in ('question', 'notice', 'make_sense', 'try', 'impact') then perform ie_fail('Choose a stage.'); end if;
  if p_status is not null and p_status not in ('draft', 'open', 'completed', 'archived') then perform ie_fail('Choose a status.'); end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 and (p_status is distinct from e.status or p_stage is distinct from e.stage) and not (e.status = 'draft' and p_status = 'open') then
    perform ie_fail('Say why, so the record shows it.');
  end if;
  if p_status = 'open' and e.status <> 'open' and exists (select 1 from ie_evaluations where status = 'open' and centre_slug = e.centre_slug and id <> e.id) then
    perform ie_fail('Another focus is open. Complete or archive it first, so the team has one shared question.');
  end if;
  update ie_evaluations set stage = coalesce(p_stage, stage), status = coalesce(p_status, status), version = version + 1, updated_at = now(),
    opened_at = case when p_status = 'open' and opened_at is null then now() else opened_at end,
    opened_by = case when p_status = 'open' and opened_by is null then auth.uid() else opened_by end
   where id = p_eval returning * into e;
  if p_stage is not null then perform ie_log(e.id, 'stage', 'evaluation', e.id, null, p_stage, p_reason); end if;
  if p_status is not null then perform ie_log(e.id, 'status', 'evaluation', e.id, null, p_status, p_reason); end if;
  return jsonb_build_object('version', e.version, 'stage', e.stage, 'status', e.status);
end $$;

create or replace function public.ie_set_lead(p_eval uuid, p_profile uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not ie_is_mgmt() then perform ie_fail('Only management can choose evaluation leads.', '42501'); end if;
  if not exists (select 1 from ie_evaluations where id = p_eval) then perform ie_fail('That evaluation wasn''t found.'); end if;
  if p_on then
    if not exists (select 1 from profiles p join staff s on s.id = p.staff_id and s.status = 'active'
                    where p.id = p_profile and p.active and p.role::text in ('admin', 'manager', 'kaiako')) then
      perform ie_fail('Choose an active login that''s linked to a current staff member.');
    end if;
    if exists (select 1 from ie_leads where evaluation_id = p_eval and profile_id = p_profile and ended_at is null) then return; end if;
    insert into ie_leads (evaluation_id, profile_id, granted_by) values (p_eval, p_profile, auth.uid());
    perform ie_log(p_eval, 'lead_added', 'lead', p_profile);
  else
    update ie_leads set ended_at = now(), ended_by = auth.uid() where evaluation_id = p_eval and profile_id = p_profile and ended_at is null;
    if found then perform ie_log(p_eval, 'lead_ended', 'lead', p_profile); end if;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Stage 2: contributions (private drafts, sharing, corrections, withdrawal)

create or replace function public.ie_save_contribution(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p->>'id', '')::uuid; v_eval uuid := nullif(p->>'evaluationId', '')::uuid; c ie_contributions; e ie_evaluations;
  v_room uuid := nullif(p->>'roomId', '')::uuid; v_date date := ie_date(p, 'eventDate'); v_source text := coalesce(nullif(p->>'source', ''), 'observation');
  v_credit uuid := nullif(p->>'creditedStaffId', '')::uuid; v_key uuid := nullif(p->>'clientKey', '')::uuid; v_follow uuid := nullif(p->>'followUpOf', '')::uuid;
  v_wh jsonb := p->'whanau';
begin
  if ie_my_staff() is null then perform ie_fail('Your login needs to be linked to a current staff member to add examples.', '42501'); end if;
  if v_date is null then v_date := (now() at time zone 'Pacific/Auckland')::date; end if;
  if v_date > (now() at time zone 'Pacific/Auckland')::date + 1 then perform ie_fail('The date can''t be in the future.'); end if;
  if v_room is not null and not exists (select 1 from roster_rooms where id = v_room) then perform ie_fail('Choose one of the rooms.'); end if;
  if v_credit is not null and not exists (select 1 from staff where id = v_credit and status = 'active') then perform ie_fail('Choose a current colleague.'); end if;
  if v_wh is not null and jsonb_typeof(v_wh) <> 'object' then v_wh := null; end if;
  if v_id is null then
    if v_key is null then perform ie_fail('Please reload the page and try again.'); end if;
    select * into c from ie_contributions where client_key = v_key and author_id = auth.uid();
    if found then return jsonb_build_object('id', c.id, 'version', c.version, 'status', c.status); end if;
    select * into e from ie_evaluations where id = v_eval;
    if not found or not ie_can_see(v_eval) then perform ie_fail('That evaluation isn''t available.', '42501'); end if;
    if e.status not in ('open', 'draft') then perform ie_fail('This evaluation isn''t taking examples right now.'); end if;
    if e.status = 'draft' and not (ie_is_lead(v_eval) or ie_is_mgmt()) then perform ie_fail('This evaluation isn''t open yet.', '42501'); end if;
    if v_follow is not null and not exists (select 1 from ie_contributions where id = v_follow and evaluation_id = v_eval and (author_id = auth.uid() or ie_can_read(id))) then perform ie_fail('That earlier example wasn''t found.'); end if;
    insert into ie_contributions (evaluation_id, author_id, credited_staff_id, credit_confirmed, kind, follow_up_of, phase, event_date, room_id, source, noticed, next_text,
      reference_label, reference_url, whanau, client_key)
    values (v_eval, auth.uid(), v_credit, coalesce((p->>'creditConfirmed')::boolean, false) and v_credit is not null,
      case when v_source = 'whanau' then 'whanau' when v_follow is not null then 'follow_up' else 'example' end, v_follow,
      case when coalesce(p->>'phase', '') = 'follow_up' or v_follow is not null then 'follow_up' else 'before' end,
      v_date, v_room, v_source, coalesce(left(p->>'noticed', 4000), ''), ie_txt(p, 'nextText', 4000), ie_txt(p, 'referenceLabel', 200),
      case when (p->>'referenceUrl') ~ '^https://' then left(p->>'referenceUrl', 2000) end, v_wh, v_key)
    returning * into c;
    return jsonb_build_object('id', c.id, 'version', c.version, 'status', c.status);
  end if;
  select * into c from ie_contributions where id = v_id for update;
  if not found or c.author_id <> auth.uid() then perform ie_fail('Only the person who wrote this can change it.', '42501'); end if;
  if c.status <> 'draft' then perform ie_fail('This has been shared. Add a dated correction instead.'); end if;
  if c.version <> coalesce((p->>'expectedVersion')::integer, -1) then perform ie_fail('This draft changed on another device. Reload to see the latest.', '40001'); end if;
  update ie_contributions set credited_staff_id = v_credit, credit_confirmed = coalesce((p->>'creditConfirmed')::boolean, false) and v_credit is not null,
    event_date = v_date, room_id = v_room, source = v_source, noticed = coalesce(left(p->>'noticed', 4000), ''), next_text = ie_txt(p, 'nextText', 4000),
    reference_label = ie_txt(p, 'referenceLabel', 200), reference_url = case when (p->>'referenceUrl') ~ '^https://' then left(p->>'referenceUrl', 2000) end,
    whanau = v_wh, kind = case when v_source = 'whanau' then 'whanau' when follow_up_of is not null then 'follow_up' else 'example' end,
    phase = case when coalesce(p->>'phase', phase) = 'follow_up' or follow_up_of is not null then 'follow_up' else 'before' end,
    version = version + 1, updated_at = now()
   where id = v_id returning * into c;
  return jsonb_build_object('id', c.id, 'version', c.version, 'status', c.status);
end $$;

-- Share with exactly the leads the author was shown. If the leads changed,
-- nothing is shared and the author is asked to look again.
create or replace function public.ie_share_contribution(p_id uuid, p_expected integer, p_audience uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c ie_contributions; v_now uuid[];
begin
  select * into c from ie_contributions where id = p_id for update;
  if not found or c.author_id <> auth.uid() then perform ie_fail('Only the person who wrote this can share it.', '42501'); end if;
  if ie_my_staff() is null then perform ie_fail('Your login needs to be linked to a current staff member.', '42501'); end if;
  if c.status = 'shared' then return jsonb_build_object('version', c.version, 'status', c.status); end if;
  if c.status <> 'draft' then perform ie_fail('This was withdrawn.'); end if;
  if c.version <> p_expected then perform ie_fail('This draft changed on another device. Reload to see the latest.', '40001'); end if;
  if length(btrim(c.noticed)) = 0 then perform ie_fail('Add what you noticed before sharing.'); end if;
  if c.credited_staff_id is not null and not c.credit_confirmed then perform ie_fail('Read it back to your colleague and tick that they agreed, then share.'); end if;
  if not exists (select 1 from ie_evaluations where id = c.evaluation_id and status in ('open', 'draft')) then perform ie_fail('This evaluation isn''t taking examples right now.'); end if;
  select coalesce(array_agg(l.profile_id order by l.profile_id), '{}') into v_now from ie_leads l join profiles p on p.id = l.profile_id and p.active
    join staff s on s.id = p.staff_id and s.status = 'active' where l.evaluation_id = c.evaluation_id and l.ended_at is null;
  if coalesce(array_length(v_now, 1), 0) = 0 then perform ie_fail('There''s no evaluation lead yet, so this stays a private draft. Ask management to choose a lead, then share.'); end if;
  if (select coalesce(array_agg(x order by x), '{}') from unnest(coalesce(p_audience, '{}')) x) <> v_now then
    perform ie_fail('Who will see this has changed. Check the names again, then share.', '40001');
  end if;
  insert into ie_contribution_audience (contribution_id, profile_id) select c.id, x from unnest(v_now) x on conflict do nothing;
  insert into ie_contribution_versions (contribution_id, version, event_date, room_id, source, noticed, next_text, saved_by)
  values (c.id, c.version, c.event_date, c.room_id, c.source, c.noticed, c.next_text, auth.uid());
  update ie_contributions set status = 'shared', shared_version = version, submitted_at = now(), updated_at = now() where id = c.id returning * into c;
  perform ie_log(c.evaluation_id, 'shared', 'contribution', c.id);
  return jsonb_build_object('version', c.version, 'status', c.status);
end $$;

create or replace function public.ie_correct_contribution(p_id uuid, p_expected integer, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c ie_contributions; v_note text := ie_txt(p, 'correctionNote', 1000); v_room uuid := nullif(p->>'roomId', '')::uuid; v_date date := ie_date(p, 'eventDate');
begin
  select * into c from ie_contributions where id = p_id for update;
  if not found or c.author_id <> auth.uid() then perform ie_fail('Only the person who wrote this can correct it.', '42501'); end if;
  if c.status <> 'shared' then perform ie_fail('Only a shared example can be corrected.'); end if;
  if c.version <> p_expected then perform ie_fail('This changed since you opened it. Reload to see the latest.', '40001'); end if;
  if v_note is null then perform ie_fail('Say what you corrected.'); end if;
  if length(btrim(coalesce(p->>'noticed', ''))) = 0 then perform ie_fail('Add what you noticed.'); end if;
  if v_room is not null and not exists (select 1 from roster_rooms where id = v_room) then perform ie_fail('Choose one of the rooms.'); end if;
  update ie_contributions set noticed = left(p->>'noticed', 4000), next_text = ie_txt(p, 'nextText', 4000), room_id = v_room,
    event_date = coalesce(v_date, event_date), source = coalesce(nullif(p->>'source', ''), source), version = version + 1, shared_version = version + 1, updated_at = now()
   where id = p_id returning * into c;
  insert into ie_contribution_versions (contribution_id, version, event_date, room_id, source, noticed, next_text, correction_note, saved_by)
  values (c.id, c.version, c.event_date, c.room_id, c.source, c.noticed, c.next_text, v_note, auth.uid());
  perform ie_log(c.evaluation_id, 'corrected', 'contribution', c.id);
  return jsonb_build_object('version', c.version, 'status', c.status);
end $$;

create or replace function public.ie_withdraw_contribution(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c ie_contributions;
begin
  select * into c from ie_contributions where id = p_id for update;
  if not found or c.author_id <> auth.uid() then perform ie_fail('Only the person who wrote this can withdraw it.', '42501'); end if;
  if c.status = 'withdrawn' then return; end if;
  update ie_contributions set status = 'withdrawn', withdrawn_at = now(), updated_at = now() where id = p_id;
  -- Anything a lead drew from it stops being used.
  update ie_excerpts set status = 'withdrawn' where contribution_id = p_id;
  if c.status = 'shared' then perform ie_log(c.evaluation_id, 'withdrawn', 'contribution', c.id); end if;
end $$;

-- ---------------------------------------------------------------------------
-- Stage 3: reviewed excerpts, kōrero, responses and findings (leads)

create or replace function public.ie_save_excerpt(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_eval uuid := nullif(p->>'evaluationId', '')::uuid; v_c uuid := nullif(p->>'contributionId', '')::uuid; c ie_contributions; x ie_excerpts;
  v_text text := ie_txt(p, 'excerpt', 1200);
begin
  if not ie_is_lead(v_eval) then perform ie_fail('Only an evaluation lead can prepare excerpts.', '42501'); end if;
  if v_text is null then perform ie_fail('Write the excerpt the team will see.'); end if;
  if v_c is not null then
    select * into c from ie_contributions where id = v_c;
    if not found or c.evaluation_id <> v_eval or not ie_can_read(v_c) then perform ie_fail('That example isn''t available.', '42501'); end if;
  end if;
  if nullif(p->>'id', '') is not null then
    update ie_excerpts set excerpt = v_text, reviewed_by = auth.uid(), reviewed_at = now()
     where id = (p->>'id')::uuid and evaluation_id = v_eval and status = 'cleared' returning * into x;
    if not found then perform ie_fail('That excerpt wasn''t found.'); end if;
  else
    insert into ie_excerpts (evaluation_id, contribution_id, room_id, source, phase, excerpt, reviewed_by)
    values (v_eval, v_c, case when v_c is not null then c.room_id else nullif(p->>'roomId', '')::uuid end,
      coalesce(c.source, nullif(p->>'source', ''), 'observation'), coalesce(c.phase, 'before'), v_text, auth.uid())
    returning * into x;
  end if;
  perform ie_log(v_eval, 'excerpt_reviewed', 'excerpt', x.id);
  return jsonb_build_object('id', x.id);
end $$;

create or replace function public.ie_save_korero(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_eval uuid := nullif(p->>'evaluationId', '')::uuid; v_id uuid := nullif(p->>'id', '')::uuid; k ie_korero; v_ex uuid[];
  v_key uuid := nullif(p->>'clientKey', '')::uuid; v_status text := coalesce(nullif(p->>'status', ''), 'planned'); v_old date;
begin
  if not (ie_is_lead(v_eval) or ie_is_mgmt()) then perform ie_fail('Only an evaluation lead can prepare kōrero.', '42501'); end if;
  if v_status not in ('planned', 'held', 'cancelled') then perform ie_fail('Choose a status.'); end if;
  select coalesce(array_agg(x), '{}') into v_ex from (select (jsonb_array_elements_text(coalesce(p->'excerptIds', '[]'::jsonb)))::uuid x) q;
  if exists (select 1 from unnest(v_ex) x where not exists (select 1 from ie_excerpts e where e.id = x and e.evaluation_id = v_eval)) then
    perform ie_fail('Choose reviewed excerpts from this evaluation.');
  end if;
  -- An excerpt withdrawn since the guide was made just drops out.
  select coalesce(array_agg(u.x order by u.n), '{}') into v_ex from unnest(v_ex) with ordinality u(x, n) join ie_excerpts e on e.id = u.x and e.status = 'cleared';
  if v_id is null then
    if v_key is null then perform ie_fail('Please reload the page and try again.'); end if;
    select * into k from ie_korero where client_key = v_key;
    if found then return jsonb_build_object('id', k.id, 'version', k.version); end if;
    insert into ie_korero (evaluation_id, meet_date, meet_time, duration_min, question, excerpt_ids, notes, status, guide_published, client_key, created_by)
    values (v_eval, ie_date(p, 'meetDate'), nullif(p->>'meetTime', '')::time, coalesce(nullif(p->>'durationMin', '')::integer, 15), ie_txt(p, 'question', 500), v_ex,
      coalesce(p->'notes', '{}'::jsonb), v_status, coalesce((p->>'guidePublished')::boolean, false), v_key, auth.uid())
    returning * into k;
    perform ie_log(v_eval, 'korero_planned', 'korero', k.id, null, k.meet_date::text);
    return jsonb_build_object('id', k.id, 'version', k.version);
  end if;
  select * into k from ie_korero where id = v_id and evaluation_id = v_eval for update;
  if not found then perform ie_fail('That kōrero wasn''t found.'); end if;
  if k.version <> coalesce((p->>'expectedVersion')::integer, -1) then perform ie_fail('This kōrero changed since you opened it. Reload, then try again.', '40001'); end if;
  v_old := k.meet_date;
  update ie_korero set meet_date = ie_date(p, 'meetDate'), meet_time = nullif(p->>'meetTime', '')::time, duration_min = coalesce(nullif(p->>'durationMin', '')::integer, 15),
    question = ie_txt(p, 'question', 500), excerpt_ids = v_ex, notes = coalesce(p->'notes', '{}'::jsonb), status = v_status,
    guide_published = coalesce((p->>'guidePublished')::boolean, false), version = version + 1, updated_at = now()
   where id = v_id returning * into k;
  if v_old is distinct from k.meet_date then perform ie_log(v_eval, 'korero_moved', 'korero', k.id, v_old::text, k.meet_date::text); end if;
  if k.status <> 'planned' then perform ie_log(v_eval, 'korero_' || k.status, 'korero', k.id); end if;
  return jsonb_build_object('id', k.id, 'version', k.version);
end $$;

-- A private response: to a discussion guide (absent staff), to a published
-- decision, or a different interpretation. Only the author and the leads read it.
create or replace function public.ie_respond(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_eval uuid := nullif(p->>'evaluationId', '')::uuid; v_about text := p->>'about'; v_id uuid := nullif(p->>'aboutId', '')::uuid; r ie_responses;
  v_key uuid := nullif(p->>'clientKey', '')::uuid; v_body text := ie_txt(p, 'body', 3000);
begin
  if ie_my_staff() is null or not ie_can_see(v_eval) then perform ie_fail('This evaluation isn''t available.', '42501'); end if;
  if v_about not in ('korero', 'finding', 'interpretation') then perform ie_fail('Choose what you''re responding to.'); end if;
  if v_body is null then perform ie_fail('Write your response.'); end if;
  if v_key is null then perform ie_fail('Please reload the page and try again.'); end if;
  if v_about = 'korero' and not exists (select 1 from ie_korero where id = v_id and evaluation_id = v_eval and guide_published) then perform ie_fail('That guide isn''t available.'); end if;
  if v_about = 'finding' and not exists (select 1 from ie_findings where id = v_id and evaluation_id = v_eval and status = 'published') then perform ie_fail('That decision isn''t available.'); end if;
  select * into r from ie_responses where client_key = v_key and author_id = auth.uid();
  if found then return jsonb_build_object('id', r.id); end if;
  insert into ie_responses (evaluation_id, about, about_id, author_id, body, client_key) values (v_eval, v_about, v_id, auth.uid(), v_body, v_key) returning * into r;
  return jsonb_build_object('id', r.id);
end $$;

-- Leads draft findings. Management confirms the analysis and publishes a
-- separate team summary. Disagreements stay in the record.
create or replace function public.ie_save_finding(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_eval uuid := nullif(p->>'evaluationId', '')::uuid; v_id uuid := nullif(p->>'id', '')::uuid; f ie_findings; v_step text := coalesce(p->>'step', 'save');
begin
  if not exists (select 1 from ie_evaluations where id = v_eval) then perform ie_fail('That evaluation wasn''t found.'); end if;
  if v_step = 'save' then
    if not (ie_is_lead(v_eval) or ie_is_mgmt()) then perform ie_fail('Only an evaluation lead can draft findings.', '42501'); end if;
    if ie_txt(p, 'draftText', 6000) is null then perform ie_fail('Write the finding.'); end if;
    if v_id is null then
      insert into ie_findings (evaluation_id, korero_id, draft_text, disagreements, voice_impact, team_summary, created_by)
      values (v_eval, nullif(p->>'koreroId', '')::uuid, ie_txt(p, 'draftText', 6000), ie_txt(p, 'disagreements', 4000), ie_txt(p, 'voiceImpact', 3000), ie_txt(p, 'teamSummary', 4000), auth.uid())
      returning * into f;
      perform ie_log(v_eval, 'finding_drafted', 'finding', f.id);
    else
      select * into f from ie_findings where id = v_id and evaluation_id = v_eval for update;
      if not found then perform ie_fail('That finding wasn''t found.'); end if;
      if f.version <> coalesce((p->>'expectedVersion')::integer, -1) then perform ie_fail('This finding changed since you opened it. Reload, then try again.', '40001'); end if;
      update ie_findings set draft_text = ie_txt(p, 'draftText', 6000), disagreements = ie_txt(p, 'disagreements', 4000), voice_impact = ie_txt(p, 'voiceImpact', 3000),
        team_summary = ie_txt(p, 'teamSummary', 4000), korero_id = nullif(p->>'koreroId', '')::uuid,
        -- Editing a published finding takes it back to draft: it needs confirming again.
        status = 'draft', confirmed_by = null, confirmed_at = null, version = version + 1, updated_at = now()
       where id = v_id returning * into f;
      perform ie_log(v_eval, 'finding_edited', 'finding', f.id);
    end if;
    return jsonb_build_object('id', f.id, 'version', f.version, 'status', f.status);
  end if;
  if not ie_is_mgmt() then perform ie_fail('Only management can confirm and publish findings.', '42501'); end if;
  select * into f from ie_findings where id = v_id and evaluation_id = v_eval for update;
  if not found then perform ie_fail('That finding wasn''t found.'); end if;
  if f.version <> coalesce((p->>'expectedVersion')::integer, -1) then perform ie_fail('This finding changed since you opened it. Read it again, then confirm.', '40001'); end if;
  if v_step = 'confirm' then
    update ie_findings set status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now(), version = version + 1, updated_at = now() where id = v_id returning * into f;
    perform ie_log(v_eval, 'finding_confirmed', 'finding', f.id);
  elsif v_step = 'publish' then
    if f.status <> 'confirmed' then perform ie_fail('Confirm the analysis first.'); end if;
    if length(btrim(coalesce(f.team_summary, ''))) = 0 then perform ie_fail('Write the team summary first.'); end if;
    update ie_findings set status = 'published', published_by = auth.uid(), published_at = now(), version = version + 1, updated_at = now() where id = v_id returning * into f;
    perform ie_log(v_eval, 'finding_published', 'finding', f.id);
  else
    perform ie_fail('Choose what to do.');
  end if;
  return jsonb_build_object('id', f.id, 'version', f.version, 'status', f.status);
end $$;

-- ---------------------------------------------------------------------------
-- Stage 4: try a change

create or replace function public.ie_save_action(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_eval uuid := nullif(p->>'evaluationId', '')::uuid; v_id uuid := nullif(p->>'id', '')::uuid; a ie_actions; v_owner uuid := nullif(p->>'ownerProfileId', '')::uuid;
  v_rooms uuid[]; v_from date := ie_date(p, 'trialFrom'); v_to date := ie_date(p, 'trialTo'); v_rev date := ie_date(p, 'revisitDate'); v_changes text := '';
begin
  if not (ie_is_lead(v_eval) or ie_is_mgmt()) then perform ie_fail('Only an evaluation lead or management can set up a trial.', '42501'); end if;
  if ie_txt(p, 'decision', 1000) is null then perform ie_fail('Write what you agreed to try.'); end if;
  if v_owner is not null and not exists (select 1 from profiles pr join staff s on s.id = pr.staff_id and s.status = 'active' where pr.id = v_owner and pr.active) then
    perform ie_fail('Choose a current colleague with an active login as the owner.');
  end if;
  select coalesce(array_agg(x), '{}') into v_rooms from (select (jsonb_array_elements_text(coalesce(p->'roomIds', '[]'::jsonb)))::uuid x) q;
  if exists (select 1 from unnest(v_rooms) x where not exists (select 1 from roster_rooms r where r.id = x)) then perform ie_fail('Choose rooms from the list.'); end if;
  if v_from is not null and v_to is not null and v_to < v_from then perform ie_fail('The trial ends before it starts.'); end if;
  if nullif(p->>'parentActionId', '') is not null and not exists (select 1 from ie_actions where id = (p->>'parentActionId')::uuid and evaluation_id = v_eval) then perform ie_fail('That earlier trial wasn''t found.'); end if;
  if v_id is null then
    insert into ie_actions (evaluation_id, finding_id, parent_action_id, kind, decision, reason, baseline, progress_sign, instructions, owner_profile_id, room_ids, trial_from, trial_to, revisit_date, created_by)
    values (v_eval, nullif(p->>'findingId', '')::uuid, nullif(p->>'parentActionId', '')::uuid, coalesce(nullif(p->>'kind', ''), 'trial'), ie_txt(p, 'decision', 1000), ie_txt(p, 'reason', 2000),
      ie_txt(p, 'baseline', 2000), ie_txt(p, 'progressSign', 1000), ie_txt(p, 'instructions', 2000), v_owner, v_rooms, v_from, v_to, v_rev, auth.uid())
    returning * into a;
    perform ie_log(v_eval, 'action_agreed', 'action', a.id);
    return jsonb_build_object('id', a.id, 'version', a.version);
  end if;
  select * into a from ie_actions where id = v_id and evaluation_id = v_eval for update;
  if not found then perform ie_fail('That trial wasn''t found.'); end if;
  if a.version <> coalesce((p->>'expectedVersion')::integer, -1) then perform ie_fail('This trial changed since you opened it. Reload, then try again.', '40001'); end if;
  if a.owner_profile_id is distinct from v_owner then v_changes := v_changes || 'Owner changed. '; end if;
  if a.trial_from is distinct from v_from or a.trial_to is distinct from v_to or a.revisit_date is distinct from v_rev then v_changes := v_changes || 'Dates changed. '; end if;
  update ie_actions set decision = ie_txt(p, 'decision', 1000), reason = ie_txt(p, 'reason', 2000), baseline = ie_txt(p, 'baseline', 2000), progress_sign = ie_txt(p, 'progressSign', 1000),
    instructions = ie_txt(p, 'instructions', 2000), owner_profile_id = v_owner, room_ids = v_rooms, trial_from = v_from, trial_to = v_to, revisit_date = v_rev,
    status = coalesce(nullif(p->>'status', ''), status), kind = coalesce(nullif(p->>'kind', ''), kind), version = version + 1, updated_at = now()
   where id = v_id returning * into a;
  if v_changes <> '' then
    insert into ie_action_notes (action_id, author_id, kind, body, note_date) values (a.id, auth.uid(), 'history', btrim(v_changes), (now() at time zone 'Pacific/Auckland')::date);
    perform ie_log(v_eval, 'action_changed', 'action', a.id, null, null, btrim(v_changes));
  end if;
  return jsonb_build_object('id', a.id, 'version', a.version);
end $$;

create or replace function public.ie_action_note(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a ie_actions; n ie_action_notes; v_key uuid := nullif(p->>'clientKey', '')::uuid;
begin
  select * into a from ie_actions where id = nullif(p->>'actionId', '')::uuid;
  if not found then perform ie_fail('That trial wasn''t found.'); end if;
  if not (a.owner_profile_id = auth.uid() and ie_my_staff() is not null) and not ie_is_lead(a.evaluation_id) then perform ie_fail('Only the trial''s owner or a lead can add notes.', '42501'); end if;
  if coalesce(p->>'kind', '') not in ('implementation', 'barrier', 'change', 'follow_up') then perform ie_fail('Choose what kind of note this is.'); end if;
  if ie_txt(p, 'body', 3000) is null then perform ie_fail('Write the note.'); end if;
  if v_key is null then perform ie_fail('Please reload the page and try again.'); end if;
  select * into n from ie_action_notes where client_key = v_key;
  if found then return jsonb_build_object('id', n.id); end if;
  insert into ie_action_notes (action_id, author_id, kind, body, note_date, client_key)
  values (a.id, auth.uid(), p->>'kind', ie_txt(p, 'body', 3000), coalesce(ie_date(p, 'noteDate'), (now() at time zone 'Pacific/Auckland')::date), v_key) returning * into n;
  return jsonb_build_object('id', n.id);
end $$;

-- Tasks: one stable key per trial, so a retry never makes a second task.
create or replace function public.ie_task_link(p_action uuid, p_task uuid, p_state text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a ie_actions;
begin
  if not ie_is_mgmt() then perform ie_fail('Only management can add trials to Tasks.', '42501'); end if;
  select * into a from ie_actions where id = p_action for update;
  if not found then perform ie_fail('That trial wasn''t found.'); end if;
  if p_state is null then
    if a.task_client_key is null then update ie_actions set task_client_key = gen_random_uuid(), task_state = 'pending' where id = a.id returning * into a; end if;
    return jsonb_build_object('key', a.task_client_key, 'taskId', a.task_id, 'state', a.task_state);
  end if;
  if p_state not in ('linked', 'failed') then perform ie_fail('Unknown state.'); end if;
  update ie_actions set task_id = coalesce(p_task, task_id), task_state = p_state where id = a.id returning * into a;
  if p_state = 'linked' then perform ie_log(a.evaluation_id, 'task_linked', 'action', a.id); end if;
  return jsonb_build_object('key', a.task_client_key, 'taskId', a.task_id, 'state', a.task_state);
end $$;

-- ---------------------------------------------------------------------------
-- Stage 5: check impact. Management decides; Adapt can start a linked trial;
-- Gather more evidence returns the official stage to Notice.

create or replace function public.ie_save_impact(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_eval uuid := nullif(p->>'evaluationId', '')::uuid; v_id uuid := nullif(p->>'id', '')::uuid; i ie_impacts; v_step text := coalesce(p->>'step', 'save');
  v_next uuid := nullif(p->>'nextOwnerProfileId', '')::uuid; v_result text := nullif(p->>'result', ''); v_dec text := nullif(p->>'decision', ''); v_new uuid;
begin
  if v_result is not null and v_result not in ('improvement', 'mixed', 'no_change', 'unintended', 'insufficient') then perform ie_fail('Choose a result.'); end if;
  if v_dec is not null and v_dec not in ('keep', 'adapt', 'stop', 'gather_more') then perform ie_fail('Choose a decision.'); end if;
  if v_step = 'save' then
    if not (ie_is_lead(v_eval) or ie_is_mgmt()) then perform ie_fail('Only an evaluation lead or management can record an impact check.', '42501'); end if;
    if v_id is null then
      insert into ie_impacts (evaluation_id, action_id, implemented, difference, detail, result, created_by)
      values (v_eval, nullif(p->>'actionId', '')::uuid, ie_txt(p, 'implemented', 3000), ie_txt(p, 'difference', 3000), coalesce(p->'detail', '{}'::jsonb), v_result, auth.uid())
      returning * into i;
    else
      select * into i from ie_impacts where id = v_id and evaluation_id = v_eval for update;
      if not found then perform ie_fail('That impact check wasn''t found.'); end if;
      if i.status = 'confirmed' then perform ie_fail('This conclusion is confirmed. Start a new check instead.'); end if;
      if i.version <> coalesce((p->>'expectedVersion')::integer, -1) then perform ie_fail('This changed since you opened it. Reload, then try again.', '40001'); end if;
      update ie_impacts set implemented = ie_txt(p, 'implemented', 3000), difference = ie_txt(p, 'difference', 3000), detail = coalesce(p->'detail', '{}'::jsonb),
        result = v_result, action_id = nullif(p->>'actionId', '')::uuid, version = version + 1, updated_at = now() where id = v_id returning * into i;
    end if;
    perform ie_log(v_eval, 'impact_recorded', 'impact', i.id, null, v_result);
    return jsonb_build_object('id', i.id, 'version', i.version);
  end if;
  if not ie_is_mgmt() then perform ie_fail('Only management can decide what happens next.', '42501'); end if;
  select * into i from ie_impacts where id = v_id and evaluation_id = v_eval for update;
  if not found then perform ie_fail('That impact check wasn''t found.'); end if;
  if i.status = 'confirmed' then return jsonb_build_object('id', i.id, 'version', i.version); end if;
  if i.version <> coalesce((p->>'expectedVersion')::integer, -1) then perform ie_fail('This changed since you opened it. Read it again, then confirm.', '40001'); end if;
  if i.result is null then perform ie_fail('Record the result first.'); end if;
  if v_dec is null then perform ie_fail('Choose Keep, Adapt, Stop or Gather more evidence.'); end if;
  if ie_txt(p, 'decisionReason', 2000) is null then perform ie_fail('Say why.'); end if;
  if v_next is not null and not exists (select 1 from profiles pr join staff s on s.id = pr.staff_id and s.status = 'active' where pr.id = v_next and pr.active) then
    perform ie_fail('Choose a current colleague with an active login.');
  end if;
  update ie_impacts set decision = v_dec, decision_reason = ie_txt(p, 'decisionReason', 2000), next_owner_profile_id = v_next, next_review_date = ie_date(p, 'nextReviewDate'),
    status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now(), version = version + 1, updated_at = now() where id = v_id returning * into i;
  perform ie_log(v_eval, 'decision', 'impact', i.id, i.result, v_dec, i.decision_reason);
  if v_dec = 'adapt' and i.action_id is not null then
    insert into ie_actions (evaluation_id, finding_id, parent_action_id, kind, decision, reason, baseline, progress_sign, instructions, owner_profile_id, room_ids, revisit_date, created_by)
    select evaluation_id, finding_id, id, 'trial', 'Adapted: ' || left(decision, 980), i.decision_reason, baseline, progress_sign, instructions, coalesce(v_next, owner_profile_id), room_ids, i.next_review_date, auth.uid()
      from ie_actions where id = i.action_id returning id into v_new;
    update ie_actions set status = 'done', updated_at = now(), version = version + 1 where id = i.action_id;
    perform ie_log(v_eval, 'action_agreed', 'action', v_new, null, null, 'Linked trial from Adapt');
  elsif v_dec in ('keep', 'stop') and i.action_id is not null then
    update ie_actions set status = case when v_dec = 'stop' then 'cancelled' else 'done' end, updated_at = now(), version = version + 1 where id = i.action_id;
  end if;
  if v_dec = 'gather_more' then
    update ie_evaluations set stage = 'notice', version = version + 1, updated_at = now() where id = v_eval;
    perform ie_log(v_eval, 'stage', 'evaluation', v_eval, null, 'notice', 'Gather more evidence');
  end if;
  return jsonb_build_object('id', i.id, 'version', i.version, 'newActionId', v_new);
end $$;

create or replace function public.ie_save_invite(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_eval uuid := nullif(p->>'evaluationId', '')::uuid; w ie_whanau_invites;
begin
  if not (ie_is_lead(v_eval) or ie_is_mgmt()) then perform ie_fail('Only an evaluation lead or management can record an invitation.', '42501'); end if;
  if ie_txt(p, 'prompt', 600) is null then perform ie_fail('Write the question you asked.'); end if;
  if coalesce(p->>'channel', '') not in ('in_person', 'phone', 'email', 'app', 'hui', 'other') then perform ie_fail('Choose how you asked.'); end if;
  insert into ie_whanau_invites (evaluation_id, prompt, invited_on, channel, audience, maori_invite, created_by)
  values (v_eval, ie_txt(p, 'prompt', 600), coalesce(ie_date(p, 'invitedOn'), (now() at time zone 'Pacific/Auckland')::date), p->>'channel', ie_txt(p, 'audience', 300),
    coalesce((p->>'maoriInvite')::boolean, false), auth.uid()) returning * into w;
  perform ie_log(v_eval, 'whanau_invited', 'invite', w.id);
  return jsonb_build_object('id', w.id);
end $$;

-- ---------------------------------------------------------------------------
-- Outputs, approval and release

create or replace function public.ie_hash(p jsonb, p_interim boolean) returns text
language sql immutable as $$ select md5(coalesce(p::text, '') || '|' || coalesce(p_interim::text, '')); $$;

create or replace function public.ie_save_output(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_eval uuid := nullif(p->>'evaluationId', '')::uuid; v_id uuid := nullif(p->>'id', '')::uuid; o ie_outputs;
begin
  if not (ie_is_lead(v_eval) or ie_is_mgmt()) then perform ie_fail('Only an evaluation lead or management can prepare this.', '42501'); end if;
  if jsonb_typeof(coalesce(p->'content', 'null'::jsonb)) <> 'object' or length((p->'content')::text) > 60000 then perform ie_fail('That content couldn''t be saved.'); end if;
  if v_id is null then
    if coalesce(p->>'kind', '') not in ('whanau_update', 'ero_summary') then perform ie_fail('Choose what to prepare.'); end if;
    insert into ie_outputs (evaluation_id, kind, content, interim, created_by) values (v_eval, p->>'kind', p->'content', coalesce((p->>'interim')::boolean, false), auth.uid()) returning * into o;
  else
    select * into o from ie_outputs where id = v_id and evaluation_id = v_eval for update;
    if not found then perform ie_fail('That draft wasn''t found.'); end if;
    if o.version <> coalesce((p->>'expectedVersion')::integer, -1) then perform ie_fail('This draft changed since you opened it. Reload, then try again.', '40001'); end if;
    -- Any change after approval needs fresh approval.
    update ie_outputs set content = p->'content', interim = coalesce((p->>'interim')::boolean, interim), version = version + 1, status = 'draft', updated_at = now()
     where id = v_id returning * into o;
  end if;
  return jsonb_build_object('id', o.id, 'version', o.version, 'status', o.status);
end $$;

create or replace function public.ie_approve_output(p_id uuid, p_expected integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o ie_outputs;
begin
  if not ie_is_mgmt() then perform ie_fail('Only management can approve this.', '42501'); end if;
  select * into o from ie_outputs where id = p_id for update;
  if not found then perform ie_fail('That draft wasn''t found.'); end if;
  if o.version <> p_expected then perform ie_fail('This changed since you read it. Read it again, then approve.', '40001'); end if;
  update ie_outputs set status = 'approved', approved_version = version, approved_hash = ie_hash(content, interim), approved_by = auth.uid(), approved_at = now()
   where id = p_id returning * into o;
  perform ie_log(o.evaluation_id, 'output_approved', 'output', o.id, null, o.version::text);
  return jsonb_build_object('version', o.version, 'status', o.status);
end $$;

-- Record a release of the exact approved version. Released once per
-- version and destination; changed content or audience needs fresh approval.
create or replace function public.ie_release_output(p_id uuid, p_expected integer, p_destination text, p_audience text, p_evidence uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o ie_outputs; r ie_releases;
begin
  if not ie_is_mgmt() then perform ie_fail('Only management can release this.', '42501'); end if;
  if p_destination not in ('evidence_library', 'audit_pack') then perform ie_fail('Choose where it goes.'); end if;
  if length(btrim(coalesce(p_audience, ''))) = 0 then perform ie_fail('Say who will see it.'); end if;
  select * into o from ie_outputs where id = p_id for update;
  if not found then perform ie_fail('That draft wasn''t found.'); end if;
  if o.kind <> 'ero_summary' then perform ie_fail('Only an ERO summary can be saved there.'); end if;
  if o.status <> 'approved' or o.approved_version <> o.version or o.approved_hash <> ie_hash(o.content, o.interim) or o.version <> p_expected then
    perform ie_fail('This version hasn''t been approved. Review and approve it before it''s released.', '42501');
  end if;
  select * into r from ie_releases where output_id = o.id and output_version = o.version and destination = p_destination;
  if found then return jsonb_build_object('id', r.id, 'existing', true, 'evidenceId', r.evidence_id); end if;
  insert into ie_releases (output_id, output_version, content_hash, snapshot, destination, audience, evidence_id, released_by)
  values (o.id, o.version, o.approved_hash, jsonb_build_object('content', o.content, 'interim', o.interim), p_destination, btrim(p_audience), p_evidence, auth.uid())
  returning * into r;
  perform ie_log(o.evaluation_id, 'released', 'output', o.id, o.version::text, p_destination, btrim(p_audience));
  return jsonb_build_object('id', r.id, 'existing', false);
end $$;

create or replace function public.ie_withdraw_release(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r ie_releases; v_eval uuid;
begin
  if not ie_is_mgmt() then perform ie_fail('Only management can withdraw a release.', '42501'); end if;
  select * into r from ie_releases where id = p_id for update;
  if not found then perform ie_fail('That release wasn''t found.'); end if;
  if r.withdrawn_at is not null then return; end if;
  update ie_releases set withdrawn_at = now(), withdrawn_by = auth.uid() where id = p_id;
  select evaluation_id into v_eval from ie_outputs where id = r.output_id;
  perform ie_log(v_eval, 'release_withdrawn', 'output', r.output_id, null, r.destination, p_reason);
end $$;

-- ---------------------------------------------------------------------------
-- One read: everything this viewer may see, already filtered.

create or replace function public.ie_state(p_eval uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_mgmt boolean := ie_is_mgmt(); v_staff uuid := ie_my_staff(); v_me profiles; e ie_evaluations; v_lead boolean := false; v_room uuid; out jsonb;
begin
  select * into v_me from profiles where id = auth.uid() and active;
  if not found or (v_me.role::text not in ('admin', 'manager', 'kaiako')) then return jsonb_build_object('ready', true, 'allowed', false); end if;
  if not v_mgmt and v_staff is null then return jsonb_build_object('ready', true, 'allowed', false, 'reason', 'not_linked'); end if;
  select room_id into v_room from staff where id = v_staff;
  if p_eval is null then
    select * into e from ie_evaluations where status = 'open' order by opened_at desc nulls last limit 1;
    if not found then
      select * into e from ie_evaluations x where exists (select 1 from ie_leads l where l.evaluation_id = x.id and l.profile_id = auth.uid() and l.ended_at is null) and x.status = 'draft' and v_staff is not null order by created_at desc limit 1;
    end if;
  else
    select * into e from ie_evaluations where id = p_eval;
  end if;
  if e.id is not null and not ie_can_see(e.id) then e := null; end if;
  if e.id is not null then v_lead := ie_is_lead(e.id); end if;

  out := jsonb_build_object('ready', true, 'allowed', true,
    'viewer', jsonb_build_object('profileId', auth.uid(), 'name', v_me.full_name, 'mgmt', v_mgmt, 'admin', ie_is_admin(), 'lead', v_lead, 'staffId', v_staff, 'roomId', v_room),
    'today', (now() at time zone 'Pacific/Auckland')::date,
    'rooms', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort_order, name), '[]'::jsonb) from roster_rooms),
    'evaluations', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'themeTitle', x.theme_title, 'shortQuestion', x.short_question, 'stage', x.stage, 'status', x.status,
        'planYear', x.plan_year, 'startDate', x.start_date, 'parentId', x.parent_id, 'updatedAt', x.updated_at, 'openedAt', x.opened_at) order by x.created_at desc), '[]'::jsonb)
      from ie_evaluations x where ie_can_see(x.id) and (v_mgmt or x.status <> 'archived')));
  if e.id is null then return out || jsonb_build_object('evaluation', null); end if;

  out := out || jsonb_build_object(
    'evaluation', to_jsonb(e) - 'client_key' - 'created_by' - 'opened_by',
    'leads', (select coalesce(jsonb_agg(jsonb_build_object('profileId', l.profile_id, 'name', p.full_name, 'active', l.ended_at is null and p.active,
        'grantedAt', l.granted_at, 'endedAt', l.ended_at) order by l.granted_at), '[]'::jsonb)
      from ie_leads l join profiles p on p.id = l.profile_id where l.evaluation_id = e.id and (v_mgmt or l.ended_at is null)),
    'audience', ie_audience(e.id),
    'mine', (select coalesce(jsonb_agg(to_jsonb(c) - 'client_key' || jsonb_build_object(
        'creditedName', (select full_name from staff where id = c.credited_staff_id),
        'sharedWith', (select coalesce(jsonb_agg(p.full_name order by p.full_name), '[]'::jsonb) from ie_contribution_audience a join profiles p on p.id = a.profile_id where a.contribution_id = c.id),
        'versions', (select coalesce(jsonb_agg(jsonb_build_object('version', v.version, 'savedAt', v.saved_at, 'correctionNote', v.correction_note) order by v.version), '[]'::jsonb) from ie_contribution_versions v where v.contribution_id = c.id))
        order by c.event_date desc, c.created_at desc), '[]'::jsonb)
      from ie_contributions c where c.evaluation_id = e.id and c.author_id = auth.uid()),
    -- Originals: only a lead in the audience, while still a lead.
    'contributions', case when v_lead then (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'phase', c.phase, 'eventDate', c.event_date, 'roomId', c.room_id,
        'source', c.source, 'status', c.status, 'submittedAt', c.submitted_at, 'version', c.version, 'followUpOf', c.follow_up_of,
        'noticed', case when c.status = 'shared' then c.noticed end, 'nextText', case when c.status = 'shared' then c.next_text end,
        'referenceLabel', case when c.status = 'shared' then c.reference_label end,
        'whanau', case when c.status = 'shared' then c.whanau end,
        'authorName', (select full_name from profiles where id = c.author_id),
        'creditedName', (select full_name from staff where id = c.credited_staff_id),
        'corrected', c.version > (select min(version) from ie_contribution_versions where contribution_id = c.id)) order by c.event_date desc, c.submitted_at desc), '[]'::jsonb)
      from ie_contributions c where c.evaluation_id = e.id and c.status in ('shared', 'withdrawn') and c.author_id <> auth.uid()
        and exists (select 1 from ie_contribution_audience a where a.contribution_id = c.id and a.profile_id = auth.uid())) else '[]'::jsonb end,
    'gaps', case when v_lead or v_mgmt then jsonb_build_object(
        'rooms', (select coalesce(jsonb_agg(jsonb_build_object('roomId', r.id, 'name', r.name, 'count',
            (select count(*) from ie_contributions c where c.evaluation_id = e.id and c.status = 'shared' and c.room_id = r.id)) order by r.sort_order), '[]'::jsonb) from roster_rooms r),
        'whanau', (select count(*) from ie_contributions c where c.evaluation_id = e.id and c.status = 'shared' and c.source = 'whanau'),
        'childVoice', (select count(*) from ie_contributions c where c.evaluation_id = e.id and c.status = 'shared' and c.source = 'child_words'),
        'followUps', (select count(*) from ie_contributions c where c.evaluation_id = e.id and c.status = 'shared' and c.phase = 'follow_up'),
        'shared', (select count(*) from ie_contributions c where c.evaluation_id = e.id and c.status = 'shared')) end,
    'excerpts', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'contributionId', case when v_lead then x.contribution_id end, 'roomId', x.room_id, 'source', x.source,
        'phase', x.phase, 'excerpt', x.excerpt, 'status', x.status, 'reviewedAt', x.reviewed_at) order by x.reviewed_at desc), '[]'::jsonb)
      from ie_excerpts x where x.evaluation_id = e.id and x.status = 'cleared' and (v_lead or v_mgmt
        or exists (select 1 from ie_korero k where k.evaluation_id = e.id and k.guide_published and k.status <> 'cancelled' and x.id = any (k.excerpt_ids)))),
    'korero', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'meetDate', k.meet_date, 'meetTime', k.meet_time, 'durationMin', k.duration_min, 'question', k.question,
        'excerptIds', k.excerpt_ids, 'status', k.status, 'guidePublished', k.guide_published, 'version', k.version,
        'notes', case when v_lead or v_mgmt then k.notes end) order by k.meet_date nulls last, k.created_at), '[]'::jsonb)
      from ie_korero k where k.evaluation_id = e.id and (v_lead or v_mgmt or (k.guide_published and k.status <> 'cancelled'))),
    'responses', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'about', r.about, 'aboutId', r.about_id, 'body', r.body, 'createdAt', r.created_at,
        'mine', r.author_id = auth.uid(), 'authorName', case when v_lead then (select full_name from profiles where id = r.author_id) end) order by r.created_at), '[]'::jsonb)
      from ie_responses r where r.evaluation_id = e.id and (r.author_id = auth.uid() or v_lead)),
    'findings', (select coalesce(jsonb_agg(case when v_lead or v_mgmt then to_jsonb(f) - 'created_by' - 'confirmed_by' - 'published_by'
        else jsonb_build_object('id', f.id, 'status', f.status, 'team_summary', f.team_summary, 'published_at', f.published_at) end order by f.created_at), '[]'::jsonb)
      from ie_findings f where f.evaluation_id = e.id and (v_lead or v_mgmt or f.status = 'published')),
    'actions', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'decision', a.decision,
        'reason', a.reason, 'baseline', case when v_lead or v_mgmt then a.baseline end, 'progressSign', a.progress_sign, 'instructions', a.instructions,
        'ownerProfileId', a.owner_profile_id, 'ownerName', (select full_name from profiles where id = a.owner_profile_id), 'roomIds', a.room_ids,
        'trialFrom', a.trial_from, 'trialTo', a.trial_to, 'revisitDate', a.revisit_date, 'status', a.status, 'parentActionId', a.parent_action_id, 'findingId', a.finding_id,
        'taskState', case when v_mgmt then a.task_state end, 'taskId', case when v_mgmt then a.task_id end, 'version', a.version, 'mine', a.owner_profile_id = auth.uid(),
        'notes', case when v_lead or v_mgmt or a.owner_profile_id = auth.uid() then (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'body', n.body, 'noteDate', n.note_date,
            'authorName', (select full_name from profiles where id = n.author_id), 'createdAt', n.created_at) order by n.note_date, n.created_at), '[]'::jsonb) from ie_action_notes n where n.action_id = a.id) end)
        order by a.created_at), '[]'::jsonb)
      from ie_actions a where a.evaluation_id = e.id and (v_lead or v_mgmt or (a.status <> 'cancelled' and (a.owner_profile_id = auth.uid() or a.room_ids = '{}' or v_room = any (a.room_ids))))),
    'impacts', (select coalesce(jsonb_agg(case when v_lead or v_mgmt then to_jsonb(i) - 'created_by' - 'confirmed_by'
        else jsonb_build_object('id', i.id, 'result', i.result, 'decision', i.decision, 'decision_reason', i.decision_reason, 'confirmed_at', i.confirmed_at, 'next_review_date', i.next_review_date) end
        order by i.created_at), '[]'::jsonb)
      from ie_impacts i where i.evaluation_id = e.id and (v_lead or v_mgmt or i.status = 'confirmed')),
    'invites', case when v_lead or v_mgmt then (select coalesce(jsonb_agg(to_jsonb(w) - 'created_by' order by w.invited_on), '[]'::jsonb) from ie_whanau_invites w where w.evaluation_id = e.id) else '[]'::jsonb end,
    'outputs', case when v_lead or v_mgmt then (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'content', o.content, 'interim', o.interim, 'version', o.version,
        'status', case when o.status = 'approved' and o.approved_version = o.version and o.approved_hash = ie_hash(o.content, o.interim) then 'approved' else 'draft' end,
        'approvedVersion', o.approved_version, 'approvedAt', o.approved_at, 'approvedBy', (select full_name from profiles where id = o.approved_by)) order by o.created_at), '[]'::jsonb)
      from ie_outputs o where o.evaluation_id = e.id) else '[]'::jsonb end,
    'releases', case when v_mgmt then (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'outputId', r.output_id, 'outputVersion', r.output_version, 'destination', r.destination,
        'audience', r.audience, 'releasedAt', r.released_at, 'releasedBy', (select full_name from profiles where id = r.released_by), 'withdrawnAt', r.withdrawn_at, 'evidenceId', r.evidence_id)
        order by r.released_at), '[]'::jsonb) from ie_releases r join ie_outputs o on o.id = r.output_id where o.evaluation_id = e.id) else '[]'::jsonb end,
    'history', case when v_lead or v_mgmt then (select coalesce(jsonb_agg(jsonb_build_object('action', h.action, 'objectType', h.object_type, 'from', h.from_value, 'to', h.to_value,
        'reason', h.reason, 'at', h.at, 'actorName', (select full_name from profiles where id = h.actor)) order by h.at, h.id), '[]'::jsonb) from ie_history h where h.evaluation_id = e.id) else '[]'::jsonb end,
    -- Current colleagues, to credit a contribution someone gave verbally.
    'colleagues', (select coalesce(jsonb_agg(jsonb_build_object('staffId', s.id, 'name', s.full_name) order by s.full_name), '[]'::jsonb) from staff s where s.status = 'active'),
    'people', case when v_lead or v_mgmt then (select coalesce(jsonb_agg(jsonb_build_object('profileId', p.id, 'name', p.full_name, 'role', p.role::text) order by p.full_name), '[]'::jsonb)
      from profiles p join staff s on s.id = p.staff_id and s.status = 'active' where p.active and p.role::text in ('admin', 'manager', 'kaiako')) else '[]'::jsonb end);
  return out;
end $$;

-- Calendar: generic titles only, for management.
create or replace function public.ie_calendar(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.ie_is_mgmt() then '[]'::jsonb else coalesce((
    select jsonb_agg(x order by x->>'date') from (
      select jsonb_build_object('key', 'ie-korero:' || k.id, 'date', k.meet_date, 'time', k.meet_time, 'kind', 'korero', 'evaluationId', k.evaluation_id, 'status', k.status) x
        from ie_korero k join ie_evaluations e on e.id = k.evaluation_id and e.status in ('draft', 'open')
       where k.meet_date between p_from and p_to and k.status <> 'cancelled'
      union all
      select jsonb_build_object('key', 'ie-revisit:' || a.id, 'date', a.revisit_date, 'kind', 'trial_review', 'evaluationId', a.evaluation_id, 'status', a.status)
        from ie_actions a join ie_evaluations e on e.id = a.evaluation_id and e.status in ('draft', 'open')
       where a.revisit_date between p_from and p_to and a.status = 'active'
      union all
      select jsonb_build_object('key', 'ie-review:' || i.id, 'date', i.next_review_date, 'kind', 'impact_review', 'evaluationId', i.evaluation_id, 'status', i.status)
        from ie_impacts i join ie_evaluations e on e.id = i.evaluation_id and e.status in ('draft', 'open')
       where i.next_review_date between p_from and p_to and i.status = 'confirmed'
    ) q), '[]'::jsonb) end;
$$;


-- Audit Pack: only summaries management released there, still current.
create or replace function public.ie_audit_pack() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.ie_is_mgmt() then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'evaluationId', o.evaluation_id, 'themeTitle', e.theme_title, 'outputVersion', r.output_version,
      'content', r.snapshot->'content', 'interim', r.snapshot->'interim', 'releasedAt', r.released_at, 'audience', r.audience,
      'releasedBy', (select full_name from profiles where id = r.released_by)) order by r.released_at desc)
      from ie_releases r join ie_outputs o on o.id = r.output_id join ie_evaluations e on e.id = o.evaluation_id
     where r.destination = 'audit_pack' and r.withdrawn_at is null), '[]'::jsonb) end;
$$;

-- ---------------------------------------------------------------------------
-- Grants: the functions are the only way in.

revoke all on function public.ie_is_mgmt(), public.ie_is_admin(), public.ie_my_staff(), public.ie_is_lead(uuid), public.ie_can_see(uuid), public.ie_can_read(uuid),
  public.ie_log(uuid, text, text, uuid, text, text, text), public.ie_audience(uuid) from public, anon, authenticated;
revoke all on function public.ie_save_evaluation(jsonb), public.ie_set_stage(uuid, integer, text, text, text), public.ie_set_lead(uuid, uuid, boolean),
  public.ie_save_contribution(jsonb), public.ie_share_contribution(uuid, integer, uuid[]), public.ie_correct_contribution(uuid, integer, jsonb), public.ie_withdraw_contribution(uuid),
  public.ie_save_excerpt(jsonb), public.ie_save_korero(jsonb), public.ie_respond(jsonb), public.ie_save_finding(jsonb), public.ie_save_action(jsonb), public.ie_action_note(jsonb),
  public.ie_task_link(uuid, uuid, text), public.ie_save_impact(jsonb), public.ie_save_invite(jsonb), public.ie_save_output(jsonb), public.ie_approve_output(uuid, integer),
  public.ie_release_output(uuid, integer, text, text, uuid), public.ie_withdraw_release(uuid, text), public.ie_state(uuid), public.ie_calendar(date, date), public.ie_audit_pack() from public, anon;
grant execute on function public.ie_save_evaluation(jsonb), public.ie_set_stage(uuid, integer, text, text, text), public.ie_set_lead(uuid, uuid, boolean),
  public.ie_save_contribution(jsonb), public.ie_share_contribution(uuid, integer, uuid[]), public.ie_correct_contribution(uuid, integer, jsonb), public.ie_withdraw_contribution(uuid),
  public.ie_save_excerpt(jsonb), public.ie_save_korero(jsonb), public.ie_respond(jsonb), public.ie_save_finding(jsonb), public.ie_save_action(jsonb), public.ie_action_note(jsonb),
  public.ie_task_link(uuid, uuid, text), public.ie_save_impact(jsonb), public.ie_save_invite(jsonb), public.ie_save_output(jsonb), public.ie_approve_output(uuid, integer),
  public.ie_release_output(uuid, integer, text, text, uuid), public.ie_withdraw_release(uuid, text), public.ie_state(uuid), public.ie_calendar(date, date), public.ie_audit_pack() to authenticated;
-- The helpers run inside the functions above (as their owner); signed-in users can't call them directly.
grant execute on function public.ie_fail(text, text), public.ie_txt(jsonb, text, integer), public.ie_date(jsonb, text), public.ie_hash(jsonb, boolean) to authenticated;
