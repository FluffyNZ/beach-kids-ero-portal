-- 0168: FamilyBoost statements: remember a confirmed new email address.
--
-- Run after 0108. Safe to run more than once. Adds three empty columns and
-- changes no row, statement, invoice, payment, balance, schedule or email.
--
-- An approved statement waits if the family's email address changes before
-- it's sent. These columns keep the address someone then confirmed, and who
-- and when. What the statement says stays locked (the 0108 guard), and its
-- existing access rule (managers only) covers the new columns.

alter table public.familyboost_statements
  add column if not exists recipient_email text,
  add column if not exists recipient_confirmed_at timestamptz,
  add column if not exists recipient_confirmed_by uuid references auth.users (id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'familyboost_statements_recipient' and conrelid = 'public.familyboost_statements'::regclass) then
    alter table public.familyboost_statements
      add constraint familyboost_statements_recipient check ((recipient_email is null) = (recipient_confirmed_at is null));
  end if;
end $$;

-- To undo (only forgets confirmed addresses):
--   alter table public.familyboost_statements drop column recipient_email, drop column recipient_confirmed_at, drop column recipient_confirmed_by;
