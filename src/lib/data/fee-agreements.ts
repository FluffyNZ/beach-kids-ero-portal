import { applyDueBookingChanges, changeAsVersion, readPendingBookingChanges } from "@/lib/data/booking-changes";
import "server-only";
import { createClient } from "@/lib/supabase/server";
import { readWeekAbsences } from "@/lib/data/absence-records";
import { getCentreDays } from "@/lib/data/centre-days";
import { centreWeek, type CentreWeek } from "@/lib/centre-days";
import { classifyAgeGroup } from "@/lib/age";
import { addDays } from "@/lib/utils";
import { getCurrentProfile, getProfilesMap } from "@/lib/data/profiles";
import {
  agreementFromRow,
  calculateFee,
  type FeeCalc,
  bookingFromRow,
  inEffect,
  type BookingVersion,
  type FeeAgreement,
  type FeeContext,
  type FeeWaiver,
} from "@/lib/fees/agreement";
import type { FeeSettings, WeekdayHours } from "@/lib/types";
import { missingRelation, readFeePauses } from "@/lib/data/fee-pauses";
import { pauseCovering, type FeePause } from "@/lib/fees/pause";

// Everything the fee calculation needs for a set of children and one week,
// read once and shared by every screen that shows a fee — Bookings, Fee
// settings, Finance → Fees, attendance and invoices — so they can't differ.

type Client = ReturnType<typeof createClient>;

export type FeeChildInfo = {
  id: string;
  /** Booked days before this aren't charged. */
  start_date?: string | null;
  date_of_birth: string | null;
  age_years: number | null;
  age_months: number | null;
  age_as_of: string | null;
  sibling_discount_eligible: boolean;
  has_winz_subsidy?: boolean;
  /** Legacy columns, used only if the 0089 update isn't in place yet. */
  special_weekly_override?: number | null;
  hourly_rate?: number | null;
};

export type ChildFeeInputs = {
  agreements: FeeAgreement[];
  bookings: BookingVersion[];
  agreement: FeeAgreement | null;
  booking: BookingVersion | null;
  ctx: FeeContext;
};

export type FeeInputs = {
  weekStart: string;
  settings: FeeSettings;
  centre: CentreWeek;
  closuresComplete: boolean;
  plannerDataComplete?: boolean;
  /** Whether the 0089 tables exist yet. */
  agreementsReady: boolean;
  hasAnyHoursEntered: boolean;
  byChild: Map<string, ChildFeeInputs>;
  /** The centre-wide pause covering this week, if any (0160). */
  pause?: FeePause | null;
  /** False before the 0160 update. */
  pauseReady?: boolean;
  /** False when pauses or waivers couldn't be read: fees for the week can't be relied on. */
  feeStateComplete?: boolean;
};

export async function getFeeSettingsFrom(supabase: Client): Promise<FeeSettings> {
  const { data } = await supabase.from("fee_settings").select("*").eq("id", true).maybeSingle();
  return {
    standard_hourly_rate: Number(data?.standard_hourly_rate ?? 7.5),
    sibling_discount_percent: Number(data?.sibling_discount_percent ?? 0.1),
    ece_daily_max_hours: Number(data?.ece_daily_max_hours ?? 6),
    ece_weekly_max_hours: Number(data?.ece_weekly_max_hours ?? 20),
    updated_at: data?.updated_at ?? new Date(0).toISOString(),
  };
}

/** Age at the end of the week (in months) and the date the child turns 3. */
export function ageForWeek(c: FeeChildInfo, weekStart: string): { months: number | null; turnsThreeOn: string | null } {
  const friday = new Date(`${addDays(weekStart, 4)}T00:00:00Z`);
  const a = classifyAgeGroup(c.date_of_birth, c.age_years, c.age_months, c.age_as_of, friday);
  let turnsThreeOn: string | null = null;
  if (c.date_of_birth) {
    const [y, m, d] = c.date_of_birth.split("-").map(Number);
    turnsThreeOn = `${y + 3}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  return { months: a.ageInMonths, turnsThreeOn };
}

function legacyAgreement(c: FeeChildInfo): FeeAgreement {
  return agreementFromRow({
    id: null,
    effective_from: null,
    created_at: new Date(0).toISOString(),
    fee_type: c.special_weekly_override !== null && c.special_weekly_override !== undefined ? "fixed" : "hourly",
    fixed_weekly_fee: c.special_weekly_override ?? null,
    hourly_rate: c.hourly_rate ?? null,
    ece_status: "not_verified",
  });
}

export async function loadFeeInputs(
  children: FeeChildInfo[],
  weekStart: string,
  client?: Client,
  absenceRead?: ReturnType<typeof readWeekAbsences>,
  /** The billing week to check for a pause, when it differs from the week the fees are worked out for (the copied weeks). */
  opts: { pauseWeek?: string } = {}
): Promise<FeeInputs> {
  const supabase = client ?? createClient();
  const ids = children.map((c) => c.id);
  const none = ids.length === 0;
  // 0163: booked days scheduled to change from a later Monday count from that week on.
  await applyDueBookingChanges(supabase as any);
  const pendingChanges = await readPendingBookingChanges(supabase as any, ids);
  const [settings, centreRes, weekRes, agreementRes, bookingRes, scheduleRes, waiverRes, winzRes, absences, pauseRead] = await Promise.all([
    getFeeSettingsFrom(supabase),
    getCentreDays(weekStart, addDays(weekStart, 4), client),
    supabase.from("fee_weeks").select("id").eq("week_start_date", weekStart).maybeSingle(),
    none ? Promise.resolve({ data: [], error: null }) : (supabase.from("child_fee_agreements") as any).select("*").in("child_id", ids),
    none ? Promise.resolve({ data: [], error: null }) : (supabase.from("child_booking_versions") as any).select("*").in("child_id", ids),
    none ? Promise.resolve({ data: [], error: null }) : supabase.from("child_enrolled_schedule").select("*").in("child_id", ids),
    none ? Promise.resolve({ data: [], error: null }) : (supabase.from("child_fee_waivers") as any).select("*").in("child_id", ids).eq("week_start", weekStart).is("revoked_at", null),
    none ? Promise.resolve({ data: [], error: null }) : supabase.from("child_winz_subsidies").select("child_id, weekly_payment").in("child_id", ids),
    absenceRead ?? readWeekAbsences(supabase, weekStart, ids),
    readFeePauses(supabase),
  ]);
  // Pauses or waivers that can't be read are never treated as "none": the fee is held instead.
  const waiversUnread = Boolean((waiverRes as any).error) && !missingRelation((waiverRes as any).error, "child_fee_waivers");
  const feeStateComplete = pauseRead.ok && !waiversUnread;
  const pause = pauseCovering(pauseRead.pauses, opts.pauseWeek ?? weekStart);
  const centre = centreWeek(weekStart, centreRes.days);
  const agreementsReady = !(agreementRes as any).error;

  const actualByChild = new Map<string, WeekdayHours>();
  let plannerDataComplete = absences.ok && ![weekRes, agreementRes, bookingRes, scheduleRes, waiverRes, winzRes].some((result) => result.error);
  const week = (weekRes as any).data;
  if (week) {
    const { data: hoursRows, error: hoursError } = await supabase.from("child_weekly_hours").select("child_id, mon_hours, tue_hours, wed_hours, thu_hours, fri_hours").eq("week_id", week.id);
    if (hoursError || !hoursRows || hoursRows.length >= 1000) plannerDataComplete = false;
    for (const r of (hoursRows ?? []) as any[]) {
      actualByChild.set(r.child_id, { mon_hours: Number(r.mon_hours), tue_hours: Number(r.tue_hours), wed_hours: Number(r.wed_hours), thu_hours: Number(r.thu_hours), fri_hours: Number(r.fri_hours) });
    }
  }

  const group = <T,>(rows: any[], map: (r: any) => T) => {
    const out = new Map<string, T[]>();
    for (const r of rows) {
      const list = out.get(r.child_id) ?? [];
      list.push(map(r));
      out.set(r.child_id, list);
    }
    return out;
  };
  const agreementsBy = agreementsReady ? group((agreementRes as any).data ?? [], (r) => agreementFromRow(r)) : new Map<string, FeeAgreement[]>();
  const bookingsBy = (bookingRes as any).error ? new Map<string, BookingVersion[]>() : group((bookingRes as any).data ?? [], (r) => bookingFromRow(r));
  const scheduleBy = new Map<string, any>(((scheduleRes as any).data ?? []).map((r: any) => [r.child_id, r]));
  const waiverBy = new Map<string, FeeWaiver>(
    ((waiverRes as any).error ? [] : ((waiverRes as any).data ?? [])).map((w: any) => [
      w.child_id,
      { id: w.id, week_start: String(w.week_start).slice(0, 10), kind: w.kind, amount: w.amount === null ? null : Number(w.amount), reason: w.reason, public_reason: w.public_reason ?? null, created_at: w.created_at } as FeeWaiver,
    ])
  );
  const winzBy = new Map<string, number>(((winzRes as any).data ?? []).map((w: any) => [w.child_id, Number(w.weekly_payment)]));

  const byChild = new Map<string, ChildFeeInputs>();
  for (const c of children) {
    // A child added after fee agreements started has no version yet: use
    // what's on their record (rate / fixed fee), 20 Hours ECE not verified —
    // exactly what the 0089 update carried over for everyone else.
    const recorded = agreementsReady ? agreementsBy.get(c.id) ?? [] : [];
    const agreements = recorded.length ? recorded : [legacyAgreement(c)];
    let bookings = bookingsBy.get(c.id) ?? [];
    const schedule = scheduleBy.get(c.id);
    // No history yet (e.g. before 0089): the current booked times.
    if (bookings.length === 0 && schedule) bookings = [bookingFromRow({ ...schedule, effective_from: null, created_at: new Date(0).toISOString() })];
    const waiting = pendingChanges.rows.filter((r) => r.child_id === c.id).map(changeAsVersion);
    if (waiting.length) bookings = [...bookings, ...waiting];
    const age = ageForWeek(c, weekStart);
    byChild.set(c.id, {
      agreements,
      bookings,
      agreement: inEffect(agreements, weekStart) ?? legacyAgreement(c),
      booking: inEffect(bookings, weekStart),
      ctx: {
        weekStart,
        settings,
        centre,
        absenceCharges: absences.charges.get(c.id),
        absenceChargesUnavailable: !absences.ok,
        actualHours: actualByChild.get(c.id) ?? null,
        siblingDiscountEligible: c.sibling_discount_eligible,
        winzWeekly: winzBy.get(c.id) ?? null,
        ageMonthsAtWeek: age.months,
        turnsThreeOn: age.turnsThreeOn,
        waiver: waiverBy.get(c.id) ?? null,
        startsOn: c.start_date ?? null,
        pause: pause ? { reason: pause.reason } : null,
        ...(feeStateComplete ? {} : { feeStateUnavailable: true }),
      },
    });
  }

  return { weekStart, settings, centre, plannerDataComplete, closuresComplete: centreRes.complete, agreementsReady, hasAnyHoursEntered: actualByChild.size > 0, byChild, pause, pauseReady: pauseRead.ready, feeStateComplete };
}

// ---------------------------------------------------------------------------
// One child's fee — what Bookings and Fee settings show
// ---------------------------------------------------------------------------

export type ChildInvoiceLine = {
  invoiceId: string;
  invoiceNumber: string;
  status: "draft" | "sent" | "paid";
  held: boolean;
  feeTotal: number;
  parentPays: number;
};

export type ChildFeeView = {
  childId: string;
  childName: string;
  weekStart: string;
  thisWeek: string;
  agreementsReady: boolean;
  canEdit: boolean;
  agreement: FeeAgreement | null;
  booking: BookingVersion | null;
  agreements: FeeAgreement[];
  bookings: BookingVersion[];
  ctx: FeeContext;
  usual: FeeCalc;
  week: FeeCalc;
  waivers: Array<FeeWaiver & { revoked: boolean }>;
  invoiceLine: ChildInvoiceLine | null;
  /** When the arrangement on show took effect (later of fee agreement and booking). */
  effectiveFrom: string | null;
};

export async function getChildFeeView(
  child: FeeChildInfo & { full_name: string; bill_payer_id: string | null },
  weekStart: string,
  thisWeek: string
): Promise<ChildFeeView> {
  const supabase = createClient();
  const [inputs, profile, names, waiverRes] = await Promise.all([
    loadFeeInputs([child], weekStart),
    getCurrentProfile(),
    getProfilesMap(),
    (supabase.from("child_fee_waivers") as any).select("*").eq("child_id", child.id).order("week_start", { ascending: false }).limit(50),
  ]);
  const input = inputs.byChild.get(child.id)!;
  const rawAgreements = inputs.agreementsReady ? (((await (supabase.from("child_fee_agreements") as any).select("id, created_by").eq("child_id", child.id)).data ?? []) as any[]) : [];
  const byId = new Map(rawAgreements.map((r) => [r.id, r.created_by]));
  const agreements = input.agreements
    .map((a) => ({ ...a, created_by_name: a.id && byId.get(a.id) ? names.get(byId.get(a.id))?.full_name ?? null : null }))
    .sort((a, b) => (b.effective_from ?? "").localeCompare(a.effective_from ?? "") || b.created_at.localeCompare(a.created_at));

  // The invoice (not void) for this child's family and week, if any — only
  // this child's own line, never a sibling's.
  let invoiceLine: ChildInvoiceLine | null = null;
  if (child.bill_payer_id) {
    const { data: invs } = await (supabase.from("invoices") as any)
      .select("*")
      .eq("bill_payer_id", child.bill_payer_id)
      .eq("week_start_date", weekStart)
      .neq("status", "void");
    const inv = ((invs ?? []) as any[])[0];
    if (inv) {
      const { data: line } = await supabase.from("invoice_line_items").select("fee_total, parent_pays").eq("invoice_id", inv.id).eq("child_id", child.id).maybeSingle();
      if (line) {
        invoiceLine = { invoiceId: inv.id, invoiceNumber: inv.invoice_number, status: inv.status, held: !!inv.hold_reason, feeTotal: Number((line as any).fee_total), parentPays: Number((line as any).parent_pays) };
      } else if (inv.hold_reason && (inv.held_child_ids ?? []).includes(child.id)) {
        invoiceLine = { invoiceId: inv.id, invoiceNumber: inv.invoice_number, status: inv.status, held: true, feeTotal: 0, parentPays: 0 };
      }
    }
  }

  const waivers = ((waiverRes as any).error ? [] : ((waiverRes as any).data ?? [])).map((w: any) => ({
    id: w.id,
    week_start: String(w.week_start).slice(0, 10),
    kind: w.kind,
    amount: w.amount === null ? null : Number(w.amount),
    reason: w.reason,
    public_reason: w.public_reason ?? null,
    created_at: w.created_at,
    created_by_name: w.created_by ? names.get(w.created_by)?.full_name ?? null : null,
    revoked: !!w.revoked_at,
  }));

  const eff = [input.agreement?.effective_from, input.booking?.effective_from].filter(Boolean).sort() as string[];
  return {
    childId: child.id,
    childName: child.full_name,
    weekStart,
    thisWeek,
    agreementsReady: inputs.agreementsReady,
    canEdit: profile?.role === "admin" && inputs.agreementsReady,
    agreement: input.agreement,
    booking: input.booking,
    agreements,
    bookings: input.bookings,
    ctx: input.ctx,
    usual: calculateFee(input.agreement, input.booking, input.ctx, "usual"),
    week: calculateFee(input.agreement, input.booking, input.ctx, "week"),
    waivers,
    invoiceLine,
    effectiveFrom: eff.length ? eff[eff.length - 1] : null,
  };
}

// ---------------------------------------------------------------------------
// 20 Hours ECE review — who to check, drafts to recalculate, and issued
// invoices the old age-based rule may have affected (listed, never changed).
// ---------------------------------------------------------------------------

export type EceReviewChild = {
  id: string;
  name: string;
  familyName: string | null;
  ageText: string;
  status: "to_confirm" | "needs_checking" | "verified";
  eceStatus: import("@/lib/fees/agreement").EceStatus;
  problems: string[];
  feeType: "hourly" | "fixed";
};

export type EceReviewInvoice = {
  id: string;
  number: string;
  familyName: string;
  weekStart: string;
  status: string;
  hold: string | null;
  total: number;
  children: Array<{ name: string; feeTotal: number }>;
};

export type EceReview = {
  weekStart: string;
  agreementsReady: boolean;
  children: EceReviewChild[];
  drafts: EceReviewInvoice[];
  issued: EceReviewInvoice[];
};

export async function getEceReview(weekStart: string): Promise<EceReview> {
  const supabase = createClient();
  const { getChildrenList } = await import("@/lib/data/children");
  // Children who start after this week aren't part of it.
  const { startsByWeekEnd } = await import("@/lib/attending");
  const kids = (await getChildrenList({ status: "active" })).filter((k) => startsByWeekEnd(k.start_date, weekStart));
  const inputs = await loadFeeInputs(kids, weekStart);
  const children: EceReviewChild[] = [];
  for (const k of kids) {
    const input = inputs.byChild.get(k.id)!;
    const calc = calculateFee(input.agreement, input.booking, input.ctx, "week");
    const months = input.ctx.ageMonthsAtWeek;
    const recorded = calc.eceSource === "confirmed" || calc.eceSource === "not_using";
    if (calc.status !== "needs_checking" && !calc.needsConfirmation && !recorded) continue;
    children.push({
      id: k.id,
      name: k.full_name,
      familyName: (k as any).bill_payer_name ?? null,
      ageText: months === null ? "Age not recorded" : `${Math.floor(months / 12)} y ${months % 12} m`,
      status: calc.status === "needs_checking" ? "needs_checking" : calc.needsConfirmation ? "to_confirm" : "verified",
      eceStatus: calc.eceStatus,
      problems: calc.problems,
      feeType: calc.feeType,
    });
  }
  const order = { to_confirm: 0, needs_checking: 1, verified: 2 } as const;
  children.sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));

  // Invoices: drafts (can be recalculated) and issued ones to review.
  const { data: invRows } = await (supabase.from("invoices") as any).select("*").neq("status", "void").order("week_start_date", { ascending: false }).limit(500);
  const invs = (invRows ?? []) as any[];
  const ids = invs.map((i) => i.id);
  const payerIds = Array.from(new Set(invs.map((i) => i.bill_payer_id)));
  const [{ data: lines }, { data: payers }, { data: childRows }, agreementsRes] = await Promise.all([
    ids.length ? supabase.from("invoice_line_items").select("invoice_id, child_id, child_name, fee_total").in("invoice_id", ids) : Promise.resolve({ data: [] as any[] }),
    payerIds.length ? supabase.from("bill_payers").select("id, full_name").in("id", payerIds) : Promise.resolve({ data: [] as any[] }),
    supabase.from("children").select("id, date_of_birth, age_years, age_months, age_as_of, special_weekly_override, hourly_rate"),
    (supabase.from("child_fee_agreements") as any).select("*"),
  ]);
  const payerName = new Map(((payers ?? []) as any[]).map((p) => [p.id, p.full_name]));
  const childInfo = new Map(((childRows ?? []) as any[]).map((c) => [c.id, c]));
  const agreementsBy = new Map<string, FeeAgreement[]>();
  for (const r of ((agreementsRes as any).error ? [] : (agreementsRes as any).data ?? []) as any[]) {
    const list = agreementsBy.get(r.child_id) ?? [];
    list.push(agreementFromRow(r));
    agreementsBy.set(r.child_id, list);
  }
  const linesBy = new Map<string, any[]>();
  for (const l of (lines ?? []) as any[]) {
    const list = linesBy.get(l.invoice_id) ?? [];
    list.push(l);
    linesBy.set(l.invoice_id, list);
  }
  const toReview = (i: any): EceReviewInvoice => ({
    id: i.id,
    number: i.invoice_number,
    familyName: payerName.get(i.bill_payer_id) ?? "Family",
    weekStart: String(i.week_start_date).slice(0, 10),
    status: i.status,
    hold: i.hold_reason ?? null,
    total: Number(i.total_due),
    children: (linesBy.get(i.id) ?? []).map((l) => ({ name: l.child_name, feeTotal: Number(l.fee_total) })),
  });
  // Could the old rule have applied? A child aged 3+ that week, charged by the hour.
  const ageRuleCouldApply = (i: any) =>
    (linesBy.get(i.id) ?? []).some((l) => {
      const c = l.child_id ? childInfo.get(l.child_id) : null;
      if (!c) return false;
      const wk = String(i.week_start_date).slice(0, 10);
      const months = ageForWeek(c, wk).months;
      if (months !== null && months < 36) return false;
      const agreement = inEffect(agreementsBy.get(c.id) ?? [], wk);
      const fixed = agreement ? agreement.fee_type === "fixed" : c.special_weekly_override !== null;
      return !fixed;
    });
  const drafts = invs.filter((i) => i.status === "draft" && (i.hold_reason || (!i.recalculated_at && ageRuleCouldApply(i)))).map(toReview);
  const issued = invs.filter((i) => (i.status === "sent" || i.status === "paid") && ageRuleCouldApply(i)).map(toReview);
  return { weekStart, agreementsReady: inputs.agreementsReady, children, drafts, issued };
}
