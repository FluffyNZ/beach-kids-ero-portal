import Link from "next/link";
import { Panel } from "@/components/ui/panel";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusPill } from "@/components/ui/status-pill";
import { formatShortDate } from "@/lib/utils";
import type { HomeTasks } from "@/lib/data/home-desk";

/** The open tasks, overdue and due today first, then soonest due. The
 * whole list, and adding one, are a click away. */
export function TasksCard({ tasks }: { tasks: HomeTasks }) {
  const more = tasks.total - tasks.items.length;
  return (
    <Panel
      id="home-tasks"
      title="Tasks"
      count={tasks.failed ? undefined : tasks.total}
      description="Open tasks, soonest first"
      action={{ label: "Add a task", href: "/tasks?add=1" }}
    >
      {tasks.failed ? (
        <p role="alert" data-tasks-failed className="border-t border-charcoal/10 bg-status-actionBg px-5 py-3 text-sm text-charcoal">
          Tasks couldn&apos;t be loaded. Refresh the page to try again.
        </p>
      ) : tasks.items.length === 0 ? (
        <EmptyState tone="positive" title="No open tasks" className="border-t border-charcoal/10" />
      ) : (
        <ul className="divide-y divide-charcoal/10 border-t border-charcoal/10">
          {tasks.items.map((t) => (
            <li key={t.id} data-home-task>
              <Link
                href={`/tasks?open=${t.id}`}
                className="flex flex-col gap-1 px-5 py-3 hover:bg-lilac-50 focus-visible:bg-lilac-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lilac-700"
              >
                <span className="text-sm font-medium text-charcoal">{t.title}</span>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-charcoal/70">
                  {t.who && <span>{t.who}</span>}
                  {t.due ? (
                    <StatusPill tone={t.overdue ? "action" : t.dueToday ? "attention" : "neutral"}>
                      {t.overdue ? `Overdue · was due ${formatShortDate(t.due)}` : t.dueToday ? "Due today" : `Due ${formatShortDate(t.due)}`}
                    </StatusPill>
                  ) : (
                    <span>No due date</span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!tasks.failed && (
        <p className="border-t border-charcoal/10 px-5 py-3 text-sm">
          <Link href="/tasks" className="rounded font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700">
            {more > 0 ? `All tasks (${more} more)` : "All tasks"}
          </Link>
        </p>
      )}
    </Panel>
  );
}
