"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Modal } from "@/components/ui/modal";
import { StatusPill } from "@/components/ui/status-pill";
import { FigureStrip } from "@/components/finances/finance-page";
import { fmtDate, fmtDateTime } from "@/lib/finance-format";
import { money } from "@/lib/fees/matching";
import { cn } from "@/lib/utils";
import { EXCLUDE_TYPES, excludeLabel, suggestionText } from "@/lib/expenses/suggest";
import { CENTRE, EXPENSE_VIEWS, expenseTotals, filterExpenses, type ExpenseView } from "@/lib/expenses/list";
import { excludeExpenses, importBankStatement } from "@/lib/actions/expenses";
import { Note, Review } from "@/components/finances/expense-review";
import { syncFeePayments } from "@/lib/actions/fee-payments";
import type { ExpenseItem, MatchExpensesData } from "@/lib/data/expenses";

type Ready = Extract<MatchExpensesData, { state: "ready" }>;

function StatusOf({ i }: { i: ExpenseItem }) {
  if (i.needsRecheck) return <StatusPill tone="action">Recheck</StatusPill>;
  if (i.status === "approved") return <StatusPill tone="ready">Approved</StatusPill>;
  if (i.status === "excluded") return <StatusPill tone="neutral">Excluded</StatusPill>;
  return <StatusPill tone="attention">Awaiting review</StatusPill>;
}

function categoryOrSuggestion(i: ExpenseItem, names: Map<string, string>): { text: string; suggested: boolean } {
  if (i.status === "approved" && i.splits && i.splits.length > 1) {
    const cats = Array.from(new Set(i.splits.map((p) => names.get(p.categoryId) ?? "—")));
    return { text: `Split: ${cats.length > 2 ? `${cats.slice(0, 2).join(", ")} +${cats.length - 2}` : cats.join(", ")}`, suggested: false };
  }
  if (i.status === "approved") return { text: names.get(i.categoryId ?? "") ?? "—", suggested: false };
  if (i.status === "excluded") return { text: excludeLabel(i.excludeType), suggested: false };
  return { text: suggestionText(i.suggestion), suggested: true };
}

// ---------------------------------------------------------------------------
// CSV import

function ImportCsv({ onDone }: { onDone: (msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)} data-open-import>
        Import bank statement
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Import a bank statement (CSV)">
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const f = fileRef.current?.files?.[0];
            if (!f) return setError("Choose a CSV file.");
            const fd = new FormData();
            fd.append("file", f);
            start(async () => {
              setError(null);
              const r = await importBankStatement(fd);
              if (!r.ok) return setError(r.error);
              setOpen(false);
              onDone(
                `${r.added} new line${r.added === 1 ? "" : "s"} imported (${r.outgoing} going out)` +
                  (r.duplicates ? `, ${r.duplicates} already imported and skipped` : "") +
                  (r.linked ? `, ${r.linked} matched to Xero and counted once` : "") +
                  (r.problems.length ? `. ${r.problems.length} row${r.problems.length === 1 ? "" : "s"} couldn't be read.` : ".")
              );
            });
          }}
        >
          <p className="text-sm text-charcoal/80">
            For transactions not yet in Xero. Use the CSV export from internet banking. Lines already imported are skipped, and a line that is the same as a Xero transaction is linked so it&apos;s counted once. Nothing is approved automatically.
          </p>
          <label className="flex flex-col gap-1 text-sm">
            <span className="label">CSV file</span>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="input" data-csv-file />
          </label>
          {error && <Note tone="error">{error}</Note>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={pending} data-import>
              {pending ? "Importing…" : "Import"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------------------
// The page

export function ExpenseMatching({ data, initialView }: { data: Ready; initialView?: string }) {
  const router = useRouter();
  const [view, setView] = useState<ExpenseView>(EXPENSE_VIEWS.some((v) => v.key === initialView) ? (initialView as ExpenseView) : "awaiting");
  const [payee, setPayee] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState(data.from);
  const [to, setTo] = useState(data.to);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkType, setBulkType] = useState("");
  const [bulkReason, setBulkReason] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const names = useMemo(() => new Map(data.categories.map((c) => [c.id, c.name])), [data.categories]);
  const totals = useMemo(() => expenseTotals(data.items), [data.items]);
  const shown = useMemo(() => filterExpenses(data.items, { view, payee, categoryId, search, from: "", to: "", supplierId, roomId }, names.get(categoryId) ?? null), [data.items, view, payee, categoryId, search, names, supplierId, roomId]);
  const views = EXPENSE_VIEWS.filter((v) => v.key !== "missing_receipts" || data.stage2Ready);
  const usedSuppliers = useMemo(() => data.suppliers.filter((s) => data.items.some((i) => i.supplierId === s.id)), [data.items, data.suppliers]);
  const payees = useMemo(() => Array.from(new Set(data.items.map((i) => i.payee ?? "").filter(Boolean))).sort((a, b) => a.localeCompare(b)), [data.items]);
  const open = data.items.find((i) => i.key === openKey) ?? null;
  const noBankPayee = data.items.filter((i) => i.source === "xero" && !i.bank && i.status === "awaiting").length;
  const selectable = shown.filter((i) => i.status === "awaiting");
  const selectedItems = data.items.filter((i) => selected.has(i.key) && i.status === "awaiting");

  const done = (msg: string) => {
    setNotice(msg);
    setOpenKey(null);
    setSelected(new Set());
    router.refresh();
  };
  const applyDates = (f: string, t: string) => router.push(`/finances/match-expenses?from=${f}&to=${t}&view=${view}`);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            applyDates(from, to);
          }}
        >
          {data.periods.length > 0 && (
            <label className="flex flex-col gap-1 text-sm">
              <span className="label">Funding period</span>
              <select
                className="input"
                value=""
                onChange={(e) => {
                  const p = data.periods.find((x) => x.id === e.target.value);
                  if (!p) return;
                  const f = p.receipt?.date ?? p.periodStart;
                  const t = p.nextPaymentDate && p.nextPaymentDate <= data.today ? new Date(Date.parse(`${p.nextPaymentDate}T00:00:00Z`) - 86400000).toISOString().slice(0, 10) : data.today;
                  applyDates(f, t);
                }}
                data-period-select
              >
                <option value="">Choose…</option>
                {data.periods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm">
            <span className="label">From</span>
            <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} data-from />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="label">To</span>
            <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} data-to />
          </label>
          <button type="submit" className="btn-secondary">
            Show
          </button>
        </form>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-secondary"
            disabled={pending}
            data-sync
            onClick={() =>
              start(async () => {
                setError(null);
                const r = await syncFeePayments();
                if (!r.ok) return setError(r.error);
                done(`Synced with Xero: ${r.summary.outgoing} payments out read${r.summary.expenseFlagged ? `, ${r.summary.expenseFlagged} decided expense${r.summary.expenseFlagged === 1 ? "" : "s"} flagged for a recheck` : ""}. Nothing was changed in Xero.`);
              })
            }
          >
            {pending ? "Syncing…" : "Sync with Xero"}
          </button>
          <ImportCsv onDone={done} />
          <Link href="/finances/match-expenses/settings" className="btn-ghost" data-settings-link>
            Categories and rules
          </Link>
        </div>
      </div>
      <p className="-mt-2 text-xs text-charcoal/70" data-from-note>
        {data.fromNote}. Bank account: {data.connection.bankAccountName ?? "not chosen"}
        {data.lastSync ? ` · last synced ${fmtDateTime(data.lastSync.at)}` : " · not synced yet"}.
      </p>

      {noBankPayee > 0 && (
        <p className="rounded-xl border border-charcoal/10 bg-charcoal/[0.03] px-3 py-2 text-sm text-charcoal" data-bank-payee-hint>
          <span>
            {noBankPayee} payment{noBankPayee === 1 ? " shows" : "s show"} only Xero&apos;s contact (for example &ldquo;Drawings&rdquo;). Xero doesn&apos;t share the bank&apos;s own payee through its connection, so import a bank statement covering these dates (Xero&apos;s Bank Statement report saved as CSV, or a CSV from BNZ internet banking): each line is linked to its Xero payment and the payee the bank recorded is shown instead.
          </span>
        </p>
      )}
      {notice && <Note tone="ok">{notice}</Note>}
      {error && <Note tone="error">{error}</Note>}

      <FigureStrip
        figures={[
          { label: "Approved spending", value: money(totals.approved), scope: `${totals.approvedCount} transactions, ${fmtDate(data.from)} to ${fmtDate(data.to)}`, detail: "Counts as centre spending" },
          { label: "Awaiting review", value: money(totals.awaiting), scope: `${totals.awaitingCount} transactions not yet decided`, detail: "Not counted as spending yet", emphasis: totals.awaitingCount ? "attention" : undefined },
          { label: "Excluded", value: money(totals.excluded), scope: `${totals.excludedCount} transactions`, detail: "Transfers, financing, drawings, tax, refunds" },
          { label: "Needs a recheck", value: String(totals.recheckCount), scope: "Changed in Xero after a decision", emphasis: totals.recheckCount ? "action" : undefined },
        ]}
      />

      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Show">
        {views.map((v) => {
          const n = v.key === "all" ? data.items.length : filterExpenses(data.items, { view: v.key, payee: "", categoryId: "", search: "", from: "", to: "" }, null).length;
          return (
            <button key={v.key} type="button" role="tab" aria-selected={view === v.key} className={cn("rounded-full px-3 py-1.5 text-sm font-medium", view === v.key ? "bg-charcoal text-white" : "bg-charcoal/[0.06] text-charcoal")} onClick={() => setView(v.key)} data-view={v.key}>
              {v.label} ({n})
            </button>
          );
        })}
      </div>

      <div className={cn("grid grid-cols-1 gap-2", data.stage2Ready ? "sm:grid-cols-3 lg:grid-cols-5" : "sm:grid-cols-3")}>
        <label className="flex flex-col gap-1 text-sm">
          <span className="label">Payee</span>
          <select className="input" value={payee} onChange={(e) => setPayee(e.target.value)} data-payee>
            <option value="">All payees</option>
            {payees.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="label">Category</span>
          <select className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} data-category-filter>
            <option value="">All categories</option>
            {data.categories
              .filter((c) => c.parentId === null && !c.archived)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </label>
        {data.stage2Ready && (
          <label className="flex flex-col gap-1 text-sm">
            <span className="label">Supplier</span>
            <select className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)} data-supplier-filter>
              <option value="">All suppliers</option>
              {usedSuppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {data.stage2Ready && (
          <label className="flex flex-col gap-1 text-sm">
            <span className="label">Room</span>
            <select className="input" value={roomId} onChange={(e) => setRoomId(e.target.value)} data-room-filter>
              <option value="">All rooms</option>
              <option value={CENTRE}>Centre</option>
              {data.rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm">
          <span className="label">Search</span>
          <input className="input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Payee, reference, amount" data-search />
        </label>
      </div>

      {selectedItems.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-charcoal/10 bg-white p-3 sm:flex-row sm:items-end" data-bulk>
          <p className="text-sm font-medium text-charcoal sm:self-center">
            {selectedItems.length} selected · {money(selectedItems.reduce((s, i) => s + i.amount, 0))}
          </p>
          <select className="input sm:w-56" value={bulkType} onChange={(e) => setBulkType(e.target.value)} aria-label="Why they're excluded" data-bulk-type>
            <option value="">Exclude as…</option>
            {EXCLUDE_TYPES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
          <input className="input flex-1" value={bulkReason} onChange={(e) => setBulkReason(e.target.value)} placeholder="Reason" aria-label="Reason" data-bulk-reason />
          <button
            type="button"
            className="btn-primary"
            disabled={pending || !bulkType || !bulkReason.trim()}
            data-bulk-exclude
            onClick={() =>
              start(async () => {
                setError(null);
                const r = await excludeExpenses({ targets: selectedItems.map((i) => ({ receiptId: i.receiptId, lineId: i.lineId, expectedVersion: i.version })), excludeType: bulkType, reason: bulkReason });
                if (!r.ok) return setError(r.error);
                setBulkType("");
                setBulkReason("");
                done(`${r.changed} excluded${r.skipped ? `, ${r.skipped} skipped (already decided)` : ""}.`);
              })
            }
          >
            Exclude selected
          </button>
        </div>
      )}

      {shown.length === 0 ? (
        <p className="rounded-2xl border border-charcoal/10 bg-white px-4 py-6 text-center text-sm text-charcoal/70" data-empty>
          {data.items.length === 0 ? "No money went out of the account in these dates, or Xero hasn't been synced yet." : "Nothing matches these filters."}
        </p>
      ) : (
        <div className="relative overflow-x-auto rounded-2xl border border-charcoal/10 bg-white">
          <table className="w-full min-w-[60rem] text-left text-sm" data-expense-table>
            <caption className="sr-only">Money going out</caption>
            <thead className="border-b border-charcoal/10 text-xs text-charcoal/70">
              <tr>
                <th className="w-10 px-3 py-2">
                  <input
                    type="checkbox"
                    aria-label="Select all awaiting review"
                    checked={selectable.length > 0 && selectable.every((i) => selected.has(i.key))}
                    onChange={(e) => setSelected(e.target.checked ? new Set(selectable.map((i) => i.key)) : new Set())}
                    data-select-all
                  />
                </th>
                <th className="px-3 py-2 font-medium">Date</th>
                <th className="px-3 py-2 font-medium">Payee</th>
                <th className="px-3 py-2 font-medium">Bank reference</th>
                <th className="px-3 py-2 font-medium">Description</th>
                <th className="px-3 py-2 text-right font-medium">Amount</th>
                <th className="px-3 py-2 font-medium">Xero account</th>
                <th className="px-3 py-2 font-medium">Category</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2">
                  <span className="sr-only">Review</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => {
                const cat = categoryOrSuggestion(i, names);
                return (
                  <tr key={i.key} className="border-b border-charcoal/5 align-top last:border-0" data-expense={i.key} data-status={i.status}>
                    <td className="px-3 py-2.5">
                      {i.status === "awaiting" && (
                        <input
                          type="checkbox"
                          aria-label={`Select ${i.payee ?? "transaction"} ${money(i.amount)}`}
                          checked={selected.has(i.key)}
                          onChange={(e) => {
                            const next = new Set(selected);
                            if (e.target.checked) next.add(i.key);
                            else next.delete(i.key);
                            setSelected(next);
                          }}
                        />
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">{fmtDate(i.date)}</td>
                    <td className="px-3 py-2.5 font-medium text-charcoal">
                      {i.payee ?? "—"}
                      {i.source === "csv" && <span className="ml-1.5 rounded bg-charcoal/[0.06] px-1.5 py-0.5 text-[11px] font-normal">Bank CSV</span>}
                      {i.xeroContact && i.bank?.payee && i.xeroContact !== i.bank.payee && (
                        <span className="mt-0.5 block text-xs font-normal text-charcoal/70" data-xero-contact>
                          In Xero: {i.xeroContact}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-charcoal/80">{i.reference ?? "—"}</td>
                    <td className="max-w-[14rem] px-3 py-2.5 text-charcoal/80">{i.description ?? "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums">{money(i.amount)}</td>
                    <td className="px-3 py-2.5 text-charcoal/80">{i.xeroAccount ?? "—"}</td>
                    <td className="px-3 py-2.5">
                      <span className={cat.suggested ? "text-charcoal/70" : "text-charcoal"}>
                        {cat.suggested && i.suggestion ? <span className="mr-1 text-[11px] uppercase tracking-wide text-charcoal/60">Suggested</span> : null}
                        {cat.text}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusOf i={i} />
                      {i.missingReceipt && (
                        <span className="mt-1 block text-[11px] font-medium text-status-action" data-missing-receipt>
                          No receipt
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button type="button" className="btn-secondary px-3 py-1.5" onClick={() => setOpenKey(i.key)} data-open-review>
                        Review
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-charcoal/70">
        Read from Xero&apos;s bank feed (reconciled and coded transactions) and any bank statements you import. Amounts include GST as paid. Earlydesk never changes, codes or reconciles anything in Xero; approving here only affects Earlydesk&apos;s own reports.
      </p>

      {open && (
        <Review
          key={open.key}
          i={open}
          data={data}
          onClose={() => setOpenKey(null)}
          onDone={done}
          onChanged={(msg) => {
            setNotice(msg);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
