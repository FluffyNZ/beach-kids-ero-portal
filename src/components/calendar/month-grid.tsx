"use client";

import { cn } from "@/lib/utils";
import { CATEGORY_LABEL, CATEGORY_STYLE } from "@/lib/calendar/categories";
import { eachDay, longDate, timeLabel } from "@/lib/calendar/dates";
import { addDays } from "@/lib/utils";
import { NoteIcon, reducedHoursText, sortForDay, timeRange } from "@/components/calendar/calendar-item-ui";
import type { CalendarItem } from "@/lib/calendar/types";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const VISIBLE_PER_DAY = 3;

/** Monday–Sunday month grid with short event names inside each day.
 *
 * Each day square turns pale lilac on hover and shows a small + in its
 * corner. The + (always reachable with Tab) or a click on any empty part of
 * the square opens the add menu for that exact date — the date comes
 * straight from the grid's NZ calendar date string, never from a clock, so
 * days from the neighbouring months work the same. Clicking an event or
 * note chip opens that item instead, and "+ n more" still opens the day. */
export function MonthGrid({
  gridStart,
  gridEnd,
  monthStart,
  monthEnd,
  todayNz,
  items,
  onOpenItem,
  onOpenDay,
  onAddAt,
  menuDate,
}: {
  gridStart: string;
  gridEnd: string;
  monthStart: string;
  monthEnd: string;
  todayNz: string;
  items: CalendarItem[];
  onOpenItem: (item: CalendarItem) => void;
  onOpenDay: (date: string) => void;
  /** Open the add menu for `date`, positioned by `anchor` (the + button). */
  onAddAt: (date: string, anchor: HTMLElement) => void;
  /** The date whose add menu is open, if any. */
  menuDate: string | null;
}) {
  const days = eachDay(gridStart, addDays(gridEnd, -1));
  const byDay = new Map<string, CalendarItem[]>();
  for (const item of items) {
    for (const d of eachDay(item.startDate < gridStart ? gridStart : item.startDate, item.endDate >= gridEnd ? addDays(gridEnd, -1) : item.endDate)) {
      const list = byDay.get(d) ?? [];
      list.push(item);
      byDay.set(d, list);
    }
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-charcoal/10 bg-white">
      <div className="grid grid-cols-7 border-b border-charcoal/10 bg-canvas">
        {WEEKDAYS.map((d) => (
          <div key={d} className="px-2 py-2 text-xs font-medium text-charcoal/70">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d, i) => {
          const inMonth = d >= monthStart && d < monthEnd;
          const isToday = d === todayNz;
          const list = sortForDay(byDay.get(d) ?? []);
          const shown = list.slice(0, list.length > VISIBLE_PER_DAY + 1 ? VISIBLE_PER_DAY : VISIBLE_PER_DAY + 1);
          const hiddenCount = list.length - shown.length;
          return (
            <div
              key={d}
              data-date={d}
              onClick={(e) => {
                // Only the square's empty space: chips, "+ more" and the +
                // button handle their own clicks.
                if ((e.target as HTMLElement).closest("button, a")) return;
                const plus = e.currentTarget.querySelector<HTMLElement>("[data-add-button]");
                if (plus) onAddAt(d, plus);
              }}
              className={cn(
                "group relative flex min-h-[8rem] min-w-0 cursor-pointer flex-col gap-1 border-charcoal/10 p-1.5 transition-colors",
                i % 7 !== 6 && "border-r",
                i < days.length - 7 && "border-b",
                !inMonth && "bg-canvas/70",
                isToday ? "bg-lilac-50 hover:bg-lilac-100/70" : "hover:bg-lilac-50",
                menuDate === d && (isToday ? "bg-lilac-100/70" : "bg-lilac-50")
              )}
            >
              <div className="flex items-start justify-between gap-1">
                <span
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-full text-sm tabular-nums",
                    isToday ? "bg-lilac-600 font-semibold text-white" : inMonth ? "text-charcoal" : "text-charcoal/50"
                  )}
                >
                  {Number(d.slice(8))}
                  <span className="sr-only">{isToday ? " (today)" : ""}</span>
                </span>
                <button
                  type="button"
                  data-add-button
                  onClick={(e) => onAddAt(d, e.currentTarget)}
                  aria-label={`Add to ${longDate(d)}`}
                  aria-haspopup="dialog"
                  aria-expanded={menuDate === d}
                  className={cn(
                    "flex h-6 w-6 items-center justify-center rounded-full text-base leading-none text-lilac-700 transition-opacity hover:bg-lilac-200 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal [@media(hover:none)]:opacity-100",
                    menuDate === d ? "bg-lilac-200 opacity-100" : "opacity-0 group-hover:opacity-100"
                  )}
                >
                  <span aria-hidden="true">+</span>
                </button>
              </div>
              {shown.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onOpenItem(item)}
                  title={item.category === "note" ? `Note: ${item.title}` : item.category === "reduced_hours" ? reducedHoursText(item) : `${CATEGORY_LABEL[item.category]}: ${item.title} (${timeRange(item)})`}
                  aria-label={item.category === "note" ? `Note: ${item.title}` : item.category === "reduced_hours" ? reducedHoursText(item) : `${CATEGORY_LABEL[item.category]}: ${item.title}, ${timeRange(item)}`}
                  className={cn(
                    "line-clamp-2 w-full break-words rounded-md border-l-[3px] px-1.5 py-0.5 text-left text-xs leading-4 text-charcoal hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal",
                    CATEGORY_STYLE[item.category].chip,
                    !inMonth && "opacity-70"
                  )}
                >
                  {item.category === "note" && <NoteIcon className="mr-1 inline h-3 w-3 -translate-y-px text-yellow-700" />}
                  {item.category === "reduced_hours" ? (
                    reducedHoursText(item)
                  ) : (
                    <>
                      {!item.allDay && item.startTime && <span className="mr-1 font-medium">{timeLabel(item.startTime)}</span>}
                      {item.title}
                    </>
                  )}
                </button>
              ))}
              {hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={() => onOpenDay(d)}
                  className="self-start rounded px-1.5 text-xs font-medium text-lilac-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal"
                >
                  + {hiddenCount} more
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
