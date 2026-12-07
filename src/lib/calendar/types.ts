import type { CalendarCategory, CentreEventCategory } from "@/lib/calendar/categories";
import type { StaffLeave } from "@/lib/types";

/** A row of centre_events (migration 0067). */
export type CentreEvent = {
  id: string;
  title: string;
  category: CentreEventCategory;
  start_date: string;
  end_date: string;
  all_day: boolean;
  start_time: string | null; // "HH:MM:SS"
  end_time: string | null;
  location: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

/** One thing on the Calendar, from whichever record it really lives in.
 * Serialisable, so the page can hand the whole list to the client view. */
export type CalendarItem = {
  key: string;
  category: CalendarCategory;
  title: string;
  startDate: string; // YYYY-MM-DD, NZ calendar date
  endDate: string; // inclusive
  allDay: boolean;
  startTime: string | null; // "HH:MM"
  endTime: string | null;
  location: string | null;
  notes: string | null;
  /** Short extra line, e.g. "Annual leave · requested" or "Turns 4". */
  detail: string | null;
  /** Where the date is recorded — shown on every item. */
  source: string;
  sourceHref: string | null;
  sourceLinkLabel: string | null;
  /** What can be changed from the Calendar itself. */
  editable: "centre_event" | "staff_leave" | null;
  centreEvent?: CentreEvent;
  leave?: StaffLeave;
  /** Set for upcoming public-facing centre events. */
  marketingIdeaKey?: string | null;
};
