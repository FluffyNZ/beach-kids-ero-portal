import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile, getProfilesMap } from "@/lib/data/profiles";
import { nzTodayDateString } from "@/lib/utils";
import { partsTotal, rankDeposits, type DepositCandidate } from "@/lib/expenses/funding";

// Finance → Funding: Ministry of Education funding periods and the deposit
// each was paid by. Amounts only ever come from the bank feed (Xero) or
// what an admin records from the funding notice — never assumed.

export type FundingPart = { id: string; kind: string; amount: number; notes: string | null };

export type FundingPeriodView = {
  id: string;
  label: string;
  periodStart: string;
  periodEnd: string;
  paymentDate: string;
  nextPaymentDate: string | null;
  notes: string | null;
  receipt: { id: string; date: string; amount: number; payerName: string | null; reference: string | null } | null;
  confirmedAt: string | null;
  confirmedByName: string | null;
  openingBalance: { amount: number; date: string; source: string | null } | null;
  parts: FundingPart[];
  partsTotal: number;
  candidates: Array<DepositCandidate & { ministry: boolean }>;
};

export type FundingData =
  | { state: "not_authorised" }
  | { state: "needs_update" }
  | { state: "ready"; today: string; periods: FundingPeriodView[]; bankAccountName: string | null };

function d10(v: any): string {
  return String(v).slice(0, 10);
}

export async function getFundingData(): Promise<FundingData> {
  const me = await getCurrentProfile();
  if (me?.role !== "admin") return { state: "not_authorised" };
  const supabase = createClient();
  const today = nzTodayDateString();
  const [periodsRes, partsRes, connRes] = await Promise.all([
    (supabase.from("funding_periods") as any).select("*").order("period_start", { ascending: false }),
    (supabase.from("funding_receipt_parts") as any).select("*").order("created_at"),
    supabase.from("xero_connection").select("bank_account_id, bank_account_name").eq("id", true).maybeSingle(),
  ]);
  if (periodsRes.error || partsRes.error) return { state: "needs_update" };
  const periods = (periodsRes.data ?? []) as any[];
  const conn = connRes.data as any;

  // Incoming bank transactions around every payment date (for suggestions)
  // plus each confirmed deposit.
  const dates = periods.map((p) => d10(p.payment_date)).sort();
  const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  let incoming: any[] = [];
  if (dates.length) {
    let q = (supabase.from("fee_bank_receipts") as any)
      .select("id, txn_date, amount, payer_name, reference")
      .eq("direction", "in")
      .eq("is_transfer", false)
      .gte("txn_date", shift(dates[0], -7))
      .lte("txn_date", shift(dates[dates.length - 1], 7));
    if (conn?.bank_account_id) q = q.eq("bank_account_id", conn.bank_account_id);
    incoming = ((await q).data ?? []) as any[];
  }
  const confirmedIds = periods.map((p) => p.receipt_id).filter(Boolean) as string[];
  const missing = confirmedIds.filter((id) => !incoming.some((r) => r.id === id));
  if (missing.length) {
    const { data } = await (supabase.from("fee_bank_receipts") as any).select("id, txn_date, amount, payer_name, reference").in("id", missing);
    incoming.push(...((data ?? []) as any[]));
  }
  const byId = new Map(incoming.map((r) => [r.id, r]));
  const usedBy = new Map(periods.filter((p) => p.receipt_id).map((p) => [p.receipt_id, p.label]));
  const names = await getProfilesMap().catch(() => new Map<string, { full_name: string }>());
  const allParts = (partsRes.data ?? []) as any[];

  return {
    state: "ready",
    today,
    bankAccountName: conn?.bank_account_name ?? null,
    periods: periods.map((p) => {
      const r = p.receipt_id ? byId.get(p.receipt_id) : null;
      const parts: FundingPart[] = allParts.filter((x) => x.period_id === p.id).map((x) => ({ id: x.id, kind: x.kind, amount: Number(x.amount), notes: x.notes ?? null }));
      const cands = p.receipt_id
        ? []
        : rankDeposits(
            d10(p.payment_date),
            incoming.map((x) => ({ id: x.id, date: d10(x.txn_date), amount: Number(x.amount), payerName: x.payer_name ?? null, reference: x.reference ?? null, usedBy: usedBy.get(x.id) ?? null }))
          );
      return {
        id: p.id,
        label: p.label,
        periodStart: d10(p.period_start),
        periodEnd: d10(p.period_end),
        paymentDate: d10(p.payment_date),
        nextPaymentDate: p.next_payment_date ? d10(p.next_payment_date) : null,
        notes: p.notes ?? null,
        receipt: r ? { id: r.id, date: d10(r.txn_date), amount: Number(r.amount), payerName: r.payer_name ?? null, reference: r.reference ?? null } : null,
        confirmedAt: p.receipt_confirmed_at ?? null,
        confirmedByName: p.receipt_confirmed_by ? (names as Map<string, { full_name: string }>).get(p.receipt_confirmed_by)?.full_name ?? null : null,
        openingBalance: p.opening_balance === null || p.opening_balance === undefined ? null : { amount: Number(p.opening_balance), date: d10(p.opening_balance_date), source: p.opening_balance_source ?? null },
        parts,
        partsTotal: partsTotal(parts),
        candidates: cands,
      };
    }),
  };
}
