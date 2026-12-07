import type { MarketingPlatform, MarketingPost } from "@/lib/types";
import { attentionReason, displayTitle, outdatedReason, postState, type PostState } from "@/lib/marketing/post-state";
import { nextStep } from "@/lib/marketing/readiness";
import { expectedPublishWindow } from "@/lib/marketing/publish-schedule";
import { excerpt, nzDateOfInstant, nzDay, nzDayTime, nzWindow } from "@/lib/marketing/format";

/** A list-ready, serialisable view of a post for Overview, Posts and
 * Planner — the same wording everywhere. */
export type PostSummary = {
  id: string;
  title: string;
  hasTitle: boolean;
  excerpt: string;
  platforms: MarketingPlatform[];
  state: PostState;
  /** The date that places the post on the planner (NZ date). */
  date: string | null;
  /** The instant used for ordering. */
  sortIso: string;
  when: string;
  nextStep: string | null;
  outdated: string | null;
  attention: string | null;
  media: { url: string; mediaType: "image" | "video"; width: number | null; height: number | null } | null;
  results: { platform: MarketingPlatform; status: string; url: string | null }[];
  search: string;
};

export function summarisePost(post: MarketingPost, nowMs: number, todayNz: string): PostSummary {
  const state = postState(post, nowMs);
  const m = post.media[0] ?? null;
  let when = "";
  let date: string | null = null;
  let sortIso = post.updatedAt;

  if ((state === "scheduled" || state === "publishing") && post.scheduledAt) {
    const w = expectedPublishWindow(post.scheduledAt);
    when = state === "publishing" ? "Publishing now" : `Goes out ${nzWindow(w.startIso, w.endIso)}`;
    date = nzDateOfInstant(w.startIso);
    sortIso = w.startIso;
  } else if (state === "planned" && post.scheduledAt) {
    when = `Target ${nzDayTime(post.scheduledAt)} · not scheduled`;
    date = nzDateOfInstant(post.scheduledAt);
    sortIso = post.scheduledAt;
  } else if (state === "published" && post.publishedAt) {
    when = `Published ${nzDayTime(post.publishedAt)}`;
    date = nzDateOfInstant(post.publishedAt);
    sortIso = post.publishedAt;
  } else if (state === "attention") {
    const at = post.publishedAt ?? post.scheduledAt ?? post.updatedAt;
    when = post.scheduledAt ? `Was due ${nzDayTime(post.scheduledAt)}` : `Updated ${nzDay(nzDateOfInstant(at))}`;
    date = nzDateOfInstant(at);
    sortIso = at;
  } else {
    when = `Edited ${nzDay(nzDateOfInstant(post.updatedAt))}`;
  }

  const caption = post.caption || post.captionFacebook || post.captionInstagram || "";
  return {
    id: post.id,
    title: displayTitle(post),
    hasTitle: Boolean(post.title && post.title.trim()),
    excerpt: caption.trim() ? excerpt(caption, 120) : "No caption yet",
    platforms: post.platforms,
    state,
    date,
    sortIso,
    when,
    nextStep: state === "draft" || state === "planned" ? nextStep(post, nowMs) : null,
    outdated: outdatedReason(post, todayNz),
    attention: attentionReason(post, nowMs),
    media: m ? { url: m.url, mediaType: m.mediaType, width: m.width, height: m.height } : null,
    results: post.platformResults.map((r) => ({ platform: r.platform, status: r.status, url: r.externalPermalink })),
    search: `${post.title ?? ""} ${post.caption} ${post.captionFacebook ?? ""} ${post.captionInstagram ?? ""}`.toLowerCase(),
  };
}
