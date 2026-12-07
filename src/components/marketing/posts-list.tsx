"use client";

import { useEffect, useState } from "react";
import { FilterChips, SearchField } from "@/components/finances/finance-page";
import { EmptyState } from "@/components/ui/empty-state";
import { PostRow } from "@/components/marketing/post-row";
import type { PostSummary } from "@/lib/marketing/post-summary";

export type PostsFilter = "all" | "draft" | "scheduled" | "published" | "attention";

const MATCH: Record<PostsFilter, (p: PostSummary) => boolean> = {
  all: () => true,
  draft: (p) => p.state === "draft" || p.state === "planned",
  scheduled: (p) => p.state === "scheduled" || p.state === "publishing",
  published: (p) => p.state === "published",
  attention: (p) => p.state === "attention",
};

/** Every post in one searchable list. */
export function PostsList({ posts, initialFilter }: { posts: PostSummary[]; initialFilter: PostsFilter }) {
  const [filter, setFilter] = useState<PostsFilter>(initialFilter);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const rows = posts.filter((p) => MATCH[filter](p) && (!q || p.search.includes(q)));
  const count = (f: PostsFilter) => posts.filter(MATCH[f]).length;

  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (filter === "all") url.searchParams.delete("status");
      else url.searchParams.set("status", filter);
      window.history.replaceState(window.history.state, "", url.toString());
    } catch {
      /* address bar update is a nicety only */
    }
  }, [filter]);

  return (
    <section aria-label="Posts" className="flex flex-col rounded-2xl border border-charcoal/10 bg-white">
      <div className="flex flex-col gap-3 border-b border-charcoal/10 px-4 py-3 sm:px-5">
        <SearchField id="post-search" label="Search posts" value={query} onChange={setQuery} placeholder="Title or caption" />
        <FilterChips
          label="Post status"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All", count: count("all") },
            { value: "draft", label: "Drafts", count: count("draft") },
            { value: "scheduled", label: "Scheduled", count: count("scheduled") },
            { value: "published", label: "Published", count: count("published") },
            { value: "attention", label: "Needs attention", count: count("attention") },
          ]}
        />
      </div>
      {rows.length === 0 ? (
        <EmptyState
          title={posts.length === 0 ? "No posts yet" : "No posts match"}
          description={posts.length === 0 ? "Create a post, or start one from Ideas." : "Try another search or filter."}
        />
      ) : (
        <ul className="divide-y divide-charcoal/10">
          {rows.map((p) => (
            <PostRow key={p.id} post={p} />
          ))}
        </ul>
      )}
    </section>
  );
}
