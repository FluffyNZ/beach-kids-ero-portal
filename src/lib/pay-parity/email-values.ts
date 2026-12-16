// Pay parity emails (stage 4): the figures each email is filled in with,
// and whether they can be relied on. Pure and client-safe. The numbers come
// only from the teacher's approved starting figure, imported Smartly pay
// history and recorded step changes; never from a pay rate or an example.
import type { Progress } from "./progress";

export const PAY_PARITY_KINDS = ["pay_parity_progress", "pay_parity_step"] as const;
export type PayParityEmailKind = (typeof PAY_PARITY_KINDS)[number];
export const isPayParityKind = (k: unknown): k is PayParityEmailKind => typeof k === "string" && (PAY_PARITY_KINDS as readonly string[]).includes(k);

/** The figures an email was prepared or approved with. Compared before it
 * goes: if any differ, the email is held for review. */
export type ProgressFigures = { kind: "progress"; step: number; nextStep: number; counted: number; remaining: number; dataThrough: string; estimateWeeks: number | null };
export type StepFigures = { kind: "step"; stepChangeId: string; oldStep: number; newStep: number; effectiveFrom: string };
export type PayParityFigures = ProgressFigures | StepFigures;

/** The same figures, whatever order their fields are in. (The database
 * stores the approved figures as JSON and hands them back with the fields
 * in its own order, so a plain text comparison would always differ.) */
const canonical = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(canonical) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, canonical((v as Record<string, unknown>)[k])])) : v;
export const sameFigures = (a: PayParityFigures | null | undefined, b: PayParityFigures | null | undefined) => Boolean(a && b) && JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function longDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
/** 1,996 · 84 · 83.75 — decimals only when there are any. */
export const hoursText = (n: number) => n.toLocaleString("en-NZ", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
/** "a week", "four weeks", "14 weeks". */
export function weeksText(weeks: number): string {
  if (weeks <= 1) return "a week";
  return `${weeks <= 12 ? WORDS[weeks] : weeks} weeks`;
}
export const firstName = (full: string) => full.trim().split(/\s+/)[0] ?? full;

export const STALE_DAYS = 21;
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

export type ProgressInput = {
  name: string;
  active: boolean;
  tracked: boolean;
  hasDraft: boolean;
  progress: Progress | null;
  /** The starting figure's date (used when no pay history is newer). */
  asAt: string | null;
  hoursPerStep: number;
  today: string;
};

export type Readiness = { ok: true } | { ok: false; reason: string };

/** Whether a progress email would tell the truth. Anything doubtful means
 * "Check records" on Home instead of an email. */
export function progressReadiness(t: ProgressInput): Readiness {
  const p = t.progress;
  if (!t.tracked || !t.active) return { ok: false, reason: "Not a tracked, active teacher." };
  if (!p) return { ok: false, reason: "There's no approved starting figure yet." };
  if (t.hasDraft) return { ok: false, reason: "A new starting figure is waiting for approval." };
  if (p.atMax) return { ok: false, reason: "They're at the top step for their qualification group." };
  if (p.hoursReached) return { ok: false, reason: "They've reached the hours: review the step instead." };
  if (p.pastTwoSteps) return { ok: false, reason: "The hours look like more than one step. Check the starting figure." };
  const through = p.lastPeriodEnd && t.asAt && p.lastPeriodEnd > t.asAt ? p.lastPeriodEnd : t.asAt;
  if (!through || days(through, t.today) > STALE_DAYS) return { ok: false, reason: "Their Smartly pay history is out of date. Import the latest report first." };
  if (p.remaining === null || p.remaining <= 0) return { ok: false, reason: "The hours remaining couldn't be worked out." };
  return { ok: true };
}

export function progressFigures(t: ProgressInput): ProgressFigures | null {
  const p = t.progress;
  if (!p || p.remaining === null) return null;
  const through = p.lastPeriodEnd && t.asAt && p.lastPeriodEnd > t.asAt ? p.lastPeriodEnd : t.asAt ?? p.lastPeriodEnd ?? t.today;
  return { kind: "progress", step: p.step, nextStep: p.step + 1, counted: p.total, remaining: p.remaining, dataThrough: through, estimateWeeks: p.estimate?.weeks ?? null };
}

export function progressValues(t: ProgressInput, f: ProgressFigures, hoursPerStep: number): Record<string, string | null> {
  const pct = Math.max(0, Math.min(99, Math.floor((f.counted / hoursPerStep) * 100)));
  return {
    preferred_name: firstName(t.name),
    current_step: String(f.step),
    next_step: String(f.nextStep),
    qualifying_hours: hoursText(f.counted),
    required_hours: hoursText(hoursPerStep),
    hours_remaining: hoursText(f.remaining),
    progress_percent: String(pct),
    as_at_date: longDate(f.dataThrough),
    // Left out of the email (its paragraph too) when there's no reliable estimate.
    estimated_weeks: f.estimateWeeks !== null && f.estimateWeeks > 0 ? weeksText(f.estimateWeeks) : null,
  };
}

export function stepValues(name: string, f: StepFigures): Record<string, string | null> {
  return { preferred_name: firstName(name), old_step: String(f.oldStep), new_step: String(f.newStep), effective_date: longDate(f.effectiveFrom) };
}

/** Sample values for Preview and test sends of the templates themselves. Fictional. */
export const PAY_PARITY_SAMPLE_VALUES: Record<string, string> = {
  preferred_name: "Sample Teacher",
  current_step: "4",
  next_step: "5",
  qualifying_hours: "1,996",
  required_hours: "2,080",
  hours_remaining: "84",
  progress_percent: "95",
  as_at_date: "13 December 2026",
  estimated_weeks: "four weeks",
  old_step: "4",
  new_step: "5",
  effective_date: "11 January 2027",
  sender_name: "Sample Sender",
  sender_role: "Centre manager",
  centre_name: "Sample Centre",
};
