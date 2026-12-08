"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isAuthorisedManagement } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";
import { normaliseWebsite, sameItem, similarSuppliers } from "@/lib/stock/format";
import { validateItem, validateSupplier, type ItemFieldErrors, type ItemInput, type SupplierFieldErrors, type SupplierInput } from "@/lib/stock/validate";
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
  if (supplierId) revalidatePath(`/stock-orders/${supplierId}`);
}

function friendly(error: { message?: string; code?: string } | null, fallback: string): string {
  const m = error?.message ?? "";
  if (/does not exist|could not find the table/i.test(m)) return "Stock Orders needs database update 0068 to be run in Supabase first.";
  if (/stock_items_placed_locked/.test(m)) return "That item has already been ordered, so it can’t be changed. Refresh to see the current list.";
  if (/stock_order_nothing_to_place/.test(m)) return "These items have already been marked as placed — refresh to see the order in the history.";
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
