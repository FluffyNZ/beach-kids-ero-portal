-- Beach Kids ERO Self-Audit Portal
-- Migration 0080: Stock items get a product photo, a link to the supplier's
-- product page and the price Beach Kids pays.
--
-- Run in the Supabase SQL editor after 0079. Safe to run more than once.
-- Changes no existing rows.
--
--   stock_products   + product_url, photo, NZD price per ordering unit,
--                      GST basis, when the price was last checked and
--                      whether it came from the website or was entered by us
--   stock_items      + the price per unit at the time. Lines on the order
--                      list follow the stock item's price; once an order is
--                      placed its lines are locked (0068), so past orders keep
--                      the price and pack size recorded when they were placed.
--   stock-photos     a private storage bucket for product photos (signed
--                      links, like staff photos).

alter table stock_products add column if not exists product_url text;
alter table stock_products add column if not exists photo_storage_path text;
alter table stock_products add column if not exists photo_source text;
alter table stock_products add column if not exists price_nzd numeric(10,2);
alter table stock_products add column if not exists price_gst text;
alter table stock_products add column if not exists price_checked_on date;
alter table stock_products add column if not exists price_source text;
alter table stock_products add column if not exists website_checked_at timestamptz;

alter table stock_products drop constraint if exists stock_products_url_valid;
alter table stock_products add constraint stock_products_url_valid
  check (product_url is null or (product_url ~* '^https?://' and length(product_url) <= 2000));
alter table stock_products drop constraint if exists stock_products_photo_source_valid;
alter table stock_products add constraint stock_products_photo_source_valid
  check (photo_source is null or photo_source in ('website', 'upload'));
alter table stock_products drop constraint if exists stock_products_price_valid;
alter table stock_products add constraint stock_products_price_valid check (
  (price_nzd is null and price_gst is null and price_source is null)
  -- coalesce(…, false): a missing GST basis or source must fail the check, not pass as unknown.
  or coalesce(price_nzd >= 0 and price_nzd < 100000
      and price_gst in ('incl', 'excl', 'unknown')
      and price_source in ('website', 'manual'), false)
);

alter table stock_items add column if not exists unit_price_nzd numeric(10,2);
alter table stock_items add column if not exists unit_price_gst text;
alter table stock_items drop constraint if exists stock_items_unit_price_valid;
alter table stock_items add constraint stock_items_unit_price_valid check (
  (unit_price_nzd is null and unit_price_gst is null)
  or coalesce(unit_price_nzd >= 0 and unit_price_nzd < 100000 and unit_price_gst in ('incl', 'excl', 'unknown'), false)
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('stock-photos', 'stock-photos', false, 10485760, array['image/png', 'image/jpeg', 'image/jpg', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "stock_photos_bucket_select_authenticated" on storage.objects;
create policy "stock_photos_bucket_select_authenticated" on storage.objects
  for select using (bucket_id = 'stock-photos' and auth.role() = 'authenticated');
drop policy if exists "stock_photos_bucket_insert_authenticated" on storage.objects;
create policy "stock_photos_bucket_insert_authenticated" on storage.objects
  for insert with check (bucket_id = 'stock-photos' and auth.role() = 'authenticated');
drop policy if exists "stock_photos_bucket_update_authenticated" on storage.objects;
create policy "stock_photos_bucket_update_authenticated" on storage.objects
  for update using (bucket_id = 'stock-photos' and auth.role() = 'authenticated');
drop policy if exists "stock_photos_bucket_delete_authenticated" on storage.objects;
create policy "stock_photos_bucket_delete_authenticated" on storage.objects
  for delete using (bucket_id = 'stock-photos' and auth.role() = 'authenticated');
