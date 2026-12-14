"use server";

// FamilyBoost statements: send yourself a test (stage 5b). Approving,
// scheduling and sending to families come in stage 5c.

import { managementOnly } from "@/lib/data/profiles";
import { buildFamilyBoostDocuments } from "@/lib/familyboost/documents";
import { getInvoiceFromAddress, getResendClient } from "@/lib/email/resend-client";
import { getAuthorisedTestAddresses } from "@/lib/email/test-addresses";
import { toBase64 } from "@/lib/invoices/pdf";

export type FamilyBoostTestResult = { success: true; to: string } | { success: false; error: string };

/** The exact email and PDF a family would get (marked [Test] and Draft), to an authorised test address only. Nothing is recorded against the family. */
export async function sendFamilyBoostTest(quarterKey: string, billPayerId: string, to: string): Promise<FamilyBoostTestResult> {
  const refused = await managementOnly();
  if (refused) return { success: false, error: refused };
  const address = to.trim().toLowerCase();
  const allowed = await getAuthorisedTestAddresses();
  if (!address || !allowed.includes(address)) return { success: false, error: `${to || "That address"} isn't an authorised test address. Choose one from the list.` };
  const docs = await buildFamilyBoostDocuments(quarterKey, billPayerId, { test: true });
  if (!docs) return { success: false, error: "There's no statement for that family this quarter." };
  try {
    const { data, error } = await getResendClient().emails.send({
      from: getInvoiceFromAddress(),
      to: [address],
      subject: docs.email.subject,
      html: docs.email.html,
      text: docs.email.text,
      attachments: [{ filename: docs.filename, content: toBase64(docs.pdf) }],
      tags: [{ name: "earlydesk_test", value: "true" }],
    });
    if (error || !data?.id) return { success: false, error: `The test wasn't sent: ${error?.message ?? "no confirmation from the email service"}. Nothing was sent to the family.` };
  } catch (err) {
    return { success: false, error: `The test wasn't sent: ${err instanceof Error ? err.message : String(err)}. Nothing was sent to the family.` };
  }
  return { success: true, to: address };
}
