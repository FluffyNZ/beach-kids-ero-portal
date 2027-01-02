import { canSeeStaffCosts } from "@/lib/data/staff-costs";
import Link from "next/link";
import { getStaffList } from "@/lib/data/staff";
import { getPendingLeaveRequests, getStaffLeaveForRange } from "@/lib/data/calendar";
import { addDays, formatShortDate } from "@/lib/utils";
import { rosterHref, weekFromParam } from "@/lib/roster-links";
import { RosterNav } from "@/components/roster/roster-nav";
import { StaffLeaveManager } from "@/components/calendar/staff-leave-manager";
import { RosterAvailabilityPanel } from "@/components/roster/roster-availability-panel";
import { PendingLeaveRequests } from "@/components/roster/pending-leave-requests";
import { getAvailabilityContext } from "@/lib/data/staff-availability";
import { nzTodayDateString } from "@/lib/utils";
import { getLeaveOverHolidays } from "@/lib/data/public-holiday-leave";
import { LeaveOverHolidays } from "@/components/roster/leave-over-holidays";

export const metadata = { title: "Leave & availability" };

export const dynamic = "force-dynamic";

/** Reuses the same staff_leave table, actions and editor (StaffLeaveManager)
 * already built for the Calendar area — booking leave here and on Calendar
 * are the same records, not a second parallel system.
 *
 * Phase 2: status (Requested/Approved/Declined/Cancelled), the Unavailable
 * and Day off types, optional partial-day times, and private
 * management-only notes are all live here via the same StaffLeaveManager
 * used on Calendar. Only Approved leave blocks a cell on the Weekly roster
 * tab and switches it to "Arrange cover" — Requested shows as an
 * informational pill but doesn't stop someone being rostered normally until
 * it's actually decided. Still outstanding: split shifts, non-contact time,
 * relievers/cover *assignment* tracking (today "cover" is still a free-text
 * note on the shift), and a real date-aware coverage calculation — see the
 * Roster redesign report for those later phases. */
export default async function RosterLeavePage({
  searchParams,
}: {
  searchParams: { week?: string; room?: string };
}) {
  const weekStartDate = weekFromParam(searchParams.week);
  // Leave isn't split by room; the room is only carried along so the other
  // Roster tabs keep it.
  const room = searchParams.room || null;

  const today = nzTodayDateString();
  const [staff, leave, availability, requests, overHolidays] = await Promise.all([
    getStaffList({ status: "active" }),
    getStaffLeaveForRange(weekStartDate, addDays(weekStartDate, 5)),
    getAvailabilityContext(weekStartDate, addDays(weekStartDate, 4)),
    getPendingLeaveRequests(today).catch(() => []),
    // Annual or sick leave over a public holiday, six weeks back to six months ahead (0116).
    getLeaveOverHolidays(addDays(today, -42), addDays(today, 182)).catch(() => []),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-charcoal md:text-3xl">Roster</h1>
        <p className="mt-1 text-sm text-charcoal/60">Leave booked this week, and everyone&apos;s regular availability.</p>
      </div>

      <RosterNav weekStartDate={weekStartDate} costs={await canSeeStaffCosts()} />

      <PendingLeaveRequests requests={requests} />

      <LeaveOverHolidays items={overHolidays} />

      <div className="card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-1.5">
          <Link href={rosterHref("/roster/leave", addDays(weekStartDate, -7), room)} className="btn-ghost px-2.5">
            ← Prev week
          </Link>
          <span className="px-2 text-sm font-semibold text-charcoal">
            {formatShortDate(weekStartDate)} – {formatShortDate(addDays(weekStartDate, 4))}
          </span>
          <Link href={rosterHref("/roster/leave", addDays(weekStartDate, 7), room)} className="btn-ghost px-2.5">
            Next week →
          </Link>
        </div>
      </div>

      <StaffLeaveManager leave={leave} staffOptions={staff.map((s) => ({ id: s.id, full_name: s.full_name }))} />

      <RosterAvailabilityPanel
        weekStartDate={weekStartDate}
        staff={staff.map((s) => ({ id: s.id, full_name: s.full_name, photo_url: s.photo_url }))}
        byStaff={availability.byStaff}
        leave={leave}
        centreDays={availability.centreDays}
        usualHours={availability.usualHours}
        fortnightlyReady={availability.fortnightlyReady}
        today={nzTodayDateString()}
        oneOffs={availability.oneOffs}
        oneOffState={availability.oneOffState}
      />
    </div>
  );
}
