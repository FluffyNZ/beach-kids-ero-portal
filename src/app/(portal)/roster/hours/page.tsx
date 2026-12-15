import { canSeeStaffCosts } from "@/lib/data/staff-costs";
import Link from "next/link";
import { addDays, formatShortDate } from "@/lib/utils";
import { rosterHref, weekFromParam } from "@/lib/roster-links";
import { RosterNav } from "@/components/roster/roster-nav";
import { getPayrollWeek } from "@/lib/data/payroll-week";
import { HoursPayTable } from "@/components/roster/hours-pay-table";

export const metadata = { title: "Hours & pay" };

export const dynamic = "force-dynamic";

/** Roster → Hours & pay (0117): each person's week in the categories Smartly
 * uses, for checking before payroll. Smartly does the pay calculations;
 * nothing here is sent to it. */
export default async function RosterHoursPage({ searchParams }: { searchParams: { week?: string; room?: string } }) {
  const weekStartDate = weekFromParam(searchParams.week);
  const room = searchParams.room || null;
  const data = await getPayrollWeek(weekStartDate);
  const holidayNames = Object.entries(data.holidays);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-charcoal md:text-3xl">Roster</h1>
        <p className="mt-1 text-sm text-charcoal/60">Hours and leave for the week, in the categories Smartly uses. Smartly does the pay.</p>
      </div>

      <RosterNav weekStartDate={weekStartDate} costs={await canSeeStaffCosts()} />

      <div className="card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-1.5">
          <Link href={rosterHref("/roster/hours", addDays(weekStartDate, -7), room)} className="btn-ghost px-2.5">
            ← Prev week
          </Link>
          <span className="px-2 text-sm font-semibold text-charcoal">
            {formatShortDate(weekStartDate)} – {formatShortDate(addDays(weekStartDate, 4))}
          </span>
          <Link href={rosterHref("/roster/hours", addDays(weekStartDate, 7), room)} className="btn-ghost px-2.5">
            Next week →
          </Link>
        </div>
        {holidayNames.length > 0 && (
          <span className="text-sm text-charcoal/70">
            Public {holidayNames.length === 1 ? "holiday" : "holidays"}: {holidayNames.map(([d, n]) => `${n} (${formatShortDate(d)})`).join(", ")}
          </span>
        )}
      </div>

      <HoursPayTable data={data} />

      <p className="text-xs text-charcoal/60">
        All figures are paid hours: a 30-minute unpaid break comes off any day over 5 hours. Hours worked count once you&apos;ve confirmed them; until then
        the total uses rostered hours. Annual, sick and unpaid leave use the person&apos;s usual hours that day (their availability, or what they&apos;re usually
        rostered). A statutory or alternative holiday replaces annual or sick leave that day, and a public holiday is never counted as annual or sick leave.
        Public holidays worked are the hours worked; Smartly pays at least time and a half. These are for checking. Smartly calculates the final pay.
      </p>
    </div>
  );
}
