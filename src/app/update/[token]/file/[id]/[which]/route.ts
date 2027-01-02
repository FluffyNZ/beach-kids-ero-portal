import { byLink } from "@/lib/staff-update/link";
import { fileResponse, refuseFile, type AllowedFile } from "@/lib/staff-update/file-response";

export const dynamic = "force-dynamic";

// The same document, for someone reading from their private email link. The
// database checks the link, the person, the dates and the version each time.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request, { params }: { params: { token: string; id: string; which: string } }) {
  if (!UUID.test(params.id) || (params.which !== "assigned" && params.which !== "compare")) return refuseFile(404, "Not found");
  const r = await byLink<{ file: AllowedFile | null }>(params.token, "file", { id: params.id, which: params.which });
  if (r.kind === "failed") return refuseFile(r.error?.code === "42501" ? 404 : 502, "The document couldn’t be loaded. Try again.");
  return r.kind === "ok" && r.data.file?.path ? fileResponse(r.data.file, new URL(request.url).searchParams.get("download") === "1") : refuseFile(404, "Not found");
}
