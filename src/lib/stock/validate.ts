import { ORDER_METHODS, type OrderMethod } from "./types";

export type SupplierInput = {
  name: string;
  orderMethod: OrderMethod | null;
  website: string;
  orderEmail: string;
  phone: string;
  orderingNotes: string;
};

export type SupplierFieldErrors = Partial<Record<keyof SupplierInput, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Only the name is required. */
export function validateSupplier(input: SupplierInput): SupplierFieldErrors {
  const e: SupplierFieldErrors = {};
  const name = input.name.trim();
  if (!name) e.name = "Enter the supplier’s name.";
  else if (name.length > 120) e.name = "Keep the name under 120 characters.";
  if (input.orderMethod && !ORDER_METHODS.includes(input.orderMethod)) e.orderMethod = "Choose how you order.";
  const website = input.website.trim();
  if (website && (/\s/.test(website) || !/\.[a-z]{2,}/i.test(website))) e.website = "Enter a website address, e.g. www.example.co.nz.";
  if (input.orderEmail.trim() && !EMAIL_RE.test(input.orderEmail.trim())) e.orderEmail = "Enter a valid email address.";
  if (input.phone.trim().length > 40) e.phone = "Keep the phone number under 40 characters.";
  if (input.orderingNotes.trim().length > 1000) e.orderingNotes = "Keep notes under 1000 characters.";
  return e;
}

export type ItemInput = {
  itemName: string;
  quantity: number;
  unit: string;
  note: string;
  noteForSupplier: boolean;
};

export type ItemFieldErrors = Partial<Record<keyof ItemInput, string>>;

export function validateItem(input: ItemInput): ItemFieldErrors {
  const e: ItemFieldErrors = {};
  const name = input.itemName.trim();
  if (!name) e.itemName = "Enter what’s needed.";
  else if (name.length > 120) e.itemName = "Keep the item name under 120 characters.";
  const q = Number(input.quantity);
  if (!Number.isFinite(q) || q <= 0) e.quantity = "Enter a quantity above 0.";
  else if (q > 9999) e.quantity = "Enter a quantity under 10,000.";
  else if (Math.round(q * 100) !== q * 100) e.quantity = "Use up to two decimal places.";
  if (input.unit.trim().length > 60) e.unit = "Keep the pack size under 60 characters.";
  if (input.note.trim().length > 300) e.note = "Keep the note under 300 characters.";
  return e;
}

export type ProductInput = {
  name: string;
  supplierId: string;
  orderUnit: string;
  supplierProductName: string;
  productCode: string;
  notes: string;
  /** Migration 0080 (optional). */
  productUrl?: string;
  /** NZD per ordering unit; null = price not set. */
  priceNzd?: number | null;
  priceGst?: "incl" | "excl" | "unknown";
  priceCheckedOn?: string | null;
  priceSource?: "website" | "manual";
  /** Migration 0081 (optional): 6 + "bottles" per pack. */
  packQuantity?: number | null;
  packItem?: string;
};

export type ProductFieldErrors = Partial<Record<keyof ProductInput, string>>;

/** Name, supplier and how it's ordered are required; the rest is optional. */
export function validateProduct(input: ProductInput): ProductFieldErrors {
  const e: ProductFieldErrors = {};
  const name = input.name.trim();
  if (!name) e.name = "Enter what it is, e.g. Large gloves.";
  else if (name.length > 120) e.name = "Keep the name under 120 characters.";
  if (!input.supplierId) e.supplierId = "Choose the supplier.";
  const unit = input.orderUnit.trim();
  if (!unit) e.orderUnit = "Choose what it’s sold as.";
  else if (unit.length > 60) e.orderUnit = "Keep this under 60 characters.";
  if (input.supplierProductName.trim().length > 200) e.supplierProductName = "Keep this under 200 characters.";
  if (input.productCode.trim().length > 60) e.productCode = "Keep the code under 60 characters.";
  if (input.notes.trim().length > 500) e.notes = "Keep notes under 500 characters.";
  const pq = input.packQuantity;
  if (pq !== null && pq !== undefined && (!Number.isInteger(pq) || pq < 1 || pq > 100000)) e.packQuantity = "Enter a whole number, e.g. 6.";
  if ((input.packItem ?? "").trim().length > 40) e.packQuantity = "Keep what’s inside under 40 characters, e.g. bottles.";
  if ((input.packItem ?? "").trim() && (pq === null || pq === undefined)) e.packQuantity = "Enter how many are in each, e.g. 6.";
  const link = (input.productUrl ?? "").trim();
  if (link && (!/^https?:\/\/[^\s]+\.[^\s]+/i.test(link) || link.length > 2000)) e.productUrl = "Enter the full link, starting with https://";
  const price = input.priceNzd;
  if (price !== null && price !== undefined) {
    if (!Number.isFinite(price) || price < 0 || price >= 100000) e.priceNzd = "Enter a price in dollars, e.g. 24.50.";
    else if (Math.round(price * 100) !== Math.round(price * 1000) / 10) e.priceNzd = "Use dollars and cents, e.g. 24.50.";
    if (!input.priceGst) e.priceGst = "Choose incl. GST, excl. GST or GST unknown.";
    if (input.priceCheckedOn && !/^\d{4}-\d{2}-\d{2}$/.test(input.priceCheckedOn)) e.priceCheckedOn = "Choose a date.";
  }
  return e;
}

/** "$24.50" or "24.5" → 24.5; blank → null; anything else → NaN. */
export function parsePrice(text: string): number | null {
  const t = text.replace(/[$,\s]/g, "").replace(/nzd/i, "");
  if (!t) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return NaN;
  return Number(t);
}

/** A whole-number quantity from 1 to 9,999 for the order list. */
export function validListQuantity(q: number): boolean {
  return Number.isFinite(q) && q >= 1 && q <= 9999 && Math.round(q * 100) === q * 100;
}
