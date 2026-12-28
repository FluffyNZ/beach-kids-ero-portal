-- Rollback for 0160 (holiday fees). Two steps, so nothing recorded is lost.
--
-- Step 1 always runs: the guards and functions are removed, so invoicing
-- behaves exactly as it did before 0160. No invoice, line, waiver or payment
-- row is changed. NOTE: once the guards are gone, a paused week can be
-- invoiced again, so only run this with the app back on the earlier version.
--
-- Step 2 removes the new tables and columns ONLY if they were never used
-- (no pause, nothing cleared, no reasons recorded, nothing in the log).
-- If they were used they are left in place: they hold the record of what was
-- done, and the earlier app version simply ignores them.
drop trigger if exists trg_invoices_guard_fee_pause on public.invoices;
drop trigger if exists trg_invoice_lines_guard_fee_pause on public.invoice_line_items;
drop function if exists public.invoices_guard_fee_pause();
drop function if exists public.invoice_lines_guard_fee_pause();
drop function if exists public.fee_pause_start(date, text, text, boolean, uuid);
drop function if exists public.fee_pause_resume(uuid, date, uuid);
drop function if exists public.fee_drafts_clear(uuid[], text, uuid, jsonb);
drop function if exists public.fee_no_charge_week(date, uuid[], text, text, boolean, uuid);
drop function if exists public.fee_no_charge_withdraw(uuid, uuid);
drop function if exists public.fee_draft_block(public.invoices);

do $$
begin
  if exists (select 1 from public.fee_pauses)
     or exists (select 1 from public.fee_change_log)
     or exists (select 1 from public.invoices where cleared_at is not null or clear_batch_id is not null)
     or exists (select 1 from public.child_fee_waivers where public_reason is not null or internal_note is not null or batch_id is not null or mention_on_next_invoice) then
    raise notice '0160 was used, so its tables and columns are kept (they hold the record of pauses, waivers and cleared drafts). The guards and functions are removed.';
    return;
  end if;
  drop function if exists public.fee_week_paused(date);
  drop table if exists public.fee_change_log;
  drop function if exists public.fee_change_log_locked();
  drop table if exists public.fee_pauses;
  drop function if exists public.fee_pauses_locked();
  drop index if exists public.idx_invoices_clear_batch;
  alter table public.invoices drop column if exists cleared_at, drop column if exists cleared_by, drop column if exists cleared_reason, drop column if exists clear_batch_id;
  alter table public.child_fee_waivers drop constraint if exists child_fee_waivers_public_reason, drop constraint if exists child_fee_waivers_internal_note;
  alter table public.child_fee_waivers drop column if exists public_reason, drop column if exists internal_note, drop column if exists mention_on_next_invoice, drop column if exists batch_id;
end $$;
