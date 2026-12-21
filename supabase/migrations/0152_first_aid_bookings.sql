-- 0152 First aid bookings (Staff → Qualifications → First aid).
--
-- Records first aid training that has already been arranged with the
-- provider (Earlydesk never contacts the provider). One booking can link to
-- one or two staff members; it shows once on the Calendar and on each linked
-- staff profile, and each person can be sent their own email.
--
-- A booking is a plan, never a certificate: nothing here touches
-- staff_documents, certificate expiry dates or compliance status.
--
-- Who can do what:
--   * Management logins (admin, manager) read bookings, attendees and email
--     links, and change bookings only through the functions below.
--   * Nobody can delete a booking or an attendee row: cancelling keeps the
--     booking (status 'cancelled'), removing someone keeps their row with a
--     removed date. History is kept.
--   * Signed-out visitors can run first_aid_calendar(token) and nothing else
--     here. It returns the course, provider, venue and times (never names or
--     notes) while that person is still on an active booking, so the "Add to
--     calendar" link in their email stops working once they're removed or
--     the booking is cancelled.
--
-- Safe to run twice.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table if not exists public.first_aid_bookings (
  id uuid primary key,
  provider text not null check (char_length(btrim(provider)) between 1 and 80),
  course_type text not null check (course_type in ('recertification', 'full')),
  course_date date not null,
  start_time time not null,
  end_time time not null,
  venue text not null check (char_length(btrim(venue)) between 1 and 160),
  note text check (note is null or char_length(note) <= 1000),
  status text not null default 'active' check (status in ('active', 'cancelled')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  cancelled_at timestamptz,
  cancelled_by uuid,
  constraint first_aid_bookings_times check (end_time > start_time)
);
create index if not exists first_aid_bookings_date on public.first_aid_bookings (course_date) where status = 'active';

create table if not exists public.first_aid_booking_attendees (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.first_aid_bookings (id),
  staff_id uuid not null references public.staff (id),
  -- The private part of this person's "Add to calendar" link.
  calendar_token text not null unique check (calendar_token ~ '^[0-9a-f]{64}$'),
  added_at timestamptz not null default now(),
  added_by uuid,
  removed_at timestamptz,
  removed_by uuid
);
create unique index if not exists first_aid_attendee_once on public.first_aid_booking_attendees (booking_id, staff_id) where removed_at is null;
create index if not exists first_aid_attendee_staff on public.first_aid_booking_attendees (staff_id) where removed_at is null;

-- Which email draft was prepared for whom, from which version of the booking.
create table if not exists public.first_aid_booking_emails (
  email_id uuid primary key references public.email_messages (id) on delete cascade,
  booking_id uuid not null references public.first_aid_bookings (id),
  staff_id uuid not null references public.staff (id),
  booking_version integer not null,
  created_at timestamptz not null default now()
);
create index if not exists first_aid_booking_emails_booking on public.first_aid_booking_emails (booking_id, staff_id);

-- ---------------------------------------------------------------------------
-- 2. Access: management reads; changes only through the functions.
-- ---------------------------------------------------------------------------
alter table public.first_aid_bookings enable row level security;
alter table public.first_aid_booking_attendees enable row level security;
alter table public.first_aid_booking_emails enable row level security;

revoke all on public.first_aid_bookings from anon, authenticated;
revoke all on public.first_aid_booking_attendees from anon, authenticated;
revoke all on public.first_aid_booking_emails from anon, authenticated;
grant select on public.first_aid_bookings to authenticated;
grant select on public.first_aid_booking_attendees to authenticated;
grant select, insert, update on public.first_aid_booking_emails to authenticated;

drop policy if exists first_aid_bookings_management_read on public.first_aid_bookings;
create policy first_aid_bookings_management_read on public.first_aid_bookings for select to authenticated using ((select public.is_management()));
drop policy if exists first_aid_attendees_management_read on public.first_aid_booking_attendees;
create policy first_aid_attendees_management_read on public.first_aid_booking_attendees for select to authenticated using ((select public.is_management()));
drop policy if exists first_aid_emails_management on public.first_aid_booking_emails;
create policy first_aid_emails_management on public.first_aid_booking_emails for all to authenticated
  using ((select public.is_management())) with check ((select public.is_management()));

-- History is kept: no deletes, ever (cancel or remove instead).
create or replace function public.first_aid_keep_forever()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  raise exception 'first_aid_record_is_permanent' using errcode = '42501';
end;
$function$;
drop trigger if exists trg_first_aid_bookings_keep on public.first_aid_bookings;
create trigger trg_first_aid_bookings_keep before delete on public.first_aid_bookings
  for each row execute function public.first_aid_keep_forever();
drop trigger if exists trg_first_aid_attendees_keep on public.first_aid_booking_attendees;
create trigger trg_first_aid_attendees_keep before delete on public.first_aid_booking_attendees
  for each row execute function public.first_aid_keep_forever();

-- ---------------------------------------------------------------------------
-- 3. Save (create or edit). p_id is chosen by the page before the first save,
--    so pressing Save twice, or a retry after a slow connection, can never
--    make a second booking. p_version null = creating; otherwise the version
--    on screen, and a booking changed elsewhere since is refused.
-- ---------------------------------------------------------------------------
create or replace function public.first_aid_booking_save(
  p_id uuid, p_version integer, p_provider text, p_course text, p_date date,
  p_start time, p_end time, p_venue text, p_note text, p_staff uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_row public.first_aid_bookings%rowtype;
  v_staff uuid[];
  v_provider text := btrim(coalesce(p_provider, ''));
  v_venue text := btrim(coalesce(p_venue, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_changed boolean := false;
  v_id uuid;
begin
  if not public.is_management() then raise exception 'first_aid_not_authorised' using errcode = '42501'; end if;
  if p_id is null then raise exception 'first_aid_bad_booking' using errcode = '22023'; end if;
  if char_length(v_provider) not between 1 and 80 then raise exception 'first_aid_need_provider' using errcode = '22023'; end if;
  if p_course is null or p_course not in ('recertification', 'full') then raise exception 'first_aid_need_course' using errcode = '22023'; end if;
  if p_date is null then raise exception 'first_aid_need_date' using errcode = '22023'; end if;
  if p_start is null or p_end is null or p_end <= p_start then raise exception 'first_aid_bad_times' using errcode = '22023'; end if;
  if char_length(v_venue) not between 1 and 160 then raise exception 'first_aid_need_venue' using errcode = '22023'; end if;
  if v_note is not null and char_length(v_note) > 1000 then raise exception 'first_aid_note_too_long' using errcode = '22023'; end if;

  select array_agg(distinct s) into v_staff from unnest(coalesce(p_staff, '{}'::uuid[])) s where s is not null;
  if v_staff is null or cardinality(v_staff) < 1 or cardinality(v_staff) > 2 then raise exception 'first_aid_need_staff' using errcode = '22023'; end if;
  if cardinality(v_staff) <> cardinality(array_remove(p_staff, null)) then raise exception 'first_aid_same_person' using errcode = '22023'; end if;
  if (select count(*) from public.staff st where st.id = any (v_staff) and st.status::text = 'active') <> cardinality(v_staff) then
    raise exception 'first_aid_staff_not_active' using errcode = '22023';
  end if;
  -- One person, one first aid course a day: a second active booking is almost always the same course entered twice.
  if exists (
    select 1 from public.first_aid_booking_attendees a join public.first_aid_bookings b on b.id = a.booking_id
    where a.removed_at is null and b.status = 'active' and b.id <> p_id and b.course_date = p_date and a.staff_id = any (v_staff)
  ) then raise exception 'first_aid_duplicate' using errcode = '23505'; end if;

  select * into v_row from public.first_aid_bookings where id = p_id for update;
  if not found then
    if p_version is not null then raise exception 'first_aid_changed_elsewhere' using errcode = '40001'; end if;
    insert into public.first_aid_bookings (id, provider, course_type, course_date, start_time, end_time, venue, note, created_by, updated_by)
    values (p_id, v_provider, p_course, p_date, p_start, p_end, v_venue, v_note, auth.uid(), auth.uid());
    insert into public.first_aid_booking_attendees (booking_id, staff_id, calendar_token, added_by)
    select p_id, s, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), auth.uid() from unnest(v_staff) s;
    return jsonb_build_object('id', p_id, 'version', 1, 'created', true);
  end if;

  if v_row.status <> 'active' then raise exception 'first_aid_cancelled' using errcode = '22023'; end if;
  -- A repeat of the create that already went through: the same booking, nothing new.
  if p_version is null then
    if v_row.provider = v_provider and v_row.course_type = p_course and v_row.course_date = p_date and v_row.start_time = p_start
       and v_row.end_time = p_end and v_row.venue = v_venue and v_row.note is not distinct from v_note
       and (select array_agg(a.staff_id order by a.staff_id) from public.first_aid_booking_attendees a where a.booking_id = p_id and a.removed_at is null)
           = (select array_agg(s order by s) from unnest(v_staff) s) then
      return jsonb_build_object('id', p_id, 'version', v_row.version, 'created', false);
    end if;
    raise exception 'first_aid_changed_elsewhere' using errcode = '40001';
  end if;
  if p_version <> v_row.version then raise exception 'first_aid_changed_elsewhere' using errcode = '40001'; end if;

  if v_row.provider <> v_provider or v_row.course_type <> p_course or v_row.course_date <> p_date or v_row.start_time <> p_start
     or v_row.end_time <> p_end or v_row.venue <> v_venue or v_row.note is distinct from v_note then
    update public.first_aid_bookings
       set provider = v_provider, course_type = p_course, course_date = p_date, start_time = p_start, end_time = p_end, venue = v_venue, note = v_note
     where id = p_id;
    v_changed := true;
  end if;
  -- Someone taken off: their link to the booking (and their calendar link) ends; the row is kept.
  update public.first_aid_booking_attendees set removed_at = now(), removed_by = auth.uid()
   where booking_id = p_id and removed_at is null and not (staff_id = any (v_staff));
  if found then v_changed := true; end if;
  for v_id in select s from unnest(v_staff) s
              where not exists (select 1 from public.first_aid_booking_attendees a where a.booking_id = p_id and a.staff_id = s and a.removed_at is null) loop
    insert into public.first_aid_booking_attendees (booking_id, staff_id, calendar_token, added_by)
    values (p_id, v_id, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), auth.uid());
    v_changed := true;
  end loop;
  if v_changed then
    update public.first_aid_bookings set version = version + 1, updated_at = now(), updated_by = auth.uid() where id = p_id returning version into v_row.version;
  end if;
  return jsonb_build_object('id', p_id, 'version', v_row.version, 'created', false);
end;
$function$;

-- ---------------------------------------------------------------------------
-- 4. Cancel. The booking is kept (status 'cancelled'); it leaves the
--    Calendar and the profiles, and every calendar link stops working.
--    Cancelling twice is harmless.
-- ---------------------------------------------------------------------------
create or replace function public.first_aid_booking_cancel(p_id uuid, p_version integer)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare v_row public.first_aid_bookings%rowtype;
begin
  if not public.is_management() then raise exception 'first_aid_not_authorised' using errcode = '42501'; end if;
  select * into v_row from public.first_aid_bookings where id = p_id for update;
  if not found then raise exception 'first_aid_bad_booking' using errcode = '22023'; end if;
  if v_row.status = 'cancelled' then return v_row.version; end if;
  if p_version is distinct from v_row.version then raise exception 'first_aid_changed_elsewhere' using errcode = '40001'; end if;
  update public.first_aid_bookings
     set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), version = version + 1, updated_at = now(), updated_by = auth.uid()
   where id = p_id returning version into v_row.version;
  return v_row.version;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 5. The "Add to calendar" link (signed-out). Only the course, provider,
--    venue, date and times of a booking this person is still on; nothing
--    when the link is unknown, removed or the booking is cancelled.
-- ---------------------------------------------------------------------------
create or replace function public.first_aid_calendar(p_token text)
returns jsonb
language sql
stable security definer
set search_path to ''
as $function$
  select jsonb_build_object(
    'id', b.id, 'version', b.version, 'provider', b.provider, 'course', b.course_type,
    'date', b.course_date, 'start', to_char(b.start_time, 'HH24:MI'), 'end', to_char(b.end_time, 'HH24:MI'),
    'venue', b.venue, 'updatedAt', b.updated_at
  )
  from public.first_aid_booking_attendees a
  join public.first_aid_bookings b on b.id = a.booking_id
  where p_token ~ '^[0-9a-f]{64}$' and a.calendar_token = p_token and a.removed_at is null and b.status = 'active'
  limit 1;
$function$;

revoke all on function public.first_aid_booking_save(uuid, integer, text, text, date, time, time, text, text, uuid[]) from public, anon;
revoke all on function public.first_aid_booking_cancel(uuid, integer) from public, anon;
revoke all on function public.first_aid_calendar(text) from public;
revoke all on function public.first_aid_keep_forever() from public, anon, authenticated;
grant execute on function public.first_aid_booking_save(uuid, integer, text, text, date, time, time, text, text, uuid[]) to authenticated;
grant execute on function public.first_aid_booking_cancel(uuid, integer) to authenticated;
grant execute on function public.first_aid_calendar(text) to anon, authenticated;
