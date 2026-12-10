"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Modal } from "@/components/ui/modal";
import { PlusIcon } from "@/components/icons";
import { addProductToOrderList, archiveStockProduct, restoreStockProduct } from "@/lib/actions/stock-orders";
import { amountLabel } from "@/lib/stock/format";
import { searchProducts } from "@/lib/stock/search";
import type { StockItem, StockProduct, StockSupplier } from "@/lib/stock/types";
import { StockNav } from "./stock-nav";
import { ProductForm } from "./product-form";
import { ProductThumb } from "./product-thumb";
import { RefreshModal } from "./refresh-modal";
import { priceWithGst } from "@/lib/stock/price";
import { shortNzDate, soldAsLabel } from "@/lib/stock/format";

/**
 * The stock list: the products Beach Kids buys, set up once (name,
 * supplier, how it's ordered). Not a shelf count.
 */
export function StockList({
  suppliers,
  products,
  archivedProducts,
  items,
  stockListReady,
  canManage,
  loadError,
  startAdding = false,
}: {
  suppliers: StockSupplier[];
  products: StockProduct[];
  archivedProducts: StockProduct[];
  items: StockItem[];
  stockListReady: boolean;
  canManage: boolean;
  loadError: string | null;
  /** Opens "Add stock item" straight away (from Stocktake's "Add a new item to the stock list"). */
  startAdding?: boolean;
}) {
  const router = useRouter();
  const [creating, setCreating] = useState(startAdding && stockListReady);
  const [editing, setEditing] = useState<StockProduct | null>(null);
  const [removing, setRemoving] = useState<StockProduct | null>(null);
  const [refreshing, setRefreshing] = useState<StockProduct | null>(null);
  const [filter, setFilter] = useState("");
  const [showRemoved, setShowRemoved] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // A product can be on the order list for several rooms (0087): show the total.
  const lineByProduct = useMemo(() => {
    const m = new Map<string, StockItem>();
    items.filter((i) => i.productId).forEach((i) => {
      const prev = m.get(i.productId!);
      m.set(i.productId!, prev ? { ...prev, quantity: Math.round((prev.quantity + i.quantity) * 100) / 100 } : i);
    });
    return m;
  }, [items]);
  const shown = filter.trim() ? searchProducts(products, filter, 500) : products;
  const groups = suppliers
    .map((s) => ({ supplier: s, products: shown.filter((p) => p.supplierId === s.id) }))
    .filter((g) => g.products.length > 0);

  async function quickAdd(p: StockProduct) {
    const res = await addProductToOrderList(p.id, 1);
    if (!res.success) return setNotice(res.error);
    router.refresh();
    // Added without a room: it waits under "Needs a room" on the order list.
    setNotice(
      res.combined
        ? `${p.name} was already waiting for a room on the order list — now ${amountLabel(res.quantity, p.orderUnit)}.`
        : `Added ${amountLabel(1, p.orderUnit)} of ${p.name} to the order list, under Needs a room. Choose its room there.`
    );
  }

  async function restore(p: StockProduct) {
    const res = await restoreStockProduct(p.id);
    if (!res.success) return setNotice(res.error);
    router.refresh();
    setNotice(`${p.name} is back on the stock list.`);
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <PageHeader
        title="Stock Orders"
        description="The products we buy — set each one up once, then add it to the order list whenever it’s needed."
        actions={
          <button type="button" className="btn-primary" onClick={() => setCreating(true)} disabled={!stockListReady} data-create-stock-item>
            <PlusIcon className="h-4 w-4" />
            Add stock item
          </button>
        }
      />
      <StockNav />

      {!stockListReady && (
        <div role="alert" className="card px-4 py-3 text-sm text-charcoal">
          <p className="font-medium">The stock list needs a database update before it can be used.</p>
          <p className="mt-1 text-charcoal/70">Run migration 0079 (supabase/migrations/0079_stock_list.sql) in Supabase, then refresh.</p>
        </div>
      )}
      {loadError && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          {loadError}
        </p>
      )}
      {notice && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-lilac-200 bg-lilac-50 px-4 py-3 text-sm text-charcoal" data-notice>
          <p>{notice}</p>
          <button type="button" className="text-charcoal/70 hover:text-charcoal" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {products.length > 0 && (
        <div>
          <label htmlFor="stock-filter" className="sr-only">
            Find a stock item
          </label>
          <input
            id="stock-filter"
            type="search"
            className="input h-11 text-base sm:text-sm"
            placeholder={`Find a stock item (${products.length} saved)`}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
      )}

      {products.length === 0 ? (
        <div className="card">
          <EmptyState title="No stock items yet" description="Use Add stock item to save the things you order, e.g. Wet wipes · 12-pack · Clean Boss." />
        </div>
      ) : groups.length === 0 ? (
        <p className="text-sm text-charcoal/70">No stock items match “{filter}”.</p>
      ) : (
        groups.map(({ supplier, products: list }) => (
          <section key={supplier.id} aria-labelledby={`sl-${supplier.id}`} className="card overflow-hidden" data-stock-group={supplier.name}>
            <h2 id={`sl-${supplier.id}`} className="border-b border-charcoal/10 px-4 py-3 text-base font-semibold text-charcoal sm:px-5">
              {supplier.name} <span className="font-normal text-charcoal/60">· {list.length}</span>
            </h2>
            <ul className="divide-y divide-charcoal/10">
              {list.map((p) => {
                const line = lineByProduct.get(p.id);
                return (
                  <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5" data-product={p.name}>
                    <ProductThumb src={p.photoUrl} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="text-base font-medium text-charcoal">
                        {p.name} <span className="font-normal text-charcoal/60">· {soldAsLabel(p.orderUnit, p.packQuantity, p.packItem)}</span>
                      </p>
                      <p className={p.priceNzd === null || p.priceNzd === undefined ? "text-sm text-charcoal/50" : "text-sm text-charcoal"} data-price>
                        {priceWithGst(p.priceNzd, p.orderUnit, p.priceGst)}
                        {p.priceNzd !== null && p.priceNzd !== undefined && p.priceCheckedOn && (
                          <span className="text-xs text-charcoal/50">
                            {" "}
                            · checked {shortNzDate(p.priceCheckedOn)} · {p.priceSource === "website" ? "from website" : "entered by us"}
                          </span>
                        )}
                      </p>
                      {(p.supplierProductName || p.productCode || p.notes) && (
                        <p className="text-xs text-charcoal/60">
                          {[p.supplierProductName, p.productCode ? `Code ${p.productCode}` : null, p.notes].filter(Boolean).join(" · ")}
                        </p>
                      )}
                      {p.productUrl && (
                        <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
                          <a href={p.productUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-lilac-700 underline-offset-4 hover:underline" data-view-supplier>
                            View supplier product ↗<span className="sr-only"> (opens the supplier’s website in a new tab)</span>
                          </a>
                          <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setRefreshing(p)} data-refresh-button>
                            Refresh from supplier
                          </button>
                        </p>
                      )}
                      {line && <p className="text-xs font-medium text-status-attention">On the order list: {amountLabel(line.quantity, line.unit)}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={() => quickAdd(p)} data-quick-add>
                        {line ? `Add 1 more ${amountLabel(1, p.orderUnit).replace(/^1\s*(×\s*)?/, "")}` : `Add ${amountLabel(1, p.orderUnit)}`}
                      </button>
                      <button type="button" className="px-2 py-1.5 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setEditing(p)}>
                        Edit
                      </button>
                      <button type="button" className="px-2 py-1.5 text-sm font-medium text-charcoal/60 hover:text-status-action" onClick={() => setRemoving(p)}>
                        Remove
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      {archivedProducts.length > 0 && (
        <section className="flex flex-col gap-2">
          <button type="button" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setShowRemoved((v) => !v)}>
            {showRemoved ? "Hide removed stock items" : `Removed stock items (${archivedProducts.length})`}
          </button>
          {showRemoved && (
            <ul className="card divide-y divide-charcoal/10 overflow-hidden">
              {archivedProducts.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="text-charcoal/80">
                    {p.name} · {soldAsLabel(p.orderUnit, p.packQuantity, p.packItem)} · {p.supplierName}
                  </span>
                  {!p.archivedAt ? (
                    <span className="text-charcoal/60">Supplier archived</span>
                  ) : (
                    <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => restore(p)}>
                      Restore
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {creating && (
        <ProductForm
          open
          suppliers={suppliers}
          canManage={canManage}
          onClose={() => setCreating(false)}
          onUseExisting={(id) => {
            setCreating(false);
            const p = products.find((x) => x.id === id);
            if (p) setFilter(p.name);
          }}
          onSaved={(s) => {
            setCreating(false);
            setNotice(`Saved ${s.name} to the stock list.${s.warning ? ` ${s.warning}` : ""}`);
          }}
        />
      )}
      {refreshing && (
        <RefreshModal
          product={refreshing}
          onClose={() => setRefreshing(null)}
          onDone={(m) => {
            setRefreshing(null);
            setNotice(m);
          }}
        />
      )}
      {editing && (
        <ProductForm
          open
          product={editing}
          suppliers={suppliers}
          canManage={canManage}
          onClose={() => setEditing(null)}
          onSaved={(s) => {
            setEditing(null);
            setNotice(`Saved changes to ${s.name}.${s.warning ? ` ${s.warning}` : ""}`);
          }}
        />
      )}
      {removing && (
        <RemoveModal
          product={removing}
          line={lineByProduct.get(removing.id) ?? null}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            setNotice(`${removing.name} is off the stock list. Past orders still show it.`);
            setRemoving(null);
          }}
        />
      )}
    </div>
  );
}

function RemoveModal({ product, line, onClose, onRemoved }: { product: StockProduct; line: StockItem | null; onClose: () => void; onRemoved: () => void }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function confirm() {
    setSaving(true);
    setError(null);
    const res = await archiveStockProduct(product.id);
    setSaving(false);
    if (!res.success) return setError(res.error);
    router.refresh();
    onRemoved();
  }
  return (
    <Modal open onClose={saving ? () => {} : onClose} title={`Remove ${product.name} from the stock list?`}>
      <div className="flex flex-col gap-4 text-sm text-charcoal">
        <p>It won’t come up when adding to the order list. Past orders keep it, and you can restore it later.</p>
        {line && (
          <p className="rounded-xl border border-status-attention/40 bg-status-attentionBg p-3">
            {amountLabel(line.quantity, line.unit)} {line.quantity === 1 ? "is" : "are"} on today’s order list. That line stays until it’s ordered or removed from the order list.
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 border-t border-charcoal/10 pt-4">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="btn-danger" onClick={confirm} disabled={saving}>
            {saving ? "Removing…" : "Remove from stock list"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
