import { cn } from "@/lib/utils";
import { ACTION_PRIORITY_LABEL } from "@/lib/constants";
import { dueLabel, isOverdueTask } from "@/lib/tasks/order";
import { taskDate } from "@/lib/tasks/dates";
import type { TaskRow } from "@/lib/tasks/types";

/** Due date in words, red when an open task is overdue. */
export function TaskDue({ task, todayNz, className }: { task: TaskRow; todayNz: string; className?: string }) {
  if (task.status === "completed") {
    return (
      <span className={cn("text-charcoal/70", className)}>
        {task.completionDate ? `Completed ${taskDate(task.completionDate, todayNz)}` : "Completed"}
      </span>
    );
  }
  const overdue = isOverdueTask(task, todayNz);
  const dueToday = task.dueDate === todayNz;
  return (
    <span
      className={cn(
        overdue ? "font-semibold text-status-action" : dueToday ? "font-semibold text-charcoal" : task.dueDate ? "text-charcoal/80" : "text-charcoal/50",
        className
      )}
    >
      {dueLabel(task.dueDate, todayNz)}
    </span>
  );
}

/** Only high and critical priorities are called out in the list; the detail panel shows every level. */
export function PriorityTag({ priority, always = false }: { priority: TaskRow["priority"]; always?: boolean }) {
  if (!always && priority !== "high" && priority !== "critical") return null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium text-charcoal",
        priority === "critical" ? "bg-status-actionBg" : priority === "high" ? "bg-status-attentionBg" : "bg-charcoal/[0.06]"
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          priority === "critical" ? "bg-status-action" : priority === "high" ? "bg-status-attention" : "bg-charcoal/40"
        )}
      />
      {ACTION_PRIORITY_LABEL[priority]} priority
    </span>
  );
}

/** "ERO follow-up · C1" for follow-ups; the category and the room or area (if set) for other tasks. */
export function SourceTag({ task }: { task: TaskRow }) {
  if (!task.criterion) {
    const place = task.roomName ?? (task.area?.trim() || null);
    if (!place && !task.category) return null;
    return (
      <>
        {task.category && (
          <span className="inline-flex max-w-full items-center rounded-md bg-lilac-50 px-1.5 py-0.5 text-xs font-medium text-lilac-700" data-task-category>
            {task.category}
          </span>
        )}
        {place && <span className="inline-flex max-w-full items-center rounded-md bg-charcoal/[0.05] px-1.5 py-0.5 text-xs font-medium text-charcoal/80">{place}</span>}
      </>
    );
  }
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-lilac-50 px-1.5 py-0.5 text-xs font-medium text-lilac-700">
      <span className="whitespace-nowrap">ERO {task.criterion?.code ?? "criterion"}</span>
      {task.criterion?.title && <span className="truncate font-normal text-charcoal/70">{task.criterion.title}</span>}
    </span>
  );
}
