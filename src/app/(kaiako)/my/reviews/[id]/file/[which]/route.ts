import { getCurrentProfile } from "@/lib/data/profiles";
import { createAdminClient } from "@/lib/supabase/admin";
import { fileResponse, refuseFile } from "@/lib/staff-update/file-response";

export const dynamic = "force-dynamic";

// The document in someone's own review: the exact version they were asked to
// read, or the one approved copy they may compare it with. Nothing else can
// be reached from here. The database checks the login, the person, the dates
// and the version every time (su_file, service key only), and anyone else
// gets the same "not found". Opening it changes nothing and never signs.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request, { params }: { params: { id: string; which: string } }) {
  if (!UUID.test(params.id) || (params.which !== "assigned" && params.which !== "compare")) return refuseFile(404, "Not found");
  const profile = (await getCurrentProfile()) as { id: string } | null;
  if (!profile) return refuseFile(401, "Sign in to open this document.");
  const { data: f, error } = await (createAdminClient() as any).rpc("su_file", { p_profile: profile.id, p_assignment: params.id, p_which: params.which });
  if (error) return refuseFile(502, "The document couldn’t be loaded. Try again.");
  return f?.path ? fileResponse(f, new URL(request.url).searchParams.get("download") === "1") : refuseFile(404, "Not found");
}
