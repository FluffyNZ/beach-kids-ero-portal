-- 0123: Photos (stage 1) — a private photo gallery for the centre.
--
-- What this adds:
--   1. A private storage bucket, "centre-photos". Each photo is stored once,
--      as three files under photos/<yyyy>/<mm>/<photo id>/:
--        original.jpg  full size (up to 4096px), orientation corrected, all
--                      camera metadata (GPS included) removed
--        display.webp  up to 1600px, for the viewer
--        thumb.webp    up to 480px, for the gallery grid
--      Nothing is public: the app hands out short-lived signed links.
--   2. photos: one row per photo (dates, who uploaded it, caption, activity,
--      sizes, a fingerprint of the uploaded file to catch duplicates, and
--      archive/delete state). Rooms (photo_rooms) and children (photo_children)
--      are linked, never copied. A child's room when the photo was taken is
--      kept on the tag, so moving rooms later doesn't change old photos.
--   3. Albums (photo_albums, photo_album_items): a photo can be in any number
--      of albums without being stored again.
--   4. photo_events: who uploaded, changed, tagged, archived, downloaded or
--      deleted what, and when. Rows can't be changed or removed from the app.
--   5. child_photo_permissions: whether the family has agreed to photos of
--      their child being kept at the centre. Separate from marketing consent
--      (children.marketing_photo_consent), which is unchanged. Nothing is
--      filled in: every child starts as "not recorded".
--   6. Foundations for later stages, unused for now: photo_posts (several
--      photos shared as one post) and photo_uses (where a photo has been
--      used: a learning story, newsletter, marketing post…).
--
-- Who can see photos: admin logins only for now (can_manage_photos()), checked
-- by the database for every table and for the files themselves. Adding
-- authorised staff later means changing that one function.
--
-- Beach Kids Waihi has its own Supabase project, so another centre's data
-- can never be in these tables.
--
-- Nothing existing is changed. Safe to run more than once.

-- ---- Who can manage photos ------------------------------------------------
create or replace function public.can_manage_photos()
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  select exists (select 1 from profiles where id = auth.uid() and active and role = 'admin');
$function$;
revoke all on function public.can_manage_photos() from public, anon;
grant execute on function public.can_manage_photos() to authenticated, service_role;

-- ---- Storage -------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('centre-photos', 'centre-photos', false, 26214400, array['image/jpeg', 'image/webp', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists centre_photos_select on storage.objects;
drop policy if exists centre_photos_insert on storage.objects;
drop policy if exists centre_photos_delete on storage.objects;
create policy centre_photos_select on storage.objects for select to authenticated
  using (bucket_id = 'centre-photos' and (select public.can_manage_photos()));
create policy centre_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'centre-photos' and (select public.can_manage_photos()) and name like 'photos/%');
create policy centre_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'centre-photos' and (select public.can_manage_photos()));
-- No update policy: a stored photo file is never overwritten.

-- ---- Photos --------------------------------------------------------------------------
create table if not exists public.photo_posts (
  id uuid primary key default gen_random_uuid(),
  title text check (char_length(title) <= 200),
  caption text check (char_length(caption) <= 4000),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);

create table if not exists public.photos (
  id uuid primary key,
  kind text not null default 'image' check (kind in ('image', 'video')),
  original_path text not null unique,
  display_path text not null unique,
  thumb_path text not null unique,
  width integer check (width > 0),
  height integer check (height > 0),
  original_bytes bigint not null default 0 check (original_bytes >= 0),
  display_bytes bigint not null default 0 check (display_bytes >= 0),
  thumb_bytes bigint not null default 0 check (thumb_bytes >= 0),
  source_type text check (char_length(source_type) <= 60),
  source_name text check (char_length(source_name) <= 255),
  content_hash text not null unique check (content_hash ~ '^[0-9a-f]{64}$'),
  taken_at timestamptz not null,
  taken_on date not null,
  taken_at_source text not null default 'upload' check (taken_at_source in ('camera', 'file', 'upload', 'manual')),
  centre_wide boolean not null default false,
  no_children boolean not null default false,
  activity_title text check (char_length(activity_title) <= 120),
  caption text check (char_length(caption) <= 2000),
  post_id uuid references public.photo_posts (id) on delete set null,
  upload_batch uuid,
  uploaded_at timestamptz not null default now(),
  uploaded_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz,
  deleted_by uuid references auth.users (id) on delete set null
);
create index if not exists photos_taken on public.photos (taken_at desc, id desc) where deleted_at is null;
create index if not exists photos_deleted on public.photos (deleted_at desc) where deleted_at is not null;
create index if not exists photos_uploader on public.photos (uploaded_by);

create table if not exists public.photo_rooms (
  photo_id uuid not null references public.photos (id) on delete cascade,
  room_id uuid not null references public.roster_rooms (id) on delete cascade,
  primary key (photo_id, room_id)
);
create index if not exists photo_rooms_room on public.photo_rooms (room_id, photo_id);

create table if not exists public.photo_children (
  photo_id uuid not null references public.photos (id) on delete cascade,
  child_id uuid not null references public.children (id) on delete cascade,
  -- The child's room when the photo was taken (kept if they move rooms).
  room_id_then uuid references public.roster_rooms (id) on delete set null,
  tagged_at timestamptz not null default now(),
  tagged_by uuid references auth.users (id) on delete set null,
  primary key (photo_id, child_id)
);
create index if not exists photo_children_child on public.photo_children (child_id, photo_id);

-- ---- Albums --------------------------------------------------------------------------
create table if not exists public.photo_albums (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text check (char_length(description) <= 1000),
  album_date date,
  cover_photo_id uuid references public.photos (id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.photo_album_items (
  album_id uuid not null references public.photo_albums (id) on delete cascade,
  photo_id uuid not null references public.photos (id) on delete cascade,
  added_at timestamptz not null default now(),
  added_by uuid references auth.users (id) on delete set null,
  primary key (album_id, photo_id)
);
create index if not exists photo_album_items_photo on public.photo_album_items (photo_id);

-- ---- History, permissions and later stages ---------------------------------------------
create table if not exists public.photo_events (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid,           -- no foreign key: the history outlives a deleted photo
  album_id uuid,
  action text not null check (action in ('upload', 'edit', 'tag', 'untag', 'archive', 'restore', 'delete', 'download', 'album_create', 'album_edit', 'album_delete', 'album_add', 'album_remove', 'share')),
  detail jsonb,
  at timestamptz not null default now(),
  actor uuid references auth.users (id) on delete set null
);
create index if not exists photo_events_photo on public.photo_events (photo_id, at desc);

create table if not exists public.child_photo_permissions (
  child_id uuid primary key references public.children (id) on delete cascade,
  internal_storage text not null default 'unknown' check (internal_storage in ('unknown', 'granted', 'refused')),
  notes text check (char_length(notes) <= 1000),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

create table if not exists public.photo_uses (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.photos (id) on delete cascade,
  use_kind text not null check (use_kind in ('learning_story', 'planning', 'newsletter', 'email', 'marketing', 'child_profile', 'parent_app')),
  ref_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);
create index if not exists photo_uses_photo on public.photo_uses (photo_id);

-- ---- Who can see and change them: admin logins (for now) ---------------------------------
do $$
declare t text;
begin
  foreach t in array array['photos', 'photo_rooms', 'photo_children', 'photo_albums', 'photo_album_items', 'photo_posts', 'photo_uses', 'child_photo_permissions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_manage', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select public.can_manage_photos())) with check ((select public.can_manage_photos()))', t || '_manage', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

alter table public.photo_events enable row level security;
drop policy if exists photo_events_read on public.photo_events;
drop policy if exists photo_events_add on public.photo_events;
create policy photo_events_read on public.photo_events for select to authenticated using ((select public.can_manage_photos()));
create policy photo_events_add on public.photo_events for insert to authenticated with check ((select public.can_manage_photos()) and actor = auth.uid());
revoke all on public.photo_events from anon;
revoke update, delete on public.photo_events from authenticated;
grant select, insert on public.photo_events to authenticated;

-- ---- Finding photos fast (runs as the signed-in person, so the rules above apply) ---------
create or replace function public.list_photos(
  p_view text default 'all',
  p_child uuid default null,
  p_room uuid default null,
  p_centre_wide boolean default false,
  p_from date default null,
  p_to date default null,
  p_uploader uuid default null,
  p_album uuid default null,
  p_before_taken timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 60
) returns setof public.photos
language sql
stable security invoker
set search_path to 'public'
as $$
  select p.* from public.photos p
  where (case when p_view = 'deleted' then p.deleted_at is not null else p.deleted_at is null end)
    and (p_view <> 'untagged' or (not p.no_children and not exists (select 1 from public.photo_children c where c.photo_id = p.id)))
    and (p_child is null or exists (select 1 from public.photo_children c where c.photo_id = p.id and c.child_id = p_child))
    and (p_room is null or exists (select 1 from public.photo_rooms r where r.photo_id = p.id and r.room_id = p_room))
    and (not coalesce(p_centre_wide, false) or p.centre_wide)
    and (p_from is null or p.taken_on >= p_from)
    and (p_to is null or p.taken_on <= p_to)
    and (p_uploader is null or p.uploaded_by = p_uploader)
    and (p_album is null or exists (select 1 from public.photo_album_items a where a.photo_id = p.id and a.album_id = p_album))
    and (p_before_taken is null or (p.taken_at, p.id) < (p_before_taken, p_before_id))
  order by p.taken_at desc, p.id desc
  limit least(greatest(coalesce(p_limit, 60), 1), 200);
$$;
revoke all on function public.list_photos(text, uuid, uuid, boolean, date, date, uuid, uuid, timestamptz, uuid, integer) from public, anon;
grant execute on function public.list_photos(text, uuid, uuid, boolean, date, date, uuid, uuid, timestamptz, uuid, integer) to authenticated;

-- Counts for By child, By room, Untagged and storage used.
create or replace function public.photo_summary()
returns jsonb
language sql
stable security invoker
set search_path to 'public'
as $$
  select jsonb_build_object(
    'children', coalesce((select jsonb_agg(jsonb_build_object('child_id', child_id, 'count', n, 'latest', latest)) from (
      select c.child_id, count(*) as n, (array_agg(p.id order by p.taken_at desc))[1] as latest
      from public.photo_children c join public.photos p on p.id = c.photo_id and p.deleted_at is null group by c.child_id) x), '[]'::jsonb),
    'rooms', coalesce((select jsonb_agg(jsonb_build_object('room_id', room_id, 'count', n, 'latest', latest)) from (
      select r.room_id, count(*) as n, (array_agg(p.id order by p.taken_at desc))[1] as latest
      from public.photo_rooms r join public.photos p on p.id = r.photo_id and p.deleted_at is null group by r.room_id) x), '[]'::jsonb),
    'albums', coalesce((select jsonb_agg(jsonb_build_object('album_id', album_id, 'count', n, 'latest', latest)) from (
      select a.album_id, count(*) as n, (array_agg(p.id order by p.taken_at desc))[1] as latest
      from public.photo_album_items a join public.photos p on p.id = a.photo_id and p.deleted_at is null group by a.album_id) x), '[]'::jsonb),
    'centre_wide', (select count(*) from public.photos where deleted_at is null and centre_wide),
    'untagged', (select count(*) from public.photos p where p.deleted_at is null and not p.no_children and not exists (select 1 from public.photo_children c where c.photo_id = p.id)),
    'active', (select count(*) from public.photos where deleted_at is null),
    'deleted', (select count(*) from public.photos where deleted_at is not null),
    'bytes', (select coalesce(sum(original_bytes + display_bytes + thumb_bytes), 0) from public.photos)
  );
$$;
revoke all on function public.photo_summary() from public, anon;
grant execute on function public.photo_summary() to authenticated;
