"use server";

import { revalidatePath } from "next/cache";
import { randomUUID } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { marketingConsentFor } from "@/lib/data/child-records";
import { validateMediaForPlatforms } from "@/lib/marketing/media-validation";
import { encryptToken, decryptToken } from "@/lib/marketing/token-crypto";
import { debugToken } from "@/lib/marketing/meta-graph";
import { publishMarketingPost } from "@/lib/cron/marketing-publisher";
import { getIdeaGuidance, getMarketingConnections, getMarketingPostById, searchChildrenForMarketingTagging } from "@/lib/data/marketing";
import { postChecks, type PostCheck } from "@/lib/marketing/readiness";
import { nzWallTimeToUtcIso } from "@/lib/marketing/timezone";
import { imageSizeFromBytes } from "@/lib/marketing/image-size";
import type { MarketingPlatform, MarketingMediaConsentSource } from "@/lib/types";
import type { MarketingOauthPendingPage } from "@/lib/supabase/database.types";
import { managementOnly } from "@/lib/data/profiles";
import { getPhotoAccess } from "@/lib/data/photo-access";
import { loadChildUses } from "@/lib/data/photos";
import { pickVerdict, type PickerUse } from "@/lib/photos/uses";
import { syncMarketingPhotoUses } from "@/lib/photos/usage";

const MEDIA_BUCKET = process.env.NEXT_PUBLIC_MARKETING_MEDIA_BUCKET || "marketing-media";
const ALLOWED_MEDIA_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "video/mp4", "video/quicktime"]);
const EDITABLE = ["draft", "failed"];

export type MarketingActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string; blockers?: PostCheck[] };

async function currentUserId(): Promise<string | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

function revalidateMarketingPaths(postId?: string) {
  for (const p of ["/marketing", "/marketing/planner", "/marketing/posts", "/marketing/ideas", "/marketing/settings"]) revalidatePath(p);
  if (postId) revalidatePath(`/marketing/posts/${postId}`);
}

function missingColumn(error: { message?: string; code?: string } | null, column: string) {
  return Boolean(error && (error.code === "PGRST204" || error.code === "42703") && (error.message ?? "").includes(column));
}

async function editableStatus(postId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = createClient();
  const { data } = await supabase.from("marketing_posts").select("status").eq("id", postId).maybeSingle();
  if (!data) return { ok: false, error: "This post no longer exists." };
  if (!EDITABLE.includes(data.status)) {
    return { ok: false, error: data.status === "scheduled" ? "This post is scheduled. Move it back to drafts to change it." : "This post can't be changed now." };
  }
  return { ok: true };
}

/** Photos (stage 4): records where a gallery photo is used, when the post
 * has (or had) one. */
async function syncGalleryUse(postId: string, hadGallery = false) {
  const supabase = createClient();
  if (!hadGallery) {
    const { data } = await supabase.from("marketing_post_media").select("*").eq("post_id", postId);
    if (!((data ?? []) as any[]).some((m) => m.photo_id)) return;
  }
  await syncMarketingPhotoUses(supabase, postId);
}

/** A change to who's tagged means "everyone accounted for" must be confirmed again. */
async function clearPeopleConfirmed(postId: string) {
  await (createClient().from("marketing_post_media") as any).update({ people_confirmed_at: null, people_confirmed_by: null }).eq("post_id", postId).then(
    () => null,
    () => null
  );
}

// ---------------------------------------------------------------------------
// Drafts
// ---------------------------------------------------------------------------

export type SaveDraftInput = {
  id: string | null;
  title: string;
  caption: string;
  captionFacebook: string | null;
  captionInstagram: string | null;
  platforms: MarketingPlatform[];
  /** Target date (NZ, YYYY-MM-DD) and time (HH:MM). Saving a date makes a
   * planned draft — it never schedules or publishes anything. */
  plannedDate: string | null;
  plannedTime: string | null;
  suggestionKey?: string | null;
};

/** Creates or updates a draft. New posts aren't created until the first
 * save, so opening "Create post" and leaving doesn't leave an empty draft. */
export async function saveMarketingDraft(input: SaveDraftInput): Promise<MarketingActionResult<{ id: string; titleSaved: boolean }>> {
  const platforms = (["facebook", "instagram"] as const).filter((p) => input.platforms.includes(p));
  if (platforms.length === 0) return { ok: false, error: "Choose Facebook, Instagram or both." };
  if (input.plannedDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.plannedDate)) return { ok: false, error: "That date isn't valid." };
  if (input.plannedTime && !/^\d{2}:\d{2}$/.test(input.plannedTime)) return { ok: false, error: "That time isn't valid." };

  const fields: Record<string, unknown> = {
    title: input.title.trim() || null,
    caption: input.caption,
    caption_facebook: input.captionFacebook && input.captionFacebook.trim() ? input.captionFacebook : null,
    caption_instagram: input.captionInstagram && input.captionInstagram.trim() ? input.captionInstagram : null,
    platforms,
    scheduled_at: input.plannedDate ? nzWallTimeToUtcIso(input.plannedDate, input.plannedTime || "09:00") : null,
  };

  const supabase = createClient();
  const write = async (f: Record<string, unknown>) => {
    if (input.id) {
      return (supabase.from("marketing_posts") as any).update(f).eq("id", input.id).in("status", EDITABLE).select("id");
    }
    return (supabase.from("marketing_posts") as any)
      .insert({ ...f, status: "draft", suggestion_key: input.suggestionKey ?? null, created_by: await currentUserId() })
      .select("id");
  };

  let titleSaved = true;
  let { data, error } = await write(fields);
  if (missingColumn(error, "title")) {
    // Migration 0066 hasn't been run yet — save everything except the title.
    const { title: _omit, ...rest } = fields;
    void _omit;
    titleSaved = false;
    ({ data, error } = await write(rest));
  }
  if (error) return { ok: false, error: `Couldn't save: ${error.message}` };
  if (!data || data.length === 0) {
    const check = input.id ? await editableStatus(input.id) : null;
    return { ok: false, error: check && !check.ok ? check.error : "Couldn't save this post." };
  }
  const id = data[0].id as string;
  revalidateMarketingPaths(id);
  return { ok: true, id, titleSaved };
}

/** Older entry point kept for compatibility: creates an empty draft. */
export async function createDraftPost(input: { caption?: string; platforms?: MarketingPlatform[]; suggestionKey?: string }): Promise<{ id: string }> {
  const res = await saveMarketingDraft({
    id: null,
    title: "",
    caption: input.caption ?? "",
    captionFacebook: null,
    captionInstagram: null,
    platforms: input.platforms ?? ["facebook", "instagram"],
    plannedDate: null,
    plannedTime: null,
    suggestionKey: input.suggestionKey ?? null,
  });
  if (!res.ok) throw new Error(res.error);
  return { id: res.id };
}

export async function updatePostContent(
  postId: string,
  fields: { caption?: string; caption_facebook?: string | null; caption_instagram?: string | null; platforms?: MarketingPlatform[] }
): Promise<MarketingActionResult> {
  const check = await editableStatus(postId);
  if (!check.ok) return check;
  const supabase = createClient();
  const { error } = await (supabase.from("marketing_posts") as any).update(fields).eq("id", postId);
  if (error) return { ok: false, error: `Couldn't save: ${error.message}` };
  revalidateMarketingPaths(postId);
  return { ok: true };
}

/** Deletes a draft and its media. A post that has gone out anywhere is
 * kept, so the record of what was published isn't lost. */
export async function deleteDraftPost(postId: string): Promise<MarketingActionResult> {
  const supabase = createClient();
  const { data: post } = await supabase.from("marketing_posts").select("status").eq("id", postId).maybeSingle();
  if (!post) return { ok: true };
  const { data: results } = await supabase.from("marketing_post_platform_results").select("status").eq("post_id", postId);
  if (!EDITABLE.includes(post.status) || (results ?? []).some((r: any) => r.status === "published" || r.status === "publishing")) {
    return { ok: false, error: "Only drafts that haven't been published anywhere can be deleted." };
  }
  const { data: mediaRows } = await supabase.from("marketing_post_media").select("*").eq("post_id", postId);
  const { error } = await supabase.from("marketing_posts").delete().eq("id", postId);
  if (error) return { ok: false, error: `Couldn't delete: ${error.message}` };
  if (mediaRows && mediaRows.length > 0) await supabase.storage.from(MEDIA_BUCKET).remove(mediaRows.map((m: any) => m.storage_path));
  if (((mediaRows ?? []) as any[]).some((m) => m.photo_id)) await syncGalleryUse(postId, true);
  revalidateMarketingPaths();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Media
// ---------------------------------------------------------------------------

export async function searchMarketingChildren(query: string) {
  return searchChildrenForMarketingTagging(query);
}

function safeMediaPath(postId: string, name: string) {
  return `${postId}/${randomUUID()}-${name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
}

export type UploadPostMediaResult = { success: true; mediaId: string; url: string; warnings: string[] } | { success: false; errors: string[] };

/** Uploads a photo or video. With `replaceMediaId` in the form data, the
 * old file is removed only after the new one is safely stored. A new file
 * always resets the "who's pictured" review — it hasn't been checked. */
export async function uploadPostMedia(postId: string, formData: FormData, platforms: MarketingPlatform[]): Promise<UploadPostMediaResult> {
  const check = await editableStatus(postId);
  if (!check.ok) return { success: false, errors: [check.error] };
  const file = formData.get("file") as File | null;
  if (!file || file.size === 0) return { success: false, errors: ["Choose a photo or video to upload."] };
  if (!ALLOWED_MEDIA_TYPES.has(file.type)) {
    return { success: false, errors: [`${file.type || "This file type"} isn't supported. Use JPEG, PNG, MP4 or MOV.`] };
  }
  const mediaType: "image" | "video" = file.type.startsWith("video/") ? "video" : "image";
  const num = (k: string) => {
    const v = Number(formData.get(k));
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  const durationSeconds = num("durationSeconds");
  const { errors } = validateMediaForPlatforms({ mediaType, mimeType: file.type, fileSize: file.size, durationSeconds }, platforms);
  if (errors.length > 0) return { success: false, errors };

  // Photos (stage 4): a copy of a gallery photo. Checked here again: every
  // child tagged in it must have a recorded yes for these accounts.
  const photoIdRaw = formData.get("photoId");
  const photoId = typeof photoIdRaw === "string" && /^[0-9a-f-]{36}$/i.test(photoIdRaw) ? photoIdRaw : null;
  let galleryTags: string[] = [];
  if (photoIdRaw && !photoId) return { success: false, errors: ["That photo couldn't be found."] };
  if (photoId) {
    if (mediaType !== "image") return { success: false, errors: ["Only photos can come from Photos."] };
    const access = await getPhotoAccess();
    if (!(access.manage || access.view)) return { success: false, errors: ["Your login doesn't have access to Photos."] };
    const sb = createClient();
    const { data: gp } = await (sb.from("photos") as any).select("id, no_children, deleted_at").eq("id", photoId).maybeSingle();
    if (!gp || gp.deleted_at) return { success: false, errors: ["That photo couldn't be found in Photos. It may have been deleted."] };
    const { data: gt } = await (sb.from("photo_children") as any).select("child_id").eq("photo_id", photoId);
    galleryTags = ((gt ?? []) as any[]).map((t) => t.child_id as string);
    const uses: PickerUse[] = platforms.length ? platforms : ["facebook"];
    const verdict = pickVerdict({ uses, noChildren: Boolean(gp.no_children), childIds: galleryTags, perms: await loadChildUses(galleryTags) });
    if (verdict.state !== "allowed") return { success: false, errors: [`This photo can't be used for ${uses.map((u) => (u === "facebook" ? "Facebook" : "Instagram")).join(" or ")}: ${verdict.text}.`] };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const measured = mediaType === "image" ? imageSizeFromBytes(bytes) : null;
  const width = measured?.width ?? (num("width") ? Math.round(num("width")!) : null);
  const height = measured?.height ?? (num("height") ? Math.round(num("height")!) : null);

  const supabase = createClient();
  const storagePath = safeMediaPath(postId, file.name || (mediaType === "image" ? "image.jpg" : "video.mp4"));
  const { error: uploadError } = await supabase.storage.from(MEDIA_BUCKET).upload(storagePath, bytes, { contentType: file.type, upsert: false });
  if (uploadError) return { success: false, errors: [`Upload failed: ${uploadError.message}`] };

  const { data: row, error: insertError } = await supabase
    .from("marketing_post_media")
    .insert({ post_id: postId, storage_path: storagePath, media_type: mediaType, mime_type: file.type, file_size: file.size, width, height, duration_seconds: durationSeconds, sort_order: 0, ...(photoId ? { photo_id: photoId } : {}) } as any)
    .select("id")
    .single<{ id: string }>();
  if (insertError || !row) {
    await supabase.storage.from(MEDIA_BUCKET).remove([storagePath]);
    if (photoId && /photo_id/.test(insertError?.message ?? "")) return { success: false, errors: ["Choosing from Photos needs the latest database update (migration 0126) to be run in Supabase first."] };
    return { success: false, errors: [`Couldn't save the upload: ${insertError?.message}`] };
  }

  // One photo or video per post: remove whatever was there before.
  const { data: others } = await supabase.from("marketing_post_media").select("*").eq("post_id", postId).neq("id", row.id);
  if (others && others.length > 0) {
    await supabase.from("marketing_post_media").delete().in("id", others.map((o: any) => o.id));
    await supabase.storage.from(MEDIA_BUCKET).remove(others.map((o: any) => o.storage_path));
  }
  await (supabase.from("marketing_posts") as any).update({ photo_permission_reviewed: false }).eq("id", postId);
  // The children tagged in Photos start tagged here too. Each one still has
  // to be confirmed, and someone must confirm nobody else can be identified.
  if (photoId && galleryTags.length) {
    const consent = await marketingConsentFor(supabase, galleryTags);
    for (const childId of galleryTags) {
      const current = consent.get(childId) ?? null;
      await supabase
        .from("marketing_post_media_children")
        .upsert({ media_id: row.id, child_id: childId, consent_source: current === true ? "on_file" : current === false ? "declined" : "unknown", consent_confirmed: false } as any, { onConflict: "media_id,child_id" });
    }
  }
  if (photoId || ((others ?? []) as any[]).some((o) => o.photo_id)) await syncGalleryUse(postId, true);

  revalidateMarketingPaths(postId);
  return { success: true, mediaId: row.id, url: supabase.storage.from(MEDIA_BUCKET).getPublicUrl(storagePath).data.publicUrl, warnings: [] };
}

export async function removePostMedia(mediaId: string, postId: string): Promise<MarketingActionResult> {
  const check = await editableStatus(postId);
  if (!check.ok) return check;
  const supabase = createClient();
  const { data: media } = await supabase.from("marketing_post_media").select("*").eq("id", mediaId).eq("post_id", postId).maybeSingle();
  if (!media) return { ok: true };
  const { error } = await supabase.from("marketing_post_media").delete().eq("id", mediaId);
  if (error) return { ok: false, error: `Couldn't remove: ${error.message}` };
  await supabase.storage.from(MEDIA_BUCKET).remove([media.storage_path]);
  await (supabase.from("marketing_posts") as any).update({ photo_permission_reviewed: false }).eq("id", postId);
  if ((media as any).photo_id) await syncGalleryUse(postId, true);
  revalidateMarketingPaths(postId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Who's pictured — permission comes from each child's profile, never from
// uploading or tagging.
// ---------------------------------------------------------------------------

async function recomputeReviewed(postId: string) {
  const supabase = createClient();
  const { data: media } = await supabase.from("marketing_post_media").select("id").eq("post_id", postId);
  const ids = (media ?? []).map((m: any) => m.id);
  if (ids.length === 0) return;
  const { data: tags } = await supabase.from("marketing_post_media_children").select("child_id, consent_confirmed").in("media_id", ids);
  if (!tags || tags.length === 0) {
    await (supabase.from("marketing_posts") as any).update({ photo_permission_reviewed: false }).eq("id", postId);
    return;
  }
  const childIds = tags.map((t: any) => t.child_id).filter(Boolean);
  const consent = await marketingConsentFor(supabase, childIds);
  const ok = new Set<string>(childIds.filter((id: string) => consent.get(id) === true));
  const allGood = tags.every((t: any) => t.consent_confirmed && ok.has(t.child_id));
  await (supabase.from("marketing_posts") as any).update({ photo_permission_reviewed: allGood }).eq("id", postId);
}

/** "No children pictured" — for artwork, buildings or staff-only photos. */
export async function setNoChildrenPictured(postId: string, noChildren: boolean): Promise<MarketingActionResult> {
  const check = await editableStatus(postId);
  if (!check.ok) return check;
  const supabase = createClient();
  if (noChildren) {
    const { data: media } = await supabase.from("marketing_post_media").select("id").eq("post_id", postId);
    const ids = (media ?? []).map((m: any) => m.id);
    if (ids.length === 0) return { ok: false, error: "Add a photo or video first." };
    const { data: tags } = await supabase.from("marketing_post_media_children").select("id").in("media_id", ids);
    if ((tags ?? []).length > 0) return { ok: false, error: "Remove the tagged children first, or keep “Children are pictured”." };
  }
  const { error } = await (supabase.from("marketing_posts") as any).update({ photo_permission_reviewed: noChildren }).eq("id", postId);
  if (error) return { ok: false, error: error.message };
  await clearPeopleConfirmed(postId);
  revalidateMarketingPaths(postId);
  return { ok: true };
}

/** "Every child who can be identified is tagged." Needs a login that can
 * approve external sharing of photos (admin, Manage all photos, or Approve
 * external sharing). Refused while Photos tags a child who isn't tagged here. */
export async function confirmPeopleAccountedFor(postId: string, mediaId: string, confirmed: boolean): Promise<MarketingActionResult> {
  const check = await editableStatus(postId);
  if (!check.ok) return check;
  const access = await getPhotoAccess();
  if (!(access.approveExternal)) return { ok: false, error: "Confirming this needs a login with “Approve external sharing” for photos. An admin can give it in Photos → Settings." };
  const supabase = createClient();
  if (confirmed) {
    const post = await getMarketingPostById(postId);
    const m = post?.media.find((x) => x.id === mediaId);
    if (!post || !m) return { ok: false, error: "This photo or video couldn't be found." };
    if (m.peopleConfirmedAt === undefined) return { ok: false, error: "This needs the latest database update (migration 0126) to be run in Supabase first." };
    if (m.taggedChildren.length === 0) return { ok: false, error: "Tag the children who can be identified first, or choose “No children pictured”." };
    const missing = m.gallery?.children.filter((c) => !m.taggedChildren.some((t) => t.childId === c.id)) ?? [];
    if (m.gallery && (!m.gallery.checked || m.gallery.deleted)) return { ok: false, error: m.gallery.deleted ? "This photo has been deleted from Photos. Choose another." : "Photos couldn't be checked just now. Try again." };
    if (missing.length) return { ok: false, error: `${missing[0].name} is tagged in this photo in Photos. Tag them here first.` };
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { error } = await (supabase.from("marketing_post_media") as any)
    .update(confirmed ? { people_confirmed_at: new Date().toISOString(), people_confirmed_by: user?.id ?? null } : { people_confirmed_at: null, people_confirmed_by: null })
    .eq("id", mediaId)
    .eq("post_id", postId);
  if (error) return { ok: false, error: /people_confirmed/.test(error.message) ? "This needs the latest database update (migration 0126) to be run in Supabase first." : `Couldn't save: ${error.message}` };
  revalidateMarketingPaths(postId);
  return { ok: true };
}

export async function tagChildOnMedia(mediaId: string, postId: string, childId: string): Promise<MarketingActionResult> {
  const check = await editableStatus(postId);
  if (!check.ok) return check;
  const supabase = createClient();
  const current = (await marketingConsentFor(supabase, [childId])).get(childId) ?? null;
  const consentSource: MarketingMediaConsentSource = current === true ? "on_file" : current === false ? "declined" : "unknown";
  const { error } = await supabase
    .from("marketing_post_media_children")
    .upsert({ media_id: mediaId, child_id: childId, consent_source: consentSource, consent_confirmed: false } as any, { onConflict: "media_id,child_id" });
  if (error) return { ok: false, error: `Couldn't tag: ${error.message}` };
  await (supabase.from("marketing_posts") as any).update({ photo_permission_reviewed: false }).eq("id", postId);
  await clearPeopleConfirmed(postId);
  await syncGalleryUse(postId);
  revalidateMarketingPaths(postId);
  return { ok: true };
}

export async function untagChildFromMedia(mediaId: string, childId: string, postId: string): Promise<MarketingActionResult> {
  const check = await editableStatus(postId);
  if (!check.ok) return check;
  const supabase = createClient();
  await supabase.from("marketing_post_media_children").delete().eq("media_id", mediaId).eq("child_id", childId);
  await clearPeopleConfirmed(postId);
  await recomputeReviewed(postId);
  await syncGalleryUse(postId);
  revalidateMarketingPaths(postId);
  return { ok: true };
}

/** Confirms a tagged child can appear in this post. Refused unless the
 * child's record has a current "Images on Facebook" permission. */
export async function setMediaChildConsentConfirmed(mediaId: string, childId: string, postId: string, confirmed: boolean): Promise<MarketingActionResult> {
  const check = await editableStatus(postId);
  if (!check.ok) return check;
  const supabase = createClient();
  if (confirmed) {
    const current = (await marketingConsentFor(supabase, [childId])).get(childId) ?? null;
    if (current !== true) {
      return { ok: false, error: "This child's record doesn't have Facebook photos: Yes, so they can't be confirmed for a post." };
    }
  }
  const { error } = await supabase
    .from("marketing_post_media_children")
    .update({ consent_confirmed: confirmed, consent_source: confirmed ? "on_file" : undefined } as any)
    .eq("media_id", mediaId)
    .eq("child_id", childId);
  if (error) return { ok: false, error: `Couldn't save: ${error.message}` };
  await recomputeReviewed(postId);
  revalidateMarketingPaths(postId);
  return { ok: true };
}

/** Older entry point kept for compatibility. */
export async function setPhotoPermissionReviewed(postId: string, reviewed: boolean): Promise<MarketingActionResult> {
  if (!reviewed) return setNoChildrenPictured(postId, false);
  await recomputeReviewed(postId);
  revalidateMarketingPaths(postId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Scheduling and publishing
// ---------------------------------------------------------------------------

async function ensureResultRows(postId: string, platforms: MarketingPlatform[]) {
  const supabase = createClient();
  await supabase.from("marketing_post_platform_results").delete().eq("post_id", postId).neq("status", "published");
  for (const platform of platforms) {
    await supabase.from("marketing_post_platform_results").upsert({ post_id: postId, platform, status: "pending", error_message: null } as any, { onConflict: "post_id,platform" });
  }
}

/** The explicit authorisation step. Re-checks everything against current
 * data on the server, then marks the post scheduled. */
export async function schedulePost(postId: string, scheduledAtIso?: string): Promise<MarketingActionResult<{ scheduledAt: string }>> {
  const supabase = createClient();
  if (scheduledAtIso) {
    const check = await editableStatus(postId);
    if (!check.ok) return check;
    await (supabase.from("marketing_posts") as any).update({ scheduled_at: scheduledAtIso }).eq("id", postId).eq("status", "draft");
  }
  const [post, connections] = await Promise.all([getMarketingPostById(postId), getMarketingConnections()]);
  if (!post) return { ok: false, error: "This post no longer exists." };
  if (post.status !== "draft") return { ok: false, error: "Only drafts can be scheduled." };
  const blockers = postChecks(post, { connections, mode: "schedule" });
  if (blockers.length > 0) return { ok: false, error: "This post can't be scheduled yet.", blockers };

  const { data, error } = await (supabase.from("marketing_posts") as any).update({ status: "scheduled" }).eq("id", postId).eq("status", "draft").select("id");
  if (error) return { ok: false, error: error.message };
  if (!data || data.length === 0) return { ok: false, error: "This post changed while you were reviewing it. Reload and try again." };
  await ensureResultRows(postId, post.platforms);
  if (post.media[0]?.photoId) await syncGalleryUse(postId, true);
  revalidateMarketingPaths(postId);
  return { ok: true, scheduledAt: post.scheduledAt! };
}

/** Publishes straight away, then reports what actually happened. */
export async function publishPostNow(postId: string): Promise<MarketingActionResult<{ status: string }>> {
  const [post, connections] = await Promise.all([getMarketingPostById(postId), getMarketingConnections()]);
  if (!post) return { ok: false, error: "This post no longer exists." };
  if (post.status !== "draft") return { ok: false, error: "Only drafts can be published from here." };
  const blockers = postChecks(post, { connections, mode: "publish_now" });
  if (blockers.length > 0) return { ok: false, error: "This post can't be published yet.", blockers };

  const supabase = createClient();
  const { data } = await (supabase.from("marketing_posts") as any)
    .update({ status: "scheduled", scheduled_at: new Date().toISOString() })
    .eq("id", postId)
    .eq("status", "draft")
    .select("id");
  if (!data || data.length === 0) return { ok: false, error: "This post changed while you were reviewing it. Reload and try again." };
  await ensureResultRows(postId, post.platforms);
  await publishMarketingPost(postId);
  const { data: after } = await supabase.from("marketing_posts").select("status").eq("id", postId).maybeSingle();
  revalidateMarketingPaths(postId);
  return { ok: true, status: after?.status ?? "publishing" };
}

/** Takes a scheduled post back to a planned draft (its date is kept). */
export async function cancelScheduledPost(postId: string): Promise<MarketingActionResult> {
  const supabase = createClient();
  const { data, error } = await (supabase.from("marketing_posts") as any).update({ status: "draft" }).eq("id", postId).eq("status", "scheduled").select("id");
  if (error) return { ok: false, error: error.message };
  if (!data || data.length === 0) return { ok: false, error: "This post is no longer scheduled — it may already be publishing." };
  await supabase.from("marketing_post_platform_results").delete().eq("post_id", postId).eq("status", "pending");
  await syncGalleryUse(postId);
  revalidateMarketingPaths(postId);
  return { ok: true };
}

/** Retries ONE failed destination. A destination that already published is
 * never touched, so nothing is posted twice. */
export async function retryFailedPlatform(postId: string, platform: MarketingPlatform): Promise<MarketingActionResult<{ status: string }>> {
  const supabase = createClient();
  const { data } = await (supabase.from("marketing_post_platform_results") as any)
    .update({ status: "pending", error_message: null })
    .eq("post_id", postId)
    .eq("platform", platform)
    .eq("status", "failed")
    .select("id");
  if (!data || data.length === 0) return { ok: false, error: "There's no failed attempt to retry for that account." };
  await publishMarketingPost(postId, [platform]);
  const { data: result } = await supabase.from("marketing_post_platform_results").select("status, error_message").eq("post_id", postId).eq("platform", platform).maybeSingle();
  revalidateMarketingPaths(postId);
  return { ok: true, status: result?.status ?? "failed" };
}

/** For a destination stuck at "publishing" (the run stopped part-way):
 * after checking the platform, record what's really there. */
export async function resolveStalledPlatform(postId: string, platform: MarketingPlatform, foundOnPlatform: boolean): Promise<MarketingActionResult> {
  const supabase = createClient();
  const update = foundOnPlatform
    ? { status: "published", published_at: new Date().toISOString(), error_message: "Confirmed on the platform by a staff member; no link was recorded." }
    : { status: "failed", error_message: "Publishing stopped part-way. Checked and not found on the platform, so it can be retried." };
  const { data } = await (supabase.from("marketing_post_platform_results") as any).update(update).eq("post_id", postId).eq("platform", platform).eq("status", "publishing").select("id");
  if (!data || data.length === 0) return { ok: false, error: "That account isn't stuck any more. Reload to see its current state." };
  const { data: rows } = await supabase.from("marketing_post_platform_results").select("platform, status").eq("post_id", postId);
  const { data: post } = await supabase.from("marketing_posts").select("platforms").eq("id", postId).maybeSingle();
  const platforms = (post?.platforms ?? []) as MarketingPlatform[];
  const all = platforms.every((p) => (rows ?? []).some((r: any) => r.platform === p && r.status === "published"));
  const inFlight = (rows ?? []).some((r: any) => r.status === "pending" || r.status === "publishing");
  if (all) await (supabase.from("marketing_posts") as any).update({ status: "published", published_at: new Date().toISOString() }).eq("id", postId);
  else if (!inFlight) await (supabase.from("marketing_posts") as any).update({ status: "failed" }).eq("id", postId);
  revalidateMarketingPaths(postId);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Ideas
// ---------------------------------------------------------------------------

/** Starts a draft from an idea. The caption holds only confirmed facts
 * (often nothing); the idea's guidance stays beside the editor. */
export async function createDraftFromIdea(key: string): Promise<MarketingActionResult<{ id: string }>> {
  const idea = await getIdeaGuidance(key);
  if (!idea || idea.actionHref) return { ok: false, error: "That idea isn't available any more." };
  const supabase = createClient();
  const { data: existing } = await supabase.from("marketing_posts").select("id").eq("suggestion_key", key).limit(1);
  if (existing && existing.length > 0) return { ok: true, id: existing[0].id as string };
  const res = await saveMarketingDraft({
    id: null,
    title: idea.draftTitle,
    caption: idea.startCaption,
    captionFacebook: null,
    captionInstagram: null,
    platforms: ["facebook", "instagram"],
    plannedDate: null,
    plannedTime: null,
    suggestionKey: key,
  });
  return res.ok ? { ok: true, id: res.id } : res;
}

export async function dismissSuggestion(key: string): Promise<MarketingActionResult> {
  const supabase = createClient();
  const { error } = await supabase.from("marketing_dismissed_suggestions").upsert({ suggestion_key: key, dismissed_by: await currentUserId() } as any);
  if (error) return { ok: false, error: error.message };
  revalidateMarketingPaths();
  return { ok: true };
}

/** Older entry point kept for compatibility. */
export async function createDraftFromSuggestion(key: string, suggestedCaption: string): Promise<{ id: string }> {
  return createDraftPost({ caption: suggestedCaption, suggestionKey: key });
}

// ---------------------------------------------------------------------------
// Writing help (uses the same ANTHROPIC_API_KEY as the app's other AI help)
// ---------------------------------------------------------------------------

const ASSIST_SYSTEM = `You help Beach Kids, an early childhood centre in Waihi, New Zealand, write Facebook and Instagram captions for local families.

Rules — follow all of them:
- Use ONLY facts given in the notes or the existing caption. Never add or guess activities, events, dates, times, prices, fees, offers, availability, spaces, ages, names, quotes or claims about the centre.
- Never include children's names.
- If an important detail is missing, do not invent it or leave a placeholder. Write the caption without it and list what's missing.
- Warm, plain New Zealand English. Te reo Māori words (tamariki, whānau, kai) are fine where the input uses them. At most two emoji, and none if the tone is "professional".
- Return ONLY JSON: {"caption": string, "missing": string[]}`;

export type CaptionAssistMode = "draft" | "shorten" | "warmer" | "professional" | "simpler";

export async function assistCaption(input: { mode: CaptionAssistMode; notes: string; caption: string }): Promise<MarketingActionResult<{ caption: string; missing: string[] }>> {
  const refused = await managementOnly();
  if (refused) return { ok: false, error: refused };
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return { ok: false, error: "Writing help isn't switched on. Add an ANTHROPIC_API_KEY to the app's settings to use it — you can still write captions by hand." };
  const source = input.mode === "draft" ? input.notes.trim() : input.caption.trim();
  if (!source) return { ok: false, error: input.mode === "draft" ? "Type a few notes first." : "Write a caption first." };
  const task =
    input.mode === "draft"
      ? `Write one caption from these notes:\n${input.notes}`
      : input.mode === "shorten"
        ? `Shorten this caption, keeping every fact:\n${input.caption}`
        : `Rewrite this caption in a ${input.mode === "warmer" ? "warmer, friendlier" : input.mode === "professional" ? "more professional" : "simpler, easier-to-read"} tone, keeping every fact and adding none:\n${input.caption}`;
  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_LEARNING_STORY_MODEL || "claude-sonnet-5",
        max_tokens: 800,
        system: ASSIST_SYSTEM,
        messages: [{ role: "user", content: task }],
      }),
    });
    if (!response.ok) return { ok: false, error: `Writing help didn't respond (${response.status}). Try again, or write it by hand.` };
    const data = await response.json();
    let text: string = Array.isArray(data?.content) ? data.content.map((b: any) => (b?.type === "text" ? b.text : "")).join("").trim() : "";
    const fence = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
    if (fence) text = fence[1];
    const parsed = JSON.parse(text);
    const caption = typeof parsed.caption === "string" ? parsed.caption.trim() : "";
    if (!caption) return { ok: false, error: "Writing help didn't return a caption. Try again." };
    const missing = Array.isArray(parsed.missing) ? parsed.missing.filter((m: unknown): m is string => typeof m === "string").slice(0, 5) : [];
    return { ok: true, caption, missing };
  } catch {
    return { ok: false, error: "Writing help couldn't be reached. Try again, or write it by hand." };
  }
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export async function saveMarketingSettings(fields: {
  monthly_goal?: number;
  weekly_goal_enabled?: boolean;
  weekly_goal?: number | null;
  christmas_closure_start?: string | null;
  christmas_reopening_date?: string | null;
}): Promise<MarketingActionResult> {
  if (fields.monthly_goal !== undefined && (!Number.isInteger(fields.monthly_goal) || fields.monthly_goal < 1 || fields.monthly_goal > 60)) {
    return { ok: false, error: "The monthly goal must be a whole number from 1 to 60." };
  }
  if (fields.weekly_goal_enabled && (!fields.weekly_goal || fields.weekly_goal < 1 || fields.weekly_goal > 14)) {
    return { ok: false, error: "Enter a weekly goal from 1 to 14, or turn weekly tracking off." };
  }
  if (fields.christmas_closure_start && fields.christmas_reopening_date && fields.christmas_reopening_date <= fields.christmas_closure_start) {
    return { ok: false, error: "The reopening date must be after the last day open." };
  }
  const supabase = createClient();
  const { error } = await (supabase.from("marketing_settings") as any).update({ ...fields, updated_by: await currentUserId() }).eq("id", "default");
  if (error) return { ok: false, error: error.message };
  revalidateMarketingPaths();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------

/** Finishes connecting after the Meta login: stores the chosen Page's token
 * (encrypted) and its linked Instagram account, if it has one. */
export async function selectMetaPage(state: string, pageId: string): Promise<MarketingActionResult> {
  const supabase = createClient();
  const userId = await currentUserId();
  const { data: pending } = await supabase.from("marketing_oauth_pending").select("*").eq("state", state).maybeSingle();
  if (!pending) return { ok: false, error: "This connection attempt has expired. Start again." };
  const chosen = ((pending.pages ?? []) as MarketingOauthPendingPage[]).find((p) => p.id === pageId);
  if (!chosen) return { ok: false, error: "That Page wasn't part of this connection attempt." };
  const pageToken = decryptToken(chosen.access_token_encrypted);
  if (!pageToken) return { ok: false, error: "The Page's access was missing. Start again." };
  const now = new Date().toISOString();
  const base = { access_token_encrypted: encryptToken(pageToken), long_lived_token_obtained_at: now, status: "connected", last_verified_at: now, last_error: null, connected_by: userId };

  const { error } = await supabase
    .from("marketing_connections")
    .upsert({ platform: "facebook_page", external_account_id: chosen.id, external_account_name: chosen.name, ...base } as any, { onConflict: "platform" });
  if (error) return { ok: false, error: error.message };
  if (chosen.instagram_business_account_id) {
    await supabase.from("marketing_connections").upsert(
      { platform: "instagram_business", external_account_id: chosen.instagram_business_account_id, external_account_name: chosen.instagram_business_account_name, ...base } as any,
      { onConflict: "platform" }
    );
  }
  await supabase.from("marketing_oauth_pending").delete().eq("state", state);
  revalidateMarketingPaths();
  return { ok: true };
}

export async function disconnectMetaConnection(platform: "facebook_page" | "instagram_business"): Promise<MarketingActionResult> {
  const supabase = createClient();
  const { error } = await (supabase.from("marketing_connections") as any).update({ status: "disconnected", access_token_encrypted: null, last_error: null }).eq("platform", platform);
  if (error) return { ok: false, error: error.message };
  revalidateMarketingPaths();
  return { ok: true };
}

/** Asks Meta whether each stored login is still valid. Read-only on Meta's
 * side — it doesn't post anything. A valid login still isn't proof that
 * publishing works; only a confirmed post is. */
export async function verifyMetaConnections(): Promise<MarketingActionResult<{ checked: number }>> {
  const supabase = createClient();
  const { data: rows } = await supabase.from("marketing_connections").select("id, platform, access_token_encrypted, status").neq("status", "disconnected");
  let checked = 0;
  for (const row of (rows ?? []) as { id: string; platform: string; access_token_encrypted: string | null; status: string }[]) {
    if (!row.access_token_encrypted) continue;
    try {
      const result = await debugToken(decryptToken(row.access_token_encrypted));
      await (supabase.from("marketing_connections") as any)
        .update(result.is_valid ? { status: "connected", last_verified_at: new Date().toISOString(), last_error: null } : { status: "expired", last_error: "Meta says this login is no longer valid." })
        .eq("id", row.id);
      checked += 1;
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Couldn't check the connection." };
    }
  }
  revalidateMarketingPaths();
  return { ok: true, checked };
}
