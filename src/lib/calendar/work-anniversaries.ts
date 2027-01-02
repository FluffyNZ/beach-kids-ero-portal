import { anniversariesIn } from "@/lib/calendar/dates";
import type { CalendarItem } from "@/lib/calendar/types";
import { possessiveName } from "@/lib/name-format";
import { tenureText } from "@/lib/staff-profile/employment";
import type { StaffMember } from "@/lib/types";

type Employment = Pick<StaffMember, "id" | "full_name" | "status" | "start_date" | "end_date">;

/** Compute these from the current profiles each time the Calendar opens.
 * Only completed years of service count, including the last day employed. */
export function staffWorkAnniversaries(staff: Employment[], start: string, endExclusive: string): CalendarItem[] {
  const items: CalendarItem[] = [];
  for (const s of staff) {
    if (s.status !== "active" || !s.start_date) continue;
    for (const date of anniversariesIn(s.start_date, start, endExclusive)) {
      if (date <= s.start_date || (s.end_date && date > s.end_date)) continue;
      items.push({
        key: `wa:${s.id}:${date}`,
        category: "work_anniversary",
        title: `${possessiveName(s.full_name)} work anniversary`,
        startDate: date,
        endDate: date,
        allDay: true,
        startTime: null,
        endTime: null,
        location: null,
        notes: null,
        detail: tenureText(s.start_date, date, s.end_date),
        source: "Staff profile (start date)",
        sourceHref: `/staff/${s.id}?tab=employment`,
        sourceLinkLabel: "Open employment details",
        editable: null,
        marketingIdeaKey: null,
      });
    }
  }
  return items;
}
