"use server";

// Stage 4: statements and overdue reminders for several families at once,
// from Family accounts. Nothing goes out until you confirm the list; each
// family's Billing & payment settings are respected; each email is logged in
// Email history against the family. Test sends go to an authorised test
// address only, are marked [Test] and are never logged as sent to a family.

import { revalidatePath } from "next/cache";
import { familyCreditsChecked, pendingPaymentsByFamily } from "@/lib/data/reminder-checks";
import { createClient } from "@/lib/supabase/server";
import { managementOnly } from "@/lib/data/profiles";
import { getFamilyCredits, getInvoicesList } from "@/lib/data/invoices";
import { getStatementData } from "@/lib/data/finance-hub";
import { getBillingSettings, cardPaymentsLive } from "@/lib/invoices/billing-settings";
import { bankReferenceFor } from "@/lib/billing/bank-reference-store";
import { preferencesFromRow } from "@/lib/billing/preferences";
import { reminderPlan, statementPlan, BULK_MAX, REMINDER_TEMPLATE_KEY } from "@/lib/billing/reminders";
import { accountBalances } from "@/lib/finance-ledger";
import { invoiceBalance, isOverdueInvoice, isUnpaidInvoice, nzDateOf, fmtRange } from "@/lib/finance-format";
import { renderOverdueReminderEmail } from "@/lib/email/overdue-reminder-email";
import { renderPeriodStatementEmail } from "@/lib/email/invoice-email";
import { getInvoiceFromAddress, getResendClient } from "@/lib/email/resend-client";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { payUrl } from "@/lib/invoices/pay-link";
import { nzTodayDateString } from "@/lib/utils";
import type { BillPayer, FamilyCredit, Invoice } from "@/lib/types";

export type BulkRow = {
  billPayerId: string;
  name: string;
  recipient: string | null;
  /** Statement: closing balance. Reminder: amount overdue. */
  amount: number;
  /** Reminder: everything owed less credit. */
  owing?: number;
  /** Reminder: how many invoices are overdue. */
  invoices?: number;
  skip: string | null;
  /** Reminder: kept back for a person to look first (their credit, a bank payment to match, or a check that failed). */
  hold?: "credit" | "payment" | "unchecked";
  /** Reminder: the family's available credit. */
  credit?: number;
};
export type PrepareResult = { ok: true; rows: BulkRow[] } | { ok: false; error: string };
export type SendOneResult = { success: true; recipient: string } | { success: false; error: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (ids: string[]) => Array.from(new Set(ids.filter(Boolean)));

async function prefsByFamily(supabase: any) {
  const res = await (supabase.from("family_billing_preferences") as any).select("*");
  return new Map<string, ReturnType<typeof preferencesFromRow>>((res?.error ? [] : res?.data ?? []).map((r: any) => [r.bill_payer_id, preferencesFromRow(r)]));
}

/** The NZ date each family was last sent an overdue reminder (sent, or being sent). */
async function lastReminders(supabase: any, ids: string[]): Promise<Map<string, string>> {
  const { data } = await (supabase.from("email_messages") as any)
    .select("bill_payer_id, created_at, status")
    .eq("template_key", REMINDER_TEMPLATE_KEY)
    .in("bill_payer_id", ids)
    .in("status", ["sent", "sending"])
    .order("created_at", { ascending: false });
  const map = new Map<string, string>();
  for (const r of (data ?? []) as Array<{ bill_payer_id: string; created_at: string }>) if (!map.has(r.bill_payer_id)) map.set(r.bill_payer_id, nzDateOf(r.created_at));
  return map;
}

/** Overdue invoices (oldest first) with what's still owed on each, and the family's whole balance. */
function overdueOf(invoices: Invoice[], credits: FamilyCredit[], today: string) {
  const overdue = invoices
    .filter((i) => {
      const b = invoiceBalance(i);
      return isUnpaidInvoice(i, b) && isOverdueInvoice(i, today, b);
    })
    .sort((a, b) => ((a.due_date ?? "") + a.invoice_number < (b.due_date ?? "") + b.invoice_number ? -1 : 1))
    .map((i) => ({ id: i.id, number: i.invoice_number, weekStart: i.week_start_date, due: i.due_date ?? i.issued_date, owing: invoiceBalance(i) ?? 0 }));
  const b = accountBalances(invoices, today, credits);
  return { overdue, total: b.overdue, owing: b.net, credit: b.credit };
}

/** Who would get a statement for `from`…`to`, with each closing balance, and who is left out. */
export async function prepareBulkStatements(ids: string[], from: string, to: string): Promise<PrepareResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const unique = clean(ids);
  if (!unique.length) return { ok: false, error: "Tick at least one family." };
  if (unique.length > BULK_MAX) return { ok: false, error: `Choose at most ${BULK_MAX} families at a time.` };
  if (!DATE.test(from) || !DATE.test(to) || from > to) return { ok: false, error: "Choose a valid statement period." };
  const rows: BulkRow[] = [];
  for (const id of unique) {
    const data = await getStatementData(id, from, to);
    if (!data) continue;
    const recipient = data.account.email?.trim() || null;
    const plan = statementPlan({ email: recipient, statementsOff: data.statementsOff });
    rows.push({ billPayerId: id, name: data.account.full_name, recipient, amount: data.statement.closingBalance, skip: plan.send ? null : plan.reason });
  }
  return { ok: true, rows };
}

/** Who would get an overdue reminder, how much is overdue, and who is left out and why. */
export async function prepareOverdueReminders(ids: string[]): Promise<PrepareResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const unique = clean(ids);
  if (!unique.length) return { ok: false, error: "Tick at least one family." };
  if (unique.length > BULK_MAX) return { ok: false, error: `Choose at most ${BULK_MAX} families at a time.` };
  const supabase = createClient();
  const today = nzTodayDateString();
  const [{ data: payers, error }, invoices, creditRead, prefs, last, pending] = await Promise.all([
    supabase.from("bill_payers").select("*").in("id", unique),
    getInvoicesList(),
    familyCreditsChecked(),
    prefsByFamily(supabase),
    lastReminders(supabase, unique),
    pendingPaymentsByFamily(),
  ]);
  const credits = creditRead.credits;
  const checksOk = creditRead.ok && pending.ok;
  if (error) return { ok: false, error: `Couldn't load the families: ${error.message}` };
  const rows = ((payers ?? []) as BillPayer[])
    .map((p) => {
      const o = overdueOf(invoices.filter((i) => i.bill_payer_id === p.id), credits.filter((c) => c.billPayerId === p.id), today);
      const recipient = p.email?.trim() || null;
      // Only this family's own credit and bank payments count: one family's credit never offsets another's debt.
      const plan = reminderPlan({ email: recipient, remindersOff: prefs.get(p.id)?.overdueReminders === false, overdue: o.total, lastReminder: last.get(p.id) ?? null, today, credit: o.credit, pendingPayments: pending.byFamily.get(p.id) ?? 0, checksOk });
      return { billPayerId: p.id, name: p.full_name, recipient, amount: o.total, owing: o.owing, credit: o.credit, invoices: o.overdue.length, skip: plan.send ? null : plan.reason, ...(!plan.send && plan.hold ? { hold: plan.hold } : {}) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return { ok: true, rows };
}

async function buildReminder(supabase: any, billPayerId: string, today: string, test: boolean) {
  const { data: account } = await supabase.from("bill_payers").select("*").eq("id", billPayerId).maybeSingle();
  if (!account) return null;
  const [invoices, creditRead, settings, reference, prefRes] = await Promise.all([
    getInvoicesList({ billPayerId }),
    familyCreditsChecked(billPayerId),
    getBillingSettings(supabase),
    bankReferenceFor(supabase, billPayerId, { save: false }).catch(() => null),
    (supabase.from("family_billing_preferences") as any).select("*").eq("bill_payer_id", billPayerId).maybeSingle(),
  ]);
  const prefs = prefRes?.error || !prefRes?.data ? null : preferencesFromRow(prefRes.data);
  const credits = creditRead.credits;
  const o = overdueOf(invoices, credits, today);
  const link = o.overdue[0] ? await payUrl(o.overdue[0].id) : null;
  const email = renderOverdueReminderEmail({
    greeting: (account as BillPayer).full_name.trim().split(/\s+/)[0] ?? "",
    centreName: settings.centreName,
    today,
    overdue: o.overdue,
    totalOwing: o.owing,
    payee: settings.bankAccountName,
    account: settings.bankAccountNumber,
    reference: reference || (account as BillPayer).payment_reference || "",
    phone: settings.phone,
    payUrl: link,
    cardPayments: cardPaymentsLive(settings),
    automaticPayment: (prefs?.paymentMethod ?? ((account as any).pays_by_automatic_payment ? "automatic_payment" : "bank_transfer")) === "automatic_payment",
    test,
  });
  return { account: account as BillPayer, prefs, o, email, replyTo: settings.email, creditsOk: creditRead.ok };
}

/**
 * Sends one family their overdue reminder. Worked out again here, so it
 * only goes if the address and overdue amount are what you confirmed, their
 * reminders are on, and they haven't had one in the last week.
 *
 * p210: their approved payments, available credit and any bank payment
 * waiting to be matched are read again here, immediately before sending.
 * A family with credit, or with a payment waiting, is never reminded: the
 * reminder is held for a person to review. Nothing is allocated or netted
 * off by this.
 */
export async function sendOverdueReminder(input: { billPayerId: string; expectedRecipient: string; expectedOverdue: number }): Promise<SendOneResult> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  const supabase = createClient();
  const today = nzTodayDateString();
  const built = await buildReminder(supabase, input.billPayerId, today, false);
  if (!built) return { success: false, error: "This family account couldn't be found." };
  const recipient = built.account.email?.trim() || null;
  const [lastMap, pending] = await Promise.all([lastReminders(supabase, [input.billPayerId]), pendingPaymentsByFamily()]);
  const last = lastMap.get(input.billPayerId) ?? null;
  const plan = reminderPlan({ email: recipient, remindersOff: built.prefs?.overdueReminders === false, overdue: built.o.total, lastReminder: last, today, credit: built.o.credit, pendingPayments: pending.byFamily.get(input.billPayerId) ?? 0, checksOk: built.creditsOk && pending.ok });
  if (!plan.send) return { success: false, error: plan.reason };
  if (recipient !== input.expectedRecipient) return { success: false, error: "Their email address changed since you checked the list. Check it and try again." };
  if (Math.abs(built.o.total - input.expectedOverdue) > 0.005) return { success: false, error: "The overdue amount changed since you checked the list (a payment may have been approved). Check it and try again." };

  const { data: auth } = await supabase.auth.getUser();
  const { data: logRow, error: logError } = await (supabase.from("email_messages") as any)
    .insert({ template_key: REMINDER_TEMPLATE_KEY, bill_payer_id: input.billPayerId, recipient_name: built.account.full_name, recipient_email: recipient, subject: built.email.subject, body: built.email.html, status: "sending", created_by: auth?.user?.id ?? null })
    .select("id")
    .single();
  if (logError || !logRow) return { success: false, error: `Not sent — its Email history record couldn't be created: ${logError?.message ?? "unknown error"}` };
  try {
    const { data: sent, error } = await getResendClient().emails.send(
      { from: getInvoiceFromAddress(), to: [recipient!], replyTo: built.replyTo ?? undefined, subject: built.email.subject, html: built.email.html, text: built.email.text },
      { idempotencyKey: `earlydesk-reminder-${logRow.id}` } as any
    );
    if (error) throw new Error(error.message);
    await (supabase.from("email_messages") as any).update({ status: "sent", sent_at: new Date().toISOString(), provider_message_id: sent?.id ?? null }).eq("id", logRow.id);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await (supabase.from("email_messages") as any).update({ status: "failed", error_message: message }).eq("id", logRow.id);
    return { success: false, error: `Not sent: ${message}` };
  }
  revalidatePath(`/finances/clients/${input.billPayerId}`);
  revalidatePath("/email/history");
  return { success: true, recipient: recipient! };
}

async function testAddress(to: string): Promise<string | { error: string }> {
  const address = to.trim().toLowerCase();
  const allowed = await getAuthorisedTestAddresses();
  if (!address || !allowed.includes(address)) return { error: `${to || "That address"} isn't an authorised test address. Choose one from the list.` };
  return address;
}

/** The exact reminder a family would get, to an authorised test address only. Not logged; nothing about the family changes. */
export async function sendOverdueReminderTest(billPayerId: string, to: string): Promise<SendOneResult> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  const address = await testAddress(to);
  if (typeof address !== "string") return { success: false, error: address.error };
  const supabase = createClient();
  const built = await buildReminder(supabase, billPayerId, nzTodayDateString(), true);
  if (!built) return { success: false, error: "This family account couldn't be found." };
  if (built.o.total <= 0.005) return { success: false, error: "Nothing is overdue for this family." };
  try {
    const { data, error } = await getResendClient().emails.send({ from: getInvoiceFromAddress(), to: [address], subject: built.email.subject, html: built.email.html, text: built.email.text, tags: [{ name: "earlydesk_test", value: "true" }] });
    if (error || !data?.id) return { success: false, error: `The test wasn't sent: ${error?.message ?? "no confirmation from the email service"}. Nothing was sent to the family.` };
  } catch (err) {
    return { success: false, error: `The test wasn't sent: ${err instanceof Error ? err.message : String(err)}. Nothing was sent to the family.` };
  }
  return { success: true, recipient: address };
}

/** The exact statement a family would get, to an authorised test address only. Not logged; nothing about the family changes. */
export async function sendStatementTest(billPayerId: string, from: string, toDate: string, to: string): Promise<SendOneResult> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  if (!DATE.test(from) || !DATE.test(toDate) || from > toDate) return { success: false, error: "Choose a valid statement period." };
  const address = await testAddress(to);
  if (typeof address !== "string") return { success: false, error: address.error };
  const data = await getStatementData(billPayerId, from, toDate);
  if (!data) return { success: false, error: "This family account couldn't be found." };
  const html = renderPeriodStatementEmail({ ...data.account, bank_reference: data.reference }, data.statement);
  try {
    const { data: sent, error } = await getResendClient().emails.send({ from: getInvoiceFromAddress(), to: [address], subject: `[Test] Statement ${fmtRange(from, toDate)} — Beach Kids`, html, tags: [{ name: "earlydesk_test", value: "true" }] });
    if (error || !sent?.id) return { success: false, error: `The test wasn't sent: ${error?.message ?? "no confirmation from the email service"}. Nothing was sent to the family.` };
  } catch (err) {
    return { success: false, error: `The test wasn't sent: ${err instanceof Error ? err.message : String(err)}. Nothing was sent to the family.` };
  }
  return { success: true, recipient: address };
}

/** Authorised test addresses (yours first). */
export async function listFamilyTestAddresses(): Promise<string[]> {
  const refused = await managementOnly();
  if (refused) return [];
  return getAuthorisedTestAddresses();
}
