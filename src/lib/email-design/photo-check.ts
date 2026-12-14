import "server-only";
// Photo permission check for design emails: used when approving, sending,
// scheduling, and again by the scheduler just before a scheduled send (so
// a permission withdrawn in the meantime stops it).
import { photosIn, type Design } from "@/lib/email-design/model";

const NEWSLETTER_PERMISSION = "image_newsletter";

export type PhotoCheck = { unknown: number[]; blocked: Array<{ photo: number; child: string }> };

/** Photos of children need newsletter photo permission, except a child's
 * photos going only to that child's own family (a birthday email). */
export async function checkDesignPhotos(supabase: any, design: Design, recipientChildIds: Array<string | null> = []): Promise<PhotoCheck> {
  const own = recipientChildIds.length > 0 && recipientChildIds.every((id) => id && id === recipientChildIds[0]) ? recipientChildIds[0] : null;
  const photos = photosIn(design).filter((p) => p.photo.src);
  const unknown = photos.filter((p) => p.photo.people.status === "unknown").map((p) => p.index);
  const tagged = photos.flatMap((p) => (p.photo.people.status === "tagged" ? p.photo.people.childIds.filter((id) => id !== own).map((id) => ({ photo: p.index, id })) : []));
  if (tagged.length === 0) return { unknown, blocked: [] };
  const ids = Array.from(new Set(tagged.map((t) => t.id)));
  const [{ data: kids }, { data: perms }] = await Promise.all([
    supabase.from("children").select("id, full_name, preferred_name").in("id", ids),
    supabase.from("child_permissions_current").select("child_id, decision").eq("purpose", NEWSLETTER_PERMISSION).in("child_id", ids),
  ]);
  const granted = new Set(((perms ?? []) as any[]).filter((p) => p.decision === "granted").map((p) => p.child_id));
  const name = (id: string) => {
    const k = ((kids ?? []) as any[]).find((x) => x.id === id);
    return k ? k.preferred_name || k.full_name : "A child";
  };
  return { unknown, blocked: tagged.filter((t) => !granted.has(t.id)).map((t) => ({ photo: t.photo, child: name(t.id) })) };
}
