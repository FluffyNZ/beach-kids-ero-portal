-- 0129: Finance — explaining expenses (Stage 2).
--
-- Suppliers (shared with Stock Orders), explanations, notes, recurring
-- marks, stock order links, receipts, splits across categories and rooms,
-- and payee rules that suggest (never approve). Read-only towards Xero.
--
-- Nothing existing is changed or deleted:
--   - stock_suppliers gains "in_stock_orders" (true for every existing
--     supplier, so Stock Orders looks exactly as before);
--   - expense_reviews gains detail columns (empty until used);
--   - approved expenses from Stage 1 get one split each (their category,
--     the whole amount, Centre), so every approved expense has its parts.
-- Every new table is for the Fees approver (admin) only. Safe to run more
-- than once.

-- 1. Suppliers shared with Stock Orders ------------------------------------

alter table public.stock_suppliers add column if not exists in_stock_orders boolean not null default true;
comment on column public.stock_suppliers.in_stock_orders is
  'Shown in Stock Orders. Suppliers added from Finance → Match expenses start unticked.';

-- 2. Review details -----------------------------------------------------------

alter table public.expense_reviews
  add column if not exists supplier_id uuid references public.stock_suppliers(id),
  add column if not exists explanation text,
  add column if not exists notes text,
  add column if not exists recurring text,
  add column if not exists stock_order_id uuid references public.stock_orders(id),
  add column if not exists no_receipt_needed boolean not null default false;

alter table public.expense_reviews drop constraint if exists expense_reviews_recurring;
alter table public.expense_reviews add constraint expense_reviews_recurring check (recurring is null or recurring in ('weekly', 'fortnightly', 'monthly', 'quarterly', 'yearly'));
alter table public.expense_reviews drop constraint if exists expense_reviews_text_lengths;
alter table public.expense_reviews add constraint expense_reviews_text_lengths check (coalesce(length(explanation), 0) <= 500 and coalesce(length(notes), 0) <= 2000);

-- History rows can carry what changed (old and new values, the parts).
alter table public.expense_review_events add column if not exists detail jsonb;
alter table public.expense_review_events drop constraint if exists expense_review_events_action_check;
alter table public.expense_review_events add constraint expense_review_events_action_check
  check (action in ('approved', 'excluded', 'reopened', 'linked', 'recheck_cleared', 'changed', 'receipt_added', 'receipt_removed'));

-- 3. Splits: an approved expense's parts (category, room, amount) -------------

create table if not exists public.expense_splits (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.expense_reviews(id) on delete restrict,
  category_id uuid not null references public.expense_categories(id),
  subcategory_id uuid references public.expense_categories(id),
  -- null = Centre (not one room).
  room_id uuid references public.roster_rooms(id),
  amount numeric(12,2) not null check (amount > 0),
  -- GST from Xero. Shared out in proportion when there's more than one part.
  gst_amount numeric(12,2),
  gst_calculated boolean not null default false,
  sort_order integer not null default 0
);
create index if not exists expense_splits_review on public.expense_splits (review_id);

-- Stage 1 approvals: one part each (their category, the whole amount, Centre).
insert into public.expense_splits (review_id, category_id, amount, gst_amount, gst_calculated)
select e.id, e.category_id, e.amount, r.total_tax, false
  from public.expense_reviews e
  left join public.fee_bank_receipts r on r.id = e.receipt_id
 where e.status = 'approved' and e.category_id is not null and e.amount is not null
   and not exists (select 1 from public.expense_splits s where s.review_id = e.id);

-- 4. Receipts (private files; removed from view, never deleted) ----------------

create table if not exists public.expense_attachments (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.expense_reviews(id) on delete restrict,
  storage_path text not null unique,
  file_name text not null,
  content_type text not null,
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by uuid references public.profiles(id),
  uploaded_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references public.profiles(id),
  removed_reason text
);
create index if not exists expense_attachments_review on public.expense_attachments (review_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('expense-receipts', 'expense-receipts', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;

drop policy if exists expense_receipts_read on storage.objects;
create policy expense_receipts_read on storage.objects for select to authenticated
  using (bucket_id = 'expense-receipts' and (select public.is_fees_approver()));
drop policy if exists expense_receipts_add on storage.objects;
create policy expense_receipts_add on storage.objects for insert to authenticated
  with check (bucket_id = 'expense-receipts' and (select public.is_fees_approver()));

-- 5. Payee rules (suggestions only) ----------------------------------------------

create table if not exists public.expense_payee_rules (
  id uuid primary key default gen_random_uuid(),
  -- The payee as Xero or the bank writes it, lower case, spaces collapsed.
  -- Exact match only.
  payee_key text not null unique check (length(payee_key) > 0),
  payee_label text not null,
  supplier_id uuid references public.stock_suppliers(id),
  category_id uuid references public.expense_categories(id),
  subcategory_id uuid references public.expense_categories(id),
  room_id uuid references public.roster_rooms(id),
  -- true = Centre; false with no room = no room suggested.
  room_is_centre boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id),
  constraint expense_payee_rules_room check (not (room_is_centre and room_id is not null)),
  constraint expense_payee_rules_something check (supplier_id is not null or category_id is not null)
);

-- 6. Functions --------------------------------------------------------------------

-- The review row for a bank transaction or statement line, made if missing.
create or replace function public.expense_review_row(p_receipt_id uuid, p_statement_line_id uuid) returns public.expense_reviews
language plpgsql security definer set search_path = public as $$
declare r public.expense_reviews; v_dir text; v_matched uuid;
begin
  if (p_receipt_id is null) = (p_statement_line_id is null) then raise exception 'expense_bad_target'; end if;
  if p_receipt_id is not null then
    select direction into v_dir from public.fee_bank_receipts where id = p_receipt_id;
  else
    select direction, matched_receipt_id into v_dir, v_matched from public.bank_statement_lines where id = p_statement_line_id;
    if v_matched is not null then raise exception 'expense_line_matched'; end if;
  end if;
  if v_dir is null then raise exception 'expense_missing'; end if;
  if v_dir <> 'out' then raise exception 'expense_not_outgoing'; end if;
  select * into r from public.expense_reviews e
   where (p_receipt_id is not null and e.receipt_id = p_receipt_id) or (p_statement_line_id is not null and e.statement_line_id = p_statement_line_id)
   for update;
  if not found then
    insert into public.expense_reviews (receipt_id, statement_line_id) values (p_receipt_id, p_statement_line_id) returning * into r;
  end if;
  return r;
end $$;
revoke all on function public.expense_review_row(uuid, uuid) from public, anon, authenticated;

-- Decisions, now with parts. p_splits: [{category_id, subcategory_id, room_id, amount}].
-- Without p_splits, an approval is one part: p_category_id (+ subcategory,
-- room), the whole amount.
drop function if exists public.expense_review_decide(uuid, uuid, text, uuid, text, text, integer);
create or replace function public.expense_review_decide(
  p_receipt_id uuid,
  p_statement_line_id uuid,
  p_action text,
  p_category_id uuid default null,
  p_exclude_type text default null,
  p_reason text default null,
  p_expected_version integer default null,
  p_subcategory_id uuid default null,
  p_room_id uuid default null,
  p_splits jsonb default null
) returns table (review_id uuid, status text, version integer)
language plpgsql security definer set search_path = public as $$
declare
  r public.expense_reviews;
  v_amount numeric(12,2);
  v_fp text;
  v_tax numeric(12,2);
  v_to text;
  v_parts jsonb;
  v_part jsonb;
  v_sum numeric(12,2) := 0;
  v_n integer;
  v_i integer := 0;
  v_gst_left numeric(12,2);
  v_gst numeric(12,2);
  v_main uuid;
  v_before jsonb;
begin
  if not public.is_fees_approver() then raise exception 'expense_not_authorised' using errcode = '42501'; end if;
  if p_action not in ('approve', 'exclude', 'reopen', 'clear_recheck') then raise exception 'expense_bad_action'; end if;
  r := public.expense_review_row(p_receipt_id, p_statement_line_id);
  if p_expected_version is not null and r.version <> p_expected_version then raise exception 'expense_changed'; end if;
  if p_receipt_id is not null then
    select amount, fingerprint, total_tax into v_amount, v_fp, v_tax from public.fee_bank_receipts where id = p_receipt_id;
  else
    select amount, line_key into v_amount, v_fp from public.bank_statement_lines where id = p_statement_line_id;
    v_tax := null;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('category_id', sp.category_id, 'subcategory_id', sp.subcategory_id, 'room_id', sp.room_id, 'amount', sp.amount) order by sp.sort_order), '[]'::jsonb)
    into v_before from public.expense_splits sp where sp.review_id = r.id;

  if p_action = 'approve' then
    v_parts := case when p_splits is null or jsonb_typeof(p_splits) <> 'array' or jsonb_array_length(p_splits) = 0
                    then jsonb_build_array(jsonb_build_object('category_id', p_category_id, 'subcategory_id', p_subcategory_id, 'room_id', p_room_id, 'amount', v_amount))
                    else p_splits end;
    v_n := jsonb_array_length(v_parts);
    if v_n > 20 then raise exception 'expense_too_many_parts'; end if;
    for v_part in select value from jsonb_array_elements(v_parts) loop
      if nullif(v_part->>'category_id', '') is null or not exists (select 1 from public.expense_categories c where c.id = (v_part->>'category_id')::uuid and c.archived_at is null and c.parent_id is null) then raise exception 'expense_category_required'; end if;
      if nullif(v_part->>'subcategory_id', '') is not null and not exists (select 1 from public.expense_categories c where c.id = (v_part->>'subcategory_id')::uuid and c.parent_id = (v_part->>'category_id')::uuid and c.archived_at is null) then raise exception 'expense_bad_subcategory'; end if;
      if nullif(v_part->>'room_id', '') is not null and not exists (select 1 from public.roster_rooms rr where rr.id = (v_part->>'room_id')::uuid) then raise exception 'expense_bad_room'; end if;
      if coalesce((v_part->>'amount')::numeric, 0) <= 0 then raise exception 'expense_bad_amount'; end if;
      v_sum := v_sum + round((v_part->>'amount')::numeric, 2);
    end loop;
    if v_sum <> v_amount then raise exception 'expense_parts_dont_add_up'; end if;

    delete from public.expense_splits sp where sp.review_id = r.id;
    v_gst_left := v_tax;
    for v_part in select value from jsonb_array_elements(v_parts) loop
      v_i := v_i + 1;
      if v_tax is null then v_gst := null;
      elsif v_i = v_n then v_gst := v_gst_left;
      else v_gst := round(v_tax * round((v_part->>'amount')::numeric, 2) / v_amount, 2); v_gst_left := v_gst_left - v_gst;
      end if;
      insert into public.expense_splits (review_id, category_id, subcategory_id, room_id, amount, gst_amount, gst_calculated, sort_order)
      values (r.id, (v_part->>'category_id')::uuid, nullif(v_part->>'subcategory_id', '')::uuid, nullif(v_part->>'room_id', '')::uuid,
              round((v_part->>'amount')::numeric, 2), v_gst, v_n > 1 and v_tax is not null, v_i);
    end loop;
    select sp.category_id into v_main from public.expense_splits sp where sp.review_id = r.id order by sp.amount desc, sp.sort_order limit 1;
    v_to := 'approved';
    update public.expense_reviews set status = 'approved', category_id = v_main, exclude_type = null, exclude_reason = null,
      amount = v_amount, approved_fingerprint = v_fp, needs_recheck = false, recheck_reason = null,
      version = r.version + 1, decided_by = auth.uid(), decided_at = now(), updated_at = now()
     where id = r.id;
  elsif p_action = 'exclude' then
    if p_exclude_type is null or p_exclude_type not in ('transfer', 'financing', 'drawings', 'tax', 'refund', 'duplicate', 'personal', 'other') then raise exception 'expense_exclude_type_required'; end if;
    if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'expense_reason_required'; end if;
    v_to := 'excluded';
    delete from public.expense_splits sp where sp.review_id = r.id;
    update public.expense_reviews set status = 'excluded', category_id = null, exclude_type = p_exclude_type, exclude_reason = trim(p_reason),
      amount = v_amount, approved_fingerprint = v_fp, needs_recheck = false, recheck_reason = null,
      version = r.version + 1, decided_by = auth.uid(), decided_at = now(), updated_at = now()
     where id = r.id;
  elsif p_action = 'reopen' then
    if r.status = 'awaiting' then raise exception 'expense_not_decided'; end if;
    if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'expense_reason_required'; end if;
    v_to := 'awaiting';
    delete from public.expense_splits sp where sp.review_id = r.id;
    update public.expense_reviews set status = 'awaiting', category_id = null, exclude_type = null, exclude_reason = null,
      amount = null, approved_fingerprint = null, needs_recheck = false, recheck_reason = null,
      version = r.version + 1, decided_by = auth.uid(), decided_at = now(), updated_at = now()
     where id = r.id;
  else
    if not r.needs_recheck then raise exception 'expense_no_recheck'; end if;
    v_to := r.status;
    update public.expense_reviews set needs_recheck = false, recheck_reason = null, amount = case when r.status = 'awaiting' then null else v_amount end,
      approved_fingerprint = case when r.status = 'awaiting' then null else v_fp end, version = r.version + 1, updated_at = now()
     where id = r.id;
  end if;

  insert into public.expense_review_events (review_id, action, from_status, to_status, category_id, exclude_type, reason, amount, actor, detail)
  values (r.id,
    case p_action when 'approve' then 'approved' when 'exclude' then 'excluded' when 'reopen' then 'reopened' else 'recheck_cleared' end,
    r.status, v_to,
    case when p_action = 'approve' then v_main end,
    case when p_action = 'exclude' then p_exclude_type end,
    nullif(trim(coalesce(p_reason, '')), ''), v_amount, auth.uid(),
    case when p_action = 'approve' then jsonb_build_object('parts', v_parts, 'parts_before', v_before)
         when v_before <> '[]'::jsonb then jsonb_build_object('parts_before', v_before) end);

  return query select e.id, e.status, e.version from public.expense_reviews e where e.id = r.id;
end $$;

-- Supplier, explanation, notes, recurring, stock order and "no receipt
-- needed". Allowed at any status; every change is recorded with old and new.
create or replace function public.expense_details_save(
  p_receipt_id uuid,
  p_statement_line_id uuid,
  p_supplier_id uuid,
  p_explanation text,
  p_notes text,
  p_recurring text,
  p_stock_order_id uuid,
  p_no_receipt_needed boolean,
  p_expected_version integer default null
) returns table (review_id uuid, version integer, changed integer)
language plpgsql security definer set search_path = public as $$
declare
  r public.expense_reviews;
  v_expl text := nullif(trim(coalesce(p_explanation, '')), '');
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
  v_changes jsonb := '{}'::jsonb;
begin
  if not public.is_fees_approver() then raise exception 'expense_not_authorised' using errcode = '42501'; end if;
  r := public.expense_review_row(p_receipt_id, p_statement_line_id);
  if p_expected_version is not null and r.version <> p_expected_version then raise exception 'expense_changed'; end if;
  if p_recurring is not null and p_recurring not in ('weekly', 'fortnightly', 'monthly', 'quarterly', 'yearly') then raise exception 'expense_bad_recurring'; end if;
  if p_supplier_id is not null and not exists (select 1 from public.stock_suppliers s where s.id = p_supplier_id) then raise exception 'expense_bad_supplier'; end if;
  if p_stock_order_id is not null and not exists (select 1 from public.stock_orders o where o.id = p_stock_order_id) then raise exception 'expense_bad_order'; end if;
  if coalesce(length(v_expl), 0) > 500 or coalesce(length(v_notes), 0) > 2000 then raise exception 'expense_text_too_long'; end if;

  if r.supplier_id is distinct from p_supplier_id then v_changes := v_changes || jsonb_build_object('supplier_id', jsonb_build_array(r.supplier_id, p_supplier_id)); end if;
  if r.explanation is distinct from v_expl then v_changes := v_changes || jsonb_build_object('explanation', jsonb_build_array(r.explanation, v_expl)); end if;
  if r.notes is distinct from v_notes then v_changes := v_changes || jsonb_build_object('notes', jsonb_build_array(r.notes, v_notes)); end if;
  if r.recurring is distinct from p_recurring then v_changes := v_changes || jsonb_build_object('recurring', jsonb_build_array(r.recurring, p_recurring)); end if;
  if r.stock_order_id is distinct from p_stock_order_id then v_changes := v_changes || jsonb_build_object('stock_order_id', jsonb_build_array(r.stock_order_id, p_stock_order_id)); end if;
  if r.no_receipt_needed is distinct from coalesce(p_no_receipt_needed, false) then v_changes := v_changes || jsonb_build_object('no_receipt_needed', jsonb_build_array(r.no_receipt_needed, coalesce(p_no_receipt_needed, false))); end if;

  if v_changes = '{}'::jsonb then
    return query select r.id, r.version, 0;
    return;
  end if;
  update public.expense_reviews set supplier_id = p_supplier_id, explanation = v_expl, notes = v_notes, recurring = p_recurring,
    stock_order_id = p_stock_order_id, no_receipt_needed = coalesce(p_no_receipt_needed, false), version = r.version + 1, updated_at = now()
   where id = r.id;
  insert into public.expense_review_events (review_id, action, from_status, to_status, actor, detail)
  values (r.id, 'changed', r.status, r.status, auth.uid(), jsonb_build_object('fields', v_changes));
  return query select e.id, e.version, (select count(*)::integer from jsonb_object_keys(v_changes)) from public.expense_reviews e where e.id = r.id;
end $$;

-- A receipt uploaded to the private bucket, recorded against the expense.
create or replace function public.expense_attachment_add(
  p_receipt_id uuid, p_statement_line_id uuid, p_storage_path text, p_file_name text, p_content_type text, p_size_bytes integer
) returns uuid
language plpgsql security definer set search_path = public as $$
declare r public.expense_reviews; v_id uuid;
begin
  if not public.is_fees_approver() then raise exception 'expense_not_authorised' using errcode = '42501'; end if;
  if p_content_type not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic') then raise exception 'expense_bad_file'; end if;
  if p_size_bytes is null or p_size_bytes <= 0 or p_size_bytes > 10485760 then raise exception 'expense_bad_file'; end if;
  if p_storage_path is null or p_storage_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|png|webp|heic)$' then raise exception 'expense_bad_file'; end if;
  r := public.expense_review_row(p_receipt_id, p_statement_line_id);
  insert into public.expense_attachments (review_id, storage_path, file_name, content_type, size_bytes, uploaded_by)
  values (r.id, p_storage_path, left(trim(p_file_name), 200), p_content_type, p_size_bytes, auth.uid()) returning id into v_id;
  update public.expense_reviews set version = r.version + 1, updated_at = now() where id = r.id;
  insert into public.expense_review_events (review_id, action, from_status, to_status, actor, detail)
  values (r.id, 'receipt_added', r.status, r.status, auth.uid(), jsonb_build_object('file_name', left(trim(p_file_name), 200)));
  return v_id;
end $$;

-- Removed from view (wrong file, say); the file and the record are kept.
create or replace function public.expense_attachment_remove(p_attachment_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare a public.expense_attachments; r public.expense_reviews;
begin
  if not public.is_fees_approver() then raise exception 'expense_not_authorised' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'expense_reason_required'; end if;
  select * into a from public.expense_attachments where id = p_attachment_id for update;
  if not found or a.removed_at is not null then raise exception 'expense_missing'; end if;
  select * into r from public.expense_reviews where id = a.review_id for update;
  update public.expense_attachments set removed_at = now(), removed_by = auth.uid(), removed_reason = trim(p_reason) where id = a.id;
  update public.expense_reviews set version = r.version + 1, updated_at = now() where id = r.id;
  insert into public.expense_review_events (review_id, action, from_status, to_status, reason, actor, detail)
  values (r.id, 'receipt_removed', r.status, r.status, trim(p_reason), auth.uid(), jsonb_build_object('file_name', a.file_name));
end $$;

revoke all on function public.expense_review_decide(uuid, uuid, text, uuid, text, text, integer, uuid, uuid, jsonb) from public, anon;
revoke all on function public.expense_details_save(uuid, uuid, uuid, text, text, text, uuid, boolean, integer) from public, anon;
revoke all on function public.expense_attachment_add(uuid, uuid, text, text, text, integer) from public, anon;
revoke all on function public.expense_attachment_remove(uuid, text) from public, anon;
grant execute on function public.expense_review_decide(uuid, uuid, text, uuid, text, text, integer, uuid, uuid, jsonb) to authenticated;
grant execute on function public.expense_details_save(uuid, uuid, uuid, text, text, text, uuid, boolean, integer) to authenticated;
grant execute on function public.expense_attachment_add(uuid, uuid, text, text, text, integer) to authenticated;
grant execute on function public.expense_attachment_remove(uuid, text) to authenticated;

-- 7. Access -------------------------------------------------------------------------

alter table public.expense_splits enable row level security;
alter table public.expense_attachments enable row level security;
alter table public.expense_payee_rules enable row level security;
drop policy if exists expense_splits_approver on public.expense_splits;
drop policy if exists expense_attachments_approver on public.expense_attachments;
drop policy if exists expense_payee_rules_approver on public.expense_payee_rules;
-- Parts and receipts change only through the functions above.
create policy expense_splits_approver on public.expense_splits for select to authenticated using ((select public.is_fees_approver()));
create policy expense_attachments_approver on public.expense_attachments for select to authenticated using ((select public.is_fees_approver()));
create policy expense_payee_rules_approver on public.expense_payee_rules for all to authenticated using ((select public.is_fees_approver())) with check ((select public.is_fees_approver()));
grant select on public.expense_splits, public.expense_attachments to authenticated;
revoke insert, update, delete on public.expense_splits, public.expense_attachments from anon, authenticated;
grant select, insert, update, delete on public.expense_payee_rules to authenticated;
