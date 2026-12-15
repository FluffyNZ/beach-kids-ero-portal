-- 0120: Unverified defaults for child records (one-off, December 2026).
--
-- Management-supplied defaults for gaps in current enrolments (ethnicity,
-- language spoken at home, legal guardians) are kept here, apart from the
-- child's record. They are NOT written into children.ethnicities,
-- children.home_languages or child_contacts.is_parent_guardian, so nothing
-- that reads those fields (records, permissions, reporting, access) treats a
-- default as fact. A default only becomes part of the record once someone
-- verifies it with the family and enters it there.
--
-- History is kept: a row's child, field, value, source and batch can't be
-- changed after it's added, and rows can't be deleted by any login; only
-- the verification fields can be updated. Nothing here applies to future
-- enrolments. Management logins only. Safe to run more than once.

create table if not exists public.child_record_defaults (
  id uuid primary key default gen_random_uuid(),
  batch text not null check (char_length(batch) <= 80),
  child_id uuid not null references public.children (id) on delete cascade,
  field text not null check (field in ('ethnicities', 'home_languages', 'legal_guardian')),
  contact_id uuid references public.child_contacts (id) on delete cascade,
  value text[] not null default '{}',
  source text not null check (source in ('management_default', 'management_statement', 'enrolment_record')),
  note text check (char_length(note) <= 500),
  verification text not null default 'unverified' check (verification in ('unverified', 'verified', 'rejected')),
  verified_at timestamptz,
  verified_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  constraint child_record_defaults_guardian check ((field = 'legal_guardian') = (contact_id is not null))
);

create unique index if not exists child_record_defaults_once
  on public.child_record_defaults (batch, child_id, field, coalesce(contact_id, '00000000-0000-0000-0000-000000000000'::uuid));

comment on table public.child_record_defaults is
  'Unverified management defaults for child records. Not part of the record: excluded from reporting and access decisions until verified.';

-- Keep the history: only the verification fields can change.
create or replace function public.child_record_defaults_keep()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if (new.batch, new.child_id, new.field, new.contact_id, new.value, new.source, new.note, new.created_at, new.created_by)
     is distinct from (old.batch, old.child_id, old.field, old.contact_id, old.value, old.source, old.note, old.created_at, old.created_by) then
    raise exception 'child_record_defaults: only verification can be changed';
  end if;
  return new;
end $$;

drop trigger if exists child_record_defaults_keep on public.child_record_defaults;
create trigger child_record_defaults_keep before update on public.child_record_defaults
  for each row execute function public.child_record_defaults_keep();

alter table public.child_record_defaults enable row level security;
drop policy if exists child_record_defaults_read on public.child_record_defaults;
drop policy if exists child_record_defaults_add on public.child_record_defaults;
drop policy if exists child_record_defaults_verify on public.child_record_defaults;
create policy child_record_defaults_read on public.child_record_defaults for select to authenticated using ((select public.is_management()));
create policy child_record_defaults_add on public.child_record_defaults for insert to authenticated with check ((select public.is_management()));
create policy child_record_defaults_verify on public.child_record_defaults for update to authenticated using ((select public.is_management())) with check ((select public.is_management()));
revoke all on public.child_record_defaults from anon;
revoke delete on public.child_record_defaults from authenticated;
grant select, insert, update on public.child_record_defaults to authenticated;
