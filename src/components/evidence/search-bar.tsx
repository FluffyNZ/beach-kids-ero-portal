"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useState, useTransition } from "react";
import { SearchIcon } from "@/components/icons";
import { EVIDENCE_CATEGORIES } from "@/lib/constants";

export function EvidenceSearchBar() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [, startTransition] = useTransition();

  function pushParams(next: { q?: string; category?: string }) {
    const params = new URLSearchParams(searchParams.toString());
    if (next.q !== undefined) {
      if (next.q) params.set("q", next.q);
      else params.delete("q");
    }
    if (next.category !== undefined) {
      if (next.category) params.set("category", next.category);
      else params.delete("category");
    }
    startTransition(() => router.push(`${pathname}?${params.toString()}`));
  }

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <form
        role="search"
        className="relative flex-1"
        onSubmit={(e) => {
          e.preventDefault();
          pushParams({ q: query });
        }}
      >
        <label htmlFor="evidence-search" className="label">
          Search evidence
        </label>
        <SearchIcon className="pointer-events-none absolute bottom-2.5 left-3 h-4 w-4 text-charcoal/50" />
        <input
          id="evidence-search"
          type="search"
          className="input pl-9"
          placeholder="Search by title, category, HS7, Police Vet…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </form>

      <div className="sm:w-56">
      <label htmlFor="evidence-category" className="label">
        Category
      </label>
      <select
        id="evidence-category"
        className="input"
        value={searchParams.get("category") ?? ""}
        onChange={(e) => pushParams({ category: e.target.value })}
      >
        <option value="">All categories</option>
        {EVIDENCE_CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      </div>
    </div>
  );
}
