// Pay parity alerts (stage 3). Pure and client-safe. What an admin should
// know about: hours reached for a next step, a step coming up within the
// warning period, starting figures waiting for approval, a pay rate below
// the step minimum, and pay history that's out of date. Shown on Home (admin
// logins only) and at the top of Staff → Pay parity. Nothing is sent.
import type { Progress } from "./progress";

export const WARN_WEEKS = 6;
export const STALE_DAYS = 21;

export type AlertTeacher = {
  staffId: string;
  name: string;
  tracked: boolean;
  active: boolean;
  hasApproved: boolean;
  hasDraft: boolean;
  progress: Progress | null;
  /** Set when their pay rate is below the minimum for their current step. */
  rateBelow: { step: number; minimum: number; rate: number } | null;
};

export type PayParityAlert = {
  id: string;
  kind: "due" | "soon" | "drafts" | "rate" | "stale";
  title: string;
  context: string | null;
  when: string | null;
  urgency: "high" | "medium" | "low";
  href: string;
  sortKey: number;
};

const fmt = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
};
const hrs = (n: number) => n.toLocaleString("en-NZ", { maximumFractionDigits: 0 });
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const page = (staffId?: string) => (staffId ? `/staff/pay-parity?open=${staffId}` : "/staff/pay-parity");

export function payParityAlerts(input: { teachers: AlertTeacher[]; lastImportTo: string | null; today: string; warnWeeks?: number }): PayParityAlert[] {
  const warn = input.warnWeeks ?? WARN_WEEKS;
  const out: PayParityAlert[] = [];
  const live = input.teachers.filter((t) => t.tracked && t.active);

  for (const t of live) {
    const p = t.progress;
    if (!p || p.atMax) continue;
    if (p.hoursReached) {
      out.push({
        id: `pp-due-${t.staffId}`,
        kind: "due",
        title: `${t.name} has reached the hours for Step ${p.step + 1}`,
        context: "Confirm their Teaching Council standards assessment, then record the step",
        when: p.reachedInPeriodEnding ? `Reached in the pay period ending ${fmt(p.reachedInPeriodEnding)}` : "Reached",
        urgency: "high",
        href: page(t.staffId),
        sortKey: 0,
      });
    } else if (p.estimate && p.estimate.weeks <= warn) {
      out.push({
        id: `pp-soon-${t.staffId}`,
        kind: "soon",
        title: `${t.name} is about ${hrs(p.remaining ?? 0)} hours from Step ${p.step + 1}`,
        context: "An estimate from their recent weekly hours",
        when: `Around ${fmt(p.estimate.date)}`,
        urgency: p.estimate.weeks <= 2 ? "medium" : "low",
        href: page(t.staffId),
        sortKey: 10 + p.estimate.weeks,
      });
    }
  }

  for (const t of live) {
    if (!t.rateBelow) continue;
    out.push({
      id: `pp-rate-${t.staffId}`,
      kind: "rate",
      title: `${t.name}'s pay rate is below the Step ${t.rateBelow.step} minimum`,
      context: `$${t.rateBelow.rate.toFixed(2)} an hour; the minimum is $${t.rateBelow.minimum.toFixed(2)}. Check Smartly.`,
      when: null,
      urgency: "high",
      href: page(t.staffId),
      sortKey: 5,
    });
  }

  const waiting = live.filter((t) => t.hasDraft || !t.hasApproved);
  if (waiting.length) {
    out.push({
      id: "pp-drafts",
      kind: "drafts",
      title: waiting.length === 1 ? `${waiting[0].name}'s pay parity starting figure needs approving` : `${waiting.length} pay parity starting figures need approving`,
      context: waiting.length === 1 ? null : waiting.map((t) => t.name).join(", "),
      when: null,
      urgency: "low",
      href: page(waiting.length === 1 ? waiting[0].staffId : undefined),
      sortKey: 30,
    });
  }

  if (live.some((t) => t.hasApproved)) {
    const age = input.lastImportTo ? days(input.lastImportTo, input.today) : null;
    if (age === null || age > STALE_DAYS) {
      out.push({
        id: "pp-stale",
        kind: "stale",
        title: "Pay parity hours need the latest Smartly pay history",
        context: input.lastImportTo ? `Imported up to the pay period ending ${fmt(input.lastImportTo)}` : "No pay history imported yet",
        when: null,
        urgency: "medium",
        href: page(),
        sortKey: 20,
      });
    }
  }
  return out;
}
