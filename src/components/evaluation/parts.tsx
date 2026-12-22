// Shared pieces for internal evaluation screens. Server-safe.
import Link from "next/link";
import { cn } from "@/lib/utils";
import { CheckCircleIcon, InfoIcon, LockIcon } from "@/components/icons";
import { IE_STAGES, LOAD_FAILED, SETUP_MESSAGE, stageChip, stageIndex } from "@/lib/evaluation/constants";
import type { IeEvaluation } from "@/lib/evaluation/types";

export const ieCard = "rounded-[1.25rem] border border-charcoal/10 bg-white";
export const ieLink = "font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 rounded";

export function StatusChip({ stage, status }: { stage: string; status: string }) {
  const tone = status === "draft" ? "bg-charcoal/[0.06] text-charcoal" : status === "open" ? "bg-lilac-100 text-lilac-700" : "bg-status-readyBg text-[#2F6B4A]";
  return (
    <span className={cn("inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold", tone)} data-ie-status>
      {stageChip(stage, status)}
    </span>
  );
}

/** The five steps. Finished steps are ticked and the current one is lilac.
 * Purely a picture of where we are: looking at a step never moves it. */
export function StepRail({ stage, status }: { stage: string; status: string }) {
  const cur = status === "completed" ? IE_STAGES.length : stageIndex(stage);
  return (
    <ol className="grid grid-cols-1 gap-2 sm:grid-cols-5" aria-label="Evaluation steps" data-ie-steps>
      {IE_STAGES.map((s, i) => {
        const done = i < cur;
        const current = i === cur;
        return (
          <li
            key={s.key}
            aria-current={current ? "step" : undefined}
            className={cn(
              "flex min-h-[48px] items-center gap-2 rounded-xl border px-3 py-2 text-sm",
              current ? "border-lilac-400 bg-lilac-100 font-semibold text-lilac-700" : done ? "border-charcoal/10 bg-white text-charcoal" : "border-dashed border-charcoal/15 bg-white text-charcoal/70"
            )}
            data-ie-step={s.key}
            data-state={current ? "current" : done ? "done" : "todo"}
          >
            {done ? <CheckCircleIcon className="h-4 w-4 shrink-0 text-[#2F6B4A]" aria-hidden="true" /> : <span aria-hidden="true" className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold", current ? "bg-lilac-700 text-white" : "bg-charcoal/[0.06] text-charcoal/70")}>{i + 1}</span>}
            <span>{s.label}</span>
            <span className="sr-only">{done ? " (done)" : current ? " (current step)" : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function FocusCard({ e, extra }: { e: IeEvaluation; extra?: React.ReactNode }) {
  return (
    <section aria-labelledby="ie-focus-title" className={cn(ieCard, "p-5 sm:p-6")} data-ie-focus>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-charcoal/60">Our focus{e.plan_year ? ` · ${e.plan_year}` : ""}</p>
          <h2 id="ie-focus-title" className="mt-1 text-xl font-bold tracking-tight text-charcoal sm:text-2xl">{e.theme_title}</h2>
        </div>
        <StatusChip stage={e.stage} status={e.status} />
      </div>
      <p className="mt-3 text-base text-charcoal" data-ie-question>{e.short_question}</p>
      {extra}
      <div className="mt-4">
        <StepRail stage={e.stage} status={e.status} />
      </div>
    </section>
  );
}

export function Notice({ tone = "info", children, className }: { tone?: "info" | "lock" | "warn"; children: React.ReactNode; className?: string }) {
  const Icon = tone === "lock" ? LockIcon : InfoIcon;
  return (
    <p role={tone === "warn" ? "alert" : "status"} className={cn("flex items-start gap-2 rounded-xl px-4 py-3 text-sm text-charcoal", tone === "warn" ? "bg-status-attentionBg" : "bg-lilac-50", className)}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-lilac-700" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

export function SetupState() {
  return (
    <div className={cn(ieCard, "p-5")} data-ie-setup>
      <p className="font-semibold text-charcoal">Not set up yet</p>
      <p className="mt-1 text-sm text-charcoal/75">{SETUP_MESSAGE}</p>
    </div>
  );
}

export function FailedState() {
  return (
    <div className={cn(ieCard, "p-5")} data-ie-failed role="alert">
      <p className="font-semibold text-charcoal">Couldn&apos;t load</p>
      <p className="mt-1 text-sm text-charcoal/75">{LOAD_FAILED}</p>
    </div>
  );
}

export function SectionTitle({ id, children, action }: { id?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id={id} className="text-lg font-semibold text-charcoal">{children}</h2>
      {action}
    </div>
  );
}

export function Tabs({ base, current, tabs }: { base: string; current: string; tabs: Array<{ key: string; label: string; count?: number }> }) {
  return (
    <nav aria-label="Evaluation sections" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" data-ie-tabs>
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={`${base}${base.includes("?") ? "&" : "?"}tab=${t.key}`}
          aria-current={current === t.key ? "page" : undefined}
          className={cn(
            "inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40",
            current === t.key ? "border-charcoal bg-charcoal text-white" : "border-charcoal/15 bg-white text-charcoal hover:bg-charcoal/[0.04]"
          )}
          data-ie-tab={t.key}
        >
          {t.label}
          {typeof t.count === "number" && <span className={cn("text-xs", current === t.key ? "text-white/80" : "text-charcoal/70")}>{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

export function Field({ label, children, hint, htmlFor }: { label: string; children: React.ReactNode; hint?: string; htmlFor?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-sm font-medium text-charcoal">{label}</label>
      {hint && <p className="text-xs text-charcoal/70">{hint}</p>}
      {children}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed border-charcoal/15 px-4 py-5 text-sm text-charcoal/70">{children}</p>;
}
