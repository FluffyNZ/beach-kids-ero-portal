-- 0149: Today's settling visits for teachers (My day).
-- Run after 0146.
--
-- Teachers can't read the Settling-in Plan tables (managers and admins
-- only). This one function lets any active staff login see TODAY's visits
-- only, with just what's needed on the floor:
--   the child's first name, room, planned times, status, the note for the
--   family (e.g. "Parent staying") and the note for teachers.
-- Not returned: other days, internal notes, whether visits are free,
-- what was emailed to the family, or anything about fees.
-- Cancelled, moved and not-attended visits aren't listed.
-- Read-only. Nothing existing is changed. Safe to run twice.

create or replace function public.settling_visits_today()
returns table (child_id uuid, first_name text, room_id uuid, start_time time, end_time time, status text, parent_note text, teacher_note text)
language sql stable security definer set search_path = '' as $$
  select v.child_id,
         split_part(btrim(coalesce(nullif(btrim(c.preferred_name), ''), c.full_name)), ' ', 1),
         c.room_id, v.start_time, v.end_time, v.status, v.parent_note, v.teacher_note
    from public.child_settling_visits v
    join public.children c on c.id = v.child_id
   where public.is_staff_login()
     and v.visit_date = public.nz_today()
     and v.status in ('planned', 'confirmed', 'attended')
     and c.status <> 'left'
   order by v.start_time nulls last, 2;
$$;

revoke all on function public.settling_visits_today() from public, anon;
grant execute on function public.settling_visits_today() to authenticated;
