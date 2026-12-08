import { mondayOfDateString, nzTodayDateString } from "@/lib/utils";

// Shared by the Roster pages, Home and the booked sessions roll so a room
// and week chosen on one page arrive intact on the next. Weeks are always
// the Monday ("YYYY-MM-DD") of a New Zealand calendar week; rooms are the
// roster_rooms ids already used by ?room= on the booked sessions roll.
// No room in the URL means All rooms.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Monday of the current week in Pacific/Auckland — never the server's UTC
 * week, which is still the previous week until 1pm on a NZ Monday. */
export function nzThisWeek(): string {
  return mondayOfDateString(nzTodayDateString());
}

/** The Monday of the week named by a `?week=` value (any date in that week
 * works), or `fallback` (this NZ week unless a page says otherwise) when
 * it's missing or not a real date. */
export function weekFromParam(value: string | null | undefined, fallback: string = nzThisWeek()): string {
  if (!value || !DATE_RE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) return fallback;
  return mondayOfDateString(value);
}

/** `path?week=…&room=…` — room left out for All rooms. */
export function rosterHref(path: string, week: string, roomId?: string | null): string {
  const params = new URLSearchParams();
  params.set("week", week);
  if (roomId) params.set("room", roomId);
  return `${path}?${params.toString()}`;
}
