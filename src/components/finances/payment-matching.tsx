"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { StatusPill } from "@/components/ui/status-pill";
import { fmtDate, fmtDateTime, fmtRange } from "@/lib/finance-format";
import { cn } from "@/lib/utils";
import {
  money,
  receiptMatchesFilters,
  receiptView,
  suggestFamilies,
  topSuggestion,
  type FeeReceipt,
  type ReceiptView,
} from "@/lib/fees/matching";
import { setFeeReceiptNotFees, syncFeePayments, type SyncSummary } from "@/lib/actions/fee-payments";
import type { MatchPaymentsData } from "@/lib/data/fee-payments";
import { ApprovedPaymentDrawer, LEVEL_LABEL, LEVEL_TONE, ReviewPaymentDrawer, sourceLabel } from "@/components/finances/payment-review-drawer";

type ViewKey = "awaiting" | "suggested" | "checking" | "not_fees" | "approved" | "excluded";

const VIEWS: { key: ViewKey; label: string }[] = [
  { key: "awaiting", label: "Awaiting decision" },
  { key: "suggested", label: "Suggested matches" },
  { key: "checking", label: "Needs checking" },
  { key: "not_fees", label: "Not fees" },
  { key: "approved", label: "Approved" },
];

function inView(view: ViewKey, v: ReceiptView): boolean {
  if (view === "awaiting") return v === "suggested" || v === "checking";
  return view === v;
}

export function PaymentMatching({ data, initialView }: { data: MatchPaymentsData; initialView?: string }) {
  const router = useRouter();
  const [view, setView] = useState<ViewKey>(
    (["awaiting", "suggested", "checking", "not_fees", "approved", "excluded"] as const).find((v) => v === initialView) ?? "awaiting"
  );
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const [opened, setOpened] = useState<{ id: string; mode: "review" | "approved" } | null>(null);
  const [syncing, startSync] = useTransition();
  const [syncError, setSyncError] = useState<string | null>(null);
  const [summary, setSummary] = useState<SyncSummary | null>(null);
  const [rowPending, startRow] = useTransition();
  const [rowError, setRowError] = useState<string | null>(null);

  const familyById = useMemo(() => new Map(data.families.map((f) => [f.id, f])), [data.families]);
  const approvalById = useMemo(() => new Map(data.approvals.map((a) => [a.id, a])), [data.approvals]);

  const rows = useMemo(
    () =>
      data.receipts.map((r) => {
        const suggestions = r.state === "pending" ? suggestFamilies(r, data.families) : [];
        const top = topSuggestion(suggestions);
        const approval = r.approvalId ? approvalById.get(r.approvalId) ?? null : null;
        return { r, view: receiptView(r, data.families), suggestions, top, approval };
      }),
    [data.receipts, data.families, approvalById]
  );

  const counts = useMemo(() => {
    const c: Record<ViewKey, number> = { awaiting: 0, suggested: 0, checking: 0, not_fees: 0, approved: 0, excluded: 0 };
    for (const row of rows) for (const v of Object.keys(c) as ViewKey[]) if (inView(v, row.view)) c[v]++;
    return c;
  }, [rows]);

  const filters = { q, from: from || undefined, to: to || undefined, min: min ? Number(min) : null, max: max ? Number(max) : null };
  const familyNames = (row: (typeof rows)[number]) => {
    const names: string[] = [];
    if (row.top) {
      const f = familyById.get(row.top.familyId);
      if (f) names.push(f.name, f.reference ?? "", ...f.childNames, ...f.openInvoices.map((i) => i.number));
    }
    if (row.approval) {
      if (row.approval.familyName) names.push(row.approval.familyName);
      const f = row.approval.familyId ? familyById.get(row.approval.familyId) : null;
      if (f) names.push(f.reference ?? "", ...f.childNames);
      row.approval.lines.forEach((l) => l.invoiceNumber && names.push(l.invoiceNumber));
      if (row.approval.linkedLabel) names.push(row.approval.linkedLabel);
    }
    return names;
  };
  const visible = rows
    .filter((row) => inView(view, row.view))
    .filter((row) => receiptMatchesFilters(row.r, filters, () => familyNames(row)))
    .sort((a, b) => (view === "awaiting" || view === "checking" ? Number(b.r.needsRecheck) - Number(a.r.needsRecheck) : 0) || b.r.date.localeCompare(a.r.date));
  const filtersOn = !!(q || from || to || min || max);

  const open = opened ? rows.find((row) => row.r.id === opened.id) ?? null : null;

  const sync = () => {
    setSyncError(null);
    setSummary(null);
    startSync(async () => {
      const res = await syncFeePayments();
      if (!res.ok) setSyncError(res.error);
      else setSummary(res.summary);
      router.refresh();
    });
  };

  const restore = (r: FeeReceipt) => {
    setRowError(null);
    startRow(async () => {
      const res = await setFeeReceiptNotFees(r.id, false);
      if (!res.ok) setRowError(res.error);
      router.refresh();
    });
  };

  const canSync = data.connection.connected && !!data.connection.bankAccountId;
  const last = data.lastSuccessfulSync;
  const failedSince = data.lastAttempt && !data.lastAttempt.ok && (!last || data.lastAttempt.startedAt > (last.finishedAt ?? last.startedAt)) ? data.lastAttempt : null;

  return (
    <div className="flex flex-col gap-5">
      {/* Where the data comes from — not a live bank feed */}
      <section className="flex flex-col gap-3 rounded-2xl border border-charcoal/10 bg-white px-5 py-4 sm:flex-row sm:items-start sm:justify-between" data-sync-banner>
        <div className="min-w-0 text-sm">
          <p className="font-medium text-charcoal">
            Read from Xero when you sync — not a live bank feed.{" "}
            <span className="font-normal text-charcoal/70">Nothing is written back to Xero.</span>
          </p>
          <p className="mt-1 text-charcoal/80">
            {data.connection.tenantName ?? "Xero"} · {data.connection.bankAccountName ?? "no bank account chosen"}
          </p>
          <p className="mt-1 text-charcoal/80" data-last-sync>
            {last ? (
              <>
                Last successful sync {fmtDateTime(last.finishedAt ?? last.startedAt)} · covers {fmtRange(last.from, last.to)}
              </>
            ) : (
              "Not synced yet."
            )}
          </p>
          {last?.error && <p className="mt-1 text-charcoal/70">{last.error}</p>}
          {failedSince && (
            <p role="alert" className="mt-1 text-status-action">
              Last attempt {fmtDateTime(failedSince.startedAt)} failed: {failedSince.error}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-stretch gap-1 sm:items-end">
          <button type="button" className="btn-primary justify-center" onClick={sync} disabled={!canSync || syncing}>
            {syncing ? "Syncing…" : "Sync from Xero now"}
          </button>
          {!canSync && (
            <a href="/finances/xero" className="text-xs font-medium text-lilac-700 underline-offset-4 hover:underline">
              Connect Xero and choose the account first
            </a>
          )}
        </div>
      </section>
      {syncError && (
        <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          {syncError}
        </p>
      )}
      {summary && (
        <p role="status" className="rounded-xl border border-status-ready/40 bg-status-readyBg px-4 py-3 text-sm text-charcoal">
          Read {summary.read} Xero record{summary.read === 1 ? "" : "s"} for {fmtRange(summary.from, summary.to)}: {summary.incoming} money in,{" "}
          {summary.outgoing} money out, {summary.transfers} transfer{summary.transfers === 1 ? "" : "s"}. {summary.added} new.{" "}
          {summary.flagged > 0 ? `${summary.flagged} approved payment${summary.flagged === 1 ? "" : "s"} changed in Xero — see Needs checking. ` : ""}
          No family balance changed.
          {summary.note ? ` ${summary.note}` : ""}
        </p>
      )}

      {/* Views */}
      <nav aria-label="Payment views" className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
        <ul className="flex min-w-max gap-1.5">
          {VIEWS.map((v) => (
            <li key={v.key}>
              <button
                type="button"
                onClick={() => setView(v.key)}
                aria-pressed={view === v.key}
                className={cn(
                  "flex h-10 items-center gap-2 rounded-full border px-3.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal",
                  view === v.key ? "border-charcoal bg-charcoal text-white" : "border-charcoal/15 bg-white text-charcoal hover:bg-charcoal/5"
                )}
              >
                {v.label}
                <span className={cn("rounded-full px-1.5 text-xs", view === v.key ? "bg-white/20" : "bg-charcoal/[0.06]")} data-count={v.key}>
                  {counts[v.key]}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {/* Search + filters */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]">
        <div className="col-span-2 sm:col-span-1">
          <label className="label" htmlFor="pm-q">
            Search
          </label>
          <input id="pm-q" className="input h-10" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Payer, reference, family or invoice" />
        </div>
        <div>
          <label className="label" htmlFor="pm-from">
            From
          </label>
          <input id="pm-from" type="date" className="input h-10" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="pm-to">
            To
          </label>
          <input id="pm-to" type="date" className="input h-10" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="pm-min">
            Min $
          </label>
          <input id="pm-min" inputMode="decimal" className="input h-10" value={min} onChange={(e) => setMin(e.target.value.replace(/[^0-9.]/g, ""))} />
        </div>
        <div>
          <label className="label" htmlFor="pm-max">
            Max $
          </label>
          <input id="pm-max" inputMode="decimal" className="input h-10" value={max} onChange={(e) => setMax(e.target.value.replace(/[^0-9.]/g, ""))} />
        </div>
      </div>
      {filtersOn && (
        <div className="-mt-2 flex items-center gap-3 text-sm text-charcoal/70">
          <span>
            {visible.length} of {counts[view]} shown
          </span>
          <button
            type="button"
            className="font-medium text-lilac-700 underline-offset-4 hover:underline"
            onClick={() => {
              setQ("");
              setFrom("");
              setTo("");
              setMin("");
              setMax("");
            }}
          >
            Clear filters
          </button>
        </div>
      )}
      {rowError && (
        <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          {rowError}
        </p>
      )}

      {/* List */}
      {visible.length === 0 ? (
        <p className="rounded-2xl border border-charcoal/10 bg-white px-5 py-6 text-sm text-charcoal/70" data-empty>
          {filtersOn
            ? "No payments match these filters."
            : view === "awaiting" || view === "suggested" || view === "checking"
              ? last
                ? "Nothing waiting for a decision."
                : "Sync from Xero to bring in recent payments."
              : view === "not_fees"
                ? "Nothing marked Not fees."
                : view === "approved"
                  ? "No approved payments yet."
                  : "No outgoing payments or transfers."}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-charcoal/10 overflow-hidden rounded-2xl border border-charcoal/10 bg-white" data-receipt-list>
          {visible.map(({ r, view: v, top, suggestions, approval }) => {
            const fam = top ? familyById.get(top.familyId) : null;
            const best = suggestions[0];
            return (
              <li key={r.id} data-receipt={r.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-start sm:gap-4 sm:px-5">
                <div className="flex items-baseline justify-between gap-3 sm:w-32 sm:shrink-0 sm:flex-col sm:items-start sm:gap-0.5">
                  <span className="text-base font-semibold text-charcoal">{money(r.amount)}</span>
                  <span className="text-sm text-charcoal/70">{fmtDate(r.date)}</span>
                </div>
                <div className="min-w-0 flex-1 text-sm">
                  <p className="break-words font-medium text-charcoal">{r.payerName ?? "No payer name"}</p>
                  <p className="break-words text-charcoal/75">
                    Ref: {r.reference ?? "—"}
                    {r.details ? ` · ${r.details}` : ""}
                  </p>
                  <p className="text-xs text-charcoal/55">{sourceLabel(r)}</p>

                  {r.state === "pending" && top && fam && (
                    <div className="mt-2 flex flex-col gap-1">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="text-charcoal/70">Proposed:</span>
                        <span className="font-medium text-charcoal">{fam.name}</span>
                        {fam.reference && <span className="text-xs font-semibold tracking-wide text-charcoal/70">{fam.reference}</span>}
                        <StatusPill tone={LEVEL_TONE[top.level]}>{LEVEL_LABEL[top.level]}</StatusPill>
                      </p>
                      <ul className="list-disc pl-5 text-charcoal/70">
                        {top.reasons.slice(0, 3).map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {r.state === "pending" && !top && (
                    <p className="mt-2 text-charcoal/70">
                      {best
                        ? `${suggestions.length > 1 ? `${suggestions.length} possible families` : `Possibly ${familyById.get(best.familyId)?.name ?? "a family"}`} — needs checking.`
                        : "No family identified — needs checking."}
                    </p>
                  )}
                  {r.state === "not_fees" && (
                    <p className="mt-2 text-charcoal/70">
                      Not fees{r.notFeesReason ? `: ${r.notFeesReason}` : ""}
                      {r.decidedAt ? ` · ${fmtDateTime(r.decidedAt)}` : ""}
                      {r.decidedByName ? ` by ${r.decidedByName}` : ""}
                    </p>
                  )}
                  {r.state === "approved" && approval && (
                    <p className="mt-2 text-charcoal/80">
                      {approval.kind === "allocate" ? (
                        <>
                          <span className="font-medium text-charcoal">{approval.familyName}</span>
                          {approval.lines.filter((l) => l.invoiceNumber).length > 0 &&
                            ` · ${approval.lines
                              .filter((l) => l.invoiceNumber)
                              .map((l) => `${l.invoiceNumber} ${money(l.amount)}`)
                              .join(", ")}`}
                          {approval.credit > 0 && ` · ${money(approval.credit)} credit`}
                          {approval.unallocated > 0 && ` · ${money(approval.unallocated)} unallocated`}
                        </>
                      ) : (
                        approval.linkedLabel
                      )}
                    </p>
                  )}
                  {r.needsRecheck && (
                    <p className="mt-2 flex flex-wrap items-center gap-2">
                      <StatusPill tone="action">Changed in Xero</StatusPill>
                      <span className="text-charcoal">{r.recheckReason}</span>
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 gap-2 sm:flex-col sm:items-end">
                  {r.state === "pending" && v !== "excluded" && (
                    <button type="button" className="btn-secondary h-10 flex-1 justify-center sm:flex-none" onClick={() => setOpened({ id: r.id, mode: "review" })} data-review>
                      Review
                    </button>
                  )}
                  {r.state === "not_fees" && (
                    <button type="button" className="btn-secondary h-10 flex-1 justify-center sm:flex-none" onClick={() => restore(r)} disabled={rowPending} data-restore>
                      Restore
                    </button>
                  )}
                  {r.state === "approved" && (
                    <button type="button" className="btn-secondary h-10 flex-1 justify-center sm:flex-none" onClick={() => setOpened({ id: r.id, mode: "approved" })} data-details>
                      {r.needsRecheck ? "Check" : "Details"}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {counts.excluded > 0 && (
        <p className="text-sm text-charcoal/70">
          {view === "excluded" ? (
            <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setView("awaiting")}>
              Back to payments awaiting a decision
            </button>
          ) : (
            <>
              {counts.excluded} money-out or transfer record{counts.excluded === 1 ? " is" : "s are"} kept out of the queue.{" "}
              <button type="button" className="font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setView("excluded")} data-show-excluded>
                Show them
              </button>
            </>
          )}
        </p>
      )}

      {/* The drawer stays the one that was opened, so its confirmation is
          still shown after the page data refreshes. */}
      {open && opened?.mode === "review" && (
        <ReviewPaymentDrawer receipt={open.r} families={data.families} manual={data.manual} onClose={() => setOpened(null)} />
      )}
      {open && opened?.mode === "approved" && <ApprovedPaymentDrawer receipt={open.r} approvals={data.approvals} onClose={() => setOpened(null)} />}
    </div>
  );
}
