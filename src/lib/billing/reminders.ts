// Who a bulk statement or overdue reminder goes to, and who is left out and
// why. Pure: the same rules for the confirmation list and for the send.

/** How overdue reminders are filed in Email history. */
export const REMINDER_TEMPLATE_KEY = "overdue_reminder";
export const REMINDER_GAP_DAYS = 7;
/** A statement for the same period isn't sent to a family twice within this many minutes (a double press). */
export const STATEMENT_REPEAT_MINUTES = 60;
export const BULK_MAX = 100;

export type SendPlan = { send: true } | { send: false; reason: string };

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const short = (iso: string) => new Intl.DateTimeFormat("en-NZ", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${iso}T12:00:00Z`));

/** `lastReminder` is the NZ date of the last reminder sent to them, if any. */
export function reminderPlan(o: { email: string | null; remindersOff: boolean; overdue: number; lastReminder: string | null; today: string }): SendPlan {
  if (o.overdue <= 0.005) return { send: false, reason: "Nothing overdue." };
  if (o.remindersOff) return { send: false, reason: "Overdue reminders are off in their Billing & payment settings." };
  if (!o.email) return { send: false, reason: "No email address." };
  if (o.lastReminder && o.lastReminder > addDays(o.today, -REMINDER_GAP_DAYS)) return { send: false, reason: `Already reminded on ${short(o.lastReminder)} (at most one a week).` };
  return { send: true };
}

export function statementPlan(o: { email: string | null; statementsOff: boolean }): SendPlan {
  if (o.statementsOff) return { send: false, reason: "Statements are off in their Billing & payment settings." };
  if (!o.email) return { send: false, reason: "No email address." };
  return { send: true };
}
