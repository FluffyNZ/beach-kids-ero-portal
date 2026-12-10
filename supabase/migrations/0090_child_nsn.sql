-- 0090 — National Student Number (NSN) for each child
--
-- * One optional NSN per child, stored exactly as recorded (text, so
--   leading zeros are kept). Blank = no row. Never generated.
-- * Kept in its own table, not on `children`, because every signed-in
--   account can read `children`. Only enrolment managers (an admin login)
--   can read or change the full number.
-- * Other staff can only ask "is an NSN recorded?" via
--   child_nsn_recorded(), which never returns the number.
-- * The same NSN can't be on two children's profiles.
--
-- Changes nothing else. Safe to run more than once.

create or replace function public.is_enrolment_manager()
returns boolean language sql stable security definer set search_path to 'public'
as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

create table if not exists public.child_nsn (
  child_id uuid primary key references public.children (id) on delete cascade,
  nsn text not null,
  source text,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references public.profiles (id)
);

do $$ begin
  alter table public.child_nsn add constraint child_nsn_digits_check check (nsn ~ '^[0-9]{1,10}$');
exception when duplicate_object then null; end $$;

create unique index if not exists child_nsn_nsn_key on public.child_nsn (nsn);

alter table public.child_nsn enable row level security;

drop policy if exists child_nsn_select on public.child_nsn;
create policy child_nsn_select on public.child_nsn for select using (public.is_enrolment_manager());
drop policy if exists child_nsn_insert on public.child_nsn;
create policy child_nsn_insert on public.child_nsn for insert with check (public.is_enrolment_manager());
drop policy if exists child_nsn_update on public.child_nsn;
create policy child_nsn_update on public.child_nsn for update using (public.is_enrolment_manager()) with check (public.is_enrolment_manager());
drop policy if exists child_nsn_delete on public.child_nsn;
create policy child_nsn_delete on public.child_nsn for delete using (public.is_enrolment_manager());

drop trigger if exists trg_child_nsn_updated on public.child_nsn;
create trigger trg_child_nsn_updated before update on public.child_nsn
  for each row execute function public.set_updated_at();

-- "Recorded" / "Not recorded" for staff who can't see the number.
create or replace function public.child_nsn_recorded(p_child_id uuid)
returns boolean language sql stable security definer set search_path to 'public'
as $$
  select auth.role() = 'authenticated' and exists (select 1 from child_nsn where child_id = p_child_id);
$$;
revoke all on function public.child_nsn_recorded(uuid) from public, anon;
grant execute on function public.child_nsn_recorded(uuid) to authenticated;
