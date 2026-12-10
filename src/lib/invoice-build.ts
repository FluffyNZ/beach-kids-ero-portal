import type { FamilyWeeklyFee } from "@/lib/types";

// How a family's week becomes an invoice — shared by "Create draft", the
// weekly job and "Recalculate draft", so they can't disagree.
//  • A child whose fee is an ESTIMATE (20 Hours ECE suggested, not yet
//    confirmed) is on the draft at the estimated amount, and the draft is
//    flagged in hold_reason so it can't be sent until the allocation is
//    confirmed (confirming recalculates the draft).
//  • A child whose fee needs checking is left off and named in hold_reason.

export function holdReasonFor(family: Pick<FamilyWeeklyFee, "heldChildren" | "estimateChildren">): string | null {
  const parts = [
    ...(family.estimateChildren ?? []).map((c) => `${c.full_name}: estimate — 20 Hours ECE not confirmed yet`),
    ...(family.heldChildren ?? []).map((c) => `${c.full_name}: ${c.fee_problems?.[0] ?? "Fee needs checking"}`),
  ];
  return parts.length ? parts.join(" · ") : null;
}

export function invoiceTotals(family: FamilyWeeklyFee) {
  return {
    subtotal: Math.round(family.totalFeeTotal * 100) / 100,
    winz_total: Math.round(family.totalWinz * 100) / 100,
    total_due: Math.round(family.totalParentPays * 100) / 100,
    hold_reason: holdReasonFor(family),
    held_child_ids: [...(family.estimateChildren ?? []), ...(family.heldChildren ?? [])].map((c) => c.child_id),
  };
}

export function invoiceLines(invoiceId: string, family: FamilyWeeklyFee) {
  return family.children.map((child) => ({
    invoice_id: invoiceId,
    child_id: child.child_id,
    child_name: child.full_name,
    room_name: child.room_name,
    fee_total: child.fee_total,
    winz_payment: child.winz_payment,
    parent_pays: child.parent_pays,
    is_estimated: child.is_estimated,
  }));
}
