import type { ActionPriority, ActionStatusValue } from "@/lib/supabase/database.types";
import type { TaskCategory } from "@/lib/tasks/organise";

/**
 * A task as Earlydesk shows it. Every task is a row in the `actions` table,
 * so the Tasks page and the criterion page read exactly the same record and
 * always agree. Most are follow-ups raised against an ERO criterion; quick
 * tasks (migration 0086) are captured from the Inbox box and have no
 * criterion.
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
  /** Migration 0086 — quick tasks and the Inbox. All optional/empty for ERO follow-ups. */
  inInbox: boolean;
  /** "quick" when captured from the "What needs doing?" box. */
  source: "quick" | null;
  notes: string | null;
  assignedStaffId: string | null;
  roomId: string | null;
  roomName: string | null;
  area: string | null;
  /** Migration 0097 — one of TASK_CATEGORIES, or null. */
  category: TaskCategory | null;
  photos: TaskPhoto[];
};

/** A photo on a task. Links go through Earlydesk, which checks the reader can see the task. */
export type TaskPhoto = {
  id: string;
  url: string;
  thumbUrl: string;
  capturedAt: string | null;
  createdAt: string;
};

/** Choices when organising a task. */
export type TaskOrganiseOptions = {
  staff: { id: string; name: string }[];
  rooms: { id: string; name: string }[];
  /** Everyone with an Earlydesk login can see every task (same as today). */
  viewerCount: number;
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
