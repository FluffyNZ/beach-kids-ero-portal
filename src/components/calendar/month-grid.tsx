"use client";

import { cn } from "@/lib/utils";
import { CATEGORY_LABEL, CATEGORY_STYLE } from "@/lib/calendar/categories";
import { eachDay, timeLabel } from "@/lib/calendar/dates";
import { addDays } from "@/lib/utils";
import { sortForDay, timeRange } from "@/components/calendar/calendar-item-ui";
import type { CalendarItem } from "@/lib/calendar/types";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const VISIBLE_PER_DAY = 3;

/** Monday–Sunday month grid with short event names inside each day. */
export function MonthGrid({
  gridStart,
  gridEnd,
  monthStart,
  monthEnd,
  todayNz,
  items,
  onOpenItem,
  onOpenDay,
}: {
  gridStart: string;
  gridEnd: string;
  monthStart: string;
  monthEnd: string;
  todayNz: string;
  items: CalendarItem[];
  onOpenItem: (item: CalendarItem) => void;
  onOpenDay: (date: string) => void;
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
              className={cn(
                "flex min-h-[8rem] min-w-0 flex-col gap-1 border-charcoal/10 p-1.5",
                i % 7 !== 6 && "border-r",
                i < days.length - 7 && "border-b",
                !inMonth && "bg-canvas/70",
                isToday && "bg-lilac-50"
              )}
            >
              <button
                type="button"
                onClick={() => onOpenDay(d)}
                aria-label={`${Number(d.slice(8))} ${isToday ? "(today)" : ""} — ${list.length} ${list.length === 1 ? "item" : "items"}`}
                className={cn(
                  "flex h-7 w-7 items-center justify-center self-start rounded-full text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal",
                  isToday ? "bg-lilac-600 font-semibold text-white" : inMonth ? "text-charcoal hover:bg-lilac-100" : "text-charcoal/50 hover:bg-lilac-100"
                )}
              >
                {Number(d.slice(8))}
              </button>
              {shown.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onOpenItem(item)}
                  title={`${CATEGORY_LABEL[item.category]}: ${item.title} (${timeRange(item)})`}
                  aria-label={`${CATEGORY_LABEL[item.category]}: ${item.title}, ${timeRange(item)}`}
                  className={cn(
                    "line-clamp-2 w-full break-words rounded-md border-l-[3px] px-1.5 py-0.5 text-left text-xs leading-4 text-charcoal hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal",
                    CATEGORY_STYLE[item.category].chip,
                    !inMonth && "opacity-70"
                  )}
                >
                  {!item.allDay && item.startTime && <span className="mr-1 font-medium">{timeLabel(item.startTime)}</span>}
                  {item.title}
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
