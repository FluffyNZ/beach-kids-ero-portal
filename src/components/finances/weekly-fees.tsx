"use client";

// Weekly fees (p210): one row per family account for the billing week, with
// the stage of its invoice, the one reason that matters and the one next
// action. The details open alongside the list (full screen on a phone).
// Every amount comes from the existing fee calculation and saved invoices;
// this screen changes none of them.

import { childHref } from "@/lib/children/profile-links";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { StatusPill, type PillTone } from "@/components/ui/status-pill";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips } from "@/components/finances/finance-page";
import { NoFeeChildButton, useHolidayFees } from "@/components/finances/holiday-fees";
import { createDraftInvoice, createDraftInvoices, type BulkDraftResult } from "@/lib/actions/invoices";
import { updateDraftToRecalculated } from "@/lib/actions/weekly-fees";
import { pauseCovering, noChargeText } from "@/lib/fees/pause";
import { STAGE_LABEL, dayGroups, readyDrafts, weeklyCounts, weeklyRow, type WeeklyGroup, type WeeklyRowView, type WeeklyStage } from "@/lib/fees/weekly-view";
import { fmtDate, fmtDateTime, fmtWeek, plural } from "@/lib/finance-format";
import { replaceUrl } from "@/lib/url-state";
import { cn, formatCurrency } from "@/lib/utils";
import type { FeeReviewRow } from "@/lib/data/finance-hub";
import type { ChildWeeklyFee } from "@/lib/types";

const SHOW_EVENT = "weekly-fees:show";
type Filter = "all" | WeeklyGroup;
type Row = FeeReviewRow & { view: WeeklyRowView };
const GROUP_ORDER: Record<WeeklyGroup, number> = { needs_review: 0, ready: 1, issued: 2, no_charge: 3 };
const FILTER_LABEL: Record<Filter, string> = { all: "All", needs_review: "Needs review", ready: "Ready", issued: "Issued", no_charge: "No charge" };
const STAGE_TONE: Record<WeeklyStage, PillTone> = { none: "neutral", draft: "neutral", approved: "ready", scheduled: "ready", failed: "action", issued: "ready", not_needed: "neutral" };
const DOT: Record<WeeklyRowView["tone"], string> = { attention: "bg-status-attention", ready: "bg-status-ready", action: "bg-status-action", neutral: "bg-charcoal/40" };
const linkClass = "font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal rounded";

const hrs = (n: number) => (n === 0 ? "0" : `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, "")} h`);
const initials = (name: string) => name.split(/\s+/).filter((w) => /^[A-Za-zĀ-ſ]/.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
const firstNames = (kids: ChildWeeklyFee[]) => { const n = kids.map((c) => c.full_name.split(" ")[0]); return n.length <= 1 ? n.join("") : `${n.slice(0, -1).join(", ")} & ${n[n.length - 1]}`; };

/** An amount, or a dash when it can't be stated yet (never $0.00 for "unknown"). */
function Amount({ value, className }: { value: number | null; className?: string }) {
  if (value === null) return <span className={cn("tabular-nums", className)} data-amount-unknown><span aria-hidden="true">—</span><span className="sr-only">Not known yet</span></span>;
  return <span className={cn("tabular-nums", className)}>{formatCurrency(value)}</span>;
}

// ---------------------------------------------------------------------------
// The breakdown that opens alongside the list
// ---------------------------------------------------------------------------

function ChildBreakdown({ c, saved, weekStart, canWaive }: { c: ChildWeeklyFee; saved: number | null | undefined; weekStart: string; canWaive: boolean }) {
  const first = c.full_name.split(" ")[0];
  const fixed = c.fee_parts?.basis === "fixed" || c.is_special_override;
  const groups = dayGroups(c.week_days ?? []);
  const unchanged = saved !== undefined && saved !== null && Math.abs(saved - c.parent_pays) < 0.005;
  if (c.fee_status === "needs_checking") {
    return (
      <section className="rounded-xl border border-status-attention/40 bg-status-attentionBg/60 px-3 py-3" data-held-child={c.child_id} data-panel-child={c.full_name}>
        <h4 className="text-sm font-semibold text-charcoal">{c.full_name}</h4>
        <p className="mt-1 text-sm text-charcoal">This fee can&apos;t be worked out yet. {(c.fee_problems ?? []).join(" ")}</p>
        <p className="mt-1 text-xs text-charcoal/70">It isn&apos;t in any total, and the family&apos;s invoice stays a draft until it&apos;s sorted.</p>
      </section>
    );
  }
  return (
    <section className="rounded-xl border border-charcoal/10 bg-white" data-panel-child={c.full_name}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-charcoal/10 px-3 py-2">
        <h4 className="text-sm font-semibold text-charcoal">
          <Link href={childHref(c.child_id, { tab: "fees", week: weekStart, back: `/finances/fees?week=${weekStart}` })} className="hover:underline">{c.full_name}</Link>
        </h4>
        <p className="text-sm tabular-nums text-charcoal" data-child-share>
          {saved !== undefined && saved !== null && !unchanged && <span className="mr-2 text-charcoal/60 line-through">{formatCurrency(saved)}</span>}
          <span className="font-semibold">{formatCurrency(c.parent_pays)}</span>
          {unchanged && <span className="ml-2 text-xs font-normal text-charcoal/70">Unchanged</span>}
        </p>
      </div>
      {fixed ? (
        <p className="px-3 py-2 text-sm text-charcoal" data-fixed-terms>
          Fixed weekly fee of {formatCurrency(c.fee_total + (c.fee_parts?.waived ?? 0) + (c.fee_parts?.other_discounts ?? 0))}. Booked {hrs(c.week_days?.reduce((s, d) => s + d.booked, 0) ?? c.weekly_hours)} this week; the fee doesn&apos;t change with hours or closed days.
        </p>
      ) : (
        <table className="w-full table-fixed text-sm" data-day-table>
          <colgroup><col className="w-[22%]" /><col /><col /><col /><col /></colgroup>
          <thead>
            <tr className="align-bottom text-xs font-medium text-charcoal/70">
              <th scope="col" className="px-3 py-1.5 text-left font-medium">Day</th>
              <th scope="col" className="px-1.5 py-1.5 text-right font-medium">Booked</th>
              <th scope="col" className="px-1.5 py-1.5 text-right font-medium">No charge</th>
              <th scope="col" className="px-1.5 py-1.5 text-right font-medium">20 Hours ECE</th>
              <th scope="col" className="py-1.5 pl-1.5 pr-3 text-right font-medium">Fee hours</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g.label}>
                <tr className="border-t border-charcoal/[0.06]" data-day-row={g.label}>
                  <th scope="row" className="whitespace-nowrap px-3 pt-1.5 text-left font-normal text-charcoal">{g.label}</th>
                  <td className="px-1.5 pt-1.5 text-right tabular-nums">{hrs(g.booked)}{g.each ? " each" : ""}{g.extra > 0 ? ` +${hrs(g.extra)}` : ""}</td>
                  <td className="px-1.5 pt-1.5 text-right tabular-nums">{g.noCharge > 0 ? hrs(g.noCharge) : "—"}</td>
                  <td className="px-1.5 pt-1.5 text-right tabular-nums">{g.ece > 0 ? hrs(g.ece) : "—"}</td>
                  <td className="pl-1.5 pr-3 pt-1.5 text-right font-medium tabular-nums">{hrs(g.fee)}</td>
                </tr>
                <tr>
                  <td colSpan={5} className="px-3 pb-1.5 text-xs text-charcoal/70" data-day-why={g.label}>{g.why ?? ""}</td>
                </tr>
              </Fragment>
            ))}
            {groups.length === 0 && (
              <tr><td colSpan={5} className="px-3 py-2 text-charcoal/70">No booked days this week.</td></tr>
            )}
          </tbody>
        </table>
      )}
      <dl className="space-y-0.5 border-t border-charcoal/10 px-3 py-2 text-sm text-charcoal" data-fee-working>
        {!fixed && (
          <div className="flex justify-between gap-3"><dt>{hrs(c.chargeable_hours)} × {formatCurrency(c.hourly_rate)}</dt><dd className="tabular-nums">{formatCurrency(c.base_fee)}</dd></div>
        )}
        {c.sibling_discount_amount > 0 && <div className="flex justify-between gap-3" data-sibling-discount><dt>Sibling discount</dt><dd className="tabular-nums">−{formatCurrency(c.sibling_discount_amount)}</dd></div>}
        {(c.fee_parts?.other_discounts ?? 0) > 0 && <div className="flex justify-between gap-3"><dt>Agreed discount</dt><dd className="tabular-nums">−{formatCurrency(c.fee_parts!.other_discounts)}</dd></div>}
        {(c.fee_parts?.waived ?? 0) > 0 && <div className="flex justify-between gap-3" data-waived><dt>{c.no_charge ? noChargeText(c.no_charge) : "Not charged this week"}</dt><dd className="tabular-nums">−{formatCurrency(c.fee_parts!.waived)}</dd></div>}
        {c.winz_payment > 0 && <div className="flex justify-between gap-3" data-winz-line><dt>WINZ subsidy</dt><dd className="tabular-nums">−{formatCurrency(c.winz_payment)}</dd></div>}
        {!c.no_charge && (c.winz_on_file ?? 0) > c.winz_payment + 0.004 && <p className="text-xs text-status-action" data-winz-over-fee>{formatCurrency(c.winz_on_file ?? 0)} WINZ is on file, more than the fee. Only {formatCurrency(c.winz_payment)} is used.</p>}
        <div className="flex justify-between gap-3 border-t border-charcoal/10 pt-1 font-semibold"><dt>{first}&apos;s family share</dt><dd className="tabular-nums">{formatCurrency(c.parent_pays)}</dd></div>
      </dl>
      {c.fee_status === "estimate" && !c.no_charge && (
        <p className="border-t border-charcoal/10 px-3 py-2 text-xs text-charcoal" data-fee-estimate>
          <span className="font-semibold">Estimate.</span> The 20 Hours ECE shown is only a suggestion from the booked sessions. It isn&apos;t confirmed until it&apos;s checked against the signed form.
        </p>
      )}
      {(c.review ?? []).map((t) => (
        <p key={t} className="border-t border-charcoal/10 px-3 py-2 text-xs text-charcoal" data-fee-review-flag><span className="font-semibold">Check before billing.</span> {t}</p>
      ))}
      {canWaive && !c.no_charge && c.fee_total > 0 && (
        <p className="border-t border-charcoal/10 px-3 py-2 text-xs">
          <NoFeeChildButton childId={c.child_id} week={weekStart} className={cn(linkClass, "text-left text-xs")} label={`No fees for ${first} this week`} />
        </p>
      )}
    </section>
  );
}

function Panel({ row, weekStart, readyCount, historical, noDrafting, onClose, onDone }: { row: Row; weekStart: string; readyCount: number; historical: boolean; noDrafting: boolean; onClose: () => void; onDone: (message: string) => void }) {
  const router = useRouter();
  const v = row.view;
  const inv = row.week ?? null;
  const heading = useRef<HTMLHeadingElement>(null);
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replaceEdit, setReplaceEdit] = useState(false);
  useEffect(() => { heading.current?.focus(); setError(null); setReplaceEdit(false); }, [row.key]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    // Full screen on a phone or tablet: the list behind it shouldn't scroll.
    const small = window.matchMedia("(max-width: 1023px)").matches;
    const before = document.body.style.overflow;
    if (small) document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); if (small) document.body.style.overflow = before; };
  }, [onClose]);

  const isDraft = inv?.status === "draft";
  const issued = Boolean(inv && inv.status !== "draft");
  const unknown = row.children.some((c) => c.fee_status === "needs_checking");
  const changed = v.changes.some((c) => c.saved === null || c.now === null || Math.abs(c.saved - c.now) > 0.005);
  const canUpdate = isDraft && !unknown && !noDrafting && row.status !== "paused" && (changed || Boolean(inv?.holdReason && !row.children.some((c) => c.fee_status === "estimate")));
  const savedBy = new Map(v.changes.map((c) => [c.childId, c.saved]));
  const diff = inv && !unknown ? Math.round((row.parentPays - inv.total) * 100) / 100 : 0;
  const holds = row.children.filter((c) => c.fee_status === "needs_checking" || (c.fee_status === "estimate" && !c.no_charge));

  async function run(fn: () => Promise<string | null>) {
    if (busy.current) return;
    busy.current = true; setSaving(true); setError(null);
    try {
      const message = await fn();
      if (message) { onDone(message); router.refresh(); }
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Nothing was changed.");
    } finally { busy.current = false; setSaving(false); }
  }
  const update = () => run(async () => {
    const r = await updateDraftToRecalculated({ invoiceId: inv!.id, expectedSaved: inv!.total, expectedNew: row.parentPays, replaceManualEdit: replaceEdit });
    if (!r.ok) { setError(r.error); return null; }
    return r.retired ? `${inv!.number} had nothing left to charge, so the draft was cleared. Nothing was sent.` : `${inv!.number} updated to ${formatCurrency(r.total)}. It's still a draft${r.reapprove ? " and needs approving again" : ""}; no email went out.`;
  });
  const draft = () => run(async () => {
    await createDraftInvoice(row.billPayerId as string, weekStart);
    return `Draft created for ${row.familyName}. Nothing has been sent.`;
  });

  // The one main action for this family, kept within reach at the bottom.
  let primary: React.ReactNode = null;
  if (canUpdate) primary = <button type="button" className="btn-primary w-full sm:w-auto" data-update-draft disabled={saving || (inv!.manualEdit && !replaceEdit)} onClick={update}>{saving ? "Updating…" : `Update draft to ${formatCurrency(row.parentPays)}`}</button>;
  else if (v.readyToDraft && !historical && !noDrafting) primary = <button type="button" className="btn-primary w-full sm:w-auto" data-panel-create disabled={saving} onClick={draft}>{saving ? "Creating…" : "Create draft"}</button>;
  else if (v.readyToApprove) primary = <Link href={`/finances/fees/review?week=${weekStart}`} className="btn-primary w-full text-center sm:w-auto" data-panel-review>Review {plural(readyCount, "draft")}</Link>;
  else if (holds.length && v.action.href) primary = <Link href={v.action.href} className="btn-primary w-full text-center sm:w-auto" data-panel-action>{v.action.label}</Link>;
  else if (!row.billPayerId && v.action.href) primary = <Link href={v.action.href} className="btn-primary w-full text-center sm:w-auto" data-panel-action>Link family</Link>;
  else if (inv) primary = <Link href={`/finances/invoices?invoice=${inv.id}`} className="btn-secondary w-full text-center sm:w-auto">Open {inv.number}</Link>;

  return (
    <aside role="dialog" aria-modal="false" aria-labelledby="week-panel-title" data-week-panel={row.familyName} className="fixed inset-0 z-40 flex flex-col bg-white lg:sticky lg:inset-auto lg:top-4 lg:z-auto lg:max-h-[calc(100vh-2rem)] lg:rounded-2xl lg:border lg:border-charcoal/10">
      <header className="flex items-start justify-between gap-3 border-b border-charcoal/10 px-4 py-3">
        <div className="min-w-0">
          <h3 id="week-panel-title" ref={heading} tabIndex={-1} className="truncate text-base font-semibold text-charcoal focus-visible:outline-none">{row.familyName}</h3>
          <p className="text-sm text-charcoal/70">{row.children.map((c) => c.full_name).join(", ")} · {fmtWeek(weekStart)}</p>
        </div>
        <button type="button" onClick={onClose} className="btn-ghost shrink-0 px-2.5 py-1.5" data-panel-close>
          <span className="lg:hidden">← Back</span><span className="hidden lg:inline">Close</span>
        </button>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto bg-canvas/50 px-4 py-4">
        {/* What's saved against what the fee works out at now */}
        {inv && !unknown && row.status !== "paused" && (
          <div className="rounded-xl border border-charcoal/10 bg-white px-3 py-3" data-saved-vs-now>
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-charcoal/70">{issued ? "Issued charge" : "Saved draft"} · {inv.number}</p>
                <p className={cn("text-xl font-semibold tabular-nums text-charcoal", changed && Math.abs(diff) > 0.005 && "text-charcoal/60 line-through")} data-saved-total>{formatCurrency(inv.total)}</p>
              </div>
              <span aria-hidden="true" className="pb-1 text-charcoal/50">→</span>
              <div className="text-right">
                <p className="text-xs font-medium text-charcoal/70">{issued ? "Revised charge" : "Recalculated fee"}</p>
                <p className="text-xl font-semibold tabular-nums text-charcoal" data-recalculated-total>{formatCurrency(row.parentPays)}</p>
              </div>
            </div>
            <p className="mt-1 text-sm text-charcoal" data-fee-difference>
              {Math.abs(diff) > 0.005 ? <span className="font-medium">{diff < 0 ? "Down" : "Up"} {formatCurrency(Math.abs(diff))}</span> : changed ? <span className="font-medium">Same family total, but a child&apos;s fee has changed</span> : <span className="text-charcoal/70">No change since it was {issued ? "issued" : "drafted"}</span>}
              {changed && v.reason && !/changed/.test(v.reason) ? <span className="text-charcoal/70"> · {v.reason}</span> : null}
            </p>
          </div>
        )}

        {/* Holds: what to do, in plain words */}
        {holds.length > 0 && (
          <div className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-3 py-3 text-sm text-charcoal" data-panel-holds>
            <p className="font-semibold">On hold until this is checked</p>
            <ul className="mt-1 space-y-1">
              {holds.map((c) => (
                <li key={c.child_id}>
                  {c.full_name}: {c.fee_status === "needs_checking" ? (c.fee_problems ?? []).join(" ") : "20 Hours ECE hasn't been checked against the signed form, so this fee is an estimate."}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-charcoal/70">Amounts on hold aren&apos;t counted as ready, and their invoice can&apos;t be approved or sent.</p>
          </div>
        )}

        {/* No charge this week: the reason whānau see (private notes are never shown here) */}
        {v.group === "no_charge" && (
          <div className="rounded-xl border border-lilac-200 bg-lilac-50 px-3 py-3 text-sm text-charcoal" data-panel-no-charge>
            <p className="font-semibold">{v.amountNote ?? "No charge this week"}</p>
            <p className="mt-0.5">{v.reason}. {(row.notCharged ?? 0) > 0 ? `${formatCurrency(row.notCharged ?? 0)} of fees isn't charged, and it isn't billed later.` : "There's nothing to invoice this week."}</p>
            {row.billPayerId && row.status === "no_fee" && <p className="mt-1"><Link href={`/finances/clients/${row.billPayerId}/no-fee-week?week=${weekStart}`} className={linkClass}>Printable notice for the family</Link></p>}
          </div>
        )}

        {row.status === "paused" && isDraft && (
          <p className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-3 py-2.5 text-sm text-charcoal" data-paused-draft>
            Fees are paused for this week, so {inv!.number} can&apos;t be approved or sent.{" "}
            <Link href="/finances/invoices?status=drafts&clear=1" className={linkClass}>Clear it from Drafts</Link>
          </p>
        )}

        {row.children.map((c) => (
          <ChildBreakdown key={c.child_id} c={c} saved={inv ? savedBy.get(c.child_id) : undefined} weekStart={weekStart} canWaive={!inv && !historical && !noDrafting && Boolean(row.billPayerId)} />
        ))}
        {inv && v.changes.filter((c) => !row.children.some((k) => k.child_id === c.childId)).map((c) => (
          <p key={c.childName} className="rounded-xl border border-charcoal/10 bg-white px-3 py-2 text-sm text-charcoal">{c.childName} is on the saved {issued ? "invoice" : "draft"} for {formatCurrency(c.saved ?? 0)} but has no fee this week now.</p>
        ))}

        {!unknown && (
          <div className="flex items-baseline justify-between gap-3 rounded-xl border border-charcoal/10 bg-white px-3 py-2.5" data-family-total>
            <p className="text-sm font-semibold text-charcoal">Family fee this week</p>
            <p className="text-lg font-semibold tabular-nums text-charcoal">{formatCurrency(row.parentPays)}</p>
          </div>
        )}

        {/* An issued invoice is never rewritten: a correction is a separate, reviewed step */}
        {issued && changed && (
          <div className="rounded-xl border border-status-attention/40 bg-white px-3 py-3 text-sm text-charcoal" data-correction-review>
            <p className="font-semibold">Already issued: correction review</p>
            <dl className="mt-2 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-canvas px-2 py-2"><dt className="text-xs text-charcoal/70">Issued charge</dt><dd className="font-semibold tabular-nums">{formatCurrency(inv!.total)}</dd></div>
              <div className="rounded-lg bg-canvas px-2 py-2"><dt className="text-xs text-charcoal/70">Revised charge</dt><dd className="font-semibold tabular-nums">{formatCurrency(row.parentPays)}</dd></div>
              <div className="rounded-lg bg-canvas px-2 py-2"><dt className="text-xs text-charcoal/70">Payment received</dt><dd className="font-semibold tabular-nums">{formatCurrency(inv!.status === "paid" ? inv!.total : inv!.paid)}</dd></div>
            </dl>
            <p className="mt-2">Nothing changes at this preview. {inv!.number} stays exactly as it was issued.</p>
            {inv!.status === "paid" || inv!.paid > 0 ? (
              <p className="mt-1" data-correction-payment-stop><span className="font-semibold">Stop: money is on this invoice.</span> Review the payment on the family&apos;s account before correcting anything. Nothing is refunded or turned into credit automatically.</p>
            ) : (
              <p className="mt-1">To correct it, open the invoice and void it with a reason, then create a new draft for this week. The original stays in the family&apos;s history.</p>
            )}
          </div>
        )}

        {isDraft && inv!.manualEdit && canUpdate && (
          <label className="flex items-start gap-2 rounded-xl border border-status-attention/40 bg-status-attentionBg px-3 py-2.5 text-sm text-charcoal" data-manual-edit>
            <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-charcoal/30 accent-lilac-600" checked={replaceEdit} onChange={(e) => setReplaceEdit(e.target.checked)} />
            <span><span className="font-semibold">A fee on this draft was changed by hand.</span> Updating replaces that change with the recalculated fee. Tick to replace it, or leave the draft as it is.</span>
          </label>
        )}
        {isDraft && (inv!.approved || inv!.scheduledFor) && canUpdate && (
          <p className="rounded-xl border border-charcoal/10 bg-white px-3 py-2.5 text-sm text-charcoal" data-reapprove-note>
            This draft is {inv!.scheduledFor ? `approved and scheduled to send ${fmtDateTime(inv!.scheduledFor)}` : "already approved"}. Updating it takes it back to a plain draft{inv!.scheduledFor ? " and cancels that schedule" : ""}, so it gets a fresh review before anything is sent.
          </p>
        )}
        {error && <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2 text-sm text-charcoal" data-panel-error>{error}</p>}

        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {row.billPayerId && <Link href={`/finances/clients/${row.billPayerId}`} className={linkClass} data-panel-account>Family account</Link>}
          {inv && primary && !canUpdate ? null : inv && <Link href={`/finances/invoices?invoice=${inv.id}`} className={linkClass}>Open {inv.number}</Link>}
          {!inv && !historical && <Link href={`/children/hours?week=${weekStart}`} className={linkClass}>Change hours for this week</Link>}
          {!inv && holds.length > 0 && row.billPayerId && !historical && !noDrafting && row.status !== "paused" && (
            <button type="button" className={cn(linkClass, "text-left")} data-panel-flagged-draft disabled={saving} onClick={draft}>Draft anyway (flagged until checked)</button>
          )}
        </p>
        {row.billPayerId && !row.email && <p className="text-xs text-charcoal/70">No email address on file: the invoice can be issued but not emailed.</p>}
      </div>

      {primary && (
        <footer className="border-t border-charcoal/10 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" data-panel-footer>
          {canUpdate && <p className="mb-2 text-xs text-charcoal/70" data-update-note>Stays a draft. No email goes out.</p>}
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">{primary}</div>
        </footer>
      )}
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Create drafts (for families that are ready and have none)
// ---------------------------------------------------------------------------

function CreateDrafts({ rows, weekStart, onClose, onResult }: { rows: Row[]; weekStart: string; onClose: () => void; onResult: (r: BulkDraftResult) => void }) {
  const router = useRouter();
  const busy = useRef(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(rows.map((r) => r.key)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = rows.filter((r) => picked.has(r.key));
  const total = Math.round(chosen.reduce((s, r) => s + r.parentPays, 0) * 100) / 100;
  const allTicked = chosen.length === rows.length;
  async function create() {
    if (busy.current || !chosen.length) return;
    busy.current = true; setSaving(true); setError(null);
    try {
      const r = await createDraftInvoices(weekStart, chosen.map((p) => p.billPayerId as string));
      onResult(r);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Nothing was drafted. Try again.");
    } finally { busy.current = false; setSaving(false); }
  }
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-charcoal/30 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="create-drafts-title" data-confirm-drafts>
      <div className="flex max-h-full w-full max-w-lg flex-col rounded-t-2xl bg-white sm:rounded-2xl">
        <div className="border-b border-charcoal/10 px-5 py-4">
          <h3 id="create-drafts-title" className="text-lg font-semibold text-charcoal">Create drafts for {fmtWeek(weekStart)}</h3>
          <p className="mt-1 text-sm text-charcoal/70">Drafts aren&apos;t sent and aren&apos;t owed. You review and approve them next.</p>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-3">
          <label className="flex items-center gap-2 border-b border-charcoal/10 pb-2 text-sm font-medium text-charcoal">
            <input type="checkbox" data-fee-tick-all className="h-4 w-4 rounded border-charcoal/30 accent-lilac-600" checked={allTicked} onChange={() => setPicked(allTicked ? new Set() : new Set(rows.map((r) => r.key)))} />
            {allTicked ? "Untick all" : `Tick all ${rows.length}`}
          </label>
          <ul className="divide-y divide-charcoal/10">
            {rows.map((r) => (
              <li key={r.key}>
                <label className="flex items-center justify-between gap-3 py-2 text-sm text-charcoal">
                  <span className="flex min-w-0 items-center gap-2">
                    <input type="checkbox" data-fee-tick={r.familyName} className="h-4 w-4 rounded border-charcoal/30 accent-lilac-600" checked={picked.has(r.key)} onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(r.key)) n.delete(r.key); else n.add(r.key); return n; })} />
                    <span className="truncate">{r.familyName}<span className="text-charcoal/70"> · {firstNames(r.children)}</span>{!r.email && <span className="text-charcoal/70"> · no email</span>}</span>
                  </span>
                  <span className="tabular-nums">{formatCurrency(r.parentPays)}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
        <div className="border-t border-charcoal/10 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <p className="mb-3 flex justify-between text-sm font-semibold text-charcoal" data-bulk-summary><span>{plural(chosen.length, "family account")}</span><span className="tabular-nums">Total {formatCurrency(total)}</span></p>
          {error && <p role="alert" className="mb-2 text-sm text-status-action">{error}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-secondary" disabled={saving} onClick={onClose}>Cancel</button>
            <button type="button" className="btn-primary" data-confirm-create disabled={saving || !chosen.length} onClick={create}>{saving ? "Creating…" : `Create ${plural(chosen.length, "draft")}`}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

export function WeeklyFees({
  rows: input,
  weekStart,
  today,
  initialFilter = "all",
  initialFamily = null,
  initialCreate = false,
  historical = false,
  noDrafting = false,
  totals,
}: {
  rows: FeeReviewRow[];
  weekStart: string;
  today: string;
  initialFilter?: Filter;
  initialFamily?: string | null;
  initialCreate?: boolean;
  /** One of the weeks copied for the move to Earlydesk: never drafted from here. */
  historical?: boolean;
  /** Pauses, waivers or closures couldn't be read: drafting is held until they can. */
  noDrafting?: boolean;
  totals: { familiesPay: number; winz: number; feeTotal: number; notCharged: number; unlinked: number };
}) {
  const pathname = usePathname() ?? "/finances/fees";
  // What needs a person first, then what's ready, then what's done; by name within each.
  const rows = useMemo<Row[]>(() => input.map((r) => ({ ...r, view: weeklyRow(r, today, weekStart) })).sort((a, b) => GROUP_ORDER[a.view.group] - GROUP_ORDER[b.view.group] || Number(!a.billPayerId) - Number(!b.billPayerId) || a.familyName.localeCompare(b.familyName)), [input, today, weekStart]);
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [query, setQuery] = useState("");
  const [openKey, setOpenKey] = useState<string | null>(initialFamily);
  const [creating, setCreating] = useState(initialCreate);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<BulkDraftResult | null>(null);
  const lastAction = useRef<HTMLElement | null>(null);

  const counts = useMemo(() => weeklyCounts(rows.map((r) => r.view)), [rows]);
  const ready = useMemo(() => readyDrafts(rows), [rows]);
  const toDraft = rows.filter((r) => r.view.readyToDraft);
  const q = query.trim().toLowerCase();
  const visible = rows.filter((r) => (filter === "all" || r.view.group === filter) && (!q || r.familyName.toLowerCase().includes(q) || (r.reference ?? "").toLowerCase().includes(q) || (r.week?.number ?? "").toLowerCase().includes(q) || r.children.some((c) => c.full_name.toLowerCase().includes(q))));
  const open = rows.find((r) => r.key === openKey) ?? null;
  // The five-column table needs the room (a wide screen, and no breakdown open beside it); otherwise each family is a compact stacked row.
  const wide = !open;

  // The address remembers the week, the filter and the family that's open, so coming back lands in the same place.
  useEffect(() => {
    const qs = new URLSearchParams({ week: weekStart });
    if (filter !== "all") qs.set("show", filter);
    if (openKey) qs.set("family", openKey);
    replaceUrl(`${pathname}?${qs.toString()}`);
  }, [pathname, weekStart, filter, openKey]);
  // …and so does the scroll position, for when a link is followed and Back is pressed.
  useEffect(() => {
    const key = `weekly-fees-scroll:${weekStart}`;
    try {
      const y = Number(sessionStorage.getItem(key));
      if (y > 0) window.scrollTo(0, y);
    } catch { /* not available */ }
    const save = () => { try { sessionStorage.setItem(key, String(window.scrollY)); } catch { /* not available */ } };
    window.addEventListener("pagehide", save);
    return () => { save(); window.removeEventListener("pagehide", save); };
  }, [weekStart]);

  // The header's main action asks for a view ("Review 3 families" shows Needs review and opens the first).
  useEffect(() => {
    const show = (e: Event) => {
      const d = (e as CustomEvent).detail ?? {};
      if (d.create) { setResult(null); setCreating(true); return; }
      if (d.filter) setFilter(d.filter);
      if (d.family) setOpenKey(d.family);
      setNotice(null);
    };
    window.addEventListener(SHOW_EVENT, show);
    return () => window.removeEventListener(SHOW_EVENT, show);
  }, []);

  const openPanel = (key: string, from?: HTMLElement | null) => { lastAction.current = from ?? null; setOpenKey(key); setNotice(null); };
  const closePanel = () => { setOpenKey(null); lastAction.current?.focus(); };
  const estimates = rows.filter((r) => r.billPayerId && r.view.amountNote?.startsWith("Estimate"));
  const unknownKids = rows.reduce((s, r) => s + r.children.filter((c) => c.fee_status === "needs_checking").length, 0);
  const verified = Math.round(rows.filter((r) => r.billPayerId && r.view.amount !== null && !r.view.amountNote?.startsWith("Estimate") && r.view.group !== "issued").reduce((s, r) => s + (r.view.amount ?? 0), 0) * 100) / 100;
  const issuedTotal = Math.round(rows.filter((r) => r.view.stage === "issued").reduce((s, r) => s + (r.week?.total ?? 0), 0) * 100) / 100;

  return (
    <div className={cn("grid items-start gap-4", open && "lg:grid-cols-[minmax(0,1fr)_minmax(360px,420px)]")} data-weekly-fees>
      <section aria-label="Weekly fees by family account" className="flex min-w-0 flex-col rounded-2xl border border-charcoal/10 bg-white">
        <div className="flex flex-col gap-3 border-b border-charcoal/10 px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p className="text-sm font-medium text-charcoal" data-family-count>{plural(rows.filter((r) => r.billPayerId).length, "family account")}</p>
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              {toDraft.length > 0 && !historical && !noDrafting && (
                <button type="button" className={linkClass} data-create-drafts onClick={() => { setResult(null); setCreating(true); }}>{toDraft.length} ready to draft · Create {toDraft.length === 1 ? "draft" : "drafts"}</button>
              )}
              {ready.ids.length > 0 ? (
                <Link href={`/finances/fees/review?week=${weekStart}`} className={linkClass} data-ready-subtotal>{plural(ready.ids.length, "draft")} ready · {formatCurrency(ready.total)} →</Link>
              ) : (
                <span className="text-charcoal/70" data-ready-subtotal>No drafts waiting for approval</span>
              )}
            </p>
          </div>
          <div className={cn("flex flex-col gap-3", wide && "xl:flex-row xl:items-center xl:justify-between")}>
            <FilterChips label="Show" options={(Object.keys(FILTER_LABEL) as Filter[]).map((f) => ({ value: f, label: FILTER_LABEL[f], count: counts[f] }))} value={filter} onChange={setFilter} />
            <div className={cn("min-w-0", wide && "xl:w-64")}>
              <label htmlFor="fee-search" className="sr-only">Find a family or child</label>
              <input id="fee-search" type="search" className="input" placeholder="Find a family or child" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
          </div>
          {historical && <p className="text-xs text-charcoal/70" data-fees-historical>Invoices for this week are created from <Link href="/finances/transition" className={linkClass}>Starting balances</Link>, so they&apos;re issued without being emailed. They can&apos;t be drafted here.</p>}
        </div>

        {notice && <p role="status" className="border-b border-charcoal/10 bg-status-readyBg px-4 py-2.5 text-sm text-charcoal sm:px-5" data-week-notice>{notice}</p>}
        {result && (
          <div role={result.failed.length ? "alert" : "status"} data-bulk-draft-result className={cn("border-b border-charcoal/10 px-4 py-2.5 text-sm text-charcoal sm:px-5", result.failed.length ? "bg-status-actionBg" : "bg-status-readyBg")}>
            <p>{plural(result.created.length, "draft")} created{result.skipped.length ? `, ${result.skipped.length} skipped` : ""}{result.failed.length ? `, ${result.failed.length} failed` : ""}. Nothing has been sent.</p>
            {[...result.failed, ...result.skipped].length > 0 && (
              <ul className="mt-1 list-disc pl-5 text-xs text-charcoal/80">
                {[...result.failed.map((f) => ({ ...f, kind: "Failed" })), ...result.skipped.map((f) => ({ ...f, kind: "Skipped" }))].map((f) => <li key={`${f.kind}-${f.billPayerId}`}>{f.kind}: {f.familyName}. {f.reason}</li>)}
              </ul>
            )}
          </div>
        )}

        {visible.length === 0 ? (
          <EmptyState title={rows.length === 0 ? "No fees for this week" : "No families match"} description={rows.length === 0 ? "There are no enrolled children with fees this week." : filter !== "all" && !q ? `No family is under ${FILTER_LABEL[filter]} this week.` : "Try another search or filter."} />
        ) : (
          <table className={cn("block w-full text-sm", wide && "xl:table")}>
            <thead className={cn("hidden", wide && "xl:table-header-group")}>
              <tr className="border-b border-charcoal/10 text-left text-xs font-medium text-charcoal/70">
                <th scope="col" className="px-5 py-2.5 font-medium">Family account</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Week&apos;s fee</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Invoice</th>
                <th scope="col" className="px-3 py-2.5 font-medium">What&apos;s happening</th>
                <th scope="col" className="px-5 py-2.5"><span className="sr-only">Next step</span></th>
              </tr>
            </thead>
            <tbody className={cn("block", wide && "xl:table-row-group")}>
              {visible.map((row) => {
                const v = row.view;
                const selected = row.key === openKey;
                const act = v.action;
                // A full-width button within thumb reach on a phone; a quiet link at the end of the row on a wider screen.
                const actionClass = "inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-charcoal/15 px-3 text-sm font-medium text-lilac-700 hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal md:min-h-0 md:w-auto md:justify-end md:border-0 md:px-0 md:hover:bg-transparent md:hover:underline md:underline-offset-4";
                return (
                  <tr key={row.key} data-fee-row={row.familyName} data-group={v.group} aria-current={selected ? "true" : undefined} onClick={(e) => { if (!(e.target as HTMLElement).closest("a, button, input")) openPanel(row.key, e.currentTarget.querySelector<HTMLElement>("[data-fee-open]")); }} className={cn("grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-b border-charcoal/10 px-4 py-3 last:border-b-0", wide && "xl:table-row xl:px-0 xl:py-0", selected && "bg-lilac-50/70")}>
                    <th scope="row" className={cn("min-w-0 text-left font-normal", wide && "xl:px-5 xl:py-3")}>
                      <button type="button" onClick={(e) => openPanel(row.key, e.currentTarget)} aria-expanded={selected} className="flex w-full min-w-0 items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal" data-fee-open={row.familyName}>
                        <span aria-hidden="true" className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-charcoal", row.billPayerId ? "bg-lilac-100" : "bg-status-actionBg")}>{row.billPayerId ? initials(row.familyName) : "?"}</span>
                        <span className="min-w-0">
                          <span className={cn("block truncate font-semibold text-charcoal", !row.billPayerId && "italic")}>
                            {row.familyName}
                            {row.automaticPayment && <span data-ap-badge className="ml-2 inline-block rounded-full bg-lilac-100 px-2 py-0.5 align-middle text-[11px] font-semibold not-italic text-charcoal" title="Pays by automatic payment">AP</span>}
                          </span>
                          <span className="block truncate text-charcoal/70">{row.billPayerId ? firstNames(row.children) : row.children.map((c) => c.full_name).join(", ")}</span>
                        </span>
                      </button>
                    </th>
                    <td className={cn("whitespace-nowrap text-right", wide && "xl:px-3 xl:py-3")} data-week-fee>
                      <Amount value={v.amount} className="font-semibold text-charcoal" />
                      {v.was !== null && <span className="block text-xs text-charcoal/70" data-was>Was {formatCurrency(v.was)}</span>}
                      {v.amountNote && <span className="block text-xs text-charcoal/70" data-amount-note>{v.amountNote}</span>}
                      {(row.notCharged ?? 0) > 0 && v.group !== "no_charge" && <span className="block text-xs text-charcoal/70" data-not-charged>{formatCurrency(row.notCharged ?? 0)} not charged</span>}
                    </td>
                    <td className={cn("col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1", wide && "xl:table-cell xl:px-3 xl:py-3")} data-week-invoice>
                      <StatusPill tone={STAGE_TONE[v.stage]}>{STAGE_LABEL[v.stage]}</StatusPill>
                      {row.week && <span className={cn("text-xs text-charcoal/70", wide && "xl:mt-1 xl:block")}>{row.week.number}</span>}
                    </td>
                    <td className={cn("col-span-2 text-charcoal md:col-span-1", wide && "xl:px-3 xl:py-3")} data-week-reason>
                      <span className="inline-flex items-center gap-2"><span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DOT[v.tone])} />{v.reason}</span>
                      {v.stage === "scheduled" && row.week?.scheduledFor && <span className="block pl-3.5 text-xs text-charcoal/70">{fmtDateTime(row.week.scheduledFor)}</span>}
                      {v.stage === "issued" && row.week?.issuedOn && v.reason !== "Overdue" && <span className="block pl-3.5 text-xs text-charcoal/70">Issued {fmtDate(row.week.issuedOn)}</span>}
                    </td>
                    <td className={cn("col-span-2 md:col-span-1 md:whitespace-nowrap md:text-right", wide && "xl:px-5 xl:py-3")} data-week-action>
                      {act.href ? (
                        <Link href={act.href} className={actionClass} data-row-action={act.label}>{act.label}</Link>
                      ) : act.create && !historical && !noDrafting ? (
                        <button type="button" className={actionClass} data-row-action={act.label} onClick={(e) => openPanel(row.key, e.currentTarget)}>{act.label}</button>
                      ) : act.label === "Reload" ? (
                        <Link href={`${pathname}?week=${weekStart}`} className={actionClass} data-row-action="Reload">Reload</Link>
                      ) : (
                        <button type="button" className={actionClass} data-row-action={act.create ? "View" : act.label} onClick={(e) => openPanel(row.key, e.currentTarget)}>{act.create ? "View" : act.label}</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        <details className="border-t border-charcoal/10 px-4 py-3 text-sm sm:px-5" data-week-totals>
          <summary className="cursor-pointer font-medium text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal">Week totals</summary>
          <dl className="mt-2 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
            <div className="flex justify-between gap-3 sm:col-span-2 sm:border-b sm:border-charcoal/10 sm:pb-1.5"><dt className="font-medium text-charcoal">Family fees this week, as they stand</dt><dd className="font-medium tabular-nums" data-total-families>{formatCurrency(totals.familiesPay)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-charcoal/80">Issued this week</dt><dd className="tabular-nums" data-total-issued>{formatCurrency(issuedTotal)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-charcoal/80">Not yet issued, verified</dt><dd className="tabular-nums" data-total-verified>{formatCurrency(verified)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-charcoal/80">Estimates on hold ({estimates.length})</dt><dd className="tabular-nums" data-total-estimates>{formatCurrency(estimates.reduce((s, r) => s + (r.view.amount ?? 0), 0))}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-charcoal/80">Not known yet</dt><dd data-total-unknown>{unknownKids ? plural(unknownKids, "child", "children") : "None"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-charcoal/80">WINZ subsidies applied</dt><dd className="tabular-nums" data-total-winz>{formatCurrency(totals.winz)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-charcoal/80">Not charged (pause or no-fee weeks)</dt><dd className="tabular-nums" data-total-not-charged>{formatCurrency(totals.notCharged)}</dd></div>
            {totals.unlinked > 0 && <div className="flex justify-between gap-3"><dt className="text-charcoal/80">Children with no family account</dt><dd className="tabular-nums">{formatCurrency(totals.unlinked)}</dd></div>}
          </dl>
          <p className="mt-2 text-xs text-charcoal/70">Estimates and amounts not known yet are never counted as ready. 20 Hours ECE hours aren&apos;t charged.</p>
        </details>
        <p className="border-t border-charcoal/10 px-4 py-3 text-xs text-charcoal/70 sm:px-5" data-week-footnote>Weekly fees show the family&apos;s share after subsidies. Account balances include past activity.</p>
      </section>

      {open && <Panel row={open} weekStart={weekStart} readyCount={ready.ids.length} historical={historical} noDrafting={noDrafting} onClose={closePanel} onDone={(m) => { setNotice(m); setOpenKey(null); }} />}
      {creating && <CreateDrafts rows={toDraft} weekStart={weekStart} onClose={() => setCreating(false)} onResult={(r) => { setResult(r); setCreating(false); }} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Week options: the three ways to change what a week charges, in one place
// ---------------------------------------------------------------------------

export function WeekOptionsMenu() {
  const h = useHolidayFees();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  // Admin logins only, as before; hidden while the pause can't be read (the banner says so).
  if (!h || !h.state.isAdmin || !h.state.ok) return null;
  if (!h.state.ready) return <p className="text-xs text-charcoal/70" data-holiday-missing>Pausing fees needs the 0160 database update.</p>;
  const paused = pauseCovering(h.state.pauses, h.week);
  const pick = (fn: () => void) => () => { setOpen(false); fn(); };
  const item = "block w-full rounded-xl px-3 py-2.5 text-left hover:bg-lilac-50 focus-visible:bg-lilac-50 focus-visible:outline-none disabled:opacity-50";
  return (
    <div ref={wrap} className="relative" data-holiday-actions>
      <button ref={button} type="button" className="btn-secondary" aria-haspopup="menu" aria-expanded={open} data-week-options onClick={() => setOpen((o) => !o)}>
        Week options <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div role="menu" aria-label="Week options" className="absolute right-0 z-30 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-charcoal/10 bg-white p-1.5 shadow-lg" data-week-options-menu>
          {h.state.open && (
            <p className="mx-1.5 mb-1 rounded-xl bg-lilac-50 px-3 py-2 text-xs text-charcoal" data-menu-pause>Weekly fees are paused from {fmtDate(h.state.open.starts_on)} · {h.state.open.reason}. Resume from the banner on this page.</p>
          )}
          {/* As before: not offered for a week that's already paused, or while a pause is open. */}
          {paused ? (
            <p className="px-3 py-2.5 text-xs text-charcoal/70" data-no-fee-not-needed><span className="block text-sm font-semibold text-charcoal/60">No fees this week</span>Not needed: fees are already paused for this week.</p>
          ) : (
            <button type="button" role="menuitem" className={item} data-no-fee-open onClick={pick(() => h.openNoFee())}>
              <span className="block text-sm font-semibold text-charcoal">No fees this week</span>
              <span className="block text-xs text-charcoal/70">Choose children whose week is free. Their invoice shows the reason you pick.</span>
            </button>
          )}
          {!h.state.open && (
            <button type="button" role="menuitem" className={item} data-pause-open onClick={pick(h.openPause)}>
              <span className="block text-sm font-semibold text-charcoal">Pause weekly fees</span>
              <span className="block text-xs text-charcoal/70">Stop fees for every child from a Monday you choose, until you resume. Paused weeks are never billed later.</span>
            </button>
          )}
          <Link href="/finances/invoices?status=drafts&clear=1" role="menuitem" className={item} data-clear-drafts-link onClick={() => setOpen(false)}>
            <span className="block text-sm font-semibold text-charcoal">Clear eligible drafts</span>
            <span className="block text-xs text-charcoal/70">Remove unsent drafts for weeks you choose. Clearing a draft doesn&apos;t waive the fee: use one of the options above for that.</span>
          </Link>
          <Link href="/finances/fees/holiday" role="menuitem" className={cn(item, "text-sm font-medium text-lilac-700")} onClick={() => setOpen(false)}>Holiday fees report</Link>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The page's one main action (in the header)
// ---------------------------------------------------------------------------

/** "Review 3 families →", "Create 4 drafts", "Review 2 drafts →" or "Issue 2 approved": the first thing worth doing this week. */
export function WeeklyMainAction({ kind, label, weekStart, firstKey }: { kind: "review" | "create" | "approve" | "issue" | "none"; label: string; weekStart: string; firstKey?: string | null }) {
  if (kind === "none") return <p className="text-sm text-charcoal/70" data-main-action="none">Nothing waiting this week</p>;
  if (kind === "approve") return <Link href={`/finances/fees/review?week=${weekStart}`} className="btn-primary" data-main-action={kind}>{label} <span aria-hidden="true">→</span></Link>;
  if (kind === "issue") return <Link href={`/finances/fees/review?week=${weekStart}`} className="btn-primary" data-main-action={kind}>{label} <span aria-hidden="true">→</span></Link>;
  return (
    <button type="button" className="btn-primary" data-main-action={kind} onClick={() => window.dispatchEvent(new CustomEvent(SHOW_EVENT, { detail: kind === "review" ? { filter: "needs_review", family: firstKey ?? null } : { create: true } }))}>
      {label} {kind === "review" && <span aria-hidden="true">→</span>}
    </button>
  );
}
