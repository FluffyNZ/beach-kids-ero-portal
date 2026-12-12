import { NextResponse } from "next/server";
import { getInvoiceById } from "@/lib/data/invoices";
import { managementOnly } from "@/lib/data/profiles";
import { buildInvoiceEmail } from "@/lib/invoices/deliver";

export const dynamic = "force-dynamic";

/** The invoice email as the family would see it (preview only — nothing is sent). */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  if (await managementOnly()) return new NextResponse("Not allowed", { status: 403 });
  const invoice = await getInvoiceById(params.id);
  if (!invoice) return new NextResponse("Invoice not found", { status: 404 });
  const email = await buildInvoiceEmail(invoice);
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
  const page = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Preview: ${esc(email.subject)}</title><meta name="robots" content="noindex"></head>
<body style="margin:0;background:#FAF8F5;font-family:Arial,Helvetica,sans-serif;color:#292735">
<div style="max-width:640px;margin:0 auto;padding:16px">
<p style="font-size:12px;background:#F4F0FB;border-radius:8px;padding:8px 12px">Preview only — nothing has been sent. To: ${esc(invoice.bill_payer_email ?? "no email on file")} · Subject: ${esc(email.subject)} · Attachment: ${esc(email.attachments[0].filename)}</p>
<div style="background:#fff;border-radius:12px;padding:16px">${email.html}</div></div></body></html>`;
  return new NextResponse(page, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
