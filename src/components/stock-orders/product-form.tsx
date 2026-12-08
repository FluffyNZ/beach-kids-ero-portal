"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { createStockProduct, createSupplier, updateStockProduct, type AddToListResult } from "@/lib/actions/stock-orders";
import { amountLabel } from "@/lib/stock/format";
import { validateProduct, type ProductFieldErrors, type ProductInput } from "@/lib/stock/validate";
import { ORDER_METHODS, ORDER_METHOD_LABEL, ORDER_UNITS, type OrderMethod, type StockProduct, type StockSupplier } from "@/lib/stock/types";
import { FieldError } from "./supplier-form";

const NEW_SUPPLIER = "__new__";
const OTHER_UNIT = "__other__";

export type ProductSaved =
  | { kind: "created"; productId: string; name: string }
  | { kind: "updated"; productId: string; name: string }
  | { kind: "added"; productId: string; name: string; quantity: number; unit: string; combined: boolean };

/**
 * Create or edit a stock item: the everyday name, supplier and how it's
 * ordered, with the supplier's product name, code and notes optional. With
 * `addToOrder`, it's also put on the order list in the same step. A new
 * supplier can be added here by authorised management (same rule as the
 * Suppliers page).
 */
export function ProductForm({
  open,
  onClose,
  suppliers,
  canManage,
  product = null,
  initialName = "",
  addToOrder = false,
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
  onSaved: (saved: ProductSaved) => void;
  /** Offered when the same item is already on the stock list. */
  onUseExisting?: (productId: string) => void;
}) {
  const uid = useId();
  const router = useRouter();
  const nameRef = useRef<HTMLInputElement>(null);
  const knownUnit = (u: string) => (ORDER_UNITS as readonly string[]).includes(u);
  const [input, setInput] = useState<ProductInput>({
    name: product?.name ?? initialName,
    supplierId: product?.supplierId ?? (suppliers.length === 1 ? suppliers[0].id : ""),
    orderUnit: product?.orderUnit ?? "carton",
    supplierProductName: product?.supplierProductName ?? "",
    productCode: product?.productCode ?? "",
    notes: product?.notes ?? "",
  });
  const [unitChoice, setUnitChoice] = useState(product && !knownUnit(product.orderUnit) ? OTHER_UNIT : product?.orderUnit ?? "carton");
  const [showMore, setShowMore] = useState(Boolean(product?.supplierProductName || product?.productCode || product?.notes));
  const [qtyText, setQtyText] = useState("1");
  const [newSupplier, setNewSupplier] = useState({ name: "", method: "" as OrderMethod | "" });
  const [similar, setSimilar] = useState<string[] | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<ProductFieldErrors>({});
  const [existingId, setExistingId] = useState<string | null>(null);

  useEffect(() => {
    if (open) setTimeout(() => nameRef.current?.focus(), 30);
  }, [open]);

  const addingSupplier = input.supplierId === NEW_SUPPLIER;
  const checked: ProductInput = { ...input, supplierId: addingSupplier ? (newSupplier.name.trim() ? "pending" : "") : input.supplierId };
  const errors: ProductFieldErrors = submitted ? { ...validateProduct(checked), ...serverErrors } : {};
  if (submitted && addingSupplier && !newSupplier.name.trim()) errors.supplierId = "Enter the new supplier’s name.";
  const qty = Number(qtyText);
  const qtyError = submitted && addToOrder && !(Number.isFinite(qty) && qty >= 1 && qty <= 9999) ? "Enter a quantity from 1 to 9,999." : undefined;

  function set<K extends keyof ProductInput>(key: K, value: ProductInput[K]) {
    setInput((p) => ({ ...p, [key]: value }));
    setServerErrors({});
    setError(null);
    setExistingId(null);
  }

  async function submit(e: React.FormEvent, confirmSimilar = false) {
    e.preventDefault();
    if (saving) return;
    setSubmitted(true);
    if (Object.keys(validateProduct(checked)).length || (addingSupplier && !newSupplier.name.trim()) || (addToOrder && !(qty >= 1 && qty <= 9999))) return;
    setSaving(true);
    setError(null);
    try {
      let supplierId = input.supplierId;
      if (addingSupplier) {
        const res = await createSupplier(
          { name: newSupplier.name, orderMethod: newSupplier.method || null, website: "", orderEmail: "", phone: "", orderingNotes: "" },
          confirmSimilar
        );
        if (!res.success) {
          if (res.similar?.length) setSimilar(res.similar);
          else setError(res.error);
          return;
        }
        supplierId = res.id;
        setInput((p) => ({ ...p, supplierId }));
        setSimilar(null);
      }
      const payload = { ...input, supplierId };
      if (product) {
        const res = await updateStockProduct(product.id, payload);
        if (!res.success) {
          setServerErrors((res.fieldErrors as ProductFieldErrors) ?? {});
          setError(res.error);
          return;
        }
        router.refresh();
        onSaved({ kind: "updated", productId: product.id, name: payload.name.trim() });
        return;
      }
      const res = (await createStockProduct(payload, addToOrder ? qty : null)) as AddToListResult | { success: true; id: string } | { success: false; error: string; fieldErrors?: ProductFieldErrors; existingProductId?: string };
      if (!res.success) {
        setServerErrors(res.fieldErrors ?? {});
        setError(res.error);
        setExistingId(res.existingProductId ?? null);
        return;
      }
      router.refresh();
      if ("itemId" in res) {
        onSaved({ kind: "added", productId: "", name: payload.name.trim(), quantity: res.quantity, unit: payload.orderUnit.trim(), combined: res.combined });
      } else {
        onSaved({ kind: "created", productId: res.id, name: payload.name.trim() });
      }
    } catch {
      setError("The stock item couldn’t be saved. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  const title = product ? `Edit ${product.name}` : addToOrder ? "Create stock item and add to order" : "Create stock item";
  const unitLabel = input.orderUnit.trim() || "unit";

  return (
    <Modal open={open} onClose={saving ? () => {} : onClose} title={title}>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate data-product-form>
        <div>
          <label htmlFor={`${uid}-name`} className="mb-1.5 block text-sm font-medium text-charcoal">
            What is it? <span className="text-status-action">*</span>
          </label>
          <input
            ref={nameRef}
            id={`${uid}-name`}
            name="product_name"
            className="input text-base sm:text-sm"
            value={input.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="e.g. Large gloves"
            maxLength={120}
            aria-invalid={Boolean(errors.name)}
            aria-describedby={`${uid}-name-hint ${uid}-name-err`}
          />
          <p id={`${uid}-name-hint`} className="mt-1 text-sm text-charcoal/60">
            The everyday name staff will search for.
          </p>
          <FieldError id={`${uid}-name-err`} message={errors.name} />
        </div>

        <div>
          <label htmlFor={`${uid}-supplier`} className="mb-1.5 block text-sm font-medium text-charcoal">
            Supplier <span className="text-status-action">*</span>
          </label>
          <select
            id={`${uid}-supplier`}
            name="supplier"
            className="input text-base sm:text-sm"
            value={input.supplierId}
            onChange={(e) => set("supplierId", e.target.value)}
            aria-invalid={Boolean(errors.supplierId)}
          >
            <option value="">Choose a supplier…</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            {canManage && <option value={NEW_SUPPLIER}>+ Add a new supplier…</option>}
          </select>
          {!canManage && <p className="mt-1 text-sm text-charcoal/60">Supplier not listed? Ask a manager to add it.</p>}
          {addingSupplier && (
            <div className="mt-2 grid grid-cols-1 gap-3 rounded-xl border border-charcoal/10 bg-lilac-50/40 p-3 sm:grid-cols-2" data-new-supplier>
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
                <select
                  id={`${uid}-smethod`}
                  className="input text-base sm:text-sm"
                  value={newSupplier.method}
                  onChange={(e) => setNewSupplier((p) => ({ ...p, method: e.target.value as OrderMethod | "" }))}
                >
                  <option value="">Not sure yet</option>
                  {ORDER_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {ORDER_METHOD_LABEL[m]}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-sm text-charcoal/60 sm:col-span-2">Add their website, email or phone later on the Suppliers tab.</p>
              {similar && (
                <div role="alert" className="rounded-lg bg-status-attentionBg px-3 py-2 text-sm text-charcoal sm:col-span-2">
                  <p>
                    A supplier with a similar name already exists: <strong>{similar.join(", ")}</strong>. Choose it from the list instead, or add this one
                    anyway.
                  </p>
                  <button type="button" className="mt-1.5 font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={(e) => submit(e as unknown as React.FormEvent, true)}>
                    Add “{newSupplier.name.trim()}” anyway
                  </button>
                </div>
              )}
            </div>
          )}
          <FieldError id={`${uid}-supplier-err`} message={errors.supplierId} />
        </div>

        <div>
          <label htmlFor={`${uid}-unit`} className="mb-1.5 block text-sm font-medium text-charcoal">
            How we order it <span className="text-status-action">*</span>
          </label>
          <select
            id={`${uid}-unit`}
            name="order_unit"
            className="input text-base sm:text-sm"
            value={unitChoice}
            onChange={(e) => {
              setUnitChoice(e.target.value);
              set("orderUnit", e.target.value === OTHER_UNIT ? "" : e.target.value);
            }}
          >
            {ORDER_UNITS.map((u) => (
              <option key={u} value={u}>
                {u === "each" ? "Each (single item)" : u.charAt(0).toUpperCase() + u.slice(1)}
              </option>
            ))}
            <option value={OTHER_UNIT}>Something else…</option>
          </select>
          {unitChoice === OTHER_UNIT && (
            <input
              id={`${uid}-unit-other`}
              name="order_unit_other"
              aria-label="How it's ordered"
              className="input mt-2 text-base sm:text-sm"
              placeholder="e.g. 24-pack, box of 100, 5 L bottle"
              value={input.orderUnit}
              maxLength={60}
              onChange={(e) => set("orderUnit", e.target.value)}
            />
          )}
          <FieldError id={`${uid}-unit-err`} message={errors.orderUnit} />
        </div>

        {!showMore ? (
          <button type="button" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setShowMore(true)}>
            + Supplier’s product name, code or notes (optional)
          </button>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor={`${uid}-sp`} className="mb-1.5 block text-sm font-medium text-charcoal">
                Supplier’s product name <span className="font-normal text-charcoal/60">(optional)</span>
              </label>
              <input id={`${uid}-sp`} name="supplier_product_name" className="input text-base sm:text-sm" maxLength={200} value={input.supplierProductName} onChange={(e) => set("supplierProductName", e.target.value)} />
              <FieldError id={`${uid}-sp-err`} message={errors.supplierProductName} />
            </div>
            <div>
              <label htmlFor={`${uid}-code`} className="mb-1.5 block text-sm font-medium text-charcoal">
                Product code <span className="font-normal text-charcoal/60">(optional)</span>
              </label>
              <input id={`${uid}-code`} name="product_code" className="input text-base sm:text-sm" maxLength={60} value={input.productCode} onChange={(e) => set("productCode", e.target.value)} />
              <FieldError id={`${uid}-code-err`} message={errors.productCode} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`${uid}-notes`} className="mb-1.5 block text-sm font-medium text-charcoal">
                Notes <span className="font-normal text-charcoal/60">(optional)</span>
              </label>
              <textarea id={`${uid}-notes`} name="notes" className="input min-h-[70px] text-base sm:text-sm" maxLength={500} value={input.notes} onChange={(e) => set("notes", e.target.value)} />
              <FieldError id={`${uid}-notes-err`} message={errors.notes} />
            </div>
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
              <input
                id={`${uid}-qty`}
                name="quantity"
                inputMode="numeric"
                className="input h-11 w-20 text-center text-base"
                value={qtyText}
                onChange={(e) => setQtyText(e.target.value.replace(/[^\d.]/g, ""))}
              />
              <button type="button" className="btn-secondary h-11 w-11 p-0 text-lg" aria-label="One more" onClick={() => setQtyText(String(Math.min(9999, (Number(qtyText) || 0) + 1)))}>
                +
              </button>
              <span className="text-sm text-charcoal/70">{amountLabel(Number(qtyText) || 1, unitLabel).replace(/^[\d.]+\s*(×\s*)?/, "")}</span>
            </div>
            <FieldError id={`${uid}-qty-err`} message={qtyError} />
          </div>
        )}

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
