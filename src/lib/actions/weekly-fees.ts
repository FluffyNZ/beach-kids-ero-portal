"use server";

// Weekly fees (p210): the two actions the weekly screen adds. Both only wrap
// actions that already exist, and check first that what the person reviewed
// on screen is still what is in the database, so nothing is updated or
// approved on figures that have since moved. Neither sends anything.

import { createClient } from "@/lib/supabase/server";
import { managementOnly } from "@/lib/data/profiles";
import { getWeeklyFeesByFamily } from "@/lib/data/fees";
import { recalculateDraftInvoice } from "@/lib/actions/invoices";
import { approveInvoices, issueInvoicesWithoutEmail, sendInvoicesNow, type BulkInvoiceResult } from "@/lib/actions/invoice-workflow";
import { formatCurrency } from "@/lib/utils";

const cents = (n: number) => Math.round(Number(n) * 100);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type UpdateDraftResult = { ok: true; total: number; reapprove: boolean; retired: boolean; held: boolean } | { ok: false; error: string };

/**
 * "Update draft to $60.00": replaces a draft's lines with the fee as it
 * works out now. Refused when the draft or the recalculated fee is no longer
 * what was on screen, and when a line was edited by hand unless the person
 * has said to replace that edit. An approved or scheduled draft goes back to
 * a plain draft. Issued invoices are never touched. Nothing is emailed.
 */
export async function updateDraftToRecalculated(input: { invoiceId: string; expectedSaved: number; expectedNew: number; replaceManualEdit?: boolean }): Promise<UpdateDraftResult> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  if (!UUID.test(input.invoiceId)) return { ok: false, error: "Refresh the page and try again." };
  const supabase = createClient();
  const { data: inv, error } = await (supabase.from("invoices") as any).select("id, status, bill_payer_id, week_start_date, total_due").eq("id", input.invoiceId).maybeSingle();
  if (error || !inv) return { ok: false, error: "That draft couldn't be found. Refresh the page." };
  if (inv.status !== "draft") return { ok: false, error: "This invoice has been issued since you opened it, so it wasn't changed. Issued invoices keep their amount." };
  if (cents(inv.total_due) !== cents(input.expectedSaved)) return { ok: false, error: `This draft is now ${formatCurrency(Number(inv.total_due))}, not the ${formatCurrency(input.expectedSaved)} you were shown. Refresh the page and review it again.` };
  const { data: lines } = await (supabase.from("invoice_line_items") as any).select("fee_total, fee_detail").eq("invoice_id", inv.id);
  const edited = ((lines ?? []) as any[]).some((l) => typeof l.fee_detail?.fee_total === "number" && cents(l.fee_detail.fee_total) !== cents(l.fee_total));
  if (edited && !input.replaceManualEdit) return { ok: false, error: "A fee on this draft was changed by hand. Tick the box to replace that change, or leave the draft as it is." };
  const week = String(inv.week_start_date).slice(0, 10);
  let now: number | null = null;
  try {
    const summary = await getWeeklyFeesByFamily(week);
    const family = summary.families.find((f) => f.bill_payer_id === inv.bill_payer_id);
    now = family ? family.totalParentPays : null;
  } catch {
    return { ok: false, error: "This week's fees couldn't be worked out just now, so the draft wasn't changed. Try again." };
  }
  if (now === null) return { ok: false, error: "This family has no fees for that week any more. Refresh the page." };
  if (cents(now) !== cents(input.expectedNew)) return { ok: false, error: `The fee now works out at ${formatCurrency(now)}, not the ${formatCurrency(input.expectedNew)} you were shown. Refresh the page and review it again.` };
  try {
    const r = await recalculateDraftInvoice(inv.id);
    return { ok: true, total: r.total, reapprove: Boolean(r.reapprove), retired: Boolean(r.retired), held: r.held };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The draft wasn't changed. Try again." };
  }
}

export type ReviewedDraft = { id: string; total: number; week: string };
export type ReviewedApproval = { ok: true; result: BulkInvoiceResult } | { ok: false; error: string; changed?: string[] };

/** Reads the reviewed drafts as they are now and names any that no longer match what was reviewed. */
async function recheck(drafts: ReviewedDraft[], want: "draft" | "approved"): Promise<{ rows: Map<string, any>; changed: string[] } | { error: string }> {
  const ids = Array.from(new Set(drafts.map((d) => d.id)));
  if (!ids.length || ids.length !== drafts.length || ids.some((id) => !UUID.test(id)) || drafts.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d.week))) return { error: "Refresh the page and try again." };
  const { data, error } = await (createClient().from("invoices") as any).select("id, invoice_number, status, bill_payer_id, week_start_date, total_due, approved_at, scheduled_for").in("id", ids);
  if (error) return { error: "The drafts couldn't be checked just now, so nothing was changed. Try again." };
  const rows = new Map<string, any>(((data ?? []) as any[]).map((r) => [r.id, r]));
  const changed: string[] = [];
  for (const d of drafts) {
    const r = rows.get(d.id);
    if (!r) changed.push("A draft that no longer exists");
    else if (r.status !== "draft") changed.push(`${r.invoice_number} is no longer a draft`);
    else if (String(r.week_start_date).slice(0, 10) !== d.week) changed.push(`${r.invoice_number} is for a different week`);
    else if (cents(r.total_due) !== cents(d.total)) changed.push(`${r.invoice_number} is now ${formatCurrency(Number(r.total_due))}, not ${formatCurrency(d.total)}`);
    else if (want === "approved" && !r.approved_at) changed.push(`${r.invoice_number} is no longer approved`);
    else if (want === "approved" && r.scheduled_for) changed.push(`${r.invoice_number} has been scheduled, so it's left on its schedule`);
  }
  return { rows, changed };
}

/**
 * Approves exactly the drafts that were reviewed: every one must still be a
 * draft for the reviewed service week at the reviewed amount, or nothing is
 * approved and the ones that moved are named. Approval alone sends nothing
 * and adds nothing to a family's balance.
 */
export async function approveReviewedDrafts(input: { drafts: ReviewedDraft[] }): Promise<ReviewedApproval> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const check = await recheck(input.drafts, "draft");
  if ("error" in check) return { ok: false, error: check.error };
  if (check.changed.length) return { ok: false, error: "Something changed since you opened this review, so nothing was approved.", changed: check.changed };
  return { ok: true, result: await approveInvoices(input.drafts.map((d) => d.id)) };
}

export type ReviewedIssue = { ok: true; emailed: BulkInvoiceResult | null; withoutEmail: BulkInvoiceResult | null } | { ok: false; error: string; changed?: string[] };

/**
 * Issues exactly the approved drafts that were reviewed, each the way the
 * review showed: emailed, or issued without an email. Refused as a whole if
 * any of them, or a family's email choice, has changed since. This is the
 * step that adds the invoices to family balances; it runs only when a person
 * presses the button.
 */
export async function issueReviewedDrafts(input: { drafts: Array<ReviewedDraft & { email: boolean }> }): Promise<ReviewedIssue> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const check = await recheck(input.drafts, "approved");
  if ("error" in check) return { ok: false, error: check.error };
  const changed = [...check.changed];
  if (!changed.length) {
    const supabase = createClient();
    const payers = Array.from(new Set(Array.from(check.rows.values()).map((r) => r.bill_payer_id)));
    const [{ data: people, error: peopleError }, prefs] = await Promise.all([
      (supabase.from("bill_payers") as any).select("id, full_name, email").in("id", payers),
      (supabase.from("family_billing_preferences") as any).select("bill_payer_id, invoice_emails").in("bill_payer_id", payers),
    ]);
    if (peopleError) return { ok: false, error: "The families' email details couldn't be checked just now, so nothing was issued. Try again." };
    // Before billing preferences existed every family was emailed.
    const off = new Set<string>((((prefs as any).error ? [] : (prefs as any).data ?? []) as any[]).filter((r) => r.invoice_emails === "none").map((r) => r.bill_payer_id));
    const byId = new Map<string, any>(((people ?? []) as any[]).map((b) => [b.id, b]));
    for (const d of input.drafts) {
      const r = check.rows.get(d.id);
      const who = byId.get(r.bill_payer_id);
      const canEmail = Boolean(who?.email) && !off.has(r.bill_payer_id);
      if (d.email !== canEmail) changed.push(`${who?.full_name ?? r.invoice_number}: their invoice email choice has changed`);
    }
  }
  if (changed.length) return { ok: false, error: "Something changed since you reviewed these, so nothing was issued.", changed };
  const toEmail = input.drafts.filter((d) => d.email).map((d) => d.id);
  const quiet = input.drafts.filter((d) => !d.email).map((d) => d.id);
  const emailed = toEmail.length ? await sendInvoicesNow(toEmail) : null;
  const withoutEmail = quiet.length ? await issueInvoicesWithoutEmail(quiet) : null;
  return { ok: true, emailed, withoutEmail };
}
