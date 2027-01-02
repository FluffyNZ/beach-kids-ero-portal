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
  /** Include in the monthly staff update (0167), with its own staff-facing words. */
  staff_update?: boolean;
  staff_update_title?: string | null;
  staff_update_note?: string | null;
};

/** A row of centre_notes (migration 0073): a short internal note on one
 * date. Calendar-only — never used by Marketing, Home or notifications. */
export type CentreNote = {
  id: string;
  note_date: string; // YYYY-MM-DD, NZ calendar date
  body: string;
  created_at: string;
  updated_at: string;
  created_by: string | null;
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
  editable: "centre_event" | "staff_leave" | "centre_note" | null;
  centreEvent?: CentreEvent;
  centreNote?: CentreNote;
  leave?: StaffLeave;
  /** Set for upcoming public-facing centre events. */
  marketingIdeaKey?: string | null;
};
