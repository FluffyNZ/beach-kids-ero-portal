-- 0161: Holiday fees: signed-in access only (follow-up to 0160, p209).
--
-- 0160 left two things open to a signed-out caller:
--   1. fee_week_paused(date) could be called by anyone, answering true or
--      false for "are fees paused that week?". Nothing else was readable.
--   2. fee_pauses and fee_change_log carried the project's default table
--      grants for the signed-out role. Row-level security already returned
--      it nothing and refused every write, so this is belt and braces.
--
-- This removes both. Signed-in logins and the scheduled jobs keep exactly
-- what they had: they can ask whether a week is paused, management can read
-- the two tables, and changes still go only through the 0160 functions.
-- No row is touched. Safe to run more than once.

revoke all on function public.fee_week_paused(date) from public, anon;
grant execute on function public.fee_week_paused(date) to authenticated, service_role;

revoke all on public.fee_pauses, public.fee_change_log from anon;
-- Writes only ever happen inside the 0160 functions (which run as their owner).
revoke insert, update, delete, truncate, references, trigger on public.fee_pauses, public.fee_change_log from authenticated;
grant select on public.fee_pauses, public.fee_change_log to authenticated, service_role;

-- Check (should show: f, t, t, f, f):
-- select has_function_privilege('anon', 'public.fee_week_paused(date)', 'execute') anon_can_ask,
--        has_function_privilege('authenticated', 'public.fee_week_paused(date)', 'execute') signed_in_can_ask,
--        has_function_privilege('service_role', 'public.fee_week_paused(date)', 'execute') jobs_can_ask,
--        has_table_privilege('anon', 'public.fee_pauses', 'select') anon_reads_pauses,
--        has_table_privilege('authenticated', 'public.fee_pauses', 'insert') signed_in_writes_pauses;
