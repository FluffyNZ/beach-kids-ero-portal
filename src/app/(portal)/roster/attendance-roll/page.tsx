import Link from "next/link";
import { getBookingTimesToCheck } from "@/lib/data/booking-checks";
import { BookingTimesNotice } from "@/components/children/booking-times-notice";
import { getAttendanceRoll } from "@/lib/data/attendance-roll";
import { getRosterRooms } from "@/lib/data/roster";
import { AttendanceRollTable } from "@/components/attendance-roll/attendance-roll-table";
import { AttendanceRollControls } from "@/components/attendance-roll/attendance-roll-controls";
import { AutoPrint } from "@/components/attendance-roll/auto-print";
import { PrintButton } from "@/components/audit-pack/print-button";
import { DownloadJpegButton } from "@/components/attendance-roll/download-jpeg-button";
import { PageHeader } from "@/components/ui/page-header";
import { addDays, mondayOfDateString, nzTodayDateString } from "@/lib/utils";
import { HOME_ROOM_NAMES } from "@/lib/data/home";
import { getSettlingVisitsBetween } from "@/lib/data/settling";
import { longDay, timesWords } from "@/lib/settling/plan";

export const metadata = { title: "Booked sessions roll" };

export const dynamic = "force-dynamic";

const CAPTURE_ID = "attendance-roll-capture";

const longFmt = new Intl.DateTimeFormat("en-NZ", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmt = (date: string) => longFmt.format(new Date(`${date}T00:00:00Z`)).replace(",", "");

/** The printable booked sessions roll. Defaults to next week (it's usually
 * printed on a Friday for the week ahead); `?week=` takes any date and
 * snaps to that week's Monday (NZ dates), `?room=` narrows to one room. */
export default async function AttendanceRollPage({
  searchParams,
}: {
  searchParams: { week?: string; room?: string; autoprint?: string };
}) {
  const today = nzTodayDateString();
  const valid = searchParams.week && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.week) && !Number.isNaN(Date.parse(searchParams.week));
  const weekStartDate = valid ? mondayOfDateString(searchParams.week!) : addDays(mondayOfDateString(today), 7);

  const allRooms = (await getRosterRooms()).filter((r) => HOME_ROOM_NAMES.includes(r.name));
  const requestedRoomId = searchParams.room && allRooms.some((r) => r.id === searchParams.room) ? searchParams.room : "";

  const [rooms, toCheck, settling] = await Promise.all([
    getAttendanceRoll(requestedRoomId || undefined, weekStartDate),
    getBookingTimesToCheck(requestedRoomId || null),
    // Settling visits (0146): listed on their own, never mixed into the booked sessions. Managers and admins only.
    getSettlingVisitsBetween(weekStartDate, addDays(weekStartDate, 6), { statuses: ["planned", "confirmed"] }).catch(() => null),
  ]);
  const roomNameOf = new Map(allRooms.map((r) => [r.id, r.name]));
  const visits = settling?.state === "ready" ? settling.visits.filter((v) => !requestedRoomId || v.roomName === roomNameOf.get(requestedRoomId)) : [];
  const selectedRoomName = requestedRoomId ? allRooms.find((r) => r.id === requestedRoomId)?.name : null;
  const weekLabel = `${fmt(weekStartDate)} – ${fmt(addDays(weekStartDate, 4))}`;
  const attendanceHref = `/children/hours?week=${weekStartDate}${requestedRoomId ? `&room=${requestedRoomId}` : ""}`;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 print:max-w-none print:gap-3">
      {searchParams.autoprint === "1" && <AutoPrint />}

      <div className="flex flex-col gap-2 print:hidden">
        <Link href={attendanceHref} className="self-start rounded text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
          ← Attendance
        </Link>
        <PageHeader
          title="Booked sessions roll"
          description="Each room's regular booked days and times, ready to print for staff. This is a plan, not a record of who attended — confirm actual hours on Attendance."
        />
      </div>

      <AttendanceRollControls weekStartDate={weekStartDate} roomId={requestedRoomId} rooms={allRooms} today={today} />

      <BookingTimesNotice items={toCheck} context="roll" />

      <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
        <PrintButton />
        <DownloadJpegButton targetId={CAPTURE_ID} fileName={`booked-sessions-${weekStartDate}.jpg`} />
      </div>

      <div id={CAPTURE_ID} className="flex flex-col gap-5 bg-white p-1 print:gap-0 print:p-0">
        {rooms.map((room, i) => (
          <AttendanceRollTable
            key={room.id}
            room={room}
            weekStartDate={weekStartDate}
            weekLabel={weekLabel}
            printedOn={fmt(today)}
            pageBreakAfter={i < rooms.length - 1}
          />
        ))}

        {rooms.length === 0 && <p className="text-sm text-charcoal/70">No rooms to show.</p>}

        {visits.length > 0 && (
          <section className="break-inside-avoid rounded-xl border border-charcoal/15 p-3 print:mt-4 print:rounded-none" data-roll-settling>
            <h2 className="text-sm font-semibold text-charcoal">Settling visits this week</h2>
            <p className="text-xs text-charcoal/70">Children coming in for a visit. Not booked sessions, and not counted in the booked totals above.</p>
            <table className="mt-2 w-full text-left text-sm">
              <thead className="text-xs text-charcoal/60"><tr><th className="py-1 pr-3">Day</th><th className="py-1 pr-3">Child</th><th className="py-1 pr-3">Room</th><th className="py-1 pr-3">Time</th><th className="py-1">Notes</th></tr></thead>
              <tbody>
                {visits.map((v) => (
                  <tr key={v.id} className="border-t border-charcoal/10 align-top" data-roll-settling-visit={v.childId}>
                    <td className="py-1 pr-3">{longDay(v.date)}</td>
                    <td className="py-1 pr-3 font-medium">{v.childName}</td>
                    <td className="py-1 pr-3">{v.roomName ?? "No room"}</td>
                    <td className="py-1 pr-3">{timesWords(v.start, v.end) || "Times not set"}</td>
                    <td className="py-1">{[v.parentNote, v.teacherNote ? `For teachers: ${v.teacherNote}` : ""].filter(Boolean).join(" · ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <p className="text-xs text-charcoal/70 print:hidden">
          Booked times come from each child&apos;s regular schedule as it is today{selectedRoomName ? ` (${selectedRoomName} only)` : ""}.
          One-off changes for this week (an extra day, a known absence) aren&apos;t stored, so the Notes and changes column is left for
          staff to write in. A standing note from the child&apos;s schedule is printed there when one is set. Children whose times are
          to be confirmed show “TBC”, and sessions marked “Check times” have a finish at or before their start; neither is counted in the booked totals.
        </p>
      </div>
    </div>
  );
}
