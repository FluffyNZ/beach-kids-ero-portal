"use client";

// Moments (Photos stage 3): the internal feed. One card per moment — who
// shared it, the room, when, the activity, title and caption, the photos as
// an editorial layout, and the children tagged. Authors can edit their own;
// managers review, publish, return and archive. Staff only, no families,
// no likes or comments.
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { StaffAvatar } from "@/components/staff/staff-avatar";
import { Mosaic } from "@/components/photos/mosaic";
import { LazyPhotoViewer } from "@/components/photos/lazy-viewer";
import { archiveMoment, loadFeed, publishMoment, returnMoment } from "@/lib/actions/moments";
import { momentWhen } from "@/lib/photos/moments";
import { POST_STATUS_LABEL } from "@/lib/photos/access";
import type { FeedPage, FeedPost } from "@/lib/data/moments";
import { cn } from "@/lib/utils";

export function MomentCard({ post, composeHref, onOpen, compact = false, onChanged }: { post: FeedPost; composeHref: string; onOpen: (index: number) => void; compact?: boolean; onChanged?: (msg: string) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const title = post.title ?? post.activity?.name ?? null;
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) return setError(r.error ?? "That didn't work.");
      setConfirming(false);
      onChanged?.(msg);
      router.refresh();
    });
  const editHref = `${composeHref}${composeHref.includes("?") ? "&" : "?"}draft=${post.id}`;
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-charcoal/10 bg-white p-4 sm:p-5" aria-label={title ?? `Moment from ${post.author.name}`} data-moment-post={post.id} data-post-status={post.status}>
      <header className="flex items-start gap-3">
        <StaffAvatar fullName={post.author.name} photoUrl={post.author.photoUrl} size="list" decorative />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-semibold text-charcoal" data-post-author>
              {post.author.name}
            </span>
            <span className="text-charcoal/60" data-post-when>
              {momentWhen(post.at)}
            </span>
          </p>
          <p className="mt-1 flex flex-wrap gap-1">
            <span className="rounded-full bg-lilac-50 px-2 py-0.5 text-xs font-medium text-charcoal/80" data-post-room>
              {post.room?.name ?? "Centre-wide"}
            </span>
            {post.activity && (
              <span className="rounded-full bg-sand-100 px-2 py-0.5 text-xs font-medium text-charcoal/80" data-post-activity>
                {post.activity.name}
              </span>
            )}
            {post.status !== "published" && (
              <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", post.status === "submitted" ? "bg-status-attentionBg text-charcoal" : post.status === "archived" ? "bg-charcoal/10 text-charcoal/70" : "bg-sand-200 text-charcoal/80")} data-post-badge>
                {POST_STATUS_LABEL[post.status]}
              </span>
            )}
          </p>
        </div>
      </header>
      {(post.title || post.caption) && (
        <div>
          {post.title && (
            <h3 className="text-base font-semibold text-charcoal" data-post-title>
              {post.title}
            </h3>
          )}
          {post.caption && <p className={cn("whitespace-pre-line text-[15px] leading-relaxed text-charcoal/85", compact && "line-clamp-3")} data-post-caption>{post.caption}</p>}
        </div>
      )}
      {post.photos.length > 0 ? (
        <Mosaic photos={post.photos} label={title ?? "this moment"} onOpen={onOpen} />
      ) : (
        <p className="rounded-xl bg-sand-100 px-3 py-6 text-center text-sm text-charcoal/60">No photos yet.</p>
      )}
      <footer className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-charcoal/60" data-post-counts>
          {post.photos.length} photo{post.photos.length === 1 ? "" : "s"}
          {post.children.length > 0 ? ` · ${post.children.length} ${post.children.length === 1 ? "child" : "children"}` : ""}
        </p>
        {(post.canEdit || post.canArchive || post.canPublish) && (!compact || (post.mine && post.status !== "published")) && (
          <div className="flex flex-wrap gap-1.5">
            {post.canPublish && post.status === "submitted" && (
              <button type="button" className="btn-primary px-3 py-1.5 text-sm" disabled={pending} onClick={() => act(() => publishMoment(post.id), "Published. It's in the feed now.")} data-publish>
                Publish
              </button>
            )}
            {post.canPublish && post.status === "submitted" && (
              <button type="button" className="btn-secondary px-3 py-1.5 text-sm" disabled={pending} onClick={() => act(() => returnMoment(post.id), "Sent back to its author as a draft.")} data-return>
                Send back
              </button>
            )}
            {post.canEdit && post.status !== "archived" && (
              <Link href={editHref} className="btn-secondary px-3 py-1.5 text-sm" data-edit-post>
                {post.status === "draft" ? "Continue" : "Edit"}
              </Link>
            )}
            {post.canPublish && post.status === "archived" && (
              <button type="button" className="btn-secondary px-3 py-1.5 text-sm" disabled={pending} onClick={() => act(() => publishMoment(post.id), "Restored to the feed.")} data-restore-post>
                Restore
              </button>
            )}
            {post.canArchive && (post.status === "published" || post.status === "submitted") && (
              confirming ? (
                <span className="flex items-center gap-1.5">
                  <span className="text-xs text-charcoal/70">Take it out of the feed?</span>
                  <button type="button" className="btn-ghost px-2 py-1 text-sm text-status-action" disabled={pending} onClick={() => act(() => archiveMoment(post.id), "Archived. Its photos are kept.")} data-archive-confirm>
                    Archive
                  </button>
                  <button type="button" className="btn-ghost px-2 py-1 text-sm" onClick={() => setConfirming(false)}>
                    Cancel
                  </button>
                </span>
              ) : (
                <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setConfirming(true)} data-archive>
                  Archive
                </button>
              )
            )}
          </div>
        )}
      </footer>
      {post.children.length > 0 && !compact && (
        <ul className="flex flex-wrap gap-1.5 border-t border-charcoal/5 pt-3" aria-label="Children in this moment" data-post-children>
          {post.children.map((c) => (
            <li key={c.id} className="rounded-full bg-lilac-100 px-2.5 py-0.5 text-xs font-medium text-lilac-700">
              {c.name}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-status-actionBg px-3 py-2 text-sm text-status-action">
          {error}
        </p>
      )}
    </article>
  );
}

/** A list of moment cards that opens photos in the viewer. */
export function MomentList({ posts, composeHref, compact = false, onChanged }: { posts: FeedPost[]; composeHref: string; compact?: boolean; onChanged?: (msg: string) => void }) {
  const [open, setOpen] = useState<{ post: number; index: number } | null>(null);
  const current = open ? posts[open.post] : null;
  return (
    <>
      <div className="flex flex-col gap-4">
        {posts.map((p, i) => (
          <MomentCard key={p.id} post={p} composeHref={composeHref} compact={compact} onOpen={(index) => setOpen({ post: i, index })} onChanged={onChanged} />
        ))}
      </div>
      {open && current && <LazyPhotoViewer photos={current.photos} index={open.index} onIndex={(index) => setOpen({ post: open.post, index })} onClose={() => setOpen(null)} />}
    </>
  );
}

/** The feed with room and activity filters and "Show more". */
export function MomentFeed({
  initial,
  composeHref,
  basePath,
  rooms,
  activities,
  filter,
  mine = [],
  review = [],
  archived = null,
  canShare,
  notice = null,
}: {
  initial: FeedPage;
  composeHref: string;
  basePath: string;
  rooms: Array<{ id: string; name: string }>;
  activities: Array<{ id: string; name: string }>;
  filter: { room: string | null; activity: string | null };
  mine?: FeedPost[];
  review?: FeedPost[];
  archived?: FeedPost[] | null;
  canShare: boolean;
  notice?: string | null;
}) {
  const router = useRouter();
  const [posts, setPosts] = useState(initial.posts);
  const [next, setNext] = useState(initial.next);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(notice);
  const [lastInitial, setLastInitial] = useState(initial);
  if (lastInitial !== initial) {
    setLastInitial(initial);
    setPosts(initial.posts);
    setNext(initial.next);
  }
  const go = (patch: Partial<{ room: string | null; activity: string | null }>) => {
    const f = { ...filter, ...patch };
    const p = new URLSearchParams();
    if (basePath.includes("view=feed")) p.set("view", "feed");
    if (f.room) p.set("room", f.room);
    if (f.activity) p.set("activity", f.activity);
    router.push(`${basePath.split("?")[0]}${p.toString() ? `?${p}` : ""}`);
  };
  const more = async () => {
    if (!next || loading) return;
    setLoading(true);
    const r = await loadFeed(next, filter.room, filter.activity);
    setLoading(false);
    if (!r.ok) return setMessage(r.error);
    setPosts((x) => [...x, ...r.posts.filter((p) => !x.some((y) => y.id === p.id))]);
    setNext(r.next);
  };
  const [showArchived, setShowArchived] = useState(false);

  return (
    <div className="flex flex-col gap-5" data-moment-feed>
      {canShare && (
        <Link href={composeHref} className="flex items-center gap-3 rounded-2xl border border-dashed border-charcoal/20 bg-white px-4 py-4 text-charcoal hover:border-charcoal/40" data-share-moment>
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-lilac-100 text-xl font-semibold text-lilac-700" aria-hidden="true">
            +
          </span>
          <span>
            <span className="block font-semibold">Share a moment</span>
            <span className="block text-sm text-charcoal/60">Add photos, tag children, write a caption</span>
          </span>
        </Link>
      )}
      {message && (
        <p role="status" className="rounded-xl bg-status-readyBg px-4 py-2.5 text-sm text-charcoal" data-feed-message>
          {message}
        </p>
      )}
      {review.length > 0 && (
        <section aria-labelledby="review-heading" className="flex flex-col gap-3" data-review-queue>
          <h2 id="review-heading" className="text-sm font-semibold text-charcoal">
            Waiting for review <span className="ml-1 rounded-full bg-status-attentionBg px-2 py-0.5 text-xs">{review.length}</span>
          </h2>
          <MomentList posts={review} composeHref={composeHref} onChanged={setMessage} />
        </section>
      )}
      {mine.length > 0 && (
        <section aria-labelledby="mine-heading" className="flex flex-col gap-3" data-my-moments>
          <h2 id="mine-heading" className="text-sm font-semibold text-charcoal">
            Your drafts and moments waiting for review
          </h2>
          <MomentList posts={mine} composeHref={composeHref} compact onChanged={setMessage} />
        </section>
      )}

      <section aria-labelledby="feed-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="feed-heading" className="text-sm font-semibold text-charcoal">
            Moments
          </h2>
        </div>
        {(rooms.length > 1 || activities.length > 0) && (
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" data-feed-filters>
            <button type="button" onClick={() => go({ room: null, activity: null })} aria-pressed={!filter.room && !filter.activity} className={cn("shrink-0 rounded-full border px-3 py-1.5 text-sm", !filter.room && !filter.activity ? "border-charcoal bg-charcoal text-white" : "border-charcoal/15 bg-white text-charcoal")}>
              Everything
            </button>
            {rooms.length > 1 &&
              rooms.map((r) => (
                <button key={r.id} type="button" onClick={() => go({ room: filter.room === r.id ? null : r.id })} aria-pressed={filter.room === r.id} className={cn("shrink-0 rounded-full border px-3 py-1.5 text-sm", filter.room === r.id ? "border-charcoal bg-charcoal text-white" : "border-charcoal/15 bg-white text-charcoal")} data-feed-room={r.name}>
                  {r.name}
                </button>
              ))}
            {activities.map((x) => (
              <button key={x.id} type="button" onClick={() => go({ activity: filter.activity === x.id ? null : x.id })} aria-pressed={filter.activity === x.id} className={cn("shrink-0 rounded-full border px-3 py-1.5 text-sm", filter.activity === x.id ? "border-lilac-700 bg-lilac-700 text-white" : "border-charcoal/15 bg-white text-charcoal/80")} data-feed-activity={x.name}>
                {x.name}
              </button>
            ))}
          </div>
        )}
        {posts.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-charcoal/15 px-6 py-12 text-center text-sm text-charcoal/60" data-feed-empty>
            {filter.room || filter.activity ? "No moments match." : "No moments shared yet."}
          </p>
        ) : (
          <MomentList posts={posts} composeHref={composeHref} onChanged={setMessage} />
        )}
        {next && (
          <button type="button" className="btn-secondary self-center" onClick={more} disabled={loading} data-feed-more>
            {loading ? "Loading…" : "Show more moments"}
          </button>
        )}
      </section>

      {archived && archived.length > 0 && (
        <section className="flex flex-col gap-3" data-archived-moments>
          <button type="button" className="self-start text-sm font-medium text-charcoal/70" onClick={() => setShowArchived((v) => !v)} aria-expanded={showArchived}>
            {showArchived ? "Hide" : "Show"} archived moments ({archived.length})
          </button>
          {showArchived && <MomentList posts={archived} composeHref={composeHref} onChanged={setMessage} />}
        </section>
      )}
    </div>
  );
}
