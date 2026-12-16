import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/data/profiles";

// The family's own pages (/whanau). Everything comes through database
// functions that run as the signed-in family and apply the link checks
// (0132): while the app is off, or a link is paused, restricted or ended,
// they return nothing. In stage B that's only the children's first names
// and rooms; photos and updates come in later stages.

export type WhanauHome =
  | { state: "not_family" }
  | { state: "not_ready" }
  | { state: "app_off"; name: string }
  | { state: "ready"; name: string; email: string; noticeSeen: boolean; children: Array<{ id: string; firstName: string; roomName: string | null; relationship: string }> };

export async function getWhanauHome(): Promise<WhanauHome> {
  const me = await getCurrentProfile();
  if (!me || (me as { role?: string }).role !== "whanau") return { state: "not_family" };
  const supabase = createClient() as any;
  const [onRes, seenRes, kidsRes] = await Promise.all([supabase.rpc("family_app_enabled"), supabase.rpc("my_family_notice_seen"), supabase.rpc("my_family_children")]);
  if (onRes.error || kidsRes.error) return { state: "not_ready" };
  const name = String(me.full_name ?? "").trim() || "there";
  if (!onRes.data) return { state: "app_off", name };
  return {
    state: "ready",
    name,
    email: (me as { email?: string }).email ?? "",
    noticeSeen: !!seenRes.data,
    children: ((kidsRes.data ?? []) as any[]).map((k) => ({ id: k.child_id, firstName: k.first_name, roomName: k.room_name ?? null, relationship: k.relationship })),
  };
}
