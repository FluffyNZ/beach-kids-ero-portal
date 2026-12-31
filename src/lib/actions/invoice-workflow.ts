"use server";
// Approving, scheduling and sending weekly invoices, one or many at a
// time. Each action reports what it did per invoice and never fails the
// whole batch for one invoice. Nothing here changes an invoice that has
// already been sent, its payments, or any family's balance.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getInvoicesList } from "@/lib/data/invoices";
import { managementOnly } from "@/lib/data/profiles";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { getResendClient } from "@/lib/email/resend-client";
import { explainTestSendError, normaliseAddress } from "@/lib/email/test-email";
import { buildInvoiceEmail, deliverInvoice, SEND_GAP_MS, sleep } from "@/lib/invoices/deliver";
import {
  CLAIM_STALE_MINUTES,
  cannotApprove,
  cannotEdit,
  cannotReturnToDraft,
  cannotSchedule,
  cannotUnschedule,
  editedLine, lineWinzOnFile,
} from "@/lib/invoices/workflow";
import { checkScheduleTime, formatNzDateTime } from "@/lib/nz-time";
import type { Invoice } from "@/lib/types";
import { billingBlock, readFeePauses, type PauseRead } from "@/lib/data/fee-pauses";
import { holidayFeeError } from "@/lib/fees/pause";

export type InvoiceOutcome = { id: string; number: string; reason?: string };
export type BulkInvoiceResult = {
  ok: boolean;
  /** Plain summary for the notice above the list. */
  message: string;
  done: InvoiceOutcome[];
  skipped: InvoiceOutcome[];
  failed: InvoiceOutcome[];
  /** Send now: left for the scheduler to send within a few minutes. */
  queued?: InvoiceOutcome[];
};

const MAX_BATCH = 300;
/** Send now stops starting new emails after this long and hands the rest to the scheduler. */
const SEND_BUDGET_MS = 40_000;

const NOT_READY =
  "The invoice approval update (0098) hasn't been run in Supabase yet, so invoices can't be approved or scheduled. Nothing was changed.";

async function prepare(ids: string[]): Promise<{ error: string } | { supabase: ReturnType<typeof createClient>; userId: string | null; invoices: Invoice[]; pauses: PauseRead }> {
  const refused = await managementOnly();
  if (refused) return { error: refused };
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return { error: "Tick at least one invoice." };
  if (unique.length > MAX_BATCH) return { error: `Choose at most ${MAX_BATCH} invoices at a time.` };
  const supabase = createClient();
  const probe = await (supabase.from("invoices") as any).select("approved_at").limit(1);
  if (probe.error) return { error: probe.error.code === "42703" ? NOT_READY : `Couldn't load invoices: ${probe.error.message}` };
  const [{ data: auth }, invoices, pauses] = await Promise.all([supabase.auth.getUser(), getInvoicesList({ ids: unique }), readFeePauses(supabase)]);
  return { supabase, userId: auth?.user?.id ?? null, invoices, pauses };
}

function finish(verb: string, r: Omit<BulkInvoiceResult, "ok" | "message">, extra = ""): BulkInvoiceResult {
  revalidatePath("/finances/invoices");
  revalidatePath("/finances/fees");
  const parts = [`${r.done.length} ${r.done.length === 1 ? "invoice" : "invoices"} ${verb}${extra}.`];
  if (r.queued?.length) parts.push(`${r.queued.length} will be sent by the scheduler within a few minutes.`);
  if (r.skipped.length) parts.push(`${r.skipped.length} skipped.`);
  if (r.failed.length) parts.push(`${r.failed.length} failed.`);
  return { ok: r.failed.length === 0, message: parts.join(" "), ...r };
}

const fail = (message: string): BulkInvoiceResult => ({ ok: false, message, done: [], skipped: [], failed: [] });
const claimFree = (now: Date) => `send_claimed_at.is.null,send_claimed_at.lt."${new Date(now.getTime() - CLAIM_STALE_MINUTES * 60_000).toISOString()}"`;

/** Approve drafts so they can be sent. Drafts on hold or without an email are skipped. */
export async function approveInvoices(ids: string[]): Promise<BulkInvoiceResult> {
  const p = await prepare(ids);
  if ("error" in p) return fail(p.error);
  const now = new Date();
  const r = { done: [] as InvoiceOutcome[], skipped: [] as InvoiceOutcome[], failed: [] as InvoiceOutcome[] };
  for (const inv of p.invoices) {
    // Paused weeks (0160) can't move towards being owed.
    const why = cannotApprove(inv, now) ?? billingBlock(p.pauses, inv.week_start_date);
    if (why) {
      r.skipped.push({ id: inv.id, number: inv.invoice_number, reason: why });
      continue;
    }
    const { data, error } = await (p.supabase.from("invoices") as any)
      .update({ approved_at: now.toISOString(), approved_by: p.userId, last_send_error: null })
      .eq("id", inv.id)
      .eq("status", "draft")
      .is("approved_at", null)
      .is("hold_reason", null)
      .select("id");
    if (error) r.failed.push({ id: inv.id, number: inv.invoice_number, reason: holidayFeeError(error.message) ?? error.message });
    else if (!data?.length) r.skipped.push({ id: inv.id, number: inv.invoice_number, reason: "Changed since the page loaded — refresh." });
    else r.done.push({ id: inv.id, number: inv.invoice_number });
  }
  return finish("approved", r);
}

/** Take approval (and any schedule) away so the invoice is a draft again. */
export async function returnInvoicesToDraft(ids: string[]): Promise<BulkInvoiceResult> {
  const p = await prepare(ids);
  if ("error" in p) return fail(p.error);
  const now = new Date();
  const r = { done: [] as InvoiceOutcome[], skipped: [] as InvoiceOutcome[], failed: [] as InvoiceOutcome[] };
  for (const inv of p.invoices) {
    const why = cannotReturnToDraft(inv, now);
    if (why) {
      r.skipped.push({ id: inv.id, number: inv.invoice_number, reason: why });
      continue;
    }
    const { data, error } = await (p.supabase.from("invoices") as any)
      .update({ approved_at: null, approved_by: null, scheduled_for: null, scheduled_by: null, last_send_error: null })
      .eq("id", inv.id)
      .eq("status", "draft")
      .or(claimFree(now))
      .select("id");
    if (error) r.failed.push({ id: inv.id, number: inv.invoice_number, reason: error.message });
    else if (!data?.length) r.skipped.push({ id: inv.id, number: inv.invoice_number, reason: "Already being sent — refresh." });
    else r.done.push({ id: inv.id, number: inv.invoice_number });
  }
  return finish("returned to draft", r);
}

async function schedule(p: { supabase: ReturnType<typeof createClient>; userId: string | null; invoices: Invoice[]; pauses: PauseRead }, at: Date, now: Date) {
  const r = { done: [] as InvoiceOutcome[], skipped: [] as InvoiceOutcome[], failed: [] as InvoiceOutcome[] };
  for (const inv of p.invoices) {
    const why = cannotSchedule(inv, now) ?? billingBlock(p.pauses, inv.week_start_date);
    if (why) {
      r.skipped.push({ id: inv.id, number: inv.invoice_number, reason: why });
      continue;
    }
    const { data, error } = await (p.supabase.from("invoices") as any)
      .update({ scheduled_for: at.toISOString(), scheduled_by: p.userId, last_send_error: null })
      .eq("id", inv.id)
      .eq("status", "draft")
      .not("approved_at", "is", null)
      .or(claimFree(now))
      .select("id");
    if (error) r.failed.push({ id: inv.id, number: inv.invoice_number, reason: holidayFeeError(error.message) ?? error.message });
    else if (!data?.length) r.skipped.push({ id: inv.id, number: inv.invoice_number, reason: "Changed or being sent — refresh." });
    else r.done.push({ id: inv.id, number: inv.invoice_number });
  }
  return r;
}

/** Schedule (or reschedule) approved invoices for a NZ date and time. */
export async function scheduleInvoices(ids: string[], date: string, time: string): Promise<BulkInvoiceResult> {
  const now = new Date();
  const when = checkScheduleTime(date, time, now);
  if (!when.ok) return fail(when.reason);
  const p = await prepare(ids);
  if ("error" in p) return fail(p.error);
  return finish("scheduled", await schedule(p, when.at, now), ` for ${formatNzDateTime(when.at)}`);
}

/** Approve drafts and schedule them in one step (already-approved ones are just scheduled). */
export async function approveAndScheduleInvoices(ids: string[], date: string, time: string): Promise<BulkInvoiceResult> {
  const now = new Date();
  const when = checkScheduleTime(date, time, now);
  if (!when.ok) return fail(when.reason);
  const p = await prepare(ids);
  if ("error" in p) return fail(p.error);
  const skipped: InvoiceOutcome[] = [];
  const failed: InvoiceOutcome[] = [];
  const ready: Invoice[] = [];
  for (const inv of p.invoices) {
    if (inv.approved_at) {
      ready.push(inv);
      continue;
    }
    const why = cannotApprove(inv, now) ?? billingBlock(p.pauses, inv.week_start_date);
    if (why) {
      skipped.push({ id: inv.id, number: inv.invoice_number, reason: why });
      continue;
    }
    const { data, error } = await (p.supabase.from("invoices") as any)
      .update({ approved_at: now.toISOString(), approved_by: p.userId, last_send_error: null })
      .eq("id", inv.id)
      .eq("status", "draft")
      .is("approved_at", null)
      .is("hold_reason", null)
      .select("id");
    if (error) failed.push({ id: inv.id, number: inv.invoice_number, reason: holidayFeeError(error.message) ?? error.message });
    else if (!data?.length) skipped.push({ id: inv.id, number: inv.invoice_number, reason: "Changed since the page loaded — refresh." });
    else ready.push({ ...inv, approved_at: now.toISOString() });
  }
  const r = await schedule({ ...p, invoices: ready }, when.at, now);
  return finish("approved and scheduled", { done: r.done, skipped: [...skipped, ...r.skipped], failed: [...failed, ...r.failed] }, ` for ${formatNzDateTime(when.at)}`);
}

/** Cancel the schedule; the invoices stay approved. */
export async function cancelInvoiceSchedules(ids: string[]): Promise<BulkInvoiceResult> {
  const p = await prepare(ids);
  if ("error" in p) return fail(p.error);
  const now = new Date();
  const r = { done: [] as InvoiceOutcome[], skipped: [] as InvoiceOutcome[], failed: [] as InvoiceOutcome[] };
  for (const inv of p.invoices) {
    const why = cannotUnschedule(inv, now);
    if (why) {
      r.skipped.push({ id: inv.id, number: inv.invoice_number, reason: why });
      continue;
    }
    const { data, error } = await (p.supabase.from("invoices") as any)
      .update({ scheduled_for: null, scheduled_by: null })
      .eq("id", inv.id)
      .eq("status", "draft")
      .or(claimFree(now))
      .select("id");
    if (error) r.failed.push({ id: inv.id, number: inv.invoice_number, reason: error.message });
    else if (!data?.length) r.skipped.push({ id: inv.id, number: inv.invoice_number, reason: "Already being sent — refresh." });
    else r.done.push({ id: inv.id, number: inv.invoice_number });
  }
  return finish("unscheduled (still approved)", r);
}

/** Email approved invoices now (also retries failed ones). Each is sent
 * once; a big batch that runs long is handed to the scheduler. */
export async function sendInvoicesNow(ids: string[]): Promise<BulkInvoiceResult> {
  const p = await prepare(ids);
  if ("error" in p) return fail(p.error);
  const started = Date.now();
  const r = { done: [] as InvoiceOutcome[], skipped: [] as InvoiceOutcome[], failed: [] as InvoiceOutcome[], queued: [] as InvoiceOutcome[] };
  let first = true;
  for (const inv of p.invoices) {
    if (Date.now() - started > SEND_BUDGET_MS) {
      // Out of time for this request: due now, so the scheduler sends it.
      const now = new Date();
      const blocked = cannotSchedule(inv, now) ?? billingBlock(p.pauses, inv.week_start_date);
      if (blocked) {
        r.skipped.push({ id: inv.id, number: inv.invoice_number, reason: blocked });
        continue;
      }
      const { error } = await (p.supabase.from("invoices") as any)
        .update({ scheduled_for: now.toISOString(), scheduled_by: p.userId, last_send_error: null })
        .eq("id", inv.id)
        .eq("status", "draft")
        .not("approved_at", "is", null);
      if (error) r.failed.push({ id: inv.id, number: inv.invoice_number, reason: error.message });
      else r.queued.push({ id: inv.id, number: inv.invoice_number });
      continue;
    }
    if (!first) await sleep(SEND_GAP_MS);
    const d = await deliverInvoice(p.supabase, inv.id, { retryFailed: true });
    if (d.outcome === "skipped") {
      r.skipped.push({ id: d.id, number: d.number, reason: d.reason });
      continue;
    }
    first = false;
    if (d.outcome === "sent") r.done.push({ id: d.id, number: d.number, reason: d.warning });
    else r.failed.push({ id: d.id, number: d.number, reason: d.reason });
  }
  revalidatePath("/finances/statements");
  return finish("sent", r);
}

/**
 * Issue approved invoices without emailing them: from now they're owed
 * (on the family's account, statements and balance), with the account
 * summary saved, but nothing is sent to the family. For families who
 * don't want weekly invoice emails, e.g. those paying by automatic payment.
 */
export async function issueInvoicesWithoutEmail(ids: string[]): Promise<BulkInvoiceResult> {
  const p = await prepare(ids);
  if ("error" in p) return fail(p.error);
  const r = { done: [] as InvoiceOutcome[], skipped: [] as InvoiceOutcome[], failed: [] as InvoiceOutcome[], queued: [] as InvoiceOutcome[] };
  for (const inv of p.invoices) {
    const d = await deliverInvoice(p.supabase, inv.id, { retryFailed: true, noEmail: true });
    if (d.outcome === "skipped") r.skipped.push({ id: d.id, number: d.number, reason: d.reason });
    else if (d.outcome === "sent") r.done.push({ id: d.id, number: d.number });
    else r.failed.push({ id: d.id, number: d.number, reason: d.reason });
  }
  revalidatePath("/finances/statements");
  revalidatePath("/finances/clients");
  return finish("issued without an email", r);
}

/** The addresses a test can go to (yours first). */
export async function listInvoiceTestAddresses(): Promise<string[]> {
  const refused = await managementOnly();
  if (refused) return [];
  return getAuthorisedTestAddresses();
}

/** Sends the exact invoice email and PDF the family would get, to an
 * authorised test address only. Subject starts "[Test]". Nothing about
 * the invoice, the family, statements or delivery history changes. */
export async function sendInvoiceTest(invoiceId: string, to: string): Promise<{ success: true; to: string } | { success: false; error: string }> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  const address = normaliseAddress(to);
  const allowed = await getAuthorisedTestAddresses();
  if (!address || !allowed.includes(address)) return { success: false, error: `${to || "That address"} isn't an authorised test address. Choose one from the list.` };
  const [invoice] = await getInvoicesList({ ids: [invoiceId] });
  if (!invoice) return { success: false, error: "Invoice not found." };
  if (invoice.status === "void") return { success: false, error: "This invoice is void." };
  let email;
  try {
    email = await buildInvoiceEmail(invoice);
  } catch (err) {
    return { success: false, error: `Couldn't prepare the test email: ${err instanceof Error ? err.message : String(err)}` };
  }
  try {
    // Only the test address — never the family's.
    const { data, error } = await getResendClient().emails.send({
      ...email,
      subject: `[Test] ${email.subject}`,
      to: [address],
      tags: [{ name: "earlydesk_test", value: "true" }],
    });
    if (error) return { success: false, error: explainTestSendError(error.message ?? String(error), email.from, address) };
    if (!data?.id) return { success: false, error: `The sending service didn't confirm the test to ${address}. Nothing was sent to the family. Try again in a minute.` };
    return { success: true, to: address };
  } catch (err) {
    return { success: false, error: explainTestSendError(err instanceof Error ? err.message : String(err), email.from, address) };
  }
}

export type DraftEdit = {
  id: string;
  dueDate: string;
  notes: string;
  lines: Array<{ id: string; fee: number }>;
};

/** Edits a draft (due date, note to the family, line fees). If it had
 * been approved, it goes back to Draft and needs approving again. */
export async function updateDraftInvoice(edit: DraftEdit): Promise<{ success: true; reapprove: boolean } | { success: false; error: string }> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  const supabase = createClient();
  const [inv] = await getInvoicesList({ ids: [edit.id] });
  if (!inv) return { success: false, error: "Invoice not found." };
  const why = cannotEdit(inv);
  if (why) return { success: false, error: why };
  const paused = billingBlock(await readFeePauses(supabase), inv.week_start_date);
  if (paused) return { success: false, error: `${paused} This draft can't be edited: clear it from Invoices → Drafts instead.` };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(edit.dueDate)) return { success: false, error: "Choose a due date." };
  if (edit.dueDate < inv.issued_date) return { success: false, error: "The due date can't be before the issue date." };
  const notes = edit.notes.trim();
  if (notes.length > 600) return { success: false, error: "Keep the note under 600 characters." };

  const byId = new Map(inv.line_items.map((l) => [l.id, l]));
  // WINZ on file for each child (older drafts didn't save it with the line). Only read; never changed by an edit.
  const childIds = inv.line_items.map((l) => l.child_id).filter((x): x is string => Boolean(x));
  const subsidyRes = childIds.length ? await (supabase.from("child_winz_subsidies") as any).select("child_id, weekly_payment").in("child_id", childIds) : { data: [], error: null };
  const subsidy = new Map<string, number>(((subsidyRes as any).error ? [] : ((subsidyRes as any).data ?? [])).map((w: any) => [w.child_id, Number(w.weekly_payment) || 0]));
  const changedLines: Array<{ id: string; fee_total: number; winz_payment: number; parent_pays: number }> = [];
  for (const l of edit.lines) {
    const line = byId.get(l.id);
    if (!line) return { success: false, error: "A line on this invoice changed — refresh and try again." };
    if (!Number.isFinite(l.fee) || l.fee < 0 || l.fee > 100000) return { success: false, error: `Enter a fee of $0 or more for ${line.child_name}.` };
    const next = editedLine(l.fee, lineWinzOnFile(line, line.child_id ? subsidy.get(line.child_id) : null));
    if (next.fee_total !== Math.round(line.fee_total * 100) / 100) changedLines.push({ id: line.id, ...next });
  }
  const lines = inv.line_items.map((l) => ({ ...l, ...(changedLines.find((c) => c.id === l.id) ?? {}) }));
  const round = (n: number) => Math.round(n * 100) / 100;
  const totals = {
    subtotal: round(lines.reduce((s, l) => s + l.fee_total, 0)),
    winz_total: round(lines.reduce((s, l) => s + l.winz_payment, 0)),
    total_due: round(lines.reduce((s, l) => s + l.parent_pays, 0)),
  };
  const changed = changedLines.length > 0 || edit.dueDate !== inv.due_date || (notes || null) !== (inv.notes || null);
  if (!changed) return { success: true, reapprove: false };

  for (const c of changedLines) {
    const { error } = await (supabase.from("invoice_line_items") as any).update({ fee_total: c.fee_total, winz_payment: c.winz_payment, parent_pays: c.parent_pays }).eq("id", c.id).eq("invoice_id", inv.id);
    if (error) return { success: false, error: holidayFeeError(error.message) ?? `Couldn't save the line: ${error.message}` };
  }
  const { data, error } = await (supabase.from("invoices") as any)
    .update({
      due_date: edit.dueDate,
      notes: notes || null,
      // Totals are only recalculated when a fee was changed.
      ...(changedLines.length ? totals : {}),
      // Edited means it needs approving again (the database does this too, from 0098).
      ...(inv.approved_at ? { approved_at: null, approved_by: null, scheduled_for: null, scheduled_by: null } : {}),
    })
    .eq("id", inv.id)
    .eq("status", "draft")
    .select("id");
  if (error) return { success: false, error: holidayFeeError(error.message) ?? `Couldn't save the invoice: ${error.message}` };
  if (!data?.length) return { success: false, error: "This invoice was sent or changed meanwhile — refresh." };
  revalidatePath("/finances/invoices");
  return { success: true, reapprove: Boolean(inv.approved_at) };
}
