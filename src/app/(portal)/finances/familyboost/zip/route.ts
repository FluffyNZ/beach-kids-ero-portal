import { NextResponse } from "next/server";
import { managementOnly } from "@/lib/data/profiles";
import { buildFamilyBoostDocuments } from "@/lib/familyboost/documents";
import { buildZip } from "@/lib/zip";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The ticked families' statements as one ZIP: ?quarter=2026-Q4&families=<id>,<id>. Approved ones as approved; the rest as drafts. */
export async function GET(req: Request) {
  if (await managementOnly()) return new NextResponse("Not allowed", { status: 403 });
  const url = new URL(req.url);
  const quarter = url.searchParams.get("quarter") ?? "";
  const ids = Array.from(new Set((url.searchParams.get("families") ?? "").split(",").filter(Boolean))).slice(0, 200);
  const files: Array<{ name: string; data: Uint8Array }> = [];
  for (const id of ids) {
    const docs = await buildFamilyBoostDocuments(quarter, id);
    if (docs) files.push({ name: docs.filename, data: docs.pdf });
  }
  if (!files.length) return new NextResponse("No statements for those families", { status: 404 });
  const zip = buildZip(files);
  const body = zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="FamilyBoost statements ${quarter}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
