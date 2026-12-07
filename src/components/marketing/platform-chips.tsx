import { cn } from "@/lib/utils";
import type { MarketingPlatform } from "@/lib/types";

/** "Facebook · Instagram" as small text labels — words, not brand logos. */
export function PlatformChips({ platforms, className }: { platforms: MarketingPlatform[]; className?: string }) {
  const list = (["facebook", "instagram"] as const).filter((p) => platforms.includes(p));
  return (
    <span className={cn("inline-flex flex-wrap gap-1", className)}>
      {list.map((p) => (
        <span key={p} className="rounded-md border border-charcoal/10 px-1.5 py-0.5 text-xs text-charcoal/80">
          {p === "facebook" ? "Facebook" : "Instagram"}
        </span>
      ))}
    </span>
  );
}
