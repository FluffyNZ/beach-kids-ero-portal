-- Beach Kids ERO Self-Audit Portal
-- Migration 0081: what a stock item is sold as, with an optional pack size —
-- e.g. sold as a pack of 6 bottles, or a carton of 16 packs.
--
-- Run in the Supabase SQL editor after 0080. Safe to run more than once.
-- Changes no existing rows.
--
--   stock_products.order_unit    stays the "Sold as" unit: each, pack, box,
--                                carton, bottle, roll, or a custom word
--   stock_products.pack_quantity / pack_item
--                                optional pack size: 6 + "bottles"
--   stock_items.pack_quantity / pack_item
--                                the pack size on each order line, fixed once
--                                the order is placed (like the price, 0080)

alter table stock_products add column if not exists pack_quantity integer;
alter table stock_products add column if not exists pack_item text;
alter table stock_products drop constraint if exists stock_products_pack_valid;
alter table stock_products add constraint stock_products_pack_valid check (
  (pack_quantity is null or pack_quantity between 1 and 100000)
  and (pack_item is null or (pack_quantity is not null and length(btrim(pack_item)) between 1 and 40))
);

alter table stock_items add column if not exists pack_quantity integer;
alter table stock_items add column if not exists pack_item text;
alter table stock_items drop constraint if exists stock_items_pack_valid;
alter table stock_items add constraint stock_items_pack_valid check (
  (pack_quantity is null or pack_quantity between 1 and 100000)
  and (pack_item is null or (pack_quantity is not null and length(pack_item) <= 40))
);

-- The same product can now be saved as, say, a pack of 6 and a pack of 12.
drop index if exists stock_products_unique_active;
create unique index if not exists stock_products_unique_active
  on stock_products (supplier_id, lower(btrim(name)), lower(btrim(order_unit)), coalesce(pack_quantity, 0))
  where archived_at is null;
