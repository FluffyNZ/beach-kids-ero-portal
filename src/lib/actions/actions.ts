"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { nzTodayDateString } from "@/lib/utils";
import { validateTask, type TaskFieldErrors, type TaskInput } from "@/lib/tasks/validate";

// Tasks are rows in the existing `actions` table: follow-ups raised against
// an ERO criterion. These server actions are shared by the Tasks page and
// the criterion page, so both always change (and then show) the same row.
//
// Completing a task records the NZ date and an activity_log entry. It never
// touches criterion_assessments — whether a criterion is compliant is still
// decided on the criterion page.

export type TaskResult =
  | { success: true; id: string }
  | { success: false; error: string; fieldErrors?: TaskFieldErrors };

async function currentUserId(): Promise<string | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

/** Every page that shows tasks or counts open ones. */
function revalidateTasks(criterionCode: string | null) {
  revalidatePath("/actions");
  revalidatePath("/checklist");
  if (criterionCode) revalidatePath(`/checklist/${criterionCode}`);
  revalidatePath("/dashboard");
  revalidatePath("/audit-pack");
}

type FoundTask = { id: string; criterion_id: string | null; status: string; description: string; code: string | null };

/** The action plus its criterion code, or null if it no longer exists. */
async function findTask(actionId: string): Promise<FoundTask | null> {
  const supabase = createClient();
  const { data: action, error } = await supabase
    .from("actions")
    .select("id, criterion_id, status, description")
    .eq("id", actionId)
    .maybeSingle();
  if (error || !action) return null;
  // Quick tasks (0086) have no criterion.
  if (!(action as any).criterion_id) return { ...(action as any), criterion_id: null, code: null };
  const { data: criterion } = await supabase
    .from("ero_criteria")
    .select("code")
    .eq("id", (action as any).criterion_id)
    .maybeSingle();
  return { ...(action as any), code: (criterion as any)?.code ?? null };
}

const NOT_FOUND = {
  success: false as const,
  error: "This task no longer exists. It may have been removed on another device — refresh to see the current list.",
};

function cleanInput(input: TaskInput) {
  return {
    description: input.description.trim(),
    responsible_person: input.owner.trim(),
    due_date: input.dueDate || null,
    priority: input.priority,
  };
}

export async function createAction(criterionId: string, input: TaskInput): Promise<TaskResult> {
  const fieldErrors = validateTask(input, { criterionId, requireCriterion: true });
  if (Object.keys(fieldErrors).length > 0) return { success: false, error: "Check the highlighted fields.", fieldErrors };

  const supabase = createClient();
  const { data: criterion } = await supabase.from("ero_criteria").select("id, code").eq("id", criterionId).maybeSingle();
  if (!criterion) {
    return { success: false, error: "That criterion couldn't be found.", fieldErrors: { criterion: "Choose a criterion from the list." } };
  }

  const userId = await currentUserId();
  const { data, error } = await supabase
    .from("actions")
    .insert({ criterion_id: criterionId, ...cleanInput(input), created_by: userId } as any)
    .select("id")
    .single();
  if (error || !data) return { success: false, error: "The task couldn't be saved. Check your connection and try again." };

  await supabase.from("activity_log").insert({
    criterion_id: criterionId,
    entity_type: "action",
    entity_id: (data as any).id,
    event_type: "action_created",
    description: `Action created: "${input.description.trim()}"`,
    performed_by: userId,
  } as any);

  revalidateTasks((criterion as any).code);
  return { success: true, id: (data as any).id };
}

/** Edits the wording, owner, due date and priority. Status changes only through complete/reopen. */
export async function updateAction(actionId: string, input: TaskInput): Promise<TaskResult> {
  const fieldErrors = validateTask(input);
  if (Object.keys(fieldErrors).length > 0) return { success: false, error: "Check the highlighted fields.", fieldErrors };

  const task = await findTask(actionId);
  if (!task) return NOT_FOUND;

  const supabase = createClient();
  const { data, error } = await (supabase.from("actions") as any).update(cleanInput(input)).eq("id", actionId).select("id");
  if (error) return { success: false, error: "Your changes couldn't be saved. Check your connection and try again." };
  if (!data || data.length === 0) return NOT_FOUND;

  revalidateTasks(task.code);
  return { success: true, id: actionId };
}

export async function completeAction(actionId: string): Promise<TaskResult> {
  const task = await findTask(actionId);
  if (!task) return NOT_FOUND;
  // Already completed (e.g. on another device): keep the original completion
  // date and history rather than recording a second completion.
  if (task.status === "completed") {
    revalidateTasks(task.code);
    return { success: true, id: actionId };
  }

  const supabase = createClient();
  const userId = await currentUserId();
  const { data, error } = await (supabase.from("actions") as any)
    .update({ status: "completed", completion_date: nzTodayDateString() })
    .eq("id", actionId)
    .neq("status", "completed")
    .select("id");
  if (error) return { success: false, error: "The task couldn't be marked complete. Check your connection and try again." };

  if (data && data.length > 0) {
    await supabase.from("activity_log").insert({
      criterion_id: task.criterion_id,
      entity_type: "action",
      entity_id: actionId,
      event_type: "action_completed",
      description: "Action marked complete",
      performed_by: userId,
    } as any);
  }

  revalidateTasks(task.code);
  return { success: true, id: actionId };
}

/** Puts a completed task back on the open list. The earlier completion stays in the activity log. */
export async function reopenAction(actionId: string): Promise<TaskResult> {
  const task = await findTask(actionId);
  if (!task) return NOT_FOUND;
  if (task.status !== "completed") {
    revalidateTasks(task.code);
    return { success: true, id: actionId };
  }

  const supabase = createClient();
  const userId = await currentUserId();
  const { error } = await (supabase.from("actions") as any)
    .update({ status: "open", completion_date: null })
    .eq("id", actionId);
  if (error) return { success: false, error: "The task couldn't be reopened. Check your connection and try again." };

  await supabase.from("activity_log").insert({
    criterion_id: task.criterion_id,
    entity_type: "action",
    entity_id: actionId,
    event_type: "action_reopened",
    description: "Action reopened",
    performed_by: userId,
  } as any);

  revalidateTasks(task.code);
  return { success: true, id: actionId };
}

/** Removes an open task raised by mistake. Completed tasks are kept as a record. */
export async function deleteAction(actionId: string): Promise<TaskResult> {
  const task = await findTask(actionId);
  if (!task) return NOT_FOUND;
  if (task.status === "completed") {
    return { success: false, error: "Completed tasks are kept as a record. Reopen it first if it was completed by mistake." };
  }

  const supabase = createClient();
  const userId = await currentUserId();
  const { error } = await supabase.from("actions").delete().eq("id", actionId);
  if (error) return { success: false, error: "The task couldn't be removed. Check your connection and try again." };

  await supabase.from("activity_log").insert({
    criterion_id: task.criterion_id,
    entity_type: "action",
    entity_id: actionId,
    event_type: "action_deleted",
    description: `Action removed: "${task.description}"`,
    performed_by: userId,
  } as any);

  revalidateTasks(task.code);
  return { success: true, id: actionId };
}
