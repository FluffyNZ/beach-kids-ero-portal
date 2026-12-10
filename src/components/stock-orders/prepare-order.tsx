"use client";

import { useCallback, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import { placeStockOrder } from "@/lib/actions/stock-orders";
import { estimate, estimateLabel } from "@/lib/stock/price";
import { combineLines, mailtoHref, orderEmailDraft, orderListText, shortNzDate, supplierLine, websiteLabel, type EmailDraft } from "@/lib/stock/format";
import { ORDER_METHODS, ORDER_METHOD_LABEL, type OrderMethod, type StockItem, type StockSupplier } from "@/lib/stock/types";

/** Copy text, with a fallback for browsers that block the clipboard API. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

function newKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}

/**
 * Prepare the order: a readable summary, Copy order list, Open supplier
 * website, Prepare email — none of which change the list — and a separate
 * Mark as placed for when someone has actually ordered.
 */
export function PrepareOrder({
  supplier,
  items,
  todayNz,
  onPlaced,
}: {
  supplier: StockSupplier;
  items: StockItem[];
  todayNz: string;
  onPlaced: (orderId: string, count: number, placedOn: string) => void;
}) {
  const [copied, setCopied] = useState<"ok" | "failed" | null>(null);
  const [emailOpen, setEmailOpen] = useState(false);
  const [placeOpen, setPlaceOpen] = useState(false);
  const closeEmail = useCallback(() => setEmailOpen(false), []);
  const closePlace = useCallback(() => setPlaceOpen(false), []);
  const text = orderListText(supplier, items, todayNz);
  // The supplier sees each product once: lines for different rooms are added together.
  const forSupplier = combineLines(items);

  if (items.length === 0) {
    return <p className="text-sm text-charcoal/70">Add items to the list and the order will be ready to copy or send from here.</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-xl border border-charcoal/10 bg-charcoal/[0.02] p-4">
        <p className="text-sm font-semibold text-charcoal">
          {forSupplier.length} item{forSupplier.length === 1 ? "" : "s"} for {supplier.name}
        </p>
        <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5 text-sm text-charcoal" data-prepare-lines>
          {forSupplier.map((i) => (
            <li key={i.id} className="break-words">
              {supplierLine(i)}
            </li>
          ))}
        </ol>
        {(() => {
          const e = estimate(items.map((i) => ({ quantity: i.quantity, price: i.unitPriceNzd, gst: i.unitPriceGst })));
          const label = estimateLabel(e);
          return label ? (
            <p className={e.unpriced ? "mt-2 text-sm font-medium text-status-attention" : "mt-2 text-sm text-charcoal/80"} data-prepare-estimate>
              {label}
            </p>
          ) : null;
        })()}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-secondary"
          onClick={async () => setCopied((await copyText(text)) ? "ok" : "failed")}
        >
          Copy order list
        </button>
        {supplier.website && (
          <a href={supplier.website} target="_blank" rel="noopener noreferrer" className="btn-secondary">
            Open supplier website
            <span className="sr-only"> ({websiteLabel(supplier.website)}, opens in a new tab)</span>
          </a>
        )}
        {supplier.orderEmail && (
          <button type="button" className="btn-secondary" onClick={() => setEmailOpen(true)}>
            Prepare email
          </button>
        )}
        {supplier.phone && (
          <a href={`tel:${supplier.phone.replace(/[^\d+]/g, "")}`} className="btn-secondary">
            Call {supplier.phone}
          </a>
        )}
      </div>
      <p aria-live="polite" className="-mt-2 text-sm text-charcoal">
        {copied === "ok" && "Order list copied. The list stays open until you mark it as placed."}
        {copied === "failed" && "Couldn’t copy automatically — select the list above and copy it."}
      </p>
      {!supplier.website && !supplier.orderEmail && !supplier.phone && (
        <p className="-mt-2 text-sm text-charcoal/70">Add a website, order email or phone number to this supplier for more ways to order.</p>
      )}

      <div className="flex flex-col gap-2 border-t border-charcoal/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-charcoal/70">Ordered? Record it so the list starts fresh.</p>
        <button type="button" className="btn-primary whitespace-nowrap" onClick={() => setPlaceOpen(true)}>
          Mark as placed
        </button>
      </div>

      {emailOpen && <EmailDraftModal onClose={closeEmail} draft={orderEmailDraft(supplier, items, todayNz)} />}
      {placeOpen && (
        <PlaceOrderModal
          onClose={closePlace}
          supplier={supplier}
          items={items}
          todayNz={todayNz}
          onPlaced={(id, placedOn) => {
            setPlaceOpen(false);
            onPlaced(id, items.length, placedOn);
          }}
        />
      )}
    </div>
  );
}

function EmailDraftModal({ draft: initial, onClose }: { draft: EmailDraft; onClose: () => void }) {
  const uid = useId();
  const [subject, setSubject] = useState(initial.subject);
  const [body, setBody] = useState(initial.body);
  const [copied, setCopied] = useState<string | null>(null);
  const draft = { to: initial.to, subject, body };

  return (
    <Modal open onClose={onClose} title="Review order email" size="lg">
      <div className="flex flex-col gap-4">
        <p className="rounded-xl bg-lilac-50 px-3.5 py-2.5 text-sm text-charcoal">
          Earlydesk doesn’t send this. Check it, then open it in your email app and press send there.
        </p>
        <div>
          <p className="mb-1.5 text-sm font-medium text-charcoal">To</p>
          <p className="rounded-xl border border-charcoal/10 bg-charcoal/[0.02] px-3 py-2 text-sm text-charcoal">{draft.to}</p>
        </div>
        <div>
          <label htmlFor={`${uid}-subject`} className="mb-1.5 block text-sm font-medium text-charcoal">
            Subject
          </label>
          <input id={`${uid}-subject`} className="input" value={subject} onChange={(e) => setSubject(e.target.value)} />
        </div>
        <div>
          <label htmlFor={`${uid}-body`} className="mb-1.5 block text-sm font-medium text-charcoal">
            Message
          </label>
          <textarea id={`${uid}-body`} className="input min-h-[220px] font-mono text-[13px] leading-relaxed" value={body} onChange={(e) => setBody(e.target.value)} />
        </div>
        <p aria-live="polite" className="text-sm text-charcoal">
          {copied}
        </p>
        <div className="flex flex-wrap justify-end gap-2 border-t border-charcoal/10 pt-4">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Back to the list
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={async () => setCopied((await copyText(`${draft.subject}\n\n${draft.body}`)) ? "Email text copied." : "Couldn’t copy — select the message and copy it.")}
          >
            Copy email text
          </button>
          <a href={mailtoHref(draft)} className="btn-primary">
            Open in email app
          </a>
        </div>
        <p className="text-sm text-charcoal/70">This doesn’t mark the order as placed — use Mark as placed once it’s sent.</p>
      </div>
    </Modal>
  );
}

function PlaceOrderModal({
  supplier,
  items,
  todayNz,
  onClose,
  onPlaced,
}: {
  supplier: StockSupplier;
  items: StockItem[];
  todayNz: string;
  onClose: () => void;
  onPlaced: (orderId: string, placedOn: string) => void;
}) {
  const uid = useId();
  const router = useRouter();
  // One key for this "Mark as placed": a double-click or a retry after a
  // dropped connection sends the same key, so only one order is recorded.
  const requestKey = useRef(newKey());
  const itemIds = useRef(items.map((i) => i.id));
  const [placedOn, setPlacedOn] = useState(todayNz);
  const [method, setMethod] = useState<OrderMethod | "">(supplier.orderMethod ?? "");
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await placeStockOrder({
        supplierId: supplier.id,
        itemIds: itemIds.current,
        requestKey: requestKey.current,
        placedOn,
        method: method || null,
        reference,
      });
      if (!res.success) {
        setError(res.error);
        return;
      }
      router.refresh();
      onPlaced(res.id, placedOn);
    } catch {
      setError("The order couldn’t be recorded. Check your connection and try again — it won’t be recorded twice.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={saving ? () => {} : onClose} title="Mark as placed">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-charcoal">
          Only do this once the order has actually been sent to {supplier.name}. These {items.length} item{items.length === 1 ? "" : "s"} move into the
          order history and the list starts fresh.
        </p>
        <ul className="max-h-40 overflow-y-auto rounded-xl border border-charcoal/10 bg-charcoal/[0.02] px-4 py-2 text-sm text-charcoal">
          {items.map((i) => (
            <li key={i.id} className="py-0.5">
              {supplierLine(i)}
              {i.roomLabel && <span className="text-charcoal/60"> · {i.roomLabel}</span>}
            </li>
          ))}
        </ul>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${uid}-date`} className="mb-1.5 block text-sm font-medium text-charcoal">
              Date ordered
            </label>
            <input id={`${uid}-date`} type="date" className="input" max={todayNz} value={placedOn} onChange={(e) => setPlacedOn(e.target.value)} />
            <p className="mt-1 text-sm text-charcoal/70">{placedOn === todayNz ? "Today" : placedOn ? shortNzDate(placedOn, todayNz) : ""}</p>
          </div>
          <div>
            <label htmlFor={`${uid}-method`} className="mb-1.5 block text-sm font-medium text-charcoal">
              How it was ordered
            </label>
            <select id={`${uid}-method`} className="input" value={method} onChange={(e) => setMethod(e.target.value as OrderMethod | "")}>
              <option value="">Not recorded</option>
              {ORDER_METHODS.map((m) => (
                <option key={m} value={m}>
                  {ORDER_METHOD_LABEL[m]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor={`${uid}-ref`} className="mb-1.5 block text-sm font-medium text-charcoal">
            Order or reference number (optional)
          </label>
          <input id={`${uid}-ref`} className="input" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />
        </div>
        {error && (
          <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 border-t border-charcoal/10 pt-4">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Not yet
          </button>
          <button type="button" className={cn("btn-primary")} onClick={confirm} disabled={saving || !placedOn}>
            {saving ? "Recording…" : error ? "Try again" : `Mark ${items.length} item${items.length === 1 ? "" : "s"} as placed`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
