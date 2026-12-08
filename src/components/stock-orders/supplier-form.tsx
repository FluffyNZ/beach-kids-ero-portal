"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { SaveStatus, FormError, useSaveState } from "@/components/ui/save-status";
import { cn } from "@/lib/utils";
import { createSupplier, updateSupplier } from "@/lib/actions/stock-orders";
import { similarSuppliers } from "@/lib/stock/format";
import { validateSupplier, type SupplierFieldErrors, type SupplierInput } from "@/lib/stock/validate";
import { ORDER_METHODS, ORDER_METHOD_LABEL, type OrderMethod, type StockSupplier, type SupplierNameRef } from "@/lib/stock/types";

/** Add or edit a supplier. Only the name is required. */
export function SupplierForm({
  open,
  onClose,
  supplier,
  existingNames,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  supplier?: StockSupplier | null;
  existingNames: SupplierNameRef[];
  /** Called after an edit is saved (a new supplier opens its list instead). */
  onSaved?: () => void;
}) {
  if (!open) return null;
  return (
    <Modal open onClose={onClose} title={supplier ? "Edit supplier" : "Add supplier"}>
      <SupplierFormBody onClose={onClose} supplier={supplier ?? null} existingNames={existingNames} onSaved={onSaved} />
    </Modal>
  );
}

const METHOD_FIELD: Record<OrderMethod, keyof SupplierInput | null> = {
  website: "website",
  email: "orderEmail",
  phone: "phone",
  other: null,
};

function SupplierFormBody({
  onClose,
  supplier,
  existingNames,
  onSaved,
}: {
  onClose: () => void;
  supplier: StockSupplier | null;
  existingNames: SupplierNameRef[];
  onSaved?: () => void;
}) {
  const router = useRouter();
  const uid = useId();
  const [input, setInput] = useState<SupplierInput>({
    name: supplier?.name ?? "",
    orderMethod: supplier?.orderMethod ?? null,
    website: supplier?.website ?? "",
    orderEmail: supplier?.orderEmail ?? "",
    phone: supplier?.phone ?? "",
    orderingNotes: supplier?.orderingNotes ?? "",
  });
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<SupplierFieldErrors>({});
  const [confirmSimilar, setConfirmSimilar] = useState(false);
  const save = useSaveState();

  const errors: SupplierFieldErrors = submitted ? { ...serverErrors, ...validateSupplier(input) } : {};
  const nameChanged = !supplier || supplier.name.trim().toLowerCase() !== input.name.trim().toLowerCase();
  const similar = nameChanged ? similarSuppliers(input.name, existingNames, supplier?.id) : [];

  function set<K extends keyof SupplierInput>(key: K, value: SupplierInput[K]) {
    setInput((prev) => ({ ...prev, [key]: value }));
    setServerErrors({});
    if (key === "name") setConfirmSimilar(false);
    save.markDirty();
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (Object.keys(validateSupplier(input)).length) {
      save.setState("error");
      save.setError("Check the highlighted fields.");
      return;
    }
    if (similar.length && !confirmSimilar) {
      save.setState("idle");
      save.setError(null);
      document.getElementById(`${uid}-similar`)?.focus();
      return;
    }
    let newId = "";
    const ok = await save.run(async () => {
      const res = supplier ? await updateSupplier(supplier.id, input, confirmSimilar) : await createSupplier(input, confirmSimilar);
      if (!res.success) {
        setServerErrors((res.fieldErrors as SupplierFieldErrors) ?? {});
        throw new Error(res.error);
      }
      newId = res.id;
    });
    if (!ok) return;
    if (supplier) {
      router.refresh();
      onSaved?.();
      onClose();
    } else {
      router.push(`/stock-orders/${newId}?new=1`);
    }
  }

  const methodField = input.orderMethod ? METHOD_FIELD[input.orderMethod] : null;
  const fieldClass = (k: keyof SupplierInput) => cn("input", errors[k] && "border-status-action focus:border-status-action");
  const aria = (k: keyof SupplierInput) => (errors[k] ? { "aria-invalid": true as const, "aria-describedby": `${uid}-${k}-error` } : {});
  const highlight = (k: keyof SupplierInput) => methodField === k && "rounded-xl bg-lilac-50 p-3 -mx-3";

  return (
    <form className="flex flex-col gap-5" onSubmit={onSubmit} noValidate>
      <div>
        <label htmlFor={`${uid}-name`} className="mb-1.5 block text-sm font-medium text-charcoal">
          Supplier name
        </label>
        <input
          id={`${uid}-name`}
          className={fieldClass("name")}
          value={input.name}
          maxLength={120}
          autoFocus
          onChange={(e) => set("name", e.target.value)}
          {...aria("name")}
        />
        <FieldError id={`${uid}-name-error`} message={errors.name} />
        {similar.length > 0 && (
          <div id={`${uid}-similar`} tabIndex={-1} role="status" className="mt-2 rounded-xl border border-status-attention/40 bg-status-attentionBg px-3.5 py-3 text-sm text-charcoal">
            <p className="font-medium">
              {similar.length === 1 ? "There’s already a supplier called " : "There are already suppliers called "}
              {similar.map((s, i) => (
                <span key={s.id}>
                  {i > 0 && (i === similar.length - 1 ? " and " : ", ")}“{s.name}”{s.archived ? " (archived)" : ""}
                </span>
              ))}
              .
            </p>
            <p className="mt-1 text-charcoal/80">Check it isn’t the same supplier before adding another.</p>
            <label className="mt-2 flex items-center gap-2">
              <input type="checkbox" className="h-4 w-4 accent-charcoal" checked={confirmSimilar} onChange={(e) => setConfirmSimilar(e.target.checked)} />
              It’s a different supplier — {supplier ? "save" : "add"} it anyway
            </label>
          </div>
        )}
      </div>

      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-charcoal">How do you usually order? (optional)</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ORDER_METHODS.map((m) => (
            <label
              key={m}
              className={cn(
                "flex cursor-pointer items-center justify-center rounded-xl border px-3 py-2 text-sm font-medium transition-colors",
                input.orderMethod === m ? "border-lilac-400 bg-lilac-100 text-charcoal" : "border-charcoal/15 text-charcoal/80 hover:bg-charcoal/5"
              )}
            >
              <input
                type="radio"
                name={`${uid}-method`}
                className="sr-only"
                checked={input.orderMethod === m}
                onChange={() => set("orderMethod", m)}
              />
              {ORDER_METHOD_LABEL[m]}
            </label>
          ))}
        </div>
      </fieldset>

      <div className={cn("flex flex-col gap-4", "transition-colors")}>
        <div className={cn(highlight("website"))}>
          <label htmlFor={`${uid}-website`} className="mb-1.5 block text-sm font-medium text-charcoal">
            Website (optional)
          </label>
          <input id={`${uid}-website`} className={fieldClass("website")} inputMode="url" placeholder="www.example.co.nz" value={input.website} onChange={(e) => set("website", e.target.value)} {...aria("website")} />
          <FieldError id={`${uid}-website-error`} message={errors.website} />
        </div>
        <div className={cn(highlight("orderEmail"))}>
          <label htmlFor={`${uid}-orderEmail`} className="mb-1.5 block text-sm font-medium text-charcoal">
            Order email (optional)
          </label>
          <input id={`${uid}-orderEmail`} type="email" className={fieldClass("orderEmail")} placeholder="orders@example.co.nz" value={input.orderEmail} onChange={(e) => set("orderEmail", e.target.value)} {...aria("orderEmail")} />
          <FieldError id={`${uid}-orderEmail-error`} message={errors.orderEmail} />
        </div>
        <div className={cn(highlight("phone"))}>
          <label htmlFor={`${uid}-phone`} className="mb-1.5 block text-sm font-medium text-charcoal">
            Phone (optional)
          </label>
          <input id={`${uid}-phone`} type="tel" className={fieldClass("phone")} value={input.phone} onChange={(e) => set("phone", e.target.value)} {...aria("phone")} />
          <FieldError id={`${uid}-phone-error`} message={errors.phone} />
        </div>
        <div>
          <label htmlFor={`${uid}-notes`} className="mb-1.5 block text-sm font-medium text-charcoal">
            Ordering notes (optional)
          </label>
          <textarea
            id={`${uid}-notes`}
            className={cn(fieldClass("orderingNotes"), "min-h-[72px]")}
            placeholder="e.g. Order by Wednesday for Friday delivery. Account number is on the last invoice."
            value={input.orderingNotes}
            onChange={(e) => set("orderingNotes", e.target.value)}
            {...aria("orderingNotes")}
          />
          <p className="mt-1.5 text-sm text-charcoal/70">For staff only — not added to orders.</p>
          <FieldError id={`${uid}-orderingNotes-error`} message={errors.orderingNotes} />
        </div>
      </div>

      {!supplier && <p className="text-sm text-charcoal/70">You can start the list straight away and add contact details later.</p>}

      {save.error && !(save.error === "Check the highlighted fields." && Object.keys(errors).length === 0) && <FormError message={save.error} />}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-charcoal/10 pt-4">
        <SaveStatus state={save.state} />
        <div className="ml-auto flex gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary whitespace-nowrap" disabled={save.state === "saving" || (similar.length > 0 && !confirmSimilar)}>
            {supplier ? "Save changes" : "Add supplier"}
          </button>
        </div>
      </div>
    </form>
  );
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1.5 text-sm font-medium text-status-action">
      {message}
    </p>
  );
}
