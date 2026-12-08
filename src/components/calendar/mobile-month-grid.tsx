"use client";

import { cn } from "@/lib/utils";
import { addDays } from "@/lib/utils";
import { CATEGORY_STYLE } from "@/lib/calendar/categories";
import { eachDay, longDate } from "@/lib/calendar/dates";
import { NoteIcon, sortForDay } from "@/components/calendar/calendar-item-ui";
import type { CalendarItem } from "@/lib/calendar/types";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MAX_DOTS = 3;

/** The month on a phone: a compact grid where each whole date square is one
 * button. A single tap opens that date's add menu (which also lists what's
 * on), so nothing depends on hover, long-press or a second tap. Coloured
 * dots show what's on; a note icon shows the day has a note. */
export function MobileMonthGrid({
  gridStart,
  gridEnd,
  monthStart,
  monthEnd,
  todayNz,
  items,
  onSelectDate,
  menuDate,
  className,
}: {
  gridStart: string;
  gridEnd: string;
  monthStart: string;
  monthEnd: string;
  todayNz: string;
  items: CalendarItem[];
  onSelectDate: (date: string, anchor: HTMLElement) => void;
  menuDate: string | null;
  className?: string;
}) {
  const days = eachDay(gridStart, addDays(gridEnd, -1));
  const byDay = new Map<string, CalendarItem[]>();
  for (const item of items) {
    for (const d of eachDay(item.startDate < gridStart ? gridStart : item.startDate, item.endDate >= gridEnd ? addDays(gridEnd, -1) : item.endDate)) {
      byDay.set(d, [...(byDay.get(d) ?? []), item]);
    }
  }

  return (
    <div className={cn("overflow-hidden rounded-2xl border border-charcoal/10 bg-white", className)}>
      <div className="grid grid-cols-7 border-b border-charcoal/10 bg-canvas" aria-hidden="true">
        {WEEKDAYS.map((d, i) => (
          <div key={i} title={WEEKDAY_NAMES[i]} className="py-1.5 text-center text-xs font-medium text-charcoal/70">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d, i) => {
          const inMonth = d >= monthStart && d < monthEnd;
          const isToday = d === todayNz;
          const list = sortForDay(byDay.get(d) ?? []);
          const notes = list.filter((x) => x.category === "note");
          const others = list.filter((x) => x.category !== "note");
          const dotCategories = Array.from(new Set(others.map((x) => x.category))).slice(0, MAX_DOTS);
          const summary =
            list.length === 0
              ? "nothing on"
              : [others.length > 0 && `${others.length} ${others.length === 1 ? "item" : "items"}`, notes.length > 0 && `${notes.length} ${notes.length === 1 ? "note" : "notes"}`]
                  .filter(Boolean)
                  .join(", ");
          return (
            <button
              key={d}
              type="button"
              data-date={d}
              onClick={(e) => onSelectDate(d, e.currentTarget)}
              aria-haspopup="dialog"
              aria-expanded={menuDate === d}
              aria-label={`${longDate(d)}${isToday ? ", today" : ""} — ${summary}. Add an event or note.`}
              className={cn(
                "flex min-h-[3.5rem] min-w-0 flex-col items-center gap-1 border-charcoal/10 px-0.5 pb-1.5 pt-1 focus-visible:relative focus-visible:z-[1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal active:bg-lilac-100",
                i % 7 !== 6 && "border-r",
                i < days.length - 7 && "border-b",
                !inMonth && "bg-canvas/70",
                (isToday || menuDate === d) && "bg-lilac-50"
              )}
            >
              <span
                className={cn(
                  "flex h-6 w-6 items-center justify-center rounded-full text-sm tabular-nums",
                  isToday ? "bg-lilac-600 font-semibold text-white" : inMonth ? "text-charcoal" : "text-charcoal/50"
                )}
              >
                {Number(d.slice(8))}
              </span>
              <span className="flex h-3 items-center gap-0.5" aria-hidden="true">
                {dotCategories.map((c) => (
                  <span key={c} className={cn("h-1.5 w-1.5 rounded-full", CATEGORY_STYLE[c].dot)} />
                ))}
                {notes.length > 0 && <NoteIcon className="h-3 w-3 text-yellow-700" />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
