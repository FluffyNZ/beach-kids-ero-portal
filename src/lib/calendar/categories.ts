// Calendar categories, their filter groups and their (subtle) colours.
// Colour is never the only signal: every chip, agenda row and detail panel
// also shows the category's name.

export type CalendarCategory =
  | "centre_event"
  | "closure"
  | "reduced_hours"
  | "excursion"
  | "meeting"
  | "other"
  | "public_holiday"
  | "staff_leave"
  | "birthday"
  | "work_anniversary"
  | "child_dates"
  | "child_away"
  | "rooms_combined"
  | "review"
  | "settling_visit"
  | "staff_training"
  | "note";

/** Categories a person can choose for a centre event (centre_events.category). */
export type CentreEventCategory = "event" | "closure" | "reduced_hours" | "excursion" | "meeting" | "other";

export const CENTRE_EVENT_CATEGORIES: { value: CentreEventCategory; label: string; hint: string }[] = [
  { value: "event", label: "Centre event", hint: "Something happening at the centre, e.g. a family morning or celebration." },
  { value: "closure", label: "Centre closure", hint: "A confirmed day or period when Beach Kids is closed or open shorter hours." },
  {
    value: "reduced_hours",
    label: "Reduced hours",
    hint: "Days the centre is open shorter hours, e.g. 8:30am–2:30pm over the holidays. The hours apply to every day selected; fees and Sunblock charts use them.",
  },
  { value: "excursion", label: "Excursion", hint: "An outing with tamariki away from the centre." },
  { value: "meeting", label: "Staff meeting or training", hint: "Staff-only. Never suggested for social posts." },
  { value: "other", label: "Other", hint: "Anything else. Staff-only — never suggested for social posts." },
];

export function categoryOfCentreEvent(c: CentreEventCategory): CalendarCategory {
  return c === "event" ? "centre_event" : c;
}

export const CATEGORY_LABEL: Record<CalendarCategory, string> = {
  centre_event: "Centre event",
  closure: "Centre closure",
  reduced_hours: "Reduced hours",
  excursion: "Excursion",
  meeting: "Staff meeting",
  other: "Other",
  public_holiday: "Public holiday",
  staff_leave: "Staff leave",
  birthday: "Birthday",
  work_anniversary: "Work anniversary",
  child_dates: "Starting / leaving",
  child_away: "Child away",
  rooms_combined: "Combined rooms",
  review: "Review or renewal",
  settling_visit: "Settling visit",
  staff_training: "Staff training",
  note: "Note",
};

/** Filter chips — a few categories share one chip. */
export type FilterGroup = "events" | "notes" | "closures" | "meetings" | "holidays" | "leave" | "birthdays" | "anniversaries" | "children" | "settling" | "training" | "away" | "rooms" | "reviews";

export const FILTER_GROUPS: { key: FilterGroup; label: string; categories: CalendarCategory[] }[] = [
  { key: "events", label: "Centre events", categories: ["centre_event", "excursion", "other"] },
  { key: "notes", label: "Notes", categories: ["note"] },
  { key: "closures", label: "Closures & hours", categories: ["closure", "reduced_hours"] },
  { key: "holidays", label: "Public holidays", categories: ["public_holiday"] },
  { key: "meetings", label: "Staff meetings", categories: ["meeting"] },
  { key: "leave", label: "Staff leave", categories: ["staff_leave"] },
  { key: "birthdays", label: "Birthdays", categories: ["birthday"] },
  { key: "anniversaries", label: "Work anniversaries", categories: ["work_anniversary"] },
  { key: "children", label: "Starting / leaving", categories: ["child_dates"] },
  { key: "settling", label: "Settling visits", categories: ["settling_visit"] },
  { key: "training", label: "Staff training", categories: ["staff_training"] },
  { key: "away", label: "Children away", categories: ["child_away"] },
  { key: "rooms", label: "Combined rooms", categories: ["rooms_combined"] },
  { key: "reviews", label: "Reviews & renewals", categories: ["review"] },
];

export function groupOf(category: CalendarCategory): FilterGroup {
  return FILTER_GROUPS.find((g) => g.categories.includes(category))!.key;
}

/** Tailwind classes: a pale fill, a coloured edge and a matching dot.
 * Public holidays use a dashed outline so they read as reference dates,
 * never as something the centre has confirmed. */
export const CATEGORY_STYLE: Record<CalendarCategory, { chip: string; dot: string }> = {
  centre_event: { chip: "bg-lilac-100 border-l-lilac-600", dot: "bg-lilac-600" },
  closure: { chip: "bg-rose-100 border-l-rose-600", dot: "bg-rose-600" },
  reduced_hours: { chip: "bg-rose-50 border-l-rose-400", dot: "bg-rose-400" },
  excursion: { chip: "bg-sky-100 border-l-sky-600", dot: "bg-sky-600" },
  meeting: { chip: "bg-slate-100 border-l-slate-500", dot: "bg-slate-500" },
  other: { chip: "bg-stone-100 border-l-stone-500", dot: "bg-stone-500" },
  public_holiday: { chip: "bg-white border-l-amber-500 outline-dashed outline-1 -outline-offset-1 outline-amber-400", dot: "bg-amber-500" },
  staff_leave: { chip: "bg-teal-50 border-l-teal-600", dot: "bg-teal-600" },
  birthday: { chip: "bg-orange-50 border-l-orange-400", dot: "bg-orange-400" },
  work_anniversary: { chip: "bg-lilac-50 border-l-lilac-600", dot: "bg-lilac-600" },
  child_dates: { chip: "bg-indigo-50 border-l-indigo-500", dot: "bg-indigo-500" },
  child_away: { chip: "bg-cyan-50 border-l-cyan-600", dot: "bg-cyan-600" },
  rooms_combined: { chip: "bg-violet-50 border-l-violet-500", dot: "bg-violet-500" },
  review: { chip: "bg-lime-50 border-l-lime-700", dot: "bg-lime-700" },
  settling_visit: { chip: "bg-emerald-50 border-l-emerald-600", dot: "bg-emerald-600" },
  staff_training: { chip: "bg-fuchsia-50 border-l-fuchsia-600", dot: "bg-fuchsia-600" },
  // Notes also carry a note icon everywhere they appear.
  note: { chip: "bg-yellow-50 border-l-yellow-500", dot: "bg-yellow-500" },
};

/** Centre-event categories that may be suggested as public social posts.
 * Meetings and "other" are staff-only; excursions are left out so
 * children's whereabouts aren't announced in advance. */
export const PUBLIC_SUGGESTION_CATEGORIES: CentreEventCategory[] = ["event", "closure"];
