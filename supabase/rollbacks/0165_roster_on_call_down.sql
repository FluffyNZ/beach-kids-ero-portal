-- Undo 0165. Removes on call days (nothing else refers to them). Shifts,
-- leave, availability and roster weeks are untouched.
drop table if exists public.roster_on_call;
