-- Beach Kids ERO Self-Audit Portal
-- Migration 0071: Emergency drill register — create the missing table.
--
-- Migration 0012 was never applied to the live database: neither the
-- emergency_drill_type type nor the emergency_drills table exists there,
-- and no later migration changed either. This creates exactly what 0012
-- defined — the same type, columns, index, access rule and updated_at
-- trigger — and nothing else. It doesn't touch any other table or record.
--
-- Access: the same rule as the other Health & Safety records (accident and
-- illness records, hazard checks): any signed-in Earlydesk account can read
-- and write; signed-out visitors can't see anything.
--
-- Safe to run more than once. If 0012 has already been run, this changes
-- nothing.

begin;

do $$ begin
  create type emergency_drill_type as enum ('fire_evacuation', 'earthquake', 'tsunami', 'lockdown', 'other');
exception when duplicate_object then null; end $$;

create table if not exists emergency_drills (
  id uuid primary key default gen_random_uuid(),
  drill_type emergency_drill_type not null,
  drill_date date not null,
  duration_minutes integer,
  children_involved boolean not null default true,
  children_present integer,
  staff_present integer,
  assembly_point text,
  conducted_by text,
  what_happened text,
  what_went_well text,
  improvements_needed text,
  evaluation_notes text,
  next_due_date date,
  evidence_id uuid references evidence(id) on delete set null,
  recorded_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_emergency_drills_date on emergency_drills(drill_date desc);

alter table emergency_drills enable row level security;

drop policy if exists "emergency_drills_all_authenticated" on emergency_drills;
create policy "emergency_drills_all_authenticated" on emergency_drills
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

drop trigger if exists trg_emergency_drills_updated on emergency_drills;
create trigger trg_emergency_drills_updated before update on emergency_drills
  for each row execute procedure set_updated_at();

commit;
