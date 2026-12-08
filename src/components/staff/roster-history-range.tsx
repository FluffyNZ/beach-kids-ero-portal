"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { HistoryRangeKey } from "@/lib/roster-history";

/** Last 4 weeks / This month / Custom range for the Roster history tab. The
 * choice lives in the URL, so a refresh or a shared link shows the same dates. */
export function RosterHistoryRange({
  staffId,
  active,
  from,
  to,
  roomId,
  weekView = false,
}: {
  staffId: string;
  active: HistoryRangeKey;
  /** Opened from a roster name link: one roster week, not a typed range. */
  weekView?: boolean;
  from: string;
  to: string;
  roomId: string | null;
}) {
  const router = useRouter();
  const [showCustom, setShowCustom] = useState(active === "custom" && !weekView);
  const [customFrom, setCustomFrom] = useState(from);
  const [customTo, setCustomTo] = useState(to);
  const [error, setError] = useState<string | null>(null);

  const go = (params: Record<string, string>) => {
    const q = new URLSearchParams({ tab: "roster", ...params });
    if (roomId) q.set("room", roomId);
    router.push(`/staff/${staffId}?${q.toString()}`);
  };

  const option = (key: HistoryRangeKey, label: string, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active === key && (key !== "custom" || showCustom)}
      className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal ${
        active === key ? "bg-charcoal text-white" : "text-charcoal/70 hover:bg-charcoal/5 hover:text-charcoal"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label="Dates to show" className="inline-flex flex-wrap gap-1 rounded-xl border border-charcoal/10 bg-white p-1">
        {option("4w", "Last 4 weeks", () => go({ rh: "4w" }))}
        {option("month", "This month", () => go({ rh: "month" }))}
        {option("custom", weekView && !showCustom ? "One roster week" : "Custom range", () => setShowCustom(true))}
      </div>
      {showCustom && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!customFrom || !customTo) {
              setError("Choose a start and an end date.");
              return;
            }
            if (customTo < customFrom) {
              setError("The end date is before the start date.");
              return;
            }
            setError(null);
            go({ rh: "custom", from: customFrom, to: customTo });
          }}
        >
          <label className="flex flex-col text-xs text-charcoal/70">
            From
            <input id="history_from" type="date" className="input mt-1 w-auto py-1.5" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
          </label>
          <label className="flex flex-col text-xs text-charcoal/70">
            To
            <input id="history_to" type="date" className="input mt-1 w-auto py-1.5" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
          </label>
          <button type="submit" className="btn-secondary py-1.5">
            Show
          </button>
          {error && <p className="w-full text-sm text-status-action">{error}</p>}
        </form>
      )}
    </div>
  );
}
