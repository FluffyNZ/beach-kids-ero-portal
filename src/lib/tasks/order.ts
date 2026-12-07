import { daysBetween, taskDate } from "./dates";
import type { TaskRow } from "./types";

export type DueGroup = "overdue" | "upcoming" | "undated";

export const DUE_GROUP_LABEL: Record<DueGroup, string> = {
  overdue: "Overdue",
  upcoming: "Coming up",
  undated: "No due date",
};

export function isOpen(task: Pick<TaskRow, "status">): boolean {
  return task.status !== "completed";
}

export function dueGroup(task: Pick<TaskRow, "dueDate">, todayNz: string): DueGroup {
  if (!task.dueDate) return "undated";
  return task.dueDate < todayNz ? "overdue" : "upcoming";
}

export function isOverdueTask(task: Pick<TaskRow, "dueDate" | "status">, todayNz: string): boolean {
  return isOpen(task) && Boolean(task.dueDate) && task.dueDate! < todayNz;
}

const PRIORITY_RANK = { critical: 0, high: 1, medium: 2, low: 3 } as const;

/**
 * Open tasks: overdue first (most overdue at the top), then upcoming
 * (soonest first), then tasks with no due date (newest first) — so nothing
 * without a date drops out of sight. Priority breaks ties.
 */
export function groupOpenTasks(tasks: TaskRow[], todayNz: string): Array<{ group: DueGroup; tasks: TaskRow[] }> {
  const groups: Record<DueGroup, TaskRow[]> = { overdue: [], upcoming: [], undated: [] };
  tasks.filter(isOpen).forEach((t) => groups[dueGroup(t, todayNz)].push(t));
  const byPriority = (a: TaskRow, b: TaskRow) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  const byDue = (a: TaskRow, b: TaskRow) => (a.dueDate! < b.dueDate! ? -1 : a.dueDate! > b.dueDate! ? 1 : byPriority(a, b));
  groups.overdue.sort(byDue);
  groups.upcoming.sort(byDue);
  groups.undated.sort((a, b) => byPriority(a, b) || (a.createdAt < b.createdAt ? 1 : -1));
  return (["overdue", "upcoming", "undated"] as DueGroup[])
    .map((group) => ({ group, tasks: groups[group] }))
    .filter((g) => g.tasks.length > 0);
}

/** Completed tasks, most recently completed first. */
export function sortCompletedTasks(tasks: TaskRow[]): TaskRow[] {
  return tasks
    .filter((t) => !isOpen(t))
    .sort((a, b) => {
      const ac = a.completionDate ?? "";
      const bc = b.completionDate ?? "";
      if (ac !== bc) return ac < bc ? 1 : -1;
      return a.createdAt < b.createdAt ? 1 : -1;
    });
}

/** "Overdue by 3 days", "Due today", "Due tomorrow", "Due Fri 18 Dec". */
export function dueLabel(dueDate: string | null, todayNz: string): string {
  if (!dueDate) return "No due date";
  const days = daysBetween(todayNz, dueDate);
  if (days < -1) return `Overdue by ${-days} days`;
  if (days === -1) return "Overdue by 1 day";
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return `Due ${taskDate(dueDate, todayNz)}`;
}

/** The first line of the description, used as the task's title. */
export function taskTitle(description: string): string {
  const first = description.trim().split(/\r?\n/)[0]?.trim() ?? "";
  return first || "Untitled task";
}

/** Any text after the first line — shown in the detail panel only. */
export function taskDetails(description: string): string | null {
  const lines = description.trim().split(/\r?\n/);
  const rest = lines.slice(1).join("\n").trim();
  return rest || null;
}
