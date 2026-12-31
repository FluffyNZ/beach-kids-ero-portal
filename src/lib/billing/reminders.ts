// Who a bulk statement or overdue reminder goes to, and who is left out and
// why. Pure: the same rules for the confirmation list and for the send.

/** How overdue reminders are filed in Email history. */
export const REMINDER_TEMPLATE_KEY = "overdue_reminder";
export const REMINDER_GAP_DAYS = 7;
/** A statement for the same period isn't sent to a family twice within this many minutes (a double press). */
export const STATEMENT_REPEAT_MINUTES = 60;
export const BULK_MAX = 100;

/** `hold` marks a reminder kept back for a person to look at first (credit, a bank payment to match, or a check that failed). */
export type SendPlan = { send: true } | { send: false; reason: string; hold?: "credit" | "payment" | "unchecked" };

const nzd = (n: number) => `$${(Math.round(n * 100) / 100).toLocaleString("en-NZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const short = (iso: string) => new Intl.DateTimeFormat("en-NZ", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${iso}T12:00:00Z`));

/**
 * `lastReminder` is the NZ date of the last reminder sent to them, if any.
 *
 * A reminder is held back, for a person to look first, when the family has
 * credit on their account (p210: credit is never netted off silently, and a
 * family whose credit covers the balance owes nothing), when a bank payment
 * that looks like theirs is waiting to be matched, or when either of those
 * couldn't be checked. `credit` is this family's own available credit only.
 */
export function reminderPlan(o: { email: string | null; remindersOff: boolean; overdue: number; lastReminder: string | null; today: string; credit?: number; pendingPayments?: number; checksOk?: boolean }): SendPlan {
  if (o.overdue <= 0.005) return { send: false, reason: "Nothing overdue." };
  if (o.remindersOff) return { send: false, reason: "Overdue reminders are off in their Billing & payment settings." };
  if (o.checksOk === false) return { send: false, hold: "unchecked", reason: "Their credit and recent bank payments couldn't be checked just now. Try again in a moment." };
  const credit = Math.round((o.credit ?? 0) * 100) / 100;
  if (credit > 0.005) {
    return {
      send: false,
      hold: "credit",
      reason: credit >= o.overdue - 0.005 ? `On hold: ${nzd(credit)} family credit covers what's overdue. Review the credit first.` : `On hold: they have ${nzd(credit)} family credit. Review it before reminding them about ${nzd(o.overdue)}.`,
    };
  }
  if ((o.pendingPayments ?? 0) > 0) return { send: false, hold: "payment", reason: "On hold: a bank payment that looks like theirs is waiting in Match payments." };
  if (!o.email) return { send: false, reason: "No email address." };
  if (o.lastReminder && o.lastReminder > addDays(o.today, -REMINDER_GAP_DAYS)) return { send: false, reason: `Already reminded on ${short(o.lastReminder)} (at most one a week).` };
  return { send: true };
}

export function statementPlan(o: { email: string | null; statementsOff: boolean }): SendPlan {
  if (o.statementsOff) return { send: false, reason: "Statements are off in their Billing & payment settings." };
  if (!o.email) return { send: false, reason: "No email address." };
  return { send: true };
}
