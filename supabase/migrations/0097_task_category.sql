-- 0097: a category for tasks (Tasks "Organise", 12 December 2026).
--
-- Adds one optional text field to tasks. Earlydesk offers a fixed list
-- (Maintenance & repairs, Cleaning, Health & safety, Ordering & stock,
-- Admin & paperwork, Families, Staff, Programme & resources, Compliance
-- (ERO)); it's stored as text so the list can change without another
-- database update. Existing tasks are left without a category.
--
-- Nothing else changes: who can see and edit tasks stays exactly as it is.
-- Safe to run more than once.

alter table public.actions add column if not exists category text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'actions_category_length') then
    alter table public.actions add constraint actions_category_length check (category is null or length(category) <= 60);
  end if;
end $$;
