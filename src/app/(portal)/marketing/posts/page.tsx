import { MarketingPage } from "@/components/marketing/marketing-page";
import { PostsList, type PostsFilter } from "@/components/marketing/posts-list";
import { getMarketingPosts } from "@/lib/data/marketing";
import { summarisePost } from "@/lib/marketing/post-summary";
import { todayIso } from "@/lib/marketing/timezone";

export const metadata = { title: "Marketing posts" };

export const dynamic = "force-dynamic";

const FILTERS: PostsFilter[] = ["all", "draft", "scheduled", "published", "attention"];

export default async function MarketingPostsPage({ searchParams }: { searchParams: { status?: string } }) {
  const nowMs = Date.now();
  const today = todayIso();
  const posts = (await getMarketingPosts()).map((p) => summarisePost(p, nowMs, today));
  // Needs attention first, then upcoming, then drafts by last edit, then published newest first.
  const rank = { attention: 0, publishing: 1, scheduled: 1, planned: 2, draft: 3, published: 4 } as const;
  posts.sort((a, b) => rank[a.state] - rank[b.state] || (a.state === "published" ? b.sortIso.localeCompare(a.sortIso) : a.state === "draft" ? 0 : a.sortIso.localeCompare(b.sortIso)));
  const initial = FILTERS.find((f) => f === searchParams.status) ?? "all";

  return (
    <MarketingPage title="Posts" description="Every draft, scheduled and published post in one place.">
      <PostsList posts={posts} initialFilter={initial} />
    </MarketingPage>
  );
}
