-- Rollback for 0162. Only when no write-off is in force: an invoice marked Paid by a
-- write-off would otherwise read as paid by hand. Undo each write-off in Earlydesk first.
do $$ begin
  if exists (select 1 from public.invoice_write_offs where reversed_at is null) then
    raise exception 'Undo the write-offs in force first (Invoices -> the invoice -> Undo write-off).';
  end if;
end $$;
drop function if exists public.invoice_write_off_undo(uuid);
drop function if exists public.invoice_write_off(uuid, numeric, text, uuid);
drop table if exists public.invoice_write_offs;
