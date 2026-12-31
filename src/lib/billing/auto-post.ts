// Posting a family's weekly charge automatically (0106): the rule.
//
// Only for a family on automatic payment whose Billing & payment settings
// say "Post weekly charges automatically", and only the draft for the week
// the weekly job has just drafted. It's posted when:
//   • nobody has approved or scheduled it already (p210: a schedule you set
//     is always kept, and an approval is yours to send),
//   • the draft isn't flagged (no fee waiting to be checked, and nothing
//     marked for review such as a fixed fee in a fully closed week),
//   • there's something to charge, and
//   • the fees are exactly the same as the family's last issued invoice —
//     so a fee change always comes to you first.
// Otherwise it stays a draft, with the reason, for you to approve.

import type { Invoice } from "@/lib/types";
import type { FamilyBillingPreferences } from "@/lib/billing/preferences";

const cents = (n: number) => Math.round(n * 100);
const money = (n: number) => `$${n.toFixed(2)}`;

export type AutoPostDecision = { post: true; email: boolean; /** A post this job started on an earlier run and couldn't deliver: finish it, don't approve it again. */ resume?: boolean } | { post: false; reason: string };

export function autoPostDecision(
  draft: Pick<Invoice, "status" | "hold_reason" | "total_due" | "bill_payer_email"> & Partial<Pick<Invoice, "approved_at" | "approved_by" | "scheduled_for" | "posted_automatically_at">> & { /** Why this week's fee needs a person to look first, if it does. */ review?: string | null },
  prefs: (Pick<FamilyBillingPreferences, "paymentMethod" | "invoiceEmails"> & { autoPost?: boolean }) | null,
  previous: Pick<Invoice, "total_due" | "invoice_number"> | null
): AutoPostDecision {
  if (!prefs?.autoPost || prefs.paymentMethod !== "automatic_payment") return { post: false, reason: "Not set to post automatically." };
  if (draft.status !== "draft") return { post: false, reason: "Already issued." };
  if (draft.scheduled_for) return { post: false, reason: "Already scheduled to send, so it's left on its schedule." };
  // Approved by nobody and marked as posted automatically: this job's own post from an earlier run that couldn't be delivered.
  const own = Boolean(draft.approved_at) && !draft.approved_by && Boolean(draft.posted_automatically_at);
  if (draft.approved_at && !own) return { post: false, reason: "Already approved by someone, so it's left for them to send." };
  if (draft.hold_reason) return { post: false, reason: "A fee needs checking first, so it's waiting for you." };
  if (draft.review) return { post: false, reason: `${draft.review}, so it's waiting for you to review.` };
  if (cents(draft.total_due) <= 0) return { post: false, reason: "Nothing to charge this week." };
  if (!previous) return { post: false, reason: "No earlier invoice to compare with: approve the first one yourself." };
  if (cents(previous.total_due) !== cents(draft.total_due)) {
    return { post: false, reason: `This week's fees (${money(draft.total_due)}) are different from their last invoice (${money(previous.total_due)}, ${previous.invoice_number}), so it's waiting for you. Their automatic payment may need changing.` };
  }
  // Emailed only if the family gets invoice emails and has an address.
  return { post: true, email: prefs.invoiceEmails !== "none" && Boolean(draft.bill_payer_email), ...(own ? { resume: true } : {}) };
}
