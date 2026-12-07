import { isIsoDate } from "./dates";
import type { ActionPriority } from "@/lib/supabase/database.types";

export const TASK_PRIORITIES: ActionPriority[] = ["low", "medium", "high", "critical"];

export type TaskInput = {
  description: string;
  owner: string;
  dueDate: string | null;
  priority: ActionPriority;
};

export type TaskFieldErrors = Partial<Record<keyof TaskInput | "criterion", string>>;

export const TASK_LIMITS = { description: 1000, owner: 120 };

/** Shared by the form (as you type) and the server action (before saving). */
export function validateTask(input: TaskInput, options?: { criterionId?: string | null; requireCriterion?: boolean }): TaskFieldErrors {
  const errors: TaskFieldErrors = {};
  const description = input.description?.trim() ?? "";
  const owner = input.owner?.trim() ?? "";

  if (options?.requireCriterion && !options.criterionId) errors.criterion = "Choose the ERO criterion this follow-up belongs to.";
  if (!description) errors.description = "Say what needs doing.";
  else if (description.length > TASK_LIMITS.description) errors.description = `Keep this under ${TASK_LIMITS.description} characters.`;
  if (!owner) errors.owner = "Add who is responsible.";
  else if (owner.length > TASK_LIMITS.owner) errors.owner = `Keep this under ${TASK_LIMITS.owner} characters.`;
  if (input.dueDate && !isIsoDate(input.dueDate)) errors.dueDate = "Enter a valid date.";
  if (!TASK_PRIORITIES.includes(input.priority)) errors.priority = "Choose a priority.";
  return errors;
}
