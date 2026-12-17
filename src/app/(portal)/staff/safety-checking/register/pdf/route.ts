import { NextResponse } from "next/server";
import { getSafetyData } from "@/lib/data/safety-checks";
import { registerRows, registerSummary } from "@/lib/safety-checks/register";
import { buildSafetyRegisterPdf, registerPdfName } from "@/lib/safety-checks/register-pdf";
import { CENTRE_NAME } from "@/lib/stock/format";

export const dynamic = "force-dynamic";

/** Staff → Safety checking → Register → PDF. Admin logins only, like the records it lists. */
export async function GET() {
  const data = await getSafetyData();
  if (data.state === "not_authorised") return new NextResponse("Not allowed", { status: 403 });
  if (data.state !== "ready") return new NextResponse("Safety checking couldn't be loaded", { status: 503 });
  const pdf = buildSafetyRegisterPdf({ rows: registerRows(data.people), summary: registerSummary(data.people), today: data.today, centreName: CENTRE_NAME, preparedBy: data.meName });
  const body = pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) as ArrayBuffer;
  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${registerPdfName(data.today)}"`,
      "Cache-Control": "no-store",
    },
  });
}
