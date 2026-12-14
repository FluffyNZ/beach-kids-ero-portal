import { fmtDays, fmtHours, fmtPayDate, fmtWeeks, periodLabel } from "@/lib/payroll/format";
import type { BalanceFigures } from "@/lib/payroll/smartly";
import { cn } from "@/lib/utils";

// Smartly leave balances as printed (0113), for the staff profile's Leave
// tab and a staff member's own "My leave". Annual leave: the reported
// balance in weeks with Smartly's equivalent hours, labelled as including
// accrued leave (it isn't all entitled leave); earned, accrued and taken
// behind "Details". Sick leave in days. Not reported is never zero.

function Row({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1 text-sm">
      <dt className="text-charcoal/70">{label}</dt>
      <dd className="tabular-nums text-charcoal" data-leave-figure={testId}>
        {value}
      </dd>
    </div>
  );
}

export function LeaveBalances({
  periodEnd,
  figures,
  lastAnnual = null,
  lastSick = null,
  note,
  compact = false,
}: {
  periodEnd: string;
  figures: BalanceFigures;
  /** The last period that had a row, when this one doesn't (history only). */
  lastAnnual?: { periodEnd: string; figures: BalanceFigures } | null;
  lastSick?: { periodEnd: string; figures: BalanceFigures } | null;
  note?: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3" data-leave-balances>
      <p className="inline-flex w-fit items-center rounded-full bg-lilac-50 px-3 py-1 text-sm font-semibold text-charcoal" data-leave-period>
        {periodLabel(periodEnd)}
      </p>
      <div className={cn("grid gap-3", compact ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1 md:grid-cols-2")}>
        <section className="rounded-xl border border-charcoal/10 p-4" aria-label="Annual leave" data-leave-annual={figures.annual_reported ? "reported" : "not-reported"}>
          <h4 className="text-sm font-semibold text-charcoal">Annual leave</h4>
          {figures.annual_reported ? (
            <>
              <p className="mt-1 text-2xl font-bold tabular-nums text-charcoal" data-leave-figure="annual-balance">
                {fmtWeeks(figures.annual_balance_weeks)}
              </p>
              <p className="text-sm text-charcoal/80" data-leave-figure="annual-hours">
                {figures.annual_equivalent_hours !== null ? `About ${fmtHours(figures.annual_equivalent_hours)}` : "Hours not reported"}
              </p>
              <p className="mt-1 text-xs font-medium text-charcoal/70">Includes accrued leave</p>
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer font-medium text-lilac-700">Details</summary>
                <dl className="mt-1 divide-y divide-charcoal/5">
                  <Row label="Earned" value={fmtWeeks(figures.annual_earned_weeks)} testId="annual-earned" />
                  <Row label="Accrued (not yet a full year)" value={fmtWeeks(figures.annual_accrued_weeks)} testId="annual-accrued" />
                  <Row label="Taken" value={fmtWeeks(figures.annual_taken_weeks)} testId="annual-taken" />
                  {figures.annual_reported_anniversary && <Row label="Smartly leave anniversary" value={fmtPayDate(figures.annual_reported_anniversary)} />}
                </dl>
                <p className="mt-1 text-xs text-charcoal/60">As printed by Smartly. The balance isn&apos;t worked out again here.</p>
              </details>
            </>
          ) : (
            <NotReported last={lastAnnual ? `${fmtWeeks(lastAnnual.figures.annual_balance_weeks)} to ${fmtPayDate(lastAnnual.periodEnd)}` : null} />
          )}
        </section>
        <section className="rounded-xl border border-charcoal/10 p-4" aria-label="Sick leave" data-leave-sick={figures.sick_reported ? "reported" : "not-reported"}>
          <h4 className="text-sm font-semibold text-charcoal">Sick leave</h4>
          {figures.sick_reported ? (
            <>
              <p className="mt-1 text-2xl font-bold tabular-nums text-charcoal" data-leave-figure="sick-balance">
                {fmtDays(figures.sick_balance_days)}
              </p>
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer font-medium text-lilac-700">Details</summary>
                <dl className="mt-1 divide-y divide-charcoal/5">
                  <Row label="Earned" value={fmtDays(figures.sick_earned_days)} testId="sick-earned" />
                  <Row label="Taken" value={fmtDays(figures.sick_taken_days)} testId="sick-taken" />
                  {figures.sick_reported_anniversary && <Row label="Smartly leave anniversary" value={fmtPayDate(figures.sick_reported_anniversary)} />}
                </dl>
              </details>
            </>
          ) : (
            <NotReported last={lastSick ? `${fmtDays(lastSick.figures.sick_balance_days)} to ${fmtPayDate(lastSick.periodEnd)}` : null} />
          )}
        </section>
      </div>
      {note}
    </div>
  );
}

function NotReported({ last }: { last: string | null }) {
  return (
    <>
      <p className="mt-1 text-lg font-semibold text-charcoal/70" data-leave-not-reported>
        Not reported
      </p>
      <p className="text-xs text-charcoal/60">Smartly&apos;s report for this pay period had no row for it.{last ? ` Earlier figure (history only): ${last}.` : ""}</p>
    </>
  );
}
