import Link from "next/link";
import { getHolidayState } from "@/lib/data/holiday-fees";
import { FeePauseBanner, HolidayFeesProvider } from "@/components/finances/holiday-fees";
import { FinancePage } from "@/components/finances/finance-page";
import { FinanceWeekPicker } from "@/components/finances/finance-week-picker";
import { WeekOptionsMenu, WeeklyFees, WeeklyMainAction } from "@/components/finances/weekly-fees";
import { getFeeReview } from "@/lib/data/finance-hub";
import { fmtWeek } from "@/lib/finance-format";
import { addDays, mondayOfDateString, nzTodayDateString } from "@/lib/utils";
import { reducedHoursLabel } from "@/lib/centre-days";
import { BOOKED_MINIMUM_FROM } from "@/lib/fees/agreement";
import { readyCheckLines, readyCheckVisible } from "@/lib/fees/ready-check";
import { mainAction, readyDrafts, weeklyCounts, weeklyRow, type WeeklyGroup } from "@/lib/fees/weekly-view";
import { getWeekMovers } from "@/lib/data/fee-ready-check";
import { FeesReadyCheck } from "@/components/finances/fees-ready-check";

export const metadata = { title: "Fees" };

export const dynamic = "force-dynamic";

const GROUPS = ["needs_review", "ready", "issued", "no_charge"] as const;
// Links from before the redesign used the old status names: they land on the matching group.
const OLD_STATUS: Record<string, WeeklyGroup> = { ready: "ready", invoiced: "issued", changed: "needs_review", unlinked: "needs_review", on_hold: "needs_review", paused: "no_charge", no_fee: "no_charge" };
const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"] as const;
const dayFmt = new Intl.DateTimeFormat("en-NZ", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export default async function FeesPage({ searchParams }: { searchParams: { week?: string; status?: string; show?: string; family?: string; create?: string } }) {
  const thisWeek = mondayOfDateString(nzTodayDateString());
  const weekStart = searchParams.week && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.week) ? mondayOfDateString(searchParams.week) : thisWeek;
  const [data, movers, holiday] = await Promise.all([getFeeReview(weekStart), getWeekMovers(weekStart).catch(() => null), getHolidayState()]);
  // F3: the check before the drafts, from the Friday before until the drafts exist.
  const showCheck = !data.pause && readyCheckVisible(data.today, weekStart, data.rows);
  const checkLines = showCheck ? readyCheckLines({ weekStart, closures: data.closures, rows: data.rows, movers }) : [];
  const nextWeek = addDays(thisWeek, 7);
  const nextWeekSoon = weekStart === thisWeek && data.today >= addDays(nextWeek, -3);
  const initialFilter = GROUPS.find((g) => g === searchParams.show) ?? (searchParams.status ? OLD_STATUS[searchParams.status] : undefined) ?? "all";
  const closureNotes = WEEKDAYS.flatMap((key, i) => {
    const day = data.closures.days[key];
    if (!day) return [];
    const label = dayFmt.format(new Date(`${addDays(weekStart, i)}T00:00:00Z`)).replace(",", "");
    return [`${label}: ${day.state === "closed" ? "closed" : reducedHoursLabel(day).replace(/^\w/, (c) => c.toLowerCase())} (${day.reason})`];
  });
  const historical = Boolean(data.copiedFrom);
  // Nothing is drafted on figures that can't be verified: pauses, waivers or closures that couldn't be read.
  const noDrafting = data.feeStateComplete === false || !holiday.ok || !data.closures.complete;

  // The one main action for the week, worked out from the same rows the list shows.
  const views = data.rows.map((r) => ({ ...r, view: weeklyRow(r, data.today, weekStart) })).sort((a, b) => a.familyName.localeCompare(b.familyName));
  const counts = weeklyCounts(views.map((r) => r.view));
  const main = mainAction(counts, historical || noDrafting ? 0 : views.filter((r) => r.view.readyToDraft).length, readyDrafts(views).ids.length, views.filter((r) => r.view.stage === "approved").length);
  const firstReview = views.find((r) => r.view.group === "needs_review")?.key ?? null;
  const held = data.rows.reduce((s, r) => s + r.children.filter((c) => c.fee_status === "needs_checking").length, 0);

  return (
    <HolidayFeesProvider state={holiday} week={weekStart}>
      <FinancePage
        title="Fees"
        description="What needs a look, what's ready and what's been issued this week."
        actions={
          <>
            <WeekOptionsMenu />
            <WeeklyMainAction kind={main.kind} label={main.label} weekStart={weekStart} firstKey={firstReview} />
          </>
        }
      >
        <FinanceWeekPicker weekStart={weekStart} thisWeek={thisWeek} basePath="/finances/fees" />
        <FeePauseBanner where="fees" />
        {data.feeStateComplete === false && holiday.ok && (
          <div role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal" data-fee-state-unknown>
            <p className="font-medium">Fee waivers couldn&apos;t be checked for this week.</p>
            <p className="mt-0.5">Fees are shown as needing a check and nothing can be drafted until they can be read. Refresh the page.</p>
          </div>
        )}
        {!data.closures.complete && (
          <div role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-4 py-3 text-sm text-charcoal" data-closures-unknown>
            <p className="font-medium">Centre closures couldn&apos;t be loaded.</p>
            <p className="mt-0.5">Fees could include days the centre was closed, so nothing can be drafted or updated until they can be read. Refresh the page.</p>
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
        {showCheck && <FeesReadyCheck lines={checkLines} weekLabel={fmtWeek(weekStart)} />}
        {nextWeekSoon && (
          <p className="text-sm" data-next-week-check>
            <Link href={`/finances/fees?week=${nextWeek}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              Check next week before its drafts ({fmtWeek(nextWeek)})
            </Link>
          </p>
        )}

        <WeeklyFees
          key={weekStart}
          rows={data.rows}
          weekStart={weekStart}
          today={data.today}
          initialFilter={initialFilter}
          initialFamily={searchParams.family && data.rows.some((r) => r.key === searchParams.family) ? searchParams.family : null}
          initialCreate={searchParams.create === "1" && !historical && !noDrafting}
          historical={historical}
          noDrafting={noDrafting}
          totals={{ familiesPay: data.totals.parentPays, winz: data.totals.winz, feeTotal: data.totals.feeTotal, notCharged: data.notCharged ?? 0, unlinked: data.totals.unlinkedParentPays }}
        />

        <details className="rounded-2xl border border-charcoal/10 bg-white px-4 py-3 text-sm text-charcoal sm:px-5" data-about-week>
          <summary className="cursor-pointer font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal">How this week&apos;s fees are worked out</summary>
          <div className="mt-2 space-y-2 text-charcoal/80">
            {!data.hoursConfirmed && (
              <p data-fees-booked-note>
                Fees for {fmtWeek(weekStart)} are charged on each child&apos;s booked hours. Absences don&apos;t change the fee unless the day is marked no charge on Planned absences.
                {weekStart >= BOOKED_MINIMUM_FROM ? " Hours entered for an extra day or a late stay are added; fewer hours than booked never lower the fee." : ""}{" "}
                <Link href={`/children/hours?week=${weekStart}`} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                  Change hours for this week
                </Link>
              </p>
            )}
            {closureNotes.length > 0 && (
              <p data-closure-notes>
                <span className="font-medium text-charcoal">Closures this week aren&apos;t charged.</span> {closureNotes.join(" · ")}. Closed days count as 0 booked hours; on reduced-hours days only the open part of each booked session is charged. Fixed weekly fees and invoices already drafted keep their amounts.
              </p>
            )}
            {held > 0 && (
              <p data-fees-on-hold>
                {held} {held === 1 ? "child's fee" : "children's fees"} can&apos;t be worked out yet. They aren&apos;t in any total, and their family&apos;s invoice stays a draft until checked.{" "}
                <Link href="/finances/fees/ece-review" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                  Open the 20 Hours ECE review
                </Link>
              </p>
            )}
            {data.winzUnused > 0 && <p data-winz-unused>More WINZ is on file than the fees it covers for some children this week. Only the fee is ever used; check those children&apos;s subsidies.</p>}
            <p>
              Rates, 20 Hours ECE limits and the sibling discount are centre defaults in{" "}
              <Link href="/finances/fees/settings" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                Fee settings
              </Link>
              . An invoice keeps the amount it was drafted with until you update the draft.
            </p>
          </div>
        </details>
      </FinancePage>
    </HolidayFeesProvider>
  );
}
