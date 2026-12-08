import type { EvidenceGuidance } from "@/lib/evidence-guidance";

/** Curated "what to collect" advice, folded away by default so the
 * requirement and the working areas stay in view. It's a starting point
 * for gathering evidence — never evidence itself. */
export function EvidenceGuidancePanel({ guidance }: { guidance: EvidenceGuidance }) {
  return (
    <details className="group rounded-xl border border-lilac-200 bg-lilac-50/60">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-charcoal [&::-webkit-details-marker]:hidden">
        <span>
          What to collect for this criterion
          {guidance.requiredByC14 && <span className="ml-2 rounded-md bg-status-attentionBg px-1.5 py-0.5 text-xs font-medium">Named explicitly in C14</span>}
        </span>
        <span className="text-lilac-700 group-open:hidden">Show</span>
        <span className="hidden text-lilac-700 group-open:inline">Hide</span>
      </summary>
      <div className="border-t border-lilac-200 px-4 pb-4 pt-3">
        <ul className="flex flex-col gap-2 text-sm leading-relaxed text-charcoal">
          {guidance.whatToCollect.map((item, i) => (
            <li key={i} className="flex gap-2.5">
              <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-lilac-600" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 rounded-lg bg-white px-3 py-2.5 text-sm text-charcoal">
          <span className="font-medium">Where it likely lives: </span>
          {guidance.whereItLives}
        </p>
        <p className="mt-2 text-xs text-charcoal/60">
          A starting point for what to gather — not evidence itself. Attach the real document, photo or record below
          once you have it.
        </p>
      </div>
    </details>
  );
}
