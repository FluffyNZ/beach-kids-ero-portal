import { Panel } from "@/components/ui/panel";
import { EmptyState } from "@/components/ui/empty-state";
import { getRoomColorClasses } from "@/lib/constants";
import { timeLabel } from "@/lib/calendar/dates";
import type { TodayOverview } from "@/lib/data/home-dashboard";

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function timesList(times: string[]): string {
  const labels = times.map((t) => timeLabel(t));
  if (labels.length <= 1) return labels[0] ?? "";
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

/** Today at a glance: each room that has children or staff, with children
 * expected (from bookings — Earlydesk doesn't record sign-ins), staff
 * rostered there and allergies; the floats; whether, going by bookings, the
 * centre as a whole has enough adults at the roster's check times; and who
 * is away. Rooms aren't judged one by one here — floats and shared staff
 * make that misleading; Roster → Coverage has the room-by-room figures. */
export function TodayCard({ overview }: { overview: TodayOverview }) {
  const rooms = overview.rooms.filter((r) => r.childrenExpected > 0 || r.staffNames.length > 0);
  const short = overview.shortNow;

  return (
    <Panel
      id="today"
      title="Today"
      description={
        overview.closedReason
          ? undefined
          : `${plural(overview.childrenExpected ?? 0, "child", "children")} expected · ${overview.rosterEntered ? `${overview.staffRosteredToday} staff rostered` : overview.rosterFailed ? "roster couldn't be loaded" : "roster not entered"}`
      }
      action={{ label: "Open roster", href: `/roster?week=${overview.weekStart}` }}
    >
      {overview.closedReason ? (
        <EmptyState title={overview.closedReason} description="No children are expected today." className="border-t border-charcoal/10" />
      ) : (
        <>
          {rooms.length === 0 ? (
            <EmptyState title="No children are booked in today" className="border-t border-charcoal/10" />
          ) : (
            <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
              {rooms.map((room) => (
                <li key={room.id} data-today-room={room.name} className="flex gap-3 px-5 py-3">
                  <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${getRoomColorClasses(room.color).chip}`} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-charcoal">{room.name}</p>
                    <p className="text-sm text-charcoal/80">
                      {plural(room.childrenExpected, "child", "children")} expected
                      {overview.rosterEntered && <> · {room.staffNames.length} staff in the room</>}
                      {room.allergyCount !== null && room.allergyCount > 0 && (
                        <>
                          {" "}
                          · <span className="font-medium text-charcoal">{room.allergyCount} with {room.allergyCount === 1 ? "an allergy" : "allergies"}</span>
                        </>
                      )}
                    </p>
                    {room.allergyCount === null && <p className="text-sm text-charcoal/70">Allergies couldn&apos;t be loaded.</p>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-col gap-1.5 border-t border-charcoal/10 px-5 py-3 text-sm">
            {overview.unassignedChildren > 0 && (
              <p className="text-charcoal" data-today-unassigned>
                {plural(overview.unassignedChildren, "child booked today isn't", "children booked today aren't")} in a room yet.
              </p>
            )}
            {overview.rosterEntered && overview.floatNames.length > 0 && (
              <p className="text-charcoal/80" data-today-floats>
                {overview.floatNames.length === 1 ? "Float" : "Floats"}: {overview.floatNames.join(", ")}.
              </p>
            )}
            {overview.rosterEntered ? (
              short ? (
                <p className="font-medium text-charcoal" data-today-cover="short">
                  <span aria-hidden="true" className="mr-1.5 inline-block h-2 w-2 rounded-full bg-status-action align-middle" />
                  On bookings, the centre is short at {timesList(short.times)}: {short.rostered} rostered, {short.needed} needed (floats included).
                </p>
              ) : overview.cover.some((c) => c.uncertain) ? (
                <p className="text-charcoal" data-today-cover="uncertain">
                  Staffing can&apos;t be confirmed: {plural(overview.unknownAges, "child booked today has", "children booked today have")} no date of birth.
                </p>
              ) : overview.cover.length > 0 ? (
                <p className="text-charcoal/80" data-today-cover="ok">
                  <span aria-hidden="true" className="mr-1.5 inline-block h-2 w-2 rounded-full bg-status-ready align-middle" />
                  On bookings, enough staff across the centre at {timesList(overview.cover.map((c) => c.time))}, floats included.
                </p>
              ) : null
            ) : overview.rosterFailed ? (
              <p className="text-charcoal" role="alert" data-today-cover="failed">
                The roster couldn&apos;t be loaded, so staffing isn&apos;t shown. Refresh the page to try again.
              </p>
            ) : (
              <p className="text-charcoal/80" data-today-cover="none">
                This week&apos;s roster hasn&apos;t been entered, so staffing can&apos;t be checked.
              </p>
            )}
            <p className="text-charcoal/80" data-today-away>
              {overview.away === null
                ? "Leave couldn't be loaded."
                : overview.away.length === 0
                  ? "Nobody is away on leave."
                  : `Away: ${overview.away
                      .map((a) => `${a.name}${a.partDay ? " (part of the day)" : ""}${a.coveredBy ? ` — covered by ${a.coveredBy}` : " — no cover recorded"}`)
                      .join("; ")}.`}
            </p>
          </div>
        </>
      )}
      <p className="border-t border-charcoal/10 px-5 py-2.5 text-xs text-charcoal/60">Expected numbers come from bookings. Earlydesk doesn&apos;t record sign-ins.</p>
    </Panel>
  );
}
