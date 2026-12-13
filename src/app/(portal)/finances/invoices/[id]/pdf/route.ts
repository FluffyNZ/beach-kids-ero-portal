import { NextResponse } from "next/server";
import { getInvoiceById } from "@/lib/data/invoices";
import { managementOnly } from "@/lib/data/profiles";
import { buildInvoiceDocuments } from "@/lib/invoices/document";

export const dynamic = "force-dynamic";

/** The invoice PDF exactly as it's attached to the family's email. */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  if (await managementOnly()) return new NextResponse("Not allowed", { status: 403 });
  const invoice = await getInvoiceById(params.id);
  if (!invoice) return new NextResponse("Invoice not found", { status: 404 });
  const { pdf, filename } = await buildInvoiceDocuments(invoice);
  // A plain ArrayBuffer copy of the bytes: what the response body type accepts.
  const body = pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) as ArrayBuffer;
  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
