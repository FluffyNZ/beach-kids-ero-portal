import { GST_LABEL, type GstBasis } from "./types";

// Prices are NZD per ordering unit (per carton, per 12-pack, …).

const nzd = new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 24.5 → "$24.50" */
export function formatNzd(amount: number): string {
  return nzd.format(amount).replace("NZ$", "$");
}

/** "$24.50 per carton", "$9.80 per 12-pack", or "Price not set". */
export function priceLabel(price: number | null | undefined, unit: string | null | undefined): string {
  if (price === null || price === undefined) return "Price not set";
  const u = (unit ?? "").trim();
  return `${formatNzd(price)} per ${!u || /^each$/i.test(u) ? "item" : u}`;
}

/** "$24.50 per carton · incl. GST" */
export function priceWithGst(price: number | null | undefined, unit: string | null | undefined, gst: GstBasis | null | undefined): string {
  if (price === null || price === undefined) return "Price not set";
  return `${priceLabel(price, unit)} · ${GST_LABEL[gst ?? "unknown"]}`;
}

export type Estimate = { total: number; priced: number; unpriced: number; gst: GstBasis | "mixed" | null };

/** Estimated cost of some lines from their pack prices; unpriced lines are counted, not guessed. */
export function estimate(lines: { quantity: number; price: number | null | undefined; gst: GstBasis | null | undefined }[]): Estimate {
  let total = 0;
  let priced = 0;
  let unpriced = 0;
  const bases = new Set<GstBasis>();
  for (const l of lines) {
    if (l.price === null || l.price === undefined) {
      unpriced++;
      continue;
    }
    total += Number(l.quantity) * l.price;
    priced++;
    bases.add(l.gst ?? "unknown");
  }
  const gst = bases.size === 0 ? null : bases.size === 1 ? [...bases][0] : "mixed";
  return { total: Math.round(total * 100) / 100, priced, unpriced, gst };
}

/** "Estimated $49.00 incl. GST · 1 item not priced" (or "No prices set yet"). */
export function estimateLabel(e: Estimate): string {
  if (e.priced === 0) return e.unpriced ? `No prices set yet (${e.unpriced} item${e.unpriced === 1 ? "" : "s"})` : "";
  const basis = e.gst === "mixed" ? "mix of incl./excl. GST" : e.gst ? GST_LABEL[e.gst] : "";
  const flag = e.unpriced ? ` · ${e.unpriced} item${e.unpriced === 1 ? "" : "s"} not priced` : "";
  return `Estimated ${formatNzd(e.total)}${basis ? ` ${basis}` : ""}${flag}`;
}
