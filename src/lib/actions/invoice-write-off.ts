"use server";

// Writing off a small balance left on an issued invoice (0162). Admin logins
// only, and only through the database functions, which check everything again:
// the invoice is issued and unpaid, the amount is exactly what is left, and it
// is $20.00 or less. Nothing is refunded, credited or emailed.

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { formatCurrency } from "@/lib/utils";
import { WRITE_OFF_MAX } from "@/lib/invoices/workflow";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Result = { ok: true; amount: number } | { ok: false; error: string };

function friendly(message: string | undefined): string {
  const m = message ?? "";
  if (/invoice_write_off|PGRST202|schema cache|does not exist/i.test(m) && !/write_off_/.test(m)) return "Writing off a balance needs the 0162 database update. Nothing was changed.";
  if (/not_allowed/.test(m)) return "Only an admin login can write off a balance. Nothing was changed.";
  if (/write_off_too_much/.test(m)) return `Only a balance of ${formatCurrency(WRITE_OFF_MAX)} or less can be written off. Nothing was changed.`;
  if (/write_off_changed/.test(m)) return "The amount left on this invoice has changed. Refresh the page and check it again. Nothing was changed.";
  if (/write_off_not_owed/.test(m)) return "There's nothing left to write off on this invoice. Refresh the page.";
  if (/give a short reason/.test(m)) return "Add a short reason first.";
  return "That didn't work. Nothing was changed.";
}
function refresh() {
  revalidatePath("/finances/invoices");
  revalidatePath("/finances/clients", "layout");
  revalidatePath("/finances/statements");
  revalidatePath("/finances/fees", "layout");
}

export async function writeOffInvoiceBalance(input: { invoiceId: string; expected: number; reason: string; requestKey: string }): Promise<Result> {
  const reason = (input.reason ?? "").trim();
  if (!UUID.test(input.invoiceId) || !UUID.test(input.requestKey)) return { ok: false, error: "Refresh the page and try again." };
  if (!reason) return { ok: false, error: "Add a short reason first." };
  if (reason.length > 200) return { ok: false, error: "Keep the reason under 200 characters." };
  if (!(input.expected > 0) || input.expected > WRITE_OFF_MAX) return { ok: false, error: friendly("write_off_too_much") };
  const { data, error } = await (createClient() as any).rpc("invoice_write_off", { p_invoice_id: input.invoiceId, p_expected: input.expected, p_reason: reason, p_request: input.requestKey });
  if (error) return { ok: false, error: friendly(error.message) };
  refresh();
  return { ok: true, amount: Number(data?.amount ?? input.expected) };
}

export async function undoInvoiceWriteOff(writeOffId: string): Promise<Result> {
  if (!UUID.test(writeOffId)) return { ok: false, error: "Refresh the page and try again." };
  const { data, error } = await (createClient() as any).rpc("invoice_write_off_undo", { p_write_off_id: writeOffId });
  if (error) return { ok: false, error: friendly(error.message) };
  refresh();
  return { ok: true, amount: Number(data?.amount ?? 0) };
}
