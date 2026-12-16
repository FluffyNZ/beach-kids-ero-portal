-- 0124: Photos (stage 2) — a child's photos at a glance.
--
-- Adds one read-only function, child_photo_facets(child), for the Photos tab
-- on a child's profile: how many photos they're tagged in, and the months,
-- rooms and albums those photos are in (for its filters). It runs as the
-- signed-in person (security invoker), so the photo rules from 0123 still
-- decide what it can see: admin logins only. Anyone else gets zero counts.
--
-- Nothing is stored or changed: no new tables, no new columns, no copies of
-- any photo. A child's photos stay linked to them by their tags when they
-- move rooms or leave (the room they were in when tagged is already kept on
-- the tag, 0123).
--
-- Run this AFTER 0123_photos.sql. Safe to run more than once.

create or replace function public.child_photo_facets(p_child uuid)
returns jsonb
language sql
stable security invoker
set search_path to 'public'
as $$
  with mine as (
    select p.id, p.taken_on
    from public.photo_children c
    join public.photos p on p.id = c.photo_id and p.deleted_at is null
    where c.child_id = p_child
  )
  select jsonb_build_object(
    'total', (select count(*) from mine),
    'months', coalesce((select jsonb_agg(jsonb_build_object('month', m, 'count', n) order by m desc) from (
      select to_char(taken_on, 'YYYY-MM') as m, count(*) as n from mine group by 1) x), '[]'::jsonb),
    'rooms', coalesce((select jsonb_agg(jsonb_build_object('room_id', room_id, 'count', n)) from (
      select r.room_id, count(*) as n from public.photo_rooms r join mine on mine.id = r.photo_id group by r.room_id) x), '[]'::jsonb),
    'centre_wide', (select count(*) from public.photos p join mine on mine.id = p.id where p.centre_wide),
    'albums', coalesce((select jsonb_agg(jsonb_build_object('album_id', album_id, 'count', n)) from (
      select a.album_id, count(*) as n from public.photo_album_items a join mine on mine.id = a.photo_id group by a.album_id) x), '[]'::jsonb)
  );
$$;
revoke all on function public.child_photo_facets(uuid) from public, anon;
grant execute on function public.child_photo_facets(uuid) to authenticated;
