"use client";

import { useMemo, useState } from "react";
import { WorkRow } from "@/components/growth/bits";
import { SearchIcon } from "@/components/icons";
import { WORK_TYPES, firstName } from "@/lib/growth/constants";
import type { EntryCard } from "@/lib/data/growth";

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** View all: search and filter by cycle, type and date. Newest first, stable. */
export function WorkList({
  cards,
  cycles,
  initialCycleId,
  initialType,
  hrefBase,
  viewerId,
  emptyText,
}: {
  cards: EntryCard[];
  cycles: Array<{ id: string; title: string; status: string }>;
  initialCycleId?: string | null;
  initialType?: string | null;
  /** Each row opens `${hrefBase}/${id}`. */
  hrefBase: string;
  viewerId: string;
  emptyText: string;
}) {
  const [q, setQ] = useState("");
  const [cycle, setCycle] = useState(initialCycleId && cycles.some((c) => c.id === initialCycleId) ? initialCycleId : "");
  const [type, setType] = useState(initialType ?? "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [archived, setArchived] = useState(false);
  const shown = useMemo(() => {
    const term = fold(q.trim());
    return cards.filter(
      (c) =>
        (!cycle || c.cycleId === cycle) &&
        (!type || c.workType === type) &&
        (!from || c.workDate >= from) &&
        (!to || c.workDate <= to) &&
        (archived ? c.archived : !c.archived) &&
        (!term || fold(`${c.title} ${c.typeLabel} ${c.authorName}`).includes(term)),
    );
  }, [cards, q, cycle, type, from, to, archived]);
  const anyArchived = cards.some((c) => c.archived);
  return (
    <div className="flex flex-col gap-4" data-work-list>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]">
        <label className="relative block">
          <span className="sr-only">Search work</span>
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-charcoal/45" />
          <input className="input min-h-[44px] pl-9" placeholder="Search titles and people" value={q} onChange={(e) => setQ(e.target.value)} data-work-search />
        </label>
        <label className="block">
          <span className="sr-only">Cycle</span>
          <select className="input min-h-[44px]" value={cycle} onChange={(e) => setCycle(e.target.value)} data-filter-cycle>
            <option value="">All cycles</option>
            {cycles.map((c) => (
              <option key={c.id} value={c.id}>{c.title}{c.status === "closed" ? " (closed)" : ""}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="sr-only">Type of work</span>
          <select className="input min-h-[44px]" value={type} onChange={(e) => setType(e.target.value)} data-filter-type>
            <option value="">All types</option>
            {WORK_TYPES.map((w) => (
              <option key={w.key} value={w.key}>{w.label}</option>
            ))}
            <option value="follow_up">Follow-up</option>
          </select>
        </label>
        <label className="block">
          <span className="sr-only">From</span>
          <input type="date" className="input min-h-[44px]" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" data-filter-from />
        </label>
        <label className="block">
          <span className="sr-only">To</span>
          <input type="date" className="input min-h-[44px]" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" data-filter-to />
        </label>
      </div>
      {anyArchived && (
        <label className="flex items-center gap-2 text-sm text-charcoal/75">
          <input type="checkbox" className="accent-lilac-700" checked={archived} onChange={(e) => setArchived(e.target.checked)} data-filter-archived />
          Show my archived work
        </label>
      )}
      <p className="text-sm text-charcoal/60" aria-live="polite">{shown.length === 1 ? "1 piece of work" : `${shown.length} pieces of work`}</p>
      {shown.length === 0 ? (
        <p className="rounded-2xl border border-charcoal/10 bg-white px-5 py-6 text-center text-sm text-charcoal/65" data-work-list-empty>{cards.length ? "Nothing matches. Try clearing a filter." : emptyText}</p>
      ) : (
        <ul className="divide-y divide-charcoal/10 rounded-[1.25rem] border border-charcoal/10 bg-white px-4 sm:px-6">
          {shown.map((c) => (
            <WorkRow
              key={c.id}
              row={{
                id: c.id,
                title: c.title,
                typeLabel: c.typeLabel,
                workType: c.workType,
                kind: c.kind,
                workDate: c.workDate,
                href: `${hrefBase}/${c.id}`,
                meta: [
                  c.authorId === viewerId ? "You" : firstName(c.authorName),
                  c.status === "draft" ? "Draft · only you" : c.audience !== "Only me" ? `Shared: ${c.audience}` : "",
                  ...(c.replies ? [`${c.replies} ${c.replies === 1 ? "reply" : "replies"}`] : []),
                  ...(c.unsharedChanges ? ["Changes not shared"] : []),
                ],
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
