// Starting Fees, Invoices and Statements in Earlydesk from a clean date.
//
// Everything here only WORKS OUT a preview — nothing is written. The two
// weeks before the reference week are charged with the reference week's
// fee arrangements (bookings, rates, 20 Hours ECE, discounts, fixed fees),
// in each week's own circumstances (start dates, closures, age), using the
// same fee calculation as Fees and invoices.

import { calculateFee, DAYS, hoursOf, fmtHours, type BookingVersion, type FeeAgreement, type FeeContext } from "@/lib/fees/agreement";
import { startsByWeekEnd } from "@/lib/attending";
import { invoiceBalance, fmtDate } from "@/lib/finance-format";
import type { FamilyCredit, Invoice } from "@/lib/types";

export const TRANSITION = {
  /** Earlydesk's first financial day: every family account owes $0 before it. */
  startDate: "2026-11-23",
  /** The week whose fee arrangements are used for the weeks being recreated. */
  referenceWeek: "2026-12-07",
  /** The weeks (Mondays) to recreate. */
  historicalWeeks: ["2026-11-23", "2026-11-30"],
} as const;

const round2 = (n: number) => Math.round(n * 100) / 100;

export type TransitionChild = {
  id: string;
  full_name: string;
  room_name: string | null;
  bill_payer_id: string | null;
  bill_payer_name: string | null;
  start_date: string | null;
};

export type ChildInputs = { agreement: FeeAgreement | null; booking: BookingVersion | null; ctx: FeeContext };

export type ChildWeek = {
  childId: string;
  childName: string;
  roomName: string | null;
  /** Charged in this week at all (false = hadn't started). */
  included: boolean;
  status: "ok" | "estimate" | "needs_checking" | "not_started";
  feeTotal: number;
  winz: number;
  /** What the family pays for this child this week (0 if not included or it needs checking). */
  parentPays: number;
  /** What the family pays for this child in the reference week. */
  referencePays: number | null;
  isFixed: boolean;
  /** Why this week isn't simply the reference week again. */
  notes: string[];
  /** What it would be with the booking or dated arrangement recorded for that week itself. */
  alternative: { label: string; parentPays: number | null } | null;
};

function bookedHours(b: BookingVersion | null): number {
  if (!b) return 0;
  return round2(DAYS.reduce((s, d) => s + hoursOf(b.times[d].start, b.times[d].end), 0));
}

function sameTimes(a: BookingVersion | null, b: BookingVersion | null): boolean {
  if (!a || !b) return a === b;
  return DAYS.every((d) => (a.times[d].start ?? "").slice(0, 5) === (b.times[d].start ?? "").slice(0, 5) && (a.times[d].end ?? "").slice(0, 5) === (b.times[d].end ?? "").slice(0, 5));
}

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** One child's reference-week charge (as Fees shows it for that week). */
export function referenceCharge(child: TransitionChild, ref: ChildInputs, referenceWeek: string): ChildWeek {
  const base = { childId: child.id, childName: child.full_name, roomName: child.room_name, alternative: null };
  if (!startsByWeekEnd(child.start_date, referenceWeek)) {
    return { ...base, included: false, status: "not_started", feeTotal: 0, winz: 0, parentPays: 0, referencePays: null, isFixed: false, notes: [`Starts ${fmtDate(child.start_date)}`] };
  }
  const calc = calculateFee(ref.agreement, ref.booking, ref.ctx, "week");
  const ok = calc.status !== "needs_checking";
  return {
    ...base,
    included: true,
    status: calc.status,
    feeTotal: ok ? calc.feeTotal ?? 0 : 0,
    winz: ok ? calc.winz : 0,
    parentPays: ok ? calc.parentPays ?? 0 : 0,
    referencePays: calc.parentPays,
    isFixed: calc.feeType === "fixed",
    notes: [...calc.differences, ...(calc.status === "needs_checking" ? calc.problems : [])],
  };
}

/**
 * One child's charge for a week being recreated: the reference week's fee
 * arrangement and booking, in that week's own circumstances. `own` is what
 * was in effect for that week itself (used only to flag differences).
 */
export function historicalCharge(child: TransitionChild, ref: ChildInputs, own: ChildInputs, week: string, referenceWeek: string): ChildWeek {
  const reference = referenceCharge(child, ref, referenceWeek);
  const base = { childId: child.id, childName: child.full_name, roomName: child.room_name };
  if (!startsByWeekEnd(child.start_date, week)) {
    return {
      ...base,
      included: false,
      status: "not_started",
      feeTotal: 0,
      winz: 0,
      parentPays: 0,
      referencePays: reference.included ? reference.referencePays : null,
      isFixed: reference.isFixed,
      notes: [`Hadn't started yet (started ${fmtDate(child.start_date)}) — not charged this week.`],
      alternative: null,
    };
  }
  // Booked hours, not confirmed attendance: Beach Kids charges by booking.
  const ctx: FeeContext = { ...own.ctx, actualHours: null };
  const calc = calculateFee(ref.agreement, ref.booking, ctx, "week");
  const ok = calc.status !== "needs_checking";
  const notes: string[] = [];
  if (child.start_date && child.start_date > week) {
    notes.push(`Started ${fmtDate(child.start_date)}, part-way through this week${calc.feeType === "fixed" ? " — the fixed weekly fee is charged in full" : ""}.`);
  }
  notes.push(...calc.differences);
  if (calc.status === "needs_checking") notes.push(...calc.problems);
  if (ref.ctx.turnsThreeOn && ref.ctx.turnsThreeOn > week && ref.ctx.turnsThreeOn <= addDays(referenceWeek, 4)) {
    notes.push(`Turned 3 on ${fmtDate(ref.ctx.turnsThreeOn)}, so 20 Hours ECE applies differently this week.`);
  }
  if (own.ctx.actualHours) notes.push("Hours were confirmed for this week; booked hours are used instead.");
  // The reference week itself may be on confirmed hours that aren't the booking.
  if (ref.ctx.actualHours && reference.included) {
    const booked = calculateFee(ref.agreement, ref.booking, { ...ref.ctx, actualHours: null }, "week");
    const confirmed = calculateFee(ref.agreement, ref.booking, ref.ctx, "week");
    if (Math.abs(confirmed.countedHours - booked.countedHours) > 0.004) {
      notes.push(
        `Confirmed hours in the reference week (${fmtHours(confirmed.countedHours)}) aren't the booked hours (${fmtHours(booked.countedHours)}). Booked hours are used here${
          booked.parentPays !== null && confirmed.parentPays !== null && Math.abs(booked.parentPays - confirmed.parentPays) > 0.004 ? `: $${booked.parentPays.toFixed(2)} a week on bookings, $${confirmed.parentPays.toFixed(2)} on the confirmed hours` : ""
        }.`
      );
    }
  }
  if (ref.ctx.waiver) notes.push("The reference week has a one-off fee waiver, which isn't copied to this week.");

  // What was recorded for that week itself, where it differs.
  let alternative: ChildWeek["alternative"] = null;
  const bookingDiffers = Boolean(own.booking) && !sameTimes(own.booking, ref.booking);
  const datedAgreement = Boolean(own.agreement?.effective_from) && own.agreement?.id !== ref.agreement?.id;
  if (bookingDiffers || datedAgreement) {
    const altCalc = calculateFee(datedAgreement ? own.agreement : ref.agreement, bookingDiffers ? own.booking : ref.booking, ctx, "week");
    const what = [
      bookingDiffers ? `the booking then (${fmtHours(bookedHours(own.booking))} a week; ${fmtHours(bookedHours(ref.booking))} in the reference week)` : null,
      datedAgreement ? `the fee arrangement recorded from ${fmtDate(own.agreement?.effective_from ?? null)}` : null,
    ].filter(Boolean);
    alternative = { label: `With ${what.join(" and ")}`, parentPays: altCalc.status === "needs_checking" ? null : altCalc.parentPays };
    if (bookingDiffers) notes.push(`Booking was different then: ${fmtHours(bookedHours(own.booking))} a week, now ${fmtHours(bookedHours(ref.booking))}. The reference week's booking is used.`);
    if (datedAgreement) notes.push(`A different fee arrangement is recorded from ${fmtDate(own.agreement?.effective_from ?? null)}. The reference week's arrangement is used.`);
  }
  const parentPays = ok ? calc.parentPays ?? 0 : 0;
  if (reference.included && ok && reference.referencePays !== null && Math.abs(parentPays - reference.referencePays) > 0.004 && notes.length === 0) {
    notes.push("Differs from the reference week.");
  }
  return {
    ...base,
    included: true,
    status: calc.status,
    feeTotal: ok ? calc.feeTotal ?? 0 : 0,
    winz: ok ? calc.winz : 0,
    parentPays,
    referencePays: reference.included ? reference.referencePays : null,
    isFixed: calc.feeType === "fixed",
    notes,
    alternative,
  };
}

// ---------------------------------------------------------------------------
// The reconciliation preview
// ---------------------------------------------------------------------------

export type ExistingInvoice = { id: string; number: string; status: Invoice["status"]; total: number; balance: number | null };

export type FamilyWeek = {
  week: string;
  children: ChildWeek[];
  /** New charge proposed for this week (0 when an invoice already exists). */
  proposed: number;
  /** What the week comes to from the fee calculation, whether or not it's already invoiced. */
  calculated: number;
  reference: number;
  /** An invoice that already exists for this family and week (never duplicated). */
  existing: ExistingInvoice | null;
  /** A fee is an estimate or needs checking: confirm before this can be invoiced. */
  blocked: string[];
};

export type FamilyPreview = {
  key: string;
  billPayerId: string | null;
  familyName: string;
  hasEmail: boolean;
  children: string[];
  /** Owed today (sent invoices not fully paid, any week). */
  outstandingNow: number;
  overdueNow: number;
  /** Part of that from weeks before the start date — proposed for removal. */
  historicalToRemove: number;
  historicalInvoices: Array<ExistingInvoice & { week: string; hasPayments: boolean }>;
  /** Always 0: the opening amount owing at the start date. */
  opening: number;
  weeks: FamilyWeek[];
  /** Payments already recorded against invoices from the start date on. */
  paymentsRecorded: number;
  /** Payments recorded against invoices from before the start date (for review). */
  paymentsOnHistorical: number;
  /** Payment kept as family credit (for review — not adjusted). */
  credit: number;
  /** Opening + what stays owed from the start date on + the new charges. Credits aren't deducted. */
  proposedBalance: number;
  current: { week: string; amount: number; existing: ExistingInvoice | null; blocked: string[]; children: ChildWeek[] };
  attention: string[];
};

export type TransitionPreview = {
  startDate: string;
  referenceWeek: string;
  historicalWeeks: string[];
  families: FamilyPreview[];
  totals: {
    families: number;
    outstandingNow: number;
    overdueNow: number;
    historicalToRemove: number;
    opening: number;
    weeks: Array<{ week: string; proposed: number; reference: number; invoices: number }>;
    paymentsRecorded: number;
    paymentsOnHistorical: number;
    credit: number;
    proposedBalance: number;
    current: number;
  };
  attention: Array<{ topic: string; items: string[] }>;
};

export type TransitionInput = {
  startDate: string;
  referenceWeek: string;
  historicalWeeks: string[];
  today: string;
  children: TransitionChild[];
  /** Fee inputs per week (reference week and each historical week), by child id. */
  inputs: Record<string, Map<string, ChildInputs>>;
  invoices: Invoice[];
  credits: FamilyCredit[];
  emails: Map<string, string | null>;
  /** Children who left on or after the start date (not charged here). */
  leavers: Array<{ full_name: string; leaving_date: string | null; family: string | null }>;
};

const NO_FAMILY = "no-family-account";

export function buildTransitionPreview(input: TransitionInput): TransitionPreview {
  const { startDate, referenceWeek, historicalWeeks, today } = input;
  const byFamily = new Map<string, TransitionChild[]>();
  for (const c of input.children) {
    const key = c.bill_payer_id ?? NO_FAMILY;
    byFamily.set(key, [...(byFamily.get(key) ?? []), c]);
  }
  // Family accounts with invoices or credit but no active children still appear.
  const names = new Map<string, string>();
  for (const c of input.children) if (c.bill_payer_id) names.set(c.bill_payer_id, c.bill_payer_name ?? "Family account");
  for (const inv of input.invoices) {
    if (inv.status === "void") continue;
    if (!byFamily.has(inv.bill_payer_id)) byFamily.set(inv.bill_payer_id, []);
    if (!names.has(inv.bill_payer_id)) names.set(inv.bill_payer_id, inv.bill_payer_name);
  }
  for (const c of input.credits) if (!byFamily.has(c.billPayerId)) byFamily.set(c.billPayerId, []);

  const existingOf = (inv: Invoice): ExistingInvoice => ({ id: inv.id, number: inv.invoice_number, status: inv.status, total: inv.total_due, balance: invoiceBalance(inv) });
  const isOwed = (inv: Invoice) => (inv.status === "sent" || inv.status === "paid") && (invoiceBalance(inv) ?? 0) > 0;

  const families: FamilyPreview[] = [];
  for (const [key, kids] of Array.from(byFamily.entries())) {
    const billPayerId = key === NO_FAMILY ? null : key;
    const invoices = billPayerId ? input.invoices.filter((i) => i.bill_payer_id === billPayerId && i.status !== "void") : [];
    const attention: string[] = [];

    const weekOf = (week: string, calc: (c: TransitionChild) => ChildWeek): FamilyWeek => {
      const children = kids.map(calc).filter((c) => c.included || c.status === "not_started");
      const inv = invoices.find((i) => i.week_start_date === week) ?? null;
      const calculated = round2(children.reduce((s, c) => s + c.parentPays, 0));
      const blocked = children
        .filter((c) => c.status === "estimate" || c.status === "needs_checking")
        .map((c) => `${c.childName}: ${c.status === "estimate" ? "20 Hours ECE not confirmed (estimate)" : "fee needs checking"}`);
      return {
        week,
        children,
        calculated,
        proposed: inv || !billPayerId ? 0 : calculated,
        reference: round2(children.reduce((s, c) => s + (c.referencePays ?? 0), 0)),
        existing: inv ? existingOf(inv) : null,
        blocked,
      };
    };

    const refInputs = input.inputs[referenceWeek];
    const weeks = historicalWeeks.map((week) =>
      weekOf(week, (c) => historicalCharge(c, refInputs.get(c.id)!, input.inputs[week].get(c.id)!, week, referenceWeek))
    );
    const cur = weekOf(referenceWeek, (c) => referenceCharge(c, refInputs.get(c.id)!, referenceWeek));

    const owed = invoices.filter(isOwed);
    const historical = invoices.filter((i) => i.week_start_date < startDate && (isOwed(i) || i.status === "draft"));
    const kept = owed.filter((i) => i.week_start_date >= startDate);
    const sum = (list: Invoice[]) => round2(list.reduce((s, i) => s + (invoiceBalance(i) ?? 0), 0));
    const paid = (list: Invoice[]) => round2(list.reduce((s, i) => s + (i.paid_amount ?? 0), 0));
    const credit = round2(input.credits.filter((c) => c.billPayerId === billPayerId).reduce((s, c) => s + c.amount, 0));
    const paymentsOnHistorical = paid(invoices.filter((i) => i.week_start_date < startDate));

    const newCharges = round2(weeks.reduce((s, w) => s + w.proposed, 0));
    if (!billPayerId && kids.length) attention.push("No family account: these children can't be invoiced until they're linked to one.");
    for (const w of weeks) {
      if (w.existing) attention.push(`Week of ${fmtDate(w.week)} already has ${w.existing.number} (${w.existing.status}) — no new charge.`);
      if (w.blocked.length && !w.existing) attention.push(`Week of ${fmtDate(w.week)}: ${w.blocked.join("; ")}.`);
    }
    if (credit > 0) attention.push(`Has $${credit.toFixed(2)} kept as family credit — for your review, not adjusted.`);
    if (paymentsOnHistorical > 0) attention.push(`$${paymentsOnHistorical.toFixed(2)} of payments are recorded against invoices from before the start date — for your review.`);

    // A family with no active children and nothing owing, owed back or invoiced in these weeks has nothing to show.
    const outstandingNow = sum(owed);
    if (kids.length === 0 && outstandingNow === 0 && historical.length === 0 && credit === 0 && paymentsOnHistorical === 0 && !weeks.some((w) => w.existing) && !cur.existing) continue;

    families.push({
      key,
      billPayerId,
      familyName: billPayerId ? names.get(billPayerId) ?? "Family account" : "No family account",
      hasEmail: billPayerId ? Boolean(input.emails.get(billPayerId)) : false,
      children: kids.map((c) => c.full_name),
      outstandingNow,
      overdueNow: sum(owed.filter((i) => Boolean(i.due_date && i.due_date < today))),
      historicalToRemove: sum(historical.filter(isOwed)),
      historicalInvoices: historical.map((i) => ({ ...existingOf(i), week: i.week_start_date, hasPayments: (i.paid_amount ?? 0) > 0 })),
      opening: 0,
      weeks,
      paymentsRecorded: paid(invoices.filter((i) => i.week_start_date >= startDate)),
      paymentsOnHistorical,
      credit,
      proposedBalance: round2(sum(kept) + newCharges),
      current: { week: referenceWeek, amount: cur.calculated, existing: cur.existing, blocked: cur.blocked, children: cur.children },
      attention,
    });
  }
  families.sort((a, b) => (a.billPayerId ? 0 : 1) - (b.billPayerId ? 0 : 1) || a.familyName.localeCompare(b.familyName));

  const total = (f: (x: FamilyPreview) => number) => round2(families.reduce((s, x) => s + f(x), 0));
  const totals: TransitionPreview["totals"] = {
    families: families.filter((f) => f.billPayerId).length,
    outstandingNow: total((f) => f.outstandingNow),
    overdueNow: total((f) => f.overdueNow),
    historicalToRemove: total((f) => f.historicalToRemove),
    opening: 0,
    weeks: historicalWeeks.map((week, i) => ({
      week,
      proposed: total((f) => f.weeks[i].proposed),
      reference: total((f) => (f.billPayerId ? f.weeks[i].reference : 0)),
      invoices: families.filter((f) => f.weeks[i].proposed > 0).length,
    })),
    paymentsRecorded: total((f) => f.paymentsRecorded),
    paymentsOnHistorical: total((f) => f.paymentsOnHistorical),
    credit: total((f) => f.credit),
    proposedBalance: total((f) => f.proposedBalance),
    current: total((f) => (f.billPayerId ? f.current.amount : 0)),
  };

  // Everything that needs a look, by topic.
  const topics = new Map<string, string[]>();
  const add = (topic: string, item: string) => topics.set(topic, [...(topics.get(topic) ?? []), item]);
  for (const f of families) {
    if (!f.billPayerId && f.children.length) add("No family account", `${f.children.join(", ")} — can't be invoiced until linked to a family account.`);
    f.weeks.forEach((w) => {
      for (const c of w.children) {
        const where = `${c.childName} (${f.familyName}), week of ${fmtDate(w.week)}`;
        if (c.status === "not_started") add("Hadn't started", `${where}: ${c.notes[0]}`);
        if (c.status === "estimate") add("20 Hours ECE not confirmed", `${where}: the fee is an estimate until the allocation is confirmed.`);
        if (c.status === "needs_checking") add("Fee needs checking", `${where}: ${c.notes.join(" ") || "the fee can't be worked out."}`);
        for (const n of c.notes) {
          if (c.status === "not_started" || c.status === "needs_checking") continue;
          const topic = /^Started /.test(n)
            ? "Started part-way through a week"
            : /Booking was different/.test(n)
            ? "Different bookings then"
            : /different fee arrangement/.test(n)
            ? "A different fee arrangement is recorded for that week"
            : /Turned 3/.test(n)
            ? "Turned 3 during this time"
            : /Confirmed hours in the reference week/.test(n)
            ? "Confirmed hours differ from the booking in the reference week"
            : /confirmed for this week|waiver/.test(n)
            ? "Other"
            : "Closures and reduced hours";
          const amounts = c.alternative && /different/.test(n) ? ` Charged here: $${c.parentPays.toFixed(2)}; ${c.alternative.label.toLowerCase()}: ${c.alternative.parentPays === null ? "can't be worked out" : `$${c.alternative.parentPays.toFixed(2)}`}.` : "";
          const versus = topic === "Closures and reduced hours" && c.referencePays !== null ? ` Charged here: $${c.parentPays.toFixed(2)} (reference week: $${c.referencePays.toFixed(2)}).` : "";
          add(topic, `${where}: ${n}${amounts}${versus}`);
        }
      }
      if (w.existing) add("Already invoiced (no duplicate will be made)", `${f.familyName}, week of ${fmtDate(w.week)}: ${w.existing.number} (${w.existing.status}, $${w.existing.total.toFixed(2)}).`);
    });
    for (const h of f.historicalInvoices) {
      add(
        "Invoices from before the start date",
        `${f.familyName}: ${h.number}, week of ${fmtDate(h.week)}, ${h.status}${h.balance ? `, $${h.balance.toFixed(2)} owing` : ""}${h.hasPayments ? " — has payments matched to it; review before it's set aside" : ""}.`
      );
    }
    if (f.credit > 0) add("Credits and advance payments (for your review)", `${f.familyName}: $${f.credit.toFixed(2)} kept as family credit.`);
    if (f.paymentsOnHistorical > 0) add("Credits and advance payments (for your review)", `${f.familyName}: $${f.paymentsOnHistorical.toFixed(2)} paid against invoices from before the start date.`);
    if (f.billPayerId && !f.hasEmail && f.children.length) add("No email address (needed to send the current week's invoice)", f.familyName);
  }
  for (const l of input.leavers) add("Left on or after the start date (not charged here)", `${l.full_name}${l.family ? ` (${l.family})` : ""}: left ${fmtDate(l.leaving_date)}.`);

  return { startDate, referenceWeek, historicalWeeks: [...historicalWeeks], families, totals, attention: Array.from(topics.entries()).map(([topic, items]) => ({ topic, items })) };
}

// ---------------------------------------------------------------------------
// What applying the preview would do (still nothing is written here).
// ---------------------------------------------------------------------------

/** The rules Ethan agreed on 13 December 2026 — shown on the page beside the figures. */
export const TRANSITION_RULES = [
  "Friday 4 December from 12pm (centre closed) isn't charged for hourly fees.",
  "The 7 December booking is used for both earlier weeks, even where the booking was different then.",
  "The 7 December fee arrangement is used, even where one dated 30 November is on file.",
  "Booked hours are used, not confirmed attendance.",
  "A fixed weekly fee is charged in full for a part week.",
  "A fee that's still an estimate (20 Hours ECE not confirmed) is confirmed first — no invoice is created for it until then.",
  "Historical invoices are dated the day they're created and due 7 days later. They aren't emailed.",
] as const;

export const TRANSITION_DUE_DAYS = 7;

export type PlannedInvoice = {
  billPayerId: string;
  familyName: string;
  week: string;
  subtotal: number;
  winzTotal: number;
  totalDue: number;
  lines: Array<{ child_id: string; child_name: string; room_name: string | null; fee_total: number; winz_payment: number; parent_pays: number }>;
};

export type TransitionPlan = {
  /** Historical invoices to create (issued, not emailed). */
  create: PlannedInvoice[];
  createTotal: number;
  /** Unpaid or draft invoices from before the start date to void (kept in the list, no longer owed). */
  setAside: Array<{ id: string; number: string; familyName: string; week: string; status: string; balance: number }>;
  setAsideTotal: number;
  /** From before the start date but with payments matched: left alone for review. */
  leftAlone: Array<{ id: string; number: string; familyName: string; balance: number }>;
  /** Weeks not created yet because a fee must be confirmed first. */
  waiting: Array<{ familyName: string; week: string; reasons: string[] }>;
  /** Identifies exactly these figures: applying is refused if they've changed since they were shown. */
  fingerprint: string;
};

function hash(text: string): string {
  let a = 5381;
  let b = 52711;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = (Math.imul(a, 33) ^ c) | 0;
    b = (Math.imul(b, 31) + c) | 0;
  }
  return `${(a >>> 0).toString(16).padStart(8, "0")}${(b >>> 0).toString(16).padStart(8, "0")}`;
}

export function transitionPlan(preview: TransitionPreview): TransitionPlan {
  const create: PlannedInvoice[] = [];
  const waiting: TransitionPlan["waiting"] = [];
  const setAside: TransitionPlan["setAside"] = [];
  const leftAlone: TransitionPlan["leftAlone"] = [];
  for (const f of preview.families) {
    if (!f.billPayerId) continue;
    for (const w of f.weeks) {
      if (w.existing) continue;
      if (w.blocked.length) {
        waiting.push({ familyName: f.familyName, week: w.week, reasons: w.blocked });
        continue;
      }
      if (w.proposed <= 0) continue;
      const lines = w.children
        .filter((c) => c.included && c.status === "ok")
        .map((c) => ({ child_id: c.childId, child_name: c.childName, room_name: c.roomName, fee_total: round2(c.feeTotal), winz_payment: round2(c.winz), parent_pays: round2(c.parentPays) }));
      create.push({
        billPayerId: f.billPayerId,
        familyName: f.familyName,
        week: w.week,
        subtotal: round2(lines.reduce((s, l) => s + l.fee_total, 0)),
        winzTotal: round2(lines.reduce((s, l) => s + l.winz_payment, 0)),
        totalDue: round2(lines.reduce((s, l) => s + l.parent_pays, 0)),
        lines,
      });
    }
    for (const h of f.historicalInvoices) {
      if (h.hasPayments) leftAlone.push({ id: h.id, number: h.number, familyName: f.familyName, balance: h.balance ?? 0 });
      else setAside.push({ id: h.id, number: h.number, familyName: f.familyName, week: h.week, status: h.status, balance: h.balance ?? 0 });
    }
  }
  const fingerprint = hash(
    JSON.stringify([
      preview.startDate,
      preview.referenceWeek,
      create.map((c) => [c.billPayerId, c.week, c.totalDue, c.lines.map((l) => [l.child_id, l.fee_total, l.winz_payment, l.parent_pays])]),
      setAside.map((s) => [s.id, s.status, s.balance]),
    ])
  );
  return {
    create,
    createTotal: round2(create.reduce((s, c) => s + c.totalDue, 0)),
    setAside,
    setAsideTotal: round2(setAside.reduce((s, x) => s + x.balance, 0)),
    leftAlone,
    waiting,
    fingerprint,
  };
}
