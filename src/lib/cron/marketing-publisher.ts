import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptToken } from "@/lib/marketing/token-crypto";
import { marketingConsentFor } from "@/lib/data/child-records";
import {
  publishFacebookPhoto,
  publishFacebookVideo,
  publishFacebookFeedPost,
  createInstagramMediaContainer,
  waitForInstagramContainerReady,
  publishInstagramContainer,
  getInstagramMediaPermalink,
  facebookPostPermalink,
  debugToken,
  MetaGraphError,
} from "@/lib/marketing/meta-graph";
import { postChecks } from "@/lib/marketing/readiness";
import { galleryFieldsFor } from "@/lib/marketing/gallery";
import { syncMarketingPhotoUses } from "@/lib/photos/usage";
import { captionFor } from "@/lib/marketing/post-state";
import type { MarketingConnection, MarketingPlatform, MarketingPost } from "@/lib/types";
import type {
  MarketingConnectionRow,
  MarketingPostMediaChildRow,
  MarketingPostMediaRow,
  MarketingPostPlatformResultRow,
  MarketingPostRow,
} from "@/lib/supabase/database.types";

// Publishes posts to Facebook and Instagram. Runs from the daily
// /api/cron/marketing-publish job (no browser needed) and from "Publish
// now" / "Retry" in the editor. Always uses the service-role client,
// because the cron job has no signed-in user.
//
// Each destination is tracked separately in marketing_post_platform_results:
//  - A destination is only attempted after it has been CLAIMED (pending →
//    publishing in one conditional update), so two runs can't post the
//    same thing twice.
//  - A destination that's already "published" is never attempted again,
//    so retrying a failed Instagram post can't duplicate the Facebook one.
//  - The post only becomes "published" when every chosen destination has
//    confirmed success.
//  - Before posting, the same checks as Review & schedule run again
//    against current data (connections, media format, recorded child
//    permissions) — if a family's permission was withdrawn after
//    scheduling, nothing is posted.
//
// Only the first photo/video on a post is published (the editor allows
// one), so nothing is silently dropped.

type Admin = ReturnType<typeof createAdminClient>;
const MEDIA_BUCKET = process.env.NEXT_PUBLIC_MARKETING_MEDIA_BUCKET || "marketing-media";
const label = (p: MarketingPlatform) => (p === "facebook" ? "Facebook" : "Instagram");

async function loadPost(supabase: Admin, postId: string): Promise<{ post: MarketingPost; storagePath: string | null } | null> {
  const { data: row } = await supabase.from("marketing_posts").select("*").eq("id", postId).maybeSingle();
  if (!row) return null;
  const p = row as MarketingPostRow & { title?: string | null };
  const [{ data: mediaRows }, { data: resultRows }] = await Promise.all([
    supabase.from("marketing_post_media").select("*").eq("post_id", postId).order("sort_order", { ascending: true }),
    supabase.from("marketing_post_platform_results").select("*").eq("post_id", postId),
  ]);
  const m = ((mediaRows ?? []) as MarketingPostMediaRow[])[0] ?? null;
  let tags: MarketingPostMediaChildRow[] = [];
  let children = new Map<string, { full_name: string; marketing_photo_consent: boolean | null }>();
  if (m) {
    const { data: t } = await supabase.from("marketing_post_media_children").select("*").eq("media_id", m.id);
    tags = (t ?? []) as MarketingPostMediaChildRow[];
    const ids = tags.map((x) => x.child_id).filter(Boolean) as string[];
    if (ids.length) {
      // Rechecked at publish time from each child's current "Images on
      // Facebook" decision — a withdrawal after scheduling stops the post.
      const { data: c } = await supabase.from("children").select("id, full_name").in("id", ids);
      const consent = await marketingConsentFor(supabase, ids);
      children = new Map<string, { full_name: string; marketing_photo_consent: boolean | null }>(
        (c ?? []).map((x: any) => [x.id as string, { full_name: x.full_name, marketing_photo_consent: consent.get(x.id) ?? null }])
      );
    }
  }
  // Photos (stage 4): a gallery photo is checked against Photos now.
  const gallery = m ? (await galleryFieldsFor(supabase, [m])).get(m.id) ?? {} : {};
  const post: MarketingPost = {
    id: p.id,
    title: p.title ?? null,
    titleSupported: "title" in p,
    caption: p.caption,
    captionFacebook: p.caption_facebook,
    captionInstagram: p.caption_instagram,
    platforms: p.platforms,
    status: p.status,
    scheduledAt: p.scheduled_at,
    publishedAt: p.published_at,
    suggestionKey: p.suggestion_key,
    photoPermissionReviewed: p.photo_permission_reviewed,
    media: m
      ? [
          {
            id: m.id,
            url: supabase.storage.from(MEDIA_BUCKET).getPublicUrl(m.storage_path).data.publicUrl,
            mediaType: m.media_type,
            mimeType: m.mime_type,
            fileSize: m.file_size,
            width: m.width,
            height: m.height,
            durationSeconds: m.duration_seconds === null ? null : Number(m.duration_seconds),
            sortOrder: m.sort_order,
            altText: m.alt_text,
            taggedChildren: tags.map((t) => ({
              childId: t.child_id,
              childName: t.child_id ? children.get(t.child_id)?.full_name ?? null : null,
              consentConfirmed: t.consent_confirmed,
              consentSource: t.consent_source,
              currentConsent: t.child_id ? children.get(t.child_id)?.marketing_photo_consent ?? null : null,
            })),
            ...gallery,
          },
        ]
      : [],
    platformResults: ((resultRows ?? []) as MarketingPostPlatformResultRow[]).map((r) => ({
      platform: r.platform,
      status: r.status,
      externalPostId: r.external_post_id,
      externalPermalink: r.external_permalink,
      errorMessage: r.error_message,
      attemptCount: r.attempt_count,
      lastAttemptedAt: r.last_attempted_at,
      publishedAt: r.published_at,
    })),
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    needsPhotoPermissionReview: false,
  };
  return { post, storagePath: m?.storage_path ?? null };
}

async function getConnectionRow(supabase: Admin, platform: MarketingPlatform): Promise<MarketingConnectionRow | null> {
  const { data } = await supabase
    .from("marketing_connections")
    .select("*")
    .eq("platform", platform === "facebook" ? "facebook_page" : "instagram_business")
    .maybeSingle();
  return (data as MarketingConnectionRow | null) ?? null;
}

function toConnection(row: MarketingConnectionRow | null): MarketingConnection[] {
  if (!row) return [];
  return [
    {
      platform: row.platform,
      externalAccountId: row.external_account_id,
      externalAccountName: row.external_account_name,
      status: row.status,
      scopes: row.scopes,
      tokenExpiresAt: row.token_expires_at,
      connectedAt: row.long_lived_token_obtained_at,
      lastVerifiedAt: row.last_verified_at,
      lastError: row.last_error,
    },
  ];
}

async function resolveToken(supabase: Admin, connection: MarketingConnectionRow, platform: MarketingPlatform): Promise<string> {
  if (connection.status !== "connected" || !connection.access_token_encrypted || !connection.external_account_id) {
    throw new MetaGraphError(`${label(platform)} isn't connected. Connect it in Marketing settings.`);
  }
  const token = decryptToken(connection.access_token_encrypted);
  let check: { is_valid: boolean } | null = null;
  try {
    check = await debugToken(token);
  } catch {
    // The token check itself couldn't run (e.g. Meta app settings missing);
    // the publish call below reports a clear error if the token is bad.
  }
  if (check && !check.is_valid) {
    await supabase.from("marketing_connections").update({ status: "expired", last_error: "Meta says this login is no longer valid." } as any).eq("id", connection.id);
    throw new MetaGraphError(`The ${label(platform)} connection has expired. Reconnect it in Marketing settings.`);
  }
  return token;
}

async function publishTo(
  supabase: Admin,
  platform: MarketingPlatform,
  post: MarketingPost,
  storagePath: string | null,
  connection: MarketingConnectionRow
): Promise<{ externalPostId: string; externalPermalink: string | null }> {
  const token = await resolveToken(supabase, connection, platform);
  const accountId = connection.external_account_id!;
  const caption = captionFor(post, platform);
  const media = post.media[0] ?? null;
  const publicUrl = storagePath ? supabase.storage.from(MEDIA_BUCKET).getPublicUrl(storagePath).data.publicUrl : null;

  if (platform === "facebook") {
    if (!media || !publicUrl) {
      const r = await publishFacebookFeedPost(accountId, token, caption);
      return { externalPostId: r.id, externalPermalink: facebookPostPermalink(accountId, r.id) };
    }
    if (media.mediaType === "image") {
      const r = await publishFacebookPhoto(accountId, token, publicUrl, caption);
      const id = r.post_id ?? r.id;
      return { externalPostId: id, externalPermalink: facebookPostPermalink(accountId, id) };
    }
    const r = await publishFacebookVideo(accountId, token, publicUrl, caption);
    return { externalPostId: r.id, externalPermalink: facebookPostPermalink(accountId, r.id) };
  }

  if (!media || !publicUrl) throw new MetaGraphError("Instagram needs a photo or video.");
  // Instagram only accepts feed video as a Reel (the older VIDEO type was retired).
  const container =
    media.mediaType === "image"
      ? await createInstagramMediaContainer(accountId, token, { type: "image", imageUrl: publicUrl }, caption)
      : await createInstagramMediaContainer(accountId, token, { type: "reels", videoUrl: publicUrl }, caption);
  await waitForInstagramContainerReady(container.id, token, media.mediaType === "video" ? { maxAttempts: 8, delayMs: 5000 } : undefined);
  const published = await publishInstagramContainer(accountId, token, container.id);
  return { externalPostId: published.id, externalPermalink: await getInstagramMediaPermalink(published.id, token) };
}

/** Publishes the post's pending destinations (or only `onlyPlatforms`). */
export async function publishMarketingPost(postId: string, onlyPlatforms?: MarketingPlatform[]): Promise<void> {
  const supabase = createAdminClient();
  const loaded = await loadPost(supabase, postId);
  if (!loaded) return;
  const { post, storagePath } = loaded;

  const targets = (onlyPlatforms ?? post.platforms).filter((p) => post.platforms.includes(p));
  if (targets.length === 0) return;

  await supabase.from("marketing_posts").update({ status: "publishing" } as any).eq("id", postId).in("status", ["scheduled", "failed", "publishing"]);

  for (const platform of targets) {
    const existing = post.platformResults.find((r) => r.platform === platform);
    if (!existing || existing.status !== "pending") continue; // published, failed or claimed elsewhere — never re-post

    // Claim this destination. If another run claimed it first, nothing comes back.
    const { data: claimed } = await supabase
      .from("marketing_post_platform_results")
      .update({ status: "publishing", last_attempted_at: new Date().toISOString(), attempt_count: existing.attemptCount + 1, error_message: null } as any)
      .eq("post_id", postId)
      .eq("platform", platform)
      .eq("status", "pending")
      .select("id");
    if (!claimed || claimed.length === 0) continue;

    try {
      const connection = await getConnectionRow(supabase, platform);
      const blockers = postChecks(post, { connections: toConnection(connection) }).filter(
        (c) => (c.platform === undefined || c.platform === platform) && c.group !== "timing"
      );
      if (blockers.length > 0) throw new MetaGraphError(`Not posted: ${blockers.map((b) => b.message).join(" ")}`);

      const { externalPostId, externalPermalink } = await publishTo(supabase, platform, post, storagePath, connection!);
      await supabase
        .from("marketing_post_platform_results")
        .update({ status: "published", external_post_id: externalPostId, external_permalink: externalPermalink, published_at: new Date().toISOString(), error_message: null } as any)
        .eq("post_id", postId)
        .eq("platform", platform);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error while publishing.";
      await supabase.from("marketing_post_platform_results").update({ status: "failed", error_message: message } as any).eq("post_id", postId).eq("platform", platform);
    }
  }

  const { data: finalRows } = await supabase.from("marketing_post_platform_results").select("platform, status, published_at").eq("post_id", postId);
  const rows = (finalRows ?? []) as { platform: MarketingPlatform; status: string; published_at: string | null }[];
  const chosen = rows.filter((r) => post.platforms.includes(r.platform));
  const allPublished = post.platforms.every((p) => chosen.some((r) => r.platform === p && r.status === "published"));
  const anyInFlight = chosen.some((r) => r.status === "pending" || r.status === "publishing");

  if (allPublished) {
    const latest = chosen.map((r) => r.published_at ?? "").sort().pop() || new Date().toISOString();
    await supabase.from("marketing_posts").update({ status: "published", published_at: latest } as any).eq("id", postId);
  } else if (!anyInFlight) {
    await supabase.from("marketing_posts").update({ status: "failed" } as any).eq("id", postId);
  }
  // Otherwise a destination is still in flight elsewhere; that run settles the status.
  // Photos (stage 4): a gallery photo's use is now published (or not posted).
  if (post.media[0]?.photoId) await syncMarketingPhotoUses(supabase, postId);
}

export type ProcessDueResult = { processed: number; succeeded: number; failed: number; skipped: number };

/** Publishes every scheduled post whose time has arrived. Facebook has its
 * own scheduler but Instagram doesn't, so both go through this one path. */
export async function processDueMarketingPosts(): Promise<ProcessDueResult> {
  const supabase = createAdminClient();
  const { data: dueRows } = await supabase.from("marketing_posts").select("id").eq("status", "scheduled").lte("scheduled_at", new Date().toISOString());

  const result: ProcessDueResult = { processed: 0, succeeded: 0, failed: 0, skipped: 0 };
  for (const row of (dueRows ?? []) as { id: string }[]) {
    // Claim the post so an overlapping run (or "Publish now") skips it.
    const { data: claimed } = await supabase.from("marketing_posts").update({ status: "publishing" } as any).eq("id", row.id).eq("status", "scheduled").select("id");
    if (!claimed || claimed.length === 0) {
      result.skipped += 1;
      continue;
    }
    result.processed += 1;
    try {
      await publishMarketingPost(row.id);
      const { data: post } = await supabase.from("marketing_posts").select("status").eq("id", row.id).maybeSingle();
      if (post?.status === "published") result.succeeded += 1;
      else result.failed += 1;
    } catch {
      result.failed += 1;
    }
  }
  return result;
}
