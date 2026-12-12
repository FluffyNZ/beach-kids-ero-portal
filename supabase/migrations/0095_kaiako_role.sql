-- 0095: a third kind of login, "kaiako" (teaching staff).
--
-- Run this FIRST, on its own, then run 0096. (Postgres won't let a new
-- role value be used in the same run that adds it.)
-- Nothing else changes: nobody has this role until an account is given it.

alter type public.app_role add value if not exists 'kaiako';
