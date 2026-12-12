import "server-only";
// Loads what the starting-balances preview needs. READ-ONLY: nothing in
// this file writes to the database.
import { createClient } from "@/lib/supabase/server";
import { getChildrenList } from "@/lib/data/children";
import { loadFeeInputs } from "@/lib/data/fee-agreements";
import { getFamilyCredits, getInvoicesList } from "@/lib/data/invoices";
import { buildTransitionPreview, TRANSITION, type ChildInputs, type TransitionPreview } from "@/lib/finance-transition";
import { nzTodayDateString } from "@/lib/utils";

export type BankLinesSummary = {
  loaded: boolean;
  sinceStart: { count: number; total: number; approved: number; notFees: number; pending: number; from: string | null; to: string | null };
  beforeStart: { count: number; pending: number };
  lastSync: string | null;
};

export type TransitionPageData = { preview: TransitionPreview; closuresComplete: boolean; agreementsReady: boolean; bank: BankLinesSummary; today: string };

export async function getTransitionPreview(): Promise<TransitionPageData> {
  const supabase = createClient();
  const { startDate, referenceWeek, historicalWeeks } = TRANSITION;
  const today = nzTodayDateString();
  const weeks = [referenceWeek, ...historicalWeeks];

  const children = await getChildrenList({ status: "active", photos: false });
  const [feeInputs, invoices, credits, payersRes, leaversRes, bankRes, syncRes] = await Promise.all([
    Promise.all(weeks.map((w) => loadFeeInputs(children, w))),
    getInvoicesList(),
    getFamilyCredits().catch(() => []),
    supabase.from("bill_payers").select("id, full_name, email"),
    supabase.from("children").select("full_name, leaving_date, bill_payer_id").neq("status", "active").gte("leaving_date", startDate),
    (supabase.from("fee_bank_receipts") as any).select("txn_date, amount, state, direction, is_transfer").eq("direction", "in"),
    (supabase.from("fee_payment_syncs") as any).select("finished_at").eq("ok", true).order("finished_at", { ascending: false }).limit(1),
  ]);

  const inputs: Record<string, Map<string, ChildInputs>> = {};
  weeks.forEach((w, i) => (inputs[w] = feeInputs[i].byChild));
  const payers = ((payersRes.data ?? []) as Array<{ id: string; full_name: string; email: string | null }>);
  const payerName = new Map(payers.map((p) => [p.id, p.full_name]));

  const preview = buildTransitionPreview({
    startDate,
    referenceWeek,
    historicalWeeks: [...historicalWeeks],
    today,
    children: children.map((c) => ({ id: c.id, full_name: c.full_name, room_name: c.room_name ?? null, bill_payer_id: c.bill_payer_id ?? null, bill_payer_name: c.bill_payer_name ?? null, start_date: c.start_date ?? null })),
    inputs,
    invoices,
    credits,
    emails: new Map(payers.map((p) => [p.id, p.email])),
    leavers: ((leaversRes.data ?? []) as Array<{ full_name: string; leaving_date: string | null; bill_payer_id: string | null }>).map((l) => ({
      full_name: l.full_name,
      leaving_date: l.leaving_date,
      family: l.bill_payer_id ? payerName.get(l.bill_payer_id) ?? null : null,
    })),
  });

  // Incoming bank lines already loaded from Xero (read from Earlydesk's own copy; Xero isn't contacted).
  const lines = (bankRes.error ? [] : ((bankRes.data ?? []) as Array<{ txn_date: string; amount: number; state: string; is_transfer: boolean }>)).filter((l) => !l.is_transfer);
  const since = lines.filter((l) => String(l.txn_date).slice(0, 10) >= startDate);
  const before = lines.filter((l) => String(l.txn_date).slice(0, 10) < startDate);
  const dates = since.map((l) => String(l.txn_date).slice(0, 10)).sort();
  const bank: BankLinesSummary = {
    loaded: !bankRes.error,
    sinceStart: {
      count: since.length,
      total: Math.round(since.reduce((s, l) => s + Number(l.amount), 0) * 100) / 100,
      approved: since.filter((l) => l.state === "approved").length,
      notFees: since.filter((l) => l.state === "not_fees").length,
      pending: since.filter((l) => l.state === "pending").length,
      from: dates[0] ?? null,
      to: dates[dates.length - 1] ?? null,
    },
    beforeStart: { count: before.length, pending: before.filter((l) => l.state === "pending").length },
    lastSync: syncRes.error ? null : (syncRes.data?.[0]?.finished_at ?? null),
  };

  return {
    preview,
    closuresComplete: feeInputs.every((f) => f.closuresComplete),
    agreementsReady: feeInputs.every((f) => f.agreementsReady),
    bank,
    today,
  };
}
