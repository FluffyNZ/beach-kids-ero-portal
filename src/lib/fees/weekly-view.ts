// Weekly fees (p210): what each family account's row says for one billing
// week, worked out from figures the fee calculation and the invoices already
// hold. Nothing here changes an amount: it only decides which group a family
// is in, the one reason shown, and the one next action offered.
//
// Every family is in exactly one group, so the filter counts add up to All:
//   needs_review — a person has something to do before this family is billed
//   ready        — nothing in the way: ready to draft, approve or issue
//   issued       — the week's invoice has been issued
//   no_charge    — nothing to bill this week (paused, waived, fully subsidised)

import type { ChildWeeklyFee } from "@/lib/types";
import { childHref } from "@/lib/children/profile-links";

const DAY_NAME = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday" } as const;
const DAY_ABBR = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri" } as const;
type Day = keyof typeof DAY_NAME;
const round2 = (n: number) => Math.round(n * 100) / 100;
const differs = (a: number, b: number) => Math.abs(a - b) > 0.005;
const money = (n: number) => `$${n.toLocaleString("en-NZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export type WeeklyGroup = "needs_review" | "ready" | "issued" | "no_charge";
export type WeeklyStage = "none" | "draft" | "approved" | "scheduled" | "failed" | "issued" | "not_needed";
export const STAGE_LABEL: Record<WeeklyStage, string> = { none: "No draft", draft: "Draft", approved: "Approved", scheduled: "Scheduled", failed: "Not sent", issued: "Issued", not_needed: "None needed" };

/** One day of a child's week, in hours: what was booked, what isn't charged and why, what 20 Hours ECE covers, what the fee is worked out on. */
export type WeekDay = { day: Day; booked: number; noCharge: number; extra: number; ece: number; fee: number; why: string | null };

/** What the weekly list needs to know about this week's invoice (never void). */
export type WeekInvoice = {
  id: string;
  number: string;
  status: "draft" | "sent" | "paid";
  total: number;
  approved: boolean;
  scheduledFor: string | null;
  failed: string | null;
  holdReason: string | null;
  /** Issued: was an email sent with it? (null while a draft) */
  emailed: boolean | null;
  issuedOn: string | null;
  dueOn: string | null;
  paid: number;
  /** A line's fee was changed by hand after it was drafted. */
  manualEdit: boolean;
  lines: Array<{ childId: string | null; childName: string; feeTotal: number; winz: number; parentPays: number; calculated: number | null }>;
};

export type WeeklyInput = {
  key: string;
  billPayerId: string | null;
  familyName: string;
  email: string | null;
  children: ChildWeeklyFee[];
  feeTotal: number;
  winz: number;
  parentPays: number;
  /** The fees not charged this week (pause or no-fee weeks). */
  notCharged?: number;
  status: string;
  week?: WeekInvoice | null;
  /** Family credit not yet on an invoice. */
  credit?: number;
};

export type WeeklyAction = { label: string; href?: string; panel?: true; create?: true };
export type WeeklyRowView = {
  group: WeeklyGroup;
  stage: WeeklyStage;
  /** The family's share this week; null when it can't be stated (shown as a dash). */
  amount: number | null;
  /** The saved draft or issued amount, when the recalculated fee is different. */
  was: number | null;
  /** A short label under the amount: Estimate, On hold, Fully subsidised… */
  amountNote: string | null;
  reason: string;
  tone: "attention" | "ready" | "neutral" | "action";
  action: WeeklyAction;
  /** A plain draft with nothing in the way: counted in "drafts ready". */
  readyToApprove: boolean;
  /** No invoice yet and nothing in the way: can be drafted now. */
  readyToDraft: boolean;
  /** Per child: saved on the draft or invoice against recalculated now. */
  changes: Array<{ childId: string | null; childName: string; saved: number | null; now: number | null }>;
};

/** A child's hold, as the one thing to do about it. */
export function childHold(c: ChildWeeklyFee, week?: string | null): { reason: string; action: WeeklyAction } | null {
  // Each link opens the exact editor, for the week being reviewed, and knows its way back to that family.
  const back = week ? `/finances/fees?week=${week}` : "/finances/fees";
  const to = (tab: "bookings" | "fees", edit: "days" | "agreement" | "ece", anchor: string) => childHref(c.child_id, { tab, week, edit, anchor, back });
  const fee = to("fees", "agreement", "fee-settings");
  if (c.fee_status === "needs_checking") {
    const p = (c.fee_problems ?? []).join(" ");
    if (/could not be checked/i.test(p)) return { reason: /absences/i.test(p) ? "Absences couldn't be checked" : "Waivers couldn't be checked", action: { label: "Reload", href: "" } };
    if (/No booked sessions|No booked hours/i.test(p)) return { reason: "No booking times", action: { label: "Add times", href: to("bookings", "days", "bookings") } };
    if (/to be confirmed/i.test(p)) return { reason: "Booking times to confirm", action: { label: "Confirm times", href: to("bookings", "days", "bookings") } };
    if (/No fee agreement/i.test(p)) return { reason: "No fee agreement", action: { label: "Add agreement", href: fee } };
    return { reason: "Fee agreement to check", action: { label: "Check agreement", href: fee } };
  }
  if (c.fee_status === "estimate" && !c.no_charge) return { reason: "20 Hours ECE unverified", action: { label: "Check hours", href: to("fees", "ece", "fee-settings") } };
  if (c.review?.length) return { reason: "Closed all week · fixed fee", action: { label: "Review", panel: true } };
  return null;
}

/** Why a child's fee differs from the saved line, in a few words ("Friday · No charge"). */
function changeReason(c: ChildWeeklyFee | undefined): string {
  const notes = c?.day_notes ?? [];
  const first = notes.find((n) => n.kind === "absence_waive") ?? notes.find((n) => n.kind === "closed") ?? notes.find((n) => n.kind === "extra") ?? notes[0];
  if (!first) return c?.no_charge ? "No fees this week" : "Fee changed since draft";
  const what = first.kind === "absence_waive" ? "No charge" : first.kind === "closed" ? "Closed" : first.kind === "extra" ? "Extra hours" : first.kind === "absence_charge" ? "Absence charged" : "Hours changed";
  return `${DAY_NAME[first.day]} · ${what}`;
}

/** Saved lines against today's calculation, child by child (shown even when the family total is the same). */
export function childChanges(row: WeeklyInput): WeeklyRowView["changes"] {
  const inv = row.week;
  if (!inv) return [];
  const out: WeeklyRowView["changes"] = [];
  const seen = new Set<string>();
  for (const l of inv.lines) {
    const c = row.children.find((k) => k.child_id === l.childId);
    if (l.childId) seen.add(l.childId);
    out.push({ childId: l.childId, childName: l.childName, saved: l.parentPays, now: c ? (c.fee_status === "needs_checking" ? null : c.parent_pays) : 0 });
  }
  // A child with a fee now who isn't on the saved invoice at all.
  for (const c of row.children) if (!seen.has(c.child_id) && c.fee_status !== "needs_checking" && (c.parent_pays > 0 || c.fee_total > 0)) out.push({ childId: c.child_id, childName: c.full_name, saved: null, now: c.parent_pays });
  return out;
}

export function weeklyRow(row: WeeklyInput, today: string, week?: string | null): WeeklyRowView {
  const kids = row.children;
  const inv = row.week ?? null;
  const holds = kids.map((c) => ({ c, hold: childHold(c, week) })).filter((x) => x.hold) as Array<{ c: ChildWeeklyFee; hold: NonNullable<ReturnType<typeof childHold>> }>;
  const unknown = kids.some((c) => c.fee_status === "needs_checking");
  const estimate = kids.some((c) => c.fee_status === "estimate" && !c.no_charge);
  const changes = childChanges(row);
  const changed = changes.filter((c) => c.saved === null || c.now === null || differs(c.saved, c.now));
  const base = { was: null as number | null, amountNote: null as string | null, readyToApprove: false, readyToDraft: false, changes };
  const account = row.billPayerId ? `/finances/clients/${row.billPayerId}` : undefined;

  // Children with no family account: kept in view until they're linked.
  if (!row.billPayerId) {
    return { ...base, group: "needs_review", stage: "none", amount: unknown ? null : row.parentPays, amountNote: "Can't be invoiced", reason: "No family account", tone: "action", action: { label: "Link family", href: kids[0] ? childHref(kids[0].child_id, { tab: "whanau", week, edit: "family", anchor: "contacts-bill-payer", back: week ? `/finances/fees?week=${week}` : "/finances/fees" }) : undefined } };
  }

  // Weekly fees paused for this week.
  if (row.status === "paused") {
    const why = kids.find((c) => c.no_charge)?.no_charge?.reason ?? "Fees paused";
    if (inv && inv.status === "draft") return { ...base, group: "no_charge", stage: "draft", amount: 0, was: inv.total, amountNote: "Fees paused", reason: "Draft to clear", tone: "attention", action: { label: "Clear draft", href: "/finances/invoices?status=drafts&clear=1" } };
    return { ...base, group: "no_charge", stage: "not_needed", amount: 0, amountNote: "Fees paused", reason: why, tone: "neutral", action: { label: "View reason", panel: true } };
  }

  // Issued: the invoice stands as it was issued.
  if (inv && inv.status !== "draft") {
    const owing = inv.status === "paid" ? 0 : round2(Math.max(0, inv.total - inv.paid));
    const moved = !unknown && differs(inv.total, row.parentPays) || changed.length > 0;
    if (moved) return { ...base, group: "needs_review", stage: "issued", amount: inv.total, was: null, amountNote: unknown ? null : `Now works out at ${money(row.parentPays)}`, reason: "Fee changed since issued", tone: "attention", action: { label: "Review correction", panel: true } };
    const credit = row.credit ?? 0;
    if (credit > 0 && owing > 0) return { ...base, group: "issued", stage: "issued", amount: inv.total, reason: "Credit to review", tone: "attention", action: { label: "View account", href: account } };
    const reason = owing <= 0 ? (inv.total <= 0 ? "Nothing to pay" : "Paid") : inv.dueOn && inv.dueOn < today ? "Overdue" : inv.emailed ? "Emailed" : "Issued without email";
    return { ...base, group: "issued", stage: "issued", amount: inv.total, reason, tone: reason === "Overdue" ? "action" : reason === "Paid" ? "ready" : "neutral", action: { label: "View invoice", href: `/finances/invoices?invoice=${inv.id}` } };
  }

  // Every child's week is free and nothing was drafted.
  if (row.status === "no_fee" && !inv) {
    const why = kids.find((c) => c.no_charge)?.no_charge?.reason ?? "No fees this week";
    return { ...base, group: "no_charge", stage: "not_needed", amount: 0, amountNote: "No fees this week", reason: why, tone: "neutral", action: { label: "View reason", panel: true } };
  }

  const amount = unknown ? null : row.parentPays;
  const stage: WeeklyStage = !inv ? "none" : inv.failed ? "failed" : inv.scheduledFor ? "scheduled" : inv.approved ? "approved" : "draft";

  // Something a person has to sort out first, most blocking first.
  if (holds.length) {
    const first = holds.find((h) => h.c.fee_status === "needs_checking") ?? holds[0];
    const more = holds.length > 1 ? ` (+${holds.length - 1} more)` : "";
    return { ...base, group: "needs_review", stage, amount, was: inv && amount !== null && differs(inv.total, amount) ? inv.total : null, amountNote: unknown ? "On hold" : estimate ? "Estimate · On hold" : "On hold", reason: first.hold.reason + more, tone: "attention", action: first.hold.action.href === "" ? { label: "Reload", href: undefined } : first.hold.action };
  }

  if (inv) {
    if (inv.failed) return { ...base, group: "needs_review", stage, amount: inv.total, reason: "Email didn't send", tone: "action", action: { label: "View draft", href: `/finances/invoices?invoice=${inv.id}` } };
    if (changed.length) {
      const child = kids.find((c) => c.child_id === changed[0].childId);
      const totalMoved = differs(inv.total, row.parentPays);
      return { ...base, group: "needs_review", stage, amount: row.parentPays, was: totalMoved ? inv.total : null, amountNote: totalMoved ? null : "Total unchanged", reason: changeReason(child), tone: "attention", action: { label: "Review change", panel: true } };
    }
    if (inv.holdReason) return { ...base, group: "needs_review", stage, amount: inv.total, amountNote: "On hold", reason: "Draft flagged when it was made", tone: "attention", action: { label: "Review change", panel: true } };
    if (stage === "scheduled") return { ...base, group: "ready", stage, amount: inv.total, reason: "Scheduled to send", tone: "ready", action: { label: "View draft", href: `/finances/invoices?invoice=${inv.id}` } };
    if (stage === "approved") return { ...base, group: "ready", stage, amount: inv.total, reason: "Approved · ready to issue", tone: "ready", action: { label: "View draft", href: `/finances/invoices?invoice=${inv.id}` } };
    return { ...base, group: "ready", stage, amount: inv.total, reason: "Ready to approve", tone: "ready", readyToApprove: true, action: { label: "View draft", panel: true } };
  }

  // No invoice yet.
  if (row.parentPays > 0) return { ...base, group: "ready", stage, amount, reason: "Ready to draft", tone: "ready", readyToDraft: true, action: { label: "Create draft", create: true } };
  const subsidised = row.feeTotal > 0 && row.winz >= row.feeTotal - 0.005;
  const waived = (row.notCharged ?? 0) > 0;
  return { ...base, group: "no_charge", stage: "not_needed", amount: 0, amountNote: subsidised ? "Fully subsidised" : waived ? "No fees this week" : "Nothing to charge", reason: subsidised ? "WINZ covers the fee" : waived ? kids.find((c) => c.no_charge)?.no_charge?.reason ?? "No fees this week" : "No chargeable hours", tone: "neutral", action: { label: "View reason", panel: true } };
}

export type WeeklyCounts = Record<"all" | WeeklyGroup, number>;
export function weeklyCounts(views: WeeklyRowView[]): WeeklyCounts {
  const c: WeeklyCounts = { all: views.length, needs_review: 0, ready: 0, issued: 0, no_charge: 0 };
  for (const v of views) c[v.group] += 1;
  return c;
}

/** The drafts ready for approval this week: only plain, verified drafts. Estimates, holds and unknown amounts are never in it. */
export function readyDrafts<T extends { view: WeeklyRowView; week?: WeekInvoice | null }>(rows: T[]): { ids: string[]; total: number } {
  const ready = rows.filter((r) => r.view.readyToApprove && r.week);
  return { ids: ready.map((r) => r.week!.id), total: round2(ready.reduce((s, r) => s + r.week!.total, 0)) };
}

/** The page's one main action: the first thing worth doing this week. */
export function mainAction(counts: WeeklyCounts, toDraft: number, toApprove: number, approved: number): { kind: "review" | "create" | "approve" | "issue" | "none"; label: string } {
  if (counts.needs_review > 0) return { kind: "review", label: `Review ${counts.needs_review} ${counts.needs_review === 1 ? "family" : "families"}` };
  if (toDraft > 0) return { kind: "create", label: `Create ${toDraft} ${toDraft === 1 ? "draft" : "drafts"}` };
  if (toApprove > 0) return { kind: "approve", label: `Review ${toApprove} ${toApprove === 1 ? "draft" : "drafts"}` };
  if (approved > 0) return { kind: "issue", label: `Issue ${approved} approved` };
  return { kind: "none", label: "Nothing waiting" };
}

/** A child's week as rows of days, with days that read the same grouped ("Mon–Wed · 6 h each"). */
export function dayGroups(days: WeekDay[]): Array<{ label: string; each: boolean; booked: number; noCharge: number; extra: number; ece: number; fee: number; why: string | null }> {
  const out: Array<{ from: Day; to: Day; n: number; d: WeekDay }> = [];
  for (const d of days) {
    if (d.booked === 0 && d.fee === 0 && d.extra === 0) continue;
    const last = out[out.length - 1];
    const same = last && last.d.booked === d.booked && last.d.noCharge === d.noCharge && last.d.extra === d.extra && last.d.ece === d.ece && last.d.fee === d.fee && last.d.why === d.why;
    const adjacent = last && days.findIndex((x) => x.day === last.to) + 1 === days.findIndex((x) => x.day === d.day);
    if (same && adjacent) { last.to = d.day; last.n += 1; }
    else out.push({ from: d.day, to: d.day, n: 1, d });
  }
  return out.map((g) => ({ label: g.n > 1 ? `${DAY_ABBR[g.from]}–${DAY_ABBR[g.to]}` : DAY_ABBR[g.from], each: g.n > 1, booked: g.d.booked, noCharge: g.d.noCharge, extra: g.d.extra, ece: g.d.ece, fee: g.d.fee, why: g.d.why }));
}

/** The compact day figures kept for the list when the full calculation isn't sent to the browser. */
export function weekDaysOf(calc: ChildWeeklyFee["calc"]): WeekDay[] {
  return (calc?.days ?? []).map((d) => {
    const noCharge = Math.max(0, round2(d.bookedHours - d.countedHours));
    const why = d.absenceCharge === "waive" ? "Planned absence, no charge" : d.absenceCharge === "charge" ? "Absence charged as booked" : noCharge > 0 || /closed|Reduced hours/i.test(d.note ?? "") ? (d.note ?? "").replace(/\s*\(not charged\)$/, "") || null : d.note ?? null;
    return { day: d.day, booked: d.bookedHours, noCharge, extra: Math.max(0, round2(d.countedHours - d.bookedHours)), ece: d.fundedHours, fee: d.chargedHours, why };
  });
}
