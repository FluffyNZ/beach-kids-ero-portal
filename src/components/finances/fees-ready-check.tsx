import Link from "next/link";
import type { ReadyLine } from "@/lib/fees/ready-check";

const MAX_ITEMS = 6;

/** Finance → Fees: the "before the drafts" check (fees from bookings, F3). */
export function FeesReadyCheck({ lines, weekLabel }: { lines: ReadyLine[]; weekLabel: string }) {
  const toFix = lines.filter((l) => l.state === "look" || l.state === "failed").length;
  return (
    <section aria-label="Before the drafts" className="rounded-2xl border border-charcoal/10 bg-white" data-ready-check data-ready-count={toFix}>
      <div className="border-b border-charcoal/10 px-5 py-3">
        <h2 className="text-base font-semibold text-charcoal">Before the drafts</h2>
        <p className="text-sm text-charcoal/70">
          {toFix === 0 ? `Ready: nothing to fix before the drafts for ${weekLabel}.` : `${toFix} ${toFix === 1 ? "thing" : "things"} to look at before the drafts for ${weekLabel}.`} Nothing here stops or sends anything.
        </p>
      </div>
      <ul className="divide-y divide-charcoal/10">
        {lines.map((l) => (
          <li key={l.key} className="flex gap-3 px-5 py-3" data-ready-line={l.key} data-ready-state={l.state}>
            <span
              aria-hidden="true"
              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                l.state === "ok" ? "bg-status-readyBg text-status-ready" : l.state === "info" ? "bg-lilac-50 text-lilac-700" : l.state === "failed" ? "bg-status-actionBg text-status-action" : "bg-status-attentionBg text-charcoal"
              }`}
            >
              {l.state === "ok" ? "✓" : l.state === "info" ? "i" : "!"}
            </span>
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium text-charcoal">
                <span className="sr-only">{l.state === "ok" ? "Done: " : l.state === "info" ? "For information: " : l.state === "failed" ? "Couldn't check: " : "To look at: "}</span>
                {l.label}
              </p>
              <p className="text-charcoal/75">{l.summary}</p>
              {l.items.length > 0 && (
                <ul className="mt-1 list-disc pl-5 text-charcoal/80">
                  {l.items.slice(0, MAX_ITEMS).map((it) => (
                    <li key={it}>{it}</li>
                  ))}
                  {l.items.length > MAX_ITEMS && <li className="list-none text-charcoal/60">and {l.items.length - MAX_ITEMS} more</li>}
                </ul>
              )}
              {l.state !== "ok" && (
                <Link href={l.href} className="mt-1 inline-block font-medium text-lilac-700 underline-offset-4 hover:underline">
                  {l.linkLabel}
                </Link>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
