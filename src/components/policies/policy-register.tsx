"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { ChevronRightIcon, PlusIcon, SearchIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import {
  POLICY_FILTERS,
  POLICY_FILTER_META,
  approvalOf,
  matchesFilter,
  matchesPolicySearch,
  policyQuery,
  reviewOf,
  type PolicyFilter,
  type PolicyRow,
} from "@/lib/policies/status";
import { NewPolicyModal } from "./new-policy-modal";

const APPROVAL_TONE = { approved: "bg-status-readyBg", awaiting: "bg-status-attentionBg", no_document: "bg-charcoal/[0.06]" } as const;
const REVIEW_TONE = { overdue: "bg-status-actionBg font-medium", due_soon: "bg-status-attentionBg", scheduled: "bg-charcoal/[0.06]", none: "bg-charcoal/[0.06] text-charcoal/70" } as const;

/**
 * The policy register: what needs attention (each count filters the list
 * to exactly those policies), then a searchable list. Approval and review
 * timing are shown separately. Search and filter live in the address so
 * coming back from a policy returns to the same view.
 */
export function PolicyRegister({
  policies,
  todayNz,
  canManage,
  reviewsReady,
  initial,
  loadError,
}: {
  policies: PolicyRow[];
  todayNz: string;
  canManage: boolean;
  reviewsReady: boolean;
  initial: { q: string; filter: PolicyFilter | ""; archived: boolean };
  loadError: string | null;
}) {
  const router = useRouter();
  const [q, setQ] = useState(initial.q);
  const [filter, setFilter] = useState<PolicyFilter | "">(initial.filter);
  const [showArchived, setShowArchived] = useState(initial.archived);
  const [adding, setAdding] = useState(false);
  const query = policyQuery({ q, filter, archived: showArchived });

  useEffect(() => {
    const t = setTimeout(() => router.replace(query ? `/policies?${query}` : "/policies", { scroll: false }), 250);
    return () => clearTimeout(t);
  }, [query, router]);

  // Coming back from a policy returns to the same place in the list. The
  // place is remembered when a policy is opened and used once, only when the
  // person came back with the policy's own link or the browser's Back.
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("policies:scroll");
      const returning = sessionStorage.getItem("policies:returning") === "1";
      sessionStorage.removeItem("policies:returning");
      if (!saved || !returning) return;
      const { query: savedQuery, y } = JSON.parse(saved) as { query: string; y: number };
      sessionStorage.removeItem("policies:scroll");
      if (savedQuery !== policyQuery({ q: initial.q, filter: initial.filter, archived: initial.archived }) || !(y > 0)) return;
      requestAnimationFrame(() => window.scrollTo(0, y));
    } catch {
      // nothing remembered
    }
    // Only when the register first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function rememberPlace() {
    try {
      sessionStorage.setItem("policies:scroll", JSON.stringify({ query, y: window.scrollY }));
    } catch {
      // private browsing: the list opens at the top next time
    }
  }

  const active = useMemo(() => policies.filter((p) => !p.archived), [policies]);
  const archived = useMemo(() => policies.filter((p) => p.archived), [policies]);
  const counts = useMemo(() => {
    const c = {} as Record<PolicyFilter, number>;
    POLICY_FILTERS.forEach((f) => (c[f] = active.filter((p) => matchesFilter(p, f, todayNz)).length));
    return c;
  }, [active, todayNz]);

  const source = showArchived ? archived : active;
  const visible = source.filter((p) => (!filter || matchesFilter(p, filter, todayNz)) && matchesPolicySearch(p, q));
  const filtered = Boolean(filter || q.trim());

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <PageHeader
        title="Policies"
        description="Beach Kids’ policies, their approved documents and when each is next reviewed."
        actions={
          canManage ? (
            <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
              <PlusIcon className="h-4 w-4" />
              New policy
            </button>
          ) : undefined
        }
      />

      {loadError && (
        <p role="alert" className="card px-5 py-4 text-sm text-charcoal">
          {loadError}
        </p>
      )}

      {!showArchived && (
        <section aria-labelledby="policy-attention" className="flex flex-col gap-2">
          <h2 id="policy-attention" className="sr-only">
            Needs attention
          </h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {POLICY_FILTERS.map((f) => {
              const on = filter === f;
              return (
                <button
                  key={f}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setFilter(on ? "" : f)}
                  className={cn(
                    "flex flex-col items-start rounded-xl border bg-white px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600",
                    on ? "border-lilac-600 bg-lilac-50 ring-1 ring-lilac-600" : "border-charcoal/10 hover:border-lilac-400 hover:bg-lilac-50/50"
                  )}
                >
                  <span className={cn("text-2xl font-bold tabular-nums", counts[f] === 0 ? "text-charcoal/40" : f === "overdue" ? "text-status-action" : "text-charcoal")}>
                    {counts[f]}
                  </span>
                  <span className="text-sm font-medium text-charcoal">{POLICY_FILTER_META[f].label}</span>
                </button>
              );
            })}
          </div>
          {filter && (
            <p className="rounded-xl bg-lilac-50 px-3.5 py-2.5 text-sm text-charcoal">
              <span className="font-medium">{POLICY_FILTER_META[filter].label}:</span> {POLICY_FILTER_META[filter].definition}
            </p>
          )}
        </section>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <span className="sr-only">Search policies</span>
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal/50" />
          <input type="search" className="input pl-9" placeholder="Search by title, owner or category" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        {filtered && (
          <button
            type="button"
            className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline sm:self-center"
            onClick={() => {
              setQ("");
              setFilter("");
            }}
          >
            Clear
          </button>
        )}
      </div>

      <p className="text-sm text-charcoal" aria-live="polite">
        {showArchived ? "Archived policies" : filter ? POLICY_FILTER_META[filter].label : "All policies"}:{" "}
        <span className="font-semibold">{visible.length}</span>
        {q.trim() && ` matching “${q.trim()}”`}
      </p>

      {visible.length === 0 ? (
        <div className="card px-5 py-4 text-sm text-charcoal/70">
          {showArchived ? "No archived policies." : filter && !q.trim() ? `No policies are ${POLICY_FILTER_META[filter].label.toLowerCase()}.` : "No policies match. Try a different word or clear the filter."}
        </div>
      ) : (
        <ul aria-label="Policies" className="card divide-y divide-charcoal/10 overflow-hidden">
          {visible.map((p) => {
            const approval = approvalOf(p);
            const review = reviewOf(p.nextReviewDate, todayNz);
            return (
              <li key={p.id}>
                <Link
                  href={`/policies/${p.id}${query ? `?back=${encodeURIComponent(query)}` : ""}`}
                  onClick={rememberPlace}
                  className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-lilac-50/60 focus-visible:bg-lilac-50 focus-visible:outline-none sm:px-5"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-base font-semibold text-charcoal">{p.title}</span>
                    <span className="mt-0.5 block text-sm text-charcoal/70">
                      {p.owner ? `Owner: ${p.owner}` : "No owner recorded"}
                      {p.category && <span className="text-charcoal/50"> · {p.category}</span>}
                    </span>
                    <span className="mt-1.5 flex flex-wrap gap-1.5">
                      <span className={cn("whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs text-charcoal", REVIEW_TONE[review.key])}>{review.label}</span>
                      <span className={cn("whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs text-charcoal", APPROVAL_TONE[approval.key])}>{approval.label}</span>
                      {p.approved && p.pendingDraft && (
                        <span className="whitespace-nowrap rounded-md bg-status-attentionBg px-1.5 py-0.5 text-xs text-charcoal">New draft awaiting approval</span>
                      )}
                    </span>
                  </span>
                  <ChevronRightIcon className="h-4 w-4 shrink-0 text-charcoal/40" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {(archived.length > 0 || showArchived) && (
        <button type="button" className="self-start text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setShowArchived((s) => !s)}>
          {showArchived ? "Back to current policies" : `Archived policies (${archived.length})`}
        </button>
      )}

      {adding && <NewPolicyModal open onClose={() => setAdding(false)} ownerSupported={reviewsReady} />}
    </div>
  );
}
