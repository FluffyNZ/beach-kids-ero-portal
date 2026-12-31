"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getFeeSettingsFrom } from "@/lib/data/fee-agreements";
import { DAYS, agreementFromRow, agreementProblems, agreementToRow, bookingFromRow, inEffect, type FeeAgreement } from "@/lib/fees/agreement";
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
  // 0160: one database step that also puts a draft's line back if "No fees this week" had set it to no charge.
  const viaFunction = await (createClient() as any).rpc("fee_no_charge_withdraw", { p_waiver: waiverId, p_request: crypto.randomUUID() });
  if (!viaFunction.error) {
    refresh(childId);
    return { ok: true };
  }
  if (!/does not exist|schema cache|could not find/i.test(viaFunction.error.message ?? "")) return { ok: false, error: friendly(viaFunction.error.message) };
  // Before the 0160 update: as it always worked.
  const { error } = await (createClient().from("child_fee_waivers") as any)
    .update({ revoked_at: new Date().toISOString(), revoked_by: userId })
    .eq("id", waiverId)
    .eq("child_id", childId)
    .is("revoked_at", null);
  if (error) return { ok: false, error: friendly(error.message) };
  refresh(childId);
  return { ok: true };
}

/** "Matches signed agreement" / "Edit hours" on a child's Bookings or
 * Invoices tab: records a confirmed 20 Hours ECE allocation (a new version
 * of the fee agreement, everything else unchanged) from the week shown — or
 * from an earlier week whose draft invoice was flagged for this child, so
 * that draft can be settled too. Then recalculates this family's flagged
 * DRAFT invoices; issued invoices never change. Only ever called by a
 * person confirming against the signed agreement — never automatically. */
export async function confirmEceAllocation(
  childId: string,
  weekStart: string,
  here: Record<string, number>,
  other: Record<string, number>,
  how: "matches" | "edited",
  /** "earlier": also the weeks before this one that aren't invoiced yet,
   * where the same agreement and bookings applied (the person ticked it). */
  scope: "this_week" | "earlier" = "this_week"
): Promise<FeeActionResult<{ effectiveFrom: string; recalculated: number; stillFlagged: number }>> {
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin") return { ok: false, error: "Only an authorised admin can confirm 20 Hours ECE." };
  if (!isMonday(weekStart)) return { ok: false, error: "Choose the Monday of the week." };
  const supabase = createClient();
  const [settings, { data: child }, { data: agreementRows, error: aErr }, { data: bookingRows }] = await Promise.all([
    getFeeSettingsFrom(supabase),
    supabase.from("children").select("id, bill_payer_id, special_weekly_override, hourly_rate, start_date").eq("id", childId).maybeSingle(),
    (supabase.from("child_fee_agreements") as any).select("*").eq("child_id", childId),
    (supabase.from("child_booking_versions") as any).select("*").eq("child_id", childId),
  ]);
  if (!child) return { ok: false, error: "Child not found." };
  if (aErr) return { ok: false, error: friendly(aErr.message) };
  const c = child as any;
  const agreements = ((agreementRows ?? []) as any[]).map((r) => agreementFromRow(r));
  let bookings = ((bookingRows ?? []) as any[]).map(bookingFromRow);
  if (bookings.length === 0) {
    const { data: sched } = await supabase.from("child_enrolled_schedule").select("*").eq("child_id", childId).maybeSingle();
    if (sched) bookings = [bookingFromRow({ ...sched, effective_from: null, created_at: new Date(0).toISOString() })];
  }
  const hours = { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0 } as Record<(typeof DAYS)[number], number>;
  const elsewhere = { ...hours };
  for (const d of DAYS) {
    const h = Number(here[d] ?? 0);
    const o = Number(other[d] ?? 0);
    if (!Number.isFinite(h) || !Number.isFinite(o)) return { ok: false, error: "Check the hours." };
    hours[d] = Math.round(h * 100) / 100;
    elsewhere[d] = Math.round(o * 100) / 100;
  }

  const build = (from: string): FeeAgreement => {
    const current =
      inEffect(agreements, from) ??
      agreementFromRow({ fee_type: c.special_weekly_override !== null && c.special_weekly_override !== undefined ? "fixed" : "hourly", fixed_weekly_fee: c.special_weekly_override ?? null, hourly_rate: c.hourly_rate ?? null, ece_status: "not_verified" });
    const today = nzTodayDateString();
    return {
      ...current,
      id: null,
      effective_from: from,
      created_at: new Date().toISOString(),
      ece_status: "confirmed_allocation",
      ece_reference:
        how === "matches"
          ? `Matches signed agreement — confirmed by ${profile.full_name ?? "admin"} on ${today}`
          : `Hours entered from signed agreement by ${profile.full_name ?? "admin"} on ${today}`,
      here: { ...hours },
      other: { ...elsewhere },
      funded_from: { mon: null, tue: null, wed: null, thu: null, fri: null },
      funded_to: { mon: null, tue: null, wed: null, thu: null, fri: null },
    };
  };

  // From the week shown — or an earlier flagged draft's week for this child,
  // if the same allocation fits that week's bookings and agreement.
  // p213: only when the person ticked "also the earlier weeks". The week on show is never extended backwards on its own.
  let from = weekStart;
  if (c.bill_payer_id && scope === "earlier") {
    const { data: flagged } = await (supabase.from("invoices") as any)
      .select("week_start_date, held_child_ids")
      .eq("bill_payer_id", c.bill_payer_id)
      .eq("status", "draft")
      .lt("week_start_date", weekStart)
      .not("hold_reason", "is", null);
    const weeks = ((flagged ?? []) as any[])
      .filter((i) => (i.held_child_ids ?? []).includes(childId))
      .map((i) => String(i.week_start_date).slice(0, 10))
      .sort();
    for (const w of weeks) {
      const atW = inEffect(agreements, w);
      const atShown = inEffect(agreements, weekStart);
      // Same agreement in force at both weeks, and the hours fit that week's bookings.
      if (atW?.id === atShown?.id && agreementProblems(build(w), inEffect(bookings, w), settings).length === 0) {
        from = w;
        break;
      }
    }
  }

  if (scope === "earlier") {
    const earliest = await earliestCoverableWeek({ supabase, billPayerId: c.bill_payer_id ?? null, startDate: c.start_date ?? null, weekStart, agreements, bookings, fits: (w) => agreementProblems(build(w), inEffect(bookings, w), settings).length === 0 });
    if (earliest && earliest < from) from = earliest;
  }

  const draft = build(from);
  const problems = agreementProblems(draft, inEffect(bookings, from), settings);
  if (problems.length) return { ok: false, error: problems.join(" ") };
  const { error } = await (supabase.from("child_fee_agreements") as any).insert({ ...agreementToRow(draft), child_id: childId, created_by: profile.id });
  if (error) return { ok: false, error: friendly(error.message) };

  // Settle this family's flagged drafts from that week on (drafts only).
  let recalculated = 0;
  let stillFlagged = 0;
  if (c.bill_payer_id) {
    const { data: drafts } = await (supabase.from("invoices") as any)
      .select("id, held_child_ids")
      .eq("bill_payer_id", c.bill_payer_id)
      .eq("status", "draft")
      .gte("week_start_date", from)
      .not("hold_reason", "is", null);
    const { recalculateDraftInvoice } = await import("@/lib/actions/invoices");
    for (const inv of ((drafts ?? []) as any[]).filter((i) => (i.held_child_ids ?? []).includes(childId))) {
      try {
        const r = await recalculateDraftInvoice(inv.id);
        recalculated++;
        if (r.held) stillFlagged++;
      } catch {
        stillFlagged++;
      }
    }
  }
  refresh(childId);
  return { ok: true, effectiveFrom: from, recalculated, stillFlagged };
}


const ECE_BACKFILL_FLOOR = "2026-09-28";

/** How far back one 20 Hours ECE confirmation can go: week by week before
 * `weekStart`, while the family has no invoice for that week (issued or
 * draft), the same fee agreement was in force, the child had started (and not before
 * the week of 1 October 2026), and the hours still fit that week's
 * bookings. At most 26 weeks. Null if none. */
async function earliestCoverableWeek(o: {
  supabase: ReturnType<typeof createClient>;
  billPayerId: string | null;
  startDate: string | null;
  weekStart: string;
  agreements: FeeAgreement[];
  bookings: ReturnType<typeof bookingFromRow>[];
  fits: (week: string) => boolean;
}): Promise<string | null> {
  const back = (w: string, n: number) => {
    const d = new Date(`${w}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 7 * n);
    return d.toISOString().slice(0, 10);
  };
  const oldest = back(o.weekStart, 26);
  const invoiced = new Set<string>();
  if (o.billPayerId) {
    const { data } = await (o.supabase.from("invoices") as any)
      .select("week_start_date, status")
      .eq("bill_payer_id", o.billPayerId)
      .gte("week_start_date", oldest)
      .lt("week_start_date", o.weekStart);
    ((data ?? []) as any[]).filter((i) => i.status !== "void").forEach((i) => invoiced.add(String(i.week_start_date).slice(0, 10)));
  }
  // Never before the week of 1 October 2026, when Beach Kids' records in
  // Earlydesk begin (the start of the October FamilyBoost quarter).
  const startWeek = [o.startDate ? mondayOfDateString(o.startDate) : null, ECE_BACKFILL_FLOOR].filter(Boolean).sort().reverse()[0] as string;
  const atShown = inEffect(o.agreements, o.weekStart);
  let earliest: string | null = null;
  for (let n = 1; n <= 26; n++) {
    const w = back(o.weekStart, n);
    if (w < startWeek) break;
    if (invoiced.has(w)) break;
    if (inEffect(o.agreements, w)?.id !== atShown?.id) break;
    if (!o.fits(w)) break;
    earliest = w;
  }
  return earliest;
}

/** For the "20 Hours ECE to confirm" box: how many earlier weeks the same
 * confirmation could also cover (nothing is saved). */
export async function eceEarlierWeeks(childId: string, weekStart: string, here: Record<string, number>, other: Record<string, number>): Promise<{ earliest: string | null; weeks: number; held?: string[] }> {
  const none = { earliest: null, weeks: 0, held: [] as string[] };
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin" || !isMonday(weekStart)) return none;
  const supabase = createClient();
  const [settings, { data: child }, { data: agreementRows }, { data: bookingRows }] = await Promise.all([
    getFeeSettingsFrom(supabase),
    supabase.from("children").select("id, bill_payer_id, special_weekly_override, hourly_rate, start_date").eq("id", childId).maybeSingle(),
    (supabase.from("child_fee_agreements") as any).select("*").eq("child_id", childId),
    (supabase.from("child_booking_versions") as any).select("*").eq("child_id", childId),
  ]);
  if (!child) return none;
  const c = child as any;
  const agreements = ((agreementRows ?? []) as any[]).map((r) => agreementFromRow(r));
  let bookings = ((bookingRows ?? []) as any[]).map(bookingFromRow);
  if (bookings.length === 0) {
    const { data: sched } = await supabase.from("child_enrolled_schedule").select("*").eq("child_id", childId).maybeSingle();
    if (sched) bookings = [bookingFromRow({ ...sched, effective_from: null, created_at: new Date(0).toISOString() })];
  }
  const hours = Object.fromEntries(DAYS.map((d) => [d, Math.round(Number(here[d] ?? 0) * 100) / 100])) as Record<(typeof DAYS)[number], number>;
  const elsewhere = Object.fromEntries(DAYS.map((d) => [d, Math.round(Number(other[d] ?? 0) * 100) / 100])) as Record<(typeof DAYS)[number], number>;
  const build = (from: string): FeeAgreement => {
    const current =
      inEffect(agreements, from) ??
      agreementFromRow({ fee_type: c.special_weekly_override !== null && c.special_weekly_override !== undefined ? "fixed" : "hourly", fixed_weekly_fee: c.special_weekly_override ?? null, hourly_rate: c.hourly_rate ?? null, ece_status: "not_verified" });
    return { ...current, id: null, effective_from: from, created_at: new Date().toISOString(), ece_status: "confirmed_allocation", ece_reference: "(preview)", here: { ...hours }, other: { ...elsewhere }, funded_from: { mon: null, tue: null, wed: null, thu: null, fri: null }, funded_to: { mon: null, tue: null, wed: null, thu: null, fri: null } };
  };
  const coverable = await earliestCoverableWeek({ supabase, billPayerId: c.bill_payer_id ?? null, startDate: c.start_date ?? null, weekStart, agreements, bookings, fits: (w) => agreementProblems(build(w), inEffect(bookings, w), settings).length === 0 });
  // p213: earlier draft invoices held for this child's 20 Hours ECE that the same confirmation would settle. They are
  // listed, and only changed when the person ticks the earlier weeks (the same rule confirmEceAllocation applies).
  let held: string[] = [];
  if (c.bill_payer_id) {
    const { data: flagged } = await (supabase.from("invoices") as any).select("week_start_date, held_child_ids, hold_reason").eq("bill_payer_id", c.bill_payer_id).eq("status", "draft").lt("week_start_date", weekStart);
    const atShown = inEffect(agreements, weekStart);
    held = ((flagged ?? []) as any[])
      .filter((i) => i.hold_reason && (i.held_child_ids ?? []).includes(childId))
      .map((i) => String(i.week_start_date).slice(0, 10))
      .filter((w) => inEffect(agreements, w)?.id === atShown?.id && agreementProblems(build(w), inEffect(bookings, w), settings).length === 0)
      .sort();
  }
  const earliest = [coverable, held[0]].filter(Boolean).sort()[0] ?? null;
  if (!earliest) return none;
  const weeks = Math.round((new Date(`${weekStart}T12:00:00Z`).getTime() - new Date(`${earliest}T12:00:00Z`).getTime()) / (7 * 86_400_000));
  return { earliest, weeks, held };
}
