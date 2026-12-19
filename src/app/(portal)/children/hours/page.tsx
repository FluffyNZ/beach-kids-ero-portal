import { isAuthorisedManagement } from "@/lib/data/profiles";
import { getWeeklyFeesSummary } from "@/lib/data/fees";
import { getWeeklyHoursExtras } from "@/lib/data/weekly-hours";
import { getRosterRooms } from "@/lib/data/roster";
import { getBookingTimesToCheck } from "@/lib/data/booking-checks";
import { BookingTimesNotice } from "@/components/children/booking-times-notice";
import { PageHeader } from "@/components/ui/page-header";
import { WeeklyHoursWorkspace, type HoursRow } from "@/components/attendance/weekly-hours-workspace";
import { addDays, mondayOfDateString, nzTodayDateString } from "@/lib/utils";
import { getSettlingVisitsBetween } from "@/lib/data/settling";
import { SettlingVisitsWeek } from "@/components/attendance/settling-visits-week";

export const metadata = { title: "Attendance" };

export const dynamic = "force-dynamic";

/** Attendance → Weekly hours: the weekly review-and-confirm workflow.
 *
 * - Booked sessions are each child's regular schedule (from their profile).
 * - Confirmed hours are what's been saved for this specific week
 *   (child_weekly_hours) — the only "actual attendance" Earlydesk records.
 *   There is no daily sign-in/out.
 * - Until a child's week is confirmed, Finance → Fees estimates their fee
 *   from booked hours (getWeeklyFeesSummary, unchanged).
 */
export default async function WeeklyHoursPage({
  searchParams,
}: {
  searchParams: { week?: string; room?: string; q?: string; show?: string };
}) {
  const today = nzTodayDateString();
  const valid = searchParams.week && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.week) && !Number.isNaN(Date.parse(searchParams.week));
  const weekStartDate = mondayOfDateString(valid ? searchParams.week! : today);

  const [summary, extras, rooms, toCheck, canPlan, settling] = await Promise.all([
    getWeeklyFeesSummary(weekStartDate),
    getWeeklyHoursExtras(weekStartDate),
    getRosterRooms(),
    getBookingTimesToCheck(),
    isAuthorisedManagement(),
    // Settling visits (0146/0148): shown apart from the hours, never part of them. Managers and admins only.
    getSettlingVisitsBetween(weekStartDate, addDays(weekStartDate, 6), { statuses: ["planned", "confirmed", "attended", "did_not_attend", "cancelled"] }).catch(() => null),
  ]);

  const roomOrder = new Map(rooms.map((r, i) => [r.id, i]));
  const rows: HoursRow[] = summary.children.map((c) => {
    const booking = extras.bookings.get(c.child_id);
    return {
      childId: c.child_id,
      name: c.full_name,
      roomId: booking?.roomId ?? null,
      roomName: c.room_name,
      roomColor: c.room_color,
      booked: booking?.booked ?? null,
      tbc: booking?.tbc ?? false,
      timesToCheck: booking?.timesToCheck ?? [],
      closedOut: booking?.closedOut ?? [],
      awayDays: booking?.awayDays ?? [],
      awayCharges: Object.fromEntries((c.calc?.days ?? []).flatMap(day =>
        day.absenceCharge === "charge" || day.absenceCharge === "waive" ? [[day.day, day.absenceCharge]] : [])),
      confirmed: c.is_estimated ? null : c.hours,
      feeTotal: c.fee_total,
      parentPays: c.parent_pays,
      specialRate: c.is_special_override,
      feeStatus: c.fee_status,
    };
  });
  rows.sort(
    (a, b) =>
      (roomOrder.get(a.roomId ?? "") ?? 99) - (roomOrder.get(b.roomId ?? "") ?? 99) ||
      a.name.localeCompare(b.name, "en-NZ", { sensitivity: "base" })
  );

  const friday = addDays(weekStartDate, 4);
  const weekState = today < weekStartDate ? "future" : today < friday ? "in_progress" : "ready";

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
      <PageHeader
        title="Attendance"
        description="Review each child's hours for the week and confirm them. Booked sessions come from each child's regular schedule; only confirmed hours count as attendance."
      />
      <BookingTimesNotice items={toCheck} context="attendance" />
      <WeeklyHoursWorkspace
        key={weekStartDate}
        canPlan={canPlan}
        weekStartDate={weekStartDate}
        today={today}
        weekState={weekState}
        rows={rows}
        rooms={rooms.filter((r) => rows.some((row) => row.roomId === r.id)).map((r) => ({ id: r.id, name: r.name, color: r.color }))}
        issuedInvoices={extras.issuedInvoices}
        centreDays={extras.centre.days}
        closuresComplete={extras.centre.complete}
        initial={{
          room: searchParams.room ?? "",
          q: searchParams.q ?? "",
          needsReview: searchParams.show === "review",
        }}
      />
      {settling?.state === "ready" && <SettlingVisitsWeek visits={settling.visits} today={today} />}
    </div>
  );
}
