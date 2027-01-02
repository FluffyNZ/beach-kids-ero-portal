import { getCurrentProfile } from "@/lib/data/profiles";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

// The document in someone's own review: the exact version they were asked to
// read, or the one approved copy they may compare it with. Nothing else can
// be reached from here. The database checks the login, the person, the dates
// and the version every time (su_file, service key only), and anyone else
// gets the same "not found". The storage address never leaves the server.
// Opening it changes nothing and never signs.

const BUCKET = process.env.NEXT_PUBLIC_POLICIES_BUCKET || "policies";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INLINE: Record<string, string> = { "application/pdf": "application/pdf", "image/png": "image/png", "image/jpeg": "image/jpeg", "image/jpg": "image/jpeg" };
const MAX_PASS_THROUGH_BYTES = 4_000_000;
const BASE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Earlydesk-Policy-File": "1", "Referrer-Policy": "no-referrer" };
const refuse = (status: 401 | 404 | 502, message: string) => new Response(message, { status, headers: { ...BASE, "Content-Type": "text/plain; charset=utf-8" } });

export async function GET(request: Request, { params }: { params: { id: string; which: string } }) {
  if (!UUID.test(params.id) || (params.which !== "assigned" && params.which !== "compare")) return refuse(404, "Not found");
  const profile = (await getCurrentProfile()) as { id: string } | null;
  if (!profile) return refuse(401, "Sign in to open this document.");
  const db = createAdminClient() as any;
  const { data: f, error } = await db.rpc("su_file", { p_profile: profile.id, p_assignment: params.id, p_which: params.which });
  if (error) return refuse(502, "The document couldn’t be loaded. Try again.");
  if (!f?.path) return refuse(404, "Not found");
  const inline = INLINE[String(f.mime ?? "").toLowerCase()] ?? null, attach = new URL(request.url).searchParams.get("download") === "1" || !inline;
  const name = String(f.name || `policy-version-${f.version}`), ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  if (Number(f.size ?? 0) > MAX_PASS_THROUGH_BYTES) {
    const { data } = await db.storage.from(BUCKET).createSignedUrl(f.path, 60, attach ? { download: name } : undefined);
    return data?.signedUrl ? new Response(null, { status: 307, headers: { ...BASE, Location: data.signedUrl } }) : refuse(502, "The document couldn’t be loaded. Try again.");
  }
  const { data: blob } = await db.storage.from(BUCKET).download(f.path);
  if (!blob) return refuse(502, "The document couldn’t be loaded. Try again.");
  return new Response(blob, { status: 200, headers: { ...BASE, "Content-Type": inline ?? "application/octet-stream", "Content-Length": String(blob.size), "Content-Disposition": `${attach ? "attachment" : "inline"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}` } });
}
