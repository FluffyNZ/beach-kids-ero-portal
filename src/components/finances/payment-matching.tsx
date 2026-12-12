"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { StatusPill } from "@/components/ui/status-pill";
import { fmtDate, fmtDateTime, fmtRange } from "@/lib/finance-format";
import { cn } from "@/lib/utils";
import {
  WINZ_REASON,
  looksLikeWinz,
  money,
  receiptMatchesFilters,
  receiptView,
  suggestFamilies,
  topSuggestion,
  type FeeReceipt,
  type ReceiptView,
} from "@/lib/fees/matching";
import { setFeeReceiptsNotFees, setFeeReceiptsWinz, syncFeePayments, type SyncSummary } from "@/lib/actions/fee-payments";
import type { MatchPaymentsData } from "@/lib/data/fee-payments";
import { ApprovedPaymentDrawer, LEVEL_LABEL, LEVEL_TONE, ReviewPaymentDrawer, sourceLabel } from "@/components/finances/payment-review-drawer";

type ViewKey = "awaiting" | "suggested" | "checking" | "winz" | "not_fees" | "approved" | "excluded";
/** Where a quick decision puts a payment. */
type Kind = "pending" | "not_fees" | "winz";
const KIND_TEXT: Record<Kind, string> = { pending: "to the queue", not_fees: "as Not fees", winz: "as WINZ payments" };

const VIEWS: { key: ViewKey; label: string }[] = [
  { key: "awaiting", label: "Awaiting decision" },
  { key: "suggested", label: "Suggested matches" },
  { key: "checking", label: "Needs checking" },
  { key: "winz", label: "WINZ payments" },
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
    (["awaiting", "suggested", "checking", "winz", "not_fees", "approved", "excluded"] as const).find((v) => v === initialView) ?? "awaiting"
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
  const [, startRow] = useTransition();
  const [rowError, setRowError] = useState<string | null>(null);

  // Quick Not fees: the list updates straight away (overrides), the server
  // catches up behind it, and Undo puts things back.
  const [overrides, setOverrides] = useState<Record<string, Kind>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [undo, setUndo] = useState<{ ids: string[]; to: Kind; back: Kind } | null>(null);
  useEffect(() => setOverrides({}), [data.receipts]);

  const familyById = useMemo(() => new Map(data.families.map((f) => [f.id, f])), [data.families]);
  const approvalById = useMemo(() => new Map(data.approvals.map((a) => [a.id, a])), [data.approvals]);

  const rows = useMemo(
    () =>
      data.receipts.map((r0) => {
        const o = overrides[r0.id];
        const r: FeeReceipt =
          o && r0.state !== "approved"
            ? { ...r0, state: o === "pending" ? "pending" : "not_fees", notFeesReason: o === "winz" ? WINZ_REASON : o === "pending" || r0.notFeesReason === WINZ_REASON ? null : r0.notFeesReason }
            : r0;
        const suggestions = r.state === "pending" ? suggestFamilies(r, data.families) : [];
        const top = topSuggestion(suggestions);
        const approval = r.approvalId ? approvalById.get(r.approvalId) ?? null : null;
        return { r, view: receiptView(r, data.families), suggestions, top, approval };
      }),
    [data.receipts, data.families, approvalById, overrides]
  );

  const counts = useMemo(() => {
    const c: Record<ViewKey, number> = { awaiting: 0, suggested: 0, checking: 0, winz: 0, not_fees: 0, approved: 0, excluded: 0 };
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
  const selectable = visible.filter(({ r, view: v }) => (r.state === "pending" && v !== "excluded") || r.state === "not_fees").map(({ r }) => r.id);
  const selectedShown = selectable.filter((id) => selected.has(id));
  const bulkRestore = view === "not_fees" || view === "winz";
  // Payments still waiting that read like Work and Income — a hint only; you tick and mark them.
  const winzLooking = rows.filter((row) => row.r.state === "pending" && row.view !== "excluded" && looksLikeWinz(row.r));
  const winzRows = rows.filter((row) => row.view === "winz");
  const winzReceived = Math.round(winzRows.reduce((n, row) => n + row.r.amount, 0) * 100) / 100;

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

  const mark = (ids: string[], to: Kind, isUndo = false) => {
    if (ids.length === 0) return;
    setRowError(null);
    // What "Undo" goes back to: where these payments are now.
    const first = rows.find((row) => row.r.id === ids[0]);
    const back: Kind = first ? (first.r.state === "pending" ? "pending" : first.view === "winz" ? "winz" : "not_fees") : "pending";
    setOverrides((prev) => {
      const next = { ...prev };
      ids.forEach((id) => (next[id] = to));
      return next;
    });
    setSelected(new Set());
    setUndo(isUndo ? null : { ids, to, back });
    startRow(async () => {
      // WINZ in or out goes through the WINZ action; everything else is plain Not fees / restore.
      const res = to === "winz" ? await setFeeReceiptsWinz(ids, true) : back === "winz" && to === "pending" ? await setFeeReceiptsWinz(ids, false) : await setFeeReceiptsNotFees(ids, to === "not_fees");
      if (!res.ok) {
        setOverrides((prev) => {
          const next = { ...prev };
          ids.forEach((id) => delete next[id]);
          return next;
        });
        setUndo(null);
        setRowError(res.error);
      }
      router.refresh();
    });
  };
  const setNotFees = (ids: string[], notFees: boolean) => mark(ids, notFees ? "not_fees" : "pending");
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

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
                onClick={() => {
                  setView(v.key);
                  setSelected(new Set());
                }}
                aria-pressed={view === v.key}
                data-view={v.key}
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

      {undo && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-24 z-40 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-charcoal/10 bg-white px-4 py-2.5 text-sm text-charcoal shadow-cardHover md:static md:shadow-none"
          data-undo
        >
          <span>
            {undo.to === "pending" ? "Restored" : "Recorded"} {undo.ids.length} payment{undo.ids.length === 1 ? "" : "s"} {KIND_TEXT[undo.to]}.
          </span>
          <button type="button" className="btn-ghost h-9 font-medium text-lilac-700" onClick={() => mark(undo.ids, undo.back, true)}>
            Undo
          </button>
        </div>
      )}

      {view === "winz" && (
        <section className="rounded-2xl border border-charcoal/10 bg-white px-5 py-4 text-sm text-charcoal" data-winz-summary>
          <p className="font-medium">
            WINZ payments recorded: {money(winzReceived)} from {winzRows.length} {winzRows.length === 1 ? "payment" : "payments"} since {fmtDate(data.startDate)}.
          </p>
          <p className="mt-1 text-charcoal/80">
            WINZ taken off families&apos; invoices issued so far: {money(data.winzInvoiced)}.{" "}
            {data.winzInvoiced > 0 ? (winzReceived >= data.winzInvoiced ? `WINZ has paid ${money(Math.round((winzReceived - data.winzInvoiced) * 100) / 100)} more than that.` : `${money(Math.round((data.winzInvoiced - winzReceived) * 100) / 100)} of it hasn't been received yet.`) : ""}
          </p>
          <p className="mt-1 text-charcoal/70">
            A WINZ payment is stored against WINZ, not a family. It doesn&apos;t change any family&apos;s balance, because each invoice already takes the subsidy off what the family pays.
          </p>
        </section>
      )}

      {(view === "awaiting" || view === "suggested" || view === "checking") && winzLooking.length > 0 && (
        <div role="note" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-lilac-200 bg-lilac-50 px-4 py-3 text-sm text-charcoal" data-winz-hint>
          <span>
            {winzLooking.length} waiting {winzLooking.length === 1 ? "payment looks" : "payments look"} like Work and Income (WINZ): {money(Math.round(winzLooking.reduce((n, row) => n + row.r.amount, 0) * 100) / 100)}. Tick them, check the list, then record them as WINZ payments.
          </span>
          <button
            type="button"
            className="btn-secondary h-10"
            data-winz-tick
            onClick={() => {
              setView("awaiting");
              setSelected(new Set(winzLooking.map((row) => row.r.id)));
            }}
          >
            Tick {winzLooking.length === 1 ? "it" : `all ${winzLooking.length}`}
          </button>
        </div>
      )}

      {selectable.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-charcoal/10 bg-white px-4 py-2 text-sm" data-bulk>
          <label className="flex min-h-10 cursor-pointer items-center gap-2 text-charcoal">
            <input
              type="checkbox"
              className="h-5 w-5 accent-charcoal"
              checked={selectedShown.length > 0 && selectedShown.length === selectable.length}
              ref={(el) => {
                if (el) el.indeterminate = selectedShown.length > 0 && selectedShown.length < selectable.length;
              }}
              onChange={(e) => setSelected(e.target.checked ? new Set(selectable) : new Set())}
              data-select-all
            />
            {selectedShown.length > 0 ? `${selectedShown.length} selected` : `Select all ${selectable.length} shown`}
          </label>
          {selectedShown.length > 0 && (
            <div className="ml-auto flex gap-2">
              <button type="button" className="btn-ghost h-10" onClick={() => setSelected(new Set())}>
                Clear
              </button>
              {view !== "winz" && (
                <button type="button" className="btn-secondary h-10" onClick={() => mark(selectedShown, "winz")} data-bulk-winz>
                  {`Record ${selectedShown.length} as WINZ ${selectedShown.length === 1 ? "payment" : "payments"}`}
                </button>
              )}
              <button type="button" className="btn-primary h-10" onClick={() => setNotFees(selectedShown, !bulkRestore)} data-bulk-action>
                {bulkRestore ? `Restore ${selectedShown.length}` : `Mark ${selectedShown.length} not fees`}
              </button>
            </div>
          )}
        </div>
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
              : view === "winz"
                ? "No WINZ payments recorded yet. On a waiting payment from Work and Income, choose “WINZ payment”."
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
              <li
                key={r.id}
                data-receipt={r.id}
                className={cn("flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-start sm:gap-4 sm:px-5", selected.has(r.id) && "bg-lilac-50")}
              >
                <div className="flex items-start gap-3 sm:shrink-0">
                {selectable.includes(r.id) && (
                  <label className="-m-2 flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center">
                    <span className="sr-only">
                      Select {money(r.amount)} from {r.payerName ?? "unknown payer"}
                    </span>
                    <input type="checkbox" className="h-5 w-5 accent-charcoal" checked={selected.has(r.id)} onChange={() => toggle(r.id)} data-select />
                  </label>
                )}
                <div className="flex flex-1 items-baseline justify-between gap-3 sm:w-32 sm:flex-none sm:flex-col sm:items-start sm:gap-0.5">
                  <span className="text-base font-semibold text-charcoal">{money(r.amount)}</span>
                  <span className="text-sm text-charcoal/70">{fmtDate(r.date)}</span>
                </div>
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
                      {v === "winz" ? "WINZ subsidy payment — stored against WINZ, not a family" : `Not fees${r.notFeesReason ? `: ${r.notFeesReason}` : ""}`}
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
                    <>
                      <button type="button" className="btn-secondary h-10 flex-1 justify-center sm:flex-none" onClick={() => setOpened({ id: r.id, mode: "review" })} data-review>
                        Review
                      </button>
                      <button type="button" className="btn-ghost h-10 flex-1 justify-center sm:flex-none" onClick={() => mark([r.id], "winz")} data-winz>
                        WINZ payment
                      </button>
                      <button type="button" className="btn-ghost h-10 flex-1 justify-center sm:flex-none" onClick={() => setNotFees([r.id], true)} data-not-fees>
                        Not fees
                      </button>
                    </>
                  )}
                  {r.state === "not_fees" && (
                    <button type="button" className="btn-secondary h-10 flex-1 justify-center sm:flex-none" onClick={() => mark([r.id], "pending")} data-restore>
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
