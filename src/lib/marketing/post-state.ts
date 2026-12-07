import type { MarketingPlatform, MarketingPost } from "@/lib/types";
import { runWasMissed } from "@/lib/marketing/publish-schedule";
import { excerpt, nzDay, nzDateOfInstant } from "@/lib/marketing/format";

// The single source of truth for what state a post is in, as people see it.
//
//   Idea            — a suggestion on the Ideas page; not a post yet.
//   Draft           — saved, no target date.
//   Planned draft   — saved with a target date, but NOT authorised to
//                     publish. Only "Review & schedule" does that.
//   Scheduled       — reviewed and authorised; the publishing run will
//                     post it.
//   Publishing      — a run is posting it right now.
//   Published       — every chosen account confirmed success.
//   Needs attention — a destination failed, a run was missed, or a run
//                     didn't finish.
//
// Stored statuses (marketing_posts.status) are unchanged: a planned draft
// is a "draft" row with scheduled_at set. The publishing job only ever
// picks up status = 'scheduled', so a target date alone can never publish.

export type PostState = "draft" | "planned" | "scheduled" | "publishing" | "published" | "attention";

export const POST_STATE_LABEL: Record<PostState, string> = {
  draft: "Draft",
  planned: "Planned draft",
  scheduled: "Scheduled",
  publishing: "Publishing",
  published: "Published",
  attention: "Needs attention",
};

const STALLED_AFTER_MS = 15 * 60000;

function lastAttemptMs(post: MarketingPost): number {
  const times = post.platformResults.map((r) => (r.lastAttemptedAt ? new Date(r.lastAttemptedAt).getTime() : 0));
  return Math.max(new Date(post.updatedAt).getTime(), ...times);
}

export function postState(post: MarketingPost, nowMs: number): PostState {
  switch (post.status) {
    case "published": {
      const confirmed =
        post.platformResults.length > 0 && post.platforms.every((p) => post.platformResults.some((r) => r.platform === p && r.status === "published"));
      return confirmed ? "published" : "attention";
    }
    case "failed":
      return "attention";
    case "publishing":
      return nowMs - lastAttemptMs(post) > STALLED_AFTER_MS ? "attention" : "publishing";
    case "scheduled":
      return post.scheduledAt && runWasMissed(post.scheduledAt, nowMs) ? "attention" : "scheduled";
    default:
      return post.scheduledAt ? "planned" : "draft";
  }
}

/** One sentence explaining why a post needs attention. */
export function attentionReason(post: MarketingPost, nowMs: number): string | null {
  if (postState(post, nowMs) !== "attention") return null;
  const label = (p: MarketingPlatform) => (p === "facebook" ? "Facebook" : "Instagram");
  const ok = post.platformResults.filter((r) => r.status === "published").map((r) => label(r.platform));
  const failed = post.platformResults.filter((r) => r.status === "failed").map((r) => label(r.platform));
  if (post.status === "publishing") {
    return "Publishing started but didn't finish. Check Facebook and Instagram before retrying, so nothing is posted twice.";
  }
  if (post.status === "scheduled") {
    return "The publishing run that should have posted this hasn't happened. Check the publishing job in Marketing settings.";
  }
  if (ok.length > 0 && failed.length > 0) return `Published on ${ok.join(" and ")}, but ${failed.join(" and ")} failed.`;
  if (failed.length > 0) return `${failed.join(" and ")} didn't publish.`;
  return "Publishing wasn't confirmed for every account.";
}

export function captionFor(post: Pick<MarketingPost, "caption" | "captionFacebook" | "captionInstagram">, platform: MarketingPlatform): string {
  const own = platform === "facebook" ? post.captionFacebook : post.captionInstagram;
  return own && own.trim() ? own : post.caption;
}

/** What people see as the post's name in lists — the internal title, or
 * the start of the caption when there isn't one yet. */
export function displayTitle(post: Pick<MarketingPost, "title" | "caption" | "captionFacebook" | "captionInstagram">): string {
  if (post.title && post.title.trim()) return post.title.trim();
  const text = post.caption.trim() || post.captionFacebook?.trim() || post.captionInstagram?.trim() || "";
  if (!text) return "Untitled post";
  return excerpt(text.split("\n")[0], 60);
}

/** The event date a suggestion-based draft was written for, if any
 * (public holidays carry their date in the key). */
export function eventDateFromKey(key: string | null): string | null {
  if (!key) return null;
  const m = key.match(/^public_holiday:(\d{4}-\d{2}-\d{2})$/);
  return m ? m[1] : null;
}

/** Why a draft should be looked at again before it goes anywhere — its
 * event or target date has passed. Never deletes or changes the post. */
export function outdatedReason(post: MarketingPost, todayNz: string): string | null {
  if (post.status !== "draft") return null;
  const eventDate = eventDateFromKey(post.suggestionKey);
  if (eventDate && eventDate < todayNz) return `Written for ${nzDay(eventDate)}, which has passed. Review it before using it.`;
  if (post.scheduledAt) {
    const target = nzDateOfInstant(post.scheduledAt);
    if (target < todayNz) return `Its target date, ${nzDay(target)}, has passed.`;
  }
  return null;
}
