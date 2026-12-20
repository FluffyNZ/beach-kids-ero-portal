-- 0151: edit staff document details without re-uploading.
--
-- Ethan (20 Dec 2026): rename a document, change its category, its dates or
-- notes, and move several documents to another category together, without
-- removing and uploading them again.
--
-- What this adds
--   staff_documents.display_name   the name shown and used for downloads.
--                                  Null = the original file name. The
--                                  original file name is kept as it was.
--   staff_documents.version        goes up by one with every change, so two
--                                  people editing can't overwrite each other.
--   staff_documents.details_updated_at / _by   who last changed the details.
--   staff_document_events          a permanent history of every change to a
--                                  document's details, and of removals.
--   staff_documents_set_category() moves several documents together: all of
--                                  them or none.
--   staff_document_links()         which documents a safety check, practising
--                                  certificate or teaching qualification
--                                  record points to (ids and kind only), so
--                                  the page can warn before a move.
--
-- Rules, enforced here for every way in:
--   * The stored file never changes: staff_id, storage_path,
--     original_filename, uploaded_at and uploaded_by can't be updated.
--   * Contracts stay admin only: changing a document that is, or would
--     become, a Contract needs an admin login.
--   * Every change to name, category, dates or notes is written to
--     staff_document_events, with the old and new values.
--   * Nothing else is touched. Safety check, Police vet and registration
--     records are not changed, and a category change never completes a
--     safety check.
-- Who can edit is unchanged: management logins (staff_documents_management).
-- Safe to run more than once.

-- 1. Columns ------------------------------------------------------------------
alter table public.staff_documents add column if not exists display_name text;
alter table public.staff_documents add column if not exists version integer not null default 1;
alter table public.staff_documents add column if not exists details_updated_at timestamptz;
alter table public.staff_documents add column if not exists details_updated_by uuid;
alter table public.staff_documents drop constraint if exists staff_documents_display_name;
alter table public.staff_documents add constraint staff_documents_display_name
  check (display_name is null or (length(btrim(display_name)) between 1 and 200 and display_name !~ '[/\\]'));

-- 2. History ------------------------------------------------------------------
create table if not exists public.staff_document_events (
  id uuid primary key default gen_random_uuid(),
  -- No foreign keys: the history outlives a removed document.
  document_id uuid not null,
  staff_id uuid not null,
  action text not null check (action in ('details_changed', 'removed')),
  -- {"field": {"from": ..., "to": ...}} for changes; the last details for a removal.
  changes jsonb not null default '{}'::jsonb,
  -- Involves a Contract: admin logins only.
  restricted boolean not null default false,
  actor uuid,
  at timestamptz not null default now()
);
create index if not exists staff_document_events_by_document on public.staff_document_events (document_id, at desc);

alter table public.staff_document_events enable row level security;
revoke all on public.staff_document_events from public, anon, authenticated;
grant select on public.staff_document_events to authenticated;
drop policy if exists staff_document_events_read on public.staff_document_events;
create policy staff_document_events_read on public.staff_document_events for select to authenticated
  using ((select public.is_management()) and (not restricted or (select public.can_safety_check())));

create or replace function public.staff_document_events_keep() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'staff_document_history_is_permanent' using errcode = '42501';
end $$;
drop trigger if exists trg_staff_document_events_keep on public.staff_document_events;
create trigger trg_staff_document_events_keep before update or delete on public.staff_document_events
  for each row execute function public.staff_document_events_keep();

-- 3. Guard and history on staff_documents ---------------------------------------
create or replace function public.staff_documents_details_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_changes jsonb := '{}'::jsonb;
begin
  if new.id <> old.id or new.staff_id <> old.staff_id or new.storage_path <> old.storage_path
     or new.original_filename <> old.original_filename or new.uploaded_at <> old.uploaded_at
     or coalesce(new.uploaded_by::text, '') <> coalesce(old.uploaded_by::text, '') then
    raise exception 'staff_document_file_is_permanent' using errcode = '42501';
  end if;

  if new.display_name is distinct from old.display_name then
    v_changes := v_changes || jsonb_build_object('name', jsonb_build_object('from', coalesce(old.display_name, old.original_filename), 'to', coalesce(new.display_name, new.original_filename)));
  end if;
  if new.category is distinct from old.category then
    v_changes := v_changes || jsonb_build_object('category', jsonb_build_object('from', old.category, 'to', new.category));
  end if;
  if new.document_date is distinct from old.document_date then
    v_changes := v_changes || jsonb_build_object('document_date', jsonb_build_object('from', old.document_date, 'to', new.document_date));
  end if;
  if new.expiry_date is distinct from old.expiry_date then
    v_changes := v_changes || jsonb_build_object('expiry_date', jsonb_build_object('from', old.expiry_date, 'to', new.expiry_date));
  end if;
  if new.notes is distinct from old.notes then
    v_changes := v_changes || jsonb_build_object('notes', jsonb_build_object('from', old.notes, 'to', new.notes));
  end if;

  if v_changes = '{}'::jsonb then
    -- Not a details change (for example a rebuilt safety check PDF's size).
    new.version := old.version;
    new.details_updated_at := old.details_updated_at;
    new.details_updated_by := old.details_updated_by;
    return new;
  end if;

  -- Contracts: admin logins only (the service key, with no login, is the server itself).
  if (old.category::text = 'contract' or new.category::text = 'contract')
     and auth.uid() is not null and not public.can_safety_check() then
    raise exception 'staff_document_contract_admin_only' using errcode = '42501';
  end if;

  new.version := old.version + 1;
  new.details_updated_at := now();
  new.details_updated_by := auth.uid();
  insert into public.staff_document_events (document_id, staff_id, action, changes, restricted, actor)
  values (old.id, old.staff_id, 'details_changed', v_changes,
          old.category::text = 'contract' or new.category::text = 'contract', auth.uid());
  return new;
end $$;

drop trigger if exists trg_staff_documents_details_guard on public.staff_documents;
create trigger trg_staff_documents_details_guard before update on public.staff_documents
  for each row execute function public.staff_documents_details_guard();

create or replace function public.staff_documents_removed_log() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.staff_document_events (document_id, staff_id, action, changes, restricted, actor)
  values (old.id, old.staff_id, 'removed',
          jsonb_build_object('name', coalesce(old.display_name, old.original_filename), 'category', old.category),
          old.category::text = 'contract', auth.uid());
  return old;
end $$;

drop trigger if exists trg_staff_documents_removed_log on public.staff_documents;
create trigger trg_staff_documents_removed_log after delete on public.staff_documents
  for each row execute function public.staff_documents_removed_log();

revoke all on function public.staff_documents_details_guard() from public, anon, authenticated;
revoke all on function public.staff_documents_removed_log() from public, anon, authenticated;
revoke all on function public.staff_document_events_keep() from public, anon, authenticated;

-- 4. Move several documents together -----------------------------------------
-- p_items: [{"id": "...", "version": 3}, ...]. Runs as the caller, so row
-- level security and the guard above apply. All or nothing.
create or replace function public.staff_documents_set_category(p_items jsonb, p_category text)
returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  v_item jsonb; v_done integer := 0; v_hit integer;
begin
  if not public.is_management() then raise exception 'staff_document_not_authorised' using errcode = '42501'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 200 then
    raise exception 'staff_document_bad_selection' using errcode = '22023';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    update public.staff_documents
       set category = p_category::public.staff_document_category
     where id = (v_item->>'id')::uuid and version = (v_item->>'version')::integer;
    get diagnostics v_hit = row_count;
    if v_hit = 0 then raise exception 'staff_document_changed_elsewhere' using errcode = '40001'; end if;
    v_done := v_done + 1;
  end loop;
  return v_done;
end $$;
revoke all on function public.staff_documents_set_category(jsonb, text) from public, anon;
grant execute on function public.staff_documents_set_category(jsonb, text) to authenticated;

-- 5. Which documents other records point to ----------------------------------
create or replace function public.staff_document_links(p_ids uuid[])
returns table (document_id uuid, kind text)
language sql stable security definer set search_path = '' as $$
  select x.document_id, x.kind from (
    select c.document_id, 'safety_check'::text as kind from public.safety_checks c where c.document_id = any(p_ids)
    union
    select p.document_id, 'practising_certificate' from public.practising_certificates p where p.document_id = any(p_ids) and p.removed_at is null
    union
    select q.document_id, 'teaching_qualification' from public.teaching_qualifications q where q.document_id = any(p_ids) and q.removed_at is null
  ) x
  where (select public.is_management());
$$;
revoke all on function public.staff_document_links(uuid[]) from public, anon;
grant execute on function public.staff_document_links(uuid[]) to authenticated;
