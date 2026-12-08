import type { StockProduct } from "./types";

// Finding stock items as you type "What do you need?". Every word typed has
// to match somewhere (name, supplier's product name, code, supplier or how
// it's ordered); "glove" finds "Large gloves" and "gloves" finds "Glove liners".

const norm = (s: string | null | undefined) =>
  (s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** "gloves" → "glove", "boxes" → "box" (only for longer words). */
const stem = (w: string) => (w.length > 4 && w.endsWith("es") && /(x|ch|sh|ss)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

export function searchProducts(products: StockProduct[], query: string, limit = 8): StockProduct[] {
  const words = norm(query).split(" ").filter(Boolean).map(stem);
  if (!words.length) return [];
  const scored: { p: StockProduct; score: number }[] = [];
  for (const p of products) {
    const name = norm(p.name);
    const hay = [name, norm(p.supplierProductName), norm(p.productCode), norm(p.supplierName), norm(p.orderUnit)].join(" ");
    if (!words.every((w) => hay.includes(w))) continue;
    let score = 0;
    const first = words[0];
    if (name.startsWith(first)) score += 30;
    else if (name.split(" ").some((part) => part.startsWith(first))) score += 20;
    else if (name.includes(first)) score += 10;
    if (norm(p.productCode) === norm(query)) score += 40;
    score -= name.length / 100;
    scored.push({ p, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name, "en-NZ", { sensitivity: "base" }))
    .slice(0, limit)
    .map((x) => x.p);
}

/** Same name and order unit at the same supplier (case and spacing ignored). */
export function sameProduct(a: Pick<StockProduct, "name" | "orderUnit" | "supplierId">, b: Pick<StockProduct, "name" | "orderUnit" | "supplierId">): boolean {
  const n = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  return a.supplierId === b.supplierId && n(a.name) === n(b.name) && n(a.orderUnit) === n(b.orderUnit);
}
