-- 0125: Photos (stage 3) — staff uploads and the internal Moments feed.
--
-- What this adds:
--   1. photo_access: what each login may do with photos, set by an admin in
--      Photos → Settings. Nine switches (view, upload, tag children, edit
--      own uploads, manage all photos, download, publish moments, approve
--      external sharing, delete) and the rooms the login can work in (empty
--      = every room). Nothing is switched on for anyone: admin logins keep
--      full access as before; everyone else starts with none.
--   2. photo_activities: the activity categories a moment can have (Outdoor
--      play, Creative arts…), editable by an admin.
--   3. photo_posts (from 0123, unused until now) become moments: several
--      photos shared as one post, with a room, an optional title, caption and
--      activity, and a status — draft (private to its author), submitted
--      (waiting for someone who can publish), published (in the feed for
--      staff who can view that room) or archived.
--   4. can_manage_photos() now also allows logins with "Manage all photos".
--
-- Who sees what (all enforced here, by the database):
--   - Admins, and logins with "Manage all photos": everything, as before.
--   - Logins with "View photos": published moments in their rooms (or
--     centre-wide), and the photos and tags in them.
--   - Logins with "Upload photos": their own drafts and uploads, too.
--   - Full-size originals can only be read with "Download photos" (or by the
--     person who uploaded them). Thumbnails and display copies need "View".
--   - Nobody without photo access sees any photo, tag or file.
--   Untagged photos, child permission records, albums and history stay
--   with managers. Nothing here shares anything outside the centre: there's
--   no parent or public access, and no likes or comments.
--
-- Beach Kids Waihi has its own Supabase project, so another centre's logins
-- or rooms can never appear here.
--
-- Run this AFTER 0124_photos_stage2.sql. Safe to run more than once.

-- ---- 1. Who can do what -----------------------------------------------------------------
create table if not exists public.photo_access (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  can_view boolean not null default false,
  can_upload boolean not null default false,
  can_tag boolean not null default false,
  can_edit_own boolean not null default false,
  can_manage boolean not null default false,
  can_download boolean not null default false,
  can_publish boolean not null default false,
  can_approve_external boolean not null default false,
  can_delete boolean not null default false,
  -- The rooms this login can work in. Empty means every room.
  room_ids uuid[] not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

-- Admin logins (as before), or an active login with "Manage all photos".
create or replace function public.can_manage_photos()
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  select exists (select 1 from profiles where id = auth.uid() and active and role = 'admin')
      or exists (select 1 from photo_access a join profiles p on p.id = a.profile_id and p.active where a.profile_id = auth.uid() and a.can_manage);
$function$;

-- One permission for the signed-in login. Managers of photos have them all.
create or replace function public.photo_can(p_perm text)
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  select public.can_manage_photos() or coalesce((
    select case p_perm
      when 'view' then a.can_view
      when 'upload' then a.can_upload
      when 'tag' then a.can_tag
      when 'edit_own' then a.can_edit_own
      when 'download' then a.can_download
      when 'publish' then a.can_publish
      when 'approve_external' then a.can_approve_external
      when 'delete' then a.can_delete
      else false end
    from photo_access a join profiles p on p.id = a.profile_id and p.active
    where a.profile_id = auth.uid()), false);
$function$;

-- Whether the signed-in login can work in this room (null = centre-wide, open to anyone with access).
create or replace function public.photo_room_ok(p_room uuid)
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  select public.can_manage_photos() or p_room is null or coalesce((
    select cardinality(a.room_ids) = 0 or p_room = any (a.room_ids)
    from photo_access a join profiles p on p.id = a.profile_id and p.active
    where a.profile_id = auth.uid()), false);
$function$;

-- A child the signed-in login may tag: active, and in one of their rooms.
create or replace function public.photo_child_ok(p_child uuid)
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  select public.can_manage_photos() or (public.photo_can('tag') and exists (
    select 1 from children c where c.id = p_child and c.status = 'active' and public.photo_room_ok(c.room_id)));
$function$;

do $$
declare f text;
begin
  foreach f in array array['can_manage_photos()', 'photo_can(text)', 'photo_room_ok(uuid)', 'photo_child_ok(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;

alter table public.photo_access enable row level security;
drop policy if exists photo_access_manage on public.photo_access;
drop policy if exists photo_access_own on public.photo_access;
-- Only admin logins set access (not "Manage all photos", so nobody can give themselves more).
create policy photo_access_manage on public.photo_access for all to authenticated
  using (exists (select 1 from public.profiles where id = auth.uid() and active and role = 'admin'))
  with check (exists (select 1 from public.profiles where id = auth.uid() and active and role = 'admin'));
create policy photo_access_own on public.photo_access for select to authenticated using (profile_id = auth.uid());
revoke all on public.photo_access from anon;
grant select, insert, update, delete on public.photo_access to authenticated;

-- ---- 2. Activity categories ---------------------------------------------------------------
create table if not exists public.photo_activities (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists photo_activities_name on public.photo_activities (lower(btrim(name)));
insert into public.photo_activities (name, sort_order)
select n, o from (values ('Outdoor play', 10), ('Creative arts', 20), ('Sensory play', 30), ('Water play', 40), ('Music and movement', 50),
  ('Literacy and numeracy', 60), ('Excursions', 70), ('Celebrations', 80), ('Group learning', 90), ('Free play', 100)) v(n, o)
where not exists (select 1 from public.photo_activities);

alter table public.photo_activities enable row level security;
drop policy if exists photo_activities_read on public.photo_activities;
drop policy if exists photo_activities_manage on public.photo_activities;
create policy photo_activities_read on public.photo_activities for select to authenticated using ((select public.photo_can('view')) or (select public.photo_can('upload')));
create policy photo_activities_manage on public.photo_activities for all to authenticated
  using (exists (select 1 from public.profiles where id = auth.uid() and active and role = 'admin'))
  with check (exists (select 1 from public.profiles where id = auth.uid() and active and role = 'admin'));
revoke all on public.photo_activities from anon;
grant select, insert, update, delete on public.photo_activities to authenticated;

-- ---- 3. Moments (photo_posts) --------------------------------------------------------------
alter table public.photo_posts add column if not exists status text not null default 'draft';
alter table public.photo_posts drop constraint if exists photo_posts_status_check;
alter table public.photo_posts add constraint photo_posts_status_check check (status in ('draft', 'submitted', 'published', 'archived'));
alter table public.photo_posts add column if not exists room_id uuid references public.roster_rooms (id) on delete set null;
alter table public.photo_posts add column if not exists activity_id uuid references public.photo_activities (id) on delete set null;
alter table public.photo_posts add column if not exists submitted_at timestamptz;
alter table public.photo_posts add column if not exists published_at timestamptz;
alter table public.photo_posts add column if not exists published_by uuid references auth.users (id) on delete set null;
alter table public.photo_posts add column if not exists archived_at timestamptz;
alter table public.photo_posts add column if not exists archived_by uuid references auth.users (id) on delete set null;
alter table public.photo_posts add column if not exists updated_at timestamptz not null default now();
alter table public.photo_posts add column if not exists updated_by uuid references auth.users (id) on delete set null;
-- Who shared it, as shown on the post (staff can't read other people's logins).
alter table public.photo_posts add column if not exists author_name text check (char_length(author_name) <= 200);
alter table public.photo_posts add column if not exists author_staff_id uuid references public.staff (id) on delete set null;
create index if not exists photo_posts_feed on public.photo_posts (published_at desc) where status = 'published';
create index if not exists photo_posts_author on public.photo_posts (created_by, updated_at desc);
create index if not exists photos_post on public.photos (post_id);

-- What a login without "Manage all photos" may do to a moment. Managers may do anything.
create or replace function public.photo_post_guard()
returns trigger
language plpgsql
security invoker
set search_path to 'public'
as $$
begin
  if tg_op = 'INSERT' then
    select coalesce(s.full_name, p.full_name), p.staff_id into new.author_name, new.author_staff_id
      from public.profiles p left join public.staff s on s.id = p.staff_id where p.id = new.created_by;
  end if;
  if public.can_manage_photos() then
    if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
      new.published_at := coalesce(new.published_at, now());
      new.published_by := coalesce(new.published_by, auth.uid());
    end if;
    if new.status = 'archived' and (tg_op = 'INSERT' or old.status is distinct from 'archived') then
      new.archived_at := now(); new.archived_by := auth.uid();
    end if;
    new.updated_at := now(); new.updated_by := auth.uid();
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.created_by is distinct from auth.uid() or new.status not in ('draft', 'submitted', 'published') then
      raise exception 'not_allowed: a new moment starts as your own draft';
    end if;
  else
    if new.created_by is distinct from old.created_by then raise exception 'not_allowed: the author can''t change'; end if;
    if old.status = 'archived' then raise exception 'not_allowed: this moment has been archived'; end if;
    if (new.title, new.caption, new.room_id, new.activity_id) is distinct from (old.title, old.caption, old.room_id, old.activity_id)
       and old.status <> 'draft' and not public.photo_can('edit_own') then
      raise exception 'not_allowed: editing your own moments isn''t switched on for your login';
    end if;
    if new.status = 'archived' and not public.photo_can('delete') then
      raise exception 'not_allowed: removing moments isn''t switched on for your login';
    end if;
  end if;
  if not public.photo_room_ok(new.room_id) then raise exception 'not_allowed: that room isn''t one of yours'; end if;
  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    if not public.photo_can('publish') then raise exception 'not_allowed: publishing isn''t switched on for your login'; end if;
    new.published_at := now(); new.published_by := auth.uid();
  end if;
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status is distinct from 'submitted') then new.submitted_at := now(); end if;
  if new.status = 'archived' and old.status is distinct from 'archived' then new.archived_at := now(); new.archived_by := auth.uid(); end if;
  new.updated_at := now(); new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists photo_post_guard on public.photo_posts;
create trigger photo_post_guard before insert or update on public.photo_posts for each row execute function public.photo_post_guard();

-- ---- 4. The rules for staff (managers keep the *_manage policies from 0123) -------------------
drop policy if exists photo_posts_staff_read on public.photo_posts;
drop policy if exists photo_posts_staff_add on public.photo_posts;
drop policy if exists photo_posts_staff_change on public.photo_posts;
create policy photo_posts_staff_read on public.photo_posts for select to authenticated using (
  (created_by = auth.uid() and (select public.photo_can('upload')))
  or (status = 'published' and (select public.photo_can('view')) and public.photo_room_ok(room_id)));
create policy photo_posts_staff_add on public.photo_posts for insert to authenticated with check (created_by = auth.uid() and (select public.photo_can('upload')));
create policy photo_posts_staff_change on public.photo_posts for update to authenticated
  using (created_by = auth.uid() and (select public.photo_can('upload')))
  with check (created_by = auth.uid());
-- A draft can be thrown away by its author once its photos are taken out
-- (they wait in Recently deleted for a manager, as any deleted photo does).
drop policy if exists photo_posts_staff_discard on public.photo_posts;
create policy photo_posts_staff_discard on public.photo_posts for delete to authenticated
  using (created_by = auth.uid() and status = 'draft' and not exists (select 1 from public.photos p where p.post_id = photo_posts.id and p.deleted_at is null));

drop policy if exists photos_staff_read on public.photos;
drop policy if exists photos_staff_add on public.photos;
drop policy if exists photos_staff_change on public.photos;
create policy photos_staff_read on public.photos for select to authenticated using (
  (uploaded_by = auth.uid() and (select public.photo_can('upload')))
  or (deleted_at is null and post_id is not null and exists (select 1 from public.photo_posts p where p.id = photos.post_id and p.status = 'published')
      and (select public.photo_can('view'))));
create policy photos_staff_add on public.photos for insert to authenticated with check (
  uploaded_by = auth.uid() and (select public.photo_can('upload')) and deleted_at is null
  and post_id is not null and exists (select 1 from public.photo_posts p where p.id = post_id and p.created_by = auth.uid() and p.status <> 'archived'));
-- Their own photos: caption and date; taking one out of a draft that hasn't
-- been shared yet; or moving it to Recently deleted (with "Delete photos").
create policy photos_staff_change on public.photos for update to authenticated
  using (uploaded_by = auth.uid() and (select public.photo_can('upload')))
  with check (uploaded_by = auth.uid() and (deleted_at is null or (select public.photo_can('delete'))
    or exists (select 1 from public.photo_posts p where p.id = post_id and p.created_by = auth.uid() and p.status = 'draft')));

drop policy if exists photo_rooms_staff_read on public.photo_rooms;
drop policy if exists photo_rooms_staff_write on public.photo_rooms;
create policy photo_rooms_staff_read on public.photo_rooms for select to authenticated using (exists (select 1 from public.photos p where p.id = photo_id));
create policy photo_rooms_staff_write on public.photo_rooms for all to authenticated
  using (exists (select 1 from public.photos p where p.id = photo_id and p.uploaded_by = auth.uid()) and public.photo_room_ok(room_id))
  with check (exists (select 1 from public.photos p where p.id = photo_id and p.uploaded_by = auth.uid()) and public.photo_room_ok(room_id));

drop policy if exists photo_children_staff_read on public.photo_children;
drop policy if exists photo_children_staff_write on public.photo_children;
create policy photo_children_staff_read on public.photo_children for select to authenticated using (exists (select 1 from public.photos p where p.id = photo_id));
create policy photo_children_staff_write on public.photo_children for all to authenticated
  using (exists (select 1 from public.photos p where p.id = photo_id and p.uploaded_by = auth.uid()) and public.photo_child_ok(child_id))
  with check (exists (select 1 from public.photos p where p.id = photo_id and p.uploaded_by = auth.uid()) and public.photo_child_ok(child_id));

-- History: staff add their own entries; only managers read it.
drop policy if exists photo_events_add on public.photo_events;
create policy photo_events_add on public.photo_events for insert to authenticated
  with check (actor = auth.uid() and ((select public.can_manage_photos()) or (select public.photo_can('upload')) or (select public.photo_can('download'))));

-- ---- 5. Files ---------------------------------------------------------------------------------
drop policy if exists centre_photos_select on storage.objects;
drop policy if exists centre_photos_insert on storage.objects;
drop policy if exists centre_photos_delete on storage.objects;
-- Read: managers; the person who stored it; or a photo the login can see —
-- its full-size original only with "Download photos".
create policy centre_photos_select on storage.objects for select to authenticated using (
  bucket_id = 'centre-photos' and (
    (select public.can_manage_photos())
    or owner = auth.uid()
    or exists (select 1 from public.photos p where p.thumb_path = name or p.display_path = name)
    or ((select public.photo_can('download')) and exists (select 1 from public.photos p where p.original_path = name))));
create policy centre_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'centre-photos' and name like 'photos/%' and ((select public.can_manage_photos()) or (select public.photo_can('upload'))));
-- Delete: managers; or the uploader, only for files no photo uses yet (a failed or duplicate upload).
create policy centre_photos_delete on storage.objects for delete to authenticated using (
  bucket_id = 'centre-photos' and (
    (select public.can_manage_photos())
    or (owner = auth.uid() and not exists (select 1 from public.photos p where p.original_path = name or p.display_path = name or p.thumb_path = name))));

-- ---- 6. The feed (runs as the signed-in person, so the rules above apply) -------------------------
create or replace function public.moment_feed(p_before timestamptz default null, p_limit integer default 10, p_room uuid default null, p_activity uuid default null)
returns setof public.photo_posts
language sql
stable security invoker
set search_path to 'public'
as $$
  select p.* from public.photo_posts p
  where p.status = 'published'
    and (p_before is null or p.published_at < p_before)
    and (p_room is null or p.room_id = p_room)
    and (p_activity is null or p.activity_id = p_activity)
    and exists (select 1 from public.photos f where f.post_id = p.id and f.deleted_at is null)
  order by p.published_at desc, p.id desc
  limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;
revoke all on function public.moment_feed(timestamptz, integer, uuid, uuid) from public, anon;
grant execute on function public.moment_feed(timestamptz, integer, uuid, uuid) to authenticated;
