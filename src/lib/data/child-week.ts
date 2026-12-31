import "server-only";
// One child's week for their profile (p213). Reads only what the week on
// show needs: this child and their siblings on the same family account, the
// one invoice for that week, and (for the family figures) that family's own
// invoices and credit. Never the whole centre's invoice history.
//
// The portal is for management logins only. Money is read only when the
// login is a management one; nothing financial is put in the result otherwise.

import { createClient } from "@/lib/supabase/server";
import { getChildrenList } from "@/lib/data/children";
import { getCurrentProfile } from "@/lib/data/profiles";
import { isManagementRole } from "@/lib/access";
import { loadFeeInputs } from "@/lib/data/fee-agreements";
import { readWeekAbsences } from "@/lib/data/absence-records";
import { getInvoicesList } from "@/lib/data/invoices";
import { familyCreditsChecked, pendingPaymentsByFamily } from "@/lib/data/reminder-checks";
import { accountBalances } from "@/lib/finance-ledger";
import { invoiceBalance } from "@/lib/finance-format";
import { deliveryState, type DeliveryState } from "@/lib/invoices/workflow";
import { calcUsual, calcWeek, familyTotal, moneyOf, stamp, weekDays, type AwayOnDay, type ChildMoney, type FamilyMember, type WeekDay } from "@/lib/children/child-week";
import { inEffect, round2, type BookingVersion, type FeeAgreement, type FeeCalc } from "@/lib/fees/agreement";
import { addDays, nzTodayDateString } from "@/lib/utils";
import type { Invoice } from "@/lib/types";

export type WeekInvoice = {
  id: string;
  number: string;
  stage: DeliveryState;
  /** Draft, approved or scheduled: not issued yet, so not part of what's owed. */
  unissued: boolean;
  total: number;
  paid: number;
  emailed: boolean;
  held: string | null;
  /** A fee on the draft was changed by hand. */
  edited: boolean;
  lines: Array<{ childId: string | null; childName: string; share: number; feeTotal: number }>;
};

export type ChildInvoiceRow = {
  id: string;
  number: string;
  weekStart: string;
  stage: DeliveryState;
  unissued: boolean;
  /** This child's share on the invoice; null when their fee was on hold. */
  childShare: number | null;
  familyTotal: number;
  paid: number;
  balance: number | null;
  emailedTo: boolean;
  writtenOff: number;
};

export type FamilyAccountNow = {
  /** Issued and still unpaid. */
  unpaid: number;
  unpaidCount: number;
  /** Payments kept as family credit, not yet put against an invoice. */
  credit: number;
  toPayNow: number;
  creditRemaining: number;
  /** Credit or a bank payment is waiting for a person, so reminders are held. */
  remindersHeld: boolean;
  checked: boolean;
};

export type ChildWeek = {
  weekStart: string;
  thisWeek: string;
  today: string;
  canSeeMoney: boolean;
  /** An admin login: can decide fee treatment, waive and change agreements. */
  isAdmin: boolean;
  member: FamilyMember;
  days: WeekDay[];
  away: AwayOnDay[];
  calc: FeeCalc;
  usual: FeeCalc;
  bookings: BookingVersion[];
  /** Booking changes that start after the week on show. */
  upcoming: BookingVersion[];
  agreement: FeeAgreement | null;
  /** Fees can't be relied on (absences, pauses or waivers couldn't be read). */
  unverified: string | null;
  money: {
    child: ChildMoney;
    usualShare: number | null;
    siblings: ChildMoney[];
    family: { id: string; name: string } | null;
    /** Every child's share for the week, recalculated now. */
    familyNow: number | null;
    invoice: WeekInvoice | null;
    account: FamilyAccountNow | null;
    /** This child's line on each of the family's invoices, newest first. */
    history: ChildInvoiceRow[];
  } | null;
  /** What a preview was based on: checked again before anything is saved. */
  stamp: string;
};

type ProfileChild = {
  id: string;
  full_name: string;
  preferred_name?: string | null;
  bill_payer_id?: string | null;
  bill_payer?: { id: string; full_name: string } | null;
  start_date?: string | null;
  leaving_date?: string | null;
  status?: string;
};

const first = (name: string) => name.trim().split(/\s+/)[0];

export function weekInvoiceOf(inv: Invoice): WeekInvoice {
  const stage = deliveryState(inv as any);
  return {
    id: inv.id,
    number: inv.invoice_number,
    stage,
    unissued: inv.status === "draft",
    total: Number(inv.total_due),
    paid: Number(inv.paid_amount ?? 0),
    emailed: Boolean(inv.sent_to_email),
    held: inv.hold_reason ?? null,
    edited: inv.line_items.some((l: any) => typeof l.fee_detail?.fee_total === "number" && Math.round(l.fee_detail.fee_total * 100) !== Math.round(Number(l.fee_total) * 100)),
    lines: inv.line_items.map((l: any) => ({ childId: l.child_id ?? null, childName: l.child_name, share: Number(l.parent_pays), feeTotal: Number(l.fee_total) })),
  };
}

/** The family's children (this child first) with everything the fee calculation needs for the week. */
export async function loadFamilyWeek(child: ProfileChild, weekStart: string) {
  const supabase = createClient();
  const all = await getChildrenList({ photos: false }, supabase);
  const me = all.find((c) => c.id === child.id);
  const family = child.bill_payer_id
    ? all.filter((c) => c.bill_payer_id === child.bill_payer_id && (c.id === child.id || c.status === "active"))
    : all.filter((c) => c.id === child.id);
  const kids = [...family.filter((c) => c.id === child.id), ...family.filter((c) => c.id !== child.id)];
  if (!kids.length || !me) return null;
  const ids = kids.map((k) => k.id);
  const absenceRead = readWeekAbsences(supabase, weekStart, ids);
  const [inputs, absences] = await Promise.all([loadFeeInputs(kids as any, weekStart, supabase, absenceRead), absenceRead]);
  const members: FamilyMember[] = kids.map((k) => {
    const input = inputs.byChild.get(k.id)!;
    return { id: k.id, name: first((k as any).preferred_name || k.full_name), agreement: input.agreement, booking: input.booking, ctx: input.ctx, startsOn: k.start_date ?? null, leavesOn: k.leaving_date ?? null };
  });
  const awayBy = new Map<string, AwayOnDay[]>();
  for (const r of absences.records) {
    const list = awayBy.get(r.childId) ?? [];
    list.push({ id: r.id, charge: r.charge, reason: r.reason, note: r.note, start: r.start, end: r.end });
    awayBy.set(r.childId, list);
  }
  return { supabase, inputs, absences, members, awayBy, bookings: inputs.byChild.get(child.id)!.bookings, agreements: inputs.byChild.get(child.id)!.agreements };
}

export async function getChildWeek(child: ProfileChild, weekStart: string, thisWeek: string): Promise<ChildWeek | null> {
  const profile = await getCurrentProfile();
  const canSeeMoney = Boolean(profile && isManagementRole(profile.role) && !("active" in profile && (profile as any).active === false));
  const isAdmin = canSeeMoney && profile?.role === "admin";
  const fam = await loadFamilyWeek(child, weekStart);
  if (!fam) return null;
  const today = nzTodayDateString();
  const member = fam.members[0];
  const away = fam.awayBy.get(child.id) ?? [];
  const calc = calcWeek(member);
  const usual = calcUsual(member);
  const days = weekDays(member, calc, away);
  const upcoming = fam.bookings.filter((b) => b.effective_from && b.effective_from > weekStart).sort((a, b) => (a.effective_from as string).localeCompare(b.effective_from as string));
  const unverified = !fam.absences.ok
    ? "Time away for this week couldn't be read, so the fee isn't shown."
    : fam.inputs.feeStateComplete === false
      ? "Fee pauses or waivers couldn't be read, so the fee isn't shown."
      : !fam.inputs.closuresComplete
        ? "Centre closures couldn't be read, so the fee isn't shown."
        : null;

  let money: ChildWeek["money"] = null;
  let invoiceKey = "";
  if (canSeeMoney) {
    const all = fam.members.map((m) => moneyOf(m, calcWeek(m), m.ctx.winzWeekly));
    const blank = (m: ChildMoney): ChildMoney => (unverified ? { ...m, share: null, feeBeforeWinz: null, status: "needs_checking", problems: [unverified] } : m);
    const childMoney = blank(all[0]);
    const siblings = all.slice(1).map(blank);
    let invoice: WeekInvoice | null = null;
    let account: FamilyAccountNow | null = null;
    let history: ChildInvoiceRow[] = [];
    if (child.bill_payer_id) {
      const [invoices, credits, pending] = await Promise.all([
        getInvoicesList({ billPayerId: child.bill_payer_id }, fam.supabase as any),
        familyCreditsChecked(child.bill_payer_id).catch(() => ({ ok: false, credits: [] })),
        pendingPaymentsByFamily().catch(() => ({ ok: false, byFamily: new Map<string, number>() })),
      ]);
      const forWeek = invoices.find((i) => i.week_start_date === weekStart && i.status !== "void") ?? null;
      invoice = forWeek ? weekInvoiceOf(forWeek) : null;
      invoiceKey = forWeek ? `${forWeek.id}:${forWeek.status}:${forWeek.total_due}:${forWeek.approved_at ?? ""}:${forWeek.scheduled_for ?? ""}` : "none";
      history = invoices
        .filter((i) => i.status !== "void" && (i.line_items.some((l: any) => l.child_id === child.id) || (i.held_child_ids ?? []).includes(child.id)))
        .sort((a, b) => b.week_start_date.localeCompare(a.week_start_date))
        .slice(0, 26)
        .map((i) => {
          const line = i.line_items.find((l: any) => l.child_id === child.id) as any;
          const paid = Number(i.paid_amount ?? 0);
          return { id: i.id, number: i.invoice_number, weekStart: i.week_start_date, stage: deliveryState(i as any), unissued: i.status === "draft", childShare: line ? Number(line.parent_pays) : null, familyTotal: Number(i.total_due), paid, balance: invoiceBalance(i), emailedTo: Boolean(i.sent_to_email), writtenOff: Number(i.write_off?.amount ?? 0) };
        });
      const bal = accountBalances(invoices, today, credits.credits);
      const waiting = (pending.byFamily.get(child.bill_payer_id) ?? 0) > 0;
      account = {
        unpaid: bal.outstanding,
        unpaidCount: bal.unpaidCount,
        credit: bal.credit,
        toPayNow: round2(Math.max(0, bal.outstanding - bal.credit)),
        creditRemaining: round2(Math.max(0, bal.credit - bal.outstanding)),
        remindersHeld: bal.credit > 0 || waiting || !credits.ok || !pending.ok,
        checked: credits.ok && pending.ok,
      };
    }
    money = {
      child: childMoney,
      usualShare: unverified ? null : usual.parentPays,
      siblings,
      family: child.bill_payer_id ? { id: child.bill_payer_id, name: child.bill_payer?.full_name ?? "Family account" } : null,
      familyNow: unverified ? null : familyTotal([childMoney.share, ...siblings.map((s) => s.share)]),
      invoice,
      account,
      history,
    };
  }

  return {
    weekStart,
    thisWeek,
    today,
    canSeeMoney,
    isAdmin,
    member,
    days,
    away,
    calc,
    usual,
    bookings: fam.bookings,
    upcoming,
    agreement: member.agreement,
    unverified,
    money,
    stamp: stamp([
      weekStart,
      ...fam.members.flatMap((m) => [m.id, m.booking?.id ?? "", m.booking?.effective_from ?? "", m.agreement?.id ?? "", m.ctx.waiver?.id ?? "", m.ctx.winzWeekly, JSON.stringify(m.ctx.absenceCharges ?? {}), JSON.stringify(m.ctx.actualHours ?? null), m.ctx.pause ? "p" : ""]),
      ...Array.from(fam.awayBy.values()).flat().map((a) => `${a.id}:${a.charge ?? ""}`),
      invoiceKey,
    ]),
  };
}

/** Which Monday a date's week starts on, kept inside the weeks a profile can show. */
export function profileWeek(param: string | undefined, thisWeek: string, monday: (d: string) => string): string {
  if (param && /^\d{4}-\d{2}-\d{2}$/.test(param)) {
    const w = monday(param);
    if (w >= addDays(thisWeek, -52 * 7) && w <= addDays(thisWeek, 26 * 7)) return w;
  }
  return thisWeek;
}

export { inEffect };
