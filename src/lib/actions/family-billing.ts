"use server";

// Saving a family's Billing & payment settings and their bank reference
// (0103). Neither changes an invoice, payment or balance.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { managementOnly } from "@/lib/data/profiles";
import { checkPreferences, type PreferencesInput } from "@/lib/billing/preferences";
import { checkManualReference, suggestBankReferenceFor, type ReferenceChild } from "@/lib/billing/bank-reference";

export type FamilyBillingResult = { ok: true; reference?: string } | { ok: false; error: string };

const NOT_READY = "The family billing settings update (0103) hasn't been run in Supabase yet. Nothing was saved.";
const notReady = (e: { code?: string; message: string }) => e.code === "42P01" || e.code === "42703" || /family_billing_preferences|bank_reference/.test(e.message);

function refresh(billPayerId: string) {
  revalidatePath(`/finances/clients/${billPayerId}`);
  revalidatePath("/finances/clients");
  revalidatePath("/finances/invoices");
  revalidatePath("/finances/statements");
  revalidatePath("/finances/payments");
}

export async function saveFamilyBillingSettings(billPayerId: string, input: PreferencesInput): Promise<FamilyBillingResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const checked = checkPreferences(input);
  if (!checked.ok) return checked;
  const supabase = createClient();
  const { data: auth } = await supabase.auth.getUser();
  const row: Record<string, unknown> = { ...checked.row };
  // 0106: who authorised automatic posting, and when the payment details last changed.
  const { data: current, error: probe } = await (supabase.from("family_billing_preferences") as any)
    .select("auto_post, auto_post_authorised_at, payment_schedule_set_at, updated_at, payment_method, expected_amount, payment_frequency, expected_weekday, expected_month_day")
    .eq("bill_payer_id", billPayerId)
    .maybeSingle();
  if (probe) {
    // Before 0106.
    if (row.auto_post) return { ok: false, error: "Posting weekly charges automatically needs the 0106 update in Supabase first. Nothing was saved." };
    delete row.auto_post;
  } else {
    if ("auto_post" in row) {
      if (row.auto_post && !current?.auto_post) {
        row.auto_post_authorised_at = new Date().toISOString();
        row.auto_post_authorised_by = auth?.user?.id ?? null;
      } else if (!row.auto_post) {
        row.auto_post_authorised_at = null;
        row.auto_post_authorised_by = null;
      }
    }
    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    const scheduleChanged =
      !current ||
      current.payment_method !== row.payment_method ||
      num(current.expected_amount) !== num(row.expected_amount) ||
      (current.payment_frequency ?? null) !== (row.payment_frequency ?? null) ||
      (current.expected_weekday ?? null) !== (row.expected_weekday ?? null) ||
      (current.expected_month_day ?? null) !== (row.expected_month_day ?? null);
    if (scheduleChanged || !current?.payment_schedule_set_at) row.payment_schedule_set_at = scheduleChanged ? new Date().toISOString() : current?.updated_at ?? new Date().toISOString();
  }
  const { error } = await (supabase.from("family_billing_preferences") as any).upsert(
    { bill_payer_id: billPayerId, ...row, updated_at: new Date().toISOString(), updated_by: auth?.user?.id ?? null },
    { onConflict: "bill_payer_id" }
  );
  if (error) return { ok: false, error: notReady(error) ? NOT_READY : `Couldn't save: ${error.message}` };
  // Keeps the older "pays by automatic payment" note (used in invoice emails) in step.
  await (supabase.from("bill_payers") as any).update({ pays_by_automatic_payment: checked.row.payment_method === "automatic_payment" }).eq("id", billPayerId);
  refresh(billPayerId);
  return { ok: true };
}

/** References other families use now or used before — a family can't take one of those. */
async function takenReferences(supabase: any, billPayerId: string): Promise<string[] | { error: string }> {
  const [{ data: payers, error }, history] = await Promise.all([
    supabase.from("bill_payers").select("id, bank_reference").not("bank_reference", "is", null),
    supabase.from("bill_payer_reference_history").select("bill_payer_id, reference"),
  ]);
  if (error) return { error: notReady(error) ? NOT_READY : `Couldn't check other references: ${error.message}` };
  return [
    ...((payers ?? []) as Array<{ id: string; bank_reference: string }>).filter((p) => p.id !== billPayerId).map((p) => p.bank_reference),
    ...((history?.error ? [] : history?.data ?? []) as Array<{ bill_payer_id: string; reference: string }>).filter((h) => h.bill_payer_id !== billPayerId).map((h) => h.reference),
  ];
}

/**
 * Sets the family's bank reference: from a child's first name (`childId`),
 * or typed by hand (`manual`). The one it replaces is kept, so payments
 * that still use it are recognised in Match payments.
 */
export async function setFamilyBankReference(billPayerId: string, choice: { childId?: string; manual?: string }): Promise<FamilyBillingResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const supabase = createClient();
  const taken = await takenReferences(supabase, billPayerId);
  if (!Array.isArray(taken)) return { ok: false, error: taken.error };

  let update: Record<string, unknown>;
  if (choice.manual !== undefined) {
    const checked = checkManualReference(choice.manual, taken);
    if (!checked.ok) return checked;
    update = { bank_reference: checked.reference, bank_reference_child_id: null, bank_reference_manual: true };
  } else if (choice.childId) {
    const { data: kids, error } = await supabase.from("children").select("id, bill_payer_id, full_name, status, date_of_birth, created_at").not("bill_payer_id", "is", null);
    if (error) return { ok: false, error: `Couldn't read the children: ${error.message}` };
    const children = (kids ?? []) as ReferenceChild[];
    if (!children.some((c) => c.id === choice.childId && c.bill_payer_id === billPayerId)) return { ok: false, error: "Choose one of this family's children." };
    const pick = suggestBankReferenceFor({ billPayerId, children, taken, childId: choice.childId });
    if (!pick) return { ok: false, error: "No reference could be made from that name — type one instead." };
    update = { bank_reference: pick.reference, bank_reference_child_id: pick.childId, bank_reference_manual: false };
  } else {
    return { ok: false, error: "Choose a child, or type a reference." };
  }

  const { error } = await (supabase.from("bill_payers") as any).update(update).eq("id", billPayerId);
  if (error) {
    if (error.code === "23505") return { ok: false, error: "Another family took that reference a moment ago. Try again with a surname initial." };
    return { ok: false, error: notReady(error) ? NOT_READY : `Couldn't save: ${error.message}` };
  }
  refresh(billPayerId);
  return { ok: true, reference: update.bank_reference as string };
}

/**
 * "Apply credit": puts credit the family holds onto their unpaid sent
 * invoices, oldest first (0105). Admin only, like approving payments. The
 * balance doesn't change, only which invoices the money is on. It happens
 * by itself whenever an invoice is issued; this is for doing it now.
 */
export async function applyFamilyCredit(billPayerId: string): Promise<{ ok: true; applied: number } | { ok: false; error: string }> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const supabase = createClient();
  const { data, error } = await (supabase as any).rpc("apply_family_credit", { p_bill_payer_id: billPayerId });
  if (error) {
    if (/not_allowed/.test(error.message)) return { ok: false, error: "Only an admin login can apply credit (the same as approving payments)." };
    if (error.code === "PGRST202" || /apply_family_credit/.test(error.message)) return { ok: false, error: "The credit update (0105) hasn't been run in Supabase yet. Nothing was changed." };
    return { ok: false, error: `Couldn't apply the credit: ${error.message}` };
  }
  refresh(billPayerId);
  return { ok: true, applied: Number(data?.applied ?? 0) };
}
