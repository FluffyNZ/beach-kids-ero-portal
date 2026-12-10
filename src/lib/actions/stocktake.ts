"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isAuthorisedManagement } from "@/lib/data/profiles";
import { parseCount, stocktakeErrorMessage } from "@/lib/stock/stocktake";

// Stocktake server actions (migration 0085).
//   - Anyone signed in can start, count, finish and add a count's shortages
//     to the order list (like the order list itself).
//   - Categories, locations and what's counted are for authorised management
//     (profiles.role = 'admin'); the database enforces the same rule.
// Nothing here places an order or contacts a supplier.

export type StocktakeResult = { success: true; id: string; message?: string } | { success: false; error: string };

const NOT_AUTHORISED = { success: false as const, error: "Only authorised management can change stocktake categories, locations and items." };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function currentUserId(): Promise<string | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

function revalidate(stocktakeId?: string) {
  revalidatePath("/stock-orders/stocktake");
  revalidatePath("/stock-orders/stocktake/setup");
  revalidatePath("/stock-orders");
  if (stocktakeId) {
    revalidatePath(`/stock-orders/stocktake/${stocktakeId}`);
    revalidatePath(`/stock-orders/stocktake/${stocktakeId}/review`);
  }
}

const cleanName = (s: string) => (s ?? "").trim().replace(/\s+/g, " ");

// --- Categories and locations -----------------------------------------------------

type ListTable = "stock_categories" | "stock_locations";
const LABEL: Record<ListTable, string> = { stock_categories: "category", stock_locations: "location" };

async function createListEntry(table: ListTable, name: string): Promise<StocktakeResult> {
  if (!(await isAuthorisedManagement())) return NOT_AUTHORISED;
  const n = cleanName(name);
  if (!n || n.length > 60) return { success: false, error: `Enter a ${LABEL[table]} name (up to 60 characters).` };
  const supabase = createClient();
  const userId = await currentUserId();
  const { data: rows } = await supabase.from(table).select("sort_order").is("archived_at", null);
  const next = Math.max(0, ...((rows ?? []) as any[]).map((r) => Number(r.sort_order) || 0)) + 10;
  const { data, error } = await supabase.from(table).insert({ name: n, sort_order: next, created_by: userId, updated_by: userId } as any).select("id").single();
  if (error || !data) return { success: false, error: error?.code === "23505" ? `There's already a ${LABEL[table]} called “${n}”.` : stocktakeErrorMessage(error?.message, `The ${LABEL[table]} couldn't be added. Try again.`) };
  revalidate();
  return { success: true, id: (data as any).id };
}

async function renameListEntry(table: ListTable, id: string, name: string): Promise<StocktakeResult> {
  if (!(await isAuthorisedManagement())) return NOT_AUTHORISED;
  const n = cleanName(name);
  if (!n || n.length > 60) return { success: false, error: `Enter a ${LABEL[table]} name (up to 60 characters).` };
  const supabase = createClient();
  const { error } = await (supabase.from(table) as any).update({ name: n, updated_by: await currentUserId() }).eq("id", id).is("archived_at", null);
  if (error) return { success: false, error: error.code === "23505" ? `There's already a ${LABEL[table]} called “${n}”.` : stocktakeErrorMessage(error.message, "That couldn't be renamed. Try again.") };
  revalidate();
  return { success: true, id };
}

/** Moves one entry up or down; the whole list is renumbered so the order is always clear. */
async function moveListEntry(table: ListTable, id: string, direction: "up" | "down"): Promise<StocktakeResult> {
  if (!(await isAuthorisedManagement())) return NOT_AUTHORISED;
  const supabase = createClient();
  const { data, error } = await supabase.from(table).select("id, name, sort_order").is("archived_at", null);
  if (error) return { success: false, error: stocktakeErrorMessage(error.message, "The order couldn't be changed. Try again.") };
  const list = ((data ?? []) as any[]).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.name).localeCompare(String(b.name), "en-NZ", { sensitivity: "base" }));
  const i = list.findIndex((r) => r.id === id);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return { success: true, id };
  [list[i], list[j]] = [list[j], list[i]];
  const userId = await currentUserId();
  for (let k = 0; k < list.length; k++) {
    const want = (k + 1) * 10;
    if (list[k].sort_order === want) continue;
    const { error: e } = await (supabase.from(table) as any).update({ sort_order: want, updated_by: userId }).eq("id", list[k].id);
    if (e) return { success: false, error: stocktakeErrorMessage(e.message, "The order couldn't be changed. Refresh and try again.") };
  }
  revalidate();
  return { success: true, id };
}

export async function createStockCategory(name: string) {
  return createListEntry("stock_categories", name);
}
export async function renameStockCategory(id: string, name: string) {
  return renameListEntry("stock_categories", id, name);
}
export async function moveStockCategory(id: string, direction: "up" | "down") {
  return moveListEntry("stock_categories", id, direction);
}
/** Removes a category. Products in it keep their place on the stock list and show as “No category”. */
export async function archiveStockCategory(id: string): Promise<StocktakeResult> {
  if (!(await isAuthorisedManagement())) return NOT_AUTHORISED;
  const supabase = createClient();
  const userId = await currentUserId();
  const { error } = await (supabase.from("stock_categories") as any).update({ archived_at: new Date().toISOString(), updated_by: userId }).eq("id", id);
  if (error) return { success: false, error: stocktakeErrorMessage(error.message, "The category couldn't be removed. Try again.") };
  await (supabase.from("stock_products") as any).update({ category_id: null }).eq("category_id", id);
  revalidate();
  return { success: true, id };
}

export async function createStockLocation(name: string) {
  return createListEntry("stock_locations", name);
}
export async function renameStockLocation(id: string, name: string) {
  return renameListEntry("stock_locations", id, name);
}
export async function moveStockLocation(id: string, direction: "up" | "down") {
  return moveListEntry("stock_locations", id, direction);
}
/** Removes a location — only once nothing is counted there, so items never silently drop off a walk. */
export async function archiveStockLocation(id: string): Promise<StocktakeResult> {
  if (!(await isAuthorisedManagement())) return NOT_AUTHORISED;
  const supabase = createClient();
  const { data: used } = await supabase.from("stock_count_item_locations").select("product_id").eq("location_id", id);
  if ((used ?? []).length) return { success: false, error: `${(used ?? []).length} stock item${(used ?? []).length === 1 ? " is" : "s are"} counted here. Move them to another location first.` };
  const { error } = await (supabase.from("stock_locations") as any).update({ archived_at: new Date().toISOString(), updated_by: await currentUserId() }).eq("id", id);
  if (error) return { success: false, error: stocktakeErrorMessage(error.message, "The location couldn't be removed. Try again.") };
  revalidate();
  return { success: true, id };
}

// --- What's counted --------------------------------------------------------------------

export type TrackedItemInput = {
  included: boolean;
  countUnit: string;
  decimalsAllowed: boolean;
  targetQuantity: number | null;
  countPerOrderUnit: number | null;
  locationIds: string[];
  categoryId: string | null;
};

/** Sets a stock-list product's stocktake settings (and its category). The product itself is not copied. */
export async function saveTrackedItem(productId: string, input: TrackedItemInput): Promise<StocktakeResult> {
  if (!(await isAuthorisedManagement())) return NOT_AUTHORISED;
  const unit = cleanName(input.countUnit);
  if (input.included && (!unit || unit.length > 30)) return { success: false, error: "Enter what one counted unit is, e.g. box, roll, loaf or kg." };
  const target = input.targetQuantity === null || input.targetQuantity === undefined || (input.targetQuantity as any) === "" ? null : Number(input.targetQuantity);
  if (target !== null && (!Number.isFinite(target) || target < 0 || target > 100000)) return { success: false, error: "The target must be a number from 0 to 100,000, or left blank." };
  if (target !== null && !input.decimalsAllowed && !Number.isInteger(target)) return { success: false, error: "The target must be a whole number for this item (or allow part-amounts)." };
  const conv = input.countPerOrderUnit === null || input.countPerOrderUnit === undefined || (input.countPerOrderUnit as any) === "" ? null : Number(input.countPerOrderUnit);
  if (conv !== null && (!Number.isFinite(conv) || conv <= 0 || conv > 100000)) return { success: false, error: "How many are in one order unit must be more than 0, or left blank." };
  const locationIds = Array.from(new Set((input.locationIds ?? []).filter((x) => UUID.test(x))));
  if (input.included && !locationIds.length) return { success: false, error: "Choose at least one place where it's counted." };

  const supabase = createClient();
  const userId = await currentUserId();
  const { data: product } = await supabase.from("stock_products").select("id, archived_at").eq("id", productId).maybeSingle();
  if (!product || (product as any).archived_at) return { success: false, error: "That item isn't on the stock list any more. Refresh and try again." };
  if (input.categoryId) {
    const { data: cat } = await supabase.from("stock_categories").select("id").eq("id", input.categoryId).is("archived_at", null).maybeSingle();
    if (!cat) return { success: false, error: "That category has been removed. Refresh and choose another." };
  }
  if (locationIds.length) {
    const { data: locs } = await supabase.from("stock_locations").select("id").in("id", locationIds).is("archived_at", null);
    if ((locs ?? []).length !== locationIds.length) return { success: false, error: "One of those locations has been removed. Refresh and try again." };
  }

  const { data: existing, error: readError } = await supabase.from("stock_count_items").select("product_id, count_unit").eq("product_id", productId).maybeSingle();
  if (readError) return { success: false, error: stocktakeErrorMessage(readError.message, "The settings couldn't be saved. Try again.") };
  if (!existing && !input.included) {
    // Nothing to keep: just the category.
  } else {
    const row = {
      included: input.included,
      count_unit: unit || (existing as any)?.count_unit || "each",
      decimals_allowed: Boolean(input.decimalsAllowed),
      target_quantity: target,
      count_per_order_unit: conv,
      updated_by: userId,
    };
    const { error } = existing
      ? await (supabase.from("stock_count_items") as any).update(row).eq("product_id", productId)
      : await supabase.from("stock_count_items").insert({ ...row, product_id: productId, created_by: userId } as any);
    if (error) return { success: false, error: stocktakeErrorMessage(error.message, "The settings couldn't be saved. Try again.") };

    // Locations: add the new ones, then remove the ones no longer used.
    const { data: had } = await supabase.from("stock_count_item_locations").select("location_id").eq("product_id", productId);
    const before = new Set(((had ?? []) as any[]).map((r) => r.location_id as string));
    const add = locationIds.filter((id) => !before.has(id));
    const remove = Array.from(before).filter((id) => !locationIds.includes(id));
    if (add.length) {
      const { error: e } = await supabase.from("stock_count_item_locations").insert(add.map((location_id) => ({ product_id: productId, location_id })) as any);
      if (e) return { success: false, error: stocktakeErrorMessage(e.message, "The locations couldn't be saved. Refresh and try again.") };
    }
    if (remove.length && input.included) {
      const { error: e } = await supabase.from("stock_count_item_locations").delete().eq("product_id", productId).in("location_id", remove);
      if (e) return { success: false, error: stocktakeErrorMessage(e.message, "The locations couldn't be saved. Refresh and try again.") };
    }
  }

  const { error: catError } = await (supabase.from("stock_products") as any).update({ category_id: input.categoryId || null, updated_by: userId }).eq("id", productId);
  if (catError) return { success: false, error: stocktakeErrorMessage(catError.message, "Saved, but the category couldn't be set. Try again.") };
  revalidate();
  revalidatePath("/stock-orders/stock-list");
  return { success: true, id: productId };
}

// --- Counting -----------------------------------------------------------------------------

/** Starts a count (or returns the one already in progress). locationIds empty = every location. */
export async function startStocktake(requestKey: string, locationIds: string[]): Promise<StocktakeResult> {
  if (!(await currentUserId())) return { success: false, error: "Sign in again to start a stocktake." };
  if (!UUID.test(requestKey)) return { success: false, error: "Refresh the page and try again." };
  const ids = (locationIds ?? []).filter((x) => UUID.test(x));
  const supabase = createClient();
  const { data, error } = await (supabase as any).rpc("start_stocktake", { p_request_key: requestKey, p_location_ids: ids.length ? ids : null });
  if (error || !data) return { success: false, error: stocktakeErrorMessage(error?.message, "The stocktake couldn't be started. Check your connection and try again.") };
  revalidate(String(data));
  return { success: true, id: String(data) };
}

/** Saves one count as soon as it's entered. Text "" = not counted (blank is never 0). */
export async function saveStocktakeCount(lineId: string, value: string): Promise<{ success: true; quantity: number | null } | { success: false; error: string }> {
  if (!UUID.test(lineId)) return { success: false, error: "Refresh the page and try again." };
  const supabase = createClient();
  const { data: line, error: readError } = await supabase.from("stocktake_lines").select("id, stocktake_id, in_walk, decimals_allowed").eq("id", lineId).maybeSingle();
  if (readError || !line) return { success: false, error: stocktakeErrorMessage(readError?.message, "That line couldn't be found. Refresh the page.") };
  const parsed = parseCount(String(value ?? ""), Boolean((line as any).decimals_allowed));
  if (!parsed.ok) return { success: false, error: parsed.error };
  if (!(line as any).in_walk) return { success: false, error: "That location isn't part of this walk." };
  const { data: take } = await supabase.from("stocktakes").select("status").eq("id", (line as any).stocktake_id).maybeSingle();
  if ((take as any)?.status !== "in_progress") return { success: false, error: "This count is finished, so it can't be changed. Refresh to see it." };
  const { error } = await (supabase.from("stocktake_lines") as any).update({ quantity: parsed.value }).eq("id", lineId);
  if (error) return { success: false, error: stocktakeErrorMessage(error.message, "Not saved — check your connection and try again.") };
  return { success: true, quantity: parsed.value };
}

/** Finishes a count. Uncounted lines stay recorded as not counted. Places no order. */
export async function finishStocktake(stocktakeId: string, note: string): Promise<StocktakeResult> {
  if (!(await currentUserId())) return { success: false, error: "Sign in again to finish the stocktake." };
  const supabase = createClient();
  const { data: take } = await supabase.from("stocktakes").select("status").eq("id", stocktakeId).maybeSingle();
  if (!take) return { success: false, error: "That count couldn't be found. Refresh the page." };
  if ((take as any).status === "completed") return { success: true, id: stocktakeId, message: "Already finished." };
  if ((take as any).status !== "in_progress") return { success: false, error: "This count was discarded." };
  const { data: anyCounted } = await supabase.from("stocktake_lines").select("id").eq("stocktake_id", stocktakeId).not("quantity", "is", null).limit(1);
  if (!(anyCounted ?? []).length) return { success: false, error: "Nothing has been counted yet. Count at least one item, or discard this count." };
  const n = (note ?? "").trim().slice(0, 500) || null;
  const { error } = await (supabase.from("stocktakes") as any).update({ status: "completed", note: n }).eq("id", stocktakeId).eq("status", "in_progress");
  if (error) return { success: false, error: stocktakeErrorMessage(error.message, "The count couldn't be finished. Check your connection and try again.") };
  revalidate(stocktakeId);
  return { success: true, id: stocktakeId };
}

/** Discards an unfinished count (kept in history as discarded). Authorised management only. */
export async function discardStocktake(stocktakeId: string): Promise<StocktakeResult> {
  if (!(await isAuthorisedManagement())) return { success: false, error: "Only authorised management can discard a count." };
  const supabase = createClient();
  const { error } = await (supabase.from("stocktakes") as any).update({ status: "discarded" }).eq("id", stocktakeId).eq("status", "in_progress");
  if (error) return { success: false, error: stocktakeErrorMessage(error.message, "The count couldn't be discarded. Try again.") };
  revalidate(stocktakeId);
  return { success: true, id: stocktakeId };
}

// --- Adding to the order list ------------------------------------------------------------------

export type OrderAddInput = {
  productId: string;
  /** Order units to add. */
  quantity: number;
  /** What the screen showed as already on the order list. */
  expectedOnList: number;
  onHand: number | null;
  target: number | null;
  /** The suggestion shown (order units), or null if entered by hand. */
  suggested: number | null;
};

export type OrderAddOutcome = {
  productId: string;
  status: "added" | "already_added" | "list_changed" | "product_archived" | "supplier_archived" | "bad_quantity" | "not_finished" | "not_in_count" | "error";
  quantityAdded?: number;
  lineQuantity?: number;
  onList?: number;
  message: string;
};

/**
 * Adds the selected shortages to the existing draft order list — one product
 * at a time, each at most once per count. Never places or sends an order.
 */
export async function addStocktakeToOrderList(stocktakeId: string, items: OrderAddInput[]): Promise<{ success: true; outcomes: OrderAddOutcome[] } | { success: false; error: string }> {
  if (!(await currentUserId())) return { success: false, error: "Sign in again to add to the order list." };
  if (!UUID.test(stocktakeId)) return { success: false, error: "Refresh the page and try again." };
  const list = (items ?? []).filter((i) => UUID.test(i.productId)).slice(0, 500);
  if (!list.length) return { success: false, error: "Select at least one item." };
  const supabase = createClient();
  const { data: names } = await supabase.from("stock_products").select("id, name, order_unit").in("id", list.map((i) => i.productId));
  const nameOf = new Map(((names ?? []) as any[]).map((p) => [p.id, p]));
  const outcomes: OrderAddOutcome[] = [];
  for (const i of list) {
    const p = nameOf.get(i.productId);
    const label = p?.name ?? "That item";
    const q = Math.round(Number(i.quantity) * 100) / 100;
    if (!Number.isFinite(q) || q <= 0 || q > 9999) {
      outcomes.push({ productId: i.productId, status: "bad_quantity", message: `${label}: enter a quantity from 1 to 9,999.` });
      continue;
    }
    const { data, error } = await (supabase as any).rpc("stocktake_add_to_order_list", {
      p_stocktake_id: stocktakeId,
      p_product_id: i.productId,
      p_quantity: q,
      p_expected_on_list: Number(i.expectedOnList) || 0,
      p_on_hand: i.onHand,
      p_target: i.target,
      p_suggested: i.suggested,
    });
    if (error || !data) {
      outcomes.push({ productId: i.productId, status: "error", message: `${label}: ${stocktakeErrorMessage(error?.message, "couldn't be added. Refresh and try again.")}` });
      continue;
    }
    const r = data as any;
    const unit = p?.order_unit ?? "";
    const status = r.status as OrderAddOutcome["status"];
    const msg: Record<string, string> = {
      added: `${label}: added ${Number(r.quantity)} — the order list now has ${Number(r.line_quantity)} ${unit}${r.needs_room ? " (the new amount is under Needs a room — choose a room on the order list)" : ""}.`,
      already_added: `${label}: this count already added ${Number(r.quantity)} — the order list had ${Number(r.line_quantity)} ${unit} after that.`,
      list_changed: `${label}: the order list changed (now ${Number(r.on_list)} ${unit}). Nothing added — check the amount and try again.`,
      product_archived: `${label}: no longer on the stock list, so it wasn't added.`,
      supplier_archived: `${label}: its supplier is archived, so it wasn't added.`,
      bad_quantity: `${label}: enter a quantity from 1 to 9,999 (the order list line can't go over 9,999).`,
      not_finished: "Finish the count before adding to the order list.",
      not_in_count: `${label}: not part of this count.`,
    };
    outcomes.push({
      productId: i.productId,
      status,
      quantityAdded: r.quantity !== undefined ? Number(r.quantity) : undefined,
      lineQuantity: r.line_quantity !== undefined ? Number(r.line_quantity) : undefined,
      onList: r.on_list !== undefined ? Number(r.on_list) : undefined,
      message: msg[status] ?? `${label}: couldn't be added.`,
    });
  }
  revalidate(stocktakeId);
  revalidatePath("/stock-orders/stock-list");
  return { success: true, outcomes };
}
