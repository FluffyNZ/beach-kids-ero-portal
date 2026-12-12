"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isAuthorisedManagement, managementOnly } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";
import { normaliseWebsite, sameItem, similarSuppliers } from "@/lib/stock/format";
import {
  validateItem,
  validateProduct,
  validateSupplier,
  validListQuantity,
  type ItemFieldErrors,
  type ItemInput,
  type ProductFieldErrors,
  type ProductInput,
  type SupplierFieldErrors,
  type SupplierInput,
} from "@/lib/stock/validate";
import { ORDER_METHODS, type GstBasis, type OrderMethod, type PhotoChoice } from "@/lib/stock/types";
import { parseProductPage, type ProductPageDetails } from "@/lib/stock/product-page";
import type { OrderRoomInput } from "@/lib/stock/rooms";

// Stock Orders server actions (tables from migration 0068).
//   - Anyone signed in can add, change and remove items on a current list,
//     mark an order placed and reuse a past order.
//   - Adding, editing, archiving and restoring suppliers is limited to
//     authorised management (profiles.role = 'admin').
// Nothing here contacts a supplier: no email is sent and no order is
// submitted. "Mark as placed" only records that someone has ordered.

export type StockResult<E = Record<string, string>> =
  | { success: true; id: string }
  | { success: false; error: string; fieldErrors?: E; similar?: string[] };

async function currentUserId(): Promise<string | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

function revalidateStock(supplierId?: string) {
  revalidatePath("/stock-orders");
  revalidatePath("/stock-orders/stock-list");
  revalidatePath("/stock-orders/suppliers");
  if (supplierId) revalidatePath(`/stock-orders/${supplierId}`);
}

function friendly(error: { message?: string; code?: string } | null, fallback: string): string {
  const m = error?.message ?? "";
  if (/stock_products|product_id/.test(m) && /does not exist|schema cache|could not find/i.test(m)) return "The stock list needs database update 0079 to be run in Supabase first.";
  if (/does not exist|could not find the table/i.test(m)) return "Stock Orders needs database update 0068 to be run in Supabase first.";
  if (/stock_items_placed_locked/.test(m)) return "That item has already been ordered, so it can’t be changed. Refresh to see the current list.";
  if (/stock_order_nothing_to_place/.test(m)) return "These items have already been marked as placed — refresh to see the order in the history.";
  if (/stock_products|product_id/.test(m) && /does not exist|schema cache|could not find/i.test(m)) return "The stock list needs database update 0079 to be run in Supabase first.";
  if (/order_room_id|for_centre|stock_item_set_room/.test(m) && /does not exist|schema cache|could not find/i.test(m)) return NEEDS_0087;
  if (/stock_room_missing/.test(m)) return "That room no longer exists. Refresh and choose again.";
  if (/stock_room_merge_too_many/.test(m)) return "That room already has this item, and together they'd be over 9,999. Lower one of the amounts first.";
  if (/stock_item_missing/.test(m)) return "That item has already been ordered or removed. Refresh to see the current list.";
  return fallback;
}

const NEEDS_0087 = "Rooms on the order list need database update 0087 to be run in Supabase first.";

/** The columns that say who a line is for (0087). null = no room yet. */
function roomColumns(room: OrderRoomInput | undefined): { order_room_id: string | null; for_centre: boolean } {
  if (room && "centre" in room) return { order_room_id: null, for_centre: true };
  if (room && "roomId" in room) return { order_room_id: room.roomId, for_centre: false };
  return { order_room_id: null, for_centre: false };
}

function validRoom(room: OrderRoomInput | undefined): boolean {
  if (!room) return true;
  if ("centre" in room) return room.centre === true;
  return typeof room.roomId === "string" && /^[0-9a-f-]{36}$/i.test(room.roomId);
}

const NOT_AUTHORISED = { success: false as const, error: "Only authorised management can add, edit or archive suppliers." };

function supplierRow(input: SupplierInput) {
  return {
    name: input.name.trim(),
    order_method: input.orderMethod && ORDER_METHODS.includes(input.orderMethod) ? input.orderMethod : null,
    website: normaliseWebsite(input.website),
    order_email: input.orderEmail.trim() || null,
    phone: input.phone.trim() || null,
    ordering_notes: input.orderingNotes.trim() || null,
  };
}

async function activeSupplier(supplierId: string): Promise<{ id: string; archived_at: string | null } | null> {
  const supabase = createClient();
  const { data } = await supabase.from("stock_suppliers").select("id, archived_at").eq("id", supplierId).maybeSingle();
  return (data as any) ?? null;
}

// --- Suppliers ---------------------------------------------------------------

export async function createSupplier(input: SupplierInput, confirmSimilar = false): Promise<StockResult<SupplierFieldErrors>> {
  if (!(await isAuthorisedManagement())) return NOT_AUTHORISED;
  const fieldErrors = validateSupplier(input);
  if (Object.keys(fieldErrors).length) return { success: false, error: "Check the highlighted fields.", fieldErrors };

  const supabase = createClient();
  const { data: existing, error: readError } = await supabase.from("stock_suppliers").select("id, name, archived_at");
  if (readError) return { success: false, error: friendly(readError, "The supplier couldn’t be saved. Check your connection and try again.") };
  const similar = similarSuppliers(input.name, (existing ?? []).map((s: any) => ({ id: s.id, name: s.name, archived: Boolean(s.archived_at) })));
  if (similar.length && !confirmSimilar) {
    return { success: false, error: "A supplier with a similar name already exists.", similar: similar.map((s) => s.name) };
  }

  const userId = await currentUserId();
  const { data, error } = await supabase
    .from("stock_suppliers")
    .insert({ ...supplierRow(input), created_by: userId, updated_by: userId } as any)
    .select("id")
    .single();
  if (error || !data) return { success: false, error: friendly(error, "The supplier couldn’t be saved. Check your connection and try again.") };

  revalidateStock((data as any).id);
  return { success: true, id: (data as any).id };
}

export async function updateSupplier(supplierId: string, input: SupplierInput, confirmSimilar = false): Promise<StockResult<SupplierFieldErrors>> {
  if (!(await isAuthorisedManagement())) return NOT_AUTHORISED;
  const fieldErrors = validateSupplier(input);
  if (Object.keys(fieldErrors).length) return { success: false, error: "Check the highlighted fields.", fieldErrors };

  const supabase = createClient();
  const { data: existing } = await supabase.from("stock_suppliers").select("id, name, archived_at");
  const current = (existing ?? []).find((s: any) => s.id === supplierId);
  if (!current) return { success: false, error: "This supplier no longer exists." };
  if (current.name.trim().toLowerCase() !== input.name.trim().toLowerCase()) {
    const similar = similarSuppliers(input.name, (existing ?? []).map((s: any) => ({ id: s.id, name: s.name, archived: Boolean(s.archived_at) })), supplierId);
    if (similar.length && !confirmSimilar) {
      return { success: false, error: "A supplier with a similar name already exists.", similar: similar.map((s) => s.name) };
    }
  }

  const userId = await currentUserId();
  const { error } = await (supabase.from("stock_suppliers") as any).update({ ...supplierRow(input), updated_by: userId }).eq("id", supplierId);
  if (error) return { success: false, error: friendly(error, "Your changes couldn’t be saved. Check your connection and try again.") };
  revalidateStock(supplierId);
  return { success: true, id: supplierId };
}

/** Hides the supplier from the overview. Its list and order history stay. */
export async function archiveSupplier(supplierId: string): Promise<StockResult> {
  if (!(await isAuthorisedManagement())) return NOT_AUTHORISED;
  const supabase = createClient();
  const userId = await currentUserId();
  const { error } = await (supabase.from("stock_suppliers") as any)
    .update({ archived_at: new Date().toISOString(), archived_by: userId, updated_by: userId })
    .eq("id", supplierId)
    .is("archived_at", null);
  if (error) return { success: false, error: friendly(error, "The supplier couldn’t be archived. Check your connection and try again.") };
  revalidateStock(supplierId);
  return { success: true, id: supplierId };
}

export async function restoreSupplier(supplierId: string): Promise<StockResult> {
  if (!(await isAuthorisedManagement())) return NOT_AUTHORISED;
  const supabase = createClient();
  const userId = await currentUserId();
  const { error } = await (supabase.from("stock_suppliers") as any)
    .update({ archived_at: null, archived_by: null, updated_by: userId })
    .eq("id", supplierId);
  if (error) return { success: false, error: friendly(error, "The supplier couldn’t be restored. Check your connection and try again.") };
  revalidateStock(supplierId);
  return { success: true, id: supplierId };
}

// --- List items --------------------------------------------------------------

function itemRow(input: ItemInput) {
  const note = input.note.trim() || null;
  return {
    item_name: input.itemName.trim(),
    quantity: Math.round(Number(input.quantity) * 100) / 100,
    unit: input.unit.trim() || null,
    note,
    note_for_supplier: note ? Boolean(input.noteForSupplier) : true,
  };
}

export async function addStockItem(supplierId: string, input: ItemInput): Promise<StockResult<ItemFieldErrors>> {
  const fieldErrors = validateItem(input);
  if (Object.keys(fieldErrors).length) return { success: false, error: "Check the highlighted fields.", fieldErrors };
  const supplier = await activeSupplier(supplierId);
  if (!supplier) return { success: false, error: "This supplier no longer exists." };
  if (supplier.archived_at) return { success: false, error: "This supplier is archived. Restore it to add items." };

  const supabase = createClient();
  const userId = await currentUserId();
  const { data, error } = await supabase
    .from("stock_items")
    .insert({ supplier_id: supplierId, ...itemRow(input), created_by: userId, updated_by: userId } as any)
    .select("id")
    .single();
  if (error || !data) return { success: false, error: friendly(error, "The item couldn’t be added. Check your connection and try again.") };
  revalidateStock(supplierId);
  return { success: true, id: (data as any).id };
}

/** Changes an item still on the current list (never one already ordered). */
export async function updateStockItem(itemId: string, input: ItemInput): Promise<StockResult<ItemFieldErrors>> {
  const fieldErrors = validateItem(input);
  if (Object.keys(fieldErrors).length) return { success: false, error: "Check the highlighted fields.", fieldErrors };
  const supabase = createClient();
  const userId = await currentUserId();
  const { data, error } = await (supabase.from("stock_items") as any)
    .update({ ...itemRow(input), updated_by: userId })
    .eq("id", itemId)
    .is("order_id", null)
    .select("id, supplier_id");
  if (error) return { success: false, error: friendly(error, "The change couldn’t be saved. Check your connection and try again.") };
  if (!data || data.length === 0) return { success: false, error: "That item has already been ordered or removed. Refresh to see the current list." };
  revalidateStock(data[0].supplier_id);
  return { success: true, id: itemId };
}

export async function updateStockItemQuantity(itemId: string, quantity: number): Promise<StockResult> {
  const q = Math.round(Number(quantity) * 100) / 100;
  if (!Number.isFinite(q) || q <= 0 || q > 9999) return { success: false, error: "Enter a quantity between 0.01 and 9,999." };
  const supabase = createClient();
  const userId = await currentUserId();
  const { data, error } = await (supabase.from("stock_items") as any)
    .update({ quantity: q, updated_by: userId })
    .eq("id", itemId)
    .is("order_id", null)
    .select("id, supplier_id");
  if (error) return { success: false, error: friendly(error, "The quantity couldn’t be saved. Check your connection and try again.") };
  if (!data || data.length === 0) return { success: false, error: "That item has already been ordered or removed. Refresh to see the current list." };
  revalidateStock(data[0].supplier_id);
  return { success: true, id: itemId };
}

export async function removeStockItem(itemId: string): Promise<StockResult> {
  const supabase = createClient();
  const { data: item } = await supabase.from("stock_items").select("id, supplier_id, order_id").eq("id", itemId).maybeSingle();
  if (!item) return { success: true, id: itemId }; // already gone
  if ((item as any).order_id) return { success: false, error: "That item has already been ordered, so it stays in the order history." };
  const { error } = await supabase.from("stock_items").delete().eq("id", itemId).is("order_id", null);
  if (error) return { success: false, error: friendly(error, "The item couldn’t be removed. Check your connection and try again.") };
  revalidateStock((item as any).supplier_id);
  return { success: true, id: itemId };
}

// --- Placing an order ----------------------------------------------------------

export type PlaceOrderInput = {
  supplierId: string;
  itemIds: string[];
  /** Generated once when "Mark as placed" opens; reused on retry. */
  requestKey: string;
  placedOn: string;
  method: OrderMethod | null;
  reference: string;
};

/** Records that the order has been placed. Retrying with the same request key returns the same order. */
export async function placeStockOrder(input: PlaceOrderInput): Promise<StockResult> {
  if (!input.itemIds.length) return { success: false, error: "There’s nothing on the list to order." };
  if (!/^[0-9a-f-]{36}$/i.test(input.requestKey)) return { success: false, error: "Something went wrong. Close this and try again." };
  const today = nzTodayDateString();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.placedOn) || input.placedOn > today) {
    return { success: false, error: "Choose the date it was ordered (today or earlier)." };
  }
  if ((input.reference ?? "").trim().length > 100) return { success: false, error: "Keep the reference under 100 characters." };

  const supabase = createClient();
  const { data, error } = await supabase.rpc("place_stock_order", {
    p_supplier_id: input.supplierId,
    p_item_ids: input.itemIds,
    p_request_key: input.requestKey,
    p_placed_on: input.placedOn,
    p_method: input.method && ORDER_METHODS.includes(input.method) ? input.method : null,
    p_reference: input.reference ?? "",
  });
  if (error || !data) return { success: false, error: friendly(error, "The order couldn’t be recorded. Check your connection and try again — it won’t be recorded twice.") };
  revalidateStock(input.supplierId);
  return { success: true, id: data as string };
}

// --- Use items again -------------------------------------------------------------

export type ReuseChoice = {
  /** A line from the past order. */
  sourceItemId: string;
  quantity: number;
  /** "add" a new line, or "combine" with a matching line already on the list. */
  mode: "add" | "combine";
  targetItemId?: string | null;
};

/** Copies chosen lines from a past order onto the current list. The past order itself is never changed. */
export async function reuseOrderItems(orderId: string, choices: ReuseChoice[]): Promise<StockResult> {
  if (!choices.length) return { success: false, error: "Choose at least one item to add." };
  const supabase = createClient();
  const { data: order } = await supabase.from("stock_orders").select("id, supplier_id").eq("id", orderId).maybeSingle();
  if (!order) return { success: false, error: "That order couldn’t be found." };
  const supplierId = (order as any).supplier_id as string;
  const supplier = await activeSupplier(supplierId);
  if (!supplier || supplier.archived_at) return { success: false, error: "This supplier is archived. Restore it to reuse an order." };

  const [{ data: sources }, { data: current }] = await Promise.all([
    supabase.from("stock_items").select("*").eq("order_id", orderId),
    supabase.from("stock_items").select("*").eq("supplier_id", supplierId).is("order_id", null),
  ]);
  const sourceById = new Map((sources ?? []).map((s: any) => [s.id, s]));
  const currentById = new Map((current ?? []).map((c: any) => [c.id, c]));
  const userId = await currentUserId();

  const inserts: any[] = [];
  const combines: Array<{ id: string; quantity: number }> = [];
  for (const choice of choices) {
    const src: any = sourceById.get(choice.sourceItemId);
    if (!src) return { success: false, error: "One of those items isn’t on that order any more. Refresh and try again." };
    const q = Math.round(Number(choice.quantity) * 100) / 100;
    if (!Number.isFinite(q) || q <= 0 || q > 9999) return { success: false, error: `Check the quantity for ${src.item_name}.` };
    const target: any = choice.mode === "combine" && choice.targetItemId ? currentById.get(choice.targetItemId) : null;
    if (target && sameItem({ itemName: target.item_name, unit: target.unit }, { itemName: src.item_name, unit: src.unit })) {
      // Adds to what staff asked for; never replaces it.
      combines.push({ id: target.id, quantity: Math.min(9999, Math.round((Number(target.quantity) + q) * 100) / 100) });
    } else {
      inserts.push({
        supplier_id: supplierId,
        item_name: src.item_name,
        quantity: q,
        unit: src.unit,
        note: src.note,
        note_for_supplier: src.note_for_supplier,
        reused_from_item_id: src.id,
        // Reusing a past order keeps who each line was for (0087).
        ...("order_room_id" in src ? { order_room_id: src.order_room_id ?? null, for_centre: src.for_centre === true } : {}),
        created_by: userId,
        updated_by: userId,
      });
    }
  }

  if (inserts.length) {
    const { error } = await supabase.from("stock_items").insert(inserts as any);
    if (error) return { success: false, error: friendly(error, "The items couldn’t be added. Check your connection and try again.") };
  }
  for (const c of combines) {
    const { error } = await (supabase.from("stock_items") as any).update({ quantity: c.quantity, updated_by: userId }).eq("id", c.id).is("order_id", null);
    if (error) return { success: false, error: friendly(error, "Some quantities couldn’t be updated. Refresh to check the list.") };
  }

  revalidateStock(supplierId);
  return { success: true, id: orderId };
}

// --- Stock list (migrations 0079 and 0080) ---------------------------------------
// Anyone signed in can add, change and remove stock items, the same as list
// items. Adding a new supplier from the stock item form still needs
// authorised management (createSupplier above). Reading a supplier's product
// page only happens when someone presses Get product details or Refresh from
// supplier, and nothing is ever sent to the supplier.

const STOCK_PHOTO_BUCKET = process.env.NEXT_PUBLIC_STOCK_PHOTOS_BUCKET || "stock-photos";
const NEEDS_0080 = "Photos, links and prices need database update 0080 to be run in Supabase first. The item wasn’t saved — remove the link, photo and price to save it without them.";
const missing0080 = (m: string | undefined) => /(product_url|photo_storage_path|photo_source|price_nzd|price_gst|price_checked_on|price_source|website_checked_at|unit_price_nzd|unit_price_gst)/.test(m ?? "") && /column|schema cache/i.test(m ?? "");
const NEEDS_0081 = "Pack sizes need database update 0081 to be run in Supabase first. Nothing was saved — clear the pack size to save without it.";
const missing0081 = (m: string | undefined) => /(pack_quantity|pack_item)/.test(m ?? "") && /column|schema cache/i.test(m ?? "");
const UPLOAD_PATH = /^products\/[a-z0-9][a-z0-9/_-]{0,200}\.(jpe?g|png|webp)$/i;

export type AddToListResult =
  | { success: true; itemId: string; quantity: number; combined: boolean; message: string }
  | { success: false; error: string; fieldErrors?: ProductFieldErrors; existingProductId?: string };

export type ProductSaveResult =
  | { success: true; id: string; warning?: string; added?: { itemId: string; quantity: number; combined: boolean } }
  | { success: false; error: string; fieldErrors?: ProductFieldErrors; existingProductId?: string };

function productRow(input: ProductInput) {
  const hasPrice = input.priceNzd !== null && input.priceNzd !== undefined;
  return {
    base: {
      supplier_id: input.supplierId,
      name: input.name.trim().replace(/\s+/g, " "),
      order_unit: input.orderUnit.trim().replace(/\s+/g, " "),
      supplier_product_name: input.supplierProductName.trim() || null,
      product_code: input.productCode.trim() || null,
      notes: input.notes.trim() || null,
    },
    // Columns from 0080.
    extra: {
      product_url: (input.productUrl ?? "").trim() || null,
      price_nzd: hasPrice ? Math.round(Number(input.priceNzd) * 100) / 100 : null,
      price_gst: hasPrice ? input.priceGst ?? "unknown" : null,
      price_checked_on: hasPrice ? input.priceCheckedOn || nzTodayDateString() : null,
      price_source: hasPrice ? input.priceSource ?? "manual" : null,
    },
    uses0080: Boolean((input.productUrl ?? "").trim()) || hasPrice,
    // Columns from 0081.
    pack: {
      pack_quantity: input.packQuantity ?? null,
      pack_item: input.packQuantity && (input.packItem ?? "").trim() ? (input.packItem ?? "").trim().slice(0, 40) : null,
    },
    uses0081: Boolean(input.packQuantity),
  };
}

const sameText = (a: string, b: string) => a.toLowerCase().replace(/\s+/g, " ").trim() === b.toLowerCase().replace(/\s+/g, " ").trim();

/** An active stock item with the same name and order unit at the same supplier. */
async function duplicateProduct(input: ProductInput, excludeId?: string): Promise<{ id: string } | null | "error"> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("stock_products")
    .select("*")
    .eq("supplier_id", input.supplierId)
    .is("archived_at", null);
  if (error) return "error";
  const hit = ((data ?? []) as any[]).find(
    (p) => p.id !== excludeId && sameText(p.name, input.name) && sameText(p.order_unit, input.orderUnit) && (p.pack_quantity ?? 0) === (input.packQuantity ?? 0)
  );
  return hit ? { id: hit.id } : null;
}

async function signedIn(): Promise<boolean> {
  return Boolean(await currentUserId());
}

/** Saves the product photo: a copy of the website's image, or one staff uploaded. Returns a warning if it couldn't. */
async function setProductPhoto(productId: string, choice: PhotoChoice | undefined): Promise<string | null> {
  if (!choice || choice.kind === "keep") return null;
  const supabase = createClient();
  const { data: before } = await supabase.from("stock_products").select("photo_storage_path").eq("id", productId).maybeSingle();
  const oldPath = (before as any)?.photo_storage_path as string | null | undefined;
  let path: string | null = null;
  let source: "website" | "upload" | null = null;

  if (choice.kind === "upload") {
    if (!UPLOAD_PATH.test(choice.storagePath)) return "The photo couldn’t be attached. Try uploading it again.";
    path = choice.storagePath;
    source = "upload";
  } else if (choice.kind === "website") {
    const { fetchPublic } = await import("@/lib/stock/fetch-page");
    const img = await fetchPublic(choice.url, { accept: "image/webp,image/png,image/jpeg,image/*;q=0.8", maxBytes: 8 * 1024 * 1024 });
    const type = img.ok ? img.contentType.split(";")[0].trim().toLowerCase() : "";
    const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : type === "image/jpeg" || type === "image/jpg" ? "jpg" : null;
    if (!img.ok || img.status >= 400 || !ext) return "The website’s photo couldn’t be copied, so no photo was saved. You can upload one instead.";
    path = `products/${productId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from(STOCK_PHOTO_BUCKET).upload(path, img.body, { contentType: type === "image/jpg" ? "image/jpeg" : type, upsert: false });
    if (error) return "The website’s photo couldn’t be saved, so no photo was added. You can upload one instead.";
    source = "website";
  }

  const { error } = await (supabase.from("stock_products") as any).update({ photo_storage_path: path, photo_source: source }).eq("id", productId);
  if (error) {
    if (path && choice.kind === "website") await supabase.storage.from(STOCK_PHOTO_BUCKET).remove([path]);
    return missing0080(error.message) ? "The photo needs database update 0080 before it can be saved." : "The photo couldn’t be saved. Try again.";
  }
  if (oldPath && oldPath !== path) await supabase.storage.from(STOCK_PHOTO_BUCKET).remove([oldPath]);
  return null;
}

/** Saves a stock item. With `addQuantity`, also puts it on the order list. */
export async function createStockProduct(
  input: ProductInput,
  addQuantity: number | null = null,
  photo?: PhotoChoice,
  room?: OrderRoomInput
): Promise<ProductSaveResult> {
  if (!(await signedIn())) return { success: false, error: "Sign in again to save stock items." };
  const fieldErrors = validateProduct(input);
  if (Object.keys(fieldErrors).length) return { success: false, error: "Check the highlighted fields.", fieldErrors };
  if (addQuantity !== null && !validListQuantity(addQuantity)) return { success: false, error: "Enter a quantity from 1 to 9,999." };
  const supplier = await activeSupplier(input.supplierId);
  if (!supplier) return { success: false, error: "That supplier no longer exists." };
  if (supplier.archived_at) return { success: false, error: "That supplier is archived. Restore it first, or choose another supplier." };

  const dup = await duplicateProduct(input);
  if (dup === "error") return { success: false, error: friendly({ message: "stock_products does not exist" }, "") };
  if (dup) {
    return { success: false, error: `${input.name.trim()} (${input.orderUnit.trim()}) is already on the stock list for this supplier.`, existingProductId: dup.id };
  }

  const supabase = createClient();
  const userId = await currentUserId();
  const row = productRow(input);
  const usesPhoto = photo && photo.kind !== "keep" && photo.kind !== "none";
  let { data, error } = await supabase
    .from("stock_products")
    .insert({ ...row.base, ...row.extra, ...row.pack, created_by: userId, updated_by: userId } as any)
    .select("id")
    .single();
  if (error && missing0081(error.message)) {
    if (row.uses0081) return { success: false, error: NEEDS_0081 };
    ({ data, error } = await supabase.from("stock_products").insert({ ...row.base, ...row.extra, created_by: userId, updated_by: userId } as any).select("id").single());
  }
  if (error && missing0080(error.message)) {
    if (row.uses0080 || usesPhoto) return { success: false, error: NEEDS_0080 };
    ({ data, error } = await supabase.from("stock_products").insert({ ...row.base, created_by: userId, updated_by: userId } as any).select("id").single());
  }
  if (error || !data) {
    if (error?.code === "23505") return { success: false, error: `${input.name.trim()} is already on the stock list for this supplier.` };
    return { success: false, error: friendly(error, "The stock item couldn’t be saved. Check your connection and try again.") };
  }
  const productId = (data as any).id as string;
  const warning = await setProductPhoto(productId, photo);
  revalidateStock(input.supplierId);
  if (addQuantity === null) return { success: true, id: productId, warning: warning ?? undefined };
  const added = await addProductToOrderList(productId, addQuantity, room ?? undefined);
  if (!added.success) return { success: false, error: `Saved to the stock list, but not added to the order: ${added.error}` };
  return { success: true, id: productId, warning: warning ?? undefined, added: { itemId: added.itemId, quantity: added.quantity, combined: added.combined } };
}

/** Changes a stock item. Lines for it still on the order list follow the change (name, pack, price); placed orders don't. */
export async function updateStockProduct(productId: string, input: ProductInput, photo?: PhotoChoice): Promise<ProductSaveResult> {
  if (!(await signedIn())) return { success: false, error: "Sign in again to save stock items." };
  const fieldErrors = validateProduct(input);
  if (Object.keys(fieldErrors).length) return { success: false, error: "Check the highlighted fields.", fieldErrors };
  const supplier = await activeSupplier(input.supplierId);
  if (!supplier || supplier.archived_at) return { success: false, error: "Choose an active supplier." };
  const dup = await duplicateProduct(input, productId);
  if (dup === "error") return { success: false, error: "The change couldn’t be saved. Check your connection and try again." };
  if (dup) return { success: false, error: `${input.name.trim()} (${input.orderUnit.trim()}) is already on the stock list for this supplier.` };

  const supabase = createClient();
  const userId = await currentUserId();
  const row = productRow(input);
  const { data: before } = await supabase.from("stock_products").select("supplier_id").eq("id", productId).maybeSingle();
  let { error } = await (supabase.from("stock_products") as any).update({ ...row.base, ...row.extra, ...row.pack, updated_by: userId }).eq("id", productId);
  if (error && missing0081(error.message)) {
    if (row.uses0081) return { success: false, error: NEEDS_0081 };
    ({ error } = await (supabase.from("stock_products") as any).update({ ...row.base, ...row.extra, updated_by: userId }).eq("id", productId));
  }
  let has0080 = true;
  if (error && missing0080(error.message)) {
    if (row.uses0080 || (photo && photo.kind !== "keep")) return { success: false, error: NEEDS_0080.replace("The item wasn’t saved", "Nothing was changed") };
    has0080 = false;
    ({ error } = await (supabase.from("stock_products") as any).update({ ...row.base, updated_by: userId }).eq("id", productId));
  }
  if (error) {
    if (error.code === "23505") return { success: false, error: `${input.name.trim()} is already on the stock list for this supplier.` };
    return { success: false, error: friendly(error, "The change couldn’t be saved. Check your connection and try again.") };
  }
  const lineError = await syncOpenLines(productId, has0080);
  const warning = await setProductPhoto(productId, photo);
  revalidateStock(row.base.supplier_id);
  if ((before as any)?.supplier_id && (before as any).supplier_id !== row.base.supplier_id) revalidateStock((before as any).supplier_id);
  if (lineError) return { success: false, error: "Saved, but the line on the order list couldn’t be updated. Refresh and check it." };
  return { success: true, id: productId, warning: warning ?? undefined };
}

/** Lines still on the order list follow the stock item (placed lines are locked by the database). */
async function syncOpenLines(productId: string, withPrice = true): Promise<boolean> {
  const supabase = createClient();
  const userId = await currentUserId();
  const { data: p } = await supabase.from("stock_products").select("*").eq("id", productId).maybeSingle();
  if (!p) return false;
  const values: Record<string, unknown> = { item_name: (p as any).name, unit: (p as any).order_unit, supplier_id: (p as any).supplier_id, updated_by: userId };
  if (withPrice && "price_nzd" in (p as any)) {
    values.unit_price_nzd = (p as any).price_nzd ?? null;
    values.unit_price_gst = (p as any).price_nzd === null || (p as any).price_nzd === undefined ? null : (p as any).price_gst ?? "unknown";
  }
  if ("pack_quantity" in (p as any)) {
    values.pack_quantity = (p as any).pack_quantity ?? null;
    values.pack_item = (p as any).pack_item ?? null;
  }
  let { error } = await (supabase.from("stock_items") as any).update(values).eq("product_id", productId).is("order_id", null);
  if (error && missing0081(error.message)) {
    delete values.pack_quantity;
    delete values.pack_item;
    ({ error } = await (supabase.from("stock_items") as any).update(values).eq("product_id", productId).is("order_id", null));
  }
  return Boolean(error);
}

/** Takes an item off the stock list. Past orders keep it; any line on today's list stays until ordered or removed. */
export async function archiveStockProduct(productId: string): Promise<StockResult> {
  const supabase = createClient();
  const userId = await currentUserId();
  const { error } = await (supabase.from("stock_products") as any)
    .update({ archived_at: new Date().toISOString(), archived_by: userId, updated_by: userId })
    .eq("id", productId)
    .is("archived_at", null);
  if (error) return { success: false, error: friendly(error, "The stock item couldn’t be removed. Check your connection and try again.") };
  revalidateStock();
  return { success: true, id: productId };
}

export async function restoreStockProduct(productId: string): Promise<StockResult> {
  const supabase = createClient();
  const userId = await currentUserId();
  const { error } = await (supabase.from("stock_products") as any)
    .update({ archived_at: null, archived_by: null, updated_by: userId })
    .eq("id", productId);
  if (error) {
    if (error.code === "23505") return { success: false, error: "The same item is already back on the stock list." };
    return { success: false, error: friendly(error, "The stock item couldn’t be restored. Check your connection and try again.") };
  }
  revalidateStock();
  return { success: true, id: productId };
}

/**
 * Puts a stock item on the shared order list. If it's already there, the
 * quantity is added to that line — never a second line. The line carries the
 * stock item's current price per unit. Nothing is sent to the supplier.
 */
export async function addProductToOrderList(productId: string, quantity: number, room?: OrderRoomInput): Promise<AddToListResult> {
  const q = Math.round(Number(quantity) * 100) / 100;
  if (!validListQuantity(q)) return { success: false, error: "Enter a quantity from 1 to 9,999." };
  if (!validRoom(room)) return { success: false, error: "Choose a room or Centre." };
  const supabase = createClient();
  if (room) {
    const { error: roomError } = await supabase.from("stock_items").select("order_room_id").limit(1);
    if (roomError) return { success: false, error: NEEDS_0087 };
    if ("roomId" in room) {
      const { data: r } = await supabase.from("roster_rooms").select("id").eq("id", room.roomId).maybeSingle();
      if (!r) return { success: false, error: "That room no longer exists. Refresh and choose again." };
    }
  }
  const cols = roomColumns(room);
  const { data: product, error: readError } = await supabase.from("stock_products").select("*").eq("id", productId).maybeSingle();
  if (readError) return { success: false, error: friendly(readError, "The item couldn’t be added. Check your connection and try again.") };
  if (!product || (product as any).archived_at) return { success: false, error: "That item isn’t on the stock list any more. Refresh and try again." };
  const p = product as any;
  const supplier = await activeSupplier(p.supplier_id);
  if (!supplier || supplier.archived_at) return { success: false, error: "That item’s supplier is archived. Restore the supplier to order it." };
  const userId = await currentUserId();
  const price =
    "price_nzd" in p ? { unit_price_nzd: p.price_nzd ?? null, unit_price_gst: p.price_nzd === null || p.price_nzd === undefined ? null : p.price_gst ?? "unknown" } : {};

  // Same product for the same room (or Centre, or no room yet): add to that line. Other rooms keep their own.
  const combine = async (): Promise<AddToListResult | null> => {
    const { data: lines } = await supabase.from("stock_items").select("*").eq("product_id", productId).is("order_id", null);
    const line = ((lines ?? []) as any[]).find(
      (l) => (l.order_room_id ?? null) === cols.order_room_id && (l.for_centre === true) === cols.for_centre
    );
    if (!line) return null;
    const total = Math.min(9999, Math.round((Number(line.quantity) + q) * 100) / 100);
    const { error } = await (supabase.from("stock_items") as any).update({ quantity: total, updated_by: userId }).eq("id", line.id).is("order_id", null);
    if (error) return { success: false, error: friendly(error, "The quantity couldn’t be updated. Refresh and check the list.") };
    revalidateStock(p.supplier_id);
    return { success: true, itemId: line.id, quantity: total, combined: true, message: `${p.name} was already on the list — now ${total}.` };
  };

  const existing = await combine();
  if (existing) return existing;

  const row = { supplier_id: p.supplier_id, product_id: productId, item_name: p.name, unit: p.order_unit, quantity: q, created_by: userId, updated_by: userId, ...(room ? cols : {}) };
  const pack = "pack_quantity" in p ? { pack_quantity: p.pack_quantity ?? null, pack_item: p.pack_item ?? null } : {};
  let { data, error } = await supabase.from("stock_items").insert({ ...row, ...price, ...pack } as any).select("id").single();
  if (error && missing0081(error.message)) ({ data, error } = await supabase.from("stock_items").insert({ ...row, ...price } as any).select("id").single());
  if (error && missing0080(error.message)) ({ data, error } = await supabase.from("stock_items").insert(row as any).select("id").single());
  if (error?.code === "23505") {
    // Someone else added it at the same moment: add to their line instead.
    const again = await combine();
    if (again) return again;
  }
  if (error || !data) return { success: false, error: friendly(error, "The item couldn’t be added. Check your connection and try again.") };
  revalidateStock(p.supplier_id);
  return { success: true, itemId: (data as any).id, quantity: q, combined: false, message: `Added ${p.name}.` };
}

/**
 * Changes who a line is for — a room, Centre, or back to "Needs a room" —
 * without deleting and re-adding it. If that room already has the same
 * product, the two are combined.
 */
export async function setOrderLineRoom(itemId: string, room: OrderRoomInput): Promise<{ success: true; itemId: string; quantity: number; merged: boolean } | { success: false; error: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) return { success: false, error: "Refresh the page and try again." };
  if (!validRoom(room ?? undefined)) return { success: false, error: "Choose a room or Centre." };
  if (!(await signedIn())) return { success: false, error: "Sign in again to change the room." };
  const cols = roomColumns(room ?? undefined);
  const supabase = createClient();
  const { data, error } = await (supabase as any).rpc("stock_item_set_room", { p_item_id: itemId, p_room_id: cols.order_room_id, p_centre: cols.for_centre });
  if (error || !data) return { success: false, error: friendly(error, "The room couldn’t be changed. Check your connection and try again.") };
  revalidateStock();
  return { success: true, itemId: String((data as any).item_id), quantity: Number((data as any).quantity), merged: Boolean((data as any).merged) };
}

/** Sets the quantity of a line already on the order list (e.g. "Already on list: 2 cartons" → 3). */
export async function setOrderLineQuantity(itemId: string, quantity: number): Promise<StockResult> {
  if (!validListQuantity(Number(quantity))) return { success: false, error: "Enter a quantity from 1 to 9,999." };
  return updateStockItemQuantity(itemId, quantity);
}

// --- Reading a supplier's product page ---------------------------------------------

export type SupplierPageResult =
  | { success: true; details: ProductPageDetails; finalUrl: string; suggestedSupplierId: string | null }
  | { success: false; error: string; loginRequired?: boolean };

/** Get product details: reads one public product page. Nothing is saved. */
export async function getProductDetailsFromLink(url: string): Promise<SupplierPageResult> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  if (!(await signedIn())) return { success: false, error: "Sign in again to read product pages." };
  const { checkPublicUrl, fetchPublic, decodeText } = await import("@/lib/stock/fetch-page");
  const checked = checkPublicUrl(url);
  if (!checked.ok) return { success: false, error: checked.error };
  const page = await fetchPublic(checked.url.toString(), { accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", maxBytes: 3 * 1024 * 1024 });
  if (!page.ok) return { success: false, error: page.error };
  if (page.status === 401 || page.status === 403) {
    return { success: false, loginRequired: true, error: "This page needs a login, so its details couldn’t be read. The link is kept — fill in the details yourself." };
  }
  if (page.status >= 400) return { success: false, error: `The supplier’s website said the page couldn’t be found (error ${page.status}). Check the link, or fill in the details yourself.` };
  if (!/html|xml/i.test(page.contentType)) return { success: false, error: "That link isn’t a web page. Paste the link to the product’s page." };

  const details = parseProductPage(decodeText(page), page.finalUrl);
  if (details.loginRequired) {
    return { success: false, loginRequired: true, error: "This page needs a login, so its details couldn’t be read. The link is kept — fill in the details yourself." };
  }

  // Suggest the supplier: same website, or a similar name.
  const supabase = createClient();
  const { data: suppliers } = await supabase.from("stock_suppliers").select("id, name, website, archived_at");
  const active = ((suppliers ?? []) as any[]).filter((s) => !s.archived_at);
  const host = (u: string) => {
    try {
      return new URL(u).hostname.replace(/^www\./, "").toLowerCase();
    } catch {
      return "";
    }
  };
  const pageHost = host(page.finalUrl);
  let suggested = active.find((s) => s.website && host(s.website) && (pageHost === host(s.website) || pageHost.endsWith(`.${host(s.website)}`)))?.id ?? null;
  if (!suggested && details.siteName) {
    const similar = similarSuppliers(details.siteName, active.map((s) => ({ id: s.id, name: s.name, archived: false })));
    if (similar.length === 1) suggested = similar[0].id;
  }
  return { success: true, details, finalUrl: page.finalUrl, suggestedSupplierId: suggested };
}

/** Refresh from supplier, step 1: reads the saved link again. Nothing changes until applySupplierRefresh. */
export async function checkSupplierProduct(productId: string): Promise<SupplierPageResult> {
  const supabase = createClient();
  const { data } = await supabase.from("stock_products").select("product_url").eq("id", productId).maybeSingle();
  const url = (data as any)?.product_url as string | null | undefined;
  if (!url) return { success: false, error: "This stock item doesn’t have a supplier product link yet." };
  return getProductDetailsFromLink(url);
}

export type RefreshApply = {
  supplierProductName?: string | null;
  productCode?: string | null;
  orderUnit?: string | null;
  /** With orderUnit: the pack size the website states (or none). */
  packQuantity?: number | null;
  packItem?: string | null;
  /** A price from the website (GST as stated there). */
  price?: { nzd: number; gst: GstBasis } | null;
  /** Keep the price but record it was checked today. */
  priceChecked?: boolean;
  photoUrl?: string | null;
};

/** Refresh from supplier, step 2: applies only the changes staff ticked. */
export async function applySupplierRefresh(productId: string, apply: RefreshApply): Promise<ProductSaveResult> {
  if (!(await signedIn())) return { success: false, error: "Sign in again to save stock items." };
  const supabase = createClient();
  const userId = await currentUserId();
  const { data: before } = await supabase.from("stock_products").select("*").eq("id", productId).maybeSingle();
  if (!before || (before as any).archived_at) return { success: false, error: "That stock item isn’t on the stock list any more." };
  const today = nzTodayDateString();
  const values: Record<string, unknown> = { website_checked_at: new Date().toISOString(), updated_by: userId };
  if (apply.supplierProductName) values.supplier_product_name = apply.supplierProductName.trim().slice(0, 200);
  if (apply.productCode) values.product_code = apply.productCode.trim().slice(0, 60);
  if (apply.orderUnit) {
    values.order_unit = apply.orderUnit.trim().slice(0, 60);
    if ("pack_quantity" in (before as any)) {
      values.pack_quantity = apply.packQuantity && Number.isInteger(apply.packQuantity) && apply.packQuantity >= 1 && apply.packQuantity <= 100000 ? apply.packQuantity : null;
      values.pack_item = values.pack_quantity && apply.packItem?.trim() ? apply.packItem.trim().slice(0, 40) : null;
    }
  }
  if (apply.price && Number.isFinite(apply.price.nzd) && apply.price.nzd >= 0 && apply.price.nzd < 100000) {
    values.price_nzd = Math.round(apply.price.nzd * 100) / 100;
    values.price_gst = apply.price.gst;
    values.price_source = "website";
    values.price_checked_on = today;
  } else if (apply.priceChecked && (before as any).price_nzd !== null) {
    values.price_checked_on = today;
  }
  const { error } = await (supabase.from("stock_products") as any).update(values).eq("id", productId);
  if (error) {
    if (error.code === "23505") return { success: false, error: "Another stock item already has that name and pack size for this supplier." };
    return { success: false, error: missing0080(error.message) ? NEEDS_0080 : friendly(error, "The changes couldn’t be saved. Try again.") };
  }
  const lineError = await syncOpenLines(productId);
  const warning = apply.photoUrl ? await setProductPhoto(productId, { kind: "website", url: apply.photoUrl }) : null;
  revalidateStock((before as any).supplier_id);
  if (lineError) return { success: false, error: "Saved, but the line on the order list couldn’t be updated. Refresh and check it." };
  return { success: true, id: productId, warning: warning ?? undefined };
}
