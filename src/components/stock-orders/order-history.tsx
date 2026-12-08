"use client";

import { useCallback, useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Drawer } from "@/components/ui/drawer";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import { ChevronRightIcon } from "@/components/icons";
import { reuseOrderItems, type ReuseChoice } from "@/lib/actions/stock-orders";
import { estimate, estimateLabel, formatNzd, priceLabel } from "@/lib/stock/price";
import { GST_LABEL } from "@/lib/stock/types";
import { formatQuantity, longNzDate, orderListText, quantityLabel, sameItem, shortNzDate, supplierLine } from "@/lib/stock/format";
import { ORDER_METHOD_LABEL, type PlacedOrder, type StockItem, type StockSupplier } from "@/lib/stock/types";
import { copyText } from "./prepare-order";

export function OrderHistory({
  supplier,
  orders,
  currentItems,
  todayNz,
  openOrderId,
  onOpenOrder,
  onReused,
}: {
  supplier: StockSupplier;
  orders: PlacedOrder[];
  currentItems: StockItem[];
  todayNz: string;
  openOrderId: string | null;
  onOpenOrder: (id: string | null) => void;
  onReused: (message: string) => void;
}) {
  const selected = orders.find((o) => o.id === openOrderId) ?? null;
  const close = useCallback(() => onOpenOrder(null), [onOpenOrder]);

  return (
    <>
      {orders.length === 0 ? (
        <p className="px-4 py-4 text-sm text-charcoal/70 sm:px-5">No orders recorded yet. When you mark an order as placed it appears here.</p>
      ) : (
        <ul className="divide-y divide-charcoal/10">
          {orders.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                onClick={() => onOpenOrder(o.id)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-lilac-50/60 focus-visible:bg-lilac-50 focus-visible:outline-none sm:px-5"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-charcoal">Ordered {shortNzDate(o.placedOn, todayNz)}</span>
                  <span className="block text-sm text-charcoal/70">
                    {o.items.length} item{o.items.length === 1 ? "" : "s"}
                    {o.method && ` · by ${ORDER_METHOD_LABEL[o.method].toLowerCase()}`}
                    {o.reference && ` · Ref ${o.reference}`}
                  </span>
                </span>
                <ChevronRightIcon className="h-4 w-4 shrink-0 text-charcoal/50" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <Drawer
        open={Boolean(selected)}
        onRequestClose={close}
        title={selected ? `Ordered ${longNzDate(selected.placedOn)}` : ""}
        description={selected ? `${supplier.name} · ${selected.items.length} item${selected.items.length === 1 ? "" : "s"}` : undefined}
        footer={selected ? <OrderActions supplier={supplier} order={selected} currentItems={currentItems} todayNz={todayNz} onReused={(m) => { close(); onReused(m); }} /> : undefined}
      >
        {selected && <OrderBody order={selected} />}
      </Drawer>
    </>
  );
}

function OrderBody({ order }: { order: PlacedOrder }) {
  return (
    <div className="flex flex-col gap-5">
      <p className="flex items-center gap-2 rounded-xl bg-status-readyBg px-3.5 py-2.5 text-sm font-medium text-charcoal">
        <svg viewBox="0 0 16 16" className="h-4 w-4 text-status-ready" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M3.5 8.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        These items have been ordered
      </p>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-charcoal/50">Ordered on</dt>
          <dd className="mt-0.5 text-charcoal">{longNzDate(order.placedOn)}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-charcoal/50">How</dt>
          <dd className="mt-0.5 text-charcoal">{order.method ? ORDER_METHOD_LABEL[order.method] : "Not recorded"}</dd>
        </div>
        {order.reference && (
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-charcoal/50">Reference</dt>
            <dd className="mt-0.5 text-charcoal">{order.reference}</dd>
          </div>
        )}
        {order.placedByName && (
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-charcoal/50">Recorded by</dt>
            <dd className="mt-0.5 text-charcoal">{order.placedByName}</dd>
          </div>
        )}
      </dl>
      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-charcoal/50">Items</h3>
        <ul className="mt-2 divide-y divide-charcoal/10 rounded-xl border border-charcoal/10">
          {order.items.map((i) => (
            <li key={i.id} className="px-3.5 py-2.5 text-sm">
              <span className="font-medium text-charcoal">{i.itemName}</span>
              <span className="text-charcoal"> — {quantityLabel(i)}</span>
              {i.unitPriceNzd !== null && i.unitPriceNzd !== undefined && (
                <span className="block text-charcoal/70" data-history-price>
                  {formatNzd(i.quantity * i.unitPriceNzd)} at {priceLabel(i.unitPriceNzd, i.unit)} · {GST_LABEL[i.unitPriceGst ?? "unknown"]} (price when ordered)
                </span>
              )}
              {i.note && <span className="block text-charcoal/70">{i.note}{i.noteForSupplier ? "" : " (staff only)"}</span>}
            </li>
          ))}
        </ul>
        {order.items.some((i) => i.unitPriceNzd !== null && i.unitPriceNzd !== undefined) && (
          <p className="mt-2 text-sm text-charcoal/70" data-history-estimate>
            {estimateLabel(estimate(order.items.map((i) => ({ quantity: i.quantity, price: i.unitPriceNzd, gst: i.unitPriceGst }))))} at the prices when ordered
          </p>
        )}
      </section>
    </div>
  );
}

function OrderActions({
  supplier,
  order,
  currentItems,
  todayNz,
  onReused,
}: {
  supplier: StockSupplier;
  order: PlacedOrder;
  currentItems: StockItem[];
  todayNz: string;
  onReused: (message: string) => void;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const [reuse, setReuse] = useState(false);
  const closeReuse = useCallback(() => setReuse(false), []);
  const archived = Boolean(supplier.archivedAt);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {!archived && (
          <button type="button" className="btn-primary" onClick={() => setReuse(true)}>
            Use items again
          </button>
        )}
        <button
          type="button"
          className="btn-secondary"
          onClick={async () => setCopied((await copyText(orderListText(supplier, order.items, order.placedOn))) ? "Copied." : "Couldn’t copy.")}
        >
          Copy order list
        </button>
        <span aria-live="polite" className="text-sm text-charcoal">
          {copied}
        </span>
      </div>
      {archived && <p className="text-sm text-charcoal/70">Restore this supplier to reuse its orders.</p>}
      {reuse && <ReuseModal order={order} currentItems={currentItems} todayNz={todayNz} onClose={closeReuse} onDone={onReused} />}
    </div>
  );
}

type Row = { source: StockItem; include: boolean; qtyText: string; match: StockItem | null; mode: "combine" | "add" | "skip" };

/** Review before anything is added: new lines, and lines that match what's already on the list. */
function ReuseModal({
  order,
  currentItems,
  todayNz,
  onClose,
  onDone,
}: {
  order: PlacedOrder;
  currentItems: StockItem[];
  todayNz: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const uid = useId();
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(() =>
    order.items.map((source) => {
      const match = currentItems.find((c) => sameItem(c, source)) ?? null;
      return { source, include: true, qtyText: formatQuantity(source.quantity), match, mode: match ? "combine" : "add" };
    })
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const chosen = rows.filter((r) => r.include && r.mode !== "skip");
  const invalid = chosen.some((r) => !(Number(r.qtyText) > 0 && Number(r.qtyText) <= 9999));
  const newCount = chosen.filter((r) => !r.match || r.mode === "add").length;
  const combineCount = chosen.filter((r) => r.match && r.mode === "combine").length;
  const listHasItems = currentItems.length > 0;

  const summary = useMemo(() => {
    const parts = [];
    if (newCount) parts.push(`add ${newCount} new line${newCount === 1 ? "" : "s"}`);
    if (combineCount) parts.push(`add to ${combineCount} item${combineCount === 1 ? "" : "s"} already on the list`);
    return parts.length ? `This will ${parts.join(" and ")}.` : "Nothing selected.";
  }, [newCount, combineCount]);

  async function confirm() {
    if (saving || invalid || chosen.length === 0) return;
    setSaving(true);
    setError(null);
    const choices: ReuseChoice[] = chosen.map((r) => ({
      sourceItemId: r.source.id,
      quantity: Number(r.qtyText),
      mode: r.match && r.mode === "combine" ? "combine" : "add",
      targetItemId: r.match && r.mode === "combine" ? r.match.id : null,
    }));
    try {
      const res = await reuseOrderItems(order.id, choices);
      if (!res.success) {
        setError(res.error);
        return;
      }
      router.refresh();
      onDone(`Items from the ${shortNzDate(order.placedOn, todayNz)} order are on the list. Check the quantities before ordering.`);
    } catch {
      setError("The items couldn’t be added. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={saving ? () => {} : onClose} title="Use items again" size="lg">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-charcoal">
          {listHasItems
            ? "The current list already has items. Check what will be added or combined — nothing staff have asked for is replaced."
            : "Check the quantities, then add these to the current list."}{" "}
          The {shortNzDate(order.placedOn, todayNz)} order itself won’t change.
        </p>
        <ul className="flex flex-col divide-y divide-charcoal/10 rounded-xl border border-charcoal/10">
          {rows.map((r, i) => (
            <li key={r.source.id} className={cn("flex flex-col gap-2 px-3.5 py-3", !r.include && "opacity-60")}>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex min-w-0 flex-1 basis-48 items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-charcoal" checked={r.include} onChange={(e) => update(i, { include: e.target.checked })} />
                  <span className="min-w-0">
                    <span className="font-medium text-charcoal">{r.source.itemName}</span>
                    <span className="text-charcoal/70"> — ordered {quantityLabel(r.source)}</span>
                  </span>
                </label>
                <label className="flex items-center gap-2 text-sm text-charcoal">
                  <span>{r.match && r.mode === "combine" ? "Add" : "Qty"}</span>
                  <input
                    aria-label={`Quantity of ${r.source.itemName} to add`}
                    className="input h-9 w-20 text-center"
                    inputMode="decimal"
                    disabled={!r.include || r.mode === "skip"}
                    value={r.qtyText}
                    onChange={(e) => update(i, { qtyText: e.target.value.replace(",", ".") })}
                  />
                  {r.source.unit && <span className="text-charcoal/70">× {r.source.unit}</span>}
                </label>
              </div>
              {r.match && r.include && (
                <fieldset className="ml-6 rounded-lg bg-lilac-50 px-3 py-2 text-sm text-charcoal">
                  <legend className="sr-only">{r.source.itemName} is already on the list</legend>
                  <p>
                    Already on the list: <span className="font-medium">{quantityLabel(r.match)}</span>
                    {r.match.createdByName && <span className="text-charcoal/70"> (added by {r.match.createdByName})</span>}
                  </p>
                  <div className="mt-1.5 flex flex-col gap-1 sm:flex-row sm:gap-4">
                    <label className="flex items-center gap-2">
                      <input type="radio" name={`${uid}-m${i}`} className="accent-charcoal" checked={r.mode === "combine"} onChange={() => update(i, { mode: "combine" })} />
                      Combine → {formatQuantity(r.match.quantity + (Number(r.qtyText) || 0))}
                      {r.match.unit ? ` × ${r.match.unit}` : ""}
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="radio" name={`${uid}-m${i}`} className="accent-charcoal" checked={r.mode === "skip"} onChange={() => update(i, { mode: "skip" })} />
                      Leave it as it is
                    </label>
                  </div>
                </fieldset>
              )}
            </li>
          ))}
        </ul>
        <p className="text-sm font-medium text-charcoal" aria-live="polite">
          {summary}
        </p>
        {invalid && <p className="text-sm font-medium text-status-action">Check the quantities — each must be above 0.</p>}
        {error && (
          <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 border-t border-charcoal/10 pt-4">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="btn-primary" onClick={confirm} disabled={saving || invalid || chosen.length === 0}>
            {saving ? "Adding…" : "Add to list"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
