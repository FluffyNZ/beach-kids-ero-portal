import "server-only";
// Photos (stage 4): keeping the usage history (photo_uses, 0126) in step
// with the emails and marketing posts that use gallery photos. Each call
// rewrites the uses for ONE email (all its recipients) or ONE post from
// what it contains now: a photo taken out of a draft drops off; once sent
// or published, a use is kept for good (the database makes sure).
//
// Best effort: if the history can't be written (for example before 0126 is
// run) the email or post itself is never held up. Only ids, the subject or
// title and the audience are stored; never the email's content.
import { createHash } from "crypto";
import { normalizeDesign, photosIn, designPhotoUse } from "@/lib/email-design/model";
import { galleryFacts, ownChildOf } from "@/lib/email-design/photo-check";
import type { UseStatus } from "@/lib/photos/uses";
import { tokenLabel } from "@/lib/email-format";

type Item = { photo_id: string; permission_use: string; status: UseStatus; child_ids: string[]; own_child_id?: string | null };

/** A stable id for an email (its recipients' rows share created_at and created_by). */
export function emailUseRef(createdAt: string, createdBy: string | null): string {
  const h = createHash("md5").update(`email|${createdBy ?? ""}|${createdAt}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function write(supabase: any, args: { kind: string; ref: string; label: string; link: string; audience: string; items: Item[]; actor?: string | null }) {
  try {
    const { error } = await supabase.rpc("sync_photo_uses", { p_kind: args.kind, p_ref: args.ref, p_label: args.label.slice(0, 200), p_link: args.link.slice(0, 300), p_audience: args.audience.slice(0, 200), p_items: args.items, p_actor: args.actor ?? null });
    if (error && !/sync_photo_uses|function/i.test(error.message ?? "")) console.warn("[photos] usage not recorded", args.kind, error.code ?? "");
  } catch {
    /* never hold up the email or post */
  }
}

/** Every row of the email that `row` belongs to. */
async function batchOf(supabase: any, row: { created_at: string; created_by: string | null }): Promise<any[]> {
  let q = supabase.from("email_messages").select("id, status, subject, design, child_id, created_at, created_by, scheduled_for, scheduled_by, sent_at, reminder_kind").eq("created_at", row.created_at);
  q = row.created_by ? q.eq("created_by", row.created_by) : q.is("created_by", null);
  const { data } = await q;
  return (data ?? []) as any[];
}

/** Whether a saved design (raw) has any photo from Photos. */
export function hasGalleryPhotos(raw: unknown): boolean {
  if (!raw) return false;
  return photosIn(normalizeDesign(raw)).some((p) => p.photo.src && p.photo.galleryId);
}

/** Records the gallery photos in one email. Pass any one of its rows (or
 * its created_at/created_by after it's been deleted). */
export async function syncEmailPhotoUses(supabase: any, row: { created_at: string; created_by: string | null }, opts: { actor?: string | null; hadGallery?: boolean } = {}): Promise<void> {
  if (!row?.created_at) return;
  const rows = await batchOf(supabase, row);
  const ref = emailUseRef(row.created_at, row.created_by);
  const withDesign = rows.find((r) => (r.status === "draft" || r.status === "failed") && r.design) ?? rows.find((r) => r.design);
  if (!withDesign) {
    if (!opts.hadGallery) return;
    // Deleted (or not a design email): unsent uses drop off.
    await write(supabase, { kind: "newsletter", ref, label: "", link: "", audience: "", items: [] });
    await write(supabase, { kind: "notice", ref, label: "", link: "", audience: "", items: [] });
    await write(supabase, { kind: "email", ref, label: "", link: "", audience: "", items: [] });
    return;
  }
  const design = normalizeDesign(withDesign.design);
  const own = ownChildOf(rows.map((r) => r.child_id ?? null));
  const use = designPhotoUse(design);
  const kind = own ? "email" : use === "notices" ? "notice" : "newsletter";
  const sent = rows.some((r) => r.status === "sent" || r.status === "sending");
  const status: UseStatus = sent ? "sent" : rows.some((r) => r.scheduled_for && (r.status === "draft" || r.status === "failed")) ? "scheduled" : "draft";
  const photos = photosIn(design).filter((p) => p.photo.src && p.photo.galleryId);
  // Nothing from Photos, now or before: nothing to record (most emails).
  if (!photos.length && !opts.hadGallery) return;
  const facts = photos.length ? await galleryFacts(supabase, photos.map((p) => p.photo.galleryId!)) : new Map();
  const items: Item[] = [];
  for (const p of photos) {
    if (items.some((i) => i.photo_id === p.photo.galleryId)) continue;
    const tagged = p.photo.people.status === "tagged" ? p.photo.people.childIds : [];
    const child_ids = Array.from(new Set([...tagged, ...(facts?.get(p.photo.galleryId!)?.childIds ?? [])]));
    items.push({ photo_id: p.photo.galleryId!, permission_use: use, status, child_ids, own_child_id: own });
  }
  let audience = `${rows.length} ${rows.length === 1 ? "recipient" : "recipients"}`;
  let first: string | null = null;
  if (own) {
    const { data: c } = await supabase.from("children").select("full_name, preferred_name").eq("id", own).maybeSingle();
    first = String(c?.preferred_name || c?.full_name || "The child").trim().split(/\s+/)[0];
    audience = `${first}'s family${withDesign.reminder_kind === "birthday" ? " (birthday)" : ""}`;
  } else audience = `Families: ${audience}`;
  // The subject as a person would read it (personal details stay out).
  const label = String(withDesign.subject ?? "").replace(/\{\{(\w+)\}\}/g, (_m: string, k: string) => (k === "child_name" && first ? first : `[${tokenLabel(k).toLowerCase()}]`));
  const lead = rows.find((r) => r.status === "draft" || r.status === "failed") ?? rows[0];
  // Only one kind is current; clear the others (e.g. switched to a centre notice).
  for (const k of ["newsletter", "notice", "email"]) {
    await write(supabase, { kind: k, ref, label, link: status === "sent" ? "/email/history" : `/email/design?draftId=${lead.id}`, audience, items: k === kind ? items : [], actor: opts.actor ?? null });
  }
}

/** Records the gallery photo in one marketing post, one use per account. */
export async function syncMarketingPhotoUses(supabase: any, postId: string, opts: { actor?: string | null } = {}): Promise<void> {
  const { data: post } = await supabase.from("marketing_posts").select("*").eq("id", postId).maybeSingle();
  if (!post) {
    await write(supabase, { kind: "marketing", ref: postId, label: "", link: "", audience: "", items: [] });
    return;
  }
  const [{ data: media }, { data: results }] = await Promise.all([
    supabase.from("marketing_post_media").select("*").eq("post_id", postId),
    supabase.from("marketing_post_platform_results").select("platform, status").eq("post_id", postId),
  ]);
  const m = ((media ?? []) as any[]).find((x) => x.photo_id) ?? null;
  const items: Item[] = [];
  if (m) {
    const [{ data: tags }, facts] = await Promise.all([supabase.from("marketing_post_media_children").select("child_id").eq("media_id", m.id), galleryFacts(supabase, [m.photo_id])]);
    const child_ids = Array.from(new Set([...((tags ?? []) as any[]).map((t) => t.child_id).filter(Boolean), ...(facts?.get(m.photo_id)?.childIds ?? [])]));
    for (const platform of (post.platforms ?? []) as string[]) {
      const r = ((results ?? []) as any[]).find((x) => x.platform === platform);
      const status: UseStatus =
        r?.status === "published" ? "published" : post.status === "draft" ? "draft" : post.status === "scheduled" || post.status === "publishing" || r?.status === "pending" || r?.status === "publishing" ? "scheduled" : "failed";
      items.push({ photo_id: m.photo_id, permission_use: platform, status, child_ids });
    }
  }
  const label = String(post.title || post.caption || "Marketing post").replace(/\s+/g, " ").slice(0, 120);
  const audience = ((post.platforms ?? []) as string[]).map((p) => (p === "facebook" ? "Facebook page" : "Instagram")).join(" and ") || "Not chosen yet";
  await write(supabase, { kind: "marketing", ref: postId, label, link: `/marketing/posts/${postId}`, audience, items, actor: opts.actor });
}
