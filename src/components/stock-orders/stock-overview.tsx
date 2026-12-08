"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { ChevronRightIcon, PlusIcon } from "@/components/icons";
import { shortNzDate } from "@/lib/stock/format";
import { ORDER_METHOD_LABEL, type SupplierNameRef, type SupplierSummary } from "@/lib/stock/types";
import { SupplierForm } from "./supplier-form";
import { StockNav } from "./stock-nav";

export function StockOverview({
  active,
  archived,
  error,
  canManage,
  existingNames,
  todayNz,
  showArchived,
}: {
  active: SupplierSummary[];
  archived: SupplierSummary[];
  error: string | null;
  canManage: boolean;
  existingNames: SupplierNameRef[];
  todayNz: string;
  showArchived: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const close = useCallback(() => setAdding(false), []);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <PageHeader
        title="Stock Orders"
        description="Who we order from, each with its own list, order preparation and history."
        actions={
          canManage ? (
            <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
              <PlusIcon className="h-4 w-4" />
              Add supplier
            </button>
          ) : undefined
        }
      />
      <StockNav />

      {error ? (
        <div role="alert" className="card px-5 py-4 text-sm text-charcoal">
          {error}
        </div>
      ) : active.length === 0 ? (
        <div className="card">
          <EmptyState title="No suppliers yet" description={canManage ? "Use Add supplier to start a list." : "Ask a manager to add a supplier."} />
        </div>
      ) : (
        <section aria-label="Suppliers" className="card overflow-hidden">
          <ul className="divide-y divide-charcoal/10">
            {active.map((s) => (
              <SupplierRow key={s.id} supplier={s} todayNz={todayNz} />
            ))}
          </ul>
        </section>
      )}

      {archived.length > 0 && (
        <section aria-labelledby="archived-heading" className="flex flex-col gap-3">
          {showArchived ? (
            <>
              <div className="flex items-center justify-between gap-3">
                <h2 id="archived-heading" className="text-sm font-semibold text-charcoal">
                  Archived suppliers
                </h2>
                <Link href="/stock-orders/suppliers" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
                  Hide archived
                </Link>
              </div>
              <p className="text-sm text-charcoal/70">Their lists and order history are kept. Open one to see them.</p>
              <div className="card overflow-hidden">
                <ul className="divide-y divide-charcoal/10">
                  {archived.map((s) => (
                    <SupplierRow key={s.id} supplier={s} todayNz={todayNz} />
                  ))}
                </ul>
              </div>
            </>
          ) : (
            <Link id="archived-heading" href="/stock-orders/suppliers?archived=1" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
              Archived suppliers ({archived.length})
            </Link>
          )}
        </section>
      )}

      <SupplierForm open={adding} onClose={close} existingNames={existingNames} />
    </div>
  );
}

function SupplierRow({ supplier, todayNz }: { supplier: SupplierSummary; todayNz: string }) {
  const count = supplier.currentCount;
  return (
    <li>
      <Link
        href={`/stock-orders/${supplier.id}`}
        className="flex items-center gap-4 px-4 py-3.5 transition-colors hover:bg-lilac-50/60 focus-visible:bg-lilac-50 focus-visible:outline-none sm:px-5"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-base font-semibold text-charcoal">{supplier.name}</span>
            {supplier.orderMethod && <span className="text-xs text-charcoal/60">Orders by {ORDER_METHOD_LABEL[supplier.orderMethod].toLowerCase()}</span>}
            {supplier.archivedAt && <span className="text-xs font-medium text-charcoal/60">Archived</span>}
          </span>
          <span className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-sm">
            <span className={count > 0 ? "font-medium text-charcoal" : "text-charcoal/60"}>
              {count === 0 ? "List empty" : `${count} item${count === 1 ? "" : "s"} on list`}
            </span>
            <span className="text-charcoal/60">
              {supplier.lastOrderedOn ? `Last ordered ${shortNzDate(supplier.lastOrderedOn, todayNz)}` : "No orders recorded yet"}
            </span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-sm font-medium text-lilac-700">
          <span className="hidden sm:inline">Open list</span>
          <span className="sr-only sm:hidden">Open list</span>
          <ChevronRightIcon className="h-4 w-4" />
        </span>
      </Link>
    </li>
  );
}
