// A family's Billing & payment settings (0103). Pure: shared by the page,
// the save action and the tests.

export type PaymentMethod = "bank_transfer" | "automatic_payment" | "card" | "other";
export type PaymentFrequency = "weekly" | "fortnightly" | "monthly";
export type InvoiceEmails = "every_invoice" | "none";
export type StatementFrequency = "weekly" | "fortnightly" | "monthly" | "manual" | "disabled";

export type FamilyBillingPreferences = {
  paymentMethod: PaymentMethod;
  expectedAmount: number | null;
  paymentFrequency: PaymentFrequency | null;
  /** 1 = Monday … 7 = Sunday (weekly and fortnightly). */
  expectedWeekday: number | null;
  /** 1–31 (monthly). */
  expectedMonthDay: number | null;
  invoiceEmails: InvoiceEmails;
  statementFrequency: StatementFrequency;
  familyBoostStatements: boolean;
  overdueReminders: boolean;
  /** 0106: post their weekly charge automatically when it's unchanged (automatic payment only). */
  autoPost: boolean;
  autoPostAuthorisedAt: string | null;
  updatedAt: string | null;
  /** When the automatic payment's method, amount, frequency or day last changed (0106). */
  scheduleSetAt?: string | null;
};

/** What a family has until someone saves their settings: today's behaviour. */
export const DEFAULT_PREFERENCES: FamilyBillingPreferences = {
  paymentMethod: "bank_transfer",
  expectedAmount: null,
  paymentFrequency: null,
  expectedWeekday: null,
  expectedMonthDay: null,
  invoiceEmails: "every_invoice",
  statementFrequency: "manual",
  familyBoostStatements: true,
  overdueReminders: true,
  autoPost: false,
  autoPostAuthorisedAt: null,
  updatedAt: null,
};

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  bank_transfer: "Bank transfer",
  automatic_payment: "Automatic payment",
  card: "Card",
  other: "Other",
};
export const FREQUENCY_LABEL: Record<PaymentFrequency, string> = { weekly: "Weekly", fortnightly: "Fortnightly", monthly: "Monthly" };
export const INVOICE_EMAILS_LABEL: Record<InvoiceEmails, string> = { every_invoice: "Email every invoice", none: "Don’t email routine invoices" };
export const STATEMENT_LABEL: Record<StatementFrequency, string> = { weekly: "Weekly", fortnightly: "Fortnightly", monthly: "Monthly", manual: "Only when I send one", disabled: "Off" };
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function preferencesFromRow(row: any): FamilyBillingPreferences {
  if (!row) return DEFAULT_PREFERENCES;
  return {
    paymentMethod: row.payment_method ?? "bank_transfer",
    expectedAmount: row.expected_amount === null || row.expected_amount === undefined ? null : Number(row.expected_amount),
    paymentFrequency: row.payment_frequency ?? null,
    expectedWeekday: row.expected_weekday ?? null,
    expectedMonthDay: row.expected_month_day ?? null,
    invoiceEmails: row.invoice_emails ?? "every_invoice",
    statementFrequency: row.statement_frequency ?? "manual",
    familyBoostStatements: row.familyboost_statements !== false,
    overdueReminders: row.overdue_reminders !== false,
    autoPost: row.auto_post === true,
    autoPostAuthorisedAt: row.auto_post_authorised_at ?? null,
    updatedAt: row.updated_at ?? null,
    scheduleSetAt: row.payment_schedule_set_at ?? null,
  };
}

export type PreferencesInput = {
  paymentMethod: string;
  expectedAmount: string;
  paymentFrequency: string;
  expectedDay: string;
  invoiceEmails: string;
  statementFrequency: string;
  familyBoostStatements: boolean;
  overdueReminders: boolean;
  /** 0106: only sent once that update is in place. */
  autoPost?: boolean;
};

const oneOf = <T extends string>(v: string, list: readonly T[]): T | null => ((list as readonly string[]).includes(v) ? (v as T) : null);

/** Checks what was entered. Returns the row to save, or why it can't be saved. */
export function checkPreferences(input: PreferencesInput): { ok: true; row: Record<string, unknown> } | { ok: false; error: string } {
  const method = oneOf(input.paymentMethod, ["bank_transfer", "automatic_payment", "card", "other"] as const);
  if (!method) return { ok: false, error: "Choose how the family pays." };
  const emails = oneOf(input.invoiceEmails, ["every_invoice", "none"] as const);
  if (!emails) return { ok: false, error: "Choose whether invoices are emailed." };
  const statements = oneOf(input.statementFrequency, ["weekly", "fortnightly", "monthly", "manual", "disabled"] as const);
  if (!statements) return { ok: false, error: "Choose how often statements go out." };
  const freq = input.paymentFrequency ? oneOf(input.paymentFrequency, ["weekly", "fortnightly", "monthly"] as const) : null;
  if (input.paymentFrequency && !freq) return { ok: false, error: "Choose weekly, fortnightly or monthly." };
  let amount: number | null = null;
  const rawAmount = input.expectedAmount.replace(/[$,\s]/g, "");
  if (rawAmount) {
    amount = Number(rawAmount);
    if (!Number.isFinite(amount) || amount < 0 || amount >= 100000) return { ok: false, error: "Enter the expected payment as an amount, e.g. 150.00." };
    amount = Math.round(amount * 100) / 100;
  }
  let weekday: number | null = null;
  let monthDay: number | null = null;
  if (input.expectedDay) {
    const n = Number(input.expectedDay);
    if (freq === "monthly") {
      if (!Number.isInteger(n) || n < 1 || n > 31) return { ok: false, error: "Choose the day of the month the payment arrives (1–31)." };
      monthDay = n;
    } else {
      if (!Number.isInteger(n) || n < 1 || n > 7) return { ok: false, error: "Choose the day of the week the payment arrives." };
      weekday = n;
    }
  }
  if (method === "automatic_payment" && (amount === null || !freq)) return { ok: false, error: "For an automatic payment, enter the amount and how often it comes in." };
  if (input.autoPost && method !== "automatic_payment") return { ok: false, error: "Weekly charges can only be posted automatically for a family paying by automatic payment." };
  return {
    ok: true,
    row: {
      payment_method: method,
      expected_amount: amount,
      payment_frequency: freq,
      expected_weekday: weekday,
      expected_month_day: monthDay,
      invoice_emails: emails,
      statement_frequency: statements,
      familyboost_statements: input.familyBoostStatements === true,
      overdue_reminders: input.overdueReminders === true,
      ...(input.autoPost !== undefined ? { auto_post: input.autoPost === true && method === "automatic_payment" } : {}),
    },
  };
}

/** "Automatic payment · $150.00 weekly on Mondays" */
export function describeExpectedPayment(p: FamilyBillingPreferences): string {
  const parts: string[] = [PAYMENT_METHOD_LABEL[p.paymentMethod]];
  if (p.expectedAmount !== null) {
    const when = p.paymentFrequency
      ? `${FREQUENCY_LABEL[p.paymentFrequency].toLowerCase()}${p.paymentFrequency === "monthly" && p.expectedMonthDay ? ` on the ${ordinal(p.expectedMonthDay)}` : p.expectedWeekday ? ` on ${WEEKDAYS[p.expectedWeekday - 1]}s` : ""}`
      : "";
    parts.push(`$${p.expectedAmount.toFixed(2)}${when ? ` ${when}` : ""}`);
  }
  return parts.join(" · ");
}

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${s}`;
}

const addDaysIso = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** 1 = Monday … 7 = Sunday. */
const weekdayOf = (iso: string) => ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

/**
 * When the family's next payment is expected (NZ date), from their Billing &
 * payment settings — or null when no frequency is set. Fortnightly payments
 * count on from their last payment when there is one. A day of the month
 * past the month's end (31 in February) means the month's last day.
 * Only an expectation: nothing is ever marked paid from it.
 */
export function nextExpectedPayment(p: Pick<FamilyBillingPreferences, "paymentFrequency" | "expectedWeekday" | "expectedMonthDay">, today: string, lastPayment: string | null): string | null {
  if (!p.paymentFrequency) return null;
  if (p.paymentFrequency === "monthly") {
    if (!p.expectedMonthDay) return null;
    const [y, m] = today.split("-").map(Number);
    const on = (year: number, month: number) => {
      const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
      return `${year}-${String(month).padStart(2, "0")}-${String(Math.min(p.expectedMonthDay!, last)).padStart(2, "0")}`;
    };
    const thisMonth = on(y, m);
    return thisMonth >= today ? thisMonth : m === 12 ? on(y + 1, 1) : on(y, m + 1);
  }
  if (p.paymentFrequency === "fortnightly" && lastPayment) {
    let d = addDaysIso(lastPayment, 14);
    while (d < today) d = addDaysIso(d, 14);
    return d;
  }
  if (!p.expectedWeekday) return null;
  const gap = (p.expectedWeekday - weekdayOf(today) + 7) % 7;
  return addDaysIso(today, gap);
}
