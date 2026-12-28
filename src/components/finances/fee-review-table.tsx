"use client";

import { Fragment, useMemo, useRef, useState } from "react";
import { NoFeeChildButton } from "@/components/finances/holiday-fees";
import { noChargeText } from "@/lib/fees/pause";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { StatusPill, type PillTone } from "@/components/ui/status-pill";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips, SearchField } from "@/components/finances/finance-page";
import { createDraftInvoice, createDraftInvoices, type BulkDraftResult } from "@/lib/actions/invoices";
import { bulkDraftSummary, canDraft } from "@/lib/invoices/workflow";
import { formatCurrency, cn } from "@/lib/utils";
import { DAY_SHORT } from "@/lib/fees/agreement";
import { INVOICE_STATE_LABEL, fmtWeek, plural } from "@/lib/finance-format";
import type { FeeReviewRow, FeeReviewStatus } from "@/lib/data/finance-hub";

const STATUS: Record<FeeReviewStatus, { label: string; tone: PillTone }> = {
  ready: { label: "Ready to invoice", tone: "ready" },
  invoiced: { label: "Invoiced", tone: "neutral" },
  changed: { label: "Changed since invoiced", tone: "attention" },
  unlinked: { label: "No family account", tone: "action" },
  on_hold: { label: "20 Hours ECE to confirm", tone: "attention" },
  paused: { label: "Fees paused · no charge", tone: "neutral" },
  no_fee: { label: "No fees this week", tone: "neutral" },
};

type Filter = "all" | FeeReviewStatus;

function hrs(n: number) {
  return `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, "")} h`;
}

function DraftButton({ billPayerId, weekStart, held = false }: { billPayerId: string; weekStart: string; held?: boolean }) {
  const router = useRouter();
  const busy = useRef(false);
  const [state, setState] = useState<"idle" | "saving" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function draft() {
    if (busy.current) return;
    busy.current = true;
    setState("saving");
    setError(null);
    try {
      const { id } = await createDraftInvoice(billPayerId, weekStart);
      router.push(`/finances/invoices?invoice=${id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't draft this invoice.");
      setState("error");
      busy.current = false;
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button type="button" className="btn-primary px-3 py-1.5" disabled={state === "saving"} onClick={draft}>
        {state === "saving" ? "Drafting…" : held ? "Draft invoice (flagged until confirmed)" : "Draft invoice"}
      </button>
      {error && (
        <p role="alert" className="text-sm text-charcoal">
          <span className="font-medium text-status-action">Not drafted.</span> {error}
        </p>
      )}
    </div>
  );
}

/** The bar shown when family accounts are ticked: what will be drafted, and the button. */
function BulkDraftBar({
  rows,
  ticked,
  weekStart,
  onClear,
}: {
  rows: FeeReviewRow[];
  ticked: Set<string>;
  weekStart: string;
  onClear: () => void;
}) {
  const router = useRouter();
  const busy = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<BulkDraftResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const summary = bulkDraftSummary(rows, ticked);
  const picked = rows.filter((r) => ticked.has(r.key) && canDraft(r));

  async function create() {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      const r = await createDraftInvoices(weekStart, picked.map((p) => p.billPayerId as string));
      setResult(r);
      setConfirming(false);
      onClear();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nothing was drafted. Try again.");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  if (!summary.families && !result) return null;
  return (
    <div className="flex flex-col gap-3 border-b border-charcoal/10 bg-lilac-50 px-4 py-3 sm:px-5" data-fee-bulk-bar>
      {result && (
        <div role={result.failed.length ? "alert" : "status"} data-bulk-draft-result className={cn("rounded-xl px-3 py-2 text-sm text-charcoal", result.failed.length ? "border border-status-action/40 bg-status-actionBg" : "bg-status-readyBg")}>
          <p>
            {result.created.length} draft {result.created.length === 1 ? "invoice" : "invoices"} created
            {result.skipped.length ? `, ${result.skipped.length} skipped` : ""}
            {result.failed.length ? `, ${result.failed.length} failed` : ""}. Nothing has been sent.{" "}
            {result.created.length > 0 && (
              <Link href="/finances/invoices?status=drafts" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                Review and approve them in Invoices
              </Link>
            )}
          </p>
          {[...result.skipped, ...result.failed].length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-xs text-charcoal/80">
              {[...result.failed.map((f) => ({ ...f, kind: "Failed" })), ...result.skipped.map((f) => ({ ...f, kind: "Skipped" }))].map((f) => (
                <li key={`${f.kind}-${f.billPayerId}`}>
                  {f.kind}: {f.familyName} — {f.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {summary.families > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-charcoal" data-bulk-summary>
            <span className="font-medium">{plural(summary.families, "family account")}</span>
            <span>Billing period {fmtWeek(weekStart)}</span>
            <span>Total {formatCurrency(summary.total)}</span>
            <span className={summary.attention.length ? "font-medium text-status-action" : "text-charcoal/70"}>
              {summary.attention.length ? `${plural(summary.attention.length, "account")} need${summary.attention.length === 1 ? "s" : ""} attention` : "None need attention"}
            </span>
          </div>
          {!confirming ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary px-3 py-1.5" data-create-drafts onClick={() => setConfirming(true)}>
                Create {summary.families} draft {summary.families === 1 ? "invoice" : "invoices"}…
              </button>
              <button type="button" className="btn-ghost px-2 py-1.5 text-sm" onClick={onClear}>
                Clear
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2 rounded-xl border border-charcoal/10 bg-white p-3" data-confirm-drafts>
              <p className="text-sm text-charcoal">
                Create draft invoices for {plural(summary.families, "family account")} for {fmtWeek(weekStart)}, totalling {formatCurrency(summary.total)}? Drafts aren&apos;t sent or owed — you approve them in Invoices first. Families that already have an invoice for this week are skipped.
              </p>
              {summary.attention.length > 0 && (
                <div className="text-sm text-charcoal">
                  <p className="font-medium">Check before approving:</p>
                  <ul className="list-disc pl-5 text-charcoal/80">
                    {summary.attention.map((a) => (
                      <li key={a.key}>
                        {a.familyName} — {a.reasons.join("; ")}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {error && (
                <p role="alert" className="text-sm text-status-action">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" className="btn-secondary" disabled={saving} onClick={() => setConfirming(false)}>
                  Cancel
                </button>
                <button type="button" className="btn-primary" data-confirm-create disabled={saving} onClick={create}>
                  {saving ? "Creating…" : `Create ${summary.families} draft${summary.families === 1 ? "" : "s"}`}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Breakdown({ row, weekStart, historical = false, paused = false }: { row: FeeReviewRow; weekStart: string; historical?: boolean; paused?: boolean }) {
  return (
    <div className="flex flex-col gap-4 bg-canvas/60 px-4 py-4 sm:px-5">
      <div className="overflow-x-auto rounded-xl border border-charcoal/10 bg-white">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-charcoal/10 text-left text-xs font-medium text-charcoal/70">
              <th scope="col" className="px-3 py-2">Child</th>
              <th scope="col" className="px-3 py-2 text-right">Fee hours</th>
              <th scope="col" className="px-3 py-2 text-right">20 Hours ECE</th>
              <th scope="col" className="px-3 py-2 text-right">Chargeable</th>
              <th scope="col" className="px-3 py-2 text-right">Rate</th>
              <th scope="col" className="px-3 py-2 text-right">Sibling discount</th>
              <th scope="col" className="px-3 py-2 text-right">Fee</th>
              <th scope="col" className="px-3 py-2 text-right">WINZ</th>
              <th scope="col" className="px-3 py-2 text-right">Family pays</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-charcoal/10">
            {row.children.map((c) =>
              c.fee_status === "needs_checking" ? (
                <tr key={c.child_id} className="bg-status-attentionBg/50" data-held-child={c.child_id}>
                  <th scope="row" className="px-3 py-2 text-left font-medium text-charcoal">
                    <Link href={`/children/${c.child_id}?tab=invoices#fee-settings`} className="hover:underline">
                      {c.full_name}
                    </Link>
                    <span className="block text-xs font-normal text-charcoal/70">{c.room_name ?? "No room"}</span>
                  </th>
                  <td colSpan={8} className="px-3 py-2 text-sm text-charcoal">
                    <span className="font-semibold">Fee needs checking</span> — {(c.fee_problems ?? []).join(" ")} Not included in the totals.{" "}
                    <Link href={`/children/${c.child_id}?tab=invoices#fee-settings`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                      Fee settings
                    </Link>
                  </td>
                </tr>
              ) : (
              <tr key={c.child_id}>
                <th scope="row" className="px-3 py-2 text-left font-medium text-charcoal">
                  <Link href={`/children/${c.child_id}?tab=bookings`} className="hover:underline">
                    {c.full_name}
                  </Link>
                  <span className="block text-xs font-normal text-charcoal/70">
                    {c.room_name ?? "No room"} · {c.is_estimated ? "booked hours" : "hours entered for the week"}
                  </span>
                  {(c.day_notes ?? []).map((d) => (
                    <span key={d.day} className="block text-xs font-normal text-charcoal/80" data-day-note={d.kind}>{DAY_SHORT[d.day]}: {d.note}</span>
                  ))}
                  {c.no_charge && (
                    <span className="block text-xs font-medium text-lilac-700" data-no-charge={c.no_charge.kind}>
                      {noChargeText(c.no_charge)}
                    </span>
                  )}
                  {!c.no_charge && !historical && !row.invoice && c.fee_total > 0 && <NoFeeChildButton childId={c.child_id} week={weekStart} className="mt-0.5 block text-left text-xs font-medium text-lilac-700 underline-offset-4 hover:underline" />}
                  {c.fee_status === "estimate" && !c.no_charge && (
                    <Link href={`/children/${c.child_id}?tab=invoices`} className="mt-0.5 inline-block rounded-full bg-status-attentionBg px-2 py-0.5 text-xs font-medium text-charcoal underline-offset-4 hover:underline" data-estimate-child={c.child_id}>
                      Estimate — confirm 20 Hours ECE
                    </Link>
                  )}
                </th>
                <td className="px-3 py-2 text-right tabular-nums">{hrs(c.fee_hours ?? c.calc?.countedHours ?? c.weekly_hours)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{c.ece_free_hours > 0 ? `−${hrs(c.ece_free_hours)}` : "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{hrs(c.chargeable_hours)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(c.hourly_rate)}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {c.sibling_discount_amount > 0 ? `−${formatCurrency(c.sibling_discount_amount)}` : "—"}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {formatCurrency(c.fee_total)}
                  {c.no_charge && c.no_charge.amount > 0 && <span className="block text-xs text-charcoal/70" data-usual-fee>usual {formatCurrency(c.no_charge.amount)}</span>}
                  {c.is_special_override && <span className="block text-xs text-charcoal/70">Fixed weekly fee</span>}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {c.winz_payment > 0 ? `−${formatCurrency(c.winz_payment)}` : "—"}
                  {!c.no_charge && (c.winz_on_file ?? 0) > c.winz_payment + 0.004 && (
                    <span className="block text-xs text-status-action" data-winz-over-fee>
                      {formatCurrency(c.winz_on_file ?? 0)} on file — more than the fee
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatCurrency(c.parent_pays)}</td>
              </tr>
              )
            )}
          </tbody>
          <tfoot>
            <tr className="border-t border-charcoal/20">
              <th scope="row" colSpan={6} className="px-3 py-2 text-left text-sm font-semibold">
                Total
              </th>
              <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatCurrency(row.feeTotal)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{row.winz > 0 ? `−${formatCurrency(row.winz)}` : "—"}</td>
              <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatCurrency(row.parentPays)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {paused && row.invoice && (row.invoice.state === "draft" || row.invoice.state === "void") && (
        <p className="text-sm text-charcoal" data-paused-draft>
          Fees are paused for this week, so {row.invoice.number} can&apos;t be approved or sent.{" "}
          <Link href="/finances/invoices?status=drafts&clear=1" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
            Clear it from Drafts
          </Link>
        </p>
      )}
      {row.status === "changed" && row.invoice && !paused && (
        <p className="text-sm text-charcoal">
          {row.invoice.number} was issued for {formatCurrency(row.invoice.total)}; the current fees come to {formatCurrency(row.parentPays)}.
          The invoice keeps its original amount — void and redraft it only if it should change.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {row.billPayerId && !row.invoice && !historical && row.status !== "paused" && row.status !== "no_fee" && <DraftButton billPayerId={row.billPayerId} weekStart={weekStart} held={row.status === "on_hold"} />}
        {row.invoice && (
          <Link href={`/finances/invoices?invoice=${row.invoice.id}`} className="btn-secondary px-3 py-1.5">
            Open {row.invoice.number}
          </Link>
        )}
        {!row.invoice && !historical && (
          <Link href={`/children/hours?week=${weekStart}`} className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
            Change hours for this week
          </Link>
        )}
        {row.billPayerId ? (
          <Link href={`/finances/clients/${row.billPayerId}`} className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
            Family account
          </Link>
        ) : (
          <p className="text-sm text-charcoal/70">Link each child to a family account from their profile before invoicing.</p>
        )}
        {row.billPayerId && !row.email && <p className="text-sm text-charcoal/70">No email on file — the invoice can be drafted but not emailed.</p>}
      </div>
    </div>
  );
}

/** One row per family account for the selected week, with the per-child
 * calculation in an expandable breakdown. Amounts come straight from the
 * existing fee calculation; nothing here changes them. */
export function FeeReviewTable({
  rows,
  weekStart,
  initialFilter,
  historical = false,
  paused = false,
  noDrafting = false,
}: {
  rows: FeeReviewRow[];
  weekStart: string;
  initialFilter?: Filter;
  /** Weekly fees are paused for this week (0160): nothing can be drafted. */
  paused?: boolean;
  /** Pauses or waivers couldn't be read: drafting is held until they can. */
  noDrafting?: boolean;
  /** One of the weeks copied for the move to Earlydesk: invoiced from Starting balances, never drafted (or emailed) from here. */
  historical?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>(initialFilter ?? "all");
  const [open, setOpen] = useState<Set<string>>(() => new Set(initialFilter === "unlinked" ? ["unlinked"] : []));
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [showBar, setShowBar] = useState(false);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: rows.length, ready: 0, invoiced: 0, changed: 0, unlinked: 0, on_hold: 0, paused: 0, no_fee: 0 };
    rows.forEach((r) => (c[r.status] += 1));
    return c;
  }, [rows]);

  const q = query.trim().toLowerCase();
  const visible = rows.filter(
    (r) =>
      (filter === "all" || r.status === filter) &&
      (!q || r.familyName.toLowerCase().includes(q) || r.children.some((c) => c.full_name.toLowerCase().includes(q)))
  );

  const draftable = historical || noDrafting ? [] : visible.filter(canDraft);
  const allTicked = draftable.length > 0 && draftable.every((r) => ticked.has(r.key));
  // Ticks for accounts that have since been invoiced drop off.
  const liveTicked = new Set(Array.from(ticked).filter((k) => rows.some((r) => r.key === k && canDraft(r))));
  const tick = (key: string) => {
    setShowBar(true);
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const tickAll = () => {
    setShowBar(true);
    setTicked(allTicked ? new Set() : new Set(draftable.map((r) => r.key)));
  };
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const filterOptions: Array<{ value: Filter; label: string; count: number }> = [
    { value: "all", label: "All", count: counts.all },
    { value: "on_hold", label: "20 Hours ECE to confirm", count: counts.on_hold },
    { value: "ready", label: "Ready to invoice", count: counts.ready },
    { value: "invoiced", label: "Invoiced", count: counts.invoiced },
    { value: "changed", label: "Changed since invoiced", count: counts.changed },
    { value: "unlinked", label: "No family account", count: counts.unlinked },
    { value: "paused", label: "Fees paused", count: counts.paused },
    { value: "no_fee", label: "No fees this week", count: counts.no_fee },
  ];

  return (
    <section aria-label="Fees by family account" className="flex flex-col rounded-2xl border border-charcoal/10 bg-white">
      <div className="flex flex-col gap-3 border-b border-charcoal/10 px-4 py-3 sm:px-5">
        <SearchField id="fee-search" label="Search fees" value={query} onChange={setQuery} placeholder="Search family or child" />
        <FilterChips label="Review status" options={filterOptions.filter((o) => o.value === "all" || o.count > 0)} value={filter} onChange={setFilter} />
        {historical && (
          <p className="text-xs text-charcoal/70" data-fees-historical>
            Invoices for this week are created from{" "}
            <Link href="/finances/transition" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              Starting balances
            </Link>
            , so they&apos;re issued without being emailed. They can&apos;t be drafted here.
          </p>
        )}
        {!historical && !noDrafting && rows.some(canDraft) && (
          <p className="text-xs text-charcoal/70">Tick family accounts to create their draft invoices together. Accounts already invoiced for this week can&apos;t be ticked.</p>
        )}
      </div>
      {showBar && <BulkDraftBar rows={rows} ticked={liveTicked} weekStart={weekStart} onClear={() => setTicked(new Set())} />}

      {visible.length === 0 ? (
        <EmptyState title={rows.length === 0 ? "No fees for this week" : "No families match"} description={rows.length === 0 ? "There are no enrolled children with fees this week." : "Try another search or status."} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-charcoal/10 text-left text-xs font-medium text-charcoal/70">
                <th scope="col" className="w-9 pl-4 pr-0 py-2.5">
                  {draftable.length > 0 && (
                    <input
                      type="checkbox"
                      data-fee-tick-all
                      aria-label={allTicked ? "Untick all" : `Tick all ${draftable.length} that can be drafted`}
                      checked={allTicked}
                      onChange={tickAll}
                      className="h-4 w-4 rounded border-charcoal/30 accent-lilac-600"
                    />
                  )}
                </th>
                <th scope="col" className="w-10 px-2 py-2.5"><span className="sr-only">Show breakdown</span></th>
                <th scope="col" className="px-3 py-2.5">Family account</th>
                <th scope="col" className="px-3 py-2.5">Children</th>
                <th scope="col" className="hidden px-3 py-2.5 md:table-cell">Billing period</th>
                <th scope="col" className="px-3 py-2.5 text-right">Family pays</th>
                <th scope="col" className="px-3 py-2.5 pr-5">Review status</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const expanded = open.has(row.key);
                const s = STATUS[row.status];
                const panelId = `fee-breakdown-${row.key}`;
                return (
                  <Fragment key={row.key}>
                    <tr className={cn("border-b border-charcoal/10 align-top", (expanded || liveTicked.has(row.key)) && "bg-lilac-50/60")} data-fee-row={row.familyName}>
                      <td className="pl-4 pr-0 py-3">
                        {!historical && !noDrafting && canDraft(row) && (
                          <input
                            type="checkbox"
                            data-fee-tick={row.familyName}
                            aria-label={`Tick ${row.familyName}`}
                            checked={liveTicked.has(row.key)}
                            onChange={() => tick(row.key)}
                            className="h-4 w-4 rounded border-charcoal/30 accent-lilac-600"
                          />
                        )}
                      </td>
                      <td className="px-2 py-2.5">
                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-controls={panelId}
                          onClick={() => toggle(row.key)}
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-charcoal hover:bg-lilac-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal"
                        >
                          <span aria-hidden="true" className={cn("inline-block transition-transform", expanded && "rotate-90")}>›</span>
                          <span className="sr-only">{expanded ? "Hide" : "Show"} breakdown for {row.familyName}</span>
                        </button>
                      </td>
                      <th scope="row" className="px-3 py-2.5 text-left font-medium text-charcoal">
                        {row.billPayerId ? (
                          <button type="button" onClick={() => toggle(row.key)} className="text-left hover:underline">
                            {row.familyName}
                          </button>
                        ) : (
                          <span className="italic">{row.familyName}</span>
                        )}
                        {row.automaticPayment && (
                          <span data-ap-badge className="ml-2 inline-block rounded-full bg-lilac-100 px-2 py-0.5 align-middle text-[11px] font-semibold text-charcoal" title="Pays by automatic payment">
                            AP
                          </span>
                        )}
                      </th>
                      <td className="px-3 py-2.5 text-charcoal">{row.children.map((c) => c.full_name).join(", ")}</td>
                      <td className="hidden whitespace-nowrap px-3 py-2.5 text-charcoal/70 md:table-cell">{fmtWeek(weekStart)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        <span className="font-semibold tabular-nums text-charcoal">{formatCurrency(row.parentPays)}</span>
                        {(row.notCharged ?? 0) > 0 && <span className="block text-xs text-charcoal/70" data-not-charged>{formatCurrency(row.notCharged ?? 0)} not charged</span>}
                        {row.winz > 0 && <span className="block text-xs text-charcoal/70">after {formatCurrency(row.winz)} WINZ</span>}
                      </td>
                      <td className="px-3 py-2.5 pr-5">
                        <StatusPill tone={s.tone}>{s.label}</StatusPill>
                        {row.invoice && (
                          <span className="mt-1 block text-xs text-charcoal/70">
                            {row.invoice.number} · {INVOICE_STATE_LABEL[row.invoice.state]}
                          </span>
                        )}
                      </td>
                    </tr>
                    {expanded && (
                      <tr id={panelId} className="border-b border-charcoal/10">
                        <td colSpan={7} className="p-0">
                          <Breakdown row={row} weekStart={weekStart} historical={historical || noDrafting} paused={paused} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
