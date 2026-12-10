import Link from "next/link";
import { getRosterRooms, getRosterWeekByStartDate } from "@/lib/data/roster";
import { getStaffList } from "@/lib/data/staff";
import { getRoomColorClasses } from "@/lib/constants";
import { addDays, formatShortDate, formatTime } from "@/lib/utils";
import { nzThisWeek, rosterHref, weekFromParam } from "@/lib/roster-links";
import type { RosterShift } from "@/lib/types";
import { ROLE_SECTION_LABEL, activityKey, coverPeriod, floatRoomIdOf, shiftActivity, shiftRooms, type ShiftRole } from "@/lib/roster-activity";

const ROLE_TONE: Record<ShiftRole, { bg: string; text: string; chip: string }> = {
  float: { bg: "bg-amber-50", text: "text-amber-800", chip: "bg-amber-400" },
  admin: { bg: "bg-slate-100", text: "text-slate-700", chip: "bg-slate-400" },
  event: { bg: "bg-orange-100", text: "text-orange-800", chip: "bg-orange-400" },
};

export const metadata = { title: "Room board" };

export const dynamic = "force-dynamic";

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

export default async function RosterBoardPage({
  searchParams,
}: {
  searchParams: { week?: string; room?: string };
}) {
  // Same "always snap to Monday" behaviour as the staff view, so a bad or
  // partial ?week= can't put the board out of step with its own header.
  // The board always shows every room; ?room= is only carried back to the
  // staff view.
  const thisWeek = nzThisWeek();
  const weekStartDate = weekFromParam(searchParams.week, thisWeek);
  const room = searchParams.room || null;
  const days = Array.from({ length: 5 }, (_, i) => addDays(weekStartDate, i));

  const [rooms, staff, week] = await Promise.all([
    getRosterRooms(),
    getStaffList({ status: "active" }),
    getRosterWeekByStartDate(weekStartDate),
  ]);

  const staffNameById = new Map(staff.map((s) => [s.id, s.full_name]));
  const shifts = week?.shifts ?? [];

  // Each shift shows once, under what the person is doing that day: a room,
  // Float cover, Admin or Event — never under the old "Float" room.
  const floatRoomId = floatRoomIdOf(rooms);
  const roomNameById = new Map(rooms.map((r) => [r.id, r.name]));
  const sectionDefs = [
    ...shiftRooms(rooms).map((r) => ({ key: `room:${r.id}`, id: r.id, name: r.name, colors: getRoomColorClasses(r.color), isRole: false })),
    ...(["float", "admin", "event"] as ShiftRole[]).map((role) => ({
      key: role,
      id: role,
      name: ROLE_SECTION_LABEL[role],
      colors: ROLE_TONE[role],
      isRole: true,
    })),
  ];

  const roomSections = sectionDefs.map((room) => {
    const roomShifts = shifts.filter((s) => activityKey(shiftActivity(s, floatRoomId)) === room.key);

    const staffIds = Array.from(new Set(roomShifts.map((s) => s.staff_id))).sort((a, b) =>
      (staffNameById.get(a) ?? "").localeCompare(staffNameById.get(b) ?? "")
    );

    const rows = staffIds.map((staffId) => {
      // More than one shift on a day is possible (migration 0077).
      const byDate = new Map<string, RosterShift[]>();
      roomShifts
        .filter((s) => s.staff_id === staffId)
        .sort((a, b) => a.start_time.localeCompare(b.start_time))
        .forEach((s) => byDate.set(s.shift_date, [...(byDate.get(s.shift_date) ?? []), s]));
      return { staffId, name: staffNameById.get(staffId) ?? "Unknown staff", byDate };
    });

    return { room, rows };
  }).filter(({ room, rows }) => !room.isRole || room.key === "float" || rows.length > 0);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-charcoal md:text-3xl">Room Board</h1>
          <p className="mt-1 text-sm text-charcoal/60">
            Who&apos;s in each room, Monday to Friday — a read-only view for the wall or a tablet.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href={rosterHref("/roster", weekStartDate, room)} className="btn-ghost">
            ← Staff view
          </Link>
          <Link href="/roster/ratios" className="btn-ghost">
            Room ratios →
          </Link>
        </div>
      </div>

      <div className="card flex flex-wrap items-center gap-1.5 px-4 py-3">
        <Link href={rosterHref("/roster/board", addDays(weekStartDate, -7), room)} className="btn-ghost px-2.5">
          ← Prev week
        </Link>
        <span className="px-2 font-display text-xl font-bold text-charcoal md:text-2xl">
          Week of {formatShortDate(weekStartDate)}
        </span>
        <Link href={rosterHref("/roster/board", addDays(weekStartDate, 7), room)} className="btn-ghost px-2.5">
          Next week →
        </Link>
        <Link href={rosterHref("/roster/board", thisWeek, room)} className="btn-ghost px-2.5 text-xs">
          This week
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {roomSections.map(({ room, rows }) => {
          const colors = room.colors;
          return (
            <div key={room.id} className="card overflow-hidden p-0">
              <div className={`flex items-center gap-2 px-4 py-3 ${colors.bg}`}>
                <span className={`h-2.5 w-2.5 rounded-full ${colors.chip}`} />
                <h2 className={`font-display text-lg font-semibold ${colors.text}`}>{room.name}</h2>
              </div>

              {rows.length === 0 ? (
                <p className="px-4 py-6 text-sm text-charcoal/50">
                  {room.isRole ? `No ${room.name.toLowerCase()} shifts this week.` : `No one rostered in ${room.name} this week.`}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] border-collapse text-base">
                    <thead>
                      <tr className="border-b border-charcoal/10 bg-sand-50">
                        <th className="px-4 py-3 text-left font-display text-sm font-bold uppercase tracking-wide text-charcoal/70 md:text-base">
                          Staff
                        </th>
                        {days.map((d, i) => (
                          <th
                            key={d}
                            className="px-3 py-3 text-left font-display text-sm font-bold uppercase tracking-wide text-charcoal/70 md:text-base"
                          >
                            {WEEKDAY_LABELS[i]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.staffId} className="border-b border-charcoal/5 last:border-0">
                          <td className="px-4 py-2.5 font-medium text-charcoal">{row.name}</td>
                          {days.map((d) => {
                            const dayShifts = row.byDate.get(d) ?? [];
                            return (
                              <td key={d} className="px-3 py-2.5 text-charcoal/80">
                                {dayShifts.length === 0
                                  ? "—"
                                  : dayShifts.map((shift) => (
                                      <span key={shift.id} className="block">
                                        {formatTime(shift.start_time)} – {formatTime(shift.end_time)}
                                        {coverPeriod(shift) && shift.cover_room_id && (
                                          <span className="block text-xs text-charcoal/60">
                                            {roomNameById.get(shift.cover_room_id)} {formatTime(coverPeriod(shift)!.from)}–{formatTime(coverPeriod(shift)!.to)}
                                          </span>
                                        )}
                                      </span>
                                    ))}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
