import { NextResponse } from "next/server";
import { getInvoiceById } from "@/lib/data/invoices";
import { managementOnly } from "@/lib/data/profiles";
import { buildInvoiceDocuments } from "@/lib/invoices/document";

export const dynamic = "force-dynamic";

/** The invoice email exactly as the family would see it (preview only — nothing is sent). */
export async function GET(req: Request, { params }: { params: { id: string } }) {
  if (await managementOnly()) return new NextResponse("Not allowed", { status: 403 });
  const invoice = await getInvoiceById(params.id);
  if (!invoice) return new NextResponse("Invoice not found", { status: 404 });
  // Pictures come from this site, so the preview also works before the next deploy reaches www.
  const { email } = await buildInvoiceDocuments(invoice, undefined, { assetBase: `${new URL(req.url).origin}/email` });
  return new NextResponse(email.html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
