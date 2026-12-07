import Link from "next/link";
import { cn } from "@/lib/utils";
import type { PostingProgress as Progress } from "@/lib/data/marketing";

function Dots({ done, goal, label }: { done: number; goal: number; label: string }) {
  const shown = Math.min(goal, 12);
  return (
    <span className="flex items-center gap-1" role="img" aria-label={label}>
      {Array.from({ length: shown }, (_, i) => (
        <span key={i} className={cn("h-2.5 w-2.5 rounded-full", i < done ? "bg-lilac-600" : "border border-charcoal/25 bg-white")} />
      ))}
      {goal > shown && <span className="ml-1 text-xs text-charcoal/70">+{goal - shown}</span>}
    </span>
  );
}

/** A compact posting goal: confirmed posts this month (and week, if
 * tracked) against the goal set in Marketing settings. */
export function PostingProgress({ progress }: { progress: Progress }) {
  const { monthlyGoal, publishedThisMonth, scheduledThisMonth, weeklyGoal, publishedThisWeek } = progress;
  const met = publishedThisMonth >= monthlyGoal;
  return (
    <section aria-label="Posting goal" className="flex shrink-0 flex-col gap-2 rounded-2xl border border-charcoal/10 bg-white px-5 py-4 lg:w-[20rem]">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-charcoal">This month</p>
        <Link href="/marketing/settings#goal" className="text-sm font-medium text-lilac-700 underline-offset-4 hover:underline">
          Goal
        </Link>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Dots done={publishedThisMonth} goal={monthlyGoal} label={`${publishedThisMonth} of ${monthlyGoal} posts published this month`} />
        <span className="text-sm text-charcoal">
          {publishedThisMonth} of {monthlyGoal} published{met ? " — goal met" : ""}
        </span>
      </div>
      {(scheduledThisMonth > 0 || weeklyGoal) && (
        <p className="text-sm text-charcoal/70">
          {scheduledThisMonth > 0 && `${scheduledThisMonth} more scheduled this month`}
          {scheduledThisMonth > 0 && weeklyGoal ? " · " : ""}
          {weeklyGoal ? `This week ${publishedThisWeek} of ${weeklyGoal}` : ""}
        </p>
      )}
    </section>
  );
}
