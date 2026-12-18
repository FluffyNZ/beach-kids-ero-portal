import { NextResponse, type NextRequest } from "next/server";
import { getRegistrationRegister } from "@/lib/data/registration";
import { asFilter, filterRows, registerFileName, registrationCsv } from "@/lib/registration/register";

export const dynamic = "force-dynamic";

/** Staff → Registrations → CSV, with the same filter and search as the page. Management logins only. */
export async function GET(req: NextRequest) {
  const data = await getRegistrationRegister();
  if (data.state === "not_authorised") return new NextResponse("Not allowed", { status: 403 });
  if (data.state !== "ready") return new NextResponse("Registrations couldn't be loaded", { status: 503 });
  const show = asFilter(req.nextUrl.searchParams.get("show"));
  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 100);
  return new NextResponse(registrationCsv(filterRows(data.rows, show, q)), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${registerFileName(data.today, "csv")}"`, "Cache-Control": "no-store" },
  });
}
