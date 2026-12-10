import Link from "next/link";
import { cn } from "@/lib/utils";
import {
  DAY_LABEL,
  DAY_SHORT,
  ECE_STATUS_LABEL,
  ON_HOLD_TEXT,
  fmtHours,
  type FeeCalc,
} from "@/lib/fees/agreement";
import { clock } from "@/lib/centre-days";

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
};

/** The headline: dollar amount, or exactly why there isn't one. */
export function FeeHeadline({ calc, label, winzWeekly, compact = false }: { calc: FeeCalc; label: string; winzWeekly: number | null; compact?: boolean }) {
  if (calc.status !== "ok") {
    return (
      <div className={cn("rounded-xl border-2 px-4 py-3", calc.status === "on_hold" ? "border-status-attention bg-status-attentionBg" : "border-status-action bg-status-actionBg")} data-fee-status={calc.status}>
        <p className="text-xs font-semibold uppercase tracking-wide text-charcoal/70">{label}</p>
        <p className={cn("font-bold text-charcoal", compact ? "text-lg" : "text-xl")}>{calc.status === "on_hold" ? ON_HOLD_TEXT : "Fee needs checking"}</p>
        <ul className="mt-1 list-disc pl-5 text-sm text-charcoal">
          {calc.problems.filter((p) => p !== ON_HOLD_TEXT).map((p) => (
            <li key={p}>{p}</li>
          ))}
          {calc.status === "on_hold" && <li>Record the signed allocation in Fee settings — no hours are assumed until then.</li>}
        </ul>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-charcoal/10 bg-white px-4 py-3" data-fee-status="ok">
      <p className="text-xs font-semibold uppercase tracking-wide text-charcoal/70">{label}</p>
      <p className={cn("font-bold tabular-nums text-charcoal", compact ? "text-2xl" : "text-3xl")} data-fee-amount>
        {nzd(calc.feeTotal!)}
      </p>
      <p className="text-sm text-charcoal/75">
        {calc.feeType === "fixed" ? "Fixed weekly fee (the agreed amount — not charged by the hour)" : `${fmtHours(calc.chargedHours)} charged × ${nzd(calc.hourlyRate)} an hour`}
        {calc.siblingDiscount > 0 && ` · sibling discount −${nzd(calc.siblingDiscount)}`}
        {calc.agreementDiscount > 0 && ` · agreed discount −${nzd(calc.agreementDiscount)}`}
        {calc.waiverAmount > 0 && ` · waiver −${nzd(calc.waiverAmount)}`}
      </p>
      {winzWeekly ? (
        <p className="text-sm text-charcoal/75">
          WINZ pays {nzd(Math.min(calc.winz, calc.feeTotal!))} · family pays <span className="font-semibold text-charcoal">{nzd(calc.parentPays!)}</span>
        </p>
      ) : null}
    </div>
  );
}

/** Booked, funded and charged hours, day by day. */
export function FeeDays({ calc, showCounted = false }: { calc: FeeCalc; showCounted?: boolean }) {
  const fixed = calc.feeType === "fixed";
  // While 20 Hours ECE isn't verified the charged hours aren't known — never
  // show booked hours as if they were all charged.
  const held = calc.status === "on_hold";
  const eceCell = calc.eceStatus === "not_verified" ? (calc.eceApplies ? "Not verified" : "—") : calc.eceStatus === "confirmed_not_using" ? "None (not used here)" : null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] text-sm" data-fee-days>
        <thead>
          <tr className="border-b border-charcoal/10 text-left text-xs uppercase tracking-wide text-charcoal/60">
            <th className="py-2 pr-2 font-semibold">Day</th>
            <th className="px-2 py-2 font-semibold">Session</th>
            <th className="px-2 py-2 text-right font-semibold">Booked</th>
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
                  {calc.eceStatus === "confirmed_allocation" ? (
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
                    <span className={cn("text-xs", eceCell === "Not verified" ? "font-medium text-charcoal" : "text-charcoal/60")}>{booked ? eceCell : "—"}</span>
                  )}
                </td>
                <td className="py-2 pl-2 text-right tabular-nums">
                  {fixed ? <span className="text-xs text-charcoal/70">Fixed fee</span> : held ? <span className="text-xs text-charcoal/70">{booked ? "On hold" : "—"}</span> : booked || d.countedHours ? fmtHours(d.chargedHours) : "—"}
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
            <td className="px-2 py-2 tabular-nums">{calc.eceStatus === "confirmed_allocation" ? fmtHours(calc.fundedHours) : eceCell}</td>
            <td className="py-2 pl-2 text-right tabular-nums">{fixed ? "Fixed fee" : held ? "On hold" : fmtHours(calc.chargedHours)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function EceLine({ calc, reference, turnsThreeOn }: { calc: FeeCalc; reference: string | null; turnsThreeOn: string | null }) {
  const status = calc.eceStatus;
  let text: string;
  if (status === "confirmed_allocation") text = `${fmtHours(calc.fundedHours)} a week at Beach Kids — ${ECE_STATUS_LABEL[status]}`;
  else if (status === "confirmed_not_using") text = ECE_STATUS_LABEL[status];
  else if (!calc.eceApplies) text = `Not yet verified — not needed until age 3${turnsThreeOn ? ` (turns 3 on ${dayFmt.format(new Date(`${turnsThreeOn}T00:00:00Z`))})` : ""}`;
  else text = "Not yet verified — no hours are assumed";
  return (
    <span data-ece-status={status}>
      {text}
      {reference && status !== "not_verified" ? <span className="text-charcoal/60"> · Ref: {reference}</span> : null}
    </span>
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

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <FeeHeadline calc={usual} label="Usual weekly fee" winzWeekly={data.winzWeekly} />
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm" data-fee-facts>
          <dt className="text-charcoal/70">Booked</dt>
          <dd className="font-medium tabular-nums text-charcoal">{fmtHours(usual.bookedHours)} a week</dd>
          <dt className="text-charcoal/70">20 Hours ECE</dt>
          <dd className="text-charcoal">
            <EceLine calc={usual} reference={data.eceReference} turnsThreeOn={data.turnsThreeOn} />
          </dd>
          <dt className="text-charcoal/70">Charged for</dt>
          <dd className="font-medium tabular-nums text-charcoal">{usual.feeType === "fixed" ? "Fixed weekly fee" : usual.status === "on_hold" ? "On hold" : fmtHours(usual.chargedHours)}</dd>
          {data.discountReason && (
            <>
              <dt className="text-charcoal/70">Discount</dt>
              <dd className="text-charcoal">{data.discountReason}</dd>
            </>
          )}
        </dl>
      </div>

      <FeeDays calc={usual} />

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
            {week.status === "ok" ? `${nzd(week.feeTotal!)} — the usual fee. No closures, reduced hours or waivers this week.` : "Same as the usual week."}
          </p>
        ) : (
          <>
            <FeeHeadline calc={week} label="Charge for this week" winzWeekly={data.winzWeekly} compact />
            {week.status === "ok" && usual.status === "ok" && week.feeTotal !== usual.feeTotal && (
              <p className="text-sm text-charcoal" data-week-difference>
                {nzd(week.feeTotal!)} this week instead of the usual {nzd(usual.feeTotal!)} ({week.feeTotal! < usual.feeTotal! ? "−" : "+"}
                {nzd(Math.abs(week.feeTotal! - usual.feeTotal!))}).
              </p>
            )}
            {(week.differences.length > 0 || week.usedConfirmedHours) && (
              <ul className="list-disc pl-5 text-sm text-charcoal" data-week-reasons>
                {week.usedConfirmedHours && <li>Confirmed attendance has been entered for this week and is used instead of booked hours.</li>}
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
                  ? `Draft invoice ${data.invoiceLine.invoiceNumber} — on hold until this fee is checked (not sent)`
                  : `Draft invoice ${data.invoiceLine.invoiceNumber}: ${nzd(data.invoiceLine.feeTotal)} for this child — not sent yet${data.invoiceLine.held ? " (on hold)" : ""}`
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
