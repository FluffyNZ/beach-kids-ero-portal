-- 0106: Posting weekly charges automatically for families on automatic payment.
--
-- Run 0103 first. Safe to run more than once. Running it changes no invoice,
-- payment or balance, posts nothing and sends nothing: nothing is posted
-- automatically until you tick "Post weekly charges automatically" on a
-- family's Billing & payment settings.
--
--   family_billing_preferences.auto_post   that tick (off for everyone).
--     auto_post_authorised_at / _by        when you ticked it, and who.
--     payment_schedule_set_at              when the automatic payment's amount,
--                                          frequency or day was last changed:
--                                          "not received" is only flagged for
--                                          payments due after that.
--   invoices.posted_automatically_at       set on an invoice the weekly job
--                                          approved and issued by that rule,
--                                          so it's always clear which ones.
--
-- What the weekly job then does (Tuesday morning, after drafting the week):
-- for each ticked family whose draft for that week isn't flagged and whose
-- fees are the same as their last issued invoice, it approves and issues
-- that one draft (emailed or not, following their invoice email setting).
-- Anything else (fees changed, a held fee, no earlier invoice) stays a draft
-- for you to approve. Older drafts are never posted. No payment is ever
-- assumed: the invoice is owed until a payment is matched and approved.

alter table public.family_billing_preferences
  add column if not exists auto_post boolean not null default false,
  add column if not exists auto_post_authorised_at timestamptz,
  add column if not exists auto_post_authorised_by uuid references auth.users (id) on delete set null,
  add column if not exists payment_schedule_set_at timestamptz;

alter table public.invoices
  add column if not exists posted_automatically_at timestamptz;

-- Checks (read-only):
--   select count(*) from public.family_billing_preferences where auto_post;   -- 0 straight after running
