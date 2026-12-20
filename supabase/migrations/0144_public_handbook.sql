-- 0144: the public whānau handbook.
--
-- What this adds
--   handbooks            one row per handbook (today: one, for Beach Kids
--                        Waihī). Holds the working draft. Management only.
--   handbook_versions    every published copy, kept for good. Management only.
--   handbook_addresses   the short names a handbook answers to, so
--                        earlydesk.nz/handbook/<name> can exist later.
--                        Addresses are never changed or removed, so a link
--                        or a printed QR code keeps working.
--   handbook_public()    the ONE thing a signed-out visitor can call. It
--                        returns the published copy of one handbook and
--                        nothing else: never a draft, never an older copy,
--                        never who published it.
--
-- What it does not touch: every existing table, rule, function and storage
-- bucket is left exactly as it is. No storage bucket is added; handbook
-- images are files shipped with the site.
--
-- Safe to run twice.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table if not exists public.handbooks (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  -- The handbook that plain earlydesk.nz/handbook shows.
  is_default boolean not null default false,
  -- The working copy. Only ever read by management.
  draft jsonb,
  draft_saved_at timestamptz,
  draft_saved_by uuid,
  -- Goes up by one with every change, so two people editing can't silently
  -- overwrite each other.
  version integer not null default 1,
  -- The copy families see. Null = not published (the address shows nothing).
  published_version_id uuid,
  created_at timestamptz not null default now(),
  constraint handbooks_draft_size check (draft is null or pg_column_size(draft) <= 400000)
);

create unique index if not exists handbooks_one_default on public.handbooks ((true)) where is_default;

create table if not exists public.handbook_versions (
  id uuid primary key default gen_random_uuid(),
  handbook_id uuid not null references public.handbooks(id),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  published_at timestamptz not null default now(),
  published_by uuid,
  note text check (note is null or length(note) <= 500),
  unique (id, handbook_id)
);

create index if not exists handbook_versions_by_handbook on public.handbook_versions (handbook_id, published_at desc);

-- A handbook can only ever point at one of its OWN published copies.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'handbooks_published_version_own') then
    alter table public.handbooks
      add constraint handbooks_published_version_own
      foreign key (published_version_id, id) references public.handbook_versions (id, handbook_id);
  end if;
end $$;

create table if not exists public.handbook_addresses (
  slug text primary key check (slug ~ '^[a-z0-9]([a-z0-9-]{0,48}[a-z0-9])?$'),
  handbook_id uuid not null references public.handbooks(id),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2. Who can read the tables: management logins only. Nobody writes to them
--    directly, not even management; changes go through the functions below.
-- ---------------------------------------------------------------------------
alter table public.handbooks enable row level security;
alter table public.handbook_versions enable row level security;
alter table public.handbook_addresses enable row level security;

revoke all on public.handbooks, public.handbook_versions, public.handbook_addresses from public, anon, authenticated;
grant select on public.handbooks, public.handbook_versions, public.handbook_addresses to authenticated;

drop policy if exists handbooks_management_read on public.handbooks;
create policy handbooks_management_read on public.handbooks for select to authenticated using ((select public.is_management()));
drop policy if exists handbook_versions_management_read on public.handbook_versions;
create policy handbook_versions_management_read on public.handbook_versions for select to authenticated using ((select public.is_management()));
drop policy if exists handbook_addresses_management_read on public.handbook_addresses;
create policy handbook_addresses_management_read on public.handbook_addresses for select to authenticated using ((select public.is_management()));

-- ---------------------------------------------------------------------------
-- 3. Published copies and addresses are permanent.
-- ---------------------------------------------------------------------------
create or replace function public.handbook_keep_forever()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  raise exception 'handbook_record_is_permanent' using errcode = '42501';
end;
$function$;

drop trigger if exists trg_handbook_versions_keep on public.handbook_versions;
create trigger trg_handbook_versions_keep before update or delete on public.handbook_versions
  for each row execute function public.handbook_keep_forever();
drop trigger if exists trg_handbook_addresses_keep on public.handbook_addresses;
create trigger trg_handbook_addresses_keep before update or delete on public.handbook_addresses
  for each row execute function public.handbook_keep_forever();
-- A handbook that has been published once can't be deleted (its copies and
-- addresses would be orphaned); the foreign keys already refuse that.

-- ---------------------------------------------------------------------------
-- 4. The public read. Signed-out visitors can run this and only this.
--    p_slug null  -> the default handbook (earlydesk.nz/handbook)
--    p_slug given -> the handbook at that address (earlydesk.nz/handbook/<slug>)
--    Returns null when there is no such handbook or it isn't published.
-- ---------------------------------------------------------------------------
create or replace function public.handbook_public(p_slug text default null)
returns jsonb
language sql
stable security definer
set search_path to ''
as $function$
  select jsonb_build_object('content', v.content, 'publishedAt', v.published_at)
  from public.handbooks h
  join public.handbook_versions v on v.id = h.published_version_id and v.handbook_id = h.id
  where case
    when p_slug is null then h.is_default
    else h.id = (select a.handbook_id from public.handbook_addresses a where a.slug = p_slug)
  end
  limit 1;
$function$;

-- ---------------------------------------------------------------------------
-- 5. Management's changes. Each one checks the login itself.
-- ---------------------------------------------------------------------------
create or replace function public.handbook_save_draft(p_handbook uuid, p_draft jsonb, p_version integer)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare v_new integer;
begin
  if not public.is_management() then raise exception 'handbook_not_authorised' using errcode = '42501'; end if;
  if p_draft is null or jsonb_typeof(p_draft) <> 'object' then raise exception 'handbook_bad_draft' using errcode = '22023'; end if;
  update public.handbooks
     set draft = p_draft, draft_saved_at = now(), draft_saved_by = auth.uid(), version = version + 1
   where id = p_handbook and version = p_version
   returning version into v_new;
  if v_new is null then raise exception 'handbook_changed_elsewhere' using errcode = '40001'; end if;
  return v_new;
end;
$function$;

-- Publishing copies the saved draft, exactly as saved, into a new permanent
-- version and makes that the one families see. It sends nothing to anyone.
create or replace function public.handbook_publish(p_handbook uuid, p_version integer, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare v_draft jsonb; v_id uuid;
begin
  if not public.is_management() then raise exception 'handbook_not_authorised' using errcode = '42501'; end if;
  select draft into v_draft from public.handbooks where id = p_handbook and version = p_version for update;
  if not found then raise exception 'handbook_changed_elsewhere' using errcode = '40001'; end if;
  if v_draft is null then raise exception 'handbook_nothing_to_publish' using errcode = '22023'; end if;
  insert into public.handbook_versions (handbook_id, content, published_by, note)
  values (p_handbook, v_draft, auth.uid(), nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  update public.handbooks set published_version_id = v_id, version = version + 1 where id = p_handbook;
  return v_id;
end;
$function$;

-- Taking it down: the address shows nothing until it's published again.
-- Every earlier copy is kept.
create or replace function public.handbook_unpublish(p_handbook uuid, p_version integer)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare v_new integer;
begin
  if not public.is_management() then raise exception 'handbook_not_authorised' using errcode = '42501'; end if;
  update public.handbooks set published_version_id = null, version = version + 1
   where id = p_handbook and version = p_version
   returning version into v_new;
  if v_new is null then raise exception 'handbook_changed_elsewhere' using errcode = '40001'; end if;
  return v_new;
end;
$function$;

-- Bringing an earlier copy back puts it in the DRAFT. It is not published
-- until someone presses Publish.
create or replace function public.handbook_restore_draft(p_handbook uuid, p_from uuid, p_version integer)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare v_content jsonb; v_new integer;
begin
  if not public.is_management() then raise exception 'handbook_not_authorised' using errcode = '42501'; end if;
  select content into v_content from public.handbook_versions where id = p_from and handbook_id = p_handbook;
  if not found then raise exception 'handbook_no_such_version' using errcode = '22023'; end if;
  update public.handbooks
     set draft = v_content, draft_saved_at = now(), draft_saved_by = auth.uid(), version = version + 1
   where id = p_handbook and version = p_version
   returning version into v_new;
  if v_new is null then raise exception 'handbook_changed_elsewhere' using errcode = '40001'; end if;
  return v_new;
end;
$function$;

-- A new address for a handbook (for a future centre). Existing addresses
-- can't be moved to another handbook or removed.
create or replace function public.handbook_add_address(p_handbook uuid, p_slug text)
returns text
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not public.is_management() then raise exception 'handbook_not_authorised' using errcode = '42501'; end if;
  if p_slug is null or p_slug !~ '^[a-z0-9]([a-z0-9-]{0,48}[a-z0-9])?$' then raise exception 'handbook_bad_address' using errcode = '22023'; end if;
  if exists (select 1 from public.handbook_addresses where slug = p_slug and handbook_id <> p_handbook) then
    raise exception 'handbook_address_taken' using errcode = '23505';
  end if;
  insert into public.handbook_addresses (slug, handbook_id) values (p_slug, p_handbook) on conflict (slug) do nothing;
  return p_slug;
end;
$function$;

revoke all on function public.handbook_keep_forever() from public, anon, authenticated;
revoke all on function public.handbook_public(text) from public;
revoke all on function public.handbook_save_draft(uuid, jsonb, integer) from public, anon;
revoke all on function public.handbook_publish(uuid, integer, text) from public, anon;
revoke all on function public.handbook_unpublish(uuid, integer) from public, anon;
revoke all on function public.handbook_restore_draft(uuid, uuid, integer) from public, anon;
revoke all on function public.handbook_add_address(uuid, text) from public, anon;
grant execute on function public.handbook_public(text) to anon, authenticated;
grant execute on function public.handbook_save_draft(uuid, jsonb, integer) to authenticated;
grant execute on function public.handbook_publish(uuid, integer, text) to authenticated;
grant execute on function public.handbook_unpublish(uuid, integer) to authenticated;
grant execute on function public.handbook_restore_draft(uuid, uuid, integer) to authenticated;
grant execute on function public.handbook_add_address(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The Beach Kids Waihī handbook: an empty, unpublished record and its
--    address. No wording is stored here; nothing is public until Publish.
-- ---------------------------------------------------------------------------
insert into public.handbooks (name, is_default)
select 'Beach Kids Waihī', true
where not exists (select 1 from public.handbooks);

insert into public.handbook_addresses (slug, handbook_id)
select 'beach-kids', h.id from public.handbooks h where h.is_default
on conflict (slug) do nothing;
