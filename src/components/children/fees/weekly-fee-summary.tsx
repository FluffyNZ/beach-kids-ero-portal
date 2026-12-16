import Link from "next/link";
import { cn } from "@/lib/utils";
import {
  DAY_LABEL,
  DAY_SHORT,
  fmtHours,
  type FeeCalc,
} from "@/lib/fees/agreement";
import { clock } from "@/lib/centre-days";
import { EceConfirm } from "./ece-confirm";

// "Current weekly fee" — the same summary on a child's Bookings tab and in
// Fee settings, from the same calculation as Finance → Fees and invoices.
// Dollar total first, then how it's worked out, day by day.

const nzd = (n: number) => new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD" }).format(n);
const dayFmt = new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const weekLabel = (monday: string) => `week of ${dayFmt.format(new Date(`${monday}T00:00:00Z`))}`;
const range = (a: string | null, b: string | null) => (a && b ? `${clock(a)}–${clock(b)}` : null);

export type FeeSummaryData = {
  weekStart: string;
  thisWeek: string;
  effectiveFrom: string | null;
  usual: FeeCalc;
  week: FeeCalc;
  winzWeekly: number | null;
  turnsThreeOn: string | null;
  eceReference: string | null;
  discountReason: string | null;
  invoiceLine: { invoiceId: string; invoiceNumber: string; status: "draft" | "sent" | "paid"; held: boolean; feeTotal: number; parentPays: number } | null;
  /** For confirming 20 Hours ECE right here. */
  childId?: string;
  canEdit?: boolean;
};

/** One line: booked · 20 Hours ECE · remaining hours. */
export function EceHoursLine({ calc, counted = false }: { calc: FeeCalc; counted?: boolean }) {
  const booked = counted ? calc.countedHours : calc.bookedHours;
  const n = (h: number) => fmtHours(h).replace(/ h$/, "");
  let ece: string;
  switch (calc.eceSource) {
    case "confirmed":
      ece = `${n(calc.fundedHours)} ECE`;
      break;
    case "suggested":
      ece = `${n(calc.fundedHours)} suggested ECE`;
      break;
    case "not_using":
      ece = "0 ECE (not used here)";
      break;
    case "none":
      ece = "0 ECE (under 3)";
      break;
    default:
      ece = "ECE not known (no date of birth)";
  }
  return (
    <p className="text-sm font-medium tabular-nums text-charcoal" data-ece-line data-ece-source={calc.eceSource}>
      <span data-booked>{n(booked)} {counted && calc.days.some((d) => d.absenceCharge) ? "fee hours" : "booked"}</span> · <span data-ece>{ece}</span> · <span data-remaining>{n(calc.remainingHours)} remaining</span>
      {calc.eceSource === "suggested" && <span className="ml-1.5 rounded-full bg-status-attentionBg px-2 py-0.5 text-xs font-semibold text-charcoal">Estimate</span>}
    </p>
  );
}

/** The headline: the dollar amount (marked Estimate when it uses suggested
 * 20 Hours ECE), or — only when it can't be worked out — why not. */
export function FeeHeadline({ calc, label, winzWeekly, compact = false, children }: { calc: FeeCalc; label: string; winzWeekly: number | null; compact?: boolean; children?: React.ReactNode }) {
  if (calc.status === "needs_checking") {
    return (
      <div className="rounded-xl border-2 border-status-action bg-status-actionBg px-4 py-3" data-fee-status={calc.status}>
        <p className="text-xs font-semibold uppercase tracking-wide text-charcoal/70">{label}</p>
        <p className={cn("font-bold text-charcoal", compact ? "text-lg" : "text-xl")}>Fee needs checking</p>
        <ul className="mt-1 list-disc pl-5 text-sm text-charcoal">
          {calc.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        {children}
      </div>
    );
  }
  const estimate = calc.status === "estimate";
  return (
    <div className="rounded-xl border border-charcoal/10 bg-white px-4 py-3" data-fee-status={calc.status}>
      <p className="text-xs font-semibold uppercase tracking-wide text-charcoal/70">{estimate ? `Estimated ${label.charAt(0).toLowerCase()}${label.slice(1)}` : label}</p>
      <p className={cn("flex flex-wrap items-baseline gap-2 font-bold tabular-nums text-charcoal", compact ? "text-2xl" : "text-3xl")}>
        <span data-fee-amount>{nzd(calc.feeTotal!)}</span>
        {estimate && (
          <span className="rounded-full bg-status-attentionBg px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-charcoal" data-fee-estimate>
            Estimate
          </span>
        )}
      </p>
      <p className="text-sm text-charcoal/75">
        {calc.feeType === "fixed" ? "Fixed weekly fee (the agreed amount — not charged by the hour)" : `${fmtHours(calc.chargedHours)} charged × ${nzd(calc.hourlyRate)} an hour`}
        {calc.siblingDiscount > 0 && ` · sibling discount −${nzd(calc.siblingDiscount)}`}
        {calc.agreementDiscount > 0 && ` · agreed discount −${nzd(calc.agreementDiscount)}`}
        {!!calc.fixedAbsenceDiscount && ` · planned absence −${nzd(calc.fixedAbsenceDiscount)}`}
        {calc.waiverAmount > 0 && ` · waiver −${nzd(calc.waiverAmount)}`}
      </p>
      {winzWeekly ? (
        <p className="text-sm text-charcoal/75">
          WINZ pays {nzd(Math.min(calc.winz, calc.feeTotal!))} · family pays <span className="font-semibold text-charcoal">{nzd(calc.parentPays!)}</span>
        </p>
      ) : null}
      {children}
    </div>
  );
}

/** Booked, funded and charged hours, day by day. */
export function FeeDays({ calc, showCounted = false }: { calc: FeeCalc; showCounted?: boolean }) {
  const fixed = calc.feeType === "fixed";
  const held = false;
  const eceCell = calc.eceSource === "not_using" ? "None (not used here)" : calc.eceSource === "none" ? "—" : calc.eceSource === "unknown_age" ? "Not known" : null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] text-sm" data-fee-days>
        <thead>
          <tr className="border-b border-charcoal/10 text-left text-xs uppercase tracking-wide text-charcoal/60">
            <th className="py-2 pr-2 font-semibold">Day</th>
            <th className="px-2 py-2 font-semibold">Session</th>
            <th className="px-2 py-2 text-right font-semibold">{showCounted ? "Fee hours" : "Booked"}</th>
            <th className="px-2 py-2 font-semibold">20 Hours ECE here</th>
            <th className="py-2 pl-2 text-right font-semibold">Charged</th>
          </tr>
        </thead>
        <tbody>
          {calc.days.map((d) => {
            const booked = d.bookedHours > 0;
            return (
              <tr key={d.day} className="border-b border-charcoal/5 align-top" data-fee-day={d.day}>
                <td className="py-2 pr-2 font-medium text-charcoal">
                  <span className="sm:hidden">{DAY_SHORT[d.day]}</span>
                  <span className="hidden sm:inline">{DAY_LABEL[d.day]}</span>
                </td>
                <td className="px-2 py-2 text-charcoal/80">
                  {booked ? range(d.bookedStart, d.bookedEnd) : "Not booked"}
                  {showCounted && d.note && <span className="block text-xs text-charcoal/70">{d.note}</span>}
                </td>
                <td className="px-2 py-2 text-right tabular-nums">{booked ? fmtHours(showCounted ? d.countedHours : d.bookedHours) : "—"}</td>
                <td className="px-2 py-2">
                  {calc.eceSource === "suggested" ? (
                    d.suggestedHere ? (
                      <span className="tabular-nums" data-suggested-day={d.day}>
                        {fmtHours(d.fundedHours)} <span className="text-xs text-charcoal/70">suggested</span>
                      </span>
                    ) : (
                      <span className="text-charcoal/50">—</span>
                    )
                  ) : calc.eceSource === "confirmed" ? (
                    d.allocatedHere ? (
                      <>
                        <span className="tabular-nums">{fmtHours(d.fundedHours)}</span>
                        {d.fundedFrom && d.fundedTo ? (
                          <span className="block text-xs text-charcoal/70">{range(d.fundedFrom, d.fundedTo)}</span>
                        ) : (
                          <span className="block text-xs text-charcoal/70">{fmtHours(d.allocatedHere)} allocated (no set times)</span>
                        )}
                        {d.allocatedOther ? <span className="block text-xs text-charcoal/70">+ {fmtHours(d.allocatedOther)} at another service</span> : null}
                      </>
                    ) : d.allocatedOther ? (
                      <span className="text-xs text-charcoal/70">None here · {fmtHours(d.allocatedOther)} at another service</span>
                    ) : (
                      <span className="text-charcoal/50">—</span>
                    )
                  ) : (
                    <span className="text-xs text-charcoal/60">{booked ? eceCell : "—"}</span>
                  )}
                </td>
                <td className="py-2 pl-2 text-right tabular-nums">
                  {fixed ? <span className="text-xs text-charcoal/70">{d.absenceCharge === "waive" ? "No charge" : "Fixed fee"}</span> : held ? <span className="text-xs text-charcoal/70">{booked ? "On hold" : "—"}</span> : booked || d.countedHours ? fmtHours(d.chargedHours) : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="font-semibold text-charcoal">
            <td className="py-2 pr-2" colSpan={2}>
              Week total
            </td>
            <td className="px-2 py-2 text-right tabular-nums">{fmtHours(showCounted ? calc.countedHours : calc.bookedHours)}</td>
            <td className="px-2 py-2 tabular-nums">{calc.eceSource === "confirmed" || calc.eceSource === "suggested" ? `${fmtHours(calc.fundedHours)}${calc.eceSource === "suggested" ? " (estimate)" : ""}` : eceCell}</td>
            <td className="py-2 pl-2 text-right tabular-nums">{fixed ? "Fixed fee" : held ? "On hold" : fmtHours(calc.chargedHours)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export function WeeklyFeeSummary({ data, weekHref, idPrefix = "fee" }: { data: FeeSummaryData; weekHref: (monday: string) => string; idPrefix?: string }) {
  const { usual, week } = data;
  const sameAsUsual =
    week.status === usual.status && week.feeTotal === usual.feeTotal && week.differences.length === 0 && !week.usedConfirmedHours;
  const prev = shift(data.weekStart, -7);
  const next = shift(data.weekStart, 7);
  return (
    <section className="flex flex-col gap-4" aria-labelledby={`${idPrefix}-title`} data-weekly-fee-summary>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={`${idPrefix}-title`} className="text-base font-semibold text-charcoal">
          Current weekly fee
        </h3>
        <p className="text-xs text-charcoal/70" data-effective-from>
          {data.effectiveFrom ? `In place since the ${weekLabel(data.effectiveFrom)}` : "In place since before fee records began"}
        </p>
      </div>

      <FeeHeadline calc={usual} label="Weekly fee" winzWeekly={data.winzWeekly}>
        <div className="mt-2 flex flex-col gap-1 border-t border-charcoal/10 pt-2">
          <EceHoursLine calc={usual} />
          {usual.eceSource === "confirmed" && data.eceReference && <p className="text-xs text-charcoal/60" data-ece-reference>20 Hours ECE confirmed · {data.eceReference}</p>}
          {usual.eceSource === "none" && data.turnsThreeOn && (
            <p className="text-xs text-charcoal/60">20 Hours ECE is suggested from {dayFmt.format(new Date(`${data.turnsThreeOn}T00:00:00Z`))}, when they turn 3.</p>
          )}
          {data.discountReason && <p className="text-xs text-charcoal/70">Discount: {data.discountReason}</p>}
        </div>
      </FeeHeadline>

      {usual.needsConfirmation && data.childId && (
        <EceConfirm childId={data.childId} weekStart={data.weekStart} calc={usual} canEdit={!!data.canEdit} idPrefix={idPrefix} />
      )}

      <details className="group rounded-xl border border-charcoal/10 bg-white px-4 py-2" data-fee-days-details>
        <summary className="cursor-pointer py-1 text-sm font-medium text-lilac-700">Day by day</summary>
        <div className="pt-2">
          <FeeDays calc={usual} />
        </div>
      </details>

      <div className="flex flex-col gap-2 rounded-xl border border-charcoal/10 bg-canvas px-4 py-3" data-fee-week={data.weekStart}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-charcoal">
            {data.weekStart === data.thisWeek ? "This week" : "Selected week"} — {weekLabel(data.weekStart)}
          </p>
          <nav className="flex gap-1" aria-label="Choose week">
            <Link href={weekHref(prev)} className="btn-ghost h-9 px-2.5 text-sm" scroll={false}>
              ← Previous
            </Link>
            {data.weekStart !== data.thisWeek && (
              <Link href={weekHref(data.thisWeek)} className="btn-ghost h-9 px-2.5 text-sm" scroll={false}>
                This week
              </Link>
            )}
            <Link href={weekHref(next)} className="btn-ghost h-9 px-2.5 text-sm" scroll={false}>
              Next →
            </Link>
          </nav>
        </div>
        {sameAsUsual ? (
          <p className="text-sm text-charcoal" data-week-same>
            {week.status !== "needs_checking" ? `${nzd(week.feeTotal!)}${week.status === "estimate" ? " (estimate)" : ""} — the usual fee. No closures, reduced hours or waivers this week.` : "Same as the usual week."}
          </p>
        ) : (
          <>
            <FeeHeadline calc={week} label="Charge for this week" winzWeekly={data.winzWeekly} compact />
            {week.status !== "needs_checking" && usual.status !== "needs_checking" && week.feeTotal !== usual.feeTotal && (
              <p className="text-sm text-charcoal" data-week-difference>
                {nzd(week.feeTotal!)} this week instead of the usual {nzd(usual.feeTotal!)} ({week.feeTotal! < usual.feeTotal! ? "−" : "+"}
                {nzd(Math.abs(week.feeTotal! - usual.feeTotal!))}).
              </p>
            )}
            {(week.differences.length > 0 || week.usedConfirmedHours) && (
              <ul className="list-disc pl-5 text-sm text-charcoal" data-week-reasons>
                {week.usedConfirmedHours && <li>Confirmed attendance is used this week, except where a planned absence keeps the usual booked charge.</li>}
                {week.differences.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            )}
            {(week.usedConfirmedHours || week.differences.some((d) => !d.startsWith("Fee "))) && <FeeDays calc={week} showCounted />}
          </>
        )}
        <p className="text-sm" data-invoice-line>
          {data.invoiceLine ? (
            <Link href={`/finances/invoices?invoice=${data.invoiceLine.invoiceId}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              {data.invoiceLine.status === "draft"
                ? data.invoiceLine.held && data.invoiceLine.feeTotal === 0
                  ? `Draft invoice ${data.invoiceLine.invoiceNumber} — flagged until this fee is checked (not sent)`
                  : `Draft invoice ${data.invoiceLine.invoiceNumber}: ${nzd(data.invoiceLine.feeTotal)} for this child — not sent yet${data.invoiceLine.held ? " (flagged: confirm 20 Hours ECE before sending)" : ""}`
                : `Invoiced: ${nzd(data.invoiceLine.feeTotal)} for this child on ${data.invoiceLine.invoiceNumber} (${data.invoiceLine.status === "paid" ? "paid" : "sent"})`}
            </Link>
          ) : (
            <span className="text-charcoal/70">No invoice for this week yet — the amounts above are the calculation, not an invoice.</span>
          )}
        </p>
      </div>
    </section>
  );
}

function shift(monday: string, days: number): string {
  const d = new Date(`${monday}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
