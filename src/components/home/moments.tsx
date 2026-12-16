"use client";

// Home: "Moments at <centre>" (Photos stage 3) — the latest moments staff
// have shared, with "Share a moment". Internal only: shown to logins given
// photo access (the page checks; the database does too).
import Link from "next/link";
import { Panel } from "@/components/ui/panel";
import { MomentList } from "@/components/moments/moment-feed";
import type { FeedPost } from "@/lib/data/moments";

export function MomentsSection({ centreName, posts, reviewCount = 0, canShare, more }: { centreName: string; posts: FeedPost[]; reviewCount?: number; canShare: boolean; more: boolean }) {
  return (
    <Panel
      id="moments"
      title={`Moments at ${centreName}`}
      description="Shared by the team. Only staff can see these."
      headerAction={
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {canShare && (
            <Link href="/photos/new" className="btn-primary px-3 py-1.5 text-sm" data-moments-share>
              Share a moment
            </Link>
          )}
          <Link href="/photos?view=feed" className="btn-secondary px-3 py-1.5 text-sm" data-moments-all>
            View all
          </Link>
        </div>
      }
      bodyClassName="border-t border-charcoal/10"
    >
      <div data-moments className="flex flex-col gap-4 px-4 py-4 sm:px-5">
        {reviewCount > 0 && (
          <Link href="/photos?view=feed#review-heading" className="flex items-center justify-between rounded-xl bg-status-attentionBg px-3 py-2 text-sm font-medium text-charcoal" data-moments-review>
            {reviewCount} moment{reviewCount === 1 ? "" : "s"} waiting for review
            <span aria-hidden="true">›</span>
          </Link>
        )}
        {posts.length === 0 ? (
          <p className="py-6 text-center text-sm text-charcoal/60" data-moments-empty>
            No moments shared yet.{canShare ? " Share the first one." : ""}
          </p>
        ) : (
          <MomentList posts={posts} composeHref="/photos/new" compact />
        )}
        {more && (
          <Link href="/photos?view=feed" className="self-center text-sm font-medium text-lilac-700 hover:underline" data-moments-more>
            See all moments
          </Link>
        )}
      </div>
    </Panel>
  );
}
