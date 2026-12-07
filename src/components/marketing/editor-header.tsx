import Link from "next/link";
import { MarketingNav } from "@/components/marketing/marketing-nav";
import { PostStatePill } from "@/components/marketing/post-state-pill";
import type { PostState } from "@/lib/marketing/post-state";

/** Header for the post editor: back link, the post's name and its state. */
export function EditorHeader({ title, state }: { title: string; state: PostState | null }) {
  return (
    <>
      <MarketingNav />
      <div className="flex flex-col gap-2">
        <Link href="/marketing/posts" className="self-start rounded text-sm font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700">
          ← All posts
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-2xl font-bold tracking-tight text-charcoal md:text-3xl">{title}</h1>
          {state && <PostStatePill state={state} />}
        </div>
      </div>
    </>
  );
}
