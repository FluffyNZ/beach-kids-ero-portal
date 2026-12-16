import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getProfilesMap } from "./profiles";
import type { OrderMethod, PlacedOrder, StockItem, StockProduct, StockSupplier, SupplierNameRef, SupplierSummary } from "@/lib/stock/types";

// Stock Orders reads three tables from migration 0068:
//   stock_suppliers, stock_items (order_id empty = on the current list) and
//   stock_orders (one row per placed order).
// Until 0068 has been run, every function here reports `setupNeeded` so the
// page can say so instead of showing empty lists.

function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|could not find the table/i.test(error.message ?? "");
}

function mapSupplier(r: any): StockSupplier {
  return {
    id: r.id,
    name: r.name,
    orderMethod: (r.order_method as OrderMethod | null) ?? null,
    website: r.website ?? null,
    orderEmail: r.order_email ?? null,
    phone: r.phone ?? null,
    orderingNotes: r.ordering_notes ?? null,
    archivedAt: r.archived_at ?? null,
  };
}

type ProductInfo = { supplier_product_name: string | null; product_code: string | null; photo_url?: string | null };

const STOCK_PHOTO_BUCKET = process.env.NEXT_PUBLIC_STOCK_PHOTOS_BUCKET || "stock-photos";
const STOCK_PHOTO_TTL_SECONDS = 60 * 60 * 12;

/** One batched signing call for every product photo (private bucket, like staff photos). */
async function signPhotos(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = Array.from(new Set(paths.filter(Boolean)));
  if (!unique.length) return out;
  const supabase = createClient();
  const { data } = await supabase.storage.from(STOCK_PHOTO_BUCKET).createSignedUrls(unique, STOCK_PHOTO_TTL_SECONDS);
  (data ?? []).forEach((d: any) => {
    if (d.signedUrl && !d.error && d.path) out.set(d.path, d.signedUrl);
  });
  return out;
}

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

function mapItem(r: any, names: Map<string, { full_name: string }>, products?: Map<string, ProductInfo>, roomNames?: Map<string, string>): StockItem {
  const product = r.product_id ? products?.get(r.product_id) : undefined;
  return {
    // Room (0087) — before that migration every line simply has none.
    orderRoomId: r.order_room_id ?? null,
    forCentre: r.for_centre === true,
    roomLabel: r.for_centre === true ? "Centre" : r.order_room_id ? roomNames?.get(r.order_room_id) ?? "Room removed" : null,
    productId: r.product_id ?? null,
    supplierProductName: product?.supplier_product_name ?? null,
    productCode: product?.product_code ?? null,
    photoUrl: product?.photo_url ?? null,
    packQuantity: r.pack_quantity ?? null,
    packItem: r.pack_item ?? null,
    unitPriceNzd: num(r.unit_price_nzd),
    unitPriceGst: r.unit_price_nzd === null || r.unit_price_nzd === undefined ? null : (r.unit_price_gst ?? "unknown"),
    id: r.id,
    supplierId: r.supplier_id,
    orderId: r.order_id ?? null,
    itemName: r.item_name,
    quantity: Number(r.quantity),
    unit: r.unit ?? null,
    note: r.note ?? null,
    noteForSupplier: r.note_for_supplier !== false,
    createdAt: r.created_at,
    createdByName: r.created_by ? names.get(r.created_by)?.full_name ?? null : null,
  };
}

export type StockOverview =
  | { setupNeeded: true }
  | { setupNeeded: false; active: SupplierSummary[]; archived: SupplierSummary[]; error: string | null };

/** Suppliers added from Finance → Match expenses (e.g. the power company)
 * aren't shown here unless an admin ticks "Use in Stock Orders". Before
 * database update 0129 the column doesn't exist and every supplier shows. */
function inStockOrders(r: any): boolean {
  return r?.in_stock_orders !== false;
}

export async function getStockOverview(): Promise<StockOverview> {
  const supabase = createClient();
  const [suppliers, items, orders] = await Promise.all([
    supabase.from("stock_suppliers").select("*").order("name"),
    supabase.from("stock_items").select("supplier_id").is("order_id", null),
    supabase.from("stock_orders").select("supplier_id, placed_on"),
  ]);
  if (isMissingTable(suppliers.error) || isMissingTable(items.error) || isMissingTable(orders.error)) return { setupNeeded: true };
  if (suppliers.error || items.error || orders.error) {
    return { setupNeeded: false, active: [], archived: [], error: "Suppliers couldn’t be loaded. Refresh the page to try again." };
  }

  const counts = new Map<string, number>();
  (items.data ?? []).forEach((r: any) => counts.set(r.supplier_id, (counts.get(r.supplier_id) ?? 0) + 1));
  const last = new Map<string, string>();
  (orders.data ?? []).forEach((r: any) => {
    const prev = last.get(r.supplier_id);
    if (!prev || r.placed_on > prev) last.set(r.supplier_id, r.placed_on);
  });

  const summaries: SupplierSummary[] = (suppliers.data ?? [])
    .filter(inStockOrders)
    .map((r: any) => ({ ...mapSupplier(r), currentCount: counts.get(r.id) ?? 0, lastOrderedOn: last.get(r.id) ?? null }))
    .sort((a: SupplierSummary, b: SupplierSummary) => a.name.localeCompare(b.name, "en-NZ", { sensitivity: "base" }));

  return {
    setupNeeded: false,
    active: summaries.filter((s) => !s.archivedAt),
    archived: summaries.filter((s) => s.archivedAt),
    error: null,
  };
}

/** Every supplier name (active and archived), for the similar-name warning. */
export async function getSupplierNames(): Promise<SupplierNameRef[]> {
  const supabase = createClient();
  const { data } = await supabase.from("stock_suppliers").select("id, name, archived_at");
  return (data ?? []).map((r: any) => ({ id: r.id, name: r.name, archived: Boolean(r.archived_at) }));
}

export type SupplierPageData =
  | { setupNeeded: true }
  | { setupNeeded: false; notFound: true }
  | {
      setupNeeded: false;
      notFound: false;
      supplier: StockSupplier;
      currentItems: StockItem[];
      orders: PlacedOrder[];
      error: string | null;
    };

export async function getSupplierPage(supplierId: string): Promise<SupplierPageData> {
  const supabase = createClient();
  const { data: supplierRow, error } = await supabase.from("stock_suppliers").select("*").eq("id", supplierId).maybeSingle();
  if (isMissingTable(error)) return { setupNeeded: true };
  if (!supplierRow) return { setupNeeded: false, notFound: true };

  const [items, orders, names, productRows, roomRows] = await Promise.all([
    supabase.from("stock_items").select("*").eq("supplier_id", supplierId).order("created_at", { ascending: true }),
    supabase.from("stock_orders").select("*").eq("supplier_id", supplierId).order("placed_at", { ascending: false }),
    getProfilesMap(),
    // Stock list (0079) — before it's run there are simply no product details.
    supabase.from("stock_products").select("id, supplier_product_name, product_code").eq("supplier_id", supplierId),
    supabase.from("roster_rooms").select("id, name"),
  ]);
  const products = new Map<string, ProductInfo>(((productRows.data ?? []) as any[]).map((p) => [p.id, p]));
  const roomNames = new Map<string, string>(((roomRows.data ?? []) as any[]).map((r) => [r.id, r.name]));

  const all = (items.data ?? []).map((r: any) => mapItem(r, names, products, roomNames));
  const byOrder = new Map<string, StockItem[]>();
  all.filter((i: StockItem) => i.orderId).forEach((i: StockItem) => byOrder.set(i.orderId!, [...(byOrder.get(i.orderId!) ?? []), i]));

  const placed: PlacedOrder[] = (orders.data ?? [])
    .map((o: any) => ({
      id: o.id,
      supplierId: o.supplier_id,
      placedOn: o.placed_on,
      placedAt: o.placed_at,
      placedByName: o.placed_by ? names.get(o.placed_by)?.full_name ?? null : null,
      method: (o.method as OrderMethod | null) ?? null,
      reference: o.reference ?? null,
      items: byOrder.get(o.id) ?? [],
    }))
    .sort((a: PlacedOrder, b: PlacedOrder) => (a.placedOn === b.placedOn ? (a.placedAt < b.placedAt ? 1 : -1) : a.placedOn < b.placedOn ? 1 : -1));

  return {
    setupNeeded: false,
    notFound: false,
    supplier: mapSupplier(supplierRow),
    currentItems: all.filter((i: StockItem) => !i.orderId),
    orders: placed,
    error: items.error || orders.error ? "Part of this list couldn’t be loaded. Refresh the page to try again." : null,
  };
}

// --- Order list and stock list (migration 0079) --------------------------------

function mapProduct(r: any, supplierName: string, photos?: Map<string, string>): StockProduct {
  return {
    productUrl: r.product_url ?? null,
    photoUrl: r.photo_storage_path ? photos?.get(r.photo_storage_path) ?? null : null,
    photoSource: r.photo_source ?? null,
    priceNzd: num(r.price_nzd),
    priceGst: r.price_nzd === null || r.price_nzd === undefined ? null : (r.price_gst ?? "unknown"),
    priceCheckedOn: r.price_checked_on ?? null,
    priceSource: r.price_source ?? null,
    packQuantity: r.pack_quantity ?? null,
    packItem: r.pack_item ?? null,
    id: r.id,
    supplierId: r.supplier_id,
    supplierName,
    name: r.name,
    orderUnit: r.order_unit,
    supplierProductName: r.supplier_product_name ?? null,
    productCode: r.product_code ?? null,
    notes: r.notes ?? null,
    archivedAt: r.archived_at ?? null,
  };
}

export type StockWorkspace =
  | { setupNeeded: true }
  | {
      setupNeeded: false;
      /** False until migration 0079 (the stock list) has been run. */
      stockListReady: boolean;
      /** Active suppliers, A–Z. */
      suppliers: StockSupplier[];
      /** Active stock items, A–Z. */
      products: StockProduct[];
      /** Stock items removed from the stock list (kept for history). */
      archivedProducts: StockProduct[];
      /** Everything on the shared order list (not yet ordered), for active suppliers. */
      items: StockItem[];
      /** Roster rooms (for the Room view). */
      orderRooms: { id: string; name: string }[];
      /** False until migration 0087 (rooms on the order list) has been run. */
      roomsReady: boolean;
      error: string | null;
    };

/** The shared order list and the stock list, for every active supplier. */
export async function getStockWorkspace(): Promise<StockWorkspace> {
  const supabase = createClient();
  const [suppliers, items, products, names, roomRows, roomCheck] = await Promise.all([
    supabase.from("stock_suppliers").select("*").order("name"),
    supabase.from("stock_items").select("*").is("order_id", null).order("created_at", { ascending: true }),
    supabase.from("stock_products").select("*").order("name"),
    getProfilesMap(),
    supabase.from("roster_rooms").select("id, name, sort_order").order("sort_order"),
    supabase.from("stock_items").select("order_room_id, for_centre").limit(1),
  ]);
  const orderRooms = ((roomRows.data ?? []) as any[]).map((r) => ({ id: r.id as string, name: r.name as string }));
  const roomNames = new Map(orderRooms.map((r) => [r.id, r.name]));
  const roomsReady = !roomCheck.error;
  if (isMissingTable(suppliers.error) || isMissingTable(items.error)) return { setupNeeded: true };
  const stockListReady = !isMissingTable(products.error);
  if (suppliers.error || items.error || (stockListReady && products.error)) {
    return {
      setupNeeded: false,
      stockListReady,
      suppliers: [],
      products: [],
      archivedProducts: [],
      items: [],
      orderRooms,
      roomsReady,
      error: "Stock Orders couldn’t be loaded. Refresh the page to try again.",
    };
  }

  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "en-NZ", { sensitivity: "base" });
  const allSuppliers: StockSupplier[] = (suppliers.data ?? []).filter(inStockOrders).map(mapSupplier);
  const supplierById = new Map<string, StockSupplier>(allSuppliers.map((x) => [x.id, x]));
  const active = allSuppliers.filter((x: StockSupplier) => !x.archivedAt).sort(byName);
  const productRows = stockListReady ? ((products.data ?? []) as any[]) : [];
  const photos = await signPhotos(productRows.map((r) => r.photo_storage_path));
  const mapped = productRows
    .filter((r) => supplierById.has(r.supplier_id))
    .map((r) => mapProduct(r, supplierById.get(r.supplier_id)!.name, photos));
  const productInfo = new Map<string, ProductInfo>(
    productRows.map((r) => [r.id, { ...r, photo_url: r.photo_storage_path ? photos.get(r.photo_storage_path) ?? null : null }])
  );
  const activeIds = new Set(active.map((x: StockSupplier) => x.id));

  return {
    setupNeeded: false,
    stockListReady,
    suppliers: active,
    // A stock item whose supplier is archived can't be ordered until it's restored.
    products: mapped.filter((p) => !p.archivedAt && activeIds.has(p.supplierId)).sort(byName),
    archivedProducts: mapped.filter((p) => p.archivedAt || !activeIds.has(p.supplierId)).sort(byName),
    items: ((items.data ?? []) as any[]).filter((r) => activeIds.has(r.supplier_id)).map((r) => mapItem(r, names, productInfo, roomNames)),
    orderRooms,
    roomsReady,
    error: null,
  };
}
