-- 0131: Family access, stage B (part 1 of 2) — the whānau login kind.
--
-- Adds the value only. Postgres won't let a new enum value be used in the
-- same run that adds it, so everything that uses it is in 0132.
-- Nobody has this role until a family accepts an invitation, and a whānau
-- login is neither staff nor management: is_staff_login() and
-- is_management() stay false for it, so it can open no staff record.
-- Safe to run more than once.

alter type public.app_role add value if not exists 'whanau';
