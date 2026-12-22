-- 0156: Professional Growth Cycle (PGC), stages 1–5 as one change.
--
-- Builds on 0056 (staff_growth_cycles, staff_growth_goals), which stay as
-- they are: management keeps the same access to cycles and goals, and the
-- legacy `reflections` field and the professional_growth_cycle document
-- category are left untouched and are never copied anywhere (no backfill).
--
-- What it adds (nothing existing is changed, moved or deleted):
--   1. growth_assignments: revocable, per-login permissions for one staff
--      member's cycle, granted by an admin in Settings → Users & access:
--      work (add work for them), coach, mentor and review. Never inferred
--      from a role, a title or a name. Nobody can be assigned to themselves.
--   2. growth_entries: a piece of work in a cycle (a note, a file, an HTTPS
--      link or a reference to another record). The working copy is private
--      to its author. Sharing copies the chosen version into
--      growth_entry_versions, which is all anyone else ever reads.
--   3. growth_entry_audience: who a shared entry is shared with (named
--      logins, or "the staff member's own login" so a later or changed
--      login still works). Withdrawn rows are kept, never deleted.
--   4. growth_replies: one dated thread per entry. Nobody can edit or
--      delete anyone's words, including their own.
--   5. growth_checkins: planned conversations (and Tōmua mentoring
--      meetings) between the staff member and one assigned person.
--   6. growth_reviews (+ items, acknowledgements): the annual statement.
--      Only an assigned reviewer who isn't the staff member can write or
--      issue it; issued statements are locked, corrections are new versions.
--   7. growth_suggestion_decisions: accepted / rejected optional tags, so a
--      rejected suggestion stays rejected.
--   8. growth_audit: who did what and when (never any text).
--   9. A private storage bucket, growth-files (PDF and DOCX, 10 MB).
--  10. staff_growth_goals.is_focus: the agreed focus (one per cycle).
--
-- Deleting a cycle (or a staff member) that has any work, check-in or
-- review now fails instead of erasing it. Removing a goal leaves work intact.
-- Safe to run more than once.

-- 0. The agreed focus -------------------------------------------------------------
alter table public.staff_growth_goals add column if not exists is_focus boolean not null default false;
create unique index if not exists staff_growth_goals_one_focus on public.staff_growth_goals (cycle_id) where is_focus;

-- 1. Helpers ------------------------------------------------------------------------
create or replace function public.growth_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active and role::text = 'admin');
$$;

create table if not exists public.growth_assignments (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id),
  staff_id uuid not null references public.staff (id),
  capability text not null check (capability in ('work', 'coach', 'mentor', 'review')),
  granted_by uuid references public.profiles (id),
  granted_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid references public.profiles (id)
);
create unique index if not exists growth_assignments_one_active on public.growth_assignments (profile_id, staff_id, capability) where ended_at is null;
create index if not exists growth_assignments_staff on public.growth_assignments (staff_id) where ended_at is null;

-- An active assignment for the signed-in, active login.
create or replace function public.growth_has(p_cap text, p_staff uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from growth_assignments a join profiles p on p.id = a.profile_id and p.active
    where a.profile_id = auth.uid() and a.staff_id = p_staff and a.ended_at is null
      and (a.capability = p_cap or (p_cap = 'any' and a.capability in ('work', 'coach', 'mentor', 'review'))
           or (p_cap = 'support' and a.capability in ('work', 'coach', 'mentor')))
  );
$$;

-- The staff member themselves, or anyone assigned to them.
create or replace function public.growth_related(p_staff uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_staff is not null and (public.my_staff_id() = p_staff or public.growth_has('any', p_staff));
$$;

-- Nobody is assigned to their own cycle (no self-review, no self-coaching).
create or replace function public.growth_assignments_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from profiles where id = new.profile_id and staff_id = new.staff_id) then
    raise exception 'Someone can''t be assigned to their own professional growth.' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and (new.profile_id <> old.profile_id or new.staff_id <> old.staff_id or new.capability <> old.capability) then
    raise exception 'End this assignment and add a new one instead.' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and old.ended_at is not null and new.ended_at is distinct from old.ended_at then
    raise exception 'This assignment has already ended.' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists trg_growth_assignments_guard on public.growth_assignments;
create trigger trg_growth_assignments_guard before insert or update on public.growth_assignments for each row execute function public.growth_assignments_guard();

alter table public.growth_assignments enable row level security;
drop policy if exists growth_assignments_read on public.growth_assignments;
create policy growth_assignments_read on public.growth_assignments for select to authenticated
  using ((select public.growth_is_admin()) or profile_id = auth.uid() or public.growth_related(staff_id));
drop policy if exists growth_assignments_admin_insert on public.growth_assignments;
create policy growth_assignments_admin_insert on public.growth_assignments for insert to authenticated
  with check ((select public.growth_is_admin()) and granted_by = auth.uid() and ended_at is null);
drop policy if exists growth_assignments_admin_end on public.growth_assignments;
create policy growth_assignments_admin_end on public.growth_assignments for update to authenticated
  using ((select public.growth_is_admin())) with check ((select public.growth_is_admin()) and ended_by = auth.uid());

-- 2. Work ---------------------------------------------------------------------------
create table if not exists public.growth_entries (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.staff_growth_cycles (id) on delete restrict,
  staff_id uuid not null references public.staff (id),
  author_id uuid not null default auth.uid() references public.profiles (id),
  kind text not null default 'note' check (kind in ('note', 'file', 'link', 'reference')),
  work_type text not null default 'teaching_note' check (work_type in (
    'planning', 'teaching_note', 'observation', 'learning_story', 'professional_learning', 'reflection',
    'whanau_feedback', 'te_reo', 'internal_evaluation', 'team_contribution', 'leadership', 'follow_up', 'other')),
  title text not null check (length(btrim(title)) between 1 and 200),
  work_date date not null,
  tried text check (tried is null or length(tried) <= 6000),
  tamariki text check (tamariki is null or length(tamariki) <= 6000),
  next_try text check (next_try is null or length(next_try) <= 6000),
  contribution text check (contribution is null or length(contribution) <= 4000),
  link_url text check (link_url is null or (link_url ~ '^https://[^\s/$.?#][^\s]*$' and length(link_url) <= 2000)),
  file_path text,
  file_name text check (file_name is null or length(file_name) <= 200),
  file_type text check (file_type is null or file_type in ('pdf', 'docx')),
  file_size integer check (file_size is null or (file_size > 0 and file_size <= 10485760)),
  goal_id uuid references public.staff_growth_goals (id) on delete set null,
  strands text[] not null default '{}' check (strands <@ array['mana_atua', 'mana_whenua', 'mana_tangata', 'mana_reo', 'mana_aoturoa']),
  standards smallint[] not null default '{}' check (standards <@ array[1, 2, 3, 4, 5, 6, 7, 8]::smallint[]),
  provider text check (provider is null or length(provider) <= 200),
  hours numeric(5, 2) check (hours is null or (hours > 0 and hours <= 200)),
  attendance text check (attendance is null or attendance in ('booked', 'attended', 'did_not_attend')),
  source_kind text check (source_kind is null or source_kind in ('learning_story', 'first_aid_booking', 'qualification', 'growth_entry', 'checkin', 'secure_reference')),
  source_id text check (source_id is null or length(source_id) <= 200),
  source_label text check (source_label is null or length(source_label) <= 200),
  status text not null default 'draft' check (status in ('draft', 'shared')),
  archived_at timestamptz,
  version integer not null default 1,
  shared_version integer not null default 0,
  client_key uuid unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A sentence, a file, a link or a reference: any one is enough.
  constraint growth_entries_has_something check (
    length(btrim(coalesce(tried, ''))) > 0 or link_url is not null or file_path is not null or source_id is not null),
  constraint growth_entries_file_complete check ((file_path is null) = (file_name is null) and (file_path is null) = (file_type is null))
);
create index if not exists growth_entries_cycle on public.growth_entries (cycle_id, work_date desc, id);
create index if not exists growth_entries_author on public.growth_entries (author_id);

-- The staff member always comes from the cycle; closed cycles are read-only;
-- who wrote it never changes; every save bumps the version.
create or replace function public.growth_entries_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare c record;
begin
  select staff_id, status into c from staff_growth_cycles where id = new.cycle_id;
  if c is null then raise exception 'That growth cycle doesn''t exist.' using errcode = '22023'; end if;
  if tg_op = 'INSERT' then
    new.staff_id := c.staff_id;
    if c.status <> 'open' then raise exception 'This cycle is closed, so work can''t be added to it.' using errcode = '22023'; end if;
    if new.goal_id is not null and not exists (select 1 from staff_growth_goals where id = new.goal_id and cycle_id = new.cycle_id) then
      raise exception 'Choose a goal from this cycle.' using errcode = '22023';
    end if;
    new.version := 1; new.shared_version := 0; new.status := 'draft';
    new.created_at := now(); new.updated_at := now();
    return new;
  end if;
  if new.cycle_id <> old.cycle_id or new.staff_id <> old.staff_id or new.author_id <> old.author_id or new.created_at <> old.created_at then
    raise exception 'Work stays with its cycle, staff member and author.' using errcode = '22023';
  end if;
  if c.status <> 'open' then raise exception 'This cycle is closed, so its work is read-only.' using errcode = '22023'; end if;
  if new.goal_id is not null and new.goal_id is distinct from old.goal_id and not exists (select 1 from staff_growth_goals where id = new.goal_id and cycle_id = new.cycle_id) then
    raise exception 'Choose a goal from this cycle.' using errcode = '22023';
  end if;
  -- status and shared_version only change through growth_share().
  if (new.status <> old.status or new.shared_version <> old.shared_version) and current_setting('growth.sharing', true) is distinct from 'on' then
    raise exception 'Share work with Share, not by editing it.' using errcode = '42501';
  end if;
  if current_setting('growth.sharing', true) is distinct from 'on' then new.version := old.version + 1; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_growth_entries_guard on public.growth_entries;
create trigger trg_growth_entries_guard before insert or update on public.growth_entries for each row execute function public.growth_entries_guard();

create table if not exists public.growth_entry_versions (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.growth_entries (id) on delete restrict,
  version integer not null,
  cycle_id uuid not null,
  staff_id uuid not null,
  author_id uuid not null,
  kind text not null, work_type text not null, title text not null, work_date date not null,
  tried text, tamariki text, next_try text, contribution text,
  link_url text, file_path text, file_name text, file_type text, file_size integer,
  goal_id uuid, goal_text text, strands text[] not null default '{}', standards smallint[] not null default '{}',
  provider text, hours numeric(5, 2), attendance text,
  source_kind text, source_id text, source_label text,
  shared_by uuid not null,
  shared_at timestamptz not null default now(),
  unique (entry_id, version)
);
create index if not exists growth_entry_versions_entry on public.growth_entry_versions (entry_id, version desc);

create table if not exists public.growth_entry_audience (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.growth_entries (id) on delete restrict,
  profile_id uuid references public.profiles (id),
  is_subject boolean not null default false,
  added_by uuid not null,
  added_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid,
  constraint growth_audience_one_kind check ((profile_id is not null) <> is_subject)
);
create unique index if not exists growth_audience_one_active_person on public.growth_entry_audience (entry_id, profile_id) where revoked_at is null and profile_id is not null;
create unique index if not exists growth_audience_one_active_subject on public.growth_entry_audience (entry_id) where revoked_at is null and is_subject;

-- Who may be shared with: the staff member's own login, or a login with an
-- active work, coach, mentor or review assignment for that staff member.
create or replace function public.growth_eligible(p_staff uuid, p_profile uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from growth_assignments a join profiles p on p.id = a.profile_id and p.active
    where a.profile_id = p_profile and a.staff_id = p_staff and a.ended_at is null);
$$;

-- Can the signed-in login see this entry's shared version and thread?
-- Its author always can; others only while they're in its active audience
-- (and, for named people, still assigned) and it isn't archived. Being
-- assigned never shows anything that wasn't shared.
create or replace function public.growth_can_see_entry(p_entry uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from growth_entries e
    where e.id = p_entry and (
      e.author_id = auth.uid()
      or (e.status = 'shared' and e.archived_at is null and exists (
        select 1 from growth_entry_audience a join profiles me on me.id = auth.uid() and me.active
        where a.entry_id = e.id and a.revoked_at is null
          and ((a.profile_id = auth.uid() and public.growth_eligible(e.staff_id, auth.uid()))
               or (a.is_subject and public.my_staff_id() = e.staff_id)))))
  );
$$;

-- Share the current version with exactly these people (and, when asked,
-- the staff member's own login). Copies the version; anyone no longer in the
-- list loses access (their replies stay in the thread). Only the author can
-- share, only in an open cycle, only the version they were looking at.
create or replace function public.growth_share(p_entry uuid, p_expected_version integer, p_people uuid[], p_subject boolean)
returns integer
language plpgsql security definer set search_path = public as $$
declare e record; c record; v integer; who uuid; goal text;
begin
  select * into e from growth_entries where id = p_entry for update;
  if e is null or e.author_id is distinct from auth.uid() then raise exception 'Only the person who wrote this can share it.' using errcode = '42501'; end if;
  if not exists (select 1 from profiles where id = auth.uid() and active) then raise exception 'Please sign in again.' using errcode = '42501'; end if;
  select status into c from staff_growth_cycles where id = e.cycle_id;
  if c.status <> 'open' then raise exception 'This cycle is closed, so its work is read-only.' using errcode = '22023'; end if;
  if e.archived_at is not null then raise exception 'Restore this work before sharing it.' using errcode = '22023'; end if;
  if e.version <> p_expected_version then raise exception 'This work changed since you opened it. Check the latest version, then share.' using errcode = '40001'; end if;
  if coalesce(array_length(p_people, 1), 0) = 0 and not p_subject then raise exception 'Choose who to share it with.' using errcode = '22023'; end if;
  foreach who in array coalesce(p_people, '{}') loop
    if who = auth.uid() then continue; end if;
    if not public.growth_eligible(e.staff_id, who) then
      raise exception 'One of the people chosen can''t be shared with. Choose someone assigned to this staff member.' using errcode = '42501';
    end if;
  end loop;
  -- A new version only when the content changed since the last share.
  if e.shared_version <> e.version then
    select description into goal from staff_growth_goals where id = e.goal_id;
    insert into growth_entry_versions (entry_id, version, cycle_id, staff_id, author_id, kind, work_type, title, work_date, tried, tamariki, next_try, contribution,
      link_url, file_path, file_name, file_type, file_size, goal_id, goal_text, strands, standards, provider, hours, attendance, source_kind, source_id, source_label, shared_by)
    values (e.id, e.version, e.cycle_id, e.staff_id, e.author_id, e.kind, e.work_type, e.title, e.work_date, e.tried, e.tamariki, e.next_try, e.contribution,
      e.link_url, e.file_path, e.file_name, e.file_type, e.file_size, e.goal_id, goal, e.strands, e.standards, e.provider, e.hours, e.attendance, e.source_kind, e.source_id, e.source_label, auth.uid());
  end if;
  v := e.version;
  -- Withdraw anyone not chosen this time; add anyone new.
  update growth_entry_audience set revoked_at = now(), revoked_by = auth.uid()
   where entry_id = e.id and revoked_at is null and ((profile_id is not null and not (profile_id = any (coalesce(p_people, '{}')))) or (is_subject and not p_subject));
  insert into growth_entry_audience (entry_id, profile_id, is_subject, added_by)
    select e.id, x, false, auth.uid() from unnest(coalesce(p_people, '{}')) x
     where x <> auth.uid() and not exists (select 1 from growth_entry_audience a where a.entry_id = e.id and a.profile_id = x and a.revoked_at is null);
  if p_subject and not exists (select 1 from growth_entry_audience a where a.entry_id = e.id and a.is_subject and a.revoked_at is null) then
    insert into growth_entry_audience (entry_id, profile_id, is_subject, added_by) values (e.id, null, true, auth.uid());
  end if;
  perform set_config('growth.sharing', 'on', true);
  update growth_entries set status = 'shared', shared_version = v where id = e.id;
  perform set_config('growth.sharing', 'off', true);
  insert into growth_audit (actor, action, object_type, object_id) values (auth.uid(), 'share', 'entry', e.id);
  return v;
end $$;

-- Stop sharing with everyone. Replies already written stay in the thread.
create or replace function public.growth_unshare(p_entry uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e record;
begin
  select * into e from growth_entries where id = p_entry for update;
  if e is null or e.author_id is distinct from auth.uid() then raise exception 'Only the person who wrote this can change who sees it.' using errcode = '42501'; end if;
  update growth_entry_audience set revoked_at = now(), revoked_by = auth.uid() where entry_id = e.id and revoked_at is null;
  insert into growth_audit (actor, action, object_type, object_id) values (auth.uid(), 'withdraw', 'entry', e.id);
end $$;

-- May the signed-in login add work to this cycle? Their own open cycle, or
-- one they have work, coach or mentor access to.
create or replace function public.growth_can_add_to(p_cycle uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active)
     and exists (select 1 from staff_growth_cycles c where c.id = p_cycle and c.status = 'open'
                  and (public.my_staff_id() = c.staff_id or public.growth_has('support', c.staff_id)));
$$;

-- Is this entry still open for replies (shared, not archived, cycle open)?
create or replace function public.growth_entry_open(p_entry uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from growth_entries e join staff_growth_cycles c on c.id = e.cycle_id
                 where e.id = p_entry and e.status = 'shared' and e.archived_at is null and c.status = 'open');
$$;

alter table public.growth_entries enable row level security;
alter table public.growth_entry_versions enable row level security;
alter table public.growth_entry_audience enable row level security;

drop policy if exists growth_entries_own_read on public.growth_entries;
create policy growth_entries_own_read on public.growth_entries for select to authenticated using (author_id = auth.uid());
drop policy if exists growth_entries_add on public.growth_entries;
create policy growth_entries_add on public.growth_entries for insert to authenticated
  with check (author_id = auth.uid() and public.growth_can_add_to(cycle_id));
drop policy if exists growth_entries_own_edit on public.growth_entries;
create policy growth_entries_own_edit on public.growth_entries for update to authenticated
  using (author_id = auth.uid()) with check (author_id = auth.uid());

drop policy if exists growth_versions_read on public.growth_entry_versions;
create policy growth_versions_read on public.growth_entry_versions for select to authenticated using (public.growth_can_see_entry(entry_id));
drop policy if exists growth_audience_read on public.growth_entry_audience;
create policy growth_audience_read on public.growth_entry_audience for select to authenticated using (public.growth_can_see_entry(entry_id));

-- 3. The thread -----------------------------------------------------------------------
create table if not exists public.growth_replies (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.growth_entries (id) on delete restrict,
  author_id uuid not null default auth.uid() references public.profiles (id),
  kind text not null default 'reply' check (kind in ('reply', 'feedback', 'follow_up')),
  body text not null check (length(btrim(body)) between 1 and 4000),
  link_url text check (link_url is null or (link_url ~ '^https://[^\s/$.?#][^\s]*$' and length(link_url) <= 2000)),
  client_key uuid unique,
  created_at timestamptz not null default now()
);
create index if not exists growth_replies_entry on public.growth_replies (entry_id, created_at, id);
alter table public.growth_replies enable row level security;
drop policy if exists growth_replies_read on public.growth_replies;
create policy growth_replies_read on public.growth_replies for select to authenticated using (public.growth_can_see_entry(entry_id));
drop policy if exists growth_replies_add on public.growth_replies;
create policy growth_replies_add on public.growth_replies for insert to authenticated
  with check (author_id = auth.uid() and public.growth_can_see_entry(entry_id) and public.growth_entry_open(entry_id));

-- 4. Check-ins ------------------------------------------------------------------------
create table if not exists public.growth_checkins (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id),
  cycle_id uuid not null references public.staff_growth_cycles (id) on delete restrict,
  with_profile_id uuid not null references public.profiles (id),
  kind text not null default 'checkin' check (kind in ('checkin', 'mentoring')),
  scheduled_on date not null,
  scheduled_time time,
  purpose text check (purpose is null or length(purpose) <= 500),
  next_step text check (next_step is null or length(next_step) <= 1000),
  next_step_owner text check (next_step_owner is null or next_step_owner in ('teacher', 'lead', 'both')),
  next_step_due date,
  status text not null default 'proposed' check (status in ('proposed', 'agreed', 'completed', 'cancelled')),
  entry_id uuid references public.growth_entries (id) on delete set null,
  created_by uuid not null default auth.uid() references public.profiles (id),
  version integer not null default 1,
  client_key uuid unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists growth_checkins_staff on public.growth_checkins (staff_id, scheduled_on);
create index if not exists growth_checkins_with on public.growth_checkins (with_profile_id, scheduled_on);

create or replace function public.growth_checkins_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare c record;
begin
  select staff_id, status into c from staff_growth_cycles where id = new.cycle_id;
  if c is null or c.staff_id <> new.staff_id then raise exception 'Choose a cycle for this staff member.' using errcode = '22023'; end if;
  if tg_op = 'INSERT' then
    if c.status <> 'open' then raise exception 'This cycle is closed.' using errcode = '22023'; end if;
    if not public.growth_eligible(new.staff_id, new.with_profile_id) then raise exception 'Plan check-ins with someone assigned to this staff member.' using errcode = '42501'; end if;
    new.version := 1; new.created_at := now(); new.updated_at := now();
    return new;
  end if;
  if new.staff_id <> old.staff_id or new.cycle_id <> old.cycle_id or new.with_profile_id <> old.with_profile_id or new.created_by <> old.created_by then
    raise exception 'A check-in stays between the same two people.' using errcode = '22023';
  end if;
  if old.status in ('completed', 'cancelled') and new.status = old.status and (new.scheduled_on <> old.scheduled_on or new.scheduled_time is distinct from old.scheduled_time) then
    raise exception 'This check-in is finished. Plan a new one instead.' using errcode = '22023';
  end if;
  new.version := old.version + 1;
  new.updated_at := now();
  new.completed_at := case when new.status = 'completed' then coalesce(old.completed_at, now()) else null end;
  return new;
end $$;
drop trigger if exists trg_growth_checkins_guard on public.growth_checkins;
create trigger trg_growth_checkins_guard before insert or update on public.growth_checkins for each row execute function public.growth_checkins_guard();

alter table public.growth_checkins enable row level security;
drop policy if exists growth_checkins_read on public.growth_checkins;
create policy growth_checkins_read on public.growth_checkins for select to authenticated
  using ((with_profile_id = auth.uid() and public.growth_has('any', staff_id)) or public.my_staff_id() = staff_id);
drop policy if exists growth_checkins_add on public.growth_checkins;
create policy growth_checkins_add on public.growth_checkins for insert to authenticated
  with check (created_by = auth.uid() and (
    (with_profile_id = auth.uid() and public.growth_has('support', staff_id))
    or public.my_staff_id() = staff_id));
drop policy if exists growth_checkins_change on public.growth_checkins;
create policy growth_checkins_change on public.growth_checkins for update to authenticated
  using ((with_profile_id = auth.uid() and public.growth_has('any', staff_id)) or public.my_staff_id() = staff_id)
  with check ((with_profile_id = auth.uid() and public.growth_has('any', staff_id)) or public.my_staff_id() = staff_id);

-- 5. Annual review ------------------------------------------------------------------
create table if not exists public.growth_reviews (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.staff_growth_cycles (id) on delete restrict,
  staff_id uuid not null references public.staff (id),
  reviewer_id uuid not null default auth.uid() references public.profiles (id),
  framework text not null default '2026' check (framework in ('2026')),
  certificate_type text check (certificate_type is null or certificate_type in ('tuturu', 'pumau', 'tomua')),
  participation text check (participation is null or participation in ('participated', 'partly', 'did_not')),
  changes_text text check (changes_text is null or length(changes_text) <= 6000),
  judgement text check (judgement is null or judgement in ('meets', 'meets_with_support', 'unresolved', 'not_applicable')),
  te_reo_progress text check (te_reo_progress is null or length(te_reo_progress) <= 4000),
  next_steps text check (next_steps is null or length(next_steps) <= 4000),
  support_plan text check (support_plan is null or length(support_plan) <= 4000),
  follow_up_on date,
  eligibility_confirmed boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'issued')),
  statement_version integer not null default 1,
  supersedes_id uuid references public.growth_reviews (id),
  correction_reason text check (correction_reason is null or length(correction_reason) <= 1000),
  pdf_path text,
  issued_at timestamptz,
  issued_on date,
  edit_version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists growth_reviews_one_draft on public.growth_reviews (cycle_id) where status = 'draft';
create index if not exists growth_reviews_staff on public.growth_reviews (staff_id, issued_at desc);

create table if not exists public.growth_review_items (
  review_id uuid not null references public.growth_reviews (id) on delete restrict,
  entry_version_id uuid not null references public.growth_entry_versions (id) on delete restrict,
  title text not null,
  work_type text not null,
  work_date date not null,
  primary key (review_id, entry_version_id)
);

create table if not exists public.growth_review_acks (
  review_id uuid primary key references public.growth_reviews (id) on delete restrict,
  profile_id uuid not null default auth.uid() references public.profiles (id),
  acknowledged_at timestamptz not null default now(),
  response text check (response is null or length(response) <= 4000)
);

create or replace function public.growth_reviews_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare c record; prev record;
begin
  select staff_id, status into c from staff_growth_cycles where id = new.cycle_id;
  if c is null or c.staff_id <> new.staff_id then raise exception 'Choose a cycle for this staff member.' using errcode = '22023'; end if;
  if tg_op = 'INSERT' then
    if public.my_staff_id() = new.staff_id or exists (select 1 from profiles where id = new.reviewer_id and staff_id = new.staff_id) then
      raise exception 'Nobody can review their own cycle.' using errcode = '42501';
    end if;
    new.status := 'draft'; new.issued_at := null; new.issued_on := null; new.pdf_path := null; new.edit_version := 1;
    if new.supersedes_id is not null then
      select * into prev from growth_reviews where id = new.supersedes_id;
      if prev is null or prev.status <> 'issued' or prev.cycle_id <> new.cycle_id then raise exception 'Correct an issued statement from the same cycle.' using errcode = '22023'; end if;
      if exists (select 1 from growth_reviews where supersedes_id = prev.id) then raise exception 'This statement already has a correction.' using errcode = '22023'; end if;
      new.statement_version := prev.statement_version + 1;
      if length(btrim(coalesce(new.correction_reason, ''))) = 0 then raise exception 'Say what the correction is for.' using errcode = '22023'; end if;
    else
      if exists (select 1 from growth_reviews where cycle_id = new.cycle_id and status = 'issued') then
        raise exception 'This cycle already has an issued statement. Correct it instead.' using errcode = '22023';
      end if;
      new.statement_version := 1;
    end if;
    return new;
  end if;
  if old.status = 'issued' then raise exception 'An issued statement is locked. Issue a correction instead.' using errcode = '42501'; end if;
  if new.cycle_id <> old.cycle_id or new.staff_id <> old.staff_id or new.reviewer_id <> old.reviewer_id or new.supersedes_id is distinct from old.supersedes_id or new.statement_version <> old.statement_version then
    raise exception 'A statement stays with its cycle and reviewer.' using errcode = '22023';
  end if;
  if new.status = 'issued' and current_setting('growth.issuing', true) is distinct from 'on' then
    raise exception 'Issue a statement with Review and issue.' using errcode = '42501';
  end if;
  if current_setting('growth.issuing', true) is distinct from 'on' then new.edit_version := old.edit_version + 1; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_growth_reviews_guard on public.growth_reviews;
create trigger trg_growth_reviews_guard before insert or update on public.growth_reviews for each row execute function public.growth_reviews_guard();

-- Lock and issue. Every decision has to have been made deliberately.
create or replace function public.growth_issue_review(p_review uuid, p_expected integer, p_pdf_path text, p_issued_on date)
returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select * into r from growth_reviews where id = p_review for update;
  if r is null or r.reviewer_id is distinct from auth.uid() or not public.growth_has('review', r.staff_id) then
    raise exception 'Only the assigned reviewer can issue this statement.' using errcode = '42501';
  end if;
  if public.my_staff_id() = r.staff_id then raise exception 'Nobody can review their own cycle.' using errcode = '42501'; end if;
  if r.status <> 'draft' then raise exception 'This statement has already been issued.' using errcode = '22023'; end if;
  if r.edit_version <> p_expected then raise exception 'This statement changed since you opened it. Check it again before issuing.' using errcode = '40001'; end if;
  if r.participation is null then raise exception 'Choose whether they took part in the agreed cycle.' using errcode = '22023'; end if;
  if r.judgement is null then raise exception 'Choose a professional judgement.' using errcode = '22023'; end if;
  if r.judgement = 'unresolved' and (length(btrim(coalesce(r.support_plan, ''))) = 0 or r.follow_up_on is null) then
    raise exception 'Add the support that will be given and a review date.' using errcode = '22023';
  end if;
  if not r.eligibility_confirmed then raise exception 'Confirm your eligibility and that you have no conflict before issuing.' using errcode = '22023'; end if;
  if p_pdf_path is null or p_pdf_path !~ ('^r/' || r.id::text || '/') then raise exception 'The statement PDF is missing.' using errcode = '22023'; end if;
  perform set_config('growth.issuing', 'on', true);
  update growth_reviews set status = 'issued', issued_at = now(), issued_on = coalesce(p_issued_on, (now() at time zone 'Pacific/Auckland')::date), pdf_path = p_pdf_path where id = r.id;
  perform set_config('growth.issuing', 'off', true);
  insert into growth_audit (actor, action, object_type, object_id) values (auth.uid(), 'issue', 'review', r.id);
end $$;

alter table public.growth_reviews enable row level security;
alter table public.growth_review_items enable row level security;
alter table public.growth_review_acks enable row level security;

drop policy if exists growth_reviews_reviewer on public.growth_reviews;
create policy growth_reviews_reviewer on public.growth_reviews for select to authenticated
  using ((reviewer_id = auth.uid() and public.growth_has('review', staff_id)) or (status = 'issued' and public.my_staff_id() = staff_id));
drop policy if exists growth_reviews_add on public.growth_reviews;
create policy growth_reviews_add on public.growth_reviews for insert to authenticated
  with check (reviewer_id = auth.uid() and public.growth_has('review', staff_id) and public.my_staff_id() is distinct from staff_id);
drop policy if exists growth_reviews_edit on public.growth_reviews;
create policy growth_reviews_edit on public.growth_reviews for update to authenticated
  using (reviewer_id = auth.uid() and status = 'draft' and public.growth_has('review', staff_id))
  with check (reviewer_id = auth.uid() and public.growth_has('review', staff_id));

drop policy if exists growth_review_items_read on public.growth_review_items;
create policy growth_review_items_read on public.growth_review_items for select to authenticated
  using (exists (select 1 from growth_reviews r where r.id = review_id and ((r.reviewer_id = auth.uid() and public.growth_has('review', r.staff_id)) or (r.status = 'issued' and public.my_staff_id() = r.staff_id))));
-- Only work deliberately shared with the reviewer (or written by them) can be selected.
drop policy if exists growth_review_items_add on public.growth_review_items;
create policy growth_review_items_add on public.growth_review_items for insert to authenticated
  with check (exists (
    select 1 from growth_reviews r join growth_entry_versions v on v.id = entry_version_id
    where r.id = review_id and r.status = 'draft' and r.reviewer_id = auth.uid() and public.growth_has('review', r.staff_id)
      and v.staff_id = r.staff_id and public.growth_can_see_entry(v.entry_id)));

-- An item's title, type and date always come from the version it points at.
create or replace function public.growth_review_items_fill() returns trigger
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  select title, work_type, work_date into v from growth_entry_versions where id = new.entry_version_id;
  new.title := v.title; new.work_type := v.work_type; new.work_date := v.work_date;
  return new;
end $$;
drop trigger if exists trg_growth_review_items_fill on public.growth_review_items;
create trigger trg_growth_review_items_fill before insert on public.growth_review_items for each row execute function public.growth_review_items_fill();
drop policy if exists growth_review_items_remove on public.growth_review_items;
create policy growth_review_items_remove on public.growth_review_items for delete to authenticated
  using (exists (select 1 from growth_reviews r where r.id = review_id and r.status = 'draft' and r.reviewer_id = auth.uid()));

-- The staff member acknowledges receipt (agreeing is a separate matter).
drop policy if exists growth_review_acks_read on public.growth_review_acks;
create policy growth_review_acks_read on public.growth_review_acks for select to authenticated
  using (exists (select 1 from growth_reviews r where r.id = review_id and (r.reviewer_id = auth.uid() or public.my_staff_id() = r.staff_id)));
drop policy if exists growth_review_acks_add on public.growth_review_acks;
create policy growth_review_acks_add on public.growth_review_acks for insert to authenticated
  with check (profile_id = auth.uid() and exists (select 1 from growth_reviews r where r.id = review_id and r.status = 'issued' and public.my_staff_id() = r.staff_id));

-- 6. Suggestions -------------------------------------------------------------------
create table if not exists public.growth_suggestion_decisions (
  entry_id uuid not null references public.growth_entries (id) on delete restrict,
  suggestion text not null check (suggestion ~ '^(strand|standard|goal):[a-z0-9_-]{1,60}$'),
  decision text not null check (decision in ('accepted', 'rejected')),
  decided_by uuid not null default auth.uid(),
  decided_at timestamptz not null default now(),
  primary key (entry_id, suggestion)
);
alter table public.growth_suggestion_decisions enable row level security;
drop policy if exists growth_suggestions_own on public.growth_suggestion_decisions;
create policy growth_suggestions_own on public.growth_suggestion_decisions for all to authenticated
  using (exists (select 1 from growth_entries e where e.id = entry_id and e.author_id = auth.uid()))
  with check (decided_by = auth.uid() and exists (select 1 from growth_entries e where e.id = entry_id and e.author_id = auth.uid()));

-- 7. Audit (never any text) ----------------------------------------------------------
create table if not exists public.growth_audit (
  id bigserial primary key,
  actor uuid,
  action text not null check (action ~ '^[a-z_]{2,30}$'),
  object_type text not null check (object_type in ('assignment', 'entry', 'reply', 'checkin', 'review')),
  object_id uuid not null,
  at timestamptz not null default now()
);
alter table public.growth_audit enable row level security;
drop policy if exists growth_audit_admin_read on public.growth_audit;
create policy growth_audit_admin_read on public.growth_audit for select to authenticated using ((select public.growth_is_admin()));

create or replace function public.growth_audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into growth_audit (actor, action, object_type, object_id)
  values (auth.uid(), lower(tg_op), tg_argv[0], new.id);
  return new;
end $$;
drop trigger if exists trg_growth_audit_assignments on public.growth_assignments;
create trigger trg_growth_audit_assignments after insert or update on public.growth_assignments for each row execute function public.growth_audit_row('assignment');
drop trigger if exists trg_growth_audit_entries on public.growth_entries;
create trigger trg_growth_audit_entries after insert or update on public.growth_entries for each row execute function public.growth_audit_row('entry');
drop trigger if exists trg_growth_audit_replies on public.growth_replies;
create trigger trg_growth_audit_replies after insert on public.growth_replies for each row execute function public.growth_audit_row('reply');
drop trigger if exists trg_growth_audit_checkins on public.growth_checkins;
create trigger trg_growth_audit_checkins after insert or update on public.growth_checkins for each row execute function public.growth_audit_row('checkin');
drop trigger if exists trg_growth_audit_reviews on public.growth_reviews;
create trigger trg_growth_audit_reviews after insert or update on public.growth_reviews for each row execute function public.growth_audit_row('review');
drop trigger if exists trg_growth_audit_acks on public.growth_review_acks;
create or replace function public.growth_audit_ack() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into growth_audit (actor, action, object_type, object_id) values (auth.uid(), 'acknowledge', 'review', new.review_id);
  return new;
end $$;
create trigger trg_growth_audit_acks after insert on public.growth_review_acks for each row execute function public.growth_audit_ack();

-- 8. What a staff member (or someone assigned to them) can see of a cycle ----
-- Never the legacy reflections field: those are management notes.
create or replace function public.growth_cycle_summaries(p_staff uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.growth_related(p_staff) then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'title', c.title, 'start_date', c.start_date, 'review_date', c.review_date, 'status', c.status, 'created_at', c.created_at,
      'goals', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'description', g.description, 'is_complete', g.is_complete, 'is_focus', g.is_focus) order by g.sort_order, g.created_at)
                         from staff_growth_goals g where g.cycle_id = c.id), '[]'::jsonb))
      order by (c.status = 'open') desc, c.created_at desc)
    from staff_growth_cycles c where c.staff_id = p_staff), '[]'::jsonb) end;
$$;

-- Names of the people around one staff member's growth: their own login and
-- everyone assigned to them, with what each is assigned to do.
create or replace function public.growth_people(p_staff uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not (public.growth_related(p_staff) or (select public.is_management())) then '[]'::jsonb else coalesce((
    select jsonb_agg(x order by x->>'name') from (
      select jsonb_build_object('profileId', p.id, 'name', p.full_name, 'title', s.role, 'subject', p.staff_id = p_staff,
        'capabilities', coalesce((select jsonb_agg(distinct a.capability) from growth_assignments a where a.profile_id = p.id and a.staff_id = p_staff and a.ended_at is null), '[]'::jsonb)) x
      from profiles p left join staff s on s.id = p.staff_id
      where p.active and p.role::text <> 'whanau'
        and (p.staff_id = p_staff or exists (select 1 from growth_assignments a where a.profile_id = p.id and a.staff_id = p_staff and a.ended_at is null))
    ) q), '[]'::jsonb) end;
$$;

-- The staff a login is assigned to (for Supporting kaiako and Add staff work).
create or replace function public.growth_my_assignments() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('staffId', s.id, 'name', s.full_name, 'roomId', s.room_id, 'capability', a.capability) order by s.full_name, a.capability), '[]'::jsonb)
  from growth_assignments a join staff s on s.id = a.staff_id and s.status = 'active' join profiles p on p.id = a.profile_id and p.active
  where a.profile_id = auth.uid() and a.ended_at is null;
$$;

-- 9. Files ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('growth-files', 'growth-files', false, 10485760, array['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.growth_can_read_file(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from growth_entries e where e.file_path = p_name and e.author_id = auth.uid())
      or exists (select 1 from growth_entry_versions v where v.file_path = p_name and public.growth_can_see_entry(v.entry_id))
      or exists (select 1 from growth_reviews r where r.pdf_path = p_name and ((r.reviewer_id = auth.uid() and public.growth_has('review', r.staff_id)) or (r.status = 'issued' and public.my_staff_id() = r.staff_id)))
      -- Your own upload before it's saved with the work (u/<you>/…).
      or (split_part(p_name, '/', 1) = 'u' and split_part(p_name, '/', 2) = auth.uid()::text);
$$;

drop policy if exists growth_files_read on storage.objects;
create policy growth_files_read on storage.objects for select to authenticated
  using (bucket_id = 'growth-files' and public.growth_can_read_file(name));
drop policy if exists growth_files_upload on storage.objects;
create policy growth_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'growth-files' and (
    (split_part(name, '/', 1) = 'u' and split_part(name, '/', 2) = auth.uid()::text)
    or (split_part(name, '/', 1) = 'r' and exists (select 1 from growth_reviews r where r.id::text = split_part(name, '/', 2) and r.status = 'draft' and r.reviewer_id = auth.uid() and public.growth_has('review', r.staff_id)))));
-- Clearing up an abandoned upload: only your own, and only while nothing
-- uses it; or a statement PDF that was never issued.
drop policy if exists growth_files_cleanup on storage.objects;
create policy growth_files_cleanup on storage.objects for delete to authenticated
  using (bucket_id = 'growth-files' and (
    (split_part(name, '/', 1) = 'u' and split_part(name, '/', 2) = auth.uid()::text
      and not exists (select 1 from growth_entries e where e.file_path = name)
      and not exists (select 1 from growth_entry_versions v where v.file_path = name))
    or (split_part(name, '/', 1) = 'r' and exists (select 1 from growth_reviews r where r.id::text = split_part(name, '/', 2) and r.status = 'draft' and r.reviewer_id = auth.uid()))));

-- 10. Grants ------------------------------------------------------------------------------
revoke all on function public.growth_is_admin(), public.growth_has(text, uuid), public.growth_related(uuid), public.growth_can_see_entry(uuid),
  public.growth_eligible(uuid, uuid), public.growth_share(uuid, integer, uuid[], boolean), public.growth_unshare(uuid),
  public.growth_issue_review(uuid, integer, text, date), public.growth_cycle_summaries(uuid), public.growth_people(uuid),
  public.growth_my_assignments(), public.growth_can_read_file(text), public.growth_can_add_to(uuid), public.growth_entry_open(uuid) from public, anon;
grant execute on function public.growth_is_admin(), public.growth_has(text, uuid), public.growth_related(uuid), public.growth_can_see_entry(uuid),
  public.growth_eligible(uuid, uuid), public.growth_share(uuid, integer, uuid[], boolean), public.growth_unshare(uuid),
  public.growth_issue_review(uuid, integer, text, date), public.growth_cycle_summaries(uuid), public.growth_people(uuid),
  public.growth_my_assignments(), public.growth_can_read_file(text), public.growth_can_add_to(uuid), public.growth_entry_open(uuid) to authenticated;
revoke all on function public.growth_entries_guard(), public.growth_checkins_guard(), public.growth_reviews_guard(), public.growth_assignments_guard(), public.growth_audit_row(), public.growth_audit_ack(), public.growth_review_items_fill() from public, anon, authenticated;

revoke all on public.growth_assignments, public.growth_entries, public.growth_entry_versions, public.growth_entry_audience, public.growth_replies,
  public.growth_checkins, public.growth_reviews, public.growth_review_items, public.growth_review_acks, public.growth_suggestion_decisions, public.growth_audit from anon, authenticated;
grant select, insert, update on public.growth_assignments, public.growth_entries, public.growth_checkins, public.growth_reviews to authenticated;
grant select on public.growth_entry_versions, public.growth_entry_audience, public.growth_audit to authenticated;
grant select, insert on public.growth_replies, public.growth_review_acks to authenticated;
grant select, insert, delete on public.growth_review_items to authenticated;
grant select, insert, update on public.growth_suggestion_decisions to authenticated;
revoke delete on public.growth_assignments, public.growth_entries, public.growth_checkins, public.growth_reviews, public.growth_replies, public.growth_review_acks from authenticated;
