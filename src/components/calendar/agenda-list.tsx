"use client";

import { cn } from "@/lib/utils";
import { addDays } from "@/lib/utils";
import { eachDay, shortDate } from "@/lib/calendar/dates";
import { CategoryTag, NoteIcon, reducedHoursText, sortForDay, timeRange } from "@/components/calendar/calendar-item-ui";
import type { CalendarItem } from "@/lib/calendar/types";

/** Items grouped under day headings. A multi-day item is listed once, on
 * its first day in the period, with the date it runs until. */
export function AgendaList({
  start,
  endExclusive,
  todayNz,
  items,
  onOpenItem,
  className,
}: {
  start: string;
  endExclusive: string;
  todayNz: string;
  items: CalendarItem[];
  onOpenItem: (item: CalendarItem) => void;
  className?: string;
}) {
  const year = todayNz.slice(0, 4);
  const byDay = new Map<string, CalendarItem[]>();
  for (const item of items) {
    const first = item.startDate < start ? start : item.startDate;
    if (first >= endExclusive) continue;
    const list = byDay.get(first) ?? [];
    list.push(item);
    byDay.set(first, list);
  }
  // Today always gets a heading when it's in view, so "nothing on today"
  // is stated rather than left to be inferred.
  const days = eachDay(start, addDays(endExclusive, -1)).filter((d) => byDay.has(d) || d === todayNz);

  return (
    <div className={cn("flex flex-col overflow-hidden rounded-2xl border border-charcoal/10 bg-white", className)}>
      {days.map((d) => (
        <section key={d} aria-labelledby={`day-${d}`} className="border-b border-charcoal/10 last:border-b-0">
          <h3 id={`day-${d}`} className={cn("sticky top-0 z-[1] flex items-baseline gap-2 bg-white/95 px-4 pb-1.5 pt-3.5 text-sm font-semibold text-charcoal backdrop-blur sm:px-5", d === todayNz && "text-lilac-700")}>
            {d === todayNz ? "Today" : d === addDays(todayNz, 1) ? "Tomorrow" : null}
            {(d === todayNz || d === addDays(todayNz, 1)) && <span aria-hidden="true">·</span>}
            <span>{shortDate(d, year)}</span>
          </h3>
          {!byDay.has(d) && <p className="px-4 pb-3.5 text-sm text-charcoal/70 sm:px-5">Nothing on today.</p>}
          <ul className="pb-1.5">
            {sortForDay(byDay.get(d) ?? []).map((item) => {
              const multi = item.endDate > item.startDate;
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => onOpenItem(item)}
                    className="flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal sm:gap-4 sm:px-5"
                  >
                    <span className="w-[5.5rem] shrink-0 pt-0.5 text-sm tabular-nums text-charcoal/80 sm:w-28">
                      {item.category === "note" ? (
                        <span className="inline-flex items-center gap-1 text-yellow-800">
                          <NoteIcon />
                          Note
                        </span>
                      ) : item.category === "reduced_hours" ? (
                        "Centre hours"
                      ) : (
                        timeRange(item)
                      )}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className={cn("break-words text-sm text-charcoal", item.category === "note" ? "whitespace-pre-line" : "font-medium")}>
                        {item.category === "reduced_hours" ? reducedHoursText(item) : item.title}
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-charcoal/70">
                        {item.category !== "note" && <CategoryTag category={item.category} />}
                        {multi && (
                          <span>
                            {item.startDate < d ? "Started " + shortDate(item.startDate, year) + " · " : ""}until {shortDate(item.endDate, year)}
                          </span>
                        )}
                        {item.location && <span className="break-words">{item.location}</span>}
                        {item.detail && item.category !== "public_holiday" && <span>{item.detail}</span>}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
