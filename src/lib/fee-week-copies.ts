// The one-off billing setup for the move to Earlydesk (Ethan, 13 Dec 2026).
//
// Earlydesk's first financial day is Monday 23 November 2026. The two
// weeks before the reference week are billed as IDENTICAL COPIES of the
// reference week (week of 7 December 2026): the same booked days and
// hours, 20 Hours ECE, rates, WINZ, discounts and totals, as Fees shows
// them for that week. Nothing is stored to do this: no attendance record,
// fee arrangement or 20 Hours ECE attestation is written or backdated, and
// every other week (including all current and future ones) is unaffected.
export const EARLYDESK_START = {
  /** Every family account owes $0 before this date. */
  startDate: "2026-11-23",
  /** The master reference week (a Monday). */
  referenceWeek: "2026-12-07",
  /** The weeks (Mondays) billed as copies of the reference week. */
  historicalWeeks: ["2026-11-23", "2026-11-30"],
} as const;

/** The week whose fees are used to bill `weekStart`: itself, except for the copied weeks. */
export function billedAsWeek(weekStart: string): string {
  return (EARLYDESK_START.historicalWeeks as readonly string[]).includes(weekStart) ? EARLYDESK_START.referenceWeek : weekStart;
}

/** The reference week if `weekStart` is one of the copied weeks, else null. */
export function copiedFromWeek(weekStart: string): string | null {
  const source = billedAsWeek(weekStart);
  return source === weekStart ? null : source;
}
