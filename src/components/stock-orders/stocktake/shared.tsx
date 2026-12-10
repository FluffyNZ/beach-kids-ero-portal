import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";
import { StockNav } from "../stock-nav";

/** "Wed 9 Dec 2026, 2:15 pm" in NZ time. */
export function nzDateTime(ts: string): string {
  return new Intl.DateTimeFormat("en-NZ", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Pacific/Auckland" })
    .format(new Date(ts))
    .replace(/,(?=[^,]*$)/, " ·");
}

/** "9 December 2026" in NZ time. */
export function nzDate(ts: string): string {
  return new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "long", year: "numeric", timeZone: "Pacific/Auckland" }).format(new Date(ts));
}

export function StocktakeFrame({ description, actions, children }: { description?: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <PageHeader title="Stock Orders" description={description} actions={actions} />
      <StockNav />
      {children}
    </div>
  );
}

/** Shown until migration 0085 has been run. */
export function StocktakeSetupNeeded() {
  return (
    <StocktakeFrame>
      <div role="alert" className="card px-5 py-4 text-sm text-charcoal">
        <p className="font-medium">Stocktake needs a database update before it can be used.</p>
        <p className="mt-1 text-charcoal/70">Run migration 0085 (supabase/migrations/0085_stocktake.sql) in the Supabase SQL editor, then refresh this page.</p>
      </div>
    </StocktakeFrame>
  );
}

export function Notice({ tone = "neutral", children, onDismiss }: { tone?: "neutral" | "error" | "ok" | "attention"; children: React.ReactNode; onDismiss?: () => void }) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      data-notice={tone}
      className={cn(
        "flex items-start justify-between gap-3 rounded-xl px-4 py-3 text-sm text-charcoal",
        tone === "error" ? "bg-status-actionBg" : tone === "ok" ? "bg-status-readyBg" : tone === "attention" ? "bg-status-attentionBg" : "border border-lilac-200 bg-lilac-50"
      )}
    >
      <div className="min-w-0">{children}</div>
      {onDismiss && (
        <button type="button" className="shrink-0 text-charcoal/70 hover:text-charcoal" onClick={onDismiss}>
          Dismiss
        </button>
      )}
    </div>
  );
}

export function newRequestKey(): string {
  const c = (globalThis as any).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (ch) => (Number(ch) ^ (Math.random() * 16) >> (Number(ch) / 4)).toString(16));
}
