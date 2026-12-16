-- 0130: Finance — budgets (Stage 4).
--
-- A budget per expense category for each funding period, as paid
-- (including GST, the same as the bank). Budgets are only ever compared with
-- approved spending; nothing here changes an expense, a funding period or
-- anything in Xero.
--
-- Nothing existing is changed or deleted. Budgets are changed only through
-- the two functions below, which record every change (old and new amount,
-- who, when, why) in an append-only history. A removed budget is kept,
-- marked removed. Admin (Fees approver) only. Safe to run more than once.

create table if not exists public.expense_budgets (
  id uuid primary key default gen_random_uuid(),
  period_id uuid not null references public.funding_periods(id) on delete restrict,
  category_id uuid not null references public.expense_categories(id) on delete restrict,
  amount numeric(12,2) not null check (amount >= 0 and amount <= 10000000),
  notes text check (notes is null or length(notes) <= 500),
  version integer not null default 1,
  removed_at timestamptz,
  removed_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);
-- One current budget per category per period.
create unique index if not exists expense_budgets_once on public.expense_budgets (period_id, category_id) where removed_at is null;
create index if not exists expense_budgets_period on public.expense_budgets (period_id);

create table if not exists public.expense_budget_events (
  id uuid primary key default gen_random_uuid(),
  budget_id uuid not null references public.expense_budgets(id) on delete restrict,
  period_id uuid not null references public.funding_periods(id) on delete restrict,
  category_id uuid not null references public.expense_categories(id) on delete restrict,
  action text not null check (action in ('set', 'removed', 'copied')),
  old_amount numeric(12,2),
  new_amount numeric(12,2),
  note text,
  actor uuid references public.profiles(id),
  at timestamptz not null default clock_timestamp()
);
create index if not exists expense_budget_events_period on public.expense_budget_events (period_id, at);

create or replace function public.expense_budget_events_guard() returns trigger language plpgsql as $$
begin
  raise exception 'expense_budget_history_is_kept';
end $$;
drop trigger if exists expense_budget_events_no_change on public.expense_budget_events;
create trigger expense_budget_events_no_change before update or delete on public.expense_budget_events
  for each row execute function public.expense_budget_events_guard();

-- Set (or change) one category's budget for a period; p_amount null removes
-- it. p_expected_version guards against two people editing at once.
create or replace function public.expense_budget_set(
  p_period_id uuid,
  p_category_id uuid,
  p_amount numeric,
  p_note text default null,
  p_expected_version integer default null
) returns table (budget_id uuid, version integer, changed boolean)
language plpgsql security definer set search_path = public as $$
declare
  b public.expense_budgets;
  v_note text := nullif(left(trim(coalesce(p_note, '')), 500), '');
  v_amount numeric(12,2) := round(p_amount, 2);
begin
  if not public.is_fees_approver() then raise exception 'budget_not_authorised' using errcode = '42501'; end if;
  if not exists (select 1 from public.funding_periods fp where fp.id = p_period_id) then raise exception 'budget_no_period'; end if;
  if v_amount is not null and (v_amount < 0 or v_amount > 10000000) then raise exception 'budget_bad_amount'; end if;
  select * into b from public.expense_budgets e where e.period_id = p_period_id and e.category_id = p_category_id and e.removed_at is null for update;
  if found and p_expected_version is not null and b.version <> p_expected_version then raise exception 'budget_changed'; end if;

  if v_amount is null then
    if not found then return query select null::uuid, 0, false; return; end if;
    update public.expense_budgets e set removed_at = now(), removed_by = auth.uid(), version = b.version + 1, updated_at = now(), updated_by = auth.uid() where e.id = b.id;
    insert into public.expense_budget_events (budget_id, period_id, category_id, action, old_amount, new_amount, note, actor)
    values (b.id, b.period_id, b.category_id, 'removed', b.amount, null, v_note, auth.uid());
    return query select b.id, b.version + 1, true;
    return;
  end if;

  if not found then
    -- A new budget only for a current top-level category.
    if not exists (select 1 from public.expense_categories c where c.id = p_category_id and c.parent_id is null and c.archived_at is null) then raise exception 'budget_bad_category'; end if;
    insert into public.expense_budgets (period_id, category_id, amount, notes, created_by, updated_by)
    values (p_period_id, p_category_id, v_amount, v_note, auth.uid(), auth.uid()) returning * into b;
    insert into public.expense_budget_events (budget_id, period_id, category_id, action, old_amount, new_amount, note, actor)
    values (b.id, b.period_id, b.category_id, 'set', null, v_amount, v_note, auth.uid());
    return query select b.id, b.version, true;
    return;
  end if;

  if b.amount = v_amount and b.notes is not distinct from v_note then
    return query select b.id, b.version, false;
    return;
  end if;
  update public.expense_budgets e set amount = v_amount, notes = v_note, version = b.version + 1, updated_at = now(), updated_by = auth.uid() where e.id = b.id;
  insert into public.expense_budget_events (budget_id, period_id, category_id, action, old_amount, new_amount, note, actor)
  values (b.id, b.period_id, b.category_id, 'set', b.amount, v_amount, v_note, auth.uid());
  return query select b.id, b.version + 1, true;
end $$;

-- Copy one period's budgets to another. Categories that already have a
-- budget in the target are left alone unless p_replace. Archived categories
-- aren't copied. Returns how many budgets were added or changed.
create or replace function public.expense_budgets_copy(p_from uuid, p_to uuid, p_replace boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare
  src record;
  cur public.expense_budgets;
  nb public.expense_budgets;
  n integer := 0;
begin
  if not public.is_fees_approver() then raise exception 'budget_not_authorised' using errcode = '42501'; end if;
  if p_from = p_to then raise exception 'budget_same_period'; end if;
  if not exists (select 1 from public.funding_periods fp where fp.id = p_from) or not exists (select 1 from public.funding_periods fp where fp.id = p_to) then raise exception 'budget_no_period'; end if;
  for src in
    select e.category_id, e.amount from public.expense_budgets e
      join public.expense_categories c on c.id = e.category_id
     where e.period_id = p_from and e.removed_at is null and c.archived_at is null and c.parent_id is null
     order by c.sort_order
  loop
    select * into cur from public.expense_budgets e where e.period_id = p_to and e.category_id = src.category_id and e.removed_at is null for update;
    if found then
      if not p_replace or cur.amount = src.amount then continue; end if;
      update public.expense_budgets e set amount = src.amount, version = cur.version + 1, updated_at = now(), updated_by = auth.uid() where e.id = cur.id;
      insert into public.expense_budget_events (budget_id, period_id, category_id, action, old_amount, new_amount, note, actor)
      values (cur.id, p_to, src.category_id, 'copied', cur.amount, src.amount, 'Copied from another period', auth.uid());
    else
      insert into public.expense_budgets (period_id, category_id, amount, created_by, updated_by)
      values (p_to, src.category_id, src.amount, auth.uid(), auth.uid()) returning * into nb;
      insert into public.expense_budget_events (budget_id, period_id, category_id, action, old_amount, new_amount, note, actor)
      values (nb.id, p_to, src.category_id, 'copied', null, src.amount, 'Copied from another period', auth.uid());
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.expense_budget_set(uuid, uuid, numeric, text, integer) from public, anon;
revoke all on function public.expense_budgets_copy(uuid, uuid, boolean) from public, anon;
grant execute on function public.expense_budget_set(uuid, uuid, numeric, text, integer) to authenticated;
grant execute on function public.expense_budgets_copy(uuid, uuid, boolean) to authenticated;

alter table public.expense_budgets enable row level security;
alter table public.expense_budget_events enable row level security;
drop policy if exists expense_budgets_approver on public.expense_budgets;
drop policy if exists expense_budget_events_approver on public.expense_budget_events;
create policy expense_budgets_approver on public.expense_budgets for select to authenticated using ((select public.is_fees_approver()));
create policy expense_budget_events_approver on public.expense_budget_events for select to authenticated using ((select public.is_fees_approver()));
grant select on public.expense_budgets, public.expense_budget_events to authenticated;
revoke insert, update, delete on public.expense_budgets, public.expense_budget_events from anon, authenticated;
