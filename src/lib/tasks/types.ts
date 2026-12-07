import type { ActionPriority, ActionStatusValue } from "@/lib/supabase/database.types";

/**
 * A task as Earlydesk shows it. Every task today is a row in the `actions`
 * table — a follow-up raised against an ERO criterion — so the Tasks page
 * and the criterion page read exactly the same record and always agree.
 * (There is no separate general-task table; criterion_id is required.)
 */
export type TaskRow = {
  id: string;
  /** The task text (actions.description). The first line doubles as the title. */
  description: string;
  /** actions.responsible_person, or null when nothing usable was recorded. */
  owner: string | null;
  /** NZ calendar date "YYYY-MM-DD", or null when no due date was set. */
  dueDate: string | null;
  priority: ActionPriority;
  status: ActionStatusValue;
  /** NZ calendar date the task was completed (actions.completion_date). */
  completionDate: string | null;
  createdAt: string;
  createdByName: string | null;
  /** From the activity log: who marked it complete most recently, if known. */
  completedByName: string | null;
  criterion: TaskCriterion | null;
};

export type TaskCriterion = {
  id: string;
  code: string;
  title: string;
  sectionCode: string;
  sectionName: string;
};

/** One choice in the "Which criterion is this for?" picker. */
export type CriterionOption = TaskCriterion;

export type TaskView = "open" | "completed";
