-- 0087: Order list by room.
--
-- Each line on the order list can now say who it's for: a room (Tainui,
-- Ohinemuri, Pukewa) or Centre (supplies used across Beach Kids). The same
-- stock-list product can be on the list once per room, with separate
-- quantities; the Supplier view adds them up for ordering.
--
-- Room is stored on the order-list line only. It's separate from a
-- product's category (stock_products.category_id) and from where it's
-- counted in a stocktake (stock_count_item_locations).
--
-- Existing lines are NOT given a room: they show under "Needs a room" until
-- someone chooses one. Nothing is moved to Centre automatically, and no
-- quantity, supplier, price or placed order changes.
--
-- Run after 0085 (it updates stocktake_add_to_order_list). Safe to run more
-- than once.

alter table public.stock_items add column if not exists order_room_id uuid references public.roster_rooms(id) on delete set null;
alter table public.stock_items add column if not exists for_centre boolean not null default false;
do $$ begin
  alter table public.stock_items add constraint stock_items_room_or_centre check (not (for_centre and order_room_id is not null));
exception when duplicate_object then null; end $$;

-- One open line per product PER ROOM (was: per product). Lines with no room
-- yet share the "unassigned" slot, which matches the old rule exactly.
create unique index if not exists stock_items_one_line_per_product_room
  on public.stock_items (product_id, (coalesce(order_room_id::text, case when for_centre then 'centre' else 'unassigned' end)))
  where order_id is null and product_id is not null;
drop index if exists public.stock_items_one_line_per_product;
create index if not exists idx_stock_items_room on public.stock_items (order_room_id) where order_id is null;

-- ---------------------------------------------------------------------------
-- Changing a line's room. If that room already has the same product, the
-- two lines are combined (quantities added) instead of failing.
-- ---------------------------------------------------------------------------
create or replace function public.stock_item_set_room(p_item_id uuid, p_room_id uuid, p_centre boolean)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_line stock_items%rowtype;
  v_target stock_items%rowtype;
  v_slot text := coalesce(p_room_id::text, case when coalesce(p_centre, false) then 'centre' else 'unassigned' end);
  v_total numeric;
begin
  if auth.uid() is null then
    raise exception 'stock_room_not_signed_in';
  end if;
  if coalesce(p_centre, false) and p_room_id is not null then
    raise exception 'stock_room_or_centre';
  end if;
  if p_room_id is not null and not exists (select 1 from roster_rooms where id = p_room_id) then
    raise exception 'stock_room_missing';
  end if;
  select * into v_line from stock_items where id = p_item_id for update;
  if not found then
    raise exception 'stock_item_missing';
  end if;
  if v_line.order_id is not null then
    raise exception 'stock_items_placed_locked: items on a placed order can''t be changed';
  end if;

  if v_line.product_id is not null then
    select * into v_target from stock_items
     where product_id = v_line.product_id and order_id is null and id <> v_line.id
       and coalesce(order_room_id::text, case when for_centre then 'centre' else 'unassigned' end) = v_slot
     for update;
    if found then
      v_total := round(v_target.quantity + v_line.quantity, 2);
      if v_total > 9999 then
        raise exception 'stock_room_merge_too_many';
      end if;
      update stock_items set quantity = v_total, updated_by = auth.uid() where id = v_target.id;
      delete from stock_items where id = v_line.id;
      return jsonb_build_object('item_id', v_target.id, 'quantity', v_total, 'merged', true);
    end if;
  end if;

  update stock_items
     set order_room_id = p_room_id, for_centre = coalesce(p_centre, false), updated_by = auth.uid()
   where id = v_line.id;
  return jsonb_build_object('item_id', v_line.id, 'quantity', v_line.quantity, 'merged', false);
end $$;
grant execute on function public.stock_item_set_room(uuid, uuid, boolean) to authenticated;
revoke execute on function public.stock_item_set_room(uuid, uuid, boolean) from anon;

-- ---------------------------------------------------------------------------
-- Stocktake → order list, now that a product can be on the list for several
-- rooms. "Already on the order list" is the total across every room; what a
-- stocktake adds goes on the product's line with no room ("Needs a room"),
-- for someone to assign. Otherwise unchanged from 0085.
-- ---------------------------------------------------------------------------
create or replace function public.stocktake_add_to_order_list(
  p_stocktake_id uuid,
  p_product_id uuid,
  p_quantity numeric,
  p_expected_on_list numeric,
  p_on_hand numeric,
  p_target numeric,
  p_suggested numeric)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_status text;
  v_prev stocktake_order_additions%rowtype;
  v_p stock_products%rowtype;
  v_supplier_archived timestamptz;
  v_supplier_name text;
  v_line_id uuid;
  v_line_qty numeric;
  v_on_list numeric;
  v_after numeric;
  v_add uuid;
  v_item uuid;
  v_q numeric := round(p_quantity, 2);
begin
  if auth.uid() is null then
    raise exception 'stocktake_not_signed_in';
  end if;
  select status into v_status from stocktakes where id = p_stocktake_id;
  if v_status is distinct from 'completed' then
    return jsonb_build_object('status', 'not_finished');
  end if;
  if not exists (select 1 from stocktake_lines where stocktake_id = p_stocktake_id and product_id = p_product_id) then
    return jsonb_build_object('status', 'not_in_count');
  end if;
  select * into v_prev from stocktake_order_additions where stocktake_id = p_stocktake_id and product_id = p_product_id;
  if found then
    return jsonb_build_object('status', 'already_added', 'quantity', v_prev.quantity_added, 'line_quantity', v_prev.line_quantity_after, 'item_id', v_prev.stock_item_id);
  end if;
  if v_q is null or v_q <= 0 or v_q > 9999 then
    return jsonb_build_object('status', 'bad_quantity');
  end if;
  select * into v_p from stock_products where id = p_product_id;
  if not found or v_p.archived_at is not null then
    return jsonb_build_object('status', 'product_archived');
  end if;
  select archived_at, name into v_supplier_archived, v_supplier_name from stock_suppliers where id = v_p.supplier_id;
  if v_supplier_archived is not null then
    return jsonb_build_object('status', 'supplier_archived');
  end if;

  -- Lock every open line for this product, then total them across rooms.
  perform 1 from stock_items where product_id = p_product_id and order_id is null for update;
  select coalesce(sum(quantity), 0) into v_on_list from stock_items where product_id = p_product_id and order_id is null;
  if v_on_list <> coalesce(p_expected_on_list, 0) then
    return jsonb_build_object('status', 'list_changed', 'on_list', v_on_list);
  end if;
  select id, quantity into v_line_id, v_line_qty from stock_items
   where product_id = p_product_id and order_id is null and order_room_id is null and not for_centre;
  v_after := round(coalesce(v_line_qty, 0) + v_q, 2);
  if v_after > 9999 then
    return jsonb_build_object('status', 'bad_quantity');
  end if;

  insert into stocktake_order_additions (
    stocktake_id, product_id, product_name, supplier_name, order_unit, quantity_added, on_list_before,
    line_quantity_after, on_hand, target_quantity, suggested_quantity, created_by)
  values (p_stocktake_id, p_product_id, v_p.name, v_supplier_name, v_p.order_unit, v_q, v_on_list,
    round(v_on_list + v_q, 2), p_on_hand, p_target, p_suggested, auth.uid())
  on conflict (stocktake_id, product_id) do nothing
  returning id into v_add;
  if v_add is null then
    select * into v_prev from stocktake_order_additions where stocktake_id = p_stocktake_id and product_id = p_product_id;
    return jsonb_build_object('status', 'already_added', 'quantity', v_prev.quantity_added, 'line_quantity', v_prev.line_quantity_after, 'item_id', v_prev.stock_item_id);
  end if;

  if v_line_id is not null then
    update stock_items set quantity = v_after, updated_by = auth.uid() where id = v_line_id and order_id is null;
    v_item := v_line_id;
  else
    insert into stock_items (supplier_id, product_id, item_name, unit, quantity, unit_price_nzd, unit_price_gst, pack_quantity, pack_item, created_by, updated_by)
    values (v_p.supplier_id, v_p.id, v_p.name, v_p.order_unit, v_after, v_p.price_nzd,
            case when v_p.price_nzd is null then null else coalesce(v_p.price_gst, 'unknown') end,
            v_p.pack_quantity, v_p.pack_item, auth.uid(), auth.uid())
    returning id into v_item;
  end if;
  update stocktake_order_additions set stock_item_id = v_item where id = v_add;

  -- line_quantity is the product's total on the order list (all rooms) afterwards.
  return jsonb_build_object('status', 'added', 'quantity', v_q, 'line_quantity', round(v_on_list + v_q, 2), 'item_id', v_item, 'combined', v_on_list > 0, 'needs_room', true);
end $$;
