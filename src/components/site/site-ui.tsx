// Small presentational pieces shared by the public homepage. They copy the
// look of the staff app (room badges, status pills, panels) so the public
// previews read as the same product, without importing any app code that
// touches data.
import { cn } from "@/lib/utils";

export type Tone = "ready" | "attention" | "action" | "neutral" | "lilac";

const PILL_BG: Record<Tone, string> = {
  ready: "bg-status-readyBg",
  attention: "bg-status-attentionBg",
  action: "bg-status-actionBg",
  neutral: "bg-charcoal/[0.06]",
  lilac: "bg-lilac-100",
};
const PILL_DOT: Record<Tone, string> = {
  ready: "bg-status-ready",
  attention: "bg-status-attention",
  action: "bg-status-action",
  neutral: "bg-charcoal/40",
  lilac: "bg-lilac-600",
};

export function Pill({ tone = "neutral", children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium text-charcoal", PILL_BG[tone], className)}>
      <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", PILL_DOT[tone])} />
      {children}
    </span>
  );
}

export function Tag({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={cn("whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs text-charcoal", PILL_BG[tone])}>{children}</span>;
}

export function RoomBadge({ name, small }: { name: string; small?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-lilac-100 font-semibold text-lilac-700",
        small ? "h-7 w-7 text-[0.65rem]" : "h-9 w-9 text-xs"
      )}
    >
      {name.slice(0, 2)}
    </span>
  );
}

export function Panel({ title, aside, children, className }: { title?: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("overflow-hidden rounded-2xl border border-charcoal/10 bg-white", className)}>
      {title && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-charcoal/10 px-4 py-2.5">
          <h4 className="text-sm font-semibold text-charcoal">{title}</h4>
          {aside}
        </header>
      )}
      {children}
    </section>
  );
}

export function Eyebrow({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn("text-sm font-medium text-lilac-700", className)}>{children}</p>;
}

export function InDevelopment({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-lilac-600/30 bg-white px-2.5 py-1 text-xs font-semibold text-lilac-700", className)}>
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-lilac-400" />
      In development
    </span>
  );
}

export function EarlydeskMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 360" aria-hidden="true" className={className}>
      <g fill="#A393CB" transform="translate(25 79)">
        <rect x="0" y="0" width="90" height="202" rx="40" />
        <rect x="110" y="9" width="200" height="79" rx="32" />
        <rect x="110" y="116" width="149" height="74" rx="31" />
      </g>
    </svg>
  );
}

export const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 focus-visible:ring-offset-2";

/** A segmented row of buttons that behave as toggles (aria-pressed). */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: { id: T; label: React.ReactNode }[];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("flex flex-wrap gap-1.5", className)}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "min-h-[40px] rounded-lg border px-3 text-sm font-medium transition-colors",
            focusRing,
            value === o.id ? "border-charcoal bg-charcoal text-white" : "border-charcoal/15 bg-white text-charcoal hover:bg-lilac-50"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
