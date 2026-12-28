import Link from "next/link";
import { getHolidayState } from "@/lib/data/holiday-fees";
import { FeePauseBanner, HolidayFeeActions, HolidayFeesProvider } from "@/components/finances/holiday-fees";
import { FinancePage, FigureStrip } from "@/components/finances/finance-page";
import { FinanceWeekPicker } from "@/components/finances/finance-week-picker";
import { FeeReviewTable } from "@/components/finances/fee-review-table";
import { getFeeReview } from "@/lib/data/finance-hub";
import { fmtWeek, plural } from "@/lib/finance-format";
import { addDays, formatCurrency, mondayOfDateString, nzTodayDateString } from "@/lib/utils";
import { reducedHoursLabel } from "@/lib/centre-days";
import { BOOKED_MINIMUM_FROM } from "@/lib/fees/agreement";
import { readyCheckLines, readyCheckVisible } from "@/lib/fees/ready-check";
import { getWeekMovers } from "@/lib/data/fee-ready-check";
import { FeesReadyCheck } from "@/components/finances/fees-ready-check";

export const metadata = { title: "Fees" };

export const dynamic = "force-dynamic";

const FILTERS = ["ready", "invoiced", "changed", "unlinked", "on_hold", "paused", "no_fee"] as const;
const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"] as const;
const dayFmt = new Intl.DateTimeFormat("en-NZ", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export default async function FeesPage({ searchParams }: { searchParams: { week?: string; status?: string } }) {
  const thisWeek = mondayOfDateString(nzTodayDateString());
  const weekStart = searchParams.week && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.week) ? mondayOfDateString(searchParams.week) : thisWeek;
  const [data, movers, holiday] = await Promise.all([getFeeReview(weekStart), getWeekMovers(weekStart).catch(() => null), getHolidayState()]);
  // F3: the check before the drafts, from the Friday before until the drafts exist.
  const showCheck = !data.pause && readyCheckVisible(data.today, weekStart, data.rows);
  const checkLines = showCheck ? readyCheckLines({ weekStart, closures: data.closures, rows: data.rows, movers }) : [];
  const nextWeek = addDays(thisWeek, 7);
  const nextWeekSoon = weekStart === thisWeek && data.today >= addDays(nextWeek, -3);
  const initialFilter = FILTERS.find((f) => f === searchParams.status);
  const enteredFamilies = data.rows.filter((r) => r.billPayerId && !r.isEstimated).length;
  const closureNotes = WEEKDAYS.flatMap((key, i) => {
    const day = data.closures.days[key];
    if (!day) return [];
    const label = dayFmt.format(new Date(`${addDays(weekStart, i)}T00:00:00Z`)).replace(",", "");
    return [`${label}: ${day.state === "closed" ? "closed" : reducedHoursLabel(day).replace(/^\w/, (c) => c.toLowerCase())} (${day.reason})`];
  });

  return (
    <FinancePage title="Fees" description="Review each family account's fees for a billing week before invoicing.">
     <HolidayFeesProvider state={holiday} week={weekStart}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <FinanceWeekPicker weekStart={weekStart} thisWeek={thisWeek} basePath="/finances/fees" />
        <HolidayFeeActions />
      </div>
      <FeePauseBanner where="fees" />
      {data.feeStateComplete === false && holiday.ok && (
        <div role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal" data-fee-state-unknown>
          <p className="font-medium">Fee waivers couldn&apos;t be checked for this week.</p>
          <p className="mt-0.5">Fees are shown as needing a check and nothing can be drafted until they can be read. Refresh the page.</p>
        </div>
      )}

      {data.copiedFrom && (
        <div role="note" className="rounded-xl border border-lilac-200 bg-lilac-50 px-4 py-3 text-sm text-charcoal" data-fees-copied-week>
          <p className="font-medium">One-off for the move to Earlydesk: this week is billed as an identical copy of the week of {fmtWeek(data.copiedFrom)}.</p>
          <p className="mt-0.5">
            Bookings, 20 Hours ECE, rates, WINZ, discounts and totals are that week&apos;s; only the billing dates differ. No attendance, fee arrangement or 20 Hours ECE record for this week has been changed.{" "}
            <Link href="/finances/transition" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              Compare the three weeks
            </Link>
          </p>
        </div>
      )}

      {data.rows.some((r) => r.children.some((c) => c.fee_status === "needs_checking")) && (
        <div role="note" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal" data-fees-on-hold>
          <p className="font-medium">
            {(() => {
              const n = data.rows.reduce((s, r) => s + r.children.filter((c) => c.fee_status === "needs_checking").length, 0);
              return `${n} ${n === 1 ? "child's fee needs" : "children's fees need"} checking this week.`;
            })()}
          </p>
          <p className="mt-0.5">
            They aren&apos;t in the totals, and their family&apos;s invoice stays a draft until checked. Fees marked Estimate are included, using suggested 20 Hours ECE.{" "}
            <Link href="/finances/fees/ece-review" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              Open the 20 Hours ECE review
            </Link>
          </p>
        </div>
      )}

      {!data.hoursConfirmed && (
        <div role="note" className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal" data-fees-booked-note>
          <p className="font-medium">Fees for {fmtWeek(weekStart)} are charged on each child&apos;s booked hours.</p>
          <p className="mt-0.5">
            Absences don&apos;t change the fee unless the day is marked no charge on Planned absences.
            {weekStart >= BOOKED_MINIMUM_FROM ? " Hours entered for an extra day or a late stay are added; fewer hours than booked never lower the fee." : ""}{" "}
            <Link href={`/children/hours?week=${weekStart}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              Change hours for this week
            </Link>
          </p>
        </div>
      )}

      {!data.closures.complete && (
        <div role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal">
          <p className="font-medium">Centre closures couldn&apos;t be loaded.</p>
          <p className="mt-0.5">
            Fees still leave out public holidays, but other closures and reduced-hours days may be charged. Refresh the page before drafting
            invoices.
          </p>
        </div>
      )}

      {closureNotes.length > 0 && (
        <div role="note" className="rounded-xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal">
          <p className="font-medium">Closures this week aren&apos;t charged</p>
          <p className="mt-0.5 text-charcoal/80">{closureNotes.join(" · ")}</p>
          <p className="mt-0.5 text-charcoal/70">
            Closed days count as 0 booked hours; on reduced-hours days only the open part of each booked session is charged. Hours
            entered for the week, fixed weekly fees and invoices already drafted keep their amounts.
          </p>
        </div>
      )}

      {showCheck && <FeesReadyCheck lines={checkLines} weekLabel={fmtWeek(weekStart)} />}
      {nextWeekSoon && (
        <p className="text-sm" data-next-week-check>
          <Link href={`/finances/fees?week=${nextWeek}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
            Check next week before its drafts ({fmtWeek(nextWeek)})
          </Link>
        </p>
      )}

      <FigureStrip
        figures={[
          {
            label: "Family accounts",
            value: data.totals.families,
            scope: `With enrolled children, week of ${fmtWeek(weekStart)}`,
            detail: enteredFamilies > 0 ? `${plural(enteredFamilies, "family", "families")} with hours entered for the week` : "All charged on booked hours",
          },
          {
            label: "Families pay",
            value: formatCurrency(data.totals.parentPays),
            scope: data.pause ? `Fees paused · ${data.pause.reason}` : "Total across family accounts this week",
            detail: (data.notCharged ?? 0) > 0 ? `${formatCurrency(data.notCharged ?? 0)} of fees not charged this week` : data.totals.unlinkedParentPays > 0 ? `Plus ${formatCurrency(data.totals.unlinkedParentPays)} for children with no family account` : undefined,
          },
          {
            label: "WINZ subsidies",
            value: formatCurrency(data.totals.winz),
            scope: "Applied to family fees this week (never more than the fee)",
            detail: data.winzUnused > 0 ? `${formatCurrency(data.winzUnused)} more is on file than the fees it covers — check those children` : undefined,
            emphasis: data.winzUnused > 0 ? "attention" : undefined,
          },
          {
            label: "Total fees",
            value: formatCurrency(data.totals.feeTotal),
            scope: "Families pay + WINZ subsidies; 20 Hours ECE hours aren't charged",
            detail: data.hoursConfirmed ? undefined : "Estimate",
          },
        ]}
      />

      <FeeReviewTable rows={data.rows} weekStart={weekStart} initialFilter={initialFilter} historical={Boolean(data.copiedFrom)} paused={Boolean(data.pause)} noDrafting={data.feeStateComplete === false || !holiday.ok} />

      <p className="text-xs text-charcoal/70">
        Fees use the rates, 20 Hours ECE caps and sibling discount in{" "}
        <Link href="/settings" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
          Settings
        </Link>
        . Invoices keep the amount they were drafted with, even if hours change later.
      </p>
     </HolidayFeesProvider>
    </FinancePage>
  );
}
