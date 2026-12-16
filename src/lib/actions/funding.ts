"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { FUNDING_PART_KINDS, PAYMENT_MONTHS, partsTotal, periodStarting, round2 } from "@/lib/expenses/funding";

// Finance → Funding. Admin only. Records which bank deposit paid each
// funding period and, optionally, the funding notice's breakdown. Never
// assumes an amount: a deposit is chosen by a person from the bank feed.

export type FundingResult<T = {}> = ({ ok: true } & T) | { ok: false; error: string };

const ISO = /^\d{4}-\d{2}-\d{2}$/;

async function admin(): Promise<{ id: string } | null> {
  const me = await getCurrentProfile();
  return me?.role === "admin" ? { id: me.id } : null;
}

function friendly(m: string | undefined): string {
  const t = m ?? "";
  if (/funding_periods_receipt_once|duplicate key.*receipt/i.test(t)) return "That deposit is already confirmed for another funding period.";
  if (/funding_periods_start_once|duplicate key.*period_start/i.test(t)) return "There's already a funding period starting then.";
  if (/funding_periods|funding_receipt_parts|does not exist|schema cache/i.test(t)) return "Funding needs database update 0128 applied first.";
  return t || "Something went wrong.";
}

function refresh() {
  revalidatePath("/finances/funding");
  revalidatePath("/finances/match-expenses");
}

/** Adds a funding period starting in March, July or November. */
export async function addFundingPeriod(input: { year: number; month: number }): Promise<FundingResult<{ id: string }>> {
  const me = await admin();
  if (!me) return { ok: false, error: "Only an admin can change funding periods." };
  if (!Number.isInteger(input.year) || input.year < 2020 || input.year > 2040 || !PAYMENT_MONTHS.includes(input.month)) return { ok: false, error: "Choose March, July or November of a year between 2020 and 2040." };
  const p = periodStarting(input.year, input.month);
  const { data, error } = await (createClient().from("funding_periods") as any)
    .insert({ ...p, notes: "Payment dates are the first working day of the month. Check them against the Ministry's published key dates.", created_by: me.id, updated_by: me.id })
    .select("id")
    .single();
  if (error || !data) return { ok: false, error: friendly(error?.message) };
  refresh();
  return { ok: true, id: data.id };
}

/** Payment dates and a verified opening balance. */
export async function updateFundingPeriod(input: {
  periodId: string;
  paymentDate: string;
  nextPaymentDate: string | null;
  openingBalance: number | null;
  openingBalanceDate: string | null;
  openingBalanceSource: string | null;
}): Promise<FundingResult> {
  const me = await admin();
  if (!me) return { ok: false, error: "Only an admin can change funding periods." };
  if (!ISO.test(input.paymentDate) || (input.nextPaymentDate && !ISO.test(input.nextPaymentDate))) return { ok: false, error: "Check the dates." };
  if (input.nextPaymentDate && input.nextPaymentDate <= input.paymentDate) return { ok: false, error: "The next payment must be after this one." };
  const hasBalance = input.openingBalance !== null && input.openingBalance !== undefined;
  if (hasBalance !== Boolean(input.openingBalanceDate)) return { ok: false, error: "An opening balance needs the date it was checked." };
  if (hasBalance && (!Number.isFinite(input.openingBalance as number) || !ISO.test(input.openingBalanceDate!))) return { ok: false, error: "Check the opening balance and its date." };
  if (hasBalance && !(input.openingBalanceSource ?? "").trim()) return { ok: false, error: "Say where the opening balance was checked (e.g. BNZ statement)." };
  const { data, error } = await (createClient().from("funding_periods") as any)
    .update({
      payment_date: input.paymentDate,
      next_payment_date: input.nextPaymentDate || null,
      opening_balance: hasBalance ? round2(input.openingBalance as number) : null,
      opening_balance_date: hasBalance ? input.openingBalanceDate : null,
      opening_balance_source: hasBalance ? (input.openingBalanceSource ?? "").trim().slice(0, 300) : null,
      updated_at: new Date().toISOString(),
      updated_by: me.id,
    })
    .eq("id", input.periodId)
    .select("id");
  if (error) return { ok: false, error: friendly(error.message) };
  if (!data?.length) return { ok: false, error: "That funding period couldn't be found." };
  refresh();
  return { ok: true };
}

/** Confirms which incoming bank transaction is this period's funding payment. */
export async function confirmFundingDeposit(input: { periodId: string; receiptId: string }): Promise<FundingResult> {
  const me = await admin();
  if (!me) return { ok: false, error: "Only an admin can confirm funding payments." };
  const supabase = createClient() as any;
  const { data: r } = await supabase.from("fee_bank_receipts").select("id, direction, is_transfer").eq("id", input.receiptId).maybeSingle();
  if (!r) return { ok: false, error: "That bank transaction couldn't be found. Sync with Xero and try again." };
  if (r.direction !== "in" || r.is_transfer) return { ok: false, error: "A funding payment has to be money coming in." };
  const { data, error } = await supabase
    .from("funding_periods")
    .update({ receipt_id: input.receiptId, receipt_confirmed_at: new Date().toISOString(), receipt_confirmed_by: me.id, updated_at: new Date().toISOString(), updated_by: me.id })
    .eq("id", input.periodId)
    .select("id");
  if (error) return { ok: false, error: friendly(error.message) };
  if (!data?.length) return { ok: false, error: "That funding period couldn't be found." };
  refresh();
  return { ok: true };
}

/** Un-confirms a deposit (e.g. the wrong one was picked). The breakdown goes with it. */
export async function clearFundingDeposit(periodId: string): Promise<FundingResult> {
  const me = await admin();
  if (!me) return { ok: false, error: "Only an admin can change funding payments." };
  const supabase = createClient() as any;
  const { error: partsError } = await supabase.from("funding_receipt_parts").delete().eq("period_id", periodId);
  if (partsError) return { ok: false, error: friendly(partsError.message) };
  const { error } = await supabase.from("funding_periods").update({ receipt_id: null, receipt_confirmed_at: null, receipt_confirmed_by: null, updated_at: new Date().toISOString(), updated_by: me.id }).eq("id", periodId);
  if (error) return { ok: false, error: friendly(error.message) };
  refresh();
  return { ok: true };
}

/** The funding notice's breakdown. Must add up to the confirmed deposit. */
export async function saveFundingParts(input: { periodId: string; parts: Array<{ kind: string; amount: number; notes?: string | null }> }): Promise<FundingResult> {
  const me = await admin();
  if (!me) return { ok: false, error: "Only an admin can change funding payments." };
  const supabase = createClient() as any;
  const { data: period } = await supabase.from("funding_periods").select("id, receipt_id").eq("id", input.periodId).maybeSingle();
  if (!period) return { ok: false, error: "That funding period couldn't be found." };
  if (!period.receipt_id) return { ok: false, error: "Confirm the funding deposit first." };
  const parts = input.parts.filter((p) => p.amount !== 0 && Number.isFinite(p.amount));
  for (const p of parts) {
    if (!FUNDING_PART_KINDS.some((k) => k.key === p.kind)) return { ok: false, error: "Choose what each amount is." };
    if (p.amount <= 0) return { ok: false, error: "Enter amounts as positive numbers; deductions are taken off automatically." };
  }
  if (parts.length) {
    const { data: r } = await supabase.from("fee_bank_receipts").select("amount").eq("id", period.receipt_id).maybeSingle();
    const deposit = round2(Number(r?.amount ?? 0));
    const total = partsTotal(parts);
    if (Math.abs(total - deposit) > 0.004) return { ok: false, error: `The parts come to $${total.toFixed(2)}, but the deposit was $${deposit.toFixed(2)}. Check them against the funding notice.` };
  }
  const { error: delError } = await supabase.from("funding_receipt_parts").delete().eq("period_id", input.periodId);
  if (delError) return { ok: false, error: friendly(delError.message) };
  if (parts.length) {
    const { error } = await supabase.from("funding_receipt_parts").insert(parts.map((p) => ({ period_id: input.periodId, kind: p.kind, amount: round2(p.amount), notes: (p.notes ?? "").trim().slice(0, 300) || null, created_by: me.id })));
    if (error) return { ok: false, error: friendly(error.message) };
  }
  refresh();
  return { ok: true };
}
