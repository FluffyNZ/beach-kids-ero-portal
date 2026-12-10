export type OrderMethod = "website" | "email" | "phone" | "other";

export const ORDER_METHODS: OrderMethod[] = ["website", "email", "phone", "other"];

export const ORDER_METHOD_LABEL: Record<OrderMethod, string> = {
  website: "Website",
  email: "Email",
  phone: "Phone",
  other: "Other",
};

export type StockSupplier = {
  id: string;
  name: string;
  orderMethod: OrderMethod | null;
  website: string | null;
  orderEmail: string | null;
  phone: string | null;
  orderingNotes: string | null;
  archivedAt: string | null;
};

/** One line on a supplier's list (current or placed). */
export type StockItem = {
  id: string;
  supplierId: string;
  orderId: string | null;
  itemName: string;
  quantity: number;
  /** Pack size or unit, e.g. "12-pack". Null when not given. */
  unit: string | null;
  note: string | null;
  /** Whether the note goes in the order sent to the supplier. */
  noteForSupplier: boolean;
  createdAt: string;
  createdByName: string | null;
  /** The stock-list product this line is for (migration 0079); null for a line typed in by hand. */
  productId?: string | null;
  /** From the stock item, when saved: the supplier's own name and code. */
  supplierProductName?: string | null;
  productCode?: string | null;
  /** Price per unit (0080): follows the stock item while on the list, then fixed when the order is placed. */
  unitPriceNzd?: number | null;
  unitPriceGst?: GstBasis | null;
  /** The stock item's photo (signed link), for the order list. */
  photoUrl?: string | null;
  /** Pack size on this line (0081), fixed once the order is placed. */
  packQuantity?: number | null;
  packItem?: string | null;
  /** Who it's for (0087): a room, Centre, or neither yet ("Needs a room"). */
  orderRoomId?: string | null;
  forCentre?: boolean;
  /** "Tainui", "Centre", or null when no room has been chosen. */
  roomLabel?: string | null;
};

export type PlacedOrder = {
  id: string;
  supplierId: string;
  /** NZ date the order was placed. */
  placedOn: string;
  placedAt: string;
  placedByName: string | null;
  method: OrderMethod | null;
  reference: string | null;
  items: StockItem[];
};

export type SupplierSummary = StockSupplier & {
  currentCount: number;
  lastOrderedOn: string | null;
};

export type SupplierNameRef = { id: string; name: string; archived: boolean };

/** How a stock item is ordered. Anything else can be typed in. (Kept for older items.) */
export const ORDER_UNITS = ["each", "carton", "box", "pack", "6-pack", "12-pack", "bottle", "roll", "bag"] as const;

/** "Sold as" — what one unit of the price buys. Anything else is Custom (typed in). */
export const SOLD_AS = ["each", "pack", "box", "carton", "bottle", "roll"] as const;
export type SoldAs = (typeof SOLD_AS)[number];
export const SOLD_AS_LABEL: Record<SoldAs, string> = { each: "Each", pack: "Pack", box: "Box", carton: "Carton", bottle: "Bottle", roll: "Roll" };

/** A product on the stock list (migration 0079): set up once, reused for every order. */
export type StockProduct = {
  id: string;
  supplierId: string;
  supplierName: string;
  /** What we call it, e.g. "Large gloves". */
  name: string;
  /** How it's ordered: each, carton, 12-pack, … */
  orderUnit: string;
  supplierProductName: string | null;
  productCode: string | null;
  notes: string | null;
  archivedAt: string | null;
  /** Migration 0080 — link, photo and price. */
  productUrl?: string | null;
  photoUrl?: string | null;
  photoSource?: "website" | "upload" | null;
  priceNzd?: number | null;
  priceGst?: GstBasis | null;
  priceCheckedOn?: string | null;
  priceSource?: "website" | "manual" | null;
  /** Migration 0081 — optional pack size, e.g. 6 + "bottles" per pack. */
  packQuantity?: number | null;
  packItem?: string | null;
};

export type GstBasis = "incl" | "excl" | "unknown";
export const GST_LABEL: Record<GstBasis, string> = { incl: "incl. GST", excl: "excl. GST", unknown: "GST unknown" };

/** How a product photo is being set when a stock item is saved. */
export type PhotoChoice =
  | { kind: "keep" }
  | { kind: "none" }
  | { kind: "website"; url: string }
  | { kind: "upload"; storagePath: string };
