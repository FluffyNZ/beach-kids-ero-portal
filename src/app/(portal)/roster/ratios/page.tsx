import Link from "next/link";
import {
  getWeekdayRoomRoll,
  minStaffRequired,
  RATIO_SNAPSHOT_TIMES,
  WEEKDAYS,
  type Weekday,
} from "@/lib/data/roster-ratios";
import { getRoomColorClasses } from "@/lib/constants";
import { addDays, formatShortDate, formatTime, nzTodayDateString } from "@/lib/utils";
import { rosterHref, weekFromParam } from "@/lib/roster-links";
import { getDayStatuses } from "@/lib/data/day-status";
import { isClosedKind } from "@/lib/day-status";
import { getRoomCombinations, getUpcomingRoomCombinations } from "@/lib/data/room-combinations";
import { combinationsOn, mergeRolls } from "@/lib/room-combinations";
import { getRosterRooms } from "@/lib/data/roster";
import { shiftRooms } from "@/lib/roster-activity";
import { isManagementLogin } from "@/lib/data/profiles";
import { RoomCombinationsPanel } from "@/components/roster/room-combinations-panel";

export const metadata = { title: "Room ratios" };

export const dynamic = "force-dynamic";

function isWeekday(value: string | undefined): value is Weekday {
  return value === "mon" || value === "tue" || value === "wed" || value === "thu" || value === "fri";
}

/** Defaults the picker to today when today is a weekday (server-local time,
 * same convention the roster grid uses for "this week"), falling back to
 * Monday on a weekend so the page never opens on a day with no data. */
function todaysWeekday(): Weekday | null {
  switch (new Date().getDay()) {
    case 1:
      return "mon";
    case 2:
      return "tue";
    case 3:
      return "wed";
    case 4:
      return "thu";
    case 5:
      return "fri";
    default:
      return null;
  }
}

export default async function RosterRatiosPage({
  searchParams,
}: {
  searchParams: { weekday?: string; week?: string };
}) {
  const weekday: Weekday = isWeekday(searchParams.weekday) ? searchParams.weekday : todaysWeekday() ?? "mon";
  const weekdayLabel = WEEKDAYS.find((w) => w.key === weekday)?.label ?? "Monday";
  // A real date: this weekday in the chosen week (this NZ week by default),
  // so closed days, statutory holidays and reduced hours are counted.
  const weekStartDate = weekFromParam(searchParams.week);
  const date = addDays(weekStartDate, WEEKDAYS.findIndex((w) => w.key === weekday));
  const dayStatus = await getDayStatuses(date, date).catch(() => null);
  const status = dayStatus?.statuses[date] ?? null;
  const closedDay = status ? isClosedKind(status.kind) : false;
  const ratiosHref = (wd: Weekday, week: string) => `/roster/ratios?weekday=${wd}&week=${week}`;

  const today = nzTodayDateString();
  const [roomRolls, combosToday, upcoming, allRooms, canEdit] = await Promise.all([
    getWeekdayRoomRoll(weekday, new Date(), dayStatus?.centreDays[date], date),
    getRoomCombinations(date, date),
    getUpcomingRoomCombinations(today),
    getRosterRooms(),
    isManagementLogin(),
  ]);
  // Combined rooms (0115): on those days the rooms are counted as one group.
  const rolls = mergeRolls(roomRolls, combinationsOn(combosToday, date));

  const centreTotals = RATIO_SNAPSHOT_TIMES.map((time, i) => {
    const under2 = rolls.reduce((sum, r) => sum + r.snapshots[i].under2, 0);
    const over2 = rolls.reduce((sum, r) => sum + r.snapshots[i].over2, 0);
    const unknown = rolls.reduce((sum, r) => sum + r.snapshots[i].unknown, 0);
    return { time, under2, over2, unknown, total: under2 + over2 + unknown };
  });

  const enrolledTotal = rolls.reduce((s, r) => s + r.enrolledTotal, 0);
  const enrolledUnder2 = rolls.reduce((s, r) => s + r.enrolledUnder2, 0);
  const enrolledOver2 = rolls.reduce((s, r) => s + r.enrolledOver2, 0);
  const enrolledUnknown = rolls.reduce((s, r) => s + r.enrolledUnknown, 0);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-charcoal md:text-3xl">Room Ratios</h1>
          <p className="mt-1 text-sm text-charcoal/60">
            Expected children per room on {weekdayLabel} {formatShortDate(date)}, from regular bookings, and headcounts at the four times
            ratios matter most — early drop-off, mid-morning, and the afternoon changeover.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/roster" className="btn-ghost">
            ← Staff view
          </Link>
          <Link href="/roster/board" className="btn-ghost">
            Room board
          </Link>
          <Link href="/roster/attendance-roll" className="btn-ghost">
            Attendance roll →
          </Link>
        </div>
      </div>

      <div className="card flex flex-wrap items-center gap-1.5 px-4 py-3">
        <Link href={ratiosHref(weekday, addDays(weekStartDate, -7))} className="btn-ghost px-2.5 py-1.5 text-sm">
          ← Prev week
        </Link>
        {WEEKDAYS.map((w, i) => (
          <Link
            key={w.key}
            href={ratiosHref(w.key, weekStartDate)}
            className={w.key === weekday ? "btn-primary px-3 py-1.5 text-sm" : "btn-ghost px-3 py-1.5 text-sm"}
          >
            {w.label} {formatShortDate(addDays(weekStartDate, i))}
          </Link>
        ))}
        <Link href={ratiosHref(weekday, addDays(weekStartDate, 7))} className="btn-ghost px-2.5 py-1.5 text-sm">
          Next week →
        </Link>
      </div>

      {status?.label && (
        <p className={`card px-4 py-3 text-sm font-semibold text-charcoal ${closedDay ? "bg-charcoal/[0.05]" : ""}`} data-ratios-day-label>
          {status.label}
          <span className="block font-normal text-charcoal/70">
            {closedDay
              ? "No children are expected, so no room needs staff for ratios this day. Bookings are unchanged."
              : "Only children whose bookings overlap these hours are counted, and only while the centre is open."}{" "}
            <Link href={rosterHref("/roster", weekStartDate, null)} className="font-medium text-lilac-700 underline underline-offset-2">
              Change on the roster
            </Link>
          </span>
        </p>
      )}

      <div className="card overflow-hidden p-0">
        <div className="bg-sand-100 px-4 py-3">
          <h2 className="font-display text-lg font-semibold text-charcoal">Whole centre</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-charcoal/10 text-xs uppercase tracking-wide text-charcoal/50">
                <th className="px-4 py-3 font-medium">Time</th>
                <th className="px-4 py-3 font-medium">Under 2</th>
                <th className="px-4 py-3 font-medium">2 &amp; over</th>
                <th className="px-4 py-3 font-medium">Total present</th>
                <th className="px-4 py-3 font-medium">Min. staff (Sched. 2)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/5">
              {centreTotals.map((t) => (
                <tr key={t.time}>
                  <td className="px-4 py-2.5 font-medium text-charcoal">{formatTime(t.time)}</td>
                  <td className="px-4 py-2.5 text-charcoal/80">{t.under2}</td>
                  <td className="px-4 py-2.5 text-charcoal/80">{t.over2}</td>
                  <td className="px-4 py-2.5 font-medium text-charcoal">
                    {t.total}
                    {t.unknown > 0 ? (
                      <span className="ml-1.5 text-xs font-normal text-status-attention">
                        +{t.unknown} age not recorded
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-2.5 text-charcoal/80">{minStaffRequired(t.under2, t.over2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-charcoal/5 px-4 py-3 text-xs text-charcoal/50">
          Expected on {weekdayLabel} {formatShortDate(date)}: {enrolledTotal} children ({enrolledUnder2} under 2,{" "}
          {enrolledOver2} aged 2 &amp; over
          {enrolledUnknown > 0 ? `, ${enrolledUnknown} with no age on file` : ""}).
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {rolls.map((roll) => {
          const colors = getRoomColorClasses(roll.room?.color);
          const roomName = roll.room?.name ?? "No room assigned";
          return (
            <div
              key={roll.room?.id ?? "unassigned"}
              id={roll.room ? `room-${roll.room.id}` : undefined}
              className="card scroll-mt-24 overflow-hidden p-0"
            >
              <div className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 ${colors.bg}`}>
                <div className="flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${colors.chip}`} />
                  <h2 className={`font-display text-lg font-semibold ${colors.text}`}>{roomName}</h2>
                  {roll.combined && (
                    <span className={`text-sm ${colors.text}`} data-ratios-combined>
                      · combined, in {roll.combined.hostName}
                    </span>
                  )}
                </div>
                <span className={`text-sm font-medium ${colors.text}`}>
                  {roll.enrolledTotal} enrolled ({roll.enrolledUnder2} u2 / {roll.enrolledOver2} o2
                  {roll.enrolledUnknown > 0 ? ` / ${roll.enrolledUnknown} ?` : ""})
                </span>
              </div>

              {roll.enrolledTotal === 0 ? (
                <p className="px-4 py-6 text-sm text-charcoal/50">
                  {closedDay ? `${status?.kind === "holiday" ? "Statutory holiday" : "Centre closed"}: no one expected in ${roomName}.` : `No one expected in ${roomName} on ${weekdayLabel} ${formatShortDate(date)}.`}
                </p>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[480px] text-left text-sm">
                      <thead>
                        <tr className="border-b border-charcoal/10 text-xs uppercase tracking-wide text-charcoal/50">
                          <th className="px-4 py-3 font-medium">Time</th>
                          <th className="px-4 py-3 font-medium">Under 2</th>
                          <th className="px-4 py-3 font-medium">2 &amp; over</th>
                          <th className="px-4 py-3 font-medium">Present</th>
                          <th className="px-4 py-3 font-medium">Min. staff</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-charcoal/5">
                        {roll.snapshots.map((s) => (
                          <tr key={s.time}>
                            <td className="px-4 py-2.5 font-medium text-charcoal">{formatTime(s.time)}</td>
                            <td className="px-4 py-2.5 text-charcoal/80">{s.under2}</td>
                            <td className="px-4 py-2.5 text-charcoal/80">{s.over2}</td>
                            <td className="px-4 py-2.5 font-medium text-charcoal">
                              {s.total}
                              {s.unknown > 0 ? (
                                <span className="ml-1.5 text-xs font-normal text-status-attention">
                                  +{s.unknown}?
                                </span>
                              ) : null}
                            </td>
                            <td className="px-4 py-2.5 text-charcoal/80">{minStaffRequired(s.under2, s.over2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <details className="border-t border-charcoal/5 px-4 py-3">
                    <summary className="cursor-pointer text-xs font-medium text-charcoal/60 hover:text-charcoal">
                      Who&apos;s here at each time
                    </summary>
                    <div className="mt-2 flex flex-col gap-1.5">
                      {roll.snapshots.map((s) => (
                        <div key={s.time} className="text-xs text-charcoal/70">
                          <span className="font-medium text-charcoal">{formatTime(s.time)}:</span>{" "}
                          {s.children.length === 0
                            ? "no one"
                            : s.children
                                .map(
                                  (c) =>
                                    `${c.full_name}${c.group === "under2" ? " (u2)" : c.group === "unknown" ? " (age?)" : ""}${
                                      c.borderline ? " ⚠" : ""
                                    }${c.visiting ? " (settling visit)" : ""}`
                                )
                                .join(", ")}
                        </div>
                      ))}
                    </div>
                  </details>
                </>
              )}
            </div>
          );
        })}
      </div>

      <RoomCombinationsPanel rooms={shiftRooms(allRooms).map((r) => ({ id: r.id, name: r.name }))} items={upcoming.items} ready={upcoming.ready} today={today} canEdit={canEdit} />

      <p className="text-xs text-charcoal/40">
        Combined rooms are counted as one group on their days, with the staff from all of them.{" "}
        Under 2 / 2 &amp; over is estimated by projecting each child&apos;s last recorded age (from Children &amp;
        Fees) forward to today — there&apos;s no exact date of birth on file. A child marked ⚠ is within about a
        month of turning 2 either way, so double-check their record before relying on the count for a real ratio
        decision. Counts reflect each child&apos;s regular enrolled schedule for a normal week, not a specific
        calendar date — actual attendance on any given day (sick days, casual bookings) can differ. Children coming
        for a settling visit that day are counted at their visit times (marked &quot;settling visit&quot;); a visit
        that&apos;s cancelled or marked not attended isn&apos;t.
        &quot;Min. staff&quot; is the regulatory floor under Schedule 2 of the Education (Early Childhood Services)
        Regulations 2008 for an all-day centre (under 2: 1 adult for each 5 children; 2 and over: 1 adult for up to
        6 children, 2 for 7 to 20, then one more for each further 10; up to 3 children of both ages together need 1
        adult). Beach Kids is a mixed-age centre, so spare under-2 places are counted against the over-2s (regulation
        44A): one under-two leaves room for four more children with that adult. It&apos;s a minimum, not a
        target, and doesn&apos;t account for qualified-teacher requirements or Beach Kids&apos; own staffing policy.
      </p>
    </div>
  );
}
