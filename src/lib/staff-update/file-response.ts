import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// Sends one policy document that the database has already said this person
// may open. Shared by My day and the private email page. The storage address
// never leaves the server, except as a one-minute link for a very large file.

const BUCKET = process.env.NEXT_PUBLIC_POLICIES_BUCKET || "policies";
const INLINE: Record<string, string> = { "application/pdf": "application/pdf", "image/png": "image/png", "image/jpeg": "image/jpeg", "image/jpg": "image/jpeg" };
const MAX_PASS_THROUGH_BYTES = 4_000_000;
const BASE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Earlydesk-Policy-File": "1", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };
export const refuseFile = (status: 401 | 404 | 502, message: string) => new Response(message, { status, headers: { ...BASE, "Content-Type": "text/plain; charset=utf-8" } });
export type AllowedFile = { path: string; name: string | null; mime: string | null; size: number | null; version: number };

export async function fileResponse(f: AllowedFile, download: boolean): Promise<Response> {
  const db = createAdminClient() as any;
  const inline = INLINE[String(f.mime ?? "").toLowerCase()] ?? null, attach = download || !inline;
  const name = String(f.name || `policy-version-${f.version}`), ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  if (Number(f.size ?? 0) > MAX_PASS_THROUGH_BYTES) {
    const { data } = await db.storage.from(BUCKET).createSignedUrl(f.path, 60, attach ? { download: name } : undefined);
    return data?.signedUrl ? new Response(null, { status: 307, headers: { ...BASE, Location: data.signedUrl } }) : refuseFile(502, "The document couldn’t be loaded. Try again.");
  }
  const { data: blob } = await db.storage.from(BUCKET).download(f.path);
  if (!blob) return refuseFile(502, "The document couldn’t be loaded. Try again.");
  return new Response(blob, { status: 200, headers: { ...BASE, "Content-Type": inline ?? "application/octet-stream", "Content-Length": String(blob.size), "Content-Disposition": `${attach ? "attachment" : "inline"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}` } });
}
