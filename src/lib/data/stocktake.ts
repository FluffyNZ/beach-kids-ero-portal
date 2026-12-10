import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getProfilesMap, isAuthorisedManagement } from "./profiles";
import type { StockCategory, StockLocation, StocktakeAddition, StocktakeLine, StocktakeStatus } from "@/lib/stock/stocktake";

// Stocktake reads the tables from migration 0085 alongside the stock list
// (0079–0081). Until 0085 has been run, everything reports `setupNeeded`.

function isMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || error.code === "42703" || /does not exist|could not find the table|schema cache/i.test(error.message ?? "");
}

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const byOrder = (a: { sortOrder: number; name: string }, b: { sortOrder: number; name: string }) =>
  a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "en-NZ", { sensitivity: "base" });

export type StocktakeSummary = {
  id: string;
  status: StocktakeStatus;
  scope: "all" | "selected";
  locationNames: string[];
  startedAt: string;
  startedByName: string | null;
  completedAt: string | null;
  completedByName: string | null;
  note: string | null;
  counted: number;
  skipped: number;
  inWalk: number;
  addedToOrderList: number;
};

export type TrackedLocation = StockLocation & { trackedCount: number };

export type StocktakeHome =
  | { setupNeeded: true }
  | {
      setupNeeded: false;
      canManage: boolean;
      inProgress: StocktakeSummary | null;
      lastCompletedAt: string | null;
      history: StocktakeSummary[];
      /** Products marked "Include in stocktake" that have at least one location. */
      trackedCount: number;
      /** Included products without a location (they won't appear on a walk). */
      unplacedCount: number;
      locations: TrackedLocation[];
      error: string | null;
    };

async function summaries(rows: any[]): Promise<StocktakeSummary[]> {
  if (!rows.length) return [];
  const supabase = createClient();
  const ids = rows.map((r) => r.id);
  const [lines, adds, names] = await Promise.all([
    supabase.from("stocktake_lines").select("stocktake_id, in_walk, quantity").in("stocktake_id", ids),
    supabase.from("stocktake_order_additions").select("stocktake_id").in("stocktake_id", ids),
    getProfilesMap(),
  ]);
  return rows.map((r) => {
    const ls = ((lines.data ?? []) as any[]).filter((l) => l.stocktake_id === r.id && l.in_walk);
    return {
      id: r.id,
      status: r.status,
      scope: r.scope,
      locationNames: r.location_names ?? [],
      startedAt: r.started_at,
      startedByName: r.started_by ? names.get(r.started_by)?.full_name ?? null : null,
      completedAt: r.completed_at ?? null,
      completedByName: r.completed_by ? names.get(r.completed_by)?.full_name ?? null : null,
      note: r.note ?? null,
      counted: ls.filter((l) => l.quantity !== null).length,
      skipped: ls.filter((l) => l.quantity === null).length,
      inWalk: ls.length,
      addedToOrderList: ((adds.data ?? []) as any[]).filter((a) => a.stocktake_id === r.id).length,
    };
  });
}

/** The Stocktake tab's landing page. */
export async function getStocktakeHome(): Promise<StocktakeHome> {
  const supabase = createClient();
  const [takes, items, itemLocs, locs, products, canManage] = await Promise.all([
    supabase.from("stocktakes").select("*").order("started_at", { ascending: false }).limit(50),
    supabase.from("stock_count_items").select("product_id, included"),
    supabase.from("stock_count_item_locations").select("product_id, location_id"),
    supabase.from("stock_locations").select("*").is("archived_at", null),
    supabase.from("stock_products").select("id, archived_at"),
    isAuthorisedManagement(),
  ]);
  if (isMissing(takes.error) || isMissing(items.error) || isMissing(locs.error)) return { setupNeeded: true };
  const error = takes.error || items.error || itemLocs.error || locs.error || products.error ? "Part of Stocktake couldn't be loaded. Refresh the page to try again." : null;

  const activeProducts = new Set(((products.data ?? []) as any[]).filter((p) => !p.archived_at).map((p) => p.id));
  const activeLocs = ((locs.data ?? []) as any[]).map((l) => ({ id: l.id, name: l.name, sortOrder: l.sort_order ?? 0 }));
  const activeLocIds = new Set(activeLocs.map((l) => l.id));
  const included = ((items.data ?? []) as any[]).filter((i) => i.included && activeProducts.has(i.product_id)).map((i) => i.product_id as string);
  const placed = new Map<string, Set<string>>();
  ((itemLocs.data ?? []) as any[]).forEach((r) => {
    if (!activeLocIds.has(r.location_id)) return;
    placed.set(r.product_id, (placed.get(r.product_id) ?? new Set()).add(r.location_id));
  });
  const tracked = included.filter((id) => placed.get(id)?.size);
  const locations: TrackedLocation[] = activeLocs
    .map((l) => ({ ...l, trackedCount: tracked.filter((id) => placed.get(id)!.has(l.id)).length }))
    .sort(byOrder);

  const all = await summaries((takes.data ?? []) as any[]);
  const completed = all.filter((s) => s.status === "completed");
  return {
    setupNeeded: false,
    canManage,
    inProgress: all.find((s) => s.status === "in_progress") ?? null,
    lastCompletedAt: completed.length ? completed.map((s) => s.completedAt ?? s.startedAt).sort().reverse()[0] : null,
    history: all.filter((s) => s.status !== "in_progress"),
    trackedCount: tracked.length,
    unplacedCount: included.length - tracked.length,
    locations,
    error,
  };
}

export type SetupProduct = {
  id: string;
  name: string;
  supplierName: string;
  supplierArchived: boolean;
  orderUnit: string;
  packQuantity: number | null;
  packItem: string | null;
  categoryId: string | null;
  tracking: {
    included: boolean;
    countUnit: string;
    decimalsAllowed: boolean;
    targetQuantity: number | null;
    countPerOrderUnit: number | null;
    locationIds: string[];
  } | null;
};

export type StocktakeSetup =
  | { setupNeeded: true }
  | {
      setupNeeded: false;
      canManage: boolean;
      categories: (StockCategory & { productCount: number })[];
      locations: (StockLocation & { trackedCount: number })[];
      products: SetupProduct[];
      error: string | null;
    };

/** Categories, locations and which stock-list products are counted. */
export async function getStocktakeSetup(): Promise<StocktakeSetup> {
  const supabase = createClient();
  const [cats, locs, items, itemLocs, products, suppliers, canManage] = await Promise.all([
    supabase.from("stock_categories").select("*").is("archived_at", null),
    supabase.from("stock_locations").select("*").is("archived_at", null),
    supabase.from("stock_count_items").select("*"),
    supabase.from("stock_count_item_locations").select("product_id, location_id"),
    supabase.from("stock_products").select("*").is("archived_at", null).order("name"),
    supabase.from("stock_suppliers").select("id, name, archived_at"),
    isAuthorisedManagement(),
  ]);
  if (isMissing(cats.error) || isMissing(locs.error) || isMissing(items.error)) return { setupNeeded: true };
  const error = cats.error || locs.error || items.error || itemLocs.error || products.error || suppliers.error ? "Part of the stocktake setup couldn't be loaded. Refresh the page to try again." : null;

  const supplierById = new Map(((suppliers.data ?? []) as any[]).map((s) => [s.id, s]));
  const locIds = new Set(((locs.data ?? []) as any[]).map((l) => l.id));
  const locsByProduct = new Map<string, string[]>();
  ((itemLocs.data ?? []) as any[]).forEach((r) => {
    if (locIds.has(r.location_id)) locsByProduct.set(r.product_id, [...(locsByProduct.get(r.product_id) ?? []), r.location_id]);
  });
  const itemByProduct = new Map(((items.data ?? []) as any[]).map((i) => [i.product_id, i]));
  const productRows = ((products.data ?? []) as any[]).filter((p) => supplierById.has(p.supplier_id));
  const catIds = new Set(((cats.data ?? []) as any[]).map((c) => c.id));

  const mapped: SetupProduct[] = productRows
    .map((p) => {
      const t = itemByProduct.get(p.id);
      const s = supplierById.get(p.supplier_id);
      return {
        id: p.id,
        name: p.name,
        supplierName: s.name,
        supplierArchived: Boolean(s.archived_at),
        orderUnit: p.order_unit,
        packQuantity: p.pack_quantity ?? null,
        packItem: p.pack_item ?? null,
        categoryId: p.category_id && catIds.has(p.category_id) ? p.category_id : null,
        tracking: t
          ? {
              included: Boolean(t.included),
              countUnit: t.count_unit,
              decimalsAllowed: Boolean(t.decimals_allowed),
              targetQuantity: num(t.target_quantity),
              countPerOrderUnit: num(t.count_per_order_unit),
              locationIds: locsByProduct.get(p.id) ?? [],
            }
          : null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en-NZ", { sensitivity: "base" }));

  const included = mapped.filter((p) => p.tracking?.included);
  return {
    setupNeeded: false,
    canManage,
    categories: ((cats.data ?? []) as any[])
      .map((c) => ({ id: c.id, name: c.name, sortOrder: c.sort_order ?? 0, productCount: mapped.filter((p) => p.categoryId === c.id).length }))
      .sort(byOrder),
    locations: ((locs.data ?? []) as any[])
      .map((l) => ({ id: l.id, name: l.name, sortOrder: l.sort_order ?? 0, trackedCount: included.filter((p) => p.tracking!.locationIds.includes(l.id)).length }))
      .sort(byOrder),
    products: mapped,
    error,
  };
}

export type CurrentProductInfo = {
  archived: boolean;
  supplierArchived: boolean;
  orderUnit: string;
  /** Quantity on the draft order list now (order units, all rooms together), and one of its lines. */
  onList: number;
  onListItemId: string | null;
  /** Most recent placed order containing this product (not tracked as received). */
  lastOrdered: { placedOn: string; quantity: number; unit: string | null } | null;
};

export type StocktakeDetail =
  | { setupNeeded: true }
  | { setupNeeded: false; notFound: true }
  | {
      setupNeeded: false;
      notFound: false;
      canManage: boolean;
      stocktake: StocktakeSummary;
      lines: StocktakeLine[];
      additions: StocktakeAddition[];
      current: Record<string, CurrentProductInfo>;
      error: string | null;
    };

function mapLine(r: any, names: Map<string, { full_name: string }>): StocktakeLine {
  return {
    id: r.id,
    productId: r.product_id ?? null,
    locationId: r.location_id ?? null,
    inWalk: Boolean(r.in_walk),
    productName: r.product_name,
    categoryName: r.category_name ?? null,
    categorySort: r.category_sort ?? null,
    locationName: r.location_name,
    locationSort: r.location_sort ?? 0,
    countUnit: r.count_unit,
    decimalsAllowed: Boolean(r.decimals_allowed),
    targetQuantity: num(r.target_quantity),
    countPerOrderUnit: num(r.count_per_order_unit),
    orderUnit: r.order_unit ?? null,
    packQuantity: r.pack_quantity ?? null,
    packItem: r.pack_item ?? null,
    supplierId: r.supplier_id ?? null,
    supplierName: r.supplier_name ?? null,
    quantity: num(r.quantity),
    countedAt: r.counted_at ?? null,
    countedByName: r.counted_by ? names.get(r.counted_by)?.full_name ?? null : null,
  };
}

/** One count: its lines (as snapshotted), what it added to the order list, and today's order-list amounts. */
export async function getStocktake(id: string): Promise<StocktakeDetail> {
  const supabase = createClient();
  const { data: row, error } = await supabase.from("stocktakes").select("*").eq("id", id).maybeSingle();
  if (isMissing(error)) return { setupNeeded: true };
  if (!row) return { setupNeeded: false, notFound: true };

  const [lines, adds, names, canManage, summary] = await Promise.all([
    supabase.from("stocktake_lines").select("*").eq("stocktake_id", id),
    supabase.from("stocktake_order_additions").select("*").eq("stocktake_id", id).order("created_at", { ascending: true }),
    getProfilesMap(),
    isAuthorisedManagement(),
    summaries([row]),
  ]);
  const mapped = ((lines.data ?? []) as any[])
    .map((r) => mapLine(r, names))
    .sort(
      (a, b) =>
        a.locationSort - b.locationSort ||
        a.locationName.localeCompare(b.locationName, "en-NZ", { sensitivity: "base" }) ||
        (a.categorySort ?? 9999) - (b.categorySort ?? 9999) ||
        a.productName.localeCompare(b.productName, "en-NZ", { sensitivity: "base" })
    );

  const productIds = Array.from(new Set(mapped.map((l) => l.productId).filter(Boolean))) as string[];
  const current: Record<string, CurrentProductInfo> = {};
  if (productIds.length) {
    const [prods, open, placed, suppliers] = await Promise.all([
      supabase.from("stock_products").select("id, archived_at, order_unit, supplier_id").in("id", productIds),
      supabase.from("stock_items").select("id, product_id, quantity").is("order_id", null).in("product_id", productIds),
      supabase.from("stock_items").select("product_id, quantity, unit, order_id").not("order_id", "is", null).in("product_id", productIds),
      supabase.from("stock_suppliers").select("id, archived_at"),
    ]);
    const orderIds = Array.from(new Set(((placed.data ?? []) as any[]).map((r) => r.order_id)));
    const orders = orderIds.length ? await supabase.from("stock_orders").select("id, placed_on").in("id", orderIds) : { data: [] as any[] };
    const placedOn = new Map(((orders.data ?? []) as any[]).map((o) => [o.id, o.placed_on as string]));
    const supplierArchived = new Map(((suppliers.data ?? []) as any[]).map((s) => [s.id, Boolean(s.archived_at)]));
    for (const p of (prods.data ?? []) as any[]) {
      // A product can be on the order list for several rooms (0087): "on the list" is the total.
      const mine = ((open.data ?? []) as any[]).filter((r) => r.product_id === p.id);
      const line = mine[0];
      const onListTotal = Math.round(mine.reduce((n, r) => n + Number(r.quantity), 0) * 100) / 100;
      const last = ((placed.data ?? []) as any[])
        .filter((r) => r.product_id === p.id && placedOn.has(r.order_id))
        .map((r) => ({ placedOn: placedOn.get(r.order_id)!, quantity: Number(r.quantity), unit: r.unit ?? null }))
        .sort((a, b) => (a.placedOn < b.placedOn ? 1 : -1))[0];
      current[p.id] = {
        archived: Boolean(p.archived_at),
        supplierArchived: supplierArchived.get(p.supplier_id) ?? false,
        orderUnit: p.order_unit,
        onList: onListTotal,
        onListItemId: line?.id ?? null,
        lastOrdered: last ?? null,
      };
    }
  }

  return {
    setupNeeded: false,
    notFound: false,
    canManage,
    stocktake: summary[0],
    lines: mapped,
    additions: ((adds.data ?? []) as any[]).map((a) => ({
      productId: a.product_id ?? null,
      productName: a.product_name,
      supplierName: a.supplier_name ?? null,
      orderUnit: a.order_unit ?? null,
      quantityAdded: Number(a.quantity_added),
      onListBefore: Number(a.on_list_before ?? 0),
      lineQuantityAfter: Number(a.line_quantity_after),
      onHand: num(a.on_hand),
      targetQuantity: num(a.target_quantity),
      suggestedQuantity: num(a.suggested_quantity),
      createdAt: a.created_at,
      createdByName: a.created_by ? names.get(a.created_by)?.full_name ?? null : null,
    })),
    current,
    error: lines.error || adds.error ? "Part of this count couldn't be loaded. Refresh the page to try again." : null,
  };
}
