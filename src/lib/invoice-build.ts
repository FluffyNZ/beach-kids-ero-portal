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
    ...(child.fee_detail ? { fee_detail: child.fee_detail } : {}),
  }));
}

/** Saves invoice lines. The fee breakdown column arrives with the 0101
 * database update; before that the lines are saved without it, exactly as
 * they always were. */
export async function insertInvoiceLines(supabase: any, lines: Array<Record<string, unknown>>): Promise<{ error: { message: string } | null }> {
  if (!lines.length) return { error: null };
  const first = await supabase.from("invoice_line_items").insert(lines);
  if (!first.error) return { error: null };
  const missingColumn = first.error.code === "PGRST204" || first.error.code === "42703" || /fee_detail/i.test(first.error.message ?? "");
  if (!missingColumn || !lines.some((l) => "fee_detail" in l)) return { error: first.error };
  const plain = lines.map(({ fee_detail: _dropped, ...rest }) => rest);
  const second = await supabase.from("invoice_line_items").insert(plain);
  return { error: second.error ?? null };
}
