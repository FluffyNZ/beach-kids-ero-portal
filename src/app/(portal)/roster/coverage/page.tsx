import { canSeeStaffCosts } from "@/lib/data/staff-costs";
import Link from "next/link";
import { getRosterRooms, getRosterWeekByStartDate } from "@/lib/data/roster";
import { getWeekRoomRatioSummary, WEEKDAYS } from "@/lib/data/roster-ratios";
import { getRoomColorClasses } from "@/lib/constants";
import { addDays, formatShortDate } from "@/lib/utils";
import { rosterHref, weekFromParam } from "@/lib/roster-links";
import { RosterNav } from "@/components/roster/roster-nav";
import { getStaffLeaveForRange } from "@/lib/data/calendar";
import { getStaffList } from "@/lib/data/staff";
import { coverPeriod, floatRoomIdOf, shiftActivity, shiftRooms } from "@/lib/roster-activity";
import { formatTime } from "@/lib/utils";
import { getDayStatuses } from "@/lib/data/day-status";
import { isClosedKind } from "@/lib/day-status";

export const metadata = { title: "Roster coverage" };

export const dynamic = "force-dynamic";

/** Phase 1 first pass only: compares how many distinct staff are actually
 * rostered in a room on a day against that day's peak minimum-staff figure
 * (same Schedule 2 ratio calculation already used on Room Ratios) — a
 * same-day headcount check, not the brief's full coverage model. It does
 * NOT yet account for arrival/departure times within the day, breaks,
 * leave, non-contact time, or the Ohinemuri→Pukewa afternoon transition —
 * those all need the schema from later phases (see the Roster redesign
 * report) and are deliberately not estimated here, so a "no gap" result
 * means only "enough people were rostered that day", not "covered at every
 * moment of the day". */
export default async function RosterCoveragePage({
  searchParams,
}: {
  searchParams: { week?: string; room?: string };
}) {
  const weekStartDate = weekFromParam(searchParams.week);

  // Closed and statutory-holiday days expect no children, so no room is short.
  const dayStatusP = getDayStatuses(weekStartDate, addDays(weekStartDate, 4)).catch(() => null);
  const [dayStatus, roomList, week, ratioSummary, leave, staffNames] = await Promise.all([
    dayStatusP,
    getRosterRooms(),
    getRosterWeekByStartDate(weekStartDate),
    dayStatusP.then((ds) => getWeekRoomRatioSummary(ds ? { weekStartDate, centreDays: ds.centreDays } : undefined)),
    getStaffLeaveForRange(weekStartDate, addDays(weekStartDate, 5)),
    getStaffList({ status: "active" }),
  ]);
  // Only real rooms are checked. Float, Admin and Event shifts count towards
  // the person's rostered hours, never towards a room's staffing — not even
  // their usual room. A float counts in a room only for a cover period that
  // was recorded on the shift.
  const floatRoomId = floatRoomIdOf(roomList);
  const allRooms = shiftRooms(roomList);
  const nameById = new Map(staffNames.map((s) => [s.id, s.full_name]));
  const nameOf = (id: string) => nameById.get(id) ?? "Staff member";
  // Someone on approved whole-day leave isn't counted in a room that day,
  // even if a shift is still saved for them.
  const onLeave = (staffId: string, date: string) =>
    leave.some((l) => l.staff_id === staffId && l.status === "approved" && l.leave_type !== "ph_worked" && !l.start_time && date >= l.start_date && date <= l.end_date);

  // ?room= shows just that room's row; no (or an unknown) room means All rooms.
  const selectedRoom = allRooms.find((r) => r.id === searchParams.room) ?? null;
  const roomId = selectedRoom?.id ?? null;
  const rooms = selectedRoom ? [selectedRoom] : allRooms;

  const hasWeekData = Boolean(week && week.shifts.length > 0);
  const ratioByRoomId = new Map(ratioSummary.rows.filter((r) => r.room).map((r) => [r.room!.id, r]));

  // A combined group (0115) counts the staff of all its rooms.
  const rosteredCount = (roomIds: string | string[], weekday: (typeof WEEKDAYS)[number]["key"]) => {
    if (!week) return 0;
    const ids = Array.isArray(roomIds) ? roomIds : [roomIds];
    const date = addDays(weekStartDate, WEEKDAYS.findIndex((w) => w.key === weekday));
    const staffIds = new Set(
      week.shifts
        .filter((s) => {
          const a = shiftActivity(s, floatRoomId);
          return a.kind === "room" && ids.includes(a.roomId) && s.shift_date === date && !onLeave(s.staff_id, date);
        })
        .map((s) => s.staff_id)
    );
    return staffIds.size;
  };

  /** Floats recorded as covering this room on this day, with their period. */
  const floatCovers = (roomId: string, weekday: (typeof WEEKDAYS)[number]["key"]) => {
    if (!week) return [];
    const date = addDays(weekStartDate, WEEKDAYS.findIndex((w) => w.key === weekday));
    return week.shifts
      .filter(
        (s) =>
          s.shift_date === date &&
          s.cover_room_id === roomId &&
          shiftActivity(s, floatRoomId).kind === "float" &&
          !onLeave(s.staff_id, date)
      )
      .map((s) => ({ staffId: s.staff_id, period: coverPeriod(s)! }))
      .filter((c) => c.period);
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-charcoal md:text-3xl">
          Roster
          {selectedRoom && <span className="font-semibold text-charcoal/60"> · {selectedRoom.name}</span>}
        </h1>
        <p className="mt-1 text-sm text-charcoal/60">
          Rostered headcount against the day&apos;s peak ratio requirement — a first pass (see note below).
        </p>
      </div>

      <RosterNav weekStartDate={weekStartDate} roomId={roomId} costs={await canSeeStaffCosts()} />

      <div className="card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Link href={rosterHref("/roster/coverage", addDays(weekStartDate, -7), roomId)} className="btn-ghost px-2.5">
            ← Prev week
          </Link>
          <span className="px-2 text-sm font-semibold text-charcoal">
            {formatShortDate(weekStartDate)} – {formatShortDate(addDays(weekStartDate, 4))}
          </span>
          <Link href={rosterHref("/roster/coverage", addDays(weekStartDate, 7), roomId)} className="btn-ghost px-2.5">
            Next week →
          </Link>
        </div>
        {selectedRoom && (
          <p className="text-sm text-charcoal/70">
            Showing {selectedRoom.name} only ·{" "}
            <Link href={rosterHref("/roster/coverage", weekStartDate, null)} className="font-medium text-lilac-700 underline-offset-4 hover:underline">
              All rooms
            </Link>
          </p>
        )}
      </div>

      {!hasWeekData ? (
        <div className="card p-6 text-sm text-charcoal/60">
          No shifts entered for this week yet, so there&apos;s nothing to check coverage against — this is deliberately
          left blank rather than showing every room as uncovered.
        </div>
      ) : (
        <div className="card overflow-hidden p-0">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-charcoal/10 text-xs uppercase tracking-wide text-charcoal/50">
                <th className="px-4 py-3 font-medium">Room</th>
                {WEEKDAYS.map((w, i) => {
                  const st = dayStatus?.statuses[addDays(weekStartDate, i)];
                  return (
                    <th key={w.key} className={`px-3 py-3 align-top font-medium ${st && isClosedKind(st.kind) ? "bg-charcoal/[0.05]" : ""}`}>
                      {w.label.slice(0, 3)} <span className="normal-case">{formatShortDate(addDays(weekStartDate, i))}</span>
                      {st?.label && <span className="mt-0.5 block text-[11px] font-semibold normal-case tracking-normal text-charcoal/70" data-coverage-day-label>{st.label}</span>}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/5">
              {rooms.map((room) => {
                const colors = getRoomColorClasses(room.color);
                const ratioRow = ratioByRoomId.get(room.id);
                return (
                  <tr key={room.id}>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1.5 font-medium text-charcoal">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${colors.chip}`} />
                        {room.name}
                      </span>
                    </td>
                    {WEEKDAYS.map((w, i) => {
                      const st = dayStatus?.statuses[addDays(weekStartDate, i)];
                      if (st && isClosedKind(st.kind)) {
                        return (
                          <td key={w.key} className="bg-charcoal/[0.05] px-3 py-2.5 align-top text-xs text-charcoal/60" data-room={room.name} data-day={w.key} data-closed>
                            {st.kind === "holiday" ? "Statutory holiday" : "Closed"}
                          </td>
                        );
                      }
                      const combined = ratioRow?.cells[w.key].combined;
                      if (combined && combined.hostRoomId !== room.id) {
                        return (
                          <td key={w.key} className="px-3 py-2.5 align-top text-xs text-charcoal/70" data-room={room.name} data-day={w.key} data-combined-into={combined.hostName}>
                            Combined, in {combined.hostName}
                          </td>
                        );
                      }
                      const required = combined ? combined.peakMinStaff : ratioRow?.cells[w.key].peakMinStaff ?? 0;
                      const rostered = rosteredCount(combined ? combined.roomIds : room.id, w.key);
                      const covers = (combined ? combined.roomIds : [room.id]).flatMap((id) => floatCovers(id, w.key));
                      const gap = required - rostered;
                      // Floats only fill the gap during their recorded period.
                      const coveredDuringPeriod = gap > 0 && covers.length > 0 && rostered + covers.length >= required;
                      return (
                        <td key={w.key} className="px-3 py-2.5 align-top" data-room={room.name} data-day={w.key}>
                          {required === 0 ? (
                            <span className="text-charcoal/30">—</span>
                          ) : gap > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-status-actionBg px-2 py-0.5 text-xs font-medium text-status-action">
                              {coveredDuringPeriod ? "Short outside float cover" : "Cover needed"} ({rostered}/{required})
                            </span>
                          ) : (
                            <span className="text-charcoal/70">
                              {rostered}/{required}
                            </span>
                          )}
                          {combined && (
                            <span className="mt-1 block text-[11px] text-charcoal/70" data-combined-group>
                              {combined.label}
                            </span>
                          )}
                          {covers.map((c, ci) => (
                            <span key={`${c.staffId}-${ci}`} className="mt-1 block text-[11px] text-amber-800" data-float-cover>
                              + {nameOf(c.staffId)} (float) {formatTime(c.period.from)}–{formatTime(c.period.to)}
                            </span>
                          ))}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="card p-4 text-xs text-charcoal/50">
        &quot;Required&quot; is each day&apos;s peak minimum-staff figure from Room Ratios (Schedule 2, same as
        elsewhere in the app) — it doesn&apos;t yet account for arrival/departure times within the day, breaks, leave,
        non-contact time, or room transitions like Ohinemuri&apos;s afternoon move. Only shifts in the room count;
        Float, Admin and Event shifts don&apos;t count towards any room, including the person&apos;s usual room. A float
        recorded as covering a room is listed under it for that period only, and isn&apos;t counted for the rest of the day. A later phase will tighten this
        into the brief&apos;s full time-of-day coverage check.
      </p>
    </div>
  );
}
