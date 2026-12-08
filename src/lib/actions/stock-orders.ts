"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isAuthorisedManagement } from "@/lib/data/profiles";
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
import { ORDER_METHODS, type OrderMethod } from "@/lib/stock/types";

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
  return fallback;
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

// --- Stock list (migration 0079) -------------------------------------------------
// Anyone signed in can add, change and remove stock items, the same as list
// items. Adding a new supplier from the stock item form still needs
// authorised management (createSupplier above).

export type AddToListResult =
  | { success: true; itemId: string; quantity: number; combined: boolean; message: string }
  | { success: false; error: string; fieldErrors?: ProductFieldErrors; existingProductId?: string };

function productRow(input: ProductInput) {
  return {
    supplier_id: input.supplierId,
    name: input.name.trim().replace(/\s+/g, " "),
    order_unit: input.orderUnit.trim().replace(/\s+/g, " "),
    supplier_product_name: input.supplierProductName.trim() || null,
    product_code: input.productCode.trim() || null,
    notes: input.notes.trim() || null,
  };
}

const sameText = (a: string, b: string) => a.toLowerCase().replace(/\s+/g, " ").trim() === b.toLowerCase().replace(/\s+/g, " ").trim();

/** An active stock item with the same name and order unit at the same supplier. */
async function duplicateProduct(input: ProductInput, excludeId?: string): Promise<{ id: string } | null | "error"> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("stock_products")
    .select("id, name, order_unit")
    .eq("supplier_id", input.supplierId)
    .is("archived_at", null);
  if (error) return "error";
  const hit = ((data ?? []) as any[]).find((p) => p.id !== excludeId && sameText(p.name, input.name) && sameText(p.order_unit, input.orderUnit));
  return hit ? { id: hit.id } : null;
}

/** Saves a stock item. With `addQuantity`, also puts it on the order list. */
export async function createStockProduct(input: ProductInput, addQuantity: number | null = null): Promise<AddToListResult | StockResult<ProductFieldErrors>> {
  const fieldErrors = validateProduct(input);
  if (Object.keys(fieldErrors).length) return { success: false, error: "Check the highlighted fields.", fieldErrors };
  if (addQuantity !== null && !validListQuantity(addQuantity)) return { success: false, error: "Enter a quantity from 1 to 9,999." };
  const supplier = await activeSupplier(input.supplierId);
  if (!supplier) return { success: false, error: "That supplier no longer exists." };
  if (supplier.archived_at) return { success: false, error: "That supplier is archived. Restore it first, or choose another supplier." };

  const dup = await duplicateProduct(input);
  if (dup === "error") return { success: false, error: friendly({ message: "stock_products does not exist" }, "") };
  if (dup) {
    return {
      success: false,
      error: `${input.name.trim()} (${input.orderUnit.trim()}) is already on the stock list for this supplier.`,
      existingProductId: dup.id,
    };
  }

  const supabase = createClient();
  const userId = await currentUserId();
  const { data, error } = await supabase
    .from("stock_products")
    .insert({ ...productRow(input), created_by: userId, updated_by: userId } as any)
    .select("id")
    .single();
  if (error || !data) {
    if (error?.code === "23505") return { success: false, error: `${input.name.trim()} is already on the stock list for this supplier.` };
    return { success: false, error: friendly(error, "The stock item couldn’t be saved. Check your connection and try again.") };
  }
  const productId = (data as any).id as string;
  revalidateStock(input.supplierId);
  if (addQuantity === null) return { success: true, id: productId };
  const added = await addProductToOrderList(productId, addQuantity);
  if (!added.success) return { success: false, error: `Saved to the stock list, but not added to the order: ${added.error}` };
  return added;
}

/** Changes a stock item. Lines for it still on the order list follow the change; past orders don't. */
export async function updateStockProduct(productId: string, input: ProductInput): Promise<StockResult<ProductFieldErrors>> {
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
  const { error } = await (supabase.from("stock_products") as any).update({ ...row, updated_by: userId }).eq("id", productId);
  if (error) {
    if (error.code === "23505") return { success: false, error: `${input.name.trim()} is already on the stock list for this supplier.` };
    return { success: false, error: friendly(error, "The change couldn’t be saved. Check your connection and try again.") };
  }
  // Only lines not yet ordered (placed lines are locked by the database).
  const { error: lineError } = await (supabase.from("stock_items") as any)
    .update({ item_name: row.name, unit: row.order_unit, supplier_id: row.supplier_id, updated_by: userId })
    .eq("product_id", productId)
    .is("order_id", null);
  if (lineError) return { success: false, error: "Saved, but the line on the order list couldn’t be updated. Refresh and check it." };
  revalidateStock(row.supplier_id);
  if ((before as any)?.supplier_id && (before as any).supplier_id !== row.supplier_id) revalidateStock((before as any).supplier_id);
  return { success: true, id: productId };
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
 * quantity is added to that line — never a second line. Nothing is sent to
 * the supplier.
 */
export async function addProductToOrderList(productId: string, quantity: number): Promise<AddToListResult> {
  const q = Math.round(Number(quantity) * 100) / 100;
  if (!validListQuantity(q)) return { success: false, error: "Enter a quantity from 1 to 9,999." };
  const supabase = createClient();
  const { data: product, error: readError } = await supabase.from("stock_products").select("*").eq("id", productId).maybeSingle();
  if (readError) return { success: false, error: friendly(readError, "The item couldn’t be added. Check your connection and try again.") };
  if (!product || (product as any).archived_at) return { success: false, error: "That item isn’t on the stock list any more. Refresh and try again." };
  const p = product as any;
  const supplier = await activeSupplier(p.supplier_id);
  if (!supplier || supplier.archived_at) return { success: false, error: "That item’s supplier is archived. Restore the supplier to order it." };
  const userId = await currentUserId();

  const combine = async (): Promise<AddToListResult | null> => {
    const { data: lines } = await supabase.from("stock_items").select("id, quantity").eq("product_id", productId).is("order_id", null);
    const line = ((lines ?? []) as any[])[0];
    if (!line) return null;
    const total = Math.min(9999, Math.round((Number(line.quantity) + q) * 100) / 100);
    const { error } = await (supabase.from("stock_items") as any).update({ quantity: total, updated_by: userId }).eq("id", line.id).is("order_id", null);
    if (error) return { success: false, error: friendly(error, "The quantity couldn’t be updated. Refresh and check the list.") };
    revalidateStock(p.supplier_id);
    return { success: true, itemId: line.id, quantity: total, combined: true, message: `${p.name} was already on the list — now ${total}.` };
  };

  const existing = await combine();
  if (existing) return existing;

  const { data, error } = await supabase
    .from("stock_items")
    .insert({ supplier_id: p.supplier_id, product_id: productId, item_name: p.name, unit: p.order_unit, quantity: q, created_by: userId, updated_by: userId } as any)
    .select("id")
    .single();
  if (error?.code === "23505") {
    // Someone else added it at the same moment: add to their line instead.
    const again = await combine();
    if (again) return again;
  }
  if (error || !data) return { success: false, error: friendly(error, "The item couldn’t be added. Check your connection and try again.") };
  revalidateStock(p.supplier_id);
  return { success: true, itemId: (data as any).id, quantity: q, combined: false, message: `Added ${p.name}.` };
}

/** Sets the quantity of a line already on the order list (e.g. "Already on list: 2 cartons" → 3). */
export async function setOrderLineQuantity(itemId: string, quantity: number): Promise<StockResult> {
  if (!validListQuantity(Number(quantity))) return { success: false, error: "Enter a quantity from 1 to 9,999." };
  return updateStockItemQuantity(itemId, quantity);
}
