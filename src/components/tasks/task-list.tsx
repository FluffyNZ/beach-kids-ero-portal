"use client";

import { cn } from "@/lib/utils";
import { taskTitle } from "@/lib/tasks/order";
import { PriorityTag, SourceTag, TaskDue } from "./task-ui";
import type { TaskRow } from "@/lib/tasks/types";

/** One compact, tappable row. The whole row opens the task. */
export function TaskListRow({
  task,
  todayNz,
  onOpen,
  showSource = true,
}: {
  task: TaskRow;
  todayNz: string;
  onOpen: (id: string) => void;
  showSource?: boolean;
}) {
  const done = task.status === "completed";
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(task.id)}
        className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-lilac-50/60 focus-visible:bg-lilac-50 focus-visible:outline-none sm:px-5"
      >
        <span
          aria-hidden="true"
          className={cn(
            "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2",
            done ? "border-status-ready bg-status-ready text-white" : "border-charcoal/25"
          )}
        >
          {done && (
            <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M3.5 8.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <span
              className={cn(
                "line-clamp-2 break-words text-sm font-medium",
                done ? "text-charcoal/70" : "text-charcoal"
              )}
            >
              {taskTitle(task.description)}
            </span>
            <TaskDue task={task} todayNz={todayNz} className="shrink-0 text-sm sm:text-right" />
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-charcoal/70">
            {showSource && <SourceTag task={task} />}
            <span>{task.owner ?? (task.criterion ? "No owner recorded" : "Not assigned")}</span>
            {task.photos.length > 0 && <span>{task.photos.length === 1 ? "1 photo" : `${task.photos.length} photos`}</span>}
            {task.status === "in_progress" && <span className="font-medium text-charcoal">In progress</span>}
            {!done && <PriorityTag priority={task.priority} />}
          </span>
        </span>
      </button>
    </li>
  );
}
