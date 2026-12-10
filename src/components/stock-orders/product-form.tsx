"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { cn, nzTodayDateString } from "@/lib/utils";
import { createClient as createBrowserClient } from "@/lib/supabase/client";
import { createStockProduct, createSupplier, getProductDetailsFromLink, updateStockProduct } from "@/lib/actions/stock-orders";
import type { OrderRoomInput } from "@/lib/stock/rooms";
import { soldAsLabel, unitWord } from "@/lib/stock/format";
import { saleUnitFromText } from "@/lib/stock/product-page";
import { formatNzd, priceLabel } from "@/lib/stock/price";
import type { ProductPageDetails } from "@/lib/stock/product-page";
import { parsePrice, validateProduct, type ProductFieldErrors, type ProductInput } from "@/lib/stock/validate";
import { GST_LABEL, ORDER_METHODS, ORDER_METHOD_LABEL, SOLD_AS, SOLD_AS_LABEL, type GstBasis, type OrderMethod, type PhotoChoice, type StockProduct, type StockSupplier } from "@/lib/stock/types";
import { FieldError } from "./supplier-form";
import { ProductThumb } from "./product-thumb";

const NEW_SUPPLIER = "__new__";
const CUSTOM = "__custom__";
const STOCK_PHOTO_BUCKET = process.env.NEXT_PUBLIC_STOCK_PHOTOS_BUCKET || "stock-photos";

export type ProductSaved =
  | { kind: "created"; productId: string; name: string; warning?: string }
  | { kind: "updated"; productId: string; name: string; warning?: string }
  | { kind: "added"; productId: string; name: string; quantity: number; unit: string; combined: boolean; warning?: string };

type Photo =
  | { kind: "keep"; preview: string | null }
  | { kind: "none" }
  | { kind: "website"; url: string }
  | { kind: "upload"; preview: string; blob: Blob };

type Fetch = { state: "idle" | "loading" | "done" | "error"; message?: string; notes?: string[] };

/** Phone photos are shrunk before upload (max 1200px, JPEG), so they're quick to show and store. */
async function shrinkPhoto(file: File): Promise<Blob> {
  if (!/^image\//.test(file.type) && file.type !== "") throw new Error("type");
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("blob"))), "image/jpeg", 0.85));
}

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxx".replace(/[xy]/g, () => Math.floor(Math.random() * 16).toString(16));
}

/**
 * Create or edit a stock item. Start with the supplier's product link (Get
 * product details pre-fills what the page clearly states), or fill it in by
 * hand. Everything stays editable, with a preview of how it will look. With
 * `addToOrder`, it's also put on the order list in the same step.
 */
export function ProductForm({
  open,
  onClose,
  suppliers,
  canManage,
  product = null,
  initialName = "",
  addToOrder = false,
  orderRoom = null,
  onSaved,
  onUseExisting,
}: {
  open: boolean;
  onClose: () => void;
  suppliers: StockSupplier[];
  canManage: boolean;
  product?: StockProduct | null;
  initialName?: string;
  addToOrder?: boolean;
  /** With addToOrder: which room (or Centre) it's added for (0087). */
  orderRoom?: OrderRoomInput;
  onSaved: (saved: ProductSaved) => void;
  onUseExisting?: (productId: string) => void;
}) {
  const uid = useId();
  const router = useRouter();
  const linkRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const knownUnit = (u: string) => (SOLD_AS as readonly string[]).includes(u.toLowerCase());
  // Older items saved as "12-pack" or "box of 100" open as Pack / Box with that pack size.
  const initial = (() => {
    if (!product) return { unit: "each", qty: null as number | null, item: "" };
    if (knownUnit(product.orderUnit) || product.packQuantity) return { unit: product.orderUnit, qty: product.packQuantity ?? null, item: product.packItem ?? "" };
    const guess = saleUnitFromText(product.orderUnit);
    return guess.unit && guess.packQuantity ? { unit: guess.unit, qty: guess.packQuantity, item: guess.packItem ?? "" } : { unit: product.orderUnit, qty: null, item: "" };
  })();
  const today = nzTodayDateString();

  const [link, setLink] = useState(product?.productUrl ?? "");
  const [fetchState, setFetchState] = useState<Fetch>({ state: "idle" });
  const [details, setDetails] = useState<ProductPageDetails | null>(null);
  const [optionIndex, setOptionIndex] = useState<number | null>(null);
  const [fromSite, setFromSite] = useState<Set<string>>(new Set());

  const [input, setInput] = useState<ProductInput>({
    name: product?.name ?? initialName,
    supplierId: product?.supplierId ?? (suppliers.length === 1 ? suppliers[0].id : ""),
    orderUnit: initial.unit,
    supplierProductName: product?.supplierProductName ?? "",
    productCode: product?.productCode ?? "",
    notes: product?.notes ?? "",
  });
  const [unitChoice, setUnitChoice] = useState(knownUnit(initial.unit) ? initial.unit.toLowerCase() : CUSTOM);
  const [unitTouched, setUnitTouched] = useState(Boolean(product));
  const [packQtyText, setPackQtyText] = useState(initial.qty ? String(initial.qty) : "");
  const [packItem, setPackItem] = useState(initial.item);
  // A price read from the website must be confirmed: what does it buy?
  const [priceConfirmed, setPriceConfirmed] = useState(false);
  const [priceText, setPriceText] = useState(product?.priceNzd !== null && product?.priceNzd !== undefined ? product.priceNzd.toFixed(2) : "");
  const [gst, setGst] = useState<GstBasis>(product?.priceGst ?? "unknown");
  const [checkedOn, setCheckedOn] = useState(product?.priceCheckedOn ?? today);
  const [priceSource, setPriceSource] = useState<"website" | "manual">(product?.priceSource ?? "manual");
  const [photo, setPhoto] = useState<Photo>(product?.photoUrl ? { kind: "keep", preview: product.photoUrl } : { kind: "none" });
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(Boolean(product?.notes));
  const [qtyText, setQtyText] = useState("1");
  const [newSupplier, setNewSupplier] = useState({ name: "", method: "" as OrderMethod | "" });
  const [similar, setSimilar] = useState<string[] | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<ProductFieldErrors>({});
  const [existingId, setExistingId] = useState<string | null>(null);

  useEffect(() => {
    if (open) setTimeout(() => (product || initialName ? nameRef.current : linkRef.current)?.focus(), 30);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Free local previews when they're replaced.
  useEffect(() => () => (photo.kind === "upload" ? URL.revokeObjectURL(photo.preview) : undefined), [photo]);

  const price = parsePrice(priceText);
  const addingSupplier = input.supplierId === NEW_SUPPLIER;
  const full: ProductInput = {
    ...input,
    productUrl: link,
    priceNzd: price === null || Number.isNaN(price) ? (Number.isNaN(price) ? NaN : null) : price,
    priceGst: gst,
    priceCheckedOn: checkedOn || today,
    priceSource,
    packQuantity: packQtyText.trim() ? (/^\d+$/.test(packQtyText.trim()) ? Number(packQtyText.trim()) : NaN) : null,
    packItem,
  };
  const checked: ProductInput = { ...full, supplierId: addingSupplier ? (newSupplier.name.trim() ? "pending" : "") : input.supplierId };
  const errors: ProductFieldErrors = submitted ? { ...validateProduct(checked), ...serverErrors } : {};
  if (submitted && addingSupplier && !newSupplier.name.trim()) errors.supplierId = "Enter the new supplier’s name.";
  const qty = Number(qtyText);
  const qtyError = submitted && addToOrder && !(Number.isFinite(qty) && qty >= 1 && qty <= 9999) ? "Enter a quantity from 1 to 9,999." : undefined;
  const supplierName = suppliers.find((s) => s.id === input.supplierId)?.name ?? (addingSupplier ? newSupplier.name.trim() : "");
  const showPack = unitChoice !== "each" && unitChoice !== "bottle" && unitChoice !== "roll";
  const soldAs = soldAsLabel(input.orderUnit || "each", showPack ? full.packQuantity || null : null, showPack ? packItem : null);
  const needsConfirm = priceSource === "website" && price !== null && !Number.isNaN(price);
  const confirmError = submitted && needsConfirm && !priceConfirmed ? "Confirm what the website price buys, or change it." : undefined;
  const site = (field: string) => fromSite.has(field);

  function touch(field: string) {
    setFromSite((prev) => {
      if (!prev.has(field)) return prev;
      const next = new Set(prev);
      next.delete(field);
      return next;
    });
  }
  function set<K extends keyof ProductInput>(key: K, value: ProductInput[K]) {
    setInput((p) => ({ ...p, [key]: value }));
    touch(key);
    setServerErrors({});
    setError(null);
    setExistingId(null);
  }
  function chooseSoldAs(value: string) {
    setUnitTouched(true);
    touch("orderUnit");
    setPriceConfirmed(false);
    setUnitChoice(value);
    set("orderUnit", value === CUSTOM ? "" : value);
  }

  /** Fills what the page states into empty fields (or ones filled from the site earlier) — never over our own entries. */
  function applyDetails(d: ProductPageDetails, index: number | null, suggestedSupplierId: string | null) {
    const o = index !== null ? d.options[index] : null;
    const filled = new Set(fromSite);
    const canFill = (field: string, current: string) => !current.trim() || fromSite.has(field);
    const exactName = d.name ? (o && !d.name.toLowerCase().includes(o.label.toLowerCase()) ? `${d.name} – ${o.label}` : d.name) : null;
    const code = o?.code ?? d.code;
    const unit = o ? o.unit : d.unit;
    const packQty = o ? o.packQuantity : d.packQuantity;
    const packWhat = o ? o.packItem : d.packItem;
    const sitePrice = o ? o.price : d.price;
    const image = o?.image ?? d.image;

    setInput((p) => {
      const next = { ...p };
      if (exactName && canFill("supplierProductName", p.supplierProductName)) {
        next.supplierProductName = exactName.slice(0, 200);
        filled.add("supplierProductName");
      }
      if (code && canFill("productCode", p.productCode)) {
        next.productCode = code;
        filled.add("productCode");
      }
      if (suggestedSupplierId && !p.supplierId) {
        next.supplierId = suggestedSupplierId;
        filled.add("supplierId");
      }
      if (unit && (!unitTouched || fromSite.has("orderUnit"))) {
        next.orderUnit = unit;
        setUnitChoice(knownUnit(unit) ? unit.toLowerCase() : CUSTOM);
        setPackQtyText(packQty ? String(packQty) : "");
        setPackItem(packWhat ?? "");
        filled.add("orderUnit");
      }
      return next;
    });
    if (sitePrice !== null && (!priceText.trim() || fromSite.has("price"))) {
      setPriceText(sitePrice.toFixed(2));
      setGst(d.gst);
      setCheckedOn(today);
      setPriceSource("website");
      filled.add("price");
    }
    setPriceConfirmed(false);
    if (image && (photo.kind === "none" || photo.kind === "website" || (photo.kind === "keep" && product?.photoSource !== "upload" && !product?.photoUrl))) {
      setPhoto({ kind: "website", url: image });
      filled.add("photo");
    }
    setFromSite(filled);
  }

  async function getDetails() {
    if (!link.trim()) {
      setFetchState({ state: "error", message: "Paste the link to the product’s page first." });
      linkRef.current?.focus();
      return;
    }
    setFetchState({ state: "loading" });
    setDetails(null);
    setOptionIndex(null);
    try {
      const res = await getProductDetailsFromLink(link.trim());
      if (!res.success) {
        setFetchState({ state: "error", message: res.error });
        setTimeout(() => nameRef.current?.focus(), 0);
        return;
      }
      if (res.finalUrl && res.finalUrl !== link.trim()) setLink(res.finalUrl);
      setDetails(res.details);
      const several = res.details.options.length > 1;
      applyDetails(res.details, several ? null : null, res.suggestedSupplierId);
      const found = [res.details.name && "name", res.details.code && "code", (res.details.price !== null || res.details.options.some((o) => o.price !== null)) && "price", res.details.image && "photo"].filter(Boolean).length;
      setFetchState({
        state: "done",
        message: several
          ? `This page has ${res.details.options.length} options — choose the one Beach Kids orders.`
          : found === 0
            ? "Nothing clear could be read from that page. The link is kept — fill in the details below."
            : "Details filled in from the page. Check them below — everything stays editable.",
        notes: res.details.notes,
      });
      setTimeout(() => nameRef.current?.focus(), 0);
    } catch {
      setFetchState({ state: "error", message: "The page couldn’t be read. The link is kept — fill in the details yourself." });
    }
  }

  async function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPhotoError(null);
    try {
      const blob = await shrinkPhoto(file);
      setPhoto({ kind: "upload", preview: URL.createObjectURL(blob), blob });
      touch("photo");
    } catch {
      setPhotoError("That photo couldn’t be used. Try a JPG or PNG (on iPhone: Settings → Camera → Formats → Most Compatible).");
    }
  }

  async function submit(e: React.FormEvent, confirmSimilar = false) {
    e.preventDefault();
    if (saving) return;
    setSubmitted(true);
    if (Object.keys(validateProduct(checked)).length || (addingSupplier && !newSupplier.name.trim()) || (addToOrder && !(qty >= 1 && qty <= 9999)) || (needsConfirm && !priceConfirmed)) return;
    setSaving(true);
    setError(null);
    let uploadedPath: string | null = null;
    try {
      let supplierId = input.supplierId;
      if (addingSupplier) {
        const res = await createSupplier({ name: newSupplier.name, orderMethod: newSupplier.method || null, website: "", orderEmail: "", phone: "", orderingNotes: "" }, confirmSimilar);
        if (!res.success) {
          if (res.similar?.length) setSimilar(res.similar);
          else setError(res.error);
          return;
        }
        supplierId = res.id;
        setInput((p) => ({ ...p, supplierId }));
        setSimilar(null);
      }

      // An uploaded or camera photo goes straight to storage (not through the server), then the item links to it.
      let photoChoice: PhotoChoice = { kind: "keep" };
      if (photo.kind === "upload") {
        uploadedPath = `products/uploads/${newId()}.jpg`;
        const { error: upError } = await createBrowserClient().storage.from(STOCK_PHOTO_BUCKET).upload(uploadedPath, photo.blob, { contentType: "image/jpeg", upsert: false });
        if (upError) {
          uploadedPath = null;
          setError("The photo couldn’t be uploaded. Check your connection and try again, or save without it.");
          return;
        }
        photoChoice = { kind: "upload", storagePath: uploadedPath };
      } else if (photo.kind === "website") photoChoice = { kind: "website", url: photo.url };
      else if (photo.kind === "none" && product?.photoUrl) photoChoice = { kind: "none" };

      const payload: ProductInput = {
        ...full,
        supplierId,
        priceNzd: price === null || Number.isNaN(price) ? null : price,
        packQuantity: showPack ? full.packQuantity : null,
        packItem: showPack && full.packQuantity ? packItem.trim() : "",
      };
      const res = product ? await updateStockProduct(product.id, payload, photoChoice) : await createStockProduct(payload, addToOrder ? qty : null, photoChoice, addToOrder ? orderRoom : null);
      if (!res.success) {
        setServerErrors(res.fieldErrors ?? {});
        setError(res.error);
        setExistingId(res.existingProductId ?? null);
        if (uploadedPath) await createBrowserClient().storage.from(STOCK_PHOTO_BUCKET).remove([uploadedPath]);
        return;
      }
      router.refresh();
      const name = payload.name.trim();
      if (product) onSaved({ kind: "updated", productId: product.id, name, warning: res.warning });
      else if (res.added) onSaved({ kind: "added", productId: res.id, name, quantity: res.added.quantity, unit: payload.orderUnit.trim(), combined: res.added.combined, warning: res.warning });
      else onSaved({ kind: "created", productId: res.id, name, warning: res.warning });
    } catch {
      setError("The stock item couldn’t be saved. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  const title = product ? `Edit ${product.name}` : addToOrder ? "Create stock item and add to order" : "Add stock item";
  const previewPhoto = photo.kind === "keep" ? photo.preview : photo.kind === "website" ? photo.url : photo.kind === "upload" ? photo.preview : null;
  const SiteBadge = ({ field }: { field: string }) => (site(field) ? <span className="ml-1.5 rounded bg-lilac-100 px-1.5 py-0.5 text-[11px] font-medium text-lilac-700">From website</span> : null);

  return (
    <Modal open={open} onClose={saving ? () => {} : onClose} title={title} size="lg">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate data-product-form>
        {/* 1. Start with a link (optional) */}
        <div className="rounded-xl border border-charcoal/10 bg-lilac-50/40 p-3">
          <label htmlFor={`${uid}-link`} className="mb-1.5 block text-sm font-medium text-charcoal">
            Supplier product link <span className="font-normal text-charcoal/60">(optional)</span>
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              ref={linkRef}
              id={`${uid}-link`}
              name="product_url"
              type="url"
              inputMode="url"
              className="input min-w-0 flex-1 text-base sm:text-sm"
              placeholder="https://… the product’s page on the supplier’s website"
              value={link}
              onChange={(e) => {
                setLink(e.target.value);
                setServerErrors({});
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  getDetails();
                }
              }}
              maxLength={2000}
            />
            <button type="button" className="btn-secondary whitespace-nowrap" onClick={getDetails} disabled={fetchState.state === "loading"} data-get-details>
              {fetchState.state === "loading" ? "Reading page…" : "Get product details"}
            </button>
          </div>
          <FieldError id={`${uid}-link-err`} message={errors.productUrl} />
          {fetchState.message && (
            <div role="status" className={cn("mt-2 rounded-lg px-3 py-2 text-sm", fetchState.state === "error" ? "bg-status-attentionBg text-charcoal" : "bg-white text-charcoal")} data-fetch-status={fetchState.state}>
              <p>{fetchState.message}</p>
              {fetchState.notes?.map((n) => (
                <p key={n} className="mt-0.5 text-charcoal/70">
                  {n}
                </p>
              ))}
            </div>
          )}
          {details && details.options.length > 1 && (
            <fieldset className="mt-2" data-options>
              <legend className="mb-1 text-sm font-medium text-charcoal">Which option do you order?</legend>
              <div className="flex flex-col gap-1">
                {details.options.map((o, i) => (
                  <label key={i} className={cn("flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm", optionIndex === i ? "border-charcoal bg-white" : "border-charcoal/10 bg-white/60")}>
                    <input
                      type="radio"
                      name={`${uid}-option`}
                      checked={optionIndex === i}
                      onChange={() => {
                        setOptionIndex(i);
                        applyDetails(details, i, null);
                      }}
                    />
                    <span className="flex-1">{o.label}</span>
                    <span className="text-charcoal/70">{o.price !== null ? formatNzd(o.price) : "No price shown"}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
          {/* 2. Photo */}
          <div className="flex flex-col items-start gap-2" data-photo-panel>
            <span className="text-sm font-medium text-charcoal">
              Photo <span className="font-normal text-charcoal/60">(optional)</span>
              <SiteBadge field="photo" />
            </span>
            <ProductThumb src={previewPhoto} size="lg" alt={previewPhoto ? `Photo of ${input.name || "the product"}` : ""} />
            <p className="text-xs text-charcoal/60" data-photo-kind={photo.kind}>
              {photo.kind === "website" ? "Website photo — a copy is saved" : photo.kind === "upload" ? "Your photo" : photo.kind === "keep" ? (product?.photoSource === "upload" ? "Your photo" : "Saved photo") : "No photo"}
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => uploadRef.current?.click()} data-upload-photo>
                Upload photo
              </button>
              <button type="button" className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => cameraRef.current?.click()}>
                Take photo
              </button>
              {details?.image && photo.kind !== "website" && (
                <button type="button" className="px-1 py-1.5 text-xs font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setPhoto({ kind: "website", url: (optionIndex !== null ? details.options[optionIndex].image : null) ?? details.image! })}>
                  Use website photo
                </button>
              )}
              {photo.kind !== "none" && (
                <button type="button" className="px-1 py-1.5 text-xs font-medium text-charcoal/60 hover:text-status-action" onClick={() => setPhoto({ kind: "none" })}>
                  Remove
                </button>
              )}
            </div>
            <input ref={uploadRef} type="file" accept="image/*" className="hidden" onChange={pickFile} aria-label="Upload a product photo" data-photo-input />
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={pickFile} aria-label="Take a product photo" />
            {photoError && <p className="text-xs font-medium text-status-action">{photoError}</p>}
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            <div>
              <label htmlFor={`${uid}-name`} className="mb-1.5 block text-sm font-medium text-charcoal">
                Name we use <span className="text-status-action">*</span>
              </label>
              <input
                ref={nameRef}
                id={`${uid}-name`}
                name="product_name"
                className="input text-base sm:text-sm"
                value={input.name}
                onChange={(e) => set("name", e.target.value)}
                placeholder="e.g. Hand towels"
                maxLength={120}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={`${uid}-name-hint`}
              />
              <p id={`${uid}-name-hint`} className="mt-1 text-sm text-charcoal/60">
                Short and everyday — what staff will search for.
              </p>
              <FieldError id={`${uid}-name-err`} message={errors.name} />
            </div>
            <div>
              <label htmlFor={`${uid}-sp`} className="mb-1.5 block text-sm font-medium text-charcoal">
                Supplier’s exact product name <span className="font-normal text-charcoal/60">(optional)</span>
                <SiteBadge field="supplierProductName" />
              </label>
              <input id={`${uid}-sp`} name="supplier_product_name" className="input text-base sm:text-sm" maxLength={200} value={input.supplierProductName} onChange={(e) => set("supplierProductName", e.target.value)} />
              <p className="mt-1 text-sm text-charcoal/60">Used on the order sent to the supplier.</p>
              <FieldError id={`${uid}-sp-err`} message={errors.supplierProductName} />
            </div>
          </div>
        </div>

        <div>
          <div>
            <label htmlFor={`${uid}-supplier`} className="mb-1.5 block text-sm font-medium text-charcoal">
              Supplier <span className="text-status-action">*</span>
              <SiteBadge field="supplierId" />
            </label>
            <select id={`${uid}-supplier`} name="supplier" className="input text-base sm:text-sm" value={input.supplierId} onChange={(e) => set("supplierId", e.target.value)} aria-invalid={Boolean(errors.supplierId)}>
              <option value="">Choose a supplier…</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
              {canManage && <option value={NEW_SUPPLIER}>+ Add a new supplier…</option>}
            </select>
            {!canManage && <p className="mt-1 text-sm text-charcoal/60">Supplier not listed? Ask a manager to add it.</p>}
            {details?.siteName && !input.supplierId && <p className="mt-1 text-sm text-charcoal/60">The page is from {details.siteName}.</p>}
            <FieldError id={`${uid}-supplier-err`} message={errors.supplierId} />
          </div>
        </div>

        {addingSupplier && (
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-charcoal/10 bg-lilac-50/40 p-3 sm:grid-cols-2" data-new-supplier>
            <div>
              <label htmlFor={`${uid}-sname`} className="mb-1 block text-sm font-medium text-charcoal">
                New supplier’s name
              </label>
              <input
                id={`${uid}-sname`}
                name="new_supplier_name"
                className="input text-base sm:text-sm"
                value={newSupplier.name}
                maxLength={120}
                onChange={(e) => {
                  setNewSupplier((p) => ({ ...p, name: e.target.value }));
                  setSimilar(null);
                }}
              />
            </div>
            <div>
              <label htmlFor={`${uid}-smethod`} className="mb-1 block text-sm font-medium text-charcoal">
                Usually ordered by
              </label>
              <select id={`${uid}-smethod`} className="input text-base sm:text-sm" value={newSupplier.method} onChange={(e) => setNewSupplier((p) => ({ ...p, method: e.target.value as OrderMethod | "" }))}>
                <option value="">Not sure yet</option>
                {ORDER_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {ORDER_METHOD_LABEL[m]}
                  </option>
                ))}
              </select>
            </div>
            {similar && (
              <div role="alert" className="rounded-lg bg-status-attentionBg px-3 py-2 text-sm text-charcoal sm:col-span-2">
                <p>
                  A supplier with a similar name already exists: <strong>{similar.join(", ")}</strong>. Choose it from the list instead, or add this one anyway.
                </p>
                <button type="button" className="mt-1.5 font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={(e) => submit(e as unknown as React.FormEvent, true)}>
                  Add “{newSupplier.name.trim()}” anyway
                </button>
              </div>
            )}
          </div>
        )}

        {/* 3. Price and what it buys */}
        <fieldset className="rounded-xl border border-charcoal/10 p-3" data-price-panel>
          <legend className="sr-only">Price and what it’s sold as</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
            <div>
              <label htmlFor={`${uid}-price`} className="mb-1.5 block text-sm font-medium text-charcoal">
                Product price (NZD) <span className="font-normal text-charcoal/60">(optional)</span>
                <SiteBadge field="price" />
              </label>
              <div className="flex items-center gap-1.5">
                <span className="text-base text-charcoal/70">$</span>
                <input
                  id={`${uid}-price`}
                  name="price"
                  inputMode="decimal"
                  className="input h-11 text-base"
                  placeholder="0.00"
                  value={priceText}
                  onChange={(e) => {
                    setPriceText(e.target.value);
                    setPriceSource("manual");
                    setCheckedOn(today);
                    setPriceConfirmed(false);
                    touch("price");
                  }}
                  aria-invalid={Boolean(errors.priceNzd)}
                />
              </div>
              <FieldError id={`${uid}-price-err`} message={errors.priceNzd} />
            </div>
            <div>
              <label htmlFor={`${uid}-sold`} className="mb-1.5 block text-sm font-medium text-charcoal">
                Sold as <span className="text-status-action">*</span>
                <SiteBadge field="orderUnit" />
              </label>
              <div className="flex flex-wrap gap-2">
                <select id={`${uid}-sold`} name="sold_as" className="input h-11 w-full min-w-0 text-base sm:w-auto sm:min-w-[8rem] sm:text-sm" value={unitChoice} onChange={(e) => chooseSoldAs(e.target.value)}>
                  {SOLD_AS.map((u) => (
                    <option key={u} value={u}>
                      {SOLD_AS_LABEL[u]}
                    </option>
                  ))}
                  <option value={CUSTOM}>Custom…</option>
                </select>
                {unitChoice === CUSTOM && (
                  <input
                    name="sold_as_custom"
                    aria-label="Sold as (your own word)"
                    className="input h-11 min-w-0 flex-1 text-base sm:text-sm"
                    placeholder="e.g. tub, bag, sleeve"
                    value={input.orderUnit}
                    maxLength={60}
                    onChange={(e) => {
                      setUnitTouched(true);
                      touch("orderUnit");
                      setPriceConfirmed(false);
                      set("orderUnit", e.target.value);
                    }}
                  />
                )}
              </div>
              <FieldError id={`${uid}-unit-err`} message={errors.orderUnit} />
            </div>
          </div>

          {showPack && (
            <div className="mt-3" data-pack-size>
              <span className="mb-1.5 block text-sm font-medium text-charcoal">
                Pack size <span className="font-normal text-charcoal/60">(optional)</span>
              </span>
              <div className="flex flex-wrap items-center gap-2 text-sm text-charcoal/70">
                <input
                  name="pack_quantity"
                  aria-label="How many in each"
                  inputMode="numeric"
                  className="input h-10 w-20 text-center text-base sm:text-sm"
                  placeholder="6"
                  value={packQtyText}
                  onChange={(e) => {
                    setPackQtyText(e.target.value.replace(/[^\d]/g, ""));
                    setPriceConfirmed(false);
                    touch("orderUnit");
                  }}
                />
                <input
                  name="pack_item"
                  aria-label="Of what"
                  className="input h-10 w-36 text-base sm:text-sm"
                  placeholder="bottles"
                  maxLength={40}
                  value={packItem}
                  onChange={(e) => {
                    setPackItem(e.target.value);
                    setPriceConfirmed(false);
                    touch("orderUnit");
                  }}
                />
                <span>per {unitWord(1, input.orderUnit || "pack")}</span>
              </div>
              <FieldError id={`${uid}-pack-err`} message={errors.packQuantity} />
            </div>
          )}

          <div role="radiogroup" aria-label="GST" className="mt-3 inline-flex flex-wrap gap-1 rounded-lg border border-charcoal/10 p-1">
            {(["incl", "excl", "unknown"] as GstBasis[]).map((g) => (
              <button
                key={g}
                type="button"
                role="radio"
                aria-checked={gst === g}
                onClick={() => {
                  setGst(g);
                  touch("price");
                }}
                className={cn("rounded-md px-2.5 py-1.5 text-sm font-medium", gst === g ? "bg-charcoal text-white" : "text-charcoal/70 hover:bg-charcoal/5")}
              >
                {GST_LABEL[g]}
              </button>
            ))}
          </div>
          {priceText.trim() && (
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-charcoal/70">
              <label className="flex items-center gap-2">
                Last checked
                <input type="date" name="price_checked_on" className="input h-9 w-auto py-1 text-sm" max={today} value={checkedOn} onChange={(e) => setCheckedOn(e.target.value)} />
              </label>
              <span data-price-source={priceSource}>{priceSource === "website" ? "From the supplier’s website" : "Entered by us (e.g. from an invoice)"}</span>
            </div>
          )}
          {!priceText.trim() && <p className="mt-2 text-sm text-charcoal/60">Leave the price blank if you don’t know it — the item shows “Price not set” and can still be ordered.</p>}

          {needsConfirm && (
            <div className={cn("mt-3 rounded-lg border px-3 py-2.5 text-sm", confirmError ? "border-status-action/50 bg-status-actionBg" : "border-status-attention/40 bg-status-attentionBg")} data-confirm-price>
              <p className="font-medium text-charcoal">The website shows {formatNzd(price!)}. What does that price buy?</p>
              <p className="mt-0.5 text-charcoal/70">Set Sold as and the pack size above to match the website, then confirm.</p>
              <label className="mt-2 flex items-start gap-2 text-charcoal">
                <input type="checkbox" className="mt-0.5 h-4 w-4" checked={priceConfirmed} onChange={(e) => setPriceConfirmed(e.target.checked)} name="confirm_price" />
                <span>
                  Yes — {formatNzd(price!)} buys <strong>1 {soldAs.charAt(0).toLowerCase() + soldAs.slice(1)}</strong>
                </span>
              </label>
              {confirmError && <p className="mt-1 font-medium text-status-action">{confirmError}</p>}
            </div>
          )}
        </fieldset>

        {!showMore ? (
          <button type="button" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setShowMore(true)}>
            + Product code or notes {input.productCode && site("productCode") ? `(code ${input.productCode} from website)` : "(optional)"}
          </button>
        ) : null}
        {(showMore || input.productCode) && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`${uid}-code`} className="mb-1.5 block text-sm font-medium text-charcoal">
                Product code <span className="font-normal text-charcoal/60">(optional)</span>
                <SiteBadge field="productCode" />
              </label>
              <input id={`${uid}-code`} name="product_code" className="input text-base sm:text-sm" maxLength={60} value={input.productCode} onChange={(e) => set("productCode", e.target.value)} />
              <FieldError id={`${uid}-code-err`} message={errors.productCode} />
            </div>
            {showMore && (
              <div className="sm:col-span-2">
                <label htmlFor={`${uid}-notes`} className="mb-1.5 block text-sm font-medium text-charcoal">
                  Notes <span className="font-normal text-charcoal/60">(optional)</span>
                </label>
                <textarea id={`${uid}-notes`} name="notes" className="input min-h-[70px] text-base sm:text-sm" maxLength={500} value={input.notes} onChange={(e) => set("notes", e.target.value)} />
                <FieldError id={`${uid}-notes-err`} message={errors.notes} />
              </div>
            )}
          </div>
        )}

        {addToOrder && !product && (
          <div className="rounded-xl border border-charcoal/10 bg-charcoal/[0.02] p-3">
            <label htmlFor={`${uid}-qty`} className="mb-1.5 block text-sm font-medium text-charcoal">
              How many to order now?
            </label>
            <div className="flex items-center gap-2">
              <button type="button" className="btn-secondary h-11 w-11 p-0 text-lg" aria-label="One fewer" onClick={() => setQtyText(String(Math.max(1, (Number(qtyText) || 1) - 1)))}>
                −
              </button>
              <input id={`${uid}-qty`} name="quantity" inputMode="numeric" className="input h-11 w-20 text-center text-base" value={qtyText} onChange={(e) => setQtyText(e.target.value.replace(/[^\d.]/g, ""))} />
              <button type="button" className="btn-secondary h-11 w-11 p-0 text-lg" aria-label="One more" onClick={() => setQtyText(String(Math.min(9999, (Number(qtyText) || 0) + 1)))}>
                +
              </button>
              <span className="text-sm text-charcoal/70">{unitWord(Number(qtyText) || 1, input.orderUnit)}</span>
            </div>
            <FieldError id={`${uid}-qty-err`} message={qtyError} />
          </div>
        )}

        {/* Preview */}
        <div className="flex items-center gap-3 rounded-xl border border-dashed border-charcoal/15 px-3 py-2.5" data-preview aria-live="polite">
          <ProductThumb src={previewPhoto} size="sm" />
          <div className="min-w-0 text-sm">
            <p className="font-medium text-charcoal">
              {input.name.trim() || "Name we use"} <span className="font-normal text-charcoal/60">· {soldAs} · {supplierName || "supplier"}</span>
            </p>
            <p className="text-charcoal/70">
              {price !== null && !Number.isNaN(price) ? `${priceLabel(price, input.orderUnit)} · ${GST_LABEL[gst]}` : "Price not set"}
              {input.supplierProductName.trim() && <span className="text-charcoal/50"> · orders as “{input.supplierProductName.trim()}”</span>}
            </p>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
            <p>{error}</p>
            {existingId && onUseExisting && (
              <button type="button" className="mt-1 font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => onUseExisting(existingId)}>
                {addToOrder ? "Use the saved one instead" : "Show the saved one"}
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-charcoal/10 pt-4">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? "Saving…" : product ? "Save changes" : addToOrder ? "Create and add to order" : "Save stock item"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
