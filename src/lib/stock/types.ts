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
