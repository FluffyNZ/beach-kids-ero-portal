import { cn } from "@/lib/utils";
import { AVAILABILITY_WEEKDAYS, isFortnightly, patternDay, patternLabel, patternWeekFor, type WeekNo } from "@/lib/staff-availability";
import type { StaffAvailability } from "@/lib/types";

const shortDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
};

/** Read-only regular availability: one column for "every week", or Week 1
 * and Week 2 side by side for a fortnightly pattern, with which week
 * `today` falls in. */
export function AvailabilitySummary({ availability, today, className }: { availability: StaffAvailability | null; today?: string; className?: string }) {
  const fortnightly = isFortnightly(availability);
  const weeks: WeekNo[] = fortnightly ? [1, 2] : [1];
  const current = today ? patternWeekFor(availability, today) : null;
  return (
    <div className={className} data-availability-summary>
      {fortnightly && (
        <p className="px-5 pb-2 text-xs text-charcoal/70">
          Repeats every 2 weeks · Week 1 started {shortDate(availability!.week1_starts!)}
          {current ? ` · this week is Week ${current}` : ""}
        </p>
      )}
      <table className="w-full text-sm">
        {fortnightly && (
          <thead>
            <tr className="border-t border-charcoal/10 text-left text-xs text-charcoal/70">
              <th className="px-5 py-2 font-medium">Day</th>
              {weeks.map((w) => (
                <th key={w} className={cn("px-3 py-2 font-medium", current === w && "text-charcoal")}>
                  Week {w}
                  {current === w ? " (this week)" : ""}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody className="divide-y divide-charcoal/10 border-t border-charcoal/10">
          {AVAILABILITY_WEEKDAYS.map((d) => (
            <tr key={d.key}>
              <th scope="row" className="px-5 py-2.5 text-left font-medium text-charcoal">
                {d.label}
              </th>
              {weeks.map((w) => {
                const p = availability ? patternDay(availability, w, d.key) : ({ mode: "not_recorded" } as const);
                return (
                  <td key={w} className="px-3 py-2.5" data-cell={`w${w}_${d.key}`}>
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={cn(
                          "h-2 w-2 shrink-0 rounded-full",
                          p.mode === "times" ? "bg-status-ready" : p.mode === "open_close" ? "bg-lilac-600" : p.mode === "unavailable" ? "bg-charcoal/50" : "border border-charcoal/40"
                        )}
                      />
                      <span className={p.mode === "not_recorded" ? "text-charcoal/70" : "text-charcoal"}>{patternLabel(p)}</span>
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
