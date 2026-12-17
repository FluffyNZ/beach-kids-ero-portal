-- 0137: Protected Police vet results.
-- Run after 0136.
--
-- Police vet results (and overseas police certificates) get their own
-- private file store and records, separate from staff documents:
--   * Store "police-vets": private, with no browser access at all. Only
--     Earlydesk's server reaches it, after checking for an admin login.
--   * police_vet_results: one row per result. Admin logins (can_safety_check)
--     can read them; changes only through the functions below.
--   * police_vet_access_log: every upload, move, view, download, correction
--     and destruction. Can't be edited or deleted.
--   * Kept while the person works here (decided 17 Dec 2026); Earlydesk lists
--     results of people who have left as due for destruction, and destroys
--     one only when an admin confirms it with a reason. A destroyed result
--     keeps its record (date, who, why) but no file.
--   * police_vet_staff_on_file(): for every management login, only whether
--     someone has a result on file, so required documents still count.
-- Nothing existing is changed. Moving the 7 existing Police Verification
-- uploads happens in Earlydesk, one at a time, when an admin presses Move.
-- Safe to run more than once.

insert into storage.buckets (id, name, public)
values ('police-vets', 'police-vets', false)
on conflict (id) do update set public = false;

create table if not exists public.police_vet_results (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete restrict,
  kind text not null default 'nz_police',
  country text,
  vet_date date,
  reference text,
  outcome text,
  received_on date,
  storage_path text unique,
  original_filename text,
  mime_type text,
  file_size_bytes bigint,
  moved_from_document_id uuid unique,
  uploaded_by uuid,
  uploaded_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  destroyed_at timestamptz,
  destroyed_by uuid,
  destruction_reason text,
  version integer not null default 1,
  constraint police_vet_results_kind check (kind in ('nz_police', 'overseas_certificate')),
  constraint police_vet_results_outcome check (outcome is null or outcome in ('no_information', 'information_released')),
  constraint police_vet_results_country check (kind = 'overseas_certificate' or country is null),
  constraint police_vet_results_path check (storage_path is null or storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|jpeg|png|heic|webp)$'),
  constraint police_vet_results_file_or_destroyed check (
    (destroyed_at is null and storage_path is not null)
    or (destroyed_at is not null and storage_path is null and length(btrim(coalesce(destruction_reason, ''))) > 0)
  )
);
create index if not exists police_vet_results_staff on public.police_vet_results (staff_id);

create table if not exists public.police_vet_access_log (
  id bigserial primary key,
  result_id uuid references public.police_vet_results(id) on delete restrict,
  staff_id uuid not null,
  action text not null,
  note text,
  actor uuid,
  at timestamptz not null default now(),
  constraint police_vet_access_log_action check (action in ('uploaded', 'moved', 'viewed', 'downloaded', 'corrected', 'destroyed'))
);
create index if not exists police_vet_access_log_staff on public.police_vet_access_log (staff_id, at desc);

-- Results are never deleted (destroying one removes its file and keeps the record);
-- once destroyed, a record doesn't change again. The log is never changed.
create or replace function public.police_vet_results_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'police_vet_result_is_kept'; end if;
  if old.destroyed_at is not null then raise exception 'police_vet_result_destroyed'; end if;
  if new.staff_id <> old.staff_id or new.kind <> old.kind or new.uploaded_at <> old.uploaded_at or coalesce(new.moved_from_document_id::text, '') <> coalesce(old.moved_from_document_id::text, '') then
    raise exception 'police_vet_result_fixed_fields';
  end if;
  return new;
end $$;
drop trigger if exists police_vet_results_guard on public.police_vet_results;
create trigger police_vet_results_guard before update or delete on public.police_vet_results for each row execute function public.police_vet_results_guard();

create or replace function public.police_vet_access_log_guard() returns trigger language plpgsql as $$
begin
  raise exception 'police_vet_log_is_kept';
end $$;
drop trigger if exists police_vet_access_log_guard on public.police_vet_access_log;
create trigger police_vet_access_log_guard before update or delete on public.police_vet_access_log for each row execute function public.police_vet_access_log_guard();

alter table public.police_vet_results enable row level security;
alter table public.police_vet_access_log enable row level security;
revoke all on public.police_vet_results, public.police_vet_access_log from anon, authenticated;
grant select on public.police_vet_results, public.police_vet_access_log to authenticated;
drop policy if exists police_vet_results_read on public.police_vet_results;
create policy police_vet_results_read on public.police_vet_results for select to authenticated using ((select public.can_safety_check()));
drop policy if exists police_vet_access_log_read on public.police_vet_access_log;
create policy police_vet_access_log_read on public.police_vet_access_log for select to authenticated using ((select public.can_safety_check()));

-- Add a result whose file Earlydesk's server has just put in the store.
create or replace function public.police_vet_add(
  p_staff_id uuid, p_kind text, p_country text, p_vet_date date, p_reference text, p_outcome text, p_received_on date,
  p_storage_path text, p_filename text, p_mime_type text, p_size bigint, p_moved_from uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.can_safety_check() then raise exception 'police_vet_not_authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.staff where id = p_staff_id) then raise exception 'police_vet_no_staff'; end if;
  if p_kind not in ('nz_police', 'overseas_certificate') then raise exception 'police_vet_bad_kind'; end if;
  if p_storage_path is null or split_part(p_storage_path, '/', 1) <> p_staff_id::text then raise exception 'police_vet_bad_path'; end if;
  if p_vet_date is not null and p_vet_date > public.nz_today() then raise exception 'police_vet_bad_date'; end if;
  if p_received_on is not null and p_received_on > public.nz_today() then raise exception 'police_vet_bad_date'; end if;
  insert into public.police_vet_results (staff_id, kind, country, vet_date, reference, outcome, received_on, storage_path, original_filename, mime_type, file_size_bytes, moved_from_document_id, uploaded_by, updated_by)
  values (p_staff_id, p_kind, case when p_kind = 'overseas_certificate' then nullif(left(btrim(coalesce(p_country, '')), 80), '') end, p_vet_date,
          nullif(left(btrim(coalesce(p_reference, '')), 80), ''), p_outcome, p_received_on, p_storage_path, left(coalesce(p_filename, 'Police vet result'), 200),
          left(coalesce(p_mime_type, ''), 100), p_size, p_moved_from, auth.uid(), auth.uid())
  returning id into v_id;
  insert into public.police_vet_access_log (result_id, staff_id, action, actor) values (v_id, p_staff_id, case when p_moved_from is null then 'uploaded' else 'moved' end, auth.uid());
  return v_id;
end $$;

-- Correct the details (not the file). expected_version stops two people overwriting each other.
create or replace function public.police_vet_correct(
  p_id uuid, p_vet_date date, p_reference text, p_outcome text, p_received_on date, p_country text, p_expected_version integer
) returns integer
language plpgsql security definer set search_path = public as $$
declare r public.police_vet_results;
begin
  if not public.can_safety_check() then raise exception 'police_vet_not_authorised' using errcode = '42501'; end if;
  select * into r from public.police_vet_results where id = p_id for update;
  if not found then raise exception 'police_vet_not_found'; end if;
  if r.destroyed_at is not null then raise exception 'police_vet_result_destroyed'; end if;
  if r.version <> p_expected_version then raise exception 'police_vet_changed_elsewhere'; end if;
  if (p_vet_date is not null and p_vet_date > public.nz_today()) or (p_received_on is not null and p_received_on > public.nz_today()) then raise exception 'police_vet_bad_date'; end if;
  update public.police_vet_results
     set vet_date = p_vet_date, reference = nullif(left(btrim(coalesce(p_reference, '')), 80), ''), outcome = p_outcome, received_on = p_received_on,
         country = case when r.kind = 'overseas_certificate' then nullif(left(btrim(coalesce(p_country, '')), 80), '') end,
         version = r.version + 1, updated_by = auth.uid(), updated_at = now()
   where id = p_id;
  insert into public.police_vet_access_log (result_id, staff_id, action, actor) values (p_id, r.staff_id, 'corrected', auth.uid());
  return r.version + 1;
end $$;

-- Record that a result has been destroyed. Earlydesk's server deletes the
-- file first; this keeps the record without it.
create or replace function public.police_vet_destroy(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.police_vet_results;
begin
  if not public.can_safety_check() then raise exception 'police_vet_not_authorised' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'police_vet_reason_required'; end if;
  select * into r from public.police_vet_results where id = p_id for update;
  if not found then raise exception 'police_vet_not_found'; end if;
  if r.destroyed_at is not null then raise exception 'police_vet_result_destroyed'; end if;
  update public.police_vet_results
     set storage_path = null, destroyed_at = now(), destroyed_by = auth.uid(), destruction_reason = left(btrim(p_reason), 500), version = r.version + 1, updated_by = auth.uid(), updated_at = now()
   where id = p_id;
  insert into public.police_vet_access_log (result_id, staff_id, action, note, actor) values (p_id, r.staff_id, 'destroyed', left(btrim(p_reason), 500), auth.uid());
end $$;

-- A view or download, recorded before Earlydesk hands over the short-lived link.
create or replace function public.police_vet_log_access(p_id uuid, p_action text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.police_vet_results;
begin
  if not public.can_safety_check() then raise exception 'police_vet_not_authorised' using errcode = '42501'; end if;
  if p_action not in ('viewed', 'downloaded') then raise exception 'police_vet_bad_action'; end if;
  select * into r from public.police_vet_results where id = p_id;
  if not found then raise exception 'police_vet_not_found'; end if;
  if r.destroyed_at is not null then raise exception 'police_vet_result_destroyed'; end if;
  insert into public.police_vet_access_log (result_id, staff_id, action, actor) values (p_id, r.staff_id, p_action, auth.uid());
end $$;

-- Which staff have a result on file: management logins only, and nothing about the result itself.
create or replace function public.police_vet_staff_on_file() returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct staff_id from public.police_vet_results
   where destroyed_at is null and kind = 'nz_police' and (select public.is_management());
$$;

revoke all on function public.police_vet_add(uuid, text, text, date, text, text, date, text, text, text, bigint, uuid) from public, anon;
revoke all on function public.police_vet_correct(uuid, date, text, text, date, text, integer) from public, anon;
revoke all on function public.police_vet_destroy(uuid, text) from public, anon;
revoke all on function public.police_vet_log_access(uuid, text) from public, anon;
revoke all on function public.police_vet_staff_on_file() from public, anon;
grant execute on function public.police_vet_add(uuid, text, text, date, text, text, date, text, text, text, bigint, uuid) to authenticated;
grant execute on function public.police_vet_correct(uuid, date, text, text, date, text, integer) to authenticated;
grant execute on function public.police_vet_destroy(uuid, text) to authenticated;
grant execute on function public.police_vet_log_access(uuid, text) to authenticated;
grant execute on function public.police_vet_staff_on_file() to authenticated;
