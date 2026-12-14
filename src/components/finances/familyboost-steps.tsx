import Link from "next/link";
import type { SeasonStep } from "@/lib/familyboost/season";
import { cn } from "@/lib/utils";

/** "This quarter's statements": the steps from the quarter ending to every
 * family having theirs, ticked off as they're done (stage 5d). */
export function FamilyBoostSteps({ title, steps }: { title: string; steps: SeasonStep[] }) {
  const next = steps.find((s) => !s.done);
  return (
    <section className="rounded-2xl border border-charcoal/10 bg-white p-4 sm:p-5" aria-labelledby="fb-steps-h" data-fb-steps>
      <h2 id="fb-steps-h" className="text-base font-semibold text-charcoal">
        {title}
      </h2>
      <ol className="mt-3 flex flex-col gap-2.5">
        {steps.map((s, i) => (
          <li key={s.key} className="flex items-start gap-3" data-fb-step={s.key} data-done={s.done ? "yes" : "no"}>
            <span
              aria-hidden="true"
              className={cn(
                "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                s.done ? "bg-status-readyBg text-status-ready" : s === next ? "bg-charcoal text-white" : "bg-sand-100 text-charcoal/60"
              )}
            >
              {s.done ? "✓" : i + 1}
            </span>
            <span className="min-w-0 flex-1 text-sm">
              <span className={cn("block font-medium", s.done ? "text-charcoal/60" : "text-charcoal")}>
                {s.title}
                <span className="sr-only">{s.done ? " (done)" : s === next ? " (next)" : ""}</span>
              </span>
              <span className="block text-charcoal/70">{s.detail}</span>
            </span>
            {s === next && (s.key === "invoices" || s.key === "before_earlydesk") && (
              <Link href={s.href} className="btn-secondary shrink-0 px-3 py-1.5 text-sm">
                {s.actionLabel}
              </Link>
            )}
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-charcoal/60">Earlydesk works the statements out from issued invoices and keeps this list up to date. Nothing is approved or emailed until you do it.</p>
    </section>
  );
}
