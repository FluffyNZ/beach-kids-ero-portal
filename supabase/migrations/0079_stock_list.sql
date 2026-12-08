-- Beach Kids ERO Self-Audit Portal
-- Migration 0079: Stock list — the products Beach Kids buys, set up once
-- and reused for every order.
--
-- Run in the Supabase SQL editor after 0078. Safe to run more than once.
-- Changes no existing rows: suppliers, list items and past orders stay as
-- they are. Placed orders keep their own copy of each item's name and pack
-- size, so editing or removing a stock item never changes order history.
--
--   stock_products       one row per product, e.g. "Wet wipes", ordered as
--                        a 12-pack from Clean Boss
--   stock_items.product_id
--                        links an order-list line to its stock item. While a
--                        product is on the order list it has one line only.
--
-- This is a list of what we buy, not a shelf count: nothing here tracks how
-- many are in the cupboard.

create table if not exists stock_products (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references stock_suppliers(id) on delete restrict,
  -- What staff call it, e.g. "Large gloves".
  name text not null,
  -- How it's ordered: each, carton, 6-pack, 12-pack, …
  order_unit text not null,
  -- Optional: the supplier's exact product name and code.
  supplier_product_name text,
  product_code text,
  notes text,
  archived_at timestamptz,
  archived_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references profiles(id),
  updated_by uuid references profiles(id),
  constraint stock_products_name_present check (length(btrim(name)) between 1 and 120),
  constraint stock_products_unit_present check (length(btrim(order_unit)) between 1 and 60),
  constraint stock_products_supplier_name_length check (supplier_product_name is null or length(supplier_product_name) <= 200),
  constraint stock_products_code_length check (product_code is null or length(product_code) <= 60),
  constraint stock_products_notes_length check (notes is null or length(notes) <= 500)
);

-- The same product (name + how it's ordered) can't be saved twice for one supplier.
create unique index if not exists stock_products_unique_active
  on stock_products (supplier_id, lower(btrim(name)), lower(btrim(order_unit)))
  where archived_at is null;
create index if not exists idx_stock_products_supplier on stock_products(supplier_id) where archived_at is null;

drop trigger if exists trg_stock_products_updated on stock_products;
create trigger trg_stock_products_updated before update on stock_products
  for each row execute procedure set_updated_at();

alter table stock_items add column if not exists product_id uuid references stock_products(id) on delete set null;

-- One order-list line per stock item: adding gloves again adjusts the
-- existing line instead of creating a duplicate. Lines already ordered
-- aren't affected.
create unique index if not exists stock_items_one_line_per_product
  on stock_items (product_id)
  where order_id is null and product_id is not null;

-- Same access rule as the other Stock Orders tables (0068).
alter table stock_products enable row level security;
drop policy if exists "authenticated_all_stock_products" on stock_products;
create policy "authenticated_all_stock_products" on stock_products
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
