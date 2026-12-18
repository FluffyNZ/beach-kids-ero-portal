import { NextResponse, type NextRequest } from "next/server";
import { getRegistrationRegister } from "@/lib/data/registration";
import { asFilter, filterRows, filterWords, registerCounts, registerFileName } from "@/lib/registration/register";
import { buildRegistrationPdf } from "@/lib/registration/register-pdf";
import { CENTRE_NAME } from "@/lib/stock/format";

export const dynamic = "force-dynamic";

/** Staff → Registrations → PDF, with the same filter and search as the page. Management logins only. */
export async function GET(req: NextRequest) {
  const data = await getRegistrationRegister();
  if (data.state === "not_authorised") return new NextResponse("Not allowed", { status: 403 });
  if (data.state !== "ready") return new NextResponse("Registrations couldn't be loaded", { status: 503 });
  const show = asFilter(req.nextUrl.searchParams.get("show"));
  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 100);
  const pdf = buildRegistrationPdf({ rows: filterRows(data.rows, show, q), counts: registerCounts(data.rows), showing: filterWords(show, q), today: data.today, centreName: CENTRE_NAME, preparedBy: data.meName });
  const body = pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) as ArrayBuffer;
  return new NextResponse(body, {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${registerFileName(data.today, "pdf")}"`, "Cache-Control": "no-store" },
  });
}
