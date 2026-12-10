import type { FamilyWeeklyFee } from "@/lib/types";

// How a family's week becomes an invoice — shared by "Create draft", the
// weekly job and "Recalculate draft", so they can't disagree. Children whose
// fee is on hold (20 Hours ECE not verified) or needs checking are left off
// the lines and named in hold_reason; the draft can't be sent until it's
// recalculated with every fee sorted.

export function holdReasonFor(family: Pick<FamilyWeeklyFee, "heldChildren">): string | null {
  const held = family.heldChildren ?? [];
  if (held.length === 0) return null;
  return held
    .map((c) => {
      const first = c.fee_problems?.[0] ?? "Fee needs checking";
      return `${c.full_name}: ${first}`;
    })
    .join(" · ");
}

export function invoiceTotals(family: FamilyWeeklyFee) {
  return {
    subtotal: Math.round(family.totalFeeTotal * 100) / 100,
    winz_total: Math.round(family.totalWinz * 100) / 100,
    total_due: Math.round(family.totalParentPays * 100) / 100,
    hold_reason: holdReasonFor(family),
    held_child_ids: (family.heldChildren ?? []).map((c) => c.child_id),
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
