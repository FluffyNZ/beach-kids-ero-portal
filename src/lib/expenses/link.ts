import "server-only";
import { autoLinks } from "@/lib/expenses/statement-csv";

// Bank statement lines (CSV) that are the same money as a Xero transaction
// are linked, so they're counted once. Only certain matches are linked
// here (same date, amount and direction, one on each side); the rest wait
// for a person. Linking goes through bank_statement_line_link (0128), which
// records it and moves any review across.

export async function autoLinkStatementLines(supabase: any, bankAccountId: string | null): Promise<number> {
  const { data: lines, error } = await supabase.from("bank_statement_lines").select("id, txn_date, amount, direction, matched_receipt_id").is("matched_receipt_id", null);
  if (error || !lines?.length) return 0;
  const dates = (lines as any[]).map((l) => String(l.txn_date).slice(0, 10)).sort();
  let q = supabase
    .from("fee_bank_receipts")
    .select("id, txn_date, amount, direction")
    .eq("source", "bank_transaction")
    .gte("txn_date", dates[0])
    .lte("txn_date", dates[dates.length - 1]);
  if (bankAccountId) q = q.eq("bank_account_id", bankAccountId);
  const [{ data: receipts }, { data: taken }] = await Promise.all([q, supabase.from("bank_statement_lines").select("matched_receipt_id").not("matched_receipt_id", "is", null)]);
  const linked = new Set(((taken ?? []) as any[]).map((t) => t.matched_receipt_id));
  const pairs = autoLinks(
    (lines as any[]).map((l) => ({ id: l.id, date: String(l.txn_date).slice(0, 10), amount: Number(l.amount), direction: l.direction, linked: false })),
    ((receipts ?? []) as any[]).map((r) => ({ id: r.id, date: String(r.txn_date).slice(0, 10), amount: Number(r.amount), direction: r.direction, linked: linked.has(r.id) }))
  );
  let n = 0;
  for (const p of pairs) {
    const { error: e } = await supabase.rpc("bank_statement_line_link", { p_line_id: p.lineId, p_receipt_id: p.receiptId });
    if (!e) n++;
  }
  return n;
}
