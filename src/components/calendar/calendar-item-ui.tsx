import { cn } from "@/lib/utils";
import { CATEGORY_LABEL, CATEGORY_STYLE, type CalendarCategory } from "@/lib/calendar/categories";
import { timeLabel } from "@/lib/calendar/dates";
import type { CalendarItem } from "@/lib/calendar/types";

/** Order within a day: closures and holidays first, then all-day items,
 * then timed items by start time. */
const PRIORITY: Record<CalendarCategory, number> = {
  closure: 0,
  public_holiday: 1,
  centre_event: 2,
  excursion: 3,
  meeting: 4,
  other: 5,
  child_dates: 6,
  staff_leave: 7,
  birthday: 8,
  review: 9,
};

export function sortForDay(items: CalendarItem[]): CalendarItem[] {
  return [...items].sort(
    (a, b) =>
      Number(b.allDay) - Number(a.allDay) ||
      PRIORITY[a.category] - PRIORITY[b.category] ||
      (a.startTime ?? "").localeCompare(b.startTime ?? "") ||
      a.title.localeCompare(b.title)
  );
}

export function timeRange(item: Pick<CalendarItem, "allDay" | "startTime" | "endTime">): string {
  if (item.allDay || !item.startTime) return "All day";
  return item.endTime ? `${timeLabel(item.startTime)}–${timeLabel(item.endTime)}` : timeLabel(item.startTime);
}

/** The category name with its colour dot — the text carries the meaning. */
export function CategoryTag({ category, className }: { category: CalendarCategory; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-charcoal/80", className)}>
      <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", CATEGORY_STYLE[category].dot)} />
      {CATEGORY_LABEL[category]}
    </span>
  );
}
