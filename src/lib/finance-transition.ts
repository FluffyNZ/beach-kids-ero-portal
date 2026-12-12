// Starting Fees, Invoices and Statements in Earlydesk from a clean date.
//
// Everything here only WORKS OUT a comparison — nothing is written. The
// two weeks before the reference week are IDENTICAL COPIES of it (see
// lib/fee-week-copies.ts), worked out by the same fee calculation as Fees
// and invoices. Anything about those weeks that was actually different
// (a child who hadn't started, a closure, another booking on file) is
// listed separately for review and never changes a record.

import { calculateFee, DAYS, hoursOf, fmtHours, type BookingVersion, type FeeAgreement, type FeeContext } from "@/lib/fees/agreement";
import { startsByWeekEnd } from "@/lib/attending";
import { invoiceBalance, fmtDate } from "@/lib/finance-format";
import { EARLYDESK_START } from "@/lib/fee-week-copies";
import type { FamilyCredit, Invoice } from "@/lib/types";

export const TRANSITION = EARLYDESK_START;

const round2 = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) => `$${n.toFixed(2)}`;

export type TransitionChild = {
  id: string;
  full_name: string;
  room_name: string | null;
  bill_payer_id: string | null;
  bill_payer_name: string | null;
  start_date: string | null;
};

export type ChildInputs = { agreement: FeeAgreement | null; booking: BookingVersion | null; ctx: FeeContext };

/** Something about a copied week that was actually different at the time. */
export type Difference = {
  kind: "enrolment" | "eligibility" | "part_week" | "closure" | "booking" | "arrangement" | "attendance";
  text: string;
  /** Needs Ethan's decision before this family's week is invoiced. */
  decide: boolean;
};

export type ChildWeek = {
  childId: string;
  childName: string;
  roomName: string | null;
  /** Charged in the reference week (false = hasn't started yet). */
  included: boolean;
  status: "ok" | "estimate" | "needs_checking" | "not_started";
  feeTotal: number;
  /** WINZ applied to the fee (never more than the fee). */
  winz: number;
  /** WINZ on the child's record. */
  winzOnFile: number;
  parentPays: number;
  isFixed: boolean;
  countedHours: number;
  fundedHours: number;
  /** Why a fee can't be worked out, or the reference week's own notes. */
  notes: string[];
  /** For a copied week: what was actually different then. */
  differences: Difference[];
  /** For a copied week: what the family would pay on booked hours in that week's own circumstances, when it differs. */
  ownPays: number | null;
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

/** One child's reference-week charge, exactly as Fees shows it for that week. */
export function referenceCharge(child: TransitionChild, ref: ChildInputs, referenceWeek: string): ChildWeek {
  const base = { childId: child.id, childName: child.full_name, roomName: child.room_name, differences: [], ownPays: null };
  if (!startsByWeekEnd(child.start_date, referenceWeek)) {
    return { ...base, included: false, status: "not_started", feeTotal: 0, winz: 0, winzOnFile: 0, parentPays: 0, isFixed: false, countedHours: 0, fundedHours: 0, notes: [`Starts ${fmtDate(child.start_date)}`] };
  }
  const calc = calculateFee(ref.agreement, ref.booking, ref.ctx, "week");
  const ok = calc.status !== "needs_checking";
  const feeTotal = ok ? calc.feeTotal ?? 0 : 0;
  return {
    ...base,
    included: true,
    status: calc.status,
    feeTotal,
    winz: ok ? round2(Math.max(0, Math.min(calc.winz, feeTotal))) : 0,
    winzOnFile: calc.winz,
    parentPays: ok ? calc.parentPays ?? 0 : 0,
    isFixed: calc.feeType === "fixed",
    countedHours: calc.countedHours,
    fundedHours: calc.fundedHours,
    notes: [...calc.differences, ...(calc.status === "needs_checking" ? calc.problems : [])],
  };
}

/**
 * A copied week for one child: the reference week's charge, unchanged,
 * plus a list of what was actually different in that week. `own` is what
 * was on file for that week itself; it's only read, never used to bill.
 */
export function copiedCharge(child: TransitionChild, ref: ChildInputs, own: ChildInputs, week: string, referenceWeek: string): ChildWeek {
  const copy = referenceCharge(child, ref, referenceWeek);
  if (!copy.included) return copy;
  const differences: Difference[] = [];
  let ownPays: number | null = null;

  if (!startsByWeekEnd(child.start_date, week)) {
    differences.push({ kind: "enrolment", decide: true, text: `Hadn't started yet (started ${fmtDate(child.start_date)}). As an identical copy this week is charged ${money(copy.parentPays)}.` });
    ownPays = 0;
  } else {
    // The same arrangement on booked hours in that week's own circumstances (start date, closures, age).
    const ownCalc = calculateFee(ref.agreement, ref.booking, { ...own.ctx, actualHours: null }, "week");
    ownPays = ownCalc.status === "needs_checking" ? null : ownCalc.parentPays;
    if (child.start_date && child.start_date > week) {
      differences.push({ kind: "part_week", decide: false, text: `Started ${fmtDate(child.start_date)}, part-way through this week. Charged the full week as a copy.` });
    }
    for (const d of ownCalc.differences) differences.push({ kind: "closure", decide: false, text: d });
    if (ref.ctx.turnsThreeOn && ref.ctx.turnsThreeOn > week && ref.ctx.turnsThreeOn <= addDays(referenceWeek, 4) && copy.fundedHours > 0) {
      differences.push({ kind: "eligibility", decide: true, text: `Turned 3 on ${fmtDate(ref.ctx.turnsThreeOn)}: the copy applies ${fmtHours(copy.fundedHours)} of 20 Hours ECE to a week when they may not have been eligible.` });
    }
    if (own.booking && !sameTimes(own.booking, ref.booking)) {
      differences.push({ kind: "booking", decide: false, text: `The booking on file for that week was ${fmtHours(bookedHours(own.booking))} a week; the copy uses the reference week's ${fmtHours(bookedHours(ref.booking))}.` });
    }
    if (own.agreement?.effective_from && own.agreement.id !== ref.agreement?.id) {
      differences.push({ kind: "arrangement", decide: false, text: `A fee arrangement dated ${fmtDate(own.agreement.effective_from)} is on file for that week; the copy uses the reference week's.` });
    }
    if (own.ctx.actualHours) differences.push({ kind: "attendance", decide: false, text: "Attendance hours are recorded for this week; they're left as they are and not used." });
  }
  if (ref.ctx.actualHours) {
    const booked = calculateFee(ref.agreement, ref.booking, { ...ref.ctx, actualHours: null }, "week");
    if (Math.abs(copy.countedHours - booked.countedHours) > 0.004) {
      differences.push({ kind: "attendance", decide: false, text: `The reference week is on confirmed hours (${fmtHours(copy.countedHours)}), not the booked ${fmtHours(booked.countedHours)}; the copy uses the same confirmed hours.` });
    }
  }
  if (ownPays !== null && Math.abs(ownPays - copy.parentPays) < 0.005) ownPays = null;
  return { ...copy, differences, ownPays };
}

// ---------------------------------------------------------------------------
// The side-by-side comparison
// ---------------------------------------------------------------------------

export type ExistingInvoice = { id: string; number: string; status: Invoice["status"]; total: number; balance: number | null };

export type FamilyWeek = {
  week: string;
  isReference: boolean;
  children: ChildWeek[];
  feeTotal: number;
  winz: number;
  /** What the family pays for the week (the fee calculation, whether or not it's invoiced yet). */
  familyPays: number;
  /** New historical charge proposed (0 for the reference week, or when an invoice already exists). */
  proposed: number;
  /** An invoice that already exists for this family and week (never duplicated). */
  existing: ExistingInvoice | null;
  /** A fee is an estimate or needs checking: confirm before this can be invoiced. */
  blocked: string[];
  /** Enrolment or eligibility differences that need Ethan's decision first. */
  decisions: string[];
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
  /** The copied weeks, then the reference week. */
  weeks: FamilyWeek[];
  /** All weeks show the same fee, WINZ and family-pays figures. */
  identical: boolean;
  /** Payments already recorded against invoices from the start date on. */
  paymentsRecorded: number;
  /** Payments recorded against invoices from before the start date (for review). */
  paymentsOnHistorical: number;
  /** Payment kept as family credit (for review — not adjusted). */
  credit: number;
  /** Opening + what stays owed from the start date on + the new charges. Credits aren't deducted. */
  proposedBalance: number;
  attention: string[];
};

export type WeekTotals = { week: string; isReference: boolean; families: number; familiesPay: number; winz: number; feeTotal: number; reconciles: boolean; proposed: number; invoices: number };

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
    /** One entry per week, copied weeks first, then the reference week. */
    weeks: WeekTotals[];
    /** Every week's figures match the reference week's. */
    identical: boolean;
    /** WINZ on children's records beyond the fees it covers, in the reference week. */
    winzUnused: number;
    paymentsRecorded: number;
    paymentsOnHistorical: number;
    credit: number;
    proposedBalance: number;
  };
  attention: Array<{ topic: string; items: string[] }>;
};

export type TransitionInput = {
  startDate: string;
  referenceWeek: string;
  historicalWeeks: string[];
  today: string;
  children: TransitionChild[];
  /** What's on file per week (reference week and each copied week), by child id. */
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
  const allWeeks = [...historicalWeeks, referenceWeek];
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
  const refInputs = input.inputs[referenceWeek];

  const families: FamilyPreview[] = [];
  for (const [key, kids] of Array.from(byFamily.entries())) {
    const billPayerId = key === NO_FAMILY ? null : key;
    const invoices = billPayerId ? input.invoices.filter((i) => i.bill_payer_id === billPayerId && i.status !== "void") : [];
    const attention: string[] = [];

    const weeks: FamilyWeek[] = allWeeks.map((week) => {
      const isReference = week === referenceWeek;
      const children = kids.map((c) => (isReference ? referenceCharge(c, refInputs.get(c.id)!, referenceWeek) : copiedCharge(c, refInputs.get(c.id)!, input.inputs[week].get(c.id)!, week, referenceWeek)));
      const charged = children.filter((c) => c.included);
      const inv = invoices.find((i) => i.week_start_date === week) ?? null;
      const familyPays = round2(charged.reduce((s, c) => s + c.parentPays, 0));
      return {
        week,
        isReference,
        children,
        feeTotal: round2(charged.reduce((s, c) => s + c.feeTotal, 0)),
        winz: round2(charged.reduce((s, c) => s + c.winz, 0)),
        familyPays,
        proposed: isReference || inv || !billPayerId ? 0 : familyPays,
        existing: inv ? existingOf(inv) : null,
        blocked: charged.filter((c) => c.status === "estimate" || c.status === "needs_checking").map((c) => `${c.childName}: ${c.status === "estimate" ? "20 Hours ECE not confirmed (estimate)" : "fee needs checking"}`),
        decisions: charged.flatMap((c) => c.differences.filter((d) => d.decide).map((d) => `${c.childName}: ${d.text}`)),
      };
    });

    const owed = invoices.filter(isOwed);
    const historical = invoices.filter((i) => i.week_start_date < startDate && (isOwed(i) || i.status === "draft"));
    const kept = owed.filter((i) => i.week_start_date >= startDate);
    const sum = (list: Invoice[]) => round2(list.reduce((s, i) => s + (invoiceBalance(i) ?? 0), 0));
    const paid = (list: Invoice[]) => round2(list.reduce((s, i) => s + (i.paid_amount ?? 0), 0));
    const credit = round2(input.credits.filter((c) => c.billPayerId === billPayerId).reduce((s, c) => s + c.amount, 0));
    const paymentsOnHistorical = paid(invoices.filter((i) => i.week_start_date < startDate));
    const copied = weeks.filter((w) => !w.isReference);
    const reference = weeks[weeks.length - 1];

    const newCharges = round2(copied.reduce((s, w) => s + w.proposed, 0));
    if (!billPayerId && kids.length) attention.push("No family account: these children can't be invoiced until they're linked to one.");
    for (const w of copied) {
      if (w.existing) attention.push(`Week of ${fmtDate(w.week)} already has ${w.existing.number} (${w.existing.status}) — no new invoice.`);
      if (w.blocked.length && !w.existing) attention.push(`Week of ${fmtDate(w.week)}: ${w.blocked.join("; ")}.`);
      for (const d of w.decisions) if (!w.existing) attention.push(`Week of ${fmtDate(w.week)} — your decision needed. ${d}`);
    }
    if (credit > 0) attention.push(`Has ${money(credit)} kept as family credit — for your review, not adjusted.`);
    if (paymentsOnHistorical > 0) attention.push(`${money(paymentsOnHistorical)} of payments are recorded against invoices from before the start date — for your review.`);

    // A family with no active children and nothing owing, owed back or invoiced in these weeks has nothing to show.
    const outstandingNow = sum(owed);
    if (kids.length === 0 && outstandingNow === 0 && historical.length === 0 && credit === 0 && paymentsOnHistorical === 0 && !weeks.some((w) => w.existing)) continue;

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
      identical: copied.every((w) => w.feeTotal === reference.feeTotal && w.winz === reference.winz && w.familyPays === reference.familyPays),
      paymentsRecorded: paid(invoices.filter((i) => i.week_start_date >= startDate)),
      paymentsOnHistorical,
      credit,
      proposedBalance: round2(sum(kept) + newCharges),
      attention,
    });
  }
  families.sort((a, b) => (a.billPayerId ? 0 : 1) - (b.billPayerId ? 0 : 1) || a.familyName.localeCompare(b.familyName));

  const linked = families.filter((f) => f.billPayerId);
  const total = (f: (x: FamilyPreview) => number, list = families) => round2(list.reduce((s, x) => s + f(x), 0));
  const weekTotals: WeekTotals[] = allWeeks.map((week, i) => {
    const familiesPay = total((f) => f.weeks[i].familyPays, linked);
    const winz = total((f) => f.weeks[i].winz, linked);
    const feeTotal = total((f) => f.weeks[i].feeTotal, linked);
    return {
      week,
      isReference: week === referenceWeek,
      families: linked.filter((f) => f.weeks[i].children.some((c) => c.included)).length,
      familiesPay,
      winz,
      feeTotal,
      reconciles: Math.abs(familiesPay + winz - feeTotal) < 0.005,
      proposed: total((f) => f.weeks[i].proposed),
      invoices: families.filter((f) => f.weeks[i].proposed > 0).length,
    };
  });
  const refTotals = weekTotals[weekTotals.length - 1];
  const totals: TransitionPreview["totals"] = {
    families: linked.length,
    outstandingNow: total((f) => f.outstandingNow),
    overdueNow: total((f) => f.overdueNow),
    historicalToRemove: total((f) => f.historicalToRemove),
    opening: 0,
    weeks: weekTotals,
    identical: weekTotals.every((w) => w.families === refTotals.families && w.familiesPay === refTotals.familiesPay && w.winz === refTotals.winz && w.feeTotal === refTotals.feeTotal),
    winzUnused: round2(linked.reduce((s, f) => s + f.weeks[allWeeks.length - 1].children.filter((c) => c.included && c.status !== "needs_checking").reduce((n, c) => n + Math.max(0, c.winzOnFile - c.winz), 0), 0)),
    paymentsRecorded: total((f) => f.paymentsRecorded),
    paymentsOnHistorical: total((f) => f.paymentsOnHistorical),
    credit: total((f) => f.credit),
    proposedBalance: total((f) => f.proposedBalance),
  };

  // Everything that needs a look, by topic.
  const topics = new Map<string, string[]>();
  const add = (topic: string, item: string) => {
    const list = topics.get(topic) ?? [];
    if (!list.includes(item)) topics.set(topic, [...list, item]);
  };
  const TOPIC: Record<Difference["kind"], string> = {
    enrolment: "Enrolment differences — your decision needed before these are invoiced",
    eligibility: "20 Hours ECE eligibility differences — your decision needed before these are invoiced",
    part_week: "Started part-way through a week (charged the full week as a copy)",
    closure: "Closures in the copied weeks (charged in full as a copy)",
    booking: "Bookings on file were different then (the copy uses the reference week's)",
    arrangement: "A different fee arrangement is on file for that week (the copy uses the reference week's)",
    attendance: "Attendance and confirmed hours",
  };
  const closures = new Map<string, { count: number; saving: number; example: string }>();
  for (const f of families) {
    if (!f.billPayerId && f.children.length) add("No family account", `${f.children.join(", ")} — can't be invoiced until linked to a family account.`);
    f.weeks.forEach((w) => {
      for (const c of w.children) {
        const who = `${c.childName} (${f.familyName})`;
        if (w.isReference) {
          if (c.status === "not_started") add("Not started by the reference week (not in any of these weeks)", `${who}: ${c.notes[0]}.`);
          if (c.status === "estimate") add("20 Hours ECE not confirmed", `${who}: the fee is an estimate until the allocation is confirmed. No historical invoice is created until then.`);
          if (c.status === "needs_checking") add("Fee needs checking", `${who}: ${c.notes.join(" ") || "the fee can't be worked out."}`);
          if (c.included && c.winzOnFile > c.winz + 0.004) add("WINZ on file is more than the fee", `${who}: ${money(c.winzOnFile)} a week on file, fee ${money(c.feeTotal)} — ${money(round2(c.winzOnFile - c.winz))} isn't used. Check the fee or the subsidy amount.`);
          continue;
        }
        const closureLines = c.differences.filter((d) => d.kind === "closure");
        if (closureLines.length) {
          const entry = closures.get(w.week) ?? { count: 0, saving: 0, example: closureLines[0].text.replace(/ — [^—]*(fewer|more) than booked\.$/, "").replace(/ \(the fixed weekly fee doesn't change\)\.?$/, "") };
          entry.count += 1;
          if (c.ownPays !== null && c.differences.every((d) => d.kind === "closure" || d.kind === "attendance")) entry.saving = round2(entry.saving + Math.max(0, c.parentPays - c.ownPays));
          closures.set(w.week, entry);
        }
        for (const d of c.differences) {
          if (d.kind === "closure") continue;
          add(TOPIC[d.kind], d.kind === "attendance" && /reference week/.test(d.text) ? `${who}: ${d.text}` : `${who}, week of ${fmtDate(w.week)}: ${d.text}`);
        }
      }
      if (w.existing && !w.isReference) add("Already invoiced (no duplicate will be made)", `${f.familyName}, week of ${fmtDate(w.week)}: ${w.existing.number} (${w.existing.status}, ${money(w.existing.total)}).`);
    });
    for (const h of f.historicalInvoices) {
      add(
        "Invoices from before the start date",
        `${f.familyName}: ${h.number}, week of ${fmtDate(h.week)}, ${h.status}${h.balance ? `, ${money(h.balance)} owing` : ""}${h.hasPayments ? " — has payments matched to it; review before it's set aside" : ""}.`
      );
    }
    if (f.credit > 0) add("Credits and advance payments (for your review)", `${f.familyName}: ${money(f.credit)} kept as family credit.`);
    if (f.paymentsOnHistorical > 0) add("Credits and advance payments (for your review)", `${f.familyName}: ${money(f.paymentsOnHistorical)} paid against invoices from before the start date.`);
    if (f.billPayerId && !f.hasEmail && f.children.length) add("No email address (needed to send the current week's invoice)", f.familyName);
  }
  for (const [week, c] of Array.from(closures.entries())) {
    add(
      TOPIC.closure,
      `Week of ${fmtDate(week)}: ${c.count} ${c.count === 1 ? "child has" : "children have"} booked time when the centre was closed (${c.example}). As an identical copy it's charged in full; leaving it out would come to about ${money(c.saving)} less across those families.`
    );
  }
  for (const l of input.leavers) add("Left on or after the start date (not charged here)", `${l.full_name}${l.family ? ` (${l.family})` : ""}: left ${fmtDate(l.leaving_date)}.`);

  return { startDate, referenceWeek, historicalWeeks: [...historicalWeeks], families, totals, attention: Array.from(topics.entries()).map(([topic, items]) => ({ topic, items })) };
}

// ---------------------------------------------------------------------------
// What applying the preview would do (still nothing is written here).
// ---------------------------------------------------------------------------

/** The rules Ethan agreed on 13 December 2026 — shown on the page beside the figures. */
export const TRANSITION_RULES = [
  "The weeks of 23 and 30 November are identical copies of the week of 7 December as Fees shows it: booked days and hours, 20 Hours ECE allocations, rates, WINZ, discounts, free sessions and totals.",
  "Only the billing dates differ. No attendance record, fee arrangement or 20 Hours ECE attestation is written or backdated, and no funding claim is touched.",
  "Current and future weeks are not affected.",
  "What was actually different in those weeks (a child who hadn't started, a closure, another booking on file) is listed for review. Enrolment and eligibility differences wait for your decision before they're invoiced.",
  "A fee that's still an estimate (20 Hours ECE not confirmed) is confirmed first — no invoice is created for it until then.",
  "Historical invoices are dated the day they're created and due 7 days later. They aren't emailed, and payments are only ever matched by you.",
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
  /** Weeks not created yet: a fee must be confirmed first, or a difference needs Ethan's decision. */
  waiting: Array<{ familyName: string; week: string; reasons: string[]; decision: boolean }>;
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
      if (w.isReference || w.existing) continue;
      if (w.blocked.length || w.decisions.length) {
        waiting.push({ familyName: f.familyName, week: w.week, reasons: [...w.blocked, ...w.decisions], decision: w.decisions.length > 0 });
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
