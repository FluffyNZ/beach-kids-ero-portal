// Holiday fees (p209): a centre-wide pause on weekly fees, and "No fees this
// week" for chosen children. Pure and client-safe: the calculation, the
// screens and the invoice documents all read the same answers from here.
//
// A pause covers whole billing weeks from its first Monday. It stays open
// until someone switches fees back on and names the first Monday to charge
// again. The weeks in between are kept as no-charge for good: nothing is
// ever billed for them later.

import { addDays } from "@/lib/utils";

export type FeePause = {
  id: string;
  /** The first Monday not charged. */
  starts_on: string;
  /** The first Monday charged again; null while fees are still paused. */
  resumes_on: string | null;
  /** Shown to families, e.g. "Christmas holidays". */
  reason: string;
  /** Staff only. Never shown to families. */
  internal_note?: string | null;
  mention_on_next_invoice: boolean;
  created_at?: string;
  created_by_name?: string | null;
  resumed_at?: string | null;
};

/** Why a child isn't charged this week: the whole centre is paused, or this child's week is waived. */
export type NoCharge = { kind: "pause" | "waiver"; /** Family-facing; null when none was recorded. */ reason: string | null; /** The fee not charged (before WINZ). */ amount: number };

/** The reasons offered for a no-fee week. "Other" lets a short reason be typed. */
export const NO_FEE_REASONS = ["Holiday", "Christmas holidays", "Centre closure", "Fee waived"] as const;
export const NO_FEE_REASON_MAX = 80;
export const NO_FEE_NOTE_MAX = 500;

export const isMondayDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).getUTCDay() === 1;

export function pauseRowToPause(r: any): FeePause {
  return {
    id: r.id,
    starts_on: String(r.starts_on).slice(0, 10),
    resumes_on: r.resumes_on ? String(r.resumes_on).slice(0, 10) : null,
    reason: r.reason,
    internal_note: r.internal_note ?? null,
    mention_on_next_invoice: r.mention_on_next_invoice !== false,
    created_at: r.created_at,
    resumed_at: r.resumed_at ?? null,
  };
}

/** A pause that covers no weeks (resumed from its own first Monday). */
export const isEmptyPause = (p: FeePause) => p.resumes_on !== null && p.resumes_on <= p.starts_on;

/** The pause that covers this billing week (a Monday), if any. */
export function pauseCovering(pauses: FeePause[], week: string): FeePause | null {
  return pauses.find((p) => p.starts_on <= week && (p.resumes_on === null || week < p.resumes_on)) ?? null;
}

/** The pause still running with no end set. */
export function openPause(pauses: FeePause[]): FeePause | null {
  return pauses.find((p) => p.resumes_on === null) ?? null;
}

/** The pause to show a banner for: the open one, or one whose last free week hasn't finished yet. */
export function currentPause(pauses: FeePause[], thisWeek: string): FeePause | null {
  return openPause(pauses) ?? pauses.find((p) => !isEmptyPause(p) && p.starts_on <= addDays(thisWeek, 7) && p.resumes_on !== null && p.resumes_on > thisWeek) ?? null;
}

/** The Mondays a pause covers, up to and including `through`. */
export function pausedWeeks(p: FeePause, through: string): string[] {
  const out: string[] = [];
  for (let w = p.starts_on; w <= through && (p.resumes_on === null || w < p.resumes_on) && out.length < 120; w = addDays(w, 7)) out.push(w);
  return out;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "21 Dec 2026" */
export function pauseDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "Fees paused from 21 Dec 2026 · Christmas holidays" (and "until 11 Jan 2027" once that's set). */
export function pauseLabel(p: FeePause): string {
  return `Fees paused from ${pauseDate(p.starts_on)}${p.resumes_on ? ` until ${pauseDate(p.resumes_on)}` : ""} · ${p.reason}`;
}

/** What a family reads beside a child who isn't charged: "Christmas holidays · No charge". */
export function noChargeText(nc: Pick<NoCharge, "reason">): string {
  return `${nc.reason?.trim() || "Fee waived"} · No charge`;
}

/** Why an invoice for this week can't be made, changed, approved or sent (for messages). */
export function pausedMessage(p: FeePause, week?: string): string {
  return `Weekly fees are paused from ${pauseDate(p.starts_on)}${p.resumes_on ? ` until ${pauseDate(p.resumes_on)}` : ""} (${p.reason})${week ? `, so nothing is charged for the week of ${pauseDate(week)}` : ""}.`;
}
export const PAUSE_UNKNOWN = "Earlydesk couldn't check whether fees are paused, so nothing was changed. Try again in a moment.";

/** Database refusals, in plain words. */
export function holidayFeeError(message: string | undefined | null): string | null {
  const m = message ?? "";
  if (/fees_paused/.test(m)) return "Weekly fees are paused for that week, so its invoices can't be created, changed, approved or sent.";
  if (/fee_waiver_not_applied/.test(m)) return "A child on this draft has no fees this week, but the draft still charges them. Recalculate the draft first.";
  if (/fee_pause_overlap/.test(m)) return m.replace(/^.*fee_pause_overlap:\s*/, "").replace(/^\w/, (c) => c.toUpperCase()) + ".";
  if (/fee_pause_resumed/.test(m)) return "Fees were already switched back on. Refresh the page.";
  if (/fee_pause_invalid|fee_clear_invalid|no_fee_invalid/.test(m)) return m.replace(/^.*(fee_pause_invalid|fee_clear_invalid|no_fee_invalid):\s*/, "").replace(/^\w/, (c) => c.toUpperCase()) + ".";
  if (/not_allowed/.test(m)) return "Only an admin login can do this.";
  if (/fee_pause_start|fee_pause_resume|fee_drafts_clear|fee_no_charge|fee_pauses/.test(m) && /does not exist|schema cache|Could not find/i.test(m)) return "This needs the 0160 database update (holiday fees) first.";
  return null;
}

// ---------------------------------------------------------------------------
// What a family reads on an invoice. Only ever the family-facing reason:
// staff notes and the older private waiver reason are never passed in here.
// ---------------------------------------------------------------------------

type WaivableLine = { child_name: string; fee_total: number; winz_payment?: number; parent_pays: number; fee_detail?: { waived?: { amount: number; reason?: string | null; kind?: string } | null } | null };

export type WaivedView = { /** "Christmas holidays" */ reason: string; /** "Christmas holidays · No charge" */ text: string; /** The usual fee that wasn't charged. */ usual: number };

/** The no-charge wording for an invoice line, or null when the line is charged as usual
 * (including a line whose fee was put back by hand after the week was made free). */
export function waivedView(li: Pick<WaivableLine, "fee_total" | "fee_detail">): WaivedView | null {
  const w = li.fee_detail?.waived;
  if (!w || Math.round(Number(li.fee_total) * 100) !== 0) return null;
  const reason = (w.reason ?? "").trim() || "Fee waived";
  return { reason, text: `${reason} · No charge`, usual: Math.round((Number(w.amount) || 0) * 100) / 100 };
}

export type WeekFeeRow = { child: string; label: string; /** Set on a no-charge line. */ usual: number | null; waived: number | null; amount: number };

/** One row per child for "This week's fees" when someone on the invoice isn't charged. Empty when every line is an ordinary charge. */
export function weekFeeRows(lines: WaivableLine[]): WeekFeeRow[] {
  if (!lines.some((l) => waivedView(l))) return [];
  return lines.map((l) => {
    const w = waivedView(l);
    if (w) return { child: l.child_name, label: w.text, usual: w.usual, waived: w.usual, amount: 0 };
    return { child: l.child_name, label: (Number(l.winz_payment) || 0) > 0 ? "Usual weekly fee, after WINZ" : "Usual weekly fee", usual: null, waived: null, amount: Math.round(Number(l.parent_pays) * 100) / 100 };
  });
}

export type NoFeeWeekNote = { week: string; reason: string };

/** "No fees were charged for the weeks of 21 Dec 2026 and 28 Dec 2026 (Christmas holidays)." */
export function noFeeWeeksSentence(weeks: NoFeeWeekNote[]): string {
  if (!weeks.length) return "";
  const list = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
  const sorted = [...weeks].sort((a, b) => a.week.localeCompare(b.week));
  const reasons = Array.from(new Set(sorted.map((w) => w.reason.trim() || "Fee waived")));
  if (reasons.length === 1) return `No fees were charged for the week${sorted.length === 1 ? "" : "s"} of ${list(sorted.map((w) => pauseDate(w.week)))} (${reasons[0]}).`;
  return `No fees were charged for the week${sorted.length === 1 ? "" : "s"} of ${list(sorted.map((w) => `${pauseDate(w.week)} (${w.reason.trim() || "Fee waived"})`))}.`;
}
