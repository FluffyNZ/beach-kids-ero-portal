-- 0126: Photos (stage 4) — using gallery photos in emails, newsletters,
-- centre notices and marketing posts, and keeping a record of where each
-- photo has been used.
--
-- What this adds:
--   1. photo_uses (from 0123, unused until now) becomes the usage history:
--      what it was used in (email, newsletter, centre notice, marketing
--      post, and later learning stories and planning), its state (draft,
--      scheduled, sent, published, failed), who used it and when, the
--      audience, which permission it was checked against, and the children
--      identified in it at the time. A link back to the email or post, and
--      its subject or title, so affected content is easy to find if a
--      family later withdraws permission. "notice" is added as a kind.
--   2. sync_photo_uses(): the one way the app records uses. Drafts are
--      replaced each time (a photo taken out of a draft drops off); sent
--      and published uses are kept for good. Management logins and the
--      scheduled jobs only.
--   3. photo_gallery_facts(): for a marketing post or email that used a
--      gallery photo, whether that photo still exists and which children
--      are tagged in it NOW. Checked again just before anything is sent or
--      published, so a child tagged later, or a deleted photo, holds it
--      back. Returns no images, only ids.
--   4. pick_photos(): finding photos to choose (child, room, dates, album,
--      activity), optionally only those every tagged child has a recorded
--      "Yes" for (or that have no children in them). Runs as the signed-in
--      person, so photo access (0125) still applies.
--   5. marketing_post_media gains photo_id (the gallery photo it came from)
--      and people_confirmed_at/_by (someone confirmed every child who can
--      be identified has been accounted for).
--
-- Nothing is sent, published or changed by running this. Photos stay in
-- the private centre-photos bucket; only a resized copy of a chosen photo
-- goes into the email or marketing bucket, as uploads already do.
-- Safe to run more than once.

-- ---- 1. Usage history ----------------------------------------------------------------------
alter table public.photo_uses drop constraint if exists photo_uses_use_kind_check;
alter table public.photo_uses add constraint photo_uses_use_kind_check
  check (use_kind in ('learning_story', 'planning', 'newsletter', 'notice', 'email', 'marketing', 'child_profile', 'parent_app'));

alter table public.photo_uses
  add column if not exists status text not null default 'draft',
  add column if not exists permission_use text,
  add column if not exists ref_label text,
  add column if not exists ref_link text,
  add column if not exists audience text,
  add column if not exists child_ids uuid[] not null default '{}',
  add column if not exists own_child_id uuid,
  add column if not exists used_at timestamptz,
  add column if not exists used_by uuid references auth.users (id) on delete set null,
  add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'photo_uses_status_check') then
    alter table public.photo_uses add constraint photo_uses_status_check check (status in ('draft', 'scheduled', 'sent', 'published', 'failed'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'photo_uses_permission_use_check') then
    alter table public.photo_uses add constraint photo_uses_permission_use_check
      check (permission_use is null or permission_use in ('newsletter', 'notices', 'facebook', 'instagram', 'learning_stories', 'planning', 'internal', 'study'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'photo_uses_text_lengths') then
    alter table public.photo_uses add constraint photo_uses_text_lengths
      check (char_length(coalesce(ref_label, '')) <= 200 and char_length(coalesce(ref_link, '')) <= 300 and char_length(coalesce(audience, '')) <= 200);
  end if;
end $$;

create unique index if not exists photo_uses_one_per_ref on public.photo_uses (use_kind, ref_id, photo_id, coalesce(permission_use, ''));
create index if not exists photo_uses_children on public.photo_uses using gin (child_ids);
create index if not exists photo_uses_ref on public.photo_uses (use_kind, ref_id);

-- Records uses for one email or post. p_items: [{photo_id, permission_use,
-- status, child_ids, own_child_id}]. Unsent uses of this email or post
-- that aren't listed are removed; sent and published ones never are, and
-- keep the date and person they were first sent or published with.
create or replace function public.sync_photo_uses(
  p_kind text,
  p_ref uuid,
  p_label text,
  p_link text,
  p_audience text,
  p_items jsonb,
  p_actor uuid default null
) returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  service boolean := coalesce(auth.role(), '') = 'service_role';
  who uuid := case when coalesce(auth.role(), '') = 'service_role' then p_actor else auth.uid() end;
  it jsonb;
  st text;
  pu text;
  n integer := 0;
begin
  if not service and not (public.is_management() or public.can_manage_photos()) then
    raise exception 'Only management can record where photos are used' using errcode = '42501';
  end if;
  if p_kind not in ('learning_story', 'planning', 'newsletter', 'notice', 'email', 'marketing') then
    raise exception 'Unknown use %', p_kind;
  end if;
  if p_ref is null then
    raise exception 'A use needs the email or post it belongs to';
  end if;

  -- Unsent uses no longer in it.
  delete from public.photo_uses u
  where u.use_kind = p_kind and u.ref_id = p_ref and u.status not in ('sent', 'published')
    and not exists (
      select 1 from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x
      where (x ->> 'photo_id')::uuid = u.photo_id and coalesce(x ->> 'permission_use', '') = coalesce(u.permission_use, '')
    );

  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    st := coalesce(it ->> 'status', 'draft');
    pu := nullif(it ->> 'permission_use', '');
    if st not in ('draft', 'scheduled', 'sent', 'published', 'failed') then
      raise exception 'Unknown status %', st;
    end if;
    if not exists (select 1 from public.photos where id = (it ->> 'photo_id')::uuid) then
      continue;
    end if;
    update public.photo_uses u set
      status = case when u.status in ('sent', 'published') then u.status else st end,
      ref_label = left(p_label, 200),
      ref_link = left(p_link, 300),
      audience = case when u.status in ('sent', 'published') then u.audience else left(p_audience, 200) end,
      child_ids = case when u.status in ('sent', 'published') then u.child_ids else coalesce(array(select jsonb_array_elements_text(it -> 'child_ids'))::uuid[], '{}') end,
      own_child_id = case when u.status in ('sent', 'published') then u.own_child_id else nullif(it ->> 'own_child_id', '')::uuid end,
      used_at = case when u.status in ('sent', 'published') then u.used_at when st in ('sent', 'published') then now() else null end,
      used_by = case when u.status in ('sent', 'published') then u.used_by when st in ('sent', 'published') then who else null end,
      updated_at = now()
    where u.use_kind = p_kind and u.ref_id = p_ref and u.photo_id = (it ->> 'photo_id')::uuid and coalesce(u.permission_use, '') = coalesce(pu, '');
    if not found then
      insert into public.photo_uses (photo_id, use_kind, ref_id, status, permission_use, ref_label, ref_link, audience, child_ids, own_child_id, used_at, used_by, created_by)
      values ((it ->> 'photo_id')::uuid, p_kind, p_ref, st, pu, left(p_label, 200), left(p_link, 300), left(p_audience, 200),
              coalesce(array(select jsonb_array_elements_text(it -> 'child_ids'))::uuid[], '{}'),
              nullif(it ->> 'own_child_id', '')::uuid,
              case when st in ('sent', 'published') then now() end,
              case when st in ('sent', 'published') then who end,
              who);
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.sync_photo_uses(text, uuid, text, text, text, jsonb, uuid) from public, anon;
grant execute on function public.sync_photo_uses(text, uuid, text, text, text, jsonb, uuid) to authenticated, service_role;

-- ---- 2. What a gallery photo is now (for checks just before sending) -------------------------
create or replace function public.photo_gallery_facts(p_ids uuid[])
returns table (photo_id uuid, deleted boolean, no_children boolean, child_ids uuid[])
language sql
stable
security definer
set search_path to 'public'
as $$
  select p.id, p.deleted_at is not null, p.no_children,
         coalesce((select array_agg(c.child_id order by c.child_id) from public.photo_children c where c.photo_id = p.id), '{}')
  from public.photos p
  where p.id = any (coalesce(p_ids, '{}'))
    and (coalesce(auth.role(), '') = 'service_role' or public.is_management() or public.can_manage_photos());
$$;
revoke all on function public.photo_gallery_facts(uuid[]) from public, anon;
grant execute on function public.photo_gallery_facts(uuid[]) to authenticated, service_role;

-- ---- 3. Finding photos to choose -----------------------------------------------------------
-- The latest recorded decision for one child and purpose is a "Yes".
create or replace function public.photo_child_granted(p_child uuid, p_purpose text)
returns boolean
language sql
stable
security invoker
set search_path to 'public'
as $$
  select coalesce((select e.decision = 'granted' from public.child_permission_events e
                   where e.child_id = p_child and e.purpose = p_purpose
                   order by e.seq desc limit 1), false);
$$;
revoke all on function public.photo_child_granted(uuid, text) from public, anon;
grant execute on function public.photo_child_granted(uuid, text) to authenticated;

-- p_purposes: each a permission purpose (image_newsletter…) every tagged
-- child must have a Yes for, or 'no_children' (only photos marked as having
-- no children in them). p_own_child is left out of the check (a child's
-- own photos going to their own family). Untagged photos never qualify.
create or replace function public.pick_photos(
  p_child uuid default null,
  p_room uuid default null,
  p_from date default null,
  p_to date default null,
  p_album uuid default null,
  p_activity text default null,
  p_purposes text[] default null,
  p_own_child uuid default null,
  p_before_taken timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 48
) returns setof public.photos
language sql
stable
security invoker
set search_path to 'public'
as $$
  select p.* from public.photos p
  where p.deleted_at is null
    and p.kind = 'image'
    and (p_child is null or exists (select 1 from public.photo_children c where c.photo_id = p.id and c.child_id = p_child))
    and (p_room is null or exists (select 1 from public.photo_rooms r where r.photo_id = p.id and r.room_id = p_room))
    and (p_from is null or p.taken_on >= p_from)
    and (p_to is null or p.taken_on <= p_to)
    and (p_album is null or exists (select 1 from public.photo_album_items a where a.photo_id = p.id and a.album_id = p_album))
    and (p_activity is null or lower(btrim(p.activity_title)) = lower(btrim(p_activity)))
    and (coalesce(cardinality(p_purposes), 0) = 0 or (
      case
        when exists (select 1 from public.photo_children c where c.photo_id = p.id) then
          not ('no_children' = any (p_purposes))
          and not exists (
            select 1 from public.photo_children c, unnest(p_purposes) as want(purpose)
            where c.photo_id = p.id and c.child_id is distinct from p_own_child
              and not public.photo_child_granted(c.child_id, want.purpose))
        else p.no_children
      end))
    and (p_before_taken is null or (p.taken_at, p.id) < (p_before_taken, p_before_id))
  order by p.taken_at desc, p.id desc
  limit least(greatest(coalesce(p_limit, 48), 1), 120);
$$;
revoke all on function public.pick_photos(uuid, uuid, date, date, uuid, text, text[], uuid, timestamptz, uuid, integer) from public, anon;
grant execute on function public.pick_photos(uuid, uuid, date, date, uuid, text, text[], uuid, timestamptz, uuid, integer) to authenticated;

-- ---- 4. Marketing: which gallery photo, and "everyone accounted for" ------------------------
alter table public.marketing_post_media
  add column if not exists photo_id uuid references public.photos (id) on delete set null,
  add column if not exists people_confirmed_at timestamptz,
  add column if not exists people_confirmed_by uuid references auth.users (id) on delete set null;
create index if not exists marketing_post_media_photo on public.marketing_post_media (photo_id) where photo_id is not null;
