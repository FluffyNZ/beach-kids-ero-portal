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
  if (!unit) e.orderUnit = "Choose how it’s ordered.";
  else if (unit.length > 60) e.orderUnit = "Keep this under 60 characters.";
  if (input.supplierProductName.trim().length > 200) e.supplierProductName = "Keep this under 200 characters.";
  if (input.productCode.trim().length > 60) e.productCode = "Keep the code under 60 characters.";
  if (input.notes.trim().length > 500) e.notes = "Keep notes under 500 characters.";
  return e;
}

/** A whole-number quantity from 1 to 9,999 for the order list. */
export function validListQuantity(q: number): boolean {
  return Number.isFinite(q) && q >= 1 && q <= 9999 && Math.round(q * 100) === q * 100;
}
