// What to suggest for a month, worked out from records already in Earlydesk.
// Pure: the reading is done in prepare.ts.
import { getNzPublicHolidaysInRange } from "@/lib/nz-public-holidays";
import type { DayStatus } from "@/lib/day-status";
import { nzLocalToUtc } from "@/lib/nz-time";
import { addDays, weekdayKeyOfDateString } from "@/lib/utils";
import { addMonth, clock, monthName, weekday } from "./words";

export type Suggestion = { section: string; kind?: string; title: string; body: string; startsOn: string; endsOn?: string | null; observedOn?: string | null; sourceType: "holiday" | "event" | "occasion" | "outcome"; sourceId: string; sourceLabel: string; sourceHref?: string | null; why: string; sourceState: Record<string, unknown>; include?: boolean; order?: number };

/** The days these fall on by name. Everything else is always observed on its own day. */
const ACTUAL: Record<string, string> = { "New Year's Day": "01-01", "Day after New Year's Day": "01-02", "Waitangi Day": "02-06", "ANZAC Day": "04-25", "Christmas Day": "12-25", "Boxing Day": "12-26" };

/** The month, and the first 14 days of the next. */
export const windowFor = (month: string, sendDate: string | null) => ({ from: sendDate && sendDate > month ? sendDate : month, to: addDays(addMonth(month), 13) });

/** Public holidays, keeping the day itself apart from the day it's observed. Never says the centre is closed: only the calendar can. */
export function holidaySuggestions(month: string, sendDate: string | null, alreadyPlanned: string[] = []): Suggestion[] {
  const { from, to } = windowFor(month, sendDate);
  return getNzPublicHolidaysInRange(addDays(from, -5), addDays(to, 5))
    .map((h) => {
      const actual = ACTUAL[h.name] ? `${h.date.slice(0, 4)}-${ACTUAL[h.name]}` : h.date;
      return { name: h.name, actual, observed: h.date };
    })
    .filter((h) => (h.actual >= from && h.actual <= to) || (h.observed >= from && h.observed <= to))
    .filter((h) => !alreadyPlanned.some((t) => t.toLowerCase() === h.name.toLowerCase()))
    .map((h, i) => ({
      section: "date", kind: "holiday", title: h.name, body: "Check the centre calendar for confirmed holiday hours.", startsOn: h.actual, observedOn: h.observed !== h.actual ? h.observed : null,
      sourceType: "holiday" as const, sourceId: `${h.name}:${h.observed.slice(0, 4)}`, sourceLabel: "NZ public holidays", sourceHref: null, why: h.observed !== h.actual ? "Public holiday, observed on a different day" : "Public holiday", sourceState: { actual: h.actual, observed: h.observed }, order: i,
    }));
}

export type SendDay = { date: string | null; issue: string | null };

/** The first confirmed open working day in the first week, or a question for a person. Never a guess. */
export function suggestSendDay(month: string, sendTime: string, statuses: Record<string, DayStatus>, complete: boolean, now: Date): SendDay {
  const days = Array.from({ length: 7 }, (_, i) => addDays(month, i)).filter((d) => weekdayKeyOfDateString(d));
  const ahead = (d: string) => (nzLocalToUtc(d, sendTime)?.getTime() ?? 0) > now.getTime() + 2 * 60_000;
  if (!complete) return { date: null, issue: "The calendar couldn't be checked, so a send day hasn't been chosen. Choose one you know the centre is open." };
  const open = days.find((d) => statuses[d]?.kind === "open" && ahead(d));
  if (open) return { date: open, issue: null };
  const short = days.find((d) => statuses[d]?.kind === "reduced" && ahead(d));
  if (short) return { date: short, issue: `The centre has shorter hours on ${weekday(short)}${statuses[short]?.opens ? `, opening at ${clock(statuses[short].opens!)}` : ""}. Confirm this day or choose another.` };
  if (!days.some(ahead)) return { date: null, issue: `The first week of ${monthName(month)} has passed. Choose when to send this, or leave it for next month.` };
  return { date: null, issue: `The centre is closed for the first week of ${monthName(month)}. Choose a day when people are back.` };
}

/** Checks a day someone chose. Null when it's fine. */
export function sendDayIssue(date: string, statuses: Record<string, DayStatus>, complete: boolean): string | null {
  if (!weekdayKeyOfDateString(date)) return `${weekday(date)} is a weekend. Choose a working day.`;
  if (!complete) return "The calendar couldn't be checked for that day. Try again in a minute.";
  const s = statuses[date];
  if (s?.kind === "holiday" || s?.kind === "closed") return `The centre is closed on ${weekday(date)}${s.label ? ` (${s.label.replace(/\.$/, "")})` : ""}. Choose a day it's open.`;
  return null;
}

export const defaultTitle = (month: string) => `${monthName(month)} at Beach Kids`;
