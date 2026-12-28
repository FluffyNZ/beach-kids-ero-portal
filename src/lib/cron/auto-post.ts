import "server-only";
// After the weekly job drafts the week: approve and issue that week's draft
// for families set to "Post weekly charges automatically" (0106), when the
// rule in src/lib/billing/auto-post.ts allows it. Runs with the service
// client (no one is signed in). Only that week's drafts are looked at.
import { createAdminClient } from "@/lib/supabase/admin";
import { getInvoicesList } from "@/lib/data/invoices";
import { deliverInvoice } from "@/lib/invoices/deliver";
import { autoPostDecision } from "@/lib/billing/auto-post";
import { preferencesFromRow } from "@/lib/billing/preferences";
import { weekBillingBlock } from "@/lib/data/fee-pauses";

export type AutoPostResult = {
  posted: Array<{ number: string; emailed: boolean }>;
  waiting: Array<{ number: string; family: string; reason: string }>;
  failed: Array<{ number: string; reason: string }>;
};

export async function postAutomaticCharges(weekStartDate: string, client?: any): Promise<AutoPostResult> {
  const supabase = client ?? createAdminClient();
  const result: AutoPostResult = { posted: [], waiting: [], failed: [] };
  // Nothing is posted for a paused week; if the pause can't be checked, nothing is posted either.
  const blocked = await weekBillingBlock(weekStartDate, supabase);
  if (blocked) {
    result.waiting.push({ number: "(all)", family: "All families", reason: blocked });
    return result;
  }
  const { data: prefRows, error } = await supabase.from("family_billing_preferences").select("*").eq("auto_post", true);
  // Before 0106 (or nobody ticked): nothing to do.
  if (error || !prefRows?.length) return result;
  const prefsByFamily = new Map<string, ReturnType<typeof preferencesFromRow> & { autoPost: boolean }>(
    (prefRows as any[]).map((r) => [r.bill_payer_id, { ...preferencesFromRow(r), autoPost: r.auto_post === true }])
  );

  const drafts = (await getInvoicesList({ weekStart: weekStartDate, status: "draft" }, supabase)).filter((i) => prefsByFamily.has(i.bill_payer_id));
  for (const draft of drafts) {
    const family = await getInvoicesList({ billPayerId: draft.bill_payer_id }, supabase);
    const previous =
      family
        .filter((i) => (i.status === "sent" || i.status === "paid") && i.week_start_date < weekStartDate)
        .sort((a, b) => (a.week_start_date < b.week_start_date ? 1 : -1))[0] ?? null;
    const decision = autoPostDecision(draft, prefsByFamily.get(draft.bill_payer_id)!, previous);
    if (!decision.post) {
      result.waiting.push({ number: draft.invoice_number, family: draft.bill_payer_name, reason: decision.reason });
      continue;
    }
    const now = new Date().toISOString();
    const { data: approved, error: approveError } = await supabase
      .from("invoices")
      .update({ approved_at: draft.approved_at ?? now, approved_by: draft.approved_by ?? null, posted_automatically_at: now })
      .eq("id", draft.id)
      .eq("status", "draft")
      .is("hold_reason", null)
      .select("id");
    if (approveError || !approved?.length) {
      result.failed.push({ number: draft.invoice_number, reason: approveError?.message ?? "It changed while being posted. Check it in Invoices." });
      continue;
    }
    const d = await deliverInvoice(supabase, draft.id, { retryFailed: true, noEmail: !decision.email });
    if (d.outcome === "sent") result.posted.push({ number: d.number, emailed: decision.email && d.emailed !== false });
    else result.failed.push({ number: d.number, reason: d.reason });
  }
  return result;
}
