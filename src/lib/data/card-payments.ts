import "server-only";
// Card payments for management screens (Settings, a family's account).
// Read-only: card payments are only ever written by the server when Stripe
// confirms them.
import { createClient } from "@/lib/supabase/server";

export type CardPaymentRow = {
  id: string;
  invoiceId: string;
  invoiceNumber: string | null;
  billPayerId: string;
  amount: number;
  surcharge: number;
  paidTotal: number | null;
  stripeFee: number | null;
  status: "created" | "open" | "paid" | "expired" | "failed" | "refunded";
  test: boolean;
  createdAt: string;
  paidAt: string | null;
  card: string | null;
  cardCountry: string | null;
  refundedAmount: number;
  toCredit: number;
  needsAttention: boolean;
  attentionReason: string | null;
};

/** Recent card payments, newest first. Empty before the 0102 update or when there are none. */
export async function getCardPayments(filter: { billPayerId?: string; limit?: number } = {}): Promise<CardPaymentRow[]> {
  const supabase = createClient();
  let q = (supabase.from("card_payments") as any).select("*").in("status", ["paid", "refunded", "failed"]).order("created_at", { ascending: false }).limit(filter.limit ?? 20);
  if (filter.billPayerId) q = q.eq("bill_payer_id", filter.billPayerId);
  const { data, error } = await q;
  if (error || !data?.length) return [];
  const rows = data as any[];
  const { data: invs } = await supabase.from("invoices").select("id, invoice_number").in("id", Array.from(new Set(rows.map((r) => r.invoice_id))));
  const numberOf = new Map(((invs ?? []) as Array<{ id: string; invoice_number: string }>).map((i) => [i.id, i.invoice_number]));
  return rows.map((r) => ({
    id: r.id,
    invoiceId: r.invoice_id,
    invoiceNumber: numberOf.get(r.invoice_id) ?? null,
    billPayerId: r.bill_payer_id,
    amount: Number(r.amount),
    surcharge: Number(r.surcharge),
    paidTotal: r.paid_total == null ? null : Number(r.paid_total),
    stripeFee: r.stripe_fee == null ? null : Number(r.stripe_fee),
    status: r.status,
    test: r.livemode === false,
    createdAt: r.created_at,
    paidAt: r.paid_at ?? null,
    card: r.card_brand && r.card_last4 ? `${String(r.card_brand).replace(/^./, (c: string) => c.toUpperCase())} ending ${r.card_last4}` : null,
    cardCountry: r.card_country ?? null,
    refundedAmount: Number(r.refunded_amount ?? 0),
    toCredit: Number(r.to_credit ?? 0),
    needsAttention: r.needs_attention === true,
    attentionReason: r.attention_reason ?? null,
  }));
}
