import { cn } from "@/lib/utils";
import { fridayOf, isIsoDate, shortDay, weekStartOf } from "@/lib/health-safety/dates";

/** Says plainly which Monday–Friday week a chart or import is for, and
 * whether that's this week or an earlier one, so a historical check is
 * never mistaken for today's. Dates are the centre's (Pacific/Auckland). */
export function WeekBeingViewed({ date, today, className }: { date: string; today: string; className?: string }) {
  if (!isIsoDate(date)) return null;
  const weekStart = weekStartOf(date);
  const thisWeek = weekStartOf(today);
  const kind = weekStart === thisWeek ? "this" : weekStart < thisWeek ? "past" : "future";
  return (
    <p data-week-kind={kind} className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-charcoal", className)}>
      <span
        className={cn(
          "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold",
          kind === "this" ? "bg-status-readyBg" : kind === "past" ? "bg-lilac-100" : "bg-status-attentionBg"
        )}
      >
        {kind === "this" ? "This week" : kind === "past" ? "Past week" : "Future week"}
      </span>
      <span>
        Week of {shortDay(weekStart, today)} – {shortDay(fridayOf(weekStart), today)}
      </span>
      {kind !== "this" && <span className="text-charcoal/70">· not today&apos;s check</span>}
    </p>
  );
}
