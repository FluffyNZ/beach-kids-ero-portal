import "server-only";
// Checks made just before an overdue reminder is listed or sent (p210):
// is a bank payment that looks like this family's waiting to be matched?
//
// Bank lines can only be read by an admin login, but a manager may send
// reminders. So this one narrow check is made with the server's own access
// and gives back nothing but a count per family: no bank line, payer name or
// amount reaches the screen. A reminder is held when the count is above zero,
// and when the check itself fails.
import { createAdminClient } from "@/lib/supabase/admin";
import { getFeeFamilies, toReceipt } from "@/lib/data/fee-payments";
import { isCandidate, suggestFamilies, topSuggestion } from "@/lib/fees/matching";
import { TRANSITION } from "@/lib/finance-transition";
import { createClient } from "@/lib/supabase/server";
import type { FamilyCredit } from "@/lib/types";

export type PendingPayments = { ok: boolean; byFamily: Map<string, number> };

const missing = (e: { code?: string; message?: string } | null) => Boolean(e) && (e!.code === "42P01" || e!.code === "PGRST205" || /does not exist|schema cache|could not find/i.test(e!.message ?? ""));

/** Pending incoming bank payments whose one clear suggestion is a family, counted per family. */
export async function pendingPaymentsByFamily(): Promise<PendingPayments> {
  const byFamily = new Map<string, number>();
  try {
    // No server key in this environment: the check can't be made, so say so.
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, byFamily };
    const admin = createAdminClient();
    const { data, error } = await (admin.from("fee_bank_receipts") as any).select("*").eq("state", "pending").eq("direction", "in").gte("txn_date", TRANSITION.startDate).limit(2000);
    // Before payment matching existed there is nothing waiting to be matched.
    if (error) return missing(error) ? { ok: true, byFamily } : { ok: false, byFamily };
    const rows = (data ?? []) as any[];
    if (!rows.length) return { ok: true, byFamily };
    const families = await getFeeFamilies();
    const names = new Map<string, { full_name: string }>();
    for (const row of rows) {
      const r = toReceipt(row, names);
      if (!isCandidate(r)) continue;
      const top = topSuggestion(suggestFamilies(r, families));
      if (top) byFamily.set(top.familyId, (byFamily.get(top.familyId) ?? 0) + 1);
    }
    return { ok: true, byFamily };
  } catch {
    return { ok: false, byFamily };
  }
}

/** Family credit, and whether it could be read. (getFamilyCredits gives an empty list when the read fails; a reminder must not go out on that.) */
export async function familyCreditsChecked(billPayerId?: string): Promise<{ ok: boolean; credits: FamilyCredit[] }> {
  try {
    let q = (createClient().from("fee_payment_allocations") as any).select("id, approval_id, bill_payer_id, amount, payment_date").is("invoice_id", null).is("reversed_at", null);
    if (billPayerId) q = q.eq("bill_payer_id", billPayerId);
    const { data, error } = await q;
    if (error) return { ok: missing(error), credits: [] };
    return { ok: true, credits: ((data ?? []) as any[]).map((a) => ({ id: a.id, approvalId: a.approval_id, billPayerId: a.bill_payer_id, amount: Number(a.amount), date: String(a.payment_date).slice(0, 10) })) };
  } catch {
    return { ok: false, credits: [] };
  }
}
