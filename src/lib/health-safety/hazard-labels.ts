// Client-safe wording for hazard entries, shared by Home and every Health &
// Safety page so one entry is described the same way everywhere.
//
// Each hazard entry (hazard_log_entries row) is one recorded observation.
// The dates it carries mean different things:
//   - the check week: the room check (hazard_checks.week_start_date) the
//     entry was recorded against — for a paper chart typed in later, that's
//     the week on the chart, not when anyone found or entered it;
//   - logged: the day the entry was saved in Earlydesk (created_at);
//   - found: the day the hazard was found (found_on) — only recorded for
//     entries made since migration 0070, so "Found" and "Open since" are
//     only used when it's there.
// Entries are never combined because their wording is similar: nothing in
// the data links one entry to another, so each stays its own row.

import { nzDateOf, shortDay } from "./dates";

export type HazardDateFacts = {
  weekStart: string | null;
  foundOn: string | null;
  createdAt: string | null;
};

/** The centre's date an entry was saved in Earlydesk. */
export function loggedOn(h: HazardDateFacts): string | null {
  return h.createdAt ? nzDateOf(h.createdAt) : null;
}

/** ["Found: 3 Dec", "Logged: 4 Dec"] or ["Check week: 19 Jan", "Logged: 15 Sep"]. */
export function hazardDateParts(h: HazardDateFacts, today: string): string[] {
  const logged = loggedOn(h);
  if (h.foundOn) {
    return [`Found: ${shortDay(h.foundOn, today)}`, ...(logged && logged !== h.foundOn ? [`Logged: ${shortDay(logged, today)}`] : [])];
  }
  return [...(h.weekStart ? [`Check week: ${shortDay(h.weekStart, today)}`] : []), ...(logged ? [`Logged: ${shortDay(logged, today)}`] : [])];
}

export function hazardDateLabel(h: HazardDateFacts, today: string): string {
  return hazardDateParts(h, today).join(" · ");
}

/** "Open since 3 Dec" — only when the entry records the day it was found. */
export function openSinceLabel(h: HazardDateFacts & { resolved: boolean }, today: string): string | null {
  return !h.resolved && h.foundOn ? `Open since ${shortDay(h.foundOn, today)}` : null;
}

function range(one: string, many: string, dates: string[], today: string): string | null {
  const sorted = Array.from(new Set(dates)).sort();
  if (sorted.length === 0) return null;
  const first = shortDay(sorted[0], today);
  return sorted.length === 1 ? `${one}: ${first}` : `${many}: ${first} – ${shortDay(sorted[sorted.length - 1], today)}`;
}

/** The same date wording for several entries at once (Home's summary row):
 * "Check week: 19 Jan · Logged: 15 Sep – 1 Oct". */
export function hazardDateSummary(list: HazardDateFacts[], today: string): string {
  const checkWeeks = list.filter((h) => !h.foundOn && h.weekStart).map((h) => h.weekStart as string);
  const found = list.filter((h) => h.foundOn).map((h) => h.foundOn as string);
  const logged = list.map(loggedOn).filter((d): d is string => Boolean(d));
  return [range("Check week", "Check weeks", checkWeeks, today), range("Found", "Found", found, today), range("Logged", "Logged", logged, today)]
    .filter(Boolean)
    .join(" · ");
}

// A word saying the hazard was dealt with, in an entry that's still open.
// Only ever a prompt for a manager to check — the recorded status is left
// exactly as it is.
const DONE_WORD = /\b(removed|fixed|repaired|replaced|resolved|sorted|cleared|taken away)\b/i;
const NOT_YET = /\b(not|needs?|need to|to be|should|must|awaiting|waiting|will|yet|pending|requires?|still)\b/i;

/** The word to quote ("removed") when an open entry's wording says it was
 * dealt with, otherwise null. "Needs to be removed" doesn't count. */
export function statusReviewWord(h: { description: string; resolved: boolean }): string | null {
  if (h.resolved) return null;
  const match = DONE_WORD.exec(h.description);
  if (!match) return null;
  const clause = h.description.slice(0, match.index).split(/[.;,:–—]|\s-\s/).pop() ?? "";
  return NOT_YET.test(clause) ? null : match[1].toLowerCase();
}

export function statusReviewText(word: string): string {
  return `Says “${word}” but still open — manager to review`;
}
