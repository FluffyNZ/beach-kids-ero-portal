"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Drawer } from "@/components/ui/drawer";
import { Modal } from "@/components/ui/modal";
import { StatusPill } from "@/components/ui/status-pill";
import { FigureStrip } from "@/components/finances/finance-page";
import { fmtDate, fmtDateTime } from "@/lib/finance-format";
import { money } from "@/lib/fees/matching";
import { cn } from "@/lib/utils";
import { EXCLUDE_TYPES, excludeLabel, suggestionText } from "@/lib/expenses/suggest";
import { EXPENSE_VIEWS, expenseTotals, filterExpenses, type ExpenseView } from "@/lib/expenses/list";
import { decideExpense, excludeExpenses, getExpenseHistory, importBankStatement, linkStatementLine } from "@/lib/actions/expenses";
import { syncFeePayments } from "@/lib/actions/fee-payments";
import type { ExpenseCategory, ExpenseHistoryEntry, ExpenseItem, MatchExpensesData } from "@/lib/data/expenses";

type Ready = Extract<MatchExpensesData, { state: "ready" }>;

function Note({ tone, children }: { tone: "error" | "ok" | "info"; children: React.ReactNode }) {
  const cls = tone === "error" ? "border-status-action/40 bg-status-actionBg" : tone === "ok" ? "border-status-ready/40 bg-status-readyBg" : "border-charcoal/10 bg-charcoal/[0.03]";
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`rounded-xl border px-3 py-2 text-sm text-charcoal ${cls}`}>
      {children}
    </p>
  );
}

function StatusOf({ i }: { i: ExpenseItem }) {
  if (i.needsRecheck) return <StatusPill tone="action">Recheck</StatusPill>;
  if (i.status === "approved") return <StatusPill tone="ready">Approved</StatusPill>;
  if (i.status === "excluded") return <StatusPill tone="neutral">Excluded</StatusPill>;
  return <StatusPill tone="attention">Awaiting review</StatusPill>;
}

function categoryOrSuggestion(i: ExpenseItem, names: Map<string, string>): { text: string; suggested: boolean } {
  if (i.status === "approved") return { text: names.get(i.categoryId ?? "") ?? "—", suggested: false };
  if (i.status === "excluded") return { text: excludeLabel(i.excludeType), suggested: false };
  return { text: suggestionText(i.suggestion), suggested: true };
}

// ---------------------------------------------------------------------------
// The review panel

function Facts({ i }: { i: ExpenseItem }) {
  const row = (label: string, value: React.ReactNode) => (
    <>
      <dt className="text-charcoal/70">{label}</dt>
      <dd className="break-words text-charcoal">{value}</dd>
    </>
  );
  return (
    <section aria-label="Original bank record" className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-charcoal">{i.source === "xero" ? "Original Xero transaction" : "Bank statement line (not in Xero)"}</h3>
      <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-1.5 rounded-xl border border-charcoal/10 bg-charcoal/[0.02] px-4 py-3 text-sm" data-facts>
        {row("Amount", <span className="text-base font-semibold tabular-nums">{money(i.amount)}</span>)}
        {row("Date", fmtDate(i.date))}
        {row("Payee", i.payee ?? "—")}
        {row("Bank reference", i.reference ?? "—")}
        {row("Description", i.description ?? "—")}
        {i.source === "xero" && row("GST", i.gst === null ? "Not stated in Xero" : `${money(i.gst)}${i.lineAmountTypes ? ` (amounts ${i.lineAmountTypes.toLowerCase()})` : ""}`)}
        {i.source === "xero" && row("In Xero", [i.xeroType === "SPEND" ? "Spend money" : i.xeroType ?? "—", i.xeroStatus?.toLowerCase(), i.isReconciled ? "reconciled" : i.isReconciled === false ? "not reconciled" : null].filter(Boolean).join(" · "))}
        {i.inStatement && row("Also in", "A bank statement import (counted once)")}
      </dl>
      {i.lines.length > 0 && (
        <table className="w-full text-left text-xs" data-xero-lines>
          <caption className="sr-only">Xero lines</caption>
          <thead className="text-charcoal/70">
            <tr>
              <th className="py-1 pr-2 font-medium">Xero account</th>
              <th className="py-1 pr-2 font-medium">Line</th>
              <th className="py-1 pr-2 text-right font-medium">Amount</th>
              <th className="py-1 font-medium">GST type</th>
            </tr>
          </thead>
          <tbody>
            {i.lines.map((l, n) => (
              <tr key={n} className="border-t border-charcoal/10 align-top">
                <td className="py-1 pr-2">{[l.account_code, l.account_name].filter(Boolean).join(" ") || "—"}</td>
                <td className="py-1 pr-2">{l.description ?? "—"}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{money(l.line_amount)}</td>
                <td className="py-1">{l.tax_type ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Review({ i, categories, onClose, onDone }: { i: ExpenseItem; categories: ExpenseCategory[]; onClose: () => void; onDone: (msg: string) => void }) {
  const names = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const sug = i.suggestion;
  const suggestedCat = sug?.kind === "category" ? categories.find((c) => c.name === sug.name && c.parentId === null)?.id ?? "" : "";
  const [choice, setChoice] = useState<"approve" | "exclude">(i.suggestion?.kind === "exclude" ? "exclude" : "approve");
  const [categoryId, setCategoryId] = useState(i.categoryId ?? suggestedCat);
  const [excludeType, setExcludeType] = useState<string>(i.suggestion?.kind === "exclude" ? i.suggestion.type : "");
  const [reason, setReason] = useState("");
  const [reopenReason, setReopenReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [history, setHistory] = useState<ExpenseHistoryEntry[] | null>(null);

  useEffect(() => {
    let live = true;
    getExpenseHistory({ receiptId: i.receiptId, lineId: i.lineId }).then((h) => live && setHistory(h)).catch(() => live && setHistory([]));
    return () => {
      live = false;
    };
  }, [i.receiptId, i.lineId]);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) return setError((r as any).error);
      onDone(msg);
    });
  const target = { receiptId: i.receiptId, lineId: i.lineId, expectedVersion: i.version };

  const footer =
    i.status === "awaiting" ? (
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onClose}>
          Cancel
        </button>
        {choice === "approve" ? (
          <button type="button" className="btn-primary" disabled={pending || !categoryId} data-approve onClick={() => run(() => decideExpense({ ...target, action: "approve", categoryId }), `Approved: ${money(i.amount)} to ${names.get(categoryId)}.`)}>
            {pending ? "Saving…" : "Approve as centre spending"}
          </button>
        ) : (
          <button type="button" className="btn-primary" disabled={pending || !excludeType || !reason.trim()} data-exclude onClick={() => run(() => decideExpense({ ...target, action: "exclude", excludeType, reason }), `Excluded: ${money(i.amount)}.`)}>
            {pending ? "Saving…" : "Exclude from spending"}
          </button>
        )}
      </div>
    ) : (
      <div className="flex justify-end">
        <button type="button" className="btn-ghost" onClick={onClose}>
          Close
        </button>
      </div>
    );

  return (
    <Drawer open onRequestClose={onClose} title={i.payee ?? "Bank transaction"} description={`${money(i.amount)} · ${fmtDate(i.date)}`} footer={footer}>
      <div className="flex flex-col gap-5" data-review={i.key}>
        <Facts i={i} />

        {i.needsRecheck && (
          <div className="flex flex-col gap-2 rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm" data-recheck>
            <p className="font-medium text-charcoal">{i.recheckReason ?? "This needs a recheck."}</p>
            <p className="text-charcoal/80">Keep the decision as it is, against the bank record as it stands now, or reopen it below.</p>
            <button type="button" className="btn-secondary self-start" disabled={pending} data-keep onClick={() => run(() => decideExpense({ ...target, action: "clear_recheck" }), "Decision kept.")}>
              Keep the decision
            </button>
          </div>
        )}

        {i.source === "csv" && i.candidates.length > 0 && (
          <div className="flex flex-col gap-2 rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm" data-candidates>
            <p className="font-medium text-charcoal">This may be the same money as a Xero transaction:</p>
            <ul className="flex flex-col gap-1.5">
              {i.candidates.map((c) => (
                <li key={c.receiptId} className="flex flex-wrap items-center gap-2">
                  <span>
                    {fmtDate(c.date)} · {c.payee ?? "No payee"} · {money(c.amount)}
                  </span>
                  <button type="button" className="btn-secondary px-3 py-1" disabled={pending} onClick={() => run(() => linkStatementLine(i.lineId!, c.receiptId), "Linked: it's now counted once, as the Xero transaction.")}>
                    Same transaction
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-xs text-charcoal/70">If none of these is the same money, review the line here.</p>
          </div>
        )}

        {i.status === "awaiting" ? (
          <section aria-label="Decision" className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-charcoal">Is this centre spending?</h3>
            {i.suggestion && (
              <p className="text-xs text-charcoal/70" data-suggestion>
                Suggested: <span className="font-medium text-charcoal">{suggestionText(i.suggestion)}</span>
                {"from" in i.suggestion ? ` — from ${i.suggestion.from.replace(/^Xero account /, "the Xero account ")}` : ""}. A suggestion only; nothing is approved until you choose.
              </p>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Decision">
              {(["approve", "exclude"] as const).map((c) => (
                <label key={c} className={cn("flex cursor-pointer items-start gap-2 rounded-xl border-2 px-3 py-2.5 text-sm", choice === c ? "border-lilac-600 bg-lilac-50" : "border-charcoal/10")}>
                  <input type="radio" name="decision" value={c} checked={choice === c} onChange={() => setChoice(c)} className="mt-0.5" />
                  <span>
                    <span className="block font-medium text-charcoal">{c === "approve" ? "Yes, centre spending" : "No, exclude it"}</span>
                    <span className="block text-xs text-charcoal/70">{c === "approve" ? "Counts in approved spending." : "Transfers, financing, drawings, tax, refunds."}</span>
                  </span>
                </label>
              ))}
            </div>
            {choice === "approve" ? (
              <label className="flex flex-col gap-1 text-sm">
                <span className="label">Category</span>
                <select className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} data-category>
                  <option value="">Choose a category</option>
                  {categories
                    .filter((c) => c.parentId === null)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>
            ) : (
              <div className="flex flex-col gap-2">
                <label className="flex flex-col gap-1 text-sm">
                  <span className="label">Why it's excluded</span>
                  <select className="input" value={excludeType} onChange={(e) => setExcludeType(e.target.value)} data-exclude-type>
                    <option value="">Choose one</option>
                    {EXCLUDE_TYPES.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  {excludeType && <span className="text-xs text-charcoal/70">{EXCLUDE_TYPES.find((t) => t.key === excludeType)?.hint}</span>}
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  <span className="label">Reason</span>
                  <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Monthly loan repayment" data-reason />
                </label>
              </div>
            )}
          </section>
        ) : (
          <section aria-label="Decision" className="flex flex-col gap-2 text-sm" data-decision={i.status}>
            <h3 className="text-sm font-semibold text-charcoal">Decision</h3>
            <p className="text-charcoal">
              {i.status === "approved" ? (
                <>
                  Approved as <span className="font-medium">{names.get(i.categoryId ?? "") ?? "—"}</span>
                </>
              ) : (
                <>
                  Excluded: <span className="font-medium">{excludeLabel(i.excludeType)}</span>
                  {i.excludeReason ? ` — ${i.excludeReason}` : ""}
                </>
              )}
              {i.decidedByName ? ` by ${i.decidedByName}` : ""}
              {i.decidedAt ? `, ${fmtDateTime(i.decidedAt)}` : ""}.
            </p>
            <div className="flex flex-col gap-2 rounded-xl border border-charcoal/10 p-3">
              <label className="flex flex-col gap-1">
                <span className="label">Reopen this decision</span>
                <input className="input" value={reopenReason} onChange={(e) => setReopenReason(e.target.value)} placeholder="Why it's being reopened" data-reopen-reason />
              </label>
              <p className="text-xs text-charcoal/70">Reopening takes it out of the totals until it's decided again. Xero isn't changed, and the earlier decision stays in the history.</p>
              <button type="button" className="btn-secondary self-start" disabled={pending || !reopenReason.trim()} data-reopen onClick={() => run(() => decideExpense({ ...target, action: "reopen", reason: reopenReason }), "Reopened. It's awaiting review again.")}>
                Reopen
              </button>
            </div>
          </section>
        )}

        {error && <Note tone="error">{error}</Note>}

        <section aria-label="History" className="flex flex-col gap-1.5 text-sm">
          <h3 className="text-sm font-semibold text-charcoal">History</h3>
          {history === null ? (
            <p className="text-charcoal/60">Loading…</p>
          ) : history.length === 0 ? (
            <p className="text-charcoal/70">No decisions yet.</p>
          ) : (
            <ol className="flex flex-col gap-1" data-history>
              {history.map((h, n) => (
                <li key={n} className="text-charcoal">
                  <span className="font-medium">{h.action === "approved" ? `Approved${h.categoryName ? ` as ${h.categoryName}` : ""}` : h.action === "excluded" ? `Excluded: ${excludeLabel(h.excludeType)}` : h.action === "reopened" ? "Reopened" : h.action === "linked" ? "Linked" : "Recheck cleared"}</span>
                  {h.reason ? ` — ${h.reason}` : ""}
                  <span className="text-charcoal/60">
                    {" "}
                    · {h.actorName ?? "unknown"}, {fmtDateTime(h.at)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </Drawer>
  );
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
  const shown = useMemo(() => filterExpenses(data.items, { view, payee, categoryId, search, from: "", to: "" }, names.get(categoryId) ?? null), [data.items, view, payee, categoryId, search, names]);
  const payees = useMemo(() => Array.from(new Set(data.items.map((i) => i.payee ?? "").filter(Boolean))).sort((a, b) => a.localeCompare(b)), [data.items]);
  const open = data.items.find((i) => i.key === openKey) ?? null;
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
        </div>
      </div>
      <p className="-mt-2 text-xs text-charcoal/70" data-from-note>
        {data.fromNote}. Bank account: {data.connection.bankAccountName ?? "not chosen"}
        {data.lastSync ? ` · last synced ${fmtDateTime(data.lastSync.at)}` : " · not synced yet"}.
      </p>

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
        {EXPENSE_VIEWS.map((v) => {
          const n = v.key === "all" ? data.items.length : filterExpenses(data.items, { view: v.key, payee: "", categoryId: "", search: "", from: "", to: "" }, null).length;
          return (
            <button key={v.key} type="button" role="tab" aria-selected={view === v.key} className={cn("rounded-full px-3 py-1.5 text-sm font-medium", view === v.key ? "bg-charcoal text-white" : "bg-charcoal/[0.06] text-charcoal")} onClick={() => setView(v.key)} data-view={v.key}>
              {v.label} ({n})
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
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
              .filter((c) => c.parentId === null)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </label>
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

      {open && <Review key={open.key} i={open} categories={data.categories} onClose={() => setOpenKey(null)} onDone={done} />}
    </div>
  );
}
