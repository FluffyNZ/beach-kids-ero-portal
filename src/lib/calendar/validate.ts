import { CENTRE_EVENT_CATEGORIES, type CentreEventCategory } from "@/lib/calendar/categories";
import { isValidDate } from "@/lib/calendar/dates";

// One set of rules for the event form, used in the browser (instant
// feedback) and again on the server before anything is saved. They match
// the checks on the centre_events table (migration 0067).

export type CentreEventInput = {
  title: string;
  category: CentreEventCategory;
  startDate: string;
  endDate: string;
  allDay: boolean;
  startTime: string | null; // "HH:MM"
  endTime: string | null;
  location: string | null;
  notes: string | null;
  /** The monthly staff update (0167). Left out entirely when it isn't set. */
  staffUpdate?: { title: string; note: string } | null;
};

/** "Other" can hold anything, so it never goes in the staff update. The database refuses it too. */
export const staffUpdateAllowed = (c: CentreEventCategory) => c !== "other";

export type FieldErrors = Partial<Record<"title" | "category" | "startDate" | "endDate" | "startTime" | "endTime" | "location" | "notes" | "staffUpdate", string>>;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function validateCentreEvent(input: CentreEventInput): FieldErrors {
  const e: FieldErrors = {};
  const title = input.title.trim();
  if (!title) e.title = "Give the event a title.";
  else if (title.length > 120) e.title = "Keep the title to 120 characters or fewer.";
  if (!CENTRE_EVENT_CATEGORIES.some((c) => c.value === input.category)) e.category = "Choose a category.";
  if (!isValidDate(input.startDate)) e.startDate = "Choose a date.";
  if (!isValidDate(input.endDate)) e.endDate = "Choose an end date.";
  else if (isValidDate(input.startDate) && input.endDate < input.startDate) e.endDate = "The end date can't be before the start date.";
  if (input.category === "reduced_hours") {
    // Opening hours that apply to every day in the range.
    if (input.allDay || !input.startTime || !TIME.test(input.startTime)) e.startTime = "Enter the opening time.";
    if (!input.endTime || !TIME.test(input.endTime)) e.endTime = "Enter the closing time.";
    else if (input.startTime && TIME.test(input.startTime) && input.endTime <= input.startTime) e.endTime = "The closing time must be after the opening time.";
  } else if (!input.allDay) {
    if (!input.startTime || !TIME.test(input.startTime)) e.startTime = "Enter a start time, or tick All day.";
    if (input.endTime && !TIME.test(input.endTime)) e.endTime = "Enter a valid end time.";
    else if (input.endTime && input.startTime && input.startDate === input.endDate && input.endTime <= input.startTime) {
      e.endTime = "The end time must be after the start time.";
    }
  }
  if (input.staffUpdate) {
    if (!staffUpdateAllowed(input.category)) e.staffUpdate = "Events marked Other can't go in the staff update.";
    else if (input.staffUpdate.title.trim().length > 120) e.staffUpdate = "Keep the staff title to 120 characters or fewer.";
    else if (input.staffUpdate.note.trim().length > 400) e.staffUpdate = "Keep the staff note to 400 characters or fewer.";
  }
  if ((input.location ?? "").length > 200) e.location = "Keep the location to 200 characters or fewer.";
  if ((input.notes ?? "").length > 2000) e.notes = "Keep notes to 2,000 characters or fewer.";
  return e;
}

/** Longest note the Calendar accepts (the database allows a little more). */
export const NOTE_MAX_LENGTH = 300;
