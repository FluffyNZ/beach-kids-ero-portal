// Pay parity progress (0119). Pure and client-safe. A teacher's hours towards
// their next step = the approved starting figure (hours as at a date) plus
// hours from imported Smartly pay lines for pay periods ending after that
// date. Hours are hours paid plus leave hours as Smartly reported them —
// never pay divided by a rate. Anything before the starting date is already
// inside the starting figure, so it's never counted twice.
import { lineHours } from "./import-plan";

export type Balance = {
  step: number;
  onStepSince: string | null;
  hoursTowardsNext: number;
  asAt: string;
  countPartWeek: boolean;
};
export type HistoryRow = { periodEnd: string; hoursPaid: number | null; leaveHours: number | null };

export type Progress = {
  step: number;
  atMax: boolean;
  hoursAtStart: number;
  hoursSince: number;
  total: number;
  remaining: number | null;
  /** Hours reached for the next step; it still needs the standards confirmed. */
  hoursReached: boolean;
  /** The pay period in which the hours were reached. */
  reachedInPeriodEnding: string | null;
  /** Hours past the step's hours by the end of that pay period: they count towards the step after. */
  carryOver: number | null;
  /** Enough hours for more than one step — needs a look, steps go one at a time. */
  pastTwoSteps: boolean;
  lastPeriodEnd: string | null;
  /** The pay week that straddles the starting date (part before, part after). */
  partWeek: { periodEnd: string; hours: number; counted: boolean } | null;
  estimate: { weeklyHours: number; weeks: number; date: string } | null;
  notes: string[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

export function payParityProgress(balance: Balance, rows: HistoryRow[], opts: { hoursPerStep: number; maxStep: number; today: string }): Progress {
  const notes: string[] = [];
  const atMax = balance.step >= opts.maxStep;
  const sorted = rows.slice().sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
  const after = sorted.filter((r) => r.periodEnd > balance.asAt);

  // A weekly pay period ending within 6 days after the starting date includes days before it.
  let partWeek = null as Progress["partWeek"];
  const counted: HistoryRow[] = [];
  for (const r of after) {
    if (daysBetween(balance.asAt, r.periodEnd) < 7) {
      const hours = lineHours(r);
      partWeek = { periodEnd: r.periodEnd, hours: r2((partWeek?.hours ?? 0) + hours), counted: balance.countPartWeek };
      if (balance.countPartWeek) counted.push(r);
    } else counted.push(r);
  }
  if (partWeek) {
    notes.push(
      partWeek.counted
        ? `The pay week ending ${partWeek.periodEnd} starts before the starting date and is counted in full (${partWeek.hours} hours).`
        : `The pay week ending ${partWeek.periodEnd} starts before the starting date, so its ${partWeek.hours} hours aren't counted. Count it if the starting figure doesn't include any of that week.`,
    );
  }

  const hoursSince = r2(counted.reduce((s, r) => s + lineHours(r), 0));
  const total = r2(balance.hoursTowardsNext + hoursSince);
  let reachedInPeriodEnding: string | null = null;
  let carryOver: number | null = null;
  if (!atMax) {
    let run = balance.hoursTowardsNext;
    if (run >= opts.hoursPerStep) {
      reachedInPeriodEnding = balance.asAt;
      carryOver = r2(run - opts.hoursPerStep);
    } else
      for (let i = 0; i < counted.length; i++) {
        run += lineHours(counted[i]);
        if (run >= opts.hoursPerStep - 0.005) {
          // Every line for that same pay period belongs to it.
          const end = counted[i].periodEnd;
          for (let j = i + 1; j < counted.length && counted[j].periodEnd === end; j++) run += lineHours(counted[j]);
          reachedInPeriodEnding = end;
          carryOver = r2(Math.max(0, run - opts.hoursPerStep));
          break;
        }
      }
  }
  const hoursReached = !atMax && total >= opts.hoursPerStep - 0.005;
  const pastTwoSteps = !atMax && total >= opts.hoursPerStep * 2;
  if (pastTwoSteps) notes.push("These hours are enough for more than one step. Steps go up one at a time, each with the standards confirmed — check the starting figure.");

  const lastPeriodEnd = sorted.length ? sorted[sorted.length - 1].periodEnd : null;
  const latest = lastPeriodEnd && lastPeriodEnd > balance.asAt ? lastPeriodEnd : balance.asAt;
  if (daysBetween(latest, opts.today) > 21) notes.push(`No pay history after ${latest}. Import the latest Smartly report to bring this up to date.`);

  let estimate: Progress["estimate"] = null;
  if (!atMax && !hoursReached) {
    const recent = counted.slice(-12);
    if (recent.length >= 4) {
      const span = Math.max(1, Math.round(daysBetween(recent[0].periodEnd, recent[recent.length - 1].periodEnd) / 7) + 1);
      const weeklyHours = r2(recent.reduce((s, r) => s + lineHours(r), 0) / span);
      if (weeklyHours > 0) {
        const weeks = Math.ceil((opts.hoursPerStep - total) / weeklyHours);
        estimate = { weeklyHours, weeks, date: addDays(latest, weeks * 7) };
      }
    }
  }
  return {
    step: balance.step,
    atMax,
    hoursAtStart: r2(balance.hoursTowardsNext),
    hoursSince,
    total,
    remaining: atMax ? null : r2(Math.max(0, opts.hoursPerStep - total)),
    hoursReached,
    reachedInPeriodEnding: hoursReached ? reachedInPeriodEnding : null,
    carryOver: hoursReached ? carryOver : null,
    pastTwoSteps,
    lastPeriodEnd,
    partWeek,
    estimate,
    notes,
  };
}
