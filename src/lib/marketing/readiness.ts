import type { MarketingConnection, MarketingPlatform, MarketingPost } from "@/lib/types";
import { mediaIssues } from "@/lib/marketing/media-validation";
import { captionFor } from "@/lib/marketing/post-state";

// Everything that stands between a post and publishing, in the order
// someone would fix it. Used for a draft's "next step", for the checklist
// in Review & schedule, and again on the server before a post is
// scheduled or published — so the screen and the rules can't drift apart.

export type CheckGroup = "content" | "media" | "people" | "accounts" | "timing";

export type PostCheck = {
  key: string;
  group: CheckGroup;
  platform?: MarketingPlatform;
  /** Short next-step wording for lists: "Add caption". */
  step: string;
  /** Full explanation for the editor and review. */
  message: string;
};

const BRACKETED = /\[[^\]\n]{2,}\]/;
const IG_MAX_CAPTION = 2200;
const IG_MAX_HASHTAGS = 30;

export type CheckOptions = {
  /** Include account-connection checks (needs the current connections). */
  connections?: MarketingConnection[];
  /** Include timing checks: "schedule" needs a future date; "publish_now" none. */
  mode?: "schedule" | "publish_now";
  nowMs?: number;
};

export function postChecks(post: MarketingPost, opts: CheckOptions = {}): PostCheck[] {
  const checks: PostCheck[] = [];
  const platforms = post.platforms;
  const label = (p: MarketingPlatform) => (p === "facebook" ? "Facebook" : "Instagram");

  if (platforms.length === 0) {
    checks.push({ key: "platforms", group: "content", step: "Choose accounts", message: "Choose Facebook, Instagram or both." });
  }

  // Captions
  const emptyFor = platforms.filter((p) => !captionFor(post, p).trim());
  if (emptyFor.length === platforms.length && platforms.length > 0) {
    checks.push({ key: "caption", group: "content", step: "Add caption", message: "Write the caption families will see." });
  } else {
    for (const p of emptyFor) {
      checks.push({ key: `caption_${p}`, group: "content", platform: p, step: `Add ${label(p)} caption`, message: `The ${label(p)} version of the caption is empty.` });
    }
  }
  if (platforms.some((p) => BRACKETED.test(captionFor(post, p)))) {
    checks.push({
      key: "brackets",
      group: "content",
      step: "Replace the [bracketed] notes",
      message: "The caption still has notes in square brackets. Replace them with confirmed details, or remove them, before this can be scheduled.",
    });
  }
  if (platforms.includes("instagram")) {
    const ig = captionFor(post, "instagram");
    if (ig.length > IG_MAX_CAPTION) {
      checks.push({ key: "ig_length", group: "content", platform: "instagram", step: "Shorten Instagram caption", message: `Instagram captions can be up to ${IG_MAX_CAPTION} characters; this one is ${ig.length}.` });
    }
    if ((ig.match(/#[^\s#]+/g) ?? []).length > IG_MAX_HASHTAGS) {
      checks.push({ key: "ig_hashtags", group: "content", platform: "instagram", step: "Use fewer hashtags", message: `Instagram allows up to ${IG_MAX_HASHTAGS} hashtags.` });
    }
  }

  // Media
  const media = post.media[0] ?? null;
  if (!media && platforms.includes("instagram")) {
    checks.push({ key: "ig_media", group: "media", platform: "instagram", step: "Add a photo or video", message: "Instagram posts need a photo or video." });
  }
  if (media) {
    for (const issue of mediaIssues(media, platforms)) {
      if (issue.level !== "error") continue;
      checks.push({
        key: `media_${issue.code}`,
        group: "media",
        platform: issue.platform === "both" ? undefined : issue.platform,
        step: issue.platform === "instagram" ? "Fix the image for Instagram" : issue.platform === "facebook" ? "Fix the image for Facebook" : "Replace the photo or video",
        message: issue.message,
      });
    }
  }

  // People pictured — uses the permission recorded on each child's
  // profile; tagging a child never implies consent.
  if (media) {
    const tags = media.taggedChildren;
    if (tags.length === 0 && !post.photoPermissionReviewed) {
      checks.push({
        key: "people",
        group: "people",
        step: "Confirm who's pictured",
        message: "Say whether any children can be identified in this photo or video, or confirm none are pictured.",
      });
    }
    // Beach Kids' enrolment form asks about Facebook only, so identified
    // children can't go to Instagram (no permission exists for it).
    if (tags.length > 0 && platforms.includes("instagram")) {
      checks.push({
        key: "people_instagram",
        group: "people",
        platform: "instagram",
        step: "Untick Instagram",
        message: "Children can be identified in this photo, and Beach Kids' enrolment form only asks permission for Facebook. Untick Instagram, or use a photo where no child can be identified.",
      });
    }
    // Photos (stage 4): a photo from the gallery is checked against what's
    // tagged there now, and someone must confirm every child who can be
    // identified has been accounted for.
    if (media.photoId && media.gallery) {
      if (!media.gallery.checked) {
        checks.push({ key: "gallery_check", group: "people", step: "Check Photos again", message: "This photo is from Photos and couldn't be checked against the gallery just now. Try again in a moment." });
      } else if (media.gallery.deleted) {
        checks.push({ key: "gallery_deleted", group: "people", step: "Choose another photo", message: "This photo has been deleted from Photos. Choose another photo." });
      } else {
        for (const c of media.gallery.children) {
          if (!tags.some((t) => t.childId === c.id)) {
            checks.push({ key: `gallery_child_${c.id}`, group: "people", step: "Tag everyone pictured", message: `${c.name} is tagged in this photo in Photos but not here. Tag them, or choose another photo.` });
          }
        }
      }
    }
    if (tags.length > 0) {
      if (media.peopleConfirmedAt === undefined) {
        checks.push({ key: "people_confirmed", group: "people", step: "Run database update", message: "Confirming that everyone pictured is accounted for needs the latest database update (migration 0126) to be run first." });
      } else if (!media.peopleConfirmedAt) {
        checks.push({ key: "people_confirmed", group: "people", step: "Confirm everyone is accounted for", message: "Confirm that every child who can be identified in this photo or video is tagged." });
      }
    }
    for (const t of tags) {
      const name = t.childName ?? "A tagged child";
      if (t.currentConsent === false) {
        checks.push({ key: `child_${t.childId}`, group: "people", step: "Child permission needed", message: `Facebook photos: No for ${name}. Remove this photo or choose another.` });
      } else if (t.currentConsent !== true) {
        checks.push({ key: `child_${t.childId}`, group: "people", step: "Child permission needed", message: `Facebook photos: Not recorded for ${name}. Record Yes or No on their Permissions first — newsletter or other image permissions don't count.` });
      } else if (!t.consentConfirmed) {
        checks.push({ key: `child_${t.childId}`, group: "people", step: "Confirm child permission", message: `Confirm ${name} can appear in this post.` });
      }
    }
  }

  // Accounts — only when the caller passes the current connections.
  if (opts.connections) {
    for (const p of platforms) {
      const conn = opts.connections.find((c) => c.platform === (p === "facebook" ? "facebook_page" : "instagram_business"));
      if (!conn || conn.status === "disconnected") {
        checks.push({ key: `account_${p}`, group: "accounts", platform: p, step: `Connect ${label(p)}`, message: `${label(p)} isn't connected. Connect it in Marketing settings, or untick ${label(p)}.` });
      } else if (conn.status !== "connected") {
        checks.push({ key: `account_${p}`, group: "accounts", platform: p, step: `Reconnect ${label(p)}`, message: `The ${label(p)} connection has ${conn.status === "expired" ? "expired" : "an error"}. Reconnect it in Marketing settings.` });
      }
    }
  }

  // Timing
  if (opts.mode === "schedule") {
    if (!post.scheduledAt) {
      checks.push({ key: "date", group: "timing", step: "Choose publishing date", message: "Choose when this should be published." });
    } else if (new Date(post.scheduledAt).getTime() <= (opts.nowMs ?? Date.now())) {
      checks.push({ key: "date_past", group: "timing", step: "Choose a future time", message: "The publishing time has already passed. Choose a new one." });
    }
  }
  return checks;
}

/** The single next thing to do on a draft, for lists. */
export function nextStep(post: MarketingPost, nowMs: number): string {
  const first = postChecks(post, { mode: "schedule", nowMs })[0];
  return first ? first.step : "Ready to review and schedule";
}
