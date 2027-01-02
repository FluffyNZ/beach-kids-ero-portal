import { NextResponse } from "next/server";
import { managementOnly } from "@/lib/data/profiles";
import { buildFamilyBoostDocuments, exampleDocuments, type FamilyBoostExample } from "@/lib/familyboost/documents";
import { quarterByKey } from "@/lib/familyboost/quarters";

export const dynamic = "force-dynamic";

/** A family's FamilyBoost statement PDF: ?quarter=2026-Q4&family=<id> (the approved one, or a draft), &statement=<id> for an earlier version, &download=1 to save it. &example=standard: a made-up family's. */
export async function GET(req: Request) {
  if (await managementOnly()) return new NextResponse("Not allowed", { status: 403 });
  const url = new URL(req.url);
  const quarter = url.searchParams.get("quarter") ?? "";
  const family = url.searchParams.get("family") ?? "";
  const example = url.searchParams.get("example") as FamilyBoostExample | null;
  const sample = example && quarterByKey(quarter);
  const docs = sample ? await exampleDocuments(sample, example) : await buildFamilyBoostDocuments(quarter, family, { statementId: url.searchParams.get("statement") ?? undefined });
  if (!docs) return new NextResponse("No statement for that family and quarter", { status: 404 });
  const body = docs.pdf.buffer.slice(docs.pdf.byteOffset, docs.pdf.byteOffset + docs.pdf.byteLength) as ArrayBuffer;
  const name = docs.filename.replace(/"/g, "");
  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${url.searchParams.get("download") === "1" ? "attachment" : "inline"}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "no-store",
    },
  });
}
