import { overlayBookingChanges } from "@/lib/data/booking-changes";
import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getChildrenList } from "@/lib/data/children";
import { scheduleToWeekdayHours } from "@/lib/fees";
import { getCentreDays } from "@/lib/data/centre-days";
import { notStartedWeek } from "@/lib/attending";
import { centreWeek, type CentreWeek } from "@/lib/centre-days";
import { addDays } from "@/lib/utils";
import { sessionsToCheck, type BookingDay } from "@/lib/booking-times";
import { getAwayRanges } from "@/lib/data/time-away";
import { awayWeekdays } from "@/lib/time-away";
import type { ChildEnrolledSchedule, WeekdayHours } from "@/lib/types";

// Read-only extras for the Weekly Hours (Attendance) page that the fee
// summary doesn't carry: each active child's room, their *booked* hours
// from their regular schedule (kept separate from any confirmed hours),
// whether that schedule is marked TBC, and how many invoices have already
// been issued for the week. Nothing here is written or recalculated —
// fees still come from getWeeklyFeesSummary unchanged.

export type ChildBooking = {
  roomId: string | null;
  /** null when no booked schedule is on file at all. */
  booked: WeekdayHours | null;
  tbc: boolean;
  /** Days whose saved times can't be counted (shown as "check times"). */
  timesToCheck: BookingDay[];
  /** Days ("mon"…"fri") the child is booked but the centre is shut for the
   * whole session, so their booked hours that day are 0. */
  closedOut: string[];
  /** Days ("mon"…"fri") of planned time away (0114): shown as 0 hours until confirmed. */
  awayDays: string[];
};

export type WeeklyHoursExtras = {
  bookings: Map<string, ChildBooking>;
  /** The week's closed and reduced-hours days (booked hours already leave them out). */
  centre: { days: CentreWeek; complete: boolean };
  /** Invoices for this week already sent or paid (drafts and voided ones aren't counted). */
  issuedInvoices: number;
};

export async function getWeeklyHoursExtras(weekStartDate: string): Promise<WeeklyHoursExtras> {
  const supabase = createClient();
  const children = await getChildrenList({ status: "active" });
  const ids = children.map((c) => c.id);

  const [{ data: schedulesNow }, { data: invoices }, centre, awayRanges] = await Promise.all([
    ids.length > 0
      ? supabase
          .from("child_enrolled_schedule")
          .select("child_id, mon_start, mon_end, tue_start, tue_end, wed_start, wed_end, thu_start, thu_end, fri_start, fri_end, tbc, updated_at")
          .in("child_id", ids)
      : Promise.resolve({ data: [] as (ChildEnrolledSchedule & { child_id: string })[] }),
    supabase.from("invoices").select("id, status").eq("week_start_date", weekStartDate),
    getCentreDays(weekStartDate, addDays(weekStartDate, 4)),
    getAwayRanges(weekStartDate, addDays(weekStartDate, 4)).catch(() => []),
  ]);
  // 0163: a booking change that starts by this week is used for its estimates.
  const schedules = await overlayBookingChanges(supabase as any, (schedulesNow ?? []) as any[], addDays(weekStartDate, 4));
  const closed = centreWeek(weekStartDate, centre.days);

  const scheduleById = new Map<string, ChildEnrolledSchedule & { child_id: string }>(
    (schedules ?? []).map((s: unknown) => [(s as { child_id: string }).child_id, s as ChildEnrolledSchedule & { child_id: string }])
  );
  const bookings = new Map<string, ChildBooking>();
  children.forEach((c) => {
    const s = scheduleById.get(c.id);
    bookings.set(c.id, {
      roomId: c.room_id,
      // Booked hours less any time the centre is closed, so "confirm as
      // shown" never adds a closed day back in.
      // …and before the child's start date, when they aren't booked at all yet.
      booked: s ? scheduleToWeekdayHours(s, { ...closed, ...notStartedWeek(c.start_date, weekStartDate) }) : null,
      closedOut: s
        ? (() => {
            const raw = scheduleToWeekdayHours(s);
            const open = scheduleToWeekdayHours(s, closed);
            return (["mon", "tue", "wed", "thu", "fri"] as const).filter((k) => raw[`${k}_hours`] > 0 && open[`${k}_hours`] === 0);
          })()
        : [],
      awayDays: awayWeekdays(awayRanges, c.id, weekStartDate),
      tbc: s?.tbc ?? false,
      timesToCheck: sessionsToCheck(s as Parameters<typeof sessionsToCheck>[0]).map((x) => x.day),
    });
  });

  return {
    bookings,
    centre: { days: closed, complete: centre.complete },
    issuedInvoices: (invoices ?? []).filter((i) => ["sent", "paid"].includes((i as { status: string }).status)).length,
  };
}
