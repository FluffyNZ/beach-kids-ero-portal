"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClearDraftsButton } from "@/components/finances/clear-drafts";
import { Drawer } from "@/components/ui/drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips, SearchField } from "@/components/finances/finance-page";
import { InvoiceActions, InvoiceDetailBody } from "@/components/finances/invoice-detail";
import { BulkInvoiceBar, BulkResultNotice, DeliveryStatus, EmailStatus, InvoiceOverviewCards } from "@/components/finances/invoice-workflow-ui";
import { formatCurrency, cn } from "@/lib/utils";
import {
  INVOICE_STATE_LABEL,
  INVOICE_STATE_TONE,
  fmtDate,
  fmtWeek,
  invoiceBalance,
  invoiceMatchesFilter,
  invoiceState,
  type InvoiceFilterKey,
} from "@/lib/finance-format";
import { TAB_LABEL, TAB_ORDER, deliveryState, invoiceOverview, tabCounts, tabFromParam, tabOf, type InvoiceTab, type PaymentFilter } from "@/lib/invoices/workflow";
import type { BulkInvoiceResult } from "@/lib/actions/invoice-workflow";
import type { Invoice } from "@/lib/types";

export type InvoiceFilter = InvoiceFilterKey;
type Issued = "all" | "month" | "3months";
const PAGE_SIZE = 25;
const PAYMENT_OPTIONS: Array<{ value: PaymentFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "unpaid", label: "Unpaid" },
  { value: "overdue", label: "Overdue" },
  { value: "paid", label: "Paid" },
];

const SHOW_EVENT = "invoices:show-payment";

/** The two headline figures above the list. Each is a button: pressing it shows exactly the invoices that make up the figure, so you can see who they are. */
export function InvoiceBalanceFigures({ unpaid, unpaidCount, overdue, overdueCount, asOf }: { unpaid: number; unpaidCount: number; overdue: number; overdueCount: number; asOf: string }) {
  const show = (payment: PaymentFilter) => window.dispatchEvent(new CustomEvent(SHOW_EVENT, { detail: payment }));
  const card = "flex flex-col gap-1 px-5 py-4 text-left transition-colors hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal";
  return (
    <div className="grid grid-cols-1 divide-y divide-charcoal/10 overflow-hidden rounded-2xl border border-charcoal/10 bg-white sm:grid-cols-2 sm:divide-x sm:divide-y-0" data-invoice-figures>
      <button type="button" className={card} data-figure-show="unpaid" onClick={() => show("unpaid")}>
        <span className="text-sm font-medium text-charcoal">Unpaid invoices</span>
        <span className="text-2xl font-semibold tabular-nums tracking-tight text-charcoal">{formatCurrency(unpaid)}</span>
        <span className="text-xs text-charcoal/70">Issued and not yet paid, as of {fmtDate(asOf)}. Family credit isn&apos;t taken off here.</span>
        <span className="text-sm font-medium text-lilac-700">{unpaidCount ? `See the ${unpaidCount === 1 ? "invoice" : `${unpaidCount} invoices`} and who they're for →` : "None unpaid"}</span>
      </button>
      <button type="button" className={card} data-figure-show="overdue" onClick={() => show("overdue")}>
        <span className="flex items-center gap-2 text-sm font-medium text-charcoal">
          {overdue > 0 && <span aria-hidden="true" className="h-2 w-2 rounded-full bg-status-action" />}
          Overdue
        </span>
        <span className="text-2xl font-semibold tabular-nums tracking-tight text-charcoal">{formatCurrency(overdue)}</span>
        <span className="text-xs text-charcoal/70">Part of unpaid invoices, past the due date</span>
        <span className="text-sm font-medium text-lilac-700">{overdueCount ? `See the ${overdueCount === 1 ? "invoice" : `${overdueCount} invoices`} and who they're for →` : "None overdue"}</span>
      </button>
    </div>
  );
}

function setUrlParam(key: string, value: string | null) {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set(key, value);
  else url.searchParams.delete(key);
  window.history.replaceState(window.history.state, "", url.toString());
}

/** Invoices by where they are in the weekly workflow (Drafts → Approved →
 * Scheduled → Sent, or Failed), with payment status shown separately.
 * Unsent invoices can be ticked and approved, scheduled or sent together;
 * opening one shows its breakdown, history and actions. */
export function InvoiceList({
  invoices,
  today,
  initialFilter,
  initialInvoiceId,
  workflowReady = true,
  testAddresses = [],
  nowIso,
  canClearDrafts = false,
  openClearDrafts = false,
  initialWeek = null,
}: {
  invoices: Invoice[];
  today: string;
  initialFilter?: string;
  initialInvoiceId: string | null;
  workflowReady?: boolean;
  testAddresses?: string[];
  nowIso?: string;
  /** An admin login with the 0160 update: shows Clear drafts on the Drafts tab. */
  canClearDrafts?: boolean;
  /** Arrived from "Clear drafts for these weeks": open the review straight away. */
  openClearDrafts?: boolean;
  /** Arrived from a week in Fees: show that service week's invoices (p210). */
  initialWeek?: string | null;
}) {
  const [now, setNow] = useState(() => (nowIso ? new Date(nowIso) : new Date()));
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, [invoices]);

  const initial = useMemo(() => tabFromParam(initialFilter, tabCounts(invoices, now)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [tab, setTab] = useState<InvoiceTab>(initial.tab);
  const [payment, setPayment] = useState<PaymentFilter>(initial.payment);
  const [query, setQuery] = useState("");
  const [issued, setIssued] = useState<Issued>("all");
  // The service week an invoice is for: not the same thing as the date it was issued.
  const weeks = useMemo(() => Array.from(new Set(invoices.map((i) => i.week_start_date))).sort().reverse().slice(0, 26), [invoices]);
  const [week, setWeek] = useState<string>(initialWeek && invoices.some((i) => i.week_start_date === initialWeek) ? initialWeek : "all");
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(initialInvoiceId && invoices.some((i) => i.id === initialInvoiceId) ? initialInvoiceId : null);
  const [result, setResult] = useState<{ kind: "success" | "error"; message: string } | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [bulkResult, setBulkResult] = useState<BulkInvoiceResult | null>(null);

  const issuedFrom = useMemo(() => {
    if (issued === "all") return null;
    const [y, m] = today.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 - (issued === "month" ? 0 : 2), 1));
    return d.toISOString().slice(0, 10);
  }, [issued, today]);

  // Search and the issued-date range apply first; the tab counts and rows
  // are then worked out from that same set, so each count matches its tab.
  const q = query.trim().toLowerCase();
  const inScope = invoices.filter((i) => {
    if (issuedFrom && i.issued_date < issuedFrom) return false;
    if (week !== "all" && i.week_start_date !== week) return false;
    if (!q) return true;
    return (
      i.invoice_number.toLowerCase().includes(q) ||
      i.bill_payer_name.toLowerCase().includes(q) ||
      i.line_items.some((li) => li.child_name.toLowerCase().includes(q))
    );
  });
  const counts = tabCounts(inScope, now);
  const overview = invoiceOverview(invoices, now);
  const inTab = inScope.filter((i) => tab === "all" || tabOf(deliveryState(i, now)) === tab);
  const paymentCounts = Object.fromEntries(
    PAYMENT_OPTIONS.map((o) => [o.value, inTab.filter((i) => o.value === "all" || invoiceMatchesFilter(i, o.value, today)).length])
  ) as Record<PaymentFilter, number>;
  const filtered = tab === "sent" && payment !== "all" ? inTab.filter((i) => invoiceMatchesFilter(i, payment, today)) : inTab;
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pages - 1);
  const rows = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const open = openId ? invoices.find((i) => i.id === openId) ?? null : null;

  // Only unsent invoices can be ticked (nothing here changes sent ones).
  const tickable = (i: Invoice) => workflowReady && i.status === "draft";
  const tickableRows = filtered.filter(tickable);
  const selected = invoices.filter((i) => ticked.has(i.id) && tickable(i));
  const allTicked = tickableRows.length > 0 && tickableRows.every((i) => ticked.has(i.id));

  useEffect(() => setPage(0), [tab, payment, q, issued, week]);
  // Ticks that no longer match an unsent invoice (sent, voided) drop off.
  useEffect(() => {
    setTicked((prev) => {
      const next = new Set(Array.from(prev).filter((id) => invoices.some((i) => i.id === id && i.status === "draft")));
      return next.size === prev.size ? prev : next;
    });
  }, [invoices]);

  // A headline figure was pressed: show the issued invoices behind it, for every week, and bring the list into view.
  const listRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const show = (e: Event) => {
      const v = (e as CustomEvent).detail as PaymentFilter;
      setTab("sent");
      setPayment(v);
      setQuery("");
      setIssued("all");
      setWeek("all");
      setTicked(new Set());
      setUrlParam("status", v);
      setUrlParam("week", null);
      listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    window.addEventListener(SHOW_EVENT, show);
    return () => window.removeEventListener(SHOW_EVENT, show);
  }, []);

  const chooseTab = (t: InvoiceTab) => {
    setTab(t);
    setPayment("all");
    setTicked(new Set());
    setUrlParam("status", t);
  };
  const toggle = (id: string) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setTicked(allTicked ? new Set() : new Set(tickableRows.map((i) => i.id)));

  const openInvoice = (id: string) => {
    setResult(null);
    setOpenId(id);
    setUrlParam("invoice", id);
  };
  const close = useCallback(() => {
    setOpenId(null);
    setResult(null);
    setUrlParam("invoice", null);
  }, []);

  return (
    <div className="flex flex-col gap-4">
      {workflowReady ? (
        <InvoiceOverviewCards overview={overview} onOpen={chooseTab} active={tab} />
      ) : (
        <div role="note" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal" data-workflow-missing>
          <p className="font-medium">Approving and scheduling invoices needs a database update.</p>
          <p className="mt-0.5">Run supabase/migrations/0098_invoice_workflow.sql in the Supabase SQL Editor. Until then invoices can be viewed, tested and paid as before, but not sent.</p>
        </div>
      )}

      <section ref={listRef} aria-label="Invoices" className="flex scroll-mt-4 flex-col rounded-2xl border border-charcoal/10 bg-white">
        <div role="tablist" aria-label="Invoice workflow" className="flex gap-1 overflow-x-auto border-b border-charcoal/10 px-3 pt-2 sm:px-4">
          {TAB_ORDER.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              data-tab={t}
              onClick={() => chooseTab(t)}
              className={cn(
                "flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2 pb-2.5 pt-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal",
                tab === t ? "border-lilac-600 text-charcoal" : "border-transparent text-charcoal/60 hover:text-charcoal"
              )}
            >
              {TAB_LABEL[t]}
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-xs tabular-nums",
                  t === "failed" && counts.failed > 0 ? "bg-status-actionBg text-charcoal" : tab === t ? "bg-lilac-100 text-charcoal" : "bg-charcoal/[0.06] text-charcoal/70"
                )}
              >
                {counts[t]}
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-3 border-b border-charcoal/10 px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center gap-3">
            <SearchField id="invoice-search" label="Search invoices" value={query} onChange={setQuery} placeholder="Invoice number, family or child" />
            <div className="flex items-center gap-2">
              <label htmlFor="invoice-week" className="text-sm text-charcoal/70">
                Service week
              </label>
              <select
                id="invoice-week"
                className="input w-auto py-1.5"
                value={week}
                onChange={(e) => {
                  setWeek(e.target.value);
                  setUrlParam("week", e.target.value === "all" ? null : e.target.value);
                }}
              >
                <option value="all">Any week</option>
                {weeks.map((w) => (
                  <option key={w} value={w}>
                    {fmtWeek(w)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="invoice-issued" className="text-sm text-charcoal/70">
                Issued date
              </label>
              <select id="invoice-issued" className="input w-auto py-1.5" value={issued} onChange={(e) => setIssued(e.target.value as Issued)}>
                <option value="all">Any time</option>
                <option value="month">This month</option>
                <option value="3months">Last 3 months</option>
              </select>
            </div>
            {/* Stays in place after the last draft is cleared, so the result can be read. */}
            {canClearDrafts && (tab === "drafts" || openClearDrafts) && (
              <div className="sm:ml-auto">
                <ClearDraftsButton tickedIds={selected.map((i) => i.id)} autoOpen={openClearDrafts} />
              </div>
            )}
          </div>
          {tab === "sent" && (
            <FilterChips
              label="Payment status"
              options={PAYMENT_OPTIONS.map((o) => ({ ...o, count: paymentCounts[o.value] }))}
              value={payment}
              onChange={(v) => {
                setPayment(v);
                setUrlParam("status", v === "all" ? "sent" : v);
              }}
            />
          )}
        </div>

        {selected.length > 0 && <BulkInvoiceBar selected={selected} now={now} onDone={setBulkResult} onClear={() => setTicked(new Set())} />}
        {bulkResult && <BulkResultNotice result={bulkResult} onClose={() => setBulkResult(null)} />}

        {filtered.length === 0 ? (
          <EmptyState
            title={invoices.length === 0 ? "No invoices yet" : `No ${TAB_LABEL[tab].toLowerCase()} invoices`}
            description={
              invoices.length === 0
                ? "Create drafts from Fees once a week's fees are ready."
                : tab === "drafts"
                ? "New drafts appear here — from Fees, or the weekly automatic drafts."
                : "Try another tab, search or date."
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-sm">
                <thead>
                  <tr className="border-b border-charcoal/10 text-left text-xs font-medium text-charcoal/70">
                    <th scope="col" className="w-10 pl-4 pr-1 py-2.5">
                      {tickableRows.length > 0 && (
                        <input
                          type="checkbox"
                          aria-label={allTicked ? "Untick all" : `Tick all ${tickableRows.length}`}
                          data-tick-all
                          checked={allTicked}
                          onChange={toggleAll}
                          className="h-4 w-4 rounded border-charcoal/30 accent-lilac-600"
                        />
                      )}
                    </th>
                    <th scope="col" className="px-3 py-2.5">Invoice</th>
                    <th scope="col" className="px-3 py-2.5">Family account</th>
                    <th scope="col" className="px-3 py-2.5">Billing week</th>
                    <th scope="col" className="px-3 py-2.5">Due date</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Amount</th>
                    <th scope="col" className="px-3 py-2.5">Stage</th>
                    <th scope="col" className="px-3 py-2.5">Email</th>
                    <th scope="col" className="px-3 py-2.5 pr-5">Payment</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((inv) => {
                    const state = invoiceState(inv, today);
                    const balance = invoiceBalance(inv);
                    const issued = inv.status === "sent" || inv.status === "paid";
                    return (
                      <tr
                        key={inv.id}
                        data-invoice-row={inv.invoice_number}
                        className={cn("border-b border-charcoal/10 last:border-0 hover:bg-lilac-50", (inv.id === openId || ticked.has(inv.id)) && "bg-lilac-50")}
                      >
                        <td className="pl-4 pr-1 py-2.5 align-top">
                          {tickable(inv) && (
                            <input
                              type="checkbox"
                              aria-label={`Tick ${inv.invoice_number} (${inv.bill_payer_name})`}
                              data-tick={inv.invoice_number}
                              checked={ticked.has(inv.id)}
                              onChange={() => toggle(inv.id)}
                              className="mt-0.5 h-4 w-4 rounded border-charcoal/30 accent-lilac-600"
                            />
                          )}
                        </td>
                        <th scope="row" className="whitespace-nowrap px-3 py-2.5 text-left align-top">
                          <button
                            type="button"
                            onClick={() => openInvoice(inv.id)}
                            className="font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal"
                          >
                            {inv.invoice_number}
                          </button>
                        </th>
                        <td className="px-3 py-2.5 align-top text-charcoal">
                          {inv.bill_payer_name}
                          <span className="block max-w-[16rem] truncate text-xs text-charcoal/70">{inv.line_items.map((l) => l.child_name).join(", ") || "No children"}</span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 align-top text-charcoal">{fmtWeek(inv.week_start_date)}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 align-top text-charcoal">{fmtDate(inv.due_date)}</td>
                        <td className="px-3 py-2.5 text-right align-top tabular-nums">{formatCurrency(inv.total_due)}</td>
                        <td className="px-3 py-2.5 align-top">
                          <DeliveryStatus invoice={inv} now={now} stageOnly />
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <EmailStatus invoice={inv} now={now} />
                        </td>
                        <td className="px-3 py-2.5 pr-5 align-top">
                          {issued ? (
                            <div className="flex flex-col items-start gap-0.5" data-payment={state}>
                              <StatusPill tone={INVOICE_STATE_TONE[state]}>{INVOICE_STATE_LABEL[state]}</StatusPill>
                              {balance !== null && balance > 0 && <span className="text-xs tabular-nums text-charcoal/70">{formatCurrency(balance)} owed</span>}
                            </div>
                          ) : (
                            <span className="text-xs text-charcoal/70" title={inv.cleared_reason ?? undefined}>{inv.status === "void" ? (inv.cleared_at ? "Draft cleared, never sent" : "—") : "Not owed until issued"}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal/70">
              <p>
                Showing {safePage * PAGE_SIZE + 1}–{Math.min(filtered.length, (safePage + 1) * PAGE_SIZE)} of {filtered.length}
              </p>
              {pages > 1 && (
                <div className="flex items-center gap-2">
                  <button type="button" className="btn-secondary px-3 py-1" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>
                    Previous
                  </button>
                  <span>
                    Page {safePage + 1} of {pages}
                  </span>
                  <button type="button" className="btn-secondary px-3 py-1" disabled={safePage >= pages - 1} onClick={() => setPage(safePage + 1)}>
                    Next
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        <Drawer
          open={open !== null}
          onRequestClose={close}
          title={open ? `Invoice ${open.invoice_number}` : "Invoice"}
          description={open ? `${open.bill_payer_name} · ${formatCurrency(open.total_due)}` : undefined}
          footer={open ? <InvoiceActions invoice={open} today={today} now={now} workflowReady={workflowReady} onResult={setResult} /> : undefined}
        >
          {open && <InvoiceDetailBody invoice={open} today={today} now={now} result={result} workflowReady={workflowReady} testAddresses={testAddresses} onResult={setResult} />}
        </Drawer>
      </section>
    </div>
  );
}
