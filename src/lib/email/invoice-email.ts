import "server-only";
import { bankReferenceOf } from "@/lib/billing/bank-reference";
import type { BillPayer, FamilyStatement, Invoice } from "@/lib/types";
import type { StatementSummary } from "@/lib/finance-ledger";
import { invoiceBalance, fmtDate, fmtRange } from "@/lib/finance-format";
import { formatCurrency, formatShortDate } from "@/lib/utils";
import { amountPanel, bankDetails, closing, dataTable, esc, greeting, keyValueRows, para, renderEmailDocument, row, small } from "@/lib/email/brand";

// Plain, email-client-safe inline styles — no external stylesheet, since
// most email clients strip <style> blocks or ignore them unpredictably.
const WRAP = "font-family: Arial, Helvetica, sans-serif; color: #353530; max-width: 480px; margin: 0 auto;";
const HEADING = "font-size: 20px; font-weight: bold; margin: 0 0 4px;";
const MUTED = "color: #353530; opacity: 0.6; font-size: 13px;";
const TABLE = "width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px;";
const TH = "text-align: left; padding: 6px 4px; border-bottom: 1px solid #e5ded0; opacity: 0.6; font-size: 12px; text-transform: uppercase;";
const TD = "padding: 6px 4px; border-bottom: 1px solid #f0ead9;";
const TOTAL_ROW = "font-weight: bold; font-size: 16px;";
const SECTION = "font-size: 14px; line-height: 1.6; margin: 10px 0;";
const SUBHEAD = "font-weight: bold; font-size: 14px; margin: 18px 0 4px;";

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Beach Kids Waihi's real payment details, exactly as Ethan gave them —
// never invent or alter these, they're real bank account information.
export const BANK_ACCOUNT_NAME = "Beach Kids Waihi";
export const BANK_ACCOUNT_NUMBER = "BNZ 02 0466 0345377 000";
export const ADMIN_PHONE = "027 600 0705";

function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || fullName;
}

// What a parent should put as their payment reference — the family's own
// payment reference (e.g. BK1042, migration 0088) so payments can be matched
// reliably; before that, their child's first name ("or"-joined for siblings).
export function paymentReferenceSuggestion(invoice: Pick<Invoice, "bill_payer_reference" | "line_items">): string {
  if (invoice.bill_payer_reference) return invoice.bill_payer_reference;
  const names = Array.from(new Set(invoice.line_items.map((li) => firstName(li.child_name))));
  return names.join(" or ");
}

function lineItemsTable(invoice: Invoice): string {
  const rows = invoice.line_items
    .map(
      (li) => `
      <tr>
        <td style="${TD}">${escapeHtml(li.child_name)}${li.is_estimated ? " (booked hours)" : ""}</td>
        <td style="${TD} text-align: right;">${formatCurrency(li.parent_pays)}</td>
      </tr>`
    )
    .join("");

  return `
    <table style="${TABLE}">
      <thead>
        <tr>
          <th style="${TH}">Child</th>
          <th style="${TH} text-align: right;">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${rows}
        <tr>
          <td style="${TD} ${TOTAL_ROW}">Total due</td>
          <td style="${TD} ${TOTAL_ROW} text-align: right;">${formatCurrency(invoice.total_due)}</td>
        </tr>
      </tbody>
    </table>
  `;
}

/** The email body sent with every invoice. The very first invoice a
 * family ever gets through this system (see hasPriorInvoiceForBillPayer)
 * includes the full "how to pay" explanation Ethan writes out for new
 * families by hand — bank details, what to use as a reference, what to do
 * if paying is tricky, casual-day rates, and the fees-support note. Every
 * invoice after that just repeats the essentials — amount, due date, how
 * to pay, who to contact — since the family's already had the full
 * explanation once. */
export function renderInvoiceEmail(invoice: Invoice, opts: { isFirstInvoice: boolean }): string {
  const greetingName = firstName(invoice.bill_payer_name);
  const reference = paymentReferenceSuggestion(invoice);
  // The due date on the invoice (it can be changed on a draft); older invoices without one keep the 7-day wording.
  const due = invoice.due_date ? `by ${formatShortDate(invoice.due_date)}` : "within 7 days of this invoice";
  const note = invoice.notes?.trim()
    ? `<p style="${SECTION}"><strong>Note:</strong> ${escapeHtml(invoice.notes.trim()).replace(/\n/g, "<br/>")}</p>`
    : "";

  const intro = opts.isFirstInvoice
    ? `<p>Kia ora ${escapeHtml(greetingName)},</p>
       <p>Hope you and your whānau are well! Please find below your weekly invoice.</p>`
    : `<p>Kia ora ${escapeHtml(greetingName)},</p>
       <p>Please find below your invoice for the week starting ${formatShortDate(invoice.week_start_date)}.</p>`;

  const paymentBlock = opts.isFirstInvoice
    ? `
      <p style="${SUBHEAD}">How to pay</p>
      <ul style="${SECTION}">
        <li>Account Name: ${escapeHtml(BANK_ACCOUNT_NAME)}</li>
        <li>Account: ${escapeHtml(BANK_ACCOUNT_NUMBER)}</li>
        <li>Due: ${due}</li>
        <li>Reference: ${escapeHtml(reference)}</li>
      </ul>
      <p style="${SECTION}">
        <strong>Automatic payments (APs):</strong> If you've set one up (weekly/fortnightly), please flick us a
        quick text or reply so we can note it.
      </p>

      <p style="${SUBHEAD}">If paying is tricky right now</p>
      <p style="${SECTION}">
        No stress, please contact us before the due date and we'll arrange a simple, confidential plan that works
        for you.
      </p>

      <p style="${SUBHEAD}">Casual &amp; permanent days</p>
      <ul style="${SECTION}">
        <li>Casual sessions outside your current enrolment are $10 per hour.</li>
        <li>Want permanent days? Please let us know in advance and we'll check our session times and confirm
          availability.</li>
      </ul>

      <p style="${SUBHEAD}">Spotted something odd?</p>
      <p style="${SECTION}">
        If the amount looks off, you think you've already paid, or anything doesn't feel right, please contact us.
        No dramas, nine times out of ten it's our end being a bit picky and not matching your payment. We'll sort
        it quick-smart.
      </p>

      <p style="${SUBHEAD}">Help with fees</p>
      <p style="${SECTION}">
        You may be eligible for support (e.g., WINZ Childcare Subsidy, OSCAR Subsidy, or 20 Hours ECE). Reply to
        this email if you'd like links or a quick guide — happy to help.
      </p>
    `
    : `
      <p style="${SECTION}">
        Paying the same way as before — Account: ${escapeHtml(BANK_ACCOUNT_NAME)},
        ${escapeHtml(BANK_ACCOUNT_NUMBER)}, reference ${escapeHtml(reference)}. Due ${due}.
      </p>
    `;

  return `
    <div style="${WRAP}">
      <p style="${HEADING}">Beach Kids</p>
      <p style="${MUTED}">Invoice ${escapeHtml(invoice.invoice_number)}</p>

      ${intro}

      ${lineItemsTable(invoice)}

      ${note}

      <p style="${MUTED}">
        Issued ${formatShortDate(invoice.issued_date)}${invoice.due_date ? ` · Due ${formatShortDate(invoice.due_date)}` : ""} · A PDF copy is attached.
      </p>

      ${paymentBlock}

      <p style="${SUBHEAD}">Questions?</p>
      <p style="${SECTION}">Call/text Administration ${escapeHtml(ADMIN_PHONE)}, or just reply to this email.</p>

      <p>Ngā mihi nui,<br/>${escapeHtml(BANK_ACCOUNT_NAME)}</p>
      ${opts.isFirstInvoice ? `<p style="${MUTED}">Thank you for supporting local whānau-owned childcare.</p>` : ""}
    </div>
  `;
}

/** "02-0466-0345377-000" for any spacing of a NZ bank account. */
function bankAccountShown(s: string): string {
  const n = s.replace(/\D/g, "");
  return n.length >= 15 && n.length <= 16 ? [n.slice(0, 2), n.slice(2, 6), n.slice(6, 13), n.slice(13)].join("-") : s;
}

/** The email body sent for a statement — every invoice this family has
 * outstanding (sent but not yet marked paid), added up into one running
 * total. Doesn't include anything still in draft, paid, or voided.
 * In the Earlydesk design (shared pieces in ./brand). */
export function renderStatementEmail(statement: FamilyStatement): string {
  const reference = statement.outstandingInvoices[0] ? paymentReferenceSuggestion(statement.outstandingInvoices[0]) : "";
  const owing = statement.totalOwing;
  const body = [
    greeting(firstName(statement.bill_payer_name), "Here’s a summary of what’s currently outstanding on your account."),
    amountPanel({ label: owing > 0 ? "Total owing" : "Balance", figure: formatCurrency(owing), hint: owing > 0 ? "Across the invoices below" : "Nothing to pay. Thank you" }),
    statement.outstandingInvoices.length
      ? row(
          dataTable(
            ["Invoice", "Week", "Amount"],
            statement.outstandingInvoices.map((inv) => [inv.invoice_number, formatShortDate(inv.week_start_date), formatCurrency(invoiceBalance(inv) ?? inv.total_due)]),
            { alignRight: [2], total: ["Total currently owing", "", formatCurrency(owing)] }
          ),
          "padding:20px 0 0;"
        )
      : "",
    owing > 0 ? bankDetails({ payee: BANK_ACCOUNT_NAME, account: bankAccountShown(BANK_ACCOUNT_NUMBER), reference: reference || "Your child’s first name" }) : "",
    closing({ linesHtml: ["If you’ve already paid any of these, it may not have been matched yet. Let us know and we’ll check."], phone: ADMIN_PHONE, signoff: "The Beach Kids Waihi team" }),
  ].join("\n");
  return renderEmailDocument({ subject: "Statement of account — Beach Kids Waihi", preheader: owing > 0 ? `${formatCurrency(owing)} currently owing.` : "Nothing currently owing.", title: "Statement", meta: ["Statement of account"], body });
}

/** A statement for a chosen period: opening balance, the charges and
 * payments dated in the period, and the closing balance. In the Earlydesk
 * design (shared pieces in ./brand). */
export function renderPeriodStatementEmail(
  account: Pick<BillPayer, "full_name"> & { payment_reference?: string | null; bank_reference?: string | null },
  statement: StatementSummary,
  /** An optional note in the sender's own words, shown under the greeting (plain text). */
  note?: string | null
): string {
  const reference = bankReferenceOf(account);
  const range = fmtRange(statement.from, statement.to);
  const closingBal = statement.closingBalance;
  const body = [
    greeting(firstName(account.full_name), `Here’s your statement for <strong>${escapeHtml(range)}</strong>.`),
    note?.trim() ? row(note.trim().split(/\n{2,}/).map((p, i) => para(esc(p).replace(/\n/g, "<br>"), i ? "margin:12px 0 0;" : "")).join(""), "padding:0 0 18px;") : "",
    amountPanel({ label: closingBal > 0 ? "Balance owing" : closingBal < 0 ? "In credit" : "Balance", figure: formatCurrency(Math.abs(closingBal)), hint: `At ${fmtDate(statement.to)}` }),
    row(
      keyValueRows([
        { key: `Opening balance at ${fmtDate(statement.from)}`, value: formatCurrency(statement.openingBalance), strong: false },
        { key: "Charges", value: formatCurrency(statement.totalCharges), strong: false },
        { key: "Payments", value: `−${formatCurrency(statement.totalPayments)}`, strong: false },
        { key: `Closing balance at ${fmtDate(statement.to)}`, value: formatCurrency(closingBal) },
      ]),
      "padding:16px 0 0;"
    ),
    statement.entries.length
      ? row(
          dataTable(
            ["Date", "Details", "Charge", "Payment"],
            statement.entries.map((e) => [fmtDate(e.date), e.description, e.kind === "charge" ? formatCurrency(e.amount) : "", e.kind === "payment" ? formatCurrency(e.amount) : ""]),
            { alignRight: [2, 3] }
          ),
          "padding:22px 0 0;"
        )
      : row(small("No charges or payments in this period."), "padding:16px 0 0;"),
    statement.voided.length
      ? row(
          para("<strong>Cancelled invoices</strong>", "font-size:15px;") +
            small("These invoices were voided. Nothing is owed on them, and they aren’t included in the balances above.", "margin:4px 0 10px;") +
            dataTable(
              ["Issued", "Details", "Was", "To pay"],
              statement.voided.map((v) => [fmtDate(v.date), `${v.description} · Voided`, formatCurrency(v.originalAmount), formatCurrency(0)]),
              { alignRight: [2, 3] }
            ),
          "padding:22px 0 0;"
        )
      : "",
    closingBal > 0
      ? bankDetails({ payee: BANK_ACCOUNT_NAME, account: bankAccountShown(BANK_ACCOUNT_NUMBER), reference: reference || "Your child’s first name" })
      : reference
      ? row(small(`Your payment reference is <strong>${escapeHtml(reference)}</strong>.`), "padding:16px 0 0;")
      : "",
    closing({ linesHtml: ["If you’ve paid recently it may not show yet. Let us know and we’ll check."], phone: ADMIN_PHONE, signoff: "The Beach Kids Waihi team" }),
  ].join("\n");
  return renderEmailDocument({ subject: `Statement ${range} — Beach Kids Waihi`, preheader: `Your statement for ${range}.`, title: "Statement", meta: [range], body });
}
