import { createClient } from "@/lib/supabase/server";
import { downloadPolicyFile, getPolicyFileRecord, getSignedPolicyUrl } from "@/lib/data/policies";
import { getCurrentProfile } from "@/lib/data/profiles";
import { isManagementRole } from "@/lib/access";

export const dynamic = "force-dynamic";

// One version of a policy's document, for the policy reader: shown on the
// page, opened as the original, printed or downloaded.
//
// The browser only ever knows the policy and version ids. Every request is
// checked again here: signed in, a login that may open Policies, and a
// version that belongs to that policy (read with the person's own access, so
// the database's rules apply too). Anything else gets the same "not found",
// whether the file exists or not. The storage path is never sent anywhere.
//
// Reading a file changes nothing: no approval, review or record is written.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Types the browser may show in place. Everything else only downloads. */
const INLINE_TYPES: Record<string, string> = { "application/pdf": "application/pdf", "image/png": "image/png", "image/jpeg": "image/jpeg", "image/jpg": "image/jpeg" };

/** Files larger than this are handed over by a short-lived link instead, because the server can't pass them through itself. */
const MAX_PASS_THROUGH_BYTES = 4_000_000;

const BASE_HEADERS = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Earlydesk-Policy-File": "1", "Referrer-Policy": "no-referrer" };

function refuse(status: 401 | 404 | 502, message: string) {
  return new Response(message, { status, headers: { ...BASE_HEADERS, "Content-Type": "text/plain; charset=utf-8" } });
}

function contentDisposition(kind: "inline" | "attachment", filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\\r\n]/g, "_") || "policy";
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export async function GET(request: Request, { params }: { params: { id: string; versionId: string } }) {
  if (!UUID.test(params.id) || !UUID.test(params.versionId)) return refuse(404, "Not found");

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return refuse(401, "Sign in to open this document.");
  const profile = await getCurrentProfile();
  if (!profile || !isManagementRole(profile.role)) return refuse(404, "Not found");

  const record = await getPolicyFileRecord(params.id, params.versionId);
  if (!record) return refuse(404, "Not found");

  const wantsDownload = new URL(request.url).searchParams.get("download") === "1";
  const inlineType = INLINE_TYPES[(record.mimeType ?? "").toLowerCase()] ?? null;
  const asAttachment = wantsDownload || !inlineType;
  const filename = record.originalFilename || `policy-version-${record.versionNumber}`;

  if ((record.fileSizeBytes ?? 0) > MAX_PASS_THROUGH_BYTES) {
    const url = await getSignedPolicyUrl(record.storagePath, asAttachment ? { download: filename } : undefined);
    if (!url) return refuse(502, "The document couldn’t be loaded. Try again.");
    return new Response(null, { status: 307, headers: { ...BASE_HEADERS, Location: url } });
  }

  const blob = await downloadPolicyFile(record.storagePath);
  if (!blob) return refuse(502, "The document couldn’t be loaded. Try again.");

  return new Response(blob, {
    status: 200,
    headers: {
      ...BASE_HEADERS,
      "Content-Type": inlineType ?? "application/octet-stream",
      "Content-Length": String(blob.size),
      "Content-Disposition": contentDisposition(asAttachment ? "attachment" : "inline", filename),
    },
  });
}
