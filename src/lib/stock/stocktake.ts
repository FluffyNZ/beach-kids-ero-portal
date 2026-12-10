// Stocktake (migration 0085): pure helpers shared by the server and the screens.
// A stocktake is what we physically counted on one date. It reuses the
// stock list's products; shortages go onto the existing order list.

import { amountLabel, formatQuantity } from "./format";

export type StocktakeStatus = "in_progress" | "completed" | "discarded";

export type StockCategory = { id: string; name: string; sortOrder: number };
export type StockLocation = { id: string; name: string; sortOrder: number };

/** One product + location in a count, as it was when the count started. */
export type StocktakeLine = {
  id: string;
  productId: string | null;
  locationId: string | null;
  inWalk: boolean;
  productName: string;
  categoryName: string | null;
  categorySort: number | null;
  locationName: string;
  locationSort: number;
  countUnit: string;
  decimalsAllowed: boolean;
  targetQuantity: number | null;
  countPerOrderUnit: number | null;
  orderUnit: string | null;
  packQuantity: number | null;
  packItem: string | null;
  supplierId: string | null;
  supplierName: string | null;
  /** null = not counted; 0 = counted, none found. */
  quantity: number | null;
  countedAt: string | null;
  countedByName: string | null;
};

export type StocktakeAddition = {
  productId: string | null;
  productName: string;
  supplierName: string | null;
  orderUnit: string | null;
  quantityAdded: number;
  onListBefore: number;
  lineQuantityAfter: number;
  onHand: number | null;
  targetQuantity: number | null;
  suggestedQuantity: number | null;
  createdAt: string;
  createdByName: string | null;
};

export const COUNT_UNIT_SUGGESTIONS = ["each", "box", "pack", "roll", "bottle", "bag", "loaf", "tub", "tin", "jar", "carton", "kg", "litre"];
/** Units where part-amounts make sense. */
const DECIMAL_UNITS = /^(kg|kgs|kilo|kilos|kilograms?|g|grams?|l|litres?|liters?|ml|millilitres?)$/i;
export const suggestsDecimals = (unit: string) => DECIMAL_UNITS.test(unit.trim());

/** "Boxes" → "box", "loaves" → "loaf", "Rolls" → "roll" — for comparing unit names only. */
export function normUnit(unit: string | null | undefined): string {
  let u = (unit ?? "").toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
  if (!u) return "";
  const special: Record<string, string> = { loaves: "loaf", knives: "knife", each: "each", ea: "each", litres: "litre", liters: "litre", liter: "litre", kgs: "kg", kilos: "kg", kilo: "kg", kilograms: "kg", kilogram: "kg" };
  if (special[u]) return special[u];
  if (/(ches|shes|xes|sses)$/.test(u)) u = u.slice(0, -2);
  else if (/ies$/.test(u)) u = u.slice(0, -3) + "y";
  else if (/[^s]s$/.test(u)) u = u.slice(0, -1);
  return u;
}

/**
 * How many counting units are in one of the supplier's order units, when the
 * stock list already says so: counted by the carton and bought by the carton
 * → 1; counted in boxes, bought by the "Carton of 6 boxes" → 6. Otherwise
 * null — never guessed.
 */
export function deriveConversion(countUnit: string, orderUnit: string | null, packQuantity: number | null, packItem: string | null): number | null {
  const c = normUnit(countUnit);
  if (!c) return null;
  if (orderUnit && normUnit(orderUnit) === c) return 1;
  if (packQuantity && packItem && normUnit(packItem) === c) return packQuantity;
  return null;
}

export type ProductCount = {
  productId: string | null;
  productName: string;
  categoryName: string | null;
  categorySort: number | null;
  countUnit: string;
  targetQuantity: number | null;
  conversion: number | null;
  orderUnit: string | null;
  supplierName: string | null;
  lines: StocktakeLine[];
  /** Lines in this walk that were counted / not counted. */
  counted: StocktakeLine[];
  skipped: StocktakeLine[];
  /** Places this product is also kept that weren't part of the walk. */
  notInWalk: StocktakeLine[];
  /** Every tracked location counted (in this walk) — only then is there a centre total. */
  fullyCounted: boolean;
  total: number | null;
  belowTarget: boolean;
  /** Counting units short of the target (only when fully counted and below target). */
  shortage: number | null;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Groups a count's lines by product, in walk order. */
export function summariseCount(lines: StocktakeLine[]): ProductCount[] {
  const byKey = new Map<string, StocktakeLine[]>();
  for (const l of lines) {
    const key = l.productId ?? `name:${l.productName}`;
    byKey.set(key, [...(byKey.get(key) ?? []), l]);
  }
  const out: ProductCount[] = [];
  byKey.forEach((ls) => {
    const first = ls[0];
    const inWalk = ls.filter((l) => l.inWalk);
    const counted = inWalk.filter((l) => l.quantity !== null);
    const skipped = inWalk.filter((l) => l.quantity === null);
    const notInWalk = ls.filter((l) => !l.inWalk);
    const fullyCounted = skipped.length === 0 && notInWalk.length === 0 && counted.length > 0;
    const total = fullyCounted ? round2(counted.reduce((s, l) => s + Number(l.quantity), 0)) : null;
    const target = first.targetQuantity;
    const belowTarget = fullyCounted && target !== null && total! < target;
    out.push({
      productId: first.productId,
      productName: first.productName,
      categoryName: first.categoryName,
      categorySort: first.categorySort,
      countUnit: first.countUnit,
      targetQuantity: target,
      conversion: first.countPerOrderUnit ?? deriveConversion(first.countUnit, first.orderUnit, first.packQuantity, first.packItem),
      orderUnit: first.orderUnit,
      supplierName: first.supplierName,
      lines: ls,
      counted,
      skipped,
      notInWalk,
      fullyCounted,
      total,
      belowTarget,
      shortage: belowTarget ? round2(target! - total!) : null,
    });
  });
  return out.sort(
    (a, b) =>
      (a.categorySort ?? 9999) - (b.categorySort ?? 9999) ||
      a.productName.localeCompare(b.productName, "en-NZ", { sensitivity: "base" })
  );
}

export type OrderSuggestion =
  | {
      kind: "suggested";
      /** Order units needed to reach the target. */
      needed: number;
      /** Already on the order list (order units). */
      onList: number;
      /** What to add: needed − onList, never below 0. */
      extra: number;
    }
  | { kind: "manual"; reason: "not_fully_counted" | "no_target" | "no_conversion" | "unit_changed"; onList: number }
  | { kind: "enough" };

/**
 * What a count suggests adding to the order list for one product. Example:
 * target 8 boxes, 2 on hand, 6 boxes per carton → 1 carton. If the order list
 * already has enough, extra is 0 ("Already on order list"). Anything that
 * can't be worked out without guessing is left for a person to enter.
 */
export function suggestOrder(p: ProductCount, onList: number, currentOrderUnit: string | null): OrderSuggestion {
  if (!p.fullyCounted) return { kind: "manual", reason: "not_fully_counted", onList };
  if (p.targetQuantity === null) return { kind: "manual", reason: "no_target", onList };
  if (!p.belowTarget) return { kind: "enough" };
  if (currentOrderUnit !== null && p.orderUnit !== null && normUnit(currentOrderUnit) !== normUnit(p.orderUnit)) return { kind: "manual", reason: "unit_changed", onList };
  if (!p.conversion) return { kind: "manual", reason: "no_conversion", onList };
  // Tiny tolerance so 12 ÷ 6 is exactly 2, not 2.0000001.
  const needed = Math.max(1, Math.ceil(round2(p.shortage! / p.conversion) - 1e-9));
  return { kind: "suggested", needed, onList, extra: Math.max(0, round2(needed - onList)) };
}

export const MANUAL_REASON: Record<Exclude<OrderSuggestion, { kind: "suggested" } | { kind: "enough" }>["reason"], string> = {
  not_fully_counted: "Not counted everywhere it's kept, so there's no centre total.",
  no_target: "No target set.",
  no_conversion: "Pack size unknown — enter how many to order.",
  unit_changed: "How it's ordered has changed since this count — enter how many to order.",
};

/** "3 boxes", "2.5 kg", "1 loaf", "0 boxes". */
export function countLabel(quantity: number, unit: string): string {
  if (/^(kg|g|ml|l)$/i.test(unit.trim())) return `${formatQuantity(quantity)} ${unit.trim()}`;
  if (/^loaf$/i.test(unit.trim())) return Number(quantity) === 1 ? "1 loaf" : `${formatQuantity(quantity)} loaves`;
  return amountLabel(quantity, unit);
}

/** Parses what was typed in a count box. "" → null (not counted). */
export function parseCount(text: string, decimalsAllowed: boolean): { ok: true; value: number | null } | { ok: false; error: string } {
  const t = text.trim().replace(",", ".");
  if (t === "") return { ok: true, value: null };
  if (!/^\d+(\.\d+)?$/.test(t)) return { ok: false, error: "Enter a number." };
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n > 100000) return { ok: false, error: "Enter a number from 0 to 100,000." };
  if (!decimalsAllowed && !Number.isInteger(n)) return { ok: false, error: "Whole numbers only for this item." };
  return { ok: true, value: Math.round(n * 100) / 100 };
}

/** Count progress for the walk: lines in the walk counted vs total. */
export function walkProgress(lines: Pick<StocktakeLine, "inWalk" | "quantity">[]): { counted: number; total: number } {
  const walk = lines.filter((l) => l.inWalk);
  return { counted: walk.filter((l) => l.quantity !== null).length, total: walk.length };
}

/** Plain-language messages for database errors raised by 0085. */
export function stocktakeErrorMessage(message: string | undefined, fallback: string): string {
  const m = message ?? "";
  if (/stocktake|stock_count|stock_categories|stock_locations/.test(m) && /does not exist|schema cache|could not find/i.test(m)) return "Stocktake needs database update 0085 to be run in Supabase first.";
  if (/stocktake_whole_numbers_only/.test(m)) return "Whole numbers only for this item.";
  if (/stocktake_locked/.test(m)) return "This count is finished, so it can't be changed. Refresh to see it.";
  if (/stocktake_line_not_in_walk/.test(m)) return "That location isn't part of this walk.";
  if (/stocktake_nothing_counted/.test(m)) return "Nothing has been counted yet. Count at least one item, or discard this count.";
  if (/stocktake_nothing_to_count/.test(m)) return "There's nothing to count there yet. Choose stock items and where they're kept first.";
  if (/stocktake_discard_not_allowed/.test(m)) return "Only authorised management can discard a count.";
  if (/row-level security/i.test(m)) return "Only authorised management can change this.";
  if (/stock_categories_unique_active|stock_locations_unique_active/.test(m)) return "There's already one with that name.";
  return fallback;
}
