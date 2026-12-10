"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addStocktakeToOrderList, discardStocktake, finishStocktake, type OrderAddInput, type OrderAddOutcome } from "@/lib/actions/stocktake";
import type { CurrentProductInfo, StocktakeSummary } from "@/lib/data/stocktake";
import { MANUAL_REASON, countLabel, suggestOrder, summariseCount, type ProductCount, type StocktakeAddition, type StocktakeLine } from "@/lib/stock/stocktake";
import { amountLabel, formatQuantity } from "@/lib/stock/format";
import { cn } from "@/lib/utils";
import { Notice, nzDate, nzDateTime } from "./shared";

type Props = {
  stocktake: StocktakeSummary;
  lines: StocktakeLine[];
  additions: StocktakeAddition[];
  current: Record<string, CurrentProductInfo>;
  canManage: boolean;
};

/** Review (before finishing) and the dated record (after). */
export function StocktakeReview({ stocktake, lines, additions, current, canManage }: Props) {
  const products = useMemo(() => summariseCount(lines), [lines]);
  const below = products.filter((p) => p.belowTarget);
  const counted = products.filter((p) => p.counted.length > 0);
  const skipped = lines.filter((l) => l.inWalk && l.quantity === null);
  const inProgress = stocktake.status === "in_progress";

  return (
    <div className="flex flex-col gap-4" data-review-page={stocktake.status}>
      <section className="card flex flex-col gap-1 px-4 py-4 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold text-charcoal">{inProgress ? "Review the count" : `Stocktake — ${nzDate(stocktake.completedAt ?? stocktake.startedAt)}`}</h2>
          {stocktake.status === "discarded" && <span className="rounded-full bg-charcoal/10 px-2 py-0.5 text-xs font-medium text-charcoal/70">Discarded</span>}
          {stocktake.status === "completed" && <span className="rounded-full bg-status-readyBg px-2 py-0.5 text-xs font-medium text-status-ready">Finished</span>}
        </div>
        <p className="text-sm text-charcoal/70">
          {stocktake.scope === "all" ? "All locations" : `Quick count: ${stocktake.locationNames.join(", ")}`} · started {nzDateTime(stocktake.startedAt)}
          {stocktake.startedByName ? ` by ${stocktake.startedByName}` : ""}
          {stocktake.completedAt && ` · ${stocktake.status === "discarded" ? "discarded" : "finished"} ${nzDateTime(stocktake.completedAt)}${stocktake.completedByName ? ` by ${stocktake.completedByName}` : ""}`}
        </p>
        {stocktake.note && <p className="mt-1 text-sm text-charcoal">Note: {stocktake.note}</p>}
        <p className="mt-1 text-sm text-charcoal" data-review-counts>
          <span className="font-semibold">{stocktake.counted}</span> counted · <span className={cn("font-semibold", skipped.length > 0 && "text-status-action")}>{skipped.length}</span> not counted · {below.length} below target
        </p>
      </section>

      {inProgress && <FinishPanel stocktake={stocktake} skippedCount={skipped.length} canManage={canManage} />}

      {stocktake.status === "completed" && <OrderSection stocktake={stocktake} products={products} additions={additions} current={current} />}

      {below.length > 0 && (
        <section className="card overflow-hidden" aria-labelledby="rv-below" data-below-target>
          <h3 id="rv-below" className="border-b border-charcoal/10 px-4 py-3 text-base font-semibold text-charcoal sm:px-5">
            Below target <span className="font-normal text-charcoal/60">· counted everywhere it&apos;s kept</span>
          </h3>
          <ul className="divide-y divide-charcoal/10">
            {below.map((p) => (
              <li key={p.productId ?? p.productName} className="flex flex-wrap justify-between gap-2 px-4 py-2.5 sm:px-5" data-below={p.productName}>
                <span className="font-medium text-charcoal">{p.productName}</span>
                <span className="text-sm text-charcoal">
                  {countLabel(p.total!, p.countUnit)} of {countLabel(p.targetQuantity!, p.countUnit)} — {countLabel(p.shortage!, p.countUnit)} short
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card overflow-hidden" aria-labelledby="rv-counted" data-counted-section>
        <h3 id="rv-counted" className="border-b border-charcoal/10 px-4 py-3 text-base font-semibold text-charcoal sm:px-5">
          Counted <span className="font-normal text-charcoal/60">· {counted.length} item{counted.length === 1 ? "" : "s"}</span>
        </h3>
        {counted.length === 0 ? (
          <p className="px-4 py-3 text-sm text-charcoal/70 sm:px-5">Nothing counted yet.</p>
        ) : (
          <ul className="divide-y divide-charcoal/10">
            {counted.map((p) => (
              <CountedRow key={p.productId ?? p.productName} p={p} />
            ))}
          </ul>
        )}
      </section>

      <section className="card overflow-hidden" aria-labelledby="rv-skipped" data-skipped-section>
        <h3 id="rv-skipped" className="border-b border-charcoal/10 px-4 py-3 text-base font-semibold text-charcoal sm:px-5">
          Not counted <span className="font-normal text-charcoal/60">· {skipped.length}</span>
        </h3>
        {skipped.length === 0 ? (
          <p className="px-4 py-3 text-sm text-charcoal/70 sm:px-5">Everything on the walk was counted.</p>
        ) : (
          <ul className="divide-y divide-charcoal/10">
            {skipped.map((l) => (
              <li key={l.id} className="flex flex-wrap justify-between gap-2 px-4 py-2.5 text-sm sm:px-5" data-skipped={`${l.productName} @ ${l.locationName}`}>
                <span className="font-medium text-charcoal">{l.productName}</span>
                <span className="text-charcoal/70">{l.locationName} — not counted</span>
              </li>
            ))}
          </ul>
        )}
        {inProgress && skipped.length > 0 && (
          <p className="border-t border-charcoal/10 px-4 py-3 text-sm sm:px-5">
            <Link href={`/stock-orders/stocktake/${stocktake.id}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              ← Back to the walk to count these
            </Link>
          </p>
        )}
      </section>

      {stocktake.status !== "in_progress" && additions.length > 0 && (
        <section className="card overflow-hidden" aria-labelledby="rv-added" data-additions>
          <h3 id="rv-added" className="border-b border-charcoal/10 px-4 py-3 text-base font-semibold text-charcoal sm:px-5">
            Added to the order list from this count
          </h3>
          <ul className="divide-y divide-charcoal/10">
            {additions.map((a) => (
              <li key={`${a.productId}-${a.createdAt}`} className="px-4 py-2.5 text-sm sm:px-5" data-addition={a.productName}>
                <p className="font-medium text-charcoal">
                  {a.productName}: +{amountLabel(a.quantityAdded, a.orderUnit)}
                </p>
                <p className="text-charcoal/70">
                  Order list went from {formatQuantity(a.onListBefore)} to {amountLabel(a.lineQuantityAfter, a.orderUnit)} · {nzDateTime(a.createdAt)}
                  {a.createdByName ? ` by ${a.createdByName}` : ""}
                  {a.suggestedQuantity === null ? " · entered by hand" : ""}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function CountedRow({ p }: { p: ProductCount }) {
  return (
    <li className="px-4 py-2.5 sm:px-5" data-counted-item={p.productName}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium text-charcoal">{p.productName}</span>
        {p.fullyCounted ? (
          <span className="text-sm text-charcoal" data-centre-total>
            Centre total {countLabel(p.total!, p.countUnit)}
            {p.targetQuantity !== null && <span className={p.belowTarget ? "text-status-action" : "text-charcoal/60"}> · target {formatQuantity(p.targetQuantity)}</span>}
          </span>
        ) : (
          <span className="text-sm text-status-attention" data-no-centre-total>
            No centre total — not counted everywhere
          </span>
        )}
      </div>
      <p className="mt-0.5 text-xs text-charcoal/70">
        {p.lines
          .map((l) => `${l.locationName}: ${!l.inWalk ? "not in this walk" : l.quantity === null ? "not counted" : countLabel(l.quantity, l.countUnit)}`)
          .join(" · ")}
      </p>
    </li>
  );
}

function FinishPanel({ stocktake, skippedCount, canManage }: { stocktake: StocktakeSummary; skippedCount: number; canManage: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  return (
    <section className="card flex flex-col gap-3 px-4 py-4 sm:px-5" data-finish>
      <h3 className="text-base font-semibold text-charcoal">Finish this stocktake</h3>
      {skippedCount > 0 ? (
        <Notice tone="attention">
          {skippedCount} line{skippedCount === 1 ? " hasn't" : "s haven't"} been counted. You can still finish — {skippedCount === 1 ? "it" : "they"}&apos;ll be recorded as not counted (not as zero), and those items won&apos;t get a centre total.
        </Notice>
      ) : (
        <p className="text-sm text-charcoal/80">Everything on the walk has been counted.</p>
      )}
      <div>
        <label className="label" htmlFor="st-note">
          Note (optional)
        </label>
        <input id="st-note" className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Room A cupboard locked — counted next week" />
      </div>
      <p className="text-xs text-charcoal/60">Finishing saves the count to history. It doesn&apos;t place or email any order — next you choose what to add to the order list.</p>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary min-h-[48px] px-5"
          disabled={pending || stocktake.counted === 0}
          onClick={() =>
            start(async () => {
              setError(null);
              const res = await finishStocktake(stocktake.id, note);
              if (!res.success) return setError(res.error);
              router.push(`/stock-orders/stocktake/${stocktake.id}`);
              router.refresh();
            })
          }
          data-finish-button
        >
          {pending ? "Finishing…" : skippedCount ? "Finish with uncounted items" : "Finish stocktake"}
        </button>
        <Link href={`/stock-orders/stocktake/${stocktake.id}`} className="btn-secondary min-h-[48px]">
          Keep counting
        </Link>
        {canManage &&
          (confirmDiscard ? (
            <button
              type="button"
              className="btn-secondary min-h-[48px] border-status-action/40 text-status-action"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await discardStocktake(stocktake.id);
                  if (!res.success) return setError(res.error);
                  router.push("/stock-orders/stocktake");
                  router.refresh();
                })
              }
              data-discard-confirm
            >
              Discard this count
            </button>
          ) : (
            <button type="button" className="btn-ghost min-h-[48px]" onClick={() => setConfirmDiscard(true)} data-discard>
              Discard…
            </button>
          ))}
      </div>
      {stocktake.counted === 0 && <p className="text-sm text-charcoal/70">Count at least one item to finish.</p>}
    </section>
  );
}

type OrderRow = {
  p: ProductCount;
  productId: string;
  info: CurrentProductInfo | undefined;
  suggestion: ReturnType<typeof suggestOrder>;
  added: StocktakeAddition | undefined;
  blocked: string | null;
};

function OrderSection({ stocktake, products, additions, current }: { stocktake: StocktakeSummary; products: ProductCount[]; additions: StocktakeAddition[]; current: Record<string, CurrentProductInfo> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [results, setResults] = useState<OrderAddOutcome[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rows: OrderRow[] = products
    .filter((p) => p.productId && p.counted.length > 0)
    .map((p) => {
      const info = current[p.productId!];
      const suggestion = suggestOrder(p, info?.onList ?? 0, info?.orderUnit ?? null);
      return {
        p,
        productId: p.productId!,
        info,
        suggestion,
        added: additions.find((a) => a.productId === p.productId),
        blocked: !info ? "No longer on the stock list." : info.archived ? "No longer on the stock list." : info.supplierArchived ? "Its supplier is archived." : null,
      };
    })
    .filter((r) => r.suggestion.kind !== "enough" || r.added);

  const initialQty = (r: OrderRow) => (r.suggestion.kind === "suggested" && r.suggestion.extra > 0 ? formatQuantity(r.suggestion.extra) : "");
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.productId, initialQty(r)])));
  const [selected, setSelected] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(rows.map((r) => [r.productId, !r.added && !r.blocked && r.suggestion.kind === "suggested" && r.suggestion.extra > 0]))
  );

  // After the order list or this count's additions change (e.g. after adding,
  // or someone else changed the list), start again from fresh suggestions.
  const signature = rows.map((r) => `${r.productId}:${r.info?.onList ?? 0}:${r.added ? 1 : 0}`).join("|");
  useEffect(() => {
    setQty(Object.fromEntries(rows.map((r) => [r.productId, initialQty(r)])));
    setSelected(Object.fromEntries(rows.map((r) => [r.productId, !r.added && !r.blocked && r.suggestion.kind === "suggested" && r.suggestion.extra > 0])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const selectable = (r: OrderRow) => !r.added && !r.blocked;
  const chosen = rows.filter((r) => selectable(r) && selected[r.productId]);
  const invalid = chosen.filter((r) => {
    const n = Number((qty[r.productId] ?? "").replace(",", "."));
    return !Number.isFinite(n) || n <= 0 || n > 9999;
  });

  const add = () =>
    start(async () => {
      setError(null);
      const items: OrderAddInput[] = chosen.map((r) => ({
        productId: r.productId,
        quantity: Number((qty[r.productId] ?? "").replace(",", ".")),
        expectedOnList: r.info?.onList ?? 0,
        onHand: r.p.total,
        target: r.p.targetQuantity,
        suggested: r.suggestion.kind === "suggested" ? r.suggestion.extra : null,
      }));
      const res = await addStocktakeToOrderList(stocktake.id, items);
      if (!res.success) return setError(res.error);
      setResults(res.outcomes);
      router.refresh();
    });

  return (
    <section className="card overflow-hidden" aria-labelledby="rv-order" data-order-section>
      <div className="border-b border-charcoal/10 px-4 py-3 sm:px-5">
        <h3 id="rv-order" className="text-base font-semibold text-charcoal">
          Add to the order list
        </h3>
        <p className="mt-0.5 text-sm text-charcoal/70">Choose what to add and how many. This only updates the draft order list — nothing is ordered or emailed.</p>
      </div>

      {results && (
        <div className="border-b border-charcoal/10 px-4 py-3 sm:px-5" data-add-results>
          <Notice tone={results.every((r) => r.status === "added" || r.status === "already_added") ? "ok" : "attention"} onDismiss={() => setResults(null)}>
            <ul className="flex flex-col gap-1">
              {results.map((r) => (
                <li key={r.productId} data-result={r.status}>
                  {r.message}
                </li>
              ))}
            </ul>
            <Link href="/stock-orders" className="mt-2 inline-block font-medium text-lilac-700 underline-offset-4 hover:underline" data-order-list-link>
              Open the order list →
            </Link>
          </Notice>
        </div>
      )}

      {rows.length === 0 ? (
        <p className="px-4 py-3 text-sm text-charcoal/70 sm:px-5" data-nothing-to-order>
          Nothing in this count is below target.{" "}
          <Link href="/stock-orders" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
            Open the order list
          </Link>
        </p>
      ) : (
        <ul className="divide-y divide-charcoal/10">
          {rows.map((r) => {
            const unit = r.info?.orderUnit ?? r.p.orderUnit ?? "";
            const s = r.suggestion;
            const id = `oq-${r.productId.slice(0, 8)}`;
            return (
              <li key={r.productId} className={cn("px-4 py-3 sm:px-5", r.added || r.blocked ? "bg-canvas/60" : "")} data-order-row={r.p.productName} data-order-kind={r.added ? "added" : s.kind === "suggested" ? (s.extra === 0 ? "on_list" : "suggested") : s.kind}>
                <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                  <input
                    type="checkbox"
                    className="mt-1 h-5 w-5 shrink-0"
                    aria-label={`Add ${r.p.productName}`}
                    checked={selectable(r) && Boolean(selected[r.productId])}
                    disabled={!selectable(r) || pending}
                    onChange={(e) => setSelected((x) => ({ ...x, [r.productId]: e.target.checked }))}
                    data-select
                  />
                  <div className="min-w-0 flex-1 basis-52">
                    <p className="font-medium text-charcoal">
                      {r.p.productName} <span className="font-normal text-charcoal/60">· {r.p.supplierName}</span>
                    </p>
                    <p className="text-sm text-charcoal/80">
                      {r.p.fullyCounted ? `On hand ${countLabel(r.p.total!, r.p.countUnit)}` : "Partly counted"}
                      {r.p.targetQuantity !== null && ` · target ${countLabel(r.p.targetQuantity, r.p.countUnit)}`}
                      {s.kind === "suggested" && r.p.conversion && ` · ${countLabel(r.p.conversion, r.p.countUnit)} per ${unit} → needs ${amountLabel(s.needed, unit)}`}
                    </p>
                    {s.kind === "manual" && !r.added && <p className="text-sm text-status-attention">{MANUAL_REASON[s.reason]}</p>}
                    {r.info && r.info.onList > 0 && !r.added && (
                      <p className="text-sm text-charcoal/80">
                        Already on order list: {amountLabel(r.info.onList, unit)}
                        {s.kind === "suggested" && s.extra > 0 && ` — adding ${amountLabel(s.extra, unit)} more`}
                      </p>
                    )}
                    {s.kind === "suggested" && s.extra === 0 && !r.added && (
                      <p className="text-sm font-medium text-status-ready" data-already-on-list>
                        Already on order list
                      </p>
                    )}
                    {r.info?.lastOrdered && (
                      <p className="text-xs text-charcoal/60">
                        Last ordered {nzDate(`${r.info.lastOrdered.placedOn}T12:00:00Z`)}: {amountLabel(r.info.lastOrdered.quantity, r.info.lastOrdered.unit)} (deliveries aren&apos;t tracked, so this isn&apos;t subtracted)
                      </p>
                    )}
                    {r.added && (
                      <p className="text-sm font-medium text-status-ready" data-added>
                        Added {amountLabel(r.added.quantityAdded, r.added.orderUnit)} from this count — order list then had {amountLabel(r.added.lineQuantityAfter, r.added.orderUnit)}
                      </p>
                    )}
                    {r.blocked && <p className="text-sm text-status-action">{r.blocked}</p>}
                  </div>
                  {selectable(r) && (
                    <div className="ml-8 flex shrink-0 flex-col items-start gap-1 sm:ml-0 sm:items-end">
                      <label htmlFor={id} className="sr-only">
                        How many {unit} to add for {r.p.productName}
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          id={id}
                          className="h-11 w-16 rounded-xl border border-charcoal/20 bg-white text-center text-base font-semibold tabular-nums"
                          inputMode="decimal"
                          placeholder="–"
                          value={qty[r.productId] ?? ""}
                          onChange={(e) => {
                            setQty((x) => ({ ...x, [r.productId]: e.target.value }));
                            if (e.target.value.trim()) setSelected((x) => ({ ...x, [r.productId]: true }));
                          }}
                          data-order-qty
                        />
                        <span className="w-14 text-sm text-charcoal/80">{unit}</span>
                      </div>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {rows.some(selectable) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-charcoal/10 px-4 py-3 sm:px-5">
          <p className="text-sm text-charcoal/80">
            {chosen.length} selected
            {invalid.length > 0 && <span className="text-status-action"> · enter a quantity for {invalid.map((r) => r.p.productName).join(", ")}</span>}
          </p>
          <button type="button" className="btn-primary min-h-[48px]" disabled={pending || chosen.length === 0 || invalid.length > 0} onClick={add} data-add-selected>
            {pending ? "Adding…" : "Add selected to order list"}
          </button>
        </div>
      )}
      {error && (
        <div className="px-4 pb-3 sm:px-5">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
    </section>
  );
}
