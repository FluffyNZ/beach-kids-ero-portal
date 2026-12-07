import { utcIsoToNzWallTime } from "@/lib/marketing/timezone";

// When scheduled posts actually go out.
//
// Publishing is done by the /api/cron/marketing-publish job (vercel.json),
// so it works with nobody's browser open. On Vercel's Hobby plan a cron job
// may run at most once a day, and Vercel only promises to start it some
// time within the scheduled hour. vercel.json currently runs it at
// "0 20 * * *" — 20:00–20:59 UTC, which is 9:00–9:59am in NZ summer time
// and 8:00–8:59am in winter.
//
// A post scheduled for 3pm therefore goes out in the next morning's run.
// Everything that shows a publish time uses this file so the app never
// promises a time it can't keep. If the project moves to Vercel Pro and
// the cron runs more often, update vercel.json AND these two constants.

export const PUBLISH_RUN_HOUR_UTC = 20;
export const PUBLISH_RUN_MINUTES_BETWEEN = 24 * 60; // once a day
export const PUBLISH_RUN_WINDOW_MINUTES = 60; // Vercel Hobby starts the job some time within the hour

const DAY_MS = 86400000;

/** Start of the first publishing run at or after `iso` (UTC ISO string). */
export function nextRunStart(iso: string): string {
  const t = new Date(iso).getTime();
  const d = new Date(t);
  let run = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), PUBLISH_RUN_HOUR_UTC, 0, 0);
  while (run < t) run += DAY_MS;
  return new Date(run).toISOString();
}

/** The window in which a post scheduled for `scheduledIso` will really be
 * published: the first run that starts at or after that time. */
export function expectedPublishWindow(scheduledIso: string): { startIso: string; endIso: string } {
  const start = nextRunStart(scheduledIso);
  return { startIso: start, endIso: new Date(new Date(start).getTime() + PUBLISH_RUN_WINDOW_MINUTES * 60000).toISOString() };
}

/** The NZ wall-clock time ("09:00" or "08:00") the morning run starts on a
 * given NZ date — used as the default time when planning a post. */
export function runStartNzTimeOn(nzDate: string): string {
  const [y, m, d] = nzDate.split("-").map(Number);
  // The NZ-morning run on date D starts at 20:00 UTC on the day before.
  const utc = new Date(Date.UTC(y, m - 1, d - 1, PUBLISH_RUN_HOUR_UTC, 0, 0)).toISOString();
  return utcIsoToNzWallTime(utc).time;
}

/** True when a scheduled post should have been picked up by a run that
 * has already finished — i.e. the publishing job didn't run or failed. */
export function runWasMissed(scheduledIso: string, nowMs: number): boolean {
  const { endIso } = expectedPublishWindow(scheduledIso);
  return nowMs > new Date(endIso).getTime() + 2 * 3600000;
}
