"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getFeeSettingsFrom } from "@/lib/data/fee-agreements";
import { agreementProblems, agreementToRow, bookingFromRow, inEffect, type FeeAgreement } from "@/lib/fees/agreement";
import { mondayOfDateString, nzTodayDateString } from "@/lib/utils";

// Saving a child's fee agreement (a new version from a chosen week),
// one-week waivers, and booking changes with the week they apply from.
// Nothing here changes an issued invoice: drafts can be recalculated.

export type FeeActionResult<T = {}> = ({ ok: true } & T) | { ok: false; error: string };

const isMonday = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && mondayOfDateString(d) === d;

const DB_ERRORS: Record<string, string> = {
  fee_agreement_day_over_limit: "20 Hours ECE on one day (here and at other services) is more than the daily limit.",
  fee_agreement_week_over_limit: "20 Hours ECE in the week (here and at other services) is more than the weekly limit.",
  fee_agreement_funded_time_mismatch: "The funded start and finish don't match the funded hours.",
  fee_agreement_funded_time_backwards: "A funded finish is before its start.",
  fee_agreement_funded_time_incomplete: "Enter both the funded start and finish, or neither.",
  fee_agreement_hours_without_allocation: "Funded hours can only be recorded with a confirmed allocation.",
  fee_agreement_negative_hours: "Hours can't be negative.",
  child_fee_agreements_ece_reference: "Add the reference to the signed 20 Hours ECE agreement.",
  child_fee_agreements_monday: "Choose the Monday of the week this starts.",
  child_fee_agreements_discount: "Check the discount: an amount or a percentage (up to 100%) with a reason.",
  child_fee_agreements_fixed: "Enter the fixed weekly fee.",
  child_fee_waivers_one_per_week: "There's already a waiver for that week — withdraw it first.",
  booking_effective_future: "Booking changes apply from this week or an earlier week, not a future one.",
  "row-level security": "Only an authorised admin can change fee agreements and waivers.",
};

function friendly(message: string | undefined): string {
  const m = message ?? "";
  for (const [k, v] of Object.entries(DB_ERRORS)) if (m.includes(k)) return v;
  if (/child_fee_agreements|child_fee_waivers|child_booking_versions/.test(m) && /does not exist|schema cache/.test(m)) return "This needs the 0089 database update (fee agreements) applied first.";
  return m || "Something went wrong — nothing was saved.";
}

async function requireFeesAdmin(): Promise<string | null> {
  const p = await getCurrentProfile();
  return p?.role === "admin" ? p.id : null;
}

function refresh(childId: string) {
  revalidatePath(`/children/${childId}`);
  revalidatePath("/children");
  revalidatePath("/children/hours");
  revalidatePath("/finances/fees", "layout");
  revalidatePath("/finances/invoices");
}

/** Saves a new version of the child's fee agreement from the given Monday.
 * Earlier versions (and invoices) are kept as they are. */
export async function saveFeeAgreement(childId: string, draft: FeeAgreement): Promise<FeeActionResult<{ draftsToRecalculate: number }>> {
  const userId = await requireFeesAdmin();
  if (!userId) return { ok: false, error: "Only an authorised admin can change a child's fee agreement." };
  const from = draft.effective_from;
  if (!from || !isMonday(from)) return { ok: false, error: "Choose the Monday of the week this starts." };

  const supabase = createClient();
  const [settings, { data: bookingRows, error: bErr }, { data: child }] = await Promise.all([
    getFeeSettingsFrom(supabase),
    (supabase.from("child_booking_versions") as any).select("*").eq("child_id", childId),
    supabase.from("children").select("id, bill_payer_id").eq("id", childId).maybeSingle(),
  ]);
  if (!child) return { ok: false, error: "Child not found." };
  if (bErr) return { ok: false, error: friendly(bErr.message) };
  let bookings = ((bookingRows ?? []) as any[]).map(bookingFromRow);
  if (bookings.length === 0) {
    const { data: sched } = await supabase.from("child_enrolled_schedule").select("*").eq("child_id", childId).maybeSingle();
    if (sched) bookings = [bookingFromRow({ ...sched, effective_from: null, created_at: new Date(0).toISOString() })];
  }
  const booking = inEffect(bookings, from);
  const problems = agreementProblems(draft, booking, settings);
  if (problems.length) return { ok: false, error: problems.join(" ") };

  const { error } = await (supabase.from("child_fee_agreements") as any).insert({ ...agreementToRow(draft), child_id: childId, created_by: userId });
  if (error) return { ok: false, error: friendly(error.message) };

  // Keep the child's older fee fields in step with what applies now, for
  // anything that still reads them.
  if (from <= mondayOfDateString(nzTodayDateString())) {
    await (supabase.from("children") as any)
      .update({ special_weekly_override: draft.fee_type === "fixed" ? draft.fixed_weekly_fee : null, hourly_rate: draft.hourly_rate })
      .eq("id", childId);
  }

  // Drafts for this week or later can be recalculated; issued ones never change.
  let draftsToRecalculate = 0;
  if ((child as any).bill_payer_id) {
    const { data: drafts } = await (supabase.from("invoices") as any)
      .select("id")
      .eq("bill_payer_id", (child as any).bill_payer_id)
      .eq("status", "draft")
      .gte("week_start_date", from);
    draftsToRecalculate = (drafts ?? []).length;
  }
  refresh(childId);
  return { ok: true, draftsToRecalculate };
}

/** Waive (all or part of) one week's fee for this child. */
export async function addFeeWaiver(
  childId: string,
  input: { week_start: string; kind: "full" | "amount"; amount: number | null; reason: string }
): Promise<FeeActionResult> {
  const userId = await requireFeesAdmin();
  if (!userId) return { ok: false, error: "Only an authorised admin can waive fees." };
  if (!isMonday(input.week_start)) return { ok: false, error: "Choose the Monday of the week." };
  if (!input.reason.trim()) return { ok: false, error: "Add the reason for the waiver." };
  if (input.kind === "amount" && !(Number(input.amount) > 0)) return { ok: false, error: "Enter the amount to waive." };
  const supabase = createClient();
  const { data: existing } = await (supabase.from("child_fee_waivers") as any).select("id").eq("child_id", childId).eq("week_start", input.week_start).is("revoked_at", null);
  if ((existing ?? []).length) return { ok: false, error: DB_ERRORS.child_fee_waivers_one_per_week };
  const { error } = await (supabase.from("child_fee_waivers") as any).insert({
    child_id: childId,
    week_start: input.week_start,
    kind: input.kind,
    amount: input.kind === "amount" ? Math.round(Number(input.amount) * 100) / 100 : null,
    reason: input.reason.trim().slice(0, 300),
    created_by: userId,
  });
  if (error) return { ok: false, error: friendly(error.message) };
  refresh(childId);
  return { ok: true };
}

export async function withdrawFeeWaiver(childId: string, waiverId: string): Promise<FeeActionResult> {
  const userId = await requireFeesAdmin();
  if (!userId) return { ok: false, error: "Only an authorised admin can change waivers." };
  const { error } = await (createClient().from("child_fee_waivers") as any)
    .update({ revoked_at: new Date().toISOString(), revoked_by: userId })
    .eq("id", waiverId)
    .eq("child_id", childId)
    .is("revoked_at", null);
  if (error) return { ok: false, error: friendly(error.message) };
  refresh(childId);
  return { ok: true };
}
