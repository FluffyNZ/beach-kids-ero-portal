"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { CloseIcon, PlusIcon, TrashIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { addProductToOrderList, removeStockItem, setOrderLineQuantity, updateStockItemQuantity } from "@/lib/actions/stock-orders";
import { amountLabel, formatQuantity, packDetail, soldAsLabel, unitWord } from "@/lib/stock/format";
import { searchProducts } from "@/lib/stock/search";
import type { StockItem, StockProduct, StockSupplier } from "@/lib/stock/types";
import { StockNav } from "./stock-nav";
import { ProductForm, type ProductSaved } from "./product-form";
import { ProductThumb } from "./product-thumb";
import { estimate, estimateLabel, formatNzd, priceLabel } from "@/lib/stock/price";
import { GST_LABEL } from "@/lib/stock/types";

type Notice = { text: string; undo?: { productId: string; quantity: number } } | null;

/**
 * The shared order list (the default Stock Orders screen). "+ Add to order
 * list" goes straight to "What do you need?"; items are grouped by supplier,
 * and each supplier's group has its own Prepare order. Adding never sends an
 * order.
 */
export function OrderList({
  suppliers,
  products,
  items,
  stockListReady,
  canManage,
  loadError,
}: {
  suppliers: StockSupplier[];
  products: StockProduct[];
  items: StockItem[];
  stockListReady: boolean;
  canManage: boolean;
  loadError: string | null;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [creating, setCreating] = useState<{ name: string } | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [pendingSelect, setPendingSelect] = useState<string | null>(null);

  const lineByProduct = useMemo(() => new Map(items.filter((i) => i.productId).map((i) => [i.productId!, i])), [items]);
  const groups = useMemo(() => {
    const bySupplier = new Map<string, StockItem[]>();
    items.forEach((i) => bySupplier.set(i.supplierId, [...(bySupplier.get(i.supplierId) ?? []), i]));
    return suppliers
      .filter((s) => bySupplier.has(s.id))
      .map((s) => ({ supplier: s, lines: bySupplier.get(s.id)!.sort((a, b) => a.itemName.localeCompare(b.itemName, "en-NZ", { sensitivity: "base" })) }));
  }, [items, suppliers]);
  const total = items.length;

  async function undoRemove(u: { productId: string; quantity: number }) {
    const res = await addProductToOrderList(u.productId, u.quantity);
    setNotice({ text: res.success ? "Put back on the order list." : res.error });
    if (res.success) router.refresh();
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 pb-24 sm:pb-6">
      <PageHeader title="Stock Orders" description="One shared order list for Beach Kids. Adding an item never sends an order." />
      <StockNav />

      {!stockListReady && (
        <div role="alert" className="card px-4 py-3 text-sm text-charcoal">
          <p className="font-medium">The stock list needs a database update before items can be added here.</p>
          <p className="mt-1 text-charcoal/70">Run migration 0079 (supabase/migrations/0079_stock_list.sql) in Supabase, then refresh. Supplier lists still work.</p>
        </div>
      )}
      {loadError && (
        <p role="alert" className="rounded-xl bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          {loadError}
        </p>
      )}

      {adding ? (
        <AddPanel
          key={pendingSelect ?? "search"}
          products={products}
          lineByProduct={lineByProduct}
          initialSelectId={pendingSelect}
          onClose={() => {
            setAdding(false);
            setPendingSelect(null);
          }}
          onCreate={(name) => setCreating({ name })}
          onMessage={(text) => setNotice({ text })}
        />
      ) : (
        <button
          type="button"
          className="btn-primary h-12 w-full justify-center text-base sm:h-11 sm:w-auto sm:self-start"
          onClick={() => setAdding(true)}
          disabled={!stockListReady}
          data-add-to-list
        >
          <PlusIcon className="h-5 w-5" />
          Add to order list
        </button>
      )}

      {notice && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-lilac-200 bg-lilac-50 px-4 py-3 text-sm text-charcoal" data-notice>
          <p className="min-w-0 flex-1">{notice.text}</p>
          <div className="flex items-center gap-3">
            {notice.undo && (
              <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => undoRemove(notice.undo!)}>
                Undo
              </button>
            )}
            <button type="button" className="text-charcoal/70 hover:text-charcoal" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-charcoal">
          On the order list {total > 0 && <span className="font-normal text-charcoal/60">· {total} item{total === 1 ? "" : "s"}</span>}
        </h2>
      </div>

      {groups.length === 0 ? (
        <div className="card">
          <EmptyState title="Nothing on the order list" description="Tap + Add to order list when something’s running low." />
        </div>
      ) : (
        groups.map(({ supplier, lines }) => (
          <section key={supplier.id} aria-labelledby={`grp-${supplier.id}`} className="card overflow-hidden" data-group={supplier.name}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-charcoal/10 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <h3 id={`grp-${supplier.id}`} className="text-base font-semibold text-charcoal">
                  {supplier.name} <span className="font-normal text-charcoal/60">· {lines.length}</span>
                </h3>
                <GroupEstimate lines={lines} />
              </div>
              <Link href={`/stock-orders/${supplier.id}#prepare`} className="btn-secondary px-3 py-1.5 text-sm" data-prepare={supplier.name}>
                Prepare order
              </Link>
            </div>
            <ul className="divide-y divide-charcoal/10">
              {lines.map((line) => (
                <OrderLine
                  key={line.id}
                  line={line}
                  onRemoved={(text, undo) => setNotice({ text, undo })}
                  onError={(text) => setNotice({ text })}
                />
              ))}
            </ul>
          </section>
        ))
      )}

      <p className="text-sm text-charcoal/60">
        Marking an order as placed (in Prepare order) moves only that supplier’s items into its history. Everything else stays here.
      </p>

      {creating && (
        <ProductForm
          open
          addToOrder
          initialName={creating.name}
          suppliers={suppliers}
          canManage={canManage}
          onClose={() => setCreating(null)}
          onUseExisting={(id) => {
            setCreating(null);
            setPendingSelect(id);
            setAdding(true);
          }}
          onSaved={(saved: ProductSaved) => {
            setCreating(null);
            if (saved.kind === "added") {
              setNotice({ text: `Saved ${saved.name} to the stock list and added ${amountLabel(saved.quantity, saved.unit)} to the order list.${saved.warning ? ` ${saved.warning}` : ""}` });
            }
          }}
        />
      )}
    </div>
  );
}

/** "What do you need?" — search the stock list, choose, set how many, Add. */
function AddPanel({
  products,
  lineByProduct,
  initialSelectId,
  onClose,
  onCreate,
  onMessage,
}: {
  products: StockProduct[];
  lineByProduct: Map<string, StockItem>;
  initialSelectId: string | null;
  onClose: () => void;
  onCreate: (name: string) => void;
  onMessage: (text: string) => void;
}) {
  const uid = useId();
  const router = useRouter();
  const searchRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [selected, setSelected] = useState<StockProduct | null>(() => products.find((p) => p.id === initialSelectId) ?? null);
  const [qtyText, setQtyText] = useState("1");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const results = useMemo(() => searchProducts(products, query), [products, query]);
  const existing = selected ? lineByProduct.get(selected.id) ?? null : null;

  useEffect(() => {
    if (selected) choose(selected);
    else searchRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function choose(p: StockProduct) {
    setSelected(p);
    setError(null);
    const line = lineByProduct.get(p.id);
    setQtyText(line ? formatQuantity(line.quantity) : "1");
    setTimeout(() => {
      qtyRef.current?.focus();
      qtyRef.current?.select();
    }, 0);
  }

  function reset() {
    setSelected(null);
    setQuery("");
    setActive(0);
    setQtyText("1");
    setTimeout(() => searchRef.current?.focus(), 0);
  }

  async function add(e?: React.FormEvent) {
    e?.preventDefault();
    if (!selected || saving) return;
    const q = Number(qtyText);
    if (!Number.isFinite(q) || q < 1 || q > 9999) {
      setError("Enter a quantity from 1 to 9,999.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (existing) {
        const res = await setOrderLineQuantity(existing.id, q);
        if (!res.success) return setError(res.error);
        onMessage(`${selected.name} is now ${amountLabel(q, selected.orderUnit)} on the list.`);
      } else {
        const res = await addProductToOrderList(selected.id, q);
        if (!res.success) return setError(res.error);
        onMessage(
          res.combined
            ? `${selected.name} was already on the list — now ${amountLabel(res.quantity, selected.orderUnit)}.`
            : `Added ${amountLabel(q, selected.orderUnit)} of ${selected.name} (${selected.supplierName}).`
        );
      }
      router.refresh();
      reset();
    } catch {
      setError("That couldn’t be saved. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    const createIndex = results.length; // the "Create …" option comes last
    const max = query.trim() ? createIndex : results.length - 1;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(max, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (results[active]) choose(results[active]);
      else if (query.trim()) onCreate(query.trim());
    } else if (e.key === "Escape") {
      if (query) setQuery("");
      else onClose();
    }
  }

  const listId = `${uid}-results`;
  const optionId = (i: number) => `${uid}-opt-${i}`;

  return (
    <section aria-label="Add to order list" className="card overflow-hidden border-lilac-200 shadow-cardHover" data-add-panel>
      <div className="flex items-center justify-between gap-2 border-b border-charcoal/10 px-4 py-2.5 sm:px-5">
        <h2 className="text-base font-semibold text-charcoal">Add to order list</h2>
        <button type="button" className="rounded-lg p-2 text-charcoal/60 hover:bg-charcoal/5 hover:text-charcoal" onClick={onClose} aria-label="Done adding">
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>

      {!selected ? (
        <div className="px-4 py-4 sm:px-5">
          <label htmlFor={`${uid}-need`} className="mb-1.5 block text-sm font-medium text-charcoal">
            What do you need?
          </label>
          <input
            ref={searchRef}
            id={`${uid}-need`}
            name="what_do_you_need"
            type="search"
            role="combobox"
            aria-expanded={query.trim().length > 0}
            aria-controls={listId}
            aria-activedescendant={query.trim() ? optionId(active) : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            enterKeyHint="search"
            className="input h-12 text-base"
            placeholder="Start typing, e.g. gloves"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onSearchKey}
            data-need-search
          />
          {query.trim() && (
            <ul id={listId} role="listbox" aria-label="Matching stock items" className="mt-2 overflow-hidden rounded-xl border border-charcoal/10" data-results>
              {results.map((p, i) => {
                const line = lineByProduct.get(p.id);
                return (
                  <li key={p.id} id={optionId(i)} role="option" aria-selected={i === active}>
                    <button
                      type="button"
                      onClick={() => choose(p)}
                      onMouseEnter={() => setActive(i)}
                      className={cn("flex w-full items-center gap-3 border-b border-charcoal/5 px-3 py-2.5 text-left", i === active ? "bg-lilac-50" : "hover:bg-lilac-50/60")}
                      data-result={`${p.name} · ${soldAsLabel(p.orderUnit, p.packQuantity, p.packItem)} · ${p.supplierName}`}
                    >
                      <ProductThumb src={p.photoUrl} size="sm" />
                      <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                      <span className="text-base font-medium text-charcoal">
                        {p.name} <span className="font-normal text-charcoal/60">· {soldAsLabel(p.orderUnit, p.packQuantity, p.packItem)} · {p.supplierName}</span>
                      </span>
                      {(p.supplierProductName || p.productCode) && (
                        <span className="text-xs text-charcoal/60">{[p.supplierProductName, p.productCode ? `Code ${p.productCode}` : null].filter(Boolean).join(" · ")}</span>
                      )}
                      <span className={cn("text-xs", p.priceNzd === null || p.priceNzd === undefined ? "text-charcoal/50" : "text-charcoal/80")} data-result-price>
                        {priceLabel(p.priceNzd, p.orderUnit)}
                      </span>
                      {line && <span className="text-xs font-medium text-status-attention">Already on list: {amountLabel(line.quantity, line.unit)}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
              <li id={optionId(results.length)} role="option" aria-selected={active === results.length}>
                <button
                  type="button"
                  onClick={() => onCreate(query.trim())}
                  onMouseEnter={() => setActive(results.length)}
                  className={cn("flex w-full items-center gap-2 px-3.5 py-3 text-left text-sm font-medium text-lilac-700", active === results.length ? "bg-lilac-50" : "hover:bg-lilac-50/60")}
                  data-create
                >
                  <PlusIcon className="h-4 w-4" />
                  {results.length === 0 ? `Create “${query.trim()}” and add to order` : `Not here? Create “${query.trim()}” and add to order`}
                </button>
              </li>
            </ul>
          )}
          {!query.trim() && products.length === 0 && (
            <p className="mt-2 text-sm text-charcoal/70">The stock list is empty. Type what you need and you can save it as you add it.</p>
          )}
        </div>
      ) : (
        <form onSubmit={add} className="flex flex-col gap-3 px-4 py-4 sm:px-5" data-qty-form>
          <div className="flex items-start justify-between gap-3">
            <ProductThumb src={selected.photoUrl} size="md" alt={selected.photoUrl ? `Photo of ${selected.name}` : ""} />
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold text-charcoal" data-selected>
                {selected.name} <span className="font-normal text-charcoal/60">· {soldAsLabel(selected.orderUnit, selected.packQuantity, selected.packItem)} · {selected.supplierName}</span>
              </p>
              {(selected.supplierProductName || selected.productCode) && (
                <p className="text-xs text-charcoal/60">{[selected.supplierProductName, selected.productCode ? `Code ${selected.productCode}` : null].filter(Boolean).join(" · ")}</p>
              )}
              <p className="text-sm text-charcoal/80" data-selected-price>
                {selected.priceNzd === null || selected.priceNzd === undefined ? "Price not set" : `${priceLabel(selected.priceNzd, selected.orderUnit)} · ${GST_LABEL[selected.priceGst ?? "unknown"]}`}
              </p>
              {existing && (
                <p className="mt-1 text-sm font-medium text-status-attention" data-already>
                  Already on list: {amountLabel(existing.quantity, existing.unit)}. Change the amount below to adjust that line.
                </p>
              )}
            </div>
            <button type="button" className="shrink-0 text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={reset}>
              Change
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={`${uid}-qty`} className="sr-only">
              How many
            </label>
            <button type="button" className="btn-secondary h-12 w-12 p-0 text-xl" aria-label="One fewer" onClick={() => setQtyText(String(Math.max(1, (Number(qtyText) || 1) - 1)))}>
              −
            </button>
            <input
              ref={qtyRef}
              id={`${uid}-qty`}
              name="quantity"
              inputMode="numeric"
              enterKeyHint="done"
              className="input h-12 w-20 text-center text-lg"
              value={qtyText}
              onChange={(e) => setQtyText(e.target.value.replace(/[^\d.]/g, ""))}
              data-qty
            />
            <button type="button" className="btn-secondary h-12 w-12 p-0 text-xl" aria-label="One more" onClick={() => setQtyText(String(Math.min(9999, (Number(qtyText) || 0) + 1)))}>
              +
            </button>
            <span className="text-base text-charcoal/70" data-unit-label>
              {unitWord(Number(qtyText) || 1, selected.orderUnit)}
            </span>
          </div>
          <p className="text-sm text-charcoal/80" data-estimate>
            {selected.priceNzd === null || selected.priceNzd === undefined
              ? "No price set — it can still be ordered."
              : `Estimated ${formatNzd((Number(qtyText) || 0) * selected.priceNzd)} ${GST_LABEL[selected.priceGst ?? "unknown"]}`}
          </p>
          {error && (
            <p role="alert" className="rounded-xl bg-status-actionBg px-3.5 py-2.5 text-sm text-charcoal">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button type="submit" className="btn-primary h-12 flex-1 justify-center text-base sm:flex-none" disabled={saving} data-add>
              {saving ? "Saving…" : existing ? `Update to ${amountLabel(Number(qtyText) || 1, selected.orderUnit)}` : `Add ${amountLabel(Number(qtyText) || 1, selected.orderUnit)}`}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/** One line: name, amount, − / + and remove (from today's list only). */
function OrderLine({
  line,
  onRemoved,
  onError,
}: {
  line: StockItem;
  onRemoved: (text: string, undo?: { productId: string; quantity: number }) => void;
  onError: (text: string) => void;
}) {
  const router = useRouter();
  const [qty, setQty] = useState(line.quantity);
  const [saving, setSaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!timer.current && !saving) setQty(line.quantity);
  }, [line.quantity]); // eslint-disable-line react-hooks/exhaustive-deps

  function change(next: number) {
    const q = Math.max(1, Math.min(9999, Math.round(next * 100) / 100));
    setQty(q);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      timer.current = null;
      setSaving(true);
      try {
        const res = await updateStockItemQuantity(line.id, q);
        if (!res.success) {
          setQty(line.quantity);
          onError(res.error);
        } else router.refresh();
      } finally {
        setSaving(false);
      }
    }, 500);
  }

  async function remove() {
    const res = await removeStockItem(line.id);
    if (!res.success) return onError(res.error);
    router.refresh();
    onRemoved(
      line.productId
        ? `Removed ${line.itemName} from the order list. It’s still on the stock list.`
        : `Removed ${line.itemName} from the order list.`,
      line.productId ? { productId: line.productId, quantity: line.quantity } : undefined
    );
  }

  return (
    <li className="flex items-center gap-3 px-4 py-3 sm:px-5" data-line={line.itemName}>
      <ProductThumb src={line.photoUrl} size="sm" className="hidden min-[380px]:flex" />
      <div className="min-w-0 flex-1">
        <p className="break-words text-base font-medium text-charcoal">{line.itemName}</p>
        <p className="text-sm text-charcoal/70" data-amount>
          {amountLabel(qty, line.unit)}
          {line.packQuantity ? <span className="text-charcoal/60"> · {packDetail(line.packQuantity, line.packItem)} per {unitWord(1, line.unit)}</span> : null}
          {line.productCode && <span className="text-charcoal/50"> · Code {line.productCode}</span>}
          {saving && <span className="text-charcoal/50"> · Saving…</span>}
        </p>
        <p className={cn("text-xs", line.unitPriceNzd === null || line.unitPriceNzd === undefined ? "font-medium text-status-attention" : "text-charcoal/60")} data-line-price>
          {line.unitPriceNzd === null || line.unitPriceNzd === undefined ? "Price not set" : `${formatNzd(qty * line.unitPriceNzd)} (${priceLabel(line.unitPriceNzd, line.unit)})`}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button type="button" className="btn-secondary h-11 w-11 p-0 text-lg" aria-label={`One fewer ${line.itemName}`} onClick={() => change(qty - 1)} disabled={qty <= 1}>
          −
        </button>
        <span className="w-8 text-center text-base font-semibold tabular-nums text-charcoal" aria-live="polite">
          {formatQuantity(qty)}
        </span>
        <button type="button" className="btn-secondary h-11 w-11 p-0 text-lg" aria-label={`One more ${line.itemName}`} onClick={() => change(qty + 1)}>
          +
        </button>
        <button
          type="button"
          className="ml-1 rounded-lg p-2.5 text-charcoal/50 hover:bg-status-actionBg hover:text-status-action"
          aria-label={`Remove ${line.itemName} from today’s list`}
          onClick={remove}
          data-remove
        >
          <TrashIcon className="h-5 w-5" />
        </button>
      </div>
    </li>
  );
}

/** "Estimated $49.00 incl. GST · 1 item not priced" for one supplier's lines. */
function GroupEstimate({ lines }: { lines: StockItem[] }) {
  const e = estimate(lines.map((l) => ({ quantity: l.quantity, price: l.unitPriceNzd, gst: l.unitPriceGst })));
  const label = estimateLabel(e);
  if (!label) return null;
  return (
    <p className={cn("text-sm", e.unpriced ? "text-status-attention" : "text-charcoal/70")} data-estimate-group>
      {label}
    </p>
  );
}
