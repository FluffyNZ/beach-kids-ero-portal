import type { ProductPageDetails } from "./product-page";
import type { StockProduct } from "./types";
import { formatNzd } from "./price";
import { soldAsLabel } from "./format";

// What "Refresh from supplier" would change, for staff to review before
// anything is applied. Something we entered ourselves (a price from an
// invoice, a photo we uploaded, a name or code that differs) is never
// ticked by default.

export type RefreshField = "supplierProductName" | "productCode" | "orderUnit" | "price" | "priceChecked" | "photo";

export type RefreshChange = {
  field: RefreshField;
  label: string;
  current: string;
  proposed: string;
  /** Ticked to start with? */
  recommended: boolean;
  /** Why it isn't ticked, e.g. "You entered this price". */
  caution: string | null;
};

export type RefreshValues = {
  supplierProductName: string | null;
  productCode: string | null;
  orderUnit: string | null;
  packQuantity: number | null;
  packItem: string | null;
  price: number | null;
  image: string | null;
};

/** Values from the page, or from the option chosen when there are several. */
export function valuesFrom(details: ProductPageDetails, optionIndex: number | null): RefreshValues {
  const o = optionIndex !== null ? details.options[optionIndex] : null;
  return {
    supplierProductName: o && details.name ? `${details.name} – ${o.label}` : details.name,
    productCode: o?.code ?? details.code,
    orderUnit: o ? o.unit : details.unit,
    packQuantity: o ? o.packQuantity : details.packQuantity,
    packItem: o ? o.packItem : details.packItem,
    price: o ? o.price : details.price,
    image: o?.image ?? details.image,
  };
}

const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

export function refreshChanges(product: StockProduct, v: RefreshValues): RefreshChange[] {
  const out: RefreshChange[] = [];
  const text = (field: RefreshField, label: string, current: string | null | undefined, proposed: string | null) => {
    if (!proposed || same(current, proposed)) return;
    out.push({ field, label, current: current || "Not set", proposed, recommended: !current, caution: current ? "Differs from what’s saved — tick to use the website’s." : null });
  };
  text("supplierProductName", "Supplier’s product name", product.supplierProductName, v.supplierProductName);
  text("productCode", "Product code", product.productCode, v.productCode);
  const nowSold = soldAsLabel(product.orderUnit, product.packQuantity, product.packItem);
  const siteSold = v.orderUnit ? soldAsLabel(v.orderUnit, v.packQuantity, v.packItem) : null;
  if (siteSold && !same(nowSold, siteSold)) {
    out.push({ field: "orderUnit", label: "Sold as", current: nowSold, proposed: siteSold, recommended: false, caution: "This changes what the price buys — only tick it if the website’s price is for this." });
  }
  const current = product.priceNzd ?? null;
  if (v.price !== null && current !== v.price) {
    const manual = product.priceSource === "manual";
    out.push({
      field: "price",
      label: "Price",
      current: current === null ? "Not set" : `${formatNzd(current)}${manual ? " (entered by us)" : " (from website)"}`,
      proposed: formatNzd(v.price),
      recommended: current === null || !manual,
      caution: manual ? "You entered this price (e.g. from an invoice), so it’s kept unless you tick this." : null,
    });
  } else if (v.price !== null && current === v.price) {
    out.push({ field: "priceChecked", label: "Price", current: formatNzd(current), proposed: `Same on the website — mark as checked today`, recommended: true, caution: null });
  }
  if (v.image) {
    if (product.photoSource === "upload") {
      out.push({ field: "photo", label: "Photo", current: "Your uploaded photo", proposed: "The website’s photo", recommended: false, caution: "You uploaded this photo, so it’s kept unless you tick this." });
    } else if (!product.photoUrl) {
      out.push({ field: "photo", label: "Photo", current: "No photo", proposed: "The website’s photo", recommended: true, caution: null });
    } else {
      out.push({ field: "photo", label: "Photo", current: "Website photo saved earlier", proposed: "Latest website photo", recommended: false, caution: "Only tick this if the product looks different now." });
    }
  }
  return out;
}
