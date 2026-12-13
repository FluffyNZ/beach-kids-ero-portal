import "server-only";
// Reading and saving a family's child's-name bank reference (0103).
import { bankReferenceOf, suggestBankReferenceFor, type ReferenceChild } from "@/lib/billing/bank-reference";

type Client = any;

async function referenceInputs(client: Client, billPayerId: string) {
  const [{ data: kids, error: kidsError }, { data: payers, error: payersError }, history] = await Promise.all([
    client.from("children").select("id, bill_payer_id, full_name, status, date_of_birth, created_at").not("bill_payer_id", "is", null),
    client.from("bill_payers").select("id, bank_reference").not("bank_reference", "is", null),
    client.from("bill_payer_reference_history").select("bill_payer_id, reference"),
  ]);
  if (kidsError || payersError) return null;
  const taken = [
    ...((payers ?? []) as Array<{ id: string; bank_reference: string }>).filter((p) => p.id !== billPayerId).map((p) => p.bank_reference),
    ...((history?.error ? [] : history?.data ?? []) as Array<{ bill_payer_id: string; reference: string }>).filter((h) => h.bill_payer_id !== billPayerId).map((h) => h.reference),
  ];
  return { children: (kids ?? []) as ReferenceChild[], taken };
}

/**
 * The reference this family should use on a bank transfer. With `save`, a
 * family that doesn't have a child's-name reference yet is given one (the
 * first time an invoice or statement actually goes to them); without it
 * (previews and test sends) the same reference is only worked out. Before
 * 0103 is run, or for a family with no child, it's their BK reference.
 */
export async function bankReferenceFor(client: Client, billPayerId: string, opts: { save: boolean }): Promise<string | null> {
  const { data: bp, error } = await client.from("bill_payers").select("id, bank_reference, payment_reference").eq("id", billPayerId).maybeSingle();
  if (error || !bp) {
    // Before 0103 there's no bank_reference column: fall back to the BK reference.
    const { data: old } = await client.from("bill_payers").select("payment_reference").eq("id", billPayerId).maybeSingle();
    return bankReferenceOf(old);
  }
  if (bp.bank_reference) return bp.bank_reference;
  const inputs = await referenceInputs(client, billPayerId);
  if (!inputs) return bankReferenceOf(bp);
  for (let attempt = 0; attempt < 2; attempt++) {
    const pick = suggestBankReferenceFor({ billPayerId, children: inputs.children, taken: inputs.taken });
    if (!pick) return bankReferenceOf(bp);
    const ref = pick.reference;
    if (!opts.save) return ref;
    const { data: saved, error: saveError } = await client
      .from("bill_payers")
      .update({ bank_reference: ref, bank_reference_child_id: pick.childId, bank_reference_manual: false })
      .eq("id", billPayerId)
      .is("bank_reference", null)
      .select("bank_reference");
    if (!saveError && saved?.length) return saved[0].bank_reference as string;
    if (!saveError) {
      // Someone else saved one a moment ago: use theirs.
      const { data: now } = await client.from("bill_payers").select("bank_reference, payment_reference").eq("id", billPayerId).maybeSingle();
      return bankReferenceOf(now);
    }
    // Another family took it at the same moment: try the next one once.
    inputs.taken.push(ref);
  }
  return bankReferenceOf(bp);
}
