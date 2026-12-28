// Holiday fees (p209): what the review screens need to say about an unsent
// invoice, and the words for each outcome. Pure and client-safe. The database
// (0160) makes the same decisions again when anything is actually changed.

import { CLAIM_STALE_MINUTES } from "@/lib/invoices/workflow";
import type { Invoice } from "@/lib/types";

/** Why an invoice can't simply be cleared. Matches fee_draft_block() in 0160. */
export type DraftBlock = "issued" | "void" | "sending" | "send_uncertain" | "send_failed" | "scheduled" | "approved" | "has_payments" | "changed" | "not_found";

type BlockFields = Pick<Invoice, "status"> & Partial<Pick<Invoice, "approved_at" | "scheduled_for" | "send_claimed_at" | "last_send_error" | "paid_amount">>;

export function draftBlock(inv: BlockFields, now: Date = new Date()): DraftBlock | null {
  if (inv.status === "sent" || inv.status === "paid") return "issued";
  if (inv.status === "void") return "void";
  if (inv.send_claimed_at) return now.getTime() - new Date(inv.send_claimed_at).getTime() < CLAIM_STALE_MINUTES * 60_000 ? "sending" : "send_uncertain";
  if (inv.last_send_error) return "send_failed";
  if (inv.approved_at && inv.scheduled_for) return "scheduled";
  if (inv.approved_at) return "approved";
  if ((inv.paid_amount ?? 0) > 0) return "has_payments";
  return null;
}

export const BLOCK_LABEL: Record<DraftBlock, string> = {
  issued: "Already issued",
  void: "Already void",
  sending: "Being sent right now",
  send_uncertain: "A send started and didn't finish",
  send_failed: "Send failed",
  scheduled: "Scheduled to send",
  approved: "Approved",
  has_payments: "Has a payment matched",
  changed: "Changed since you reviewed it",
  not_found: "Not found",
};

/** What to do about it, in a few words. */
export const BLOCK_NEXT: Record<DraftBlock, string> = {
  issued: "Issued invoices are never changed here. Review it with the family.",
  void: "Nothing to do.",
  sending: "Wait a few minutes, then check whether it went.",
  send_uncertain: "Check whether the family received it before doing anything else.",
  send_failed: "Check the delivery, then return it to draft to clear it.",
  scheduled: "Return it to draft first, then clear it.",
  approved: "Return it to draft first, then clear it.",
  has_payments: "Reverse the matched payment in Fees → Match payments first.",
  changed: "Review it again.",
  not_found: "Refresh the page.",
};

/** A draft whose approval can be taken away so it can then be cleared. */
export const canReturnToDraft = (b: DraftBlock | null) => b === "approved" || b === "scheduled" || b === "send_failed";

/** A line whose fee was changed by hand after it was drafted (its saved breakdown no longer adds up to it). */
export function lineEdited(li: { fee_total: number; fee_detail?: { fee_total: number } | null }): boolean {
  return !li.fee_detail || Math.round(Number(li.fee_detail.fee_total) * 100) !== Math.round(Number(li.fee_total) * 100);
}

export type UnsentInvoice = {
  id: string;
  number: string;
  week: string;
  familyId: string;
  familyName: string;
  children: string[];
  total: number;
  block: DraftBlock | null;
  /** Worth a look before clearing, but not a reason it can't be cleared. */
  flags: string[];
  /** The week is inside a fee pause. */
  paused: boolean;
  scheduledFor: string | null;
};

export function unsentInvoice(inv: Invoice, paused: boolean, now: Date = new Date()): UnsentInvoice {
  const flags: string[] = [];
  if (inv.hold_reason) flags.push("On hold: a fee needed checking");
  if (inv.line_items.some((l) => lineEdited(l) && !l.fee_detail?.waived)) flags.push("A fee on it was edited by hand");
  if (inv.notes?.trim()) flags.push("Has a note to the family");
  return {
    id: inv.id,
    number: inv.invoice_number,
    week: String(inv.week_start_date).slice(0, 10),
    familyId: inv.bill_payer_id,
    familyName: inv.bill_payer_name,
    children: inv.line_items.map((l) => l.child_name),
    total: Math.round(Number(inv.total_due) * 100) / 100,
    block: draftBlock(inv, now),
    flags,
    paused,
    scheduledFor: inv.scheduled_for ?? null,
  };
}

/** What happened to a family's draft when a child's week was made free (from fee_no_charge_week). */
export type DraftAction = "none" | "updated" | "retired" | "locked" | "on_hold" | "edited" | "issued" | "no_line" | "already_zero" | "restored" | "recalculate" | "was_retired" | "week_paused";

export function draftActionText(a: DraftAction, number?: string | null): string | null {
  const n = number ?? "The draft";
  switch (a) {
    case "updated":
      return `${n} now shows no charge for this child. Other children on it are unchanged.`;
    case "retired":
      return `${n} had nothing left to charge, so it was cleared.`;
    case "locked":
      return `${n} is approved, scheduled or being sent, so it wasn't changed. Return it to draft and recalculate it before it goes.`;
    case "on_hold":
      return `${n} is on hold, so it wasn't changed. Recalculate it once the held fee is checked.`;
    case "edited":
      return `${n} has a fee edited by hand, so it wasn't changed. Recalculate it, or edit the line yourself.`;
    case "issued":
      return `${n} was already issued, so it wasn't changed. Review it with the family.`;
    case "restored":
      return `${n} charges this child again, exactly as before.`;
    case "recalculate":
      return `${n} wasn't changed. Recalculate it so it matches.`;
    case "was_retired":
      return "The earlier draft stays cleared. Create a new draft from Fees if this week should be charged.";
    case "week_paused":
      return `${n} is in a paused week, so it wasn't changed.`;
    default:
      return null;
  }
}

export const NO_FEE_SKIP: Record<string, string> = {
  not_found: "Child not found",
  week_paused: "Fees are already paused for this week",
  already_waived: "Already has no fees this week",
  partial_waiver: "Has a part waiver for this week. Withdraw it first if the whole week should be free",
  needs_checking: "The fee needs checking first, so there's no amount to waive",
  already_free: "Already $0 this week",
  changed: "The fee changed since you reviewed it. Review it again",
  not_listed: "Not in this week's fees",
};
