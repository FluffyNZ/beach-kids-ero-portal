-- 0085: Stocktake — what we physically counted on a particular date.
--
-- Builds on the existing stock list (0079–0081). It does NOT create a second
-- catalogue: every counted item is an existing stock_products row, and
-- shortages go onto the existing order list (stock_items with no order).
--
-- Adds:
--   stock_categories            editable categories (5 starting points below)
--   stock_locations             editable places where stock is counted
--   stock_products.category_id  a product's category (separate from where it's kept)
--   stock_count_items           "Include in stocktake" + counting unit, target, conversion
--   stock_count_item_locations  where each tracked product is counted (one or more)
--   stocktakes                  one row per count (in progress / completed / discarded)
--   stocktake_lines             one row per product + location in a count, with a
--                               snapshot of names/units/targets so later edits to
--                               the catalogue never rewrite an old count
--   stocktake_order_additions   what a count added to the order list (once per product)
--   start_stocktake()           starts (or resumes) a count, atomically
--   stocktake_add_to_order_list()  adds one shortage to the existing draft order list
--
-- Nothing here places an order or contacts a supplier.
-- Existing products, suppliers, order list lines and placed orders are not changed.
-- The only rows added are the five starting category names, and only if there
-- are no categories yet. No products, quantities, locations or targets are seeded.
-- Safe to run more than once.

-- Who counts as authorised management (same rule as the app: profiles.role = 'admin').
create or replace function public.stock_is_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

-- ---------------------------------------------------------------------------
-- Categories and locations
-- ---------------------------------------------------------------------------
create table if not exists public.stock_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  updated_by uuid references public.profiles(id),
  constraint stock_categories_name_present check (length(btrim(name)) between 1 and 60)
);
create unique index if not exists stock_categories_unique_active on public.stock_categories (lower(btrim(name))) where archived_at is null;

create table if not exists public.stock_locations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sort_order integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  updated_by uuid references public.profiles(id),
  constraint stock_locations_name_present check (length(btrim(name)) between 1 and 60)
);
create unique index if not exists stock_locations_unique_active on public.stock_locations (lower(btrim(name))) where archived_at is null;

-- The five starting categories — editable, and only added to an empty table.
insert into public.stock_categories (name, sort_order)
select v.name, v.sort_order
from (values ('Hygiene & paper', 10), ('Cleaning & laundry', 20), ('Pantry & baking', 30), ('Fresh food & bread', 40), ('Art & learning resources', 50)) as v(name, sort_order)
where not exists (select 1 from public.stock_categories);

alter table public.stock_products add column if not exists category_id uuid references public.stock_categories(id) on delete set null;

-- ---------------------------------------------------------------------------
-- What we count
-- ---------------------------------------------------------------------------
create table if not exists public.stock_count_items (
  product_id uuid primary key references public.stock_products(id) on delete cascade,
  -- "Include in stocktake". Turning it off keeps the settings for later.
  included boolean not null default true,
  -- What one counted unit is: box, roll, loaf, bottle, kg …
  count_unit text not null,
  -- e.g. kg or litres: allow 2.5
  decimals_allowed boolean not null default false,
  -- Optional centre-wide target, in counting units.
  target_quantity numeric,
  -- Optional: how many counting units are in one of the supplier's order units
  -- (stock_products.order_unit), e.g. 6 boxes per carton. Empty = not known.
  count_per_order_unit numeric,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  updated_by uuid references public.profiles(id),
  constraint stock_count_items_unit_present check (length(btrim(count_unit)) between 1 and 30),
  constraint stock_count_items_target_valid check (target_quantity is null or (target_quantity >= 0 and target_quantity <= 100000)),
  constraint stock_count_items_conversion_valid check (count_per_order_unit is null or (count_per_order_unit > 0 and count_per_order_unit <= 100000))
);

create table if not exists public.stock_count_item_locations (
  product_id uuid not null references public.stock_count_items(product_id) on delete cascade,
  location_id uuid not null references public.stock_locations(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (product_id, location_id)
);
create index if not exists idx_stock_count_item_locations_location on public.stock_count_item_locations (location_id);

-- ---------------------------------------------------------------------------
-- Counts
-- ---------------------------------------------------------------------------
create table if not exists public.stocktakes (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'in_progress',
  -- 'all' = every location with tracked stock; 'selected' = a quick count
  scope text not null,
  location_ids uuid[] not null default '{}',
  location_names text[] not null default '{}',
  started_at timestamptz not null default now(),
  started_by uuid references public.profiles(id),
  completed_at timestamptz,
  completed_by uuid references public.profiles(id),
  note text,
  request_key uuid not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stocktakes_status_valid check (status in ('in_progress', 'completed', 'discarded')),
  constraint stocktakes_scope_valid check (scope in ('all', 'selected')),
  constraint stocktakes_note_length check (note is null or length(note) <= 500)
);
-- Only one count can be in progress at a time (everyone resumes the same one).
create unique index if not exists stocktakes_one_in_progress on public.stocktakes ((true)) where status = 'in_progress';
create index if not exists idx_stocktakes_started on public.stocktakes (started_at desc);

create table if not exists public.stocktake_lines (
  id uuid primary key default gen_random_uuid(),
  stocktake_id uuid not null references public.stocktakes(id) on delete cascade,
  product_id uuid references public.stock_products(id) on delete set null,
  location_id uuid references public.stock_locations(id) on delete set null,
  -- false = the product is also kept here, but this location wasn't part of the walk
  in_walk boolean not null,
  -- Snapshot at the start of the count.
  product_name text not null,
  category_name text,
  category_sort integer,
  location_name text not null,
  location_sort integer not null default 0,
  count_unit text not null,
  decimals_allowed boolean not null default false,
  target_quantity numeric,
  count_per_order_unit numeric,
  order_unit text,
  pack_quantity integer,
  pack_item text,
  supplier_id uuid,
  supplier_name text,
  -- The count. Null = not counted (skipped). 0 = counted, none found.
  quantity numeric,
  counted_at timestamptz,
  counted_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stocktake_lines_quantity_valid check (quantity is null or (quantity >= 0 and quantity <= 100000)),
  constraint stocktake_lines_once unique (stocktake_id, product_id, location_id)
);
create index if not exists idx_stocktake_lines_stocktake on public.stocktake_lines (stocktake_id);

create table if not exists public.stocktake_order_additions (
  id uuid primary key default gen_random_uuid(),
  stocktake_id uuid not null references public.stocktakes(id) on delete cascade,
  product_id uuid references public.stock_products(id) on delete set null,
  product_name text not null,
  supplier_name text,
  order_unit text,
  -- Order units added to the order list by this count.
  quantity_added numeric not null,
  -- What was already on the order list, and the line's quantity afterwards.
  on_list_before numeric not null default 0,
  line_quantity_after numeric not null,
  -- Context at the time (counting units): what was on hand, the target, and the suggestion (order units; null = entered by hand).
  on_hand numeric,
  target_quantity numeric,
  suggested_quantity numeric,
  stock_item_id uuid references public.stock_items(id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  constraint stocktake_order_additions_quantity_valid check (quantity_added > 0 and quantity_added <= 9999),
  -- A count adds a product's shortage once, however many times "Add" is tapped.
  constraint stocktake_order_additions_once unique (stocktake_id, product_id)
);

-- ---------------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------------
drop trigger if exists trg_stock_categories_updated on public.stock_categories;
create trigger trg_stock_categories_updated before update on public.stock_categories for each row execute function public.set_updated_at();
drop trigger if exists trg_stock_locations_updated on public.stock_locations;
create trigger trg_stock_locations_updated before update on public.stock_locations for each row execute function public.set_updated_at();
drop trigger if exists trg_stock_count_items_updated on public.stock_count_items;
create trigger trg_stock_count_items_updated before update on public.stock_count_items for each row execute function public.set_updated_at();

create or replace function public.stocktakes_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'stocktake_locked: counts are kept for history';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'in_progress' then
      raise exception 'stocktake_must_start_in_progress';
    end if;
    new.completed_at := null;
    new.completed_by := null;
    return new;
  end if;
  if old.status <> 'in_progress' then
    raise exception 'stocktake_locked: this count is finished and can''t be changed';
  end if;
  if new.scope is distinct from old.scope or new.location_ids is distinct from old.location_ids
     or new.location_names is distinct from old.location_names or new.started_at is distinct from old.started_at
     or new.started_by is distinct from old.started_by or new.request_key is distinct from old.request_key then
    raise exception 'stocktake_locked: the start of a count can''t be changed';
  end if;
  if new.status = 'completed' then
    if not exists (select 1 from stocktake_lines where stocktake_id = new.id and quantity is not null) then
      raise exception 'stocktake_nothing_counted';
    end if;
    new.completed_at := now();
    new.completed_by := auth.uid();
  elsif new.status = 'discarded' then
    if not stock_is_manager() then
      raise exception 'stocktake_discard_not_allowed';
    end if;
    new.completed_at := now();
    new.completed_by := auth.uid();
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_stocktakes_guard on public.stocktakes;
create trigger trg_stocktakes_guard before insert or update or delete on public.stocktakes for each row execute function public.stocktakes_guard();

create or replace function public.stocktake_lines_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_status text;
begin
  if tg_op = 'DELETE' then
    -- Only when the whole count is removed (not possible through the app).
    if exists (select 1 from stocktakes where id = old.stocktake_id) then
      raise exception 'stocktake_lines_locked';
    end if;
    return old;
  end if;
  select status into v_status from stocktakes where id = new.stocktake_id;
  if tg_op = 'INSERT' then
    if v_status is distinct from 'in_progress' then
      raise exception 'stocktake_locked: this count is finished and can''t be changed';
    end if;
    new.quantity := null;
    new.counted_at := null;
    new.counted_by := null;
    return new;
  end if;
  -- The snapshot never changes (a deleted product/location may only be cleared to null).
  if new.stocktake_id is distinct from old.stocktake_id or new.in_walk is distinct from old.in_walk
     or (new.product_id is distinct from old.product_id and new.product_id is not null)
     or (new.location_id is distinct from old.location_id and new.location_id is not null)
     or new.product_name is distinct from old.product_name or new.category_name is distinct from old.category_name
     or new.category_sort is distinct from old.category_sort or new.location_name is distinct from old.location_name
     or new.location_sort is distinct from old.location_sort or new.count_unit is distinct from old.count_unit
     or new.decimals_allowed is distinct from old.decimals_allowed or new.target_quantity is distinct from old.target_quantity
     or new.count_per_order_unit is distinct from old.count_per_order_unit or new.order_unit is distinct from old.order_unit
     or new.pack_quantity is distinct from old.pack_quantity or new.pack_item is distinct from old.pack_item
     or new.supplier_id is distinct from old.supplier_id or new.supplier_name is distinct from old.supplier_name then
    raise exception 'stocktake_line_snapshot_locked';
  end if;
  if new.quantity is distinct from old.quantity then
    if v_status is distinct from 'in_progress' then
      raise exception 'stocktake_locked: this count is finished and can''t be changed';
    end if;
    if not old.in_walk then
      raise exception 'stocktake_line_not_in_walk';
    end if;
    if new.quantity is not null and not old.decimals_allowed and new.quantity <> trunc(new.quantity) then
      raise exception 'stocktake_whole_numbers_only';
    end if;
    new.counted_at := case when new.quantity is null then null else now() end;
    new.counted_by := case when new.quantity is null then null else auth.uid() end;
  else
    new.counted_at := old.counted_at;
    new.counted_by := old.counted_by;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_stocktake_lines_guard on public.stocktake_lines;
create trigger trg_stocktake_lines_guard before insert or update or delete on public.stocktake_lines for each row execute function public.stocktake_lines_guard();

create or replace function public.stocktake_order_additions_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from stocktakes where id = old.stocktake_id) then
      raise exception 'stocktake_additions_locked';
    end if;
    return old;
  end if;
  -- Only the link to the order list line may be filled in (or cleared when that line is deleted).
  if (to_jsonb(new) - 'stock_item_id' - 'product_id') is distinct from (to_jsonb(old) - 'stock_item_id' - 'product_id')
     or (new.product_id is distinct from old.product_id and new.product_id is not null)
     or (old.stock_item_id is not null and new.stock_item_id is not null and new.stock_item_id <> old.stock_item_id) then
    raise exception 'stocktake_additions_locked';
  end if;
  return new;
end $$;
drop trigger if exists trg_stocktake_order_additions_guard on public.stocktake_order_additions;
create trigger trg_stocktake_order_additions_guard before update or delete on public.stocktake_order_additions for each row execute function public.stocktake_order_additions_guard();

-- ---------------------------------------------------------------------------
-- Starting a count
-- ---------------------------------------------------------------------------
-- p_location_ids empty/null = every location with tracked stock. Returns the
-- count's id; if a count is already in progress, returns that one instead
-- (everyone resumes the same count). Repeating the same request_key returns
-- the same count.
create or replace function public.start_stocktake(p_request_key uuid, p_location_ids uuid[])
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_id uuid;
  v_scope text;
  v_locs uuid[];
  v_names text[];
  v_lines integer;
begin
  if auth.uid() is null then
    raise exception 'stocktake_not_signed_in';
  end if;
  select id into v_id from stocktakes where request_key = p_request_key or status = 'in_progress'
   order by (request_key = p_request_key) desc limit 1;
  if v_id is not null then
    return v_id;
  end if;

  if p_location_ids is null or cardinality(p_location_ids) = 0 then
    v_scope := 'all';
    select array_agg(l.id order by l.sort_order, lower(l.name)), array_agg(l.name order by l.sort_order, lower(l.name))
      into v_locs, v_names
      from stock_locations l
     where l.archived_at is null
       and exists (
         select 1 from stock_count_item_locations il
           join stock_count_items ci on ci.product_id = il.product_id and ci.included
           join stock_products p on p.id = ci.product_id and p.archived_at is null
          where il.location_id = l.id);
  else
    v_scope := 'selected';
    select array_agg(l.id order by l.sort_order, lower(l.name)), array_agg(l.name order by l.sort_order, lower(l.name))
      into v_locs, v_names
      from stock_locations l
     where l.id = any(p_location_ids) and l.archived_at is null;
  end if;
  if v_locs is null then
    raise exception 'stocktake_nothing_to_count';
  end if;

  begin
    insert into stocktakes (status, scope, location_ids, location_names, started_by, request_key)
    values ('in_progress', v_scope, v_locs, v_names, auth.uid(), p_request_key)
    returning id into v_id;
  exception when unique_violation then
    -- Someone started a count at the same moment: join theirs.
    select id into v_id from stocktakes where request_key = p_request_key or status = 'in_progress'
     order by (request_key = p_request_key) desc limit 1;
    return v_id;
  end;

  -- Every location of every tracked product that's kept in at least one of the
  -- walk's locations — the others are recorded as "not in this walk" so a
  -- partial walk never looks like a centre total.
  insert into stocktake_lines (
    stocktake_id, product_id, location_id, in_walk, product_name, category_name, category_sort,
    location_name, location_sort, count_unit, decimals_allowed, target_quantity, count_per_order_unit,
    order_unit, pack_quantity, pack_item, supplier_id, supplier_name)
  select v_id, p.id, l.id, l.id = any(v_locs), p.name, c.name, c.sort_order,
         l.name, l.sort_order, ci.count_unit, ci.decimals_allowed, ci.target_quantity, ci.count_per_order_unit,
         p.order_unit, p.pack_quantity, p.pack_item, s.id, s.name
    from stock_count_items ci
    join stock_products p on p.id = ci.product_id and p.archived_at is null
    join stock_suppliers s on s.id = p.supplier_id
    join stock_count_item_locations il on il.product_id = ci.product_id
    join stock_locations l on l.id = il.location_id and l.archived_at is null
    left join stock_categories c on c.id = p.category_id and c.archived_at is null
   where ci.included
     and exists (select 1 from stock_count_item_locations il2 where il2.product_id = ci.product_id and il2.location_id = any(v_locs));
  get diagnostics v_lines = row_count;
  if v_lines = 0 then
    raise exception 'stocktake_nothing_to_count';
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Adding a shortage to the existing order list
-- ---------------------------------------------------------------------------
-- Adds p_quantity (in the product's order unit) to the product's line on the
-- draft order list, or starts that line. Only for a finished count, once per
-- product per count. p_expected_on_list is what the person saw on the order
-- list; if it has changed since, nothing is added and the current amount is
-- returned so the screen can be refreshed. Never places or sends an order.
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

  select id, quantity into v_line_id, v_line_qty from stock_items
   where product_id = p_product_id and order_id is null
   for update;
  v_on_list := coalesce(v_line_qty, 0);
  if v_on_list <> coalesce(p_expected_on_list, 0) then
    return jsonb_build_object('status', 'list_changed', 'on_list', v_on_list);
  end if;
  v_after := round(v_on_list + v_q, 2);
  if v_after > 9999 then
    return jsonb_build_object('status', 'bad_quantity');
  end if;

  insert into stocktake_order_additions (
    stocktake_id, product_id, product_name, supplier_name, order_unit, quantity_added, on_list_before,
    line_quantity_after, on_hand, target_quantity, suggested_quantity, created_by)
  values (p_stocktake_id, p_product_id, v_p.name, v_supplier_name, v_p.order_unit, v_q, v_on_list,
    v_after, p_on_hand, p_target, p_suggested, auth.uid())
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

  return jsonb_build_object('status', 'added', 'quantity', v_q, 'line_quantity', v_after, 'item_id', v_item, 'combined', v_line_id is not null);
end $$;

-- ---------------------------------------------------------------------------
-- Access: everyone signed in can see stock and count; only authorised
-- management (admin) can change categories, locations and what's counted.
-- ---------------------------------------------------------------------------
alter table public.stock_categories enable row level security;
alter table public.stock_locations enable row level security;
alter table public.stock_count_items enable row level security;
alter table public.stock_count_item_locations enable row level security;
alter table public.stocktakes enable row level security;
alter table public.stocktake_lines enable row level security;
alter table public.stocktake_order_additions enable row level security;

do $$
declare t text;
begin
  foreach t in array array['stock_categories', 'stock_locations', 'stock_count_items', 'stock_count_item_locations'] loop
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_manage', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_read', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.stock_is_manager()) with check (public.stock_is_manager())', t || '_manage', t);
  end loop;
  foreach t in array array['stocktakes', 'stocktake_lines', 'stocktake_order_additions'] loop
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_read', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (true)', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (true) with check (true)', t || '_update', t);
  end loop;
end $$;

grant execute on function public.stock_is_manager() to authenticated;
grant execute on function public.start_stocktake(uuid, uuid[]) to authenticated;
grant execute on function public.stocktake_add_to_order_list(uuid, uuid, numeric, numeric, numeric, numeric, numeric) to authenticated;
revoke execute on function public.start_stocktake(uuid, uuid[]) from anon;
revoke execute on function public.stocktake_add_to_order_list(uuid, uuid, numeric, numeric, numeric, numeric, numeric) from anon;
