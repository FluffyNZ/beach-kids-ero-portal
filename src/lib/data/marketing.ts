import "server-only";
import { galleryFieldsFor } from "@/lib/marketing/gallery";
import { createClient } from "@/lib/supabase/server";
import { marketingConsentFor } from "@/lib/data/child-records";
import { addDays } from "@/lib/utils";
import { getNzPublicHolidaysInRange } from "@/lib/nz-public-holidays";
import { todayIso } from "@/lib/marketing/timezone";
import { getStaffList } from "@/lib/data/staff";
import { getPublicCentreEvents } from "@/lib/data/calendar";
import { buildIdeas, ideaForKey, type Idea } from "@/lib/marketing/ideas";
import { imageSizeFromBytes } from "@/lib/marketing/image-size";
import { nzDateOfInstant } from "@/lib/marketing/format";
import type {
  EnquiryReportedSource,
  MarketingConnection,
  MarketingPlatform,
  MarketingPost,
  MarketingPostMedia,
  MarketingPostMediaChildTag,
  MarketingPostPlatformResult,
  MarketingPostStatus,
  MarketingSettings,
} from "@/lib/types";
import type {
  MarketingConnectionRow,
  MarketingPostMediaChildRow,
  MarketingPostMediaRow,
  MarketingPostPlatformResultRow,
  MarketingPostRow,
  MarketingSettingsRow,
} from "@/lib/supabase/database.types";

const MEDIA_BUCKET = process.env.NEXT_PUBLIC_MARKETING_MEDIA_BUCKET || "marketing-media";

function mediaPublicUrl(supabase: ReturnType<typeof createClient>, storagePath: string): string {
  return supabase.storage.from(MEDIA_BUCKET).getPublicUrl(storagePath).data.publicUrl;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export async function getMarketingSettings(): Promise<MarketingSettings> {
  const supabase = createClient();
  const { data } = await supabase.from("marketing_settings").select("*").eq("id", "default").maybeSingle();
  if (!data) {
    return { monthlyGoal: 1, weeklyGoalEnabled: false, weeklyGoal: null, christmasClosureStart: null, christmasReopeningDate: null, updatedAt: new Date().toISOString() };
  }
  const row = data as MarketingSettingsRow;
  return {
    monthlyGoal: row.monthly_goal,
    weeklyGoalEnabled: row.weekly_goal_enabled,
    weeklyGoal: row.weekly_goal,
    christmasClosureStart: row.christmas_closure_start,
    christmasReopeningDate: row.christmas_reopening_date,
    updatedAt: row.updated_at,
  };
}

// ---------------------------------------------------------------------------
// Posts
// ---------------------------------------------------------------------------

/** Reads an image's pixel size from storage when it wasn't recorded at
 * upload (older uploads). Read-only: nothing is written back. */
async function measureStoredImage(supabase: ReturnType<typeof createClient>, path: string): Promise<{ width: number; height: number } | null> {
  try {
    const { data } = await supabase.storage.from(MEDIA_BUCKET).download(path);
    if (!data) return null;
    return imageSizeFromBytes(new Uint8Array(await data.arrayBuffer()));
  } catch {
    return null;
  }
}

async function mapPosts(postRows: MarketingPostRow[], opts: { measure?: boolean } = {}): Promise<MarketingPost[]> {
  if (postRows.length === 0) return [];
  const supabase = createClient();
  const postIds = postRows.map((p) => p.id);

  const [{ data: mediaRows }, { data: resultRows }] = await Promise.all([
    supabase.from("marketing_post_media").select("*").in("post_id", postIds).order("sort_order", { ascending: true }),
    supabase.from("marketing_post_platform_results").select("*").in("post_id", postIds),
  ]);
  const media = (mediaRows ?? []) as MarketingPostMediaRow[];
  const mediaIds = media.map((m) => m.id);

  const { data: tagRows } = mediaIds.length
    ? await supabase.from("marketing_post_media_children").select("*").in("media_id", mediaIds)
    : { data: [] as MarketingPostMediaChildRow[] };
  const childIds = Array.from(new Set<string>((tagRows ?? []).map((t: any) => t.child_id as string).filter(Boolean)));
  const { data: childRows } = childIds.length
    ? await supabase.from("children").select("id, full_name").in("id", childIds)
    : { data: [] as { id: string; full_name: string }[] };
  // Permission comes from each child's record: the current "Images on
  // Facebook" decision (lib/data/child-records.ts).
  const consent = await marketingConsentFor(supabase, childIds);
  const childById = new Map<string, { full_name: string; marketing_photo_consent: boolean | null }>(
    (childRows ?? []).map((c: any) => [c.id as string, { full_name: c.full_name, marketing_photo_consent: consent.get(c.id) ?? null }])
  );

  const tagsByMedia = new Map<string, MarketingPostMediaChildTag[]>();
  for (const t of (tagRows ?? []) as MarketingPostMediaChildRow[]) {
    const child = t.child_id ? childById.get(t.child_id) : null;
    const list = tagsByMedia.get(t.media_id) ?? [];
    list.push({
      childId: t.child_id,
      childName: child?.full_name ?? null,
      consentConfirmed: t.consent_confirmed,
      consentSource: t.consent_source,
      currentConsent: child ? (child.marketing_photo_consent as boolean | null) : null,
    });
    tagsByMedia.set(t.media_id, list);
  }

  // Photos (stage 4): media copied from the gallery, checked against it now.
  const gallery = await galleryFieldsFor(supabase, media);
  const mediaByPost = new Map<string, MarketingPostMedia[]>();
  for (const m of media) {
    let width = m.width;
    let height = m.height;
    if (opts.measure && m.media_type === "image" && (!width || !height)) {
      const size = await measureStoredImage(supabase, m.storage_path);
      if (size) ({ width, height } = size);
    }
    const list = mediaByPost.get(m.post_id) ?? [];
    list.push({
      id: m.id,
      url: mediaPublicUrl(supabase, m.storage_path),
      mediaType: m.media_type,
      mimeType: m.mime_type,
      fileSize: m.file_size,
      width,
      height,
      durationSeconds: m.duration_seconds === null ? null : Number(m.duration_seconds),
      sortOrder: m.sort_order,
      altText: m.alt_text,
      taggedChildren: tagsByMedia.get(m.id) ?? [],
      ...(gallery.get(m.id) ?? {}),
    });
    mediaByPost.set(m.post_id, list);
  }

  const resultsByPost = new Map<string, MarketingPostPlatformResult[]>();
  for (const r of (resultRows ?? []) as MarketingPostPlatformResultRow[]) {
    const list = resultsByPost.get(r.post_id) ?? [];
    list.push({
      platform: r.platform,
      status: r.status,
      externalPostId: r.external_post_id,
      externalPermalink: r.external_permalink,
      errorMessage: r.error_message,
      attemptCount: r.attempt_count,
      lastAttemptedAt: r.last_attempted_at,
      publishedAt: r.published_at,
    });
    resultsByPost.set(r.post_id, list);
  }

  return postRows.map((p) => {
    const postMedia = mediaByPost.get(p.id) ?? [];
    const raw = p as MarketingPostRow & { title?: string | null };
    return {
      id: p.id,
      title: raw.title ?? null,
      titleSupported: "title" in raw,
      caption: p.caption,
      captionFacebook: p.caption_facebook,
      captionInstagram: p.caption_instagram,
      platforms: p.platforms,
      status: p.status,
      scheduledAt: p.scheduled_at,
      publishedAt: p.published_at,
      suggestionKey: p.suggestion_key,
      photoPermissionReviewed: p.photo_permission_reviewed,
      media: postMedia,
      platformResults: resultsByPost.get(p.id) ?? [],
      createdAt: p.created_at,
      updatedAt: p.updated_at,
      needsPhotoPermissionReview: postMedia.some((m) => m.taggedChildren.some((t) => !t.consentConfirmed || t.currentConsent !== true)),
    };
  });
}

export async function getMarketingPosts(status?: MarketingPostStatus | MarketingPostStatus[]): Promise<MarketingPost[]> {
  const supabase = createClient();
  let query = supabase.from("marketing_posts").select("*").order("updated_at", { ascending: false });
  if (status) query = Array.isArray(status) ? query.in("status", status) : query.eq("status", status);
  const { data } = await query;
  return mapPosts((data ?? []) as MarketingPostRow[]);
}

export async function getMarketingPostById(id: string): Promise<MarketingPost | null> {
  const supabase = createClient();
  const { data } = await supabase.from("marketing_posts").select("*").eq("id", id).maybeSingle();
  if (!data) return null;
  const [mapped] = await mapPosts([data as MarketingPostRow], { measure: true });
  return mapped ?? null;
}

/** Whether migration 0066 (internal titles, enquiry source) has been run. */
export async function getMarketingSchemaSupport(): Promise<{ titles: boolean; enquirySource: boolean }> {
  const supabase = createClient();
  const [a, b] = await Promise.all([
    supabase.from("marketing_posts").select("title").limit(1),
    supabase.from("family_enquiries").select("reported_source").limit(1),
  ]);
  return { titles: !a.error, enquirySource: !b.error };
}

// ---------------------------------------------------------------------------
// Connections and publishing readiness
// ---------------------------------------------------------------------------

function mapConnection(row: MarketingConnectionRow): MarketingConnection {
  return {
    platform: row.platform,
    externalAccountId: row.external_account_id,
    externalAccountName: row.external_account_name,
    status: row.status,
    scopes: row.scopes,
    tokenExpiresAt: row.token_expires_at,
    connectedAt: row.long_lived_token_obtained_at,
    lastVerifiedAt: row.last_verified_at,
    lastError: row.last_error,
  };
}

/** Never selects access_token_encrypted. */
export async function getMarketingConnections(): Promise<MarketingConnection[]> {
  const supabase = createClient();
  const { data } = await supabase
    .from("marketing_connections")
    .select("id, platform, external_account_id, external_account_name, token_expires_at, long_lived_token_obtained_at, scopes, status, last_verified_at, last_error, connected_by, created_at, updated_at");
  return ((data ?? []) as MarketingConnectionRow[]).map(mapConnection);
}

export async function getMarketingOauthPendingPages(state: string): Promise<{ id: string; name: string; instagramAccountName: string | null }[] | null> {
  const supabase = createClient();
  const { data } = await supabase.from("marketing_oauth_pending").select("pages, expires_at").eq("state", state).maybeSingle();
  if (!data) return null;
  if (new Date(data.expires_at).getTime() < Date.now()) return null;
  return ((data.pages ?? []) as { id: string; name: string; instagram_business_account_name: string | null }[]).map((p) => ({
    id: p.id,
    name: p.name,
    instagramAccountName: p.instagram_business_account_name,
  }));
}

export type PublishingProof = Record<MarketingPlatform, { lastPublishedAt: string | null; permalink: string | null }>;

/** The most recent CONFIRMED publish per platform — the only real proof
 * that publishing works. A connected account alone isn't. */
export async function getPublishingProof(): Promise<PublishingProof> {
  const supabase = createClient();
  const { data } = await supabase
    .from("marketing_post_platform_results")
    .select("platform, published_at, external_permalink")
    .eq("status", "published")
    .order("published_at", { ascending: false })
    .limit(20);
  const proof: PublishingProof = { facebook: { lastPublishedAt: null, permalink: null }, instagram: { lastPublishedAt: null, permalink: null } };
  for (const r of (data ?? []) as { platform: MarketingPlatform; published_at: string | null; external_permalink: string | null }[]) {
    if (!proof[r.platform].lastPublishedAt) proof[r.platform] = { lastPublishedAt: r.published_at, permalink: r.external_permalink };
  }
  return proof;
}

/** Which server settings exist — names only, never values. */
export function getPublishingSetup() {
  const has = (k: string) => Boolean(process.env[k] && process.env[k]!.trim());
  return {
    metaAppId: has("META_APP_ID"),
    metaAppSecret: has("META_APP_SECRET"),
    siteUrl: has("NEXT_PUBLIC_SITE_URL"),
    tokenKey: has("MARKETING_TOKEN_ENCRYPTION_KEY"),
    cronSecret: has("CRON_SECRET"),
    aiKey: has("ANTHROPIC_API_KEY"),
  };
}

// ---------------------------------------------------------------------------
// Ideas
// ---------------------------------------------------------------------------

async function ideaInputs() {
  const supabase = createClient();
  const today = todayIso();
  const [settings, { data: usedRows }, { data: dismissedRows }, staff, centreEvents] = await Promise.all([
    getMarketingSettings(),
    supabase.from("marketing_posts").select("suggestion_key").not("suggestion_key", "is", null),
    supabase.from("marketing_dismissed_suggestions").select("suggestion_key"),
    getStaffList({ status: "active" }),
    // Public-facing centre events (events and closures) from the Calendar.
    getPublicCentreEvents(today, addDays(today, 400)),
  ]);
  // Rotate the featured team member month by month through active staff
  // with a role, so the same person isn't suggested every time.
  const withRole = staff.filter((s) => s.role).sort((a, b) => a.full_name.localeCompare(b.full_name));
  const monthIndex = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7));
  const featured = withRole.length ? withRole[monthIndex % withRole.length] : null;
  return {
    todayNz: today,
    christmasLastDay: settings.christmasClosureStart,
    reopeningDate: settings.christmasReopeningDate,
    featuredStaff: featured ? { name: featured.full_name, role: featured.role } : null,
    usedKeys: new Set<string>((usedRows ?? []).map((r: any) => r.suggestion_key as string)),
    dismissedKeys: new Set<string>((dismissedRows ?? []).map((r: any) => r.suggestion_key as string)),
    centreEvents: centreEvents.map((e) => ({ id: e.id, title: e.title, category: e.category as "event" | "closure", start_date: e.start_date, end_date: e.end_date })),
  };
}

export async function getMarketingIdeas(): Promise<Idea[]> {
  return buildIdeas(await ideaInputs());
}

/** Guidance for a draft that was started from an idea. */
export async function getIdeaGuidance(key: string | null): Promise<Idea | null> {
  if (!key) return null;
  const inputs = await ideaInputs();
  return ideaForKey(key, inputs);
}

// ---------------------------------------------------------------------------
// Planner
// ---------------------------------------------------------------------------

export type PlannerReference = { date: string; label: string; kind: "public_holiday" | "centre_closure" | "centre_reopening" };

/** Reference dates (not content) between two NZ dates, end exclusive. */
export async function getPlannerReferences(start: string, end: string): Promise<PlannerReference[]> {
  const settings = await getMarketingSettings();
  const refs: PlannerReference[] = getNzPublicHolidaysInRange(start, end).map((h) => ({ date: h.date, label: h.name, kind: "public_holiday" as const }));
  if (settings.christmasClosureStart && settings.christmasClosureStart >= start && settings.christmasClosureStart < end) {
    refs.push({ date: settings.christmasClosureStart, label: "Last day before the Christmas break", kind: "centre_closure" });
  }
  if (settings.christmasReopeningDate && settings.christmasReopeningDate >= start && settings.christmasReopeningDate < end) {
    refs.push({ date: settings.christmasReopeningDate, label: "Centre reopens", kind: "centre_reopening" });
  }
  return refs.sort((a, b) => a.date.localeCompare(b.date));
}

// ---------------------------------------------------------------------------
// Posting progress
// ---------------------------------------------------------------------------

export type PostingProgress = {
  monthlyGoal: number;
  publishedThisMonth: number;
  scheduledThisMonth: number;
  weeklyGoal: number | null;
  publishedThisWeek: number;
};

/** Counts content items (a post to both accounts counts once), using
 * only confirmed publishes. */
export function postingProgress(posts: MarketingPost[], settings: MarketingSettings, todayNz: string, mondayNz: string): PostingProgress {
  const month = todayNz.slice(0, 7);
  const weekEnd = addDays(mondayNz, 7);
  const published = posts.filter((p) => p.status === "published" && p.publishedAt);
  return {
    monthlyGoal: settings.monthlyGoal,
    publishedThisMonth: published.filter((p) => nzDateOfInstant(p.publishedAt!).slice(0, 7) === month).length,
    scheduledThisMonth: posts.filter((p) => p.status === "scheduled" && p.scheduledAt && nzDateOfInstant(p.scheduledAt).slice(0, 7) === month).length,
    weeklyGoal: settings.weeklyGoalEnabled ? settings.weeklyGoal : null,
    publishedThisWeek: published.filter((p) => {
      const d = nzDateOfInstant(p.publishedAt!);
      return d >= mondayNz && d < weekEnd;
    }).length,
  };
}

// ---------------------------------------------------------------------------
// Enquiries — reported source (migration 0066)
// ---------------------------------------------------------------------------

export type EnquirySourceSummary = { recorded: number; total: number; bySource: Partial<Record<EnquiryReportedSource, number>> };

/** What families SAID about how they heard of Beach Kids. Returns null
 * until the column exists and at least one answer is recorded, so nothing
 * is shown on an empty dataset. */
export async function getEnquirySourceSummary(): Promise<EnquirySourceSummary | null> {
  const supabase = createClient();
  const { data, error } = await supabase.from("family_enquiries").select("reported_source");
  if (error || !data) return null;
  const bySource: Partial<Record<EnquiryReportedSource, number>> = {};
  let recorded = 0;
  for (const r of data as { reported_source: EnquiryReportedSource | null }[]) {
    if (!r.reported_source) continue;
    recorded += 1;
    bySource[r.reported_source] = (bySource[r.reported_source] ?? 0) + 1;
  }
  return recorded > 0 ? { recorded, total: data.length, bySource } : null;
}

// ---------------------------------------------------------------------------
// Child tagging search — the same children table as the rest of the app.
// ---------------------------------------------------------------------------

export async function searchChildrenForMarketingTagging(query: string): Promise<{ id: string; full_name: string; marketing_photo_consent: boolean | null }[]> {
  const supabase = createClient();
  let q = supabase.from("children").select("id, full_name, status").eq("status", "active").order("full_name", { ascending: true }).limit(25);
  if (query.trim()) q = q.ilike("full_name", `%${query.trim()}%`);
  const { data } = await q;
  const consent = await marketingConsentFor(supabase, (data ?? []).map((r: any) => r.id));
  return (data ?? []).map((r: any) => ({ id: r.id, full_name: r.full_name, marketing_photo_consent: consent.get(r.id) ?? null }));
}
