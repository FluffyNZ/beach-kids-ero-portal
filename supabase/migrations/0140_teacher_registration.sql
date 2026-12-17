-- 0140: Teaching Council registration, practising certificates and teaching qualifications.
-- Run after 0139.
--
-- Structured records instead of lines in Qualifications notes (decided 17 Dec 2026):
--   * teacher_registrations: one per staff member. Registered name (kept apart
--     from their everyday name), registration number (unique across staff),
--     registration status, notes.
--   * practising_certificates: every certificate held. Recording a renewal adds
--     a new row and marks the previous one superseded; nothing is deleted. A row
--     entered in error is marked removed with a reason (and the one it replaced
--     becomes current again).
--   * teacher_register_checks: each time someone checked the Teaching Council
--     register: what they saw, the registration number on the entry, the result.
--     A certificate counts as verified only when a check that matches was
--     recorded against its current version. Checks are never changed.
--   * teaching_qualifications: as many as someone holds; adding one never
--     replaces another.
-- Management logins (is_management) can read everything; changes only through
-- the functions below, which record who and when. Moving details out of the
-- existing notes is done in Earlydesk with teacher_registration_move, one
-- person at a time, and never marks anything verified. Existing notes,
-- documents and staff_qualifications are not changed.
-- Safe to run more than once.

-- 1. Tables --------------------------------------------------------------------

create table if not exists public.teacher_registrations (
  staff_id uuid primary key references public.staff(id) on delete restrict,
  registered_name text check (registered_name is null or length(registered_name) between 1 and 160),
  registration_number text check (registration_number is null or registration_number ~ '^[0-9]{3,10}$'),
  registration_status text not null default 'not_recorded'
    check (registration_status in ('registered', 'not_registered', 'not_recorded', 'other')),
  status_note text check (status_note is null or length(status_note) <= 300),
  notes text check (notes is null or length(notes) <= 2000),
  source text not null default 'entered' check (source in ('entered', 'moved')),
  source_note text check (source_note is null or length(source_note) <= 300),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint teacher_registrations_other_note check (registration_status <> 'other' or status_note is not null)
);
create unique index if not exists teacher_registrations_number on public.teacher_registrations (registration_number) where registration_number is not null;

create table if not exists public.practising_certificates (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete restrict,
  category text not null check (category in ('tomua', 'tuturu', 'pumau', 'lat', 'other', 'not_held')),
  category_other text check (category_other is null or length(category_other) between 1 and 120),
  issued_on date,
  expires_on date,
  annotations text check (annotations is null or length(annotations) <= 1000),
  document_id uuid references public.staff_documents(id) on delete set null,
  source text not null default 'entered' check (source in ('entered', 'moved', 'renewal')),
  source_note text check (source_note is null or length(source_note) <= 300),
  supersedes_id uuid references public.practising_certificates(id) on delete restrict,
  superseded_at timestamptz,
  removed_at timestamptz,
  removed_by uuid,
  removed_reason text check (removed_reason is null or length(removed_reason) <= 300),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint practising_certificates_dates check (issued_on is null or expires_on is null or expires_on > issued_on),
  constraint practising_certificates_other check (category <> 'other' or category_other is not null),
  constraint practising_certificates_not_held check (category <> 'not_held' or (issued_on is null and expires_on is null)),
  constraint practising_certificates_removed check ((removed_at is null) = (removed_reason is null))
);
create index if not exists practising_certificates_staff on public.practising_certificates (staff_id, created_at desc);
-- Only one current certificate per person.
create unique index if not exists practising_certificates_one_current on public.practising_certificates (staff_id)
  where superseded_at is null and removed_at is null;

create table if not exists public.teacher_register_checks (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete restrict,
  certificate_id uuid references public.practising_certificates(id) on delete restrict,
  certificate_version integer,
  checked_on date not null,
  checked_by uuid,
  checked_by_name text not null check (length(checked_by_name) between 1 and 120),
  registration_number_seen text check (registration_number_seen is null or registration_number_seen ~ '^[0-9]{3,10}$'),
  category_seen text check (category_seen is null or category_seen in ('tomua', 'tuturu', 'pumau', 'lat', 'other', 'not_held')),
  expires_seen date,
  annotations_seen text check (annotations_seen is null or length(annotations_seen) <= 1000),
  result text not null check (result in ('matches', 'differs', 'not_found')),
  note text check (note is null or length(note) <= 1000),
  created_at timestamptz not null default now(),
  constraint teacher_register_checks_number check (result = 'not_found' or registration_number_seen is not null)
);
create index if not exists teacher_register_checks_staff on public.teacher_register_checks (staff_id, created_at desc);

create table if not exists public.teaching_qualifications (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete restrict,
  title text not null check (length(title) between 1 and 200),
  nzqf_level smallint check (nzqf_level is null or nzqf_level between 1 and 10),
  qualification_type text check (qualification_type is null or qualification_type in ('certificate', 'diploma', 'degree', 'graduate_diploma', 'postgraduate', 'other')),
  institution text check (institution is null or length(institution) <= 200),
  country text check (country is null or length(country) <= 80),
  completed_on date,
  sector text check (sector is null or sector in ('ece', 'primary', 'ece_primary', 'secondary', 'other')),
  nzqa_assessment text check (nzqa_assessment is null or nzqa_assessment in ('not_needed', 'needed', 'in_progress', 'assessed')),
  nzqa_reference text check (nzqa_reference is null or length(nzqa_reference) <= 80),
  recognition text not null default 'not_checked'
    check (recognition in ('recognised_ece', 'recognised_other', 'awaiting', 'not_recognised', 'not_checked')),
  document_id uuid references public.staff_documents(id) on delete set null,
  notes text check (notes is null or length(notes) <= 1000),
  removed_at timestamptz,
  removed_by uuid,
  removed_reason text check (removed_reason is null or length(removed_reason) <= 300),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint teaching_qualifications_removed check ((removed_at is null) = (removed_reason is null))
);
create index if not exists teaching_qualifications_staff on public.teaching_qualifications (staff_id);

-- 2. Kept, not deleted ------------------------------------------------------------

create or replace function public.teacher_records_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'teacher_record_is_kept'; end if;
  if tg_table_name = 'teacher_register_checks' then raise exception 'teacher_record_is_kept'; end if;
  return new;
end $$;

-- A superseded certificate is history: only putting it back as current (when
-- the one that replaced it is removed) is allowed. Removed rows don't change.
create or replace function public.practising_certificates_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'teacher_record_is_kept'; end if;
  if new.staff_id <> old.staff_id or old.removed_at is not null then raise exception 'teacher_record_is_kept'; end if;
  if old.superseded_at is not null then
    if not (new.superseded_at is null and new.removed_at is null
            and new.category is not distinct from old.category and new.category_other is not distinct from old.category_other
            and new.expires_on is not distinct from old.expires_on and new.issued_on is not distinct from old.issued_on
            and new.annotations is not distinct from old.annotations and new.document_id is not distinct from old.document_id) then
      raise exception 'teacher_record_is_kept';
    end if;
  end if;
  return new;
end $$;

create or replace function public.teaching_qualifications_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'teacher_record_is_kept'; end if;
  if new.staff_id <> old.staff_id or old.removed_at is not null then raise exception 'teacher_record_is_kept'; end if;
  return new;
end $$;
drop trigger if exists teacher_registrations_keep on public.teacher_registrations;
create trigger teacher_registrations_keep before delete on public.teacher_registrations for each row execute function public.teacher_records_guard();
drop trigger if exists practising_certificates_keep on public.practising_certificates;
create trigger practising_certificates_keep before update or delete on public.practising_certificates for each row execute function public.practising_certificates_guard();
drop trigger if exists teacher_register_checks_keep on public.teacher_register_checks;
create trigger teacher_register_checks_keep before update or delete on public.teacher_register_checks for each row execute function public.teacher_records_guard();
drop trigger if exists teaching_qualifications_keep on public.teaching_qualifications;
create trigger teaching_qualifications_keep before update or delete on public.teaching_qualifications for each row execute function public.teaching_qualifications_guard();

-- 3. Who can see ---------------------------------------------------------------------

alter table public.teacher_registrations enable row level security;
alter table public.practising_certificates enable row level security;
alter table public.teacher_register_checks enable row level security;
alter table public.teaching_qualifications enable row level security;
revoke all on public.teacher_registrations, public.practising_certificates, public.teacher_register_checks, public.teaching_qualifications from anon, authenticated;
grant select on public.teacher_registrations, public.practising_certificates, public.teacher_register_checks, public.teaching_qualifications to authenticated;
drop policy if exists teacher_registrations_read on public.teacher_registrations;
create policy teacher_registrations_read on public.teacher_registrations for select to authenticated using ((select public.is_management()));
drop policy if exists practising_certificates_read on public.practising_certificates;
create policy practising_certificates_read on public.practising_certificates for select to authenticated using ((select public.is_management()));
drop policy if exists teacher_register_checks_read on public.teacher_register_checks;
create policy teacher_register_checks_read on public.teacher_register_checks for select to authenticated using ((select public.is_management()));
drop policy if exists teaching_qualifications_read on public.teaching_qualifications;
create policy teaching_qualifications_read on public.teaching_qualifications for select to authenticated using ((select public.is_management()));

-- 4. Changes -------------------------------------------------------------------------

create or replace function public.teacher_doc_ok(p_staff_id uuid, p_document_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_document_id is null or exists (select 1 from public.staff_documents where id = p_document_id and staff_id = p_staff_id);
$$;

-- Registration: create or update. p_expected_version stops two people overwriting each other.
create or replace function public.teacher_registration_save(
  p_staff_id uuid, p_registered_name text, p_registration_number text, p_status text, p_status_note text, p_notes text, p_expected_version integer
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  r public.teacher_registrations;
  v_number text := nullif(regexp_replace(coalesce(p_registration_number, ''), '\s', '', 'g'), '');
begin
  if not public.is_management() then raise exception 'teacher_not_authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.staff where id = p_staff_id) then raise exception 'teacher_no_staff'; end if;
  if v_number is not null and v_number !~ '^[0-9]{3,10}$' then raise exception 'teacher_bad_number'; end if;
  if v_number is not null and exists (select 1 from public.teacher_registrations where registration_number = v_number and staff_id <> p_staff_id) then raise exception 'teacher_number_in_use'; end if;
  if p_status not in ('registered', 'not_registered', 'not_recorded', 'other') then raise exception 'teacher_bad_status'; end if;
  if p_status = 'other' and nullif(btrim(coalesce(p_status_note, '')), '') is null then raise exception 'teacher_status_note_required'; end if;
  select * into r from public.teacher_registrations where staff_id = p_staff_id for update;
  if not found then
    insert into public.teacher_registrations (staff_id, registered_name, registration_number, registration_status, status_note, notes, created_by, updated_by)
    values (p_staff_id, nullif(left(btrim(coalesce(p_registered_name, '')), 160), ''), v_number, p_status,
            nullif(left(btrim(coalesce(p_status_note, '')), 300), ''), nullif(left(btrim(coalesce(p_notes, '')), 2000), ''), auth.uid(), auth.uid());
    return 1;
  end if;
  if p_expected_version is not null and r.version <> p_expected_version then raise exception 'teacher_changed_elsewhere'; end if;
  update public.teacher_registrations
     set registered_name = nullif(left(btrim(coalesce(p_registered_name, '')), 160), ''), registration_number = v_number, registration_status = p_status,
         status_note = nullif(left(btrim(coalesce(p_status_note, '')), 300), ''), notes = nullif(left(btrim(coalesce(p_notes, '')), 2000), ''),
         version = r.version + 1, updated_at = now(), updated_by = auth.uid()
   where staff_id = p_staff_id;
  return r.version + 1;
end $$;

create or replace function public.teacher_certificate_check_fields(p_category text, p_other text, p_issued date, p_expires date) returns void
language plpgsql immutable as $$
begin
  if p_category not in ('tomua', 'tuturu', 'pumau', 'lat', 'other', 'not_held') then raise exception 'teacher_bad_category'; end if;
  if p_category = 'other' and nullif(btrim(coalesce(p_other, '')), '') is null then raise exception 'teacher_category_other_required'; end if;
  if p_category = 'not_held' and (p_issued is not null or p_expires is not null) then raise exception 'teacher_not_held_dates'; end if;
  if p_issued is not null and p_expires is not null and p_expires <= p_issued then raise exception 'teacher_bad_dates'; end if;
  if p_issued is not null and p_issued < date '1980-01-01' then raise exception 'teacher_bad_dates'; end if;
end $$;

-- The current certificate: add one when there is none, or correct the current one.
create or replace function public.teacher_certificate_save(
  p_staff_id uuid, p_certificate_id uuid, p_category text, p_category_other text, p_issued_on date, p_expires_on date,
  p_annotations text, p_document_id uuid, p_expected_version integer
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c public.practising_certificates;
  v_id uuid;
begin
  if not public.is_management() then raise exception 'teacher_not_authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.staff where id = p_staff_id) then raise exception 'teacher_no_staff'; end if;
  perform public.teacher_certificate_check_fields(p_category, p_category_other, p_issued_on, p_expires_on);
  if not public.teacher_doc_ok(p_staff_id, p_document_id) then raise exception 'teacher_bad_document'; end if;
  if p_certificate_id is null then
    if exists (select 1 from public.practising_certificates where staff_id = p_staff_id and superseded_at is null and removed_at is null) then raise exception 'teacher_certificate_exists'; end if;
    insert into public.practising_certificates (staff_id, category, category_other, issued_on, expires_on, annotations, document_id, created_by, updated_by)
    values (p_staff_id, p_category, case when p_category = 'other' then left(btrim(p_category_other), 120) end, p_issued_on, p_expires_on,
            nullif(left(btrim(coalesce(p_annotations, '')), 1000), ''), p_document_id, auth.uid(), auth.uid())
    returning id into v_id;
    return v_id;
  end if;
  select * into c from public.practising_certificates where id = p_certificate_id and staff_id = p_staff_id for update;
  if not found or c.superseded_at is not null or c.removed_at is not null then raise exception 'teacher_certificate_not_current'; end if;
  if p_expected_version is not null and c.version <> p_expected_version then raise exception 'teacher_changed_elsewhere'; end if;
  update public.practising_certificates
     set category = p_category, category_other = case when p_category = 'other' then left(btrim(p_category_other), 120) end,
         issued_on = p_issued_on, expires_on = p_expires_on, annotations = nullif(left(btrim(coalesce(p_annotations, '')), 1000), ''),
         document_id = p_document_id, version = c.version + 1, updated_at = now(), updated_by = auth.uid()
   where id = c.id;
  return c.id;
end $$;

-- Record renewal: the new certificate becomes current; the previous one is kept as history.
create or replace function public.teacher_certificate_renew(
  p_staff_id uuid, p_category text, p_category_other text, p_issued_on date, p_expires_on date, p_annotations text, p_document_id uuid
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c public.practising_certificates;
  v_id uuid;
begin
  if not public.is_management() then raise exception 'teacher_not_authorised' using errcode = '42501'; end if;
  perform public.teacher_certificate_check_fields(p_category, p_category_other, p_issued_on, p_expires_on);
  if p_category = 'not_held' or p_expires_on is null then raise exception 'teacher_renewal_needs_expiry'; end if;
  if not public.teacher_doc_ok(p_staff_id, p_document_id) then raise exception 'teacher_bad_document'; end if;
  select * into c from public.practising_certificates where staff_id = p_staff_id and superseded_at is null and removed_at is null for update;
  if not found then raise exception 'teacher_no_current_certificate'; end if;
  if c.expires_on is not null and p_expires_on <= c.expires_on then raise exception 'teacher_renewal_not_later'; end if;
  update public.practising_certificates set superseded_at = now(), updated_at = now(), updated_by = auth.uid() where id = c.id;
  insert into public.practising_certificates (staff_id, category, category_other, issued_on, expires_on, annotations, document_id, source, supersedes_id, created_by, updated_by)
  values (p_staff_id, p_category, case when p_category = 'other' then left(btrim(p_category_other), 120) end, p_issued_on, p_expires_on,
          nullif(left(btrim(coalesce(p_annotations, '')), 1000), ''), p_document_id, 'renewal', c.id, auth.uid(), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Entered in error: marked removed with a reason, kept. If it replaced another, that one is current again.
create or replace function public.teacher_certificate_remove(p_certificate_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  c public.practising_certificates;
begin
  if not public.is_management() then raise exception 'teacher_not_authorised' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'teacher_reason_required'; end if;
  select * into c from public.practising_certificates where id = p_certificate_id for update;
  if not found or c.superseded_at is not null or c.removed_at is not null then raise exception 'teacher_certificate_not_current'; end if;
  update public.practising_certificates set removed_at = now(), removed_by = auth.uid(), removed_reason = left(btrim(p_reason), 300), updated_at = now(), updated_by = auth.uid() where id = c.id;
  if c.supersedes_id is not null then
    update public.practising_certificates set superseded_at = null, updated_at = now(), updated_by = auth.uid() where id = c.supersedes_id;
  end if;
end $$;

-- A register check. The registration number seen on the register entry must be
-- this person's; with none on file it's saved to their registration (and must
-- not belong to anyone else). The result is worked out here, never chosen.
-- p_update_profile: when what was seen differs, make the current certificate
-- match it first (a later expiry is recorded as a renewal), so the check matches.
create or replace function public.teacher_register_check(
  p_staff_id uuid, p_checked_on date, p_found boolean, p_number_seen text, p_category_seen text, p_category_other_seen text,
  p_expires_seen date, p_annotations_seen text, p_note text, p_update_profile boolean, p_checked_by_name text
) returns text
language plpgsql security definer set search_path = public as $$
declare
  r public.teacher_registrations;
  c public.practising_certificates;
  v_number text := nullif(regexp_replace(coalesce(p_number_seen, ''), '\s', '', 'g'), '');
  v_name text := nullif(btrim(coalesce(p_checked_by_name, '')), '');
  v_result text;
  v_cert uuid;
  v_has_reg boolean;
begin
  if not public.is_management() then raise exception 'teacher_not_authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.staff where id = p_staff_id) then raise exception 'teacher_no_staff'; end if;
  if p_checked_on is null or p_checked_on > public.nz_today() or p_checked_on < date '2015-01-01' then raise exception 'teacher_bad_check_date'; end if;
  if v_name is null then raise exception 'teacher_name_required'; end if;
  if not coalesce(p_found, false) then
    select * into c from public.practising_certificates where staff_id = p_staff_id and superseded_at is null and removed_at is null;
    insert into public.teacher_register_checks (staff_id, certificate_id, certificate_version, checked_on, checked_by, checked_by_name, result, note)
    values (p_staff_id, c.id, c.version, p_checked_on, auth.uid(), left(v_name, 120), 'not_found', nullif(left(btrim(coalesce(p_note, '')), 1000), ''));
    return 'not_found';
  end if;
  if v_number is null or v_number !~ '^[0-9]{3,10}$' then raise exception 'teacher_number_seen_required'; end if;
  if p_category_seen is null or p_category_seen not in ('tomua', 'tuturu', 'pumau', 'lat', 'other', 'not_held') then raise exception 'teacher_bad_category'; end if;
  select * into r from public.teacher_registrations where staff_id = p_staff_id for update;
  v_has_reg := found;
  if v_has_reg and r.registration_number is not null and r.registration_number <> v_number then raise exception 'teacher_number_mismatch'; end if;
  if (not v_has_reg or r.registration_number is null) then
    if exists (select 1 from public.teacher_registrations where registration_number = v_number and staff_id <> p_staff_id) then raise exception 'teacher_number_in_use'; end if;
    if not v_has_reg then
      insert into public.teacher_registrations (staff_id, registration_number, registration_status, created_by, updated_by)
      values (p_staff_id, v_number, 'registered', auth.uid(), auth.uid());
    else
      update public.teacher_registrations set registration_number = v_number,
             registration_status = case when registration_status = 'not_recorded' then 'registered' else registration_status end,
             version = r.version + 1, updated_at = now(), updated_by = auth.uid()
       where staff_id = p_staff_id;
    end if;
  end if;
  select * into c from public.practising_certificates where staff_id = p_staff_id and superseded_at is null and removed_at is null for update;
  v_result := case when found and c.category = p_category_seen and c.expires_on is not distinct from p_expires_seen
                         and (c.category <> 'other' or lower(btrim(coalesce(c.category_other, ''))) = lower(btrim(coalesce(p_category_other_seen, ''))))
                   then 'matches' else 'differs' end;
  if v_result = 'differs' and coalesce(p_update_profile, false) then
    if c.id is null then
      v_cert := public.teacher_certificate_save(p_staff_id, null, p_category_seen, p_category_other_seen, null, p_expires_seen, p_annotations_seen, null, null);
    elsif p_expires_seen is not null and (c.expires_on is null or p_expires_seen > c.expires_on) and p_category_seen <> 'not_held' then
      v_cert := public.teacher_certificate_renew(p_staff_id, p_category_seen, p_category_other_seen, null, p_expires_seen, coalesce(p_annotations_seen, c.annotations), null);
    else
      v_cert := public.teacher_certificate_save(p_staff_id, c.id, p_category_seen, p_category_other_seen,
                  case when p_category_seen = 'not_held' then null else c.issued_on end, p_expires_seen, coalesce(p_annotations_seen, c.annotations),
                  c.document_id, c.version);
    end if;
    select * into c from public.practising_certificates where id = v_cert;
    v_result := 'matches';
  end if;
  insert into public.teacher_register_checks (staff_id, certificate_id, certificate_version, checked_on, checked_by, checked_by_name,
         registration_number_seen, category_seen, expires_seen, annotations_seen, result, note)
  values (p_staff_id, c.id, c.version, p_checked_on, auth.uid(), left(v_name, 120), v_number, p_category_seen, p_expires_seen,
          nullif(left(btrim(coalesce(p_annotations_seen, '')), 1000), ''), v_result, nullif(left(btrim(coalesce(p_note, '')), 1000), ''));
  return v_result;
end $$;

-- Teaching qualifications: add (p_id null) or correct.
create or replace function public.teaching_qualification_save(
  p_staff_id uuid, p_id uuid, p_title text, p_nzqf_level integer, p_type text, p_institution text, p_country text, p_completed_on date,
  p_sector text, p_nzqa_assessment text, p_nzqa_reference text, p_recognition text, p_document_id uuid, p_notes text, p_expected_version integer
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  q public.teaching_qualifications;
  v_id uuid;
  v_title text := nullif(left(btrim(coalesce(p_title, '')), 200), '');
begin
  if not public.is_management() then raise exception 'teacher_not_authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.staff where id = p_staff_id) then raise exception 'teacher_no_staff'; end if;
  if v_title is null then raise exception 'teacher_title_required'; end if;
  if p_completed_on is not null and (p_completed_on > public.nz_today() or p_completed_on < date '1950-01-01') then raise exception 'teacher_bad_dates'; end if;
  if not public.teacher_doc_ok(p_staff_id, p_document_id) then raise exception 'teacher_bad_document'; end if;
  if p_id is null then
    insert into public.teaching_qualifications (staff_id, title, nzqf_level, qualification_type, institution, country, completed_on, sector, nzqa_assessment, nzqa_reference, recognition, document_id, notes, created_by, updated_by)
    values (p_staff_id, v_title, p_nzqf_level, p_type, nullif(left(btrim(coalesce(p_institution, '')), 200), ''), nullif(left(btrim(coalesce(p_country, '')), 80), ''),
            p_completed_on, p_sector, p_nzqa_assessment, nullif(left(btrim(coalesce(p_nzqa_reference, '')), 80), ''), coalesce(p_recognition, 'not_checked'),
            p_document_id, nullif(left(btrim(coalesce(p_notes, '')), 1000), ''), auth.uid(), auth.uid())
    returning id into v_id;
    return v_id;
  end if;
  select * into q from public.teaching_qualifications where id = p_id and staff_id = p_staff_id for update;
  if not found or q.removed_at is not null then raise exception 'teacher_qualification_not_found'; end if;
  if p_expected_version is not null and q.version <> p_expected_version then raise exception 'teacher_changed_elsewhere'; end if;
  update public.teaching_qualifications
     set title = v_title, nzqf_level = p_nzqf_level, qualification_type = p_type, institution = nullif(left(btrim(coalesce(p_institution, '')), 200), ''),
         country = nullif(left(btrim(coalesce(p_country, '')), 80), ''), completed_on = p_completed_on, sector = p_sector, nzqa_assessment = p_nzqa_assessment,
         nzqa_reference = nullif(left(btrim(coalesce(p_nzqa_reference, '')), 80), ''), recognition = coalesce(p_recognition, 'not_checked'),
         document_id = p_document_id, notes = nullif(left(btrim(coalesce(p_notes, '')), 1000), ''), version = q.version + 1, updated_at = now(), updated_by = auth.uid()
   where id = q.id;
  return q.id;
end $$;

create or replace function public.teaching_qualification_remove(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  q public.teaching_qualifications;
begin
  if not public.is_management() then raise exception 'teacher_not_authorised' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'teacher_reason_required'; end if;
  select * into q from public.teaching_qualifications where id = p_id for update;
  if not found or q.removed_at is not null then raise exception 'teacher_qualification_not_found'; end if;
  update public.teaching_qualifications set removed_at = now(), removed_by = auth.uid(), removed_reason = left(btrim(p_reason), 300), updated_at = now(), updated_by = auth.uid() where id = q.id;
end $$;

-- Moving details found in existing notes and documents (Earlydesk works out
-- what agrees; this only records it). Only for someone with no registration and
-- no certificate yet; never marks anything verified.
create or replace function public.teacher_registration_move(
  p_staff_id uuid, p_registered_name text, p_registration_number text, p_category text, p_expires_on date, p_document_id uuid, p_source_note text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_number text := nullif(regexp_replace(coalesce(p_registration_number, ''), '\s', '', 'g'), '');
  v_note text := left(coalesce(nullif(btrim(coalesce(p_source_note, '')), ''), 'Moved from existing records'), 300);
begin
  if not public.is_management() then raise exception 'teacher_not_authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.staff where id = p_staff_id) then raise exception 'teacher_no_staff'; end if;
  if exists (select 1 from public.teacher_registrations where staff_id = p_staff_id)
     or exists (select 1 from public.practising_certificates where staff_id = p_staff_id) then raise exception 'teacher_already_moved'; end if;
  if v_number is not null and v_number !~ '^[0-9]{3,10}$' then raise exception 'teacher_bad_number'; end if;
  if v_number is not null and exists (select 1 from public.teacher_registrations where registration_number = v_number) then raise exception 'teacher_number_in_use'; end if;
  if not public.teacher_doc_ok(p_staff_id, p_document_id) then raise exception 'teacher_bad_document'; end if;
  insert into public.teacher_registrations (staff_id, registered_name, registration_number, registration_status, source, source_note, created_by, updated_by)
  values (p_staff_id, nullif(left(btrim(coalesce(p_registered_name, '')), 160), ''), v_number,
          case when v_number is not null then 'registered' else 'not_recorded' end, 'moved', v_note, auth.uid(), auth.uid());
  if p_category is not null or p_expires_on is not null then
    if p_category is null or p_category not in ('tomua', 'tuturu', 'pumau') then raise exception 'teacher_bad_category'; end if;
    insert into public.practising_certificates (staff_id, category, expires_on, document_id, source, source_note, created_by, updated_by)
    values (p_staff_id, p_category, p_expires_on, p_document_id, 'moved', v_note, auth.uid(), auth.uid());
  end if;
end $$;

revoke all on function public.teacher_doc_ok(uuid, uuid) from public, anon;
revoke all on function public.teacher_registration_save(uuid, text, text, text, text, text, integer) from public, anon;
revoke all on function public.teacher_certificate_save(uuid, uuid, text, text, date, date, text, uuid, integer) from public, anon;
revoke all on function public.teacher_certificate_renew(uuid, text, text, date, date, text, uuid) from public, anon;
revoke all on function public.teacher_certificate_remove(uuid, text) from public, anon;
revoke all on function public.teacher_register_check(uuid, date, boolean, text, text, text, date, text, text, boolean, text) from public, anon;
revoke all on function public.teaching_qualification_save(uuid, uuid, text, integer, text, text, text, date, text, text, text, text, uuid, text, integer) from public, anon;
revoke all on function public.teaching_qualification_remove(uuid, text) from public, anon;
revoke all on function public.teacher_registration_move(uuid, text, text, text, date, uuid, text) from public, anon;
grant execute on function public.teacher_registration_save(uuid, text, text, text, text, text, integer) to authenticated;
grant execute on function public.teacher_certificate_save(uuid, uuid, text, text, date, date, text, uuid, integer) to authenticated;
grant execute on function public.teacher_certificate_renew(uuid, text, text, date, date, text, uuid) to authenticated;
grant execute on function public.teacher_certificate_remove(uuid, text) to authenticated;
grant execute on function public.teacher_register_check(uuid, date, boolean, text, text, text, date, text, text, boolean, text) to authenticated;
grant execute on function public.teaching_qualification_save(uuid, uuid, text, integer, text, text, text, date, text, text, text, text, uuid, text, integer) to authenticated;
grant execute on function public.teaching_qualification_remove(uuid, text) to authenticated;
grant execute on function public.teacher_registration_move(uuid, text, text, text, date, uuid, text) to authenticated;
