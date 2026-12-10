"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { startStocktake } from "@/lib/actions/stocktake";
import type { StocktakeHome } from "@/lib/data/stocktake";
import { cn } from "@/lib/utils";
import { StocktakeFrame, Notice, nzDate, nzDateTime, newRequestKey } from "./shared";

type Home = Extract<StocktakeHome, { setupNeeded: false }>;

export function StocktakeHomeView({ data }: { data: Home }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [requestKey] = useState(newRequestKey);

  const begin = (locationIds: string[]) =>
    start(async () => {
      setError(null);
      const res = await startStocktake(requestKey, locationIds);
      if (!res.success) return setError(res.error);
      router.push(`/stock-orders/stocktake/${res.id}`);
    });

  const countable = data.locations.filter((l) => l.trackedCount > 0);
  const setupLink = (
    <Link href="/stock-orders/stocktake/setup" className="btn-secondary" data-setup-link>
      {data.canManage ? "Set up stocktake" : "What's counted"}
    </Link>
  );

  return (
    <StocktakeFrame description="A stocktake is what we physically counted on a particular date. The stock list is what we use; the order list is what we intend to buy." actions={setupLink}>
      {data.error && <Notice tone="error">{data.error}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      {data.inProgress ? (
        <section className="card flex flex-col gap-3 px-4 py-4 sm:px-5" data-in-progress>
          <div>
            <h2 className="text-lg font-semibold text-charcoal">Count in progress</h2>
            <p className="mt-0.5 text-sm text-charcoal/70">
              Started {nzDateTime(data.inProgress.startedAt)}
              {data.inProgress.startedByName ? ` by ${data.inProgress.startedByName}` : ""} · {data.inProgress.scope === "all" ? "All locations" : data.inProgress.locationNames.join(", ")}
            </p>
          </div>
          <Progress counted={data.inProgress.counted} total={data.inProgress.inWalk} />
          <div className="flex flex-wrap gap-2">
            <Link href={`/stock-orders/stocktake/${data.inProgress.id}`} className="btn-primary min-h-[48px] px-5 text-base" data-resume>
              Resume stocktake
            </Link>
            <Link href={`/stock-orders/stocktake/${data.inProgress.id}/review`} className="btn-secondary min-h-[48px]">
              Review and finish
            </Link>
          </div>
        </section>
      ) : data.trackedCount === 0 ? (
        <section className="card flex flex-col gap-3 px-4 py-5 sm:px-5" data-no-tracked>
          <h2 className="text-lg font-semibold text-charcoal">Choose stock items</h2>
          <p className="text-sm text-charcoal/80">
            Nothing is set up to be counted yet. Pick the items from the stock list that you count regularly, and where each one is kept.
            {data.unplacedCount > 0 && ` ${data.unplacedCount} item${data.unplacedCount === 1 ? " is" : "s are"} included but ${data.unplacedCount === 1 ? "has" : "have"} no location yet.`}
          </p>
          <div className="flex flex-wrap gap-2">
            {data.canManage ? (
              <Link href="/stock-orders/stocktake/setup" className="btn-primary" data-choose-items>
                Choose stock items
              </Link>
            ) : (
              <p className="text-sm text-charcoal/70">Ask authorised management to choose the items to count.</p>
            )}
            <Link href="/stock-orders/stock-list?add=1" className="btn-secondary" data-create-in-catalogue>
              Add a new item to the stock list
            </Link>
          </div>
        </section>
      ) : (
        <section className="card flex flex-col gap-3 px-4 py-4 sm:px-5" data-start>
          <div>
            <h2 className="text-lg font-semibold text-charcoal">Start a stocktake</h2>
            <p className="mt-0.5 text-sm text-charcoal/70">
              {data.trackedCount} item{data.trackedCount === 1 ? "" : "s"} across {countable.length} location{countable.length === 1 ? "" : "s"}.{" "}
              {data.lastCompletedAt ? `Last completed ${nzDate(data.lastCompletedAt)}.` : "No stocktake completed yet."}
            </p>
            {data.unplacedCount > 0 && (
              <p className="mt-1 text-sm text-status-action">
                {data.unplacedCount} included item{data.unplacedCount === 1 ? " has" : "s have"} no location, so {data.unplacedCount === 1 ? "it" : "they"} won&apos;t be on the walk.
              </p>
            )}
          </div>
          {!choosing ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <button type="button" className="btn-primary min-h-[48px] px-5 text-base" disabled={pending} onClick={() => begin([])} data-start-all>
                {pending ? "Starting…" : "Start stocktake — all locations"}
              </button>
              <button type="button" className="btn-secondary min-h-[48px]" disabled={pending} onClick={() => setChoosing(true)} data-start-choose>
                Quick count — choose locations
              </button>
            </div>
          ) : (
            <fieldset className="flex flex-col gap-2" data-location-picker>
              <legend className="label">Which locations are you counting?</legend>
              <div className="flex flex-wrap gap-2">
                {countable.map((l) => {
                  const on = picked.includes(l.id);
                  return (
                    <label
                      key={l.id}
                      className={cn("flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border px-4 text-sm", on ? "border-lilac-400 bg-lilac-100 font-medium" : "border-charcoal/15 bg-white")}
                    >
                      <input type="checkbox" className="h-4 w-4" checked={on} onChange={() => setPicked(on ? picked.filter((x) => x !== l.id) : [...picked, l.id])} data-pick-location={l.name} />
                      {l.name} <span className="text-charcoal/60">· {l.trackedCount}</span>
                    </label>
                  );
                })}
              </div>
              <p className="text-xs text-charcoal/60">Items also kept elsewhere won&apos;t get a centre total from a quick count.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-primary min-h-[48px]" disabled={pending || picked.length === 0} onClick={() => begin(picked)} data-start-selected>
                  {pending ? "Starting…" : `Start quick count${picked.length ? ` (${picked.length})` : ""}`}
                </button>
                <button type="button" className="btn-ghost" onClick={() => setChoosing(false)}>
                  Cancel
                </button>
              </div>
            </fieldset>
          )}
        </section>
      )}

      <section className="card overflow-hidden" aria-labelledby="st-history" data-history>
        <h2 id="st-history" className="border-b border-charcoal/10 px-4 py-3 text-base font-semibold text-charcoal sm:px-5">
          History
        </h2>
        {data.history.length === 0 ? (
          <p className="px-4 py-4 text-sm text-charcoal/70 sm:px-5">No finished counts yet.</p>
        ) : (
          <ul className="divide-y divide-charcoal/10">
            {data.history.map((h) => (
              <li key={h.id}>
                <Link href={`/stock-orders/stocktake/${h.id}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3 hover:bg-canvas sm:px-5" data-history-row={h.status}>
                  <div className="min-w-0">
                    <p className="font-medium text-charcoal">
                      {nzDate(h.completedAt ?? h.startedAt)}
                      {h.status === "discarded" && <span className="ml-2 rounded-full bg-charcoal/10 px-2 py-0.5 text-xs font-medium text-charcoal/70">Discarded</span>}
                    </p>
                    <p className="text-sm text-charcoal/70">
                      {h.scope === "all" ? "All locations" : h.locationNames.join(", ")}
                      {h.completedByName || h.startedByName ? ` · ${h.completedByName ?? h.startedByName}` : ""}
                    </p>
                  </div>
                  <p className="text-sm text-charcoal/80">
                    {h.counted} counted
                    {h.skipped > 0 && <span className="text-status-action"> · {h.skipped} not counted</span>}
                    {h.addedToOrderList > 0 && ` · ${h.addedToOrderList} added to order list`}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </StocktakeFrame>
  );
}

export function Progress({ counted, total }: { counted: number; total: number }) {
  const pct = total ? Math.round((counted / total) * 100) : 0;
  return (
    <div className="flex items-center gap-3" data-progress={`${counted}/${total}`}>
      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-charcoal/10" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={counted} aria-label="Counted">
        <div className="h-full rounded-full bg-lilac-600" style={{ width: `${pct}%` }} />
      </div>
      <p className="shrink-0 text-sm font-medium tabular-nums text-charcoal">
        {counted} of {total} counted
      </p>
    </div>
  );
}
