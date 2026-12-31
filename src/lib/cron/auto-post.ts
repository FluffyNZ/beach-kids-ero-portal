import "server-only";
import { getWeeklyFeesByFamily } from "@/lib/data/fees";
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
  if (!drafts.length) return result;
  // p210: a fee marked for review (a fixed weekly fee in a week the centre is closed on every booked day) is never
  // posted automatically. If this week's fees can't be worked out to check that, nothing is posted.
  const reviewByFamily = new Map<string, string>();
  try {
    const fees = await getWeeklyFeesByFamily(weekStartDate, supabase);
    if (fees.feeStateComplete === false || !fees.closures.complete) throw new Error("closures, pauses or waivers couldn't be read");
    for (const f of fees.families) {
      const flagged = [...f.children, ...(f.heldChildren ?? [])].find((c) => c.review?.length);
      if (flagged) reviewByFamily.set(f.bill_payer_id, flagged.review![0]);
    }
  } catch (err) {
    for (const d of drafts) result.waiting.push({ number: d.invoice_number, family: d.bill_payer_name, reason: `This week's fees couldn't be checked (${err instanceof Error ? err.message : String(err)}), so it's waiting for you.` });
    return result;
  }
  for (const draft of drafts) {
    const family = await getInvoicesList({ billPayerId: draft.bill_payer_id }, supabase);
    const previous =
      family
        .filter((i) => (i.status === "sent" || i.status === "paid") && i.week_start_date < weekStartDate)
        .sort((a, b) => (a.week_start_date < b.week_start_date ? 1 : -1))[0] ?? null;
    const decision = autoPostDecision({ ...draft, review: reviewByFamily.get(draft.bill_payer_id) ?? null }, prefsByFamily.get(draft.bill_payer_id)!, previous);
    if (!decision.post) {
      result.waiting.push({ number: draft.invoice_number, family: draft.bill_payer_name, reason: decision.reason });
      continue;
    }
    const now = new Date().toISOString();
    // Its own unfinished post from an earlier run is already approved: only the delivery is tried again.
    const { data: approved, error: approveError } = decision.resume ? { data: [{ id: draft.id }], error: null } : await supabase
      .from("invoices")
      .update({ approved_at: now, approved_by: null, posted_automatically_at: now })
      .eq("id", draft.id)
      .eq("status", "draft")
      .is("hold_reason", null)
      // Checked again in the write itself: if someone approved or scheduled it a moment ago, it is left to them.
      .is("approved_at", null)
      .is("scheduled_for", null)
      .select("id");
    if (approveError || !approved?.length) {
      result.failed.push({ number: draft.invoice_number, reason: approveError?.message ?? "It changed while being posted. Check it in Invoices." });
      continue;
    }
    const d = await deliverInvoice(supabase, draft.id, { retryFailed: true, noEmail: !decision.email, auto: true });
    if (d.outcome === "sent") result.posted.push({ number: d.number, emailed: decision.email && d.emailed !== false });
    else result.failed.push({ number: d.number, reason: d.reason });
  }
  return result;
}
