import { cn } from "@/lib/utils";
import { CATEGORY_LABEL, CATEGORY_STYLE, type CalendarCategory } from "@/lib/calendar/categories";
import { timeLabel } from "@/lib/calendar/dates";
import { clock } from "@/lib/centre-days";
import type { CalendarItem } from "@/lib/calendar/types";

/** Order within a day: closures and holidays first, then all-day items,
 * then timed items by start time. */
const PRIORITY: Record<CalendarCategory, number> = {
  closure: 0,
  reduced_hours: 0.5,
  public_holiday: 1,
  // Notes come straight after closures and holidays so they aren't hidden
  // behind "+ more" on a busy day.
  note: 1.5,
  centre_event: 2,
  excursion: 3,
  meeting: 4,
  other: 5,
  child_dates: 6,
  child_away: 6.5,
  settling_visit: 6.2,
  staff_training: 4.5,
  rooms_combined: 2.5,
  staff_leave: 7,
  birthday: 8,
  work_anniversary: 8.5,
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

/** "8:30am–2:30pm" / "9am–2pm" — a reduced-hours entry's opening hours. */
export function openingHours(item: Pick<CalendarItem, "startTime" | "endTime">): string {
  return item.startTime && item.endTime ? `${clock(item.startTime.slice(0, 5))}–${clock(item.endTime.slice(0, 5))}` : "";
}

/** "Reduced hours · 9am–2pm", plus the entry's own title if it says more. */
export function reducedHoursText(item: Pick<CalendarItem, "title" | "startTime" | "endTime">): string {
  const base = `Reduced hours · ${openingHours(item)}`;
  const t = item.title.trim();
  return t && !/^reduced hours$/i.test(t) ? `${base} · ${t}` : base;
}

export function timeRange(item: Pick<CalendarItem, "allDay" | "startTime" | "endTime"> & { category?: CalendarCategory }): string {
  // Reduced hours store the opening hours themselves.
  if (item.category === "reduced_hours" && item.startTime && item.endTime) return `Open ${openingHours(item)}`;
  if (item.allDay || !item.startTime) return "All day";
  return item.endTime ? `${timeLabel(item.startTime)}–${timeLabel(item.endTime)}` : timeLabel(item.startTime);
}

/** A small "note" icon (a page with a folded corner and lines), so notes
 * read differently from events even without colour. */
export function NoteIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M3.5 1.75h6l3 3v9.5h-9z" />
      <path d="M9.5 1.75v3h3" />
      <path d="M5.75 8h4.5M5.75 10.75h3" />
    </svg>
  );
}

/** The category name with its colour dot — the text carries the meaning.
 * Notes show the note icon instead of a dot. */
export function CategoryTag({ category, className }: { category: CalendarCategory; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-charcoal/80", className)}>
      {category === "note" ? (
        <NoteIcon className="h-3.5 w-3.5 shrink-0 text-yellow-700" />
      ) : (
        <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", CATEGORY_STYLE[category].dot)} />
      )}
      {CATEGORY_LABEL[category]}
    </span>
  );
}
