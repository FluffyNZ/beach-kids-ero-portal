"use client";

import { useState } from "react";
import Link from "next/link";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips, SearchField } from "@/components/finances/finance-page";
import { formatCurrency } from "@/lib/utils";
import { linkedChildrenSummary } from "@/lib/finance-format";
import type { FamilyAccountRow } from "@/lib/data/finance-hub";
import { FamilyBulkActions, type StatementPeriod } from "@/components/finances/family-bulk-actions";

export type FamilyFilter = "enrolled" | "up_to_date" | "balance" | "overdue" | "credit" | "ap" | "missed" | "under" | "check" | "no_email" | "all";

/** Searchable list of family accounts with their current balances. */
export function FamilyAccountsList({ rows, initialFilter, periods = [] }: { rows: FamilyAccountRow[]; initialFilter: FamilyFilter; periods?: StatementPeriod[] }) {
  const [filter, setFilter] = useState<FamilyFilter>(initialFilter);
  const [query, setQuery] = useState("");
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const net = (r: FamilyAccountRow) => Math.round((r.outstanding - (r.credit ?? 0)) * 100) / 100;
  const hasFlag = (r: FamilyAccountRow, kind: string) => (r.flags ?? []).some((f) => f.kind === kind);

  const test: Record<FamilyFilter, (r: FamilyAccountRow) => boolean> = {
    enrolled: (r) => r.children.length > 0,
    up_to_date: (r) => r.children.length > 0 && net(r) <= 0.004 && r.overdue <= 0,
    balance: (r) => net(r) > 0.004,
    overdue: (r) => r.overdue > 0,
    credit: (r) => net(r) < -0.004,
    ap: (r) => r.automaticPayment === true,
    missed: (r) => hasFlag(r, "missed"),
    under: (r) => hasFlag(r, "under"),
    check: (r) => (r.flags ?? []).length > 0,
    no_email: (r) => r.children.length > 0 && !r.email,
    all: () => true,
  };
  const options: Array<{ value: FamilyFilter; label: string; count: number }> = [
    { value: "enrolled", label: "With enrolled children", count: rows.filter(test.enrolled).length },
    { value: "up_to_date", label: "Up to date", count: rows.filter(test.up_to_date).length },
    { value: "balance", label: "Something to pay", count: rows.filter(test.balance).length },
    { value: "overdue", label: "Overdue", count: rows.filter(test.overdue).length },
    { value: "credit", label: "In credit", count: rows.filter(test.credit).length },
    { value: "ap", label: "Automatic payment", count: rows.filter(test.ap).length },
    { value: "missed", label: "Missed payment", count: rows.filter(test.missed).length },
    { value: "under", label: "Underpaid", count: rows.filter(test.under).length },
    { value: "check", label: "Needs checking", count: rows.filter(test.check).length },
    { value: "no_email", label: "No email", count: rows.filter(test.no_email).length },
    { value: "all", label: "All", count: rows.length },
  ];
  const q = query.trim().toLowerCase();
  const visible = rows.filter(
    (r) =>
      test[filter](r) &&
      (!q || r.name.toLowerCase().includes(q) || (r.email ?? "").toLowerCase().includes(q) || (r.reference ?? "").toLowerCase().includes(q) || [...r.children, ...r.formerChildren].some((c) => c.toLowerCase().includes(q)))
  );

  const allShownTicked = visible.length > 0 && visible.every((r) => ticked.has(r.id));
  const toggle = (id: string) =>
    setTicked((t) => {
      const n = new Set(t);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const toggleAll = () => setTicked((t) => { const n = new Set(t); if (allShownTicked) visible.forEach((r) => n.delete(r.id)); else visible.forEach((r) => n.add(r.id)); return n; });

  return (
    <section aria-label="Family accounts" className="flex flex-col rounded-2xl border border-charcoal/10 bg-white">
      <div className="flex flex-col gap-3 border-b border-charcoal/10 px-4 py-3 sm:px-5">
        <SearchField id="family-search" label="Search family accounts" value={query} onChange={setQuery} placeholder="Payer, child, email or reference" />
        <FilterChips label="Show" options={options} value={filter} onChange={(f) => { setFilter(f); }} />
      </div>
      {ticked.size > 0 && <FamilyBulkActions ids={rows.filter((r) => ticked.has(r.id)).map((r) => r.id)} periods={periods} onClear={() => setTicked(new Set())} />}
      {visible.length === 0 ? (
        <EmptyState title="No family accounts match" description="Try another search or filter." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-charcoal/10 text-left text-xs font-medium text-charcoal/70">
                <th scope="col" className="w-10 py-2.5 pl-5 pr-1">
                  <input type="checkbox" className="h-4 w-4 rounded border-charcoal/30 accent-lilac-600" checked={allShownTicked} onChange={toggleAll} aria-label={`Tick all ${visible.length} shown`} data-family-tick-all />
                </th>
                <th scope="col" className="px-3 py-2.5">Family account</th>
                <th scope="col" className="px-3 py-2.5">Linked children</th>
                <th scope="col" className="px-3 py-2.5">Contact</th>
                <th scope="col" className="px-3 py-2.5 text-right">To pay now</th>
                <th scope="col" className="px-3 py-2.5 pr-5 text-right">Overdue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/10">
              {visible.map((r) => (
                <tr key={r.id} className={ticked.has(r.id) ? "bg-lilac-50/60" : "hover:bg-lilac-50"}>
                  <td className="w-10 py-2.5 pl-5 pr-1 align-top">
                    <input type="checkbox" className="h-4 w-4 rounded border-charcoal/30 accent-lilac-600" checked={ticked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Tick ${r.name}`} data-family-tick={r.name} />
                  </td>
                  <th scope="row" className="px-3 py-2.5 text-left">
                    <Link href={`/finances/clients/${r.id}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                      {r.name}
                    </Link>
                    {r.automaticPayment && (
                      <span className="ml-2 rounded-full bg-lilac-50 px-2 py-0.5 text-xs font-semibold text-lilac-700" title="Pays by automatic payment" data-ap-badge>
                        AP
                      </span>
                    )}
                    {(r.flags ?? []).map((f) => (
                      <span key={f.kind} className="mt-0.5 block text-xs font-normal text-status-action" data-family-flag={f.kind}>
                        {f.title}
                      </span>
                    ))}
                  </th>
                  <td className="px-3 py-2.5 text-charcoal">
                    {r.children.length > 0 ? r.children.join(", ") : <span className="text-charcoal/70">{r.formerChildren.length > 0 ? "No current children" : "No linked children"}</span>}
                    {r.formerChildren.length > 0 && (
                      <span className="block text-xs text-charcoal/70">{linkedChildrenSummary(r.children.length, r.formerChildren.length)}</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="block max-w-[16rem] truncate text-charcoal">{r.email ?? <span className="text-charcoal/70">No email</span>}</span>
                    {r.phone && <span className="block text-xs text-charcoal/70">{r.phone}</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{r.invoiceCount === 0 ? (
                      <span className="text-charcoal/70">No invoices</span>
                    ) : r.outstanding - (r.credit ?? 0) < -0.004 ? (
                      // Same balance as the family's account page, statements and invoices: unpaid invoices less credit held.
                      <span className="text-status-ready">{formatCurrency(Math.abs(r.outstanding - (r.credit ?? 0)))} credit</span>
                    ) : (
                      formatCurrency(Math.round((r.outstanding - (r.credit ?? 0)) * 100) / 100)
                    )}
                    {/* When there's credit, show what it was taken off, so the two are never confused. */}
                    {(r.credit ?? 0) > 0.004 && r.invoiceCount > 0 && (
                      <span className="block text-xs text-charcoal/70" data-family-credit-split>
                        {formatCurrency(r.outstanding)} unpaid · {formatCurrency(r.credit ?? 0)} credit
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 pr-5 text-right tabular-nums">{r.overdue > 0 ? <span className="font-semibold">{formatCurrency(r.overdue)}</span> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal/70">
        Showing {visible.length} of {rows.length} family accounts{ticked.size > 0 ? ` · ${ticked.size} ticked` : ""}
      </p>
    </section>
  );
}
