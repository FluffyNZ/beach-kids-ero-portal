// Reads what a supplier's public product page clearly states: the product
// name, code, pack size, photo and price. Only structured data the page
// publishes for this purpose is used (schema.org Product data, Open Graph
// tags and Shopify's product JSON), plus the page title as a last resort.
// Nothing is guessed: anything unclear is left for staff to fill in.
// Pure functions only — the fetching is in fetch-page.ts.

export type PageOption = {
  /** e.g. "Carton of 20" or "12 pack". */
  label: string;
  code: string | null;
  price: number | null;
  /** Suggested "Sold as" unit from the label, e.g. "carton", "pack". */
  unit: string | null;
  /** Suggested pack size, e.g. 16 + "packs" for "Carton of 16 packs". */
  packQuantity: number | null;
  packItem: string | null;
  image: string | null;
};

export type ProductPageDetails = {
  /** The supplier's exact product name. */
  name: string | null;
  /** Shop or brand name, used to suggest the supplier. */
  siteName: string | null;
  code: string | null;
  unit: string | null;
  packQuantity: number | null;
  packItem: string | null;
  image: string | null;
  /** NZD only; a price in another currency is left out (see notes). */
  price: number | null;
  gst: "incl" | "excl" | "unknown";
  /** Several sizes or pack options, for staff to choose from. */
  options: PageOption[];
  loginRequired: boolean;
  /** Plain-language notes on what couldn't be read. */
  notes: string[];
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", ndash: "–", mdash: "—" };
export function decodeEntities(s: string): string {
  return s
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, " ")
    .trim();
}

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? decodeEntities(m[2] ?? m[3] ?? m[4] ?? "") : null;
}

function metaContent(html: string, key: string): string | null {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const t of tags) {
    const k = (attr(t, "property") ?? attr(t, "name") ?? attr(t, "itemprop") ?? "").toLowerCase();
    if (k === key.toLowerCase()) {
      const v = attr(t, "content");
      if (v) return v;
    }
  }
  return null;
}

function absolute(url: string | null | undefined, base: string): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.startsWith("//") ? `https:${url}` : url, base);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function toPrice(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n > 0 && n < 100000 ? Math.round(n * 100) / 100 : null;
}

export type SaleUnit = { unit: string | null; packQuantity: number | null; packItem: string | null };

/**
 * What a price buys, from a label: "Carton of 16 packs" → carton, 16, packs;
 * "Pack of 12" / "12 pack" / "12pk" → pack, 12; "Box of 100" → box, 100;
 * "6 x 1L bottles" → pack, 6, bottles. Nothing clear → all null.
 */
export function saleUnitFromText(text: string | null | undefined): SaleUnit {
  const none: SaleUnit = { unit: null, packQuantity: null, packItem: null };
  if (!text) return none;
  const t = text.toLowerCase();
  const item = (w: string | undefined) => (w && /^[a-z]{3,20}$/.test(w) && !/^(of|and|per|each|the|with|for|ply|white|pk|x)$/.test(w) ? w : null);
  const num = (n: string) => Math.min(100000, Number(n));
  // "carton/box/pack of 16 packs"
  let m = t.match(/\b(carton|ctn|case|box|pack|bag|tub)\s+of\s+(\d{1,5})\s*([a-z]+)?/);
  if (m) return { unit: m[1] === "ctn" || m[1] === "case" ? "carton" : m[1], packQuantity: num(m[2]), packItem: item(m[3]) };
  // "12 pack", "12pk", "12-pack"
  m = t.match(/\b(\d{1,5})\s*(?:-|\s)?(?:pk|pack)\b/);
  if (m) return { unit: "pack", packQuantity: num(m[1]), packItem: null };
  // "6 x 1L bottles"
  m = t.match(/\b(\d{1,4})\s*[x×]\s*(?:[\d.]+\s*(?:ml|l|g|kg)\s*)?([a-z]+)/);
  if (m && item(m[2])) return { unit: "pack", packQuantity: num(m[1]), packItem: item(m[2]) };
  if (/\b(carton|ctn|case)\b/.test(t)) return { ...none, unit: "carton" };
  if (/\bbox\b/.test(t)) return { ...none, unit: "box" };
  if (/\b(each|single|ea)\b/.test(t)) return { ...none, unit: "each" };
  if (/\broll\b/.test(t)) return { ...none, unit: "roll" };
  if (/\bbottle\b/.test(t)) return { ...none, unit: "bottle" };
  if (/\bpack\b/.test(t)) return { ...none, unit: "pack" };
  return none;
}

/** The "Sold as" word alone (kept for callers that only need the unit). */
export function unitFromText(text: string | null | undefined): string | null {
  return saleUnitFromText(text).unit;
}

function asArray<T>(v: T | T[] | undefined | null): T[] {
  return v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];
}

function typeIs(node: any, ...types: string[]): boolean {
  return asArray(node?.["@type"]).some((t: any) => types.includes(String(t)));
}

function firstImage(v: any, base: string): string | null {
  for (const x of asArray(v)) {
    const url = typeof x === "string" ? x : x?.url ?? x?.contentUrl ?? x?.src;
    const abs = absolute(url, base);
    if (abs) return abs;
  }
  return null;
}

function jsonLdNodes(html: string): any[] {
  const out: any[] = [];
  const blocks = html.match(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) ?? [];
  for (const b of blocks) {
    const body = b.replace(/^<script\b[^>]*>/i, "").replace(/<\/script>$/i, "").trim();
    try {
      const parsed = JSON.parse(body);
      const walk = (n: any) => {
        if (!n || typeof n !== "object") return;
        if (Array.isArray(n)) return n.forEach(walk);
        out.push(n);
        if (n["@graph"]) walk(n["@graph"]);
      };
      walk(parsed);
    } catch {
      // Malformed block: ignore it rather than guess.
    }
  }
  return out;
}

type Offer = { price: number | null; currency: string | null; code: string | null; name: string | null };
function offersOf(node: any): Offer[] {
  const offers: Offer[] = [];
  for (const o of asArray(node?.offers)) {
    if (!o) continue;
    if (typeIs(o, "AggregateOffer")) {
      for (const inner of asArray(o.offers)) offers.push({ price: toPrice(inner?.price), currency: inner?.priceCurrency ?? o.priceCurrency ?? null, code: inner?.sku ?? null, name: inner?.name ?? null });
      if (!asArray(o.offers).length) offers.push({ price: toPrice(o.lowPrice === o.highPrice ? o.lowPrice : null), currency: o.priceCurrency ?? null, code: null, name: null });
    } else {
      const spec = o.priceSpecification ? asArray(o.priceSpecification)[0] : null;
      offers.push({ price: toPrice(o.price ?? spec?.price), currency: o.priceCurrency ?? spec?.priceCurrency ?? null, code: o.sku ?? null, name: o.name ?? null });
    }
  }
  return offers;
}

/** Shopify's product JSON gives prices as whole cents (1299 = $12.99); a string with a decimal point is dollars. */
function shopifyPrice(v: unknown): number | string | null {
  if (typeof v === "number") return v / 100;
  return typeof v === "string" ? v : null;
}

/** Shopify themes publish the product (with every variant) as JSON. */
function shopifyProduct(html: string): any | null {
  const scripts = html.match(/<script\b[^>]*>([\s\S]*?)<\/script>/gi) ?? [];
  for (const s of scripts) {
    if (!/"variants"\s*:/.test(s)) continue;
    const body = s.replace(/^<script\b[^>]*>/i, "").replace(/<\/script>$/i, "").trim();
    const candidates = [body];
    const meta = body.match(/var\s+meta\s*=\s*(\{[\s\S]*?\});/);
    if (meta) candidates.push(meta[1]);
    for (const c of candidates) {
      try {
        const j = JSON.parse(c);
        const p = j?.variants ? j : j?.product?.variants ? j.product : null;
        if (p && Array.isArray(p.variants)) return p;
      } catch {
        /* not JSON */
      }
    }
  }
  return null;
}

/** GST basis stated on the page, if it says clearly. */
export function gstFromText(text: string): "incl" | "excl" | "unknown" {
  const t = text.toLowerCase();
  const excl = /(\bexcl?\.?|\bexclud(?:e|es|ing)|\bex\.?|\bplus|\+)\s*gst\b|\bgst\s*(excl|exclusive)/.test(t);
  const incl = /(\bincl?\.?|\binclud(?:e|es|ing)|\binc\.?)\s*gst\b|\bgst\s*(incl|inclusive)/.test(t);
  if (excl && !incl) return "excl";
  if (incl && !excl) return "incl";
  return "unknown";
}

function visibleText(html: string): string {
  return decodeEntities(
    html
      .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  );
}

export function parseProductPage(html: string, pageUrl: string): ProductPageDetails {
  const notes: string[] = [];
  const nodes = jsonLdNodes(html);
  const group = nodes.find((n) => typeIs(n, "ProductGroup"));
  const product = nodes.find((n) => typeIs(n, "Product")) ?? group ?? null;
  const shop = shopifyProduct(html);

  const ogTitle = metaContent(html, "og:title");
  const titleTag = (() => {
    const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    return m ? decodeEntities(m[1]) : null;
  })();
  const siteName = metaContent(html, "og:site_name") ?? (product?.brand ? asArray(product.brand)[0]?.name ?? (typeof product.brand === "string" ? product.brand : null) : null);

  let name: string | null = product?.name ? decodeEntities(String(product.name)) : shop?.title ? decodeEntities(String(shop.title)) : ogTitle;
  if (!name && titleTag) {
    name = titleTag.split(/\s+[|–—-]\s+/)[0] || null;
    if (name) notes.push("The name came from the page title — check it’s the exact product name.");
  }

  const image =
    firstImage(product?.image, pageUrl) ??
    absolute(shop?.featured_image ?? asArray(shop?.images)[0], pageUrl) ??
    absolute(metaContent(html, "og:image:secure_url") ?? metaContent(html, "og:image"), pageUrl);

  // Options: Shopify variants, ProductGroup variants, or several offers.
  let options: PageOption[] = [];
  if (shop && shop.variants.length > 1) {
    options = shop.variants.map((v: any) => {
      const label = decodeEntities(String(v.public_title ?? v.title ?? v.name ?? "").replace(/^Default Title$/, "")) || "Option";
      // Shopify .js/meta JSON gives prices in cents; product JSON-LD in dollars.
      const raw = shopifyPrice(v.price);
      return { label, code: v.sku || null, price: toPrice(raw), ...saleUnitFromText(label), image: absolute(v.featured_image?.src ?? null, pageUrl) };
    });
  } else if (group && asArray(group.hasVariant).length > 1) {
    options = asArray(group.hasVariant).map((v: any) => {
      const offer = offersOf(v)[0];
      const label = decodeEntities(String(v.name ?? v.size ?? offer?.name ?? "Option"));
      return { label, code: v.sku ?? offer?.code ?? null, price: offer && (!offer.currency || offer.currency === "NZD") ? offer.price : null, ...saleUnitFromText(v.size ?? label), image: firstImage(v.image, pageUrl) };
    });
  } else if (product) {
    const offers = offersOf(product);
    if (offers.length > 1 && offers.some((o) => o.name)) {
      options = offers.map((o) => ({ label: decodeEntities(o.name ?? "Option"), code: o.code, price: !o.currency || o.currency === "NZD" ? o.price : null, ...saleUnitFromText(o.name), image: null }));
    }
  }

  // Single price and code.
  let price: number | null = null;
  let code: string | null = product?.sku ?? product?.mpn ?? product?.productID ?? null;
  const offers = product ? offersOf(product) : [];
  const offer = offers[0];
  let currency = offer?.currency ?? metaContent(html, "product:price:currency") ?? metaContent(html, "og:price:currency");
  if (options.length <= 1) {
    if (offer) {
      price = offer.price;
      code = code ?? offer.code;
    } else if (shop?.variants?.length === 1) {
      const v = shop.variants[0];
      price = toPrice(shopifyPrice(v.price));
      code = code ?? v.sku ?? null;
    } else {
      price = toPrice(metaContent(html, "product:price:amount") ?? metaContent(html, "og:price:amount"));
    }
  }
  if (price !== null && currency && currency.toUpperCase() !== "NZD") {
    notes.push(`The price is shown in ${currency.toUpperCase()}, so it wasn’t filled in. Enter the NZD price Beach Kids pays.`);
    price = null;
    options = options.map((o) => ({ ...o, price: null }));
  }
  if (!currency && price !== null) currency = "NZD";

  const text = visibleText(html);
  const gst = gstFromText(text);
  const sale: SaleUnit = options.length > 1 ? { unit: null, packQuantity: null, packItem: null } : saleUnitFromText(product?.size ?? null).unit ? saleUnitFromText(product?.size) : saleUnitFromText(name);

  const hasPassword = /<input\b[^>]*type\s*=\s*["']?password/i.test(html);
  const looksLikeLogin = /\b(log ?in|sign ?in)\b/i.test(titleTag ?? "") || /\/(login|signin|sign-in|account\/login)\b/i.test(pageUrl);
  const loginRequired = (hasPassword || looksLikeLogin) && !product && !shop;

  if (!loginRequired) {
    if (!name) notes.push("The product name wasn’t clear on the page.");
    if (price === null && options.every((o) => o.price === null) && !notes.some((n) => n.startsWith("The price is shown"))) notes.push("No price was shown on the page (it may need a trade login).");
    if (!image) notes.push("No product photo was found.");
  }

  return {
    name: name ? name.slice(0, 200) : null,
    siteName: siteName ? decodeEntities(String(siteName)).slice(0, 120) : null,
    code: code ? String(code).slice(0, 60) : null,
    unit: sale.unit,
    packQuantity: sale.packQuantity,
    packItem: sale.packItem,
    image,
    price,
    gst,
    options: options.slice(0, 30),
    loginRequired,
    notes,
  };
}
