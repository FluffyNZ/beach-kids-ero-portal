"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { ChevronRightIcon, FlagIcon, SearchIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import {
  ASSESSMENT_LABEL,
  EVIDENCE_LABEL,
  NEED_KEYS,
  NEED_META,
  checklistQuery,
  isRecordedReady,
  matchesNeed,
  matchesSearch,
  shortDate,
  type ChecklistRow,
  type NeedKey,
} from "@/lib/checklist/attention";

type Section = { code: string; name: string };

/**
 * The ERO checklist: what needs attention first (each count is a filter
 * that shows exactly the criteria it counts), then the full checklist,
 * searchable and grouped by section. Search and filters live in the URL,
 * so coming back from a criterion returns to the same view.
 */
export function ChecklistView({
  rows,
  sections,
  todayNz,
  initial,
  loadError,
}: {
  rows: ChecklistRow[];
  sections: Section[];
  todayNz: string;
  initial: { q: string; section: string; need: NeedKey | "" };
  loadError: string | null;
}) {
  const router = useRouter();
  const [q, setQ] = useState(initial.q);
  const [section, setSection] = useState(initial.section);
  const [need, setNeed] = useState<NeedKey | "">(initial.need);
  const listRef = useRef<HTMLDivElement>(null);

  const query = checklistQuery({ q, section, need });

  // Keep the address in step with the view (without adding history entries),
  // so Back from a criterion — or a refresh — lands on the same filtered list.
  useEffect(() => {
    const t = setTimeout(() => router.replace(query ? `/checklist?${query}` : "/checklist", { scroll: false }), 250);
    return () => clearTimeout(t);
  }, [query, router]);

  const counts = useMemo(() => {
    const c = {} as Record<NeedKey, number>;
    NEED_KEYS.forEach((k) => (c[k] = rows.filter((r) => matchesNeed(r, k, todayNz)).length));
    return c;
  }, [rows, todayNz]);
  const overdueTasks = rows.reduce((n, r) => n + r.overdueTasks, 0);
  const readyCount = rows.filter(isRecordedReady).length;

  const visible = rows.filter(
    (r) => (!section || r.sectionCode === section) && (!need || matchesNeed(r, need, todayNz)) && matchesSearch(r, q)
  );
  const grouped = sections
    .map((s) => ({ ...s, rows: visible.filter((r) => r.sectionCode === s.code), total: rows.filter((r) => r.sectionCode === s.code) }))
    .filter((g) => g.rows.length > 0);
  const filtered = Boolean(q.trim() || section || need);

  function chooseNeed(next: NeedKey | "") {
    setNeed(next);
    requestAnimationFrame(() => listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PageHeader title="ERO Checklist" description="See what needs attention, then open a criterion to assess it, add evidence, follow up and review." />

      {loadError && (
        <p role="alert" className="card px-5 py-4 text-sm text-charcoal">
          {loadError}
        </p>
      )}

      <section aria-labelledby="needs-attention" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="needs-attention" className="text-base font-semibold text-charcoal">
            Needs attention
          </h2>
          <p className="text-sm text-charcoal/70">Select a count to see exactly which criteria it includes.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {NEED_KEYS.map((k) => {
            const active = need === k;
            const urgent = (k === "review" || k === "not_met" || k === "flagged") && counts[k] > 0;
            return (
              <button
                key={k}
                type="button"
                aria-pressed={active}
                onClick={() => chooseNeed(active ? "" : k)}
                className={cn(
                  "flex flex-col items-start gap-0.5 rounded-xl border bg-white px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-600",
                  active ? "border-lilac-600 bg-lilac-50 ring-1 ring-lilac-600" : "border-charcoal/10 hover:border-lilac-400 hover:bg-lilac-50/50"
                )}
              >
                <span className={cn("text-2xl font-bold tabular-nums", counts[k] === 0 ? "text-charcoal/40" : urgent ? "text-status-action" : "text-charcoal")}>
                  {counts[k]}
                </span>
                <span className="text-sm font-medium text-charcoal">{NEED_META[k].label}</span>
                {k === "actions" && overdueTasks > 0 && <span className="text-xs font-medium text-status-action">{overdueTasks} overdue</span>}
              </button>
            );
          })}
        </div>
        {need && (
          <p className="rounded-xl bg-lilac-50 px-3.5 py-2.5 text-sm text-charcoal">
            <span className="font-medium">{NEED_META[need].label}:</span> {NEED_META[need].definition}
          </p>
        )}
        <p className="text-sm text-charcoal/70">
          <span className="font-medium text-charcoal">
            {readyCount} of {rows.length}
          </span>{" "}
          criteria are recorded as ready (assessment Yes or N/A, and evidence Ready or Not required). This is Earlydesk’s own tracking, not an ERO rating.
        </p>
      </section>

      <div ref={listRef} className="flex scroll-mt-4 flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="relative flex-1">
            <span className="sr-only">Search the checklist</span>
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal/50" />
            <input
              type="search"
              className="input pl-9"
              placeholder="Search by code, title or requirement"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <label className="sm:w-64">
            <span className="sr-only">Section</span>
            <select className="input" value={section} onChange={(e) => setSection(e.target.value)}>
              <option value="">All sections</option>
              {sections.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="sm:w-56">
            <span className="sr-only">Show</span>
            <select className="input" value={need} onChange={(e) => setNeed(e.target.value as NeedKey | "")}>
              <option value="">All criteria</option>
              {NEED_KEYS.map((k) => (
                <option key={k} value={k}>
                  {NEED_META[k].label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2" aria-live="polite">
          <p className="text-sm text-charcoal">
            {filtered ? (
              <>
                Showing <span className="font-semibold">{visible.length}</span> of {rows.length} criteria
                {need && ` ${NEED_META[need].filterLabel}`}
                {section && ` in ${sections.find((s) => s.code === section)?.name ?? section}`}
                {q.trim() && ` matching “${q.trim()}”`}
              </>
            ) : (
              <>All {rows.length} criteria</>
            )}
          </p>
          {filtered && (
            <button
              type="button"
              className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline"
              onClick={() => {
                setQ("");
                setSection("");
                setNeed("");
              }}
            >
              Clear search and filters
            </button>
          )}
        </div>

        {grouped.length === 0 ? (
          <div className="card px-5 py-4 text-sm text-charcoal/70">
            {need && !q && !section ? `No criteria ${NEED_META[need].filterLabel}.` : "No criteria match. Try a different word or clear the filters."}
          </div>
        ) : (
          grouped.map((g) => (
            <section key={g.code} aria-labelledby={`sec-${g.code}`} className="card overflow-hidden">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-charcoal/10 bg-charcoal/[0.02] px-4 py-2.5 sm:px-5">
                <h3 id={`sec-${g.code}`} className="text-sm font-semibold text-charcoal">
                  <span className="text-charcoal/60">{g.code}</span> {g.name}
                </h3>
                <span className="text-xs text-charcoal/60">
                  {filtered ? `${g.rows.length} of ${g.total.length} shown · ` : ""}
                  {g.total.filter(isRecordedReady).length} of {g.total.length} recorded as ready
                </span>
              </div>
              <ul className="divide-y divide-charcoal/10">
                {g.rows.map((r) => (
                  <Row key={r.id} row={r} todayNz={todayNz} back={query} highlight={need} />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}

const ASSESSMENT_TONE: Record<string, string> = {
  yes: "bg-status-readyBg",
  no: "bg-status-actionBg",
  unsure: "bg-status-attentionBg",
  na: "bg-charcoal/[0.06]",
  not_assessed: "bg-charcoal/[0.06]",
};
const EVIDENCE_TONE: Record<string, string> = {
  ready: "bg-status-readyBg",
  partial: "bg-status-attentionBg",
  missing: "bg-status-actionBg",
  not_required: "bg-charcoal/[0.06]",
};

function Chip({ className, emphasis, children }: { className: string; emphasis?: boolean; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs text-charcoal", className, emphasis && "ring-1 ring-lilac-600")}>
      {children}
    </span>
  );
}

function Row({ row, todayNz, back, highlight }: { row: ChecklistRow; todayNz: string; back: string; highlight: NeedKey | "" }) {
  const na = row.compliance === "na";
  const reviewOverdue = Boolean(row.nextReviewDate && row.nextReviewDate < todayNz);
  const href = `/checklist/${row.code}${back ? `?back=${encodeURIComponent(back)}` : ""}`;
  return (
    <li>
      <Link href={href} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-lilac-50/60 focus-visible:bg-lilac-50 focus-visible:outline-none sm:px-5">
        <span className="min-w-0 flex-1">
          <span className="flex items-start gap-2">
            <span className="w-12 shrink-0 text-sm font-semibold text-charcoal">{row.code}</span>
            <span className={cn("min-w-0 text-sm text-charcoal", na && "text-charcoal/60")}>{row.title}</span>
            {row.isFlagged && (
              <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-medium text-status-action">
                <FlagIcon className="h-3.5 w-3.5" />
                Flagged
              </span>
            )}
          </span>
          <span className="mt-1.5 flex flex-wrap gap-1.5 pl-14">
            <Chip className={ASSESSMENT_TONE[row.compliance]} emphasis={highlight === "not_met" || highlight === "not_assessed"}>
              Assessment: {ASSESSMENT_LABEL[row.compliance]}
            </Chip>
            <Chip className={na ? "bg-charcoal/[0.06]" : EVIDENCE_TONE[row.evidenceStatus]} emphasis={highlight === "evidence"}>
              Evidence: {EVIDENCE_LABEL[row.evidenceStatus]}
              {row.evidenceFiles > 0 && ` · ${row.evidenceFiles} file${row.evidenceFiles === 1 ? "" : "s"}`}
            </Chip>
            {row.openTasks > 0 && (
              <Chip className={row.overdueTasks > 0 ? "bg-status-actionBg" : "bg-lilac-100"} emphasis={highlight === "actions"}>
                {row.openTasks} open action{row.openTasks === 1 ? "" : "s"}
                {row.overdueTasks > 0 && ` · ${row.overdueTasks} overdue`}
              </Chip>
            )}
            {row.nextReviewDate && (
              <Chip className={reviewOverdue ? "bg-status-actionBg" : "bg-charcoal/[0.06]"} emphasis={highlight === "review"}>
                {reviewOverdue ? "Review overdue" : "Next review"} {shortDate(row.nextReviewDate, todayNz)}
              </Chip>
            )}
          </span>
        </span>
        <ChevronRightIcon className="h-4 w-4 shrink-0 text-charcoal/40" />
      </Link>
    </li>
  );
}
