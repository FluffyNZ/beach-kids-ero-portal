import type { StockItem, StockSupplier, SupplierNameRef } from "./types";

// Shared by the screen, "Copy order list" and the email draft, so an item
// reads the same everywhere: "Wet wipes — 2 × 12-pack".

export const CENTRE_NAME = "Beach Kids Waihi";

/** 2 → "2", 1.5 → "1.5" */
export function formatQuantity(quantity: number): string {
  const n = Number(quantity);
  if (!Number.isFinite(n)) return "0";
  return String(Math.round(n * 100) / 100);
}

/** "2 × 12-pack", "2 × pack (6 bottles)", or just "2" when no pack size was given. */
export function quantityLabel(item: Pick<StockItem, "quantity" | "unit"> & Partial<Pick<StockItem, "packQuantity" | "packItem">>): string {
  const qty = formatQuantity(item.quantity);
  const pack = packDetail(item.packQuantity, item.packItem);
  return item.unit ? `${qty} × ${item.unit}${pack ? ` (${pack})` : ""}` : qty;
}

/** 6, "bottles" → "6 bottles"; 16, null → "16"; nothing → "". */
export function packDetail(quantity: number | null | undefined, item: string | null | undefined): string {
  if (!quantity) return "";
  return item?.trim() ? `${quantity} ${item.trim()}` : `${quantity}`;
}

/** "Each", "Pack of 6 bottles", "Carton of 16 packs", "Box", "Tub of 2 kg". */
export function soldAsLabel(unit: string | null | undefined, packQuantity?: number | null, packItem?: string | null): string {
  const u = (unit ?? "").trim();
  const word = u ? u.charAt(0).toUpperCase() + u.slice(1) : "Each";
  const pack = packDetail(packQuantity, packItem);
  return pack && !/^each$/i.test(u) ? `${word} of ${pack}` : word;
}

/** The unit word for a quantity: 1 → "bottle", 2 → "bottles"; each stays "each"; "12-pack" stays as typed. */
export function unitWord(quantity: number, unit: string | null | undefined): string {
  const u = (unit ?? "").trim();
  if (!u || /^each$/i.test(u)) return "each";
  if (/^[a-z ]+$/i.test(u)) return Number(quantity) === 1 ? u : /(s|x|ch|sh)$/i.test(u) ? `${u}es` : `${u}s`;
  return u;
}

/** "Wet wipes — 2 × 12-pack" */
export function itemLine(item: Pick<StockItem, "itemName" | "quantity" | "unit">): string {
  return `${item.itemName} — ${quantityLabel(item)}`;
}

/** The line as the supplier sees it: the supplier's own product name and
 * code when saved on the stock list, and any supplier-facing note. */
export function supplierLine(
  item: Pick<StockItem, "itemName" | "quantity" | "unit" | "note" | "noteForSupplier"> & Partial<Pick<StockItem, "supplierProductName" | "productCode">>
): string {
  const extra = [item.supplierProductName, item.productCode ? `code ${item.productCode}` : null, item.note && item.noteForSupplier ? item.note : null].filter(Boolean);
  return `${itemLine(item)}${extra.length ? ` (${extra.join(", ")})` : ""}`;
}

/** 2, "carton" → "2 cartons"; 1, "12-pack" → "1 × 12-pack"; 3, "each" → "3". */
export function amountLabel(quantity: number, unit: string | null): string {
  const q = formatQuantity(quantity);
  const u = (unit ?? "").trim();
  if (!u) return q;
  if (/^each$/i.test(u)) return `${q} each`;
  if (/^[a-z ]+$/i.test(u) && !/\d/.test(u)) {
    const plural = Number(quantity) === 1 ? u : /(s|x|ch|sh)$/i.test(u) ? `${u}es` : `${u}s`;
    return `${q} ${plural}`;
  }
  return `${q} × ${u}`;
}

function toUtc(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** "Tue 8 Dec" (year added when it's not this year). */
export function shortNzDate(date: string, todayNz?: string): string {
  const sameYear = todayNz ? todayNz.slice(0, 4) === date.slice(0, 4) : false;
  return new Intl.DateTimeFormat("en-NZ", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  })
    .format(new Date(toUtc(date)))
    .replace(",", "");
}

/** "Tuesday 8 December 2026" */
export function longNzDate(date: string): string {
  return new Intl.DateTimeFormat("en-NZ", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(toUtc(date)))
    .replace(",", "");
}

/** "8 December 2026" */
export function plainNzDate(date: string): string {
  return new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(toUtc(date)));
}

export function nzDateOf(timestamp: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland" }).format(new Date(timestamp));
}

/** The key that makes two order-list lines "the same thing" for the supplier: same product (or name), same purchase unit and pack. */
export function supplierKey(i: Pick<StockItem, "itemName" | "unit"> & Partial<Pick<StockItem, "productId" | "packQuantity" | "packItem">>): string {
  const n = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  return [i.productId ? `p:${i.productId}` : `n:${n(i.itemName)}`, n(i.unit), i.packQuantity ?? "", n(i.packItem)].join("|");
}

/**
 * What the supplier needs to see: lines for the same product in the same
 * purchase unit (e.g. glue sticks for Tainui and for Pukewa) added together.
 * Supplier-facing notes are kept (joined if they differ). Order is kept.
 */
export function combineLines<T extends StockItem>(items: T[]): T[] {
  const out: T[] = [];
  const byKey = new Map<string, T>();
  for (const i of items) {
    const k = supplierKey(i);
    const hit = byKey.get(k);
    if (!hit) {
      const copy = { ...i };
      byKey.set(k, copy);
      out.push(copy);
      continue;
    }
    hit.quantity = Math.round((Number(hit.quantity) + Number(i.quantity)) * 100) / 100;
    const notes = [hit.note && hit.noteForSupplier ? hit.note : null, i.note && i.noteForSupplier ? i.note : null].filter(Boolean) as string[];
    const unique = Array.from(new Set(notes));
    if (unique.length) {
      hit.note = unique.join("; ");
      hit.noteForSupplier = true;
    }
  }
  return out;
}

/** The plain-text list used by "Copy order list". Lines for different rooms are combined. */
export function orderListText(supplier: Pick<StockSupplier, "name">, items: StockItem[], dateNz: string): string {
  return [
    `${CENTRE_NAME} — order for ${supplier.name}`,
    plainNzDate(dateNz),
    "",
    ...combineLines(items).map((i) => `- ${supplierLine(i)}`),
  ].join("\n");
}

export type EmailDraft = { to: string; subject: string; body: string };

/** The draft for "Prepare email". Nothing is sent from Earlydesk. */
export function orderEmailDraft(supplier: Pick<StockSupplier, "name" | "orderEmail">, items: StockItem[], dateNz: string): EmailDraft {
  return {
    to: supplier.orderEmail ?? "",
    subject: `Order from ${CENTRE_NAME} — ${plainNzDate(dateNz)}`,
    body: [
      `Hi ${supplier.name} team,`,
      "",
      "Please could we order the following:",
      "",
      ...combineLines(items).map((i) => `- ${supplierLine(i)}`),
      "",
      "Thanks,",
      CENTRE_NAME,
    ].join("\n"),
  };
}

export function mailtoHref(draft: EmailDraft): string {
  return `mailto:${encodeURIComponent(draft.to)}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;
}

/** Adds https:// when a website was typed without it. */
export function normaliseWebsite(value: string | null | undefined): string | null {
  const v = value?.trim();
  if (!v) return null;
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

/** "www.gilmours.co.nz" style label for a saved website. */
export function websiteLabel(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
}

// --- Similar supplier names --------------------------------------------------

function normaliseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b(ltd|limited|nz|new zealand|the|and|co)\b/g, " ")
    .replace(/[^a-z0-9]/g, "");
}

function distance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

/** Existing suppliers whose names look like `name` ("Clean Boss" ~ "Cleanboss Ltd"). */
export function similarSuppliers(name: string, existing: SupplierNameRef[], excludeId?: string): SupplierNameRef[] {
  const n = normaliseName(name);
  if (n.length < 2) return [];
  return existing.filter((s) => {
    if (s.id === excludeId) return false;
    const e = normaliseName(s.name);
    if (!e) return false;
    if (e === n) return true;
    if (Math.min(e.length, n.length) >= 4 && (e.includes(n) || n.includes(e))) return true;
    return distance(e, n) <= (Math.max(e.length, n.length) >= 8 ? 2 : 1);
  });
}

/** Same item and pack size (for combining when reusing an order). */
export function sameItem(a: Pick<StockItem, "itemName" | "unit">, b: Pick<StockItem, "itemName" | "unit">): boolean {
  const norm = (s: string | null) => (s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  return norm(a.itemName) === norm(b.itemName) && norm(a.unit) === norm(b.unit);
}
