"use client";

import { forwardRef, useId, useImperativeHandle, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { PlusIcon } from "@/components/icons";
import { addStockItem, updateStockItem } from "@/lib/actions/stock-orders";
import { itemLine } from "@/lib/stock/format";
import { validateItem, type ItemFieldErrors, type ItemInput } from "@/lib/stock/validate";
import type { StockItem } from "@/lib/stock/types";
import { FieldError } from "./supplier-form";

export type AddItemHandle = { focus: () => void };

const EMPTY: ItemInput = { itemName: "", quantity: 1, unit: "", note: "", noteForSupplier: true };

/**
 * Item form used to add to a list (stays open so several items can be
 * added in a row) and, with `item`, to edit one line.
 */
export const ItemForm = forwardRef<
  AddItemHandle,
  {
    supplierId: string;
    supplierName: string;
    unitSuggestions: string[];
    item?: StockItem | null;
    autoFocus?: boolean;
    onDone?: (message: string) => void;
    onCancel?: () => void;
  }
>(function ItemForm({ supplierId, supplierName, unitSuggestions, item, autoFocus, onDone, onCancel }, ref) {
  const router = useRouter();
  const uid = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => nameRef.current?.focus() }));

  const [input, setInput] = useState<ItemInput>(
    item
      ? { itemName: item.itemName, quantity: item.quantity, unit: item.unit ?? "", note: item.note ?? "", noteForSupplier: item.noteForSupplier }
      : EMPTY
  );
  const [qtyText, setQtyText] = useState(String(item?.quantity ?? 1));
  const [showNote, setShowNote] = useState(Boolean(item?.note));
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<ItemFieldErrors>({});
  const [added, setAdded] = useState<string | null>(null);

  const current: ItemInput = { ...input, quantity: Number(qtyText) };
  const errors: ItemFieldErrors = submitted ? { ...serverErrors, ...validateItem(current) } : {};

  function set<K extends keyof ItemInput>(key: K, value: ItemInput[K]) {
    setInput((p) => ({ ...p, [key]: value }));
    setServerErrors({});
    setError(null);
    setAdded(null);
  }
  function step(delta: number) {
    const n = Number(qtyText);
    const next = Math.max(1, Math.round(((Number.isFinite(n) ? n : 1) + delta) * 100) / 100);
    setQtyText(String(next));
    setAdded(null);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSubmitted(true);
    if (Object.keys(validateItem(current)).length) return;
    setSaving(true);
    setError(null);
    try {
      const res = item ? await updateStockItem(item.id, current) : await addStockItem(supplierId, current);
      if (!res.success) {
        setServerErrors((res.fieldErrors as ItemFieldErrors) ?? {});
        setError(res.error);
        return;
      }
      const label = itemLine({ itemName: current.itemName.trim(), quantity: current.quantity, unit: current.unit.trim() || null });
      router.refresh();
      if (item) {
        onDone?.(`Saved: ${label}`);
      } else {
        setInput(EMPTY);
        setQtyText("1");
        setShowNote(false);
        setSubmitted(false);
        setAdded(`Added ${label}`);
        onDone?.(`Added ${label}`);
        nameRef.current?.focus();
      }
    } catch {
      setError("The item couldn’t be saved. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  const preview = current.itemName.trim()
    ? itemLine({ itemName: current.itemName.trim(), quantity: Number.isFinite(current.quantity) && current.quantity > 0 ? current.quantity : 1, unit: current.unit.trim() || null })
    : null;
  const fieldClass = (k: keyof ItemInput) => cn("input", errors[k] && "border-status-action focus:border-status-action");
  const aria = (k: keyof ItemInput) => (errors[k] ? { "aria-invalid": true as const, "aria-describedby": `${uid}-${k}-error` } : {});

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3" aria-label={item ? `Edit ${item.itemName}` : `Add item to ${supplierName}`}>
      <div>
        <label htmlFor={`${uid}-name`} className="mb-1.5 block text-sm font-medium text-charcoal">
          Item
        </label>
        <input
          ref={nameRef}
          id={`${uid}-name`}
          className={fieldClass("itemName")}
          placeholder="e.g. Wet wipes"
          autoComplete="off"
          maxLength={120}
          autoFocus={autoFocus}
          value={input.itemName}
          onChange={(e) => set("itemName", e.target.value)}
          {...aria("itemName")}
        />
        <FieldError id={`${uid}-itemName-error`} message={errors.itemName} />
      </div>

      <div className="grid grid-cols-[auto_1fr] gap-3">
        <div>
          <label htmlFor={`${uid}-qty`} className="mb-1.5 block text-sm font-medium text-charcoal">
            Quantity
          </label>
          <div className="flex items-center">
            <button type="button" className="btn-secondary h-10 w-10 rounded-r-none px-0" aria-label="One fewer" onClick={() => step(-1)} disabled={Number(qtyText) <= 1}>
              −
            </button>
            <input
              id={`${uid}-qty`}
              className={cn(fieldClass("quantity"), "h-10 w-16 rounded-none border-x-0 text-center")}
              inputMode="decimal"
              value={qtyText}
              onChange={(e) => {
                setQtyText(e.target.value.replace(",", "."));
                setAdded(null);
              }}
              {...aria("quantity")}
            />
            <button type="button" className="btn-secondary h-10 w-10 rounded-l-none px-0" aria-label="One more" onClick={() => step(1)}>
              +
            </button>
          </div>
        </div>
        <div className="min-w-0">
          <label htmlFor={`${uid}-unit`} className="mb-1.5 block text-sm font-medium text-charcoal">
            Pack size or unit
          </label>
          <input
            id={`${uid}-unit`}
            className={cn(fieldClass("unit"), "h-10")}
            placeholder="e.g. 12-pack"
            list={`${uid}-units`}
            maxLength={60}
            value={input.unit}
            onChange={(e) => set("unit", e.target.value)}
            {...aria("unit")}
          />
          <datalist id={`${uid}-units`}>
            {unitSuggestions.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </div>
      </div>
      <FieldError id={`${uid}-quantity-error`} message={errors.quantity} />
      <FieldError id={`${uid}-unit-error`} message={errors.unit} />
      <p className="-mt-1 text-sm text-charcoal/70">
        {preview ? (
          <>
            Shows as <span className="font-medium text-charcoal">{preview}</span>
          </>
        ) : (
          "Say how it’s packed, e.g. 12-pack, box of 100, 5 L bottle. Leave blank for single items."
        )}
      </p>

      {showNote ? (
        <div>
          <label htmlFor={`${uid}-note`} className="mb-1.5 block text-sm font-medium text-charcoal">
            Note (optional)
          </label>
          <input id={`${uid}-note`} className={fieldClass("note")} maxLength={300} placeholder="e.g. unscented" value={input.note} onChange={(e) => set("note", e.target.value)} {...aria("note")} />
          <FieldError id={`${uid}-note-error`} message={errors.note} />
          <label className="mt-2 flex items-start gap-2 text-sm text-charcoal">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-charcoal" checked={input.noteForSupplier} onChange={(e) => set("noteForSupplier", e.target.checked)} />
            Include this note in the order sent to the supplier
          </label>
        </div>
      ) : (
        <button type="button" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setShowNote(true)}>
          Add a note
        </button>
      )}

      {error && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn-primary" disabled={saving}>
          {!item && <PlusIcon className="h-4 w-4" />}
          {saving ? "Saving…" : item ? "Save item" : "Add item"}
        </button>
        {onCancel && (
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
        )}
        <p aria-live="polite" className="text-sm text-charcoal">
          {added && (
            <span className="inline-flex items-center gap-1.5">
              <svg viewBox="0 0 16 16" className="h-4 w-4 text-status-ready" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M3.5 8.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {added}
            </span>
          )}
        </p>
      </div>
    </form>
  );
});
