import "server-only";
// Photos (stage 4): for marketing media copied from the Photos gallery,
// what the gallery says about that photo now — whether it's been deleted,
// and every child tagged in it — so a post is never published without
// accounting for a child tagged after it was chosen.
import { galleryFacts } from "@/lib/email-design/photo-check";
import type { MarketingPostMedia } from "@/lib/types";

type MediaRow = { id: string; photo_id?: string | null; people_confirmed_at?: string | null };

/** The stage 4 fields for each media row (by media id). */
export async function galleryFieldsFor(supabase: any, rows: MediaRow[]): Promise<Map<string, Pick<MarketingPostMedia, "photoId" | "peopleConfirmedAt" | "gallery">>> {
  const out = new Map<string, Pick<MarketingPostMedia, "photoId" | "peopleConfirmedAt" | "gallery">>();
  const photoIds = Array.from(new Set(rows.map((r) => r.photo_id).filter(Boolean) as string[]));
  const facts = photoIds.length ? await galleryFacts(supabase, photoIds) : new Map();
  const childIds = Array.from(new Set(Array.from(facts?.values() ?? []).flatMap((f) => f.childIds)));
  const { data: kids } = childIds.length ? await supabase.from("children").select("id, full_name").in("id", childIds) : { data: [] };
  const name = new Map<string, string>(((kids ?? []) as any[]).map((k) => [k.id, k.full_name]));
  for (const r of rows) {
    const has0126 = "people_confirmed_at" in r;
    const f = r.photo_id ? facts?.get(r.photo_id) : null;
    out.set(r.id, {
      photoId: r.photo_id ?? null,
      peopleConfirmedAt: has0126 ? r.people_confirmed_at ?? null : undefined,
      gallery: r.photo_id ? (facts ? { checked: true, deleted: !f || f.deleted, children: ((f?.childIds ?? []) as string[]).map((id: string) => ({ id, name: name.get(id) ?? "A child" })) } : { checked: false, deleted: false, children: [] }) : null,
    });
  }
  return out;
}
