"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { EditIcon, TrashIcon } from "@/components/icons";
import { removeStockItem, updateStockItemQuantity } from "@/lib/actions/stock-orders";
import { formatQuantity } from "@/lib/stock/format";
import type { StockItem } from "@/lib/stock/types";
import { ItemForm } from "./add-item-form";

/** One line on the current list: quantity stepper, edit and remove. */
export function ListItemRow({
  item,
  supplierId,
  supplierName,
  unitSuggestions,
  readOnly,
  onMessage,
}: {
  item: StockItem;
  supplierId: string;
  supplierName: string;
  unitSuggestions: string[];
  readOnly?: boolean;
  onMessage: (message: string) => void;
}) {
  const router = useRouter();
  const [qty, setQty] = useState(item.quantity);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Follow the saved value when the list refreshes (unless a change is pending).
  useEffect(() => {
    if (!timer.current && state !== "saving") setQty(item.quantity);
  }, [item.quantity]); // eslint-disable-line react-hooks/exhaustive-deps

  function changeQty(next: number) {
    const q = Math.max(1, Math.round(next * 100) / 100);
    setQty(q);
    setState("saving");
    setError(null);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      timer.current = null;
      try {
        const res = await updateStockItemQuantity(item.id, q);
        if (!res.success) {
          setState("error");
          setError(res.error);
          setQty(item.quantity);
          return;
        }
        setState("saved");
        router.refresh();
      } catch {
        setState("error");
        setError("The quantity couldn’t be saved. Check your connection and try again.");
      }
    }, 450);
  }

  async function remove() {
    setRemoving(true);
    setError(null);
    try {
      const res = await removeStockItem(item.id);
      if (!res.success) {
        setError(res.error);
        return;
      }
      onMessage(`Removed ${item.itemName}`);
      router.refresh();
    } catch {
      setError("The item couldn’t be removed. Check your connection and try again.");
    } finally {
      setRemoving(false);
      setConfirmRemove(false);
    }
  }

  if (editing) {
    return (
      <li className="bg-lilac-50/50 px-4 py-4 sm:px-5">
        <ItemForm
          supplierId={supplierId}
          supplierName={supplierName}
          unitSuggestions={unitSuggestions}
          item={{ ...item, quantity: qty }}
          autoFocus
          onDone={(m) => {
            setEditing(false);
            onMessage(m);
          }}
          onCancel={() => setEditing(false)}
        />
      </li>
    );
  }

  return (
    <li className="px-4 py-3 sm:px-5" aria-label={`${item.itemName}, ${formatQuantity(qty)}${item.unit ? ` × ${item.unit}` : ""}`}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-48">
          <p className="break-words text-sm font-semibold text-charcoal">
            {item.itemName}
            {item.roomLabel && <span className="ml-1.5 rounded-md bg-lilac-50 px-1.5 py-0.5 text-xs font-medium text-lilac-700" data-room-tag>{item.roomLabel}</span>}
          </p>
          <p className="text-sm text-charcoal">
            <span className="font-medium">{formatQuantity(qty)}</span>
            {item.unit ? (
              <>
                {" × "}
                <span className="font-medium">{item.unit}</span>
              </>
            ) : (
              <span className="text-charcoal/60"> (no pack size given)</span>
            )}
          </p>
          {item.note && (
            <p className="mt-0.5 text-sm text-charcoal/70">
              {item.note}
              <span className="text-charcoal/50">{item.noteForSupplier ? " · in order" : " · staff only"}</span>
            </p>
          )}
          {item.createdByName && <p className="mt-0.5 text-xs text-charcoal/50">Added by {item.createdByName}</p>}
        </div>

        {!readOnly && (
          <div className="flex items-center gap-2">
            <div className="flex items-center" role="group" aria-label={`Quantity of ${item.itemName}`}>
              <button
                type="button"
                className="btn-secondary h-9 w-9 rounded-r-none px-0"
                aria-label={`One fewer ${item.itemName}`}
                disabled={qty <= 1}
                onClick={() => changeQty(qty - 1)}
              >
                −
              </button>
              <span className="flex h-9 min-w-[2.75rem] items-center justify-center border-y border-charcoal/15 bg-white px-2 text-sm font-semibold text-charcoal" aria-live="polite">
                {formatQuantity(qty)}
              </span>
              <button type="button" className="btn-secondary h-9 w-9 rounded-l-none px-0" aria-label={`One more ${item.itemName}`} onClick={() => changeQty(qty + 1)}>
                +
              </button>
            </div>
            <button type="button" className="rounded-lg p-2 text-charcoal/60 hover:bg-charcoal/5 hover:text-charcoal" aria-label={`Edit ${item.itemName}`} onClick={() => setEditing(true)}>
              <EditIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              className="rounded-lg p-2 text-charcoal/60 hover:bg-status-actionBg hover:text-status-action"
              aria-label={`Remove ${item.itemName}`}
              onClick={() => setConfirmRemove(true)}
            >
              <TrashIcon className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      <p className={cn("text-xs", state === "error" ? "text-status-action" : "text-charcoal/60")} aria-live="polite">
        {state === "saving" ? "Saving…" : state === "saved" ? "Saved" : ""}
      </p>
      {error && (
        <p role="alert" className="mt-1 rounded-lg bg-status-actionBg px-3 py-2 text-sm text-charcoal">
          {error}
        </p>
      )}
      {confirmRemove && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-charcoal/10 bg-charcoal/[0.02] px-3 py-2.5 text-sm" role="group" aria-label="Confirm removal">
          <span className="mr-auto text-charcoal">Remove {item.itemName} from the list?</span>
          <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setConfirmRemove(false)} disabled={removing}>
            Keep
          </button>
          <button type="button" className="btn-danger px-3 py-1.5" onClick={remove} disabled={removing}>
            {removing ? "Removing…" : "Remove"}
          </button>
        </div>
      )}
    </li>
  );
}
