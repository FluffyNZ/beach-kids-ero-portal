import "server-only";
// Photo permission check for design emails: used when reviewing, approving,
// sending, scheduling, and again by the scheduler just before a scheduled
// send (so a permission withdrawn in the meantime stops it).
//
// Stage 4: the permission is the email's own (newsletter by default, or
// centre notices), and a photo chosen from Photos is checked against the
// children tagged in the gallery NOW as well as those in the email, so a
// child tagged after it was chosen is never missed. A gallery photo that
// has since been deleted holds the email back.
import { designPhotoUse, photosIn, type Design, type DesignPhotoUse } from "@/lib/email-design/model";
import { PURPOSE_OF, type BlockedPhoto } from "@/lib/email-design/photo-words";

export type PhotoCheck = { unknown: number[]; blocked: BlockedPhoto[]; use: DesignPhotoUse };

/** The email's own family exemption: every recipient is about the same child. */
export function ownChildOf(recipientChildIds: Array<string | null>): string | null {
  return recipientChildIds.length > 0 && recipientChildIds.every((id) => id && id === recipientChildIds[0]) ? recipientChildIds[0] : null;
}

/** What the gallery says about each photo now (null: couldn't be checked). */
export async function galleryFacts(supabase: any, ids: string[]): Promise<Map<string, { deleted: boolean; noChildren: boolean; childIds: string[] }> | null> {
  const out = new Map<string, { deleted: boolean; noChildren: boolean; childIds: string[] }>();
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (!unique.length) return out;
  const { data, error } = await supabase.rpc("photo_gallery_facts", { p_ids: unique });
  if (error) return null;
  for (const r of (data ?? []) as any[]) out.set(r.photo_id, { deleted: Boolean(r.deleted), noChildren: Boolean(r.no_children), childIds: ((r.child_ids ?? []) as string[]).map(String) });
  return out;
}

/** Photos of children need the email's photo permission (newsletters or
 * centre notices), except a child's photos going only to that child's own
 * family (a birthday email). */
export async function checkDesignPhotos(supabase: any, design: Design, recipientChildIds: Array<string | null> = []): Promise<PhotoCheck> {
  const use = designPhotoUse(design);
  const own = ownChildOf(recipientChildIds);
  const photos = photosIn(design).filter((p) => p.photo.src);
  const blocked: BlockedPhoto[] = [];

  // Photos from the gallery: what's tagged there now.
  const fromGallery = photos.filter((p) => p.photo.galleryId);
  const facts = fromGallery.length ? await galleryFacts(supabase, fromGallery.map((p) => p.photo.galleryId!)) : new Map();
  const galleryTags = new Map<number, string[]>();
  for (const p of fromGallery) {
    const f = facts?.get(p.photo.galleryId!);
    if (!facts) blocked.push({ photo: p.index, child: "", text: `Photo ${p.index} is from Photos and couldn't be checked against the gallery just now. Try again in a moment.` });
    else if (!f || f.deleted) blocked.push({ photo: p.index, child: "", text: `Photo ${p.index} has been deleted from Photos. Replace or remove it.` });
    else galleryTags.set(p.index, f.childIds);
  }

  const unknown = photos.filter((p) => p.photo.people.status === "unknown" && !(galleryTags.get(p.index)?.length)).map((p) => p.index);
  const tagged = photos.flatMap((p) => {
    const ids = new Set<string>([...(p.photo.people.status === "tagged" ? p.photo.people.childIds : []), ...(galleryTags.get(p.index) ?? [])]);
    return Array.from(ids)
      .filter((id) => id !== own)
      .map((id) => ({ photo: p.index, id }));
  });
  if (tagged.length === 0) return { unknown, blocked, use };
  const ids = Array.from(new Set(tagged.map((t) => t.id)));
  const [{ data: kids }, { data: perms }] = await Promise.all([
    supabase.from("children").select("id, full_name, preferred_name").in("id", ids),
    supabase.from("child_permissions_current").select("child_id, decision").eq("purpose", PURPOSE_OF[use]).in("child_id", ids),
  ]);
  const granted = new Set(((perms ?? []) as any[]).filter((p) => p.decision === "granted").map((p) => p.child_id));
  const name = (id: string) => {
    const k = ((kids ?? []) as any[]).find((x) => x.id === id);
    return k ? k.preferred_name || k.full_name : "A child";
  };
  return { unknown, blocked: [...blocked, ...tagged.filter((t) => !granted.has(t.id)).map((t) => ({ photo: t.photo, child: name(t.id) }))], use };
}
