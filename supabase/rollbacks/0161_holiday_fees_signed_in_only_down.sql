-- Undo 0161: puts back the access 0160 left in place (the project's default
-- grants). Row-level security on both tables is unchanged either way, so
-- this never lets a signed-out caller read or change a row. No row is touched.
grant execute on function public.fee_week_paused(date) to public, anon;
grant all on public.fee_pauses, public.fee_change_log to anon;
grant insert, update, delete, truncate, references, trigger on public.fee_pauses, public.fee_change_log to authenticated;
