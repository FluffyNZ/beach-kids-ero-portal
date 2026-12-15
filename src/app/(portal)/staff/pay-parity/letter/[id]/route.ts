import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/data/profiles";
import { getLetterPdf } from "@/lib/data/pay-parity-letter";

export const dynamic = "force-dynamic";

/** A pay parity step letter, exactly as it's attached. Admin logins only
 * (the database refuses anyone else as well). */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const me = await getCurrentProfile();
  if (me?.role !== "admin" || (me as { active?: boolean }).active === false) return new NextResponse("Not allowed", { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return new NextResponse("Not found", { status: 404 });
  const letter = await getLetterPdf(params.id);
  if (!letter) return new NextResponse("Not found", { status: 404 });
  const body = letter.bytes.buffer.slice(letter.bytes.byteOffset, letter.bytes.byteOffset + letter.bytes.byteLength) as ArrayBuffer;
  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${letter.fileName.replace(/["\\]/g, "")}"`,
      "Cache-Control": "no-store, private",
    },
  });
}
