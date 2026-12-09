-- 0084: Child enrolment records — details, whānau contacts, allergies,
-- access/collection restrictions and per-purpose permissions.
--
-- RECORD OF WHAT IS ALREADY LIVE. This was applied to the live database on
-- 9 Dec 2026 (Supabase migrations "0084_child_enrolment_records" and
-- "0084b_child_records_function_search_path") but the file was never added
-- to the project. It has been rebuilt from the live database's own
-- definitions so the project matches what's running. It is written to be
-- safe to run again (IF NOT EXISTS / OR REPLACE), but there is no need to.
--
-- Nothing here changes existing children, bookings, bill payers or fees:
-- new columns are empty (or default to "not confirmed") and new tables
-- start empty.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.nz_today()
returns date language sql stable set search_path to 'public', 'pg_temp'
as $$ select (now() at time zone 'Pacific/Auckland')::date $$;

create or replace function public.norm_person_name(n text)
returns text language sql immutable set search_path to 'public', 'pg_temp'
as $$ select nullif(regexp_replace(lower(trim(coalesce(n, ''))), '\s+', ' ', 'g'), '') $$;

-- ---------------------------------------------------------------------------
-- 1. Child details
-- ---------------------------------------------------------------------------

alter table public.children
  add column if not exists preferred_name text,
  add column if not exists ethnicities text[] not null default '{}',
  add column if not exists home_languages text[] not null default '{}',
  add column if not exists dietary_preferences text,
  add column if not exists allergy_status text not null default 'not_confirmed',
  add column if not exists allergy_status_updated_at timestamptz,
  add column if not exists allergy_status_updated_by uuid references public.profiles (id);

do $$ begin
  alter table public.children add constraint children_allergy_status_check
    check (allergy_status = any (array['not_confirmed', 'none_known', 'recorded']));
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- 2. Whānau and contacts — one shared person, separate per-child roles
-- ---------------------------------------------------------------------------

create table if not exists public.whanau_people (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  phone text,
  alt_phone text,
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid
);
alter table public.whanau_people enable row level security;
drop policy if exists whanau_people_all_authenticated on public.whanau_people;
create policy whanau_people_all_authenticated on public.whanau_people
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
drop trigger if exists trg_whanau_people_updated on public.whanau_people;
create trigger trg_whanau_people_updated before update on public.whanau_people
  for each row execute function public.set_updated_at();

alter table public.child_contacts
  add column if not exists person_id uuid references public.whanau_people (id) on delete set null,
  add column if not exists email text,
  add column if not exists call_priority smallint,
  add column if not exists is_parent_guardian boolean not null default false;

do $$ begin
  alter table public.child_contacts add constraint child_contacts_call_priority_check
    check (call_priority is null or (call_priority >= 1 and call_priority <= 20));
exception when duplicate_object then null; end $$;

create index if not exists child_contacts_person_id_idx on public.child_contacts (person_id);
create unique index if not exists child_contacts_child_person_uniq on public.child_contacts (child_id, person_id) where person_id is not null;

-- A linked person's name, phone and email stay the same for every child;
-- their roles (parent/guardian, emergency, may collect, priority) never
-- copy across — those are set per child.
create or replace function public.sync_whanau_person_to_child_contacts()
returns trigger language plpgsql set search_path to 'public', 'pg_temp'
as $function$
begin
  update public.child_contacts
     set full_name = new.full_name, phone = new.phone, alt_phone = new.alt_phone, email = new.email
   where person_id = new.id
     and (full_name, phone, alt_phone, email) is distinct from (new.full_name, new.phone, new.alt_phone, new.email);
  return new;
end $function$;
drop trigger if exists trg_whanau_people_sync on public.whanau_people;
create trigger trg_whanau_people_sync after update on public.whanau_people
  for each row execute function public.sync_whanau_person_to_child_contacts();

-- ---------------------------------------------------------------------------
-- 3. Allergies (dietary preferences stay a separate field on children)
-- ---------------------------------------------------------------------------

create table if not exists public.child_allergies (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.children (id) on delete cascade,
  allergen text not null check (length(trim(allergen)) > 0),
  known_reaction text,
  instructions text,
  instructions_source text check (instructions_source is null or instructions_source = any (array['whanau', 'care_plan', 'both'])),
  plan_location text,
  medication_location text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id),
  updated_by uuid references public.profiles (id)
);
create index if not exists child_allergies_child_id_idx on public.child_allergies (child_id);
alter table public.child_allergies enable row level security;
drop policy if exists child_allergies_all_authenticated on public.child_allergies;
create policy child_allergies_all_authenticated on public.child_allergies
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
drop trigger if exists trg_child_allergies_updated on public.child_allergies;
create trigger trg_child_allergies_updated before update on public.child_allergies
  for each row execute function public.set_updated_at();

-- Adding the first allergy marks the child "Allergies recorded"; removing
-- the last one puts them back to "Not yet confirmed" (never silently to
-- "No known allergies").
create or replace function public.child_allergies_sync_status()
returns trigger language plpgsql set search_path to 'public', 'pg_temp'
as $function$
begin
  if tg_op = 'INSERT' then
    update public.children set allergy_status = 'recorded', allergy_status_updated_at = now()
     where id = new.child_id and allergy_status <> 'recorded';
    return new;
  elsif tg_op = 'DELETE' then
    if not exists (select 1 from public.child_allergies where child_id = old.child_id) then
      update public.children set allergy_status = 'not_confirmed', allergy_status_updated_at = now()
       where id = old.child_id and allergy_status = 'recorded';
    end if;
    return old;
  end if;
  return null;
end $function$;
drop trigger if exists trg_child_allergies_status on public.child_allergies;
create trigger trg_child_allergies_status after insert or delete on public.child_allergies
  for each row execute function public.child_allergies_sync_status();

create or replace function public.children_allergy_status_guard()
returns trigger language plpgsql set search_path to 'public', 'pg_temp'
as $function$
begin
  if new.allergy_status is distinct from old.allergy_status
     and new.allergy_status <> 'recorded'
     and exists (select 1 from public.child_allergies where child_id = new.id) then
    raise exception 'This child still has allergies listed. Remove them before choosing "%".',
      case new.allergy_status when 'none_known' then 'No known allergies' else 'Not yet confirmed' end;
  end if;
  if new.allergy_status = 'recorded' and old.allergy_status <> 'recorded'
     and not exists (select 1 from public.child_allergies where child_id = new.id) then
    raise exception 'Add at least one allergy to mark allergies as recorded.';
  end if;
  return new;
end $function$;
drop trigger if exists trg_children_allergy_status_guard on public.children;
create trigger trg_children_allergy_status_guard before update of allergy_status on public.children
  for each row execute function public.children_allergy_status_guard();

-- ---------------------------------------------------------------------------
-- 4. Access and collection restrictions. Background notes and documents
--    live in a separate table so ordinary lists never select them.
-- ---------------------------------------------------------------------------

create table if not exists public.child_access_restrictions (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.children (id) on delete cascade,
  person_name text not null check (length(trim(person_name)) > 0),
  contact_id uuid references public.child_contacts (id) on delete set null,
  person_id uuid references public.whanau_people (id) on delete set null,
  kind text not null check (kind = any (array['must_not_collect', 'no_contact_or_collection', 'conditional_only'])),
  restriction_text text not null check (length(trim(restriction_text)) > 0),
  staff_instructions text not null check (length(trim(staff_instructions)) > 0),
  starts_on date,
  ends_on date,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id),
  updated_by uuid references public.profiles (id),
  constraint child_access_restrictions_dates check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create index if not exists child_access_restrictions_child_id_idx on public.child_access_restrictions (child_id);
alter table public.child_access_restrictions enable row level security;
drop policy if exists child_access_restrictions_all_authenticated on public.child_access_restrictions;
create policy child_access_restrictions_all_authenticated on public.child_access_restrictions
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
drop trigger if exists trg_child_access_restrictions_updated on public.child_access_restrictions;
create trigger trg_child_access_restrictions_updated before update on public.child_access_restrictions
  for each row execute function public.set_updated_at();

create table if not exists public.child_access_restriction_private (
  restriction_id uuid primary key references public.child_access_restrictions (id) on delete cascade,
  background_notes text,
  document_storage_path text,
  document_name text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id)
);
alter table public.child_access_restriction_private enable row level security;
drop policy if exists child_access_restriction_private_all_authenticated on public.child_access_restriction_private;
create policy child_access_restriction_private_all_authenticated on public.child_access_restriction_private
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
drop trigger if exists trg_child_access_restriction_private_updated on public.child_access_restriction_private;
create trigger trg_child_access_restriction_private_updated before update on public.child_access_restriction_private
  for each row execute function public.set_updated_at();

-- Who may be released the child: a contact marked "may collect" with no
-- current restriction matching them (by contact, shared person, or name).
create or replace view public.child_pickup_status with (security_invoker = true) as
select c.id as contact_id,
       c.child_id,
       c.full_name,
       c.can_pick_up,
       c.forbidden_access,
       r.id as restriction_id,
       r.kind as restriction_kind,
       r.staff_instructions,
       r.match_type,
       (c.can_pick_up and not c.forbidden_access and r.id is null) as cleared_to_collect,
       (c.can_pick_up and r.id is not null) as conflict
  from public.child_contacts c
  left join lateral (
    select ar.id, ar.kind, ar.staff_instructions,
           case when ar.contact_id = c.id or (ar.person_id is not null and ar.person_id = c.person_id) then 'linked' else 'name' end as match_type
      from public.child_access_restrictions ar
     where ar.child_id = c.child_id
       and ar.archived_at is null
       and (ar.starts_on is null or ar.starts_on <= public.nz_today())
       and (ar.ends_on is null or ar.ends_on >= public.nz_today())
       and (ar.contact_id = c.id or (ar.person_id is not null and ar.person_id = c.person_id)
            or public.norm_person_name(ar.person_name) = public.norm_person_name(c.full_name))
     order by case ar.kind when 'no_contact_or_collection' then 0 when 'must_not_collect' then 1 else 2 end
     limit 1
  ) r on true;

-- ---------------------------------------------------------------------------
-- 5. Permissions — one decision per purpose, history kept forever
-- ---------------------------------------------------------------------------

create table if not exists public.child_permission_purposes (
  key text primary key,
  label text not null,
  enrolment_wording text not null,
  who_sees text,
  staff_guidance text,
  is_image_use boolean not null default false,
  wording_confirmed boolean not null default false,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id)
);
alter table public.child_permission_purposes enable row level security;
drop policy if exists child_permission_purposes_select on public.child_permission_purposes;
create policy child_permission_purposes_select on public.child_permission_purposes for select using (auth.role() = 'authenticated');
drop policy if exists child_permission_purposes_update on public.child_permission_purposes;
create policy child_permission_purposes_update on public.child_permission_purposes for update
  using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

-- Placeholder wording (wording_confirmed = false) until it's replaced with
-- the exact wording on Beach Kids' enrolment form.
insert into public.child_permission_purposes (key, label, enrolment_wording, who_sees, staff_guidance, is_image_use, sort_order) values
  ('local_walks', 'Regular local walks', 'I give permission for my child to go on regular walks in the local area with Beach Kids kaiako, following the centre''s Excursions Policy.', null, 'Covers routine local walks only. Any other excursion or outing needs its own permission slip.', false, 10),
  ('medical_centre', 'Taken to a medical centre', 'I give permission for Beach Kids kaiako to take my child to a medical centre if they are unwell or injured and I cannot be contacted.', null, 'Declined or not recorded never stops staff calling 111, giving first aid or following the centre''s emergency procedures.', false, 20),
  ('health_nurse', 'Seen by a visiting health nurse', 'I give permission for my child to be seen by a visiting health nurse (for example for vision and hearing checks) at the centre.', null, null, false, 30),
  ('image_facebook', 'Images on Facebook', 'I give permission for photos or videos of my child to be posted on the Beach Kids Facebook page.', 'Anyone on the internet. Facebook posts are public and can be shared or saved by others.', null, true, 40),
  ('image_newsletter', 'Images in whānau newsletters', 'I give permission for photos of my child to appear in Beach Kids whānau newsletters.', 'Families of children enrolled at Beach Kids. Newsletters can be forwarded on.', null, true, 50),
  ('image_centre_notices', 'Images in centre notices', 'I give permission for photos of my child to appear on centre noticeboards and displays.', 'Anyone who comes into the centre — whānau, visitors, contractors and prospective families.', null, true, 60),
  ('image_programme_planning', 'Images for internal programme planning', 'I give permission for photos of my child to be used by kaiako for internal programme planning and assessment.', 'Beach Kids kaiako and management only. Not shown outside the teaching team.', null, true, 70),
  ('image_study_training', 'Images for study or training', 'I give permission for photos of my child to be used by kaiako in their study or professional training.', 'The kaiako studying, their tutors and assessors, and classmates in their course. Not published.', null, true, 80)
on conflict (key) do nothing;

create table if not exists public.child_permission_events (
  id uuid primary key default gen_random_uuid(),
  seq bigserial not null,
  child_id uuid not null references public.children (id) on delete cascade,
  purpose text not null references public.child_permission_purposes (key),
  decision text not null check (decision = any (array['granted', 'declined', 'withdrawn'])),
  given_by text not null check (length(trim(given_by)) > 0),
  given_by_contact_id uuid references public.child_contacts (id) on delete set null,
  decided_on date not null,
  evidence_reference text not null check (length(trim(evidence_reference)) > 0),
  notes text,
  entered_by uuid default auth.uid() references public.profiles (id),
  entered_at timestamptz not null default now()
);
create index if not exists child_permission_events_child_purpose_idx on public.child_permission_events (child_id, purpose, seq desc);
alter table public.child_permission_events enable row level security;
drop policy if exists child_permission_events_select on public.child_permission_events;
create policy child_permission_events_select on public.child_permission_events for select using (auth.role() = 'authenticated');
drop policy if exists child_permission_events_insert on public.child_permission_events;
create policy child_permission_events_insert on public.child_permission_events for insert with check (auth.role() = 'authenticated');

-- History can only be added to. A withdrawal must follow a current grant.
-- (Deleting a whole child still removes their history.)
create or replace function public.child_permission_events_guard()
returns trigger language plpgsql set search_path to 'public', 'pg_temp'
as $function$
declare
  cur text;
begin
  if tg_op = 'INSERT' then
    if new.decided_on > public.nz_today() then
      raise exception 'The decision date can''t be in the future.';
    end if;
    if new.decision = 'withdrawn' then
      select decision into cur from public.child_permission_events
       where child_id = new.child_id and purpose = new.purpose order by seq desc limit 1;
      if coalesce(cur, '') <> 'granted' then
        raise exception 'Only a current grant can be withdrawn.';
      end if;
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' and not exists (select 1 from public.children where id = old.child_id) then
    return old;
  end if;
  raise exception 'Permission history can''t be changed or deleted. Record a new decision instead.';
end $function$;
drop trigger if exists trg_child_permission_events_guard on public.child_permission_events;
create trigger trg_child_permission_events_guard before insert or update or delete on public.child_permission_events
  for each row execute function public.child_permission_events_guard();

create or replace view public.child_permissions_current with (security_invoker = true) as
select distinct on (child_id, purpose)
       child_id, purpose, decision, given_by, decided_on, evidence_reference, entered_by, entered_at, id as event_id
  from public.child_permission_events e
 order by child_id, purpose, seq desc;

-- Only a current grant for that exact purpose counts.
create or replace function public.child_has_permission(p_child_id uuid, p_purpose text)
returns boolean language sql stable set search_path to 'public', 'pg_temp'
as $$
  select coalesce((select decision = 'granted' from public.child_permissions_current
                    where child_id = p_child_id and purpose = p_purpose), false)
$$;

-- ---------------------------------------------------------------------------
-- Private storage for restriction documents
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public) values ('child-records', 'child-records', false)
on conflict (id) do nothing;

drop policy if exists child_records_bucket_select_authenticated on storage.objects;
create policy child_records_bucket_select_authenticated on storage.objects for select
  using (bucket_id = 'child-records' and auth.role() = 'authenticated');
drop policy if exists child_records_bucket_insert_authenticated on storage.objects;
create policy child_records_bucket_insert_authenticated on storage.objects for insert
  with check (bucket_id = 'child-records' and auth.role() = 'authenticated');
drop policy if exists child_records_bucket_delete_authenticated on storage.objects;
create policy child_records_bucket_delete_authenticated on storage.objects for delete
  using (bucket_id = 'child-records' and auth.role() = 'authenticated');
