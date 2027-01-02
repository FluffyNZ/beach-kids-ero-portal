import { canSeeStaffCosts, getStaffCostWeek, showCostsOn } from "@/lib/data/staff-costs";
import { RosterCostsBar } from "@/components/roster/roster-costs-bar";
import { rosterCostsForGrid } from "@/lib/staff-costs";
import { getRosterRooms, getRosterWeekByStartDate, listRosterWeeks } from "@/lib/data/roster";
import { getBookingTimesToCheck } from "@/lib/data/booking-checks";
import { BookingTimesNotice } from "@/components/children/booking-times-notice";
import { getStaffList } from "@/lib/data/staff";
import { getWeekRoomRatioSummary } from "@/lib/data/roster-ratios";
import { getStaffLeaveForRange } from "@/lib/data/calendar";
import { getAvailabilityContext } from "@/lib/data/staff-availability";
import { getDayStatuses } from "@/lib/data/day-status";
import { getOnCall } from "@/lib/data/on-call";
import { addDays } from "@/lib/utils";
import { nzThisWeek, weekFromParam } from "@/lib/roster-links";
import { RosterGrid } from "@/components/roster/roster-grid";
import { RosterWeekNav } from "@/components/roster/roster-week-nav";
import { RosterShareArea, RosterShareProvider } from "@/components/roster/share-roster";
import { RosterNav } from "@/components/roster/roster-nav";
import { shiftRooms } from "@/lib/roster-activity";
import Link from "next/link";
import { getRoomCombinations } from "@/lib/data/room-combinations";
import { combinedLabel } from "@/lib/room-combinations";
import { awayDatesLabel } from "@/lib/time-away";
import { getNzPublicHolidaysInRange } from "@/lib/nz-public-holidays";
import { StatHolidayBar } from "@/components/roster/stat-holiday-dialog";

export const metadata = { title: "Roster" };

export const dynamic = "force-dynamic";

const STATUS_LABEL = { draft: "Draft", approved: "Approved" } as const;
const STATUS_CLASS = {
  draft: "bg-sand-200 text-charcoal/60",
  approved: "bg-lilac-100 text-lilac-700",
} as const;

export default async function RosterPage({
  searchParams,
}: {
  searchParams: { week?: string; room?: string };
}) {
  // Always snap to the Monday of whatever date is requested (or this NZ
  // week), so a bad/partial query param can't put the grid out of step with
  // its own "Monday" header. ?room= narrows the grid to one room; anything
  // that isn't a real room id means All rooms.
  const thisWeek = nzThisWeek();
  const weekStartDate = weekFromParam(searchParams.week, thisWeek);

  // Open / reduced / closed for each date — from the Calendar, Settings and
  // NZ public holidays. Expected children follow it (0 on a closed day).
  const dayStatusP = getDayStatuses(weekStartDate, addDays(weekStartDate, 4)).catch(() => null);
  const [dayStatus, rooms, staff, week, recentWeeks, ratioSummary, leave, availability, combos, onCall] = await Promise.all([
    dayStatusP,
    getRosterRooms(),
    getStaffList({ status: "active" }),
    getRosterWeekByStartDate(weekStartDate),
    listRosterWeeks(12),
    dayStatusP.then((ds) => getWeekRoomRatioSummary(ds ? { weekStartDate, centreDays: ds.centreDays } : undefined)),
    getStaffLeaveForRange(weekStartDate, addDays(weekStartDate, 5)),
    getAvailabilityContext(weekStartDate, addDays(weekStartDate, 4)).catch(() => null),
    getRoomCombinations(weekStartDate, addDays(weekStartDate, 4)).catch(() => []),
    getOnCall(weekStartDate, addDays(weekStartDate, 4)).catch(() => ({ list: [], state: "error" as const })),
  ]);
  const toCheck = await getBookingTimesToCheck();
  // Staff costs: only for an admin login, and only when its Show costs
  // switch is on — otherwise no rate or cost is put in the page at all.
  const [costsAllowed, costsOn] = await Promise.all([canSeeStaffCosts(), showCostsOn()]);
  const costData = costsOn ? await getStaffCostWeek(weekStartDate) : null;
  // The old "Float" room isn't a room you can filter to any more — Float
  // cover is its own section of the roster.
  const realRooms = shiftRooms(rooms);
  const selectedRoom = realRooms.find((r) => r.id === searchParams.room) ?? null;
  const roomId = selectedRoom?.id ?? null;

  const hasWeekData = Boolean(week && week.shifts.length > 0);
  const priorWeekWithShifts = recentWeeks.find(
    (w) => w.week_start_date < weekStartDate && w.shift_count > 0
  );
  const status = week?.status ?? "draft";

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      {/* Scoped to this page only — doesn't touch the global stylesheet, so
          other print:hidden pages (Attendance Roll, Audit Pack) keep their
          own portrait default. The brief asks for landscape specifically
          for the Roster print/PDF. */}
      <style>{`@media print { @page { size: landscape; } }`}</style>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-charcoal md:text-3xl">
              Roster
              {selectedRoom && <span className="font-semibold text-charcoal/60"> · {selectedRoom.name}</span>}
            </h1>
            {hasWeekData && (
              <span className={`badge ${STATUS_CLASS[status]}`}>{STATUS_LABEL[status]}</span>
            )}
          </div>
          <p className="mt-1 text-sm text-charcoal/60">
            Who&apos;s rostered where, Monday to Friday. Click a cell to set or change a shift, or a date to mark the centre closed or on reduced hours.
          </p>
        </div>
      </div>

      <RosterNav weekStartDate={weekStartDate} roomId={roomId} costs={costsAllowed} />

      <BookingTimesNotice items={toCheck} context="roster" />

      {dayStatus && !dayStatus.complete && (
        <p role="alert" className="card border-status-attention/40 px-4 py-3 text-sm text-charcoal">
          Couldn&apos;t read the Calendar&apos;s closures just now, so some closed or reduced-hours days may be missing from this week. Public holidays are still shown.
        </p>
      )}

      <RosterShareProvider
        weekStartDate={weekStartDate}
        room={selectedRoom ? { id: selectedRoom.id, name: selectedRoom.name } : null}
        status={`${status} ${week?.needs_review ?? false} ${week?.last_modified_at ?? ""}`}
      >
      <RosterWeekNav
        weekStartDate={weekStartDate}
        thisWeek={thisWeek}
        roomId={roomId}
        rooms={realRooms.map((r) => ({ id: r.id, name: r.name }))}
        weekId={week?.id ?? null}
        hasWeekData={hasWeekData}
        status={week?.status ?? null}
        approvedByName={week?.approved_by_name ?? null}
        approvedAt={week?.approved_at ?? null}
        needsReview={week?.needs_review ?? false}
        lastModifiedAt={week?.last_modified_at ?? null}
        duplicateFromWeekId={priorWeekWithShifts?.id ?? null}
        duplicateFromLabel={priorWeekWithShifts?.week_start_date ?? null}
      />

      <RosterShareArea>
      <StatHolidayBar
        holidays={getNzPublicHolidaysInRange(weekStartDate, addDays(weekStartDate, 5)).map((h) => ({
          date: h.date,
          name: h.name,
          recorded: leave.filter((l) => l.leave_type === "stat_taken" && l.status === "approved" && l.start_date === h.date).length,
        }))}
      />

      {combos.length > 0 && (
        <p className="card px-4 py-3 text-sm text-charcoal" data-roster-combined>
          {combos.map((c) => (
            <span key={c.id} className="block">
              <span className="font-semibold">{combinedLabel(c, (id) => rooms.find((r) => r.id === id)?.name ?? "Room", rooms.map((r) => r.id))}</span>
              {" · "}
              {awayDatesLabel(c.start, c.end)}
            </span>
          ))}
          <span className="mt-1 block text-xs text-charcoal/70">
            Combined rooms are counted together for ratios, with the staff from all of them.{" "}
            <Link href={`/roster/ratios?week=${weekStartDate}#combined-rooms`} className="font-medium text-lilac-700 underline underline-offset-2">
              Change
            </Link>
          </span>
        </p>
      )}

      {costsAllowed && <RosterCostsBar on={Boolean(costData)} weekStartDate={weekStartDate} roomId={roomId} />}

      <RosterGrid
        weekStartDate={weekStartDate}
        costs={costData ? rosterCostsForGrid(costData.week, costData.preview) : null}
        shifts={week?.shifts ?? []}
        staff={staff.map((s) => ({ id: s.id, full_name: s.full_name, room_id: s.room_id, is_relief: s.is_relief, photo_url: s.photo_url, reliever: s.is_relief || s.contract_type === "relief" }))}
        rooms={rooms}
        leave={leave}
        ratioRows={ratioSummary.rows}
        centreTotals={{
          mon: ratioSummary.centreRow.mon.enrolledTotal,
          tue: ratioSummary.centreRow.tue.enrolledTotal,
          wed: ratioSummary.centreRow.wed.enrolledTotal,
          thu: ratioSummary.centreRow.thu.enrolledTotal,
          fri: ratioSummary.centreRow.fri.enrolledTotal,
        }}
        dayStatuses={dayStatus?.statuses ?? null}
        roomId={roomId}
        availability={availability}
        onCall={onCall}
      />
      </RosterShareArea>
      </RosterShareProvider>
    </div>
  );
}
