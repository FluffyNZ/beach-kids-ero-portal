-- Beach Kids ERO Self-Audit Portal
-- Migration 0068: Stock Orders — supplier records, shopping lists and
-- placed-order history.
--
-- Run in the Supabase SQL editor after 0067. Safe to run more than once.
--
-- Why this is needed
--   Migration 0027 (stock_order_items / stock_order_settings) was never run
--   on the live database, so there is no stock data to lose. 0027 also fixed
--   the suppliers as a hard-coded list (Gilmours, Qizzle, Clean Boss), which
--   can't support adding suppliers. This migration replaces that design:
--
--   stock_suppliers  one row per supplier (Gilmours, Qizzle and Clean Boss
--                    are created here; any supplier you add works the same)
--   stock_items      lines on a supplier's list. order_id is empty while an
--                    item is on the current list and set once it's ordered,
--                    so a placed order keeps exactly what was ordered
--   stock_orders     one row per placed order (date, how, reference)
--
-- If 0027's tables happen to exist (e.g. on another copy of the database),
-- their items, past orders and the Clean Boss email are copied across, and
-- the old tables are left in place untouched.
--
-- Nothing here contacts a supplier. Orders are still placed by staff on the
-- supplier's website, by email or by phone; Earlydesk records that it was
-- placed.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists stock_suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  order_method text,
  website text,
  order_email text,
  phone text,
  ordering_notes text,
  -- 'gilmours' / 'qizzle' / 'clean_boss' for the three original suppliers
  -- (links them to 0027's supplier values); empty for suppliers you add.
  legacy_key text unique,
  archived_at timestamptz,
  archived_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references profiles(id),
  updated_by uuid references profiles(id),
  constraint stock_suppliers_name_present check (length(btrim(name)) between 1 and 120),
  constraint stock_suppliers_order_method_valid check (order_method is null or order_method in ('website', 'email', 'phone', 'other'))
);

create table if not exists stock_orders (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references stock_suppliers(id) on delete restrict,
  -- NZ date the order was placed (chosen when marking it placed).
  placed_on date not null,
  placed_at timestamptz not null default now(),
  placed_by uuid references profiles(id),
  method text,
  reference text,
  -- One key per "Mark as placed" attempt: a double-click or retry sends the
  -- same key, so it can never create a second order.
  request_key uuid not null unique,
  created_at timestamptz not null default now(),
  constraint stock_orders_method_valid check (method is null or method in ('website', 'email', 'phone', 'other'))
);

create table if not exists stock_items (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references stock_suppliers(id) on delete restrict,
  order_id uuid references stock_orders(id) on delete restrict,
  item_name text not null,
  quantity numeric(8,2) not null default 1,
  -- Pack size or unit, e.g. '12-pack', 'box of 100', 'individual pack'.
  unit text,
  note text,
  note_for_supplier boolean not null default true,
  -- Set when the line came from "Use items again" on a past order.
  reused_from_item_id uuid references stock_items(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references profiles(id),
  updated_by uuid references profiles(id),
  constraint stock_items_name_present check (length(btrim(item_name)) between 1 and 120),
  constraint stock_items_quantity_valid check (quantity > 0 and quantity <= 9999),
  constraint stock_items_unit_length check (unit is null or length(unit) <= 60),
  constraint stock_items_note_length check (note is null or length(note) <= 300)
);

create index if not exists idx_stock_items_current on stock_items(supplier_id) where order_id is null;
create index if not exists idx_stock_items_order on stock_items(order_id);
create index if not exists idx_stock_orders_supplier on stock_orders(supplier_id, placed_at desc);

drop trigger if exists trg_stock_suppliers_updated on stock_suppliers;
create trigger trg_stock_suppliers_updated before update on stock_suppliers
  for each row execute procedure set_updated_at();

drop trigger if exists trg_stock_items_updated on stock_items;
create trigger trg_stock_items_updated before update on stock_items
  for each row execute procedure set_updated_at();

-- A placed order is a record: its lines can't be edited or deleted, and the
-- order itself can't be changed or removed.
create or replace function stock_items_protect_placed() returns trigger
language plpgsql as $$
begin
  if old.order_id is not null then
    raise exception 'stock_items_placed_locked: items on a placed order can''t be changed';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists trg_stock_items_protect_placed on stock_items;
create trigger trg_stock_items_protect_placed before update or delete on stock_items
  for each row execute procedure stock_items_protect_placed();

create or replace function stock_orders_protect() returns trigger
language plpgsql as $$
begin
  raise exception 'stock_orders_locked: placed orders can''t be changed or deleted';
end $$;

drop trigger if exists trg_stock_orders_protect on stock_orders;
create trigger trg_stock_orders_protect before update or delete on stock_orders
  for each row execute procedure stock_orders_protect();

-- ---------------------------------------------------------------------------
-- Mark as placed (one transaction)
-- ---------------------------------------------------------------------------
-- Creates the order and moves the listed items onto it together. Only the
-- items the person was looking at are ordered — anything added meanwhile
-- stays on the list. Calling it again with the same request key returns
-- the same order. Runs with the caller's own permissions (RLS applies).

create or replace function place_stock_order(
  p_supplier_id uuid,
  p_item_ids uuid[],
  p_request_key uuid,
  p_placed_on date,
  p_method text,
  p_reference text
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_order uuid;
  v_count integer;
begin
  select id into v_order from stock_orders where request_key = p_request_key;
  if v_order is not null then
    return v_order;
  end if;

  insert into stock_orders (supplier_id, placed_on, placed_by, method, reference, request_key)
  values (p_supplier_id, p_placed_on, auth.uid(), p_method, nullif(btrim(coalesce(p_reference, '')), ''), p_request_key)
  on conflict (request_key) do nothing
  returning id into v_order;

  if v_order is null then
    select id into v_order from stock_orders where request_key = p_request_key;
    return v_order;
  end if;

  update stock_items
     set order_id = v_order, updated_by = auth.uid()
   where id = any(p_item_ids)
     and supplier_id = p_supplier_id
     and order_id is null;
  get diagnostics v_count = row_count;

  if v_count = 0 then
    raise exception 'stock_order_nothing_to_place: these items have already been ordered';
  end if;

  return v_order;
end $$;

-- ---------------------------------------------------------------------------
-- The three existing suppliers
-- ---------------------------------------------------------------------------
-- How they're ordered comes from the existing Stock Orders page (Gilmours
-- and Qizzle on their websites, Clean Boss by email). Website addresses,
-- emails and phone numbers are left blank to be filled in, not guessed.

insert into stock_suppliers (name, order_method, legacy_key) values
  ('Gilmours', 'website', 'gilmours'),
  ('Qizzle', 'website', 'qizzle'),
  ('Clean Boss', 'email', 'clean_boss')
on conflict (legacy_key) do nothing;

-- ---------------------------------------------------------------------------
-- Copy across anything from 0027, if its tables exist
-- ---------------------------------------------------------------------------

do $$
begin
  if to_regclass('public.stock_order_settings') is not null then
    execute $q$
      update stock_suppliers s
         set order_email = st.clean_boss_email
        from stock_order_settings st
       where s.legacy_key = 'clean_boss'
         and s.order_email is null
         and nullif(btrim(st.clean_boss_email), '') is not null
    $q$;
  end if;

  if to_regclass('public.stock_order_items') is not null
     and not exists (select 1 from stock_items) then
    -- One placed order per supplier + ordered_at (0027 marked a whole order
    -- placed in one go, so its items share a timestamp).
    execute $q$
      insert into stock_orders (supplier_id, placed_on, placed_at, placed_by, method, request_key)
      select s.id,
             (o.ordered_at at time zone 'Pacific/Auckland')::date,
             o.ordered_at,
             o.ordered_by,
             s.order_method,
             gen_random_uuid()
        from (select supplier::text as supplier, ordered_at, min(ordered_by::text)::uuid as ordered_by
                from stock_order_items
               where status = 'ordered' and ordered_at is not null
               group by supplier, ordered_at) o
        join stock_suppliers s on s.legacy_key = o.supplier
    $q$;

    execute $q$
      insert into stock_items (supplier_id, order_id, item_name, quantity, unit, note, created_at, created_by)
      select s.id,
             case when i.status = 'ordered' then o.id end,
             i.item_name,
             greatest(i.quantity, 0.01),
             nullif(btrim(coalesce(i.unit, '')), ''),
             nullif(btrim(coalesce(i.notes, '')), ''),
             i.created_at,
             i.created_by
        from stock_order_items i
        join stock_suppliers s on s.legacy_key = i.supplier::text
        left join stock_orders o on o.supplier_id = s.id and o.placed_at = i.ordered_at
       where i.status = 'pending' or o.id is not null
    $q$;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Access: the same "any signed-in Beach Kids user" rule as every other
-- table (0002_rls.sql). Editing and archiving suppliers is limited to
-- authorised management in the app (profiles.role = 'admin').
-- ---------------------------------------------------------------------------

alter table stock_suppliers enable row level security;
alter table stock_items enable row level security;
alter table stock_orders enable row level security;

drop policy if exists "authenticated_all_stock_suppliers" on stock_suppliers;
create policy "authenticated_all_stock_suppliers" on stock_suppliers
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

drop policy if exists "authenticated_all_stock_items" on stock_items;
create policy "authenticated_all_stock_items" on stock_items
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

drop policy if exists "authenticated_all_stock_orders" on stock_orders;
create policy "authenticated_all_stock_orders" on stock_orders
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

revoke all on function place_stock_order(uuid, uuid[], uuid, date, text, text) from public, anon;
grant execute on function place_stock_order(uuid, uuid[], uuid, date, text, text) to authenticated;
