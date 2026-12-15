// When a step change applies (stage 4). Pure and client-safe.
//
// Ministry of Education: a certificated teacher progresses one step when
// they have BOTH completed 2,080 hours of work AND been assessed as meeting
// the Teaching Council standards. So they become eligible on the later of
// the two dates, not at the end of a pay period.
//
// Smartly gives weekly totals, so the day the hours were completed is only
// known to be within the pay period they were reached in (its 7 days). If
// the standards were met after that pay period, the standards date decides
// it. Otherwise the person records the day the hours were completed, with
// the record it comes from, rather than Earlydesk guessing.

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const isDate = (v: string | null | undefined): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

export type Eligibility = {
  /** The first and last day of the pay period the hours were reached in. */
  hoursWindow: { from: string; to: string };
  /** True when the day the hours were completed has to be entered. */
  needsHoursDate: boolean;
  /** The date they became eligible (both conditions met), or null if not known yet. */
  eligibleFrom: string | null;
  problems: string[];
};

export function stepEligibility(input: { reachedPeriodEnd: string; standardsOn: string | null; hoursCompletedOn: string | null; today: string }): Eligibility {
  const window = { from: addDays(input.reachedPeriodEnd, -6), to: input.reachedPeriodEnd };
  const problems: string[] = [];
  if (!isDate(input.standardsOn)) {
    problems.push("Enter the date they were assessed as meeting the Teaching Council standards.");
    return { hoursWindow: window, needsHoursDate: false, eligibleFrom: null, problems };
  }
  if (input.standardsOn > input.today) problems.push("The standards date can't be in the future.");
  const standardsLater = input.standardsOn > window.to;
  let hours: string | null = null;
  if (input.hoursCompletedOn) {
    if (!isDate(input.hoursCompletedOn)) problems.push("The date the hours were completed isn't a valid date.");
    else if (input.hoursCompletedOn < window.from || input.hoursCompletedOn > window.to) problems.push(`The hours were completed in the pay period ${window.from} to ${window.to}, so the date has to be in it.`);
    else hours = input.hoursCompletedOn;
  }
  const needsHoursDate = !standardsLater;
  if (needsHoursDate && !hours && !problems.length) problems.push(`Enter the day in the pay period ${window.from} to ${window.to} the 2,080 hours were completed, from the timesheet or roster.`);
  const eligibleFrom = problems.length ? null : standardsLater ? input.standardsOn : hours! > input.standardsOn ? hours : input.standardsOn;
  return { hoursWindow: window, needsHoursDate, eligibleFrom, problems };
}
