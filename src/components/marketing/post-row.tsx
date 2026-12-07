import Link from "next/link";
import { PostThumb } from "@/components/marketing/post-thumb";
import { PostStatePill } from "@/components/marketing/post-state-pill";
import { PlatformChips } from "@/components/marketing/platform-chips";
import { cn } from "@/lib/utils";
import type { PostSummary } from "@/lib/marketing/post-summary";

/** One post in a list: thumbnail, internal title, caption excerpt,
 * accounts, timing and — for drafts — the next thing to do. */
export function PostRow({ post, showState = true, showLinks = false }: { post: PostSummary; showState?: boolean; showLinks?: boolean }) {
  const links = post.results.filter((r) => r.status === "published" && r.url);
  return (
    <li className="relative flex gap-3.5 px-5 py-3.5 hover:bg-lilac-50/60">
      <PostThumb media={post.media} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <Link
            href={`/marketing/posts/${post.id}`}
            className="min-w-0 text-sm font-semibold text-charcoal after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-charcoal"
          >
            <span className={cn("break-words", !post.hasTitle && "font-medium")}>{post.title}</span>
          </Link>
          {showState && <PostStatePill state={post.state} className="shrink-0" />}
        </div>
        {post.hasTitle && <p className="line-clamp-1 break-words text-sm text-charcoal/70">{post.excerpt}</p>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-charcoal/80">
          <PlatformChips platforms={post.platforms} />
          <span>{post.when}</span>
        </div>
        {post.nextStep && (
          <p className="text-sm text-charcoal">
            <span className="text-charcoal/70">Next: </span>
            <span className="font-medium">{post.nextStep}</span>
          </p>
        )}
        {post.outdated && <p className="text-sm text-charcoal"><span aria-hidden="true" className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-status-attention align-middle" />Review: {post.outdated}</p>}
        {post.attention && <p className="text-sm text-charcoal"><span aria-hidden="true" className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-status-action align-middle" />{post.attention}</p>}
        {showLinks && links.length > 0 && (
          <p className="relative z-10 flex flex-wrap gap-3 text-sm">
            {links.map((l) => (
              <a key={l.platform} href={l.url!} target="_blank" rel="noreferrer" className="font-medium text-lilac-700 underline-offset-4 hover:underline">
                View on {l.platform === "facebook" ? "Facebook" : "Instagram"}
              </a>
            ))}
          </p>
        )}
      </div>
    </li>
  );
}
