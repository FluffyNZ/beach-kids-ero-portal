import Link from "next/link";
import { Panel } from "@/components/ui/panel";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusPill, type PillTone } from "@/components/ui/status-pill";
import type { AttentionItem, AttentionUrgency } from "@/lib/data/home-dashboard";

const URGENCY_TONE: Record<AttentionUrgency, PillTone> = { high: "action", medium: "attention", low: "neutral" };
const URGENCY_WORD: Record<AttentionUrgency, string> = { high: "Urgent", medium: "Soon", low: "When you can" };

const VISIBLE = 6;

/** One line: what it is, its context and urgency, and one button to fix it. */
export function AttentionRow({ item, kind = "needs" }: { item: AttentionItem; kind?: "needs" | "eod" }) {
  const attr = kind === "needs" ? { "data-needs-item": item.id } : { "data-eod-item": item.id };
  return (
    <li {...attr} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="flex min-w-0 gap-3">
        <span
          aria-hidden="true"
          className={`mt-1 w-1 shrink-0 self-stretch rounded-full ${
            item.urgency === "high" ? "bg-status-action" : item.urgency === "medium" ? "bg-status-attention" : "bg-charcoal/15"
          }`}
        />
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-charcoal/65">{item.category}</p>
          <p className="mt-0.5 text-[0.9375rem] font-medium leading-snug text-charcoal">{item.title}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-charcoal/70">
            {item.context && <span>{item.context}</span>}
            <StatusPill tone={URGENCY_TONE[item.urgency]}>
              {item.when ? (
                <>
                  <span className="sr-only">{URGENCY_WORD[item.urgency]}: </span>
                  {item.when}
                </>
              ) : (
                URGENCY_WORD[item.urgency]
              )}
            </StatusPill>
          </div>
        </div>
      </div>
      <Link href={item.href} className="btn-secondary shrink-0 self-start px-3.5 py-2 text-sm sm:self-center">
        {item.actionLabel}
      </Link>
    </li>
  );
}

export function sentenceList(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** Needs you: a line for each thing that needs a decision or a fix, most
 * urgent first, each with one button to the place to fix it. Underneath,
 * the areas that were checked on this load and had nothing — and, said
 * separately, any that couldn't be checked, which are never counted as fine. */
export function AttentionList({ items, clear, failed }: { items: AttentionItem[]; clear: string[]; failed: string[] }) {
  const shown = items.slice(0, VISIBLE);
  const rest = items.slice(VISIBLE);

  return (
    <Panel
      id="needs-you"
      title="Needs you"
      count={items.length}
      description={items.length > 0 ? "Most urgent first." : undefined}
      className="scroll-mt-6"
    >
      {items.length === 0 ? (
        failed.length === 0 ? (
          <EmptyState tone="positive" title="Nothing needs you right now" className="border-t border-charcoal/10" />
        ) : (
          <EmptyState title="Nothing found in what could be checked" className="border-t border-charcoal/10" />
        )
      ) : (
        <>
          <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
            {shown.map((item) => (
              <AttentionRow key={item.id} item={item} />
            ))}
          </ul>
          {rest.length > 0 && (
            <details className="group border-t border-charcoal/10">
              <summary className="cursor-pointer list-none px-5 py-3 text-sm font-medium text-lilac-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lilac-700 [&::-webkit-details-marker]:hidden">
                <span className="group-open:hidden">View all {items.length} items</span>
                <span className="hidden group-open:inline">Show fewer</span>
              </summary>
              <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
                {rest.map((item) => (
                  <AttentionRow key={item.id} item={item} />
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      {failed.length > 0 && (
        <p role="alert" data-needs-failed className="border-t border-charcoal/10 bg-status-actionBg px-5 py-3 text-sm text-charcoal">
          Couldn&apos;t check {sentenceList(failed)}. Refresh the page to try again.
        </p>
      )}
      {clear.length > 0 && (
        <p data-needs-clear className="rounded-b-2xl border-t border-charcoal/10 px-5 py-3 text-sm text-charcoal/70">
          {items.length > 0 ? "Everything else is up to date: " : "Up to date: "}
          {sentenceList(clear)}.
        </p>
      )}
    </Panel>
  );
}
