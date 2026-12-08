import Link from "next/link";
import { cn } from "@/lib/utils";
import { ChevronRightIcon } from "@/components/icons";
import { DAY_STATE_LABEL, RISK_LABEL, type DayState, type RiskLevel } from "@/lib/health-safety/dates";

const DAY_TONE: Record<DayState, string> = {
  not_recorded: "bg-charcoal/[0.06]",
  saved: "bg-status-attentionBg",
  signed_off: "bg-status-readyBg",
  closed: "bg-charcoal/[0.04]",
  not_due: "bg-charcoal/[0.04]",
};
const DAY_DOT: Record<DayState, string> = {
  not_recorded: "bg-charcoal/40",
  saved: "bg-status-attention",
  signed_off: "bg-status-ready",
  closed: "bg-charcoal/25",
  not_due: "bg-charcoal/25",
};

/** A short label for a day's check: Not recorded / Saved · not signed off / Signed off. */
export function DayStatePill({ state, className }: { state: DayState; className?: string }) {
  return (
    <span
      data-day-state={state}
      className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium text-charcoal", DAY_TONE[state], className)}
    >
      <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DAY_DOT[state])} />
      {DAY_STATE_LABEL[state]}
    </span>
  );
}

const RISK_TONE: Record<RiskLevel, string> = {
  high: "bg-status-actionBg",
  medium: "bg-status-attentionBg",
  low: "bg-charcoal/[0.06]",
};

export function RiskTag({ risk }: { risk: RiskLevel }) {
  return <span className={cn("whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs text-charcoal", RISK_TONE[risk])}>{RISK_LABEL[risk]}</span>;
}

export function Tag({ tone = "neutral", children }: { tone?: "neutral" | "ready" | "attention" | "action" | "lilac"; children: React.ReactNode }) {
  const bg = {
    neutral: "bg-charcoal/[0.06]",
    ready: "bg-status-readyBg",
    attention: "bg-status-attentionBg",
    action: "bg-status-actionBg",
    lilac: "bg-lilac-100",
  }[tone];
  return <span className={cn("whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs text-charcoal", bg)}>{children}</span>;
}

/** The two-letter room badge used across the hazard pages. */
export function RoomBadge({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-lilac-100 text-xs font-semibold text-lilac-700", className)}
    >
      {name.slice(0, 2).toUpperCase()}
    </span>
  );
}

export function SectionHeading({ id, children, aside }: { id: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 id={id} className="text-base font-semibold text-charcoal">
        {children}
      </h2>
      {aside}
    </div>
  );
}

export function Breadcrumb({ items }: { items: Array<{ href?: string; label: string }> }) {
  return (
    <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-charcoal/60">
      {items.map((item, i) => (
        <span key={i} className="flex items-center gap-1.5">
          {i > 0 && <ChevronRightIcon className="h-3.5 w-3.5" />}
          {item.href ? (
            <Link href={item.href} className="hover:text-charcoal hover:underline">
              {item.label}
            </Link>
          ) : (
            <span className="font-medium text-charcoal">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

export function SetupNote({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl bg-lilac-50 px-3.5 py-2.5 text-sm text-charcoal">{children}</p>;
}
