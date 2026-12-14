// Things to check on a family's account. Worked out each time from approved
// payments only (a bank line waiting in Match payments doesn't count yet),
// so nothing is ever assumed to have been paid. They only point things out:
// nothing is changed, matched or sent because of them.
//
//   missed     an automatic payment was due (2 days' grace) and no payment
//              has been approved since
//   under      payments since it was due are less than expected
//   fee        weekly fees are different from what their automatic payment covers
//   credit     credit is building up: more than a week's fees ahead

import type { FamilyBillingPreferences } from "@/lib/billing/preferences";
import { fmtDate } from "@/lib/finance-format";

export type PaymentFlag = { kind: "missed" | "under" | "fee" | "credit"; title: string; detail: string };

const money = (n: number) => `$${(Math.round(n * 100) / 100).toFixed(2)}`;
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const weekdayOf = (iso: string) => ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
export const GRACE_DAYS = 2;

/** The latest date on or before `ref` that a payment was expected (NZ date), or null. */
export function lastExpectedPayment(p: Pick<FamilyBillingPreferences, "paymentFrequency" | "expectedWeekday" | "expectedMonthDay">, ref: string, lastPayment: string | null): string | null {
  if (!p.paymentFrequency) return null;
  if (p.paymentFrequency === "monthly") {
    if (!p.expectedMonthDay) return null;
    const [y, m] = ref.split("-").map(Number);
    const on = (year: number, month: number) => {
      const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
      return `${year}-${String(month).padStart(2, "0")}-${String(Math.min(p.expectedMonthDay!, last)).padStart(2, "0")}`;
    };
    const thisMonth = on(y, m);
    return thisMonth <= ref ? thisMonth : m === 1 ? on(y - 1, 12) : on(y, m - 1);
  }
  if (p.paymentFrequency === "fortnightly") {
    // Which week of the fortnight is only known from their last payment.
    if (!lastPayment) return null;
    const next = addDays(lastPayment, 14);
    return next <= ref ? next : null;
  }
  if (!p.expectedWeekday) return null;
  const back = (weekdayOf(ref) - p.expectedWeekday + 7) % 7;
  return addDays(ref, -back);
}

/** What a payment amount is per week, for comparing with weekly fees. */
export function weeklyEquivalent(amount: number, frequency: FamilyBillingPreferences["paymentFrequency"]): number | null {
  if (frequency === "weekly") return amount;
  if (frequency === "fortnightly") return amount / 2;
  if (frequency === "monthly") return (amount * 12) / 52;
  return null;
}

export function paymentFlags(input: {
  prefs: FamilyBillingPreferences | null;
  /** Approved payments, any order. */
  payments: Array<{ date: string; amount: number }>;
  /** The latest issued invoice (their weekly fees), if any. */
  latestInvoice: { number: string; total: number; issuedDate: string } | null;
  /** The first issued invoice's date: nothing is expected before the family was invoiced. */
  firstIssued: string | null;
  /** Account balance: unpaid invoices less credit (negative = in credit). */
  balance: number;
  today: string;
}): PaymentFlag[] {
  const { prefs, payments, latestInvoice, balance, today } = input;
  const flags: PaymentFlag[] = [];
  const isAp = prefs?.paymentMethod === "automatic_payment" && prefs.expectedAmount !== null && prefs.expectedAmount > 0;

  if (isAp && prefs) {
    const sorted = [...payments].sort((a, b) => (a.date < b.date ? 1 : -1));
    const ref = addDays(today, -GRACE_DAYS);
    const due = lastExpectedPayment(prefs, ref, sorted[0]?.date ?? null);
    // When the payment details were set (0106); before that, when settings were last saved.
    const setAt = prefs.scheduleSetAt ?? prefs.updatedAt;
    const setUp = setAt ? setAt.slice(0, 10) : null;
    // Only once they've been invoiced, and the payment day was set before it was due.
    if (due && input.firstIssued && due >= input.firstIssued && (!setUp || due >= setUp)) {
      const since = payments.filter((p) => p.date >= addDays(due, -3) && p.date <= today);
      const paid = Math.round(since.reduce((n, p) => n + p.amount, 0) * 100) / 100;
      const expected = prefs.expectedAmount!;
      if (paid <= 0) {
        flags.push({ kind: "missed", title: "Automatic payment not received", detail: `${money(expected)} was due on ${fmtDate(due)} and no payment has been approved since. Check Match payments for one waiting, or contact the family.` });
      } else if (paid < expected - 0.5) {
        flags.push({ kind: "under", title: "Less than expected", detail: `${money(paid)} received since ${fmtDate(due)}, but ${money(expected)} was expected.` });
      }
    }
    const weekly = weeklyEquivalent(prefs.expectedAmount!, prefs.paymentFrequency);
    if (weekly !== null && latestInvoice && Math.abs(latestInvoice.total - weekly) > 0.5) {
      const per = prefs.paymentFrequency === "weekly" ? "a week" : prefs.paymentFrequency === "fortnightly" ? "a fortnight" : "a month";
      flags.push({
        kind: "fee",
        title: "Fees and automatic payment don't match",
        detail: `Weekly fees are ${money(latestInvoice.total)} (${latestInvoice.number}), but their automatic payment is ${money(prefs.expectedAmount!)} ${per}${prefs.paymentFrequency === "weekly" ? "" : ` (about ${money(weekly)} a week)`}. They may need to change it.`,
      });
    }
  }

  const weekFees = latestInvoice?.total ?? 0;
  if (balance < 0 && weekFees > 0 && -balance > weekFees + 0.004) {
    flags.push({ kind: "credit", title: "Credit building up", detail: `${money(-balance)} in credit — more than a week's fees (${money(weekFees)}). Their payments may be more than they need to be.` });
  }
  return flags;
}
