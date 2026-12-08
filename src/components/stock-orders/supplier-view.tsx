"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { ChevronRightIcon } from "@/components/icons";
import { archiveSupplier, restoreSupplier } from "@/lib/actions/stock-orders";
import { itemLine, longNzDate, shortNzDate, websiteLabel } from "@/lib/stock/format";
import { ORDER_METHOD_LABEL, type PlacedOrder, type StockItem, type StockSupplier, type SupplierNameRef } from "@/lib/stock/types";
import { ItemForm, type AddItemHandle } from "./add-item-form";
import { ListItemRow } from "./list-item-row";
import { PrepareOrder } from "./prepare-order";
import { OrderHistory } from "./order-history";
import { SupplierForm } from "./supplier-form";

const COMMON_UNITS = ["individual", "pack", "12-pack", "box", "box of 100", "carton", "bottle", "5 L bottle", "roll", "bag"];

export function SupplierView({
  supplier,
  currentItems,
  orders,
  loadError,
  canManage,
  existingNames,
  todayNz,
  justCreated,
  initialOrderId,
}: {
  supplier: StockSupplier;
  currentItems: StockItem[];
  orders: PlacedOrder[];
  loadError: string | null;
  canManage: boolean;
  existingNames: SupplierNameRef[];
  todayNz: string;
  justCreated: boolean;
  initialOrderId: string | null;
}) {
  const archived = Boolean(supplier.archivedAt);
  const [notice, setNotice] = useState<{ text: string; orderId?: string } | null>(
    justCreated ? { text: `${supplier.name} is ready. Add the first item below.` } : null
  );
  const [openOrderId, setOpenOrderId] = useState<string | null>(initialOrderId);
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const addRef = useRef<AddItemHandle>(null);
  const router = useRouter();

  const unitSuggestions = useMemo(() => {
    const used = [...currentItems, ...orders.flatMap((o) => o.items)].map((i) => i.unit).filter((u): u is string => Boolean(u));
    return Array.from(new Set([...used, ...COMMON_UNITS]));
  }, [currentItems, orders]);

  const closeEdit = useCallback(() => setEditing(false), []);
  const closeArchive = useCallback(() => setArchiving(false), []);
  const lastOrder = orders[0] ?? null;

  async function restore() {
    setRestoreError(null);
    const res = await restoreSupplier(supplier.id);
    if (!res.success) setRestoreError(res.error);
    else {
      router.refresh();
      setNotice({ text: `${supplier.name} is back on the Stock Orders list.` });
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <Link href="/stock-orders" className="inline-flex items-center gap-1 self-start text-sm font-medium text-charcoal/70 hover:text-charcoal">
        <ChevronRightIcon className="h-3.5 w-3.5 rotate-180" />
        Order list
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-charcoal md:text-3xl">{supplier.name}</h1>
          <p className="mt-1 text-sm text-charcoal/70">
            {currentItems.length === 0 ? "List empty" : `${currentItems.length} item${currentItems.length === 1 ? "" : "s"} on the list`}
            {" · "}
            {lastOrder ? `Last ordered ${shortNzDate(lastOrder.placedOn, todayNz)}` : "No orders recorded yet"}
          </p>
        </div>
        {canManage && !archived && (
          <div className="flex gap-2">
            <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setEditing(true)}>
              Edit supplier
            </button>
            <button type="button" className="btn-ghost px-3 py-1.5 text-charcoal/80" onClick={() => setArchiving(true)}>
              Archive
            </button>
          </div>
        )}
      </div>

      {archived && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-charcoal/10 bg-charcoal/[0.04] px-4 py-3 text-sm text-charcoal">
          <p>
            Archived {longNzDate(supplier.archivedAt!.slice(0, 10))}. Its list and order history are kept but it’s hidden from the Stock Orders list.
          </p>
          {canManage && (
            <button type="button" className="btn-secondary px-3 py-1.5" onClick={restore}>
              Restore supplier
            </button>
          )}
          {restoreError && <p className="w-full text-status-action">{restoreError}</p>}
        </div>
      )}

      {notice && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-lilac-200 bg-lilac-50 px-4 py-3 text-sm text-charcoal">
          <p className="min-w-0 flex-1">{notice.text}</p>
          <div className="flex items-center gap-3">
            {notice.orderId && (
              <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setOpenOrderId(notice.orderId!)}>
                View order
              </button>
            )}
            <button type="button" className="text-charcoal/70 hover:text-charcoal" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {loadError && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          {loadError}
        </p>
      )}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_1fr]">
        <section aria-labelledby="current-list" className="card min-w-0 overflow-hidden lg:col-start-1 lg:row-start-1">
          <div className="border-b border-charcoal/10 px-4 py-3 sm:px-5">
            <h2 id="current-list" className="text-base font-semibold text-charcoal">
              Current list {currentItems.length > 0 && <span className="font-normal text-charcoal/60">· {currentItems.length}</span>}
            </h2>
          </div>
          {!archived && (
            <div className="border-b border-charcoal/10 bg-lilac-50/40 px-4 py-4 sm:px-5">
              <ItemForm
                ref={addRef}
                supplierId={supplier.id}
                supplierName={supplier.name}
                unitSuggestions={unitSuggestions}
                autoFocus={justCreated}
              />
            </div>
          )}
          {currentItems.length === 0 ? (
            <p className="px-4 py-4 text-sm text-charcoal/70 sm:px-5">
              {archived ? "Nothing was on the list when it was archived." : justCreated ? "No items yet — add the first one above." : "Nothing on the list. Add what’s needed above."}
            </p>
          ) : (
            <ul className="divide-y divide-charcoal/10">
              {currentItems.map((item) => (
                <ListItemRow
                  key={item.id}
                  item={item}
                  supplierId={supplier.id}
                  supplierName={supplier.name}
                  unitSuggestions={unitSuggestions}
                  readOnly={archived}
                  onMessage={(text) => setNotice({ text })}
                />
              ))}
            </ul>
          )}
        </section>

        <div className="flex min-w-0 flex-col gap-5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {!archived && (
            <section aria-labelledby="prepare" className="card p-4 sm:p-5">
              <h2 id="prepare" className="mb-3 text-base font-semibold text-charcoal">
                Prepare order
              </h2>
              <PrepareOrder
                supplier={supplier}
                items={currentItems}
                todayNz={todayNz}
                onPlaced={(orderId, count, placedOn) =>
                  setNotice({
                    text: `Order placed ${placedOn === todayNz ? "today" : shortNzDate(placedOn, todayNz)} — ${count} item${count === 1 ? "" : "s"} marked as ordered and saved in ${supplier.name}’s history. Other suppliers’ items are still on the order list.`,
                    orderId,
                  })
                }
              />
            </section>
          )}

          <section aria-labelledby="details" className="card p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 id="details" className="text-base font-semibold text-charcoal">
                Supplier details
              </h2>
              {canManage && !archived && (
                <button type="button" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setEditing(true)}>
                  Edit
                </button>
              )}
            </div>
            <SupplierDetails supplier={supplier} />
          </section>
        </div>

        <section aria-labelledby="history" className="card min-w-0 overflow-hidden lg:col-start-1 lg:row-start-2">
          <div className="border-b border-charcoal/10 px-4 py-3 sm:px-5">
            <h2 id="history" className="text-base font-semibold text-charcoal">
              Order history {orders.length > 0 && <span className="font-normal text-charcoal/60">· {orders.length}</span>}
            </h2>
          </div>
          <OrderHistory
            supplier={supplier}
            orders={orders}
            currentItems={currentItems}
            todayNz={todayNz}
            openOrderId={openOrderId}
            onOpenOrder={setOpenOrderId}
            onReused={(text) => setNotice({ text })}
          />
        </section>
      </div>

      <SupplierForm open={editing} onClose={closeEdit} supplier={supplier} existingNames={existingNames} onSaved={() => setNotice({ text: "Supplier details saved." })} />
      {archiving && <ArchiveModal supplier={supplier} currentItems={currentItems} onClose={closeArchive} onArchived={() => setNotice({ text: `${supplier.name} is archived.` })} />}
    </div>
  );
}

function SupplierDetails({ supplier }: { supplier: StockSupplier }) {
  const none = !supplier.orderMethod && !supplier.website && !supplier.orderEmail && !supplier.phone && !supplier.orderingNotes;
  if (none) return <p className="text-sm text-charcoal/70">No contact details yet. You can still build the list and copy the order.</p>;
  return (
    <dl className="flex flex-col gap-3 text-sm">
      {supplier.orderMethod && (
        <Detail label="Usually ordered by">
          {ORDER_METHOD_LABEL[supplier.orderMethod]}
          {supplier.orderMethod === "email" && !supplier.orderEmail && <span className="block text-charcoal/60">No order email saved yet</span>}
          {supplier.orderMethod === "website" && !supplier.website && <span className="block text-charcoal/60">No website saved yet</span>}
          {supplier.orderMethod === "phone" && !supplier.phone && <span className="block text-charcoal/60">No phone number saved yet</span>}
        </Detail>
      )}
      {supplier.website && (
        <Detail label="Website">
          <a href={supplier.website} target="_blank" rel="noopener noreferrer" className="break-all font-medium text-lilac-700 underline-offset-4 hover:underline">
            {websiteLabel(supplier.website)}
          </a>
        </Detail>
      )}
      {supplier.orderEmail && <Detail label="Order email"><span className="break-all">{supplier.orderEmail}</span></Detail>}
      {supplier.phone && (
        <Detail label="Phone">
          <a href={`tel:${supplier.phone.replace(/[^\d+]/g, "")}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
            {supplier.phone}
          </a>
        </Detail>
      )}
      {supplier.orderingNotes && <Detail label="Ordering notes"><span className="whitespace-pre-line">{supplier.orderingNotes}</span></Detail>}
    </dl>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-charcoal/50">{label}</dt>
      <dd className="mt-0.5 text-charcoal">{children}</dd>
    </div>
  );
}

function ArchiveModal({
  supplier,
  currentItems,
  onClose,
  onArchived,
}: {
  supplier: StockSupplier;
  currentItems: StockItem[];
  onClose: () => void;
  onArchived: () => void;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setSaving(true);
    setError(null);
    try {
      const res = await archiveSupplier(supplier.id);
      if (!res.success) {
        setError(res.error);
        return;
      }
      router.refresh();
      onArchived();
      onClose();
    } catch {
      setError("The supplier couldn’t be archived. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={saving ? () => {} : onClose} title={`Archive ${supplier.name}?`}>
      <div className="flex flex-col gap-4 text-sm text-charcoal">
        <p>It will be hidden from the Stock Orders list. Its order history is kept, and you can restore it later.</p>
        {currentItems.length > 0 ? (
          <div className="rounded-xl border border-status-attention/40 bg-status-attentionBg p-3.5">
            <p className="font-medium">
              There {currentItems.length === 1 ? "is 1 item" : `are ${currentItems.length} items`} on the current list that haven’t been ordered:
            </p>
            <ul className="mt-2 list-disc pl-5">
              {currentItems.map((i) => (
                <li key={i.id}>{itemLine(i)}</li>
              ))}
            </ul>
            <p className="mt-2 text-charcoal/80">They’ll stay with the archived supplier. Cancel if they still need ordering.</p>
          </div>
        ) : (
          <p className="text-charcoal/70">The current list is empty.</p>
        )}
        {error && (
          <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 border-t border-charcoal/10 pt-4">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="btn-danger" onClick={confirm} disabled={saving}>
            {saving ? "Archiving…" : "Archive supplier"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
