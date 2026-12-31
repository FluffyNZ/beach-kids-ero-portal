// The weekly invoicing workflow: Draft → Approved → Scheduled → Sent,
// with Failed for a delivery the email service didn't accept. These are
// worked out from the invoice's own fields, so payment status (unpaid,
// overdue, paid) stays separate and unchanged: only sent invoices are
// ever owed, and approving or scheduling a draft never makes it owed.

import type { Invoice } from "@/lib/types";

export type DeliveryState = "draft" | "approved" | "scheduled" | "sending" | "failed" | "sent" | "void";
export type InvoiceTab = "drafts" | "approved" | "scheduled" | "sent" | "failed" | "void" | "all";

type WorkflowFields = Pick<Invoice, "status"> &
  Partial<Pick<Invoice, "approved_at" | "scheduled_for" | "send_claimed_at" | "last_send_error" | "hold_reason" | "bill_payer_email" | "total_due" | "bill_payer_emails_off">>;

/** A send that started this long ago with no result is treated as stuck and can be picked up again. */
export const CLAIM_STALE_MINUTES = 10;
/** A scheduled send this late is flagged (the scheduler checks every few minutes). */
export const SCHEDULE_LATE_MINUTES = 15;

export function isClaimActive(inv: Pick<WorkflowFields, "send_claimed_at">, now: Date = new Date()): boolean {
  if (!inv.send_claimed_at) return false;
  return now.getTime() - new Date(inv.send_claimed_at).getTime() < CLAIM_STALE_MINUTES * 60_000;
}

export function deliveryState(inv: WorkflowFields, now: Date = new Date()): DeliveryState {
  if (inv.status === "void") return "void";
  if (inv.status === "sent" || inv.status === "paid") return "sent";
  if (isClaimActive(inv, now)) return "sending";
  if (inv.last_send_error) return "failed";
  if (inv.approved_at && inv.scheduled_for) return "scheduled";
  if (inv.approved_at) return "approved";
  return "draft";
}

export function tabOf(state: DeliveryState): Exclude<InvoiceTab, "all"> {
  if (state === "draft") return "drafts";
  if (state === "sending") return "scheduled";
  return state;
}

export const DELIVERY_LABEL: Record<DeliveryState, string> = {
  draft: "Draft",
  approved: "Approved",
  scheduled: "Scheduled",
  sending: "Sending",
  failed: "Failed",
  // Issued is the stage; whether an email went with it is shown separately (p210).
  sent: "Issued",
  void: "Void",
};

export const TAB_ORDER: InvoiceTab[] = ["drafts", "approved", "scheduled", "sent", "failed", "void", "all"];
export const TAB_LABEL: Record<InvoiceTab, string> = {
  drafts: "Drafts",
  approved: "Approved",
  scheduled: "Scheduled",
  sent: "Issued",
  failed: "Failed",
  void: "Void",
  all: "All",
};

export function tabCounts(invoices: WorkflowFields[], now: Date = new Date()): Record<InvoiceTab, number> {
  const c: Record<InvoiceTab, number> = { drafts: 0, approved: 0, scheduled: 0, sent: 0, failed: 0, void: 0, all: invoices.length };
  for (const i of invoices) c[tabOf(deliveryState(i, now))] += 1;
  return c;
}

/** Old ?status= links (draft, unpaid, overdue, paid, void) still open the right tab. */
export function tabFromParam(param: string | undefined, counts: Record<InvoiceTab, number>): { tab: InvoiceTab; payment: PaymentFilter } {
  if (param && (TAB_ORDER as string[]).includes(param)) return { tab: param as InvoiceTab, payment: "all" };
  if (param === "draft") return { tab: "drafts", payment: "all" };
  if (param === "unpaid" || param === "overdue" || param === "paid") return { tab: "sent", payment: param };
  if (counts.failed > 0) return { tab: "failed", payment: "all" };
  if (counts.drafts > 0) return { tab: "drafts", payment: "all" };
  if (counts.approved > 0) return { tab: "approved", payment: "all" };
  if (counts.scheduled > 0) return { tab: "scheduled", payment: "all" };
  return { tab: "sent", payment: "all" };
}

export type PaymentFilter = "all" | "unpaid" | "overdue" | "paid";

// ---------------------------------------------------------------------------
// What each action needs. Each returns the reason it can't happen, or null.
// The same checks run in the browser (to grey out a choice) and on the
// server (where they decide), and the database enforces the important ones.
// ---------------------------------------------------------------------------

export function cannotEdit(inv: WorkflowFields, now: Date = new Date()): string | null {
  if (inv.status !== "draft") return "Only drafts can be edited. Sent invoices keep the amounts they were sent with.";
  if (isClaimActive(inv, now)) return "This invoice is being sent right now.";
  return null;
}

export function cannotApprove(inv: WorkflowFields, now: Date = new Date()): string | null {
  if (inv.status === "void") return "This invoice is void.";
  if (inv.status !== "draft") return "Already sent.";
  if (inv.approved_at) return "Already approved.";
  if (isClaimActive(inv, now)) return "This invoice is being sent right now.";
  if (inv.hold_reason) return "This draft is flagged — a fee needs checking first. Recalculate it once the fee is confirmed.";
  // A family whose invoice emails are off can be issued without one.
  if (!inv.bill_payer_email && !inv.bill_payer_emails_off) return "The family account has no email address.";
  return null;
}

export function cannotSend(inv: WorkflowFields, now: Date = new Date()): string | null {
  if (inv.status === "void") return "This invoice is void.";
  if (inv.status !== "draft") return "Already sent.";
  if (inv.hold_reason) return "This draft is flagged — a fee needs checking first.";
  if (!inv.bill_payer_email && !inv.bill_payer_emails_off) return "The family account has no email address.";
  if (!inv.approved_at) return "Approve it first.";
  if (isClaimActive(inv, now)) return "Already being sent.";
  return null;
}

/** Issuing without an email needs the same as sending, except an email address. */
export function cannotIssue(inv: WorkflowFields, now: Date = new Date()): string | null {
  return cannotSend({ ...inv, bill_payer_emails_off: true }, now);
}

/** Scheduling (or rescheduling) needs the same as sending. */
export const cannotSchedule = cannotSend;

export function cannotUnschedule(inv: WorkflowFields, now: Date = new Date()): string | null {
  if (inv.status !== "draft") return "Already sent.";
  if (!inv.scheduled_for) return "Not scheduled.";
  if (isClaimActive(inv, now)) return "Already being sent.";
  return null;
}

export function cannotReturnToDraft(inv: WorkflowFields, now: Date = new Date()): string | null {
  if (inv.status !== "draft") return "Already sent.";
  if (!inv.approved_at) return "Already a draft.";
  if (isClaimActive(inv, now)) return "Already being sent.";
  return null;
}

// ---------------------------------------------------------------------------
// The overview at the top of Invoices.
// ---------------------------------------------------------------------------

export type InvoiceOverview = {
  drafts: { count: number; total: number };
  approved: { count: number; total: number };
  scheduled: { count: number; total: number; next: string | null; late: number };
  sent: { count: number };
  failed: { count: number };
};

export function invoiceOverview(invoices: Array<WorkflowFields & { total_due: number }>, now: Date = new Date()): InvoiceOverview {
  const o: InvoiceOverview = {
    drafts: { count: 0, total: 0 },
    approved: { count: 0, total: 0 },
    scheduled: { count: 0, total: 0, next: null, late: 0 },
    sent: { count: 0 },
    failed: { count: 0 },
  };
  const round = (n: number) => Math.round(n * 100) / 100;
  for (const inv of invoices) {
    const tab = tabOf(deliveryState(inv, now));
    if (tab === "drafts" || tab === "approved") {
      o[tab].count += 1;
      o[tab].total = round(o[tab].total + inv.total_due);
    } else if (tab === "scheduled") {
      o.scheduled.count += 1;
      o.scheduled.total = round(o.scheduled.total + inv.total_due);
      if (inv.scheduled_for) {
        if (!o.scheduled.next || inv.scheduled_for < o.scheduled.next) o.scheduled.next = inv.scheduled_for;
        if (isScheduleLate(inv, now)) o.scheduled.late += 1;
      }
    } else if (tab === "sent" || tab === "failed") {
      o[tab].count += 1;
    }
  }
  return o;
}

export function isScheduleLate(inv: WorkflowFields, now: Date = new Date()): boolean {
  return (
    inv.status === "draft" &&
    Boolean(inv.approved_at && inv.scheduled_for) &&
    !inv.last_send_error &&
    now.getTime() - new Date(inv.scheduled_for as string).getTime() > SCHEDULE_LATE_MINUTES * 60_000
  );
}

// ---------------------------------------------------------------------------
// Creating drafts in bulk from Fees.
// ---------------------------------------------------------------------------

export type DraftCandidate = {
  key: string;
  billPayerId: string | null;
  familyName: string;
  email: string | null;
  parentPays: number;
  isEstimated: boolean;
  status: string;
  invoice: unknown | null;
};

/** A family account can get a new draft for the week: it has an account, no invoice yet, and something to bill (or a held fee to show). */
export function canDraft(row: DraftCandidate): boolean {
  // Never in a paused week, or when every child's week is free (0160).
  if (row.status === "paused" || row.status === "no_fee") return false;
  return Boolean(row.billPayerId) && !row.invoice && (row.parentPays > 0 || row.status === "on_hold");
}

/** Why a ticked account needs a look before its invoice is sent. */
export function attentionReasons(row: DraftCandidate): string[] {
  const r: string[] = [];
  if (row.status === "on_hold") r.push("20 Hours ECE to confirm (draft is flagged)");
  if (!row.email) r.push("no email address");
  return r;
}

export type BulkDraftSummary = {
  families: number;
  total: number;
  attention: Array<{ key: string; familyName: string; reasons: string[] }>;
};

export function bulkDraftSummary(rows: DraftCandidate[], selected: Set<string>): BulkDraftSummary {
  const picked = rows.filter((r) => selected.has(r.key) && canDraft(r));
  return {
    families: picked.length,
    total: Math.round(picked.reduce((s, r) => s + r.parentPays, 0) * 100) / 100,
    attention: picked.map((r) => ({ key: r.key, familyName: r.familyName, reasons: attentionReasons(r) })).filter((a) => a.reasons.length > 0),
  };
}

/**
 * A line after an edit to its fee. `winzOnFile` is the child's WINZ subsidy
 * on file (not what happened to be applied before): the amount applied is
 * never more than the fee, and comes back in full if the fee goes back up.
 * The subsidy on file itself is never changed by an edit.
 */
export function editedLine(fee: number, winzOnFile: number): { fee_total: number; winz_payment: number; parent_pays: number } {
  const f = Math.round(fee * 100) / 100;
  const applied = Math.max(0, Math.min(Math.round((Number(winzOnFile) || 0) * 100) / 100, f));
  return { fee_total: f, winz_payment: applied, parent_pays: Math.max(0, Math.round((f - applied) * 100) / 100) };
}

/** The WINZ on file for a drafted line: saved with new drafts (p210); for older drafts, the child's current subsidy, or at least what was applied. */
export function lineWinzOnFile(line: { winz_payment: number; fee_detail?: { winz_on_file?: number } | null }, currentSubsidy?: number | null): number {
  const saved = line.fee_detail?.winz_on_file;
  if (typeof saved === "number" && Number.isFinite(saved)) return saved;
  return Math.max(Number(line.winz_payment) || 0, Number(currentSubsidy) || 0);
}

/** 0162: the most that can be written off as a small balance left on an issued invoice. The database enforces the same limit. */
export const WRITE_OFF_MAX = 20;
