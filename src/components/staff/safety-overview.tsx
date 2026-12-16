"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { StatusPill, type PillTone } from "@/components/ui/status-pill";
import { KIND_LABEL, OVERSEAS_EXISTING_DEADLINE, STATUS_LABEL, reminderWords, summaryCounts, type SafetyStatus } from "@/lib/safety-checks/status";
import type { FormerSafetyRecord, SafetyPerson } from "@/lib/data/safety-checks";
import { cn } from "@/lib/utils";

const TONE: Record<SafetyStatus, PillTone> = { current: "ready", due_soon: "attention", overdue: "action", needs_review: "attention", missing: "action" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (d: string | null) => {
  if (!d) return "—";
  const [y, m, day] = d.split("-").map(Number);
  return `${day} ${MONTHS[m - 1]} ${y}`;
};

type Show = "" | "current" | "due_soon" | "in_progress" | "overdue" | "missing" | "review" | "overseas";

/** Staff → Safety checking: summary cards, search and the list (0134). */
export function SafetyOverview({ people, former, initialShow }: { people: SafetyPerson[]; former: FormerSafetyRecord[]; initialShow: string }) {
  const counts = useMemo(() => summaryCounts(people), [people]);
  const [show, setShow] = useState<Show>((["current", "due_soon", "in_progress", "overdue", "missing", "review", "overseas"] as Show[]).find((s) => s === initialShow) ?? "");
  const [query, setQuery] = useState("");
  const cards: Array<{ key: Show; label: string; value: number; tone: PillTone }> = [
    { key: "current", label: "Current", value: counts.current, tone: "ready" },
    { key: "due_soon", label: "Due within 90 days", value: counts.dueSoon, tone: "attention" },
    { key: "in_progress", label: "In progress", value: counts.inProgress, tone: "neutral" },
    { key: "overdue", label: "Overdue", value: counts.overdue, tone: "action" },
    { key: "missing", label: "Missing", value: counts.missing, tone: "action" },
    { key: "review", label: "Requires management review", value: counts.review, tone: "attention" },
  ];
  const q = query.trim().toLowerCase();
  const rows = people.filter((p) => {
    if (q && !`${p.name} ${p.role ?? ""}`.toLowerCase().includes(q)) return false;
    if (!show) return true;
    if (show === "in_progress") return Boolean(p.inProgress);
    if (show === "review") return p.needsManagementReview;
    if (show === "overseas") return p.overseasOutstanding;
    return p.status === show;
  });

  return (
    <div className="flex flex-col gap-6" data-safety-overview>
      <section aria-label="Summary" className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        {cards.map((c) => (
          <button
            key={c.key}
            type="button"
            aria-pressed={show === c.key}
            onClick={() => setShow(show === c.key ? "" : c.key)}
            className={cn("flex flex-col items-start gap-1 rounded-2xl border bg-white px-4 py-3 text-left transition-colors hover:border-charcoal/30", show === c.key ? "border-charcoal" : "border-charcoal/10")}
            data-safety-card={c.key}
          >
            <span className="text-2xl font-semibold tabular-nums text-charcoal">{c.value}</span>
            <span className="text-sm text-charcoal/80">{c.label}</span>
          </button>
        ))}
      </section>

      {counts.overseasOutstanding > 0 && (
        <div role="note" className="rounded-xl border border-status-attention/40 bg-status-attentionBg px-4 py-3 text-sm text-charcoal" data-safety-overseas-banner>
          <p className="font-medium">
            {counts.overseasOutstanding} core {counts.overseasOutstanding === 1 ? "worker's" : "workers'"} overseas convictions haven&apos;t been considered yet. Required for existing core workers by {short(OVERSEAS_EXISTING_DEADLINE)}.
          </p>
          <button type="button" className="mt-1 font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setShow("overseas")}>
            Show who
          </button>
        </div>
      )}

      <section aria-label="Staff safety checks" className="rounded-2xl border border-charcoal/10 bg-white">
        <div className="flex flex-col gap-2 border-b border-charcoal/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex w-full max-w-sm flex-col gap-1 text-sm">
            <span className="sr-only">Search staff</span>
            <input type="search" className="input" placeholder="Search name or role" value={query} onChange={(e) => setQuery(e.target.value)} data-safety-search />
          </label>
          {show && (
            <button type="button" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline" onClick={() => setShow("")} data-safety-clear>
              Show everyone
            </button>
          )}
        </div>
        {rows.length === 0 ? (
          <p className="px-5 py-6 text-sm text-charcoal/70" data-safety-empty>
            Nobody matches.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-charcoal/10 text-left text-xs uppercase tracking-wide text-charcoal/60">
                  <th className="px-4 py-2 font-medium">Staff member</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Last completed</th>
                  <th className="px-3 py-2 font-medium">Next due</th>
                  <th className="px-3 py-2 font-medium">Overseas convictions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.staffId} className="border-b border-charcoal/5 align-top last:border-0" data-safety-person={p.staffId}>
                    <td className="px-4 py-2">
                      <Link href={`/staff/${p.staffId}?tab=documents#panel-safety-checking`} className="font-medium text-charcoal underline-offset-4 hover:underline">
                        {p.name}
                      </Link>
                      <span className="block text-xs text-charcoal/60">
                        {[p.role, p.workerType === "core" ? "Core" : "Non-core", p.certificatedTeacher ? "Certificated teacher" : null].filter(Boolean).join(" · ")}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <StatusPill tone={TONE[p.status]}>{STATUS_LABEL[p.status]}</StatusPill>
                      {p.reminder && p.daysLeft !== null && <span className="mt-0.5 block text-xs text-charcoal/70">{reminderWords(p.reminder, p.daysLeft)}</span>}
                      {p.notSuitable && <span className="mt-0.5 block text-xs text-charcoal/70">Decision: Not suitable</span>}
                      {p.inProgress && (
                        <Link href={`/staff/${p.staffId}/safety-check?check=${p.inProgress.id}`} className="mt-0.5 block text-xs font-medium text-lilac-700 underline-offset-4 hover:underline">
                          Continue check
                        </Link>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {short(p.current?.completed_on ?? null)}
                      {p.current && <span className="block text-xs text-charcoal/60">{KIND_LABEL[p.current.kind]}</span>}
                    </td>
                    <td className="px-3 py-2">{p.notSuitable ? "—" : short(p.current?.next_due ?? null)}</td>
                    <td className="px-3 py-2 text-xs text-charcoal/80">
                      {p.overseasByTeachingCouncil ? "Teaching Council" : p.workerType === "non_core" ? "Not required" : p.overseas ? (p.overseas.outcome === "conviction_found" ? "Conviction found: review" : `Considered ${short(p.overseas.completed_on)}`) : "Not yet considered"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {former.length > 0 && (
        <section aria-label="Former staff records" className="rounded-2xl border border-charcoal/10 bg-white px-5 py-4 text-sm" data-safety-former>
          <h2 className="text-base font-semibold text-charcoal">Former staff: records due for secure destruction</h2>
          <p className="mt-1 text-charcoal/75">
            The Ministry of Education says safety check records are kept while a person is employed or engaged, then securely destroyed. Nothing is deleted automatically; destruction will be confirmed one person at a time.
          </p>
          <ul className="mt-2 list-disc pl-5">
            {former.map((f) => (
              <li key={f.staffId}>
                {f.name}: left {short(f.endDate)} · {f.checks} {f.checks === 1 ? "record" : "records"}, {f.uploads} {f.uploads === 1 ? "upload" : "uploads"}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
