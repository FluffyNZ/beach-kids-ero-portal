-- 0086: Quick Task Inbox — capture a task (text, a photo, or both) while
-- walking around the centre, and organise it later.
--
-- Builds on the existing Tasks records (the `actions` table). Nothing here
-- changes an existing task: every existing row keeps its criterion, status,
-- owner, dates and history. New columns are empty for existing rows (and
-- in_inbox is false, so nothing moves into the Inbox).
--
--   actions.criterion_id     now optional — a quick task isn't an ERO
--                            follow-up. ERO follow-ups still always have one
--                            (the app requires it when adding them).
--   actions.in_inbox         true while a captured task hasn't been organised
--   actions.source           'quick' for tasks captured this way
--   actions.client_key       the capturing device's key, so a retried save
--                            never creates a second task
--   actions.notes, assigned_staff_id, room_id, area
--                            optional details added later
--   action_photos            photos on a task (private bucket task-photos)
--   create_quick_task()      saves a task and its photos in one step
--
-- Photos live in their own private bucket, readable only by people who can
-- see the task the photo belongs to — checked again by the database whenever
-- a photo is read, so a copied link doesn't get around it. They are not in
-- the marketing bucket and no gallery lists this bucket.
-- Safe to run more than once.

alter table public.actions alter column criterion_id drop not null;
alter table public.actions add column if not exists in_inbox boolean not null default false;
alter table public.actions add column if not exists source text;
alter table public.actions add column if not exists client_key uuid;
alter table public.actions add column if not exists notes text;
alter table public.actions add column if not exists assigned_staff_id uuid references public.staff(id) on delete set null;
alter table public.actions add column if not exists room_id uuid references public.roster_rooms(id) on delete set null;
alter table public.actions add column if not exists area text;

do $$ begin
  alter table public.actions add constraint actions_source_valid check (source is null or source = 'quick');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.actions add constraint actions_notes_length check (notes is null or length(notes) <= 4000);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.actions add constraint actions_area_length check (area is null or length(area) <= 80);
exception when duplicate_object then null; end $$;
create unique index if not exists actions_client_key_unique on public.actions (client_key) where client_key is not null;
create index if not exists idx_actions_inbox on public.actions (created_at desc) where in_inbox and status <> 'completed';

-- ---------------------------------------------------------------------------
-- Photos
-- ---------------------------------------------------------------------------
create table if not exists public.action_photos (
  id uuid primary key default gen_random_uuid(),
  action_id uuid not null references public.actions(id) on delete cascade,
  storage_path text not null unique,
  thumb_path text unique,
  mime_type text not null,
  file_size integer,
  width integer,
  height integer,
  captured_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  constraint action_photos_mime_valid check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif')),
  constraint action_photos_size_valid check (file_size is null or (file_size > 0 and file_size <= 15728640))
);
create index if not exists idx_action_photos_action on public.action_photos (action_id, created_at);

alter table public.action_photos enable row level security;
-- A photo is visible to exactly the people who can see its task (the
-- subquery runs under the reader's own access to `actions`).
drop policy if exists action_photos_read on public.action_photos;
create policy action_photos_read on public.action_photos for select to authenticated
  using (exists (select 1 from public.actions a where a.id = action_id));
drop policy if exists action_photos_insert on public.action_photos;
create policy action_photos_insert on public.action_photos for insert to authenticated
  with check (exists (select 1 from public.actions a where a.id = action_id) and split_part(storage_path, '/', 1) = auth.uid()::text);
drop policy if exists action_photos_delete on public.action_photos;
create policy action_photos_delete on public.action_photos for delete to authenticated
  using (exists (select 1 from public.actions a where a.id = action_id and a.status <> 'completed'));

-- Private bucket: 15 MB per photo, pictures only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('task-photos', 'task-photos', false, 15728640, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Whether a stored file already belongs to a task (ignores who's asking).
create or replace function public.task_photo_is_linked(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from action_photos where storage_path = p_name or thumb_path = p_name);
$$;
grant execute on function public.task_photo_is_linked(text) to authenticated;

-- Reading a file: through its task (same access as the task), or — before
-- it's attached to a task — only by the person who uploaded it.
drop policy if exists task_photos_select on storage.objects;
create policy task_photos_select on storage.objects for select to authenticated
  using (
    bucket_id = 'task-photos' and (
      exists (select 1 from public.action_photos p where p.storage_path = name or p.thumb_path = name)
      or ((storage.foldername(name))[1] = auth.uid()::text and not public.task_photo_is_linked(name))
    )
  );
-- Uploading: only into your own folder, as a new file (no overwriting).
drop policy if exists task_photos_insert on storage.objects;
create policy task_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'task-photos' and (storage.foldername(name))[1] = auth.uid()::text);
-- Removing: a photo on an open task you can see, or your own unattached upload.
drop policy if exists task_photos_delete on storage.objects;
create policy task_photos_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'task-photos' and (
      exists (select 1 from public.action_photos p join public.actions a on a.id = p.action_id
               where (p.storage_path = name or p.thumb_path = name) and a.status <> 'completed')
      or ((storage.foldername(name))[1] = auth.uid()::text and not public.task_photo_is_linked(name))
    )
  );

-- ---------------------------------------------------------------------------
-- Saving a quick task (and its photos) in one step
-- ---------------------------------------------------------------------------
-- p_photos: [{ "path", "thumb_path", "mime_type", "file_size", "width", "height", "captured_at" }]
-- Repeating the call with the same p_client_key returns the same task (and
-- adds any photo not yet attached) — a retry never makes a duplicate.
create or replace function public.create_quick_task(p_client_key uuid, p_title text, p_photos jsonb)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_id uuid;
  v_uid uuid := auth.uid();
  v_title text := nullif(btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g')), '');
  v_photo jsonb;
  v_count integer := coalesce(jsonb_array_length(coalesce(p_photos, '[]'::jsonb)), 0);
begin
  if v_uid is null then
    raise exception 'quick_task_not_signed_in';
  end if;
  if p_client_key is null then
    raise exception 'quick_task_key_missing';
  end if;
  if v_title is null and v_count = 0 then
    raise exception 'quick_task_empty';
  end if;
  if v_title is not null and length(v_title) > 1000 then
    raise exception 'quick_task_title_too_long';
  end if;
  if v_count > 10 then
    raise exception 'quick_task_too_many_photos';
  end if;

  select id into v_id from actions where client_key = p_client_key;
  if v_id is null then
    begin
      insert into actions (criterion_id, description, responsible_person, priority, status, created_by, in_inbox, source, client_key)
      values (null, coalesce(v_title, 'Photo task'), '', 'medium', 'open', v_uid, true, 'quick', p_client_key)
      returning id into v_id;
      insert into activity_log (criterion_id, entity_type, entity_id, event_type, description, performed_by)
      values (null, 'action', v_id, 'action_created', format('Action created: "%s"', coalesce(v_title, 'Photo task')), v_uid);
    exception when unique_violation then
      select id into v_id from actions where client_key = p_client_key;
    end;
  end if;

  for v_photo in select * from jsonb_array_elements(coalesce(p_photos, '[]'::jsonb)) loop
    if split_part(v_photo->>'path', '/', 1) <> v_uid::text or split_part(v_photo->>'path', '/', 2) <> p_client_key::text then
      raise exception 'quick_task_photo_path_invalid';
    end if;
    insert into action_photos (action_id, storage_path, thumb_path, mime_type, file_size, width, height, captured_at, created_by)
    values (v_id, v_photo->>'path', nullif(v_photo->>'thumb_path', ''), v_photo->>'mime_type',
            nullif(v_photo->>'file_size', '')::integer, nullif(v_photo->>'width', '')::integer, nullif(v_photo->>'height', '')::integer,
            least(now(), nullif(v_photo->>'captured_at', '')::timestamptz), v_uid)
    on conflict (storage_path) do nothing;
  end loop;
  return v_id;
end $$;
grant execute on function public.create_quick_task(uuid, text, jsonb) to authenticated;
revoke execute on function public.create_quick_task(uuid, text, jsonb) from anon;
