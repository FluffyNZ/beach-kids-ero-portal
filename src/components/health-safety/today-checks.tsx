import Link from "next/link";
import { cn } from "@/lib/utils";
import { DAY_STATE_ACTION, isWeekday, nzStamp, shortDay, timeLabel, weekdayShort } from "@/lib/health-safety/dates";
import type { AttentionItem, TodayRoomCheck, WeekSignoffStatus } from "@/lib/data/health-safety";
import { statusReviewText } from "@/lib/health-safety/hazard-labels";
import { DayStatePill, RiskTag, RoomBadge, Tag } from "./hs-ui";

/** One row per room with a checklist: its check for today and Start /
 * Continue / View. Hazards are listed separately in Needs attention. */
export function TodayChecks({ rooms, today }: { rooms: TodayRoomCheck[]; today: string }) {
  if (rooms.length === 0) {
    return <p className="card px-5 py-4 text-sm text-charcoal/70">No rooms have a hazard checklist set up yet.</p>;
  }
  const closed = !isWeekday(today);
  return (
    <ul aria-label="Today's room checks" className="card divide-y divide-charcoal/10 overflow-hidden">
      {rooms.map((r) => {
        const action = DAY_STATE_ACTION[r.state];
        const detail =
          r.state === "signed_off"
            ? [r.completedBy ? `By ${r.completedBy}` : null, timeLabel(r.completedTime) ?? (r.signedOffAt ? nzStamp(r.signedOffAt) : null)].filter(Boolean).join(" · ")
            : r.state === "saved"
              ? [r.completedBy ? `By ${r.completedBy}` : "Who completed it isn't recorded yet", "needs signing off"].join(" · ")
              : closed
                ? "No checks on weekends"
                : "No check recorded today";
        return (
          <li key={r.room.id} data-room={r.room.name} className="flex items-center gap-3 px-4 py-3 sm:px-5">
            <RoomBadge name={r.room.name} />
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold text-charcoal">{r.room.name}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <DayStatePill state={r.state} />
                {r.hazardsFound > 0 && (
                  <Tag tone="attention">
                    {r.hazardsFound} hazard{r.hazardsFound === 1 ? "" : "s"} found
                  </Tag>
                )}
              </div>
              <p className="mt-1 text-sm text-charcoal/70">{detail}</p>
            </div>
            {action && (
              <Link
                href={r.href}
                aria-label={`${action} ${r.room.name} check`}
                className={cn("shrink-0", action === "Start" ? "btn-primary" : action === "Continue" ? "btn-primary" : "btn-secondary")}
              >
                {action}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Open hazards and outstanding follow-ups, each linked to its record. */
export function NeedsAttention({ items, today, limit }: { items: AttentionItem[]; today: string; limit?: number }) {
  if (items.length === 0) {
    return (
      <div className="card flex items-start gap-3 px-5 py-4">
        <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-status-ready" />
        <div>
          <p className="text-sm font-medium text-charcoal">Nothing needs attention</p>
          <p className="mt-0.5 text-sm text-charcoal/70">No open hazards or outstanding follow-ups.</p>
        </div>
      </div>
    );
  }
  const shown = limit ? items.slice(0, limit) : items;
  return (
    <ul aria-label="Needs attention" className="card divide-y divide-charcoal/10 overflow-hidden">
      {shown.map((item) => (
        <li key={item.key} data-kind={item.kind}>
          <Link href={item.href} className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-lilac-50/60 focus-visible:bg-lilac-50 focus-visible:outline-none sm:px-5">
            <span
              aria-hidden="true"
              className={cn(
                "mt-2 h-2 w-2 shrink-0 rounded-full",
                item.kind === "hazard" ? (item.risk === "high" || item.overdue ? "bg-status-action" : "bg-status-attention") : "bg-lilac-400"
              )}
            />
            <span className="min-w-0 flex-1">
              <span className="block break-words text-sm font-semibold text-charcoal">{item.title}</span>
              <span className="mt-0.5 block text-sm text-charcoal/70">
                {[
                  item.kind === "hazard" ? item.roomName : item.detail,
                  item.kind === "hazard" ? item.detail : null,
                  item.kind === "accident" && item.foundOn ? `Incident ${shortDay(item.foundOn, today)}` : null,
                  item.kind === "hazard" ? (item.owner ? `Owner: ${item.owner}` : "No owner recorded") : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <span className="mt-1.5 flex flex-wrap gap-1.5">
                {item.risk && <RiskTag risk={item.risk} />}
                {item.kind === "hazard" && <Tag tone="action">Open</Tag>}
                {item.kind === "hazard" && item.statusReview && <Tag tone="attention">{statusReviewText(item.statusReview)}</Tag>}
                {item.dueDate ? (
                  <Tag tone={item.overdue ? "action" : "neutral"}>{item.overdue ? `Overdue · due ${shortDay(item.dueDate, today)}` : `Due ${shortDay(item.dueDate, today)}`}</Tag>
                ) : item.kind === "hazard" ? (
                  <Tag>No due date</Tag>
                ) : null}
                {item.kind === "accident" && <Tag tone="lilac">Follow-up</Tag>}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The Friday weekly sign-off for each room — kept apart from daily checks. */
export function WeeklySignoffList({
  rooms,
  friday,
  today,
  schemaReady,
}: {
  rooms: WeekSignoffStatus[];
  friday: string;
  today: string;
  schemaReady: boolean;
}) {
  const open = today >= friday;
  return (
    <ul aria-label="Friday weekly sign-off" className="card divide-y divide-charcoal/10 overflow-hidden">
      {rooms.map((r) => (
        <li key={r.room.id} data-room={r.room.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 sm:px-5">
          <span className="min-w-0 basis-full sm:flex-1 sm:basis-0">
            <span className="block text-sm font-semibold text-charcoal">{r.room.name}</span>
            <span className="block text-sm text-charcoal/70">
              {r.checkId ? `${r.daysSignedOff} of 5 daily checks signed off` : "No checks recorded this week yet"}
            </span>
          </span>
          {r.signedOff ? (
            <Tag tone="ready">Week signed off{r.signedOffBy ? ` · ${r.signedOffBy}` : ""}</Tag>
          ) : !schemaReady ? (
            <Tag>Not available yet</Tag>
          ) : open ? (
            <Tag tone="attention">Week not signed off</Tag>
          ) : (
            <Tag>Due {weekdayShort(friday)}</Tag>
          )}
          {r.checkId && (
            <Link href={`/records/hazards/${r.checkId}#week-signoff`} className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
              {r.signedOff ? "View week" : "Open week"}
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}
